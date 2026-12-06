# Paints the skin maps for the sculpted heads from what build_heads.py baked:
# each texel's position on the figure, its normal, occlusion and the sculpt's
# normal map. Writes, per figure:
#   <key>_col.webp  albedo (a tint about white: the figure's skin colour
#                   multiplies it): rouge, lips, the blood near the surface of
#                   the ears and nose, a shaven jaw's shadow, mottling, and
#                   the sculpt's creases
#   <key>_nrm.webp  the tangent-space normal map
#   <key>_rao.webp  R occlusion, G roughness, B how thin the flesh is (light
#                   passes through ears and nostrils)
# and once, skin_pores.webp: a tiling normal map of pores and fine lines,
# and skin_micro.webp, a coarser one of open pores and unevenness.
#
#   python3 paint_skin.py BAKEDIR OUTDIR
import sys, json, os
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
HEAD = np.array([0, 1.64, 0.01], np.float32)
rng = np.random.default_rng(7)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(*ds):
    return np.exp(-sum(d * d for d in ds))


def lattice_noise(p, scale, seed):
    """Smooth value noise at points p (..., 3), features about `scale` metres."""
    r = np.random.default_rng(seed)
    G = 64
    tab = r.random((G, G, G)).astype(np.float32)
    q = p / scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * tab[(i[..., 0] + dx) % G, (i[..., 1] + dy) % G, (i[..., 2] + dz) % G]
    return out


def fbm(p, scale, seed, octaves=4):
    s, a, tot, out = scale, 1.0, 0.0, 0
    for k in range(octaves):
        out = out + a * lattice_noise(p, s, seed + k)
        tot += a
        s *= 0.5
        a *= 0.55
    return out / tot


def blur(img, r):
    """Separable box blur, three passes (about a Gaussian)."""
    out = img.astype(np.float32)
    for _ in range(3):
        for ax in (0, 1):
            c = np.cumsum(np.pad(out, [(r + 1, r) if a == ax else (0, 0) for a in range(out.ndim)], mode='edge'), axis=ax)
            n = out.shape[ax]
            sl_hi = [slice(None)] * out.ndim
            sl_lo = [slice(None)] * out.ndim
            sl_hi[ax] = slice(2 * r + 1, 2 * r + 1 + n)
            sl_lo[ax] = slice(0, n)
            out = (c[tuple(sl_hi)] - c[tuple(sl_lo)]) / (2 * r + 1)
    return out


def ear_islands(box, ax, x, cov):
    """The UV islands that hold the ears: grown through the covered texels
    from the most lateral texels of the box about each ear."""
    out = np.zeros(cov.shape, np.float32)
    for side in (-1, 1):
        inb = (box > 0.5) & (np.sign(x) == side) & cov
        if not inb.any():
            continue
        seed = inb & (ax >= np.percentile(ax[inb], 97))
        grown = seed.copy()
        while True:
            g = grown.copy()
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                g |= np.roll(np.roll(grown, dy, 0), dx, 1)
            g &= cov
            if (g == grown).all():
                break
            grown = g
        out = np.maximum(out, grown.astype(np.float32))
    # (a little soft at the island's edge, where the gutter's filtering reads it)
    return np.clip(blur(out, 2) * 1.5, 0, 1)


def profile(depth, d):
    """Landmarks down the middle of the face, from the frontal depth."""
    col = depth[:, int(round(-d['x0'] / d['step']))]
    ys = d['y0'] + np.arange(len(col)) * d['step']
    z = np.nan_to_num(col, nan=-1)
    def arg(lo, hi, fn):
        m = (ys > lo) & (ys < hi)
        k = np.where(m)[0]
        return ys[k[fn(z[k])]], z[k[fn(z[k])]]
    nose = arg(-0.07, 0.0, np.argmax)
    sn = arg(nose[0] - 0.03, nose[0] - 0.008, np.argmin)  # under the nose
    ul = arg(sn[0] - 0.02, sn[0] - 0.002, np.argmax)        # upper lip
    mouth = arg(ul[0] - 0.014, ul[0] - 0.002, np.argmin)
    ll = arg(mouth[0] - 0.016, mouth[0] - 0.002, np.argmax) # lower lip
    sulcus = arg(ll[0] - 0.02, ll[0] - 0.004, np.argmin)
    chin = arg(sulcus[0] - 0.03, sulcus[0] - 0.004, np.argmax)
    return dict(nose=nose, sn=sn, ul=ul, mouth=mouth, ll=ll, sulcus=sulcus, chin=chin)


