# Simulates a skirt walking, in Blender, and bakes one stride of the cloth's
# own motion to public/assets/cloth/<build>_walk.bin for the sway shader.
#
#   node tools/cloth/profile.mjs gown > /tmp/gown-profile.json
#   blender -b --factory-startup --python tools/cloth/bake_walk.py -- /tmp/gown-profile.json public/assets/cloth/gown_walk.bin
#
# (and the same for robe). The player's coat is walked by the game's own
# gait instead, traced frame by frame (trace.mjs), at a walk and at a run:
#
#   node tools/cloth/profile.mjs coat > /tmp/coat-profile.json
#   node tools/cloth/trace.mjs 1.6 > /tmp/coat-walk-trace.json
#   KEEP=0.35 blender -b --factory-startup --python tools/cloth/bake_walk.py -- /tmp/coat-profile.json public/assets/cloth/coat_walk.bin /tmp/coat-walk-trace.json
#   node tools/cloth/trace.mjs 4.6 > /tmp/coat-run-trace.json
#   blender -b --factory-startup --python tools/cloth/bake_walk.py -- /tmp/coat-profile.json public/assets/cloth/coat_run.bin /tmp/coat-run-trace.json
#
# The proxy is the skirt itself, below the hips, as
# a grid of angle x height (profile.mjs), held at the hoops of a gown or the
# hips under a cloak and hanging free below, with two legs striding inside
# it. Its frame moves exactly as the game moves a walker of that build
# (npcs.js, animateWalk): forward at a strolling pace, the hips carried side
# to side, turning and rolling with each step. Once the walk has
# settled into its rhythm, each frame's cloth, taken back into the walker's
# own frame, is set against its rest shape; three strides are folded onto
# one by the phase of the step and averaged, and the stride's mean is taken
# away, which leaves only what the cloth does on its own: the swing of the
# bell, the hem rolling round it, the folds the knees push through. The
# game's springs (cloth.js) look after starting, stopping and turning.
# A traced stride keeps its mean instead, set against the cloth as it hung
# settled before the figure set off: at a run the coat's skirts stream out
# behind, lifted by the air and the kick of the heels, and that shape is
# the simulation's too.
#
# Output: int16 little-endian, [frame][row][angle][xyz] in metres / SCALE,
# after a 16-byte header: magic 'CLTH', NA, NV, F (uint32).
import bpy, bmesh, json, math, os, struct, sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
prof = json.load(open(argv[0]))
OUT = argv[1]
TRACE = json.load(open(argv[2])) if len(argv) > 2 else None
NA, NV, HIP, rows = prof['NA'], prof['NV'], prof['HIP'], prof['rows']
BUILD, PIN, HEM = prof.get('build', 'gown'), prof.get('PIN', 0.88), prof.get('HEM', 0.0)
OPEN = set(tuple(f) for f in prof.get('open', []))
# the rows down to the hem are cloth; those below it only repeat the hem
JH = next((j for j in range(NV) if rows[j][0][1] <= HEM + 1e-6), NV - 1)
# a coat is the player's, and walks with the player's stride (gait.js)
GAIT = BUILD == 'coat'
F = 24            # frames in the baked stride
FPS = 30
SCALE = 1 / 8192  # int16 step in metres: +-4 m range, 0.12 mm precision
V = 2.15 if BUILD == 'coat' else 1.0  # the player's walk; the strollers' pace
STAND, RAMP = 2.0, 0.6
CYCLES_SKIP, CYCLES_KEEP = 3, 4

def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

# ---- the walk, as animateWalk drives a gowned figure -------------------
def stride_rate(v):
    """phase radians per second"""
    if GAIT:
        # gait.js: the stride's length grows with the pace, the foot down
        # 60% of each cycle
        S = min(0.86, max(0.45, 0.35 + 0.25 * v))
        return max(0.55, v * 0.6 / S) * 2 * math.pi if v > 0.15 else 0.0
    return (v / (0.5 + 0.12 * min(v, 2))) * math.pi

