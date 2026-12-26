// Occlusion culling: what stands behind a hill or a house is not drawn. Works on the height field that the terrain workers
// made and on the boxes of the houses, by looking from the eye to the top of each piece of scenery. No GPU queries: their
// answers arrive some frames late, and things would pop up at every crest.
// Careful on purpose: hills count a little lower than they are, the eye a little higher, and a piece is hidden only when
// it is out of sight from here and from some metres further on, twice in a row.
const PER_FRAME = 30, NEAR = 45, LEAD = 7, LIFT = 1.6, SINK = 1.5;
const GRID = 64; // m, buckets of houses

export function createOcclusion({ field, heights, track }) {
  const { w, h, x0, z0, cell } = field;
  // lowest ground of every cell and of what is next to it; the road's own corridor is never in the way
  const low = new Float32Array(w * h), low2 = new Float32Array(w * h);
  const shrink = (from, to) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let m = Infinity;
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) m = Math.min(m, from[b * w + a]);
      to[j * w + i] = m;
    }
  };
  shrink(heights, low);
  for (let i = 0; i < track.count; i += 3) {
    const a = Math.round((track.P[i * 3] - x0) / cell), b = Math.round((track.P[i * 3 + 2] - z0) / cell), y = track.P[i * 3 + 1] - 1;
    for (let q = b - 1; q <= b + 1; q++) for (let p = a - 1; p <= a + 1; p++) if (p >= 0 && q >= 0 && p < w && q < h) low2[q * w + p] = Math.min(low2[q * w + p] || Infinity, y);
  }
  for (let k = 0; k < low.length; k++) low[k] = Math.min(low[k], low2[k] || Infinity) - SINK;
  const groundAt = (x, z) => {
    const i = Math.round((x - x0) / cell), j = Math.round((z - z0) / cell);
    return i < 0 || j < 0 || i >= w || j >= h ? -Infinity : low[j * w + i];
  };

  // ---- houses: boxes turned about the upright axis ---------------------------------------------
  const houses = new Map();
  function addHouse(x, z, yaw, halfW, halfD, bottom, top) {
    const box = { x, z, c: Math.cos(yaw), s: Math.sin(yaw), halfW: halfW - 0.3, halfD: halfD - 0.3, bottom, top: top - 0.3 };
    const r = Math.hypot(halfW, halfD);
    for (let i = Math.floor((x - r) / GRID); i <= Math.floor((x + r) / GRID); i++) for (let j = Math.floor((z - r) / GRID); j <= Math.floor((z + r) / GRID); j++) {
      const k = i * 65536 + j;
      if (!houses.has(k)) houses.set(k, []);
      houses.get(k).push(box);
    }
  }
  // runs thousands of times a frame in a town, so nothing here may allocate
  let t0 = 0, t1 = 1;
  function slab(o, r, lo, hi) {
    if (r < 1e-6 && r > -1e-6) return o >= lo && o <= hi;
    const a = (lo - o) / r, c = (hi - o) / r;
    if (a < c) { if (a > t0) t0 = a; if (c < t1) t1 = c; } else { if (c > t0) t0 = c; if (a < t1) t1 = a; }
    return t0 <= t1;
  }
  function throughHouse(b, ex, ey, ez, dx, dy, dz) {
    const px = ex - b.x, pz = ez - b.z;
    t0 = 0; t1 = 0.97;
    return slab(px * b.c - pz * b.s, dx * b.c - dz * b.s, -b.halfW, b.halfW)
      && slab(px * b.s + pz * b.c, dx * b.s + dz * b.c, -b.halfD, b.halfD)
      && slab(ey, dy, b.bottom, b.top);
  }

  function blocked(ex, ey, ez, x, y, z) {
    const dx = x - ex, dy = y - ey, dz = z - ez, flat = Math.sqrt(dx * dx + dz * dz), n = Math.ceil(flat / (cell * 0.75));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (groundAt(ex + dx * t, ez + dz * t) > ey + dy * t) return true;
    }
    if (houses.size) {
      const m = Math.ceil(flat / (GRID / 2));
      let last = NaN;
      for (let i = 0; i <= m; i++) {
        const k = Math.floor((ex + (dx * i) / m) / GRID) * 65536 + Math.floor((ez + (dz * i) / m) / GRID);
        if (k === last) continue;
        last = k;
        const near = houses.get(k);
        if (near) for (let j = 0; j < near.length; j++) if (throughHouse(near[j], ex, ey, ez, dx, dy, dz)) return true;
      }
    }
    return false;
  }

  // down a street one sees a sliver of what is far off: the road through a piece counts as well as its corners
  const roadIn = (b) => {
    const out = [];
    for (let i = 0; i < track.count; i += 10) {
      const x = track.P[i * 3], z = track.P[i * 3 + 2];
      if (x > b.minX - 6 && x < b.maxX + 6 && z > b.minZ - 6 && z < b.maxZ + 6) out.push(x, track.P[i * 3 + 1] + 1, z);
    }
    return out;
  };

  function outOfSight(b, ex, ey, ez) {
    for (let i = 0; i < b.road.length; i += 3) if (!blocked(ex, ey, ez, b.road[i], b.road[i + 1], b.road[i + 2])) return false;
    const nx = Math.min(5, 2 + Math.floor((b.maxX - b.minX) / 40)), nz = Math.min(5, 2 + Math.floor((b.maxZ - b.minZ) / 40));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (!blocked(ex, ey, ez, b.minX + ((b.maxX - b.minX) * i) / (nx - 1), b.maxY, b.minZ + ((b.maxZ - b.minZ) * j) / (nz - 1))) return false;
    }
    return true;
  }

  // ---- what may be hidden -----------------------------------------------------------------------
  const things = [];
  let at = 0, hidden = 0;
  const show = (t, on) => { if (t.hidden === !on) return; t.hidden = !on; hidden += on ? -1 : 1; t.set?.(on); };

  return {
    addHouse,
    get hidden() { return hidden; },
    get size() { return things.length; },
    // box: { minX, maxX, minZ, maxZ, maxY }; set(on) is told of every change, `hidden` on the returned object says the same
    // land: seen from any distance
    add(box, set, land = false) {
      const t = { ...box, set, land, road: roadIn(box), hidden: false, misses: 0 };
      // a box inside a hill (the lining of a tunnel) is seen through its mouth, which the height field knows nothing of
      if (groundAt((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2) < box.maxY) things.push(t);
      return t;
    },
    // a mesh leaves the picture through its layer, so that its shadow can still be baked
    mesh(mesh, land) {
      mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
      mesh.updateMatrixWorld(true);
      const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      return this.add({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, maxY: b.max.y }, (on) => (on ? mesh.layers.enable(0) : mesh.layers.disable(0)), land);
    },
    off: false, // for tests: shows everything
    update(camera, ahead, limit = Infinity, count = PER_FRAME) {
      if (this.off) { for (const t of things) { t.misses = 0; show(t, true); } return; }
      const { x, y, z } = camera.position, ex = x + ahead.x * LEAD, ez = z + ahead.z * LEAD, ey = y + LIFT, fy = ey + Math.min(0, ahead.y * LEAD);
      const under = groundAt(x, z) > y; // in a tunnel or a cave: everything stays
      for (let n = Math.min(count, things.length); n > 0; n--) {
        const t = things[(at = (at + 1) % things.length)];
        const away = Math.hypot(Math.max(t.minX - x, 0, x - t.maxX), Math.max(t.minZ - z, 0, z - t.maxZ));
        if (under || away < NEAR) { t.misses = 0; show(t, true); continue; }
        if (away > limit && !t.land) continue;
        if (outOfSight(t, x, ey, z) && outOfSight(t, ex, fy, ez)) { if (++t.misses > 1) show(t, false); } else { t.misses = 0; show(t, true); }
      }
    },
  };
}
