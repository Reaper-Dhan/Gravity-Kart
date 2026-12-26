// The quay: stone edge, bollards and chains, moored boats, jetties, cranes and harbour lamps.
import { V } from './kit.js';
import { halos } from './effects.js';
import { place } from './models.js';
import { fbm2 } from '../../core/math.js';

export async function harbour(kit, glows) {
  const { ctx, track, rand } = kit;
  const runs = kit.featureRuns('quay');
  if (!runs.length) return halos(kit, glows);
  const from = runs[0][0], to = runs.at(-1)[1];
  let low = Infinity;
  for (let s = from; s < to; s += 4) low = Math.min(low, track.frame(s).y);
  const sea = ctx.water?.y ?? low - 3.6;
  const stone = kit.mat('stone_wall'), cope = kit.mat('concrete'), wood = kit.mat('wood_planks');
  const iron = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  const paint = kit.plain('paint', { roughness: 0.62 });
  const glow = kit.plain('lamp-glow', { color: 0x2a2418, emissive: 0xffc270, emissiveIntensity: 4 });
  const side = -1; // the sea lies to the left

  // the quay wall down into the water, with a coping
  for (let s = from; s < to; s += 4) {
    const e = Math.min(to, s + 4), P = (at, out, y) => kit.beside(at, side, out).setY(y);
    const y0 = kit.at(s).y, y1 = kit.at(e).y;
    kit.build.quad(stone, P(e, 3.4, sea - 2), P(s, 3.4, sea - 2), P(s, 3.4, y0 - 0.25), P(e, 3.4, y1 - 0.25), [0.6, 0.6, 0.62]);
    kit.build.quad(cope, P(e, 3.5, y1 - 0.02), P(s, 3.5, y0 - 0.02), P(s, 1.0, y0 - 0.02), P(e, 1.0, y1 - 0.02), [0.75, 0.74, 0.72]);
    kit.build.quad(cope, P(e, 3.5, y1 - 0.3), P(s, 3.5, y0 - 0.3), P(s, 3.5, y0 - 0.02), P(e, 3.5, y1 - 0.02), [0.6, 0.6, 0.58]);
  }
  for (let s = from + 3; s < to - 6; s += 6) {
    const p = kit.beside(s, side, 2.7), q = kit.beside(s + 6, side, 2.7);
    kit.build.tube(iron, p, p.clone().setY(p.y + 0.55), 0.2, 0.13, 8);
    kit.build.tube(iron, p.clone().setY(p.y + 0.55), p.clone().setY(p.y + 0.72), 0.23, 0.15, 8);
    const a = p.clone().setY(p.y + 0.45), b = q.clone().setY(q.y + 0.45), mid = a.clone().lerp(b, 0.5).add(V(0, -0.22, 0));
    kit.build.tube(iron, a, mid, 0.025, 0.025, 3, undefined, { cull: 120, shadow: false });
    kit.build.tube(iron, mid, b, 0.025, 0.025, 3, undefined, { cull: 120, shadow: false });
  }
  for (let s = from + 8; s < to - 5; s += 22) {
    const foot = kit.beside(s, side, 1.6), head = foot.clone().setY(foot.y + 5.2);
    kit.build.tube(iron, foot, head, 0.09, 0.05, 8);
    kit.build.box(glow, kit.matrix(head, kit.yawAt(s)), 0, 0.15, 0, 0.3, 0.36, 0.3, undefined, { skip: '', shadow: false });
    kit.build.tube(iron, head.clone().setY(head.y + 0.34), head.clone().setY(head.y + 0.55), 0.3, 0.02, 6);
    glows.push({ at: [head.x, head.y + 0.15, head.z], size: 3.4, tint: [1, 0.66, 0.32] });
    ctx.light({ position: head, color: 0xffa94d, intensity: 70, distance: 28, decay: 2 });
  }
  const hulls = [[0.05, 0.1, 0.22], [0.42, 0.04, 0.02], [0.6, 0.58, 0.52], [0.03, 0.18, 0.16], [0.5, 0.32, 0.03]];
  for (let s = from + 10; s < to - 10; s += 13 + rand() * 9) {
    const p = kit.beside(s, side, 7 + rand() * 9);
    if (kit.clearance(p.x, p.z).dist < 5) continue;
    p.y = sea;
    boat(kit, kit.matrix(p, kit.yawAt(s) + (rand() - 0.5) * 0.5 + (rand() < 0.5 ? Math.PI : 0)), 5 + rand() * 6, hulls[Math.floor(rand() * hulls.length)], glows);
  }
  // wooden jetties
  for (let s = from + 40; s < to - 30; s += 75) {
    const m = kit.matrix(kit.beside(s, side, 3.4).setY(sea + 0.9), kit.yawAt(s, side));
    kit.build.box(wood, m, 0, 0, -9, 2.2, 0.25, 18, [0.7, 0.55, 0.42], { skip: '' });
    for (let z = -2; z > -18; z -= 4) for (const x of [-1, 1]) kit.build.box(wood, m, x, -1.2, z, 0.24, 2.8, 0.24, [0.45, 0.34, 0.26]);
  }
  for (let s = from + 60; s < to; s += 130) {
    const p = kit.beside(s, side, 40 + rand() * 12);
    if (kit.clearance(p.x, p.z).dist > 25) crane(kit, kit.matrix(p.setY(sea), kit.yawAt(s, -side) + rand()), glows);
  }
  // cargo on the coping
  const cargo = [];
  for (let s = from + 6; s < to - 8; s += 3) {
    if (fbm2(s / 17, 0.3, 5, 3) < 0.05) continue;
    const p = kit.beside(s + rand(), side, 1.25 + rand() * 0.7);
    cargo.push({ x: p.x, y: p.y, z: p.z, yaw: rand() * 6, scale: 0.9 + rand() * 0.3, color: [0.8 + rand() * 0.3, 0.8, 0.75] });
  }
  await place(kit, 'barrel', cargo.filter((_, i) => i % 3 === 0), { near: 40, far: 200 });
  await place(kit, 'crate', cargo.filter((_, i) => i % 3 !== 0), { near: 40, far: 200 });
  await place(kit, 'buoy', [0.2, 0.45, 0.7, 0.95].map((t) => {
    const p = kit.beside(from + (to - from) * t, side, 45 + rand() * 30);
    return { x: p.x, y: sea - 0.3, z: p.z, scale: 0.55 };
  }), { near: 80, far: 500 });
  // the breakwater light across the basin
  const far = kit.beside(from + (to - from) * 0.6, side, 190).setY(sea);
  const m = kit.matrix(far, 0);
  kit.build.box(stone, m, 0, 1, 0, 40, 3, 8, [0.5, 0.5, 0.52]);
  kit.build.tube(paint, far.clone().add(V(0, 2.5, 0)), far.clone().add(V(0, 16, 0)), 2.4, 1.5, 16, [0.7, 0.68, 0.64]);
  kit.build.box(glow, m, 0, 17, 0, 2, 2, 2, undefined, { skip: '', shadow: false });
  kit.build.tube(iron, far.clone().add(V(0, 18, 0)), far.clone().add(V(0, 20, 0)), 2, 0.1, 8);
  glows.push({ at: [far.x, far.y + 17, far.z], size: 16, tint: [1, 0.85, 0.6] });
  // the far shore of the bay: a string of town lights rising into the hills
  for (let s = from - 200; s < to; s += 3.2) {
    const p = kit.beside(Math.max(from, s), side, 520 + rand() * 160);
    const rise = rand() ** 3 * 55;
    p.x += (rand() - 0.5) * 40 + (s < from ? (s - from) * track.frame(from).tx : 0);
    p.z += (rand() - 0.5) * 40 + (s < from ? (s - from) * track.frame(from).tz : 0);
    const cold = rand() < 0.15;
    glows.push({ at: [p.x, sea + 2 + rise, p.z], size: 2.5 + rand() * 4, tint: cold ? [0.6, 0.75, 1] : [1, 0.62 + rand() * 0.2, 0.3] });
  }
  halos(kit, glows, 1.5);
}

