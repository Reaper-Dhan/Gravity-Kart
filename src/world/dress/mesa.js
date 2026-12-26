// Dry Creek Mesa: banded cliffs and slot canyons, a rock arch, timber trestles, jumps, mine relics and a ghost town.
import * as THREE from 'three';
import { createKit, V } from '../props/kit.js';
import { rockFaces } from '../props/cliffs.js';
import { trestle, jumpRamp, rockArch } from '../props/spans.js';
import { createArchitecture, terrace } from '../props/buildings.js';
import { saguaros, junipers, scrub, deadTrees } from '../props/flora.js';
import { place } from '../props/models.js';
import { scatter } from '../props/scatter.js';
import { raceDay } from '../props/raceday.js';
import { band, within, steepness } from '../props/nature.js';
import { noise2, fbm2 } from '../../core/math.js';

// sandstone beds, by height
const BEDS = [[1.05, 0.72, 0.55], [0.82, 0.45, 0.32], [1.15, 0.92, 0.74], [0.92, 0.55, 0.38], [0.66, 0.36, 0.28], [1.1, 0.68, 0.45]];
const strata = (y) => {
  const t = y / 2.3 + noise2(y / 7, 0.5, 9), i = Math.floor(t), f = t - i;
  const a = BEDS[((i % BEDS.length) + BEDS.length) % BEDS.length], b = BEDS[(((i + 1) % BEDS.length) + BEDS.length) % BEDS.length];
  const k = Math.max(0, f * 4 - 3);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};

export default async function mesa(ctx) {
  const kit = createKit(ctx);
  const { track, rand } = kit;
  const rock = kit.mat('red_rock');
  const bridges = kit.runs((q) => q.bridge), ghosts = kit.featureRuns('ghosttown');

  const faces = rockFaces(kit, {
    material: rock, strata: true, jag: 2.4, lean: 1.8, color: strata,
    height: (q, rise) => (q.tag === 'slot' || (q.left === 'rock' && q.right === 'rock') ? 19 : Math.min(17, 3 + rise * 0.55)),
  });
  for (const [a, b] of bridges) trestle(kit, a, b);
  for (const q of track.sections) if (q.kick && track.sections[q.index + 1]?.gap) jumpRamp(kit, q);
  for (const [a, b] of kit.featureRuns('arch')) rockArch(kit, a + (b - a) * 0.6, rock, strata);
  ctx.progress?.(0.3);

  ghostTown(kit, ghosts);
  mine(kit);
  hoodoos(kit, rock);
  ctx.progress?.(0.45);

  const busy = (p, s, side, out) => !within(ghosts, s, out, 16) && !within(bridges, s, out, 9);
  const dry = (density, min, max, patch, make, extra) => band(kit, {
    density, min, max, clear: min, patch, keep: (p, s, side, out) => busy(p, s, side, out) && steepness(kit, p.x, p.z) < 0.9 && (!extra || extra(s, out)), make,
  });
  await saguaros(kit, dry(0.05, 5, 90, 40, () => ({ scale: 0.45 + rand() * 0.6 }), (s) => s > 80));
  await junipers(kit, dry(0.1, 5, 110, 50, () => ({ scale: 0.6 + rand() * 0.9, color: [0.85, 0.9, 0.8] })));
  await scrub(kit, dry(1.1, 1.5, 45, 16, () => ({ scale: 0.25 + rand() * rand() * 0.9, color: rand() < 0.45 ? [2.1, 1.45, 0.75] : [1.15, 1.2, 1.05] })));
  deadTrees(kit, dry(0.02, 4, 40, 30, () => ({ scale: 0.4 + rand() * 0.5 })), { tint: 0xb9a898 });
  // the first bend looks straight across open dunes: break them up with brush and stones
  const opening = (density, min, max, patch, make) => band(kit, {
    from: 0, to: 520, density, min, max, clear: min, patch, sink: 0.15,
    keep: (p, s, side, out) => busy(p, s, side, out) && steepness(kit, p.x, p.z) < 0.9, make,
  });
  await scrub(kit, opening(1.3, 3, 90, 20, () => ({ scale: 0.5 + rand() * 1.1, color: rand() < 0.5 ? [2.1, 1.5, 0.8] : [1.3, 1.35, 1.1] })));
  await place(kit, 'boulder_desert', opening(0.22, 5, 90, 25, () => ({ scale: 0.3 + rand() * rand() * 1.8, yaw: rand() * 6, color: [2.0, 1.25, 0.85] })), { near: 40, far: 300 });
  ctx.progress?.(0.65);

  const red = [2.0, 1.2, 0.8];
  const stones = (density, min, max, size) => band(kit, {
    density, min, max, clear: min, sink: 0.2,
    keep: busy, make: () => ({ scale: size * (0.35 + rand() * rand() * 2), tilt: (rand() - 0.5) * 0.4, color: red }),
  });
  await place(kit, 'boulder_desert', stones(0.12, 3.5, 55, 1.2), { near: 50, far: 380 });
  await place(kit, 'rock_slab', stones(0.6, 1.3, 9, 3), { near: 30, far: 80 });
  await place(kit, 'rock_face', faces.flatMap((f) => f.foot.filter((_, i) => i % 9 === 4).map((b) => {
    const F = track.frame(b.s), k = 0.25 + rand() * 0.25;
    return { x: b.p.x + F.rx * f.side * (1.2 + k * 2), y: b.p.y - 0.5, z: b.p.z + F.rz * f.side * (1.2 + k * 2), yaw: rand() * 6, scale: k, color: red };
  }).filter((it) => kit.clearance(it.x, it.z).dist > 0.7 + it.scale * 2.4)), { near: 60, far: 300 });
  await place(kit, 'cliff_desert', band(kit, {
    density: 0.022, min: 26, max: 120, clear: 22, sink: 1.2, patch: 80,
    keep: (p, s) => !within(bridges, s, 30, 40),
    make: (p) => { // an outcrop with a hollow underside: bed it on the lowest ground it covers
      const scale = 1.2 + rand() * 2.4, r = scale * 3.5;
      const low = Math.min(p.y, ...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([x, z]) => kit.ground(p.x + x, p.z + z)));
      return { y: low - scale * 0.7, scale, color: [1.9, 1.2, 0.85] };
    },
  }), { near: 90, far: 800 });
  ctx.progress?.(0.9);

  await raceDay(kit, { name: track.def.name, accent: '#e07a1f', people: ghosts.map(([a, b]) => ({ from: a, to: b, side: -1, count: 24, out: 1.2, deep: 1.2 })) });
  kit.flush();
  return kit;
}

