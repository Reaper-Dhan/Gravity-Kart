// Scenery handed in by the dress modules: distance culling and cell-wise instancing.
import * as THREE from 'three';
import { depthByKind, still } from '../core/casters.js';

const CELL = 64;

export function createProps(scene, occlusion) {
  const items = [], owned = [];
  const sphere = new THREE.Sphere(), box = new THREE.Box3();

  function add(object, { cull = null } = {}) {
    scene.add(object);
    if (cull === null) return object;
    object.updateMatrixWorld(true);
    if (object.isMesh) occlusion?.mesh(object);
    box.setFromObject(object);
    if (box.isEmpty()) return object;
    box.getBoundingSphere(sphere);
    items.push({ object, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, near: 0, far: cull, radius: sphere.radius });
    return object;
  }

  // matrices: Matrix4[] or Float32Array(16n)
  function instanced(geometry, material, matrices, { near = 0, far = Infinity, castShadow = false, colors = null } = {}) {
    const flat = ArrayBuffer.isView(matrices);
    const n = flat ? matrices.length / 16 : matrices.length;
    const cells = new Map(), m = new THREE.Matrix4(), color = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const e = flat ? matrices.subarray(i * 16, i * 16 + 16) : matrices[i].elements;
      const k = `${Math.floor(e[12] / CELL)},${Math.floor(e[14] / CELL)}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(i);
    }
    const group = new THREE.Group();
    for (const list of cells.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((i, j) => {
        flat ? m.fromArray(matrices, i * 16) : m.copy(matrices[i]);
        mesh.setMatrixAt(j, m);
        if (colors) mesh.setColorAt(j, ArrayBuffer.isView(colors) ? color.fromArray(colors, i * 3) : colors[i]);
      });
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      depthByKind(still(mesh));
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      const b = mesh.boundingBox;
      occlusion?.add({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, maxY: b.max.y }, (on) => (on ? mesh.layers.enable(0) : mesh.layers.disable(0)));
      const c = mesh.boundingSphere.center;
      items.push({ object: mesh, x: c.x, y: c.y, z: c.z, near, far, radius: 0 });
      owned.push(mesh);
      group.add(mesh);
    }
    scene.add(group);
    return group;
  }

  return {
    add,
    instanced,
    update(focus, limit = Infinity) {
      for (const it of items) {
        const d = Math.hypot(it.x - focus.x, it.y - focus.y, it.z - focus.z);
        it.object.visible = d >= it.near && d < Math.min(it.far, limit) + it.radius;
      }
    },
    dispose() {
      for (const m of owned) m.dispose();
      items.length = owned.length = 0;
    },
  };
}
