// Spectators and flags: figures that cheer, cloth that ripples.
import { assetJson } from '../../core/files.js';
import * as THREE from 'three';
import { scatter } from './scatter.js';

// Spectators are photographs of rendered people (crowd.webp, four poses each) on cards that turn to the
// camera: one draw for the whole course. They bob, clap and throw their arms up, each in their own time.
function cardMaterial(kit, map, normalMap) {
  const night = !!kit.track.def.night;
  const m = new THREE.MeshStandardMaterial({ map, normalMap, alphaTest: 0.5, roughness: 0.9, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: night ? 0.07 : 0.14 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = kit.time;
    sh.vertexShader = 'attribute vec4 aRect;\nattribute vec3 aPose;\nuniform float uTime;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        {
          float ph = aPose.x, t = uTime * (0.45 + aPose.y * 0.5) + ph * 7.0;
          // keen ones wave and cheer, the rest stand and clap now and then
          float frame = aPose.y > 0.45 ? (fract(t * 0.35) < 0.75 ? 2.0 + step(0.5, fract(t * 2.2)) : 1.0) : (fract(t * 0.3) < 0.4 ? step(0.5, fract(t * 3.0)) : 0.0);
          vec2 at = aRect.xy + uv * aRect.zw + vec2(frame * aPose.z, 0.0);
          vMapUv = at; vNormalMapUv = at; vEmissiveMapUv = at;
        }`)
      .replace('#include <beginnormal_vertex>', `
        // turn about the upright axis until the card faces the camera
        vec3 base = instanceMatrix[3].xyz;
        vec2 to = normalize(cameraPosition.xz - base.xz + vec2(1e-4));
        vec3 across = vec3(to.y, 0.0, -to.x), front = vec3(to.x, 0.0, to.y);
        vec3 objectNormal = front;`)
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
      .replace('#include <project_vertex>', `
        float near = step(distance(cameraPosition.xz, base.xz), 240.0);
        float bob = max(0.0, sin(uTime * 6.0 + aPose.x * 40.0)) * 0.06 * step(0.7, aPose.y);
        vec3 world = base + (across * position.x * length(instanceMatrix[0].xyz) + vec3(0.0, position.y * length(instanceMatrix[1].xyz) + bob, 0.0)) * near;
        transformed = world;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed, 1.0);');
  };
  m.customProgramCacheKey = () => 'crowd-card';
  return kit.own(m);
}

// people: [{ x, y, z, yaw }]
export async function crowd(kit, people) {
  if (!people.length) return;
  const [map, normal, atlas] = await Promise.all([
    kit.texture('crowd.webp'), kit.texture('crowd_normal.webp'),
    assetJson('props/crowd.json'),
  ]);
  normal.colorSpace = THREE.NoColorSpace;
  // umbrellas in the rain, and no shirtsleeves
  const wanted = kit.track.def.night ? 'rain' : 'sun';
  const cast = atlas.people.filter((p) => p.tags.includes(wanted) || p.tags.includes('any'));
  const geometry = kit.own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const rect = new Float32Array(people.length * 4), pose = new Float32Array(people.length * 3);
  const mesh = kit.own(new THREE.InstancedMesh(geometry, cardMaterial(kit, map, normal), people.length));
  const m = new THREE.Matrix4();
  people.forEach((at, i) => {
    const who = cast[Math.floor(kit.rand() * cast.length)], [u0, v0, u1, v1] = who.frames[0], scale = 0.93 + kit.rand() * 0.12;
    rect.set([u0, v0, u1 - u0, v1 - v0], i * 4);
    pose.set([kit.rand(), kit.rand(), who.frames[1][0] - u0], i * 3);
    mesh.setMatrixAt(i, m.makeScale(who.width * scale, who.height * scale, 1).setPosition(at.x, at.y, at.z));
  });
  geometry.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4));
  geometry.setAttribute('aPose', new THREE.InstancedBufferAttribute(pose, 3));
  mesh.name = 'dress-crowd';
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  kit.ctx.add(mesh, { cull: null });
}

// Knots of spectators standing behind the barrier between two distances along the road.
export function gather(kit, list, from, to, side, { count, out = 1.3, deep = 2.5 }) {
  for (let n = 0, guard = 0; n < count && guard < count * 4; guard++) {
    const s = from + kit.rand() * (to - from);
    const knot = 2 + Math.floor(kit.rand() * 5);
    for (let k = 0; k < knot && n < count; k++) {
      const at = s + (kit.rand() - 0.5) * 2.6, o = out + kit.rand() * deep;
      const p = kit.beside(at, side, o);
      if (kit.clearance(p.x, p.z).dist < 1.0) continue;
      const y = o < 2.6 ? kit.beside(at, side, 0).y : kit.ground(p.x, p.z);
      list.push({ x: p.x, y: y - 0.06, z: p.z, yaw: kit.yawAt(at, side) + (kit.rand() - 0.5) * 1.1 });
      n++;
    }
  }
}

// flags: [{ x, y, z, yaw, color }]
export function flags(kit, items, { map = null } = {}) {
  const cloth = new THREE.PlaneGeometry(1.5, 0.95, 10, 4).translate(0.78, 3.6, 0);
  const pole = new THREE.CylinderGeometry(0.035, 0.05, 4.2, 6).translate(0, 2.0, 0);
  const fabric = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.75 });
  fabric.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = kit.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float k = transformed.x / 1.55;
      float ph = instanceMatrix[3].x + instanceMatrix[3].z;
      transformed.z += (sin(transformed.x * 4.2 - uTime * 6.5 + ph) * 0.17 + sin(transformed.x * 9.0 + transformed.y * 5.0 - uTime * 11.0) * 0.04) * k;
      transformed.y -= k * k * (0.12 + 0.06 * sin(uTime * 2.1 + ph));`);
  };
  fabric.customProgramCacheKey = () => 'flag';
  const metal = kit.plain('alu', { color: 0xaab0b6, metalness: 0.85, roughness: 0.35 });
  pole.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pole.attributes.position.count * 3).fill(1), 3));
  kit.own(fabric);
  scatter(kit, [{ far: 280, castShadow: true, parts: [{ geometry: kit.own(cloth), material: fabric }, { geometry: kit.own(pole), material: metal }] }], items);
}

export const FLAG_COLORS = [[0.55, 0.03, 0.02], [0.02, 0.12, 0.35], [0.75, 0.45, 0.02], [0.7, 0.68, 0.62], [0.03, 0.22, 0.08]];
