// The visible land as pure maths: quadtree of chunks, their vertices, baked sun shade, grass spots.
// Runs in a worker. Starts from the sim's terrain and only changes what the sim never touches.
import { clamp, lerp, smooth, fbm2, ridge2, noise2, rng, hash } from '../core/math.js';
import { EDGE_OFFSET } from '../core/track.js';

const ROOT = 12288, LEAF = 96;
export const GRASS_STRIP = 24;

export function createGround(track, mood) {
  const { P, R, T, count: n, bounds } = track;
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
  const reach = track.land.reach;
  const M = mood.mountains, seed = hash(`${track.id}-far`);

  // road samples every 8 m, bucketed, for "how far is the road"
  const CELL = 128, road = new Map();
  for (let i = 0; i < n; i += 8) {
    const k = `${Math.floor(P[i * 3] / CELL)},${Math.floor(P[i * 3 + 2] / CELL)}`;
    if (!road.has(k)) road.set(k, []);
    road.get(k).push(i);
  }
  function nearRoad(x0, z0, x1, z1, within) {
    for (let i = Math.floor((x0 - within) / CELL); i <= Math.floor((x1 + within) / CELL); i++) {
      for (let j = Math.floor((z0 - within) / CELL); j <= Math.floor((z1 + within) / CELL); j++) {
        for (const k of road.get(`${i},${j}`) ?? []) {
          const dx = Math.max(x0 - P[k * 3], 0, P[k * 3] - x1), dz = Math.max(z0 - P[k * 3 + 2], 0, P[k * 3 + 2] - z1);
          if (dx * dx + dz * dz < within * within) return true;
        }
      }
    }
    return false;
  }

  // ---- basins: lava fields and the harbour -------------------------------------------------------
  const basin = mood.basin;
  const spots = [];
  let seaY = null;
  if (basin) {
    for (const q of track.sections) {
      if (!(q.feature ?? '').includes(basin.match) && !(q.tag ?? '').includes(basin.match)) continue;
      for (let s = q.s0; s < q.s1; s += 6) spots.push({ i: s, y: P[s * 3 + 1] - basin.depth });
    }
    if (basin.flat && spots.length) { seaY = Math.min(...spots.map((p) => p.y)); for (const p of spots) p.y = seaY; }
  }
  const basinReach = basin ? Math.min(basin.width, 700) : 0;
  const hit = { y: 0, t: 0 };
  // Which basin covers this point. t = 0..1 how fully.
  function basinAt(x, z) {
    hit.t = 0;
    let best = Infinity, spot = null;
    for (const p of spots) {
      const dx = x - P[p.i * 3], dz = z - P[p.i * 3 + 2], q = dx * dx + dz * dz;
      if (q < best) { best = q; spot = p; }
    }
    if (!spot) return hit;
    const k = spot.i * 3, dist = Math.sqrt(best);
    const side = (x - P[k]) * R[k] + (z - P[k + 2]) * R[k + 2];
    if (basin.side && side * basin.side < 0 && !(seaY !== null && dist > 900)) return hit;
    const ragged = dist + noise2(x / 23, z / 23, 7) * 14;
    hit.y = spot.y;
    hit.t = seaY !== null ? 1 - smooth(1200, 1700, ragged) : 1 - smooth(basinReach * 0.6, basinReach, ragged);
    return hit;
  }

  // ---- the far mountains -------------------------------------------------------------------------
  const cone = M.cone && { ...M.cone, x: 0, z: 0, y: bounds.minY };
  if (cone) {
    // moved out until its foot clears the whole road, or it would stand on the lower end of the run
    const a = (cone.azimuth * Math.PI) / 180;
    const buried = () => [...road.values()].some((list) => list.some((i) => Math.hypot(P[i * 3] - cone.x, P[i * 3 + 2] - cone.z) < cone.radius + 120));
    let d = cone.distance;
    do { cone.x = cx + Math.sin(a) * d; cone.z = cz + Math.cos(a) * d; d += 100; } while (buried());
  }
  function outside(x, z) {
    const dx = Math.max(bounds.minX - x, 0, x - bounds.maxX), dz = Math.max(bounds.minZ - z, 0, z - bounds.maxZ);
    return Math.hypot(dx, dz);
  }
  function far(x, z, h) {
    const m = smooth(M.start, M.start + M.scale, outside(x, z));
    if (m > 0) {
      let add = 0;
      const u = x / M.scale, v = z / M.scale;
      if (M.kind === 'buttes') {
        const a = fbm2(u * 1.3, v * 1.3, seed);
        add = smooth(0.05, 0.11, a) * M.height * 0.6 + smooth(0.2, 0.25, a) * M.height * 0.4 + ridge2(u * 4, v * 4, seed + 3, 3) * 18;
      } else if (M.kind === 'hills') { // round and wooded, no bare crests
        add = M.height * (0.62 + 1.1 * fbm2(u * 0.9, v * 0.9, seed, 3)) + fbm2(u * 5, v * 5, seed + 8, 3) * 26;
      } else {
        const r = ridge2(u, v, seed, 6);
        add = Math.pow(r, 1.7) * M.height * (0.75 + 0.5 * fbm2(u * 0.4, v * 0.4, seed + 5, 3)) + fbm2(u * 6, v * 6, seed + 8, 3) * 22;
      }
      h += m * (add - M.sink);
    }
    if (cone) {
      const dx = x - cone.x, dz = z - cone.z, r = Math.hypot(dx, dz) / cone.radius;
      if (r < 1) {
        const ang = Math.atan2(dz, dx);
        const gully = (noise2(ang * 14, r * 5, seed + 2) * 0.5 + noise2(ang * 37, r * 11, seed + 4) * 0.3) * 40 * r;
        let y = cone.y + cone.height * Math.pow(1 - r, 1.65) + gully;
        if (r < 0.085) y -= (1 - r / 0.085) * 110; // the crater
        h = Math.max(h, lerp(h, y, smooth(1, 0.8, r)));
      }
    }
    return h;
  }

  // The road simply begins at s = 0: behind it the cutting closes into a hill instead of ending in a square face.
  const flat = Math.hypot(T[0], T[2]);
  function headland(x, z, h) {
    if (track.def.stilts) return h; // a deck may begin in the air
    const dx = x - P[0], dz = z - P[2];
    const back = -(dx * T[0] + dz * T[2]) / flat;
    if (back <= 0 || back > 420) return h;
    const w = smooth(0, 18, back) * (1 - smooth(250, 420, back)) * (1 - smooth(60, 170, Math.abs(dz * T[0] - dx * T[2]) / flat));
    return lerp(h, P[1] + Math.min(back, 130) * 0.3 + fbm2(x / 45, z / 45, seed + 31, 3) * 5 * smooth(0, 40, back), w);
  }

  const info = { h: 0, dist: 0, s: 0, d: 0 };
  // Height of the drawn land. near = use the road-aware terrain (dearer).
  function height(x, z, near) {
    let h, dist = Infinity;
    if (near) { track.land3(x, z, info); h = info.h; if (info.s >= 0) dist = info.dist; }
    else h = track.natural(x, z);
    h = far(x, z, h);
    if (!(dist < 30 && info.s > 12)) h = headland(x, z, h); // not where a later bend passes behind the start
    if (basin) {
      const b = basinAt(x, z);
      if (b.t > 0 && dist > 3) {
        const bed = b.y - 2.5 + noise2(x / 9, z / 9, 3) * 0.8;
        const bank = smooth(3, seaY !== null ? 10 : 18, dist) * b.t;
        h = lerp(h, Math.min(h, bed), bank);
      }
    }
    // the ribbon of road and shoulder is drawn over this: keep the land just under it
    if (dist < 2.2) h -= 0.5 * (1 - smooth(1.0, 2.2, dist));
    info.h = h; info.dist = dist;
    return h;
  }

  // ---- quadtree ----------------------------------------------------------------------------------
  function chunks() {
    const out = [];
    const split = (x, z, size) => {
      if (size > LEAF && (size > 3072 || nearRoad(x, z, x + size, z + size, size * 0.45 + 10))) {
        const h = size / 2;
        split(x, z, h); split(x + h, z, h); split(x, z + h, h); split(x + h, z + h, h);
        return;
      }
      out.push({ x, z, size, near: nearRoad(x, z, x + size, z + size, reach + 24) });
    };
    split(Math.round(cx / LEAF) * LEAF - ROOT / 2, Math.round(cz / LEAF) * LEAF - ROOT / 2, ROOT);
    return out;
  }

  // ---- baked sun shade: long shadows of hills and cliffs ----------------------------------------
  const SG = 12, sx0 = bounds.minX - 700, sz0 = bounds.minZ - 700;
  const sw = Math.ceil((bounds.maxX - bounds.minX + 1400) / SG) + 1, sh = Math.ceil((bounds.maxZ - bounds.minZ + 1400) / SG) + 1;
  const az = (mood.sun.azimuth * Math.PI) / 180, el = (mood.sun.elevation * Math.PI) / 180;
  const sunX = Math.sin(az), sunZ = Math.cos(az), rise = Math.tan(el);
  const field = { w: sw, h: sh, x0: sx0, z0: sz0, cell: SG };
  // Both halves go row by row so that several workers can share the work: heights first, then the sun visibility.
  function heightRows(j0, j1) {
    const out = new Float32Array(sw * (j1 - j0));
    for (let j = j0; j < j1; j++) for (let i = 0; i < sw; i++) {
      const x = sx0 + i * SG, z = sz0 + j * SG;
      out[(j - j0) * sw + i] = height(x, z, nearRoad(x, z, x, z, reach + 12));
    }
    return out;
  }
  function litRows(heights, top, j0, j1) {
    const lit = new Uint8Array(sw * (j1 - j0));
    const at = (x, z) => {
      const u = clamp((x - sx0) / SG, 0, sw - 1.001), v = clamp((z - sz0) / SG, 0, sh - 1.001);
      const i = u | 0, j = v | 0, k = j * sw + i, a = u - i, b = v - j;
      return lerp(lerp(heights[k], heights[k + 1], a), lerp(heights[k + sw], heights[k + sw + 1], a), b);
    };
    for (let j = j0; j < j1; j++) for (let i = 0; i < sw; i++) {
      const x = sx0 + i * SG, z = sz0 + j * SG, h = heights[j * sw + i] + 1.2;
      let vis = 1;
      for (let t = 14, step = 12; t < 1300; t += step, step *= 1.09) {
        const ray = h + rise * t;
        if (ray > top) break;
        const over = at(x + sunX * t, z + sunZ * t) - ray;
        if (over > -t * 0.012) vis = Math.min(vis, 1 - smooth(-t * 0.012, t * 0.02, over));
        if (vis <= 0) break;
      }
      lit[(j - j0) * sw + i] = Math.round(vis * 255);
    }
    return lit;
  }

  // ---- one chunk's vertices ----------------------------------------------------------------------
  function build(chunk, quads, shade) {
    const { x, z, size, near } = chunk;
    const step = size / quads, row = quads + 3; // one extra ring for normals
    const hs = new Float32Array(row * row), ds = new Float32Array(row * row);
    for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) {
      hs[j * row + i] = height(x + (i - 1) * step, z + (j - 1) * step, near);
      ds[j * row + i] = info.dist;
    }
    const side = quads + 1, verts = side * side;
    const pos = new Float32Array(verts * 3), nor = new Int8Array(verts * 4), data = new Uint8Array(verts * 4);
    const y0 = hs[row + 1];
    let minY = Infinity, maxY = -Infinity;
    const G = mood.ground;
    const put = (v, i, j) => {
      const k = (j + 1) * row + i + 1, wx = x + i * step, wz = z + j * step, h = hs[k];
      pos[v * 3] = i * step; pos[v * 3 + 1] = h - y0; pos[v * 3 + 2] = j * step;
      const gx = hs[k - 1] - hs[k + 1], gz = hs[k - row] - hs[k + row], l = 1 / Math.hypot(gx, 2 * step, gz);
      nor[v * 4] = gx * l * 127; nor[v * 4 + 1] = 2 * step * l * 127; nor[v * 4 + 2] = gz * l * 127;
      const dist = ds[k];
      const patch = smooth(-0.15, 0.3, fbm2(wx / 38, wz / 38, seed + 11, 4) - (1 - G.patches) * 0.3);
      const verge = dist < G.verge + 4 ? 1 - smooth(G.verge * 0.5, G.verge + 3, dist + noise2(wx / 3, wz / 3, 5) * 1.5) : 0;
      const snow = smooth(-12, 30, h - G.snowLine + fbm2(wx / 60, wz / 60, seed + 13, 4) * 45);
      let top = snow;
      if (G.strata) top = smooth(0.15, 0.4, fbm2(wx / 140, wz / 140, seed + 14, 3));
      if (Array.isArray(G.farTop)) top = smooth(G.farTop[0], G.farTop[1], near ? dist : Infinity);
      else if (G.farTop) top = smooth(60, 240, outside(wx, wz) + (near ? Math.min(dist, 40) : 40) * 2);
      data[v * 4] = 255 * Math.max(patch * 0.85, verge);
      data[v * 4 + 1] = 255 * top;
      // baked sun visibility
      const u = clamp((wx - shade.x0) / shade.cell, 0, shade.w - 1.001), t = clamp((wz - shade.z0) / shade.cell, 0, shade.h - 1.001);
      const c = (t | 0) * shade.w + (u | 0), fu = u % 1, ft = t % 1, L = shade.data;
      data[v * 4 + 2] = lerp(lerp(L[c], L[c + 1], fu), lerp(L[c + shade.w], L[c + shade.w + 1], fu), ft);
      // hollows gather less sky
      const around = (hs[k - 1] + hs[k + 1] + hs[k - row] + hs[k + row]) / 4;
      data[v * 4 + 3] = 255 * clamp(1 - ((around - h) / step) * 1.2, 0.45, 1);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    };
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) put(j * side + i, i, j);
    // how far a vertex may be from the flat triangle that would replace it, in units of what would be seen
    const tight = Math.max(0.16, size / 900);
    // slack: 1 for land seen from close by, more for the coarse version of it that is drawn from far off
    const off = (slack) => (m, a, b) => {
      const k = (((m / side) | 0) + 1) * row + (m % side) + 1;
      let e = Math.abs(pos[m * 3 + 1] - (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2) / (ds[k] < 7 ? Math.min(tight, 0.06) * Math.min(slack, 3) : tight * slack);
      for (let c = 0; c < 4; c++) e = Math.max(e, Math.abs(data[m * 4 + c] - (data[a * 4 + c] + data[b * 4 + c]) / 2) / (50 * Math.min(slack, 2)));
      for (let c = 0; c < 3; c += 2) e = Math.max(e, Math.abs(nor[m * 4 + c] - (nor[a * 4 + c] + nor[b * 4 + c]) / 2) / (27 * Math.min(slack, 2.5)));
      return e;
    };
    const mesh = adapt(quads, off(near ? 1 : 2.5)); // chunks off the road are never seen from close by
    const skirt = step * 1.6 + 0.6, count = mesh.used.length + mesh.border.reduce((n, e) => n + e.length, 0);
    const out = { pos: new Float32Array(count * 3), nor: new Int8Array(count * 4), data: new Uint8Array(count * 4) };
    const remap = new Int32Array(verts);
    let n = 0;
    const emit = (v, drop) => {
      out.pos.set([pos[v * 3], pos[v * 3 + 1] - drop, pos[v * 3 + 2]], n * 3);
      for (let c = 0; c < 4; c++) { out.nor[n * 4 + c] = nor[v * 4 + c]; out.data[n * 4 + c] = data[v * 4 + c]; }
      return n++;
    };
    for (const v of mesh.used) remap[v] = emit(v, 0);
    // skirts hide the cracks between neighbours; each faces outwards, so a gap always shows the neighbour's to the eye
    const under = mesh.border.map((edge) => new Map(edge.map((v) => [v, emit(v, skirt)])));
    const faces = ({ index, border }) => {
      const list = index.map((v) => remap[v]);
      border.forEach((edge, face) => {
        const flip = face === 0 || face === 3;
        for (let i = 1; i < edge.length; i++) {
          const a = remap[edge[i - 1]], b = remap[edge[i]], c = under[face].get(edge[i - 1]), d = under[face].get(edge[i]);
          if (flip) list.push(a, b, c, b, d, c);
          else list.push(a, c, b, b, c, d);
        }
      });
      return new Uint16Array(list);
    };
    // The coarse version leaves out more of the same vertices.
    const coarse = faces(adapt(quads, off(6)));
    return { x, z, y: y0, size, minY: minY - skirt, maxY, pos: out.pos, nor: out.nor, data: out.data, index: faces(mesh), coarse };
  }

  // Right-triangle refinement of a (quads + 1)^2 grid: split only where leaving a vertex out would show.
  function adapt(quads, off) {
    const side = quads + 1, last = quads, id = (x, y) => y * side + x;
    const levels = [[0, 0, last, last, last, 0], [last, last, 0, 0, 0, last]].map((t) => [id(t[0], t[1]), id(t[2], t[3]), id(t[4], t[5])]);
    const tree = [levels];
    const mid = (a, b) => (a + b) / 2; // exact on the grid, because a triangle's long side spans an even number of cells
    const legs = (a, c) => Math.max(Math.abs((a % side) - (c % side)), Math.abs(((a / side) | 0) - ((c / side) | 0)));
    while (legs(tree.at(-1)[0][0], tree.at(-1)[0][2]) > 1) tree.push(tree.at(-1).flatMap(([a, b, c]) => [[c, a, mid(a, b)], [b, c, mid(a, b)]]));
    const error = new Float32Array(side * side);
    for (let d = tree.length - 1; d >= 0; d--) for (const [a, b, c] of tree[d]) {
      if ((a % side) + (b % side) & 1 || ((a / side) | 0) + ((b / side) | 0) & 1) continue;
      const m = mid(a, b);
      let e = Math.max(error[m], off(m, a, b));
      if (d + 2 < tree.length) e = Math.max(e, error[mid(c, a)], error[mid(b, c)]);
      error[m] = e;
    }
    const index = [], seen = new Uint8Array(side * side);
    const split = (a, b, c) => {
      if (legs(a, c) > 1 && error[mid(a, b)] > 1) { split(c, a, mid(a, b)); split(b, c, mid(a, b)); return; }
      index.push(a, b, c);
      seen[a] = seen[b] = seen[c] = 1;
    };
    for (const [a, b, c] of levels) split(a, b, c);
    const used = [];
    for (let v = 0; v < seen.length; v++) if (seen[v]) used.push(v);
    const border = [(i) => id(i, 0), (i) => id(i, last), (i) => id(0, i), (i) => id(last, i)]
      .map((at) => Array.from({ length: side }, (_, i) => at(i)).filter((v) => seen[v]));
    return { index, used, border };
  }

  // ---- grass spots beside the road --------------------------------------------------------------
  function grassStrip(s0, density, reachD) {
      const roll = rng(`${track.id}-grass-${s0}`), list = [];
      const G = mood.ground;
      const want = Math.round(GRASS_STRIP * reachD * 2 * density);
      for (let k = 0; k < want; k++) {
        const s = s0 + roll() * GRASS_STRIP, side = roll() < 0.5 ? -1 : 1, off = Math.pow(roll(), 1.5), size = roll(), turn = roll() * Math.PI * 2;
        const q = track.frame(s);
        if (q.gap || q.section.bridge || q.surface.includes('cobble') || q.section.feature === 'tunnel' || q.section.feature === 'tube') continue;
        const d = side * (q.half + EDGE_OFFSET + 0.5 + off * reachD);
        const px = q.x + q.rx * d, pz = q.z + q.rz * d;
        if (noise2(px / 7, pz / 7, seed + 21) < -0.2) continue; // bare patches
        const h = height(px, pz, true);
        if (info.dist < 0.7 || h > G.snowLine - 8 || Math.abs(height(px + 1, pz, true) - h) > 0.7 || Math.abs(height(px, pz + 1, true) - h) > 0.7) continue;
        list.push(px, h - 0.02, pz, turn, 0.55 + size * 0.9);
      }
      if (!list.length) return null;
      const f = track.frame(s0 + GRASS_STRIP / 2);
      return { s: s0 + GRASS_STRIP / 2, x: f.x, y: f.y, z: f.z, spots: new Float32Array(list) };
  }

  return { chunks, build, field, heightRows, litRows, grassStrip, height, seaY, centre: { x: cx, z: cz }, cone: cone ? { x: cone.x, y: cone.y + cone.height - 100, z: cone.z } : null };
}
