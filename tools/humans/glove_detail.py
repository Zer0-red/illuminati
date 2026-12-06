# Bakes the kid gloves' fine detail into the hand sculpt's own UV layout
# (hand.bin, from build_hands.py), as a tangent-space normal map in UV space
# with a third channel for the shading:
#
#   - the three "points" sewn down the back of the hand, raised cords of
#     silk chain stitch from the wrist toward the knuckles, fanning a little;
#   - creases across every joint. Where they fall is read from the sculpt's
#     two poses: the leather crumples where a finger bends, and the bend is
#     where the rotation that carries the relaxed hand into the closed one
#     changes along the surface. The creases follow the level lines of that
#     rotation, so they run across the finger at each knuckle and are
#     crowded where the bend is sharpest;
#   - soft rings of crinkles at the wrist, and the faint unevenness of
#     leather that has been worn.
#
#   python3 glove_detail.py hand.bin glove_detail.webp
#
# R, G: the normal's tilt along +u and +v (0.5 flat); B: 0.5 plain leather,
# above it the stitched silk of the points, below it the creases' shadow.
import struct, sys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
S = 1024
K = 0.86  # the game's scale for the sculpt (assets.js handPoses)

b = open(SRC, 'rb').read()
magic, nv, ni, npose = struct.unpack('<4I', b[:16])
assert magic == 0x444E4148
o = 16
poses = []
for _ in range(npose):
    P = np.frombuffer(b, '<f4', nv * 3, o).reshape(-1, 3).astype(np.float64); o += nv * 12
    N = np.frombuffer(b, '<i2', nv * 3, o).reshape(-1, 3) / 32767.0; o += nv * 6
    # into the game's frame: fingers down -y, the back of the hand toward +z
    poses.append((np.stack([K * P[:, 0], K * P[:, 2], -K * P[:, 1]], 1), np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1)))
UV = np.frombuffer(b, '<u2', nv * 2, o).reshape(-1, 2) / 65535.0; o += nv * 4
TRI = np.frombuffer(b, '<u2', ni, o).reshape(-1, 3).astype(np.int64)
P0, N0 = poses[0]
P1 = poses[-1][0]

# ---- how far each triangle turns between the relaxed and the closed hand
def frames(P):
    a, b_, c = P[TRI[:, 0]], P[TRI[:, 1]], P[TRI[:, 2]]
    e1 = b_ - a
    n = np.cross(e1, c - a)
    area = np.linalg.norm(n, axis=1) / 2
    e1 /= np.linalg.norm(e1, axis=1, keepdims=True) + 1e-12
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    e2 = np.cross(n, e1)
    return np.stack([e1, e2, n], 2), area

F0, area = frames(P0)
F1, _ = frames(P1)
R = np.einsum('tij,tkj->tik', F1, F0)
ang = np.arccos(np.clip((np.trace(R, axis1=1, axis2=2) - 1) / 2, -1, 1))
# to the vertices, area-weighted, then smoothed over the mesh a little
th = np.zeros(nv); w = np.zeros(nv)
for k in range(3):
    np.add.at(th, TRI[:, k], ang * area); np.add.at(w, TRI[:, k], area)
th /= np.maximum(w, 1e-12)
for _ in range(4):
    tm = th[TRI].mean(1)
    acc = np.zeros(nv); cnt = np.zeros(nv)
    for k in range(3):
        np.add.at(acc, TRI[:, k], tm); np.add.at(cnt, TRI[:, k], 1)
    th = 0.5 * th + 0.5 * acc / np.maximum(cnt, 1)

# ---- rasterise the relaxed hand into its UV layout: per texel the point
# on the surface, its normal, the turn, the turn's gradient over the surface,
# and the size of the texel on the surface along u and along v
pos = np.zeros((S, S, 3)); nrm = np.zeros((S, S, 3)); tht = np.zeros((S, S))
grad = np.zeros((S, S)); lu = np.zeros((S, S)); lv = np.zeros((S, S)); ok = np.zeros((S, S), bool)
for t in range(len(TRI)):
    i = TRI[t]
    tx = UV[i, 0] * S - 0.5
    ty = (1 - UV[i, 1]) * S - 0.5
    x0, x1 = int(np.floor(tx.min())), int(np.ceil(tx.max()))
    y0, y1 = int(np.floor(ty.min())), int(np.ceil(ty.max()))
    x0, y0 = max(x0, 0), max(y0, 0)
    x1, y1 = min(x1, S - 1), min(y1, S - 1)
    if x1 < x0 or y1 < y0:
        continue
    M = np.array([[tx[1] - tx[0], tx[2] - tx[0]], [ty[1] - ty[0], ty[2] - ty[0]]])
    det = np.linalg.det(M)
    if abs(det) < 1e-9:
        continue
    Mi = np.linalg.inv(M)
    X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    l = Mi @ np.stack([X.ravel() - tx[0], Y.ravel() - ty[0]])
    bc = np.stack([1 - l[0] - l[1], l[0], l[1]], 1)
    inside = (bc >= -1e-4).all(1)
    if not inside.any():
        continue
    bc = bc[inside]; xs = X.ravel()[inside]; ys = Y.ravel()[inside]
    pos[ys, xs] = bc @ P0[i]
    nn = bc @ N0[i]
    nrm[ys, xs] = nn / (np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12)
    tht[ys, xs] = bc @ th[i]
    # the surface per texel step: J = dP/d(texel x, texel y)
    J = np.stack([P0[i[1]] - P0[i[0]], P0[i[2]] - P0[i[0]]], 1) @ Mi
    g = np.array([th[i[1]] - th[i[0]], th[i[2]] - th[i[0]]]) @ Mi  # d(turn)/d(texel)
    gn = np.linalg.norm(g)
    world = np.linalg.norm(J @ (g / gn)) if gn > 1e-12 else 1.0
    grad[ys, xs] = gn / max(world, 1e-9)
    lu[ys, xs] = np.linalg.norm(J[:, 0]); lv[ys, xs] = np.linalg.norm(J[:, 1])
    ok[ys, xs] = True