def walk_state(t):
    """speed, walk amount, phase and distance at time t"""
    if t < STAND:
        v = 0.0
    else:
        v = V * smooth(0, 1, (t - STAND) / RAMP)
    return v

# integrate the phase and distance once, frame by frame
if TRACE:
    STAND = TRACE['STAND']
N = len(TRACE['frames']) - 1 if TRACE else int((STAND + RAMP + (CYCLES_SKIP + CYCLES_KEEP + 0.5) * 2 * math.pi / stride_rate(V)) * FPS) + 2
track = []
ph = 0.0; dist = 0.0; wamt = 0.0
for f in range(0 if TRACE else N + 1):
    t = f / FPS
    v = walk_state(t)
    if f > 0:
        dt = 1 / FPS
        ph += stride_rate(v) * dt
        dist += v * dt
        if GAIT:
            wamt += ((1.0 if v > 0.15 else 0.0) - wamt) * (1 - math.exp(-(7 if v > 0.15 else 5) * dt))
        else:
            wamt += (min(1.0, v / 1.1) - wamt) * (1 - math.exp(-6 * dt))
    track.append((t, v, ph, dist, wamt))
if TRACE:
    # (the left foot's phase, unwrapped, as radians)
    turns = 0
    for f, fr in enumerate(TRACE['frames']):
        if f and fr['q'] < TRACE['frames'][f - 1]['q'] - 0.5:
            turns += 1
        track.append((fr['t'], fr['v'], (turns + fr['q']) * 2 * math.pi, 0.0, fr['w']))

def traced_matrix(e):
    # three.js's elements, column by column
    return Matrix([[e[0], e[4], e[8], e[12]], [e[1], e[5], e[9], e[13]], [e[2], e[6], e[10], e[14]], [e[3], e[7], e[11], e[15]]])

def game_body_matrix(ph, dist, w):
    """the body's transform in the game's frame (x left, y up, z ahead)"""
    if GAIT:
        # gait.js at a walk; its cycle p runs with the right foot, the left
        # half a cycle on, and ph here is the left foot's
        p = (ph / (2 * math.pi) - 0.5) % 1.0
        px = w * math.sin(2 * math.pi * (p + 0.08)) * -0.022
        py = w * -(0.03 + 0.028 * math.cos(4 * math.pi * p))
        rx = w * 0.04
        rz = w * math.sin(2 * math.pi * p) * 0.025
        ry = w * math.sin(2 * math.pi * p) * 0.05
    else:
        g = 1.0 if BUILD == 'gown' else 0.0  # a gown glides
        px = math.sin(ph) * (0.016 + 0.018 * g) * w
        py = (abs(math.sin(ph)) - 0.6) * (0.024 - 0.012 * g) * w
        rz = -math.sin(ph) * (0.018 + 0.01 * g) * w
        ry = math.cos(ph) * (0.03 + 0.05 * g) * w
        rx = 0.03 * w
    # three.js Euler XYZ: R = Rx Ry Rz
    R = Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rz, 4, 'Z')
    return Matrix.Translation((px, py, dist)) @ R

# game (x, y, z) <-> Blender (x, z, y): y up becomes z up. A mirror, but the
# same one both ways, so the physics is unchanged.
P = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
def to_blender(m):
    return P @ m @ P
def gv(x, y, z):
    return (x, z, y)

# ---- scene ---------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 1, N
scene.gravity = (0, 0, -9.81)

body = bpy.data.objects.new('body', None)
scene.collection.objects.link(body)
body.rotation_mode = 'QUATERNION'

# the skirt proxy, down to the hem, less any openings
verts = [gv(*rows[j][i]) for j in range(JH + 1) for i in range(NA)]
faces = []
for j in range(JH):
    for i in range(NA):
        if (j, i) in OPEN:
            continue
        a = j * NA + i
        b = j * NA + (i + 1) % NA
        faces.append((a, b, b + NA, a + NA))
