// Billboard imposters: far copies of a model are one flat card that carries a picture of it. The pictures are taken while
// loading, from the model itself and from eight sides, colour and surface direction, so the card is lit like the rest.
import * as THREE from 'three';

const SIDES = 8, TILE = 128;

const SNAP = {
  glslVersion: THREE.GLSL3,
  vertexShader: `
out vec2 vUv; out vec3 vN, vC;
void main() {
  vUv = uv; vN = normal;
#ifdef USE_COLOR
  vC = color.rgb;
#else
  vC = vec3(1.0);
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D map; uniform vec3 tint; uniform float cut, textured;
in vec2 vUv; in vec3 vN, vC;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;
void main() {
  vec4 c = textured > 0.5 ? texture(map, vUv) : vec4(1.0);
  if (c.a < cut) discard;
  outColor = vec4(pow(clamp(c.rgb * tint * vC, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  outNormal = vec4(normalize(vN) * 0.5 + 0.5, 1.0);
}`,
};

function card(radius, bottom, top) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-radius, bottom, 0, radius, bottom, 0, radius, top, 0, -radius, top, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function cardMaterial(target, from) {
  const m = new THREE.MeshStandardMaterial({ map: target.textures[0], alphaTest: 0.45, roughness: from.roughness, metalness: 0, emissive: from.emissive, emissiveIntensity: from.emissiveIntensity });
  m.onBeforeCompile = (s) => {
    s.uniforms.gkFacing = { value: target.textures[1] };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying mat3 vTurn;\nvarying vec2 vCard;')
      .replace('#include <begin_vertex>', `
mat4 whole = modelMatrix * instanceMatrix;
vec3 eye = cameraPosition - whole[3].xyz;
float around = atan(dot(eye, whole[0].xyz), dot(eye, whole[2].xyz)), one = ${(Math.PI * 2 / SIDES).toFixed(6)};
vec3 transformed = vec3(cos(around), 0.0, -sin(around)) * position.x + vec3(0.0, position.y, 0.0);
vCard = vec2((uv.x + mod(floor(around / one + 0.5), ${SIDES}.0)) / ${SIDES}.0, uv.y);
vTurn = normalMatrix * mat3(normalize(instanceMatrix[0].xyz), normalize(instanceMatrix[1].xyz), normalize(instanceMatrix[2].xyz));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D gkFacing;\nvarying mat3 vTurn;\nvarying vec2 vCard;')
      // the empty part of a picture is black: dividing by the coverage keeps it out of the edges
      .replace('#include <map_fragment>', 'vec4 shown = texture2D(map, vCard);\ndiffuseColor.rgb *= pow(shown.rgb / max(shown.a, 0.05), vec3(2.2));\ndiffuseColor.a = shown.a;')
      .replace('#include <normal_fragment_maps>', 'vec4 facing = texture2D(gkFacing, vCard);\nnormal = normalize(vTurn * (facing.rgb / max(facing.a, 0.05) * 2.0 - 1.0));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= diffuseColor.rgb;');
  };
  m.customProgramCacheKey = () => 'imposter';
  return m;
}

// parts of one model -> the part of a level that shows it as a card
export function imposter(kit, parts) {
  const box = new THREE.Box3();
  let radius = 0;
  for (const { geometry } of parts) {
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
  }
  radius *= 1.04;
  const pad = (box.max.y - box.min.y) * 0.02, bottom = box.min.y - pad, top = box.max.y + pad;
  const target = kit.own(new THREE.WebGLRenderTarget(TILE * SIDES, TILE, { count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
  const material = kit.own(cardMaterial(target, parts[0].material));

  kit.ctx.onReady((renderer) => {
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-radius, radius, top, bottom, 0, radius * 4), used = [];
    for (const { geometry, material: m } of parts) {
      const snap = new THREE.ShaderMaterial({ ...SNAP, side: m.side, vertexColors: m.vertexColors && !!geometry.attributes.color, uniforms: { map: { value: m.map }, tint: { value: m.color }, cut: { value: m.alphaTest }, textured: { value: m.map ? 1 : 0 } } });
      used.push(snap);
      const mesh = new THREE.Mesh(geometry, snap);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      camera.position.set(Math.sin(a) * radius * 2, 0, Math.cos(a) * radius * 2);
      camera.lookAt(0, 0, 0);
      target.viewport.set(k * TILE, 0, TILE, TILE);
      renderer.setRenderTarget(target);
      if (!k) renderer.clear();
      renderer.render(scene, camera);
    }
    target.viewport.set(0, 0, TILE * SIDES, TILE);
    renderer.setRenderTarget(null);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = auto;
    for (const m of used) m.dispose();
  });
  return { geometry: card(radius, bottom, top), material };
}
