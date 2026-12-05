# Drapes the robed figures' cloak and shoulder cape in Blender, on a body
# with its arms folded at the waist, and writes the settled cloth for the
# game (characters.js, robeDrape):
#
#   blender -b --factory-startup --python tools/cloth/drape_robe.py -- public/assets/cloth/robe_drape.bin [preview_dir]
#
# Each variant is cut the same way and differs only in the small ripples it
# starts from, so the folds settle differently. The cloak is a full circle
# cut from the neck: it starts as a wide cone over the shoulders, and as it
# falls in round the body the spare cloth buckles into the long tubular folds
# of heavy wool, breaking over the elbows and the seat. The cape is draped
# afterwards over the body, the arms and the settled cloak.
#
# Output (little-endian): 'RDRP', version, mesh count; for each mesh its name
# (length, bytes padded to 4), NA (columns, wrapping round the body from the
# front), NR (rows, neck to hem), then float32 positions in the game's frame
# (x left, y up, z ahead), float32 uvs (cloth metres / 0.4), and uint8
# occlusion, padded to 4.
import bpy, bmesh, math, os, random, struct, sys
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None
SEEDS = [int(s) for s in os.environ.get('SEEDS', '1,2').split(',')]
NA = int(os.environ.get('NA', 144))   # round the body
NV = int(os.environ.get('NV', 84))    # neck to hem
FR = int(os.environ.get('FR', 90))    # frames simulated
BEND = float(os.environ.get('BEND', 1.5))
RH = float(os.environ.get('RH', 0.62))  # the cone's starting radius at the hem
UVM = 0.4                               # metres of cloth per uv unit


def gv(x, y, z):
    """the game's frame (x left, y up, z ahead) to Blender's (z up)"""
    return Vector((x, -z, y))


def back(v):
    return (v.x, v.z, -v.y)


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start, scene.frame_end = 1, FR


# ---- the body ------------------------------------------------------------
def ellipsoid(bm, c, r):
    M = Matrix.Translation(gv(*c)) @ Matrix.Diagonal((r[0], r[2], r[1], 1.0))
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0, matrix=M)


def capsule(bm, a, b, r1, r2):
    A, B = gv(*a), gv(*b)
    d = B - A
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    M = Matrix.Translation((A + B) / 2) @ rot
    bmesh.ops.create_cone(bm, cap_ends=True, segments=18, radius1=r1, radius2=r2, depth=d.length, matrix=M)
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r1, matrix=Matrix.Translation(A))
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r2, matrix=Matrix.Translation(B))


def body(name, forearms):
    bm = bmesh.new()
    ellipsoid(bm, (0, 1.66, 0.01), (0.085, 0.11, 0.1))          # head
    capsule(bm, (0, 1.45, -0.012), (0, 1.6, 0.0), 0.058, 0.055)  # neck
    ellipsoid(bm, (0, 1.415, -0.015), (0.2, 0.055, 0.085))       # the slope of the shoulders
    for s in (-1, 1):
        ellipsoid(bm, (s * 0.19, 1.395, -0.01), (0.062, 0.06, 0.065))
    ellipsoid(bm, (0, 1.29, 0.0), (0.165, 0.17, 0.115))          # chest
    ellipsoid(bm, (0, 1.1, 0.012), (0.145, 0.14, 0.112))         # belly
    ellipsoid(bm, (0, 0.95, -0.012), (0.17, 0.12, 0.125))        # hips and seat
    for s in (-1, 1):
        capsule(bm, (s * 0.095, 0.92, 0.0), (s * 0.1, 0.09, 0.0), 0.075, 0.05)
        ellipsoid(bm, (s * 0.1, 0.045, 0.05), (0.045, 0.04, 0.12))
        # the sleeved arm, from the shoulder down to the elbow
        capsule(bm, (s * 0.19, 1.39, -0.01), (s * 0.2, 1.13, 0.1), 0.058, 0.062)
        if forearms:
            # the game's wide sleeves (characters.js, the folded arms), with
            # the rolled edge of their mouths
            capsule(bm, (s * 0.2, 1.13, 0.1), (s * 0.07, 1.033, 0.245), 0.064, 0.078)
            ellipsoid(bm, (s * 0.045, 1.03, 0.27), (0.05, 0.034, 0.065))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    return ob


def collection(name, objs):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    for o in objs:
        c.objects.link(o)
        if not any(m.type == 'COLLISION' for m in o.modifiers):
            o.modifiers.new('collision', 'COLLISION')
            o.collision.thickness_outer = 0.006
            o.collision.cloth_friction = 8
            o.collision.damping = 0.5
    return c


# ---- the cut -------------------------------------------------------------
# a profile from the neck over the shoulders and down to the hem: (y, a, b)
# with a the half-width across and b the half-depth
def cone(top, hem_y, hem_r):
    P = top + [(hem_y, hem_r, hem_r * 0.95)]
    seg = [math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]) for k in range(len(P) - 1)]
    tot = sum(seg)

    def at(t):
        d = t * tot
        for k, L in enumerate(seg):
            if d <= L or k == len(seg) - 1:
                f = min(1.0, d / L)
                return tuple(P[k][m] + (P[k + 1][m] - P[k][m]) * f for m in range(3))
            d -= L
    return at


