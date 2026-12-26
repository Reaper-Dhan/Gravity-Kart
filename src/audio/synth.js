// Sounds worked out from physics instead of played from a file: boards that knock as each axle crosses a joint, wind
// that whistles round the helmet, rain on its shell, and the rush of air from a kart going by.
import { clamp, smooth } from '../core/math.js';
import { WHEELBASE } from '../sim/constants.js';

// A struck body rings in a few modes: [Hz, seconds to die away, strength]. noise = the click of the contact itself.
const BODIES = {
  board: { modes: [[92, 0.07, 1], [187, 0.05, 0.7], [334, 0.032, 0.42], [611, 0.018, 0.22]], noise: 0.35, soft: 0.25 },
  plank: { modes: [[128, 0.055, 1], [271, 0.045, 0.8], [498, 0.03, 0.55], [905, 0.016, 0.3]], noise: 0.5, soft: 0.4 },
  plate: { modes: [[143, 0.16, 0.8], [389, 0.13, 0.6], [817, 0.09, 0.4], [1466, 0.06, 0.25], [2310, 0.035, 0.14]], noise: 0.4, soft: 0.6 },
};
const JOINTS = { deck: ['board', 2.44], wood: ['plank', 2.4], metal: ['plate', 4] }; // surface: what is struck, metres apart
const KINDS = 4; // takes of each, so that no two knocks in a row are the same

function strike(rate, { modes, noise, soft }, random) {
  const out = new Float32Array(Math.ceil(rate * 0.4)), drift = 0.94 + random() * 0.12;
  for (const [hz, life, level] of modes) {
    const w = (2 * Math.PI * hz * drift * (0.98 + random() * 0.04)) / rate, fall = Math.exp(-1 / (life * rate)), a = level * (0.7 + random() * 0.6);
    for (let i = 0, e = a; i < out.length && e > 1e-4; i++, e *= fall) out[i] += Math.sin(w * i) * e;
  }
  let low = 0;
  for (let i = 0, e = noise; i < rate * 0.03; i++, e *= Math.exp(-1 / (0.005 * rate))) { low += ((random() * 2 - 1) - low) * soft; out[i] += low * e * 3; }
  return finish(out, rate, 0.8);
}

// Rain on a helmet: drops land at random and each is a tiny damped ring. Wraps round, so it loops.
function drops(rate, random) {
  const n = Math.floor(rate * 5), out = new Float32Array(n);
  for (let d = 0; d < 420; d++) {
    const at = Math.floor(random() * n), size = random() ** 3, w = (2 * Math.PI * (900 + 2600 * (1 - size) * (0.6 + random() * 0.8))) / rate, fall = Math.exp(-1 / ((0.0016 + size * 0.004) * rate));
    for (let i = 0, e = 0.08 + size * 0.9; e > 2e-3; i++, e *= fall) out[(at + i) % n] += Math.sin(w * i) * e;
  }
  return finish(out, rate, 0.7, false);
}

function finish(x, rate, peak, fade = true) {
  let top = 1e-6;
  for (const v of x) top = Math.max(top, Math.abs(v));
  const tail = fade ? Math.floor(rate * 0.02) : 0;
  for (let i = 0; i < x.length; i++) x[i] *= (peak / top) * (tail ? Math.min(1, (x.length - i) / tail) : 1);
  return x;
}

