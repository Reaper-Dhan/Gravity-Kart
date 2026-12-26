// Four ray-cast wheels: spring and damper against the ground, then tyre friction at each contact.
import { SURFACES } from '../core/track.js';
import { clamp, noise2 } from '../core/math.js';
import { basis as b, inertia as I } from './body.js';
import { G, WHEELBASE, TRACK_W, WHEEL_R, WHEEL_Y, WHEEL_POS, SPRING, DAMPER, DAMPER_BUMP, STATIC_SAG, TRAVEL, BUMP_STOP, BRAKE_FORCE, maxSteer } from './constants.js';

const g = {};
export const force = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, ground: 0, nx: 0, ny: 0, nz: 0, vLong: 0, slip: 0, land: 0 };

function add(rx, ry, rz, x, y, z) {
  force.x += x; force.y += y; force.z += z;
  force.tx += ry * z - rz * y; force.ty += rz * x - rx * z; force.tz += rx * y - ry * x;
}

// Is there road (or land) worth asking about under this point? Gaps have only the drop.
export const overGap = (track, s) => track.gap[s <= 0 ? 0 : s >= track.count - 1 ? track.count - 1 : Math.floor(s)] === 1;

export function wheels(k, track, input, dt, road) {
  force.x = force.y = force.z = force.tx = force.ty = force.tz = 0;
  force.ground = 0; force.nx = force.ny = force.nz = 0; force.vLong = 0; force.slip = 0; force.land = 0;
  const v = Math.hypot(k.vx, k.vy, k.vz);
  const wrecked = k.wreck > 0;
  const delta = k.steer * maxSteer(v);
  for (let i = 0; i < 4; i++) {
    const w = k.wheels[i], px = WHEEL_POS[i][0], pz = WHEEL_POS[i][1], front = i < 2;
    // bottom of the wheel at rest: local (px, WHEEL_Y - radius, pz)
    const py = WHEEL_Y - WHEEL_R;
    const ox = -b.rx * px + b.ux * py + b.fx * pz, oy = -b.ry * px + b.uy * py + b.fy * pz, oz = -b.rz * px + b.uz * py + b.fz * pz;
    const x = k.x + ox, y = k.y + oy, z = k.z + oz;
    const s = k.s + ox * road.tx + oy * road.ty + oz * road.tz;
    w.load = 0; w.contact = false;
    let c = -1;
    if (!overGap(track, s)) {
      track.ground(x, y, z, s, g);
      const facing = b.ux * g.nx + b.uy * g.ny + b.uz * g.nz;
      if (facing > 0.35) {
        const rough = SURFACES[g.surface].rough * 0.6 * noise2(x * 1.7, z * 1.7, 5);
        c = ((g.y + rough - y) * g.ny) / facing;
      }
    }
    // compression past half a metre means we are under the road (short of a jump), not on it
    if (c <= -STATIC_SAG || c > 0.5) {
      w.y += (-STATIC_SAG - 0.03 - w.y) * Math.min(1, dt * 18);
      w.slip = 0;
      w.spin += (force.vLong / WHEEL_R) * dt;
      continue;
    }
    const nx = g.nx, ny = g.ny, nz = g.nz;
    const cx = x + b.ux * c, cy = y + b.uy * c, cz = z + b.uz * c;
    const ax = cx - k.x, ay = cy - k.y, az = cz - k.z;
    const vx = k.vx + k.wy * az - k.wz * ay, vy = k.vy + k.wz * ax - k.wx * az, vz = k.vz + k.wx * ay - k.wy * ax;
    const vn = vx * nx + vy * ny + vz * nz;
    let N = SPRING * (STATIC_SAG + c) - vn * (vn < 0 ? DAMPER_BUMP : DAMPER);
    if (c > TRAVEL) N += BUMP_STOP * (c - TRAVEL) - vn * DAMPER_BUMP * 2;
    N = clamp(N, 0, I.m * G * 3);
    w.y = clamp(c, -STATIC_SAG, TRAVEL + 0.02);
    w.load = N; w.contact = true; w.surface = g.surface;
    force.ground++;
    force.nx += nx; force.ny += ny; force.nz += nz;
    if (k.air > 0.2 && -vn > force.land) force.land = -vn;
    add(ax, ay, az, nx * N, ny * N, nz * N);

    // wheel heading on the ground plane
    let fx = b.fx, fy = b.fy, fz = b.fz;
    if (front && delta !== 0) {
      // Ackermann: the inner wheel turns a little more
      const inner = (px > 0) === (delta < 0);
      const a = delta * (1 + (inner ? 0.5 : -0.5) * (TRACK_W / WHEELBASE) * Math.abs(delta));
      const cs = Math.cos(a), sn = Math.sin(a);
      fx = b.fx * cs + b.rx * sn; fy = b.fy * cs + b.ry * sn; fz = b.fz * cs + b.rz * sn;
    }
    const d = fx * nx + fy * ny + fz * nz;
    fx -= nx * d; fy -= ny * d; fz -= nz * d;
    const l = 1 / (Math.hypot(fx, fy, fz) || 1);
    fx *= l; fy *= l; fz *= l;
    const rx = fy * nz - fz * ny, ry = fz * nx - fx * nz, rz = fx * ny - fy * nx;
    const vl = vx * fx + vy * fy + vz * fz, vs = vx * rx + vy * ry + vz * rz;

    const surf = SURFACES[g.surface];
    const mu = surf.grip * clamp(1.17 - N * 0.00022, 0.84, 1.14) * (front ? 1 : 1.05);
    const cap = (I.m / 4) / dt; // never more than would stop the slide this step
    const alpha = Math.atan2(vs, Math.abs(vl) + 0.6);
    let side = -Math.sin(1.4 * Math.atan(14 * alpha)) * mu * N;
    let along = -surf.roll * N * clamp(vl * 3, -1, 1);
    let brake = input.brake > 0 ? k.brake * BRAKE_FORCE * (front ? 0.3 : 0.2) : 0;
    const locked = !front && input.slide && !wrecked;
    if (locked) { brake = Math.max(brake, mu * N * 0.6); side *= 0.62; }
    if (k.hazard > 0) side *= 0.6;
    along -= clamp(vl * cap, -brake, brake);
    if (Math.abs(side) > Math.abs(vs) * cap) side = -vs * cap;
    // friction circle: braking and cornering share one budget
    const total = Math.hypot(along, side), limit = mu * N;
    if (total > limit) { along *= limit / total; side *= limit / total; }
    // forces act at axle height for roll (less tipping), at the road for pitch
    add(ax, ay, az, fx * along, fy * along, fz * along);
    const lift = 0.12;
    add(ax + nx * lift, ay + ny * lift, az + nz * lift, rx * side, ry * side, rz * side);

    w.spin += locked ? 0 : (vl / WHEEL_R) * dt;
    w.slip = Math.abs(vs) + (locked ? Math.abs(vl) : total > limit ? Math.abs(vl) * 0.15 : 0);
    force.vLong += vl / 4;
    force.slip += Math.abs(alpha) / 4;
  }
  if (force.ground) { const l = 1 / (Math.hypot(force.nx, force.ny, force.nz) || 1); force.nx *= l; force.ny *= l; force.nz *= l; }
  return force;
}