def mask_relief(depth, d):
    """The surface a rigid mask rests on: the face seen from the front with its
    hollows bridged. Below the chin and past the cheeks the face falls away
    no faster than a mask's shell would curve, and the whole is swollen by a
    few millimetres so the mask clears the nose, the lips and the brows."""
    D = depth.copy()
    ny, nx = D.shape
    st = d['step']
    # from the top of the face down, the shell may fall at most 1:1
    for j in range(ny - 2, -1, -1):
        D[j] = np.fmax(D[j], D[j + 1] - 1.0 * st)
    # out to the sides, at most 2.5:1
    c = nx // 2
    for i in range(c + 1, nx):
        D[:, i] = np.fmax(D[:, i], D[:, i - 1] - 2.5 * st)
    for i in range(c - 1, -1, -1):
        D[:, i] = np.fmax(D[:, i], D[:, i + 1] - 2.5 * st)
    D = np.nan_to_num(D, nan=float(np.nanmin(D)))
    # swell by 3 mm (a max filter over a disc), then soften
    r = 2
    S = D.copy()
    for dj in range(-r, r + 1):
        for di in range(-r, r + 1):
            if di * di + dj * dj <= r * r + 1:
                S = np.maximum(S, np.roll(np.roll(D, dj, 0), di, 1) - 0.0 * st)
    S = blur(S, 1)
    return S.astype(np.float32)


