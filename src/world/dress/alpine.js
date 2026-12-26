// Kaltenpass: fir forest and rock, a snow shed, a road tunnel, a stone village, a high bridge and a valley run.
import * as THREE from 'three';
import { createKit, V } from '../props/kit.js';
import { rockFaces } from '../props/cliffs.js';
import { tunnel, gallery } from '../props/shells.js';
import { stoneBridge } from '../props/spans.js';
import { createArchitecture, terrace } from '../props/buildings.js';
import { Color } from 'three';
import { firs, scrub } from '../props/flora.js';
import { place } from '../props/models.js';
import { raceDay } from '../props/raceday.js';
import { band, within, steepness } from '../props/nature.js';

const STONE = new Color(1.7, 1.85, 2.1); // the scanned boulders are dark brown; granite is pale grey

export default async function alpine(ctx) {
  const kit = createKit(ctx);
  const { track, rand } = kit;
  const tunnels = kit.featureRuns('tunnel'), galleries = kit.featureRuns('gallery'), villages = kit.featureRuns('village');
  const roofed = [...tunnels, ...galleries];

  const faces = rockFaces(kit, { material: kit.mat('alpine_rock'), height: (q, rise) => Math.min(13, 2.5 + rise * 0.45), jag: 1.9 });
  const onRoofs = tunnels.flatMap(([a, b]) => tunnel(kit, a, b));
  for (const [a, b] of galleries) gallery(kit, a, b, -1);
  for (const [a, b] of kit.runs((q) => q.bridge)) stoneBridge(kit, a, b);
  ctx.progress?.(0.3);

  village(kit, villages);
  sheds(kit);
  cableCar(kit);
  ctx.progress?.(0.5);

  const inVillage = (s, out) => within(villages, s, out, 34, 20);
  const forest = band(kit, {
    density: 2.4, min: 4, max: 150, clear: 3.6, bias: 1.35, patch: 55, sink: 0.35,
    keep: (p, s, side, out) => !within(roofed, s, out, 42) && !inVillage(s, out) && !within([[0, 70], [track.finishS - 80, track.length]], s, out, 12) && steepness(kit, p.x, p.z) < 1.1,
    make: () => {
      const k = 0.5 + rand() * 0.75, t = 0.8 + rand() * 0.35;
      return { scale: k, scaleY: k * (0.85 + rand() * 0.45), color: [t, t * (0.95 + rand() * 0.1), t * 0.95] };
    },
  });
  const saplings = band(kit, {
    density: 0.25, min: 2.6, max: 22, clear: 2.6, sink: 0.15,
    keep: (p, s, side, out) => !within(roofed, s, out, 42) && !inVillage(s, out),
    make: () => ({ scale: 0.1 + rand() * 0.2, color: [1.15, 1.15, 1] }),
  });
  const above = onRoofs.map((p) => ({ x: p.x, y: p.y, z: p.z, yaw: rand() * 6, scale: 0.25 + rand() * 0.55 }));
  await firs(kit, forest.concat(saplings, above));
  ctx.progress?.(0.75);

  await scrub(kit, band(kit, {
    density: 0.5, min: 1.5, max: 30, clear: 1.5, patch: 18,
    keep: (p, s, side, out) => !within(roofed, s, out, 40) && !inVillage(s, out),
    make: () => ({ scale: 0.35 + rand() * 0.75, color: rand() < 0.2 ? [1.5, 1.1, 0.6] : [0.9, 1, 0.85] }),
  }));
  const rocky = (density, min, max, size, keep) => band(kit, {
    density, min, max, clear: min, sink: 0.25,
    keep: (p, s, side, out) => !within(roofed, s, out, 40) && !inVillage(s, out) && (!keep || keep(s)),
    make: () => ({ scale: size * (0.4 + rand() * rand() * 1.8), tilt: (rand() - 0.5) * 0.4 }),
  });
  await place(kit, 'boulder', rocky(0.09, 4.5, 60, 1.5), { near: 55, far: 420, tint: STONE });
  await place(kit, 'rock_slab', rocky(0.5, 1.3, 9, 3.5), { near: 30, far: 90, tint: STONE });
  await place(kit, 'rock_face_b', faces.flatMap((f) => f.brow.filter((_, i) => i % 5 === 2).map((b) => ({ x: b.back.x, y: b.back.y - 1.2, z: b.back.z, yaw: rand() * 6, scale: 0.7 + rand() * 1.2 }))), { near: 70, far: 500 });
  await place(kit, 'stump', rocky(0.015, 3, 14, 0.7), { near: 30, far: 90, tint: STONE });
  await place(kit, 'log', rocky(0.008, 2.5, 8, 1), { near: 35, far: 110, tint: STONE });
  ctx.progress?.(0.9);

  await raceDay(kit, { name: track.def.name, accent: '#d4451f' });
  kit.flush();
  return kit;
}

function chaletStyle(kit) {
  const r = kit.rand;
  const stone = kit.mat('stone_wall'), wood = kit.mat('wood_planks'), plaster = kit.mat('plaster');
  const upperWood = r() < 0.6;
  const timber = [[0.62, 0.42, 0.28], [0.45, 0.28, 0.18], [0.8, 0.56, 0.34]][Math.floor(r() * 3)];
  const trim = [[0.13, 0.075, 0.04], [0.2, 0.11, 0.05], [0.09, 0.055, 0.035]][Math.floor(r() * 3)];
  const shutter = [[0.3, 0.035, 0.025], [0.035, 0.13, 0.07], [0.04, 0.09, 0.18], [0.22, 0.12, 0.05]][Math.floor(r() * 4)];
  return {
    chalet: true, floors: r() < 0.35 ? 3 : 2, floorH: 2.8,
    wallMat: upperWood ? wood : plaster, wall: upperWood ? timber : [0.95, 0.9, 0.8],
    baseMat: upperWood && r() < 0.6 ? plaster : stone, base: upperWood && r() < 0.5 ? [0.92, 0.88, 0.8] : [1, 0.97, 0.92],
    gable: upperWood ? timber : [0.55, 0.36, 0.22], gableMat: wood,
    trim, shutter, roofMat: kit.mat('slate'), roofColor: r() < 0.75 ? [0.85, 0.85, 0.9] : [1, 0.62, 0.5],
    balcony: 0.85, flowers: 0.7,
  };
}

