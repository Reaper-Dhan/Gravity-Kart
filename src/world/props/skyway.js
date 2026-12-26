// A deck on stilts: lattice legs, pipe railings, rows of old tyres, yellow boards round the bends, chequered pennants.
import * as THREE from 'three';
import { EDGE_OFFSET } from '../../core/track.js';
import { V } from './kit.js';
import { scatter } from './scatter.js';
import { flags } from './crowd.js';

const RAIL = EDGE_OFFSET + 0.32; // the posts, metres outside the road's edge
const LEG = EDGE_OFFSET + 0.4;
const UNDER = 0.8; // depth of the deck's own beams
const HEADROOM = 3.4; // kept clear of bracing above a lower level of the deck

const steelOf = (kit) => kit.plain('zinc', { color: 0x9aa0a3, metalness: 0.55, roughness: 0.52 });

// Two legs every few metres, braced to each other and to the next pair. Nothing may cross a level of the road below.
export function stilts(kit, { every = 5 } = {}) {
  const { track, build } = kit, steel = steelOf(kit);
  // the levels of road under a point: [y, metres from their edge]
  const below = (p, top, within) => kit.legs(p.x, p.z, within + 4).filter((l) => l.y < top - 2 && l.out < within);
  const blocked = (y, levels) => levels.some((l) => y > l.y - UNDER - 0.2 && y < l.y + HEADROOM);
  const unseen = { shadow: false }; // their shadows fall on leaves
  let before = null;
  for (let s = 1; s < track.length; s += every) {
    const half = track.frame(s).half, feet = [];
    for (const side of [-1, 1]) {
      const top = kit.at(s, side * (half + LEG - 0.15), -0.45);
      // beside the deck; further out, or under its middle, where a lower level is in the way
      const out = [0, 1.1, 2.2, 3.3, -half - LEG].find((o) => !below(kit.at(s, side * (half + LEG - 0.15 + o)), top.y, 0.95).length);
      if (out === undefined) { feet.push(null); continue; }
      const head = kit.at(s, side * (half + LEG - 0.15 + out), -0.45), foot = V(head.x, kit.ground(head.x, head.z) - 0.4, head.z);
      if (out) build.tube(steel, top, head, 0.075, 0.075, 4, undefined, unseen);
      if (head.y - foot.y > 0.6) build.tube(steel, foot, head, 0.085, 0.085, 6, undefined, unseen);
      build.box(steel, kit.matrix(V(foot.x, foot.y + 0.4, foot.z), kit.yawAt(s)), 0, 0.05, 0, 0.5, 0.18, 0.5, [0.8, 0.78, 0.74], { cull: 200, shadow: false });
      feet.push({ head, foot, straight: !out });
    }
    build.tube(steel, kit.at(s, -half - LEG, -0.55), kit.at(s, half + LEG, -0.55), 0.09, 0.09, 4, undefined, unseen);
    const [l, r] = feet;
    const brace = (a, b, step, levels) => {
      if (!a || !b) return;
      const low = Math.max(a.foot.y, b.foot.y) + 1.2, top = Math.min(a.head.y, b.head.y) - 0.4;
      const p = (leg, y) => V(leg.head.x, y, leg.head.z);
      let flip = false;
      for (let y = top; y > low; y -= step) {
        const next = Math.max(low, y - step);
        flip = !flip;
        if (!blocked(y, levels)) build.tube(steel, p(a, y), p(b, y), 0.045, 0.045, 4, undefined, { cull: 400, shadow: false });
        if (y - next > 0.8 && ![0, 0.25, 0.5, 0.75, 1].some((t) => blocked(y + (next - y) * t, levels))) build.tube(steel, p(flip ? a : b, y), p(flip ? b : a, next), 0.032, 0.032, 3, undefined, { cull: 400, shadow: false });
      }
    };
    const mid = kit.at(s), under = below(mid, mid.y, half + 2.5);
    if (l?.straight && r?.straight) brace(l, r, 3.2, under);
    if (before && l?.straight && before[0]?.straight) brace(l, before[0], 4.8, below(l.head, mid.y, 1.6));
    if (before && r?.straight && before[1]?.straight) brace(r, before[1], 4.8, below(r.head, mid.y, 1.6));
    before = feet;
  }
}

