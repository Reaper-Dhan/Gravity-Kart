// What lines the road: steel guard rail, walls, timber fence and straw bales. Faces stand at half + EDGE_OFFSET.
import * as THREE from 'three';
import { EDGE_OFFSET } from '../core/track.js';
import { rng } from '../core/math.js';
import { still } from '../core/casters.js';
import { packStill } from '../core/pack.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PIECE = 72, CELL = PIECE * 2; // stretches of rail, and how much of the road shares one draw
const SMALL = 160; // metres to which reflectors and straps are drawn

// [outward from the face, height above the road]; faceted where points repeat
const RAIL = [[0.05, 0.42], [-0.0, 0.47], [0.055, 0.54], [0.06, 0.59], [0.055, 0.64], [-0.0, 0.71], [0.05, 0.76]];
const WALL = [[0, -0.4], [0, 0.94], [-0.07, 0.94], [-0.07, 1.1], [0.52, 1.1], [0.52, 0.94], [0.45, 0.94], [0.45, -1.4]];
const PLANK = (h) => [[0, h - 0.07], [0, h + 0.07], [0.05, h + 0.07], [0.05, h - 0.07], [0, h - 0.07]];

function runs(track, side, type) {
  const out = [];
  let from = -1;
  for (const q of track.sections) {
    const here = (side > 0 ? q.right : q.left) === type && !q.gap;
    if (here && from < 0) from = q.s0;
    if (!here && from >= 0) { out.push([from, q.s0]); from = -1; }
  }
  if (from >= 0) out.push([from, track.length]);
  return out;
}

