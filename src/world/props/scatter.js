// Many copies of a few models with per-copy level of detail: one instanced draw per level and part.
import * as THREE from 'three';

const CELL = 48, STEP = 6;

// A shadow never needs the detail that is drawn, so a level casts with stand-in parts (`shadow`, else the
// next level's) through meshes that are empty except during the shadow pass.
// levels: [{ parts: [{ geometry, material }], far, castShadow, shadow }] nearest first; items: [{ x, y, z, yaw, scale, color?, tilt? }]
export function scatter(kit, levels, items) {
  if (!items.length) return;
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
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      root.add(mesh);
      return mesh;
    });
    const pool = { from, far, meshes, casters: [], count: 0 };
    for (const { geometry, material } of level.castShadow ? level.shadow ?? levels[li + 1]?.parts ?? level.parts : []) {
      const mesh = kit.own(new THREE.InstancedMesh(geometry, material, items.length));
      kit.own(geometry);
      mesh.instanceMatrix = meshes[0].instanceMatrix;
      mesh.name = 'dress-copies';
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.onBeforeShadow = () => { mesh.count = pool.count; };
      mesh.onAfterShadow = () => { mesh.count = 0; };
      root.add(mesh);
      pool.casters.push(mesh);
    }
    return pool;
  });
  kit.ctx.add(root, { cull: null });

  let lx = Infinity, lz = Infinity;
  function fill(focus) {
    lx = focus.x; lz = focus.z;
    for (const pool of pools) pool.count = 0;
    const reach = pools.at(-1).far;
    for (const cell of cells.values()) {
      if (Math.hypot(cell.x - focus.x, cell.z - focus.z) - CELL * 0.75 > reach) continue;
      for (const i of cell.list) {
        const d = Math.hypot(data[i * 16 + 12] - focus.x, data[i * 16 + 14] - focus.z);
        const pool = pools.find((l) => d < l.far);
        if (!pool) continue;
        const n = pool.count++;
        for (const mesh of pool.meshes) {
          const to = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
          for (let k = 0; k < 16; k++) to[n * 16 + k] = data[i * 16 + k];
          for (let k = 0; k < 3; k++) c[n * 3 + k] = colors[i * 3 + k];
        }
      }
    }
    for (const pool of pools) for (const mesh of pool.casters) mesh.visible = pool.count > 0;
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
  kit.ctx.onUpdate((dt, t, focus) => { if (focus && Math.hypot(focus.x - lx, focus.z - lz) > STEP) fill(focus); });
}
