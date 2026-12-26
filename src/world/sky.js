// The HDRI sky: turned so its sun sits where the map wants it, used as background and as image based light.
import * as THREE from 'three';
import { assetUrl } from '../core/files.js';
import SkyWorker from './sky.worker.js?worker&inline';
import { hazeGLSL } from './atmosphere.js';

function texture(data, width, height) {
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.flipY = true;
  t.needsUpdate = true;
  return t;
}

function prepare(message) {
  return new Promise((done, reject) => {
    const worker = new SkyWorker();
    worker.onmessage = ({ data }) => { worker.terminate(); done(data); };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(`sky worker: ${e.message}`)); };
    worker.postMessage(message);
  });
}

export async function createSky(renderer, trackId, mood, small) {
  const made = await prepare({ url: await assetUrl(`sky/${trackId}.hdr`), sunsUrl: await assetUrl('sky/sun.json'), trackId, mood, small });
  const background = texture(made.background, made.width, made.height);
  const source = texture(made.source, made.width, made.height);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(source);
  pmrem.dispose();
  source.dispose();

  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: { map: { value: background }, base: { value: 0 } },
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D map; uniform float base; varying vec3 vDir;
${hazeGLSL(mood)}
void main() {
  vec3 d = normalize(vDir);
  vec2 uv = vec2(atan(d.z, d.x) * 0.1591549 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.3183099 + 0.5);
  vec3 col = textureLod(map, uv, 0.0).rgb;
  // the far haze climbs a little way into the sky so land and sky meet softly
  float low = 1.0 - smoothstep(-0.01, 0.16, d.y);
  col = mix(col, gkHaze(col, vec3(d.x, max(d.y, 0.0), d.z) * 9000.0, base), low * low);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50; // after the opaque world, so hidden sky costs nothing
  return {
    mesh, env: env.texture,
    setBase: (y) => { material.uniforms.base.value = y; },
    dispose() { background.dispose(); env.dispose(); material.dispose(); mesh.geometry.dispose(); },
  };
}