export function createEdges({ scene, track, mood, materials, sunVisibility }) {
  const group = new THREE.Group();
  group.name = 'edges';
  scene.add(group);
  const owned = [];
  const keep = (x) => (owned.push(x), x);
  const f = {};
  const roll = rng(`${track.id}-edges`);

  const steel = keep(new THREE.MeshStandardMaterial({ color: 0xaab0b5, metalness: 0.85, roughness: 0.42, vertexColors: true, side: THREE.DoubleSide, normalMap: materials.texture('metal_plate', 'normal'), normalScale: new THREE.Vector2(0.25, 0.25) }));
  
  const wall = materials.get(mood.walls, mood.walls === 'concrete' ? { scale: 2, tint: 0xa9a49c } : { scale: 1.8 });
  const timber = materials.get('wood_planks', { scale: 1.6, tint: 0xb89c80 });
  const straw = materials.get('straw', { scale: 1.3, tint: 0xcfb985 });
  const strap = keep(new THREE.MeshStandardMaterial({ color: 0x5a4526, roughness: 0.9 }));
  const red = keep(new THREE.MeshStandardMaterial({ color: 0x300804, emissive: 0xff3010, emissiveIntensity: mood.sun.moon ? 1.6 : 0.25, roughness: 0.3 }));
  const white = keep(new THREE.MeshStandardMaterial({ color: 0x777777, emissive: 0xfff2d0, emissiveIntensity: mood.sun.moon ? 1.2 : 0.12, roughness: 0.3 }));

  function place(s, side, lat, h, out) {
    track.frame(s, f);
    const d = side * (f.half + EDGE_OFFSET + lat);
    out.x = f.x + f.rx * d + f.ux * h;
    out.y = f.y + f.ry * d + f.uy * h;
    out.z = f.z + f.rz * d + f.uz * h;
    return out;
  }

  // Parts are gathered per stretch and material, then merged: one draw call each.
  const parts = new Map(), origins = [];
  // posts are duller than the rail they carry and share its draw
  const tinted = (g, k) => { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(k), 3)); return g; };
  const originOf = (cell) => (origins[cell] ??= track.frame(Math.min(track.length, (cell + 0.5) * CELL), {}));
  // g is in coordinates relative to (ox, oy, oz)
  function part(s, material, g, ox, oy, oz) {
    const cell = Math.floor(s / CELL), o = originOf(cell);
    g.translate(ox - o.x, oy - o.y, oz - o.z);
    const key = `${cell}|${material.uuid}`;
    if (!parts.has(key)) parts.set(key, { cell, material, list: [] });
    parts.get(key).list.push(g);
  }
  const pieces = [];
  function build() {
    for (const { cell, material, list } of parts.values()) {
      const g = mergeGeometries(list.map((x) => (x.index ? x : x.setIndex([...Array(x.attributes.position.count).keys()])))), o = originOf(cell);
      for (const x of list) x.dispose();
      const out = new THREE.Mesh(g, material);
      out.position.set(o.x, o.y, o.z);
      out.updateMatrix();
      packStill(out);
      out.castShadow = material !== red && material !== white && material !== strap;
      out.receiveShadow = true;
      still(out);
      group.add(out);
      pieces.push({ mesh: out, far: out.castShadow ? 420 : SMALL });
      keep(g);
    }
  }

  // a profile drawn along the road
  function extrude(from, to, side, profile, step, material, faceted) {
    const rows = [];
    for (let s = from; s < to - step * 0.4; s += step) rows.push(s);
    rows.push(to);
    const points = faceted ? profile.slice(1).flatMap((p, i) => [profile[i], p]) : profile;
    const P = points.length, pos = [], uv = [], index = [], o = {};
    const origin = place(from, side, 0, 0, {});
    for (const s of rows) {
      let along = 0;
      points.forEach(([lat, h], i) => {
        if (i) along += Math.hypot(lat - points[i - 1][0], h - points[i - 1][1]);
        place(s, side, lat, h, o);
        pos.push(o.x - origin.x, o.y - origin.y, o.z - origin.z);
        uv.push(s, along);
      });
    }
    for (let j = 0; j < rows.length - 1; j++) for (let c = 0; c < P - 1; c += faceted ? 2 : 1) {
      const a = j * P + c, b = a + 1, e = a + P, d = e + 1;
      if (side > 0) index.push(a, e, b, b, e, d); else index.push(a, b, e, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    if (material === steel) tinted(g, 1);
    part(from, material, g, origin.x, origin.y, origin.z);
  }

  // closes the open end of a wall
  function cap(s, side, facing) {
    const contour = WALL.map(([lat, h]) => new THREE.Vector2(lat, h));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const pos = [], uv = [], o = {}, origin = place(s, side, 0, 0, {});
    for (const t of tris) {
      const order = (side * facing > 0) !== THREE.ShapeUtils.isClockWise(contour) ? t : [t[0], t[2], t[1]];
      for (const k of order) {
        place(s, side, WALL[k][0], WALL[k][1], o);
        pos.push(o.x - origin.x, o.y - origin.y, o.z - origin.z);
        uv.push(WALL[k][0], WALL[k][1]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    part(Math.min(s, track.length - 1), wall, g, origin.x, origin.y, origin.z);
  }

  const dummy = new THREE.Object3D();
  // copies of one shape standing along the road; spots = [s, lat, h, yaw jitter]
  function row(geometry, material, side, spots) {
    const o = {};
    for (const [s, lat, h, yaw = 0] of spots) {
      place(s, side, lat, h, o);
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(Math.asin(-f.ty), Math.atan2(f.tx, f.tz) + yaw, -f.bank, 'YXZ');
      dummy.updateMatrix();
      part(s, material, geometry.clone().applyMatrix4(dummy.matrix), o.x, o.y, o.z);
    }
  }

  const railPost = tinted(keep(new THREE.BoxGeometry(0.09, 1.25, 0.14)), 0.45), fencePost = keep(new THREE.BoxGeometry(0.17, 1.6, 0.17)), dot = keep(new THREE.BoxGeometry(0.03, 0.07, 0.09));
  const bale = keep(new THREE.BoxGeometry(0.55, 0.45, 1.1, 2, 2, 4)), band = keep(new THREE.BoxGeometry(0.54, 0.44, 0.018));
  { // straw is soft: rounded and lumpy
    const p = bale.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const corner = (Math.abs(v.x) / 0.275) ** 4 + (Math.abs(v.y) / 0.225) ** 4 + (Math.abs(v.z) / 0.55) ** 4;
      const shrink = 1 - Math.max(0, corner - 1) * 0.12 + Math.sin(v.x * 41 + v.y * 67 + v.z * 29) * 0.03;
      p.setXYZ(i, v.x * shrink, v.y * shrink, v.z * shrink);
    }
    bale.computeVertexNormals();
  }
  const steps = (from, to, every) => Array.from({ length: Math.max(1, Math.floor((to - from) / every) + 1) }, (_, i) => Math.min(to, from + i * every));

  for (const side of [-1, 1]) {
    for (const [from, to] of runs(track, side, 'rail')) for (let a = from; a < to; a += PIECE) {
      const b = Math.min(to, a + PIECE);
      extrude(a, b, side, RAIL, 2, steel);
      row(railPost, steel, side, steps(a, b - 1, 4).map((s) => [s, 0.14, 0.2]));
      row(dot, side > 0 ? white : red, side, steps(a + 2, b - 2, 12).map((s) => [s, -0.02, 0.59]));
    }
    for (const [from, to] of runs(track, side, 'wall')) {
      for (let a = from; a < to; a += PIECE) extrude(a, Math.min(to, a + PIECE), side, WALL, 1.5, wall, true);
      cap(from, side, -1);
      cap(to, side, 1);
      row(dot, side > 0 ? white : red, side, steps(from + 3, to - 3, 14).map((s) => [s, -0.09, 1.02]));
    }
    for (const [from, to] of runs(track, side, 'fence')) for (let a = from; a < to; a += PIECE) {
      const b = Math.min(to, a + PIECE);
      for (const h of [0.5, 0.95]) extrude(a, b, side, PLANK(h), 2.5, timber, true);
      row(fencePost, timber, side, steps(a, b - 1, 2.5).map((s) => [s, 0.14, 0.35, (roll() - 0.5) * 0.12]));
    }
    for (const [from, to] of runs(track, side, 'bales')) for (let a = from; a < to; a += PIECE) {
      const b = Math.min(to, a + PIECE), spots = [];
      for (let s = a + 0.6; s < b; s += 1.19) spots.push([s + (roll() - 0.5) * 0.06, 0.3 + roll() * 0.12, 0.22, (roll() - 0.5) * 0.3]);
      for (let s = a + 1.2; s < b - 0.6; s += 1.19) if (roll() > 0.12) spots.push([s + (roll() - 0.5) * 0.16, 0.32 + roll() * 0.14, 0.65 + roll() * 0.03, (roll() - 0.5) * 0.36]);
      row(bale, straw, side, spots);
      row(band, strap, side, spots.flatMap(([s, lat, h, yaw]) => [[s - 0.28, lat + yaw * 0.28, h, yaw], [s + 0.28, lat - yaw * 0.28, h, yaw]]));
    }
  }

  build();

  return {
    group,
    update(focus, limit) {
      for (const { mesh: m, far } of pieces) m.visible = Math.hypot(m.position.x - focus.x, m.position.z - focus.z) < Math.min(far, limit) + CELL / 2;
    },
    dispose() { for (const x of owned) x.dispose(); scene.remove(group); },
  };
}
