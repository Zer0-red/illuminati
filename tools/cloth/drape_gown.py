# Hangs the skirt of the robe à la française over its hoops in Blender and
# writes the settled cloth for the game (characters.js, gownGeometry):
#
#   node tools/cloth/gown_cut.mjs 1 > cut1.json
#   node tools/cloth/gown_cut.mjs 2 > cut2.json
#   CUTS=cut1.json,cut2.json blender -b --factory-startup --python tools/cloth/drape_gown.py -- public/assets/cloth/gown_drape.bin [preview_dir]
#
# Each cut (gown_cut.mjs) is the skirt's starting shape, open down the front
# and swung out below the hoops, with its pin weights and the petticoat form
# it falls round. The variants differ in the ripples they start from, so the
# folds settle differently.
#
# Output as drape_robe.py's ('RDRP'): for each skirt, 'gown0', 'gown1', ...,
# NA columns from one edge of the opening round the back to the other (they
# do not wrap), NR rows from the waist to the hem, float32 positions in the
# game's frame, float32 uvs (cloth metres / 0.4, centred on the back) and
# uint8 occlusion.
import bpy, bmesh, json, math, os, random, struct, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None
CUTS = os.environ['CUTS'].split(',')
FR = int(os.environ.get('FR', 100))
BEND = float(os.environ.get('BEND', 1.0))
MASS = float(os.environ.get('MASS', 0.3))
UVM = 0.4


def gv(x, y, z):
    return Vector((x, -z, y))


def back(v):
    return (v.x, v.z, -v.y)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start, scene.frame_end = 1, FR


