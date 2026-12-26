// Sandbags: the ones waiting on the road, and the ones people throw at each other.
import { clamp } from '../core/math.js';

export const BAG_BACK_MS = 8000;
export const MAX_BAGS = 5;
const THROWN_LIFE = 45; // seconds
const G = 9.81;

export class Thrown {
  list = [];
  constructor(track) { this.track = track; this.ground = {}; }

  add({ id, by, x, y, z, vx, vy, vz, s }) {
    this.list.push({ id, by, x, y, z, vx, vy, vz, s, d: 0, age: 0, rest: false, yaw: (s * 2.4) % 6.28 });
  }

  remove(id) { const i = this.list.findIndex((b) => b.id === id); if (i >= 0) this.list.splice(i, 1); }

  step(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      if ((b.age += dt) > THROWN_LIFE) { this.list.splice(i, 1); continue; }
      if (b.rest) continue;
      b.vy -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const g = this.track.ground(b.x, b.y, b.z, b.s, this.ground);
      b.s = g.s; b.d = g.d;
      if (b.y > g.y + 0.13) continue;
      b.y = g.y + 0.13; b.vy = 0;
      const keep = Math.exp(-7 * dt); // sand does not roll
      b.vx *= keep; b.vz *= keep;
      if (Math.hypot(b.vx, b.vz) < 0.2) b.rest = true;
    }
  }

  // The bag a kart is running over, if any. A thrower is safe from their own bag for a moment.
  under(id, state) {
    for (const b of this.list) {
      if (b.by === id && b.age < 1.2) continue;
      if (Math.abs(b.s - state.s) < 1.3 && Math.abs(b.d - state.d) < 0.85 && state.y - b.y < 0.9) return b;
    }
    return null;
  }
}

export const addBag = (state) => { state.bags = clamp(state.bags + 1, 0, MAX_BAGS); };
