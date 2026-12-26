// The road ribbon: surface, shoulders, bridge decks and the broken ends at jumps.
import * as THREE from 'three';
import { EDGES, EDGE_OFFSET, SHOULDER } from '../core/track.js';
import { clamp, smooth } from '../core/math.js';
import { still } from '../core/casters.js';

// tex = texture set, tile = metres per repeat
const LOOKS = {
  asphalt: { tex: 'asphalt', tile: 3, tint: [1.15, 1.1, 1.05], paved: 1 },
  wet: { tex: 'asphalt', tile: 3, tint: [0.62, 0.64, 0.68], paved: 1, wet: 1 },
  cobble: { tex: 'cobble', tile: 2.2, tint: [1, 1, 1] },
  wetcobble: { tex: 'cobble', tile: 2.2, tint: [0.8, 0.8, 0.82], wet: 1 },
  dirt: { tex: 'dirt', tile: 3.2, tint: [1.05, 0.9, 0.75], loose: 1 },
  sand: { tex: 'sand', tile: 3, tint: [1.1, 0.85, 0.62], loose: 1 },
  gravel: { tex: 'gravel', tile: 2.5, tint: [1, 1, 1], loose: 1 },
  wood: { tex: 'wood_planks', tile: 2.4, tint: [0.95, 0.9, 0.85] },
  snow: { tex: 'snow', tile: 3, tint: [1, 1, 1], loose: 1 },
  ice: { tex: 'snow', tile: 5, tint: [0.75, 0.85, 1] },
  basalt: { tex: 'asphalt_worn', tile: 3.4, tint: [0.62, 0.58, 0.58], paved: 0.3 },
  ash: { tex: 'ash', tile: 3, tint: [0.75, 0.7, 0.68], loose: 1 },
  deck: { tex: 'concrete', tile: 3, tint: [0.06, 0.11, 0.5], deck: 1 }, // the colour is mixed in the shader
  metal: { tex: 'metal_plate', tile: 2, tint: [0.8, 0.8, 0.82], metal: 1 },
};
const SHOULDERS = {
  gravel: { tex: 'gravel', tile: 2.2, tint: [1, 0.98, 0.94] },
  sand: { tex: 'sand', tile: 2.5, tint: [1.12, 0.78, 0.55] },
  cobble: { tex: 'cobble', tile: 2.2, tint: [0.75, 0.75, 0.78] },
  ash: { tex: 'gravel', tile: 2.2, tint: [0.34, 0.3, 0.3] },
};

const PARS = `
#define GK_SHADE
uniform sampler2D gkNoise, mapA, nrmA, armA, mapS, nrmS;
uniform vec3 avgA, tintA, avgS, tintS;
uniform float tileA, tileS, gkTime, gkWet;
uniform vec2 gkLines;
#ifdef GK_MIX
uniform sampler2D mapB, nrmB;
uniform vec3 avgB, tintB;
uniform float tileB;
#endif
varying vec4 vRoad;
varying vec2 vRoadUv;
varying vec3 vSide, vFwd, gkW;
float gkShade, gkR, gkMetal, gkRefl, gkAo;
vec2 gkTn;
float gkBump(float x) { return exp(-x * x); } // pow() of a negative number is undefined
vec3 gkSample(sampler2D tex, vec2 uv, vec3 avg) {
  vec3 a = texture2D(tex, uv).rgb;
  vec3 b = texture2D(tex, mat2(0.87, 0.5, -0.5, 0.87) * uv * 0.137 + 0.21).rgb;
  return a * mix(vec3(1.0), clamp(b / max(avg, vec3(0.02)), 0.5, 1.7), 0.5);
}
`;