def paint(key):
    d = np.load(os.path.join(SRC, key + '_maps.npz'))
    info = json.load(open(os.path.join(SRC, key + '_info.json')))
    depth = np.load(os.path.join(SRC, key + '_depth.npy'))
    lm = profile(depth, info['depth'])
    print(key, {k: (round(float(v[0]), 4), round(float(v[1]), 4)) for k, v in lm.items()})
    P = d['pos'].astype(np.float32) - HEAD
    N = d['nor'].astype(np.float32)
    nrm = d['nrm'].astype(np.float32)
    ao = d['ao'].astype(np.float32)
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    ax = np.abs(x)
    female = key == 'f'
    front = smooth(0.0, 0.5, N[..., 2])

    # the sculpt's creases: concave where the normal map's normals converge
    n2 = nrm * 2 - 1
    curv = np.gradient(n2[..., 0], axis=1) + np.gradient(n2[..., 1], axis=0)
    curv = blur(curv, 1) * nrm.shape[0] / 2048
    cavity = np.clip(-curv * 40, 0, 1)
    ridge = np.clip(curv * 40, 0, 1)

    # --- regions ---------------------------------------------------------
    yN, yM, yUL, yLL, ySN, ySu = lm['nose'][0], lm['mouth'][0], lm['ul'][0], lm['ll'][0], lm['sn'][0], lm['sulcus'][0]
    zface = lm['ul'][1]
    on_face = smooth(-0.025, 0.02, z - (zface - 0.06))
    # the red of the lips: an ellipse about the mouth, its upper border
    # drawn into a bow under the nose
    top = yM + 0.62 * (ySN - yM) - 0.0016 * gauss((ax - 0.0065) / 0.004)
    bot = yM - 0.6 * (yM - ySu)
    half = (0.0235 if female else 0.026)
    dy = np.where(y > yM, (y - yM) / np.maximum(top - yM, 1e-3), (yM - y) / np.maximum(yM - bot, 1e-3))
    e = (ax / half) ** 2 + dy ** 2
    lips = (1 - smooth(0.75, 1.05, e)) * smooth(zface - 0.03, zface - 0.012, z) * front
    lipLine = gauss((y - yM) / 0.0011) * (1 - smooth(0.6, 1.0, (ax / half) ** 2)) * lips
    cheeks = gauss((ax - 0.046) / 0.024, (y + 0.03) / 0.026) * smooth(-0.3, 0.3, N[..., 2] + 0.2)
    nose = gauss(x / 0.014, (y - yN) / 0.016) * front
    ears = smooth(0.062, 0.072, ax) * smooth(-0.055, -0.04, y) * (1 - smooth(0.03, 0.05, y)) * smooth(-0.04, -0.02, z) * (1 - smooth(0.06, 0.08, z))
    # (the box about each ear takes in the side of the head and the cheek in
    # front of it as well, which would glow and blush like the ear: only the
    # ear's own islands of the atlas, grown from the point of each ear, the
    # texels that stand furthest out from the head)
    ears *= ear_islands(ears, ax, x, d['cov'].astype(np.float32) > 0.5)
    eyes = gauss((ax - info['eyes'][0][0] * np.sign(info['eyes'][0][0])) / 0.022, (y - info['eyes'][0][1] + 0.004) / 0.016) * front
    chin = gauss(x / 0.02, (y - lm['chin'][0]) / 0.012) * front
    neck = 1 - smooth(-0.13, -0.09, y + 0.3 * np.maximum(0, z - 0.05))
    scalp = smooth(0.06, 0.09, y + 0.25 * np.maximum(0, -z)) * (1 - front * smooth(0.05, 0.1, y) * 0.0)
    # a shaven jaw: the upper lip, round the mouth, the chin and along the jaw
    jaw = (1 - smooth(ySN - 0.004, ySN + 0.004, y)) * (1 - smooth(0.06, 0.075, ax + 0.4 * np.maximum(0, -z + 0.02))) * smooth(-0.15, -0.11, y + 0.4 * np.maximum(0, z - 0.04))
    jaw *= (1 - lips) * smooth(-0.04, 0.0, z)

    # --- albedo (linear) ---------------------------------------------------
    mott = fbm(P, 0.03, 11) - 0.5
    blotch = fbm(P, 0.008, 23, 3) - 0.5
    spots = np.clip((lattice_noise(P, 0.0016, 41) - 0.8) * 6, 0, 1) * (0.5 + fbm(P, 0.05, 51, 2))
    col = np.ones(P.shape, np.float32) * 0.92
    red = np.array([1.0, 0.8, 0.8], np.float32)
    def tint(amount, c):
        nonlocal col
        a = amount[..., None]
        col = col * (1 - a + a * np.array(c, np.float32))
    tint(0.9 * mott + 0.55 * blotch, [1.0, 0.83, 0.83])
    # faint freckling and the redness that collects about the nostrils
    freck = np.clip((lattice_noise(P, 0.0028, 43) - 0.72) * 4, 0, 1) * smooth(0.45, 0.7, fbm(P, 0.04, 44, 2))
    tint(0.22 * freck * front, [0.9, 0.76, 0.7])
    # below the neck: the breast flushed where the stays push it up, the
    # collarbones and the points of the shoulders reddened, blue veins
    # showing faintly through pale skin at the throat and breast
    chest = smooth(-0.13, -0.19, y)
    tint(0.2 * chest * gauss(x / 0.09, (y + 0.24) / 0.07), [1.0, 0.8, 0.78])
    tint(0.3 * np.clip(ridge * 1.5, 0, 1) * smooth(-0.1, -0.16, y), [1.0, 0.8, 0.78])
    tint(0.25 * smooth(0.1, 0.16, ax) * chest, [1.0, 0.82, 0.8])
    vein = 1 - np.abs(2 * fbm(P, 0.03, 61, 3) - 1)
    veins = smooth(0.9, 0.97, vein) * (neck + chest * 0.8 + 0.6 * gauss((ax - 0.06) / 0.015, (y - 0.03) / 0.03)) * (0.6 + 0.8 * mott)
    tint(np.clip(0.22 * veins, 0, 0.3), [0.82, 0.88, 1.0])
    tint(np.clip(0.35 * cheeks * (1.6 if female else 1.0), 0, 1), [1.0, 0.7, 0.72] if female else [1.0, 0.8, 0.8])
    tint(0.3 * nose, [1.0, 0.78, 0.76])
    alae = gauss((ax - 0.017) / 0.008, (y - yN + 0.012) / 0.009) * front
    tint(0.35 * alae, [1.0, 0.74, 0.74])
    tint(0.45 * ears, [1.0, 0.72, 0.7])
    tint(0.15 * chin, [1.0, 0.85, 0.85])
    tint(0.25 * eyes, [0.86, 0.8, 0.86])
    if not female:
        tint(0.32 * jaw * (0.85 + 0.3 * mott), [0.8, 0.84, 0.88])
    tint(0.15 * neck, [1.02, 0.98, 0.95])
    tint(0.25 * scalp, [0.92, 0.9, 0.9])
    tint(0.22 * spots, [0.85, 0.72, 0.65])
    # the lips a cool rose rather than coral (candlelight warms them far
    # enough), deepest toward the parting and paling at the border, the
    # vermilion edge catching a lighter rim
    lipc = [0.43, 0.215, 0.25] if female else [0.72, 0.46, 0.47]
    inner = 1 - smooth(0.0, 0.7, e)
    tint(lips, lipc)
    tint(0.25 * lips * inner, [0.85, 0.75, 0.78])
    rim = gauss((e - 0.92) / 0.09) * front * smooth(zface - 0.03, zface - 0.012, z)
    tint(0.18 * rim, [1.08, 1.0, 0.98])
    tint(0.6 * lipLine, [0.55, 0.42, 0.42])
    tint(np.clip(0.35 * cavity, 0, 0.5), [0.72, 0.6, 0.58])
    col *= (0.82 + 0.18 * ao)[..., None]
    col = np.clip(col, 0, 1)

    # --- the lips' fine vertical lines, into the normal map -----------------
    # on each lip they fan out from a point beyond the mouth, so that they
    # stand square to the lip's edge and close up toward the corners
    cy = np.where(y > yM, yM - 0.03, yM + 0.03)
    s_arc = np.arctan2(x, np.abs(y - cy)) * 0.03
    s_arc = s_arc + (fbm(P, 0.003, 71, 2) - 0.5) * 0.0014
    lines = np.power(0.5 + 0.5 * np.cos(s_arc / 0.0011 * 2 * np.pi), 4)
    # short, broken creases, strongest in the middle of each lip
    lines *= smooth(0.35, 0.6, fbm(P, 0.0025, 73, 2))
    keep = lips * (1 - smooth(0.6, 0.98, e)) * smooth(0.0004, 0.0016, np.abs(y - yM))
    hlip = -0.00005 * lines * keep
    tu = np.maximum(np.linalg.norm(np.gradient(P, axis=1), axis=-1), 1e-6)
    tv = np.maximum(np.linalg.norm(np.gradient(P, axis=0), axis=-1), 1e-6)
    su = np.clip(np.gradient(hlip, axis=1) / tu, -0.6, 0.6)
    sv = np.clip(np.gradient(hlip, axis=0) / tv, -0.6, 0.6)
    n2 = nrm * 2 - 1
    n2[..., 0] -= su
    n2[..., 1] -= sv
    n2 /= np.linalg.norm(n2, axis=-1, keepdims=True) + 1e-9
    nrm = n2 * 0.5 + 0.5

    # --- roughness ---------------------------------------------------------
    rough = 0.5 + 0.05 * neck + 0.1 * scalp
    tzone = gauss(x / 0.035, (y - 0.06) / 0.03) * front + nose
    rough = rough - 0.1 * np.clip(tzone, 0, 1) - 0.05 * cheeks - 0.12 * lips + 0.06 * cavity - 0.03 * ridge
    rough += 0.04 * blotch
    # the lines on the lips dull them; the middle of the lower lip is wet
    rough += 0.2 * lines * keep
    rough -= 0.1 * lips * (y < yM) * gauss(x / 0.012)
    rough = np.clip(rough, 0.22, 0.85)
    # (light through the flesh: the ears and the wings of the nose glow with
    # a candle behind them; the lips hardly, or they would burn coral)
    thin = np.clip(0.2 + 0.8 * ears + 0.22 * nose - 0.1 * lips + 0.25 * eyes, 0, 1)

    def save(name, a, lossless=False):
        im = Image.fromarray((np.clip(a, 0, 1)[::-1] * 255 + 0.5).astype(np.uint8))
        im.save(os.path.join(OUT, name), 'WEBP', lossless=lossless, quality=92, method=6)
    srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(col, 1 / 2.4) - 0.055)
    save(key + '_col.webp', srgb)
    save(key + '_nrm.webp', nrm, lossless=True)
    save(key + '_rao.webp', np.stack([ao, rough, thin], -1))
    mask_relief(depth, info['depth']).tofile(os.path.join(OUT, key + '_face.bin'))
    # metres of skin per unit of UV, for the scale of the pores
    gx = np.linalg.norm(np.gradient(P, axis=1), axis=-1)
    ok = d['cov'].astype(np.float32) > 0.5
    info['uvMetres'] = round(float(np.median(gx[ok]) * P.shape[1]), 4)
    json.dump({k: [round(float(v[0]), 4), round(float(v[1]), 4)] for k, v in lm.items()} | info,
              open(os.path.join(OUT, key + '.json'), 'w'))


