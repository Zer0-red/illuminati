# Builds the gloved hands from the CC0 realistic hand sculpt: Blender rigs it
# (a bone per phalanx, weighted by bone heat), then the fingers are posed in
# numpy by linear blend skinning: a relaxed hand, and one closed as if holding
# something. Both poses share the topology and UVs and are written together.
#
#   blender -b human_base_meshes_bundle.blend --python build_hands.py -- OUT.bin
#
# (the game's hand.bin carries more poses than these two: hand_poses.py
# re-poses the rig this saves, OUT.npz, kept as hand_rig.npz)
#
# The hand's frame here: the wrist at the origin, the fingers along -z, the
# thumb toward +x, the palm toward +y (a right hand). The game turns it into
# its own (fingers -y, back of the hand +z) and mirrors it for the left.
import bpy, bmesh, sys, struct, math
import numpy as np
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]

src = [o for o in bpy.data.objects if o.name.startswith('Hand') and 'Realistic' in o.name][0]
for m in src.modifiers:
    if m.type == 'MULTIRES':
        m.levels = m.total_levels
dg = bpy.context.evaluated_depsgraph_get()
me = bpy.data.meshes.new_from_object(src.evaluated_get(dg))
ob = bpy.data.objects.new('hand', me)
bpy.context.scene.collection.objects.link(ob)

# keep the hand and 4 cm of wrist (the sleeve covers the rest)
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > 0.04], context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(me); bm.free()

# joints, measured off the sculpt (centre of each finger's section)
PALM = np.array([0, 1.0, 0])
F = {
    'index':  dict(mcp=(0.039, 0.0, -0.104), tip=(0.0537, 0.004, -0.1898)),
    'middle': dict(mcp=(0.0135, 0.0, -0.104), tip=(0.0183, 0.004, -0.2049)),
    'ring':   dict(mcp=(-0.0075, 0.0, -0.103), tip=(-0.012, 0.009, -0.1938)),
    'little': dict(mcp=(-0.035, 0.004, -0.1), tip=(-0.0507, 0.012, -0.1665)),
}
bones = []   # (name, head, tail, parent)
bones.append(('palm', (0, 0, 0.03), (0, 0, -0.06), None))
for n, f in F.items():
    mcp, tip = np.array(f['mcp']), np.array(f['tip'])
    pip = mcp + (tip - mcp) * 0.47
    dip = mcp + (tip - mcp) * 0.76
    bones += [(n + '1', mcp, pip, 'palm'), (n + '2', pip, dip, n + '1'), (n + '3', dip, tip, n + '2')]
TH = dict(cmc=np.array([0.033, 0.012, -0.03]), mcp=np.array([0.063, 0.02, -0.071]), tip=np.array([0.0949, 0.0264, -0.1084]))
TH['ip'] = TH['mcp'] + (TH['tip'] - TH['mcp']) * 0.55
bones += [('thumb1', TH['cmc'], TH['mcp'], 'palm'), ('thumb2', TH['mcp'], TH['ip'], 'thumb1'), ('thumb3', TH['ip'], TH['tip'], 'thumb2')]

arm = bpy.data.armatures.new('rig')
ao = bpy.data.objects.new('rig', arm)
bpy.context.scene.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao
bpy.ops.object.mode_set(mode='EDIT')
for name, h, t, p in bones:
    b = arm.edit_bones.new(name)
    b.head = Vector(tuple(h)); b.tail = Vector(tuple(t))
    if p:
        b.parent = arm.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True); ao.select_set(True)
bpy.context.view_layer.objects.active = ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# triangulate a copy for export, keeping the weights
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.triangulate(bm, faces=bm.faces[:])
bm.to_mesh(me); bm.free()
me.calc_loop_triangles()

nv = len(me.vertices)
P = np.zeros(nv * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3)
names = [b[0] for b in bones]
W = np.zeros((nv, len(names)))
gi = {g.index: g.name for g in ob.vertex_groups}
for v in me.vertices:
    for g in v.groups:
        nm = gi[g.group]
        if nm in names:
            W[v.index, names.index(nm)] = g.weight
lost = W.sum(1) == 0
W[lost, 0] = 1
W /= W.sum(1, keepdims=True)
print('unweighted', int(lost.sum()), 'of', nv)