export function railings(kit, { skip = () => false } = {}) {
  const { track, build } = kit, steel = steelOf(kit), pale = [1.25, 1.25, 1.22];
  const round = kit.quality === 'high' || kit.quality === 'ultra' ? 5 : 3; // a pipe of 4 cm is a few pixels wide
  const thin = { shadow: round > 3 };
  for (const s of [0, track.length]) for (const h of [0.42, 0.82, 1.2]) { // across both ends
    const w = track.frame(s).half + RAIL;
    build.tube(steel, kit.at(s, -w, h), kit.at(s, w, h), 0.026, 0.026, 5, pale);
  }
  for (const side of [-1, 1]) {
    const point = (s, h) => kit.at(s, side * (track.frame(s).half + RAIL), h);
    for (let s = 0; s < track.length; s += 2) {
      if (skip(s, side)) continue;
      build.tube(steel, point(s, -0.5), point(s, 1.24), 0.042, 0.042, round > 3 ? 4 : 3, pale, thin);
      const e = Math.min(track.length, s + 2);
      for (const [h, r] of [[0.42, 0.02], [0.82, 0.02], [1.2, 0.026]]) build.tube(steel, point(s, h), point(e, h), r, r, round, pale, thin);
    }
  }
}

function tyre(sides, profile) {
  const g = new THREE.LatheGeometry(profile.map(([r, w]) => new THREE.Vector2(r, w)), sides);
  g.rotateX(Math.PI / 2); // the axle along Z
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i)); // dusty flanks, dark hollow
    col.fill(r < 0.2 ? 0.45 : r > 0.29 ? 1.15 : 0.9, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Tyres standing side by side against the railing, their faces to the road
export function tyreRows(kit, { gap = 0.65 } = {}) {
  const { track, rand } = kit;
  const wall = [[0.19, -0.05], [0.185, -0.085], [0.215, -0.1], [0.27, -0.105], [0.3, -0.085], [0.312, -0.05], [0.315, 0], [0.312, 0.05], [0.3, 0.085], [0.27, 0.105], [0.215, 0.1], [0.185, 0.085], [0.19, 0.05]];
  // tread: a picture wrapped round and across
  const tread = kit.canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#777';
    for (const y of [0.4, 0.5, 0.6]) g.fillRect(0, y * h - 1.5, w, 3);
    for (let x = 0; x < w; x += 8) { g.save(); g.translate(x, h / 2); g.transform(1, 0, 0.35, 1, 0, 0); g.fillRect(0, -h * 0.17, 2.5, h * 0.14); g.fillRect(4, h * 0.03, 2.5, h * 0.14); g.restore(); }
    g.fillStyle = '#bbb'; for (const y of [0.13, 0.2, 0.8, 0.87]) g.fillRect(0, y * h, w, 1.5);
  });
  tread.wrapS = THREE.RepeatWrapping; tread.repeat.set(3, 1);
  const rubber = kit.plain('tyre', { map: tread, roughness: 0.82, side: THREE.DoubleSide });
  const ring = kit.canvasTexture(128, 128, (g) => {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 63, 0, 7); g.arc(64, 64, 38, 0, 7, true); g.fill();
    g.strokeStyle = '#999'; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 50, 0, 7); g.stroke();
  });
  const disc = kit.plain('tyre-far', { map: ring, roughness: 0.85, alphaTest: 0.45, side: THREE.DoubleSide });
  const flat = new THREE.PlaneGeometry(0.64, 0.64);
  flat.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
  const items = [];
  for (const side of [-1, 1]) for (let s = 0.4; s < track.length; s += gap) {
    const k = 0.93 + rand() * 0.13, p = kit.at(s, side * (track.frame(s).half + EDGE_OFFSET + 0.13 + rand() * 0.03), 0.312 * k);
    const dust = rand() * rand(), c = 0.022 + dust * 0.085;
    items.push({ x: p.x, y: p.y, z: p.z, yaw: kit.yawAt(s, side) + (rand() - 0.5) * 0.16, tilt: -0.1 - rand() * 0.08, scale: k, color: [c * (1 + dust * 0.35), c * (1 + dust * 0.1), c] });
  }
  const near = kit.quality === 'high' || kit.quality === 'ultra' ? 45 : 14;
  scatter(kit, [
    { far: near, castShadow: true, parts: [{ geometry: tyre(near > 20 ? 22 : 18, wall), material: rubber }] },
    { far: Math.max(near * 3, 60), parts: [{ geometry: tyre(10, wall.filter((_, i) => i % 3 === 0)), material: rubber }] },
    { far: 300, parts: [{ geometry: flat, material: disc }] },
  ], items);
}

