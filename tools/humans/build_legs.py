# The gentleman's legs, from the CC0 realistic male body (Blender Studio's
# "Human Base Meshes"): the sculpt is cut below the waist, scaled to the
# figures' height, straightened so each leg hangs plumb from its hip, and
# skinned to the game's leg joints (hip, knee, ankle, with the pelvis above).
# Over it are cut the clothes: breeches from the waist to just below the knee,
# closed there by a band; silk stockings over the calf and the instep; and
# shoes of soft black leather on a stacked heel, with a buckle.
#
#   blender -b human_base_meshes_bundle.blend --python build_legs.py -- OUT.bin
#
# Written in the game's frame (y up, the figure facing +z, its left at +x),
# one vertex buffer with four index ranges (stockings, breeches, shoes, the
# soles and heels), and a JSON header with the joints. See src/assets.js.
import bpy, bmesh, sys, struct, json, math
import numpy as np
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
EYE_Y = 1.644  # where the figures' eyes have always been

src = bpy.data.objects['GEO-body_male_realistic']
for m in src.modifiers:
    if m.type == 'MULTIRES':
        m.levels = 1
dg = bpy.context.evaluated_depsgraph_get()
me = bpy.data.meshes.new_from_object(src.evaluated_get(dg))
mw = src.matrix_world.copy()
eyes = [bpy.data.objects['GEO-body_male_realistic.eye.' + s].matrix_world @ Vector(np.mean([v.co for v in bpy.data.objects['GEO-body_male_realistic.eye.' + s].data.vertices], axis=0)) for s in 'LR']
cx = (eyes[0].x + eyes[1].x) / 2
S = EYE_Y / ((eyes[0].z + eyes[1].z) / 2)

bm = bmesh.new()
bm.from_mesh(me)
bm.transform(mw)
# to the game's frame: x across (the figure's left +x), y up, z forward
for v in bm.verts:
    x, y, z = v.co
    v.co = Vector(((x - cx) * S, z * S, -y * S))
bm.verts.ensure_lookup_table()
P = np.array([v.co[:] for v in bm.verts])

# below the waist, the legs only (the hands of the A-pose hang beside them)
WAIST = 1.04
keep = (P[:, 1] < WAIST) & (np.abs(P[:, 0]) < 0.235)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(keep[v.index] for v in f.verts)], context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.verts.ensure_lookup_table()
bm.verts.index_update()
P = np.array([v.co[:] for v in bm.verts])


def ring(side, y, h=0.008):
    sel = (np.abs(P[:, 1] - y) < h) & (P[:, 0] * side > 0.02)
    return P[sel].mean(axis=0)


# the joints: the centres of the leg's sections at the ankle, the knee and
# up the thigh, the hip on the line through the last two
J = {}
for side, name in ((1, 'L'), (-1, 'R')):
    ankle = ring(side, 0.105)
    ankle[1] = 0.082
    knee = ring(side, 0.49)
    thigh = ring(side, 0.74)
    d = (thigh - knee) / np.linalg.norm(thigh - knee)
    hip = knee + d * ((0.905 - knee[1]) / d[1])
    J[name] = dict(hip=hip, knee=knee, ankle=ankle)
    print('joints', name, hip, knee, ankle)

thighL = float(np.mean([np.linalg.norm(J[s]['hip'] - J[s]['knee']) for s in 'LR']))
shinL = float(np.mean([np.linalg.norm(J[s]['knee'] - J[s]['ankle']) for s in 'LR']))
ankY = 0.082
hipX = float(np.mean([abs(J[s]['hip'][0]) for s in 'LR']))


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# Weights, on the sculpt as it stands: 0 pelvis, then thigh, shin, foot for
# the left leg (1-3) and the right (4-6). The knee blends over 10 cm, the
# ankle over 5, and the hip into the pelvis over the seat; at the fork the
# two thighs share.
N = len(P)
W = np.zeros((N, 7))
for side, name, base in ((1, 'L', 1), (-1, 'R', 4)):
    j = J[name]
    k = sm(-0.02, 0.02, P[:, 0] * side)  # this side of the fork
    y = P[:, 1]
    foot = sm(j['ankle'][1] + 0.035, j['ankle'][1] - 0.02, y)
    thigh = sm(j['knee'][1] - 0.045, j['knee'][1] + 0.055, y)
    pel = sm(j['hip'][1] - 0.12, j['hip'][1] + 0.06, y)
    leg = 1 - pel
    W[:, base + 2] += k * leg * foot
    W[:, base + 1] += k * leg * (1 - foot) * (1 - thigh)
    W[:, base] += k * leg * (1 - foot) * thigh
    W[:, 0] += k * pel
