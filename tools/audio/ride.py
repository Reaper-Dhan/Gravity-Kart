# Renders rides through the real audio engine in headless Chrome and measures them (loudness, peak, spectrogram).
#   npx vite --port 5174 --strictPort --host 127.0.0.1   then   python3 tools/audio/ride.py <outdir>
import base64, json, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw
from common import SR, ROOT, load, lufs

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
# steady speeds on a flat road, then a sim-driven race
FAKE = lambda v, extra='': f"[4, (s) => {{ s.vx = {v}; s.vy = 0; s.vz = 0; s.speed = {v}; s.brake = 0; s.tuck = 0; s.scrape = 0; for (const w of s.wheels) {{ w.contact = true; w.load = 400; w.slip = 0; w.surface = 'asphalt'; }} {extra} }}]"
RIDES = {
    'speeds': ('alpine', [FAKE(2), FAKE(8), FAKE(16), FAKE(28), FAKE(28, 's.tuck = 1;'), FAKE(18, "for (const w of s.wheels) w.surface = 'cobble';"),
                          FAKE(18, "for (const w of s.wheels) w.surface = 'dirt';"), FAKE(18, "for (const w of s.wheels) w.surface = 'wood';"),
                          FAKE(18, 'for (const w of s.wheels) w.slip = 5;'), FAKE(18, 's.scrape = 0.8;')], '{ music: false }'),
    'race': ('mesa', ['[40, null]'], '{ music: true }'),
}
for name, (track, script, options) in RIDES.items():
    run = subprocess.run(['node', 'tools/shot.mjs', f'http://127.0.0.1:5174/dev/fx.html?track={track}&stub=1', '--timeout=240000',
                          f'--eval=gk.renderAudio([{",".join(script)}], {options})', '--delay=1'], cwd=ROOT, capture_output=True, text=True, timeout=600)
    line = next((l for l in run.stdout.splitlines() if l.startswith('"UklG')), None)
    if not line:
        sys.exit(run.stdout[-3000:] + run.stderr[-3000:])
    wav = f'{out}/{name}.wav'
    open(wav, 'wb').write(base64.b64decode(json.loads(line)))
    x = load(wav)
    print(f'{name}: {len(x) / SR:.1f}s  {lufs(x):.1f} LUFS  peak {20 * np.log10(np.abs(x).max() + 1e-9):.1f} dBFS  clipped samples {(np.abs(x) > 0.999).sum()}')
    if name == 'speeds':
        labels = '2 m/s|8|16|28|28 tuck|cobble 18|dirt|wood|skid|scrape'.split('|')
        for i, label in enumerate(labels):
            part = x[int((i * 4 + 1.5) * SR):int((i * 4 + 3.8) * SR)]
            mono = part.mean(1)
            spec = np.abs(np.fft.rfft(mono)) ** 2
            centroid = (spec * np.fft.rfftfreq(len(mono), 1 / SR)).sum() / spec.sum()
            print(f'   {label:10s} rms {10 * np.log10((part ** 2).mean() + 1e-12):6.1f} dB   centroid {centroid:5.0f} Hz')
    W, H = 1600, 400
    m = x.mean(1)
    hop = (len(m) - 2048) // W
    S = 20 * np.log10(np.abs(np.fft.rfft(np.stack([m[i * hop:i * hop + 2048] * np.hanning(2048) for i in range(W)]), axis=1)) + 1e-6)
    bins = np.clip((np.geomspace(30, 16000, H) / (SR / 2) * 1024).astype(int), 0, 1024)
    img = Image.fromarray(np.clip((S[:, bins].T[::-1] + 40) / 80 * 255, 0, 255).astype(np.uint8)).convert('RGB')
    d = ImageDraw.Draw(img)
    for t in range(0, int(len(m) / SR), 4):
        d.line([(t * SR // hop, H - 12), (t * SR // hop, H)], fill=(255, 0, 0), width=2)
        d.text((t * SR // hop + 3, H - 11), f'{t}s', fill=(255, 255, 0))
    img.save(f'{out}/{name}.png')
