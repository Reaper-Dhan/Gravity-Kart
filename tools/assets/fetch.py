#!/usr/bin/env python3
"""Download CC0 texture sets and skies from Poly Haven and pack them for the game.
Raw files are cached outside the project; only optimised results land in public/assets.
usage: fetch.py [name ...]   (no names: everything that is missing)"""
import concurrent.futures as cf, io, json, pathlib, sys, urllib.request
import numpy as np
from PIL import Image, ImageEnhance

ROOT = pathlib.Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'public/assets'
CACHE = pathlib.Path.home() / '.cache/gravity-kart-assets/dress'
UA = {'User-Agent': 'asset-fetcher/1.0'}

# name: (polyhaven id, size, saturation, brightness, rgb tint)
TEX = {
    'asphalt': ('asphalt_02', 2048, 1, 1, None),
    'asphalt_worn': ('asphalt_04', 2048, .7, .85, None),
    'cobble': ('cobblestone_floor_08', 2048, 1, .95, None),
    'dirt': ('rocky_trail_02', 2048, 1, 1, None),
    'sand': ('gravelly_sand', 2048, 1, 1.15, None),
    'gravel': ('rocky_trail', 2048, .85, 1, None),
    'wood_planks': ('weathered_brown_planks', 2048, 1, 1, None),
    'snow': ('snow_02', 2048, 1, 1, None),
    'basalt': ('dark_rock', 1024, .5, .9, None),
    'ash': ('burned_ground_01', 1024, .15, .8, None),
    'metal_plate': ('metal_plate', 1024, .6, 1, None),
    'concrete': ('concrete_floor_02', 1024, .8, 1, None),
    'stone_wall': ('stone_wall', 1024, .9, 1, None),
    'grass': ('leafy_grass', 1024, .95, 1, None),
    'alpine_rock': ('rock_face_03', 2048, .35, 1.1, None),
    'red_rock': ('cliff_side', 2048, 1, 1.1, None),
    'volcanic_rock': ('rock_wall_10', 1024, .25, .7, None),
    'forest_floor': ('forrest_ground_01', 1024, .9, .95, None),
    'scree': ('rocks_ground_02', 1024, .3, 1.15, None),
    'bark': ('pine_bark', 1024, .8, 1, None),
    'plaster': ('white_plaster_02', 1024, .7, 1.25, None),
    'roof_tiles': ('ceramic_roof_01', 1024, 1, 1, None),
    'slate': ('roof_slates_03', 1024, .8, 1, None),
    'brick': ('red_brick_03', 1024, 1, 1, None),
    'straw': ('thatch_roof_angled', 1024, 1, 1.5, (1.25, 1.02, .6)),
    'rusty_metal': ('rust_coarse_01', 1024, 1, 1, None),
}
SKY = {
    'skydeck': 'rustig_koppie_puresky',
    'alpine': 'table_mountain_2_puresky',
    'mesa': 'kloppenheim_06_puresky',
    'town': 'kloppenheim_07_puresky',
    'ember': 'belfast_sunset_puresky',
}


