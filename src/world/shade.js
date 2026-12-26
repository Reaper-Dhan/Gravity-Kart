// Gives karts and other moving objects the terrain's baked sun shade, read from the same field by world position,
// so shared materials and instances need nothing per object.
import * as THREE from 'three';

export function createShade(field) {
  const map = new THREE.DataTexture(field.data, field.w, field.h, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  const uniforms = {
    gkShadeMap: { value: map },
    gkShadeRect: { value: new THREE.Vector4(field.x0 - field.cell / 2, field.z0 - field.cell / 2, 1 / (field.w * field.cell), 1 / (field.h * field.cell)) },
  };
  const patched = new Map(); // material -> how it was, because karts and sandbags outlive this map

  function patch(material) {
    if (!material.isMeshStandardMaterial || patched.has(material)) return;
    const { onBeforeCompile: compile, customProgramCacheKey: cacheKey } = material, key = material.customProgramCacheKey();
    patched.set(material, () => { material.onBeforeCompile = compile; material.customProgramCacheKey = cacheKey; material.needsUpdate = true; });
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D gkShadeMap;\nuniform vec4 gkShadeRect;\nvarying float vShade;')
        .replace('#include <project_vertex>', `#include <project_vertex>
{
  vec4 at = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  at = instanceMatrix * at;
#endif
  vShade = texture2D(gkShadeMap, ((modelMatrix * at).xz - gkShadeRect.xy) * gkShadeRect.zw).r;
}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#define GK_SHADE\n#include <common>\nvarying float vShade;\nfloat gkShade;')
        .replace('#include <lights_fragment_begin>', 'gkShade = vShade;\n#include <lights_fragment_begin>');
    };
    material.customProgramCacheKey = () => `${key}|shade`;
    material.needsUpdate = true;
  }

  function dispose() {
    for (const restore of patched.values()) restore();
    patched.clear();
    map.dispose();
  }

  return { patch, dispose };
}
