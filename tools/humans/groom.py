# Grooms the wigs for the sculpted heads: strands traced over the skull from
# the hairline, swept to where the hair is gathered (a woman's chignon high at
# the back, a man's queue at the nape, his side rolls over the ears), stacked
# so that hair from the front lies over hair from the crown, and written as
# tapering ribbons, each a lock of a few dozen hairs (skin_hair.webp draws
# them), with a cap of hair under them all so no scalp shows between.
# Coordinates are the head's own (its pivot at the origin).
#
#   python3 groom.py HUMANSDIR
import sys, os, struct, math
import numpy as np
from PIL import Image

D = sys.argv[1]
HEAD = np.array([0, 1.64, 0.01])
rng = np.random.default_rng(3)
NAPE_SMOOTH = float(os.environ.get('NAPE_SMOOTH', 1.0))
NAPE_RAMP = float(os.environ.get('NAPE_RAMP', 0.6))
TRESS_BACK = float(os.environ.get('TRESS_BACK', 2.5))
FRONT_RAMP = float(os.environ.get('FRONT_RAMP', 0.3))


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def load_head(key, normals=False):
    b = open(os.path.join(D, key + '.bin'), 'rb').read()
    _, _, nv, _ = struct.unpack('<4I', b[:16])
    P = np.frombuffer(b, np.float32, nv * 3, 16).reshape(-1, 3) - HEAD
    if not normals:
        return P
    N = np.frombuffer(b, np.int16, nv * 3, 16 + nv * 12).reshape(-1, 3) / 32767.0
    return P, N


class Skull:
    """The skull as a radius about a centre for every direction, the ears
    left out: hair is laid on this."""
    NA, NE = 144, 72

    def __init__(self, P, C):
        self.C = np.array(C)
        q = P - self.C
        # the ear stands off the skull's side (which is no wider than 8.5 cm)
        ear = (np.abs(P[:, 0]) > 0.0855) & (P[:, 1] > -0.085) & (P[:, 1] < 0.055) & (P[:, 2] > -0.04) & (P[:, 2] < 0.085)
        face = (P[:, 2] > 0.09) & (P[:, 1] < 0.06) & (np.abs(P[:, 0]) < 0.055)
        # (kept: the side rolls lie over the top of the ear)
        self.ear_pts = P[ear]
        q = q[~ear & ~face & (P[:, 1] > -0.13)]
        r = np.linalg.norm(q, axis=1)
        a = np.arctan2(q[:, 0], q[:, 2])
        e = np.arcsin(np.clip(q[:, 1] / r, -1, 1))
        ia = ((a + np.pi) / (2 * np.pi) * self.NA).astype(int) % self.NA
        ie = np.clip(((e + np.pi / 2) / np.pi * self.NE).astype(int), 0, self.NE - 1)
        R = np.zeros((self.NE, self.NA))
        np.maximum.at(R, (ie, ia), r)

        # (a neighbour in elevation stops at the poles: rolled round, the
        # crown's bins took the neck's radius from the bottom row, a spike
        # two centimetres high under the hair combed over the top of the
        # head. Round each pole the bins are all one point, so they take
        # one radius)
        def up(R, dj):
            if dj > 0:
                return np.vstack([R[:1]] * dj + [R[:-dj]])
            if dj < 0:
                return np.vstack([R[-dj:]] + [R[-1:]] * -dj)
            return R

        # fill the empty bins (the face, the ears, below the jaw) from their
        # neighbours, then soften
        for _ in range(200):
            z = R == 0
            if not z.any():
                break
            s = np.zeros_like(R); c = np.zeros_like(R)
            for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                Rn = np.roll(up(R, dj), di, 1)
                s += Rn; c += Rn > 0
            R = np.where(z & (c > 0), s / np.maximum(c, 1), R)
        R[-1] = R[-1].max(); R[0] = R[0].max()
        # each bin raised to the highest skin among its neighbours: radius()
        # blends four bins, and over a hollow (the temple) a bin's own peak
        # averaged with lower ones fell a tenth of a millimetre inside the
        # skin, where the skin drew over the hair and the temples showed
        # bare, as if shaved
        Rp = np.pad(R, ((1, 1), (0, 0)), mode='edge')
        raw = R.copy()
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                raw = np.maximum(raw, np.roll(Rp[1 + dj:1 + dj + self.NE], di, 1))
        R = raw.copy()
        for _ in range(3):
            R = 0.5 * R + 0.125 * (up(R, 1) + up(R, -1) + np.roll(R, 1, 1) + np.roll(R, -1, 1))
        # softened, but never inside the skin
        self.R = np.maximum(R, raw)

    def radius(self, d):
        a = np.arctan2(d[..., 0], d[..., 2])
        e = np.arcsin(np.clip(d[..., 1], -1, 1))
        fa = (a + np.pi) / (2 * np.pi) * self.NA - 0.5
        fe = np.clip((e + np.pi / 2) / np.pi * self.NE - 0.5, 0, self.NE - 1.001)
        i0 = np.floor(fa).astype(int); ta = fa - i0
        j0 = np.floor(fe).astype(int); te = fe - j0
        i0 %= self.NA; i1 = (i0 + 1) % self.NA
        R = self.R
        return (R[j0, i0] * (1 - ta) + R[j0, i1] * ta) * (1 - te) + (R[j0 + 1, i0] * (1 - ta) + R[j0 + 1, i1] * ta) * te

    def point(self, d, h=0.0):
        return self.C + d * (self.radius(d) + h)[..., None]


