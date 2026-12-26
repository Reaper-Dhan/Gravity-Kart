// Vegetation: firs, dead trees, scrub, junipers and saguaros, all instanced with levels of detail.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { scatter } from './scatter.js';

const UP = new THREE.Vector3(0, 1, 0);

// Cards of leaves seen from both sides must keep their painted normal on the back face.
export function leafMaterial(kit, map, extra) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.86, ...extra });
  m.defines = { STANDARD: '', GK_LEAF: '1.0' }; // light comes through, see atmosphere.js
  m.onBeforeCompile = (sh) => {
    // wind: the whole plant leans with the gusts, and every spray of leaves trembles on its own
    sh.uniforms.gkTime = kit.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float gkTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 root = instanceMatrix[3].xz;
  float gust = sin(gkTime * 0.9 + root.x * 0.05 + root.y * 0.04) * 0.6 + sin(gkTime * 2.1 + root.x * 0.31) * 0.25 + 0.35;
  float up = max(position.y, 0.0);
  transformed.xz += vec2(0.8, 0.6) * gust * up * up * 0.0011;
  float limb = min(length(position.xz), 3.0) / 3.0;
  transformed += vec3(0.6, 1.0, 0.5) * sin(gkTime * 3.7 + dot(position, vec3(2.1, 1.3, 1.7)) + root.x) * 0.035 * limb;
}
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      normal = normalize(vNormal);
      // a normal pointing away from the eye makes the surface mirror the sky: whole trees turn white
      vec3 toEye = normalize(vViewPosition);
      normal = normalize(normal - 2.0 * min(dot(normal, toEye), 0.0) * toEye);`)
      // no gloss: grazing light on flat cards otherwise turns whole trees white
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.specularColor = material.specularColorBlended = vec3(0.0); material.specularF90 = 0.0;`);
  };
  m.customProgramCacheKey = () => 'leaf';
  return kit.own(m);
}

function geometryOf({ pos, nrm, uv, col, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
const soup = () => ({ pos: [], nrm: [], uv: [], col: [], idx: [] });

// A drooping card from the trunk outwards; segs rows along its length.
function bough(out, rnd, y, angle, length, width, segs, droop) {
  const base = out.pos.length / 3, dx = Math.cos(angle), dz = Math.sin(angle);
  const roll = (rnd() - 0.5) * 1.5; // tipped over, so a tree never thins to lines seen from road height
  for (let j = 0; j <= segs; j++) {
    const t = j / segs, r = length * t, sag = -droop * length * (t * t * 1.3 - t * t * t * 0.55);
    for (const side of [-1, 0, 1]) {
      if (side === 0 && segs < 2) continue;
      const w = (side * width) / 2, fold = side === 0 ? 0.07 * length : 0;
      out.pos.push(dx * r - dz * w * Math.cos(roll), y + sag + fold + w * Math.sin(roll) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(t, 0.85))), dz * r + dx * w * Math.cos(roll));
      const n = new THREE.Vector3(dx * (0.45 + t * 0.5) - dz * side * 0.35, 0.75, dz * (0.45 + t * 0.5) + dx * side * 0.35).normalize();
      out.nrm.push(n.x, n.y, n.z);
      out.uv.push(0.5 + side / 2, t);
      const c = 0.42 + 0.62 * t + rnd() * 0.12;
      out.col.push(c, c, c);
    }
  }
  const n = segs < 2 ? 2 : 3;
  for (let j = 0; j < segs; j++) for (let i = 0; i < n - 1; i++) {
    const a = base + j * n + i;
    out.idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
}

function trunk(height, radius, sides, color = [1, 1, 1], segs = 3) {
  const g = new THREE.CylinderGeometry(radius * 0.16, radius, height, sides, segs, true);
  g.translate(0, height / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * radius * 6, uv.getY(i) * height);
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: uv.count }, () => color).flat(), 3));
  return g;
}

function crossCards(width, height, count, shade = 1) {
  const out = soup();
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI, dx = Math.cos(a) * width / 2, dz = Math.sin(a) * width / 2, base = out.pos.length / 3;
    for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      out.pos.push(dx * s, height * y, dz * s);
      const n = new THREE.Vector3(dx * s, width * 0.55, dz * s).normalize();
      out.nrm.push(n.x, n.y, n.z);
      out.uv.push((s + 1) / 2, y);
      const c = shade * (0.7 + 0.35 * y);
      out.col.push(c, c, c);
    }
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return geometryOf(out);
}