me = bpy.data.meshes.new('skirt')
me.from_pydata(verts, [], faces)
me.update()
skirt = bpy.data.objects.new('skirt', me)
scene.collection.objects.link(skirt)
skirt.parent = body

# held firm over the hoops (or the hips), then a softening hold down the
# skirt that keeps the bell its shape at rest but lets the hem swing (the
# petticoats under a gown hold it out; the proxy has none)
pin = skirt.vertex_groups.new(name='pin')
for idx, (x, z, y) in enumerate(verts):
    wgt = 1.0 if y >= PIN else 0.002 + 0.25 * smooth(0.25, PIN, y) ** 2
    pin.add([idx], wgt, 'REPLACE')

cloth = skirt.modifiers.new('cloth', 'CLOTH')
cs = cloth.settings
cs.quality = 12
cs.mass = 0.25
cs.air_damping = 1.5
cs.tension_stiffness = 25
cs.compression_stiffness = 25
cs.shear_stiffness = 12
cs.bending_stiffness = 3.0
if BUILD == 'coat':
    # broadcloth, interlined: heavier and much stiffer to bend than silk
    cs.mass = 0.35
    cs.bending_stiffness = 9.0
cs.tension_damping = 6
cs.compression_damping = 6
cs.shear_damping = 6
cs.bending_damping = 0.6
cs.vertex_group_mass = 'pin'
cs.pin_stiffness = 1.2
cc = cloth.collision_settings
cc.use_collision = True
cc.distance_min = 0.012
cc.collision_quality = 4
cc.use_self_collision = False
cloth.point_cache.frame_start = 1
cloth.point_cache.frame_end = N

# the legs: tapered from thigh to ankle, swinging from the hip
def leg_mesh(name):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.085, radius2=0.05, depth=0.86,
                          matrix=Matrix.Translation((0, 0, -0.43)))
    m = bpy.data.meshes.new(name)
    bm.to_mesh(m)
    bm.free()
    return m
HIPJ = (0.095, 0.9) if GAIT else (0.09, 0.88)  # where the legs hang from
legs = []
# traced, each leg is a thigh and a shin, set every frame from the hip to
# the knee and from the knee to the ankle (the thighs in their breeches are
# what push a coat's skirts about)
def bone_mesh(name, length, r0, r1):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r0, radius2=r1, depth=length,
                          matrix=Matrix.Translation((0, 0, -length / 2)))
    m = bpy.data.meshes.new(name)
    bm.to_mesh(m)
    bm.free()
    return m
bones = []
if TRACE:
    D = TRACE['dims']
    for li in range(2):
        for name, length, r0, r1 in (('thigh', D['thigh'], 0.082, 0.055), ('shin', D['shin'], 0.052, 0.038)):
            ob = bpy.data.objects.new('%s%d' % (name, li), bone_mesh('%s%d' % (name, li), length, r0, r1))
            scene.collection.objects.link(ob)
            ob.rotation_mode = 'QUATERNION'
            ob.modifiers.new('collision', 'COLLISION')
            ob.collision.thickness_outer = 0.02
            bones.append((li, name, ob))
for side in ((1, -1) if not TRACE else ()):   # +x is the figure's left
    lg = bpy.data.objects.new('leg%+d' % side, leg_mesh('leg%+d' % side))
    scene.collection.objects.link(lg)
    lg.parent = body
    lg.location = gv(HIPJ[0] * side, HIPJ[1], 0.0)
    lg.rotation_mode = 'XYZ'
    lg.modifiers.new('collision', 'COLLISION')
    lg.collision.thickness_outer = 0.02
    legs.append((side, lg))