def norm(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def angles(d):
    return np.arctan2(d[..., 0], d[..., 2]), np.arcsin(np.clip(d[..., 1], -1, 1))


def from_angles(a, e):
    return np.stack([np.cos(e) * np.sin(a), np.sin(e), np.cos(e) * np.cos(a)], -1)


class Mesh:
    def __init__(self):
        self.P, self.N, self.T, self.UV, self.C, self.I = [], [], [], [], [], []
        self.n = 0

    def ribbon(self, pts, nrm, width, shade, alpha_tip=0.0, uscale=1.0, seed=0.0, vspan=(0.0, 1.0), alpha_root=1.0, shade_t=None):
        """A ribbon along pts (M,3) lying on the surface whose normals are nrm
        (shade_t: the direction its hairs are shaded along, if not its own)."""
        M = len(pts)
        t = np.gradient(pts, axis=0)
        t = norm(t)
        st = t if shade_t is None else shade_t
        b = norm(np.cross(t, nrm))
        nn = norm(np.cross(b, t))
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        s = np.concatenate([[0], np.cumsum(seg)])
        L = max(s[-1], 1e-6)
        for k in range(M):
            for side in (-1, 1):
                self.P.append(pts[k] + b[k] * width[k] * 0.5 * side)
                # a lock is round, not flat: its normals turn away across it
                self.N.append(nn[k] * 0.93 + b[k] * 0.36 * side)
                self.T.append(st[k])
                self.UV.append((s[k] * uscale / 0.05 + seed, vspan[0] + (vspan[1] - vspan[0]) * (0.5 + 0.5 * side)))
                a = (1.0 - (1.0 - alpha_tip) * smooth(0.75, 1.0, s[k] / L)) * (alpha_root + (1.0 - alpha_root) * smooth(0.0, 0.35, s[k] / L))
                self.C.append((shade[k], shade[k], shade[k], a))
        base = self.n
        for k in range(M - 1):
            i = base + 2 * k
            self.I += [i, i + 2, i + 1, i + 1, i + 2, i + 3]
        self.n += 2 * M

    def grid(self, P, N, UV, shade, alpha, T=None):
        """A quad grid (rows, cols); the strands run down the rows unless
        their directions T are given."""
        ny, nx = P.shape[:2]
        base = self.n
        for j in range(ny):
            for i in range(nx):
                self.P.append(P[j, i]); self.N.append(N[j, i])
                tj = T[j, i] if T is not None else P[min(j + 1, ny - 1), i] - P[max(j - 1, 0), i]
                self.T.append(tj / max(np.linalg.norm(tj), 1e-9))
                self.UV.append(UV[j, i]); self.C.append((shade[j, i],) * 3 + (alpha[j, i],))
        for j in range(ny - 1):
            for i in range(nx - 1):
                a = base + j * nx + i
                self.I += [a, a + nx, a + 1, a + 1, a + nx, a + nx + 1]
        self.n += ny * nx

    def append(self, o):
        """Another mesh's vertices and triangles after this one's."""
        self.P += o.P; self.N += o.N; self.T += o.T; self.UV += o.UV; self.C += o.C
        self.I += [i + self.n for i in o.I]
        self.n += o.n

    def write(self, path, first=None, fuzz=None, head_vis=None):
        """'HAIR' v4: after the header, the count of indices drawn with the
        combed-surface texture, then the index where the hairline's fine
        hairs start (between them, the locks); after the triangles, the
        light the side rolls leave each of the head's vertices (a count,
        then a byte each)."""
        P = np.array(self.P, np.float32); N = np.array(self.N); T = np.array(self.T)
        UV = np.array(self.UV, np.float32); C = np.clip(np.array(self.C), 0, 1)
        I = np.array(self.I, np.uint32).reshape(-1, 3)
        # every triangle wound to face the way its vertices' normals do (the
        # wig is drawn two-sided: a triangle seen from behind has its normals
        # turned round, and hair lit from inside the head is black)
        fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
        flip = np.sum(fn * (N[I[:, 0]] + N[I[:, 1]] + N[I[:, 2]]), -1) < 0
        I[flip] = I[flip][:, [0, 2, 1]]
        print('  turned', int(flip.sum()), 'of', len(I), 'triangles')
        I = I.reshape(-1)
        nv, ni = len(P), len(I)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4I', 0x52494148, 4 if head_vis is not None else 3, nv, ni))  # 'HAIR'
            f.write(struct.pack('<2I', ni if first is None else first, ni if fuzz is None else fuzz))
            f.write(P.tobytes())
            f.write((np.clip(N, -1, 1) * 32767).astype(np.int16).tobytes())
            f.write((np.clip(T, -1, 1) * 32767).astype(np.int16).tobytes())
            f.write(UV.tobytes())
            f.write((C * 255).round().astype(np.uint8).tobytes())
            f.write(I.astype(np.uint16 if nv < 65536 else np.uint32).tobytes())
            if head_vis is not None:
                f.write(struct.pack('<I', len(head_vis)))
                f.write((np.clip(head_vis, 0, 1) * 255).round().astype(np.uint8).tobytes())
        print(os.path.basename(path), nv, 'verts', ni // 3, 'tris')


def hairline_elev(a, style):
    """Elevation (about the skull's centre) of the hairline at azimuth a (0 in
    front)."""
    aa = np.abs(a)
    # forehead, temples, over the ears, behind them, the nape
    # (about the skull's centre, a centimetre and a half above the eyes, the
    # ear's top is level with the eye, at -0.18, and its front edge at 1.43
    # radians: a woman's hair comes down before it to a short soft sideburn,
    # runs over it a few millimetres clear, then drops behind it to the
    # nape. Held two or three centimetres above it, the hair left a band of
    # bare scalp over the ear, as if the sides were shaved.)
    if style == 'f':
        # (an updo's nape: the hairline level with the lobes of the ears,
        # in a shallow curve across the neck, not a point run down it; any
        # lower and the hair swept up from it read from behind as a bob
        # hanging over the neck. Its two corners either side of the neck a
        # little lower than the middle, as a nape's are: level across, it
        # read as hair cut off there with a ruler)
        # (over the brow a rounded arch, falling away from the middle from
        # the first, so that seen from a little above it is still an arch
        # and not drawn by the perspective into an M)
        pts = [(0, 0.44), (0.25, 0.412), (0.5, 0.335), (0.9, 0.215), (1.08, 0.12), (1.2, 0.02), (1.3, -0.12), (1.37, -0.26), (1.43, -0.2), (1.5, -0.1), (1.65, -0.08), (1.8, -0.1), (1.95, -0.22), (2.05, -0.42), (2.3, -0.69), (2.58, -0.83), (2.85, -0.775), (np.pi, -0.755)]
    else:
        pts = [(0, 0.42), (0.5, 0.37), (0.9, 0.27), (1.15, 0.2), (1.55, 0.16), (1.85, 0.08), (2.05, -0.45), (2.35, -0.83), (2.8, -0.98), (np.pi, -1.0)]
    xs, ys = zip(*pts)
    return np.interp(aa, xs, ys)


def jag(a, key='m'):
    """The hairline's small irregularities, never a ruled edge (radians):
    over the brow a soft peak in the middle and a wavering line. (A woman's:
    the peak slight and the waver fine, her hair dressed up and back from a
    smooth line; a deep peak with dips beside it read as an M.)"""
    a = np.asarray(a, float)
    if key == 'f':
        # (at the nape the line wavers more, a few millimetres up and down,
        # and dips to a soft point in the middle: a hairline drawn level
        # across the neck read from behind as hair cut off there)
        bk = smooth(2.2, 2.6, np.abs(a))
        nape = bk * (0.016 * np.sin(a * 13 + 1.1) + 0.011 * np.sin(a * 27 + 0.3) + 0.007 * np.sin(a * 49 + 2.4)) - 0.022 * np.exp(-((np.abs(a) - np.pi) / 0.3) ** 2)
        return 0.012 * np.exp(-(a / 0.1) ** 2) + 0.006 * np.sin(a * 23 + 0.7) + 0.005 * np.sin(a * 41 + 2.1) + 0.004 * np.sin(a * 67) + nape
    peak = 0.035 * np.exp(-(a / 0.12) ** 2) - 0.012 * np.exp(-((np.abs(a) - 0.75) / 0.18) ** 2)
    return peak + 0.016 * np.sin(a * 23 + 0.7) + 0.011 * np.sin(a * 41 + 2.1) + 0.007 * np.sin(a * 67)


def trace(skull, d0, flow, steps, step, lift_fn, jitter, rs):
    """Comb a lock from root direction d0 over the skull along the flow
    (a direction in space for each point; None where the lock ends)."""
    d = d0.copy()
    pts, nrms, hs = [], [], []
    s = 0.0
    wob = rs.normal(size=3) * jitter
    for k in range(steps):
        h = lift_fn(s, d)
        p = skull.point(d, h)
        pts.append(p); nrms.append(d.copy()); hs.append(h)
        g = flow(p, d, s)
        if g is None:
            break
        t = g - np.dot(g, d) * d
        nt = np.linalg.norm(t)
        if nt < 1e-4:
            break
        t /= nt
        t = norm(t + np.cross(d, t) * 0.15 * math.sin(s * 40 + wob[0] * 9) * jitter * 3)
        r = skull.radius(d) + h
        d = norm(d + t * step / r)
        s += step
    return np.array(pts), np.array(nrms), np.array(hs)


STEP = 0.011


def combed(skull, key, C, G, flow, lift, N=360, M=48, NT=16):
    """The hair as one combed surface: a strand traced from every point of
    the hairline to where the hair is gathered, neighbouring strands joined
    into a sheet. Its texture runs along the strands (u, a tile to 6 cm) and
    repeats NT times round the hairline (v); the sheet rises off the scalp as
    the hair over it thickens, ridged where the comb parted it."""
    ms = Mesh()
    rs = np.random.default_rng(21)
    end = skull.point(G, 0.0)
    # roots spaced evenly along the hairline itself (it drops steeply behind
    # the ears), not by angle round the head
    af = np.linspace(-np.pi, np.pi, 4001)
    hp = skull.point(from_angles(af, hairline_elev(af, key) - 0.03 + jag(af, key)))
    al = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(hp, axis=0), axis=1))])
    roots = np.interp((np.arange(N) + 0.5) / N * al[-1], al, af)
    # each column of strands starts a little higher or lower than its
    # neighbours, and thickens over its own length, so the hairs begin at
    # staggered heights rather than on one line
    stagger = rs.random(N)
    stagger = 0.5 * stagger + 0.25 * (np.roll(stagger, 1) + np.roll(stagger, -1))
    stagger = (stagger - stagger.min()) / (stagger.max() - stagger.min())
    # (but at a lady's nape the line the hair rises from only wanders
    # slowly, over a centimetre or two, its single hairs scattered by the
    # shader: each column of strands starting at a height of its own, two
    # millimetres from the next, the nape was a fringe of comb teeth, the
    # roots read as the ends of hair cut ragged and hanging over the neck)
    if key == 'f':
        nkr = smooth(2.2, 2.6, np.abs(roots))
        slow = 0.5 + 0.3 * np.sin(roots * 11 + 1.1) + 0.2 * np.sin(roots * 27 + 2.3)
        stagger = stagger * (1 - nkr * NAPE_SMOOTH) + slow * nkr * NAPE_SMOOTH
    lines = []
    for i in range(N):
        ai = roots[i]
        # (at a lady's nape more widely: the hair swept up from it starts
        # at no one height)
        sa = 0.02 + (0.05 * float(smooth(2.2, 2.6, abs(ai))) if key == 'f' else 0.0)
        d0 = from_angles(np.array(ai), np.array(hairline_elev(ai, key) - 0.03 + jag(ai, key) + sa * (stagger[i] - 0.5)))
        pts, dirs, _ = trace(skull, d0, flow, 90, STEP * 0.5, lambda s_, d_: 0.0, 0.0, rs)
        # run the last of the way into the gathering point
        pts = np.vstack([pts, end]); dirs = np.vstack([dirs, G])
        sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        lines.append((ai, dirs, sl))
    t = np.linspace(0, 1, M)
    P = np.zeros((M, N + 1, 3)); D = np.zeros((M, N + 1, 3)); S = np.zeros((M, N + 1))
    for i, (ai, dirs, sl) in enumerate(lines):
        st = t * sl[-1]
        dd = np.stack([np.interp(st, sl, dirs[:, k]) for k in range(3)], -1)
        D[:, i] = norm(dd); S[:, i] = st
    D[:, N] = D[:, 0]; S[:, N] = S[:, 0]
    # ridges the comb left, a few to a hand's breadth
    v = np.arange(N + 1) / N
    ridge = (np.sin(2 * np.pi * v * 29 + 1.3) * 0.5 + np.sin(2 * np.pi * v * 47 + 0.4) * 0.3 + np.sin(2 * np.pi * v * 83 + 2.1) * 0.2)
    # a lady's hair is dressed up from the nape in a dozen or so combed
    # tresses, each rounded a little and parted from the next by a shadowed
    # line, all drawn into the knot: from across a room that is what tells
    # powdered hair from a pale bare head, its fine strands being lost there
    # (tress 1 at the middle of each, 0 at the partings; never quite evenly
    # spaced, and the partings wavering a little)
    if key == 'f':
        ph = v * 13 + 0.18 * np.sin(2 * np.pi * v * 3 + 0.7) + 0.08 * np.sin(2 * np.pi * v * 7 + 2.0)
        tress = np.abs(np.sin(np.pi * ph)) ** 0.8
    else:
        tress = np.ones(N + 1)
    H = np.zeros((M, N + 1))
    for i in range(N + 1):
        ai = roots[i % N]
        H[:, i] = [lift(S[k, i], math.cos(ai)) for k in range(M)]
        H[:, i] += 0.0011 * ridge[i] * smooth(0.0, 0.04, S[:, i]) * (1 - smooth(0.7, 1.0, t))
        if key == 'f':
            # (rounded off the scalp, from a little above the roots, and
            # gathered flat again into the knot)
            # (deeper at the back, where the tresses are all that shows the
            # hair is drawn up into the knot: there, as faint as over the
            # pouf, the swept-up hair was a flat sheet of straight strands)
            tb = TRESS_BACK * max(0.0, -math.cos(ai))
            H[:, i] += (0.0022 + 0.0016 * tb) * (tress[i] - 0.75) * smooth(0.01, 0.05, S[:, i]) * (1 - smooth(0.75, 1.0, t))
    P = skull.point(D, H)
    # normals across the sheet, outward
    du = np.gradient(P, axis=0)
    dv = np.roll(P, -1, axis=1) - np.roll(P, 1, axis=1)
    dv[:, 0] = P[:, 1] - P[:, N - 1]; dv[:, N] = dv[:, 0]
    Nn = np.cross(du, dv)
    ln = np.linalg.norm(Nn, axis=-1, keepdims=True)
    Nn = np.where(ln > 1e-10, Nn / np.maximum(ln, 1e-12), D)
    Nn *= np.sign(np.sum(Nn * D, -1, keepdims=True) + 1e-9)
    Nn = norm(Nn * 0.85 + D * 0.15)
    UV = np.stack([S / 0.06, np.broadcast_to(v * NT, S.shape)], -1)
    # (darker at the roots, where the scalp shows through and the hair over
    # them shades them: the hair grows out of the skin rather than being
    # laid on it as a cap)
    # (but at the back of a woman's head, where it is drawn up tight from the
    # nape, the thin hair over the skin is lit like the rest: a dark root
    # band there reads as the thick edge of a bob)
    bk = np.maximum(0, -np.cos(roots[np.arange(N + 1) % N]))[None, :] if key == 'f' else 0.0
    root = 0.62 + 0.25 * bk
    shade = (root + (1 - root) * smooth(0.0, 0.035, S)) * (0.9 + 0.1 * ridge[None, :]) * (1 - 0.3 * smooth(0.85, 1.0, t))[:, None]
    if key == 'f':
        # the partings in shadow, the tresses' crowns catching the light
        # (gently: partings deep in shadow striped the hair in close-up,
        # bright and dark bands across the highlight)
        tk = 0.26 + 0.14 * TRESS_BACK * bk
        shade = shade * ((1 - tk) + tk * tress[None, :] * (0.8 + 0.2 * (0.5 + 0.5 * ridge[None, :])))
    # the roots thin to single hairs over the scalp (which is tinted the
    # hair's colour under them: assets.js scalp)
    # (over a centimetre or two: longest at the nape, where swept-up hair
    # shows the fine short hairs it grows from)
    front = np.maximum(0, np.cos(roots[np.arange(N + 1) % N]))[None, :]
    # (short, so the edge is a fine fuzz of roots over the hair-tinted scalp,
    # not long spikes of whole clumps hanging like cut ends)
    # (at the nape too: a long fade there reads as a ragged fringe of cut
    # ends, not as hair swept up from it)
    ramp = (0.0065 + 0.002 * (1 - front)) * (0.7 + 0.6 * np.append(stagger, stagger[0])[None, :])
    if key == 'f':
        # (a lady's hair is drawn up off the brow from a clean line, but
        # one that is hair growing from the skin: ended within three or four
        # millimetres it was a cut edge, torn paper over the brow; a long fade
        # read as a fringe of comb teeth across the forehead)
        ramp = ramp * (1 + FRONT_RAMP * front)
        # (and at the nape thins out over the skin gradually and unevenly,
        # column by column, its fine hairs over the hair-tinted skin: ended
        # within a centimetre all along, it read as a brush, or as hair
        # cut off in a line)
        nk = smooth(2.2, 2.6, np.abs(roots[np.arange(N + 1) % N]))[None, :]
        jit = np.random.default_rng(5).random(N + 1)[None, :]
        ra = np.append(roots, roots[0])[None, :]
        slowj = 0.5 + 0.3 * np.sin(ra * 17 + 0.4) + 0.2 * np.sin(ra * 31 + 1.9)
        jit = jit * (1 - nk * NAPE_SMOOTH) + slowj * nk * NAPE_SMOOTH
        ramp = ramp * (1 + nk * (0.4 + NAPE_RAMP + 0.9 * jit))
    # (linear: the engine shows strands from about 0.2 and all of them by
    # 0.9, so the thinning is spread over the whole of the ramp)
    alpha = 0.18 + 0.82 * np.clip(S / ramp, 0, 1)
    ms.grid(P, Nn, UV, shade, alpha, T=du)

    def under(a, sd):
        """The sheet's shade under a lock rooted at azimuth a, sd metres of
        the comb from the hairline (the locks follow the same flow, so they
        keep to the tress they started in)."""
        aa = (np.asarray(a, float) + np.pi) % (2 * np.pi) - np.pi
        i = int(np.argmin(np.abs(((roots - aa) + np.pi) % (2 * np.pi) - np.pi)))
        ti = float(tress[i]); ri = float(ridge[i])
        rt = 0.62 + 0.25 * (max(0.0, -math.cos(roots[i])) if key == 'f' else 0.0)
        sd = np.asarray(sd, float)
        out = (rt + (1 - rt) * smooth(0.0, 0.035, sd)) * (0.9 + 0.1 * ri)
        if key == 'f':
            tk = 0.26 + 0.14 * TRESS_BACK * max(0.0, -math.cos(roots[i]))
            out = out * ((1 - tk) + tk * ti * (0.8 + 0.2 * (0.5 + 0.5 * ri)))
        return out
    return ms, under


