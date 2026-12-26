// The volcano's furniture: basalt columns, boulders, dead woods, vents, lava falls, cracks and the research station.
import * as THREE from 'three';
import { V } from './kit.js';
import { scatter } from './scatter.js';
import { deadTrees } from './flora.js';
import { place } from './models.js';
import { steam, lavaFlows, halos } from './effects.js';
import { band, within, steepness } from './nature.js';

export async function volcano(kit, faces) {
  const { rand } = kit;
  const tubes = kit.featureRuns('tube'), lava = kit.featureRuns('lava'), bridges = kit.runs((q) => q.bridge);
  const open = (p, s, side, out) => !within(tubes, s, out, 38) && !within(bridges, s, out, 40) && !within(lava, s, out, 72);

  columns(kit, faces);
  const dark = [0.42, 0.38, 0.37];
  const rocks = (density, min, max, size) => band(kit, {
    density, min, max, clear: min, sink: 0.25, keep: open,
    make: () => ({ scale: size * (0.35 + rand() * rand() * 2), tilt: (rand() - 0.5) * 0.5, color: dark }),
  });
  await place(kit, 'boulder', rocks(0.14, 3.5, 70, 1.6), { near: 55, far: 400 });
  await place(kit, 'rock_slab', rocks(0.8, 1.3, 11, 3.5), { near: 30, far: 90 });
  await place(kit, 'rock_face', band(kit, {
    density: 0.025, min: 18, max: 110, clear: 14, sink: 0.6, keep: open, make: () => ({ scale: 0.9 + rand() * 2.4, color: dark }),
  }), { near: 90, far: 700 });
  deadTrees(kit, band(kit, {
    density: 0.11, min: 4, max: 80, clear: 3.5, patch: 45,
    keep: (p, s, side, out) => open(p, s, side, out) && steepness(kit, p.x, p.z) < 0.8,
    make: () => ({ scale: 0.6 + rand() * 1.1, tilt: (rand() - 0.5) * 0.2 }),
  }), { tint: 0x3a332f });

  vents(kit, open);
  falls(kit, faces);
  cracks(kit, open);
  station(kit);
}

// Packed hexagonal columns standing against the rock faces.
function columns(kit, faces) {
  const { track, rand } = kit;
  const hex = new THREE.CylinderGeometry(0.62, 0.66, 1, 6, 1).translate(0, 0.5, 0).toNonIndexed();
  hex.computeVertexNormals();
  const uv = hex.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 6);
  hex.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(uv.count * 3).fill(1), 3));
  const items = [];
  for (const face of faces) {
    for (const { s, p, H } of face.foot) {
      const q = track.frame(s).section;
      if (H < 2 || q.feature !== 'columns') continue;
      const F = track.frame(s);
      for (let k = 0; k < 7; k++) {
        const along = rand() * 2 - 1, out = 0.45 + k * 0.42 + rand() * 0.3;
        const x = p.x + F.rx * face.side * out + F.tx * along, z = p.z + F.rz * face.side * out + F.tz * along;
        if (kit.clearance(x, z).dist < 1.1) continue;
        const scale = 0.6 + rand() * 0.45, tone = 1 + rand() * 0.9;
        const height = H * (0.2 + k * 0.15) * (0.7 + rand() * 0.6);
        items.push({ x, y: p.y - 1, z, yaw: rand() * 0.3, scale, scaleY: height + 1, color: [tone, tone * 0.93, tone * 0.9] });
      }
    }
  }
  scatter(kit, [{ far: 420, castShadow: true, parts: [{ geometry: hex, material: kit.mat('basalt') }] }], items);
}