// Yellow boards along the outside of every bend
export function bendBoards(kit) {
  const { track, build } = kit, LEN = 7;
  const face = (side) => {
    const map = kit.canvasTexture(1024, 96, (g, w, h) => {
      g.fillStyle = '#f0a008'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#15130e';
      g.font = '800 58px "Arial Narrow", Arial, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
      g.fillText('SLOW DOWN', w * 0.27, h / 2 + 3, 330);
      const dir = side < 0 ? 1 : -1;
      g.strokeStyle = '#15130e'; g.lineWidth = 13;
      for (let k = 0; k < 6; k++) { const x = w * 0.52 + k * 78; g.beginPath(); g.moveTo(x - 14 * dir + 14, 20); g.lineTo(x + 14 * dir + 14, h / 2); g.lineTo(x - 14 * dir + 14, h - 20); g.stroke(); }
      g.fillStyle = 'rgba(70,50,20,0.10)'; for (let i = 0; i < 60; i++) g.fillRect((i * 173) % w, 0, 1 + (i % 4), h); // rain streaks
    });
    return kit.plain(`bend${side}`, { map, roughness: 0.55 });
  };
  const back = kit.plain('board-back', { color: 0xc98208, roughness: 0.7 });
  for (const q of track.sections) {
    if (Math.abs(q.turn) < 80) continue;
    const side = q.turn > 0 ? -1 : 1, mat = face(side); // the outside
    const point = (s, h, more = 0) => kit.at(s, side * (track.frame(s).half + RAIL - 0.06 + more), h);
    for (let s = q.s0 - 4, k = 0; s < q.s1 + 2; s += 1, k++) {
      const a = point(s, 0.74), b = point(s + 1, 0.74), c = point(s + 1, 1.3), d = point(s, 1.3), u = (k % LEN) / LEN, v = u + 1 / LEN;
      if (side < 0) build.quad(mat, a, b, c, d, undefined, { uv: [u, 0, v, 0, v, 1, u, 1], cull: 900, shadow: false });
      else build.quad(mat, b, a, d, c, undefined, { uv: [1 - v, 0, 1 - u, 0, 1 - u, 1, 1 - v, 1], cull: 900, shadow: false });
      const [w, x, y, z] = [point(s, 0.74, 0.02), point(s + 1, 0.74, 0.02), point(s + 1, 1.3, 0.02), point(s, 1.3, 0.02)];
      if (side < 0) build.quad(back, x, w, z, y); else build.quad(back, w, x, y, z);
    }
  }
}

export function pennants(kit, { every = 9 } = {}) {
  const { track, rand } = kit;
  const map = kit.canvasTexture(128, 80, (g, w, h) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { g.fillStyle = (i + j) % 2 ? '#17181a' : '#efede6'; g.fillRect(i * 16, j * 16, 16, 16); } });
  const items = [];
  for (let s = 6, k = 0; s < track.length; s += every, k++) {
    const side = k % 2 ? 1 : -1, p = kit.at(s, side * (track.frame(s).half + RAIL + 0.07), -0.1);
    items.push({ x: p.x, y: p.y, z: p.z, yaw: 0.6 + rand() * 0.5, scale: 0.6 + rand() * 0.06, color: [0.95, 0.95, 0.92] });
  }
  flags(kit, items, { map });
}

