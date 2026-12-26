// One shader for everything on a kart: a texture array picks the substance per vertex, then edge wear, scratches and
// dust are laid over it from the baked occlusion, so a whole kart needs very few draw calls and very little memory.
import * as THREE from 'three';
import { assets } from './assets.js';

const VERTEX = `
attribute vec2 kuv; attribute vec4 data;
varying vec2 vKuv; varying vec4 vData; varying vec3 vRest;
`;
const FRAGMENT = `
uniform mediump sampler2DArray kColor, kNormal, kOrm;
uniform sampler2D kGrunge;
uniform vec3 uPaint, uAccent; uniform float uMetal, uSeed, uDirt, uWear;
varying vec2 vKuv; varying vec4 vData; varying vec3 vRest;
float kWear, kDust, kAo; vec4 kOrmS;
`;
const SURFACE = `
float layer = floor(vData.x + 0.5), tint = floor(vData.w + 0.5);
kAo = vData.y / 255.0;
vec4 base = texture(kColor, vec3(vKuv, layer));
kOrmS = texture(kOrm, vec3(vKuv, layer));
vec3 gr = texture2D(kGrunge, vKuv * 0.31 + vec2(uSeed, layer * 0.137)).rgb;
vec3 gw = texture2D(kGrunge, vRest.xz * 0.9 + vRest.y * vec2(0.7, -0.6) + uSeed).rgb;
if (tint > 0.5) {
  vec3 dye = tint > 1.5 ? uAccent : uPaint;
  if (layer == 10.0) {
    // suit panels: the edge channel holds a smooth field, so the seams stay crisp on any triangles
    float m = vData.z / 255.0, w = fwidth(m) + 0.001;
    dye = mix(dye, vec3(0.012), smoothstep(0.35 - w, 0.35 + w, m));
    dye = mix(dye, uAccent, smoothstep(0.65 - w, 0.65 + w, m));
  }
  base.rgb *= dye;
}
base.rgb *= 0.9 + 0.2 * gw.g;
float painted = float(layer < 0.5 || layer == 3.0);
float cloth = float(layer == 10.0 || layer == 14.0);
kWear = clamp(smoothstep(0.42, 0.8, vData.z / 255.0 * (0.35 + gw.g * 0.8 + gr.b * 0.5)) + painted * smoothstep(0.45, 0.8, gr.r) * smoothstep(0.45, 0.75, gw.g)
  + painted * uWear * smoothstep(0.56, 0.72, gw.g * 0.65 + gw.b * 0.25 + gr.g * 0.3), 0.0, 1.0);
kWear *= 1.0 - cloth;
vec3 under = painted > 0.5 ? mix(vec3(0.33, 0.34, 0.35), vec3(0.16, 0.08, 0.04), step(0.62 - uWear * 0.3, gw.b)) : base.rgb * 1.9 + 0.03;
base.rgb = mix(base.rgb, under, kWear * (painted > 0.5 ? 0.9 : 0.6));
float low = smoothstep(0.02, -0.34, vRest.y) * uDirt;
kDust = smoothstep(0.35, 1.15, (1.0 - kAo) * 1.1 + low * (0.45 + gw.b * 0.6) + gw.g * 0.35 - 0.2);
kDust *= (layer == 13.0 ? 0.15 : 1.0);
base.rgb = mix(base.rgb, vec3(0.19, 0.14, 0.09) * (0.7 + gw.b * 0.6), kDust * 0.75);
diffuseColor.rgb *= base.rgb * mix(1.0, kAo, 0.45);
`;
const NORMAL = `
{
  vec3 n = texture(kNormal, vec3(vKuv, floor(vData.x + 0.5))).xyz * 2.0 - 1.0;
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 st0 = dFdx(vKuv), st1 = dFdy(vKuv);
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  if (det > 0.0) { float s = inversesqrt(det); normal = normalize(T * n.x * s + B * n.y * s + normal * n.z); }
}
`;

export function kartMaterial({ clearcoat = false, uniforms }) {
  const t = assets.textures;
  const material = clearcoat
    ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.07 })
    : new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { kColor: { value: t.color }, kNormal: { value: t.normal }, kOrm: { value: t.orm }, kGrunge: { value: t.grunge } });
    shader.vertexShader = VERTEX + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvKuv = kuv; vData = data; vRest = position;');
    shader.fragmentShader = FRAGMENT + shader.fragmentShader
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(kOrmS.g, painted > 0.5 ? 0.38 : kOrmS.g * 0.7, kWear), 0.95, kDust);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(kOrmS.b, tint > 0.5 && layer < 0.5 ? uMetal : 0.0); metalnessFactor = mix(mix(metalnessFactor, painted > 0.5 ? 0.8 : metalnessFactor, kWear), 0.0, kDust);')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= (1.0 - kDust) * (1.0 - kWear);\n#endif')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= kAo; reflectedLight.indirectSpecular *= mix(1.0, kAo, 0.8);');
  };
  material.customProgramCacheKey = () => (clearcoat ? 'kart-coat' : 'kart');
  return material;
}

export function paintUniforms(paint, seed = 0, dirt = 1, wear = 0) {
  return {
    uPaint: { value: new THREE.Color(paint.color) }, uAccent: { value: new THREE.Color(paint.accent) },
    uMetal: { value: paint.metal ?? 0 }, uSeed: { value: seed }, uDirt: { value: dirt }, uWear: { value: wear },
  };
}