def roll_axis(skull, side, e0, a0, a1, R, tz):
    """A side roll's axis at tz along it (0 its front end, 1 its back), its
    tangent, the directions out from the head and across, and its radius."""
    az = side * (a0 + (a1 - a0) * tz)
    # level, dipping a little where it passes over the ear
    el = e0 - 0.035 * np.sin(np.pi * tz)
    d = from_angles(az, el)
    # full at the front, a little thinner behind, and its end half sunk into
    # the hair combed back over it
    h = R * 0.78 + 0.0035 - 0.45 * R * smooth(0.72, 1.0, tz)
    rad = skull.radius(d)
    ear = np.zeros(len(tz), bool)
    if getattr(skull, 'roll_ear', False):
        # (the ear stands out of the head under a lady's lower roll, at its
        # front end: followed, it lifted that end three millimetres off the
        # head and set a collar round the roll where it came off the ear.
        # The roll lies on the head's own curve, the rim of the ear tucked
        # up under it)
        # (the back of the ear's rim falls away to about 1.9 radians round;
        # left in, the roll dropped off it in a step, a kink of twenty
        # degrees in a millimetre)
        ear = (np.abs(az) > 1.42) & (np.abs(az) < 1.9) & (el < -0.13)
        if ear.any() and (~ear).sum() > 2:
            rad = np.interp(tz, tz[~ear], rad[~ear])
            W = np.exp(-(((tz[:, None] - tz[None, :]) / 0.04) ** 2))
            rad = (W @ rad) / W.sum(1)
    axis = skull.C + d * (rad + h)[..., None]
    # the back end rounded off, the hair wound into it: a dome a roll's
    # radius long (tapered to a point, it read as a paper cone)
    sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
    Rb = R * (1 - 0.14 * smooth(0.45, 0.9, tz))
    se = np.clip((sl[-1] - sl) / Rb, 0, 1)
    r = Rb * np.clip(tz / 0.07, 0, 1) ** 0.35 * np.sqrt(np.clip(1 - (1 - se) ** 2, 0, 1)) ** 0.8
    r = np.maximum(r, 0.02 * R)
    T = norm(np.gradient(axis, axis=0))
    n0 = norm(d - T * np.sum(d * T, -1, keepdims=True))
    b0 = np.cross(T, n0)
    if getattr(skull, 'roll_ear', False) and ear.any():
        # and lifted where the ear would come up through it (its rim stood
        # into the open front end of the roll), by as much as it needs all
        # round the roll, the lift spread out along the roll so that it
        # rides up over the ear and down again
        need = np.zeros(len(tz))
        E = skull.ear_pts
        E = E[np.all((E > axis.min(0) - 2 * R) & (E < axis.max(0) + 2 * R), 1)]
        if len(E):
            d2 = np.sum((E[:, None, :] - axis[None]) ** 2, -1)
            k = d2.argmin(1)
            v = E - axis[k]
            dist = np.maximum(np.linalg.norm(v, axis=1), 1e-9)
            c = np.sum(v * n0[k], -1) / dist
            # (the roll's own section, pressed a little flat against the
            # head, and a millimetre and a half clear of it)
            short = r[k] * (1 - 0.18 * np.clip(-c, 0, 1)) + 0.0015 - dist
            L = np.clip(short, 0, None) / np.maximum(-c, 0.35)
            np.maximum.at(need, k, L)
        G = np.exp(-(((tz[:, None] - tz[None, :]) / 0.05) ** 2))
        need = (G * need[None, :]).max(1)
        need = (G @ need) / G.sum(1)
        axis = axis + d * need[:, None]
        T = norm(np.gradient(axis, axis=0))
        n0 = norm(d - T * np.sum(d * T, -1, keepdims=True))
        b0 = np.cross(T, n0)
    return axis, T, n0, b0, r


def sink_under_rolls(skull, sheet, rolls):
    """The combed hair under the rolls drawn down inside them, clear of
    their surface. The roll is laid half sunk in the hair, and where the
    combed surface ran just under the roll's own (along its upper flank,
    where the pouf rises round it) the two crossed back and forth, and the
    hair beneath, darkened by the roll's shade, showed through it in black
    dashes."""
    P = np.array(sheet.P)
    tz = np.linspace(0, 1, 200)
    for side in (-1, 1):
        for (e0, a0, a1, R) in rolls:
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            lo, hi = axis.min(0) - 2 * R, axis.max(0) + 2 * R
            idx = np.nonzero(np.all((P > lo) & (P < hi), 1))[0]
            if not len(idx):
                continue
            q = P[idx]
            d2 = np.sum((q[:, None, :] - axis[None]) ** 2, -1)
            k = d2.argmin(1)
            v = q - axis[k]
            d = np.maximum(np.sqrt(d2[np.arange(len(q)), k]), 1e-9)
            rr = np.maximum(r[k], 1e-4)
            # (not at the roll's two ends, where the hair runs on past it)
            inside = (tz[k] > 0.02) & (tz[k] < 0.98)
            x = d / rr
            # within a little of the surface, inside or out, down to three
            # quarters of the way in; easing back to where it was by a
            # fifth of the radius out
            w = (1 - smooth(1.08, 1.2, x)) * inside
            target = np.minimum(x, 0.72)
            nx = x + (target - x) * w
            P[idx] = axis[k] + v * (nx * rr / d)[:, None]
    sheet.P = list(P)


