// The harbour town's streets: house fronts, lamps, arcade, church square, tram lines, washing and the hill above.
import * as THREE from 'three';
import { V } from './kit.js';
import { createArchitecture, terrace } from './buildings.js';
import { scatter } from './scatter.js';

const PLASTER = [[1.0, 0.72, 0.5], [0.95, 0.85, 0.62], [0.7, 0.3, 0.24], [0.55, 0.68, 0.72], [0.92, 0.9, 0.84], [0.78, 0.5, 0.45], [0.6, 0.66, 0.5], [0.9, 0.62, 0.34]];
const SHUTTERS = [[0.03, 0.12, 0.09], [0.03, 0.07, 0.15], [0.2, 0.03, 0.02], [0.12, 0.08, 0.05], [0.35, 0.34, 0.3]];

function townStyle(kit) {
  const r = kit.rand, pick = (l) => l[Math.floor(r() * l.length)];
  const brick = r() < 0.15, stoneBase = r() < 0.5;
  return {
    floors: 2 + Math.floor(r() * 2.6), floorH: 2.8 + r() * 0.3,
    wallMat: kit.mat(brick ? 'brick' : 'plaster'), wall: brick ? [0.9, 0.85, 0.82] : pick(PLASTER),
    baseMat: stoneBase ? kit.mat('stone_wall') : null, base: stoneBase ? [0.85, 0.83, 0.8] : null,
    trim: r() < 0.6 ? [0.7, 0.68, 0.62] : [0.22, 0.19, 0.16], shutter: pick(SHUTTERS),
    roofMat: kit.mat(r() < 0.65 ? 'roof_tiles' : 'slate'), roofColor: [0.85, 0.8, 0.78],
    balcony: 0.28, flowers: 0.12, shop: r() < 0.3, awning: r() < 0.3 ? pick([[0.3, 0.03, 0.02], [0.03, 0.14, 0.12], [0.05, 0.08, 0.2]]) : null,
  };
}

export async function townscape(kit, glows) {
  const { track, rand } = kit;
  const arch = createArchitecture(kit, { night: true });
  const make = () => ({ w: 4.6 + rand() * 4.5, depth: 6 + rand() * 2, style: townStyle(kit) });
  const seaward = (s, side) => side < 0 && kit.track.frame(s).feature === 'quay';

  for (const side of [-1, 1]) {
    for (const [a, b] of kit.edgeRuns('house', side)) terrace(kit, arch, a, b, side, make);
    // behind walls and barriers the town goes on, set back
    for (const type of ['wall', 'bales']) for (const [a, b] of kit.edgeRuns(type, side)) {
      if (side < 0 && track.frame(a + 1).section.sl < 0) continue; // the view over the harbour stays open
      terrace(kit, arch, a, b, side, make, { back: 4.5, gap: 0.6, skip: (s) => seaward(s, side) });
    }
    // a second row, taller, looking over the first
    const back = () => ({ w: 6 + rand() * 4, depth: 6, style: { ...townStyle(kit), floors: 3 + Math.floor(rand() * 2), balcony: 0, awning: null, shop: false } });
    terrace(kit, arch, 0, track.length - 4, side, back, { back: 13, gap: 1.5, detail: false, skip: (s) => seaward(s, side) });
  }
  arcade(kit, arch, kit.featureRuns('arcade'), glows);
  lamps(kit, arch, glows);
  washing(kit);
  tramLines(kit);
  square(kit, arch, kit.featureRuns('square'));
  stairs(kit);
  hillLights(kit, glows);
}