W /= W.sum(axis=1, keepdims=True)

# Straighten: each leg's bones turned plumb about their joints and set at the
# game's joints (the hip above the knee above the ankle, at hipX), blended
# by the weights, as the game's skinning will.
def rot_to(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = np.dot(a, b)
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1 / (1 + c))


T = [None] * 7
T[0] = (np.eye(3), np.zeros(3), np.zeros(3))  # (R, from, to): p -> R (p - from) + to
for side, name, base in ((1, 'L', 1), (-1, 'R', 4)):
    j = J[name]
    th = np.array([side * hipX, ankY + shinL + thighL, 0.0])
    tk = np.array([side * hipX, ankY + shinL, 0.0])
    ta = np.array([side * hipX, ankY, 0.0])
    down = np.array([0.0, -1.0, 0.0])
    T[base] = (rot_to(j['knee'] - j['hip'], down), j['hip'], th)
    T[base + 1] = (rot_to(j['ankle'] - j['knee'], down), j['knee'], tk)
    # the foot keeps its own lie, carried to the new ankle
    T[base + 2] = (np.eye(3), j['ankle'], ta)
    print('target', name, th, tk, ta)
Q = np.zeros_like(P)
for b in range(7):
    R, f, t = T[b]
    Q += W[:, b:b + 1] * ((P - f) @ R.T + t)
for i, v in enumerate(bm.verts):
    v.co = Vector(Q[i])
bm.normal_update()
P = Q

# ---- the clothes
kneeY = ankY + shinL
HEM = kneeY - 0.062           # the breeches close just below the knee
BAND = 0.03                   # with a band of the cloth, buckled outside
uvl = bm.loops.layers.uv.active


# the shoe's opening: from the back of the heel, low, rising over the instep
def opening(p):
    return p[1] - (0.066 + 0.3 * (p[2] + 0.06))


# cut the surface cleanly along each edge before it is divided
def bisect(co, no):
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)


bisect((0, HEM, 0), (0, 1, 0))
bisect((0, HEM - BAND, 0), (0, 1, 0))
on = np.array([0.0, 1.0, -0.3]); on /= np.linalg.norm(on)
bisect((0, 0.066, -0.06), tuple(on))
bm.verts.ensure_lookup_table(); bm.verts.index_update(); bm.faces.ensure_lookup_table()
bm.normal_update()
P = np.array([v.co[:] for v in bm.verts])

# weights again, now on the straightened legs with their joints plumb.
# Inside the shoe everything goes with the foot, rigid as the leather is; the
# ankle bends just above the rim.
def footW(Q):
    inside = sm(0.012, -0.004, Q[:, 1] - (0.066 + 0.3 * (Q[:, 2] + 0.06)))
    return np.maximum(sm(ankY + 0.035, ankY - 0.02, Q[:, 1]), inside * sm(ankY + 0.06, ankY + 0.01, Q[:, 1]))


N = len(P)
W = np.zeros((N, 7))
for side, base in ((1, 1), (-1, 4)):
    k = sm(-0.02, 0.02, P[:, 0] * side)
    y = P[:, 1]
    foot = footW(P)
    thigh = sm(kneeY - 0.045, kneeY + 0.055, y)
    pel = sm(ankY + shinL + thighL - 0.12, ankY + shinL + thighL + 0.06, y)
    leg = 1 - pel
    W[:, base + 2] += k * leg * foot
    W[:, base + 1] += k * leg * (1 - foot) * (1 - thigh)
    W[:, base] += k * leg * (1 - foot) * thigh
    W[:, 0] += k * pel
