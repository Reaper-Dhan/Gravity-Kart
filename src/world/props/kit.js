// Shared tools for scenery: road-side placement, clearance checks, merged geometry and materials.
import { assetUrl } from '../../core/files.js';
import * as THREE from 'three';
import { still } from '../../core/casters.js';
import { packStill } from '../../core/pack.js';
import { along, courses, createTrim, trimRow } from './trim.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const WHITE = [1, 1, 1];

export function createKit(ctx) {
  const { track } = ctx;
  const quality = ctx.quality?.name ?? ctx.quality;
  const night = !!track.def.night;
  const CHUNK = night ? 208 : 160; // a town street has many materials: bigger pieces, fewer draw calls
  const ground = ctx.landHeight ?? track.terrainHeight;
  const time = { value: 0 };
  ctx.onUpdate((dt, t) => { time.value = t; });

  // ---- where the road is -----------------------------------------------------------------------
  const CELL = 24, hash = new Map();
  for (let i = 0; i < track.count; i += 2) {
    const k = `${Math.floor(track.P[i * 3] / CELL)},${Math.floor(track.P[i * 3 + 2] / CELL)}`;
    if (!hash.has(k)) hash.set(k, []);
    hash.get(k).push(i);
  }
  // Flat distance from a point to the nearest road edge of any leg (capped), and which sample that is.
  const near = { dist: 0, i: -1 };
  function clearance(x, z, within = 30, skipS = null) {
    near.dist = within; near.i = -1;
    const reach = Math.ceil((within + 9) / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = cx - reach; a <= cx + reach; a++) for (let b = cz - reach; b <= cz + reach; b++) {
      for (const i of hash.get(`${a},${b}`) ?? []) {
        if (skipS !== null && Math.abs(i - skipS) < 40) continue;
        const d = Math.hypot(x - track.P[i * 3], z - track.P[i * 3 + 2]) - track.width[i] / 2;
        if (d < near.dist) { near.dist = d; near.i = i; }
      }
    }
    return near;
  }

  // Every sample (one per 2 m) whose centre line passes within reach of a point: all levels of a road that crosses itself
  function legs(x, z, reach) {
    const out = [];
    for (let a = Math.floor((x - reach) / CELL); a <= Math.floor((x + reach) / CELL); a++) for (let b = Math.floor((z - reach) / CELL); b <= Math.floor((z + reach) / CELL); b++) {
      for (const i of hash.get(`${a},${b}`) ?? []) {
        const flat = Math.hypot(x - track.P[i * 3], z - track.P[i * 3 + 2]);
        if (flat < reach) out.push({ i, y: track.P[i * 3 + 1], out: flat - track.width[i] / 2 });
      }
    }
    return out;
  }

  // Road frame helpers. side is -1 (left) or +1 (right), out = metres beyond the road edge.
  const f = {};
  function beside(s, side, out, lift = 0) {
    track.frame(s, f);
    const d = side * (f.half + out);
    return V(f.x + f.rx * d, f.y + f.ry * d + lift, f.z + f.rz * d);
  }
  function at(s, d = 0, lift = 0) {
    track.frame(s, f);
    return V(f.x + f.rx * d + f.ux * lift, f.y + f.ry * d + f.uy * lift, f.z + f.rz * d + f.uz * lift);
  }
  // Yaw that turns a model's +Z towards the road (side ±1) or along it (side 0).
  function yawAt(s, side = 0) {
    track.frame(s, f);
    return side ? Math.atan2(-f.rx * side, -f.rz * side) : Math.atan2(f.tx, f.tz);
  }
  const matrix = (pos, yaw = 0, scale = 1) => new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(scale, scale, scale));

  // Runs of the track where a test holds, as [from, to] in metres
  function runs(test) {
    const out = [];
    for (const q of track.sections) {
      if (!test(q)) continue;
      const last = out.at(-1);
      if (last && last[1] === q.s0) last[1] = q.s1; else out.push([q.s0, q.s1]);
    }
    return out;
  }
  const edgeRuns = (type, side) => runs((q) => (side < 0 ? q.left : q.right) === type);
  const featureRuns = (name) => runs((q) => q.feature === name || q.tag === name);

  // ---- materials -------------------------------------------------------------------------------
  const cache = new Map(), owned = [];
  function mat(name, opts) {
    const key = `${name}|${opts ? JSON.stringify(opts) : ''}`;
    if (!cache.has(key)) {
      const base = ctx.materials.get(name, opts), m = base.clone();
      m.onBeforeCompile = base.onBeforeCompile;
      m.customProgramCacheKey = base.customProgramCacheKey;
      m.vertexColors = true;
      cache.set(key, m); owned.push(m);
    }
    return cache.get(key);
  }
  function plain(key, params) {
    if (!cache.has(key)) {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...params });
      cache.set(key, m); owned.push(m);
    }
    return cache.get(key);
  }
  // Painted picture for signs, banners and windows
  function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    owned.push(t);
    return t;
  }
  const loader = new THREE.TextureLoader();
  async function texture(file) {
    const t = await loader.loadAsync(await assetUrl(`props/${file}`));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    owned.push(t);
    return t;
  }

  // ---- merged geometry: one mesh per material and 128 m chunk ----------------------------------
  const buckets = new Map();
  function bucket(material, p, opts) {
    // three distances only: every extra value would split the chunks into more draw calls
    // Moonlight is too weak for scenery shadows to show, and they would double the draws.
    const want = opts?.cull ?? 900, cull = want <= 200 ? 150 : want <= 400 ? 300 : night ? 450 : 900;
    const shadow = !night && cull > 150 && (opts?.shadow ?? true);
    const key = `${material.uuid}|${Math.floor(p.x / CHUNK)},${Math.floor(p.z / CHUNK)}|${cull}|${shadow}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { material, cull, shadow, pos: [], nrm: [], uv: [], col: [], idx: [] }));
    return b;
  }
  // paint and plain metals differ only in colour: they share the trim sheet and carry the colour in their vertices.
  // Returns [material, colour, kind of trim].
  let trim = null;
  function merged(material, color, opts) {
    const paint = material === cache.get('paint');
    if (!paint && (!material.isMeshStandardMaterial || material.map || material.vertexColors === false || material.emissive.getHex() || material.metalness < 0.5 || material.roughness < 0.1 || material.polygonOffset || material.side)) return [material, color, null];
    const c = material.color;
    trim ??= createTrim((o) => (owned.push(o), o));
    return [trim, [color[0] * c.r, color[1] * c.g, color[2] * c.b], paint ? opts?.trim ?? 'paint' : 'metal'];
  }
  // where a piece starts along its row, so that neighbours do not look stamped
  const shift = (p) => { const x = p.x * 0.37 + p.y * 0.53 + p.z * 0.61; return x - Math.floor(x); };
  function vert(b, p, n, u, v, c) {
    b.pos.push(p.x, p.y, p.z); b.nrm.push(n.x, n.y, n.z); b.uv.push(u, v); b.col.push(c[0], c[1], c[2]);
    return b.pos.length / 3 - 1;
  }
  const e1 = V(), e2 = V(), n0 = V();
  // a flat piece on the trim sheet: its long side runs along the row, wide ones are laid in several courses
  function trimQuad(material, kind, a, b, c, d, color, opts) {
    const k = bucket(material, a, opts), top = d ?? c;
    const n = V().copy(e1.subVectors(b, a)).cross(e2.subVectors(top, a)).normalize();
    const w = a.distanceTo(b), h = a.distanceTo(top), wide = w >= h, low = Math.min(w, h), high = Math.max(w, h);
    const [v0, v1] = trimRow(kind, low, high), u0 = shift(a), u1 = u0 + along(high);
    if (!d) {
      const i = vert(k, a, n, u0, v0, color);
      vert(k, b, n, wide ? u1 : u0, wide ? v0 : v1, color);
      vert(k, c, n, wide ? (u0 + u1) / 2 : u1, wide ? v1 : (v0 + v1) / 2, color);
      k.idx.push(i, i + 1, i + 2);
      return;
    }
    const parts = courses(kind, low), P = V();
    for (let j = 0; j < parts; j++) {
      const s = j / parts, t = (j + 1) / parts, du = j * 0.37;
      const put = (p, q, f, u, v) => vert(k, P.lerpVectors(p, q, f), n, u + du, v, color);
      const i = wide ? put(a, d, s, u0, v0) : put(a, b, s, u0, v0);
      if (wide) { put(b, c, s, u1, v0); put(b, c, t, u1, v1); put(a, d, t, u0, v1); } else { put(a, b, t, u0, v1); put(d, c, t, u1, v1); put(d, c, s, u1, v0); }
      k.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }
  const build = {
    // corners anticlockwise as seen from the front: a b c d; UVs in metres from the corner a
    quad(material, a, b, c, d, color = WHITE, opts) {
      let kind;
      [material, color, kind] = merged(material, color, opts);
      if (kind) { trimQuad(material, kind, a, b, c, d, color, opts); return; }
      const k = bucket(material, a, opts);
      n0.copy(e1.subVectors(b, a)).cross(e2.subVectors(d ?? c, a)).normalize();
      const u = opts?.u ?? 0, v = opts?.v ?? 0;
      const w = a.distanceTo(b), h = d ? a.distanceTo(d) : a.distanceTo(c);
      const uv = opts?.uv ?? (d ? [u, v, u + w, v, u + w, v + h, u, v + h] : [u, v, u + w, v, u + w / 2, v + h]);
      const i = vert(k, a, n0, uv[0], uv[1], color);
      vert(k, b, n0, uv[2], uv[3], color);
      vert(k, c, n0, uv[4], uv[5], color);
      k.idx.push(i, i + 1, i + 2);
      if (d) { vert(k, d, n0, uv[6], uv[7], color); k.idx.push(i, i + 2, i + 3); }
    },
    // box of size sx sy sz centred at local (x,y,z) of matrix m; skip = faces left out, e.g. 'bk' (bottom, back -Z)
    box(material, m, x, y, z, sx, sy, sz, color = WHITE, opts) {
      const hx = sx / 2, hy = sy / 2, hz = sz / 2, skip = opts?.skip ?? 'b';
      const p = (i, j, k) => V(x + i * hx, y + j * hy, z + k * hz).applyMatrix4(m);
      const c = [p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)];
      const face = (tag, a, b, d, e) => { if (!skip.includes(tag)) build.quad(material, c[a], c[b], c[d], c[e], color, opts); };
      face('f', 4, 5, 6, 7); face('k', 1, 0, 3, 2); face('r', 5, 1, 2, 6);
      face('l', 0, 4, 7, 3); face('t', 7, 6, 2, 3); face('b', 0, 1, 5, 4);
    },
    // round (or square, sides = 4) bar between two points
    tube(material, p0, p1, r0, r1 = r0, sides = 6, color = WHITE, opts) {
      let kind;
      [material, color, kind] = merged(material, color, opts);
      const k = bucket(material, p0, opts);
      const axis = V().subVectors(p1, p0), len = axis.length();
      axis.normalize();
      const x = V(0, 1, 0).cross(axis);
      if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
      x.normalize();
      const z = V().crossVectors(x, axis), base = k.pos.length / 3, round = (r0 + r1) * Math.PI;
      const row = kind && trimRow(kind, Math.min(round / 2, 0.4), len, true), from = shift(p0);
      for (let i = 0; i <= sides; i++) {
        const a = ((i + 0.5) / sides) * Math.PI * 2;
        const n = V().addScaledVector(x, Math.cos(a)).addScaledVector(z, Math.sin(a));
        const u = (i / sides) * round, v = row && row[0] + (row[1] - row[0]) * (i / sides);
        vert(k, V().copy(p0).addScaledVector(n, r0), n, row ? from : u, row ? v : 0, color);
        vert(k, V().copy(p1).addScaledVector(n, r1), n, row ? from + along(len) : u, row ? v : len, color);
      }
      for (let i = 0; i < sides; i++) {
        const a = base + i * 2;
        k.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    },
    // smooth surface from a grid of points; front faces where (columns x rows) is anticlockwise
    grid(material, cols, rows, point, { color, uv, flip = false, ...opts } = {}) {
      const P = [];
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) P.push(point(i, j));
      const g = (i, j) => P[j * (cols + 1) + i];
      const k = bucket(material, g(cols >> 1, rows >> 1), opts);
      const base = k.pos.length / 3;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
        e1.subVectors(g(Math.min(cols, i + 1), j), g(Math.max(0, i - 1), j));
        e2.subVectors(g(i, Math.min(rows, j + 1)), g(i, Math.max(0, j - 1)));
        n0.crossVectors(e1, e2).normalize();
        if (flip) n0.negate();
        const t = uv ? uv(i, j) : [i, j];
        vert(k, g(i, j), n0, t[0], t[1], color ? color(i, j) : WHITE);
      }
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const a = base + j * (cols + 1) + i, b = a + 1, c = a + cols + 2, d = a + cols + 1;
        if (flip) k.idx.push(a, c, b, a, d, c); else k.idx.push(a, b, c, a, c, d);
      }
    },
  };

  function flush() {
    for (const b of buckets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.idx);
      const mesh = packStill(new THREE.Mesh(g, b.material));
      mesh.name = 'dress';
      mesh.castShadow = b.shadow;
      still(mesh);
      mesh.receiveShadow = true;
      owned.push(g);
      ctx.add(mesh, { cull: b.cull });
    }
    buckets.clear();
  }

  return {
    ctx, track, quality, ground, time, rand: ctx.rng, clearance, legs, beside, at, yawAt, matrix, runs, edgeRuns, featureRuns,
    mat, plain, canvasTexture, texture, build, flush, own: (o) => (owned.push(o), o),
    dispose() { for (const o of owned) o.dispose(); owned.length = 0; },
  };
}
