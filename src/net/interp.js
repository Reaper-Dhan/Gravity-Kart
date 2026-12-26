// Other people's karts. Two views of the same samples:
//   delayed(t): a little in the past, between two real states (hermite position, slerp rotation)
//   present(t): extrapolated to now along the track
// Both hide corrections by easing them out, and integrate wheel spin locally.
// All times are ms since GO.
import { clamp, lerp } from '../core/math.js';

const WHEEL_RADIUS = 0.24;
const HISTORY = 40;
const EASE = 0.18; // s: time constant for hiding a correction
const SNAP = 6; // m: beyond this it was a reset, not an error
const LATERAL = 0.3; // s: how long sideways motion keeps going before the driver is assumed to correct it
const SCALARS = ['vx', 'vy', 'vz', 'wx', 'wy', 'wz', 's', 'd', 'speed', 'steer', 'brake', 'tuck', 'push', 'drift', 'air', 'draft', 'scrape'];
const HELD = ['bags', 'grounded', 'finished', 'scrapeSide'];

const f0 = {}, f1 = {};

const blank = () => ({
  x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
  ...Object.fromEntries(SCALARS.map((k) => [k, 0])),
  bags: 0, grounded: 4, finished: false, scrapeSide: 0,
  wheels: [0, 1, 2, 3].map(() => ({ y: 0, spin: 0, slip: 0, load: 0, contact: true, surface: 'asphalt' })),
});

function copy(out, from) {
  out.x = from.x; out.y = from.y; out.z = from.z;
  out.qx = from.qx; out.qy = from.qy; out.qz = from.qz; out.qw = from.qw;
  for (const k of SCALARS) out[k] = from[k];
  for (const k of HELD) out[k] = from[k];
  for (let i = 0; i < 4; i++) {
    const a = from.wheels[i], b = out.wheels[i];
    b.y = a.y; b.slip = a.slip; b.load = a.load; b.contact = a.contact;
  }
}

// quaternion of the frame whose axes are (-right, up, tangent): the kart's own at heading zero
function frameQuat(f) {
  const m00 = -f.rx, m01 = f.ux, m02 = f.tx, m10 = -f.ry, m11 = f.uy, m12 = f.ty, m20 = -f.rz, m21 = f.uz, m22 = f.tz;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}
const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];
function rotate([qx, qy, qz, qw], x, y, z) {
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}
function slerp(a, b, t, out) {
  let dot = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw;
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let p = 1 - t, q = t;
  if (dot < 0.9995) {
    const angle = Math.acos(dot), inv = 1 / Math.sin(angle);
    p = Math.sin(p * angle) * inv; q = Math.sin(t * angle) * inv;
  }
  q *= sign;
  const x = a.qx * p + b.qx * q, y = a.qy * p + b.qy * q, z = a.qz * p + b.qz * q, w = a.qw * p + b.qw * q;
  const l = 1 / Math.hypot(x, y, z, w);
  out.qx = x * l; out.qy = y * l; out.qz = z * l; out.qw = w * l;
}

/** Dead reckoning from sample `a` (and the one before it, `p`), dt seconds on. */
export function predict(track, a, p, dt, out) {
  copy(out, a);
  if (dt <= 0) return out;
  // past 0.6 s the guess is worth less with every moment: slow to a stop rather than drive off
  const t = dt < 0.6 ? dt : 0.6 + 0.4 * (1 - Math.exp(-(dt - 0.6) / 0.4));
  if (!a.grounded) { // nothing steers a kart in the air
    out.x += a.vx * t; out.y += a.vy * t - 4.9 * t * t; out.z += a.vz * t;
    out.vy -= 9.81 * t;
    out.s = clamp(a.s + a.speed * t, 0, track.length);
    return out;
  }
  const from = track.frame(a.s, f0);
  const along = a.vx * from.tx + a.vy * from.ty + a.vz * from.tz;
  const side = a.vx * from.rx + a.vy * from.ry + a.vz * from.rz;
  const accel = p && a.t > p.t ? clamp(((a.speed - p.speed) * 1000) / (a.t - p.t), -8, 5) : 0;
  const ta = Math.min(t, 0.4);
  const s = clamp(a.s + along * t + accel * ta * (t - ta / 2), 0, track.length);
  const to = track.frame(s, f1);
  const fade = Math.exp(-t / LATERAL);
  const d = a.d + side * LATERAL * (1 - fade);
  const h = (a.x - from.x) * from.ux + (a.y - from.y) * from.uy + (a.z - from.z) * from.uz;
  out.x = to.x + to.rx * d + to.ux * h;
  out.y = to.y + to.ry * d + to.uy * h;
  out.z = to.z + to.rz * d + to.uz * h;
  const q0 = frameQuat(from), turn = mul(frameQuat(to), [-q0[0], -q0[1], -q0[2], q0[3]]);
  [out.qx, out.qy, out.qz, out.qw] = mul(turn, [a.qx, a.qy, a.qz, a.qw]);
  const gain = along + accel * ta;
  const [vx, vy, vz] = rotate(turn, a.vx + from.tx * (gain - along), a.vy + from.ty * (gain - along), a.vz + from.tz * (gain - along));
  out.vx = vx; out.vy = vy; out.vz = vz;
  out.s = s; out.d = d;
  out.speed = a.speed + accel * ta;
  return out;
}