def roll_locks(skull, rolls, m, rs, n=16):
    """Locks wound round the side rolls, lying a little loose over them so
    that the roll is not a smooth tube: each turns once or so round it,
    creeping along it as it goes."""
    tz = np.linspace(0, 1, 400)
    for side in (-1, 1):
        for (e0, a0, a1, R) in rolls:
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            # (a few, narrow and close: forty-odd broad ones, each its own
            # shade, stacked the roll into strips like a bandage)
            for k in range(n):
                M = 30
                tt = np.linspace(0, 1, M)
                z0 = 0.12 + 0.72 * rs.random()
                zz = np.clip(z0 + tt * (0.012 + 0.025 * rs.random()), 0, 1)
                idx = np.clip((zz * (len(tz) - 1)).round().astype(int), 0, len(tz) - 1)
                ph = rs.random() * 2 * np.pi
                ang = ph + tt * (0.6 + 0.5 * rs.random()) * 2 * np.pi * side
                ca, sa = np.cos(ang)[:, None], np.sin(ang)[:, None]
                rad = ca * n0[idx] + sa * b0[idx]
                # never down between the roll and the head
                lift = r[idx] * (1.015 + 0.02 * rs.random() + 0.025 * np.sin(np.pi * tt))
                pts = axis[idx] + rad * lift[:, None]
                keep = np.cos(ang) > -0.55
                if keep.sum() < 8:
                    continue
                pts, rad, tk = pts[keep], rad[keep], tt[keep]
                w = (0.002 + 0.002 * rs.random()) * (0.6 + 0.4 * np.sin(np.pi * np.linspace(0, 1, len(pts))))
                shade = (0.88 + 0.12 * rs.random()) * (0.75 + 0.25 * np.clip(np.sum(rad * n0[idx[keep]], -1), 0, 1))
                m.ribbon(pts, rad, w, np.full(len(pts), shade), alpha_tip=0.1, seed=rs.random(), alpha_root=0.3)


def roll_end_wisps(skull, rolls, m, seed, n=6):
    """A few locks at each roll's open front end, come loose from its outer
    turn: out of the hair along its side, over the rounded rim and part way
    round the spiral toward the hole, lying a little proud of the turns
    under them. (Without them the end is a perfect spiral, every turn
    concentric, and reads as a roll of tape or a target.) Their own random
    stream, so the rest of the groom is as it was."""
    rs = np.random.default_rng(seed)
    tz = np.linspace(0, 1, 400)
    for side in (-1, 1):
        for (e0, a0, a1, R) in rolls:
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            i = int(round(0.07 * (len(tz) - 1)))
            c, t, u, v = axis[i], T[i], n0[i], b0[i]
            RHO = 0.22 * R
            for k in range(n):
                th0 = (k + 0.3 + 0.5 * rs.random()) / n * 2 * np.pi
                span = (0.7 + 0.8 * rs.random()) * np.pi
                rho1 = 0.3 + 0.35 * rs.random()
                lift = 0.00035 + 0.0005 * rs.random()
                A, B, C = 6, 6, 20
                pts, nrm = [], []
                # along the roll's side, coming out of its hair
                for j in range(A):
                    q = j / A
                    th = th0 - side * 0.25 * (1 - q)
                    ring = np.cos(th) * u + np.sin(th) * v
                    fl = 1 - 0.18 * max(0.0, -np.cos(th))
                    pts.append(c + t * (RHO + 0.006 * (1 - q)) + ring * (R * fl + lift * q))
                    nrm.append(ring)
                # over the rim, a quarter round
                for j in range(B):
                    ph = (j + 0.5) / B * np.pi / 2
                    ring = np.cos(th0) * u + np.sin(th0) * v
                    fl = 1 - 0.18 * max(0.0, -np.cos(th0))
                    nr = ring * np.cos(ph) - t * np.sin(ph)
                    pts.append(c + t * (RHO - RHO * np.sin(ph)) + ring * ((R - RHO) * fl + RHO * np.cos(ph)) + nr * lift)
                    nrm.append(nr)
                # round the end, winding in toward the hole
                for j in range(C):
                    q = (j + 1) / C
                    th = th0 + side * span * q
                    ring = np.cos(th) * u + np.sin(th) * v
                    fl = 1 - 0.18 * max(0.0, -np.cos(th))
                    rho = 1 + (rho1 - 1) * q ** 0.8
                    pts.append(c + ring * (R - RHO) * fl * rho - t * lift * (1 - 0.6 * q))
                    nrm.append(-t)
                pts, nrm = np.array(pts), np.array(nrm)
                M = len(pts)
                tt = np.linspace(0, 1, M)
                w = (0.0008 + 0.0007 * rs.random()) * (0.5 + 0.5 * np.sin(np.pi * np.clip(tt * 1.15, 0, 1)) ** 0.6)
                # (of a tone with the turns they lie on, darkening as they go
                # in: pale, they were flecks of paper on the end)
                rr = np.concatenate([np.ones(A + B), 1 + (rho1 - 1) * (np.arange(1, C + 1) / C) ** 0.8])
                lo = np.array([1 - 0.42 / 0.92 * max(0.0, -np.cos(th0 + side * span * q)) for q in np.concatenate([np.zeros(A + B), np.arange(1, C + 1) / C])])
                shade = (0.8 + 0.1 * rs.random()) * (0.62 + 0.38 * np.clip((rr - 0.15) / 0.85, 0, 1) ** 1.3) * lo
                m.ribbon(pts, nrm, w, shade, alpha_tip=0.0, seed=rs.random(), alpha_root=0.25)


def dome_radius(axis, R, tz):
    """A lady's roll's radius along it, both ends rounded over into a dome
    the hair is wound into (her front end is not left open)."""
    sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
    Rb = R * (1 - 0.14 * smooth(0.45, 0.9, tz))
    se = np.clip((sl[-1] - sl) / Rb, 0, 1)
    # (the front dome a little flatter than a half ball: a pointed nose
    # read as a cone)
    sf = np.clip(sl / (0.75 * R), 0, 1)
    r = Rb * np.sqrt(np.clip(1 - (1 - se) ** 2, 0, 1)) ** 0.8 * np.sqrt(np.clip(1 - (1 - sf) ** 2, 0, 1)) ** 0.7
    return np.maximum(r, 0.02 * R)


def roll_fuzz(skull, rolls, m, seed, n_side, n_end):
    """Single loose hairs over the side rolls, drawn at a hair's weight with
    the hairline's: along the roll's side, wound round it with the rest a
    little proud of the surface, some lying close their whole length, some
    with a free end springing off it; and over the open front end, from the
    rim part way round the spiral toward the hole. (Smooth, a roll is a
    paper tube from the side and a roll of tape from the end; broad loose
    locks over it read as bark or staples. Real dressed hair is never that
    clean: single hairs break its outline and cross its turns.) Their own
    random stream, so the rest of the groom is as it was."""
    rs = np.random.default_rng(seed)
    tz = np.linspace(0, 1, 400)
    for side in (-1, 1):
        for ri, (e0, a0, a1, R) in enumerate(rolls):
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            dome = getattr(skull, 'roll_ear', False)
            if dome:
                r = dome_radius(axis, R, tz)
            sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
            at = lambda q, X: np.stack([np.interp(q, sl, X[:, c]) for c in range(3)], -1)
            # the roll's own surface, as roll_tubes lays it (its lumps, and
            # pressed a little flat against the head), to lie just over it
            def surf(q, ang):
                t = np.interp(q, sl, tz)
                lump = 1 + 0.05 * np.sin(3 * ang + 11 * t + side) + 0.03 * np.sin(7 * ang - 5 * t)
                flat = 1 - 0.18 * np.clip(-np.cos(ang), 0, 1)
                return np.interp(q, sl, r) * lump * flat
            for k in range(n_side):
                M = 26
                tt = np.linspace(0, 1, M)
                q0 = sl[-1] * (0.1 + 0.78 * rs.random())
                a0_ = (rs.random() * 2 - 1) * 1.9
                # (wound with the rest, the odd one across them)
                dirn = 1.0 if rs.random() < 0.82 else -1.0
                span = dirn * (0.45 + 1.0 * rs.random()) * np.pi
                ang = a0_ + span * tt
                q = np.clip(q0 + 0.15 * R * np.abs(span) * tt + 0.003 * (rs.random() - 0.5) * np.sin(np.pi * tt), 0.08 * sl[-1], 0.93 * sl[-1])
                # never down between the roll and the head
                ok = np.cos(ang) > -0.45
                if ok.sum() < 7:
                    continue
                first_ok = np.argmax(ok)
                run = ok[first_ok:]
                last = first_ok + (np.argmin(run) if not run.all() else len(run))
                sel = slice(first_ok, last)
                ang, q, tt = ang[sel], q[sel], tt[sel]
                if len(ang) < 7:
                    continue
                u = np.linspace(0, 1, len(ang))
                ca, sa = np.cos(ang)[:, None], np.sin(ang)[:, None]
                N0, B0 = at(q, n0), at(q, b0)
                ring = norm(ca * N0 + sa * B0)
                if rs.random() < 0.45:
                    # a free end, springing off the roll
                    lift = R * (0.03 + 0.03 * rs.random()) + R * (0.12 + 0.3 * rs.random()) * u ** 2.2
                else:
                    # lying over it, a little slack in the middle
                    lift = R * (0.03 + 0.03 * rs.random() + (0.04 + 0.08 * rs.random()) * np.sin(np.pi * u))
                rad = surf(q, ang) * (1 + 0.0) + 0.04 * R + lift
                pts = at(q, axis) + ring * rad[:, None]
                w = (0.00022 + 0.0001 * rs.random()) * (1 - 0.5 * u)
                under = np.clip(-np.cos(ang), 0, 1)
                shade = (0.84 + 0.14 * rs.random()) * (0.92 - 0.4 * under)
                v0 = 0.02 * rs.random() if rs.random() < 0.5 else 0.76 + 0.02 * rs.random()
                m.ribbon(pts, ring, w, shade, alpha_tip=0.0, seed=rs.random(), vspan=(v0, v0 + 0.2), alpha_root=0.2)
            if dome:
                # over the rounded front end, winding in toward its dimple
                drdl = np.gradient(r) / np.maximum(np.gradient(sl), 1e-9)
                Rb = np.max(r)
                for k in range(n_end):
                    th0 = (k + rs.random()) / n_end * 2 * np.pi
                    if np.cos(th0) < -0.5:
                        continue
                    M = 26
                    u = np.linspace(0, 1, M)
                    qa = 0.75 * R + 0.002 + 0.006 * rs.random()
                    qb = 0.75 * R * (0.08 + 0.45 * rs.random())
                    q = qa + (qb - qa) * u ** 0.8
                    span = (0.5 + 1.1 * rs.random()) * np.pi
                    ang = th0 + side * span * u
                    ca, sa = np.cos(ang)[:, None], np.sin(ang)[:, None]
                    ring = norm(ca * at(q, n0) + sa * at(q, b0))
                    nb = norm(ring - at(q, T) * np.interp(q, sl, drdl)[:, None])
                    lift = R * (0.035 + 0.03 * rs.random()) + (R * (0.05 + 0.15 * rs.random()) * u ** 2 if rs.random() < 0.4 else 0.0)
                    pts = at(q, axis) + ring * surf(q, ang)[:, None] + nb * np.broadcast_to(lift, u.shape)[:, None]
                    w = (0.00022 + 0.0001 * rs.random()) * (1 - 0.5 * u)
                    rbq = np.clip(np.interp(q, sl, r) / Rb, 0, 1)
                    under = np.clip(-np.cos(ang), 0, 1)
                    shade = (0.82 + 0.12 * rs.random()) * (0.8 + 0.2 * np.clip(rbq / 0.8, 0, 1)) * (0.92 - 0.4 * under)
                    v0 = 0.02 * rs.random() if rs.random() < 0.5 else 0.76 + 0.02 * rs.random()
                    m.ribbon(pts, nb, w, shade, alpha_tip=0.0, seed=rs.random(), vspan=(v0, v0 + 0.2), alpha_root=0.2)
                continue
            # over the open front end
            i = int(round(0.07 * (len(tz) - 1)))
            c, t, u_, v_ = axis[i], T[i], n0[i], b0[i]
            RHO = 0.22 * R
            for k in range(n_end):
                th0 = (k + rs.random()) / n_end * 2 * np.pi
                if np.cos(th0) < -0.6:
                    continue
                span = (0.4 + 0.9 * rs.random()) * np.pi
                rho1 = 0.25 + 0.45 * rs.random()
                lift = 0.0003 + 0.0006 * rs.random()
                A, B, C = 5, 6, 18
                pts, nrm = [], []
                for j in range(A):
                    qq = j / A
                    th = th0 - side * 0.3 * (1 - qq)
                    ring = np.cos(th) * u_ + np.sin(th) * v_
                    fl = 1 - 0.18 * max(0.0, -np.cos(th))
                    pts.append(c + t * (RHO + 0.007 * (1 - qq)) + ring * (R * fl * 1.04 + lift * (0.5 + 0.5 * qq)))
                    nrm.append(ring)
                for j in range(B):
                    ph = (j + 0.5) / B * np.pi / 2
                    ring = np.cos(th0) * u_ + np.sin(th0) * v_
                    fl = 1 - 0.18 * max(0.0, -np.cos(th0))
                    nr = ring * np.cos(ph) - t * np.sin(ph)
                    pts.append(c + t * (RHO - RHO * np.sin(ph)) + ring * ((R * 1.04 - RHO) * fl + RHO * np.cos(ph)) + nr * lift)
                    nrm.append(nr)
                for j in range(C):
                    qq = (j + 1) / C
                    th = th0 + side * span * qq
                    ring = np.cos(th) * u_ + np.sin(th) * v_
                    fl = 1 - 0.18 * max(0.0, -np.cos(th))
                    rho = 1 + (rho1 - 1) * qq ** 0.8
                    # (the free end lifting off the face as it goes in)
                    pts.append(c + ring * (R - RHO) * fl * rho - t * (lift + 0.0012 * qq ** 2 * rs.random()))
                    nrm.append(-t)
                pts, nrm = np.array(pts), np.array(nrm)
                Mn = len(pts)
                uu = np.linspace(0, 1, Mn)
                w = (0.00022 + 0.0001 * rs.random()) * (1 - 0.5 * uu)
                rr = np.concatenate([np.ones(A + B), 1 + (rho1 - 1) * (np.arange(1, C + 1) / C) ** 0.8])
                shade = (0.8 + 0.12 * rs.random()) * (0.62 + 0.38 * np.clip((rr - 0.15) / 0.85, 0, 1) ** 1.3)
                v0 = 0.02 * rs.random() if rs.random() < 0.5 else 0.76 + 0.02 * rs.random()
                m.ribbon(pts, nrm, w, shade, alpha_tip=0.0, seed=rs.random(), vspan=(v0, v0 + 0.2), alpha_root=0.2)


