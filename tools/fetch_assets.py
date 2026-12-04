#!/usr/bin/env python3
"""Download the CC0 assets the game uses from Poly Haven and ambientCG and
optimise them.

Everything fetched here is CC0 (public domain), from https://polyhaven.com
and https://ambientcg.com.
Models are compressed with gltf-transform (meshopt geometry, WebP textures,
textures capped per model); texture sets are re-encoded as WebP.

    python3 tools/fetch_assets.py            # fetch anything missing
    python3 tools/fetch_assets.py --force    # re-fetch everything

Output: public/assets/models/<id>.glb, public/assets/tex/<id>/{diff,nor,rough}.webp,
public/assets/hdri/<id>.hdr
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'assets')
API = 'https://api.polyhaven.com/files/'

# model id -> max texture size after optimisation
MODELS = {
    'Chandelier_03': 1024,
    'ArmChair_01': 1024,
    'GreenChair_01': 1024,
    'Sofa_01': 1024,
    'sofa_02': 1024,
    'ClassicConsole_01': 1024,
    'GothicCabinet_01': 1024,
    'GothicCommode_01': 1024,
    'vintage_cabinet_01': 1024,
    'gothic_coffee_table': 1024,
    'round_wooden_table_01': 512,
    'dining_chair_02': 512,
    'brass_candleholders': 512,
    'brass_goblets': 256,
    'book_encyclopedia_set_01': 512,
    'chess_set': 512,
    'fancy_picture_frame_01': 1024,
    'fancy_picture_frame_02': 1024,
    'ornate_mirror_01': 1024,
    'marble_bust_01': 1024,
    'lion_head': 1024,
    'gothic_statue': 1024,
    'horse_statue_01': 512,
    'mantel_clock_01': 512,
    'vintage_grandfather_clock_01': 1024,
    'large_iron_gate': 1024,
    'treasure_chest': 1024,
    'kite_shield': 512,
    'antique_estoc': 512,
    'wine_bottles_01': 256,
    'tea_set_01': 256,
    'lantern_chandelier_01': 512,
    'wooden_candlestick': 256,
    'vintage_oil_lamp': 512,
    'antique_ceramic_vase_01': 512,
    'brass_vase_01': 512,
}

# texture id -> resolution to fetch
TEXTURES = {
    'herringbone_parquet': '1k',
    'dark_paneled_wood': '1k',
    'quatrefoil_jacquard_fabric': '1k',
    'velour_velvet': '1k',
    'castle_brick_07': '1k',
    'castle_wall_slates': '1k',
    'floor_tiles_02': '2k',
    'large_floor_tiles_02': '2k',
    'monastery_stone_floor': '1k',
    'large_sandstone_blocks_01': '1k',
    'leather_red_02': '1k',
    'walnut_veneer': '1k',
    'white_plaster_02': '1k',
    'metal_plate_02': '1k',
    'rough_linen': '1k',
}

HDRIS = {'old_hall': '1k'}

# ambientCG material id -> resolution; stored under tex/<id lowercased>
ACG_TEXTURES = {
    'Marble016': '2K',  # Nero Marquina: black with white veins
    'Marble021': '2K',  # polished white statuary
}


def get(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'ordo-oculi-asset-fetch'})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, 'wb') as f:
        shutil.copyfileobj(r, f)


def files(asset):
    req = urllib.request.Request(API + asset, headers={'User-Agent': 'ordo-oculi-asset-fetch'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def fetch_model(mid, size, force):
    dest = os.path.join(OUT, 'models', mid + '.glb')
    if os.path.exists(dest) and not force:
        return
    info = files(mid)['gltf']['1k']['gltf']
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, mid + '.gltf')
        get(info['url'], src)
        for rel, f in info['include'].items():
            get(f['url'], os.path.join(tmp, rel))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        cli = os.path.join(ROOT, 'node_modules', '.bin', 'gltf-transform')
        subprocess.run([cli, 'optimize', src, dest, '--compress', 'meshopt', '--texture-compress', 'webp',
                        '--texture-size', str(size), '--simplify', 'false'], check=True, stdout=subprocess.DEVNULL)
    print('model', mid, round(os.path.getsize(dest) / 1e6, 2), 'MB')


def fetch_texture(tid, res, force):
    from PIL import Image
    d = os.path.join(OUT, 'tex', tid)
    if os.path.exists(os.path.join(d, 'diff.webp')) and not force:
        return
    info = files(tid)
    maps = {'diff': ('Diffuse', 'coll1'), 'nor': ('nor_gl',), 'rough': ('Rough',)}
    os.makedirs(d, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for short, keys in maps.items():
            key = next((k for k in keys if k in info), None)
            if key is None:
                continue
            src = os.path.join(tmp, short + '.jpg')
            get(info[key][res]['jpg']['url'], src)
            im = Image.open(src)
            im = im.convert('L') if short == 'rough' else im.convert('RGB')
            im.save(os.path.join(d, short + '.webp'), 'WEBP', quality=86 if short != 'nor' else 92, method=6)
    print('texture', tid)


def fetch_acg(aid, res, force):
    import io
    import zipfile
    from PIL import Image
    d = os.path.join(OUT, 'tex', aid.lower())
    if os.path.exists(os.path.join(d, 'diff.webp')) and not force:
        return
    os.makedirs(d, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, 'm.zip')
        get(f'https://ambientcg.com/get?file={aid}_{res}-JPG.zip', src)
        z = zipfile.ZipFile(src)
        for short, suffix in (('diff', 'Color'), ('nor', 'NormalGL'), ('rough', 'Roughness')):
            name = f'{aid}_{res}-JPG_{suffix}.jpg'
            im = Image.open(io.BytesIO(z.read(name)))
            im = im.convert('L') if short == 'rough' else im.convert('RGB')
            im.save(os.path.join(d, short + '.webp'), 'WEBP', quality=86 if short != 'nor' else 92, method=6)
    print('texture', aid)


def fetch_hdri(hid, res, force):
    dest = os.path.join(OUT, 'hdri', hid + '.hdr')
    if os.path.exists(dest) and not force:
        return
    info = files(hid)
    get(info['hdri'][res]['hdr']['url'], dest)
    print('hdri', hid)


def main():
    force = '--force' in sys.argv
    for tid, res in TEXTURES.items():
        fetch_texture(tid, res, force)
    for aid, res in ACG_TEXTURES.items():
        fetch_acg(aid, res, force)
    for hid, res in HDRIS.items():
        fetch_hdri(hid, res, force)
    for mid, size in MODELS.items():
        try:
            fetch_model(mid, size, force)
        except Exception as e:  # keep going; the game falls back to procedural props
            print('model', mid, 'FAILED:', e)


if __name__ == '__main__':
    main()
