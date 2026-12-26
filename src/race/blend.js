// The physics runs at 120 Hz and the screen at whatever it likes: draw a state part-way between two steps.
import { lerp } from '../core/math.js';

const NUMBERS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 's', 'd', 'speed', 'steer', 'brake', 'tuck', 'push', 'drift', 'air', 'draft', 'scrape'];
const PLAIN = ['bags', 'grounded', 'scrapeSide', 'finished'];

export function copyState(from, to = { wheels: [{}, {}, {}, {}] }) {
  for (const k of NUMBERS) to[k] = from[k];
  for (const k of PLAIN) to[k] = from[k];
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
  for (let i = 0; i < 4; i++) Object.assign(to.wheels[i], from.wheels[i]);
  return to;
}

export function blendState(a, b, t, out) {
  for (const k of NUMBERS) out[k] = lerp(a[k], b[k], t);
  for (const k of PLAIN) out[k] = b[k];
  const sign = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -1 : 1;
  const x = lerp(a.qx, b.qx * sign, t), y = lerp(a.qy, b.qy * sign, t), z = lerp(a.qz, b.qz * sign, t), w = lerp(a.qw, b.qw * sign, t);
  const l = 1 / (Math.hypot(x, y, z, w) || 1);
  out.qx = x * l; out.qy = y * l; out.qz = z * l; out.qw = w * l;
  for (let i = 0; i < 4; i++) {
    const p = a.wheels[i], q = b.wheels[i], o = out.wheels[i];
    o.y = lerp(p.y, q.y, t); o.spin = lerp(p.spin, q.spin, t); o.slip = lerp(p.slip, q.slip, t); o.load = lerp(p.load, q.load, t);
    o.contact = q.contact; o.surface = q.surface;
  }
  return out;
}
