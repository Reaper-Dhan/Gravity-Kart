# Renders the original score from CC0 orchestral samples: one bed and one "final stretch" layer per map,
# plus the menu theme. Notes that ring past the end wrap to the start, so every file loops without a seam.
#   python3 tools/audio/music.py [theme ...]
import glob, os, re, sys
import numpy as np
from common import SR, load, encode, lowpass, highpass, ROOT, peak_normalise

SAMPLES = os.path.expanduser('~/.cache/gravity-kart-assets/fx/vsco')
NAMES = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}
rng = np.random.default_rng(3)


def midi(name):
    m = re.match(r'([A-G][#b]?)(-?\d)', name)
    return NAMES[m[1]] + 12 * (int(m[2]) + 1)


def pitch_of(x):
    """MIDI pitch of a sample, from the autocorrelation of its steady part."""
    mono = x.mean(1)
    start = int(np.argmax(np.abs(mono) > np.abs(mono).max() * 0.3)) + SR // 20
    seg = mono[start:start + 16384]
    if len(seg) < 4096:
        return None
    seg = seg - seg.mean()
    f = np.fft.rfft(seg, 2 * len(seg))
    ac = np.fft.irfft(f * np.conj(f))[:SR // 30]
    lo = SR // 2200
    dip = lo + int(np.argmax(ac[lo:] < 0))
    peak = dip + int(np.argmax(ac[dip:]))
    for div in (4, 3, 2):  # prefer the shortest period that correlates nearly as well
        c = peak // div
        if c > lo and ac[c - 2:c + 3].max() > 0.8 * ac[peak]:
            peak = c - 2 + int(np.argmax(ac[c - 2:c + 3]))
            break
    return 69 + 12 * np.log2(SR / peak / 440)


class Instrument:
    def __init__(self, name, pitched=True):
        files = sorted(glob.glob(f'{SAMPLES}/{name}/*.wav'))
        assert files, name
        self.samples = []
        for f in files:
            x = load(f)
            onset = max(0, int(np.argmax(np.abs(x).max(1) > np.abs(x).max() * 0.04)) - 100)
            x = x[onset:]
            x = x / (np.abs(x[:SR]).max() + 1e-9)
            self.samples.append(x)
        if not pitched:
            self.names = [os.path.basename(f)[:-4] for f in files]
            return
        named = []
        for f in files:
            m = re.search(r'[_]([A-G]#?)(\d)', os.path.basename(f))
            named.append(midi(m[1] + m[2]) if m else None)
        # libraries disagree about which octave is which: measure, then shift the names by whole octaves
        errors = [pitch_of(x) - n for x, n in zip(self.samples, named) if n is not None and pitch_of(x) is not None]
        octave = 12 * int(round(float(np.median(errors)) / 12)) if errors else 0
        self.pitches = [n + octave if n is not None else pitch_of(x) for x, n in zip(self.samples, named)]

    def note(self, m, dur, release=0.12, attack=0.004):
        i = int(np.argmin([abs(p - m) for p in self.pitches]))
        ratio = 2 ** ((m - self.pitches[i]) / 12)
        x = self.samples[i]
        n = int(min(len(x) / ratio - 1, (dur + release) * SR))
        t = np.arange(n) * ratio
        out = np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)
        env = np.minimum(1, np.arange(n) / max(1, attack * SR))
        r = int(release * SR)
        env[-r:] *= np.linspace(1, 0, r)[-len(env[-r:]):] ** 2
        return out * env[:, None]

    def hit(self, which):
        choices = [s for s, n in zip(self.samples, self.names) if which in n]
        return choices[rng.integers(len(choices))]