W /= W.sum(axis=1, keepdims=True)

groups = {'stocking': [], 'breeches': [], 'band': [], 'shoe': []}
for f in bm.faces:
    c = np.array(f.calc_center_median()[:])
    if c[1] > HEM:
        groups['breeches'].append(f)
    elif c[1] > HEM - BAND:
        groups['band'].append(f)
        groups['stocking'].append(f)   # the stocking runs on up under the band
    elif opening(c) < 0:
        groups['shoe'].append(f)       # measured for the last, below
        groups['stocking'].append(f)   # and the stocking goes on under it
    else:
        groups['stocking'].append(f)


def taubin(pos, tris, mask, it=20, lam=0.55, mu=-0.58):
    adj = [set() for _ in range(len(pos))]
    for a, b, c in tris:
        adj[a] |= {b, c}; adj[b] |= {a, c}; adj[c] |= {a, b}
    # the open rim stays where it was cut
    edges = {}
    for a, b, c in tris:
        for e in ((a, b), (b, c), (c, a)):
            k = tuple(sorted(e)); edges[k] = edges.get(k, 0) + 1
    rim = np.zeros(len(pos), bool)
    for (a, b), n in edges.items():
        if n == 1: rim[a] = rim[b] = True
    m = (mask * (~rim))[:, None]
    nb = [list(n) for n in adj]
    for _ in range(it):
        for f in (lam, mu):
            avg = np.array([pos[n].mean(axis=0) if n else pos[i] for i, n in enumerate(nb)])
            pos = pos + f * m * (avg - pos)
    return pos


# Each garment its own copy of the surface, pushed out along the normals:
# the stockings a skin's thickness, the breeches the cloth and the ease of a
# cut that sits off the leg, more over the seat and the thigh than the knee.
OFF = {'stocking': 0.0012, 'breeches': 0.009, 'band': 0.0115, 'shoe': 0.0035}
parts = {}
for name, faces in groups.items():
    idx = sorted({v.index for f in faces for v in f.verts})
    remap = {o: n for n, o in enumerate(idx)}
    pos = np.array([P[i] for i in idx])
    nrm = np.array([bm.verts[i].normal[:] for i in idx])
    y = pos[:, 1]
    off = np.full(len(idx), OFF[name])
    if name == 'breeches':
        off += 0.007 * sm(HEM + 0.04, HEM + 0.3, y) + 0.01 * sm(0.72, 0.95, y) * sm(0.0, -0.07, pos[:, 2])
    pos = pos + nrm * off[:, None]
    uv = np.zeros((len(idx), 2))
    for f in faces:
        for l in f.loops:
            uv[remap[l.vert.index]] = l[uvl].uv[:]
    tris = []
    for f in faces:
        vs = [remap[v.index] for v in f.verts]
        for k in range(1, len(vs) - 1):
            tris.append((vs[0], vs[k], vs[k + 1]))
    tris = np.array(tris)
    if name == 'breeches':
        # cloth bridges the fork and the hollows of the hip instead of
        # following the body into them
        fork = sm(0.11, 0.03, np.abs(pos[:, 0])) * sm(0.56, 0.7, y) * sm(1.0, 0.88, y)
        hollow = sm(0.8, 0.9, y)
        # plain Laplacian steps: they fill a hollow rather than keep it
        pos = taubin(pos, tris, np.clip(fork * 1.0 + hollow * 0.4, 0, 1), it=60, lam=0.5, mu=0.0)
    parts[name] = dict(pos=pos, uv=uv, w=W[idx], tris=tris, src=np.array(idx), nrm=nrm)