function village(kit, runs) {
  const arch = createArchitecture(kit);
  const { rand } = kit;
  const span = [runs[0][0], runs.at(-1)[1]], mid = runs[0][0] + (runs[0][1] - runs[0][0]) * 0.55;
  const make = () => ({ w: 6.5 + rand() * 4, depth: 6 + rand() * 3, style: chaletStyle(kit) });
  for (const side of [-1, 1]) {
    for (const [a, b] of kit.edgeRuns('house', side)) {
      terrace(kit, arch, a, b, side, make, { gap: 0.9, skip: (s) => side === -1 && Math.abs(s - mid) < 9 });
    }
    // barns and chalets behind the front row
    terrace(kit, arch, span[0] + 6, span[1], side, () => ({ w: 6 + rand() * 4, depth: 6, style: { ...chaletStyle(kit), balcony: 0.3, flowers: 0.2 } }), { out: 0.8, back: 13, gap: 7, detail: false });
  }
  // the square: fountain, then the church behind it
  const spot = (out) => { const p = kit.beside(mid, -1, out); p.y = kit.ground(p.x, p.z); return kit.matrix(p, kit.yawAt(mid, -1)); };
  arch.fountain(spot(3.6), kit.mat('stone_wall'));
  arch.church(spot(9), { wallMat: kit.mat('plaster'), roofMat: kit.mat('slate') });
  // a paved square under them
  const paving = kit.mat('cobble');
  const c = [kit.beside(mid - 9, -1, 0.9, -0.03), kit.beside(mid + 9, -1, 0.9, -0.03), kit.beside(mid + 9, -1, 10, -0.03), kit.beside(mid - 9, -1, 10, -0.03)];
  kit.build.quad(paving, c[0], c[1], c[2], c[3]);
}

// Hay barns standing in the meadows.
function sheds(kit) {
  const arch = createArchitecture(kit);
  const { rand, track } = kit;
  const wood = kit.mat('wood_planks'), roof = kit.mat('slate');
  for (const q of track.sections.filter((t) => t.tag === 'valley' || t.tag === 'overlook' || t.tag === 'landing' || t.tag === 'runout')) {
    for (let s = q.s0 + 30; s < q.s1; s += 70) {
      const side = rand() < 0.5 ? -1 : 1, p = kit.beside(s, side, 11 + rand() * 14);
      if (kit.clearance(p.x, p.z).dist < 8 || steepness(kit, p.x, p.z, 3) > 0.45) continue;
      p.y = kit.ground(p.x, p.z) - 0.2;
      arch.house(kit.matrix(p, kit.yawAt(s, side) + rand()), 6 + rand() * 2, 5, {
        chalet: true, floors: 1, floorH: 2.6, wallMat: wood, wall: [0.45, 0.3, 0.2], trim: [0.16, 0.1, 0.06], shutter: null, roofMat: roof, roofColor: [0.8, 0.75, 0.7],
      }, { detail: false });
    }
  }
}

// A chair lift climbing the mountainside over the valley run.
function cableCar(kit) {
  const q = kit.track.sections.find((t) => t.tag === 'valley');
  if (!q) return;
  const steel = kit.plain('alu', { color: 0xaab0b6, metalness: 0.85, roughness: 0.35 });
  const dark = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  const red = kit.plain('paint', { roughness: 0.62 });
  const s = q.s0 + 70, F = kit.track.frame(s);
  const across = V(F.rx, 0, F.rz).normalize(), along = V(F.tx, 0, F.tz).normalize(), c = V(F.x, F.y, F.z);
  const pylons = [];
  for (let d = -170; d <= 170; d += 68) {
    const p = c.clone().addScaledVector(across, d).addScaledVector(along, d * 0.35);
    if (kit.clearance(p.x, p.z).dist < 9) continue;
    const g = kit.ground(p.x, p.z);
    const top = V(p.x, Math.max(g + 12, c.y + 17 - d * 0.16), p.z);
    kit.build.tube(steel, V(p.x, g - 1, p.z), top, 0.55, 0.28, 8);
    kit.build.tube(dark, top.clone().addScaledVector(along, -1.8), top.clone().addScaledVector(along, 1.8), 0.14, 0.14, 4);
    pylons.push(top);
  }
  for (let i = 1; i < pylons.length; i++) for (const side of [-1.6, 1.6]) {
    const a = pylons[i - 1].clone().addScaledVector(along, side), b = pylons[i].clone().addScaledVector(along, side);
    kit.build.tube(dark, a, b, 0.04, 0.04, 3, undefined, { shadow: false });
    const mid = a.clone().lerp(b, 0.35 + (side > 0 ? 0.3 : 0));
    const hang = mid.clone().setY(mid.y - 2.6);
    kit.build.tube(dark, mid, hang, 0.05, 0.05, 4);
    const m = new THREE.Matrix4().makeTranslation(hang.x, hang.y, hang.z);
    kit.build.box(red, m, 0, -0.9, 0, 1.6, 1.9, 1.4, [0.45, 0.04, 0.02], { skip: '' });
    kit.build.box(dark, m, 0, -0.7, 0, 1.64, 0.8, 1.44, undefined, { skip: 'bt' });
  }
}