class Stem:
    def __init__(self, seconds):
        self.n = int(round(seconds * SR))
        self.dry = np.zeros((self.n, 2))
        self.wet = np.zeros((self.n, 2))

    def add(self, x, at, gain=1.0, pan=0.0, send=0.25):
        at = int(at * SR + rng.integers(-180, 180)) % self.n  # nobody plays exactly on the grid
        gain *= 1 + rng.uniform(-0.08, 0.08)
        g = np.array([min(1, 1 - pan), min(1, 1 + pan)]) * gain
        x = x * g
        while len(x):
            k = min(len(x), self.n - at)
            self.dry[at:at + k] += x[:k]
            self.wet[at:at + k] += x[:k] * send
            x, at = x[k:], 0

    def mix(self):
        # a hall made of decaying noise, convolved circularly so its tail also wraps the loop
        t = np.arange(int(2.2 * SR)) / SR
        ir = np.random.default_rng(11).standard_normal((len(t), 2)) * np.exp(-t * 3.1)[:, None]
        ir = lowpass(ir, 4200)
        ir[:int(0.018 * SR)] = 0
        ir /= np.sqrt((ir ** 2).sum(0))
        pad = np.zeros((self.n, 2))
        pad[:len(ir)] = ir
        wet = np.fft.irfft(np.fft.rfft(self.wet, axis=0) * np.fft.rfft(pad, axis=0), self.n, axis=0)
        return self.dry + wet * 0.55


def chord(symbol):
    m = re.match(r'([A-G][#b]?)(m?)(7?)$', symbol)
    root = NAMES[m[1]]
    third = 3 if m[2] else 4
    return root, [0, third, 7] + ([10] if m[3] else [])


def voicing(symbol, low):
    """Chord tones as MIDI notes, each at or above `low`."""
    root, steps = chord(symbol)
    return sorted(low + (root + s - low) % 12 for s in steps)


def phrase(text):
    t = 0.0
    for token in text.split():
        name, beats = token.split(':')
        if name != 'r':
            yield t, midi(name), float(beats)
        t += float(beats)


THEMES = {
    'alpine': dict(bpm=116, lead='horn', second='flute', ost='celli', chords='D A Bm G D A G A Bm G D A G A D D',
                   melody='A3:2 D4:1 F#4:1 E4:3 C#4:1 D4:2 F#4:1 B4:1 A4:2 G4:2 F#4:2 A4:1 D5:1 C#5:3 A4:1 B4:2 G4:1 B4:1 A4:4 '
                          'D4:1 F#4:1 B4:2 B4:2 G4:1 D4:1 F#4:3 D4:1 E4:2 C#4:1 E4:1 G4:2 B4:2 C#5:2 A4:1 E4:1 D4:4 r:4'),
    'mesa': dict(bpm=108, lead='marimba', second='clarinet', ost='celli', chords='Em A Em A G D A Em C G D Em C D Em Em',
                 melody='E4:1 G4:.5 A4:.5 B4:2 C#5:1 B4:.5 A4:.5 E4:2 E4:1 G4:.5 A4:.5 B4:1 D5:1 C#5:3 r:1 '
                        'D5:1.5 B4:.5 G4:2 A4:1.5 F#4:.5 D4:2 E4:1 A4:1 C#5:1 A4:1 B4:4 '
                        'G4:1 C5:1 E5:2 D5:1.5 B4:.5 G4:2 F#4:1 A4:1 D5:1 A4:1 B4:4 '
                        'G4:1 E4:1 G4:1 C5:1 A4:1 F#4:1 A4:1 D5:1 E5:3 B4:1 E4:4'),
    'town': dict(bpm=100, lead='clarinet', second='violins_long', ost='piano', chords='Am F C G Am F E E Dm Am F C Dm E Am Am',
                 melody='E4:3 A4:1 C5:2 A4:2 G4:3 E4:1 D4:4 E4:1 A4:1 B4:1 C5:1 A4:2 F4:2 G#4:3 B4:1 E4:4 '
                        'F4:1 A4:1 D5:2 C5:3 A4:1 A4:2 C5:1 F5:1 E5:4 D5:2 A4:1 F4:1 G#4:2 B4:2 A4:4 r:4'),
    'ember': dict(bpm=124, lead='trombone', second='horn', ost='celli', chords='Cm Cm Db Cm Cm Ab Db G Fm Cm Db Cm Ab Bb Cm Cm',
                  melody='C3:4 Eb3:2 G3:2 Ab3:3 F3:1 G3:4 C3:2 G3:2 Ab3:2 C4:2 Db4:3 Ab3:1 B3:4 '
                         'C4:2 Ab3:2 G3:3 Eb3:1 F3:2 Ab3:1 Db4:1 C4:4 Eb4:2 C4:2 D4:2 F4:2 Eb4:3 D4:1 C4:4'),
}


