#!/usr/bin/env python3
"""Paints the broadleaf tree cards: a spray of leaves (leaf_spray.webp) and a whole tree for the distance (leaf_tree.webp),
and the texture of a wood seen from far above (tex/canopy)."""
import math, multiprocessing, pathlib, random, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, uniform_filter

OUT = pathlib.Path(__file__).resolve().parents[2] / 'public/assets/props'
rnd = random.Random(11)


def leaf(length, tone):
    """One ovate leaf, stem at the bottom centre, drawn four times too large and shrunk."""
    k = 4
    w, h = int(length * .56) * k, int(length) * k
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    g = ImageDraw.Draw(im)
    half = lambda t: math.sin(math.pi * min(1, t ** .8)) ** .85 * .47 * w * (1 - .25 * t)
    ts = [i / 24 for i in range(25)]
    left = [(w / 2 - half(t), h - t * h) for t in ts]
    right = [(w / 2 + half(t), h - t * h) for t in ts]
    hue = rnd.random()
    base = np.array([64 + 32 * hue, 86 + 13 * hue, 34 + 6 * rnd.random()]) * tone
    fold = rnd.uniform(.72, .9)
    g.polygon(left + [(w / 2, 0), (w / 2, h)], fill=tuple(int(c * fold) for c in base) + (255,))
    g.polygon(right + [(w / 2, 0), (w / 2, h)], fill=tuple(int(min(255, c * 1.12)) for c in base) + (255,))
    vein = tuple(int(min(255, c * 1.16)) for c in base) + (255,)
    g.line([(w / 2, h), (w / 2, h * .05)], fill=vein, width=k * 2)
    for t in (.3, .5, .7):
        for s in (-1, 1):
            g.line([(w / 2, h - t * h), (w / 2 + s * half(t + .1) * .85, h - (t + .14) * h)], fill=vein, width=k)
    return im.resize((w // k, h // k), Image.LANCZOS)


def stamp(canvas, im, x, y, angle):
    """Stem end at x, y; angle in degrees clockwise from up."""
    pad = Image.new('RGBA', (im.width, im.height * 2), (0, 0, 0, 0))
    pad.paste(im, (0, 0))
    r = pad.rotate(-angle, resample=Image.BICUBIC, expand=True)
    canvas.alpha_composite(r, (int(x - r.width / 2), int(y - r.height / 2))) if 0 <= x - r.width / 2 and 0 <= y - r.height / 2 and x + r.width / 2 < canvas.width and y + r.height / 2 < canvas.height else None


def spray(size=1024):
    c = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    twigs = []
    g = ImageDraw.Draw(c)
    for k in range(19):
        a = math.radians(k * 360 / 19 + rnd.uniform(-12, 12))
        n, r = 15, rnd.uniform(.3, .46) * size
        pts = [(size / 2 + math.sin(a + .25 * math.sin(i * .5 + k)) * r * i / n, size / 2 - math.cos(a + .25 * math.sin(i * .5 + k)) * r * i / n) for i in range(n + 1)]
        g.line(pts, fill=(70, 54, 36, 255), width=3)
        twigs.append((a, pts))
    for tone, share in ((.5, 1), (.74, .9), (1, .75), (1.2, .4)):   # shaded leaves first, sunlit ones on top
        for a, pts in twigs:
            for i, (x, y) in enumerate(pts[1:], 1):
                for s in (-1, 1):
                    if rnd.random() > share: continue
                    j = 24
                    stamp(c, leaf(rnd.uniform(40, 66), tone * rnd.uniform(.88, 1.1)), x + rnd.uniform(-j, j), y + rnd.uniform(-j, j), math.degrees(a) + s * rnd.uniform(18, 85))
    return c


def tree(card, w=768, h=1024):
    c = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    g = ImageDraw.Draw(c)
    g.polygon([(w / 2 - 17, h - 1), (w / 2 + 17, h - 1), (w / 2 + 7, h * .45), (w / 2 - 7, h * .45)], fill=(62, 50, 38, 255))
    for a in (-.7, -.35, .3, .75):
        g.line([(w / 2, h * .68), (w / 2 + math.sin(a) * 210, h * .68 - math.cos(a) * 250)], fill=(56, 45, 34, 255), width=9)
    lobes = [(.5, .24, .23), (.29, .37, .21), (.71, .36, .21), (.5, .46, .27), (.2, .56, .17), (.8, .55, .17), (.4, .68, .19), (.63, .69, .18), (.27, .74, .13), (.74, .75, .13), (.5, .8, .12)]
    spots = []
    for x, y, r in lobes:
        for _ in range(int(60 * r / .2)):
            a, d = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random())
            depth = math.sqrt(max(0, 1 - d * d)) * (1 if rnd.random() > .35 else -1)
            up = -math.sin(a) * d
            spots.append((depth + r, x + math.cos(a) * d * r, y + math.sin(a) * d * r * .78, .5 + .34 * max(0, depth) + .3 * up + .12 * (.5 - y)))
    small = card.resize((190, 190), Image.LANCZOS)
    for depth, x, y, light in sorted(spots):
        s = small.rotate(rnd.uniform(0, 360), resample=Image.BICUBIC)
        a = np.asarray(s).astype(np.float32)
        a[..., :3] *= max(.3, light) * 1.15
        px, py = int(x * w - 95), int(y * h - 95)
        layer = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        full = Image.new('RGBA', (w, h), (0, 0, 0, 0)); full.paste(layer, (px, py))
        c.alpha_composite(full)
    return c


def save(im, name, quality):
    """Colour is spread under the clear parts, so that smaller mip levels do not get dark rims."""
    a = np.asarray(im).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3:] / 255
    fill, weight = rgb * al, al.copy()
    out, got = rgb.copy(), al > .5
    for radius in (3, 9, 30, 120):
        blur = lambda q: uniform_filter(q, 2 * radius + 1, mode='constant')
        W = blur(weight[..., 0])
        for k in range(3):
            B = blur(fill[..., k])
            out[..., k] = np.where(got[..., 0], out[..., k], B / np.maximum(W, 1e-4))
        got = got | (W[..., None] > .02)
    rgba = np.concatenate([np.clip(out, 0, 255), a[..., 3:]], -1).astype(np.uint8)
    Image.fromarray(rgba).save(OUT / name, quality=quality, method=6, exact=True)


