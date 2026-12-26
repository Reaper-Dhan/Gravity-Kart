// Scatter placement: spots beside the road or anywhere near it that keep clear of every stretch of it.
import { fbm2 } from '../../core/math.js';

/* Walk the course and drop items in a band [min, max] metres off the road edge on both sides.
   density = items per metre of road per side. keep(p, s, side, out) may reject; make returns the item fields. */
export function band(kit, { from = 0, to = kit.track.length, density, min, max, clear = min, bias = 1.6, patch = 0, keep, make, sink = 0.15 }) {
  const { rand } = kit, items = [];
  for (let s = from; s < to; s += 1) {
    let n = density + rand();
    for (; n >= 1; n--) for (const side of [-1, 1]) {
      const at = s + rand(), out = min + Math.pow(rand(), bias) * (max - min);
      const p = kit.beside(at, side, out);
      if (patch && fbm2(p.x / patch, p.z / patch, 77, 3) < -0.06) continue;
      if (kit.clearance(p.x, p.z, clear + 1).dist < clear) continue;
      p.y = kit.ground(p.x, p.z);
      if (keep && !keep(p, at, side, out)) continue;
      items.push({ x: p.x, y: p.y - sink, z: p.z, yaw: rand() * Math.PI * 2, ...make(p, at, side, out) });
    }
  }
  return items;
}

// How steep the ground is at a point (rise per metre).
export function steepness(kit, x, z, e = 1.5) {
  return Math.hypot(kit.ground(x + e, z) - kit.ground(x - e, z), kit.ground(x, z + e) - kit.ground(x, z - e)) / (2 * e);
}

// True inside runs of the track, within `reach` metres of its edge (roofed stretches, villages...).
export const within = (runs, s, out, reach, pad = 6) => out < reach && runs.some(([a, b]) => s > a - pad && s < b + pad);

