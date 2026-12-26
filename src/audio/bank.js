// Fetches and decodes the recordings on demand, and plays them.
const base = () => new URL('assets/audio/', document.baseURI);

export function createBank(ctx) {
  const buffers = new Map(), pending = new Map(), loops = {};
  let dead = false;
  const manifest = fetch(new URL('manifest.json', base())).then((r) => r.json()).then((m) => Object.assign(loops, m.loops)).catch((e) => console.warn('audio manifest', e));

  function load(name) {
    if (!pending.has(name)) {
      pending.set(name, manifest
        .then(() => fetch(new URL(`${name}.mp3`, base())))
        .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => { if (!dead) buffers.set(name, buffer); return buffer; })
        .catch((e) => console.warn(`sound ${name}`, e)));
    }
    return pending.get(name);
  }

  // A looping source, or null while its file is still on the way.
  function loop(name, out, when = ctx.currentTime, offset = 0) {
    const buffer = buffers.get(name);
    if (!buffer) { load(name); return null; }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    // a file missing from the manifest still loops, just not seamlessly: never let it throw mid-race
    const pad = loops[name] ? loops.pad : 0, length = loops[name] ?? buffer.duration;
    src.loopStart = pad;
    src.loopEnd = pad + length;
    src.connect(out);
    src.start(when, pad + (offset % length));
    return src;
  }

  function shot(name, out, gain = 1, rate = 1, pan = 0, delay = 0) {
    const buffer = buffers.get(name);
    if (!buffer) { load(name); return; }
    if (gain < 0.008) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    let tail = g;
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); tail = p; }
    src.connect(g);
    tail.connect(out);
    src.onended = () => { src.disconnect(); g.disconnect(); tail.disconnect(); };
    src.start(ctx.currentTime + delay);
  }

  return { load, loop, shot, has: (n) => buffers.has(n), dispose() { dead = true; buffers.clear(); pending.clear(); } };
}