# keyframes, every frame
for f in range(1, N + 1):
    t, v, ph, dist, w = track[f]
    if TRACE:
        fr = TRACE['frames'][f]
        M = to_blender(traced_matrix(fr['body']))
        for li, name, ob in bones:
            lg = fr['legs'][li]
            a, b_ = (lg['hip'], lg['knee']) if name == 'thigh' else (lg['knee'], lg['ankle'])
            A, B = Vector(gv(*a)), Vector(gv(*b_))
            ob.location = A
            ob.rotation_quaternion = Vector((0, 0, -1)).rotation_difference((B - A).normalized())
            ob.keyframe_insert('location', frame=f)
            ob.keyframe_insert('rotation_quaternion', frame=f)
    else:
        M = to_blender(game_body_matrix(ph, dist, w))
    loc, rot, _ = M.decompose()
    body.location = loc
    body.rotation_quaternion = rot
    body.keyframe_insert('location', frame=f)
    body.keyframe_insert('rotation_quaternion', frame=f)
    for side, lg in legs:
        if GAIT:
            # gait.js's foot: planted from heel strike (at its furthest
            # forward) for 60% of the cycle, sliding back under the hips,
            # then swung through ahead again; the leg aimed at it
            q = (ph / (2 * math.pi) + (0.0 if side > 0 else 0.5)) % 1.0
            v_ = track[f][1]
            S = min(0.86, max(0.45, 0.35 + 0.25 * v_))
            if q < 0.6:
                z = S * (0.5 - q / 0.6)
                y = 0.0
            else:
                u = (q - 0.6) / 0.4
                z = S * (-0.5 + u - math.sin(2 * math.pi * u) / (2 * math.pi))
                y = 0.11 * math.sin(math.pi * min(1.0, u * 1.12)) ** 1.3
            a = math.atan2(z * w, HIPJ[1] - 0.08 - y * w)
        else:
            # the left leg forward as cos(ph) peaks (as the knee lobes in
            # the sway shader), its stride growing with the walk
            a = 0.36 * math.cos(ph if side > 0 else ph + math.pi) * w
        lg.rotation_euler = (a, 0, 0)
        lg.keyframe_insert('rotation_euler', frame=f)
for ob in [body] + [b[2] for b in bones]:
    for fc in ob.animation_data.action.fcurves:
        for k in fc.keyframe_points:
            k.interpolation = 'LINEAR'

# ---- run and record ------------------------------------------------------
rest = [Vector(v) for v in verts]
if TRACE:
    # three strides after the figure is up to its pace
    k0 = next(f for f in range(N + 1) if track[f][0] >= STAND + TRACE['RAMP'])
    first = next(f for f in range(k0, N + 1) if track[f][2] >= track[k0][2] + CYCLES_SKIP * 2 * math.pi)
    # (the cloth as it hangs, averaged over the last half second of standing)
    settle = range(int((STAND - 0.5) * FPS), int(STAND * FPS))
    rest = [Vector((0, 0, 0)) for _ in verts]
else:
    first = int((STAND + RAMP) * FPS) + int(CYCLES_SKIP * 2 * math.pi / stride_rate(V) * FPS)
acc = [[0.0, 0.0, 0.0] for _ in range(F * NV * NA)]
wsum = [0.0] * F
amp = 0.0
for f in range(1, N + 1):
    scene.frame_set(f)
    if TRACE and f in settle:
        # the cloth as it hangs, the figure standing: what a traced stride
        # is measured from
        ev = skirt.evaluated_get(bpy.context.evaluated_depsgraph_get())
        m = ev.to_mesh()
        for idx, mv in enumerate(m.vertices):
            rest[idx] += mv.co / len(settle)
        ev.to_mesh_clear()
        if f == settle[-1]:
            print('settled by frame', f)
    if f < first:
        continue
    dg = bpy.context.evaluated_depsgraph_get()
    ev = skirt.evaluated_get(dg)
    m = ev.to_mesh()
    t, v, ph, dist, w = track[f]
    # the phase of the stride, spread over the two nearest baked frames
    u = (ph / (2 * math.pi)) % 1.0 * F
    k0 = int(u) % F
    k1 = (k0 + 1) % F
    fr = u - int(u)
    for k, wk in ((k0, 1 - fr), (k1, fr)):
        wsum[k] += wk
        base = k * NV * NA
        for idx, mv in enumerate(m.vertices):
            d = mv.co - rest[idx]
            a = acc[base + idx]  # rows past the hem are filled in below
            # back into the game's frame: (x, z, y)
            a[0] += d.x * wk
            a[1] += d.z * wk
            a[2] += d.y * wk
    ev.to_mesh_clear()

