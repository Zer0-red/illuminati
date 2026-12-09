# Re-poses the rigged glove (the rest shape and bone weights that
# build_hands.py saves beside its output as OUT.npz, kept here as
# hand_rig.npz) and writes hand.bin with every pose the game uses: the hands
# are drawn as morph targets between them, so a gesturing hand opens, closes
# and pinches instead of holding one shape.
#
#   python3 hand_poses.py hand_rig.npz ../../public/assets/humans/hand.bin [--npz]
#
# (--npz also writes every pose beside it, OUT.npz, for viewing in Blender)
#
# Pose 0 relaxed (the base), 1 closed as if holding something, 2 open (palm
# shown, fingers long and a little apart), 3 the orator's pinch (thumb and
# forefinger tips together, the other fingers curled loosely behind).
# The frame and the joints are build_hands.py's: the wrist at the origin, the
# fingers along -z, the thumb toward +x, the palm toward +y (a right hand).
import sys, struct, math
import numpy as np

SRC, OUT = sys.argv[1], sys.argv[2]
d = np.load(SRC)
P, W, I, VI, UVo = d['P'], d['W'], d['I'], d['VI'], d['UV']

PALM = np.array([0, 1.0, 0])
F = {
    'index':  dict(mcp=(0.039, 0.0, -0.104), tip=(0.0537, 0.004, -0.1898)),
    'middle': dict(mcp=(0.0135, 0.0, -0.104), tip=(0.0183, 0.004, -0.2049)),
    'ring':   dict(mcp=(-0.0075, 0.0, -0.103), tip=(-0.012, 0.009, -0.1938)),
    'little': dict(mcp=(-0.035, 0.004, -0.1), tip=(-0.0507, 0.012, -0.1665)),
}
bones = [('palm', (0, 0, 0.03), (0, 0, -0.06), None)]
for n, f in F.items():
    mcp, tip = np.array(f['mcp']), np.array(f['tip'])
    pip = mcp + (tip - mcp) * 0.47
    dip = mcp + (tip - mcp) * 0.76
    bones += [(n + '1', mcp, pip, 'palm'), (n + '2', pip, dip, n + '1'), (n + '3', dip, tip, n + '2')]
TH = dict(cmc=np.array([0.033, 0.012, -0.03]), mcp=np.array([0.063, 0.02, -0.071]), tip=np.array([0.0949, 0.0264, -0.1084]))
TH['ip'] = TH['mcp'] + (TH['tip'] - TH['mcp']) * 0.55
bones += [('thumb1', TH['cmc'], TH['mcp'], 'palm'), ('thumb2', TH['mcp'], TH['ip'], 'thumb1'), ('thumb3', TH['ip'], TH['tip'], 'thumb2')]
names = [b[0] for b in bones]
assert W.shape[1] == len(names)