def roll_axes(skull, rolls):
    """The side rolls' axes and radii, both sides, for the shade they cast."""
    tz = np.linspace(0, 1, 64)
    out = []
    for side in (-1, 1):
        for (e0, a0, a1, R) in rolls:
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            out.append((axis, r))
    return out


def roll_shade(P, N, axes):
    """How much light reaches each point (P, its normals N) past the side
    rolls: a roll lying on the hair shuts the sky out of the crease where it
    meets the head, and off the hair and the top of the ear just below it,
    the room's light coming mostly from above (unshaded, the rolls sat on
    the head like pale tubes stuck to it, nothing under them in shadow).
    The roll's own surface faces away from its axis and is left alone."""
    P = np.asarray(P, float)
    N = norm(np.asarray(N, float))
    vis = np.ones(len(P))
    for axis, r in axes:
        lo, hi = axis.min(0) - 0.05, axis.max(0) + 0.05
        idx = np.nonzero(np.all((P > lo) & (P < hi), 1))[0]
        for c0 in range(0, len(idx), 4096):
            ii = idx[c0:c0 + 4096]
            q = P[ii]
            d2 = np.sum((q[:, None, :] - axis[None]) ** 2, -1)
            k = d2.argmin(1)
            v = axis[k] - q
            d = np.maximum(np.linalg.norm(v, axis=1), 1e-6)
            v = v / d[:, None]
            R = np.maximum(r[k], 1e-4)
            facing = np.clip(np.sum(N[ii] * v, -1), 0, 1) ** 0.7
            # (a long roll shuts out a band of the sky about R/d wide, not
            # the (R/d)^2 of a ball; stronger below the roll than above it,
            # as the light falls; none past a few radii)
            occ = 1.2 * np.clip(R / d, 0, 1) * facing * (0.7 + 0.6 * np.clip(v[:, 1], 0, 1)) * smooth(5.0, 2.0, d / R)
            vis[ii] *= 1 - np.minimum(0.75, occ)
    return vis


# The side rolls' tubes carry this alpha (253 of 255) as their mark: the wig
# shader frays their outline into hairs where it finds it, and nothing else
# in the wig is drawn at it.
ROLL_ALPHA = 253 / 255


def ends_dense(n):
    """n points from 0 to 1, crowded toward both ends."""
    t = np.linspace(0, 1, 4097)
    dens = 1 + 8 * np.exp(-((t / 0.07) ** 2)) + 6 * np.exp(-(((1 - t) / 0.1) ** 2))
    cdf = np.concatenate([[0], np.cumsum(0.5 * (dens[1:] + dens[:-1]))])
    return np.interp(np.linspace(0, cdf[-1], n), cdf, t)