function vents(kit, open) {
  const { rand } = kit;
  const list = band(kit, { density: 0.012, min: 6, max: 55, clear: 5, sink: 0, keep: open, make: () => ({}) });
  const rock = kit.mat('basalt'), sulphur = kit.plain('sulphur', { color: 0x8a7a22, roughness: 0.9 });
  const hot = kit.plain('crack', { color: 0x1a0500, emissive: 0xff5a0e, emissiveIntensity: 3.5 });
  const clouds = [];
  for (const v of list) {
    const c = V(v.x, v.y, v.z), r = 0.7 + rand() * 1.1;
    kit.build.tube(rock, c.clone().setY(c.y - 0.5), c.clone().setY(c.y + r * 0.7), r * 1.8, r * 0.6, 9, [0.55, 0.5, 0.48]);
    kit.build.tube(sulphur, c.clone().setY(c.y + r * 0.45), c.clone().setY(c.y + r * 0.72), r * 0.95, r * 0.66, 9);
    kit.build.tube(hot, c.clone().setY(c.y + r * 0.5), c.clone().setY(c.y + r * 0.68), r * 0.3, r * 0.45, 9, undefined, { shadow: false, cull: 250 });
    const g = 0.2 + rand() * 0.25;
    clouds.push({ x: v.x, y: v.y + r * 0.8, z: v.z, size: r * 1.6, height: 7 + rand() * 9, color: [g * 1.15, g, g * 0.92] });
  }
  steam(kit, clouds, { puffs: 9, opacity: 0.38 });
}

// Lava spilling from fissures down the walls.
function falls(kit, faces) {
  const { track, rand } = kit;
  const flows = [], glows = [];
  for (const face of faces) {
    let next = 0;
    for (const { s, p, H } of face.foot) {
      const q = track.frame(s).section;
      if (s < next || H < 3 || q.feature === 'tube' || q.tag === 'start') continue;
      next = s + 70 + rand() * 80;
      const F = track.frame(s), w = 0.7 + rand() * 1.4;
      const rows = [];
      for (let j = 0; j <= 12; j++) {
        const t = j / 12;
        const out = 3.9 - 3.3 * t + Math.sin(t * 7 + s) * 0.15;
        const y = F.y + H * 0.92 * (1 - t * t) - 0.6 * t;
        rows.push([-1, 1].map((e) => V(p.x + F.rx * face.side * out + F.tx * e * w * (0.5 + t * 0.4), y, p.z + F.rz * face.side * out + F.tz * e * w * (0.5 + t * 0.4))));
      }
      if (rows.some((r) => r.some((v) => kit.clearance(v.x, v.z).dist < 0.75))) continue;
      flows.push(rows);
      const mid = rows[8][0].clone().lerp(rows[8][1], 0.5);
      glows.push({ at: [mid.x, mid.y, mid.z], size: 7, tint: [1, 0.3, 0.05] });
      kit.ctx.light({ position: mid.clone().setY(mid.y + 1), color: 0xff4a10, intensity: 90, distance: 30, decay: 2 });
    }
  }
  lavaFlows(kit, flows);
  halos(kit, glows, 0.5);
}

// Glowing splits in the crust beside the road.
function cracks(kit, open) {
  const { rand } = kit;
  const hot = kit.plain('crack', { color: 0x1a0500, emissive: 0xff5a0e, emissiveIntensity: 3.5 });
  const seeds = band(kit, { density: 0.05, min: 3, max: 34, clear: 2.5, sink: 0, keep: open, patch: 40, make: () => ({}) });
  for (const c of seeds) {
    let a = rand() * 6.3, prev = V(c.x, c.y + 0.02, c.z);
    const n = 5 + Math.floor(rand() * 7);
    for (let i = 0; i < n; i++) {
      a += (rand() - 0.5) * 1.5;
      const x = prev.x + Math.cos(a) * 0.8, z = prev.z + Math.sin(a) * 0.8;
      if (kit.clearance(x, z).dist < 1.5) break;
      const next = V(x, kit.ground(x, z) + 0.02, z);
      const w = 0.05 * Math.sin(((i + 1) / (n + 1)) * Math.PI) + 0.012;
      kit.build.tube(hot, prev, next, w, w, 3, undefined, { shadow: false, cull: 160 });
      prev = next;
    }
  }
}

