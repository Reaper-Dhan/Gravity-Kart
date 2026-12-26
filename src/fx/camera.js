// Race cameras. The kart's position is followed exactly (no positional lag, so no judder at any frame rate);
// only the arm's angle, length and height are sprung, which is what reads as weight.
import * as THREE from 'three';
import { SURFACES, EDGES, EDGE_OFFSET } from '../core/track.js';
import { clamp, damp, smooth, lerp, noise2, rng } from '../core/math.js';

const MODES = ['helmet', 'hood', 'chase', 'close', 'tv'];
const ARM = { chase: { dist: 4.1, height: 1.25, look: 0.45 }, close: { dist: 2.7, height: 0.85, look: 0.4 } };
const ON_BOARD = { hood: { y: 0.46, z: 0.32, turn: 0.35 }, helmet: { y: 0.62, z: -0.54, turn: 0.55, down: 2 } };
const ROOFED = /tunnel|gallery|tube|arcade/;
const ROOF = 4.3, CLEAR = 0.35;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createCamera(camera, track, { reducedMotion = false, fov = 62 } = {}) {
  const road = {}, at = {}, ahead = {};
  const pos = new THREE.Vector3(), target = new THREE.Vector3(), chasePos = new THREE.Vector3(), chaseTarget = new THREE.Vector3();
  const F = new THREE.Vector3(), U = new THREE.Vector3(), quat = new THREE.Quaternion(), fwd = new THREE.Vector3(), up = new THREE.Vector3();
  const stations = buildStations(track);
  const focus = { x: 0, y: 0, z: 0, s: 0 }; // what the world should build detail and shadows around
  let mode = 'chase';
  let fresh = true, yaw = 0, yawRate = 0, turn = 0, turnRate = 0, slope = 0, dist = 4, accel = 0, speedWas = 0, lift = 0;
  const head = { yaw: 0, yawRate: 0, pitch: 0, pitchRate: 0, above: 0 }; // the driver's, steadier than the kart
  let punch = 0, punchRate = 0, trauma = 0, time = 0, roll = 0, fovNow = fov, orbit = -1, station = null;

  function buildStations(t) {
    const roll = rng(`${t.id}-tv`), list = [], f = {};
    for (let s = t.startS + 25, i = 0; s < t.length; s += 60 + roll() * 40, i++) {
      t.frame(s, f);
      const side = i % 2 ? 1 : -1;
      // cliff faces and house fronts lean out over their line: stand on the other side, or well inside
      const tall = (sd) => (EDGES[sd > 0 ? f.right : f.left].height > 2 ? 1 : 0);
      const at = tall(side) && !tall(-side) ? -side : side;
      const edge = EDGES[at > 0 ? f.right : f.left];
      const d = at * (f.half + (tall(at) ? -0.7 : edge.solid ? EDGE_OFFSET - 0.4 : 1.8));
      const h = ROOFED.test(f.feature ?? '') ? 1.7 + roll() : 1.7 + roll() * roll() * 2.8; // above bales and fences
      list.push({ s, x: f.x + f.rx * d, y: f.y + f.ry * d + h, z: f.z + f.rz * d });
    }
    return list;
  }

  // keeps a point above the ground, inside the barriers and under any roof, near s
  function contain(p, s) {
    track.project(p.x, p.y, p.z, s, at);
    track.frame(at.s, road);
    const edge = EDGES[at.d > 0 ? road.right : road.left];
    const limit = road.half + EDGE_OFFSET - 0.3;
    if (edge.solid && Math.abs(at.d) > limit) {
      const over = at.d - Math.sign(at.d) * limit;
      p.x -= road.rx * over; p.y -= road.ry * over; p.z -= road.rz * over;
      at.d -= over;
    }
    const onRoad = !road.gap && Math.abs(at.d) <= road.half + (edge.solid ? EDGE_OFFSET : 2.5);
    const floor = onRoad ? road.y - (road.ux * (p.x - road.x) + road.uz * (p.z - road.z)) / road.uy : road.gap ? -Infinity : track.terrainHeight(p.x, p.z);
    if (ROOFED.test(road.feature ?? '') && p.y > floor + ROOF) p.y = floor + ROOF;
    return floor;
  }

  function solid(p, anchor, s, dt) {
    let need = Math.max(0, contain(p, s) + CLEAR - p.y);
    // the ground must not come between the lens and the kart (crests, the lip of a drop)
    for (const k of [0.35, 0.7]) {
      const x = lerp(anchor.x, p.x, k), y = lerp(anchor.y, p.y, k), z = lerp(anchor.z, p.z, k);
      track.project(x, y, z, s, at);
      track.frame(at.s, road);
      if (road.gap || Math.abs(at.d) > road.half + 1) continue;
      const floor = road.y - (road.ux * (x - road.x) + road.uz * (z - road.z)) / road.uy;
      need = Math.max(need, (floor + 0.15 - y) / k);
    }
    lift = need > lift ? need : damp(lift, need, 3, dt);
    p.y += lift;
  }

  function kartAxes(s) {
    quat.set(s.qx, s.qy, s.qz, s.qw);
    F.set(0, 0, 1).applyQuaternion(quat);
    U.set(0, 1, 0).applyQuaternion(quat);
  }

  // where the arm wants to point: the way the kart is travelling, or facing when slow
  function heading(s) {
    const hv = Math.hypot(s.vx, s.vz);
    let a = Math.atan2(F.x, F.z);
    if (hv > 3) {
      const forward = s.vx * F.x + s.vz * F.z > 0;
      const weight = forward ? smooth(3, 9, hv) * 0.65 : smooth(3, 6, hv);
      a += wrapAngle(Math.atan2(s.vx, s.vz) - a) * weight;
    }
    return a;
  }

  function follow(s, dt, speed) {
    const want = heading(s);
    if (fresh) { yaw = want; yawRate = 0; turn = 0; accel = 0; speedWas = speed; lift = 0; punch = punchRate = 0; }
    const step = Math.min(dt, 1 / 30);
    const stiff = reducedMotion ? 90 : mode === 'close' ? 55 : 34;
    yawRate += (wrapAngle(want - yaw) * stiff - yawRate * 2 * Math.sqrt(stiff)) * step;
    yaw = wrapAngle(yaw + yawRate * step);
    if (dt > 0) accel = damp(accel, clamp((speed - speedWas) / dt, -14, 14), 3, dt);
    speedWas = speed;
    punchRate += (-punch * 130 - punchRate * 15) * step;
    punch += punchRate * step;

    // look into the corner the road is about to make
    track.frame(s.s + 7 + speed * 0.55, ahead);
    const off = wrapAngle(Math.atan2(ahead.x - s.x, ahead.z - s.z) - yaw);
    const into = Math.abs(off) < 1.7 ? clamp(off, -0.6, 0.6) * 0.55 : 0;
    if (fresh) { turn = into; turnRate = 0; }
    turnRate += ((into - turn) * 30 - turnRate * 11) * step; // eases in and out
    turn += turnRate * step;
    track.frame(s.s + 2, road);
    const downhill = Math.atan(road.grade);
    slope = fresh ? downhill : damp(slope, downhill, 4, dt);
  }

  function chase(s, dt, speed, arm, out, look) {
    const length = arm.dist + (reducedMotion ? 0 : smooth(6, 32, speed) * 0.35 + clamp(accel * 0.05, -0.45, 0.45));
    dist = fresh ? length : damp(dist, length, 6, dt);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    out.set(s.x - sin * dist, s.y + arm.height + Math.tan(slope) * dist * 0.65 + punch * 0.6, s.z - cos * dist);
    const a = yaw + turn, reach = 6;
    look.set(s.x + Math.sin(a) * reach, s.y + arm.look - Math.tan(slope) * reach * 0.65 + punch * 0.3, s.z + Math.cos(a) * reach);
    solid(out, s, s.s, dt);
  }

  function onBoard(s, dt, view) {
    // The neck evens out what the kart does: turning and nodding are sprung, and small hops stay in the seat.
    const faces = Math.atan2(F.x, F.z), nods = Math.asin(clamp(F.y, -1, 1));
    track.frame(s.s, at);
    const above = s.y - at.y;
    if (fresh) { Object.assign(head, { yaw: faces, yawRate: 0, pitch: nods, pitchRate: 0, above }); up.copy(U); }
    const step = Math.min(dt, 1 / 30);
    if (step > 0) {
      head.yawRate += (wrapAngle(faces - head.yaw) * 110 - head.yawRate * 21) * step;
      head.yaw = wrapAngle(head.yaw + head.yawRate * step);
      head.pitchRate += ((nods - head.pitch) * 50 - head.pitchRate * 14) * step;
      head.pitch += head.pitchRate * step;
    }
    head.above = clamp(damp(head.above, above, 9, dt), above - 0.03, above + 0.03);
    up.lerp(U, 1 - Math.exp(-7 * dt)).normalize();
    const flat = Math.cos(head.pitch);
    fwd.set(Math.sin(head.yaw) * flat, Math.sin(head.pitch), Math.cos(head.yaw) * flat);
    pos.set(s.x, s.y + head.above - above + punch * 0.25, s.z).addScaledVector(up, view.y).addScaledVector(fwd, view.z);
    const a = turn * view.turn, c = Math.cos(a), k = Math.sin(a);
    target.set(fwd.x * c + fwd.z * k, fwd.y - (view.down ?? 0.56) / 8, fwd.z * c - fwd.x * k).multiplyScalar(8).add(pos);
  }

  function trackside(s, dt) {
    let next = stations[stations.length - 1];
    for (const c of stations) if (c.s > s.s - 16) { next = c; break; }
    const cut = next !== station || fresh;
    station = next;
    pos.set(next.x, next.y, next.z);
    if (cut) target.set(s.x, s.y, s.z);
    else { const k = 1 - Math.exp(-11 * dt); target.x += (s.x - target.x) * k; target.y += (s.y + 0.2 - target.y) * k; target.z += (s.z - target.z) * k; }
    return clamp((2 * Math.atan(2.6 / Math.max(1, pos.distanceTo(target))) * 180) / Math.PI, 16, 58);
  }

  // a shot along the road: s metres, d sideways, h above the surface, aimed at another such point
  function shot(out, look, s, d, h, lookS, lookD, lookH) {
    track.frame(s, road);
    out.set(road.x + road.rx * d, road.y + road.ry * d + h, road.z + road.rz * d);
    contain(out, s);
    track.frame(lookS, road);
    look.set(road.x + road.rx * lookD, road.y + lookH, road.z + road.rz * lookD);
    focus.x = look.x; focus.y = look.y; focus.z = look.z; focus.s = lookS;
  }

  function flyBy(t) {
    const L = track.length, start = track.startS;
    if (t < 0.28) { const k = t / 0.28, s = L * 0.74 + k * 55; shot(pos, target, s, 3 - k * 4, 17 - k * 5, s + 45, 0, 0); return 52; }
    if (t < 0.52) { const k = (t - 0.28) / 0.24, s = L * 0.4 + k * 45; shot(pos, target, s, -3 + k * 5, 4.5 - k * 2, s + 25, 0, 0.5); return 56; }
    const k = smooth(0.52, 0.86, t);
    shot(pos, target, start + 13 - k * 12, lerp(3.6, -3.2, k), lerp(0.8, 1.7, k), start - 10, 0, 0.3); // ahead of the front row, never over a kart
    return 50;
  }

  function apply(dt, s, speed, wantFov, lively) {
    camera.position.copy(pos);
    let buzz = 0, rock = 0;
    if (lively && !reducedMotion) {
      let rough = 0;
      for (const w of s.wheels) if (w.contact) rough += (SURFACES[w.surface] ?? SURFACES.asphalt).rough / 4;
      buzz = (rough * smooth(2, 27, speed) * 1.1 + smooth(22, 36, speed) * 0.004) * (ON_BOARD[mode] ? 0 : 1); // through the driver's eyes it would only blur the road
      rock = trauma * trauma;
      const n = (f, i) => noise2(time * f, i * 7.3, 3);
      camera.position.x += n(19, 1) * buzz + n(13, 4) * rock * 0.12;
      camera.position.y += n(23, 2) * buzz + n(15, 5) * rock * 0.12;
      camera.position.z += n(17, 3) * buzz * 0.5;
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    if (lively && !reducedMotion) {
      camera.rotateX(noise2(time * 21, 40, 5) * buzz * 0.12 + noise2(time * 14, 41, 5) * rock * 0.035);
      camera.rotateZ(roll + noise2(time * 16, 42, 5) * rock * 0.05);
    }
    fovNow = fresh ? wantFov : damp(fovNow, wantFov, 4, dt);
    const near = mode === 'hood' || mode === 'helmet' ? 0.08 : 0.15;
    if (Math.abs(camera.fov - fovNow) > 0.02 || camera.near !== near) { camera.fov = fovNow; camera.near = near; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }

  const NO_OPTIONS = {};
  function update(dt, s, { lookBack = false, intro = 1, finished = false } = NO_OPTIONS) {
    time += dt;
    focus.x = s.x; focus.y = s.y; focus.z = s.z; focus.s = s.s;
    trauma = Math.max(0, trauma - dt * 1.8);
    kartAxes(s);
    const speed = Math.hypot(s.vx, s.vy, s.vz);
    follow(s, dt, speed);
    const boost = reducedMotion ? smooth(6, 32, speed) * 4 : smooth(5, 33, speed) * 18;
    let wantFov = fov + boost, lively = true;
    const view = ON_BOARD[mode];
    roll = damp(roll, -road.bank * 0.45 - clamp(yawRate * speed * 0.0016, -0.035, 0.035), 5, dt);

    if (intro < 1) {
      wantFov = flyBy(Math.min(intro, 0.86));
      lively = false;
      if (intro > 0.86) { // settle in behind the player's kart
        const k = smooth(0.86, 1, intro);
        chase(s, dt, speed, ARM.chase, chasePos, chaseTarget);
        pos.lerp(chasePos, k); target.lerp(chaseTarget, k);
        wantFov = lerp(wantFov, fov, k);
      }
      apply(dt, s, speed, wantFov, lively);
      fovNow = wantFov; fresh = true; // the next frame starts from the kart, not from the fly-by
      return;
    }
    if (finished) {
      if (orbit < 0) orbit = 0;
      orbit += dt;
      const a = yaw + Math.PI + orbit * 0.4 - 2.6;
      pos.set(s.x + Math.sin(a) * 4.8, s.y + 1.8, s.z + Math.cos(a) * 4.8);
      solid(pos, s, s.s, dt);
      target.set(s.x, s.y + 0.25, s.z);
      wantFov = fov - 14;
      lively = false;
    } else if (lookBack) {
      orbit = -1;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      pos.set(s.x + sin * 3.4, s.y + 1.15, s.z + cos * 3.4);
      solid(pos, s, s.s, dt);
      target.set(s.x - sin * 6, s.y + 0.2, s.z - cos * 6);
    } else if (mode === 'tv') {
      orbit = -1;
      wantFov = trackside(s, dt);
      lively = false;
      if (camera.fov - wantFov > 8 || wantFov - camera.fov > 8) fovNow = wantFov;
    } else if (view) {
      orbit = -1;
      onBoard(s, dt, view);
      wantFov += mode === 'helmet' ? 6 : 2;
    } else {
      orbit = -1;
      chase(s, dt, speed, ARM[mode], pos, target);
    }
    apply(dt, s, speed, wantFov, lively);
    fresh = false;
  }

  return {
    focus,
    get mode() { return mode; },
    set mode(next) { if (next !== mode && MODES.includes(next)) { mode = next; fresh = true; } },
    next() { this.mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]; return mode; },
    update,
    snap(s) { fresh = true; trauma = 0; orbit = -1; update(0, s); },
    // forces are impact speeds in m/s
    event(e) {
      if (e.type === 'land') { punchRate -= clamp(e.force, 0, 7) * 0.22; trauma = Math.max(trauma, smooth(2.5, 7, e.force) * 0.6); }
      else if (e.type === 'hit') trauma = Math.max(trauma, smooth(0.8, 10, e.force));
      else if (e.type === 'bump') trauma = Math.max(trauma, smooth(0.5, 5, e.force) * 0.55);
      else if (e.type === 'wreck') trauma = 1;
      else if (e.type === 'bag') trauma = Math.max(trauma, 0.45);
    },
  };
}