// Vaults spanning the street on stone columns, with rooms above.
function arcade(kit, arch, runs, glows) {
  const stone = kit.mat('stone_wall'), plaster = kit.mat('plaster');
  for (const [from, to] of runs) {
    const pt = (at, t, drop = 0) => {
      const F = kit.track.frame(at), x = t * 2 - 1, d = x * (F.half + 0.95);
      const y = F.y + 3.7 + 2.0 * Math.sqrt(Math.max(0, 1 - x * x)) - drop;
      return kit.at(at, d).setY(y);
    };
    const N = 14, first = from + 2;
    let end = first;
    for (let s = first; s < to - 6; s += 6.5, end = s) {
      // barrel vault seen from below, then a heavier rib at the start of each bay
      kit.build.grid(plaster, N, 2, (i, j) => pt(s + (j * 6.5) / 2, i / N), { uv: (i, j) => [i, j * 3], flip: true, color: () => [0.75, 0.62, 0.45] });
      kit.build.grid(stone, N, 1, (i, j) => pt(s + j * 0.9, i / N, 0.35), { uv: (i, j) => [i, j], flip: true });
      for (const at of [s, s + 0.9]) for (let i = 0; i < N; i++) {
        const a = pt(at, i / N, 0.35), b = pt(at, (i + 1) / N, 0.35), c = pt(at, (i + 1) / N), d = pt(at, i / N);
        if (at === s) kit.build.quad(stone, a, b, c, d); else kit.build.quad(stone, b, a, d, c);
      }
      for (const side of [-1, 1]) {
        const m = kit.matrix(kit.beside(s + 0.45, side, 0.95), kit.yawAt(s));
        kit.build.box(stone, m, 0, 1.75, 0, 0.55, 4.1, 0.9, [0.9, 0.88, 0.84]);
        kit.build.box(stone, m, 0, 3.7, 0, 0.75, 0.3, 1.1, [1.05, 1.02, 0.98], { skip: '' });
      }
      const lamp = pt(s + 3.25, 0.5, 0.45);
      kit.build.tube(arch.iron, lamp, lamp.clone().setY(lamp.y + 0.45), 0.02, 0.02, 4);
      kit.build.box(arch.lampGlow, kit.matrix(lamp, 0), 0, -0.15, 0, 0.24, 0.3, 0.24, undefined, { skip: '', shadow: false });
      glows.push({ at: [lamp.x, lamp.y - 0.15, lamp.z], size: 1.6, tint: [1, 0.66, 0.32] });
      kit.ctx.light({ position: lamp.clone().setY(lamp.y - 0.5), color: 0xffb060, intensity: 26, distance: 16, decay: 2 });
    }
    // fronts closing the rooms above both mouths
    for (const [s, turn] of [[first, Math.PI], [end, 0]]) {
      const half = kit.track.frame(s).half;
      const m = kit.matrix(kit.at(s).setY(kit.track.frame(s).y + 5.75), kit.yawAt(s) + turn);
      arch.house(m, (half + 1) * 2, 0.3, { ...townStyle(kit), floors: 1, floorH: 2.8, balcony: 0, shop: false, awning: null, baseMat: null, base: null }, { detail: false });
    }
  }
}

// Street lamps: cast iron posts by walls and barriers, brackets on house fronts.
function lamps(kit, arch, glows) {
  const { track } = kit;
  let n = 0;
  for (let s = 12; s < track.length - 10; s += 17) {
    const side = n++ % 2 ? 1 : -1, F = track.frame(s);
    if (F.feature === 'arcade' || F.feature === 'quay') continue;
    const house = (side < 0 ? F.left : F.right) === 'house';
    let head;
    if (house) {
      const wall = kit.beside(s, side, 0.72, 4.8);
      head = kit.beside(s, side, 0.0, 4.75);
      kit.build.tube(arch.iron, wall, head.clone().setY(head.y + 0.25), 0.035, 0.035, 5);
      kit.build.tube(arch.iron, wall.clone().setY(wall.y - 0.6), head.clone().lerp(wall, 0.4).setY(head.y + 0.2), 0.025, 0.025, 4);
    } else {
      const foot = kit.beside(s, side, 1.2);
      if (kit.clearance(foot.x, foot.z).dist < 0.8) continue;
      foot.y = Math.min(foot.y, kit.ground(foot.x, foot.z)) - 0.1;
      head = foot.clone().setY(kit.at(s).y + 5);
      kit.build.tube(arch.iron, foot, foot.clone().setY(foot.y + 0.7), 0.16, 0.1, 8);
      kit.build.tube(arch.iron, foot, head.clone().setY(head.y - 0.2), 0.075, 0.05, 8);
    }
    const m = kit.matrix(head, kit.yawAt(s, side));
    kit.build.box(arch.lampGlow, m, 0, 0, 0, 0.26, 0.34, 0.26, undefined, { skip: '', shadow: false });
    for (const x of [-0.14, 0.14]) for (const z of [-0.14, 0.14]) kit.build.box(arch.iron, m, x, 0, z, 0.025, 0.38, 0.025, undefined, { cull: 90, shadow: false });
    kit.build.tube(arch.iron, head.clone().setY(head.y + 0.18), head.clone().setY(head.y + 0.42), 0.28, 0.03, 4);
    glows.push({ at: [head.x, head.y, head.z], size: 2.6, tint: [1, 0.64, 0.3] });
    kit.ctx.light({ position: head.clone().setY(head.y - 0.35), color: 0xffa94d, intensity: 55, distance: 24, decay: 2 });
  }
}