// Boughs reach about 4.4 m at scale 1. Trees too close to the road, a tunnel or a rock face shrink or go,
// unless they stand high enough above the road to hang over it.
function clearOfRoad(kit, items) {
  const { track } = kit, step = track.length / track.count, f = {};
  return items.flatMap((it) => {
    const near = kit.clearance(it.x, it.z, 24);
    if (near.i < 0) return [it];
    const dist = near.dist;
    track.frame(near.i * step, f);
    const covered = f.feature === 'tunnel' || f.feature === 'gallery';
    if (covered && dist < 9 && it.y < f.y + 7.5) return [];
    const side = (it.x - f.x) * f.rx + (it.z - f.z) * f.rz > 0 ? 'right' : 'left';
    const face = f.section?.[side] === 'rock';
    if (!face && it.y > f.y + 6) return [it];
    const scale = Math.min(it.scale ?? 1, (dist - (face ? 3 : 0.8)) / 4.4);
    return scale < 0.3 ? [] : [{ ...it, scale, scaleY: it.scaleY && it.scaleY * scale / (it.scale ?? 1) }];
  });
}

// Alpine firs, about 13 m at scale 1.
export async function firs(kit, items, { far = 900 } = {}) {
  items = clearOfRoad(kit, items);
  const [close, middle] = { low: [22, 70], medium: [16, 55], high: [46, 140], ultra: [60, 180] }[kit.quality];
  const [card, whole] = await Promise.all([kit.texture('fir_bough.webp'), kit.texture('fir_tree.webp')]);
  const needles = leafMaterial(kit, card), impostor = leafMaterial(kit, whole, { alphaTest: 0.3 });
  const bark = kit.mat('bark');
  const core = () => { const g = crossCards(4.6, 11.4, 3, 0.55); g.translate(0, 1.5, 0); return g; };
  const make = (whorls, per, segs, widen) => {
    const rnd = seeded(7), out = soup();
    for (let w = 0; w < whorls; w++) {
      const t = w / whorls, y = 1.5 + t * 10.8, length = 3.5 * Math.pow(1 - t, 0.8) + 0.7;
      for (let k = 0; k < per; k++) {
        const angle = ((k + (w % 2) * 0.5) / per) * Math.PI * 2 + rnd() * 0.7 + w * 0.7;
        const l = length * (0.78 + rnd() * 0.36);
        bough(out, rnd, y + rnd() * 0.5, angle, l, l * widen, segs, 0.34 - t * 0.3);
      }
    }
    const tip = crossCards(1.3, 2.2, 2).translate(0, 10.9, 0);
    const g = mergeGeometries([geometryOf(out), tip]);
    tip.dispose();
    return g;
  };
  const fine = kit.quality === 'high' || kit.quality === 'ultra';
  scatter(kit, [
    { far: close, castShadow: true, shadow: [{ geometry: core(), material: impostor }], parts: [{ geometry: make(fine ? 17 : 16, 7, fine ? 2 : 1, 0.95), material: needles }, { geometry: core(), material: impostor }, { geometry: trunk(12.4, 0.27, 7), material: bark }] },
    { far: middle, castShadow: kit.quality === 'high' || kit.quality === 'ultra', parts: [{ geometry: make(9, 5, 1, 1.1), material: needles }, { geometry: core(), material: impostor }, { geometry: trunk(11.6, 0.27, 4, [0.6, 0.6, 0.6], 1), material: bark }] },
    { far, parts: [{ geometry: crossCards(7.6, 13.4, 2), material: impostor }] },
  ], items);
}