def bar_hits(stem, inst, pattern, t0, step, gain, which, pan=0.0, send=0.15):
    for i, c in enumerate(pattern):
        if c != '.':
            stem.add(inst.hit(which), t0 + i * step, gain * (1.0 if c == 'x' else 0.55), pan, send)


def render(name, kit):
    theme = THEMES[name]
    beat = 60 / theme['bpm']
    bars = theme['chords'].split()
    loop = len(bars) * 2  # A, then A again with a second voice
    bed, fire = Stem(loop * 4 * beat), Stem(loop * 4 * beat)
    lead, second, ost = kit[theme['lead']], kit[theme['second']], kit[theme['ost']]
    low_brass = theme['lead'] == 'trombone'

    for pass_, offset in enumerate((0, len(bars) * 4 * beat)):
        for t, m, beats in phrase(theme['melody']):
            at, dur = offset + t * beat, beats * beat
            legato = theme['lead'] != 'marimba'
            bed.add(lead.note(m, dur, 0.25 if legato else 0.9, 0.05 if legato else 0.003), at, 0.26 if legato else 0.34, -0.15, 0.4)
            if pass_:
                up = m + (12 if theme['second'] != 'horn' else 7)
                bed.add(second.note(up, dur, 0.3, 0.09), at, 0.12, 0.3, 0.5)

    for i in range(loop):
        symbol = bars[i % len(bars)]
        t0 = i * 4 * beat
        second_pass = i >= len(bars)
        root = voicing(symbol, 36)[0] if False else 36 + chord(symbol)[0]
        tones = voicing(symbol, 48)
        high = voicing(symbol, 62)
        # bass
        for b, m in ((0, root), (2, root + 7 if i % 2 else root)):
            bed.add(kit['bass'].note(m if m >= 31 else m + 12, 1.6 * beat, 0.3), t0 + b * beat, 0.34, 0.05, 0.12)
        # held strings
        for k, m in enumerate(tones):
            bed.add(kit['violas_long'].note(m, 4 * beat, 0.5, 0.25), t0, 0.085, (k - 1) * 0.35, 0.45)
        bed.add(kit['celli_long'].note(root + 12, 4 * beat, 0.4, 0.2), t0, 0.1, 0.25, 0.3)
        # the running figure that makes it feel downhill
        a, b, c = tones[0], tones[1], tones[2]
        figure = [a, c, a + 12, c, b + 12, c, a + 12, c] if theme['ost'] == 'celli' else [a, b, c, a + 12, c, b, c, b]
        if name == 'ember':
            figure = [a, a, c, a, a + 12, a, c, b]
        for k, m in enumerate(figure):
            bed.add(ost.note(m, beat * 0.45, 0.12), t0 + k * beat / 2, (0.2 if k % 2 == 0 else 0.13) * (0.8 if theme['ost'] == 'piano' else 1), 0.3, 0.2)
        # light percussion
        bar_hits(bed, kit['shaker'], 'xoxoxoxo', t0, beat / 2, 0.05 if name != 'town' else 0.03, 'shake', -0.45)
        if name == 'mesa':
            bar_hits(bed, kit['wood'], '..x...x.', t0, beat / 2, 0.1, 'wood_click', 0.4)
            bar_hits(bed, kit['wood'], '...x..xx', t0, beat / 2, 0.07, 'claves', -0.3)
        if name == 'town':
            bar_hits(bed, kit['snare'], '..x...x.', t0, beat / 2, 0.07, 'p_', 0.15, 0.3)
        else:
            bar_hits(bed, kit['kick'], 'x...o...', t0, beat / 2, 0.24 if name == 'ember' else 0.16, 'muted', 0, 0.2)
        if name == 'ember':
            bed.add(kit['timpani'].note(root, 2 * beat, 0.8), t0, 0.16, -0.2, 0.3)
        if second_pass:
            for k, m in enumerate(high):
                bed.add(kit['violins_long'].note(m, 4 * beat, 0.5, 0.35), t0, 0.04, (1 - k) * 0.5, 0.5)

        # ---- the last quarter of the race ------------------------------------------------------
        bar_hits(fire, kit['kick'], 'x.x.x.xo', t0, beat / 2, 0.34, 'ff', 0, 0.18)
        bar_hits(fire, kit['snare'], '..o.x.oo..o.x.xx' if i % 4 == 3 else '..o.x..o..o.x..o', t0, beat / 4, 0.17, 'f_', 0.1, 0.25)
        for k in range(16):
            m = [high[0], high[1], high[2], high[1]][k % 4] + (12 if k >= 8 and i % 2 else 0)
            fire.add(kit['violins'].note(m, beat / 4 * 0.9, 0.08), t0 + k * beat / 4, 0.085 if k % 4 else 0.13, -0.35, 0.25)
        for b in (0, 2.5):
            fire.add(kit['trombone'].note(root + 12, beat * 0.6, 0.15, 0.02), t0 + b * beat, 0.13, 0.2, 0.3)
            fire.add(kit['horn'].note(tones[2], beat * 0.6, 0.15, 0.02), t0 + b * beat, 0.1, -0.2, 0.35)
        if i % 4 == 0:
            fire.add(kit['cymbal'].hit('softmall_ff'), t0, 0.16, 0.2, 0.3)
        if i % 4 == 3:
            fire.add(kit['timpani'].note(root, 2 * beat, 0.6), t0 + 3 * beat, 0.3, -0.1, 0.3)
    return bed.mix(), fire.mix()


