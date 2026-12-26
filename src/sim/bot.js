// Bot drivers. They only press the same buttons a player can.
import { clamp, lerp, noise2, rng } from '../core/math.js';
import { massOf, maxSteer } from './constants.js';
import { axes } from './body.js';
import { racingLine, speedProfile, STEP } from './line.js';

const b = {};

export function createBot(track, { skill = 0.7, seed = 1 } = {}) {
  const line = racingLine(track);
  const roll = rng(seed);
  const temper = { aggression: roll(), caution: roll(), neat: 0.55 + 0.45 * skill, phase: roll() * 100 };
  const nerve = 0.56 + 0.34 * skill - temper.caution * 0.04 * (1 - skill);
  const speeds = new Float32Array(line.n);
  let bags = -1, off = 0, stuck = 0, last = null, dropWait = 4 + roll() * 10;
  const out = { steer: 0, tuck: 0, brake: 0, slide: false, drop: false, reset: false, horn: false, look: false };

  function input(k, others, time) {
    const dt = last === null ? 0 : clamp(time - last, 0, 0.1);
    last = time;
    if (k.bags !== bags) { bags = k.bags; speedProfile(line, massOf(bags), nerve, speeds); }
    axes(k, b);
    const v = Math.hypot(k.vx, k.vy, k.vz);
    const at = (s) => clamp(Math.round(s / STEP), 0, line.n - 1);

    const reach = 3.5 + v * 0.33;
    const i = at(k.s + reach), f = line.frames[i];
    let goal = line.d[i] * temper.neat + noise2(time * 0.35 + temper.phase, 1.5, seed) * (1 - skill) * 1.6;

    // traffic: go round what is in the way, tuck in behind what is just out of reach
    let around = 0, lo = -(f.half - 0.9), hi = f.half - 0.9;
    const room = temper.aggression > 0.8 ? 1.5 : 2;
    if (others) for (const o of others) {
      if (o === k || !o) continue;
      const ahead = o.s - k.s, beside = o.d - k.d;
      // alongside: stay on this side of them instead of leaning wheel to wheel, which scrubs both to a stop
      if (ahead > -2.6 && ahead < 2.6 && Math.abs(beside) < 3.2) { if (beside > 0) hi = Math.min(hi, o.d - room); else lo = Math.max(lo, o.d + room); }
      else if (ahead > 0 && ahead < 5 + v * 0.3 + Math.max(0, k.speed - o.speed) * 1.6 && Math.abs(o.d - goal) < 1.8 && o.speed < k.speed + 0.5) around = (o.d > 0 ? o.d - 2.1 : o.d + 2.1) - goal;
      else if (skill > 0.5 && ahead >= 5 + v * 0.3 && ahead < 15 && Math.abs(line.curve[i]) < 0.012) around = (o.d - goal) * 0.8;
    }
    off += (around - off) * Math.min(1, dt * 5);
    goal += off;
    goal = lo <= hi ? clamp(goal, lo, hi) : (lo + hi) / 2;
    goal = clamp(goal, -(f.half - 0.9), f.half - 0.9);

    const tx = f.x + f.rx * goal - k.x, ty = f.y + f.ry * goal - k.y, tz = f.z + f.rz * goal - k.z;
    const right = tx * b.rx + ty * b.ry + tz * b.rz, front = tx * b.fx + ty * b.fy + tz * b.fz;
    // steer from where the kart is going as much as where it points, so slides get caught
    const slip = v > 4 ? Math.atan2(k.vx * b.rx + k.vy * b.ry + k.vz * b.rz, k.vx * b.fx + k.vy * b.fy + k.vz * b.fz) : 0;
    const bearing = Math.atan2(right, front) - slip * 0.6;
    const delta = Math.atan((3 * Math.sin(bearing)) / Math.max(3, Math.hypot(right, front)));
    const need = (delta * 1.08) / maxSteer(v);
    const lock = v < 6 ? 0.45 : 1;
    out.steer = clamp(need, -lock, lock);

    // speed: mistakes are a braking point taken too late
    const lapse = Math.max(0, noise2(time * 0.22 + temper.phase, 7.5, seed) - 0.35) * (1 - skill) * 0.5;
    const target = speeds[at(k.s + v * 0.22)] * (1 + lapse);
    const over = v - target;
    out.brake = clamp((over - 0.3) * 0.55, 0, 1);
    const calm = 1 - clamp((Math.abs(out.steer) - 0.35) * 2, 0, 1);
    out.tuck = over < -0.2 ? lerp(0.35, 1, skill) * (0.4 + 0.6 * calm) : 0;
    if (v < 4.5) { out.tuck = 1; out.brake = 0; }
    out.slide = skill > 0.5 && v > 10 && Math.abs(need) > 1.35 && Math.abs(slip) < 0.3;

    stuck = v < 1 && time > 4 && !k.finished ? stuck + dt : 0;
    out.reset = stuck > 2;

    out.drop = false;
    dropWait -= dt;
    if (k.bags > 0 && dropWait <= 0 && others) for (const o of others) {
      if (o === k || !o) continue;
      const behind = k.s - o.s;
      if (behind > 3 && behind < 14 && Math.abs(o.d - k.d) < 1.5 && temper.aggression > 0.45) { out.drop = true; dropWait = 8 + (1 - temper.aggression) * 12; break; }
    }
    if (k.finished) { out.tuck = 0; out.brake = 0.8; out.slide = false; out.reset = false; }
    return out;
  }

  return { input, skill, seed };
}