def pores(R=512):
    """A tiling height field of pores and fine crossing lines, as normals."""
    h = np.zeros((R, R), np.float32)
    yy, xx = np.mgrid[0:R, 0:R].astype(np.float32)
    n = 2600
    px, py = rng.random(n) * R, rng.random(n) * R
    rad = 1.1 + rng.random(n) * 1.4
    dep = 0.5 + rng.random(n) * 0.5
    for cx, cy, r, d0 in zip(px, py, rad, dep):
        x0, y0 = int(cx) - 6, int(cy) - 6
        xs = (np.arange(x0, x0 + 13)) % R
        ys = (np.arange(y0, y0 + 13)) % R
        gx = np.arange(x0, x0 + 13) - cx
        gy = np.arange(y0, y0 + 13) - cy
        h[np.ix_(ys, xs)] -= d0 * np.exp(-(gy[:, None] ** 2 + gx[None, :] ** 2) / (r * r))
    # fine lines in two crossing directions
    f = np.fft.fft2(rng.standard_normal((R, R)))
    fy = np.fft.fftfreq(R)[:, None]
    fx = np.fft.fftfreq(R)[None, :]
    for ang in (0.5, 2.2):
        u = fx * np.cos(ang) + fy * np.sin(ang)
        v = -fx * np.sin(ang) + fy * np.cos(ang)
        band = np.exp(-(u / 0.006) ** 2 - ((np.abs(v) - 0.06) / 0.03) ** 2)
        h += 0.35 * np.real(np.fft.ifft2(f * band)) / 0.02
    h += 0.25 * np.real(np.fft.ifft2(f * np.exp(-((fx ** 2 + fy ** 2) / 0.02 ** 2)))) / 0.05
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    k = 0.6
    nz = 1 / np.sqrt(1 + (k * gx) ** 2 + (k * gy) ** 2)
    nm = np.stack([-k * gx * nz, k * gy * nz, nz], -1) * 0.5 + 0.5
    Image.fromarray((nm * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'skin_pores.webp'), 'WEBP', lossless=True)