function between(a, b, t, out) {
  const span = (b.t - a.t) / 1000, u = (t - a.t) / (b.t - a.t);
  copy(out, u < 0.5 ? a : b);
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * span, h01 = -2 * u3 + 3 * u2, h11 = (u3 - u2) * span;
  // a kart that was put back on the road did not fly there
  if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > Math.max(SNAP, (Math.abs(a.speed) + 10) * span)) return out;
  for (const k of ['x', 'y', 'z']) {
    const v = `v${k}`;
    out[k] = h00 * a[k] + h10 * a[v] + h01 * b[k] + h11 * b[v];
  }
  slerp(a, b, u, out);
  for (const k of SCALARS) out[k] = lerp(a[k], b[k], u);
  for (let i = 0; i < 4; i++) {
    out.wheels[i].y = lerp(a.wheels[i].y, b.wheels[i].y, u);
    out.wheels[i].slip = lerp(a.wheels[i].slip, b.wheels[i].slip, u);
    out.wheels[i].load = lerp(a.wheels[i].load, b.wheels[i].load, u);
  }
  return out;
}

// One view: the state handed out, plus what is left of earlier corrections.
function createView() {
  return { out: blank(), raw: blank(), t: null, version: 0, ox: 0, oy: 0, oz: 0, os: 0, od: 0, q: { qx: 0, qy: 0, qz: 0, qw: 1 }, spin: 0 };
}

export function createRemoteKart(track) {
  const samples = [];
  let version = 0;
  const near = createView(), far = createView();

  function sampleAt(t, out) {
    const n = samples.length, last = samples[n - 1];
    if (t >= last.t) return predict(track, last, samples[n - 2], (t - last.t) / 1000, out);
    for (let i = n - 2; i >= 0; i--) if (samples[i].t <= t) return between(samples[i], samples[i + 1], t, out);
    copy(out, samples[0]);
    return out;
  }

  function show(view, t) {
    if (!samples.length) return null;
    const { out, raw } = view;
    const dt = view.t === null ? 0 : clamp((t - view.t) / 1000, 0, 0.25);
    // where the old picture was heading by now, so that new data can be blended in from there
    const ex = raw.x + raw.vx * dt, ey = raw.y + raw.vy * dt, ez = raw.z + raw.vz * dt, es = raw.s + raw.speed * dt, ed = raw.d;
    const eq = { qx: raw.qx, qy: raw.qy, qz: raw.qz, qw: raw.qw };
    sampleAt(t, raw);
    if (view.t !== null && view.version !== version) {
      const jump = Math.hypot(ex - raw.x, ey - raw.y, ez - raw.z);
      if (jump + Math.hypot(view.ox, view.oy, view.oz) < SNAP) {
        view.ox += ex - raw.x; view.oy += ey - raw.y; view.oz += ez - raw.z;
        view.os += es - raw.s; view.od += ed - raw.d;
        // rotation: remember the orientation on screen and let it catch up
        view.q.qx = out.qx; view.q.qy = out.qy; view.q.qz = out.qz; view.q.qw = out.qw;
      } else {
        view.ox = view.oy = view.oz = view.os = view.od = 0;
        view.q.qx = raw.qx; view.q.qy = raw.qy; view.q.qz = raw.qz; view.q.qw = raw.qw;
      }
    } else if (view.t === null) Object.assign(view.q, { qx: raw.qx, qy: raw.qy, qz: raw.qz, qw: raw.qw });
    else Object.assign(view.q, eq);
    view.t = t;
    view.version = version;
    const keep = Math.exp(-dt / EASE);
    view.ox *= keep; view.oy *= keep; view.oz *= keep; view.os *= keep; view.od *= keep;
    copy(out, raw);
    out.x += view.ox; out.y += view.oy; out.z += view.oz; out.s += view.os; out.d += view.od;
    slerp(view.q, raw, dt ? 1 - keep : 1, out);
    view.spin = (view.spin + (out.speed / WHEEL_RADIUS) * dt) % (Math.PI * 2);
    const f = track.frame(clamp(out.s, 0, track.length), f0);
    const surface = Math.abs(out.d) <= f.half ? f.surface : track.def.shoulder ?? 'gravel';
    for (const w of out.wheels) { w.spin = view.spin; w.surface = surface; }
    return out;
  }

  return {
    push(sample) {
      let i = samples.length;
      while (i && samples[i - 1].t >= sample.t) i--;
      if (samples[i]?.t === sample.t) return;
      samples.splice(i, 0, sample);
      if (samples.length > HISTORY) samples.shift();
      version++;
    },
    delayed: (t) => show(far, t),
    present: (t) => show(near, t),
    get latest() { return samples[samples.length - 1] ?? null; },
  };
}

/** How far in the past the delayed view has to run so that it nearly always has a state on both sides. */
export function createDelay() {
  const late = [];
  let delay = 120, target = 120, last = null;
  return {
    arrived(lateness) {
      late.push(lateness);
      if (late.length > 90) late.shift();
      const sorted = [...late].sort((a, b) => a - b);
      target = clamp(sorted[Math.floor((sorted.length - 1) * 0.92)] + 75, 80, 600);
    },
    at(t) {
      const dt = last === null ? 0 : clamp(t - last, 0, 100);
      last = t;
      delay += clamp(target - delay, -dt * 0.1, dt * 0.1); // never change playback speed by more than a tenth
      return delay;
    },
  };
}
