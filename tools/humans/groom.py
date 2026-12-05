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


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def load_head(key):
    b = open(os.path.join(D, key + '.bin'), 'rb').read()
    _, _, nv, _ = struct.unpack('<4I', b[:16])
    P = np.frombuffer(b, np.float32, nv * 3, 16).reshape(-1, 3) - HEAD
    return P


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
        q = q[~ear & ~face & (P[:, 1] > -0.13)]
        r = np.linalg.norm(q, axis=1)
        a = np.arctan2(q[:, 0], q[:, 2])
        e = np.arcsin(np.clip(q[:, 1] / r, -1, 1))
        ia = ((a + np.pi) / (2 * np.pi) * self.NA).astype(int) % self.NA
        ie = np.clip(((e + np.pi / 2) / np.pi * self.NE).astype(int), 0, self.NE - 1)
        R = np.zeros((self.NE, self.NA))
        np.maximum.at(R, (ie, ia), r)
        # fill the empty bins (the face, the ears, below the jaw) from their
        # neighbours, then soften
        for _ in range(200):
            z = R == 0
            if not z.any():
                break
            s = np.zeros_like(R); c = np.zeros_like(R)
            for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                Rn = np.roll(np.roll(R, dj, 0), di, 1)
                s += Rn; c += Rn > 0
            R = np.where(z & (c > 0), s / np.maximum(c, 1), R)
        raw = R.copy()
        for _ in range(3):
            R = 0.5 * R + 0.125 * (np.roll(R, 1, 0) + np.roll(R, -1, 0) + np.roll(R, 1, 1) + np.roll(R, -1, 1))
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

    def ribbon(self, pts, nrm, width, shade, alpha_tip=0.0, uscale=1.0, seed=0.0):
        """A ribbon along pts (M,3) lying on the surface whose normals are nrm."""
        M = len(pts)
        t = np.gradient(pts, axis=0)
        t = norm(t)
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
                self.T.append(t[k])
                self.UV.append((s[k] * uscale / 0.05 + seed, 0.5 + 0.5 * side))
                a = 1.0 - (1.0 - alpha_tip) * smooth(0.75, 1.0, s[k] / L)
                self.C.append((shade[k], shade[k], shade[k], a))
        base = self.n
        for k in range(M - 1):
            i = base + 2 * k
            self.I += [i, i + 2, i + 1, i + 1, i + 2, i + 3]
        self.n += 2 * M

    def grid(self, P, N, UV, shade, alpha):
        """A quad grid (rows, cols)."""
        ny, nx = P.shape[:2]
        base = self.n
        for j in range(ny):
            for i in range(nx):
                self.P.append(P[j, i]); self.N.append(N[j, i])
                tj = P[min(j + 1, ny - 1), i] - P[max(j - 1, 0), i]
                self.T.append(tj / max(np.linalg.norm(tj), 1e-9))
                self.UV.append(UV[j, i]); self.C.append((shade[j, i],) * 3 + (alpha[j, i],))
        for j in range(ny - 1):
            for i in range(nx - 1):
                a = base + j * nx + i
                self.I += [a, a + nx, a + 1, a + 1, a + nx, a + nx + 1]
        self.n += ny * nx

    def write(self, path):
        P = np.array(self.P, np.float32); N = np.array(self.N); T = np.array(self.T)
        UV = np.array(self.UV, np.float32); C = np.clip(np.array(self.C), 0, 1)
        I = np.array(self.I, np.uint32)
        nv, ni = len(P), len(I)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4I', 0x52494148, 1, nv, ni))  # 'HAIR'
            f.write(P.tobytes())
            f.write((np.clip(N, -1, 1) * 32767).astype(np.int16).tobytes())
            f.write((np.clip(T, -1, 1) * 32767).astype(np.int16).tobytes())
            f.write(UV.tobytes())
            f.write((C * 255).round().astype(np.uint8).tobytes())
            f.write(I.astype(np.uint16 if nv < 65536 else np.uint32).tobytes())
        print(os.path.basename(path), nv, 'verts', ni // 3, 'tris')


def hairline_elev(a, style):
    """Elevation (about the skull's centre) of the hairline at azimuth a (0 in
    front)."""
    aa = np.abs(a)
    # forehead, temples, over the ears, behind them, the nape
    # (the ear spans about 1.0 to 2.3 radians: the hair runs above it, then
    # drops behind it to the nape)
    if style == 'f':
        pts = [(0, 0.44), (0.5, 0.39), (0.9, 0.29), (1.15, 0.22), (1.55, 0.18), (1.85, 0.1), (2.05, -0.45), (2.35, -0.85), (2.8, -1.0), (np.pi, -1.02)]
    else:
        pts = [(0, 0.42), (0.5, 0.37), (0.9, 0.27), (1.15, 0.2), (1.55, 0.16), (1.85, 0.08), (2.05, -0.45), (2.35, -0.83), (2.8, -0.98), (np.pi, -1.0)]
    xs, ys = zip(*pts)
    return np.interp(aa, xs, ys)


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

    # --- the cap: the scalp under the hair, its hairline thinned by alpha
    NA, NE = 72, 30
    a = np.linspace(-np.pi, np.pi, NA)
    capP = np.zeros((NE, NA, 3)); capN = np.zeros((NE, NA, 3)); capUV = np.zeros((NE, NA, 2))
    capS = np.zeros((NE, NA)); capA = np.zeros((NE, NA))
    for i, ai in enumerate(a):
        e0 = hairline_elev(ai, key) - 0.06
        es = np.linspace(e0, np.pi / 2 - 0.02, NE)
        dd = from_angles(np.full(NE, ai), es)
        capP[:, i] = skull.point(dd, 0.0025)
        capN[:, i] = dd
        capUV[:, i, 0] = (es - e0) * 3
        capUV[:, i, 1] = ai * 4
        capS[:, i] = 0.35 + 0.15 * smooth(0, 1, (es - e0) * 3)
        capA[:, i] = smooth(e0, e0 + 0.1, es)
    m.grid(capP, capN, capUV, capS, capA)

    # --- strands
    Gp = skull.point(G, 0.02)
    def flow(p, d, s):
        if female:
            # up and back into the chignon
            v = Gp - p
            if np.linalg.norm(v) < 0.03 or s > 0.3:
                return None
            return v / np.linalg.norm(v)
        # combed straight back from the brow, then drawn to the queue at the
        # nape, hair from below it brushed up into it: the point opposite the
        # queue is on the brow, so the front is combed back first
        v = Gp - p
        dist = np.linalg.norm(v)
        if dist < 0.018 or s > 0.32:
            return None
        w = float(smooth(0.085, 0.01, p[2]))
        comb = np.array([0.0, 0.25, -1.0])
        return norm(comb * (1 - w) + v / dist * w)

    roots = []
    # rings of roots from the hairline up toward the gathering point, the
    # hairline's densest
    for ring in range(10):
        f = ring / 9.0
        n = int(150 - 95 * f ** 0.7) if female else int(120 - 70 * f ** 0.7)
        for i in range(n):
            ai = -np.pi + (i + rs.random() * 0.8) / n * 2 * np.pi
            e_h = hairline_elev(ai, key)
            # rings climb from the hairline toward the crown
            e = e_h + (np.pi / 2 - 0.1 - e_h) * f * 0.8 + rs.random() * 0.03
            d = from_angles(np.array(ai), np.array(e))
            if np.dot(d, G) > 0.93:
                continue
            roots.append((d, f))
    print(key, len(roots), 'locks')
    for d0, f in roots:
        aa, ee = angles(d0)
        front = max(0.0, math.cos(aa))
        def lift(s, d, f=f, front=front):
            # hair that has come further lies over hair rooted where it passes
            base = 0.003 + 0.0015 * rs.random()
            grow = 0.012 * min(1.0, s / 0.16)
            if female:
                # the pompadour: hair from the front rises over a cushion
                pouf = 0.022 * front * front * math.sin(min(math.pi, s / 0.11 * math.pi)) * (1 - f)
                return base + grow + pouf
            # a man's: a little toupee at the front, then close over the crown
            pouf = 0.008 * front ** 3 * math.sin(min(math.pi, s / 0.06 * math.pi)) * (1 - f)
            return base + grow * 0.6 + pouf
        pts, nrms, hs = trace(skull, d0, flow, 34, STEP, lift, 0.4, rs)
        if len(pts) < 3:
            continue
        M = len(pts)
        # the lock lies in the surface of the hair, not the skull's: where it
        # rises over the cushion it faces forward
        dh = np.gradient(hs) / STEP
        tt = norm(np.gradient(pts, axis=0))
        nrms = norm(nrms - dh[:, None] * tt)
        w = (0.008 + 0.003 * rs.random()) * (1 - 0.45 * np.linspace(0, 1, M) ** 2)
        shade = (0.55 + 0.45 * smooth(0.002, 0.02, hs)) * (0.92 + 0.16 * rs.random())
        m.ribbon(pts, nrms, w, shade, alpha_tip=0.6, seed=rs.random())

    if female:
        # the chignon: locks coiled into a bun where they gather
        g = skull.point(G, 0.012)
        up = norm(G)
        ex = np.array([1.0, 0, 0]); ey = norm(np.cross(up, ex))
        for k in range(70):
            ph = rs.random() * 2 * np.pi
            rr = 0.012 + 0.022 * rs.random()
            turns = 1.4 + rs.random()
            M = 40
            tt = np.linspace(0, 1, M)
            ang = ph + tt * turns * 2 * np.pi
            rad = rr * (1 - 0.55 * tt)
            hgt = 0.004 + 0.03 * tt * (0.5 + 0.5 * rs.random()) + 0.01 * np.sin(tt * np.pi)
            pts = g + (np.cos(ang)[:, None] * ex + np.sin(ang)[:, None] * ey) * rad[:, None] + up * hgt[:, None]
            nr = norm((np.cos(ang)[:, None] * ex + np.sin(ang)[:, None] * ey) * 0.7 + up * 0.7)
            w = np.full(M, 0.008 + 0.004 * rs.random())
            shade = (0.6 + 0.4 * tt) * (0.85 + 0.3 * rs.random())
            m.ribbon(pts, nr, w, shade, alpha_tip=0.5, seed=rs.random())
    else:
        # side rolls: two locks of curls lying along the head above each ear
        for side in (-1, 1):
            for row, (cy, cz, R, L) in enumerate(((0.008, 0.01, 0.0105, 0.07), (-0.016, 0.004, 0.0095, 0.062))):
                axis_c = np.array([side * 0.0, cy, cz])
                for k in range(26):
                    ph = rs.random() * 2 * np.pi
                    M = 36
                    tt = np.linspace(0, 1, M)
                    zz = cz + L * (tt - 0.5) * 0.98 + 0.004 * rs.normal()
                    ang = ph + tt * 2.2 * 2 * np.pi
                    # the roll's centre rides just off the skull's side
                    base = np.stack([np.zeros(M), np.full(M, cy), zz], -1)
                    dd = norm(base - np.array(C) + np.array([side * 0.08, 0, 0]))
                    surf = skull.point(dd, R + 0.002)
                    pts = surf + (np.stack([side * np.cos(ang), np.sin(ang), np.zeros(M)], -1) * R)
                    nr = norm(np.stack([side * np.cos(ang), np.sin(ang), np.zeros(M)], -1))
                    w = np.full(M, 0.0065)
                    shade = 0.7 + 0.3 * (0.5 + 0.5 * np.cos(ang - 1.0)) * (0.85 + 0.3 * rs.random())
                    m.ribbon(pts, nr, w, shade, alpha_tip=0.9, seed=rs.random())
        # the queue: the locks gathered at the nape fall into the bag
        g = skull.point(G, 0.006)
        for k in range(40):
            M = 12
            tt = np.linspace(0, 1, M)
            off = rs.normal(size=2) * 0.008
            pts = g + np.stack([off[0] * (1 - 0.5 * tt), -0.075 * tt + off[1], -0.012 - 0.01 * tt], -1)
            nr = np.tile(np.array([0, 0, -1.0]), (M, 1))
            m.ribbon(pts, nr, np.full(M, 0.008), np.full(M, 0.6), seed=rs.random())
    m.write(os.path.join(D, 'hair_' + key + '.bin'))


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
