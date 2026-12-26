// Gravity Kart physics: one rigid body per kart, stepped at a fixed 1/120 s. No engine, only gravity.
import { clamp } from '../core/math.js';
import { basis as b, inertia as I, axes, inertiaOf, integrateOrientation, twist, impulse } from './body.js';
import { G, WHEELBASE, REST_HEIGHT, AIR, CDA_UP, CDA_TUCK, CDA_BAG, PUSH_FORCE, PUSH_SPEED, MAX_BAGS, maxSteer } from './constants.js';
import { wheels, overGap } from './wheels.js';
import { barriers, karts } from './contact.js';
import { place, rescue } from './rescue.js';

export { createBot } from './bot.js';
export { MAX_BAGS };

const road = {}, ahead = {}, under = {}, at = {};
const NO_INPUT = { steer: 0, tuck: 0, brake: 0, slide: false, drop: false };

export function createKart(track, slot) {
  const k = {
    x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    s: 0, d: 0, speed: 0, steer: 0, brake: 0, tuck: 0, push: 0, drift: 0, bags: 0, grounded: 4, air: 0, draft: 0, scrape: 0, scrapeSide: 1,
    wheels: [0, 1, 2, 3].map(() => ({ y: 0, spin: 0, slip: 0, load: 0, contact: true, surface: 'asphalt' })),
    finished: false,
    // internal
    h: REST_HEIGHT, tick: 0, pvx: 0, pvy: 0, pvz: 0, safeS: 0, lost: 0, stuck: 0, fallen: 0, flipped: 0, steerRate: 0,
    ghost: 0, wreck: 0, hazard: 0, hitCool: 0, bumpCool: 0, raceTime: 0, airborne: false, dropHeld: false, pushPhase: 0, events: [],
  };
  const g = track.gridSlot(slot);
  place(k, track, g.s, g.d, 0);
  k.safeS = k.s;
  return k;
}

