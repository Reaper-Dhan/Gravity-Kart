# Bakes the particle atlas (4x4 tiles of 256 px): R,G = surface normal, B = shade, A = coverage.
# The normals let the particle shader light a puff from the real sun direction.
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, zoom

T = 256
rng = np.random.default_rng(7)
y, x = (np.mgrid[0:T, 0:T] + 0.5) / T * 2 - 1
r = np.hypot(x, y)

def fbm(base=4, octaves=5):
    out, amp = np.zeros((T, T)), 0.5
    for o in range(octaves):
        n = base * 2 ** o
        g = rng.random((n + 3, n + 3))
        out += amp * zoom(g, T / n, order=3)[:T, :T]
        amp *= 0.55
    out -= out.min()
    return out / out.max()

def normals(height, strength):
    gy, gx = np.gradient(gaussian_filter(height, 2))
    nx, ny = -gx * strength, gy * strength
    nz = np.ones_like(nx)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return nx / l, ny / l

def pack(alpha, height, shade, strength=60):
    nx, ny = normals(height, strength)
    edge = np.clip((1 - np.maximum(abs(x), abs(y))) * 12, 0, 1)
    rgba = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, shade, alpha * edge], -1)
    return (np.clip(rgba, 0, 1) * 255).astype(np.uint8)

def puff(detail, hard):
    warp = (fbm(3) - 0.5) * 0.55, (fbm(3) - 0.5) * 0.55
    d = np.hypot(x + warp[0], y + warp[1])
    n = fbm(5)
    body = np.clip(1 - d / 0.92, 0, 1)
    a = np.clip(body * (1 - detail + detail * 2 * n) * hard, 0, 1) ** 1.25
    dome = np.sqrt(np.clip(1 - (d / 0.92) ** 2, 0, 1))
    h = dome * 0.55 + n * 0.5 * body
    return pack(a, h, 0.72 + 0.28 * fbm(6), 55)

def specks(count, lo, hi, spread, elong=1.0, soft=0.6):
    img = Image.new('L', (T * 2, T * 2), 0)
    shade = Image.new('L', (T * 2, T * 2), 190)
    d, s = ImageDraw.Draw(img), ImageDraw.Draw(shade)
    for _ in range(count):
        a, q = rng.random() * 6.283, abs(rng.normal(0, spread))
        cx, cy = T + np.cos(a) * min(q, .85) * T, T + np.sin(a) * min(q, .85) * T
        rad = rng.uniform(lo, hi)
        pts = [(cx + np.cos(t) * rad * rng.uniform(.6, 1.3), cy + np.sin(t) * rad * elong * rng.uniform(.6, 1.3)) for t in np.linspace(0, 6.283, 7)[:-1]]
        d.polygon(pts, fill=int(rng.uniform(170, 255)))
        s.polygon(pts, fill=int(rng.uniform(120, 255)))
    a = gaussian_filter(np.array(img.resize((T, T), Image.LANCZOS)) / 255.0, soft)
    return pack(a, gaussian_filter(a, 1.5), np.array(shade.resize((T, T))) / 255.0, 18)

def mist():
    n = fbm(6)
    a = np.clip(1 - r / 0.95, 0, 1) ** 1.4 * np.clip(n * 1.9 - 0.35, 0, 1)
    drops = specks(500, 1.0, 3.0, 0.35)[..., 3] / 255.0
    a = np.clip(a * 0.8 + drops * 0.7 * np.clip(1 - r, 0, 1) * 2, 0, 1)
    return pack(a, a, np.ones_like(a), 8)

def glow(tight):
    a = np.exp(-(r / tight) ** 2)
    return pack(a, np.sqrt(np.clip(1 - r * r, 0, 1)), np.ones_like(a), 40)

def shape(draw, soft=1.0, shade=None):
    img = Image.new('L', (T * 4, T * 4), 0)
    draw(ImageDraw.Draw(img), T * 4)
    a = gaussian_filter(np.array(img.resize((T, T), Image.LANCZOS)) / 255.0, soft)
    return pack(a, gaussian_filter(a, 6), shade if shade is not None else np.full((T, T), 0.9), 25)

def straw(d, n):
    for _ in range(5):
        cx, cy, a = rng.uniform(.3, .7) * n, rng.uniform(.3, .7) * n, rng.uniform(-.7, .7)
        L = rng.uniform(.25, .42) * n
        d.line([(cx - np.cos(a) * L, cy - np.sin(a) * L), (cx + np.cos(a) * L, cy + np.sin(a) * L)], fill=255, width=int(n * rng.uniform(.018, .03)))

def chip(d, n):
    d.polygon([(n * a, n * b) for a, b in [(.12, .44), (.4, .34), (.62, .39), (.9, .33), (.82, .52), (.93, .6), (.55, .63), (.3, .6), (.16, .68), (.2, .55)]], fill=255)

def bird(lift):
    def f(d, n):
        c = n / 2
        for s in (-1, 1):
            d.polygon([(c, c - n * .03), (c + s * n * .2, c - n * lift), (c + s * n * .46, c - n * lift * .55), (c + s * n * .22, c - n * lift + n * .09), (c, c + n * .06)], fill=255)
        d.ellipse([c - n * .045, c - n * .08, c + n * .045, c + n * .13], fill=255)
    return f

def moth(d, n):
    c = n / 2
    for s in (-1, 1):
        d.polygon([(c, c), (c + s * n * .4, c - n * .28), (c + s * n * .32, c + n * .02), (c + s * n * .26, c + n * .26), (c, c + n * .08)], fill=235)
    d.ellipse([c - n * .04, c - n * .14, c + n * .04, c + n * .16], fill=255)

def tumbleweed(d, n):
    c = n / 2
    for _ in range(420):
        a, q = rng.random() * 6.283, rng.uniform(0, .34) * n
        px, py = c + np.cos(a) * q, c + np.sin(a) * q
        pts = [(px, py)]
        h = rng.random() * 6.283
        for _ in range(4):
            h += rng.uniform(-1.1, 1.1)
            px += np.cos(h) * n * .045; py += np.sin(h) * n * .045
            if np.hypot(px - c, py - c) > n * .45: break
            pts.append((px, py))
        if len(pts) > 1: d.line(pts, fill=int(rng.uniform(150, 255)), width=int(n * .006) + 1)

tiles = [puff(.55, 1.5), puff(.65, 1.7), puff(.45, 1.3), puff(.8, 2.1),
         specks(70, 3, 13, 0.3), specks(140, 2, 6, 0.3, 1.5), mist(), glow(0.38),
         shape(straw), shape(chip, 1.2, 0.65 + 0.35 * fbm(8)), shape(tumbleweed, 0.6, 0.6 + 0.4 * fbm(6)), glow(0.55),
         shape(bird(.2)), shape(bird(-.06)), shape(moth, 2), specks(900, 0.8, 2.4, 0.4, 1.0, 0.4)]
atlas = np.zeros((T * 4, T * 4, 4), np.uint8)
for i, t in enumerate(tiles):
    atlas[i // 4 * T:(i // 4 + 1) * T, i % 4 * T:(i % 4 + 1) * T] = t
Image.fromarray(atlas).save('public/assets/fx/atlas.webp', quality=88, alpha_quality=95, method=6, exact=True)
# preview on grey for eyes
a = atlas[..., 3:] / 255.0
Image.fromarray((atlas[..., 2:3].repeat(3, 2) * a + 60 * (1 - a)).astype(np.uint8)).save('/tmp/claude-1000/s/528595218950/scratchpad/fx/atlas.png')
