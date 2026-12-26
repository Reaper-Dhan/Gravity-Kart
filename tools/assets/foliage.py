#!/usr/bin/env python3
"""Compose alpha cards (fir bough, scrub clump) from the scanned twig textures of Poly Haven's fir."""
import math, pathlib, random, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from fetch import ASSETS, CACHE, files, get


def sprigs():
    f = files('fir_tree_01')
    maps = {}
    for key in ('twig_diff', 'twig_alpha'):
        url = f[key]['1k']['png']['url']
        maps[key] = Image.open(get(url, CACHE / url.rsplit('/', 1)[1]))
    rgba = maps['twig_diff'].convert('RGB')
    alpha = np.array(maps['twig_alpha'].convert('L'))
    alpha[:, :170] = 0  # trunk strip
    alpha[800:] = 0     # bare sticks
    labels, n = ndimage.label(ndimage.binary_dilation(alpha > 90, iterations=3))
    out = []
    for i, box in enumerate(ndimage.find_objects(labels), 1):
        h = box[0].stop - box[0].start
        if h < 100:
            continue
        a = np.where(labels[box] == i, alpha[box], 0)
        im = rgba.crop((box[1].start, box[0].start, box[1].stop, box[0].stop))
        im.putalpha(Image.fromarray(a.astype(np.uint8)))
        out.append(im)
    return out


def stamp(canvas, sprig, base, angle, length):
    """Paste a sprig with its stem end at base, pointing angle degrees clockwise from up."""
    k = length / sprig.height
    s = sprig.resize((max(1, int(sprig.width * k)), max(1, int(sprig.height * k))), Image.LANCZOS)
    pad = Image.new('RGBA', (s.width, s.height * 2))
    pad.paste(s, (0, 0))
    r = pad.rotate(-angle, resample=Image.BICUBIC, expand=True)
    canvas.alpha_composite(r, (max(0, int(base[0] - r.width / 2)), max(0, int(base[1] - r.height / 2))))


def bleed(im):
    # colour under the transparent texels, so mipmaps do not fringe
    a = np.array(im)
    solid = a[..., 3] > 40
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = a[..., :3][idx[0], idx[1]]
    alpha = np.clip(a[..., 3].astype(float) * 1.35, 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, alpha]), 'RGBA')


def bough(parts, rnd):
    W = 1024
    c = Image.new('RGBA', (W, W))
    ImageDraw.Draw(c).line([(W / 2, W - 4), (W / 2, W * .16)], fill=(58, 44, 30, 255), width=13)
    big = sorted(parts, key=lambda p: -p.height)[:4]
    for i in range(22):
        t = i / 22
        y = W * (.97 - .74 * t)
        for side in (-1, 1):
            reach = W * (.36 * (1 - t) + .13) * rnd.uniform(.82, 1.08)
            stamp(c, rnd.choice(big), (W / 2, y + rnd.uniform(-14, 14)), side * rnd.uniform(48, 72), reach)
    for i in range(16):
        t = rnd.random()
        stamp(c, rnd.choice(big), (W / 2 + rnd.uniform(-60, 60) * (1 - t), W * (.98 - .72 * t)), rnd.uniform(-30, 30), rnd.uniform(170, 260))
    stamp(c, big[0], (W / 2, W * .3), 0, W * .29)
    return bleed(c)


def clump(parts, rnd):
    W = 512
    c = Image.new('RGBA', (W, W))
    for i in range(70):
        ang = rnd.uniform(-95, 95)
        r = rnd.uniform(0, W * .18)
        base = (W / 2 + math.sin(math.radians(ang)) * r, W * .93 - math.cos(math.radians(ang)) * r)
        stamp(c, rnd.choice(parts), base, ang * rnd.uniform(.6, 1.1), rnd.uniform(.22, .36) * W)
    return bleed(c)


def tree(card, rnd):
    """Side view of a whole fir, for trees too far away to be built of boughs."""
    W, H = 512, 1024
    c = Image.new('RGBA', (W, H))
    ImageDraw.Draw(c).polygon([(W / 2 - 11, H), (W / 2 - 2, H * .03), (W / 2 + 2, H * .03), (W / 2 + 11, H)], fill=(50, 38, 27, 255))
    small = card.resize((256, 256), Image.LANCZOS)
    for i in range(19):
        t = i / 18
        y = H * (.88 - .8 * t)
        reach = (W * .5 * (1 - t) ** .85 + 26) * rnd.uniform(.78, 1.06)
        for side in (-1, 1, rnd.choice((-.3, .3))):
            b = small.resize((int(reach * .62), int(reach)), Image.LANCZOS)
            pad = Image.new('RGBA', (b.width, b.height * 2))
            pad.paste(b, (0, 0))
            r = pad.rotate(-side * rnd.uniform(92, 112), resample=Image.BICUBIC, expand=True)
            shade = .62 + .38 * t if abs(side) < 1 else 1.0
            a = np.array(r, dtype=float)
            a[..., :3] *= shade * rnd.uniform(.8, 1.15) * np.linspace(1.3, .45, a.shape[0])[:, None, None]
            r = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')
            c.alpha_composite(r, (max(0, int(W / 2 - r.width / 2)), max(0, int(y - r.height / 2))))
    for i in range(6):  # a solid leader, or distant mipmaps cut the tip off
        top = card.resize((70 + i * 13, 120), Image.LANCZOS)
        c.alpha_composite(top, (W // 2 - top.width // 2, i * 38))
    return bleed(c)


if __name__ == '__main__':
    out = ASSETS / 'props'
    out.mkdir(parents=True, exist_ok=True)
    parts = sprigs()
    card = bough(parts, random.Random(3))
    card.save(out / 'fir_bough.webp', quality=88, method=5)
    tree(card, random.Random(11)).save(out / 'fir_tree.webp', quality=88, method=5)
    clump(parts, random.Random(5)).save(out / 'scrub.webp', quality=88, method=5)
    path = ASSETS / 'CREDITS.md'
    line = '- props/fir_bough.webp, props/scrub.webp, props/fir_tree.webp — composed from https://polyhaven.com/a/fir_tree_01 twig textures — CC0\n'
    if line not in path.read_text():
        with path.open('a') as f:
            f.write(line)
    print(len(parts), 'sprigs')