export function stepKart(k, input = NO_INPUT, track, dt, env = {}) {
  const events = k.events;
  events.length = 0;
  k.tick++;
  k.pvx = k.vx; k.pvy = k.vy; k.pvz = k.vz;
  if (env.locked) {
    k.steer += (clamp(input.steer || 0, -1, 1) - k.steer) * Math.min(1, dt * 6);
    return events;
  }
  if (k.finished) input = NO_INPUT;
  k.raceTime += dt;
  for (const t of TIMERS) if (k[t] > 0) k[t] -= dt;

  inertiaOf(k.bags);
  axes(k);
  track.project(k.x, k.y, k.z, k.s, at);
  k.s = at.s; k.d = at.d; k.h = at.h;
  track.frame(k.s, road);

  // controls, smoothed like hands and feet
  const wrecked = k.wreck > 0;
  const want = wrecked ? 0 : clamp(input.steer || 0, -1, 1);
  const quick = Math.abs(want) > Math.abs(k.steer) && want * k.steer >= 0 ? 3.2 : 6.5;
  if (input.keys) {
    // A key is all or nothing: the hands get up to speed and slow down again, so a press starts and ends without a jerk.
    const pace = clamp((want - k.steer) * 25, -quick, quick), haste = 160 * dt;
    k.steerRate += clamp(pace - k.steerRate, -haste, haste);
    k.steer = clamp(k.steer + k.steerRate * dt, -1, 1);
  } else k.steer += clamp(want - k.steer, -quick * dt, quick * dt);
  const runout = k.finished ? 0.75 : 0;
  const brake = Math.max(runout, clamp(input.brake || 0, 0, 1));
  k.brake += clamp(brake - k.brake, -dt * 8, dt * 6);
  const speed = Math.hypot(k.vx, k.vy, k.vz);
  const rolling = speed > PUSH_SPEED;
  k.tuck += clamp((rolling && !wrecked ? clamp(input.tuck || 0, 0, 1) : 0) - k.tuck, -dt * 3, dt * 2.5);

  const F = wheels(k, track, runout ? { brake, slide: false } : input, dt, road);
  k.grounded = F.ground;
  let fx = F.x, fy = F.y - I.m * G, fz = F.z, tx = F.tx, ty = F.ty, tz = F.tz;

  // air, and the hole another kart punches in it
  k.draft = slipstream(k, env.others, speed);
  const cda = (CDA_UP + (CDA_TUCK - CDA_UP) * k.tuck + CDA_BAG * k.bags) * (1 - 0.42 * k.draft);
  const drag = 0.5 * AIR * cda * speed;
  fx -= k.vx * drag; fy -= k.vy * drag; fz -= k.vz * drag;

  // feet: a shove off the line, then a paddle whenever it has nearly stopped
  const starting = k.raceTime < 1.6;
  let push = 0;
  if (starting) push = 220 + 420 * clamp(env.pushGrade ?? 0.5, 0, 1);
  else if (!wrecked && !k.finished && input.tuck > 0.3 && speed < PUSH_SPEED) push = PUSH_FORCE * input.tuck * (1 - (speed / PUSH_SPEED) ** 3);
  if (push && k.grounded >= 2) {
    fx += b.fx * push; fy += b.fy * push; fz += b.fz * push;
    k.pushPhase += dt * 9;
    k.push = 0.55 + 0.45 * Math.sin(k.pushPhase);
  } else k.push = Math.max(0, k.push - dt * 4);

  // angular velocity from the wheels
  twist(k, b, I, tx * dt, ty * dt, tz * dt);
  k.vx += (fx / I.m) * dt; k.vy += (fy / I.m) * dt; k.vz += (fz / I.m) * dt;
  assists(k, track, input, F, speed, dt, wrecked);

  k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt;
  integrateOrientation(k, dt);

  floor(k, track, events);
  barriers(k, track, road, events);
  karts(k, env.others, events);

  // bookkeeping
  k.speed = k.vx * road.tx + k.vy * road.ty + k.vz * road.tz;
  k.drift = clamp((F.slip - 0.06) / 0.3, 0, 1) * clamp(speed / 6, 0, 1);
  if (k.grounded === 0) {
    k.air += dt;
    if (!k.airborne && k.air > 0.22) { k.airborne = true; events.push({ type: 'takeoff' }); }
  } else {
    if (k.airborne) { events.push({ type: 'land', force: F.land }); k.airborne = false; }
    k.air = 0;
  }
  if (!k.finished && k.s >= track.finishS) k.finished = true;
  if (k.s > track.length - 8) { k.vx *= 0.9; k.vy *= 0.9; k.vz *= 0.9; }

  if (input.drop && !k.dropHeld && k.bags > 0 && !wrecked) drop(k, events);
  k.dropHeld = !!input.drop;
  rescue(k, track, road, dt, events);
  return events;
}

const TIMERS = ['ghost', 'wreck', 'hazard', 'hitCool', 'bumpCool'];