const SURFACE = `
{
  float d = vRoadUv.x, s = vRoadUv.y, halfW = vRoad.x;
  float dist = length(vViewPosition);
  vec4 n1 = texture2D(gkNoise, gkW.xz / 23.0), n2 = texture2D(gkNoise, gkW.xz / 3.1), n3 = texture2D(gkNoise, vec2(d / 9.0, s / 71.0));
  vec2 uv = vec2(d, s) / tileA;
  vec3 col = gkSample(mapA, uv, avgA) * tintA;
  vec2 tn = texture2D(nrmA, uv).xy * 2.0 - 1.0;
  vec3 arm = texture2D(armA, uv).rgb;
  float rough = arm.g, metal = arm.b * GK_METAL, ao = arm.r;
#ifdef GK_MIX
  float mixB = smoothstep(0.35, 0.65, vRoad.z + (n2.r - 0.5) * 0.6);
  vec2 ub = vec2(d, s) / tileB;
  col = mix(col, gkSample(mapB, ub, avgB) * tintB, mixB);
  tn = mix(tn, texture2D(nrmB, ub).xy * 2.0 - 1.0, mixB);
#endif
  // sun-bleached and stained stretches
  col *= 0.78 + 0.44 * n1.g;

  float line = vRoad.y;
  float wear = gkBump((d - line) / 1.25);
#if GK_LOOSE
  float ruts = max(gkBump((d - line - 0.56) / 0.2), gkBump((d - line + 0.56) / 0.2));
  ruts *= smoothstep(0.25, 0.6, n3.r);
  col *= 1.0 - 0.22 * ruts - 0.06 * wear;
  tn *= 1.0 - 0.6 * ruts;
  // loose stuff heaped where nobody drives
  col *= 1.0 + 0.16 * (1.0 - wear) * smoothstep(0.45, 0.7, n2.g);
#else
  float ruts = max(gkBump((d - line - 0.56) / 0.3), gkBump((d - line + 0.56) / 0.3));
  col *= 1.0 - (0.1 * wear + 0.16 * ruts) * (0.5 + n3.g);
  rough *= 1.0 - 0.2 * ruts;
#endif
#ifdef GK_PAVED
  {
    // tar repairs and hairline cracks
    vec2 pc = vec2(d + (n2.g - 0.5) * 0.18, s + (n2.b - 0.5) * 0.25) / vec2(1.7, 4.3);
    vec4 p = texture2D(gkNoise, floor(pc) * vec2(0.173, 0.0391) + 0.11);
    float repair = step(0.84, p.r) * step(0.1, fract(pc.x)) * step(0.07, fract(pc.y));
    col *= 1.0 - 0.2 * repair * GK_PAVED;
    rough -= 0.08 * repair;
    float c = texture2D(gkNoise, vec2(d, s) / 11.0 + n2.rg * 0.02).b;
    float crack = smoothstep(0.006, 0.0, abs(c - 0.52)) * smoothstep(0.55, 0.72, n1.r) * (1.0 - smoothstep(25.0, 70.0, dist));
    col *= 1.0 - 0.4 * crack * GK_PAVED;
#ifdef GK_PAINT
    float w = fwidth(d) + 0.005;
    float paint = 1.0 - smoothstep(0.06 - w, 0.06 + w, abs(abs(d) - (halfW - 0.34)));
    paint *= smoothstep(0.2, 0.55, n2.b + n2.r * 0.4);
    col = mix(col, vec3(0.62, 0.6, 0.54), paint * 0.92);
    rough = mix(rough, 0.55, paint);
#endif
  }
#endif
#ifdef GK_DECK
  {
    // painted boards: seams, worn and patched paint, white dashes down the middle, orange ones at the tyres
    float worn = smoothstep(0.6, 0.78, n2.g * 0.6 + n1.r * 0.5);
    col = vec3(0.011, 0.026, 0.142) * (0.86 + 0.28 * n1.g) * (0.9 + 0.2 * n2.r) * (0.94 + 0.12 * gkSample(mapA, uv, avgA).r / max(avgA.r, 0.02));
    col = mix(col, vec3(0.035, 0.065, 0.19), 0.3 * worn);
    vec2 board = vec2(abs(d), mod(s, 2.44));
    float px = fwidth(s) + 0.004, across = fwidth(d) + 0.003;
    float seam = 1.0 - smoothstep(0.004, 0.012 + px, min(board.y, 2.44 - board.y));
    col *= 1.0 - 0.45 * seam * (1.0 - smoothstep(18.0, 60.0, dist));
    // rubber where everybody brakes and turns, dust and dirt along the tyres
    col *= 1.0 - 0.32 * ruts * smoothstep(0.35, 0.7, n3.g);
    col = mix(col, vec3(0.05, 0.045, 0.036), 0.75 * smoothstep(halfW - 0.1, halfW + 0.5, abs(d) + (n2.b - 0.5) * 0.5));
    rough = 0.3 + 0.16 * n2.g + 0.18 * worn + 0.12 * ruts;
    tn *= 0.3;
    metal = 0.0; ao = 1.0;
    float chipped = smoothstep(0.3, 0.42, n2.b * 0.7 + n1.a * 0.5);
    float dash = (1.0 - smoothstep(0.55, 0.55 + px, abs(mod(s, 4.0) - 2.0))) * (1.0 - smoothstep(0.05, 0.05 + across, abs(d)));
    col = mix(col, vec3(0.55, 0.56, 0.56), dash * chipped * 0.95);
    float rim = (1.0 - smoothstep(0.32, 0.32 + px, abs(mod(s, 2.44) - 1.22))) * (1.0 - smoothstep(0.055, 0.055 + across, abs(abs(d) - (halfW - 0.02))));
    col = mix(col, vec3(0.72, 0.3, 0.01), rim * chipped * 0.95);
    rough = mix(rough, 0.6, max(dash, rim) * chipped);
    // fallen leaves
    if (dist < 45.0) {
      vec2 spot = vec2(d, s) * 1.7, cell = floor(spot);
      vec4 dice = texture2D(gkNoise, (cell + 0.5) * vec2(0.0703, 0.1132) + 0.37);
      vec4 more = texture2D(gkNoise, (cell + 0.5) * vec2(0.1914, 0.0547));
      float want = 0.6 - 0.12 * smoothstep(halfW * 0.4, halfW + 0.4, abs(d));
      if (dice.r > want) {
        vec2 q = fract(spot) - 0.5 - (more.rg - 0.5) * 0.9;
        float a = dice.g * 25.0;
        q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
        float leaf = 1.0 - smoothstep(0.8, 1.0, length(q / vec2(0.045, 0.085 + 0.03 * more.b)));
        leaf *= 1.0 - smoothstep(25.0, 45.0, dist);
        col = mix(col, mix(vec3(0.34, 0.2, 0.03), vec3(0.16, 0.07, 0.02), step(0.5, dice.b)), leaf);
        rough = mix(rough, 0.85, leaf);
      }
    }
  }
#endif
  // start line and chequered finish
  float atStart = step(abs(s - gkLines.x), 0.18), atEnd = step(abs(s - gkLines.y), 0.8);
  float check = mod(floor(d / 0.4) + floor((s - gkLines.y) / 0.4), 2.0);
  float mark = max(atStart, atEnd) * step(abs(d), halfW) * (0.75 + 0.25 * n2.r);
  col = mix(col, vec3(mix(0.02, 0.7, max(atStart, check))), mark);

  // the edge breaks up into the shoulder
  float side = smoothstep(-0.14, 0.14, abs(d) - halfW + (n2.a - 0.5) * 0.7 + (n1.b - 0.5) * 0.35);
#ifdef GK_DECK
  side = 0.0;
#endif
  if (side > 0.001) {
    vec2 us = vec2(d, s) / tileS;
    col = mix(col, gkSample(mapS, us, avgS) * tintS * (0.8 + 0.4 * n1.a), side);
    tn = mix(tn, texture2D(nrmS, us).xy * 2.0 - 1.0, side);
    rough = mix(rough, 0.92, side);
    metal *= 1.0 - side;
  }

  float refl = 0.0;
  if (gkWet > 0.0) {
    float low = texture2D(gkNoise, vec2(d / 13.0, s / 29.0)).r * 0.7 + n1.r * 0.3;
    float puddle = smoothstep(0.56, 0.66, low + 0.1 * ruts + 0.12 * smoothstep(halfW - 1.3, halfW, abs(d)) - 0.05) * gkWet;
    col *= mix(1.0, 0.55, gkWet);
    rough = mix(rough, 0.14 + 0.25 * arm.g, gkWet);
    // rain rings in the standing water
    vec2 cell = gkW.xz * 2.3;
    vec4 r = texture2D(gkNoise, floor(cell) * 0.137);
    vec2 q = fract(cell) - 0.5 - (r.rg - 0.5) * 0.4;
    float age = fract(gkTime * 1.3 + r.b * 7.0), ring = length(q) - age * 0.45;
    vec2 ripple = normalize(q + 1e-4) * sin(ring * 45.0) * exp(-ring * ring * 260.0) * (1.0 - age) * (1.0 - smoothstep(12.0, 30.0, dist));
    tn = mix(tn * (1.0 - 0.6 * gkWet), ripple * 0.35, puddle);
    col *= 1.0 - 0.35 * puddle;
    rough = mix(rough, 0.035, puddle);
    refl = clamp(gkWet * 0.22 * (1.0 - side * 0.6) + 0.7 * puddle, 0.0, 0.92);
  }
  diffuseColor.rgb = col;
  gkTn = tn;
  gkR = clamp(rough, 0.03, 1.0);
  gkMetal = metal;
  gkAo = ao;
  gkRefl = refl;
  gkShade = vRoad.w;
}
`;

