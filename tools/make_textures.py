#!/usr/bin/env python3
"""Derive game textures from the downloaded CC0 sets (run after fetch_assets.py).

  * marble_checker  — Carrara / Nero Marquina checkerboard, 1 m tiles, with
                      turbulent veins, bevelled grout normals and polish map.
  * damask          — greyscale woven pattern recovered from the jacquard relief,
                      tinted per room by the material colour.
  * *_grey          — greyscale versions of coloured fabrics so a material colour
                      can tint them (velvet, linen, leather, parquet).
"""
import os

import numpy as np
from PIL import Image, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'tex')
rng = np.random.default_rng(1776)


def save(img, tid, name, q=88):
    d = os.path.join(TEX, tid)
    os.makedirs(d, exist_ok=True)
    img.save(os.path.join(d, name + '.webp'), 'WEBP', quality=q, method=6)


def value_noise(size, cells):
    """Smooth tileable value noise in [0,1]."""
    g = rng.random((cells, cells))
    x = np.linspace(0, cells, size, endpoint=False)
    xi = x.astype(int)
    xf = x - xi
    xf = xf * xf * (3 - 2 * xf)
    x0, x1 = xi % cells, (xi + 1) % cells
    a = g[np.ix_(x0, x0)]
    b = g[np.ix_(x0, x1)]
    c = g[np.ix_(x1, x0)]
    d = g[np.ix_(x1, x1)]
    fy = xf[:, None]
    fx = xf[None, :]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(size, base, octaves=6, gain=0.5):
    out = np.zeros((size, size))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += value_noise(size, base * 2 ** o) * amp
        tot += amp
        amp *= gain
    return out / tot


def marble_tile(n, dark, seed_shift):
    """One square of polished marble, n×n, returns (rgb float, vein mask)."""
    y, x = np.mgrid[0:n, 0:n] / n
    warp1 = fbm(n, 2, 4, 0.55)
    warp2 = fbm(n, 3, 4, 0.5)
    ang = rng.random() * np.pi
    u = x * np.cos(ang) + y * np.sin(ang)
    v = -x * np.sin(ang) + y * np.cos(ang)
    # main veins: a few long, warped streaks of varying width
    s1 = np.sin((u * 1.6 + warp1 * 2.6 + seed_shift) * np.pi)
    width = 0.35 + fbm(n, 3, 3) * 1.3
    main = np.exp(-np.abs(s1) * 30 / width)
    halo = np.exp(-np.abs(s1) * 5) * 0.22
    # secondary hairlines crossing at another angle
    s2 = np.sin((v * 2.3 + warp2 * 3.4 + seed_shift * 0.7) * np.pi)
    hair = np.exp(-np.abs(s2) * 70) * (fbm(n, 4, 3) > 0.5) * 0.7
    # broken, cloudy breccia patches
    cloud = fbm(n, 3, 6)
    speck = (fbm(n, 24, 2) - 0.5) * 0.04
    veins = np.clip(main + hair, 0, 1)
    if dark:
        base = np.array([0.028, 0.026, 0.029]) + (cloud[..., None] - 0.5) * 0.035 + speck[..., None]
        vein_col = np.array([0.82, 0.79, 0.74])
        mix = np.clip(veins * 0.95 + halo * 0.35, 0, 1)[..., None]
    else:
        base = np.array([0.82, 0.80, 0.77]) + (cloud[..., None] - 0.5) * 0.1 + speck[..., None]
        vein_col = np.array([0.40, 0.40, 0.42])
        mix = np.clip(veins * 0.7 + halo, 0, 1)[..., None]
    rgb = base * (1 - mix) + vein_col * mix
    return np.clip(rgb, 0, 1), veins


def marble_checker():
    S, n = 2048, 4
    cell = S // n
    rgb = np.zeros((S, S, 3))
    rough = np.zeros((S, S))
    for j in range(n):
        for i in range(n):
            dark = (i + j) % 2 == 0
            col, veins = marble_tile(cell, dark, rng.random() * 10)
            rgb[j * cell:(j + 1) * cell, i * cell:(i + 1) * cell] = col
            r = 0.09 + fbm(cell, 6, 4) * 0.08 + veins * 0.06
            rough[j * cell:(j + 1) * cell, i * cell:(i + 1) * cell] = r
    # grout: a thin dark seam with a bevel either side
    yy, xx = np.mgrid[0:S, 0:S]
    dx = np.minimum(xx % cell, cell - 1 - xx % cell)
    dy = np.minimum(yy % cell, cell - 1 - yy % cell)
    d = np.minimum(dx, dy).astype(float)
    groove = np.clip(1 - d / 3.0, 0, 1)
    rgb = rgb * (1 - groove[..., None] * 0.75) + np.array([0.05, 0.045, 0.04]) * groove[..., None] * 0.75
    rough = np.clip(rough + groove * 0.6, 0, 1)
    # height field: tiny bevel at the seams + faint surface waviness
    h = np.clip(d / 5.0, 0, 1) * 1.0 + fbm(S, 8, 4) * 0.02
    gy, gx = np.gradient(h)
    strength = 2.5
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nor = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5
    srgb = np.power(rgb, 1 / 2.2)
    save(Image.fromarray((srgb * 255).astype(np.uint8)), 'marble_checker', 'diff', 90)
    save(Image.fromarray((nor * 255).astype(np.uint8)), 'marble_checker', 'nor', 92)
    save(Image.fromarray((rough * 255).astype(np.uint8)), 'marble_checker', 'rough', 90)
    print('marble_checker')


def damask():
    nor = np.asarray(Image.open(os.path.join(TEX, 'quatrefoil_jacquard_fabric', 'nor.webp')).convert('RGB')).astype(float) / 255
    tilt = np.abs(nor[..., 0] - 0.5) + np.abs(nor[..., 1] - 0.5)
    img = Image.fromarray(np.clip(tilt * 255 * 4, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
    a = np.asarray(img).astype(float) / 255
    a = np.clip((a - 0.12) * 2.2, 0, 1)
    img = Image.fromarray(a.astype(float) * 255).convert('L').filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    a = np.asarray(img).astype(float) / 255
    weave = np.asarray(Image.open(os.path.join(TEX, 'rough_linen', 'diff.webp')).convert('L').resize(img.size)).astype(float) / 255
    weave = (weave - weave.mean()) * 0.6
    v = np.clip(0.42 + a * 0.5 + weave * 0.35, 0, 1)
    save(Image.fromarray((v * 255).astype(np.uint8)).convert('RGB'), 'quatrefoil_jacquard_fabric', 'pattern')
    print('damask pattern')


def greys():
    for tid in ['velour_velvet', 'rough_linen', 'leather_red_02', 'herringbone_parquet', 'walnut_veneer', 'castle_brick_07']:
        src = os.path.join(TEX, tid, 'diff.webp')
        g = ImageOps.grayscale(Image.open(src))
        arr = np.asarray(g).astype(float)
        arr = (arr - arr.mean()) * 1.1 + 150  # normalise brightness so the material colour sets the tone
        save(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).convert('RGB'), tid, 'grey')
    print('greys')


if __name__ == '__main__':
    marble_checker()
    damask()
    greys()