def roll_tubes(skull, C, rolls):
    """A man's side curls: rolls of hair lying along the head over the ears,
    following its curve round from the temple to behind the ear, the hairs
    wound round each (one tile of the texture round, a little helically).
    The front end is a full, open spiral; behind, the roll thins a little
    and closes in a rounded end, the hair wound into it, half sunk into the
    hair combed back over it."""
    ms = Mesh()
    for side in (-1, 1):
        for (e0, a0, a1, R) in rolls:
            NA, NZ = 64, 130
            # (the seam where the grid closes round on itself turned in
            # against the head: on the roll's outer side, every pixel
            # astride it took the texture's coarsest level and the roll had
            # a dotted black line along it)
            ang = np.linspace(np.pi, 3 * np.pi, NA)
            # (closer together at the ends, the open spiral at the front and
            # the rounded end behind)
            tz = ends_dense(NZ)
            axis, T, n0, b0, r = roll_axis(skull, side, e0, a0, a1, R, tz)
            # the front end is not closed: the hair was wound on a paper, and
            # the roll is open down its middle, the hairs spiralling into a
            # shadowed hole (closed, it reads as a sawn log)
            # (a fifth of the roll across, ringed by a bright lip, it read as
            # the bore of a loudspeaker)
            HOLE = 0.15
            # (the rim rounded over, a quarter round of RHO from the end face
            # into the roll's side: cut square, it read as a sawn tube)
            RHO = 0.22 * R
            r = np.where(tz < 0.07, HOLE * R + (R - RHO - HOLE * R) * np.clip(tz / 0.07, 0, 1) ** 0.45, r)
            # A lady's small curls are closed at the front as behind, rounded
            # over, the hair wound into the end in a soft spiral that sinks
            # to a shallow dimple. (Open, on her small pale curls the turns
            # of the end and the dark hole in the middle read as the end of
            # a roll of tape or paper, however they were shaded.)
            dome = getattr(skull, 'roll_ear', False)
            if dome:
                r = dome_radius(axis, R, tz)
            ca, sa = np.cos(ang)[:, None, None], np.sin(ang)[:, None, None]
            ring = ca * n0[None] + sa * b0[None]                                   # (NA,NZ,3)
            sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
            # the rounded back end: the hair wound into it in a spiral, its
            # turns grooved, closing on a small dimple where the end of the
            # hair was tucked in
            Rb = np.max(r)
            backw = (1 - smooth(0.8 * Rb, 1.05 * Rb, sl[-1] - sl))[None, :]
            rb = np.clip(r / Rb, 0, 1)[None, :]
            spb = np.abs(np.sin(np.pi * (2.6 * rb + 0.12 * np.sin(3 * ang[:, None] + side) - side * ang[:, None] / (2 * np.pi)))) ** 0.6
            pit = backw * np.exp(-((rb / 0.2) ** 2))
            if dome:
                frontw = (1 - smooth(0.7 * Rb, 0.95 * Rb, sl))[None, :]
                # (fewer, softer turns than behind, wandering: the front is
                # the end that is looked at)
                spf = np.abs(np.sin(np.pi * (2.2 * rb + 0.15 * np.sin(2 * ang[:, None] + 1.3 * side) + side * ang[:, None] / (2 * np.pi)))) ** 0.6
                pitf = frontw * np.exp(-((rb / 0.16) ** 2))
            else:
                frontw, spf, pitf = np.zeros((1, NZ)), 1.0, 0.0
            # pressed a little flat against the head, and not quite even
            lump = 1 + 0.05 * np.sin(3 * ang[:, None] + 11 * tz[None, :] + side) + 0.03 * np.sin(7 * ang[:, None] - 5 * tz[None, :])
            flat = 1 - 0.18 * np.clip(-np.cos(ang), 0, 1)[:, None]
            # A roll is not a smooth tube: it was wound from locks laid side
            # by side along it, each a band of hair a few millimetres wide
            # going round it with the hairs, rounded across and parted from
            # the next by a shadowed groove (smooth, it reads as putty).
            # The bands follow the hairs' own helix (Tw: 0.15 along for each
            # unit round), two to the turn so the phase meets itself
            # round the back; uneven in width and fullness.
            # (one band to the turn, its width wandering: two, evenly
            # spaced and grooved, stacked the roll into rings like a roll of
            # paper)
            BW = 0.15 * R * 2 * np.pi
            ph = sl[None, :] / BW - ang[:, None] / (2 * np.pi)
            ph = ph + 0.22 * np.sin(np.pi * ph * 0.7 + 1.0 + side) + 0.12 * np.sin(2.3 * np.pi * ph + 2.0) + 0.06 * np.sin(2 * ang[:, None] + 3.1 * side)
            band = np.abs(np.sin(np.pi * ph)) ** 0.55
            full = (0.7 + 0.3 * np.sin(sl[None, :] / 0.011 + 2.0 * side + 1.3)) * (0.7 + 0.3 * np.sin(2 * ang[:, None] + sl[None, :] / 0.007 + side))
            # the open front end: the hair spiralling in, three turns from
            # the rim down to the hole, a groove between each
            endw = 1 - smooth(0.05, 0.075, tz)[None, :]
            if dome:
                endw = np.zeros_like(endw)
            rn = np.clip((r - HOLE * R) / (R - RHO - HOLE * R), 0, 1)[None, :]
            # (the turns not quite even: a hand-wound curl's spiral wanders,
            # its grooves deeper in one place than another)
            # (low lobes only: three- and five-fold wobbles drew the turns
            # as polygons, a nut rather than a curl)
            # (five fine turns, not three broad ones: three grooves a few
            # millimetres apart, evenly dark, ringed the end like a target)
            sph = 5.0 * rn + 0.16 * np.sin(ang[:, None] + side) + 0.08 * np.sin(2 * ang[:, None] + 2.0 * side) + 0.05 * np.sin(7 * rn + 3 * ang[:, None]) + side * ang[:, None] / (2 * np.pi)
            sp = np.abs(np.sin(np.pi * sph)) ** 0.6
            gd = 0.75 + 0.25 * np.sin(2 * ang[:, None] + 1.0 + side)
            # (the end's outline round: the lumps along the roll, carried out
            # over its end, cut its rim into facets)
            lump_e = 1 + (lump - 1) * (1 - 0.8 * endw)
            # the rim: the rows just behind the end face carried round a
            # quarter circle of RHO, by length along it (the radius rising
            # from the face's to the roll's, the rows drawn forward to the
            # face), then eased back to their own places along the roll
            sl_rim = np.interp(0.07, tz, sl)
            d = np.clip(sl - sl_rim, 0, None)
            LF = RHO * np.pi / 2
            phi = np.clip(d / RHO, 0, np.pi / 2)
            fil_r = np.where(d < LF, RHO * (1 - np.sin(phi)), 0.0) * (tz >= 0.07)
            fil_a = np.where(d < LF, RHO * (1 - np.cos(phi)) - d, (RHO - LF) * (1 - smooth(LF, LF + 4 * RHO, d))) * (tz >= 0.07)
            if dome:
                fil_r, fil_a = np.zeros_like(fil_r), np.zeros_like(fil_a)
            rr = (r - fil_r)[None, :] * lump_e * flat * (1 + (1 - endw) * (1 - backw) * 0.035 * full * (band - 0.62))
            P = axis[None] + ring * rr[..., None] + T[None] * fil_a[None, :, None]
            # the end face brought back nearly flat, level with the outer
            # turn, the innermost turns sinking a little toward the hollow
            # (left as the radius came, the inner turns stood out in a cone,
            # a roll of tape telescoped)
            fl = np.clip(sl_rim - sl, 0, None)[None, :] * 0.85 + endw * R * 0.1 * (1 - rn) ** 2
            if dome:
                fl = np.zeros_like(fl)
            # (the spiral's grooves sunk into the end, each turn rounded)
            P = P + T[None] * (fl + endw * 0.0008 * gd * (1 - sp))[..., None]
            # (and into the back end, along its dome; the dimple in its middle)
            drb = np.gradient(r) / np.maximum(np.linalg.norm(np.gradient(axis, axis=0), axis=-1), 1e-6)
            Nb = norm(ring - T[None] * drb[None, :, None])
            P = P - Nb * (backw * 0.0013 * (1 - spb) + 0.1 * R * pit + frontw * 0.0009 * (1 - spf) * smooth(0.15, 0.45, rb) + 0.025 * R * pitf)[..., None]
            # normals from the surface itself, round the seam where the first
            # and last columns meet
            def wrapd(X):
                nx = np.concatenate([X[1:2], X[2:], X[1:2]], 0)
                pv = np.concatenate([X[-2:-1], X[:-2], X[-2:-1]], 0)
                return nx - pv
            dA = wrapd(P)
            dZ = np.gradient(P, axis=1)
            Nn = norm(np.cross(dZ, dA))
            # (out of the roll, as the analytic ones were)
            dr = np.gradient(r) / np.maximum(np.linalg.norm(np.gradient(axis, axis=0), axis=-1), 1e-6)
            N0 = norm(ring - T[None] * dr[None, :, None])
            Nn = np.where(np.sum(Nn * N0, -1, keepdims=True) < 0, -Nn, Nn)
            Nn = norm(Nn + 0.25 * N0)
            # the hairs run round the roll, wound a little along it, each
            # turn of the wind at its own pitch: laid by hand, no two turns
            # lie quite alike. (At one pitch the whole roll's hairs lay
            # parallel and caught the light in a single unbroken line down
            # its length, and dark hair read as a rubber tube with a
            # stripe; turn by turn, the sheen breaks into glints staggered
            # along it.) The pitch changes at the groove between turns.
            kb = np.floor(ph)
            def turn_rand(k, a, b):
                return np.sin(k * a + b + 1.7 * side) * 0.5 + np.sin(k * a * 2.3 + 2 * b + side) * 0.5
            fb = ph - kb
            tw0, tw1 = turn_rand(kb, 2.1, 0.4), turn_rand(kb + 1, 2.1, 0.4)
            tilt = 0.3 * (tw0 + (tw1 - tw0) * smooth(0.85, 1.0, fb))
            Tw = norm(-sa * n0[None] + ca * b0[None] + (0.15 + tilt)[..., None] * T[None])
            # (and each turn a little lighter or darker than the next, as the
            # locks it was wound from were)
            sh0, sh1 = turn_rand(kb, 3.7, 1.9), turn_rand(kb + 1, 3.7, 1.9)
            turn_shade = 1 + 0.1 * (sh0 + (sh1 - sh0) * smooth(0.85, 1.0, fb))
            # (across the hairs, the texture laid along their helix, a tile
            # to each turn of the wind, its clumps a millimetre or so: laid
            # square to the roll a tile to 3 cm, its clumps stacked into
            # rings, a ribbed hose)
            UV = np.stack([np.broadcast_to(ang[:, None] / (2 * np.pi) + sl[None, :] / 0.05, (NA, NZ)),
                           sl[None, :] / BW - ang[:, None] / (2 * np.pi)], -1)
            # in shadow where it lies against the head and down its underside,
            # in the grooves, and deep in the spiral of its front end
            under = np.clip(-np.cos(ang), 0, 1)[:, None]
            # (the end darkening evenly from its rim into the hole, the turns
            # only a faint groove each: darker turns between lighter ones and
            # a bright lip round the hole read as rings on a target)
            groove = (1 - endw) * (1 - 0.16 * full * (1 - band)) + endw * (0.8 + 0.2 * sp ** (1.0 / gd))
            groove = groove * (1 - backw) + backw * (0.68 + 0.32 * spb) * (1 - 0.3 * pit)
            groove = groove * (1 - frontw) + frontw * (1 - (0.2 * (1 - spf)) * smooth(0.15, 0.45, rb)) * (1 - 0.15 * pitf)
            # (over the end, by how far out from the hole: by tz, most of the
            # end lay at its darkest and lightened only in a band at the rim,
            # a dark ring inside a light one)
            face = (0.6 + 0.4 * rn ** 1.3) * endw + (1 - endw) * (0.6 + 0.4 * smooth(0.0, 0.08, tz))[None, :]
            if dome:
                # (the dome a shade darker toward its middle, the hair wound
                # tighter into it)
                face = np.broadcast_to((0.8 + 0.2 * np.clip(rb / 0.8, 0, 1) ** 0.7), (NA, NZ))
            shade = (0.92 - 0.42 * under) * face * (1 - 0.25 * smooth(0.75, 1.0, tz))[None, :] * groove
            shade = shade * (1 + (turn_shade - 1) * (1 - endw) * (1 - backw))
            # (its alpha a byte short of whole: the mark by which the wig
            # shader knows the roll, to fray its outline into hairs)
            ms.grid(P, Nn, UV, shade, np.full((NA, NZ), ROLL_ALPHA), T=Tw)
            if dome:
                continue
            # the hole: from the lip of the front end down into the roll, its
            # walls the innermost turns of hair, darkening as they go in, and
            # closed at the bottom
            K = 9
            dd = np.linspace(1.5, 0.0, K)                                       # depth, in roll radii
            rh = R * HOLE * np.clip((1.5 - dd) / 0.35, 0, 1) ** 0.5
            # (the hole wanders off the axis a little, as a hand-rolled curl's does)
            off = (n0[0] * 0.08 + b0[0] * 0.06 * side) * R
            lip = sl_rim * 0.85 + R * 0.1
            Ph = axis[0][None, None] + T[0][None, None] * (lip + dd * R)[None, :, None] + ring[:, :1] * rh[None, :, None] + off * smooth(0.0, 1.5, dd)[None, :, None]
            Nh = np.broadcast_to(-ring[:, :1], Ph.shape).copy()
            Twh = np.broadcast_to(Tw[:, :1], Ph.shape)
            # (the spiral: the hairs creep round as they go in)
            UVh = np.stack([ang[:, None] / (2 * np.pi) + dd[None, :] * 0.35, np.broadcast_to(-dd[None, :] * R / 0.03, (NA, K))], -1)
            # (its lip as dark as the end round it, and darker going in, on
            # the side against the head as the end is)
            shh = (0.92 - 0.42 * under[:, :1]) / 0.92 * (0.2 + 0.36 * (1 - smooth(0.0, 1.0, dd)) ** 1.2)[None, :]
            ms.grid(Ph, Nh, UVh, shh, np.ones((NA, K)), T=Twh)
    return ms


