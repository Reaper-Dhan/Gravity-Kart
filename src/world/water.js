// The harbour and the lava fields.
import * as THREE from 'three';
import { createMirror } from './mirror.js';

// Dark harbour water: a mesh that waves really lift, and a mirror picture of the quay bent by the same waves.
const WAVES = [[0.8, 0.6, 7.3, 0.035], [-0.3, 0.95, 3.1, 0.03], [0.95, -0.31, 1.7, 0.025], [-0.7, -0.71, 0.9, 0.02]]; // direction, length in m, steepness
const f = (v) => v.toFixed(5);
const PHASE = ([x, z, len]) => { const k = (Math.PI * 2) / len; return `p.x * ${f(x * k)} + p.y * ${f(z * k)} - gkTime * ${f(Math.sqrt(9.81 * k))}`; };
const MOTION = `
uniform float gkTime;
float gkLift(vec2 p) { return ${WAVES.slice(0, 3).map((w) => `sin(${PHASE(w)}) * ${f((w[3] * w[2]) / (Math.PI * 2) * 2.2)}`).join(' + ')}; }
vec2 gkSlope(vec2 p) { return ${WAVES.map((w) => `vec2(${f(w[0])}, ${f(w[1])}) * cos(${PHASE(w)}) * ${f(w[3])}`).join(' + ')}; }`;

