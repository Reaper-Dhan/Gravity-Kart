// Terrain meshes (built in a worker) and their material: four texture layers blended by slope, height and verge.
import TerrainWorker from './terrain.worker.js?worker&inline';
import * as THREE from 'three';
import { createGround, GRASS_STRIP } from './ground.js';

const PARS = `
#define GK_SHADE
uniform sampler2D gkNoise;
uniform sampler2D map0, map1, map2, map3, nrm0, nrm1, nrm2, nrm3;
uniform vec3 avg0, avg1, avg2, avg3, tint0, tint1, tint2, tint3;
uniform vec4 gkScale, gkRough, gkRule, gkCone;
varying vec3 gkW, gkN;
varying vec4 gkD;
float gkShade, gkR;
vec3 gkNormal;
// near detail modulated by a much larger copy of itself, which takes over with distance: no visible tiling
vec3 gkLayer(sampler2D tex, vec2 uv, vec2 dx, vec2 dy, float far, vec3 avg) {
  const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  vec3 b = textureGrad(tex, turn * uv * 0.113 + 0.37, turn * dx * 0.113, turn * dy * 0.113).rgb;
  if (far > 0.99) return b;
  vec3 a = textureGrad(tex, uv, dx, dy).rgb;
  vec3 wide = clamp(b / max(avg, vec3(0.02)), 0.4, 1.9);
  return mix(a * mix(vec3(1.0), wide, 0.55), a * 0.35 * wide + b * 0.65, far);
}
vec2 gkTilt(sampler2D tex, vec2 uv, vec2 dx, vec2 dy, float relief) {
  return relief > 0.0 ? textureGrad(tex, uv, dx, dy).xy * 2.0 - 1.0 : vec2(0.0);
}
`;

