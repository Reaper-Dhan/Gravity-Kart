# Checks the built audio without ears: loudness, peaks, loop seams, and a spectrogram sheet.
#   python3 tools/audio/check.py [sheet.png]
import glob, json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from common import SR, ROOT, load, lufs

OUT = f'{ROOT}/public/assets/audio'
man = json.load(open(f'{OUT}/manifest.json'))['loops']
pad = man['pad']
rows, bad = [], []
for path in sorted(glob.glob(f'{OUT}/*.mp3')):
    name = os.path.basename(path)[:-4]
    x = load(path)
    peak = 20 * np.log10(np.abs(x).max() + 1e-9)
    line = f'{name:18s} {len(x) / SR:6.2f}s {lufs(x):6.1f} LUFS  peak {peak:5.1f}'
    if name in man:
        a, n = int(pad * SR), int(round(man[name] * SR))
        body = x[a:a + n]
        # the jump across the loop point, against the jumps found everywhere else in the file
        jump = np.abs(body[0] - body[-1]).max()
        typical = np.quantile(np.abs(np.diff(body, axis=0)).max(1), 0.999) + 1e-9
        # and the level just after the point against just before it
        w = int(0.05 * SR)
        step = 10 * np.log10(((body[:w] ** 2).mean() + 1e-12) / ((body[-w:] ** 2).mean() + 1e-12))
        line += f'  seam {jump / typical:4.2f}x  level step {step:+5.1f} dB'
        if jump / typical > 1.5:
            bad.append(f'{name}: click at the loop point')
    if peak > 0.5:
        bad.append(f'{name}: peak {peak:.1f} dB')
    print(line)
    rows.append((name, body if name in man else x))
print('problems:', bad or 'none')
if len(sys.argv) > 1:
    W, H = 500, 90
    sheet = Image.new('RGB', (W * 4 + 12, (H + 4) * ((len(rows) + 3) // 4)), (90, 0, 0))
    for i, (name, x) in enumerate(rows):
        m = x.mean(1)
        if name in man:  # twice round, so the seam sits in the middle
            m = np.concatenate([m, m])
        hop = max(32, (len(m) - 1024) // W)
        frames = np.stack([np.pad(m[s:s + 1024], (0, max(0, 1024 - len(m[s:s + 1024])))) * np.hanning(1024) for s in range(0, max(1, len(m) - 1024), hop)])
        S = 20 * np.log10(np.abs(np.fft.rfft(frames, axis=1)) + 1e-6)
        bins = np.clip((np.geomspace(40, 16000, H) / (SR / 2) * 512).astype(int), 0, 512)
        img = Image.fromarray(np.clip((S[:, bins].T[::-1] + 40) / 80 * 255, 0, 255).astype(np.uint8)).resize((W, H)).convert('RGB')
        d = ImageDraw.Draw(img)
        d.rectangle([0, 0, 130, 11], fill=(0, 0, 0))
        d.text((2, 0), name, fill=(255, 255, 0))
        if name in man:
            d.line([(W // 2, H - 8), (W // 2, H)], fill=(255, 0, 0), width=2)
        sheet.paste(img, ((i % 4) * (W + 4), (i // 4) * (H + 4)))
    sheet.save(sys.argv[1])
