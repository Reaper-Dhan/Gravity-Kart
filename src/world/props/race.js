// Race furniture: start gate with lights, finish arch with board, chevrons, distance boards, tyre stacks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V } from './kit.js';
import { scatter } from './scatter.js';

const FONT = '900 italic %px "Arial Narrow", Arial, sans-serif';
const UV01 = [0, 0, 1, 0, 1, 1, 0, 1];

function board(kit, key, w, h, draw, extra) {
  const map = kit.canvasTexture(w, h, draw);
  return kit.plain(key, { map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12, ...extra });
}
const text = (g, s, x, y, size, color, max) => { g.fillStyle = color; g.font = FONT.replace('%', size); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y, max); };
function checker(g, x, y, w, h, n) {
  for (let i = 0; i < w / n; i++) for (let j = 0; j < h / n; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#eee'; g.fillRect(x + i * n, y + j * n, n, n); }
}

// A flat picture facing back up the road (towards the drivers), centred on a matrix.
function picture(kit, material, m, w, h, y = 0, z = 0, both = true) {
  const p = (x, yy, zz) => V(x, yy, zz).applyMatrix4(m);
  kit.build.quad(material, p(w / 2, y - h / 2, z), p(-w / 2, y - h / 2, z), p(-w / 2, y + h / 2, z), p(w / 2, y + h / 2, z), undefined, { uv: UV01, shadow: false });
  if (both) kit.build.quad(material, p(-w / 2, y - h / 2, z + 0.04), p(w / 2, y - h / 2, z + 0.04), p(w / 2, y + h / 2, z + 0.04), p(-w / 2, y + h / 2, z + 0.04), undefined, { uv: UV01, shadow: false });
}

// square lattice tower between two points
function truss(kit, mat, a, b, size = 0.5) {
  const axis = b.clone().sub(a), len = axis.length(), dir = axis.normalize();
  const x = V(0, 0, 1).cross(dir); if (x.lengthSq() < 0.01) x.set(1, 0, 0); x.normalize();
  const z = dir.clone().cross(x);
  const corner = (i, t) => a.clone().addScaledVector(dir, t).addScaledVector(x, (i === 1 || i === 2 ? 1 : -1) * size / 2).addScaledVector(z, (i > 1 ? 1 : -1) * size / 2);
  for (let i = 0; i < 4; i++) kit.build.tube(mat, corner(i, 0), corner(i, len), 0.045, 0.045, 5);
  const n = Math.max(1, Math.round(len / size));
  for (let k = 0; k < n; k++) for (let i = 0; i < 4; i++) {
    const t0 = (len * k) / n, t1 = (len * (k + 1)) / n, j = (i + 1) % 4;
    kit.build.tube(mat, corner(i, t0), corner(j, t1), 0.022, 0.022, 3, undefined, { shadow: false, cull: 200 });
  }
}

export function startAndFinish(kit, { name, accent = '#d4451f' }) {
  const { track } = kit;
  const alu = kit.plain('alu', { color: 0xaab0b6, metalness: 0.85, roughness: 0.35 });
  const dark = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  const banner = board(kit, 'start-banner', 1024, 160, (g, w, h) => {
    g.fillStyle = '#14161a'; g.fillRect(0, 0, w, h);
    g.fillStyle = accent; g.fillRect(0, h - 22, w, 22);
    checker(g, 0, 0, 100, 138, 23); checker(g, w - 92, 0, 92, 138, 23);
    text(g, 'GRAVITY KART', w / 2, 56, 84, '#f4f1e8', 700);
    text(g, name.toUpperCase(), w / 2, 114, 38, accent, 640);
  });
  const finish = board(kit, 'finish-banner', 1024, 192, (g, w, h) => {
    g.fillStyle = '#f1eee6'; g.fillRect(0, 0, w, h);
    checker(g, 0, 0, 192, h, 32); checker(g, w - 192, 0, 192, h, 32);
    text(g, 'FINISH', w / 2, h / 2 + 4, 140, '#15161a', 600);
  });
  const timing = board(kit, 'timing', 512, 256, (g, w, h) => {
    g.fillStyle = '#08090b'; g.fillRect(0, 0, w, h);
    text(g, name.toUpperCase(), w / 2, 40, 36, '#8a9098', 480);
    text(g, '00:00.00', w / 2, 122, 96, '#ffb020', 470);
    text(g, 'RUN TIME', w / 2, 210, 44, '#e8e6e0', 470);
  }, { emissiveIntensity: 1.2 });

  const gate = (s, material, height, tall) => {
    const half = track.frame(s).half, yaw = kit.yawAt(s), road = kit.at(s).y;
    const tops = [-1, 1].map((side) => {
      const foot = kit.beside(s, side, 1.15);
      // the land beside a start ramp can fall away: take the lowest ground round the leg and bury the foot
      foot.y = Math.min(foot.y, ...[[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].map(([x, z]) => kit.ground(foot.x + x, foot.z + z))) - 2;
      const top = foot.clone().setY(road + height);
      truss(kit, alu, foot, top, 0.55);
      kit.build.box(dark, kit.matrix(foot, yaw), 0, 0.4, 0, 0.9, 0.2, 0.9, undefined, { skip: '' });
      return top;
    });
    truss(kit, alu, tops[0], tops[1], 0.5);
    const mid = tops[0].clone().lerp(tops[1], 0.5);
    mid.y = road + height - 0.25 - tall / 2;
    const m = kit.matrix(mid, yaw);
    picture(kit, material, m, half * 2 + 1.4, tall, 0, -0.32);
    return { m, half, mid, yaw, road };
  };

  // start: banner over the grid line and a row of five lamps under it
  const g = gate(track.startS + 1.5, banner, 7.4, 1.6);
  const lamps = [];
  for (let i = 0; i < 5; i++) {
    const x = (2 - i) * 0.75;
    kit.build.box(dark, g.m, x, -1.25, -0.3, 0.55, 0.75, 0.3, undefined, { skip: '' });
    const mat = new THREE.MeshStandardMaterial({ color: 0x140303, emissive: 0xff2410, emissiveIntensity: 0, roughness: 0.3 });
    const lamp = new THREE.Mesh(kit.own(new THREE.SphereGeometry(0.19, 14, 10)), kit.own(mat));
    lamp.position.set(x, -1.25, -0.44).applyMatrix4(g.m);
    lamp.scale.setScalar(1);
    kit.ctx.add(lamp, { cull: 500 });
    lamps.push(mat);
  }
  // main drives these: n = lamps lit red (0..5), go = all green
  const control = new THREE.Object3D();
  control.name = 'startLights';
  control.userData.set = (n, go = false) => lamps.forEach((m, i) => { m.emissive.set(go ? 0x28ff50 : 0xff2410); m.emissiveIntensity = go || i < n ? 3.5 : 0; });
  kit.ctx.add(control, { cull: null });
  // world.signal(n): 3, 2, 1 fill the red lamps, 0 turns them green, null puts them out
  kit.signal = (n) => control.userData.set(n > 0 ? [5, 5, 4, 2][Math.min(n, 3)] : 0, n === 0);
  const line = board(kit, 'start-line', 512, 64, (c, w, h) => checker(c, 0, 0, w, h, 32), { emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  for (const s of [track.startS, track.finishS]) {
    const h = track.frame(s).half;
    kit.build.quad(line, kit.at(s, h, 0.025), kit.at(s, -h, 0.025), kit.at(s + 1.1, -h, 0.025), kit.at(s + 1.1, h, 0.025), undefined, { uv: UV01, shadow: false });
  }

  const f = gate(track.finishS + 0.5, finish, 8.2, 2.2);
  picture(kit, timing, f.m, 3.6, 1.8, 2.25, -0.32);
}

export function chevrons(kit) {
  const dark = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  const arrow = (dir) => board(kit, `chevron${dir}`, 256, 128, (g, w, h) => {
    g.fillStyle = '#e8b40e'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#14120d'; g.lineWidth = 30; g.lineJoin = 'miter';
    for (const x of [62, 138]) { g.beginPath(); g.moveTo(x - dir * -6, 14); g.lineTo(x + 56 * dir + (dir < 0 ? 56 : 0), 64); g.lineTo(x, 114); g.stroke(); }
    if (dir < 0) { g.fillStyle = '#e8b40e'; g.fillRect(0, 0, w, h); for (const x of [120, 196]) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x - 56, 64); g.lineTo(x, 114); g.stroke(); } }
    g.strokeStyle = '#14120d'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  }, { emissiveIntensity: kit.track.def.night ? 0.7 : 0.15 });
  const right = arrow(1), left = arrow(-1);
  for (const q of kit.track.sections) {
    const turn = q.turn ?? 0;
    if (Math.abs(turn) < 55) continue;
    const side = turn > 0 ? -1 : 1, edge = side < 0 ? q.left : q.right;
    if (edge === 'house') continue;
    for (let s = q.s0 - 6; s < q.s1 - 4; s += 8) {
      const p = kit.beside(s, side, edge === 'rock' ? 0.7 : 1.15, 0);
      if (kit.clearance(p.x, p.z).dist < 0.6) continue;
      const m = kit.matrix(p, kit.yawAt(s) - side * (edge === 'rock' ? 0.08 : 0.45));
      picture(kit, turn > 0 ? right : left, m, 1.3, 0.65, 1.5, 0, false);
      kit.build.box(dark, m, 0, 1.5, 0.03, 1.34, 0.69, 0.04, undefined, { skip: '', cull: 300 });
      kit.build.box(dark, m, 0, 0.45, 0.04, 0.08, 1.5, 0.08, undefined, { cull: 300 });
    }
  }
}

export function distanceBoards(kit) {
  const dark = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  for (let left = 500; kit.track.finishS - left > 200; left += 500) {
    const s = kit.track.finishS - left, label = left >= 1000 ? `${left / 1000} km` : `${left} m`;
    const mat = board(kit, `dist${left}`, 256, 192, (g, w, h) => {
      g.fillStyle = '#f0ede4'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c03a1c'; g.fillRect(0, 0, w, 34);
      text(g, label, w / 2, 100, 92, '#16171b', 230);
      text(g, 'TO GO', w / 2, 164, 40, '#16171b', 200);
    });
    const side = kit.track.frame(s).right === 'house' ? -1 : 1;
    const p = kit.beside(s, side, 1.1);
    const m = kit.matrix(p, kit.yawAt(s));
    picture(kit, mat, m, 0.95, 0.72, 1.75, -0.03, false);
    kit.build.box(dark, m, 0, 0.7, 0.03, 0.08, 1.9, 0.06);
  }
}

// Advertising-free banners hung on the barrier, original slogans only.
export function banners(kit, spots) {
  const words = [['GRAVITY KART', '#14161a', '#f4f1e8'], ['NO ENGINE NO EXCUSES', '#c9401d', '#fff4e6'], ['TUCK IN', '#e9e4d4', '#1c3b5a'], ['LET IT ROLL', '#1c4a63', '#f2e9cf'], ['HOLD YOUR LINE', '#e2ae18', '#191613']];
  const mats = words.map(([w, bg, fg], i) => board(kit, `banner${i}`, 1024, 160, (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    text(g, w, cw / 2, ch / 2 + 4, 104, fg, cw - 80);
    g.fillStyle = fg; g.fillRect(0, 10, cw, 6); g.fillRect(0, ch - 16, cw, 6);
  }, { side: THREE.DoubleSide }));
  spots.forEach(({ s, side }, i) => {
    // just proud of the barrier face (half + 0.6), or bales and walls poke through the print
    const a = kit.beside(s, side, 0.52, 0.15), b = kit.beside(s + 4.5, side, 0.52, 0.15);
    if (kit.clearance(a.x, a.z).dist < 0.4 || kit.clearance(b.x, b.z).dist < 0.4) return;
    const [l, r] = side < 0 ? [a, b] : [b, a];
    kit.build.quad(mats[i % mats.length], l, r, r.clone().setY(r.y + 0.75), l.clone().setY(l.y + 0.75), undefined, { uv: UV01, shadow: false, cull: 350 });
  });
}

export function tyreStacks(kit) {
  const ring = new THREE.TorusGeometry(0.29, 0.13, 7, 14).rotateX(Math.PI / 2);
  const paint = (g, c) => g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => c).flat(), 3));
  const stack = (n) => mergeGeometries(Array.from({ length: n }, (_, i) => paint(ring.clone().translate((i % 2) * 0.03, 0.12 + i * 0.25, 0), i === n - 1 ? [0.65, 0.63, 0.58] : [0.016, 0.016, 0.017])));
  const rubber = kit.plain('rubber', { roughness: 0.85 });
  const near = kit.own(stack(4)), far = kit.own(mergeGeometries([new THREE.CylinderGeometry(0.42, 0.42, 1.0, 8).translate(0, 0.5, 0)]));
  paint(far, [0.03, 0.03, 0.033]);
  ring.dispose();
  const items = [];
  for (const q of kit.track.sections) {
    const turn = q.turn ?? 0;
    if (Math.abs(turn) < 75) continue;
    const side = turn > 0 ? -1 : 1, edge = side < 0 ? q.left : q.right;
    if (edge === 'house' || edge === 'rock') continue;
    for (let s = q.s0 + q.len * 0.3; s < q.s1 - q.len * 0.1; s += 0.9) {
      const p = kit.beside(s, side, 1.25);
      if (kit.clearance(p.x, p.z).dist < 0.8) continue;
      items.push({ x: p.x, y: p.y - 0.05, z: p.z, yaw: kit.rand() * 6 });
    }
  }
  scatter(kit, [{ far: 60, castShadow: true, parts: [{ geometry: near, material: rubber }] }, { far: 260, parts: [{ geometry: far, material: rubber }] }], items);
}
