// Aerial perspective for every material in the scene: three's fog chunks are replaced by a height fog
// that brightens towards the sun. scene.fog.density carries the altitude the haze pools under.
import * as THREE from 'three';

const original = {};
const NAMES = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment', 'lights_fragment_begin'];
const f = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
export const vec3 = (a) => `vec3(${a.map(f).join(',')})`;

export function sunDirection(mood, out = new THREE.Vector3()) {
  const a = (mood.sun.azimuth * Math.PI) / 180, e = (mood.sun.elevation * Math.PI) / 180;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

// GLSL: vec3 gkHaze(vec3 colour, vec3 ray from camera, float floor altitude)
export function hazeGLSL(mood) {
  const F = mood.fog, sun = sunDirection(mood).toArray();
  return `
vec3 gkHaze(vec3 col, vec3 ray, float base) {
  float dist = length(ray);
  vec3 dir = ray / max(dist, 1e-4);
  float y0 = clamp((cameraPosition.y - base) / ${f(F.falloff)}, -1.0, 30.0);
  float dy = ray.y / ${f(F.falloff)};
  dy = abs(dy) < 0.01 ? 0.01 : max(dy, -12.0);
  float depth = dist * (${f(F.uniform)} + ${f(F.height)} * exp(-y0) * (1.0 - exp(-dy)) / dy);
  float amount = min(1.0 - exp(-max(depth, 0.0)), ${f(F.max)});
  float toSun = pow(max(dot(dir, ${vec3(sun)}), 0.0), 5.0);
  return mix(col, mix(${vec3(F.color)}, ${vec3(F.sun)}, toSun), amount);
}`;
}

export function installAtmosphere(mood) {
  for (const n of NAMES) original[n] ??= THREE.ShaderChunk[n];
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\nuniform vec3 fogColor;\nuniform float fogDensity;\nvarying vec3 vFogRay;\n${hazeGLSL(mood)}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = gkHaze(gl_FragColor.rgb, vFogRay, fogDensity);\n#endif';
  // materials that define GK_SHADE have baked sun visibility in the variable gkShade
  // The one directional light only carries the baked scenery shadows (still.js): the sun reads them, the light itself is skipped.
  C.lights_fragment_begin = original.lights_fragment_begin.replace(
    'getSunLightInfo( sunLight, directLight );',
    `getSunLightInfo( sunLight, directLight );
#ifdef GK_SHADE
directLight.color *= gkShade;
#endif
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
if ( receiveShadow ) {
  DirectionalLightShadow still = directionalLightShadows[ 0 ];
  vec2 rim = abs( vDirectionalShadowCoord[ 0 ].xy - 0.5 );
  float edge = smoothstep( 0.5, 0.44, max( rim.x, rim.y ) );
  if ( edge > 0.0 ) directLight.color *= mix( 1.0, getShadow( directionalShadowMap[ 0 ], still.shadowMapSize, still.shadowIntensity, still.shadowBias, still.shadowRadius, vDirectionalShadowCoord[ 0 ] ), edge );
}
#endif`,
  ).replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
}

export function removeAtmosphere() {
  for (const n of NAMES) if (original[n]) THREE.ShaderChunk[n] = original[n];
}