// Broadleaved trees, 10 m high and 7 m across at scale 1: sprays of leaves on the shell of a lumpy crown.
export async function broadleaves(kit, items, { far = 700 } = {}) {
  const [close, middle] = { low: [18, 60], medium: [16, 55], high: [40, 130], ultra: [55, 170] }[kit.quality];
  const [card, whole] = await Promise.all([kit.texture('leaf_spray.webp'), kit.texture('leaf_tree.webp')]);
  // a little sky light comes through as well as the sun's, or every tree in the shade would be a black shape
  const leaves = leafMaterial(kit, card, { emissive: 0x9fb060, emissiveMap: card, emissiveIntensity: 0.07 });
  const impostor = leafMaterial(kit, whole, { alphaTest: 0.3, emissive: 0x9fb060, emissiveMap: whole, emissiveIntensity: 0.07 });
  const bark = kit.mat('bark');
  const lobes = [[0, 7.6, 0, 1.9], [1.5, 6.3, 0.5, 1.9], [-1.4, 6.5, 0.7, 1.8], [0.3, 6.1, -1.6, 1.9], [-0.4, 5.0, 1.5, 1.6], [1.1, 4.7, -0.9, 1.5], [-1.5, 4.8, -0.8, 1.5]];
  const crown = (count, size) => {
    const rnd = seeded(23), out = soup(), centre = new THREE.Vector3(0, 5.4, 0);
    const n = new THREE.Vector3(), p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const [x, y, z, r] = lobes[k % lobes.length];
      const h = rnd() * 1.75 - 0.75, turn = rnd() * Math.PI * 2, flat = Math.sqrt(Math.max(0, 1 - h * h));
      n.set(Math.cos(turn) * flat, h, Math.sin(turn) * flat);
      p.set(x, y, z).addScaledVector(n, r * (0.72 + rnd() * 0.3));
      n.x += (rnd() - 0.5) * 0.9; n.y += (rnd() - 0.2) * 0.9; n.z += (rnd() - 0.5) * 0.9;
      n.normalize();
      a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(n).normalize();
      b.crossVectors(n, a);
      const s = size * (0.8 + rnd() * 0.45) / 2, base = out.pos.length / 3;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        v.copy(p).addScaledVector(a, i * s).addScaledVector(b, j * s);
        out.pos.push(v.x, v.y, v.z);
        const deep = v.distanceTo(centre) / 4.2, c = 0.42 + 0.6 * Math.min(1, deep * deep) + 0.12 * (v.y - 5.4) / 4;
        v.sub(centre).normalize(); // lit as one round crown and not as so many cards
        out.nrm.push(v.x, v.y * 0.8 + 0.35, v.z);
        out.uv.push((i + 1) / 2, (j + 1) / 2);
        out.col.push(c, c, c);
      }
      out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return geometryOf(out);
  };
  const wood = (sides) => {
    const parts = [trunk(7.4, 0.2, sides)], up = new THREE.Vector3(0, 1, 0);
    for (const [x, y, z] of lobes.slice(1, sides > 4 ? 5 : 1)) {
      const from = new THREE.Vector3(0, y - 2.4, 0), dir = new THREE.Vector3(x, y, z).sub(from), len = dir.length();
      parts.push(trunk(len, 0.09, 4, [1, 1, 1], 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize())).translate(0, from.y, 0));
    }
    return mergeGeometries(parts);
  };
  const inside = (shade) => crossCards(5.4, 7.6, 3, shade).translate(0, 1.5, 0);
  const fine = kit.quality === 'high' || kit.quality === 'ultra';
  scatter(kit, [
    { far: close, castShadow: true, shadow: [{ geometry: inside(1), material: impostor }], parts: [{ geometry: crown(fine ? 110 : 74, fine ? 1.9 : 2.2), material: leaves }, { geometry: inside(0.5), material: impostor }, { geometry: wood(7), material: bark }] },
    { far: middle, castShadow: fine, parts: [{ geometry: crown(26, 3.1), material: leaves }, { geometry: inside(0.6), material: impostor }] },
    { far, parts: [{ geometry: crossCards(8.2, 10.4, 2).translate(0, -0.7, 0), material: impostor }] },
  ], items);
}

// Waist-high undergrowth of the same leaves
export async function bushes(kit, items, { far = 120 } = {}) {
  const map = await kit.texture('leaf_spray.webp');
  const leaves = leafMaterial(kit, map, { emissive: 0x9fb060, emissiveMap: map, emissiveIntensity: 0.06 });
  const clump = (count, cards) => {
    const rnd = seeded(31);
    return mergeGeometries(Array.from({ length: count }, () => crossCards(1.7, 1.5, cards, 0.75 + rnd() * 0.3).rotateX((rnd() - 0.5) * 0.7).rotateY(rnd() * 3).translate((rnd() - 0.5) * 1.6, rnd() * 0.5 - 0.35, (rnd() - 0.5) * 1.6)));
  };
  scatter(kit, [
    { far: 35, castShadow: true, parts: [{ geometry: clump(5, 3), material: leaves }] },
    { far, parts: [{ geometry: clump(3, 2), material: leaves }] },
  ], items);
}

// Low clumps: alpine dwarf pine, desert sage and dry brush (tint through item colour).
export async function scrub(kit, items, { far = 160 } = {}) {
  const map = await kit.texture('scrub.webp');
  const leaves = leafMaterial(kit, map);
  scatter(kit, [
    { far: 40, castShadow: true, parts: [{ geometry: crossCards(1.9, 1.35, 4), material: leaves }] },
    { far, parts: [{ geometry: crossCards(1.9, 1.3, 2), material: leaves }] },
  ], items);
}

