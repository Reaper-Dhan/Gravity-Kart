// The camera: ambient occlusion, wet reflections, bloom, motion blur, tone mapping, grade and anti-aliasing.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DEPTH = `
uniform sampler2D tDepth;
uniform mat4 proj, projInv;
vec3 viewPos(vec2 uv) {
  // read and unproject at the same texel centre, or half resolution passes draw stripes
  vec2 size = vec2(textureSize(tDepth, 0));
  uv = (floor(uv * size + 0.25) + 0.5) / size;
  vec4 p = projInv * vec4(uv * 2.0 - 1.0, textureLod(tDepth, uv, 0.0).x * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
vec3 viewNormal(vec2 uv, vec3 p, vec2 px) {
  vec3 r = viewPos(uv + vec2(px.x, 0.0)) - p, l = p - viewPos(uv - vec2(px.x, 0.0));
  vec3 u = viewPos(uv + vec2(0.0, px.y)) - p, d = p - viewPos(uv - vec2(0.0, px.y));
  return normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
}
float noise12(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const AO = `
${DEPTH}
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 p = viewPos(vUv);
  if (-p.z > 90.0) { gl_FragColor = vec4(1.0, p.z, 0.0, 1.0); return; }
  vec3 n = viewNormal(vUv, p, texel);
  float radius = 0.9, screen = radius * proj[1][1] * 0.5 / -p.z;
  float turn = noise12(gl_FragCoord.xy) * 6.2832, sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + 0.5) / 12.0, a = turn + float(i) * 2.39996;
    vec2 at = vUv + vec2(cos(a) * proj[0][0] / proj[1][1], sin(a)) * screen * t;
    vec3 v = viewPos(at) - p;
    float vv = dot(v, v);
    sum += max(0.0, dot(v, n) - 0.025 + p.z * 0.0012) / (vv + 0.05) * max(0.0, 1.0 - vv / (radius * radius * 2.0));
  }
  float ao = clamp(1.0 - sum * 0.16, 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(50.0, 90.0, -p.z)), p.z, 0.0, 1.0);
}`;

const DOWN = `
uniform sampler2D map; uniform vec2 texel; uniform float threshold; varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0); float total = 0.0;
  for (int i = 0; i < 4; i++) {
    vec3 s = texture2D(map, vUv + texel * (vec2(i & 1, i >> 1) * 2.0 - 1.0)).rgb;
    float w = 1.0 / (1.0 + max(s.r, max(s.g, s.b)) * step(0.001, threshold)); // tames single bright pixels
    c += s * w; total += w;
  }
  c /= total;
  if (threshold > 0.0) { float l = max(c.r, max(c.g, c.b)); c = min(c * smoothstep(threshold * 0.6, threshold * 1.8, l), vec3(40.0)); }
  gl_FragColor = vec4(c, 1.0);
}`;

const UP = `
uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += texture2D(map, vUv + texel * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
  gl_FragColor = vec4(c / 16.0, 0.75);
}`;

const composite = (defines) => `
${defines}
${THREE.ShaderChunk.tonemapping_pars_fragment}
${DEPTH}
uniform sampler2D tColor, tBloom, tAO, tNoise;
uniform vec2 texel, centre;
uniform float bloom, blur, time, focus, saturation, contrast, lens;
uniform vec3 lift, gain;
varying vec2 vUv;

#ifdef SSR
// screen-space reflections on the pixels that say they are wet
vec3 reflections(vec3 col, vec2 uv, float wet) {
  vec3 p = viewPos(uv);
  vec3 n = viewNormal(uv, p, texel);
  vec3 v = normalize(p), r = reflect(v, n);
  float t = 0.35 + noise12(gl_FragCoord.xy) * 0.3, step_ = 0.45;
  for (int i = 0; i < 22; i++) {
    vec3 q = p + r * t;
    if (q.z > -0.4) break;
    vec4 c = proj * vec4(q, 1.0);
    vec2 at = c.xy / c.w * 0.5 + 0.5;
    if (at.x < 0.0 || at.x > 1.0 || at.y > 1.0 || at.y < 0.0) break;
    float behind = viewPos(at).z - q.z;
    if (behind > 0.0 && behind < step_ * 1.6 + 0.4) {
      vec3 hit = textureLod(tColor, at, 0.0).rgb;
      hit += textureLod(tColor, at + vec2(0.0, texel.y * 5.0), 0.0).rgb + textureLod(tColor, at - vec2(0.0, texel.y * 5.0), 0.0).rgb;
      float edge = smoothstep(0.0, 0.08, at.x) * smoothstep(1.0, 0.92, at.x) * smoothstep(1.0, 0.92, at.y);
      float fresnel = 0.18 + 0.82 * pow(1.0 - max(dot(-v, n), 0.0), 3.0);
      return mix(col, hit / 3.0, clamp(wet * fresnel * edge * 1.25, 0.0, 0.92));
    }
    t += step_;
    step_ *= 1.14;
  }
  return col;
}
#endif

void main() {
  vec2 uv = vUv;
#ifdef RAIN
  // a few drops on the lens
  vec2 cell = uv * vec2(14.0, 9.0), id = floor(cell);
  vec4 rnd = texture2D(tNoise, id * 0.0837 + floor(time * 0.23 + id.x * 0.37) * 0.131);
  vec2 q = fract(cell) - 0.5 - (rnd.gb - 0.5) * 0.5;
  float age = fract(time * 0.23 + id.x * 0.37);
  float drop = step(0.66, rnd.r) * smoothstep(0.17 * rnd.a + 0.03, 0.0, length(q)) * (1.0 - age) * lens;
  uv -= q * drop * 0.09;
#endif
  vec4 base = textureLod(tColor, uv, 0.0);
  vec3 col = base.rgb;
#ifdef SSR
  float wet = clamp(1.0 - base.a, 0.0, 1.0);
  if (wet > 0.03) col = reflections(col, uv, wet);
#endif
  vec2 radial = uv - centre;
#ifdef BLUR
  float depth = -viewPos(uv).z;
  float amount = blur * smoothstep(0.05, 0.6, length(radial)) * smoothstep(focus + 1.0, focus + 7.0, depth);
  if (amount > 0.001) {
    float jitter = noise12(gl_FragCoord.xy + time * 61.0);
    vec3 sum = col; float total = 1.0;
    for (int i = 0; i < 7; i++) {
      vec2 at = uv - radial * amount * (float(i) + jitter) / 7.0;
      // the kart and anything else close is not smeared into the background
      float w = step(focus + 1.0, -viewPos(at).z);
      sum += textureLod(tColor, at, 0.0).rgb * w; total += w;
    }
    col = sum / total;
  }
  // colour fringe at the corners, growing with speed
  vec2 shift = radial * dot(radial, radial) * (0.004 + blur * 0.12);
  // as a difference, so that reflections and blur keep their colour
  col.r = max(col.r + 0.5 * (textureLod(tColor, uv - shift, 0.0).r - base.r), 0.0);
  col.b = max(col.b + 0.5 * (textureLod(tColor, uv + shift, 0.0).b - base.b), 0.0);
#endif
#ifdef USE_AO
  {
    float z = viewPos(uv).z, sum = 0.0, total = 1e-4;
    for (int i = 0; i < 4; i++) {
      vec2 s = texture2D(tAO, uv + texel * 2.0 * (vec2(i & 1, i >> 1) - 0.5)).xy;
      float w = 1.0 / (0.05 + abs(s.y - z));
      sum += s.x * w; total += w;
    }
    col *= mix(1.0, sum / total, 0.85);
  }
#endif
#ifdef BLOOM
  col += textureLod(tBloom, uv, 0.0).rgb * bloom;
#endif
#ifdef RAIN
  col += textureLod(tBloom, uv, 0.0).rgb * drop * 2.0;
#endif
  col = TONEMAP(col);
  col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
  // grade
  col = col * gain + lift * (1.0 - col);
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, saturation);
  col = (col - 0.5) * contrast + 0.5;
  col *= 1.0 - 0.3 * smoothstep(0.35, 0.95, length(vUv - 0.5) * 1.15);
  col += (noise12(gl_FragCoord.xy + fract(time) * 917.0) - 0.5) * 0.028;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const FXAA = `
uniform sampler2D map; uniform vec2 texel; uniform float sharp; varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 m = texture2D(map, vUv).rgb;
  vec3 p = texture2D(map, vUv - texel * 0.5).rgb, q = texture2D(map, vUv + texel * vec2(0.5, -0.5)).rgb;
  vec3 r = texture2D(map, vUv + texel * vec2(-0.5, 0.5)).rgb, s = texture2D(map, vUv + texel * 0.5).rgb;
  float nw = luma(p), ne = luma(q), sw = luma(r), se = luma(s);
  float l = luma(m), lo = min(l, min(min(nw, ne), min(sw, se))), hi = max(l, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.04, hi * 0.12)) {
    // no edge here: give back the crispness lost by drawing fewer pixels than the screen has
    gl_FragColor = vec4(max(m + (m - (p + q + r + s) * 0.25) * sharp, 0.0), 1.0);
    return;
  }
  vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -8.0, 8.0) * texel;
  vec3 a = 0.5 * (texture2D(map, vUv - dir / 6.0).rgb + texture2D(map, vUv + dir / 6.0).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(map, vUv - dir * 0.5).rgb + texture2D(map, vUv + dir * 0.5).rgb);
  float lb = luma(b);
  gl_FragColor = vec4(lb < lo || lb > hi ? a : b, 1.0);
}`;

const LEVELS = 5;

export function createPost({ renderer, scene, camera, mood, quality, noise, time }) {
  const quad = new FullScreenQuad();
  const make = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
  const target = (options) => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, ...options });
  const half = { type: THREE.HalfFloatType };

  const main = target({ ...half, depthBuffer: true, samples: quality.msaa, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const mips = quality.bloom ? Array.from({ length: LEVELS }, () => target(half)) : [];
  const aoTarget = quality.ao ? target(half) : null;
  const ldr = quality.msaa ? null : target({});

  const depthUniforms = { tDepth: { value: main.depthTexture }, proj: { value: camera.projectionMatrix }, projInv: { value: camera.projectionMatrixInverse } };
  const down = make(DOWN, { map: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } });
  const up = make(UP, { map: { value: null }, texel: { value: new THREE.Vector2() } }, { transparent: true, blending: THREE.NormalBlending });
  const ao = aoTarget && make(AO, { ...depthUniforms, texel: { value: new THREE.Vector2() } });
  const flags = [`#define TONEMAP ${mood.toneMap === 'agx' ? 'AgXToneMapping' : 'ACESFilmicToneMapping'}`];
  if (quality.bloom) flags.push('#define BLOOM');
  if (quality.blur) flags.push('#define BLUR');
  if (aoTarget) flags.push('#define USE_AO');
  if (quality.ssr && mood.wet) flags.push('#define SSR');
  if (mood.weather === 'rain') flags.push('#define RAIN');
  const final = make(composite(flags.join('\n')), {
    ...depthUniforms,
    tColor: { value: main.texture }, tBloom: { value: mips[0]?.texture ?? null }, tAO: { value: aoTarget?.texture ?? null }, tNoise: { value: noise },
    toneMappingExposure: { value: mood.exposure }, texel: { value: new THREE.Vector2() }, centre: { value: new THREE.Vector2(0.5, 0.55) },
    bloom: { value: mood.bloom }, blur: { value: 0 }, time, focus: { value: 6 }, lens: { value: 1 },
    saturation: { value: mood.grade.saturation }, contrast: { value: mood.grade.contrast },
    lift: { value: new THREE.Vector3(...mood.grade.lift) }, gain: { value: new THREE.Vector3(...mood.grade.gain) },
  });
  const fxaa = ldr && make(FXAA, { map: { value: ldr.texture }, texel: { value: new THREE.Vector2() }, sharp: { value: 0 } });

  function draw(material, into) {
    quad.material = material;
    renderer.setRenderTarget(into);
    quad.render(renderer);
  }

  return {
    target: main,
    // the passes' shaders, built ahead of the first frame instead of during it
    compile() {
      const jobs = [down, up, ao, final, fxaa].filter(Boolean).map((m) => {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
        mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
        mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
        renderer.setRenderTarget(m === fxaa ? null : main);
        return renderer.compileAsync(mesh, camera);
      });
      renderer.setRenderTarget(null);
      return Promise.all(jobs);
    },
    setSize(w, h) {
      main.setSize(w, h);
      ldr?.setSize(w, h);
      mips.forEach((m, i) => m.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
      aoTarget?.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
      final.uniforms.texel.value.set(1 / w, 1 / h);
      ao?.uniforms.texel.value.set(1 / w, 1 / h);
      fxaa?.uniforms.texel.value.set(1 / w, 1 / h);
      if (fxaa) fxaa.uniforms.sharp.value = Math.max(0, Math.min(1.6, (renderer.domElement.width / w - 1) * 3));
    },
    render({ blur = 0, focusDistance = 6 } = {}) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      if (ao) draw(ao, aoTarget);
      if (mips.length) {
        renderer.autoClear = false;
        mips.forEach((m, i) => {
          const from = i ? mips[i - 1] : main;
          down.uniforms.map.value = from.texture;
          down.uniforms.texel.value.set(1 / from.width, 1 / from.height);
          down.uniforms.threshold.value = i ? 0 : 1.1 / mood.exposure;
          draw(down, m);
        });
        for (let i = mips.length - 2; i >= 0; i--) {
          up.uniforms.map.value = mips[i + 1].texture;
          up.uniforms.texel.value.set(1 / mips[i + 1].width, 1 / mips[i + 1].height);
          draw(up, mips[i]);
        }
        renderer.autoClear = true;
      }
      final.uniforms.blur.value = blur;
      final.uniforms.focus.value = focusDistance;
      draw(final, ldr);
      if (fxaa) draw(fxaa, null);
    },
    dispose() {
      for (const t of [main, ...mips, aoTarget, ldr]) t?.dispose();
      main.depthTexture.dispose();
      for (const m of [down, up, ao, final, fxaa]) m?.dispose();
      quad.dispose();
    },
  };
}