const SURFACE = `
{
  float dist = length(vViewPosition);
  float far = smoothstep(18.0, 120.0, dist), relief = 1.0 - smoothstep(30.0, 160.0, dist);
  vec3 N = normalize(gkN);
  vec4 n1 = texture2D(gkNoise, gkW.xz / 47.0), n2 = texture2D(gkNoise, gkW.xz / 331.0), n3 = texture2D(gkNoise, gkW.xz / 7.3);
  vec2 p = gkW.xz, px = dFdx(p), py = dFdy(p);
  float snowy = step(gkRule.z, 9000.0);
  float steep = 1.0 - smoothstep(gkRule.x, gkRule.y, N.y + (n1.g - 0.5) * 0.2 + (n3.b - 0.5) * 0.08);
  float wAlt = smoothstep(0.38, 0.62, gkD.x + (n3.r - 0.5) * 0.7 + (n1.b - 0.5) * 0.3);
  vec4 n4 = texture2D(gkNoise, gkW.xz / 2.1);
  float wTop = smoothstep(0.46, 0.54, gkD.y + (n1.r - 0.5) * 0.45 + (n3.g - 0.5) * 0.35 + (n4.r - 0.5) * 0.2 * relief);
  wTop *= mix(1.0, smoothstep(0.5, 0.74, N.y + (n3.a - 0.5) * 0.25), snowy);
  float wRock = steep * (1.0 - wTop * snowy);
  // ribs and gullies the far meshes are too coarse to hold
  float farRelief = smoothstep(60.0, 320.0, dist);
  vec3 crag = vec3(0.0);
  if (farRelief > 0.0) {
    vec2 q = (gkW.xz + gkW.y * vec2(0.7, -0.5)) / 420.0;
    float h0 = texture2D(gkNoise, q).r;
    crag = vec3(h0 - texture2D(gkNoise, q + vec2(0.012, 0.0)).r, 0.0, h0 - texture2D(gkNoise, q + vec2(0.0, 0.012)).r) * 14.0 * farRelief * (0.35 + steep);
  }
  vec3 col = vec3(0.0), nw = N;
  float rough = 0.9;
  if (wRock < 0.995) {
    vec2 uv = p / gkScale.x;
    col = gkLayer(map0, uv, px / gkScale.x, py / gkScale.x, far, avg0) * tint0;
    vec2 t = gkTilt(nrm0, uv, px / gkScale.x, py / gkScale.x, relief);
    rough = gkRough.x;
    if (wAlt > 0.005) {
      vec2 u = p / gkScale.y;
      col = mix(col, gkLayer(map1, u, px / gkScale.y, py / gkScale.y, far, avg1) * tint1, wAlt);
      t = mix(t, gkTilt(nrm1, u, px / gkScale.y, py / gkScale.y, relief), wAlt);
      rough = mix(rough, gkRough.y, wAlt);
    }
#ifdef GK_WOODED
    if (wTop > 0.005) {
      // tree crowns seen from outside: one texture tile spans many trees, and a second, turned copy hides the repeats
      const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
      vec2 u = p / gkScale.w, v = turn * u * 0.71 + 0.37;
      vec2 ux = px / gkScale.w, uy = py / gkScale.w, vx = turn * ux * 0.71, vy = turn * uy * 0.71;
      float pick = smoothstep(0.42, 0.58, n1.g);
      vec3 leaf = mix(textureGrad(map3, u, ux, uy).rgb, textureGrad(map3, v, vx, vy).rgb, pick);
      vec2 dome = mix(textureGrad(nrm3, u, ux, uy).xy * 2.0 - 1.0, (textureGrad(nrm3, v, vx, vy).xy * 2.0 - 1.0) * turn, pick);
      leaf *= 1.0 - 0.6 * smoothstep(0.25, 0.8, length(dome)); // the gaps between crowns are dark
      col = mix(col, leaf * tint3, wTop);
      t = mix(t, vec2(0.0), wTop);
      crag = mix(crag * 0.2, vec3(dome.x, 0.0, dome.y) * 1.3, wTop);
      rough = mix(rough, gkRough.w, wTop);
    }
#else
    if (wTop > 0.005) {
      vec2 u = p / gkScale.w;
      col = mix(col, gkLayer(map3, u, px / gkScale.w, py / gkScale.w, far, avg3) * tint3, wTop);
      t = mix(t, gkTilt(nrm3, u, px / gkScale.w, py / gkScale.w, relief), wTop);
      rough = mix(rough, gkRough.w, wTop);
    }
#endif
    nw = N + vec3(t.x, 0.0, t.y) * relief;
  }
  if (wRock > 0.005) {
    // projected from the two sides, so cliffs are not smeared
    float ax = abs(N.x), az = abs(N.z);
    float toX = smoothstep(-0.08, 0.08, ax - az);
    vec2 wx = gkW.zy / gkScale.z, wz = gkW.xy / gkScale.z + 0.5;
    vec2 xdx = dFdx(wx), xdy = dFdy(wx), zdx = dFdx(wz), zdy = dFdy(wz);
    vec3 rock = vec3(0.0), rn = N;
    if (toX > 0.01) {
      rock += gkLayer(map2, wx, xdx, xdy, far, avg2) * toX;
      vec2 t = gkTilt(nrm2, wx, xdx, xdy, relief) * toX * (0.35 + 0.65 * relief);
      rn += vec3(0.0, t.y, t.x);
    }
    if (toX < 0.99) {
      rock += gkLayer(map2, wz, zdx, zdy, far, avg2) * (1.0 - toX);
      vec2 t = gkTilt(nrm2, wz, zdx, zdy, relief) * (1.0 - toX) * (0.35 + 0.65 * relief);
      rn += vec3(t.x, t.y, 0.0);
    }
    rock *= tint2;
#ifdef GK_STRATA
    float band = texture2D(gkNoise, vec2(n2.r * 0.15, (gkW.y + n1.r * 7.0) / 83.0)).r;
    float thin = texture2D(gkNoise, vec2(0.3, (gkW.y + n1.g * 4.0) / 21.0)).g;
    rock *= mix(vec3(0.72, 0.62, 0.6), vec3(1.3, 1.18, 1.0), smoothstep(0.3, 0.7, band)) * (0.8 + 0.4 * thin);
#endif
    col = mix(col, rock, wRock);
    nw = mix(nw, rn, wRock);
    rough = mix(rough, gkRough.z, wRock);
  }
  // broad patches of lighter, darker and warmer ground
  col *= 0.72 + 0.56 * n2.g;
  col *= mix(vec3(1.0), vec3(1.14, 1.02, 0.82), smoothstep(0.52, 0.75, n1.a) * (1.0 - wTop * snowy) * 0.7);
  diffuseColor.rgb = col;
  gkR = rough;
  gkNormal = normalize(nw + crag);
  col *= 1.0 - 0.3 * clamp(length(crag.xz), 0.0, 1.0) * wRock;
  diffuseColor.rgb = col;
  gkShade = gkD.z;
}
`;

const LAVA_VEINS = `#include <emissivemap_fragment>
#ifdef GK_CONE
{
  // lava running down from the crater
  vec3 q = gkW - gkCone.xyz;
  float r = length(q.xz);
  if (r < 620.0 && q.y > -420.0) {
    float a = atan(q.z, q.x);
    float vein = texture2D(gkNoise, vec2(a * 0.9 + texture2D(gkNoise, vec2(r / 420.0, a)).r * 0.09, r / 2600.0)).g;
    float hot = smoothstep(0.035, 0.0, abs(vein - 0.56)) * smoothstep(620.0, 120.0, r) + smoothstep(115.0, 75.0, r);
    totalEmissiveRadiance += vec3(5.0, 1.1, 0.12) * hot;
  }
}
#endif`;