// A twisted bare tree: branches grown by recursion.
function deadGeometry(seed, depth, sides) {
  const rnd = seeded(seed), parts = [];
  const grow = (from, dir, len, r, level) => {
    const to = from.clone().addScaledVector(dir, len);
    const g = new THREE.CylinderGeometry(r * 0.55, r, len, Math.max(3, sides - (depth - level)), 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    if (level <= 0) return;
    for (let k = 0; k < (level === depth ? 3 : 2); k++) {
      const next = dir.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() * 0.5 - 0.1, rnd() - 0.5).multiplyScalar(1.6)).normalize();
      grow(from.clone().lerp(to, 0.55 + 0.45 * rnd()), next, len * (0.55 + rnd() * 0.22), r * 0.45, level - 1);
    }
    grow(to, dir.clone().add(new THREE.Vector3(rnd() - 0.5, 0.2, rnd() - 0.5).multiplyScalar(0.7)).normalize(), len * 0.7, r * 0.55, level - 1);
  };
  grow(new THREE.Vector3(), new THREE.Vector3(0.08, 1, 0).normalize(), 2.6, 0.26, depth);
  const g = mergeGeometries(parts);
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  for (const p of parts) p.dispose();
  return g;
}
export function deadTrees(kit, items, { far = 300, tint = 0x8a8078 } = {}) {
  const wood = kit.mat('bark', { tint });
  scatter(kit, [
    { far: 45, castShadow: true, parts: [{ geometry: deadGeometry(3, 4, 7), material: wood }] },
    { far, flat: 90, parts: [{ geometry: deadGeometry(3, 2, 5), material: wood }] },
  ], items);
}

export async function junipers(kit, items) {
  const map = await kit.texture('scrub.webp');
  // lit from within a little: with the sun behind them they would otherwise read as flat black cut-outs
  const leaves = leafMaterial(kit, map, { color: 0xb4c4a4, emissive: 0x8a8f66, emissiveMap: map, emissiveIntensity: 0.14 });
  const clumps = (n, cards) => {
    const rnd = seeded(12), parts = [];
    for (let i = 0; i < n; i++) {
      const g = crossCards(1.5, 1.15, cards);
      g.translate((rnd() - 0.5) * 1.5, 0.7 + rnd() * 1.5, (rnd() - 0.5) * 1.5);
      parts.push(g);
    }
    return mergeGeometries(parts);
  };
  const stem = trunk(1.9, 0.2, 6), bark = kit.mat('bark');
  scatter(kit, [
    { far: 55, castShadow: true, parts: [{ geometry: clumps(11, 3), material: leaves }, { geometry: stem, material: bark }] },
    { far: 260, flat: 80, parts: [{ geometry: clumps(5, 2), material: leaves }] },
  ], items);
}

export function saguaros(kit, items) {
  const skin = kit.plain('cactus', { roughness: 0.75, emissive: 0x0d1809 });
  const ribbed = (path, radius, sides, ribs, segs) => {
    const curve = new THREE.CatmullRomCurve3(path), frames = curve.computeFrenetFrames(segs, false), out = soup();
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, c = curve.getPointAt(t), r = radius * (t > 0.88 ? Math.sqrt(Math.max(0.03, 1 - ((t - 0.88) / 0.12) ** 2)) : 1);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, rib = 1 + 0.09 * Math.cos(a * ribs);
        const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
        const p = c.clone().addScaledVector(n, r * rib);
        const sh = 0.65 + 0.35 * (rib - 0.91) / 0.18;
        out.pos.push(p.x, p.y, p.z); out.nrm.push(n.x, n.y, n.z); out.uv.push(i / sides, t * 4); out.col.push(0.09 * sh, 0.17 * sh, 0.07 * sh);
      }
    }
    for (let j = 0; j < segs; j++) for (let i = 0; i < sides; i++) {
      const a = j * (sides + 1) + i, b = a + sides + 1;
      out.idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    return geometryOf(out);
  };
  const p = (x, y, z) => new THREE.Vector3(x, y, z);
  const plant = (sides, segs) => mergeGeometries([
    ribbed([p(0, -0.2, 0), p(0, 3, 0), p(0, 6, 0)], 0.34, sides, 10, segs),
    ribbed([p(0, 2.2, 0), p(0.85, 2.5, 0), p(1.05, 3.4, 0), p(1.05, 4.5, 0)], 0.2, sides, 8, segs),
    ribbed([p(0, 3.0, 0), p(-0.75, 3.25, 0.15), p(-0.9, 4, 0.2), p(-0.9, 4.6, 0.2)], 0.18, sides, 8, segs),
  ]);
  scatter(kit, [
    { far: 50, castShadow: true, parts: [{ geometry: plant(20, 14), material: skin }] },
    { far: 350, flat: 90, parts: [{ geometry: plant(6, 6), material: skin }] },
  ], items);
}

function seeded(n) { // the same tree shape every load
  let a = n * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