def sheet_locks(skull, key, flow, lift, m, rs, n, nfly, under=None):
    """Locks lying loose over the combed surface. Combed hair is never one
    smooth sheet: locks of a few dozen hairs ride on it at heights of their
    own, part from it and sink back into it, and break its outline; here and
    there a single hair has strayed from its lock. Each starts at the
    hairline or somewhere behind it and is combed the same way as the hair
    under it."""
    for k in range(n + nfly):
        fly = k >= n
        a = (rs.random() * 2 - 1) * np.pi
        # (rooted at the hairline or up to a hand's breadth behind it)
        depth = 0.05 + rs.random() ** 1.2 * 0.5
        e0 = hairline_elev(a, key) - 0.03 + jag(a, key) + depth
        d0 = from_angles(np.array(a), np.array(e0))
        s0 = depth * 0.09
        front = math.cos(a)
        smax = (0.1 + 0.22 * rs.random()) if fly else (0.05 + 0.2 * rs.random())
        rise = (0.0015 + 0.004 * rs.random()) if fly else (0.0005 + 0.0011 * rs.random())
        bulge = 0.0015 * rs.random() if rs.random() < 0.25 else 0.0

        # (both its ends sunk a millimetre into the combed hair: a lock
        # comes out of the hair and goes back into it, it is not laid on)
        def lf(s, d, s0=s0, front=front, smax=smax, rise=rise, bulge=bulge):
            t = min(1.0, s / smax)
            env = max(0.0, math.sin(math.pi * min(1.0, t * 1.1)))
            return lift(s0 + s, front) - 0.0012 + (rise + 0.0012) * env ** 0.7 + bulge * env

        def fl(p, d, s, smax=smax):
            return None if s > smax else flow(p, d, s)

        pts, nrms, _ = trace(skull, d0, fl, 70, STEP * 0.45, lf, 0.5 if fly else 0.3, rs)
        if len(pts) < 6:
            continue
        M = len(pts)
        tt = np.linspace(0, 1, M)
        # Shaded along the hair it lies in. A lock rising a millimetre or two
        # off the combed hair and sinking back tilts its hairs four or five
        # degrees out of it, and its wave sways them as much again, while the
        # hairs' highlight is a band only three or four degrees wide: each
        # lock caught the shine where the hair round it did not, or missed
        # it where it did, and the head was patched with pale flakes and dark
        # drips. Its hairs are shaded along the combed hair's slope instead,
        # and nearly along the comb's own direction, its outline left as it lies.
        sk = np.arange(M) * STEP * 0.45
        bed = skull.point(nrms, np.array([lift(s0 + q, front) for q in sk]))
        tb = norm(np.gradient(bed, axis=0))
        up = np.sum(tb * nrms, -1, keepdims=True)
        tp = tb - up * nrms
        lp = np.linalg.norm(tp, axis=-1, keepdims=True)
        comb = []
        for p, d, q, t0 in zip(pts, nrms, sk, tp):
            g = flow(p, d, q)
            if g is not None:
                g = g - np.dot(g, d) * d
            comb.append(t0 if g is None or np.linalg.norm(g) < 1e-6 else norm(g) * np.linalg.norm(t0))
        comb = np.array(comb)
        tp = norm(0.2 * norm(tp) + 0.8 * norm(comb)) * lp
        if not fly:
            shade_t = norm(tp + up * nrms)
        else:
            shade_t = None
        # (shaded as the combed hair it lies on, a little lighter for lying
        # over it: a lock of a light colour laid over the darker roots or a
        # tress's parting stands out as a pale stroke with a cut end)
        sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        base = under(a, s0 + sl) if under is not None else np.ones(M)
        dressed = key == 'f'
        if fly:
            w = np.full(M, 0.0011 + 0.0005 * rs.random())
            shade = base * (1.04 if dressed else 1.12)
        else:
            # (a lady's pomaded hair lies close: her locks narrower and of a
            # tone with the hair under them, not pale flames licking up it)
            w = ((0.003 + 0.004 * rs.random()) if dressed else (0.004 + 0.007 * rs.random())) * (0.15 + 0.85 * np.sin(np.pi * np.clip(tt * 1.1, 0, 1)) ** 0.8)
            shade = base * ((0.96 + 0.08 * rs.random()) if dressed else (1.0 + 0.14 * rs.random()))
        # (it comes out of the hair a few hairs at a time, not as a lock cut
        # square at its root)
        m.ribbon(pts, nrms, w, shade, alpha_tip=0.0 if fly else 0.1, seed=rs.random(), alpha_root=0.3, shade_t=shade_t)


def hairline_fuzz(skull, key, flow, lift, m, rs, n):
    """The fine short hairs along the hairline: rooted in the skin at and a
    little below the edge of the combed hair, each a few millimetres long,
    lying the way the hair is combed and rising to slip in under it, so the
    hair grows out of the scalp rather than stopping on it in a line."""
    for k in range(n):
        a = (rs.random() * 2 - 1) * np.pi
        back = max(0.0, -math.cos(a))
        front = max(0.0, math.cos(a))
        # (the ear: the hair runs above it, nothing grows on it)
        e_h = hairline_elev(a, key) - 0.03 + jag(a, key)
        e0 = e_h - rs.random() ** 1.5 * (0.035 + (0.045 if key == 'f' else 0.02) * back) + 0.01
        d0 = from_angles(np.array(a), np.array(e0))
        L = (0.004 + 0.008 * rs.random()) * (1 + 0.35 * back)
        # how far below the sheet's roots it starts, in metres of the comb
        below = max(0.0, (e_h - e0)) * 0.1

        def lf(s, d, L=L, cs=math.cos(a), below=below):
            t = min(1.0, s / L)
            return 0.0002 + max(0.0, lift(max(0.0, s - below), cs) - 0.0006) * t * t

        def fl(p, d, s, L=L):
            return None if s > L else flow(p, d, s)

        pts, nrms, _ = trace(skull, d0, fl, 14, 0.0014, lf, 0.4, rs)
        if len(pts) < 3:
            continue
        M = len(pts)
        tt = np.linspace(0, 1, M)
        # (single hairs: a sliver of the lock's broken edge, finer than a
        # pixel at speaking distance, fading in from the skin)
        w = (0.00025 + 0.00015 * rs.random()) * (1 - 0.5 * tt)
        shade = np.full(M, 0.8 + 0.25 * rs.random())
        v0 = 0.02 * rs.random() if rs.random() < 0.5 else 0.76 + 0.02 * rs.random()
        m.ribbon(pts, nrms, w, shade, alpha_tip=0.0, seed=rs.random(), vspan=(v0, v0 + 0.2), alpha_root=0.25)


def chignon(skull, G, m, rs):
    """A lady's chignon: the hair gathered at the crown twisted into a rope of
    three strands and coiled on itself, each turn riding up on the last,
    where its end is tucked under; locks of the twist lie a little loose
    along it. (Locks coiled at random over the crown read as a haystack.)
    Returns the rope, drawn with the combed-surface texture; the loose locks
    go into m."""
    ms = Mesh()
    up = norm(G)
    ex = np.array([1.0, 0, 0]); ey = norm(np.cross(up, ex))
    base = skull.point(G, 0.0105)
    NZ, NA = 220, 30
    t = np.linspace(0, 1, NZ)
    TURNS, R0, R1 = 2.0, 0.031, 0.005
    phi = 0.5 + t * TURNS * 2 * np.pi
    rho = R0 - (R0 - R1) * t
    # the rope thick where it leaves the hair and thinner as it winds in,
    # rising out of the hair at its start and tucked away at its end
    rr = 0.0108 * (1 - 0.4 * t) * np.clip(t / 0.07, 0, 1) ** 0.5 * (1 - 0.85 * smooth(0.93, 1.0, t))
    rr = np.maximum(rr, 4e-4)
    # (each turn riding up on the one outside it, so the coil stands as a
    # rounded cone at the crown: laid flat it was lost in the silhouette)
    h = 0.002 + rr * 0.85 + 0.024 * smooth(0.0, 0.95, t) ** 0.8
    radial = np.cos(phi)[:, None] * ex + np.sin(phi)[:, None] * ey
    axis = base + radial * rho[:, None] + up * h[:, None]
    T = norm(np.gradient(axis, axis=0))
    n0 = norm(up - T * np.sum(up * T, -1, keepdims=True))
    b0 = np.cross(T, n0)
    sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
    # the twist: each strand of the rope turns once round it in some 4 cm
    tw = np.concatenate([[0], np.cumsum(2 * np.pi / 0.04 * np.diff(sl))])
    ang = np.linspace(0, 2 * np.pi, NA)
    A = ang[None, :]
    ca, sa = np.cos(A)[..., None], np.sin(A)[..., None]
    ring = ca * n0[:, None] + sa * b0[:, None]
    around = -sa * n0[:, None] + ca * b0[:, None]
    # three strands, each rounded, a groove between each and the next
    ph = A - tw[:, None]
    strand = 0.5 + 0.5 * np.cos(3 * ph)
    rad = rr[:, None] * (0.9 + 0.12 * strand)
    # (pressed a little flat underneath, against the hair it lies on)
    rad = rad * np.where(np.cos(A) < 0, 1 - 0.25 * np.cos(A) ** 2, 1.0)
    P = axis[:, None] + ring * rad[..., None]
    # the hairs follow the strands round the rope
    k = rr[:, None] * 2 * np.pi / 0.04
    Tw = norm(T[:, None] + around * k[..., None])
    Nn = norm(ring - around * (0.12 * rr[:, None] * -3 * np.sin(3 * ph) / np.maximum(rad, 1e-4))[..., None] * 0.5)
    UV = np.stack([sl[:, None] / 0.06 + 0 * A, 3 * (A - tw[:, None]) / (2 * np.pi)], -1)
    under = np.clip(-np.cos(A), 0, 1)
    shade = (0.92 - 0.45 * under) * (0.72 + 0.28 * strand) * (0.6 + 0.4 * smooth(0.0, 0.1, t))[:, None] * (1 - 0.35 * smooth(0.85, 1.0, t))[:, None]
    ms.grid(P, Nn, UV, shade, np.ones((NZ, NA)), T=Tw)
    # locks of the twist lying a little loose on it, following its strands
    for q in range(40):
        t0 = 0.06 + 0.78 * rs.random()
        dt = 0.08 + 0.14 * rs.random()
        M = 40
        tt = np.clip(t0 + np.linspace(0, dt, M), 0, 0.97)
        # (each sample a different point of the rope: a repeated one has no
        # direction along the lock)
        idx = np.unique(np.clip((tt * (NZ - 1)).round().astype(int), 0, NZ - 1))
        M = len(idx)
        a0 = rs.random() * 2 * np.pi
        aa = a0 + tw[idx] - tw[idx[0]]
        keep = np.cos(aa) > -0.35
        if keep.sum() < 8:
            continue
        ca2, sa2 = np.cos(aa)[:, None], np.sin(aa)[:, None]
        rg = ca2 * n0[idx] + sa2 * b0[idx]
        lift = rr[idx] * (1.02 + 0.05 * rs.random() + 0.04 * np.sin(np.pi * np.linspace(0, 1, M)))
        pts = axis[idx] + rg * lift[:, None]
        pts, rg = pts[keep], rg[keep]
        n = len(pts)
        w = (0.003 + 0.003 * rs.random()) * (0.4 + 0.6 * np.sin(np.pi * np.linspace(0, 1, n)) ** 0.7)
        sh = np.full(n, (0.85 + 0.2 * rs.random()) * (0.75 + 0.25 * float(np.clip(np.mean(np.sum(rg * up, -1)), 0, 1))))
        m.ribbon(pts, rg, w, sh, alpha_tip=0.1, seed=rs.random(), alpha_root=0.2)
    return ms



