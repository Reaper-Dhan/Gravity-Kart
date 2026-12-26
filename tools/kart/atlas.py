"""Packs the crowd renders into public/assets/props/crowd*.webp and crowd.json.
Usage: python3 -I atlas.py <frame dir> <out dir>"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, OUT = sys.argv[1], sys.argv[2]
PEOPLE, COLS, CW, CH, SPAN, FH = 20, 16, 256, 408, 2.4, 612
PPM = FH / SPAN * (CH / FH)                       # atlas pixels per metre
W, H = COLS * CW, 5 * CH

def load(i, f, kind):
    return np.asarray(Image.open(f'{SRC}/{i:02d}_{f}_{kind}.png').convert('RGBA'), np.float32) / 255

def shrink(a):
    """To cell size, weighted by coverage so that the background never tints an edge."""
    pre = np.dstack([a[..., :3] * a[..., 3:], a[..., 3]])
    small = np.dstack([np.asarray(Image.fromarray(pre[..., c].astype(np.float32), 'F').resize((CW, CH), Image.LANCZOS)) for c in range(4)])
    al = np.clip(small[..., 3:], 0, 1)
    return np.dstack([np.clip(small[..., :3] / np.maximum(al, 1e-3), 0, 1), al[..., 0]])

def bleed(rgb, alpha):
    """Every empty pixel takes the colour of the nearest solid one: no halo under filtering or mipmaps."""
    near = ndimage.distance_transform_edt(alpha < .35, return_distances=False, return_indices=True)
    return rgb[near[0], near[1]]

colour = np.zeros((H, W, 4), np.float32); normal = np.zeros((H, W, 3), np.float32) + [.5, .5, 1]
people = []
for i in range(PEOPLE):
    frames = [shrink(load(i, f, 'colour')) for f in range(4)]
    solid = np.max([fr[..., 3] for fr in frames], 0) > .06
    ys, xs = np.nonzero(solid)
    half = min(CW // 2, max(CW // 2 - xs.min(), xs.max() + 1 - CW // 2) + 2)   # symmetric: cards anchor at bottom centre
    y0, y1 = max(0, ys.min() - 2), min(CH, ys.max() + 2)
    uv = []
    for f, fr in enumerate(frames):
        k = i * 4 + f
        ox, oy = (k % COLS) * CW, (k // COLS) * CH
        a = fr[..., 3].copy()
        a[a < .03] = 0
        colour[oy:oy + CH, ox:ox + CW] = np.dstack([bleed(fr[..., :3], a), a])
        n = shrink(load(i, f, 'normal'))
        v = n[..., :3] * 2 - 1
        v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-4)
        normal[oy:oy + CH, ox:ox + CW] = bleed(v * .5 + .5, n[..., 3])
        uv.append([round((ox + CW // 2 - half) / W, 6), round(1 - (oy + y1) / H, 6), round((ox + CW // 2 + half) / W, 6), round(1 - (oy + y0) / H, 6)])
    tags = json.load(open(f'{SRC}/{i:02d}.json'))['tags']
    people.append(dict(frames=uv, height=round(float((y1 - y0) / PPM), 3), width=round(float(2 * half / PPM), 3), tags=tags))

to8 = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
Image.fromarray(to8(colour), 'RGBA').save(f'{OUT}/crowd.webp', quality=82, alpha_quality=90, method=6, exact=True)
# lighting varies slowly over a person: half the resolution is enough
Image.fromarray(to8(normal), 'RGB').resize((W // 2, H // 2), Image.LANCZOS).save(f'{OUT}/crowd_normal.webp', quality=80, method=6)
json.dump(dict(people=people), open(f'{OUT}/crowd.json', 'w'), separators=(',', ':'))
