# Bakes how much of the sky each point of the gloved hand sees, for every
# pose hand.bin carries, and appends it to hand.bin (one byte a vertex a
# pose, 255 fully shut in). Shadow maps are far too coarse to shade a
# finger against its neighbour, so without this the white kid hand came out
# evenly lit, every finger a bright smooth tube with nothing between them:
# a shop dummy's hand. The game blends the poses' occlusion as it blends
# their shapes (the morph influences), so the creases between the fingers
# close up as the hand grips and open out as it spreads.
#
#   python3 hand_ao.py ../../public/assets/humans/hand.bin
#
# (re-run it after hand_poses.py, which writes hand.bin without it; run
# again it replaces what it appended before)
import struct, sys, math
import numpy as np

PATH = sys.argv[1]
REACH = 0.032       # how far an occluder still counts (the sculpt's metres)
RAYS = 96

b = open(PATH, 'rb').read()
magic, nv, ni, npose = struct.unpack('<4I', b[:16])
assert magic == 0x444E4148
o = 16
poses = []
for _ in range(npose):
    P = np.frombuffer(b, '<f4', nv * 3, o).reshape(-1, 3).astype(np.float64); o += nv * 12
    N = np.frombuffer(b, '<i2', nv * 3, o).reshape(-1, 3) / 32767.0; o += nv * 6
    poses.append((P, N))
o += nv * 4
TRI = np.frombuffer(b, '<u2', ni, o).reshape(-1, 3).astype(np.int64); o += ni * 2
body = b[:o]

# the same directions round every point, cosine-weighted over the
# hemisphere (a Fibonacci spiral), turned by a different angle at each
# vertex so that their few gaps don't line up into stripes
k = np.arange(RAYS) + 0.5
r = np.sqrt(k / RAYS); phi = k * math.pi * (3 - math.sqrt(5))
DIR = np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(1 - r * r)], 1)
rng = np.random.default_rng(7)
spin = rng.uniform(0, 2 * math.pi, nv)

# neighbours over the mesh, for a light smoothing of the result
nb = [set() for _ in range(nv)]
for a, b_, c in TRI:
    nb[a].update((b_, c)); nb[b_].update((a, c)); nb[c].update((a, b_))
# vertices split along UV seams sit on top of one another: weld them so the
# seam's two sides come out the same
key = {}
for i, p in enumerate(np.round(poses[0][0] / 1e-6).astype(np.int64)):
    key.setdefault(tuple(p), []).append(i)
for g in key.values():
    if len(g) > 1:
        u = set().union(*(nb[i] for i in g)) | set(g)
        for i in g:
            nb[i] = u - {i}
nb = [np.array(sorted(s), np.int64) for s in nb]


def occlusion(P, N):
    A, B, C = P[TRI[:, 0]], P[TRI[:, 1]], P[TRI[:, 2]]
    E1, E2 = B - A, C - A
    lo, hi = np.minimum(np.minimum(A, B), C), np.maximum(np.maximum(A, B), C)
    occ = np.zeros(nv)
    order = np.lexsort((P[:, 2], P[:, 1], P[:, 0]))
    for s in range(0, nv, 8):
        vi = order[s:s + 8]
        # the triangles within reach of this little patch of points
        bl, bh = P[vi].min(0) - REACH, P[vi].max(0) + REACH
        tk = np.nonzero(np.all(hi >= bl, 1) & np.all(lo <= bh, 1))[0]
        n = N[vi] / np.linalg.norm(N[vi], axis=1, keepdims=True)
        # a frame about each normal, spun
        t = np.cross(n, np.where(np.abs(n[:, :1]) < 0.9, [[1, 0, 0]], [[0, 1, 0]]))
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        bt = np.cross(n, t)
        c, sn = np.cos(spin[vi])[:, None], np.sin(spin[vi])[:, None]
        t, bt = t * c + bt * sn, bt * c - t * sn
        D = DIR[None, :, :1] * t[:, None] + DIR[None, :, 1:2] * bt[:, None] + DIR[None, :, 2:] * n[:, None]
        O = P[vi][:, None, :] + n[:, None, :] * 2e-4
        D = D.reshape(-1, 3); O = np.broadcast_to(O, (len(vi), RAYS, 3)).reshape(-1, 3)
        # Moller-Trumbore, every ray against every triangle in reach
        e1, e2, a0 = E1[tk], E2[tk], A[tk]
        h = np.cross(D[:, None, :], e2[None])
        det = np.einsum('rtk,tk->rt', h, e1)
        inv = 1.0 / np.where(np.abs(det) < 1e-12, np.inf, det)
        sv = O[:, None, :] - a0[None]
        u = np.einsum('rtk,rtk->rt', sv, h) * inv
        q = np.cross(sv, e1[None])
        v = np.einsum('rk,rtk->rt', D, q) * inv
        tt = np.einsum('rtk,tk->rt', q, e2) * inv
        hit = (u >= 0) & (v >= 0) & (u + v <= 1) & (tt > 1e-4) & (tt < REACH)
        tmin = np.where(hit, tt, np.inf).min(1)
        # a near wall shuts out more than one at the edge of reach
        f = np.where(np.isfinite(tmin), 1 - (np.minimum(tmin, REACH) / REACH) ** 2, 0.0)
        occ[vi] = f.reshape(len(vi), RAYS).mean(1)
    # two passes of smoothing over the neighbours, to quiet the sampling
    for _ in range(2):
        occ = 0.5 * occ + 0.5 * np.array([occ[j].mean() if len(j) else occ[i] for i, j in enumerate(nb)])
    return occ


out = []
for p, (P, N) in enumerate(poses):
    occ = occlusion(P, N)
    print('pose', p, 'occlusion mean %.3f  p95 %.3f  max %.3f' % (occ.mean(), np.percentile(occ, 95), occ.max()))
    out.append(np.clip(np.round(occ * 255), 0, 255).astype(np.uint8))
with open(PATH, 'wb') as f:
    f.write(body)
    f.write(np.concatenate(out).tobytes())
print('wrote', PATH)
