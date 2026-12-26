// Mesh quantisation: vertices in the fewest bytes that still look the same. Building with plain floats is easier, so
// geometry is made that way and packed once it is finished.
import * as THREE from 'three';

const range = (a) => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };

// every attribute starts on four bytes, as graphics chips want it: three values take the room of four
function repack(attr, size, Type, convert, normalized) {
  const n = attr.count, from = attr.array, k = attr.itemSize, to = new Type(n * size);
  for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) to[i * size + c] = convert(from[i * k + c]);
  return new THREE.BufferAttribute(to, size, normalized);
}
// half floats; three.js falls back to plain ones where the browser has none
const halves = (attr, size) => {
  const { array } = repack(attr, size, Float32Array, (v) => v, false);
  return new THREE.Float16BufferAttribute(array, size);
};

const done = new WeakMap(); // geometries share attributes: those are packed once

// position: 'keep', 'half' for shapes of a few metres
export function pack(geometry, position = 'keep') {
  for (const [name, a] of Object.entries(geometry.attributes)) {
    if (!(a.array instanceof Float32Array) || a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute) continue;
    let to = done.get(a) ?? null;
    if (to) { geometry.setAttribute(name, to); continue; }
    if (name === 'normal') to = repack(a, 4, Int8Array, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127), true);
    else if (name === 'skinWeight') to = repack(a, 4, Uint8Array, (v) => Math.round(v * 255), true);
    else if (name === 'color') { const [lo, hi] = range(a.array); if (lo >= 0 && hi <= 1) to = repack(a, 4, Uint16Array, (v) => Math.round(v * 65535), true); else to = halves(a, 4); }
    else if ((name === 'uv' || name === 'kuv') && range(a.array).every((v) => Math.abs(v) <= 10)) to = halves(a, 2);
    else if (name === 'data' && a.array.every((v) => v === (v & 255))) to = repack(a, 4, Uint8Array, (v) => v, false);
    else if (name === 'position' && position === 'half') to = halves(a, 4);
    if (name === 'color' && to) for (let i = 0; i < to.count; i++) to.setW(i, 1); // a fourth value is read as opacity
    if (to) { done.set(a, to); geometry.setAttribute(name, to); }
  }
  if (geometry.attributes.skinIndex?.array instanceof Uint16Array) geometry.setAttribute('skinIndex', repack(geometry.attributes.skinIndex, 4, Uint8Array, (v) => v, false));
  if (geometry.index?.array instanceof Uint32Array && geometry.attributes.position.count < 65535) geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(geometry.index.array), 1));
  return geometry;
}

// A large still mesh: positions in 65535 steps across its box, put back in place by the mesh's own matrix.
export function packStill(mesh) {
  const g = pack(mesh.geometry), a = g.attributes.position;
  g.computeBoundingBox();
  const mid = g.boundingBox.getCenter(new THREE.Vector3()), size = g.boundingBox.getSize(new THREE.Vector3()), reach = Math.max(size.x, size.y, size.z) / 2 || 1;
  const m = [mid.x, mid.y, mid.z], to = new Int16Array(a.count * 4);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < 3; c++) to[i * 4 + c] = Math.round(((a.array[i * 3 + c] - m[c]) / reach) * 32767);
  g.setAttribute('position', new THREE.BufferAttribute(to, 4, true));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  mesh.matrix.multiply(new THREE.Matrix4().compose(mid, new THREE.Quaternion(), new THREE.Vector3(reach, reach, reach)));
  mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.matrixAutoUpdate = false;
  return mesh;
}