// The light help that makes a keyboard kart fun: it holds its heading, rights itself and flies level.
function assists(k, track, input, F, speed, dt, wrecked) {
  const yawRate = k.wx * b.ux + k.wy * b.uy + k.wz * b.uz;
  if (k.grounded >= 2) {
    if (wrecked) return;
    const delta = k.steer * maxSteer(speed);
    const limit = 11 / Math.max(3, speed);
    const slide = input.slide && speed > 3;
    let target = -clamp((F.vLong * Math.tan(delta)) / WHEELBASE, -limit, limit);
    if (slide) target -= k.steer * 1.3;
    let gain = slide ? 2.2 : 3;
    // past a big slide angle, fight the spin rather than the driver
    const sideways = -(k.vx * b.rx + k.vy * b.ry + k.vz * b.rz) / Math.max(4, speed);
    if (Math.abs(sideways) > 0.5 && !slide) gain = 6;
    let dw = (target - yawRate) * Math.min(1, gain * dt);
    // nearly stopped and facing the wrong way: turn round to face down the hill
    if (speed < 3 && !k.finished) {
      const off = b.fx * road.rx + b.fy * road.ry + b.fz * road.rz, facing = b.fx * road.tx + b.fy * road.ty + b.fz * road.tz;
      if (facing < 0.5) dw += ((off > 0 ? 1 : -1) * 1.6 - yawRate) * dt * 3;
    }
    k.wx += b.ux * dw; k.wy += b.uy * dw; k.wz += b.uz * dw;
    return;
  }
  // in the air, or on one wheel: level with the road where it will come down
  track.frame(k.s + clamp(k.speed * 0.3, 0, 12), ahead);
  const ax = b.uy * ahead.uz - b.uz * ahead.uy, ay = b.uz * ahead.ux - b.ux * ahead.uz, az = b.ux * ahead.uy - b.uy * ahead.ux;
  const spin = wrecked ? 0.3 : 1, damp = Math.min(1, 3 * dt * spin);
  k.wx -= (k.wx - b.ux * yawRate) * damp; k.wy -= (k.wy - b.uy * yawRate) * damp; k.wz -= (k.wz - b.uz * yawRate) * damp;
  const pull = 14 * dt * spin;
  k.wx += ax * pull; k.wy += ay * pull; k.wz += az * pull;
  // and nose first along the flight path, with a little say from the steering
  const off = (k.vx * b.rx + k.vy * b.ry + k.vz * b.rz) / Math.max(5, speed);
  const dw = (-off * 2 - k.steer * 0.5 - yawRate) * Math.min(1, 1.5 * dt * spin);
  k.wx += b.ux * dw; k.wy += b.uy * dw; k.wz += b.uz * dw;
}

// The chassis itself: bottoming out, or lying on its side.
function floor(k, track, events) {
  if (overGap(track, k.s)) return;
  track.ground(k.x, k.y, k.z, k.s, under);
  const gap = (k.y - under.y) * under.ny, min = 0.2;
  if (gap >= min || gap < -0.7) return;
  k.y += (min - gap) / under.ny;
  const vn = k.vx * under.nx + k.vy * under.ny + k.vz * under.nz;
  if (vn < 0) {
    impulse(k, b, I, 0, 0, 0, -under.nx * vn * I.m, -under.ny * vn * I.m, -under.nz * vn * I.m);
    k.vx *= 0.995; k.vy *= 0.995; k.vz *= 0.995;
    if (vn < -5 && k.hitCool <= 0) { events.push({ type: 'hit', force: -vn * 0.5, side: k.d > 0 ? 1 : -1 }); k.hitCool = 0.3; }
  }
}

const REACH = 15;
function slipstream(k, others, speed) {
  if (!others || speed < 8) return 0;
  let best = 0;
  for (const o of others) {
    if (o === k || !o) continue;
    const dx = o.x - k.x, dy = o.y - k.y, dz = o.z - k.z;
    const ahead = (dx * k.vx + dy * k.vy + dz * k.vz) / speed;
    if (ahead <= 1 || ahead > REACH) continue;
    const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - ahead * ahead));
    if (off < 1.6) best = Math.max(best, clamp((1 - ahead / REACH) * 1.6, 0, 1) * clamp((1.6 - off) / 0.8, 0, 1));
  }
  return best;
}

function drop(k, events) {
  k.bags--;
  const back = 1.6;
  events.push({ type: 'drop', x: k.x - b.fx * back + b.ux * 0.2, y: k.y - b.fy * back + b.uy * 0.2, z: k.z - b.fz * back + b.uz * 0.2, vx: k.vx - b.fx * 4, vy: k.vy + 1 - b.fy * 4, vz: k.vz - b.fz * 4 });
}

// A sandbag lying on the road, within reach of this kart.
export function bagTouch(k, bag) {
  return k.bags < MAX_BAGS && k.grounded > 0 && Math.abs(k.s - bag.s) < 1.3 && Math.abs(k.d - bag.d) < 1.1;
}

// Ran over a thrown bag: a jolt, a slew and a moment with little grip.
export function hitHazard(k) {
  const side = k.tick & 1 ? 1 : -1;
  k.vy += 1.4;
  k.vx *= 0.85; k.vz *= 0.85;
  k.wy += side * 2.4;
  k.hazard = 0.7;
}