def grid_mesh(name, pos, nu, nv, wrap, outward=True):
    bm = bmesh.new()
    for k in range(nu * nv):
        bm.verts.new(gv(pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]))
    bm.verts.ensure_lookup_table()
    cols = nu if wrap else nu - 1
    for j in range(nv - 1):
        for i in range(cols):
            a, b = j * nu + i, j * nu + (i + 1) % nu
            bm.faces.new((bm.verts[a], bm.verts[b], bm.verts[b + nu], bm.verts[a + nu]))
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    f0 = bm.faces[(nv // 2) * cols + cols // 2]
    c = f0.calc_center_median()
    if (f0.normal.dot(Vector((c.x, c.y, 0))) < 0) == outward:
        for fc in bm.faces:
            fc.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def collider(ob):
    ob.modifiers.new('collision', 'COLLISION')
    ob.collision.thickness_outer = 0.004
    ob.collision.cloth_friction = 10
    ob.collision.damping = 0.5


def simulate(ob, coll):
    cl = ob.modifiers.new('cloth', 'CLOTH')
    cs = cl.settings
    cs.quality = 10
    cs.mass = MASS
    cs.air_damping = 3.0
    cs.tension_stiffness = 40
    cs.compression_stiffness = 40
    cs.shear_stiffness = 15
    cs.bending_stiffness = BEND
    cs.tension_damping = 8
    cs.compression_damping = 8
    cs.shear_damping = 8
    cs.bending_damping = 1.0
    cs.vertex_group_mass = 'pin'
    cs.pin_stiffness = float(os.environ.get('PINK', 2.0))
    cc = cl.collision_settings
    cc.use_collision = True
    cc.collection = coll
    cc.distance_min = 0.005
    cc.collision_quality = 4
    cc.use_self_collision = True
    cc.self_distance_min = 0.004
    cc.self_friction = 6
    cl.point_cache.frame_start = 1
    cl.point_cache.frame_end = FR
    for f in range(1, FR + 1):
        scene.frame_set(f)
        if f % 20 == 0:
            print('  frame', f, flush=True)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    pts = [back(v.co.copy()) for v in ev.data.vertices]
    ob.modifiers.remove(cl)
    for v, p in zip(ob.data.vertices, pts):
        v.co = gv(*p)
    scene.frame_set(1)
    return pts


def uvs(rest, NA, NR):
    out = []
    down = [0.0] * NA
    for j in range(NR):
        row, s = [], 0.0
        for i in range(NA):
            k = j * NA + i
            if i:
                s += math.dist(rest[k - 1], rest[k])
            if j:
                down[i] += math.dist(rest[k], rest[k - NA])
            row.append((s, down[i]))
        mid = row[NA // 2][0]
        out += [((a - mid) / UVM, d / UVM) for a, d in row]
    return out


def occlusion(pts, NA, NR, tris_from):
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
    for j in range(NR):
        for i in range(NA):
            k = j * NA + i
            jn, jp = min(NR - 1, j + 1), max(0, j - 1)
            ia, ib = min(NA - 1, i + 1), max(0, i - 1)
            T = P[j * NA + ia] - P[j * NA + ib]
            D = P[jn * NA + i] - P[jp * NA + i]
            n = T.cross(D).normalized()
            if n.dot(Vector((P[k].x, P[k].y, 0))) < 0:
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


floor = bpy.data.objects.new('floor', bpy.data.meshes.new('floor'))
fb = bmesh.new()
bmesh.ops.create_grid(fb, x_segments=1, y_segments=1, size=2.0)
fb.to_mesh(floor.data)
fb.free()
scene.collection.objects.link(floor)
collider(floor)

meshes = []
skirts = []
for vi, path in enumerate(CUTS):
    cut = json.load(open(path))
    NA, NR = cut['NA'], cut['NR']
    F = cut['form']
    form = grid_mesh('form%d' % vi, F['pos'], F['nu'], F['nv'], True)
    # close it at the waist
    bm = bmesh.new()
    bm.from_mesh(form.data)
    bm.verts.ensure_lookup_table()
    top = [bm.verts[(F['nv'] - 1) * F['nu'] + i] for i in range(F['nu'])]
    bm.faces.new(top[::-1])
    bm.normal_update()
    bm.to_mesh(form.data)
    bm.free()
    collider(form)
    coll = bpy.data.collections.new('forGown%d' % vi)
    scene.collection.children.link(coll)
    coll.objects.link(form)
    coll.objects.link(floor)
    rest = [(cut['cloth'][3 * k], cut['cloth'][3 * k + 1], cut['cloth'][3 * k + 2]) for k in range(NA * NR)]
    skirt = grid_mesh('gown%d' % vi, cut['cloth'], NA, NR, False)
    pin = skirt.vertex_groups.new(name='pin')
    for k, w in enumerate(cut['pin']):
        if w > 0:
            pin.add([k], w, 'REPLACE')
    print('draping gown', vi, NA, NR, flush=True)
    pts = simulate(skirt, coll)
    print('occlusion', vi, flush=True)
    meshes.append(('gown%d' % vi, NA, NR, pts, uvs(rest, NA, NR), occlusion(pts, NA, NR, [form, skirt, floor])))
    skirts.append((skirt, form))
    if vi < len(CUTS) - 1:
        skirt.hide_render = True
        form.hide_render = True

with open(OUT, 'wb') as f:
    f.write(b'RDRP')
    f.write(struct.pack('<II', 1, len(meshes)))
    for name, na, nr, pts, uv, ao in meshes:
        nb = name.encode()
        f.write(struct.pack('<I', len(nb)))
        f.write(nb + b'\0' * ((4 - len(nb) % 4) % 4))
        f.write(struct.pack('<II', na, nr))
        f.write(struct.pack('<%df' % (len(pts) * 3), *[c for p in pts for c in p]))
        f.write(struct.pack('<%df' % (len(uv) * 2), *[c for p in uv for c in p]))
        ab = bytes(int(max(0, min(255, round(a * 255)))) for a in ao)
        f.write(ab + b'\0' * ((4 - len(ab) % 4) % 4))
print('wrote', OUT, [m[0] for m in meshes], flush=True)

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    silk = bpy.data.materials.new('silk')
    silk.use_nodes = True
    bsdf = silk.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.08, 0.1, 0.3, 1)
    bsdf.inputs['Roughness'].default_value = 0.45
    pet = bpy.data.materials.new('pet')
    pet.use_nodes = True
    pet.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.5, 0.45, 0.35, 1)
    skirts[-1][0].data.materials.append(silk)
    skirts[-1][1].data.materials.append(pet)
    floor.hide_render = True
    world = bpy.data.worlds.new('w')
    world.color = (0.05, 0.05, 0.06)
    scene.world = world
    for loc, e in (((3, -4, 4), 900), ((-4, 3, 3), 300)):
        lt = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA'))
        lt.data.energy, lt.data.size = e, 2.0
        lt.location = loc
        lt.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lt)
    scene.render.resolution_x, scene.render.resolution_y = 560, 480
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 50
    for name, ang in (('front', 0.0), ('three', 0.8), ('side', 1.57), ('back', 3.14)):
        p = gv(math.sin(ang) * 3.4, 0.9, math.cos(ang) * 3.4)
        cam.location = p
        cam.rotation_euler = (gv(0, 0.62, 0) - p).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + '.png')
        bpy.ops.render.render(write_still=True)