def micro(R=512):
    """A coarser tiling relief, without the fine lines: the open pores of the
    nose and cheeks, dense and uneven, over a soft isotropic unevenness (the
    skin is never as smooth as a sculpt), as normals."""
    r = np.random.default_rng(11)
    h = np.zeros((R, R), np.float32)
    n = 7000
    px, py = r.random(n) * R, r.random(n) * R
    rad = 0.7 + r.random(n) ** 2 * 1.3
    dep = 0.3 + r.random(n) * 0.7
    for cx, cy, rr, d0 in zip(px, py, rad, dep):
        x0, y0 = int(cx) - 4, int(cy) - 4
        xs = (np.arange(x0, x0 + 9)) % R
        ys = (np.arange(y0, y0 + 9)) % R
        gx = np.arange(x0, x0 + 9) - cx
        gy = np.arange(y0, y0 + 9) - cy
        h[np.ix_(ys, xs)] -= d0 * np.exp(-(gy[:, None] ** 2 + gx[None, :] ** 2) / (rr * rr))
    f = np.fft.fft2(r.standard_normal((R, R)))
    fy = np.fft.fftfreq(R)[:, None]
    fx = np.fft.fftfreq(R)[None, :]
    fr = np.sqrt(fx ** 2 + fy ** 2)
    h += 0.12 * np.real(np.fft.ifft2(f * np.exp(-((fr - 0.08) / 0.04) ** 2))) / 0.03
    h += 0.06 * np.real(np.fft.ifft2(f * np.exp(-(fr / 0.015) ** 2))) / 0.015
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    k = 0.5
    nz = 1 / np.sqrt(1 + (k * gx) ** 2 + (k * gy) ** 2)
    nm = np.stack([-k * gx * nz, k * gy * nz, nz], -1) * 0.5 + 0.5
    Image.fromarray((nm * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'skin_micro.webp'), 'WEBP', lossless=True)


if not os.environ.get('MICRO_ONLY'):
    for key in ('f', 'm'):
        if os.path.exists(os.path.join(SRC, key + '_maps.npz')):
            paint(key)
    pores()
micro()