def get(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
            tmp = path.with_suffix('.part')
            tmp.write_bytes(r.read())
            tmp.rename(path)
    return path


def files(asset):
    return json.loads(get(f'https://api.polyhaven.com/files/{asset}', CACHE / f'{asset}.json').read_bytes())


def texture(name):
    asset, size, sat, bright, tint = TEX[name]
    out = ASSETS / 'tex' / name
    out.mkdir(parents=True, exist_ok=True)
    f = files(asset)
    res = '2k' if size > 1024 else '1k'
    for key, dest, quality in (('Diffuse', 'color', 80), ('nor_gl', 'normal', 86), ('arm', 'arm', 78)):
        url = f[key][res]['jpg']['url']
        im = Image.open(get(url, CACHE / url.rsplit('/', 1)[1])).convert('RGB')
        if im.size != (size, size):
            im = im.resize((size, size), Image.LANCZOS)
        if dest == 'color':
            if sat != 1:
                im = ImageEnhance.Color(im).enhance(sat)
            if bright != 1:
                im = ImageEnhance.Brightness(im).enhance(bright)
            if tint:
                im = Image.fromarray(np.clip(np.asarray(im) * np.array(tint), 0, 255).astype(np.uint8))
        im.save(out / f'{dest}.webp', quality=quality, method=5)
    return f'{name} <- {asset} ({res})'


def read_hdr(path):
    data = path.read_bytes()
    head = data.index(b'\n\n') + 2
    nl = data.index(b'\n', head)
    dims = data[head:nl].split()
    h, w = int(dims[1]), int(dims[3])
    buf, p = np.frombuffer(data, np.uint8), nl + 1
    img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        p += 4  # new-style RLE scanline header
        for c in range(4):
            x = 0
            while x < w:
                n = int(buf[p]); p += 1
                if n > 128:
                    n -= 128
                    img[y, x:x + n, c] = buf[p]; p += 1
                else:
                    img[y, x:x + n, c] = buf[p:p + n]; p += n
                x += n
    return img[..., :3] * np.exp2(img[..., 3:].astype(np.float32) - 136)


def sun_of(img):
    """Brightest patch, in three.js equirectangular directions."""
    h, w, _ = img.shape
    lum = img @ np.array([.2126, .7152, .0722], np.float32)
    top = lum[: h // 2 + h // 20]
    k = w // 128
    small = top[: top.shape[0] // k * k].reshape(-1, k, w // k, k).mean((1, 3))
    y, x = np.unravel_index(np.argmax(small), small.shape)
    u, v = (x + .5) * k / w, 1 - (y + .5) * k / h
    phi, el = (u - .5) * 2 * np.pi, (v - .5) * np.pi
    d = [np.cos(el) * np.cos(phi), np.sin(el), np.cos(el) * np.sin(phi)]
    patch = img[y * k:(y + 1) * k, x * k:(x + 1) * k].reshape(-1, 3).mean(0)
    return {'dir': [round(float(c), 3) for c in d], 'elevationDeg': round(float(np.degrees(el)), 1),
            'color': [round(float(c), 3) for c in patch / patch.max()], 'peak': round(float(small[y, x]), 1),
            'skyMean': round(float(np.median(lum[: h // 2])), 3)}


def sky(map_id):
    asset = SKY[map_id]
    url = files(asset)['hdri']['2k']['hdr']['url']
    src = get(url, CACHE / url.rsplit('/', 1)[1])
    out = ASSETS / 'sky' / f'{map_id}.hdr'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(src.read_bytes())
    return map_id, {'file': f'{map_id}.hdr', 'source': asset, **sun_of(read_hdr(src))}


def credits():
    path = ASSETS / 'CREDITS.md'
    old = path.read_text() if path.exists() else '# Third-party assets\n\n'
    lines = [f'- tex/{n}/*.webp — https://polyhaven.com/a/{t[0]} — CC0' for n, t in TEX.items()]
    lines += [f'- sky/{m}.hdr — https://polyhaven.com/a/{a} — CC0' for m, a in SKY.items()]
    with path.open('w') as f:
        f.write(old + ''.join(line + '\n' for line in lines if line not in old))


if __name__ == '__main__':
    want = sys.argv[1:] or [n for n in TEX if not (ASSETS / 'tex' / n / 'arm.webp').exists()] + list(SKY)
    with cf.ThreadPoolExecutor(4) as ex:
        for msg in ex.map(texture, [n for n in want if n in TEX]):
            print(msg, flush=True)
    skies = [n for n in want if n in SKY]
    if skies:
        meta_path = ASSETS / 'sky/sun.json'
        meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
        for m, info in map(sky, skies):
            meta[m] = info
            print(m, info, flush=True)
        meta_path.write_text(json.dumps(meta, indent=1))
    credits()
