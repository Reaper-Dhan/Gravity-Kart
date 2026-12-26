# Cuts, layers, loops and levels every sound effect from the recordings, and writes the manifest.
#   python3 tools/audio/sounds.py
import glob, os
import numpy as np
from scipy.signal import fftconvolve
from common import SR, ROOT, load, encode, lowpass, highpass, peak_normalise

RAW = os.path.expanduser('~/.cache/gravity-kart-assets/fx/raw')
VSCO = os.path.expanduser('~/.cache/gravity-kart-assets/fx/vsco')
OUT = f'{ROOT}/public/assets/audio'
rng = np.random.default_rng(5)


def rec(sid, start=0.0, seconds=None):
    return load(f'{RAW}/{sid}.mp3', start, seconds)


def mono(x):
    return x.mean(1, keepdims=True).repeat(2, 1)


def unit(x):
    return x / (np.sqrt((x ** 2).mean()) + 1e-9)


def fade(x, a=0.004, r=0.04):
    x = x.copy()
    na, nr = max(1, int(a * SR)), max(1, int(r * SR))
    x[:na] *= np.linspace(0, 1, na)[:, None]
    x[-nr:] *= (np.linspace(1, 0, nr) ** 2)[:, None]
    return x


def steady(x, amount=0.7, window=0.35):
    """Irons out slow swells so a loop does not announce where it repeats."""
    k = int(window * SR)
    power = np.maximum(0, fftconvolve(np.pad((x ** 2).mean(1), k // 2, 'reflect'), np.ones(k) / k, 'valid')[:len(x)])
    env = np.sqrt(power) + np.sqrt(power.mean()) * 0.15
    return x * (env.mean() / env)[:, None] ** amount


def evenest(x, seconds):
    """The stretch of a take with the fewest drop-outs and swells."""
    hop, n = SR // 10, int(seconds * 10)
    db = np.array([10 * np.log10((x[i:i + hop] ** 2).mean() + 1e-12) for i in range(0, len(x) - hop, hop)])
    score = [db[i:i + n].std() + 0.3 * (np.median(db[i:i + n]) - db[i:i + n].min()) for i in range(len(db) - n)]
    start = int(np.argmin(score)) * hop
    return x[start:start + int(seconds * SR)]


def loopify(x, seconds, cross=0.35):
    """A seamless loop: what follows the cut is faded back over its start (equal power)."""
    n, k = int(seconds * SR), int(cross * SR)
    assert len(x) >= n + k, (len(x) / SR, seconds)
    out = x[:n].copy()
    t = np.linspace(0, np.pi / 2, k)[:, None]
    out[:k] = out[:k] * np.sin(t) + x[n:n + k] * np.cos(t)
    return out


def granular(x, seconds, grain=0.16, floor=0.45):
    """A sustained texture from the loud parts of an intermittent recording, wrapped so it loops."""
    n, g = int(seconds * SR), int(grain * SR)
    starts = np.arange(0, len(x) - g, g // 3)
    levels = np.array([np.sqrt((x[s:s + g] ** 2).mean()) for s in starts])
    good = starts[levels > np.quantile(levels, 0.97) * floor]
    win = np.hanning(g)[:, None]
    out = np.zeros((n, 2))
    for at in range(0, n, g // 3):
        s = good[rng.integers(len(good))]
        piece = unit(x[s:s + g]) * win
        idx = (at + np.arange(g)) % n
        out[idx] += piece
    return out


def onsets(x, count, length, lead=0.008, apart=0.5):
    """The `count` loudest separate hits in a take, in time order."""
    hop = SR // 200
    env = np.array([np.abs(x[i:i + hop]).max() for i in range(0, len(x) - hop, hop)])
    picks = []
    for i in np.argsort(env)[::-1]:
        start = i
        while start > 0 and env[start - 1] > env[i] * 0.18 and i - start < 40:
            start -= 1
        if all(abs(start - p) * hop > apart * SR for p in picks):
            picks.append(start)
        if len(picks) == count:
            break
    return [fade(x[max(0, int(p * hop - lead * SR)):int(p * hop + length * SR)], 0.003, length * 0.3) for p in sorted(picks)]


def mix(*layers):
    n = max(len(x) + int(at * SR) for x, _, at in layers)
    out = np.zeros((n, 2))
    for x, gain, at in layers:
        i = int(at * SR)
        out[i:i + len(x)] += x / (np.abs(x).max() + 1e-9) * gain
    return out


def loop(name, x, loudness, kbps=64, stereo=False):
    x = highpass(np.concatenate([x, x, x]), 30)[len(x):2 * len(x)]  # filtered as a circle, or the seam clicks
    if not stereo:
        x = mono(x)
    x = peak_normalise(x, loudness, -2.0)
    encode(f'{OUT}/{name}.mp3', x, kbps, loop=True)


def shot(name, x, peak_db=-3.0, kbps=80, drive=0.0):
    x = mono(highpass(x, 35))
    if drive:
        x = np.tanh(x / np.abs(x).max() * drive)
    encode(f'{OUT}/{name}.mp3', x * (10 ** (peak_db / 20) / (np.abs(x).max() + 1e-9)), kbps)


def vsco(group, name):
    x = load(glob.glob(f'{VSCO}/{group}/{name}*.wav')[0])
    onset = max(0, int(np.argmax(np.abs(x).max(1) > np.abs(x).max() * 0.05)) - 80)
    return x[onset:] / np.abs(x).max()


def pitched(x, semitones, seconds):
    t = np.arange(int(seconds * SR)) * 2 ** (semitones / 12)
    t = t[t < len(x) - 1]
    return fade(np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1), 0.002, seconds * 0.4)


def rolling():
    asphalt = unit(loopify(steady(rec('94640', 2.0, 7.0)), 5.5)) + 0.8 * unit(loopify(steady(rec('160160', 20.0, 7.0)), 5.5))
    loop('roll_asphalt', asphalt, -21)
    loop('roll_cobble', loopify(steady(rec('197307', 8.0, 8.0), 0.5), 6.0), -20)
    loop('roll_dirt', loopify(steady(rec('251662', 4.0, 8.0), 0.6), 6.0), -20)
    loop('roll_wood', loopify(steady(evenest(rec('243762'), 7.0), 0.8, 0.2), 6.0), -20)
    # iron deck: the asphalt wheels rung through a struck sheet of metal
    ring = mono(onsets(rec('402384'), 1, 0.25)[0])
    n = len(asphalt)
    rung = np.fft.irfft(np.fft.rfft(asphalt, axis=0) * np.fft.rfft(ring, n, axis=0), n, axis=0)
    loop('roll_metal', unit(rung) + 0.6 * unit(asphalt), -21)


def textures():
    # low buffeting from a moving microphone, hiss from a bike ride
    wind = unit(loopify(steady(rec('267899', 8.0, 11.0), 0.5), 9.0, 1.0)) + 0.6 * unit(loopify(steady(highpass(rec('184944', 20.0, 11.0), 700)), 9.0, 1.0))
    loop('wind', wind, -20, 80, stereo=True)
    loop('wet', loopify(highpass(rec('595717', 3.0, 5.0), 1200), 4.0), -23)
    loop('skid', highpass(granular(rec('492071'), 3.0), 220), -18)
    loop('scrape', unit(granular(rec('534852'), 3.0, 0.22, 0.6)) + 0.7 * unit(loopify(steady(rec('580468', 1.0, 4.0)), 3.0)), -19)
    loop('freewheel', highpass(loopify(steady(rec('494328', 8.5, 4.5), 0.4), 3.6, 0.2), 300), -24)
    loop('rattle', highpass(loopify(steady(rec('482766', 1.2, 4.6), 0.4), 3.8, 0.3), 150), -22)


def ambience():
    birds = loopify(rec('855953', 2.0, 22.0), 18.0, 2.0)
    bells = loopify(rec('59901', 5.0, 22.0), 18.0, 2.0)
    air = loopify(rec('157311'), 18.0, 1.1)
    loop('amb_alpine', unit(birds) + 0.3 * unit(lowpass(bells, 5000)) + 0.45 * unit(air), -26, 96, stereo=True)
    loop('amb_mesa', unit(loopify(rec('697217', 6.0, 21.0), 18.0, 2.0)) + 0.5 * unit(loopify(rec('827840', 80.0, 21.0), 18.0, 2.0)), -26, 80, stereo=True)
    loop('amb_town', loopify(rec('595717', 0.5, 21.5), 18.0, 2.0), -27, 96, stereo=True)
    loop('amb_ember', loopify(steady(evenest(rec('17785', 10.0, 80.0), 19.0), 0.4, 1.5), 16.0, 2.0), -23, 80, stereo=True)
    loop('lava', loopify(rec('474852', 2.0, 14.0), 11.0, 1.5), -28)
    loop('crowd', loopify(steady(rec('629852', 8.0, 16.0), 0.5, 1.0), 12.0, 2.0), -23, 80)


def impacts():
    planks = onsets(rec('589866'), 4, 0.8, apart=1.5)
    cracks = onsets(rec('873248'), 4, 0.9, apart=1.6)
    splinter = onsets(rec('569694'), 2, 0.45, apart=0.3)
    crash = rec('237375', 0.36, 2.4)
    shot('wood1', planks[0], drive=3.5)
    shot('wood2', planks[2], drive=3.5)
    shot('crash_small', mix((splinter[0], 1.0, 0), (planks[1], 0.5, 0.01)), drive=3.0)
    shot('crash_med', mix((cracks[0], 0.8, 0.0), (rec('332058'), 0.6, 0.0), (planks[3], 0.6, 0.05)))
    shot('crash_big', mix((fade(crash, 0.002, 0.6), 1.0, 0.0), (cracks[2], 0.8, 0.02), (planks[0], 0.7, 0.18), (cracks[3], 0.4, 0.4)), -1.5, drive=2.0)
    thud = fade(rec('395025', 0.0, 0.9), 0.002, 0.4)
    body = onsets(rec('346694'), 1, 0.7)[0]
    shot('thud1', mix((lowpass(thud, 2500), 1.0, 0)))
    shot('thud2', mix((body, 1.0, 0), (lowpass(thud, 300), 0.7, 0)))
    straw = rec('542690')
    for i, at in enumerate((3.4, 12.2)):
        shot(f'straw{i + 1}', mix((fade(highpass(straw[int(at * SR):int((at + 0.9) * SR)], 500), 0.01, 0.5), 0.8, 0), (lowpass(thud, 400), 0.8, 0)))
    for i, x in enumerate(onsets(rec('402384'), 2, 0.55, apart=0.6)):
        shot(f'metal{i + 1}', mix((x, 1.0, 0), (fade(rec('840307', 0.0, 0.8), 0.002, 0.4), 0.5 if i else 0.2, 0.02)))
    shot('sandbag', mix((onsets(rec('623691'), 1, 0.6)[0], 1.0, 0), (lowpass(thud, 500), 0.6, 0)))
    for i, x in enumerate(onsets(rec('556002'), 3, 0.3, apart=1.0)):
        shot(f'push{i + 1}', x, -6)
    shot('brake', fade(highpass(rec('465353', 8.0, 1.0), 800), 0.08, 0.35), -6)
    shot('go', fade(rec('131930', 0.25, 1.9), 0.01, 0.25), -2)
    shot('horn1', fade(rec('468441'), 0.005, 0.1), -4)
    shot('horn2', fade(rec('774253'), 0.005, 0.1), -5)
    cheer = fade(rec('455659', 0.0, 5.5), 0.05, 2.5)
    encode(f'{OUT}/cheer.mp3', cheer * (0.7 / np.abs(cheer).max()), 80)


def interface():
    wood = lambda n: vsco('wood', n)
    mar = lambda semi, t=0.5: pitched(vsco('marimba', 'Marimba_hit_Outrigger_C4'), semi, t)
    harp = lambda n, t=0.9: fade(vsco('harp', f'KSHarp_{n}')[:int(t * SR)], 0.002, t * 0.5)
    horn = lambda n, t: fade(vsco('horn', f'MOHorn_sus_{n}_v1')[:int(t * SR)], 0.02, t * 0.4)
    cym = fade(vsco('cymbal', 'susp_hit_softmall_roll2')[:int(2.0 * SR)], 0.1, 0.8)
    shot('ui_move', wood('wood_click_mp')[:int(0.12 * SR)], -12)
    shot('ui_select', mix((wood('claves_mf')[:int(0.2 * SR)], 0.6, 0), (mar(12, 0.3), 0.7, 0.0)), -6)
    shot('ui_back', mix((wood('wood_click_f')[:int(0.15 * SR)], 0.7, 0), (mar(0, 0.3), 0.5, 0.0)), -8)
    shot('ui_ready', mix((mar(7), 0.8, 0), (mar(12), 0.8, 0.11)), -5)
    shot('ui_error', mix((mar(-9), 0.9, 0), (mar(-10), 0.9, 0.13)), -5)
    shot('ui_join', mix((harp('C3'), 0.6, 0), (harp('G3'), 0.6, 0.08), (harp('C5'), 0.6, 0.16)), -6)
    shot('ui_leave', mix((harp('C5'), 0.5, 0), (harp('G3'), 0.5, 0.1), (harp('C3'), 0.6, 0.2)), -8)
    shot('ui_beep', mix((mar(3, 0.45), 1.0, 0), (wood('claves_mf')[:int(0.2 * SR)], 0.35, 0)), -4)
    shot('ui_up', mix((mar(4, 0.3), 0.7, 0), (mar(11, 0.35), 0.8, 0.07)), -8)
    shot('ui_down', mix((mar(4, 0.3), 0.7, 0), (mar(-3, 0.35), 0.8, 0.07)), -8)
    shot('ui_final', mix((cym, 0.35, 0), (horn('D2', 0.4), 0.8, 0.1), (horn('D2', 0.4), 0.8, 0.42), (horn('A2', 1.3), 1.0, 0.74)), -4)
    shot('ui_win', mix((horn('C3', 0.35), 0.8, 0), (horn('D4', 1.8), 0.4, 0.62), (horn('F2', 1.9), 0.8, 0.62), (horn('A2', 1.9), 0.8, 0.62), (horn('C3', 0.35), 0.8, 0.3),
                       (vsco('timpani', 'Timpani1')[:int(1.8 * SR)], 0.6, 0.62), (cym, 0.45, 0.5)), -3)
    shot('ui_bag', mix((lowpass(rec('623691', 1.95, 0.45), 2500), 0.9, 0), (wood('wood_click_mp')[:int(0.1 * SR)], 0.3, 0.03), (mar(16, 0.25), 0.3, 0.02)), -5)


if __name__ == '__main__':
    rolling()
    textures()
    ambience()
    impacts()
    interface()
    total = sum(os.path.getsize(p) for p in glob.glob(f'{OUT}/*'))
    print(f'{len(glob.glob(f"{OUT}/*.mp3"))} files, {total / 1e6:.2f} MB')