# The shoe, made on a last: a smooth closed form lofted along the foot from
# its sections. Each section is the outline of the foot there (its convex
# hull, pressed flat to the floor beneath), a little proud of the stocking;
# the outlines are smoothed along the length and rounded off over the toe and
# the back of the heel. The opening and the line of the sole are then cut as
# clean planes, and the whole is lifted at the back onto a stacked heel, the
# foot inside tilted with it.
HEEL = 0.024
SOLE = 0.010
EASE = 0.0045   # leather and lining over the stocking


def lift(p):
    return HEEL * sm(0.07, -0.03, p[:, 2]) * sm(ankY + 0.06, ankY - 0.01, p[:, 1])


def hull2d(pts):
    pts = sorted(set(map(tuple, np.round(pts, 6))))
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    for q in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0: up.pop()
        up.append(q)
    return np.array(lo[:-1] + up[:-1])


def radii(hull, c, ang):
    # where each ray from c leaves the convex outline
    d = np.stack([np.cos(ang), np.sin(ang)], 1)
    p, q = hull, np.roll(hull, -1, axis=0)
    e = q - p
    out = np.full(len(ang), 1e9)
    for k in range(len(p)):
        # c + t d = p + s e
        den = d[:, 0] * (-e[k, 1]) - d[:, 1] * (-e[k, 0])
        ok = np.abs(den) > 1e-12
        rx, ry = p[k, 0] - c[0], p[k, 1] - c[1]
        t = (rx * (-e[k, 1]) - ry * (-e[k, 0])) / np.where(ok, den, 1)
        u = (d[:, 0] * ry - d[:, 1] * rx) / np.where(ok, den, 1)
        hit = ok & (t > 0) & (u >= -1e-6) & (u <= 1 + 1e-6)
        out = np.where(hit, np.minimum(out, t), out)
    return out


def gauss(a, sig, axis=0):
    n = int(3 * sig) + 1
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sig) ** 2); k /= k.sum()
    pad = [(0, 0)] * a.ndim; pad[axis] = (n, n)
    ap = np.pad(a, pad, mode='edge')
    return np.apply_along_axis(lambda v: np.convolve(v, k, mode='valid'), axis, ap)


foot_pts = parts['shoe']['pos'] - parts['shoe']['nrm'] * OFF['shoe'] if 'nrm' in parts['shoe'] else parts['shoe']['pos']
NA, NS, CAP_T, CAP_H = 56, 44, 7, 6
sb = bmesh.new()
for side, base in ((1, 1), (-1, 4)):
    F = foot_pts[foot_pts[:, 0] * side > 0]
    F = F[F[:, 1] < 0.15]
    z0, z1 = F[:, 2].min(), F[:, 2].max()
    zs = np.linspace(z0 + 0.012, z1 - 0.014, NS)
    win = (zs[1] - zs[0]) * 1.2
    ang = np.linspace(0, 2 * np.pi, NA, endpoint=False) - np.pi / 2  # from the floor round the outside
    R, C = [], []
    for z in zs:
        q = F[np.abs(F[:, 2] - z) < win][:, :2]
        q = np.concatenate([q, np.stack([q[:, 0], np.zeros(len(q))], 1)])
        h = hull2d(q)
        c = np.array([h[:, 0].mean(), 0.42 * h[:, 1].max()])
        R.append(radii(h, c, ang)); C.append(c)
    R, C = np.array(R), np.array(C)
    R = gauss(gauss(R, 1.6, 0), 1.2, 1) + EASE
    C = gauss(C, 2.0, 0)
    def section(i, sx=1.0, sy=1.0, dz=0.0):
        pts = np.stack([C[i, 0] + np.cos(ang) * R[i] * sx, C[i, 1] + np.sin(ang) * R[i] * sy], 1)
        return pts, zs[i] + dz
    # the heel rounded off behind, the toe in front
    # (the toe of a gentleman's shoe of the 1760s is rounded but square,
    # keeping its width almost to the end; the heel is round)
    rings = []
    for k in range(CAP_H, 0, -1):
        th = (k / CAP_H) * (np.pi / 2) * 0.96
        rings.append((0, np.cos(th), np.cos(th), -0.016 * np.sin(th)))
    for i in range(NS):
        rings.append((i, 1.0, 1.0, 0.0))
    for k in range(1, CAP_T + 1):
        th = (k / CAP_T) * (np.pi / 2) * 0.96
        rings.append((NS - 1, np.cos(th) ** 0.3, np.cos(th) ** 0.8, 0.017 * np.sin(th)))
    vs = []
    for i, sx, sy, dz in rings:
        pts, z = section(i, sx, sy, dz)
        sc = min(sx, sy)
        # the toe's end lies low, near the floor, not at the middle of the section
        if sc < 1.0:
            pts[:, 1] *= 0.55 + 0.45 * sc
        ring_v = []
        for x, y in pts:
            ring_v.append(sb.verts.new((x, max(y, 0.0), z)))
        vs.append(ring_v)
    tip_b = sb.verts.new((C[0, 0], C[0, 1] * 0.55, zs[0] - 0.016))
    tip_f = sb.verts.new((C[-1, 0], C[-1, 1] * 0.55, zs[-1] + 0.017))
    for r0, r1 in zip(vs, vs[1:]):
        for a in range(NA):
            b = (a + 1) % NA
            sb.faces.new((r0[a], r0[b], r1[b], r1[a]))
    for a in range(NA):
        b = (a + 1) % NA
        sb.faces.new((tip_b, vs[0][b], vs[0][a]))
        sb.faces.new((tip_f, vs[-1][a], vs[-1][b]))