def canopy(n=1024, metres=46):
    """A wood seen from above, tileable: crowns as lumpy domes, their colour, relief and hollows."""
    r = np.random.default_rng(5)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    def fuzz(sigma):
        g = gaussian_filter(r.standard_normal((n, n)).astype(np.float32), sigma, mode='wrap')
        return g / g.std()
    fine, mid = fuzz(1.3), fuzz(4.5)
    height, hue, shade = np.full((n, n), -.6, np.float32), np.zeros((n, n), np.float32), np.ones((n, n), np.float32)
    for _ in range(330):
        cx, cy, R = r.uniform(0, n), r.uniform(0, n), r.uniform(1.7, 4.3) * n / metres
        dx, dy = (xx - cx + n / 2) % n - n / 2, (yy - cy + n / 2) % n - n / 2
        d = np.hypot(dx, dy) / R * (1 + .1 * mid)
        dome = np.sqrt(np.clip(1 - d * d, 0, 1)) * R / (4.3 * n / metres) * r.uniform(.8, 1.25) + .06 * mid + .05 * fine
        top = (d < 1) & (dome > height)
        height[top] = dome[top]; hue[top] = r.uniform(0, 1); shade[top] = r.uniform(.82, 1.18)
    green, olive, gold = np.array([50, 74, 24.]), np.array([86, 94, 34.]), np.array([126, 104, 40.])
    h = hue[..., None]
    col = np.where(h < .62, green + (olive - green) * h / .62, olive + (gold - olive) * np.clip((h - .62) / .38, 0, 1) ** 2)
    low = gaussian_filter(height, 14, mode='wrap')
    light = np.clip(.62 + .75 * (height - low) + .28 * height, .16, 1.35) * shade * (1 + .13 * fine + .1 * mid)
    col = np.clip(col * light[..., None] * 1.12, 0, 255)
    relief = gaussian_filter(height, 1.2, mode='wrap') * 46
    gx = (np.roll(relief, 1, 1) - np.roll(relief, -1, 1)) / 2; gy = (np.roll(relief, 1, 0) - np.roll(relief, -1, 0)) / 2
    z = 1 / np.sqrt(gx * gx + gy * gy + 1)
    normal = np.stack([gx * z, -gy * z, z], -1) * 127.5 + 127.5
    arm = np.stack([np.clip(.35 + .65 * (height + .3), .3, 1) * 255, np.full((n, n), 235.), np.zeros((n, n))], -1)
    out = OUT.parent / 'tex/canopy'
    out.mkdir(exist_ok=True)
    for name, a, q in (('color', col, 80), ('normal', normal, 80), ('arm', arm, 60)):
        Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(out / f'{name}.webp', quality=q, method=6)


def leaves():
    card = spray()
    save(card, 'leaf_spray.webp', 84)
    save(tree(card), 'leaf_tree.webp', 82)


if __name__ == '__main__':  # broadleaf.py [leaves] [canopy]
    jobs = [multiprocessing.Process(target={'leaves': leaves, 'canopy': canopy}[name]) for name in sys.argv[1:] or ('leaves', 'canopy')]
    for j in jobs: j.start()
    for j in jobs: j.join()
    sys.exit(any(j.exitcode for j in jobs))
