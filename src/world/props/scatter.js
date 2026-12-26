// Many copies of a few models with per-copy level of detail: one instanced draw per level and part.
import * as THREE from 'three';
import { imposter } from './imposter.js';
import { pack } from '../../core/pack.js';
import { shadowOnly, forgetCaster, depthByKind, still } from '../../core/casters.js';

const CELL = 48, STEP = 6;
const TURN = 0.17, MARGIN = 0.26; // radians: how far the camera turns before a refill, and how much more than the picture is kept
const ahead = new THREE.Vector3();

// A shadow never needs the detail that is drawn, so the copies cast with stand-in parts (the first level's `shadow`, else
// the next level's) through meshes of their own, filled whenever the scenery's shadows are baked (world/still.js).
// levels: [{ parts: [{ geometry, material }], far, castShadow, shadow }] nearest first;
// a last level with `flat` turns into cards from that many metres on; items: [{ x, y, z, yaw, scale, color?, tilt? }]
export function scatter(kit, levels, items) {
  if (!items.length) return;
  const end = levels.at(-1);
  if (end.flat < end.far) levels = [...levels.slice(0, -1), { ...end, far: end.flat }, { far: end.far, parts: [imposter(kit, end.parts)] }];
  const cells = new Map();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), m = new THREE.Matrix4();
  const data = new Float32Array(items.length * 16), colors = new Float32Array(items.length * 3).fill(1);
  items.forEach((it, i) => {
    e.set(it.tilt ?? 0, it.yaw ?? 0, it.roll ?? 0, 'YXZ');
    m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e), s.set(it.scale ?? 1, it.scaleY ?? it.scale ?? 1, it.scale ?? 1));
    m.toArray(data, i * 16);
    if (it.color) colors.set(it.color, i * 3);
    const key = `${Math.floor(it.x / CELL)},${Math.floor(it.z / CELL)}`;
    if (!cells.has(key)) cells.set(key, { x: (Math.floor(it.x / CELL) + 0.5) * CELL, z: (Math.floor(it.z / CELL) + 0.5) * CELL, list: [] });
    cells.get(key).list.push(i);
  });

  // each cell is one thing that a hill or a house may hide
  let tall = 0;
  for (const { geometry } of levels[0].parts) { geometry.computeBoundingBox(); tall = Math.max(tall, geometry.boundingBox.max.y, -geometry.boundingBox.min.x, geometry.boundingBox.max.x); }
  for (const cell of cells.values()) {
    let top = -Infinity;
    for (const i of cell.list) top = Math.max(top, items[i].y + tall * Math.max(items[i].scale ?? 1, items[i].scaleY ?? 0));
    const r = CELL / 2 + 2;
    cell.sight = kit.ctx.occlusion?.add({ minX: cell.x - r, maxX: cell.x + r, minZ: cell.z - r, maxZ: cell.z + r, maxY: top });
  }

  for (const level of levels) for (const { geometry } of [...level.parts, ...(level.shadow ?? [])]) pack(geometry, 'half');

  const root = new THREE.Group();
  let near = 0;
  const pools = levels.map((level, li) => {
    const far = level.far, from = near;
    near = far;
    const meshes = level.parts.map(({ geometry, material }) => {
      const mesh = kit.own(new THREE.InstancedMesh(geometry, material, items.length));
      kit.own(geometry);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = 'dress-copies';
      mesh.receiveShadow = li < 2; // on the crossed cards of far trees shadows would show as upright stripes
      mesh.frustumCulled = false;
      mesh.count = 0;
      root.add(mesh);
      return mesh;
    });
    return { from, far, meshes, count: 0 };
  });
  const casters = [];
  if (levels[0].castShadow) {
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 16), 16);
    for (const { geometry, material } of levels[0].shadow ?? levels[1]?.parts ?? levels[0].parts) {
      const mesh = kit.own(new THREE.InstancedMesh(geometry, material, 0));
      kit.own(geometry);
      mesh.instanceMatrix = matrices;
      mesh.name = 'dress-copies';
      mesh.frustumCulled = false;
      shadowOnly(depthByKind(still(mesh)));
      mesh.addEventListener('dispose', () => forgetCaster(mesh));
      root.add(mesh);
      casters.push(mesh);
    }
    kit.ctx.onBake((mid, reach) => {
      let n = 0;
      for (const cell of cells.values()) {
        if (Math.hypot(cell.x - mid.x, cell.z - mid.z) > reach + CELL) continue;
        for (const i of cell.list) matrices.array.set(data.subarray(i * 16, i * 16 + 16), 16 * n++);
      }
      matrices.clearUpdateRanges(); matrices.addUpdateRange(0, n * 16);
      matrices.needsUpdate = true;
      for (const mesh of casters) { mesh.count = n; mesh.userData.casts = n > 0; }
    });
  }
  kit.ctx.add(root, { cull: null });

  const R = CELL * 0.75;
  const view = kit.ctx.view;
  let lx = Infinity, lz = Infinity, cx = Infinity, cz = Infinity, heading = 0, limit = 0;
  function fill(focus, camera) {
    lx = focus.x; lz = focus.z; limit = view.far;
    const reach = Math.min(pools.at(-1).far, limit), fade = pools.at(-1).far > limit ? reach * 0.85 : Infinity;
    let wide = 0, fx = 0, fz = 0;
    if (camera) {
      camera.getWorldDirection(ahead);
      cx = camera.position.x; cz = camera.position.z; heading = Math.atan2(ahead.x, ahead.z);
      const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + MARGIN;
      if (Math.abs(ahead.y) < 0.6 && half < 1.45) { wide = Math.tan(half); fx = Math.sin(heading); fz = Math.cos(heading); }
    }
    for (const pool of pools) pool.count = 0;
    for (const cell of cells.values()) {
      const away = Math.hypot(cell.x - focus.x, cell.z - focus.z) - R;
      if (away > reach || cell.sight?.hidden) continue;
      if (wide && away > 0) {
        const dx = cell.x - cx, dz = cell.z - cz, deep = dx * fx + dz * fz;
        if (deep < -R || Math.abs(dx * fz - dz * fx) > (deep + R) * wide + R) continue;
      }
      for (const i of cell.list) {
        const d = Math.hypot(data[i * 16 + 12] - focus.x, data[i * 16 + 14] - focus.z);
        if (d > reach) continue;
        const pool = pools.find((l) => d < l.far);
        if (!pool) continue;
        const n = pool.count++, grown = d > fade ? (reach - d) / (reach - fade) : 1; // comes up from nothing at the limit
        for (const mesh of pool.meshes) {
          const to = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
          for (let k = 0; k < 16; k++) to[n * 16 + k] = data[i * 16 + k] * (k < 12 ? grown : 1);
          for (let k = 0; k < 3; k++) c[n * 3 + k] = colors[i * 3 + k];
        }
      }
    }
    for (const pool of pools) for (const mesh of pool.meshes) {
      mesh.count = pool.count;
      mesh.visible = pool.count > 0;
      mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, pool.count * 16);
      mesh.instanceColor.clearUpdateRanges(); mesh.instanceColor.addUpdateRange(0, pool.count * 3);
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
  }
  const start = kit.track.frame(kit.track.startS);
  fill(start);
  kit.ctx.onUpdate((dt, t, focus, camera) => {
    if (!focus) return;
    camera.getWorldDirection(ahead);
    const turned = Math.atan2(ahead.x, ahead.z) - heading;
    if (Math.hypot(focus.x - lx, focus.z - lz) > STEP || Math.hypot(camera.position.x - cx, camera.position.z - cz) > STEP
      || Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) > TURN || limit !== view.far) fill(focus, camera);
  });
}