// rings of quads round the player, finer near by: waves need points to lift
function rings() {
  const radii = [0], pos = [], index = [], AROUND = 96;
  for (let r = 1.5, d = 1.1; r < 5000; r += d) { radii.push(r); d *= r < 60 ? 1.02 : 1.35; }
  for (const r of radii) for (let k = 0; k < AROUND; k++) { const a = (k / AROUND) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
  for (let j = 0; j < radii.length - 1; j++) for (let k = 0; k < AROUND; k++) {
    const a = j * AROUND + k, b = j * AROUND + ((k + 1) % AROUND);
    index.push(a, b, a + AROUND, b, b + AROUND, a + AROUND);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

function sea(y, centre, time, mirror) {
  const m = new THREE.MeshStandardMaterial({ color: 0x05090d, roughness: 0.09, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.gkTime = time;
    Object.assign(s.uniforms, mirror.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 gkW;\n${MOTION}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
gkW = (modelMatrix * vec4(position, 1.0)).xyz;
transformed.y += gkLift(gkW.xz) * (1.0 - smoothstep(25.0, 70.0, length(position.xz)));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 gkW;\nuniform sampler2D gkMirror;\nuniform mat4 gkMirrorMatrix;\nuniform float gkMirrorOn;\nvec2 gkBend;\n${MOTION}`)
      .replace('#include <normal_fragment_maps>', `
float calm = 1.0 - smoothstep(60.0, 700.0, length(vViewPosition));
gkBend = gkSlope(gkW.xz) * (0.25 + 0.75 * calm);
normal = normalize(mat3(viewMatrix) * vec3(-gkBend.x, 1.0, -gkBend.y));`)
      .replace('#include <opaque_fragment>', `
if (gkMirrorOn > 0.0) {
  vec4 at = gkMirrorMatrix * vec4(gkW.x, gkW.y, gkW.z, 1.0);
  vec2 uv = at.xy / at.w + gkBend * vec2(0.5, 1.1);
  float glance = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
  outgoingLight = mix(outgoingLight, texture2D(gkMirror, clamp(uv, 0.002, 0.998)).rgb, gkMirrorOn * (0.06 + 0.86 * glance));
}
#include <opaque_fragment>`)
      // with the mirror picture there is nothing left for the screen-space pass to do
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = mix(0.15, 1.0, gkMirrorOn);');
  };
  const mesh = new THREE.Mesh(rings(), m);
  mesh.position.set(centre.x, y, centre.z);
  mesh.frustumCulled = false;
  return mesh;
}

const LAVA_VERT = `
#include <fog_pars_vertex>
varying vec3 gkW; varying vec2 vUv;
void main() {
  vUv = uv;
  gkW = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = viewMatrix * vec4(gkW, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const LAVA_FRAG = `
uniform sampler2D noise; uniform float time;
varying vec3 gkW; varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  vec2 p = vec2(vUv.x, vUv.y - time * 1.1) / 38.0;
  vec4 warp = texture2D(noise, p * 0.7 + vec2(0.0, time * 0.003));
  vec4 a = texture2D(noise, p * 1.9 + warp.rg * 0.22);
  vec4 b = texture2D(noise, p * 6.3 - warp.ba * 0.12);
  // bright seams between plates of cooling crust
  float seam = 1.0 - smoothstep(0.0, 0.065, abs(a.r - 0.5) + (b.g - 0.5) * 0.09);
  float open = smoothstep(0.66, 0.86, a.b * 0.6 + warp.r * 0.5);
  float heat = clamp(seam * (0.55 + 0.9 * b.r) + open, 0.0, 1.3);
  vec3 crust = vec3(0.018, 0.012, 0.01) * (0.5 + 1.5 * b.b);
  vec3 hot = mix(vec3(0.7, 0.04, 0.004), vec3(3.4, 0.85, 0.05), smoothstep(0.35, 1.1, heat));
  float pulse = 0.85 + 0.15 * sin(time * 1.3 + warp.g * 20.0);
  gl_FragColor = vec4(crust + hot * smoothstep(0.08, 0.7, heat) * pulse, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ribbons following each lava stretch of road, well below it
function lava(track, mood, noise, time) {
  const B = mood.basin, material = new THREE.ShaderMaterial({
    vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), noise: { value: noise }, time },
  });
  const spans = [];
  for (const q of track.sections) {
    if (!(q.feature ?? '').includes(B.match) && !(q.tag ?? '').includes(B.match)) continue;
    const last = spans[spans.length - 1];
    if (last && q.s0 - last[1] < 40) last[1] = q.s1; else spans.push([q.s0, q.s1]);
  }
  const meshes = [], glows = [], f = {};
  const across = [-B.width, -35, -14, 0, 14, 35, B.width];
  for (const [s0, s1] of spans) {
    const from = Math.max(0, s0 - 30), to = Math.min(track.length, s1 + 30), pos = [], uv = [], index = [];
    const o = track.frame(from);
    const ox = o.x, oy = o.y, oz = o.z;
    let rows = 0;
    for (let s = from; s <= to; s += 6, rows++) {
      track.frame(s, f);
      const flat = Math.hypot(f.rx, f.rz), x = f.rx / flat, z = f.rz / flat;
      for (const d of across) {
        pos.push(f.x + x * d - ox, f.y - B.depth - Math.abs(d) * 0.012 - oy, f.z + z * d - oz);
        uv.push(d, s);
      }
      if (rows % 6 === 3) glows.push([f.x + x * (f.half + 9) * (rows % 12 === 3 ? 1 : -1), f.y - B.depth + 3, f.z + z * (f.half + 9) * (rows % 12 === 3 ? 1 : -1)]);
    }
    const W = across.length;
    for (let j = 0; j < rows - 1; j++) for (let c = 0; c < W - 1; c++) {
      const a = j * W + c, b = a + 1, e = a + W, d = e + 1;
      index.push(a, b, e, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, material);
    mesh.position.set(ox, oy, oz);
    meshes.push(mesh);
  }
  return { meshes, material, glows };
}

export function createWater({ scene, track, mood, noise, time, seaY, centre, light, quality }) {
  const B = mood.basin, meshes = [], materials = [];
  let mirror = null;
  if (B?.water === 'sea' && seaY !== null) {
    mirror = createMirror(seaY, track.sections.filter((q) => (q.feature ?? '').includes(B.match)), quality);
    const m = sea(seaY, centre, time, mirror);
    mirror.hide(m);
    meshes.push(m);
    materials.push(m.material);
  }
  if (B?.water === 'lava') {
    const l = lava(track, mood, noise, time);
    meshes.push(...l.meshes);
    materials.push(l.material);
    for (const [x, y, z] of l.glows) light({ position: [x, y, z], color: 0xff5a14, intensity: 900, distance: 55, decay: 2 });
  }
  if (meshes.length) scene.add(...meshes);
  return {
    y: seaY,
    mirror,
    // the mesh goes along with the player, in steps so that its points stay where the waves are sampled
    update(focus) { if (mirror) { meshes[0].position.x = Math.round(focus.x / 2) * 2; meshes[0].position.z = Math.round(focus.z / 2) * 2; } },
    dispose() {
      mirror?.dispose();
      for (const m of meshes) { m.geometry.dispose(); scene.remove(m); }
      for (const m of materials) m.dispose();
    },
  };
}
