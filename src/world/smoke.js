// The volcano's smoke column: soft billboards rising from the crater and leaning with the wind.
import * as THREE from 'three';
import { rng } from '../core/math.js';

const VERT = `
#include <fog_pars_vertex>
attribute vec4 seed; uniform float time; varying vec2 vUv; varying float vAge; varying vec4 vSeed;
void main() {
  vUv = uv; vSeed = seed;
  float age = fract(seed.x + time * 0.006);
  vAge = age;
  float size = 90.0 + age * 520.0;
  vec3 p = vec3((seed.y - 0.5) * size * 0.45 + age * age * 900.0, age * 850.0, (seed.z - 0.5) * size * 0.45 + age * 260.0);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  float a = seed.w * 6.28 + time * 0.02 * (seed.y - 0.5);
  mvPosition.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
uniform sampler2D noise; varying vec2 vUv; varying float vAge; varying vec4 vSeed;
#include <fog_pars_fragment>
void main() {
  vec2 q = vUv - 0.5;
  float n = texture2D(noise, vUv * 0.55 + vSeed.yz).r * 0.65 + texture2D(noise, vUv * 1.7 + vSeed.zw).g * 0.35;
  float a = (1.0 - smoothstep(0.18, 0.5, length(q) + (n - 0.5) * 0.45)) * smoothstep(0.0, 0.05, vAge) * (1.0 - smoothstep(0.55, 1.0, vAge));
  if (a < 0.003) discard;
  vec3 col = mix(vec3(0.035, 0.024, 0.026), vec3(0.16, 0.1, 0.1), smoothstep(0.35, 0.75, n) * (q.y + 0.5));
  col += vec3(1.4, 0.32, 0.04) * exp(-vAge * 17.0);
  gl_FragColor = vec4(col, a * 0.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createSmoke({ scene, cone, noise, time }) {
  if (!cone) return { dispose() {} };
  const N = 46, roll = rng('smoke');
  const plane = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  g.setAttribute('uv', plane.attributes.uv);
  const seeds = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) seeds.set([i / N, roll(), roll(), roll()], i * 4);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = N;
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), noise: { value: noise }, time },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(cone.x, cone.y, cone.z);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { dispose() { g.dispose(); m.dispose(); scene.remove(mesh); } };
}