function surfaceMaterial(ctx, a, b) {
  const { materials, noise, mood, track, time } = ctx;
  const A = LOOKS[a], S = SHOULDERS[track.def.shoulder ?? 'gravel'] ?? SHOULDERS.gravel;
  const u = { gkNoise: { value: noise }, gkTime: time, gkLines: { value: new THREE.Vector2(track.startS, track.finishS) }, gkWet: { value: A.wet ? 1 : mood.wet ?? 0 } };
  const set = (key, look, arm) => {
    u[`map${key}`] = { value: materials.texture(look.tex, 'color') };
    u[`nrm${key}`] = { value: materials.texture(look.tex, 'normal') };
    u[`avg${key}`] = { value: materials.texture(look.tex, 'color').userData.avg };
    u[`tint${key}`] = { value: new THREE.Color(...look.tint) };
    u[`tile${key}`] = { value: look.tile };
    if (arm) u[`arm${key}`] = { value: materials.texture(look.tex, 'arm') };
  };
  set('A', A, true);
  set('S', S);
  if (b !== a) set('B', LOOKS[b]);
  const m = new THREE.MeshStandardMaterial({ metalness: 0 });
  m.defines = { STANDARD: '', GK_METAL: A.metal ? '1.0' : '0.0', GK_LOOSE: A.loose ? 1 : 0 };
  if (A.paved) m.defines.GK_PAVED = A.paved.toFixed(1);
  if (A.paved === 1) m.defines.GK_PAINT = '';
  if (A.deck) m.defines.GK_DECK = '';
  if (b !== a) m.defines.GK_MIX = '';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoad;\nattribute vec2 aUv;\nattribute vec3 aSide, aFwd;\nvarying vec4 vRoad;\nvarying vec2 vRoadUv;\nvarying vec3 vSide, vFwd, gkW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;\nvRoadUv = aUv;\nvSide = normalMatrix * aSide;\nvFwd = normalMatrix * aFwd;\ngkW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gkR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gkMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + normalize(vSide) * gkTn.x + normalize(vFwd) * gkTn.y);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gkAo;')
      // alpha tells the post chain how much this pixel mirrors the scene
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1.0 - gkRefl;');
  };
  return m;
}

