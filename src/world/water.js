// The harbour and the lava fields.
import * as THREE from 'three';

// still, dark water: reflections come from the sky and from the post chain's screen-space pass
function sea(y, centre, time) {
  const m = new THREE.MeshStandardMaterial({ color: 0x05090d, roughness: 0.09, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.gkTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gkW;').replace('#include <begin_vertex>', '#include <begin_vertex>\ngkW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float gkTime; varying vec3 gkW;
vec2 gkWave(vec2 p, vec2 dir, float len, float amp) {
  float k = 6.2832 / len, w = sqrt(9.81 * k);
  return dir * cos(dot(p, dir) * k - gkTime * w) * amp;
}`)
      .replace('#include <normal_fragment_maps>', `
float calm = 1.0 - smoothstep(60.0, 700.0, length(vViewPosition));
vec2 slope = (gkWave(gkW.xz, vec2(0.8, 0.6), 7.3, 0.035) + gkWave(gkW.xz, vec2(-0.3, 0.95), 3.1, 0.03) + gkWave(gkW.xz, vec2(0.95, -0.31), 1.7, 0.025) + gkWave(gkW.xz, vec2(-0.7, -0.71), 0.9, 0.02)) * (0.25 + 0.75 * calm);
normal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.15;');
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2), m);
  mesh.position.set(centre.x, y, centre.z);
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

export function createWater({ scene, track, mood, noise, time, seaY, centre, light }) {
  const B = mood.basin, meshes = [], materials = [];
  if (B?.water === 'sea' && seaY !== null) {
    const m = sea(seaY, centre, time);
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
    dispose() {
      for (const m of meshes) { m.geometry.dispose(); scene.remove(m); }
      for (const m of materials) m.dispose();
    },
  };
}