bmesh.ops.recalc_face_normals(sb, faces=sb.faces)


def sbisect(co, no):
    geom = list(sb.verts) + list(sb.edges) + list(sb.faces)
    return bmesh.ops.bisect_plane(sb, geom=geom, plane_co=co, plane_no=no, dist=1e-6)


sbisect((0, 0.066, -0.06), tuple(on))
bmesh.ops.delete(sb, geom=[f for f in sb.faces if opening(np.array(f.calc_center_median()[:])) > 0], context='FACES')
sbisect((0, SOLE, 0), (0, 1, 0))
bmesh.ops.delete(sb, geom=[v for v in sb.verts if not v.link_faces], context='VERTS')
sb.verts.ensure_lookup_table(); sb.verts.index_update()
spos = np.array([v.co[:] for v in sb.verts])
# leather grain runs round the shoe and along it
suv = np.stack([np.arctan2(spos[:, 1] - 0.03, spos[:, 0] - np.sign(spos[:, 0]) * hipX) / (2 * np.pi) + 0.5,
                spos[:, 2] * 3.0], 1)
up, lo = [], []
for f in sb.faces:
    vi = [v.index for v in f.verts]
    tri = [(vi[0], vi[k], vi[k + 1]) for k in range(1, len(vi) - 1)]
    (lo if f.calc_center_median().y < SOLE else up).extend(tri)
# the same weights as the stocking beneath: the foot, blending to the shin
# near the top at the back
sw = np.zeros((len(spos), 7))
for side, base in ((1, 1), (-1, 4)):
    k = (spos[:, 0] * side > 0).astype(float)
    foot = footW(spos)
    sw[:, base + 2] += k * foot
    sw[:, base + 1] += k * (1 - foot)
ls = lift(spos)
st = parts['stocking']['pos']
st[:, 1] += lift(st)
spos[:, 1] += ls
# the sole stands a little proud of the upper all round (a welt)
rel = spos[:, 1] - ls
for side in (1, -1):
    m = (spos[:, 0] * side > 0) & (rel < SOLE + 1e-5)
    cxz = spos[m][:, [0, 2]].mean(axis=0)
    w = 1 + 0.03 * (1 - np.clip(rel[m] / SOLE, 0, 1))
    spos[np.where(m)[0][:, None], [0, 2]] = cxz + (spos[m][:, [0, 2]] - cxz) * w[:, None]