print('texels', ok.sum(), 'turn', th.min(), th.max(), 'gradient p50/p95/p99', *np.percentile(grad[ok], [50, 95, 99]))

# ---- value noise over the surface
rng = np.random.default_rng(3)
LAT = rng.random((64, 64, 64))
def noise(p, f):
    q = p * f
    i = np.floor(q).astype(np.int64); u = q - i
    u = u * u * (3 - 2 * u)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (u[..., 0] if dx else 1 - u[..., 0]) * (u[..., 1] if dy else 1 - u[..., 1]) * (u[..., 2] if dz else 1 - u[..., 2])
                out = out + wgt * LAT[(i[..., 0] + dx) % 64, (i[..., 1] + dy) % 64, (i[..., 2] + dz) % 64]
    return out

def smooth(a, b_, x):
    t = np.clip((x - a) / (b_ - a), 0, 1)
    return t * t * (3 - 2 * t)

x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
h = np.zeros((S, S))
cav = np.zeros((S, S))

# creases across the joints, on the level lines of the turn: a groove every
# ~0.1 rad of it, so that a knuckle bent through 50 degrees carries eight
# or so, closest where the bend is sharpest; broken, never quite parallel
amp = smooth(18, 55, grad) * (0.35 + 0.65 * smooth(0.3, 0.7, noise(pos, 260)))
phase = tht / 0.1 + 0.9 * noise(pos, 140) + 0.4 * noise(pos, 520)
groove = np.maximum(0, np.cos(2 * np.pi * phase)) ** 3
h -= 0.00028 * amp * groove
cav += amp * groove

# crinkled rings at the wrist, where the glove is pushed down
band = smooth(-0.016, -0.006, y) * (1 - smooth(0.02, 0.034, y))
ring = np.maximum(0, np.cos(2 * np.pi * (y / 0.0036 + 1.1 * noise(pos, 110) + 0.25 * np.sin(np.arctan2(x, z) * 3))))
ringamp = band * smooth(0.42, 0.78, noise(pos * np.array([1, 0.35, 1]), 150))
h -= 0.00016 * ringamp * ring ** 2.5
cav += 0.8 * ringamp * ring ** 2.5

# the worn leather's slight unevenness
h += 0.00005 * (noise(pos, 420) - 0.5) + 0.00003 * (noise(pos, 1100) - 0.5)

# the points: three cords of chain stitch from the wrist toward the gaps
# between the knuckles, on the back of the hand only
back = smooth(0.35, 0.65, nrm[..., 2])
pts = np.zeros((S, S))
ya, yb = -0.012, -0.058
for k, xk in enumerate((-0.0118, -0.0008, 0.0102)):
    tt = np.clip((y - ya) / (yb - ya), 0, 1)
    cx = xk * (1 + 0.3 * tt) - 0.001 * (1 - tt)
    d = np.abs(x - cx)
    along = smooth(ya + 0.002, ya - 0.002, y) * smooth(yb - 0.002, yb + 0.002, y)
    # the chain stitch: little loops in a row
    bead = 0.75 + 0.25 * np.cos(2 * np.pi * y / 0.0014) ** 2
    cord = np.exp(-(d / 0.00042) ** 2) * along * bead
    # and a knot of a finial at the end nearest the knuckles
    knot = np.exp(-((x - xk * 1.3) ** 2 + (y - yb - 0.0015) ** 2) / 0.0009 ** 2)
    pts = np.maximum(pts, np.maximum(cord, 0.9 * knot) * back)
h += 0.00032 * pts

h[~ok] = 0
cav = np.clip(cav, 0, 1)

# ---- fill the gutters round each island, so that filtering at the seams
# finds the edge's own values rather than the empty page
def dilate(a, valid, n):
    a = a.copy(); valid = valid.copy()
    for _ in range(n):
        acc = np.zeros_like(a); cnt = np.zeros(valid.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sh = np.roll(np.roll(valid, dy, 0), dx, 1)
            acc += np.roll(np.roll(a, dy, 0), dx, 1) * (sh[..., None] if a.ndim == 3 else sh)
            cnt += sh
        grow = ~valid & (cnt > 0)
        a[grow] = (acc[grow].T / cnt[grow]).T if a.ndim == 3 else acc[grow] / cnt[grow]
        valid = valid | grow
    return a

hf = dilate(h, ok, 6)
luf = dilate(lu, ok, 6); lvf = dilate(lv, ok, 6)
luf[luf == 0] = 1; lvf[lvf == 0] = 1
# the slope over the surface along +u (texel x) and +v (up the page)
dhx = (np.roll(hf, -1, 1) - np.roll(hf, 1, 1)) / 2 / luf
dhy = -(np.roll(hf, -1, 0) - np.roll(hf, 1, 0)) / 2 / lvf
n = np.stack([-dhx, -dhy, np.ones_like(hf)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
shade = 0.5 + 0.5 * pts - 0.5 * cav
shade = dilate(np.where(ok, shade, 0.5), ok, 6)
shade[shade == 0] = 0.5
img = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, shade], -1)
covered = dilate(ok.astype(float), ok, 6) > 0
img[~covered] = (0.5, 0.5, 0.5)
Image.fromarray(np.clip(img * 255 + 0.5, 0, 255).astype(np.uint8)).save(OUT, lossless=True)
print('wrote', OUT, 'slope p99', np.percentile(np.hypot(dhx, dhy)[ok], 99))
