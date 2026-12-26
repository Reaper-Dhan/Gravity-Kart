// Barriers at the road's edge and other karts. Each kart only ever moves itself.
import { EDGES, EDGE_OFFSET } from '../core/track.js';
import { clamp } from '../core/math.js';
import { basis as b, inertia as I, invMassAt, impulse, twist } from './body.js';
import { HALF_L, HALF_W, massOf } from './constants.js';

const CORNERS = [[HALF_W, HALF_L], [-HALF_W, HALF_L], [HALF_W, -HALF_L], [-HALF_W, -HALF_L], [HALF_W, 0], [-HALF_W, 0]];
export const WRECK_SPEED = 10.5;
const f = {};

export function barriers(k, track, road, events) {
  k.scrape = 0;
  let deepest = 0, hard = 0, hardSide = 1;
  for (let i = 0; i < CORNERS.length; i++) {
    const px = CORNERS[i][0], pz = CORNERS[i][1];
    const ox = -b.rx * px + b.fx * pz, oy = -b.ry * px + b.fy * pz, oz = -b.rz * px + b.fz * pz;
    const s = k.s + ox * road.tx + oy * road.ty + oz * road.tz;
    const d = k.d + ox * road.rx + oy * road.ry + oz * road.rz;
    track.frame(s, f);
    const side = d > 0 ? 1 : -1, edge = EDGES[d > 0 ? f.right : f.left];
    if (!edge.solid || f.gap) continue;
    const pen = Math.abs(d) - (f.half + EDGE_OFFSET);
    // far outside, or well above it, means the kart has gone over: rescue deals with that
    if (pen <= 0 || pen > 3 || k.h > edge.height + 0.5) continue;
    const nx = -side * road.rx, ny = -side * road.ry, nz = -side * road.rz;
    if (pen > deepest) { const more = pen - deepest; k.x += nx * more; k.y += ny * more; k.z += nz * more; k.d += -side * more; deepest = pen; }
    const vx = k.vx + k.wy * oz - k.wz * oy, vy = k.vy + k.wz * ox - k.wx * oz, vz = k.vz + k.wx * oy - k.wy * ox;
    const vn = vx * nx + vy * ny + vz * nz;
    k.scrapeSide = side;
    const tv = k.vx * road.tx + k.vy * road.ty + k.vz * road.tz;
    k.scrape = Math.max(k.scrape, clamp(Math.abs(tv) / 14, 0.1, 1));
    if (vn >= 0) continue;
    const j = (-vn * (1 + edge.bounce)) / invMassAt(b, I, ox, oy, oz, nx, ny, nz);
    impulse(k, b, I, ox, oy, oz, nx * j, ny * j, nz * j, 0.35);
    // sliding friction along the barrier
    const jt = clamp(-tv * I.m, -j * edge.scrape * 0.5, j * edge.scrape * 0.5);
    impulse(k, b, I, 0, 0, 0, road.tx * jt, road.ty * jt, road.tz * jt);
    if (-vn > hard) { hard = -vn; hardSide = side; }
  }
  if (deepest > 0) {
    // swing the nose round to run along the barrier instead of digging in
    const facing = b.fx * road.tx + b.fy * road.ty + b.fz * road.tz >= 0 ? 1 : -1;
    const off = (b.fx * road.rx + b.fy * road.ry + b.fz * road.rz) * facing;
    const yaw = off * 0.06 * I.y;
    twist(k, b, I, b.ux * yaw, b.uy * yaw, b.uz * yaw);
  }
  if (hard > 1.2 && k.hitCool <= 0) {
    events.push({ type: 'hit', force: hard, side: hardSide });
    k.hitCool = 0.25;
    if (hard > WRECK_SPEED) wreck(k, events, hardSide);
  }
}

export function wreck(k, events, side) {
  if (k.wreck > 0) return;
  k.wreck = 1.3;
  twist(k, b, I, b.ux * side * I.y * 3, b.uy * side * I.y * 3, b.uz * side * I.y * 3);
  events.push({ type: 'wreck' });
}

// Two spheres per kart, front and back: cheap, and side-by-side karts lean on each other properly.
const BALL = 0.65, NOSE = 0.55;
export function karts(k, others, events) {
  if (!others || k.ghost > 0) return;
  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    if (o === k || !o || o.ghost > 0) continue;
    const dx = k.x - o.x, dy = k.y - o.y, dz = k.z - o.z;
    if (dx * dx + dy * dy + dz * dz > 9 || (dx === 0 && dz === 0)) continue;
    const ofx = 2 * (o.qx * o.qz + o.qw * o.qy), ofy = 2 * (o.qy * o.qz - o.qw * o.qx), ofz = 1 - 2 * (o.qx * o.qx + o.qy * o.qy);
    let best = 0, nx = 0, ny = 0, nz = 0, rx = 0, ry = 0, rz = 0, qx = 0, qy = 0, qz = 0;
    for (let a = -NOSE; a <= NOSE; a += NOSE * 2) for (let c = -NOSE; c <= NOSE; c += NOSE * 2) {
      const ex = dx + b.fx * a - ofx * c, ey = dy + b.fy * a - ofy * c, ez = dz + b.fz * a - ofz * c;
      const dist = Math.hypot(ex, ey, ez), over = BALL * 2 - dist;
      if (over <= best || dist < 1e-4) continue;
      best = over; nx = ex / dist; ny = ey / dist; nz = ez / dist;
      rx = b.fx * a - nx * BALL; ry = b.fy * a - ny * BALL; rz = b.fz * a - nz * BALL;
      qx = ofx * c + nx * BALL; qy = ofy * c + ny * BALL; qz = ofz * c + nz * BALL;
    }
    if (!best) continue;
    const mo = massOf(o.bags), share = mo / (mo + I.m);
    k.x += nx * best * share; k.y += ny * best * share * 0.3; k.z += nz * best * share;
    // a kart already stepped this tick is read as it was before its step, so both get the same blow
    const stepped = o.tick >= k.tick;
    const ovx = (stepped ? o.pvx : o.vx) + (o.wy * qz - o.wz * qy);
    const ovy = (stepped ? o.pvy : o.vy) + (o.wz * qx - o.wx * qz);
    const ovz = (stepped ? o.pvz : o.vz) + (o.wx * qy - o.wy * qx);
    const vx = k.vx + k.wy * rz - k.wz * ry - ovx, vy = k.vy + k.wz * rx - k.wx * rz - ovy, vz = k.vz + k.wx * ry - k.wy * rx - ovz;
    const vn = vx * nx + vy * ny + vz * nz;
    if (vn >= 0) continue;
    const j = (-vn * 1.3) / (invMassAt(b, I, rx, ry, rz, nx, ny, nz) + 1 / mo);
    impulse(k, b, I, rx, ry, rz, nx * j, ny * j * 0.3, nz * j, 0.3);
    if (-vn > 0.8 && k.bumpCool <= 0) {
      k.bumpCool = 0.25;
      events.push({ type: 'bump', force: -vn * (mo / I.m), other: i });
    }
  }
}
