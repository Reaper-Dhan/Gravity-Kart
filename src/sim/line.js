// The racing line: a sideways offset for every two metres of road that straightens out the corners,
// and how fast a given kart can take it.
import { SURFACES } from '../core/track.js';
import { clamp } from '../core/math.js';
import { G, BRAKE_FORCE } from './constants.js';

export const STEP = 2;
const cache = new WeakMap();

export function racingLine(track) {
  let line = cache.get(track);
  if (line) return line;
  const n = Math.floor(track.length / STEP) + 1;
  const d = new Float32Array(n), max = new Float32Array(n), curve = new Float32Array(n);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const f = track.frame(i * STEP);
    frames.push(f);
    max[i] = Math.max(0, f.half - (f.half < 3.6 ? 0.7 : 1.25)); // on a narrow road every hand's breadth counts
  }
  // hold the middle over jumps: no steering in the air
  for (let i = 0; i < n; i++) {
    const s = frames[i].section;
    if (!s.kick && !s.gap) continue;
    for (let j = Math.max(0, i - 12); j < Math.min(n, i + 6); j++) max[j] = Math.min(max[j], 1);
  }
  const x = (i) => frames[i].x + frames[i].rx * d[i], z = (i) => frames[i].z + frames[i].rz * d[i];
  // least-bending path, coarse to fine
  for (const k of [16, 8, 4, 2, 1]) {
    for (let pass = 0; pass < 120; pass++) {
      for (let i = 1; i < n - 1; i++) {
        const a = Math.max(0, i - k), bb = Math.min(n - 1, i + k), aa = Math.max(0, i - 2 * k), b2 = Math.min(n - 1, i + 2 * k);
        const tx = (4 * (x(a) + x(bb)) - x(aa) - x(b2)) / 6, tz = (4 * (z(a) + z(bb)) - z(aa) - z(b2)) / 6;
        const move = (tx - x(i)) * frames[i].rx + (tz - z(i)) * frames[i].rz;
        d[i] = clamp(d[i] + move * 0.6, -max[i], max[i]);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3), c = Math.min(n - 1, i + 3);
    const ax = x(i) - x(a), az = z(i) - z(a), bx = x(c) - x(i), bz = z(c) - z(i);
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    curve[i] = la > 0.1 && lb > 0.1 ? -Math.asin(clamp((az * bx - ax * bz) / (la * lb), -1, 1)) / ((la + lb) / 2) : 0;
  }
  line = { n, d, curve, frames };
  cache.set(track, line);
  return line;
}

// Fill v (m/s) with the speed to be doing at each point: what the corner allows, and braking for the next one.
export function speedProfile(line, mass, nerve, v) {
  const { n, curve, frames } = line;
  for (let i = 0; i < n; i++) {
    const f = frames[i];
    const hold = SURFACES[f.surface].grip * nerve + clamp(f.bank * Math.sign(curve[i]), -0.2, 0.2);
    v[i] = Math.min(50, Math.sqrt((hold * G) / Math.max(1e-4, Math.abs(curve[i]))));
  }
  for (let i = n - 2; i >= 0; i--) {
    const f = frames[i];
    const slow = Math.max(1.2, Math.min(SURFACES[f.surface].grip * nerve * G * 0.7, (BRAKE_FORCE * 0.8) / mass) - G * f.grade);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * slow * STEP));
  }
  return v;
}
