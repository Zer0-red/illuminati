# Cuts the head, neck (and, for the women, the shoulders and upper chest a low
# neckline bares) from the CC0 sculpted bodies of Blender Studio's "Human Base
# Meshes" bundle, lays them out on a UV atlas of their own and bakes, from the
# full multires sculpt onto the game mesh: a tangent-space normal map, ambient
# occlusion, and the object-space position of every texel (paint_skin.py
# paints the skin from that). Writes the mesh in the game's coordinates with
# the weight each vertex takes from the head as it turns, the eye centres, and
# the depth of the face seen from the front (the masks are fitted to it).
#
#   blender -b human_base_meshes_bundle.blend --python build_heads.py -- OUTDIR [RES]
import bpy, bmesh, sys, os, json, struct, math, time
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
RES = int(argv[1]) if len(argv) > 1 else 2048
os.makedirs(OUT, exist_ok=True)

HEAD = Vector((0, 1.64, 0.01))  # the head group's pivot in the figure


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


SPECS = {
    # scaled so the eyes sit where the figures' always have (1.644 m)
    'f': dict(obj='GEO-body_female_realistic', S=1.073,
              keep=lambda x, y, z: y > 1.47 or (y > 1.2 and abs(x) < 0.205)),
    'm': dict(obj='GEO-body_male_realistic', S=1.0447,
              keep=lambda x, y, z: y > 1.47 or (y > 1.38 and abs(x) < 0.15)),
}


def rig(p):
    """Blender (z up, facing -y) to the game's (y up, facing +z)."""
    return Vector((p[0], p[2], -p[1]))


def head_weight(p):
    # rigid above the jaw and the base of the skull, the neck between
    return smooth(1.465, 1.56, p.y + 0.5 * max(0.0, p.z - 0.02))


scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.render.bake.margin = 10


def evaluated(o, level, name, S):
    for m in o.modifiers:
        if m.type == 'MULTIRES':
            m.levels = level
            m.render_levels = level
        else:
            m.show_viewport = m.show_render = False
    if o.animation_data:
        for d in list(o.animation_data.drivers):
            o.driver_remove(d.data_path, d.array_index)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    me.name = name
    me.transform(Matrix.Scale(S, 4))  # the mesh data is centred; only the object is offset
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def cut(ob, keep):
    me = ob.data
    n = len(me.polygons)
    c = np.zeros(n * 3)
    me.polygons.foreach_get('center', c)
    c = c.reshape(-1, 3)
    drop = [i for i in range(n) if not keep(c[i, 0], c[i, 2], -c[i, 1])]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
    bm.to_mesh(me)
    bm.free()
    return len(me.polygons)


def pack_uvs(ob):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    # the islands lie on several UDIM tiles, the right half's two tiles above
    # the left's: pack them all, both halves, into the unit square
    # subdividing the sculpt leaves each face's corners a hair apart in UV:
    # weld the corners that meet at a vertex so the islands hold together
    me = ob.data
    uv = me.uv_layers.active.data
    by_vert = {}
    for l in me.loops:
        by_vert.setdefault(l.vertex_index, []).append(l.index)
    for loops in by_vert.values():
        groups = []
        for li in loops:
            u = uv[li].uv
            for g in groups:
                if (uv[g[0]].uv - u).length < 0.002:
                    g.append(li)
                    break
            else:
                groups.append([li])
        for g in groups:
            if len(g) > 1:
                m = sum((uv[li].uv for li in g), uv[g[0]].uv * 0) / len(g)
                for li in g:
                    uv[li].uv = m
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004, shape_method='CONCAVE', scale=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_target(ob, name, float_buffer=False):
    img = bpy.data.images.new(name, RES, RES, alpha=False, float_buffer=float_buffer)
    img.colorspace_settings.name = 'Non-Color'
    mat = bpy.data.materials.new(name + '-mat')
    mat.use_nodes = True
    nt = mat.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    return img, mat