def rot(axis, ang):
    a = axis / np.linalg.norm(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


def pose(angles):
    """angles: bone -> (flex, spread, twist) in radians. Returns posed positions."""
    M = {}
    for name, h, t, p in bones:
        h = np.array(h, float); t = np.array(t, float)
        flex, spread, twist = angles.get(name, (0, 0, 0))
        dd = t - h; dd /= np.linalg.norm(dd)
        if name.startswith('thumb'):
            # the thumb folds across the palm, about an axis in the palm's plane
            ax = np.cross(dd, PALM) * 0.6 + np.array([0, 0, -1.0]) * 0.4
        else:
            ax = np.cross(dd, PALM)
        R = rot(ax, flex) @ rot(PALM, spread) @ rot(dd, twist)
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
# (as build_hands.py) relaxed: the fingers curl a little more toward the
# little finger, and close up from the sculpt's spread
RELAX = {
    'index1': (D(20), D(8), 0), 'index2': (D(30), 0, 0), 'index3': (D(14), 0, 0),
    'middle1': (D(25), D(1), 0), 'middle2': (D(36), 0, 0), 'middle3': (D(17), 0, 0),
    'ring1': (D(30), D(-5), 0), 'ring2': (D(40), 0, 0), 'ring3': (D(20), 0, 0),
    'little1': (D(35), D(-11), 0), 'little2': (D(44), 0, 0), 'little3': (D(22), 0, 0),
    'thumb1': (D(18), D(20), D(-12)), 'thumb2': (D(12), 0, 0), 'thumb3': (D(16), 0, 0),
}
GRIP = {
    'index1': (D(55), D(8), 0), 'index2': (D(72), 0, 0), 'index3': (D(36), 0, 0),
    'middle1': (D(62), D(1), 0), 'middle2': (D(78), 0, 0), 'middle3': (D(38), 0, 0),
    'ring1': (D(66), D(-5), 0), 'ring2': (D(80), 0, 0), 'ring3': (D(40), 0, 0),
    'little1': (D(70), D(-11), 0), 'little2': (D(80), 0, 0), 'little3': (D(40), 0, 0),
    'thumb1': (D(34), D(26), D(-22)), 'thumb2': (D(22), 0, 0), 'thumb3': (D(26), 0, 0),
}
# shown: long, a little apart, never quite straight (a hand held open
# without effort keeps a soft curve, more of it toward the little finger:
# each finger a step more curled than the one before, so that they fan and
# stand apart in depth; held all but straight and in one plane, the gloved
# hand in conversation read as a mitten). The fingers drawn in toward the
# middle one, nearly as close as at rest: left at the sculpt's own spread,
# the five stood apart like a fork's tines, and a dark glove held up before
# a bodice read as a spider or a claw
OPEN = {
    'index1': (D(8), D(6), 0), 'index2': (D(12), 0, 0), 'index3': (D(7), 0, 0),
    'middle1': (D(13), D(1), 0), 'middle2': (D(17), 0, 0), 'middle3': (D(9), 0, 0),
    'ring1': (D(19), D(-4), 0), 'ring2': (D(23), 0, 0), 'ring3': (D(12), 0, 0),
    'little1': (D(26), D(-9), 0), 'little2': (D(28), 0, 0), 'little3': (D(14), 0, 0),
    'thumb1': (D(4), D(28), D(-8)), 'thumb2': (D(5), 0, 0), 'thumb3': (D(9), 0, 0),
}
# the orator's pinch: thumb and forefinger meet at their tips, the others
# fall away behind in a loose curl
PINCH = {
    'index1': (D(42), D(10), 0), 'index2': (D(64), 0, 0), 'index3': (D(13), 0, 0),
    'middle1': (D(34), D(2), 0), 'middle2': (D(46), 0, 0), 'middle3': (D(22), 0, 0),
    'ring1': (D(40), D(-4), 0), 'ring2': (D(52), 0, 0), 'ring3': (D(26), 0, 0),
    'little1': (D(46), D(-9), 0), 'little2': (D(56), 0, 0), 'little3': (D(28), 0, 0),
    # (the thumb's angles solved for the tips to meet)
    'thumb1': (D(18), D(34), D(-50)), 'thumb2': (D(16), 0, 0), 'thumb3': (D(18), 0, 0),
}
NAMES = ['relax', 'grip', 'open', 'pinch']
poses = [pose(RELAX), pose(GRIP), pose(OPEN), pose(PINCH)]

# where the pinch's two tips are, for tuning it by eye and by number
it = np.array(F['index']['tip']); tt = TH['tip']
iT = np.argmin(np.linalg.norm(P - it, axis=1)); tT = np.argmin(np.linalg.norm(P - tt, axis=1))
print('pinch gap (m):', float(np.linalg.norm(poses[3][iT] - poses[3][tT])))

if '--npz' in sys.argv:
    np.savez(OUT + '.npz', P=P, W=W, I=I, VI=VI, UV=UVo, **dict(zip(NAMES, poses)))
# 'HAND': nv, ni, npose; positions f32 + normals int16 per pose; uv u16; idx u16
with open(OUT, 'wb') as f:
    nvo = len(VI)
    f.write(struct.pack('<4I', 0x444E4148, nvo, I.size, len(poses)))
    for Pp in poses:
        f.write(Pp[VI].astype(np.float32).tobytes())
        f.write((np.clip(normals(Pp), -1, 1) * 32767).astype(np.int16).tobytes())
    f.write((np.clip(UVo, 0, 1) * 65535).round().astype(np.uint16).tobytes())
    f.write(I.astype(np.uint16).tobytes())
print('wrote', OUT, len(poses), 'poses')