// Lines of washing strung high across the narrow streets.
function washing(kit) {
  const { rand, track } = kit;
  const cloth = kit.plain('cloth', { roughness: 0.9, side: THREE.DoubleSide });
  const cord = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  const tones = [[0.75, 0.73, 0.68], [0.5, 0.06, 0.04], [0.06, 0.12, 0.3], [0.75, 0.55, 0.2], [0.2, 0.3, 0.2], [0.7, 0.7, 0.75]];
  for (let s = 100; s < track.length - 100; s += 14 + rand() * 40) {
    const F = track.frame(s);
    if (F.left !== 'house' || F.right !== 'house' || F.feature === 'arcade') continue;
    const h = 6 + rand() * 1.5, half = F.half;
    const a = kit.beside(s, -1, 0.75, h), b = kit.beside(s + rand() * 3 - 1.5, 1, 0.75, h);
    const at = (t) => a.clone().lerp(b, t).add(V(0, -Math.sin(t * Math.PI) * 0.45, 0));
    for (let i = 0; i < 10; i++) kit.build.tube(cord, at(i / 10), at((i + 1) / 10), 0.008, 0.008, 3, undefined, { shadow: false, cull: 120 });
    const step = 0.7 / (half * 2);
    for (let t = 0.08; t < 0.9; t += step) {
      if (rand() < 0.3) continue;
      const p = at(t), q = at(t + step * 0.75), drop = 0.45 + rand() * 0.55;
      kit.build.quad(cloth, p.clone().setY(p.y - drop), q.clone().setY(q.y - drop * (0.9 + rand() * 0.2)), q, p, tones[Math.floor(rand() * tones.length)], { cull: 170 });
    }
  }
}