function ghostTown(kit, runs) {
  const arch = createArchitecture(kit);
  const { rand } = kit;
  const wood = kit.mat('wood_planks'), paint = arch.paint;
  const names = ['SALOON', 'GENERAL STORE', 'ASSAY OFFICE', 'HOTEL', 'BLACKSMITH', 'BANK', 'LIVERY', 'SHERIFF', 'BARBER', 'DRY GOODS'];
  const sign = names.map((name) => kit.plain(`sign-${name}`, {
    map: kit.canvasTexture(512, 112, (g, w, h) => {
      g.fillStyle = '#c9b48a'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#4a2414'; g.font = 'bold 66px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, w / 2, h / 2 + 3, w - 40);
      g.strokeStyle = '#4a2414'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
      for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(90,60,35,${Math.random() * 0.3})`; g.fillRect(Math.random() * w, Math.random() * h, 6, 2); }
    }), roughness: 0.9,
  }));
  let n = 0;
  const tones = [[0.75, 0.55, 0.38], [0.5, 0.36, 0.26], [0.85, 0.68, 0.5], [0.62, 0.3, 0.2], [0.55, 0.55, 0.5]];
  for (const [a, b] of runs) for (const side of [-1, 1]) {
    terrace(kit, arch, a + 4, b - 4, side, () => {
      const tone = tones[Math.floor(rand() * tones.length)];
      return { w: 6 + rand() * 3, depth: 6, style: { floors: rand() < 0.5 ? 2 : 1, floorH: 3, wall: tone, wallMat: wood, trim: [0.55, 0.45, 0.32], shutter: rand() < 0.5 ? [0.18, 0.12, 0.07] : null, roofMat: kit.mat('rusty_metal'), roofColor: [0.8, 0.7, 0.62] } };
    }, {
      back: 2.6, gap: 1.6,
      onHouse: (m, w, depth, H) => {
        const p = (x, y, z) => V(x, y, z).applyMatrix4(m), tone = tones[n % tones.length];
        // false front, sign, porch roof and boardwalk
        kit.build.box(wood, m, 0, H + 0.85, -0.08, w, 1.7, 0.14, tone, { skip: 'b' });
        kit.build.box(paint, m, 0, H + 1.78, -0.02, w + 0.3, 0.16, 0.3, [0.4, 0.3, 0.2], { skip: '' });
        kit.build.quad(sign[n % sign.length], p(-w * 0.4, H + 0.35, 0.02), p(w * 0.4, H + 0.35, 0.02), p(w * 0.4, H + 1.35, 0.02), p(-w * 0.4, H + 1.35, 0.02), undefined, { uv: [0, 0, 1, 0, 1, 1, 0, 1] });
        kit.build.box(wood, m, 0, 2.75, 0.8, w, 0.12, 1.7, [0.55, 0.42, 0.3], { skip: '' });
        for (let x = -w / 2 + 0.15; x <= w / 2; x += (w - 0.3) / 3) kit.build.box(wood, m, x, 1.3, 1.55, 0.13, 2.85, 0.13, [0.6, 0.45, 0.3]);
        kit.build.box(wood, m, 0, -0.12, 0.9, w, 0.3, 1.8, [0.7, 0.55, 0.4], { skip: '' });
        n++;
      },
    });
  }
  // the water tower at the end of the street
  const s = runs[0][0] + 45, p = kit.beside(s, 1, 17);
  if (kit.clearance(p.x, p.z).dist > 6) {
    p.y = kit.ground(p.x, p.z);
    const m = kit.matrix(p, kit.yawAt(s)), q = (x, y, z) => V(x, y, z).applyMatrix4(m);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      kit.build.tube(wood, q(x * 2.6, -0.5, z * 2.6), q(x * 1.9, 9, z * 1.9), 0.2, 0.18, 4, [0.6, 0.45, 0.3]);
      kit.build.tube(wood, q(x * 2.45, 1.5, z * 2.45), q(-x * 2.1, 6, z * 2.2), 0.09, 0.09, 4, [0.5, 0.4, 0.28]);
    }
    kit.build.tube(wood, q(0, 9, 0), q(0, 12.8, 0), 2.5, 2.4, 16, [0.72, 0.55, 0.4]);
    kit.build.tube(kit.mat('rusty_metal'), q(0, 12.8, 0), q(0, 14.4, 0), 2.7, 0.1, 16);
    for (const y of [9.5, 10.9, 12.3]) kit.build.tube(kit.mat('rusty_metal'), q(0, y, 0), q(0, y + 0.14, 0), 2.55, 2.55, 16);
  }
}

// An old mine: headframe, ore carts and a narrow-gauge line beside the start.
function mine(kit) {
  const wood = kit.mat('wood_planks'), rust = kit.mat('rusty_metal'), { rand } = kit;
  const tone = [0.6, 0.46, 0.32];
  const headframe = (s, side, out) => {
    const p = kit.beside(s, side, out);
    if (kit.clearance(p.x, p.z).dist < out - 3) return;
    p.y = kit.ground(p.x, p.z) - 0.3;
    const m = kit.matrix(p, kit.yawAt(s, side)), q = (x, y, z) => V(x, y, z).applyMatrix4(m);
    for (const x of [-1.6, 1.6]) {
      kit.build.tube(wood, q(x * 1.5, 0, 1.5), q(x * 0.6, 11, 0), 0.22, 0.2, 4, tone);
      kit.build.tube(wood, q(x * 1.5, 0, -4.5), q(x * 0.6, 11, 0), 0.22, 0.2, 4, tone);
      kit.build.tube(wood, q(x * 1.2, 4, 0.9), q(x * 1.15, 4, -2.8), 0.12, 0.12, 4, tone);
    }
    for (const y of [4, 8]) kit.build.tube(wood, q(-1.5, y, 0.5), q(1.5, y, 0.5), 0.14, 0.14, 4, tone);
    kit.build.tube(wood, q(-1.2, 11, 0), q(1.2, 11, 0), 0.18, 0.18, 4, tone);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2;
      kit.build.tube(rust, q(0, 11 + Math.sin(a) * 1.2, Math.cos(a) * 1.2), q(0, 11 + Math.sin(b) * 1.2, Math.cos(b) * 1.2), 0.08, 0.08, 4);
      if (i % 4 === 0) kit.build.tube(rust, q(0, 11, 0), q(0, 11 + Math.sin(a) * 1.2, Math.cos(a) * 1.2), 0.05, 0.05, 4);
    }
    kit.build.tube(rust, q(0, 11, 1.2), q(0, 0.4, 1.2), 0.02, 0.02, 3);
    kit.build.box(wood, m, 3.6, 1.5, -2, 3.4, 3.2, 4, [0.55, 0.4, 0.28]);
    kit.build.box(rust, m, 3.6, 3.2, -2, 3.8, 0.12, 4.4, [0.8, 0.7, 0.6], { skip: '' });
  };
  headframe(62, -1, 14);
  const bowl = kit.track.sections.find((q) => q.tag === 'bowl');
  if (bowl) headframe(bowl.s1 + 40, -1, 13);

  // rails on sleepers with ore carts
  for (const [from, to] of [[12, 88], [kit.track.sections.at(-2).s0, kit.track.sections.at(-2).s1]]) {
    let prev = null;
    for (let s = from; s <= to; s += 1.2) {
      const p = kit.beside(s, 1, 5.5);
      if (kit.clearance(p.x, p.z).dist < 4) { prev = null; continue; }
      p.y = kit.ground(p.x, p.z) + 0.04;
      const yaw = kit.yawAt(s), m = kit.matrix(p, yaw);
      kit.build.box(wood, m, 0, 0, 0, 1.5, 0.12, 0.26, [0.45, 0.32, 0.22], { cull: 170, shadow: false });
      const rails = [-0.45, 0.45].map((x) => V(x, 0.13, 0).applyMatrix4(m));
      if (prev) rails.forEach((r, i) => kit.build.tube(rust, prev[i], r, 0.045, 0.045, 4, undefined, { cull: 220, shadow: false }));
      prev = rails;
      if (rand() < 0.045) {
        const P = (x, y, z) => V(x, y, z).applyMatrix4(m);
        const lo = [P(-0.45, 0.45, -0.7), P(0.45, 0.45, -0.7), P(0.45, 0.45, 0.7), P(-0.45, 0.45, 0.7)];
        const hi = [P(-0.72, 1.25, -0.95), P(0.72, 1.25, -0.95), P(0.72, 1.25, 0.95), P(-0.72, 1.25, 0.95)];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          kit.build.quad(rust, lo[j], lo[i], hi[i], hi[j]); kit.build.quad(rust, lo[i], lo[j], hi[j], hi[i], [0.3, 0.25, 0.22]);
        }
        kit.build.quad(rust, lo[0], lo[1], lo[2], lo[3]);
        for (const x of [-0.45, 0.45]) for (const z of [-0.45, 0.45]) kit.build.tube(rust, P(x - 0.06, 0.34, z), P(x + 0.06, 0.34, z), 0.22, 0.22, 10);
      }
    }
  }
}

// Standing stone spires: stacked rounded beds with harder caps.
function hoodoos(kit, material) {
  const { rand } = kit;
  const shape = (seed, sides, rows) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, sides, rows, false).translate(0, 0.5, 0);
    const p = g.attributes.position, color = [], uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), r0 = Math.hypot(p.getX(i), p.getZ(i));
      const bed = noise2(y * 9, seed, 3), cap = y > 0.84 && y < 0.99 ? 0.45 : 0;
      const k = r0 * (1.5 - y * 0.95 + bed * 0.28 + cap + fbm2(a * 1.3 + seed, y * 6, 5, 3) * 0.5);
      p.setXYZ(i, Math.cos(a) * k, y * 9, Math.sin(a) * k);
      color.push(...strata(y * 14 + seed * 3));
      uv.setXY(i, uv.getX(i) * 8, y * 9);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.computeVertexNormals();
    return kit.own(g);
  };
  const items = band(kit, {
    density: 0.035, min: 14, max: 110, clear: 12, sink: 0.6, patch: 70,
    // foot on the lowest ground round its base, well sunk: a pillar showing daylight underneath is obvious
    make: (p) => {
      const scale = 0.6 + rand() * 1.1, r = scale * 2;
      const low = Math.min(p.y, ...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([x, z]) => kit.ground(p.x + x, p.z + z)));
      return { y: low - 1.4, scale, scaleY: 0.6 + rand() * 1.4 };
    },
  });
  for (let v = 0; v < 3; v++) {
    scatter(kit, [
      { far: 110, castShadow: true, parts: [{ geometry: shape(v * 7 + 1, 18, 22), material }] },
      { far: 700, flat: 190, parts: [{ geometry: shape(v * 7 + 1, 8, 9), material }] },
    ], items.filter((_, i) => i % 3 === v));
  }
}