export function terrainMaterial(materials, mood, noise, cone) {
  const G = mood.ground, layers = [G.base, G.alt, G.rock, G.top];
  const u = {
    gkNoise: { value: noise },
    gkScale: { value: new THREE.Vector4(...layers.map((l) => l.scale)) },
    gkRough: { value: new THREE.Vector4(...layers.map((l) => l.rough)) },
    gkRule: { value: new THREE.Vector4(G.slope[0], G.slope[1], G.snowLine, 0) },
    gkCone: { value: cone ? new THREE.Vector4(cone.x, cone.y, cone.z, 1) : new THREE.Vector4() },
  };
  layers.forEach((l, i) => {
    u[`map${i}`] = { value: materials.texture(l.tex, 'color') };
    u[`nrm${i}`] = { value: materials.texture(l.tex, 'normal') };
    u[`avg${i}`] = { value: materials.texture(l.tex, 'color').userData.avg };
    u[`tint${i}`] = { value: new THREE.Color(...l.tint) };
  });
  const m = new THREE.MeshStandardMaterial({ metalness: 0 });
  m.defines = { STANDARD: '' };
  if (G.strata) m.defines.GK_STRATA = '';
  if (G.wooded) m.defines.GK_WOODED = '';
  if (cone) m.defines.GK_CONE = '';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 gkData;\nvarying vec3 gkW, gkN;\nvarying vec4 gkD;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngkW = (modelMatrix * vec4(position, 1.0)).xyz;\ngkN = normal;\ngkD = gkData;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gkR;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * gkNormal);')
      .replace('#include <emissivemap_fragment>', LAVA_VEINS)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gkD.w;\nreflectedLight.indirectSpecular *= gkD.w * gkD.w;');
  };
  return m;
}

// Chunks are merged per district, so the whole land costs a few draw calls.
const DISTRICT = 480, FAR = 768;
const COARSE = 260; // metres from which a district is drawn with its coarse triangles
const district = (c, centre) => (c.size >= FAR
  ? `far ${c.x + c.size / 2 > centre.x} ${c.z + c.size / 2 > centre.z}`
  : `${Math.floor((c.x + c.size / 2) / DISTRICT)} ${Math.floor((c.z + c.size / 2) / DISTRICT)}`);

function merge(parts) {
  const y = parts[0].y, x = Math.min(...parts.map((p) => p.x)), z = Math.min(...parts.map((p) => p.z));
  let verts = 0, corners = 0, few = 0;
  for (const p of parts) { verts += p.pos.length / 3; corners += p.index.length; few += p.coarse.length; }
  const pos = new Float32Array(verts * 3), nor = new Int8Array(verts * 4), data = new Uint8Array(verts * 4), index = new Uint32Array(corners), coarse = new Uint32Array(few);
  const box = new THREE.Box3();
  let v = 0, i = 0, j = 0;
  for (const p of parts) {
    const dx = p.x - x, dy = p.y - y, dz = p.z - z, n = p.pos.length / 3;
    for (let k = 0; k < n; k++) { pos[(v + k) * 3] = p.pos[k * 3] + dx; pos[(v + k) * 3 + 1] = p.pos[k * 3 + 1] + dy; pos[(v + k) * 3 + 2] = p.pos[k * 3 + 2] + dz; }
    nor.set(p.nor, v * 4);
    data.set(p.data, v * 4);
    for (let k = 0; k < p.index.length; k++) index[i + k] = p.index[k] + v;
    for (let k = 0; k < p.coarse.length; k++) coarse[j + k] = p.coarse[k] + v;
    j += p.coarse.length;
    box.expandByPoint(new THREE.Vector3(dx, p.minY - y, dz)).expandByPoint(new THREE.Vector3(dx + p.size, p.maxY - y, dz + p.size));
    v += n;
    i += p.index.length;
  }
  const g = new THREE.BufferGeometry(), far = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(index, 1));
  far.setIndex(new THREE.BufferAttribute(coarse, 1));
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('gkData', new THREE.BufferAttribute(data, 4, true));
  g.boundingBox = box;
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  for (const name in g.attributes) far.setAttribute(name, g.attributes[name]); // the same vertices
  far.boundingBox = g.boundingBox;
  far.boundingSphere = g.boundingSphere;
  return { near: g, far, box: box.clone().translate(new THREE.Vector3(x, y, z)), x, y, z };
}