// Rails let into the street and the wire above them.
function tramLines(kit) {
  const steel = kit.plain('rail-steel', { color: 0x6c7176, metalness: 0.95, roughness: 0.18, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const wire = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  for (const [from, to] of kit.featureRuns('tram')) {
    for (let s = from; s < to; s += 2) {
      const e = Math.min(to, s + 2);
      for (const d of [-0.72, 0.72]) for (const [o0, o1] of [[-0.07, -0.025], [0.025, 0.07]]) {
        kit.build.quad(steel, kit.at(s, d + o1, 0.012), kit.at(s, d + o0, 0.012), kit.at(e, d + o0, 0.012), kit.at(e, d + o1, 0.012), undefined, { shadow: false, cull: 200 });
      }
      for (const d of [-0.4, 0.4]) kit.build.tube(wire, kit.at(s, d, 5.6), kit.at(e, d, 5.6), 0.012, 0.012, 3, undefined, { shadow: false, cull: 200 });
    }
    for (let s = from; s < to; s += 18) {
      const h = kit.track.frame(s).half;
      kit.build.tube(wire, kit.at(s, -h - 0.75, 6.1), kit.at(s, h + 0.75, 6.1), 0.012, 0.012, 3, undefined, { shadow: false });
      for (const d of [-0.4, 0.4]) kit.build.tube(wire, kit.at(s, d, 6.1), kit.at(s, d, 5.6), 0.008, 0.008, 3, undefined, { shadow: false, cull: 150 });
    }
  }
}

// Church and fountain where the streets open out.
function square(kit, arch, runs) {
  const stone = kit.mat('stone_wall');
  runs.forEach(([from, to], i) => {
    const s = from + (to - from) * 0.5;
    for (const side of [-1, 1]) {
      const F = kit.track.frame(s), edge = side < 0 ? F.left : F.right;
      if (edge === 'house') continue;
      const p = kit.beside(s, side, 3.2);
      if (kit.clearance(p.x, p.z).dist < 2.6) continue;
      p.y = kit.ground(p.x, p.z);
      arch.fountain(kit.matrix(p, kit.yawAt(s, side)), stone);
      if (i === 0) {
        const c = kit.beside(s + 16, side, 16);
        if (kit.clearance(c.x, c.z).dist > 9) { c.y = kit.ground(c.x, c.z); arch.church(kit.matrix(c, kit.yawAt(s + 16, side)), { wallMat: stone, roofMat: kit.mat('slate'), color: [0.95, 0.9, 0.82] }); }
      }
    }
  });
}

// Flights of steps climbing beside the stepped stretches.
function stairs(kit) {
  const stone = kit.mat('stone_wall');
  const iron = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  for (const [from, to] of kit.featureRuns('steps')) for (const side of [-1, 1]) {
    const F = kit.track.frame(from + 30);
    if ((side < 0 ? F.left : F.right) === 'house') continue;
    for (let s = from; s < to; s += 0.55) {
      const p = kit.beside(s, side, 1.6);
      if (kit.clearance(p.x, p.z).dist < 1.2) continue;
      kit.build.box(stone, kit.matrix(p, kit.yawAt(s)), 0, -0.35, 0, 1.5, 1, 0.62, [1, 0.97, 0.94], { skip: 'b', cull: 200 });
    }
    for (let s = from; s < to; s += 2.5) {
      const a = kit.beside(s, side, 2.4, 0.2), b = kit.beside(Math.min(to, s + 2.5), side, 2.4, 0.2);
      if (kit.clearance(a.x, a.z).dist < 1.2) continue;
      kit.build.tube(iron, a, a.clone().setY(a.y + 1), 0.03, 0.03, 4, undefined, { cull: 150 });
      kit.build.tube(iron, a.clone().setY(a.y + 1), b.clone().setY(b.y + 1), 0.035, 0.035, 4, undefined, { cull: 180 });
    }
  }
}

// The town climbing the hill behind: simple blocks with lit windows, seen only from afar.
function hillLights(kit, glows) {
  const { rand, track } = kit;
  const facade = (lit) => kit.canvasTexture(128, 128, (g) => {
    g.fillStyle = lit ? '#000' : '#5a5048'; g.fillRect(0, 0, 128, 128);
    let n = 5;
    for (let x = 10; x < 120; x += 30) for (let y = 14; y < 110; y += 32) {
      n = (n * 29 + 17) % 31;
      g.fillStyle = lit ? (n < 9 ? ['#ffcc7a', '#ffb04a', '#ffe2b0', '#bcd0ff'][n % 4] : '#000') : '#15161c';
      g.fillRect(x, y, 13, 18);
    }
  });
  const material = kit.own(new THREE.MeshStandardMaterial({ map: facade(false), emissiveMap: facade(true), emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.8 }));
  const tile = kit.own(new THREE.MeshStandardMaterial({ color: 0x3a1c14, roughness: 0.85 }));
  const block = new THREE.BoxGeometry(8, 8, 7).translate(0, 3, 0);
  const roof = new THREE.CylinderGeometry(0.01, 6, 2.6, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.85).translate(0, 8.3, 0);
  const items = [];
  for (let s = 0; s < track.length; s += 5) for (let k = 0; k < 2; k++) {
    const F = track.frame(s), side = F.feature === 'quay' ? 1 : rand() < 0.5 ? -1 : 1;
    const p = kit.beside(s, side, 34 + rand() * 150);
    const dist = kit.clearance(p.x, p.z, 200).dist;
    if (dist < 26) continue;
    const y = kit.ground(p.x, p.z), tone = 0.5 + rand() * 0.8;
    items.push({ x: p.x, y: y - 1.5, z: p.z, yaw: kit.yawAt(s, side) + (rand() - 0.5) * 0.5, scale: 0.7 + rand() * 0.6, color: [tone, tone * 0.85, tone * 0.72] });
    if (rand() < 0.07) glows.push({ at: [p.x + rand() * 8 - 4, y + 4 + rand() * 3, p.z + rand() * 8 - 4], size: 3.5, tint: [1, 0.68, 0.34] });
  }
  scatter(kit, [{ far: 520, parts: [{ geometry: block, material }, { geometry: roof, material: tile }] }], items);
}