CLOAK_TOP = [(1.535, 0.072, 0.075), (1.5, 0.13, 0.1), (1.455, 0.2, 0.135), (1.415, 0.262, 0.172)]
CAPE_TOP = [(1.552, 0.086, 0.089), (1.507, 0.146, 0.116), (1.46, 0.216, 0.152), (1.42, 0.278, 0.19)]


def hem_for(top, length, hem_r):
    """the hem's starting height, for a slant of `length` below the shoulder"""
    y0, a0, _ = top[-1]
    dr = hem_r - a0
    return y0 - math.sqrt(max(0.01, length * length - dr * dr))


def make_cloth(name, prof, rows, seed, amp, pin_t):
    rng = random.Random(seed)
    waves = [(rng.uniform(0, 6.283), rng.choice([3, 4, 5, 6, 7, 8, 9, 11, 13]), rng.uniform(-3, 3), rng.uniform(0.4, 1.0)) for _ in range(7)]
    norm = sum(w[3] for w in waves)

    def noise(th, y):
        return sum(a * math.sin(n * th + ph + k * y) for ph, n, k, a in waves) / norm

    bm = bmesh.new()
    rest = []
    for j in range(rows + 1):
        t = j / rows
        y, a, b = prof(t)
        for i in range(NA):
            th = i / NA * math.pi * 2
            wob = 1 + amp * smooth(0.15, 0.6, t) * noise(th, y)
            x, z = math.sin(th) * a * wob, math.cos(th) * b * wob - 0.008
            bm.verts.new(gv(x, y, z))
            rest.append((x, y, z))
    bm.verts.ensure_lookup_table()
    for j in range(rows):
        for i in range(NA):
            a = j * NA + i
            b = j * NA + (i + 1) % NA
            bm.faces.new((bm.verts[a], bm.verts[b], bm.verts[b + NA], bm.verts[a + NA]))
    # faces outward, which is the side the next layer is kept to
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    f0 = bm.faces[(rows // 2) * NA]
    c = f0.calc_center_median()
    if f0.normal.dot(Vector((c.x, c.y, 0))) < 0:
        for fc in bm.faces:
            fc.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    pin = ob.vertex_groups.new(name='pin')
    for j in range(rows + 1):
        w = 1.0 - smooth(pin_t * 0.6, pin_t, j / rows)
        if w > 0:
            pin.add([j * NA + i for i in range(NA)], w, 'REPLACE')
    return ob, rest


def simulate(ob, coll, mass, bend, self_collide=True):
    cl = ob.modifiers.new('cloth', 'CLOTH')
    cs = cl.settings
    cs.quality = 10
    cs.mass = mass
    cs.air_damping = 3.0
    cs.tension_stiffness = 30
    cs.compression_stiffness = 30
    cs.shear_stiffness = 12
    cs.bending_stiffness = bend
    cs.tension_damping = 8
    cs.compression_damping = 8
    cs.shear_damping = 8
    cs.bending_damping = 1.0
    cs.vertex_group_mass = 'pin'
    cs.pin_stiffness = 2.0
    cc = cl.collision_settings
    cc.use_collision = True
    cc.collection = coll
    cc.distance_min = 0.006
    cc.collision_quality = 4
    cc.use_self_collision = self_collide
    cc.self_distance_min = 0.004
    cc.self_friction = 8
    cl.point_cache.frame_start = 1
    cl.point_cache.frame_end = FR
    for f in range(1, FR + 1):
        scene.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    pts = [back(v.co.copy()) for v in ev.data.vertices]
    # freeze it as a plain mesh, for what is draped over it next
    ob.modifiers.remove(cl)
    for v, p in zip(ob.data.vertices, pts):
        v.co = gv(*p)
    scene.frame_set(1)
    return pts


def uvs(rest, rows):
    """cloth metres round from the front and down from the neck, as cut"""
    out = [None] * len(rest)
    down = [0.0] * NA
    for j in range(rows + 1):
        s = 0.0
        for i in range(NA):
            k = j * NA + i
            if i:
                p, q = rest[k - 1], rest[k]
                s += math.dist(p, q)
            if j:
                down[i] += math.dist(rest[k], rest[k - NA])
            out[k] = (s, down[i])
    # centre each row on the back, so the cloth's grain runs straight down
    res = []
    for j in range(rows + 1):
        row = out[j * NA:(j + 1) * NA]
        mid = row[NA // 2][0]
        res += [((s - mid) / UVM, d / UVM) for s, d in row]
    return res


def occlusion(pts, rows, tris_from):
    """ambient occlusion at each point, by rays over the outward hemisphere"""
    verts, polys = [], []
    for o in tris_from:
        base = len(verts)
        mw = o.matrix_world
        verts += [mw @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys)
    rng = random.Random(7)
    dirs = []
    for k in range(40):
        u, v = (k + 0.5) / 40, rng.random()
        r = math.sqrt(u)
        dirs.append((r * math.cos(6.283 * v), r * math.sin(6.283 * v), math.sqrt(1 - u)))
    P = [gv(*p) for p in pts]
    out = []
    for j in range(rows + 1):
        for i in range(NA):
            k = j * NA + i
            jn, jp = min(rows, j + 1), max(0, j - 1)
            T = P[j * NA + (i + 1) % NA] - P[j * NA + (i - 1) % NA]
            D = P[jn * NA + i] - P[jp * NA + i]
            n = T.cross(D).normalized()
            c = Vector((P[k].x, P[k].y, P[k].z))
            if n.dot(Vector((c.x, c.y, 0))) < 0:
                n = -n
            t1 = n.orthogonal().normalized()
            t2 = n.cross(t1)
            occ = 0.0
            for dx, dy, dz in dirs:
                d = t1 * dx + t2 * dy + n * dz
                hit = tree.ray_cast(P[k] + n * 0.004, d, 0.35)
                if hit[0] is not None:
                    occ += 1 - hit[3] / 0.35
            out.append(max(0.0, 1 - 1.2 * occ / len(dirs)))
    return out


# ---- the drape -----------------------------------------------------------
inner = body('bodyCloak', False)
outer = body('bodyFull', True)
floor = bpy.data.objects.new('floor', bpy.data.meshes.new('floor'))
fb = bmesh.new()
bmesh.ops.create_grid(fb, x_segments=1, y_segments=1, size=2.0)
fb.to_mesh(floor.data)
fb.free()
col_cloak = collection('forCloak', [inner, floor])
meshes = []
for vi, seed in enumerate(SEEDS):
    L = float(os.environ.get('LEN', 1.415))
    cloak, rest_c = make_cloth('cloak%d' % vi, cone(CLOAK_TOP, hem_for(CLOAK_TOP, L, RH), RH), NV, seed, 0.06, 0.12)
    print('draping cloak', vi, flush=True)
    pc = simulate(cloak, col_cloak, 0.3, BEND)
    # the cape over the shoulders, the arms and the cloak
    col_cape = collection('forCape%d' % vi, [outer, cloak])
    RC = float(os.environ.get('RC', 0.36))
    NRC = max(8, round(NV * 0.31 / 1.45))
    cape, rest_k = make_cloth('cape%d' % vi, cone(CAPE_TOP, hem_for(CAPE_TOP, 0.3, RC), RC), NRC, seed + 50, 0.09, 0.45)
    print('draping cape', vi, flush=True)
    pk = simulate(cape, col_cape, 0.3, float(os.environ.get('CBEND', 0.5)))
    print('occlusion', vi, flush=True)
    occ_from = [outer, cloak, cape, floor]
    meshes.append(('cloak%d' % vi, NV + 1, pc, uvs(rest_c, NV), occlusion(pc, NV, occ_from)))
    meshes.append(('cape%d' % vi, NRC + 1, pk, uvs(rest_k, NRC), occlusion(pk, NRC, occ_from)))
    if vi < len(SEEDS) - 1:
        for o in (cloak, cape):
            o.hide_render = True

with open(OUT, 'wb') as f:
    f.write(b'RDRP')
    f.write(struct.pack('<II', 1, len(meshes)))
    for name, nr, pts, uv, ao in meshes:
        nb = name.encode()
        f.write(struct.pack('<I', len(nb)))
        f.write(nb + b'\0' * ((4 - len(nb) % 4) % 4))
        f.write(struct.pack('<II', NA, nr))
        f.write(struct.pack('<%df' % (len(pts) * 3), *[c for p in pts for c in p]))
        f.write(struct.pack('<%df' % (len(uv) * 2), *[c for p in uv for c in p]))
        ab = bytes(int(max(0, min(255, round(a * 255)))) for a in ao)
        f.write(ab + b'\0' * ((4 - len(ab) % 4) % 4))
print('wrote', OUT, [m[0] for m in meshes], flush=True)

# ---- a quick look --------------------------------------------------------
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    for o in scene.objects:
        o.hide_render = not (o.name in ('cloak%d' % (len(SEEDS) - 1), 'cape%d' % (len(SEEDS) - 1), 'bodyFull'))
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    mat = bpy.data.materials.new('wool')
    mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.3, 0.06, 0.05, 1)
    mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
    for o in scene.objects:
        if o.type == 'MESH':
            o.data.materials.append(mat)
    world = bpy.data.worlds.new('w')
    world.color = (0.05, 0.05, 0.06)
    scene.world = world
    for loc, e in (((3, -4, 4), 900), ((-4, 3, 3), 300)):
        lt = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA'))
        lt.data.energy, lt.data.size = e, 2.0
        lt.location = loc
        lt.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lt)
    scene.render.resolution_x, scene.render.resolution_y = 420, 760
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 50
    for name, ang in (('front', 0.0), ('three', 0.8), ('side', 1.57), ('back', 3.14)):
        p = gv(math.sin(ang) * 4.2, 0.95, math.cos(ang) * 4.2)
        cam.location = p
        cam.rotation_euler = (gv(0, 0.85, 0) - p).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + '.png')
        bpy.ops.render.render(write_still=True)