// A few workers taking jobs off a queue
function createPool(size, hello) {
  const workers = [], idle = [], queue = [];
  let failed = null;
  const next = () => {
    while (idle.length && queue.length) {
      const w = idle.pop(), job = queue.shift();
      w.job = job;
      w.postMessage(job.message);
    }
  };
  for (let i = 0; i < size; i++) {
    const w = new TerrainWorker();
    w.onmessage = ({ data }) => { const { done } = w.job; idle.push(w); next(); done(data); };
    w.onerror = (e) => { failed?.(new Error(`terrain worker: ${e.message}`)); };
    w.postMessage(hello);
    workers.push(w);
    idle.push(w);
  }
  return {
    size,
    run: (message) => new Promise((done, reject) => { failed = reject; queue.push({ message, done }); next(); }),
    all: (message) => { for (const w of workers) w.postMessage(message); },
    end() { queue.length = 0; for (const w of workers) w.terminate(); },
  };
}

export function createTerrain({ scene, track, mood, quality, materials, noise, onProgress }) {
  const group = new THREE.Group();
  group.name = 'terrain';
  scene.add(group);
  const ground = createGround(track, mood);
  const G = mood.grass, density = G ? G.density * quality.grass : 0;
  const pool = createPool(Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)), { type: 'init', trackId: track.id, quads: quality.chunkQuads, density, reach: G?.reach });
  const material = terrainMaterial(materials, mood, noise, ground.cone);
  const { field } = ground;
  const pieces = [];
  const shade = { ...field, data: new Uint8Array(field.w * field.h) };

  // sun visibility at a point, from the baked field
  const sunVisibility = (x, z) => {
    const u = Math.max(0, Math.min(shade.w - 1.001, (x - shade.x0) / shade.cell));
    const v = Math.max(0, Math.min(shade.h - 1.001, (z - shade.z0) / shade.cell));
    const i = u | 0, j = v | 0, k = j * shade.w + i, a = u - i, b = v - j, d = shade.data;
    return ((d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + shade.w] * (1 - a) + d[k + shade.w + 1] * a) * b) / 255;
  };

  // jobs for consecutive bands of rows, joined again in order
  async function rows(type, Type, progress) {
    const out = new Type(field.w * field.h), band = Math.max(1, Math.ceil(field.h / (pool.size * 4))), jobs = [];
    let done = 0;
    const total = Math.ceil(field.h / band);
    for (let j0 = 0; j0 < field.h; j0 += band) {
      jobs.push(pool.run({ type, j0, j1: Math.min(field.h, j0 + band) }).then((part) => { out.set(part, j0 * field.w); progress(++done / total); }));
    }
    await Promise.all(jobs);
    return out;
  }

  async function build() {
    const heights = await rows('heights', Float32Array, (p) => onProgress(p * 0.2));
    let top = -Infinity;
    for (const h of heights) if (h > top) top = h;
    pool.all({ type: 'land', heights, top });
    shade.data = await rows('lit', Uint8Array, (p) => onProgress(0.2 + p * 0.1));
    pool.all({ type: 'land', shade });

    const chunks = ground.chunks(), districts = new Map();
    for (const c of chunks) {
      const key = district(c, ground.centre);
      if (!districts.has(key)) districts.set(key, { left: 0, parts: [] });
      districts.get(key).left++;
      c.key = key;
    }
    let done = 0;
    await Promise.all(chunks.map((chunk) => pool.run({ type: 'build', chunk }).then((part) => {
      const d = districts.get(chunk.key);
      d.parts.push(part);
      onProgress(0.3 + (++done / chunks.length) * 0.7);
      if (--d.left) return;
      const { near, far, box, x, y, z } = merge(d.parts);
      const mesh = new THREE.Mesh(near, material);
      pieces.push({ mesh, near, far, box });
      mesh.position.set(x, y, z);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 10;
      group.add(mesh);
      d.parts = null;
    })));
    return { group, shade, heights, districts: pieces.map((p) => p.mesh), seaY: ground.seaY, cone: ground.cone, centre: ground.centre, sunVisibility };
  }

  return {
    ready: build(),
    // Grass is not needed to start a race: the workers carry on and hand over one stretch at a time, from the grid down.
    grass(add) {
      const jobs = [];
      if (density > 0) for (let s0 = 0; s0 < track.length; s0 += GRASS_STRIP) jobs.push(pool.run({ type: 'grass', s0 }).then((strip) => strip && add(strip)));
      Promise.all(jobs).then(() => pool.end());
      return Promise.all(jobs.slice(0, 8)); // resolves once the stretches around the grid are in
    },
    height: (x, z) => ground.height(x, z, true),
    update(at) {
      for (const d of pieces) d.mesh.geometry = d.box.distanceToPoint(at) > COARSE ? d.far : d.near;
    },
    dispose() {
      pool.end();
      for (const d of pieces) { d.near.dispose(); d.far.dispose(); }
      material.dispose();
      scene.remove(group);
    },
  };
}
