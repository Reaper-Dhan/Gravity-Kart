// Pooled instanced billboards. Simulated on the CPU in one typed array, one draw call per pool, nothing allocated per frame.
import * as THREE from 'three';

// simulation record
const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, S0 = 8, S1 = 9, ROT = 10, SPIN = 11, ALPHA = 12,
  CR = 13, CG = 14, CB = 15, TILE = 16, DRAG = 17, GRAV = 18, STRETCH = 19, NX = 20, NY = 21, NZ = 22, ND = 23, SOFT = 24, BOUNCE = 25, IN = 26;
const STRIDE = 27;
// instance record: centre 3, size/rot/alpha/tile 4, colour 3, stretch axis 3, ground plane 4, softness 1
const INST = 18;

const vertex = /* glsl */`
attribute vec3 iPos; attribute vec4 iShape; attribute vec3 iColor; attribute vec3 iAxis; attribute vec4 iPlane; attribute float iSoft;
varying vec2 vUv; varying vec4 vColor; varying vec2 vRot; varying float vAbove; varying float vSoft; varying vec3 vView;
#include <fog_pars_vertex>
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float size = iShape.x, rot = iShape.y;
  vec2 c = vec2(cos(rot), sin(rot));
  vec3 wp = iPos;
  float len = length(iAxis);
  if (len > 1e-4) {
    vec3 a = iAxis / len;
    vec3 side = cross(a, cameraPosition - iPos);
    side /= max(length(side), 1e-4);
    wp += side * position.y * size + a * position.x * (size + len);
    vRot = vec2(1.0, 0.0);
  } else {
    vec2 q = vec2(position.x * c.x - position.y * c.y, position.x * c.y + position.y * c.x) * size;
    wp += right * q.x + up * q.y;
    vRot = c;
  }
  vAbove = dot(iPlane.xyz, wp) - iPlane.w;
  vSoft = iSoft;
  float tile = iShape.w;
  vUv = (vec2(mod(tile, 4.0), 3.0 - floor(tile / 4.0)) + position.xy + 0.5) * 0.25;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  vView = mvPosition.xyz;
  vColor = vec4(iColor, iShape.z * smoothstep(0.35, 1.6, -mvPosition.z));
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const fragment = /* glsl */`
uniform sampler2D atlas;
uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 ambient;
varying vec2 vUv; varying vec4 vColor; varying vec2 vRot; varying float vAbove; varying float vSoft; varying vec3 vView;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(atlas, vUv);
  float a = t.a * vColor.a;
  if (vSoft > 0.0) a *= smoothstep(0.0, vSoft, vAbove);
  if (a < 0.004) discard;
  #ifdef EMISSIVE
    gl_FragColor = vec4(vColor.rgb * t.b, a);
  #else
    vec2 n = t.rg * 2.0 - 1.0;
    n = vec2(n.x * vRot.x - n.y * vRot.y, n.x * vRot.y + n.y * vRot.x);
    vec3 normal = vec3(n, sqrt(max(0.0, 1.0 - dot(n, n))));
    vec3 sun = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz);
    float wrap = clamp(dot(normal, sun) * 0.6 + 0.4, 0.0, 1.0);
    // thin dust lights up when the sun is behind it
    float through = pow(max(dot(normalize(vView), sun), 0.0), 6.0) * (1.0 - t.a * 0.6);
    vec3 light = ambient + sunColor * (wrap + through * 1.4);
    gl_FragColor = vec4(vColor.rgb * light * (0.55 + 0.45 * t.b), a);
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createPool(max, atlas, light, emissive = false) {
  const sim = new Float32Array(max * STRIDE);
  const data = new Float32Array(max * INST);
  const buffer = new THREE.InstancedInterleavedBuffer(data, INST);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  let offset = 0;
  for (const [name, size] of [['iPos', 3], ['iShape', 4], ['iColor', 3], ['iAxis', 3], ['iPlane', 4], ['iSoft', 1]]) {
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
    offset += size;
  }
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment,
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    defines: emissive ? { EMISSIVE: '' } : {},
    transparent: true, depthWrite: false, fog: !emissive,
    blending: emissive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  Object.assign(material.uniforms, { atlas: { value: atlas }, sunDir: light.sunDir, sunColor: light.sunColor, ambient: light.ambient });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = emissive ? 21 : 20;
  geometry.instanceCount = 0;
  const range = { start: 0, count: 0 };
  let live = 0, shown = 0, next = 0;

  // The record a caller fills before add() or draw(). Reused so that emitting allocates nothing.
  const p = {};
  function reset() {
    p.x = p.y = p.z = p.vx = p.vy = p.vz = 0;
    p.life = 1; p.size = 0.3; p.grow = 0.3; p.rot = 0; p.spin = 0; p.alpha = 1; p.r = p.g = p.b = 1; p.tile = 0;
    p.drag = 0; p.gravity = 0; p.stretch = 0; p.nx = 0; p.ny = 1; p.nz = 0; p.nd = 0; p.soft = 0; p.bounce = 0; p.fadeIn = 0.06;
    return p;
  }

  function add() {
    // when full, recycle in turn so a burst is never silently lost
    const i = live < max ? live++ : (next = (next + 1) % max);
    const o = i * STRIDE;
    sim[o + X] = p.x; sim[o + Y] = p.y; sim[o + Z] = p.z; sim[o + VX] = p.vx; sim[o + VY] = p.vy; sim[o + VZ] = p.vz;
    sim[o + AGE] = 0; sim[o + LIFE] = p.life; sim[o + S0] = p.size; sim[o + S1] = p.grow; sim[o + ROT] = p.rot; sim[o + SPIN] = p.spin;
    sim[o + ALPHA] = p.alpha; sim[o + CR] = p.r; sim[o + CG] = p.g; sim[o + CB] = p.b; sim[o + TILE] = p.tile; sim[o + DRAG] = p.drag;
    sim[o + GRAV] = p.gravity; sim[o + STRETCH] = p.stretch; sim[o + NX] = p.nx; sim[o + NY] = p.ny; sim[o + NZ] = p.nz; sim[o + ND] = p.nd;
    sim[o + SOFT] = p.soft; sim[o + BOUNCE] = p.bounce; sim[o + IN] = p.fadeIn;
  }

  function write(x, y, z, size, rot, alpha, tile, r, g, b, ax, ay, az, nx, ny, nz, nd, soft) {
    if (shown >= max) return;
    const k = shown++ * INST;
    data[k] = x; data[k + 1] = y; data[k + 2] = z; data[k + 3] = size; data[k + 4] = rot; data[k + 5] = alpha; data[k + 6] = tile;
    data[k + 7] = r; data[k + 8] = g; data[k + 9] = b; data[k + 10] = ax; data[k + 11] = ay; data[k + 12] = az;
    data[k + 13] = nx; data[k + 14] = ny; data[k + 15] = nz; data[k + 16] = nd; data[k + 17] = soft;
  }

  return {
    mesh, reset,
    add,
    // one instance for this frame only (birds, motes: things whose motion the caller computes)
    draw() { write(p.x, p.y, p.z, p.size, p.rot, p.alpha, p.tile, p.r, p.g, p.b, p.vx * p.stretch, p.vy * p.stretch, p.vz * p.stretch, p.nx, p.ny, p.nz, p.nd, p.soft); },
    // call before the frame's draw() calls
    step(dt) {
      shown = 0;
      for (let i = 0; i < live; i++) {
        const o = i * STRIDE;
        let age = sim[o + AGE] + dt;
        if (age >= sim[o + LIFE]) {
          live--;
          sim.copyWithin(o, live * STRIDE, live * STRIDE + STRIDE);
          i--;
          continue;
        }
        sim[o + AGE] = age;
        const keep = Math.exp(-sim[o + DRAG] * dt);
        sim[o + VX] *= keep; sim[o + VZ] *= keep;
        sim[o + VY] = sim[o + VY] * keep - sim[o + GRAV] * dt;
        sim[o + X] += sim[o + VX] * dt; sim[o + Y] += sim[o + VY] * dt; sim[o + Z] += sim[o + VZ] * dt;
        sim[o + ROT] += sim[o + SPIN] * dt;
        if (sim[o + BOUNCE] > 0) {
          const nx = sim[o + NX], ny = sim[o + NY], nz = sim[o + NZ];
          const h = nx * sim[o + X] + ny * sim[o + Y] + nz * sim[o + Z] - sim[o + ND] - sim[o + S0] * 0.15;
          const vn = nx * sim[o + VX] + ny * sim[o + VY] + nz * sim[o + VZ];
          if (h < 0 && vn < 0) {
            const j = -(1 + sim[o + BOUNCE]) * vn;
            sim[o + VX] = (sim[o + VX] + nx * j) * 0.6; sim[o + VY] += ny * j; sim[o + VZ] = (sim[o + VZ] + nz * j) * 0.6;
            sim[o + X] -= nx * h; sim[o + Y] -= ny * h; sim[o + Z] -= nz * h;
            sim[o + SPIN] *= 0.4;
          }
        }
        const t = age / sim[o + LIFE];
        const alpha = sim[o + ALPHA] * Math.min(1, age / sim[o + IN]) * Math.min(1, (1 - t) * 1.6);
        const st = sim[o + STRETCH];
        write(sim[o + X], sim[o + Y], sim[o + Z], sim[o + S0] + (sim[o + S1] - sim[o + S0]) * Math.sqrt(t), sim[o + ROT], alpha, sim[o + TILE],
          sim[o + CR], sim[o + CG], sim[o + CB], sim[o + VX] * st, sim[o + VY] * st, sim[o + VZ] * st,
          sim[o + NX], sim[o + NY], sim[o + NZ], sim[o + ND], sim[o + SOFT]);
      }
    },
    // call after the last draw()
    flush() {
      geometry.instanceCount = shown;
      mesh.visible = shown > 0;
      if (!shown) return;
      range.count = shown * INST;
      buffer.updateRanges.length = 0;
      buffer.updateRanges.push(range);
      buffer.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