del parts['shoe']
parts['shoe'] = dict(pos=spos, uv=suv, w=sw, tris=np.array(up))
parts['sole'] = dict(pos=spos.copy(), uv=suv, w=sw, tris=np.array(lo))

# and under the back of it, a stacked heel down to the floor
heel_pos, heel_tri, heel_b = [], [], []
for side, base in ((1, 3), (-1, 6)):
    m = (spos[:, 0] * side > 0) & (rel < 0.002)
    foot = spos[m][:, [0, 2]]
    back = foot[foot[:, 1] < foot[:, 1].min() + 0.068]
    hull = hull2d(back)
    c = hull.mean(axis=0)
    hull = c + (hull - c) * np.array([0.9, 0.95])
    o = len(heel_pos)
    n = len(hull)
    for x, z in hull:
        top = HEEL * sm(0.07, -0.03, np.array([z]))[0] + 0.003
        heel_pos += [(x, 0.0, z), (x, 0.004, z), (x, top, z)]
    for k in range(n):
        a, b = o + 3 * k, o + 3 * ((k + 1) % n)
        heel_tri += [(a, b, a + 1), (b, b + 1, a + 1), (a + 1, b + 1, a + 2), (b + 1, b + 2, a + 2)]
    cb = len(heel_pos); heel_pos.append((c[0], 0.0, c[1]))
    for k in range(n):
        a, b = o + 3 * k, o + 3 * ((k + 1) % n)
        heel_tri.append((cb, b, a))
    heel_b += [base] * (len(heel_pos) - o)
heel_pos = np.array(heel_pos)
Wh = np.zeros((len(heel_pos), 7)); Wh[np.arange(len(heel_pos)), heel_b] = 1
parts['heel'] = dict(pos=heel_pos, uv=np.zeros((len(heel_pos), 2)), w=Wh, tris=np.array(heel_tri))

# ---- surfaces: every part its own vertices (unused ones dropped), mapped
# round the limb in metres (a unit of the map is 25 cm, as on the coat), the
# seam of the map at the back of the leg, where a stocking's seam runs, and
# under the foot; a triangle across it gets its own copies of the vertices
UNIT = 0.25


def compact(pt):
    used = np.unique(pt['tris'])
    remap = np.full(len(pt['pos']), -1); remap[used] = np.arange(len(used))
    for k in ('pos', 'uv', 'w'):
        pt[k] = pt[k][used]
    pt['tris'] = remap[pt['tris']]


def wrap_uv(pt, theta, radius, along):
    # theta in (-pi, pi], the seam at +-pi
    pos, w, tris = list(pt['pos']), list(pt['w']), pt['tris'].copy()
    th, r, v = list(theta), list(radius), list(along)
    dup = {}
    for t in range(len(tris)):
        a = np.array([th[i] for i in tris[t]])
        if a.max() - a.min() > np.pi:
            for k in range(3):
                i = tris[t, k]
                if th[i] < 0:
                    if i not in dup:
                        dup[i] = len(pos)
                        pos.append(pos[i]); w.append(w[i]); th.append(th[i] + 2 * np.pi); r.append(r[i]); v.append(v[i])
                    tris[t, k] = dup[i]
    pt['pos'], pt['w'], pt['tris'] = np.array(pos), np.array(w), tris
    pt['uv'] = np.stack([np.array(th) * np.array(r) / UNIT, np.array(v) / UNIT], 1)


for name in parts:
    compact(parts[name])
for name in ('stocking', 'breeches', 'band'):
    pt = parts[name]
    q = pt['pos']
    side = np.where(q[:, 0] >= 0, 1.0, -1.0)
    dx, dz = q[:, 0] - side * hipX, q[:, 2]
    # the radius of the limb at each height, so the map is not sheared
    rr = np.hypot(dx, dz)
    ys = np.linspace(q[:, 1].min(), q[:, 1].max(), 60)
    rm = np.array([rr[np.abs(q[:, 1] - y) < 0.02].mean() if (np.abs(q[:, 1] - y) < 0.02).any() else 0.06 for y in ys])
    rad = np.interp(q[:, 1], ys, rm)
    # (each leg mapped the same way round, the outside to the outside)
    wrap_uv(pt, np.arctan2(dx * side, dz), rad, q[:, 1])
