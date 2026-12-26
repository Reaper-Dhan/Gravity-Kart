# Shared by the audio build scripts: loading, filtering, levelling and encoding.
import json, os, subprocess
import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PAD = 0.1  # seconds of wrap-around kept on both sides of a loop, so decoder delay cannot open a seam


def load(path, start=0.0, seconds=None):
    cut = ['-ss', str(start)] + (['-t', str(seconds)] if seconds else [])
    raw = subprocess.run(['ffmpeg', '-v', 'error', *cut, '-i', path, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def _filter(x, f, kind):
    return sosfilt(butter(2, f, kind, fs=SR, output='sos'), x, axis=0)


def lowpass(x, f):
    return _filter(x, f, 'low')


def highpass(x, f):
    return _filter(x, f, 'high')


def lufs(x):
    """Integrated loudness as ffmpeg's EBU R128 meter reads it. Short sounds are repeated to fill its window."""
    if len(x) < SR * 3:
        x = np.tile(x, (int(np.ceil(SR * 3 / len(x))), 1))
    err = subprocess.run(['ffmpeg', '-v', 'info', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-', '-af', 'ebur128', '-f', 'null', '-'],
                         input=x.astype(np.float32).tobytes(), capture_output=True, check=True).stderr.decode()
    return float(err.rsplit('I:', 1)[1].split('LUFS')[0])


def peak_normalise(x, target_lufs, ceiling_db=-1.5, return_gain=False):
    gain = 10 ** ((target_lufs - lufs(x)) / 20)
    gain = min(gain, 10 ** (ceiling_db / 20) / (np.abs(x).max() + 1e-9))
    return gain if return_gain else x * gain


def _register(folder, name, seconds):
    path = f'{folder}/manifest.json'
    manifest = json.load(open(path)) if os.path.exists(path) else {'loops': {}}
    manifest['loops'].update({'pad': PAD, name: round(seconds, 6)})
    os.makedirs(folder, exist_ok=True)
    with open(path, 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))


def encode(path, x, kbps, loop=False):
    """Writes an MP3. A loop gets PAD of its own other end on each side, and its length goes into the
    manifest: the player loops between PAD and PAD+length."""
    if x.shape[1] == 2 and np.abs(x[:, 0] - x[:, 1]).max() < 1e-4:
        x = x[:, :1]
    if loop:
        _register(os.path.dirname(path), os.path.basename(path)[:-4], len(x) / SR)
        k = int(PAD * SR)
        x = np.concatenate([x[-k:], x, x[:k]])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', path], input=x.astype(np.float32).tobytes(), check=True)