# UVs per vertex (the sculpt's own layout; seams split below)
uvl = me.uv_layers.active.data
tri = np.array([t.vertices[:] for t in me.loop_triangles])
tl = np.array([t.loops[:] for t in me.loop_triangles])
UVc = np.zeros((len(uvl), 2)); uvl.foreach_get('uv', UVc.ravel())
# split vertices where the corners disagree on the UV
key = {}
VI, UVo, I = [], [], []
for f in range(len(tri)):
    for k in range(3):
        v, l = tri[f, k], tl[f, k]
        uv = UVc[l]
        kk = (v, round(uv[0], 4), round(uv[1], 4))
        if kk not in key:
            key[kk] = len(VI); VI.append(v); UVo.append(uv)
        I.append(key[kk])
VI = np.array(VI); UVo = np.array(UVo); I = np.array(I).reshape(-1, 3)
print('verts', nv, '->', len(VI), 'tris', len(I))


def rot(axis, ang):
    a = axis / np.linalg.norm(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


def pose(angles):
    """angles: bone -> (flex, spread) in radians. Returns posed positions."""
    M = {}
    heads = {b[0]: np.array(b[1], float) for b in bones}
    tails = {b[0]: np.array(b[2], float) for b in bones}
    for name, h, t, p in bones:
        flex, spread, twist = angles.get(name, (0, 0, 0))
        d = tails[name] - heads[name]; d /= np.linalg.norm(d)
        if name.startswith('thumb'):
            # the thumb folds across the palm, about an axis in the palm's plane
            ax = np.cross(d, PALM) * 0.6 + np.array([0, 0, -1.0]) * 0.4
        else:
            ax = np.cross(d, PALM)
        R = rot(ax, flex) @ rot(PALM, spread) @ rot(d, twist)
        A = np.eye(4); A[:3, :3] = R; A[:3, 3] = h - R @ h
        M[name] = (M[p] @ A) if p else A
    Ph = np.c_[P, np.ones(len(P))]
    out = np.zeros_like(P)
    for j, name in enumerate(names):
        out += W[:, j:j + 1] * (Ph @ M[name].T)[:, :3]
    return out


def normals(Pv):
    Pt = Pv[VI]
    fn = np.cross(Pt[I[:, 1]] - Pt[I[:, 0]], Pt[I[:, 2]] - Pt[I[:, 0]])
    vn = np.zeros_like(Pv)
    for k in range(3):
        np.add.at(vn, VI[I[:, k]], fn)
    vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12
    return vn[VI]


D = math.radians
# relaxed: the fingers curl a little more toward the little finger, and close
# up from the sculpt's spread
RELAX = {
    'palm': (0, 0, 0),
    'index1': (D(20), D(8), 0), 'index2': (D(30), 0, 0), 'index3': (D(14), 0, 0),
    'middle1': (D(25), D(1), 0), 'middle2': (D(36), 0, 0), 'middle3': (D(17), 0, 0),
    'ring1': (D(30), D(-5), 0), 'ring2': (D(40), 0, 0), 'ring3': (D(20), 0, 0),
    'little1': (D(35), D(-11), 0), 'little2': (D(44), 0, 0), 'little3': (D(22), 0, 0),
    'thumb1': (D(18), D(20), D(-12)), 'thumb2': (D(12), 0, 0), 'thumb3': (D(16), 0, 0),
}
GRIP = {
    'palm': (0, 0, 0),
    'index1': (D(55), D(8), 0), 'index2': (D(72), 0, 0), 'index3': (D(36), 0, 0),
    'middle1': (D(62), D(1), 0), 'middle2': (D(78), 0, 0), 'middle3': (D(38), 0, 0),
    'ring1': (D(66), D(-5), 0), 'ring2': (D(80), 0, 0), 'ring3': (D(40), 0, 0),
    'little1': (D(70), D(-11), 0), 'little2': (D(80), 0, 0), 'little3': (D(40), 0, 0),
    'thumb1': (D(34), D(26), D(-22)), 'thumb2': (D(22), 0, 0), 'thumb3': (D(26), 0, 0),
}
poses = [pose(RELAX), pose(GRIP)]
np.savez(OUT + '.npz', P=P, W=W, I=I, VI=VI, UV=UVo, relax=poses[0], grip=poses[1])

# 'HAND': nv, ni, npose; positions f32 + normals int16 per pose; uv u16; idx u16
with open(OUT, 'wb') as f:
    nvo = len(VI)
    f.write(struct.pack('<4I', 0x444E4148, nvo, I.size, len(poses)))
    for Pp in poses:
        f.write(Pp[VI].astype(np.float32).tobytes())
        f.write((np.clip(normals(Pp), -1, 1) * 32767).astype(np.int16).tobytes())
    f.write((np.clip(UVo, 0, 1) * 65535).round().astype(np.uint16).tobytes())
    f.write(I.astype(np.uint16).tobytes())
print('wrote', OUT)
