// Wind-blown tufts beside the road, one instanced mesh per stretch, faded out with distance.
import * as THREE from 'three';
import { rng } from '../core/math.js';

function clump(cfg) {
  const roll = rng('clump'), pos = [], col = [], nor = [], idx = [];
  const base = new THREE.Color(...cfg.color), tip = new THREE.Color(...cfg.tip);
  for (let b = 0; b < 13; b++) {
    const a = roll() * Math.PI * 2, r = roll() * 0.2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = cfg.height * (0.55 + roll() * 0.75), lean = 0.15 + roll() * 0.55, w = 0.008 + roll() * 0.007;
    const lx = Math.cos(a) * lean * h, lz = Math.sin(a) * lean * h, sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
    const v = pos.length / 3, mx = x + lx * 0.35, my = h * 0.65, mz = z + lz * 0.35, shade = 0.8 + roll() * 0.4;
    pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, mx - sx * 0.7, my, mz - sz * 0.7, mx + sx * 0.7, my, mz + sz * 0.7, x + lx, h, z + lz);
    for (const t of [0, 0, 0.6, 0.6, 1]) {
      const c = base.clone().lerp(tip, t).multiplyScalar(shade * (0.55 + 0.45 * t));
      col.push(c.r, c.g, c.b);
      nor.push(lx * 0.4, 1, lz * 0.4);
    }
    idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v + 2, v + 3, v + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

export function createGrass({ scene, mood, quality, sunVisibility }) {
  if (!mood.grass || !quality.grass) return { add() {}, update() {}, dispose() {} };
  const group = new THREE.Group();
  scene.add(group);
  const range = 55 + quality.grass * 55;
  const time = { value: 0 };
  const base = clump(mood.grass);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  material.defines = { STANDARD: '', GK_LEAF: '0.7' };
  material.onBeforeCompile = (s) => {
    s.uniforms.gkTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShade;\nuniform float gkTime;\nvarying float vShade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
float fade = 1.0 - smoothstep(${(range * 0.6).toFixed(1)}, ${range.toFixed(1)}, distance(root.xz, cameraPosition.xz));
transformed *= fade;
float sway = position.y * position.y;
float gust = sin(gkTime * 1.7 + root.x * 0.23 + root.z * 0.31) + 0.5 * sin(gkTime * 3.9 + root.x * 0.9);
transformed.x += gust * sway * 0.55;
transformed.z += gust * sway * 0.3;
vShade = aShade;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#define GK_SHADE\n#include <common>\nvarying float vShade;\nfloat gkShade;')
      .replace('#include <map_fragment>', 'gkShade = vShade;')
      // blades are lit from above on both faces
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };

  const dummy = new THREE.Object3D();
  const meshes = [];
  function add(strip) {
    const n = strip.spots.length / 5, g = base.clone(), shade = new Float32Array(n);
    const mesh = new THREE.InstancedMesh(g, material, n);
    for (let i = 0; i < n; i++) {
      const [x, y, z, turn, size] = strip.spots.subarray(i * 5, i * 5 + 5);
      dummy.position.set(x - strip.x, y - strip.y, z - strip.z);
      dummy.rotation.y = turn;
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      shade[i] = sunVisibility(x, z);
    }
    g.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 1));
    mesh.position.set(strip.x, strip.y, strip.z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    add,
    update(t, focus) {
      time.value = t;
      for (const mesh of meshes) mesh.visible = Math.hypot(mesh.position.x - focus.x, mesh.position.z - focus.z) < range + 20;
    },
    dispose() {
      for (const m of meshes) { m.geometry.dispose(); m.dispose(); }
      base.dispose();
      material.dispose();
      scene.remove(group);
    },
  };
}