// ask for the road's textures early, so they decode while the land is still being built
export function preloadRoad(materials, track) {
  const looks = [...new Set(track.sections.map((q) => q.surface))].map((n) => LOOKS[n] ?? LOOKS.gravel);
  for (const look of [...looks, SHOULDERS[track.def.shoulder ?? 'gravel'] ?? SHOULDERS.gravel]) for (const kind of ['color', 'normal', 'arm']) materials.texture(look.tex, kind);
}

const PIECE = 144, BLEND = 7, COLS = 11;

export function createRoad(ctx) {
  const { scene, track, sunVisibility } = ctx;
  const group = new THREE.Group();
  group.name = 'road';
  scene.add(group);
  const mats = new Map();
  const material = (a, b) => {
    const k = `${a}|${b}`;
    if (!mats.has(k)) mats.set(k, surfaceMaterial(ctx, a, b));
    return mats.get(k);
  };
  const { length, sections, gap, curve } = track;
  const n = length + 1;

  // where a driver would put the kart: towards the inside of the bends ahead and around
  const line = new Float32Array(n);
  let sum = 0;
  const W = 24;
  for (let i = -W; i <= W; i++) sum += curve[clamp(i + 12, 0, n - 1)];
  for (let i = 0; i < n; i++) {
    line[i] = clamp((sum / (2 * W + 1)) * 55, -0.55, 0.55);
    sum += curve[clamp(i + W + 13, 0, n - 1)] - curve[clamp(i - W + 12, 0, n - 1)];
  }

  const f = {};
  const hangs = (q) => q.bridge || track.def.stilts; // nothing but air beyond its edges
  const sectionAt = (s) => { for (const q of sections) if (s < q.s1) return q; return sections[sections.length - 1]; };

  // columns across the road: [d, height above the road plane]
  function profile(q, s) {
    track.frame(s, f);
    const half = f.half;
    const out = (edge) => half + (hangs(q) ? EDGE_OFFSET + 0.35 : EDGES[edge].solid ? EDGE_OFFSET + 0.75 : SHOULDER + 0.15);
    const l = out(q.left), r = out(q.right);
    const cols = [hangs(q) ? [-l, -0.45] : [-l - 0.9, -1.7], [-l, hangs(q) ? 0 : -0.05], [-half - 0.35, -0.004]];
    for (const t of [-1, -0.5, 0, 0.5, 1]) cols.push([half * t, 0]);
    cols.push([half + 0.35, -0.004], [r, hangs(q) ? 0 : -0.05], hangs(q) ? [r, -0.45] : [r + 0.9, -1.7]);
    return cols;
  }

  function add(g, m, x, y, z) {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 5;
    group.add(mesh);
    return mesh;
  }

  function solid(pos, uv, index, q, ox, oy, oz) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    const flat = g.toNonIndexed();
    g.dispose();
    flat.computeVertexNormals();
    still(add(flat, ctx.materials.get(q.surface === 'wood' ? 'wood_planks' : q.surface === 'deck' ? 'metal_plate' : 'concrete', { tint: q.surface === 'deck' ? 0xa8adb0 : 0x8a8580 }), ox, oy, oz)).castShadow = true;
  }

  // underside of a bridge deck
  function deck(q, rows, ox, oy, oz) {
    const pos = [], uv = [], index = [];
    for (const s of rows) {
      track.frame(s, f);
      const w = f.half + EDGE_OFFSET + 0.35;
      for (const [d, h] of [[w, -0.45], [w * 0.55, -0.85], [-w * 0.55, -0.85], [-w, -0.45]]) {
        pos.push(f.x + f.rx * d + f.ux * h - ox, f.y + f.ry * d + f.uy * h - oy, f.z + f.rz * d + f.uz * h - oz);
        uv.push(s, d);
      }
    }
    for (let j = 0; j < rows.length - 1; j++) for (let c = 0; c < 3; c++) {
      const a = j * 4 + c, b = a + 1, e = a + 4, d = e + 1;
      index.push(a, b, e, b, d, e);
    }
    solid(pos, uv, index, q, ox, oy, oz);
  }

  // the face of the road where a jump breaks it off
  function cap(s, back) {
    const q = sectionAt(clamp(s + (back ? 0.1 : -0.1), 0, length - 1));
    track.frame(s, f);
    const w = f.half + EDGE_OFFSET + 0.7, pos = [], uv = [];
    for (const [d, h] of [[-w, -0.01], [w, -0.01], [w, -1.1], [-w, -1.1]]) {
      pos.push(f.rx * d + f.ux * h, f.ry * d + f.uy * h, f.rz * d + f.uz * h);
      uv.push(d, h);
    }
    solid(pos, uv, back ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], q, f.x, f.y, f.z);
  }

  function piece(from, to) {
    const rows = [];
    for (let s = from; s < to - 0.3; s += 1.5) rows.push(s);
    rows.push(to);
    const q = sectionAt(from + 0.1);
    const prev = sections[q.index - 1];
    const blends = prev && !prev.gap && prev.surface !== q.surface && from - q.s0 < BLEND;
    const count = rows.length * COLS;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), road = new Float32Array(count * 4), uv = new Float32Array(count * 2), side = new Float32Array(count * 3), fwd = new Float32Array(count * 3);
    const origin = track.frame(from);
    const ox = origin.x, oy = origin.y, oz = origin.z;
    rows.forEach((s, j) => {
      const cols = profile(q, s);
      const i = Math.min(n - 1, Math.round(s));
      cols.forEach(([d, h], c) => {
        const v = j * COLS + c, x = f.x + f.rx * d + f.ux * h, y = f.y + f.ry * d + f.uy * h, z = f.z + f.rz * d + f.uz * h;
        pos.set([x - ox, y - oy, z - oz], v * 3);
        nor.set([f.ux, f.uy, f.uz], v * 3);
        side.set([f.rx, f.ry, f.rz], v * 3);
        fwd.set([f.tx, f.ty, f.tz], v * 3);
        uv.set([d, s], v * 2);
        road.set([f.half, line[i] * f.half, blends ? 1 - smooth(q.s0, q.s0 + BLEND, s) : 0, sunVisibility(x, z)], v * 4);
      });
    });
    const index = [];
    for (let j = 0; j < rows.length - 1; j++) for (let c = 0; c < COLS - 1; c++) {
      const a = j * COLS + c, b = a + 1, e = a + COLS, d = e + 1;
      index.push(a, b, e, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, array, size] of [['position', pos, 3], ['normal', nor, 3], ['aRoad', road, 4], ['aUv', uv, 2], ['aSide', side, 3], ['aFwd', fwd, 3]]) g.setAttribute(name, new THREE.BufferAttribute(array, size));
    g.setIndex(index);
    g.computeBoundingSphere();
    add(g, material(q.surface, blends ? prev.surface : q.surface), ox, oy, oz);
    if (hangs(q)) deck(q, rows, ox, oy, oz);
  }

  // split into pieces at section and gap boundaries
  for (const q of sections) {
    if (q.gap) continue;
    for (let s = q.s0; s < q.s1; s += PIECE) piece(s, Math.min(q.s1, s + PIECE, length));
  }
  for (let i = 1; i < n - 1; i++) {
    if (gap[i] && !gap[i - 1]) cap(i - 1, false);
    if (gap[i - 1] && !gap[i]) cap(i, true);
  }

  return {
    group,
    update(focus, limit) {
      for (const m of group.children) m.visible = Math.hypot(m.position.x - focus.x, m.position.z - focus.z) < limit;
    },
    surfaceTint(surface) {
      const look = LOOKS[surface] ?? LOOKS.gravel;
      const avg = ctx.materials.texture(look.tex, 'color').userData.avg;
      return new THREE.Color(avg.x * look.tint[0], avg.y * look.tint[1], avg.z * look.tint[2]);
    },
    dispose() {
      for (const m of group.children) m.geometry.dispose();
      for (const m of mats.values()) m.dispose();
      scene.remove(group);
    },
  };
}
