"""Builds the kart texture arrays: one vertical strip per map, one 512 px tile per layer, plus a grunge map.
Usage: python3 -I textures.py <unpacked ambientCG sets> <out dir>"""
import glob, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, OUT = sys.argv[1], sys.argv[2]
N = 512
rs = np.random.default_rng(7)

def noise(scale, sx=1.0, sy=1.0):
    """Tileable smooth noise in -1..1; sx/sy stretch it into streaks."""
    n = rs.standard_normal((N, N))
    n = ndimage.gaussian_filter(n, (scale * sy, scale * sx), mode='wrap')
    return n / (np.abs(n).max() + 1e-9)

def load(name, kind, mode='RGB'):
    f = glob.glob(f'{SRC}/{name}/*_{kind}.jpg')
    if not f: return None
    return np.asarray(Image.open(f[0]).convert(mode).resize((N, N), Image.LANCZOS), np.float32) / 255

def normal_from(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(dx)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * .5 + .5

def flat(c): return np.ones((N, N, 3), np.float32) * np.array(c, np.float32) / 255

def recolour(img, colour, contrast=1.0):
    g = img @ np.array([.3, .59, .11], np.float32)
    g = 1 + (g / g.mean() - 1) * contrast
    return np.clip(g[..., None] * np.array(colour, np.float32) / 255, 0, 1)

def scan(name, colour=None, contrast=1.0, rough=None, metal=0.0, rmul=1.0):
    c = load(name, 'Color')
    if colour: c = recolour(c, colour, contrast)
    nm = load(name, 'NormalGL')
    r = load(name, 'Roughness', 'L')
    r = np.full((N, N), rough) if r is None else (r * rmul if rough is None else np.clip(rough + (r - r.mean()), 0, 1))
    return c, nm, r, metal

def made(colour, height, strength, rough, metal=0.0, shade=.0):
    return np.clip(flat(colour) * (1 + height[..., None] * shade), 0, 1), normal_from(height, strength), np.clip(rough, 0, 1), metal

def carbon():
    y, x = np.mgrid[0:N, 0:N] // 1
    cell = 32
    cx, cy = x // cell, y // cell
    warp = ((cx + cy) % 4) < 2                       # 2x2 twill
    fx, fy = (x % cell) / cell, (y % cell) / cell
    across = np.where(warp, fy, fx)
    bump = np.sin(across * np.pi) ** .5
    fibres = np.where(warp, noise(1, 14, .4), noise(1, .4, 14))
    c = flat((22, 23, 26)) * (0.65 + bump * np.where(warp, 1.0, .55))[..., None] * (1 + fibres * .18)[..., None]
    return np.clip(c, 0, 1), normal_from(bump * .5 + fibres * .05, 2.2), .22 + .08 * fibres, 0.3

def brushed(colour, rough, metal=1.0):
    h = noise(1, 40, .5) * .7 + noise(.7) * .3
    blot = noise(30)
    return np.clip(flat(colour) * (1 + h * .07 + blot * .08)[..., None], 0, 1), normal_from(h, .35), np.clip(rough + h * .08 + blot * .1, 0, 1), metal

orange_peel = noise(2.5)
grain_fine = noise(.8)
LAYERS = [
    made((255, 255, 255), orange_peel, .12, .34 + noise(40) * .06),                               # 0 paint
    brushed((150, 152, 156), .34),                                                               # 1 steel
    brushed((214, 216, 218), .27),                                                               # 2 aluminium
    made((34, 35, 37), noise(1.2), .5, .46 + noise(20) * .1, .2, .08),                           # 3 powder coat
    made((27, 27, 28), noise(1.0), .9, .86 + noise(12) * .08, 0, .18),                           # 4 rubber
    scan('Wood049', (188, 140, 88), 1.25, .52),                                                  # 5 plywood
    scan('Wood067', None, 1.0, .42),                                                             # 6 hardwood
    scan('Leather026', (112, 62, 32), 2.2, .46),                                                 # 7 saddle leather
    scan('Rust007', None, 1.0, .72, .35),                                                        # 8 rust
    carbon(),                                                                                    # 9 carbon
    scan('Fabric045', (232, 232, 232), 1.0, .78),                                                # 10 suit cloth
    scan('Leather026', (36, 34, 33), 2.0, .5),                                                   # 11 black leather
    brushed((196, 158, 86), .3),                                                                 # 12 brass
    made((62, 74, 96), noise(30), .02, .04 + noise(60) * .015, .95),                               # 13 visor
    scan('Fabric045', (158, 132, 92), 1.5, .92),                                                 # 14 burlap
    made((20, 20, 21), grain_fine, .25, .3 + noise(20) * .05, 0, .04),                           # 15 gloss plastic
]

def strip(tiles, name, q):
    a = np.concatenate(tiles, 0)
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6)

strip([l[0] for l in LAYERS], 'color', 84)
strip([l[1] for l in LAYERS], 'normal', 84)
strip([np.dstack([np.zeros((N, N)), l[2], np.full((N, N), l[3])]) for l in LAYERS], 'orm', 80)

# grunge: R scratches, G blotches, B speckle
scr = np.zeros((N, N))
for _ in range(420):
    x, y = rs.uniform(0, N, 2); a = rs.normal(0, .35) + (rs.random() < .2) * 1.4; L = rs.gamma(2, 9)
    for t in np.arange(0, L, .6):
        scr[int(y + np.sin(a) * t) % N, int(x + np.cos(a) * t) % N] = max(rs.uniform(.4, 1), .4)
scr = ndimage.gaussian_filter(scr, .6, mode='wrap'); scr = np.clip(scr * 1.6, 0, 1)
blot = noise(22) * .6 + noise(7) * .3 + noise(2) * .2
blot = (blot - blot.min()) / np.ptp(blot)
speck = noise(1.1); speck = (speck - speck.min()) / np.ptp(speck)
Image.fromarray((np.dstack([scr, blot, speck]) * 255).astype(np.uint8)).save(f'{OUT}/grunge.webp', quality=82, method=6)