# a point in an opening (a coat's front, its vent) has no cloth round it and
# only fell: it takes the motion of the nearest cloth on its row
touched = set()
for fa in faces:
    touched.update(fa)
for j in range(JH + 1):
    for i in range(NA):
        if j * NA + i in touched:
            continue
        for di in range(1, NA // 2):
            src = next((ii for ii in ((i - di) % NA, (i + di) % NA) if j * NA + ii in touched), None)
            if src is not None:
                break
        for k in range(F):
            acc[k * NV * NA + j * NA + i] = list(acc[k * NV * NA + j * NA + src])

# the rows below the hem repeat it
for k in range(F):
    for j in range(JH + 1, NV):
        for i in range(NA):
            acc[k * NV * NA + j * NA + i] = list(acc[k * NV * NA + JH * NA + i])

# average each frame, then take away the stride's mean (the sag of the
# proxy and its steady trailing, which the game's own shape and lag cover)
mean = [[0.0, 0.0, 0.0] for _ in range(NV * NA)]
for k in range(F):
    for idx in range(NV * NA):
        a = acc[k * NV * NA + idx]
        for c in range(3):
            a[c] /= max(wsum[k], 1e-6)
            mean[idx][c] += a[c] / F
# (a traced stride keeps KEEP of its mean: all of a run's streaming out
# behind; of a walk's, enough to give the skirts their swing without
# belling them out like a gown's)
KEEP = float(os.environ.get('KEEP', '1')) if TRACE else 0.0
for k in range(F):
    for idx in range(NV * NA):
        a = acc[k * NV * NA + idx]
        for c in range(3):
            a[c] -= mean[idx][c] * (1 - KEEP)
if TRACE:
    # the gait is the same on either side, half a stride apart, and so is
    # the cloth, as nearly as a simulation keeps it: each frame is averaged
    # with its mirror image half a stride on (the grid's columns i and NA-i
    # are mirrored across the body's middle), so that neither front hangs
    # differently from the other through the stride
    sym = []
    for k in range(F):
        k2 = (k + F // 2) % F
        for j in range(NV):
            for i in range(NA):
                a = acc[k * NV * NA + j * NA + i]
                b = acc[k2 * NV * NA + j * NA + (NA - i) % NA]
                sym.append([(a[0] - b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])
    acc = sym
for a in acc:
    amp = max(amp, math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2))

with open(OUT, 'wb') as fh:
    fh.write(b'CLTH' + struct.pack('<III', NA, NV, F))
    buf = bytearray()
    for a in acc:
        for c in range(3):
            q = int(round(a[c] / SCALE))
            buf += struct.pack('<h', max(-32767, min(32767, q)))
    fh.write(buf)

# a few numbers to judge it by: the hem's swing at the side and the front
def hem(idx_angle):
    return [acc[k * NV * NA + (NV - 1) * NA + idx_angle] for k in range(F)]
for name, ia in (('back', 0), ('right', NA // 4), ('front', NA // 2), ('left', 3 * NA // 4)):
    h = hem(ia)
    print('hem %-5s x %+.3f..%+.3f  y %+.3f..%+.3f  z %+.3f..%+.3f' % (
        name, min(p[0] for p in h), max(p[0] for p in h), min(p[1] for p in h), max(p[1] for p in h),
        min(p[2] for p in h), max(p[2] for p in h)))
print('frames', N, 'kept from', first, 'max offset %.3f m' % amp, 'wrote', OUT)
