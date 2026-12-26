// Tyre marks: a ring of short ribbon pieces laid on the road, lit and shadowed like the road itself.
import * as THREE from 'three';

const PIECES = 7000; // about 2 km of single track before the oldest are reused
const STEP = 0.3;

function tread() {
  const w = 32, h = 64, data = new Uint8Array(w * h * 4);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rib = Array.from({ length: w }, (_, x) => Math.min(1, Math.min(x, w - 1 - x) / 5) * (0.65 + 0.35 * rand()));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([255, 255, 255, 255 * rib[x] * (0.7 + 0.3 * rand())], (y * w + x) * 4);
  const tex = new THREE.DataTexture(data, w, h);
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createSkids(world) {
  const position = new THREE.BufferAttribute(new Float32Array(PIECES * 12), 3);
  const normal = new THREE.BufferAttribute(new Float32Array(PIECES * 12), 3);
  const color = new THREE.BufferAttribute(new Float32Array(PIECES * 16), 4);
  const uv = new THREE.BufferAttribute(new Float32Array(PIECES * 8), 2);
  const index = new Uint16Array(PIECES * 6);
  for (let i = 0; i < PIECES; i++) index.set([0, 2, 1, 1, 2, 3].map((k) => i * 4 + k), i * 6);
  const geometry = new THREE.BufferGeometry();
  for (const [name, a] of [['position', position], ['normal', normal], ['color', color], ['uv', uv]]) geometry.setAttribute(name, a.setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);
  const map = tread();
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  world.lit?.(mesh);
  world.scene.add(mesh);

  const track = world.track;
  const ground = {};
  let head = 0, used = 0, lo = Infinity, hi = -1;

  // trail: one wheel's memory, made once per wheel with createTrail()
  function mark(trail, x, y, z, hint, width, alpha, tint) {
    if (alpha < 0.02) { trail.on = false; return; }
    const moved = Math.hypot(x - trail.x, z - trail.z);
    if (trail.on && moved < STEP) return;
    if (track) {
      track.ground(x, y, z, hint, ground);
      if (!ground.road || Math.abs(ground.y - y) > 0.5) { trail.on = false; return; }
    } else { ground.y = y; ground.nx = 0; ground.ny = 1; ground.nz = 0; }
    const gy = ground.y + 0.012;
    let sx = 0, sz = 0;
    if (trail.on && moved < STEP * 8) {
      sx = (-(z - trail.z) / moved) * width * 0.5; sz = ((x - trail.x) / moved) * width * 0.5;
      const i = head;
      head = (head + 1) % PIECES;
      used = Math.min(PIECES, used + 1);
      lo = Math.min(lo, i); hi = Math.max(hi, i);
      const P = position.array, N = normal.array, C = color.array, U = uv.array, v = i * 12;
      const fresh = !trail.side;
      P[v] = trail.x + (fresh ? sx : trail.sx); P[v + 1] = trail.y; P[v + 2] = trail.z + (fresh ? sz : trail.sz);
      P[v + 3] = trail.x - (fresh ? sx : trail.sx); P[v + 4] = trail.y; P[v + 5] = trail.z - (fresh ? sz : trail.sz);
      P[v + 6] = x + sx; P[v + 7] = gy; P[v + 8] = z + sz;
      P[v + 9] = x - sx; P[v + 10] = gy; P[v + 11] = z - sz;
      for (let k = 0; k < 4; k++) {
        N[v + k * 3] = ground.nx; N[v + k * 3 + 1] = ground.ny; N[v + k * 3 + 2] = ground.nz;
        const c = i * 16 + k * 4;
        C[c] = tint.r; C[c + 1] = tint.g; C[c + 2] = tint.b; C[c + 3] = k < 2 ? trail.alpha : alpha;
      }
      const u = i * 8, v0 = trail.run, v1 = (trail.run += moved * 1.6);
      U[u] = 0; U[u + 1] = v0; U[u + 2] = 1; U[u + 3] = v0; U[u + 4] = 0; U[u + 5] = v1; U[u + 6] = 1; U[u + 7] = v1;
      trail.side = true;
    } else { trail.side = false; trail.run = 0; }
    trail.on = true; trail.x = x; trail.y = gy; trail.z = z; trail.sx = sx; trail.sz = sz; trail.alpha = trail.side ? alpha : 0;
  }

  function flush() {
    if (hi < 0) return;
    for (const a of [position, normal, color, uv]) {
      const n = a.itemSize * 4;
      a.clearUpdateRanges();
      a.addUpdateRange(lo * n, (hi - lo + 1) * n);
      a.needsUpdate = true;
    }
    geometry.setDrawRange(0, used * 6);
    lo = Infinity; hi = -1;
  }

  return {
    mark, flush,
    createTrail: () => ({ on: false, side: false, x: 0, y: 0, z: 0, sx: 0, sz: 0, run: 0, alpha: 0 }),
    dispose() { world.scene.remove(mesh); geometry.dispose(); material.dispose(); map.dispose(); },
  };
}