export function createSynth(ctx, out) {
  const rate = ctx.sampleRate, buffer = (data) => { const b = ctx.createBuffer(1, data.length, rate); b.copyToChannel(data, 0); return b; };
  let seed = 4711;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const takes = Object.fromEntries(Object.entries(BODIES).map(([name, body]) => [name, Array.from({ length: KINDS }, () => buffer(strike(rate, body, random)))]));
  const hiss = new Float32Array(rate * 3);
  for (let i = 0; i < hiss.length; i++) hiss[i] = random() * 2 - 1;
  const noise = buffer(hiss), rain = buffer(drops(rate, random));

  const level = (to, value = 0) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
  const bus = level(out, 1), loops = [];
  function loop(data, to) {
    const src = ctx.createBufferSource();
    src.buffer = data; src.loop = true;
    src.connect(to); src.start();
    loops.push(src);
    return src;
  }
  const band = (to, q) => { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.connect(to); return f; };

  // Air shed from the helmet's rim and the edge of the visor: two narrow bands whose pitch follows the airspeed.
  // They run only while there is wind to hear.
  let air = null, patter = null, last = null, gust = 0, gustTo = 0, wait = 0, still = 0;
  const now = () => ctx.currentTime;
  const set = (param, value, tau = 0.08) => param.setTargetAtTime(value, now(), tau);

  function wind(speed, tuck, dt) {
    wait -= dt;
    if (wait <= 0) { gustTo = Math.random() * 2 - 1; wait = 0.25 + Math.random() * 0.9; }
    gust += (gustTo - gust) * Math.min(1, dt * 3);
    const v = speed * (1 + gust * 0.09), loud = smooth(9, 32, v);
    if (loud <= 0.01) {
      if (air && (still += dt) > 2) { air.src.stop(); air.src.disconnect(); loops.splice(loops.indexOf(air.src), 1); air = null; }
      else if (air) { set(air.rim.gain, 0); set(air.visor.gain, 0); }
      return;
    }
    still = 0;
    if (!air) {
      const rim = level(bus), visor = level(bus), a = band(rim, 7), b = band(visor, 14);
      const split = level(a, 1); split.connect(b);
      air = { rim, visor, a, b, src: loop(noise, split) };
    }
    // f = St v / d: a rim about 9 mm thick, a visor gap of 4 mm that a tucked head turns into the wind
    set(air.a.frequency, clamp((0.2 * v) / 0.009, 150, 2400));
    set(air.b.frequency, clamp((0.2 * v) / 0.004 * (1 + 0.12 * tuck), 300, 4200));
    set(air.rim.gain, 0.3 * loud * (1 - 0.35 * tuck));
    set(air.visor.gain, 0.12 * loud * (0.4 + 0.9 * tuck));
  }

  function hit(name, gain, rate, delay) {
    const src = ctx.createBufferSource(), g = level(bus, gain);
    src.buffer = takes[name][Math.random() * KINDS | 0];
    src.playbackRate.value = rate;
    src.connect(g);
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start(now() + delay);
  }

  return {
    // the kart being followed: s its state, speed in m/s, wet = 0..1 rain falling on it
    ride(s, speed, dt, raining) {
      wind(speed, s.tuck, dt);
      const w = s.wheels[0], joint = w.contact ? JOINTS[w.surface] : null;
      if (joint && speed > 1.5) {
        const [name, apart] = joint, n = Math.floor(s.s / apart);
        if (last !== null && n > last && n < last + 4) {
          // the front axle, then the back one a wheelbase later
          const gain = 0.27 * smooth(1.5, 22, speed) * (0.6 + Math.random() * 0.55), pitch = 0.92 + speed * 0.005 + Math.random() * 0.07;
          hit(name, gain, pitch, 0);
          hit(name, gain * 0.8, pitch * 0.95, WHEELBASE / speed);
        }
        last = n;
      } else last = null;
      if (raining > 0 && !patter) { const g = level(bus); patter = { g, src: loop(rain, g), at: -1 }; }
      if (patter && Math.abs(patter.at - raining) > 0.02) { patter.at = raining; set(patter.g.gain, raining * 0.22, 0.12); }
    },
    // air pushed aside by a kart that goes by at `closing` m/s, `side` -1 left to 1 right
    pass(closing, side, gain) {
      const g = level(bus), f = band(g, 0.9), src = ctx.createBufferSource(), pan = ctx.createStereoPanner(), t = now(), long = clamp(5 / closing, 0.16, 0.6);
      g.disconnect(); g.connect(pan); pan.connect(bus);
      pan.pan.setValueAtTime(side * 0.9, t);
      f.frequency.setValueAtTime(340 + closing * 45, t);
      f.frequency.exponentialRampToValueAtTime(180 + closing * 12, t + long * 2);
      g.gain.linearRampToValueAtTime(gain * smooth(1.5, 12, closing) * 0.7, t + long * 0.45);
      g.gain.setTargetAtTime(0, t + long * 0.5, long * 0.4);
      src.buffer = noise;
      src.connect(f);
      src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); pan.disconnect(); };
      src.start(t, Math.random() * 2);
      src.stop(t + long * 3);
    },
    // between races
    hush() { for (const src of loops) { src.stop(); src.disconnect(); } loops.length = 0; air = patter = last = null; },
    dispose() { this.hush(); bus.disconnect(); },
  };
}