// A field research station by the start: huts, an instrument dome, a mast and solar panels.
function station(kit) {
  const { rand } = kit;
  const metal = kit.mat('metal_plate'), rust = kit.mat('rusty_metal');
  const paint = kit.plain('paint', { roughness: 0.62 });
  const dark = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  const lit = kit.plain('window-warm', { color: 0x201408, emissive: 0xffc878, emissiveIntensity: 1.6 });
  const beacon = kit.plain('beacon', { color: 0x200404, emissive: 0xff2010, emissiveIntensity: 4 });
  const solar = kit.plain('solar', { color: 0x0b1430, metalness: 0.6, roughness: 0.18 });
  const site = (s, side, out, build) => {
    const p = kit.beside(s, side, out);
    if (kit.clearance(p.x, p.z).dist < out - 2) return;
    p.y = kit.ground(p.x, p.z);
    const m = kit.matrix(p, kit.yawAt(s, side));
    build(m, (x, y, z) => V(x, y, z).applyMatrix4(m));
  };
  const tones = [[0.6, 0.62, 0.62], [0.75, 0.32, 0.07], [0.62, 0.6, 0.55]];
  [[14, -1, 9], [34, -1, 10], [58, -1, 9]].forEach(([s, side, out], i) => site(s, side, out, (m) => {
    kit.build.box(metal, m, 0, 2, 0, 9, 2.8, 4, tones[i]);
    for (let x = -4.3; x <= 4.3; x += 0.55) kit.build.box(metal, m, x, 2, 2.03, 0.12, 2.6, 0.08, tones[i], { skip: 'kbt', cull: 180 });
    for (const x of [-2.6, 0.2, 2.8]) kit.build.box(lit, m, x, 2.3, 2.06, 1.1, 0.7, 0.04, undefined, { skip: 'kbt', shadow: false });
    kit.build.box(paint, m, 0, 3.48, 0, 9.2, 0.16, 4.2, [0.25, 0.26, 0.28], { skip: '' });
    for (const x of [-4, 0, 4]) for (const z of [-1.6, 1.6]) kit.build.box(dark, m, x, 0.1, z, 0.25, 1.6, 0.25);
    kit.build.box(paint, m, rand() * 4 - 2, 3.9, 0, 1.4, 0.7, 1.2, [0.5, 0.5, 0.5]);
  }));
  site(40, -1, 22, (m, p) => {
    kit.build.tube(metal, p(0, -0.5, 0), p(0, 2.6, 0), 4, 4, 18, [0.7, 0.7, 0.7]);
    kit.build.grid(paint, 24, 8, (i, j) => {
      const a = (i / 24) * Math.PI * 2, b = (j / 8) * Math.PI / 2;
      return p(Math.cos(a) * Math.cos(b) * 4, 2.6 + Math.sin(b) * 4, -Math.sin(a) * Math.cos(b) * 4);
    }, { color: (i) => (i % 3 ? [0.72, 0.72, 0.7] : [0.5, 0.5, 0.5]) });
  });
  site(74, -1, 12, (m, p) => {
    const c = [[-0.9, -0.9], [0.9, -0.9], [0, 0.9]];
    for (const [x, z] of c) kit.build.tube(rust, p(x, -0.5, z), p(x * 0.15, 18, z * 0.15), 0.07, 0.05, 5);
    for (let y = 1; y < 17; y += 1.6) {
      const k = 1 - (y / 18) * 0.85, k2 = 1 - ((y + 1.6) / 18) * 0.85;
      c.forEach(([x, z], i) => { const [nx, nz] = c[(i + 1) % 3]; kit.build.tube(rust, p(x * k, y, z * k), p(nx * k2, y + 1.6, nz * k2), 0.025, 0.025, 3, undefined, { cull: 250, shadow: false }); });
    }
    kit.build.tube(dark, p(0, 14, 0), p(0.9, 14.3, 0.3), 0.6, 0.05, 10);
    kit.build.box(beacon, m, 0, 18.2, 0, 0.3, 0.3, 0.3, undefined, { skip: '', shadow: false });
  });
  for (const s of [22, 27, 32, 47]) site(s, 1, 16, (m, p) => {
    const q = [p(-1.8, 0.8, 1), p(1.8, 0.8, 1), p(1.8, 2.3, -0.6), p(-1.8, 2.3, -0.6)];
    kit.build.quad(solar, q[0], q[1], q[2], q[3]);
    kit.build.quad(dark, q[1], q[0], q[3], q[2]);
    for (const x of [-1.5, 1.5]) kit.build.tube(dark, p(x, -0.3, -0.2), p(x, 1.6, -0.2), 0.06, 0.06, 5);
  });
}
