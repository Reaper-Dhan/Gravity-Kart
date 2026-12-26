// What falls from the sky: rain streaks and splashes, or drifting ash.
import * as THREE from 'three';
import { rng } from '../core/math.js';

const BOX = [36, 22, 36];

const RAIN_VERT = `
attribute vec3 seed; uniform float time; uniform vec3 eye, drift; varying vec2 vUv; varying float vFade;
void main() {
  vUv = uv;
  vec3 box = vec3(${BOX.join('.0, ')}.0);
  vec3 p = seed * box + drift * time * (0.85 + 0.3 * seed.y);
  p = eye + mod(p - eye, box) - box * 0.5;
  vec3 along = normalize(drift);
  vec3 across = normalize(cross(along, p - eye));
  p += across * position.x * 0.012 + along * position.y * 0.75;
  float d = distance(p, eye);
  vFade = smoothstep(1.2, 3.5, d) * (1.0 - smoothstep(12.0, 18.0, d));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAG = `
varying vec2 vUv; varying float vFade;
void main() {
  float a = (1.0 - abs(vUv.x * 2.0 - 1.0)) * sin(vUv.y * 3.1416) * vFade * 0.3;
  gl_FragColor = vec4(vec3(0.42, 0.48, 0.6), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const ASH_VERT = `
attribute vec3 seed; uniform float time; uniform vec3 eye, drift; varying vec2 vUv; varying float vFade;
void main() {
  vUv = uv;
  vec3 box = vec3(${BOX.join('.0, ')}.0);
  vec3 p = seed * box + drift * time * (0.6 + 0.8 * seed.x);
  p += vec3(sin(time * 0.9 + seed.z * 40.0), sin(time * 0.6 + seed.x * 40.0) * 0.4, cos(time * 0.8 + seed.y * 40.0)) * 0.8;
  p = eye + mod(p - eye, box) - box * 0.5;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * (0.018 + 0.03 * seed.y * seed.z);
  float d = -mv.z;
  vFade = smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(12.0, 19.0, d));
  gl_Position = projectionMatrix * mv;
}`;
const ASH_FRAG = `
varying vec2 vUv; varying float vFade;
void main() {
  float a = (1.0 - smoothstep(0.2, 0.5, length(vUv - 0.5))) * vFade * 0.6;
  gl_FragColor = vec4(vec3(0.12, 0.1, 0.1), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SPLASH_VERT = `
attribute vec4 spot; uniform float time; varying vec2 vUv; varying float vAge;
void main() {
  vUv = uv;
  vAge = fract(time * 2.4 + spot.w);
  vec3 p = spot.xyz + vec3(position.x, 0.0, -position.y) * (0.012 + vAge * 0.055);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SPLASH_FRAG = `
varying vec2 vUv; varying float vAge;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = smoothstep(0.55, 0.8, r) * (1.0 - smoothstep(0.85, 1.0, r)) * (1.0 - vAge) * 0.22;
  gl_FragColor = vec4(vec3(0.5, 0.56, 0.68), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createWeather({ scene, track, mood, quality, time }) {
  if (!mood.weather) return { update() {}, dispose() {} };
  const rain = mood.weather === 'rain';
  const roll = rng('weather');
  const count = rain ? quality.rain : Math.round(quality.rain / 5);
  const owned = [];

  function instanced(n, attribute, size, data, vertexShader, fragmentShader, uniforms) {
    const plane = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position);
    g.setAttribute('uv', plane.attributes.uv);
    g.setAttribute(attribute, new THREE.InstancedBufferAttribute(data, size));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 60;
    scene.add(mesh);
    owned.push(mesh);
    return mesh;
  }

  const seeds = Float32Array.from({ length: count * 3 }, roll);
  const eye = { value: new THREE.Vector3() };
  const drift = { value: rain ? new THREE.Vector3(1.6, -13, 0.8) : new THREE.Vector3(0.9, -0.55, 0.5) };
  const falling = instanced(count, 'seed', 3, seeds, rain ? RAIN_VERT : ASH_VERT, rain ? RAIN_FRAG : ASH_FRAG, { time, eye, drift });
  falling.onBeforeRender = (r, s, camera) => eye.value.copy(camera.position);

  // splashes: drops landing on the road just ahead
  const N = rain ? Math.round(quality.rain / 14) : 0;
  const spots = new Float32Array(N * 4);
  let splash = null, at = -1e9;
  if (N) splash = instanced(N, 'spot', 4, spots, SPLASH_VERT, SPLASH_FRAG, { time });
  const f = {};
  const scatter = (s0) => {
    const r = rng(Math.round(s0));
    for (let i = 0; i < N; i++) {
      track.frame(s0 + r() * 32 - 6, f);
      const d = (r() - 0.5) * 2 * (f.half + 0.5);
      spots.set(f.gap ? [0, -1e4, 0, 0] : [f.x + f.rx * d, f.y + f.ry * d + 0.012, f.z + f.rz * d, r()], i * 4);
    }
    splash.geometry.attributes.spot.needsUpdate = true;
  };

  return {
    update(dt, focus) {
      if (splash && Math.abs(focus.s - at) > 6) scatter((at = focus.s));
    },
    dispose() {
      for (const m of owned) { m.geometry.dispose(); m.material.dispose(); scene.remove(m); }
    },
  };
}