// A widened stretch beside the deck where people stand and watch. Returns where they stand.
export function platform(kit, from, to, side, wide = 3.2) {
  const { track, build, rand } = kit, steel = steelOf(kit), boards = kit.mat('wood_planks'), people = [];
  const point = (s, out, h) => kit.at(s, side * (track.frame(s).half + RAIL + 0.1 + out), h);
  for (let s = from; s < to; s += 2) {
    const e = Math.min(to, s + 2);
    const [a, b, c, d] = side > 0 ? [point(s, 0, 0), point(e, 0, 0), point(e, wide, 0), point(s, wide, 0)] : [point(s, wide, 0), point(e, wide, 0), point(e, 0, 0), point(s, 0, 0)];
    build.quad(boards, d, c, b, a);
    build.tube(steel, point(s, 0, -0.12), point(s, wide, -0.12), 0.06, 0.06, 4);
    build.tube(steel, point(s, wide, -0.2), point(e, wide, -0.2), 0.08, 0.08, 4);
    build.tube(steel, point(s, wide, -0.2), point(s, wide, 1.15), 0.035, 0.035, 4);
    for (const h of [0.6, 1.12]) build.tube(steel, point(s, wide, h), point(e, wide, h), 0.022, 0.022, 5);
    if (Math.round((s - from) / 2) % 2 === 0) { const top = point(s, wide, -0.2); build.tube(steel, V(top.x, kit.ground(top.x, top.z) - 0.4, top.z), top, 0.08, 0.08, 6); }
    for (let n = rand() * 2.6; n > 0.8; n--) { const p = point(s + rand() * 2, 0.5 + rand() * (wide - 1), 0); people.push({ x: p.x, y: p.y - 0.03, z: p.z, yaw: 0 }); }
  }
  for (const s of [from, to]) for (const h of [0.6, 1.12]) build.tube(steel, point(s, 0, h), point(s, wide, h), 0.022, 0.022, 5);
  return people;
}

// The roof over the grid
export function station(kit, from, to) {
  const { track, build } = kit, steel = steelOf(kit), roof = kit.mat('metal_plate', { tint: 0x5b6470 }), H = 3.7;
  const wide = (s) => track.frame(s).half + 1.25;
  for (let s = from; s <= to + 0.1; s += (to - from) / 4) {
    const w = wide(s), y = kit.at(s).y;
    const eave = (side) => kit.at(s, side * w).setY(y + H), peak = kit.at(s).setY(y + H + 0.75);
    for (const side of [-1, 1]) {
      const base = kit.at(s, side * w);
      build.tube(steel, V(base.x, kit.ground(base.x, base.z) - 0.4, base.z), eave(side), 0.08, 0.08, 4);
      build.tube(steel, eave(side), peak, 0.05, 0.05, 4);
    }
    build.tube(steel, eave(-1), eave(1), 0.05, 0.05, 4);
  }
  for (let s = from - 0.6; s < to + 0.6; s += 2) {
    const e = Math.min(to + 0.6, s + 2), at = (q, side, up) => { const c = kit.at(Math.max(0, q)); return kit.at(Math.max(0, q), side * (wide(q) + 0.5) * (up ? 0 : 1)).setY(c.y + H + (up ? 0.82 : -0.02)); };
    const L0 = at(s, -1), L1 = at(e, -1), R0 = at(s, 1), R1 = at(e, 1), T0 = at(s, 0, true), T1 = at(e, 0, true);
    build.quad(roof, L0, T0, T1, L1); build.quad(roof, T0, R0, R1, T1); // from above
    build.quad(roof, L1, T1, T0, L0); build.quad(roof, T1, R1, R0, T0); // and from under it
  }
}

// Parasols folded beside the marshals' posts
export function parasols(kit, spots) {
  const cloth = kit.plain('parasol', { color: 0x1c3f9a, roughness: 0.8 }), steel = steelOf(kit);
  for (const [s, side] of spots) {
    const p = kit.at(s, side * (kit.track.frame(s).half + RAIL + 0.12));
    kit.build.tube(steel, p.clone().setY(p.y - 0.4), p.clone().setY(p.y + 2.9), 0.025, 0.025, 5);
    kit.build.tube(cloth, p.clone().setY(p.y + 1.5), p.clone().setY(p.y + 2.8), 0.17, 0.03, 8);
  }
}