function boat(kit, m, len, hull, glows) {
  const paint = kit.plain('paint', { roughness: 0.62 }), wood = kit.mat('wood_planks');
  const iron = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  const beam = len * 0.3, N = 14;
  // hull: cross-sections shrinking to a raked bow
  const section = (i, j) => {
    const t = i / N, a = (j / 10) * Math.PI;
    const w = (beam / 2) * Math.max(0, Math.sin(Math.PI * (0.18 + 0.82 * t))) ** 0.6 + 0.04;
    const sheer = 0.85 + 0.45 * (t - 0.45) ** 2;
    return V(-Math.cos(a) * w, sheer - Math.max(0, Math.sin(a)) ** 0.7 * (sheer + 0.35), (t - 0.5) * len).applyMatrix4(m);
  };
  kit.build.grid(paint, 10, N, (j, i) => section(i, j), { color: (j) => (j < 2 || j > 8 ? [0.62, 0.6, 0.55] : hull), cull: 500 });
  for (let i = 0; i < N; i++) kit.build.quad(wood, section(i, 10), section(i, 0), section(i + 1, 0), section(i + 1, 10), [0.55, 0.42, 0.3], { cull: 500 });
  kit.build.quad(paint, section(0, 0), section(0, 3), section(0, 7), section(0, 10), hull);
  const p = (x, y, z) => V(x, y, z).applyMatrix4(m);
  if (len > 7.5) {
    kit.build.box(paint, m, 0, 1.6, -len * 0.16, beam * 0.55, 1.3, len * 0.22, [0.65, 0.63, 0.58]);
    kit.build.box(iron, m, 0, 1.85, -len * 0.16, beam * 0.57, 0.45, len * 0.23, undefined, { skip: 'bt' });
  }
  kit.build.tube(iron, p(0, 0.8, len * 0.12), p(0, len * 0.75, len * 0.12), 0.06, 0.04, 6, undefined, { cull: 300 });
  for (const z of [0.48, -0.46]) kit.build.tube(iron, p(0, len * 0.68, len * 0.12), p(0, 1.2, len * z), 0.012, 0.012, 3, undefined, { cull: 150, shadow: false });
  // deck lantern and portholes, or a dark hull is lost on black water
  const lamp = p(0, 2.4, -len * 0.16);
  const glass = kit.plain('window-warm', { color: 0x201408, emissive: 0xffc878, emissiveIntensity: 1.6 });
  for (const x of [-1, 1]) for (const z of [-0.2, -0.12]) kit.build.box(glass, m, x * beam * 0.29, 1.75, len * z, 0.03, 0.22, 0.32, undefined, { skip: '', shadow: false });
  glows.push({ at: [lamp.x, lamp.y, lamp.z], size: 2, tint: [1, 0.7, 0.35] });
  const tip = p(0, len * 0.75 + 0.1, len * 0.12);
  glows.push({ at: [tip.x, tip.y, tip.z], size: 0.9, tint: [0.9, 0.95, 1] });
}