def pixels(img):
    a = np.empty(RES * RES * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(RES, RES, 4)


def build(key, spec):
    t0 = time.time()
    src = bpy.data.objects[spec['obj']]
    S = spec['S']
    low = evaluated(src, 1, key + '-low', S)
    high = evaluated(src, 3, key + '-high', S)
    print(key, 'faces', cut(low, spec['keep']), cut(high, spec['keep']), '%.0fs' % (time.time() - t0))
    pack_uvs(low)
    for o in (low, high):
        for p in o.data.polygons:
            p.use_smooth = True

    # tangent-space normals from the sculpt
    img, mat = bake_target(low, key + '-nrm')
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    scene.cycles.samples = 4
    bpy.ops.object.bake(type='NORMAL', use_selected_to_active=True, cage_extrusion=0.0025,
                        max_ray_distance=0.006, normal_space='TANGENT', margin=10)
    nrm = pixels(img)
    print(key, 'normals baked %.0fs' % (time.time() - t0))
    high.hide_render = True

    # occlusion: the low mesh on its own (the sculpt's finer cavities come
    # from the normal map's curvature)
    img, mat = bake_target(low, key + '-ao')
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    # nothing else in the bundle may shade it: the sculpt it was cut from
    # still stands in the same place, and its surface, a hair outside the
    # low mesh's, would black out whole islands
    hidden = [o for o in scene.objects if o is not low and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    scene.cycles.samples = 64
    scene.world = scene.world or bpy.data.worlds.new('w')
    bpy.ops.object.bake(type='AO', margin=10)
    ao = pixels(img)[..., 0]
    for o in hidden:
        o.hide_render = False
    high.hide_render = True
    print(key, 'ao baked %.0fs' % (time.time() - t0))

    # each texel's position on the figure and its normal (object space)
    img, mat = bake_target(low, key + '-pos', float_buffer=True)
    nt = mat.node_tree
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    em = nt.nodes.new('ShaderNodeEmission')
    out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
    # Emission is clamped at zero: offset and scale into 0..1
    mapr = nt.nodes.new('ShaderNodeVectorMath'); mapr.operation = 'MULTIPLY_ADD'
    mapr.inputs[1].default_value = (0.25, 0.25, 0.25); mapr.inputs[2].default_value = (0.5, 0.5, 0.0)
    nt.links.new(geo.outputs['Position'], mapr.inputs[0])
    nt.links.new(mapr.outputs[0], em.inputs['Color'])
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    scene.cycles.samples = 1
    bpy.ops.object.bake(type='EMIT', margin=10)
    pos = (pixels(img)[..., :3] - np.array([0.5, 0.5, 0.0], np.float32)) / 0.25
    nt.links.new(geo.outputs['Normal'], mapr.inputs[0])
    mapr.inputs[1].default_value = (0.5, 0.5, 0.5); mapr.inputs[2].default_value = (0.5, 0.5, 0.5)
    bpy.ops.object.bake(type='EMIT', margin=10)
    nor = (pixels(img)[..., :3] - 0.5) / 0.5
    # coverage: texels inside an island
    img2, mat2 = bake_target(low, key + '-cov')
    nt2 = mat2.node_tree
    em2 = nt2.nodes.new('ShaderNodeEmission'); em2.inputs['Color'].default_value = (1, 1, 1, 1)
    nt2.links.new(em2.outputs[0], (nt2.nodes.get('Material Output') or nt2.nodes.new('ShaderNodeOutputMaterial')).inputs['Surface'])
    bpy.ops.object.bake(type='EMIT', margin=0)
    cov = pixels(img2)[..., 0]
    print(key, 'maps baked %.0fs' % (time.time() - t0))

    # rig-space position/normal maps (x, y up, z forward)
    P = np.stack([pos[..., 0], pos[..., 2], -pos[..., 1]], -1)
    N = np.stack([nor[..., 0], nor[..., 2], -nor[..., 1]], -1)
    np.savez_compressed(os.path.join(OUT, key + '_maps.npz'), nrm=nrm[..., :3].astype(np.float16), ao=ao.astype(np.float16),
                        pos=P.astype(np.float32), nor=N.astype(np.float16), cov=cov.astype(np.float16))

    # the mesh, in the game's coordinates
    me = low.data
    me.calc_tangents()
    uvl = me.uv_layers.active.data
    verts, index, remap = [], [], {}
    me.calc_loop_triangles()
    for tri in me.loop_triangles:
        ids = []
        for li in tri.loops:
            l = me.loops[li]
            u = uvl[li].uv
            k = (l.vertex_index, round(u.x, 5), round(u.y, 5), round(l.normal.x, 3), round(l.normal.y, 3), round(l.normal.z, 3))
            if k not in remap:
                remap[k] = len(verts)
                p = rig(me.vertices[l.vertex_index].co)
                verts.append((p, rig(l.normal), rig(l.tangent), l.bitangent_sign, (u.x, u.y), head_weight(p)))
            ids.append(remap[k])
        index += ids
    nv, ni = len(verts), len(index)
    with open(os.path.join(OUT, key + '.bin'), 'wb') as f:
        f.write(struct.pack('<4I', 0x4E4D5548, 1, nv, ni))  # 'HUMN'
        f.write(np.array([v[0] for v in verts], np.float32).tobytes())
        f.write((np.clip(np.array([v[1] for v in verts]), -1, 1) * 32767).astype(np.int16).tobytes())
        f.write((np.clip(np.array([tuple(v[2]) + (v[3],) for v in verts]), -1, 1) * 32767).astype(np.int16).tobytes())
        f.write((np.clip(np.array([v[4] for v in verts]), 0, 1) * 65535).astype(np.uint16).tobytes())
        f.write((np.array([v[5] for v in verts]) * 255).round().astype(np.uint8).tobytes())
        if nv % 2: f.write(b'\0')  # align the indices
        f.write(np.array(index, np.uint16 if nv < 65536 else np.uint32).tobytes())
    print(key, 'mesh', nv, 'verts', ni // 3, 'tris')

    # eyes, and the face seen from the front (head-local depth, for the masks)
    info = {'eyes': []}
    for side in ('L', 'R'):
        e = bpy.data.objects[spec['obj'] + '.eye.' + side]
        c = rig((e.matrix_world.translation - src.location) * S) - HEAD
        info['eyes'].append([round(c.x, 5), round(c.y, 5), round(c.z, 5)])
        info['eyeR'] = round(max(e.dimensions) * 0.5 * S, 5)
    hm = high.data
    co = np.empty(len(hm.vertices) * 3, np.float32)
    hm.vertices.foreach_get('co', co)
    bvh = BVHTree.FromPolygons(co.reshape(-1, 3).tolist(), [tuple(p.vertices) for p in hm.polygons])
    X0, Y0, STEP, NX, NY = -0.12, -0.2, 0.002, 121, 176
    depth = np.full((NY, NX), np.nan, np.float32)
    for j in range(NY):
        for i in range(NX):
            x, y = X0 + i * STEP, Y0 + j * STEP
            hit = bvh.ray_cast(Vector((x, -0.6, y + HEAD.y)), Vector((0, 1, 0)), 1.0)
            if hit[0] is not None:
                depth[j, i] = -hit[0].y - HEAD.z
    info['depth'] = dict(x0=X0, y0=Y0, step=STEP, nx=NX, ny=NY)
    np.save(os.path.join(OUT, key + '_depth.npy'), depth)
    with open(os.path.join(OUT, key + '_info.json'), 'w') as f:
        json.dump(info, f)
    print(key, 'done %.0fs' % (time.time() - t0), info['eyes'], info['eyeR'])


keys = argv[2].split(',') if len(argv) > 2 else list(SPECS)
for k in keys:
    build(k, SPECS[k])
