// Shader effects: lamp halos, drifting steam, falling lava. All fade with the scene fog.
import * as THREE from 'three';

const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

function billboards(kit, spots, { attributes, uniforms, vertex, fragment, blending, fog = true }) {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  for (const [name, size] of Object.entries(attributes)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => [s[name]].flat())), size));
  }
  g.instanceCount = spots.length;
  const material = new THREE.ShaderMaterial({
    uniforms: fog ? { ...fogUniforms(), ...uniforms } : uniforms, vertexShader: vertex, fragmentShader: fragment,
    fog, transparent: true, depthWrite: false, blending,
  });
  const mesh = new THREE.Mesh(kit.own(g), kit.own(material));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  kit.ctx.add(mesh, { cull: null });
}

// Soft glow around lamps, wider where the air is wet. spots: [{ at: [x,y,z], size, tint: [r,g,b] }]
export function halos(kit, spots, strength = 1) {
  if (!spots.length) return;
  billboards(kit, spots, {
    attributes: { at: 3, size: 1, tint: 3 },
    uniforms: { uStrength: { value: strength } },
    fog: false,
    blending: THREE.AdditiveBlending,
    vertex: `
      attribute vec3 at, tint; attribute float size;
      varying vec2 vUv; varying vec3 vTint; varying float vFar;
      void main() {
        vUv = uv; vTint = tint;
        vec4 mvPosition = viewMatrix * vec4(at, 1.0);
        float near = smoothstep(1.0, 6.0, -mvPosition.z);
        vFar = exp(mvPosition.z * 0.0018); // wet night air swallows distant lamps
        mvPosition.xyz += vec3(position.xy * size * near, 0.6);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragment: `
      uniform float uStrength; varying vec2 vUv; varying vec3 vTint; varying float vFar;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float a = max(0.0, 1.0 - r);
        a = a * a * a * 0.55 + exp(-r * r * 60.0) * 0.5;
        a *= vFar;
        gl_FragColor = vec4(vTint * a * uStrength, a);
      }`,
  });
}

// Rising, spreading puffs. vents: [{ x, y, z, size, height, color: [r,g,b] }]
export function steam(kit, vents, { puffs = 7, opacity = 0.3 } = {}) {
  if (!vents.length) return;
  const spots = vents.flatMap((v) => Array.from({ length: puffs }, (_, i) => ({
    at: [v.x, v.y, v.z], shape: [v.size, v.height, (i + kit.rand() * 0.5) / puffs, kit.rand()], tint: v.color,
  })));
  billboards(kit, spots, {
    attributes: { at: 3, shape: 4, tint: 3 },
    uniforms: { uTime: kit.time, uOpacity: { value: opacity } },
    blending: THREE.NormalBlending,
    vertex: `
      attribute vec3 at, tint; attribute vec4 shape; uniform float uTime;
      varying vec2 vUv; varying vec3 vTint; varying vec2 vLife;
      #include <fog_pars_vertex>
      void main() {
        float t = fract(uTime / (5.0 + shape.w * 3.0) + shape.z);
        vec3 p = at + vec3(t * t * shape.y * 0.45 + sin(uTime * 0.6 + shape.w * 9.0) * t, t * shape.y, t * t * shape.y * 0.2);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        float a = shape.w * 6.283 + t * (shape.w - 0.5) * 2.0;
        mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
        mvPosition.xy += turn * position.xy * shape.x * (0.5 + t * 2.6);
        vUv = uv; vTint = tint;
        vLife = vec2(t, smoothstep(2.0, 12.0, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      uniform float uOpacity; varying vec2 vUv; varying vec3 vTint; varying vec2 vLife;
      #include <fog_pars_fragment>
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float wisp = n(vUv * 4.0 + vLife.x * 2.0) * 0.65 + n(vUv * 9.0 - vLife.x) * 0.35;
        float a = smoothstep(1.0, 0.1, r + (wisp - 0.5) * 0.9) * wisp;
        a *= smoothstep(0.0, 0.12, vLife.x) * (1.0 - vLife.x) * uOpacity * vLife.y * 1.8;
        gl_FragColor = vec4(vTint * (0.7 + 0.6 * wisp), a);
        #include <fog_fragment>
      }`,
  });
}

// Molten rock: a ribbon pouring along the given rows of [leftPoint, rightPoint].
export function lavaFlows(kit, flows) {
  if (!flows.length) return;
  const material = kit.own(new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), uTime: kit.time },
    fog: true, side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vUv;
      #include <fog_pars_fragment>
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float along = vUv.y;
        float a = n(vec2(vUv.x * 4.0, along * 0.35 - uTime * 0.9)) * 0.6 + n(vec2(vUv.x * 11.0, along * 1.1 - uTime * 1.7)) * 0.4;
        float crust = smoothstep(0.42, 0.66, n(vec2(vUv.x * 7.0 + a * 2.0, along * 0.8 - uTime * 0.7)));
        float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        vec3 hot = mix(vec3(0.9, 0.07, 0.0), vec3(3.4, 1.25, 0.16), smoothstep(0.35, 0.8, a));
        vec3 col = mix(hot, vec3(0.025, 0.01, 0.008), max(crust * 0.9, 1.0 - edge));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  for (const rows of flows) {
    const pos = [], uv = [], idx = [];
    let along = 0, prev = null;
    rows.forEach(([a, b], j) => {
      const mid = a.clone().lerp(b, 0.5);
      if (prev) along += prev.distanceTo(mid);
      prev = mid;
      for (let i = 0; i <= 4; i++) {
        const p = a.clone().lerp(b, i / 4);
        p.y += Math.sin((i / 4) * Math.PI) * 0.35;
        pos.push(p.x, p.y, p.z); uv.push(i / 4, along);
      }
      if (j) for (let i = 0; i < 4; i++) { const k = (j - 1) * 5 + i; idx.push(k, k + 5, k + 1, k + 1, k + 5, k + 6); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    kit.ctx.add(new THREE.Mesh(kit.own(g), material), { cull: 900 });
  }
}