def menu(kit):
    beat = 60 / 76
    bars = 'F C Dm Bb F C Bb C'.split() * 2
    melody = 'r:4 r:4 A4:2 F4:2 D4:4 C5:3 A4:1 G4:4 F4:2 A#4:2 C5:4 A4:2 C5:2 E5:3 C5:1 D5:2 F5:2 D5:4 C5:2 A4:2 G4:4 A#4:2 A4:2 G4:4'
    stem = Stem(len(bars) * 4 * beat)
    for i, symbol in enumerate(bars):
        t0 = i * 4 * beat
        tones = voicing(symbol, 53)
        root = 36 + chord(symbol)[0]
        figure = [root + 12, tones[0], tones[1], tones[2], tones[0] + 12, tones[2], tones[1], tones[0]]
        for k, m in enumerate(figure):
            stem.add(kit['harp'].note(m, beat * 1.5, 0.8), t0 + k * beat / 2, 0.17 if k == 0 else 0.11, (k - 3.5) / 10, 0.45)
        for k, m in enumerate(tones):
            stem.add(kit['violas_long'].note(m, 4 * beat, 0.9, 0.6), t0, 0.075, (k - 1) * 0.4, 0.55)
        stem.add(kit['celli_long'].note(root + 12, 4 * beat, 0.8, 0.4), t0, 0.1, 0.2, 0.4)
    for t, m, beats in phrase(melody):
        stem.add(kit['flute'].note(m, beats * beat, 0.4, 0.12), t * beat, 0.13, -0.2, 0.6)
    return stem.mix()


def main():
    kit = {n: Instrument(n) for n in 'celli celli_long violins violins_long violas_long bass horn trombone flute clarinet harp marimba piano timpani'.split()}
    kit.update({n: Instrument(n, pitched=False) for n in 'kick snare shaker wood cymbal'.split()})
    out = f'{ROOT}/public/assets/audio'
    for name in sys.argv[1:] or [*THEMES, 'menu']:
        if name == 'menu':
            encode(f'{out}/music_menu.mp3', peak_normalise(highpass(menu(kit), 35), -18.0), 96, loop=True)
            continue
        bed, fire = render(name, kit)
        # both layers share one gain so the engine can add them without a jump in level
        gain = peak_normalise(highpass(bed + fire, 35), -15.0, return_gain=True)
        encode(f'{out}/music_{name}.mp3', highpass(bed, 35) * gain, 96, loop=True)
        encode(f'{out}/music_{name}_fire.mp3', highpass(fire, 35) * gain, 80, loop=True)
        print(name, f'{len(bed) / SR:.2f}s')


if __name__ == '__main__':
    main()