def groom(key):
    P = load_head(key)
    female = key == 'f'
    C = (0, 0.02, 0.035)
    skull = Skull(P, C)
    m = Mesh()
    rs = np.random.default_rng(11 if female else 12)

    # the gathering point, as a direction from the skull's centre
    if female:
        G = norm(np.array([0, 0.62, -0.78]))   # the chignon, high at the back
    else:
        G = norm(np.array([0, -0.5, -0.86]))   # the queue, at the nape
    end = skull.point(G, 0.0)

    def flow(p, d, s):
        v = end - p
        dist = np.linalg.norm(v)
        if dist < 0.006 or s > 0.42:
            return None
        if female:
            # up and back into the chignon
            return v / dist
        # combed straight back from the brow, then drawn to the queue at the
        # nape, hair from below it brushed up into it
        w = float(smooth(0.085, 0.01, p[2]))
        comb = np.array([0.0, 0.25, -1.0])
        return norm(comb * (1 - w) + v / dist * w)

    def lift(s, c):
        # (c: the cosine of the root's azimuth, 1 at the brow, -1 at the nape)
        front, back = max(0.0, c), max(0.0, -c)
        # hair that has come further lies over hair rooted where it passes
        if female:
            # (swept up from the nape the hair is drawn tight and lies flat
            # on the neck and the back of the skull for its first few
            # centimetres, thickening only as it nears the chignon: not a
            # thick edge hanging over the neck like a bob)
            base = 0.0015 + 0.011 * float(smooth(0.045 * back ** 1.5, 0.1 + 0.03 * back ** 1.5, s))
        else:
            base = 0.0015 + 0.0075 * float(smooth(0.0, 0.1, s))
        if female:
            # the pompadour: hair from the front rises over a cushion, from
            # the roots up (not standing off the brow at the hairline)
            # (lying close for its first centimetre, so the hairline itself
            # is not lifted off the brow as a visor)
            # (a round pouf, carried well back over the crown and round
            # the temples, not a ledge over the brow on a flat top)
            rise = float(smooth(0.01, 0.075, s)) * (1 - float(smooth(0.1, 0.2, s)))
            return base + 0.021 * front ** 1.3 * rise
        # a man's: a little toupee at the front, then close over the crown
        return base + 0.008 * front ** 3 * math.sin(min(math.pi, s / 0.06 * math.pi))

    sheet, under = combed(skull, key, C, G, flow, lift)
    if female:
        skull.roll_ear = True
    # a man's single roll over each ear; a woman's pair of small curls laid
    # one above the other behind the temple, the lower set back behind the
    # top of the ear (level with the upper, it ran through the ear's rim)
    ROLLS = ((-0.13, 1.2, 2.35, 0.0135),) if not female else ((0.1, 1.48, 2.25, 0.0122), (-0.17, 1.8, 2.33, 0.0112))
    if female:
        sink_under_rolls(skull, sheet, ROLLS)
    sheet.append(roll_tubes(skull, C, ROLLS))
    if female:
        # (the rope in the combed surface's texture, its loose locks in m)
        sheet.append(chignon(skull, G, m, rs))
    first = len(sheet.I)
    # (more over a lady's: her dressed hair is evened out, and with few the
    # rolls were smooth white pipes)
    # (none over a lady's: her rolls are pomaded smooth, and the locks laid
    # round them, each cut off square at both ends and a shade of its own,
    # patched the roll like bark or a bandage. Still drawn, into nothing,
    # so that the random stream the rest of the groom takes is as it was)
    roll_locks(skull, ROLLS, Mesh() if female else m, rs, 26 if female else 16)
    # (a lady's rolls closed without them: on her smaller, paler curls the
    # loose ends lay over the rim as pale hooks, staples in a roll of paper)
    if not female:
        roll_end_wisps(skull, ROLLS, m, 72)
    sheet_locks(skull, key, flow, lift, m, rs, 200 if female else 260, 30 if female else 30, under)
    # (the fine hairs last, their own group: drawn at a hair's weight, not
    # the ribbon's)
    fuzz = first + len(m.I)
    hairline_fuzz(skull, key, flow, lift, m, rs, 2400 if female else 1800)
    roll_fuzz(skull, ROLLS, m, 91, 70 if female else 60, 22 if female else 18)

    sheet.append(m)
    # the rolls' shade on the hair under them, and on the skin (the ear,
    # the temple), which the skin shader takes from the head's vertices
    axes = roll_axes(skull, ROLLS)
    vis = roll_shade(sheet.P, sheet.N, axes)
    sheet.C = [(c[0] * s, c[1] * s, c[2] * s, c[3]) for c, s in zip(sheet.C, vis)]
    HP, HN = load_head(key, normals=True)
    head_vis = roll_shade(HP, HN, axes)
    print('  roll shade: hair', int((vis < 0.95).sum()), 'head', int((head_vis < 0.95).sum()), 'vertices')
    sheet.write(os.path.join(D, 'hair_' + key + '.bin'), first, fuzz, head_vis)


def shell_texture(W=512, H=512):
    """The combed surface's hairs: along u, a tile that repeats both ways;
    the hairs part into clumps a few millimetres across, darker between, and
    alpha thins the gaps (the hairline dissolves into single hairs)."""
    r = np.random.default_rng(9)
    u = np.arange(W)[None, :] / W
    v = np.arange(H)[:, None] / H
    wrap = lambda x: (x + 0.5) % 1.0 - 0.5
    NCL = 9
    clump = np.zeros((H, W))
    for k in range(NCL):
        c0 = (k + 0.5 + (r.random() - 0.5) * 0.5) / NCL
        drift = c0 + 0.008 * np.sin(2 * np.pi * u * (1 + r.integers(2)) + r.random() * 6)
        wc = 0.42 / NCL * (0.8 + 0.4 * r.random())
        clump = np.maximum(clump, np.exp(-(wrap(v - drift) / wc) ** 2))
    col = np.zeros((H, W)); pres = np.zeros((H, W))
    for k in range(420):
        c = r.random()
        wv = (0.7 + 0.9 * r.random()) / H
        wander = c + 0.004 * np.sin(2 * np.pi * u * (1 + r.integers(3)) + r.random() * 6)
        prof = np.exp(-(wrap(v - wander) / wv) ** 2)
        vis = 0.65 + 0.35 * np.sin(2 * np.pi * u * r.integers(1, 3) + r.random() * 6)
        col = np.maximum(col, prof * (0.4 + 0.6 * r.random()) * vis)
        pres = np.maximum(pres, prof)
    # (combed hair lies smooth: the clumps shade it gently, not in stripes)
    col = (0.42 + 0.58 * col) * (0.74 + 0.26 * clump)
    alpha = np.clip(0.5 + 0.5 * pres * (0.4 + 0.6 * clump), 0, 1)
    img = np.dstack([col, col, col, alpha])
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(D, 'hair_shell.webp'), 'WEBP', lossless=True)


def strand_texture(W=512, H=128):
    """One lock: hairs along u, across v; alpha thins the lock's edges into
    separate hairs."""
    v = np.linspace(0, 1, H)[:, None]
    u = np.linspace(0, 1, W)[None, :]
    col = np.zeros((H, W)); alpha = np.zeros((H, W))
    r = np.random.default_rng(5)
    # the lock parts into a few clumps, each of many hairs, with darker
    # gaps between them where the hair beneath shows in shadow
    NCL = 7
    centres = (np.arange(NCL) + 0.5 + (r.random(NCL) - 0.5) * 0.5) / NCL
    clump = np.zeros((H, W))
    for c0 in centres:
        wc = 0.45 / NCL * (0.8 + 0.4 * r.random())
        drift = c0 + 0.02 * np.sin(u * 2 * np.pi * (1 + r.integers(2)) + r.random() * 6)
        clump = np.maximum(clump, np.exp(-((v - drift) / wc) ** 2))
    for k in range(160):
        c = r.random()
        wv = 0.0025 + 0.004 * r.random()
        wander = c + 0.012 * np.sin(u * 2 * np.pi * (1 + r.integers(3)) + r.random() * 6)
        prof = np.exp(-((v - wander) / wv) ** 2)
        bright = 0.5 + 0.5 * r.random()
        col = np.maximum(col, prof * bright)
        edge = 1 - smooth(0.32, 0.5, np.abs(c - 0.5))
        alpha = np.maximum(alpha, prof * (0.55 + 0.45 * edge))
    col *= 0.45 + 0.55 * clump
    alpha *= 0.5 + 0.5 * clump
    core = 1 - smooth(0.25, 0.48, np.abs(v - 0.5))
    alpha = np.clip(np.maximum(alpha * 1.3, core), 0, 1)
    col = 0.35 + 0.65 * col
    img = np.dstack([col, col, col, alpha])
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(D, 'hair_lock.webp'), 'WEBP', lossless=True)


for k in ('f', 'm'):
    groom(k)
strand_texture()
shell_texture()