function crane(kit, m, glows) {
  const rust = kit.mat('rusty_metal'), tone = [0.9, 0.6, 0.25];
  const p = (x, y, z) => V(x, y, z).applyMatrix4(m);
  const lattice = (a, b, size) => {
    const dir = b.clone().sub(a), len = dir.length();
    dir.normalize();
    const x = V(0, 0, 1).cross(dir).normalize(), z = dir.clone().cross(x);
    const c = (i, t, k) => a.clone().addScaledVector(dir, t).addScaledVector(x, (i === 1 || i === 2 ? 1 : -1) * size * k / 2).addScaledVector(z, (i > 1 ? 1 : -1) * size * k / 2);
    const n = Math.round(len / 2.6);
    for (let i = 0; i < 4; i++) kit.build.tube(rust, c(i, 0, 1), c(i, len, 0.6), 0.14, 0.11, 4, tone, { cull: 700 });
    for (let j = 0; j < n; j++) for (let i = 0; i < 4; i++) kit.build.tube(rust, c(i, (len * j) / n, 1 - (0.4 * j) / n), c((i + 1) % 4, (len * (j + 1)) / n, 1 - (0.4 * (j + 1)) / n), 0.06, 0.06, 3, tone, { cull: 400, shadow: false });
  };
  kit.build.box(kit.mat('concrete'), m, 0, 0.6, 0, 8, 2.4, 8, [0.6, 0.6, 0.6]);
  lattice(p(0, 1.8, 0), p(0, 24, 0), 3);
  lattice(p(0, 23, 0), p(0, 34, -20), 1.8);
  lattice(p(0, 23, 0), p(0, 26, 8), 1.6);
  kit.build.box(rust, m, 0, 25.2, 8.5, 3, 2.4, 2.4, [0.4, 0.3, 0.24], { skip: '' });
  kit.build.box(rust, m, 0, 24.6, 1.8, 2.4, 2.4, 2.4, tone, { skip: '' });
  kit.build.tube(rust, p(0, 34, -20), p(0, 8, -20), 0.04, 0.04, 3, [0.2, 0.2, 0.2]);
  const tip = p(0, 34.4, -20);
  glows.push({ at: [tip.x, tip.y, tip.z], size: 2.4, tint: [1, 0.1, 0.05] });
}