for name in ('shoe', 'sole'):
    pt = parts[name]
    q = pt['pos']
    side = np.where(q[:, 0] >= 0, 1.0, -1.0)
    wrap_uv(pt, np.arctan2((q[:, 0] - side * hipX) * side, q[:, 1] - 0.035), np.full(len(q), 0.042), q[:, 2])


def vnormals(pt):
    q, t = pt['pos'], pt['tris']
    fn = np.cross(q[t[:, 1]] - q[t[:, 0]], q[t[:, 2]] - q[t[:, 0]])
    n = np.zeros_like(q)
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# where the buckles go: on the vamp just in front of the opening, and on the
# outside of each knee band
fit = []
sp, sn = parts['shoe']['pos'], vnormals(parts['shoe'])
# the opening's rim: the edges of the upper that no other triangle shares
ec = {}
for t in parts['shoe']['tris']:
    for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
        k = tuple(sorted(e)); ec[k] = ec.get(k, 0) + 1
edge = np.zeros(len(sp), bool)
for (a_, b_), n_ in ec.items():
    if n_ == 1: edge[a_] = edge[b_] = True
bp, bn = parts['band']['pos'], vnormals(parts['band'])
for side in (1, -1):
    m = sp[:, 0] * side > 0
    rim = sp[m & edge & (sp[:, 1] > 0.05)]
    front = rim[rim[:, 2].argmax()]
    zq = front[2] + 0.017
    near = np.where(m & (np.abs(sp[:, 2] - zq) < 0.004))[0]
    top = near[sp[near, 1].argmax()]
    mid = HEM - BAND / 2
    mb = np.where((bp[:, 0] * side > 0) & (np.abs(bp[:, 1] - mid) < 0.006))[0]
    out = mb[(bp[mb, 0] * side).argmax()]
    fit.append(dict(side=side, shoe=sp[top].round(5).tolist(), shoeN=sn[top].round(4).tolist(),
                    knee=bp[out].round(5).tolist(), kneeN=bn[out].round(4).tolist()))

# ---- write: one buffer, the parts after one another
order = ['stocking', 'breeches', 'band', 'shoe', 'sole', 'heel']
pos, uv, ws, idx, ranges = [], [], [], [], []
base = 0
for name in order:
    p = parts[name]
    start = sum(len(t) for t in idx) * 3
    pos.append(p['pos']); uv.append(p['uv']); ws.append(p['w'])
    idx.append(p['tris'] + base)
    ranges.append(dict(name=name, start=start, count=len(p['tris']) * 3))
    base += len(p['pos'])
pos = np.concatenate(pos).astype(np.float32)
uv = np.concatenate(uv).astype(np.float32)
ws = np.concatenate(ws)
idx = np.concatenate(idx).astype(np.uint32)
# four strongest influences per vertex
order4 = np.argsort(-ws, axis=1)[:, :4]
w4 = np.take_along_axis(ws, order4, axis=1)
w4 /= w4.sum(axis=1, keepdims=True)
head = dict(vertices=len(pos), indices=int(idx.size), ranges=ranges,
            joints=dict(hipX=hipX, thigh=thighL, shin=shinL, ankle=ankY), buckles=fit)
hb = json.dumps(head).encode()
hb += b' ' * ((4 - len(hb) % 4) % 4)
with open(OUT, 'wb') as fo:
    fo.write(struct.pack('<I', len(hb)))
    fo.write(hb)
    fo.write(pos.tobytes())
    fo.write(uv.tobytes())
    fo.write(order4.astype(np.uint8).tobytes())
    fo.write(w4.astype(np.float32).tobytes())
    fo.write(idx.tobytes())
print('wrote', OUT, head)
