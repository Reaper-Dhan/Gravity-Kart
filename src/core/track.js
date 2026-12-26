// A track definition (src/tracks/*.js) compiled into something that can be driven on, drawn and measured.
// No dependencies: physics tests in Node and the browser use exactly the same surface.
//
// Units are metres. Y is up. At heading 0 the track runs towards +Z, and its right-hand side is -X.
// s = distance along the centre line, d = sideways distance from it (positive = right).
import { clamp, lerp, smooth, fbm2, ridge2, hash, rng } from './math.js';

// grip: tyre friction; roll: rolling resistance; rough: bump height in metres the wheels feel; dust: what the wheels throw up
export const SURFACES = {
  asphalt: { grip: 1.05, roll: 0.011, rough: 0.003, dust: 'none' },
  wet: { grip: 0.78, roll: 0.012, rough: 0.003, dust: 'spray' },
  cobble: { grip: 0.88, roll: 0.017, rough: 0.012, dust: 'none' },
  wetcobble: { grip: 0.72, roll: 0.017, rough: 0.012, dust: 'spray' },
  dirt: { grip: 0.8, roll: 0.02, rough: 0.014, dust: 'dirt' },
  sand: { grip: 0.62, roll: 0.05, rough: 0.01, dust: 'sand' },
  gravel: { grip: 0.66, roll: 0.035, rough: 0.018, dust: 'dirt' },
  wood: { grip: 0.85, roll: 0.014, rough: 0.01, dust: 'none' },
  snow: { grip: 0.5, roll: 0.035, rough: 0.008, dust: 'snow' },
  ice: { grip: 0.3, roll: 0.008, rough: 0.002, dust: 'snow' },
  basalt: { grip: 0.95, roll: 0.014, rough: 0.008, dust: 'ash' },
  ash: { grip: 0.64, roll: 0.03, rough: 0.012, dust: 'ash' },
  deck: { grip: 0.94, roll: 0.013, rough: 0.0035, dust: 'none' }, // painted boards on a steel frame
  metal: { grip: 0.8, roll: 0.01, rough: 0.004, dust: 'none' },
};

// What stands at the road's edge. solid edges stop a kart; an open edge lets it leave the road.
export const EDGES = {
  open: { solid: false, height: 0, bounce: 0, scrape: 0 },
  rail: { solid: true, height: 0.8, bounce: 0.25, scrape: 0.25 }, // steel guard rail
  wall: { solid: true, height: 1.1, bounce: 0.2, scrape: 0.4 }, // stone or concrete
  bales: { solid: true, height: 0.9, bounce: 0.05, scrape: 0.8 }, // straw, soft and slow
  fence: { solid: true, height: 1.1, bounce: 0.3, scrape: 0.35 }, // timber
  tyres: { solid: true, height: 1.2, bounce: 0.5, scrape: 0.45 }, // a row of old car tyres in front of a pipe railing
  rock: { solid: true, height: 4, bounce: 0.15, scrape: 0.5 }, // a cliff face
  house: { solid: true, height: 6, bounce: 0.15, scrape: 0.45 }, // building fronts
};
export const EDGE_OFFSET = 0.6; // barrier faces stand this far outside the road's half width
export const SHOULDER = 2.5; // beyond an open edge the ground stays level with the road for this far
const KICK_FALL = 5; // metres over which the back of a jump without a gap comes down
const G = 9.81;

const wrapBlur = (src, radius) => { // two box blurs; keeps the sum, so corners still turn by the angle they were given
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const n = a.length, out = new Float32Array(n);
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += a[clamp(i, 0, n - 1)];
    for (let i = 0; i < n; i++) {
      out[i] = sum / (radius * 2 + 1);
      sum += a[clamp(i + radius + 1, 0, n - 1)] - a[clamp(i - radius, 0, n - 1)];
    }
    a = out;
  }
  return a;
};

export function compileTrack(def) {
  const sections = [];
  let length = 0;
  const carry = { width: 9, surface: 'asphalt', left: 'rail', right: 'rail', sl: 0, sr: 0 };
  for (const raw of def.sections) {
    for (const key in carry) if (raw[key] !== undefined) carry[key] = raw[key];
    const len = Math.round(raw.len);
    sections.push({ turn: 0, grade: def.grade ?? 0.12, ...carry, ...raw, len, s0: length, s1: length + len, index: sections.length });
    length += len;
  }
  const n = length + 1; // one sample per metre
  const raw = (pick) => { const a = new Float32Array(n); for (const q of sections) for (let i = q.s0; i < q.s1; i++) a[i] = pick(q, i); a[n - 1] = a[n - 2]; return a; };
  const curve = wrapBlur(raw((q) => (q.turn * Math.PI) / 180 / q.len), def.easeTurn ?? 7); // + turns right
  const grade = wrapBlur(raw((q) => q.grade), def.easeGrade ?? 9); // + goes down
  const width = wrapBlur(raw((q) => q.width), 5);
  const slopeL = wrapBlur(raw((q) => q.sl), 14), slopeR = wrapBlur(raw((q) => q.sr), 14);
  const designV = def.designSpeed ?? 19;
  const bank = wrapBlur(raw((q, i) => { // radians, + leans the road down to the right
    if (q.bank !== undefined) return ((q.bank * Math.PI) / 180) * Math.sign(q.turn || 1);
    return clamp(Math.atan((curve[i] * designV * designV) / G) * 0.38, -0.21, 0.21);
  }), 6);
  const which = new Uint16Array(n);
  for (const q of sections) which.fill(q.index, q.s0, q.s1);
  which[n - 1] = sections.length - 1;

  const P = new Float64Array(n * 3), T = new Float32Array(n * 3), U = new Float32Array(n * 3), R = new Float32Array(n * 3);
  const gap = new Uint8Array(n);
  let x = 0, z = 0, y = 0, heading = ((def.heading ?? 0) * Math.PI) / 180;
  const lift = new Float32Array(n), liftSlope = new Float32Array(n);
  for (const q of sections) {
    if (q.gap) gap.fill(1, q.s0 + 1, q.s1);
    if (!q.kick) continue;
    for (let i = q.s0; i < q.s1; i++) { const t = (i - q.s0) / (q.len - 1); lift[i] = q.kick * t * t * (1.6 - 0.6 * t); liftSlope[i] = (q.kick * (3.2 * t - 1.8 * t * t)) / (q.len - 1); }
    if (!sections[q.index + 1]?.gap) for (let i = 0; i < KICK_FALL && q.s1 + i < n; i++) lift[q.s1 + i] = q.kick * (1 - smooth(-1, KICK_FALL, i)); // a table: comes down behind the lip
  }
  for (let i = 0; i < n; i++) {
    const g = grade[i] - liftSlope[i];
    const flat = 1 / Math.hypot(1, g);
    const tx = Math.sin(heading) * flat, ty = -g * flat, tz = Math.cos(heading) * flat;
    P[i * 3] = x; P[i * 3 + 1] = y + lift[i]; P[i * 3 + 2] = z;
    T[i * 3] = tx; T[i * 3 + 1] = ty; T[i * 3 + 2] = tz;
    // level right-hand vector, then rolled by the bank
    const lx = -Math.cos(heading), lz = Math.sin(heading);
    const vx = -lz * ty, vy = lz * tx - lx * tz, vz = lx * ty; // R x T = U
    const c = Math.cos(bank[i]), b = Math.sin(bank[i]);
    R[i * 3] = lx * c - vx * b; R[i * 3 + 1] = -vy * b; R[i * 3 + 2] = lz * c - vz * b;
    U[i * 3] = vx * c + lx * b; U[i * 3 + 1] = vy * c; U[i * 3 + 2] = vz * c + lz * b;
    const base = 1 / Math.hypot(1, grade[i]);
    heading -= curve[i];
    x += Math.sin(heading) * base; z += Math.cos(heading) * base; y -= grade[i] * base;
  }

  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < n; i++) {
    bounds.minX = Math.min(bounds.minX, P[i * 3]); bounds.maxX = Math.max(bounds.maxX, P[i * 3]);
    bounds.minY = Math.min(bounds.minY, P[i * 3 + 1]); bounds.maxY = Math.max(bounds.maxY, P[i * 3 + 1]);
    bounds.minZ = Math.min(bounds.minZ, P[i * 3 + 2]); bounds.maxZ = Math.max(bounds.maxZ, P[i * 3 + 2]);
  }

  // ---- finding the road from a point -------------------------------------------------------------
  const CELL = 16, buckets = new Map();
  const keyOf = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);
  for (let i = 0; i < n; i += 2) {
    const k = keyOf(Math.floor(P[i * 3] / CELL), Math.floor(P[i * 3 + 2] / CELL));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(i);
  }
  const dist2 = (i, px, py, pz) => { const a = px - P[i * 3], b = py - P[i * 3 + 1], c = pz - P[i * 3 + 2]; return a * a + b * b * 0.6 + c * c; };

  // Nearest point of the centre line. hint (a recent s) makes it quick and keeps it on the right leg of a hairpin.
  function project(px, py, pz, hint, out = {}) {
    let best = 0, bestD = Infinity;
    const scan = (from, to, by) => { for (let i = Math.max(0, from); i <= Math.min(n - 1, to); i += by) { const v = dist2(i, px, py, pz); if (v < bestD) { bestD = v; best = i; } } };
    if (hint === undefined || hint === null) { scan(0, n - 1, 8); scan(best - 8, best + 8, 1); } else { const h = Math.round(hint); scan(h - 24, h + 40, 4); scan(best - 4, best + 4, 1); }
    const k = best * 3;
    const along = (px - P[k]) * T[k] + (py - P[k + 1]) * T[k + 1] + (pz - P[k + 2]) * T[k + 2];
    const s = clamp(best + clamp(along, -1, 1), 0, length);
    const f = frame(s, scratch);
    const rx = px - f.x, ry = py - f.y, rz = pz - f.z;
    out.s = s;
    out.d = rx * f.rx + ry * f.ry + rz * f.rz;
    out.h = rx * f.ux + ry * f.uy + rz * f.uz; // height above the road plane
    return out;
  }
  const scratch = {};

  function frame(s, out = {}) {
    s = clamp(s, 0, length);
    const i = Math.min(n - 2, Math.floor(s)), t = s - i, a = i * 3, b = a + 3;
    out.s = s;
    out.x = lerp(P[a], P[b], t); out.y = lerp(P[a + 1], P[b + 1], t); out.z = lerp(P[a + 2], P[b + 2], t);
    out.tx = lerp(T[a], T[b], t); out.ty = lerp(T[a + 1], T[b + 1], t); out.tz = lerp(T[a + 2], T[b + 2], t);
    out.ux = lerp(U[a], U[b], t); out.uy = lerp(U[a + 1], U[b + 1], t); out.uz = lerp(U[a + 2], U[b + 2], t);
    let l = 1 / Math.sqrt(out.tx * out.tx + out.ty * out.ty + out.tz * out.tz); out.tx *= l; out.ty *= l; out.tz *= l;
    l = 1 / Math.sqrt(out.ux * out.ux + out.uy * out.uy + out.uz * out.uz); out.ux *= l; out.uy *= l; out.uz *= l;
    out.rx = out.ty * out.uz - out.tz * out.uy; out.ry = out.tz * out.ux - out.tx * out.uz; out.rz = out.tx * out.uy - out.ty * out.ux;
    out.half = lerp(width[i], width[i + 1], t) / 2;
    out.curve = lerp(curve[i], curve[i + 1], t); // 1/m, + turns right
    out.grade = lerp(grade[i], grade[i + 1], t);
    out.bank = lerp(bank[i], bank[i + 1], t);
    const q = sections[which[i]];
    out.section = q; out.surface = q.surface; out.left = q.left; out.right = q.right; out.feature = q.feature;
    out.gap = gap[i] === 1;
    return out;
  }

  // ---- the land ----------------------------------------------------------------------------------
  const land = { seed: hash(def.id), relief: 26, scale: 130, ridge: 0, reach: 70, ...def.land };
  const BASE = 48, MARGIN = 900;
  const bx0 = bounds.minX - MARGIN, bz0 = bounds.minZ - MARGIN;
  const bw = Math.ceil((bounds.maxX - bounds.minX + MARGIN * 2) / BASE) + 2, bh = Math.ceil((bounds.maxZ - bounds.minZ + MARGIN * 2) / BASE) + 2;
  let base = null;
  function buildBase() { // the broad lie of the land follows the height of the road
    base = new Float32Array(bw * bh);
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
      const px = bx0 + i * BASE, pz = bz0 + j * BASE;
      let sum = 0, w = 0;
      for (let k = 0; k < n; k += 12) {
        const a = px - P[k * 3], b = pz - P[k * 3 + 2], q = 1 / (a * a + b * b + 900), v = q * q;
        sum += P[k * 3 + 1] * v; w += v;
      }
      base[j * bw + i] = sum / w;
    }
  }
  function natural(px, pz) {
    if (!base) buildBase();
    const u = clamp((px - bx0) / BASE, 0, bw - 1.001), v = clamp((pz - bz0) / BASE, 0, bh - 1.001);
    const i = Math.floor(u), j = Math.floor(v), k = j * bw + i, a = smooth(0, 1, u - i), b = smooth(0, 1, v - j);
    let h = lerp(lerp(base[k], base[k + 1], a), lerp(base[k + bw], base[k + bw + 1], a), b);
    h += fbm2(px / land.scale, pz / land.scale, land.seed) * land.relief;
    if (land.ridge) h += ridge2(px / (land.scale * 3), pz / (land.scale * 3), land.seed + 9) * land.ridge - land.ridge * 0.35;
    return def.shape ? def.shape(px, pz, h) : h;
  }

  const REACH = land.reach, SPAN = Math.ceil((REACH + 12) / CELL);
  const legs = [], spare = Array.from({ length: 24 }, () => ({ i: 0, q: 0 })); // reused: this runs for every wheel off the road
  // Every separate stretch of road near a point, each with its nearest sample
  function nearLegs(px, pz) {
    legs.length = 0;
    const cx = Math.floor(px / CELL), cz = Math.floor(pz / CELL);
    for (let i = cx - SPAN; i <= cx + SPAN; i++) for (let j = cz - SPAN; j <= cz + SPAN; j++) {
      const list = buckets.get(keyOf(i, j));
      if (!list) continue;
      for (const k of list) {
        const a = px - P[k * 3], b = pz - P[k * 3 + 2], q = a * a + b * b;
        if (q > (REACH + 12) * (REACH + 12)) continue;
        let leg = null;
        for (const l of legs) if (Math.abs(l.i - k) < 45) { leg = l; break; }
        if (!leg) { if (legs.length < spare.length) { leg = spare[legs.length]; leg.i = k; leg.q = q; legs.push(leg); } } else if (q < leg.q) { leg.i = k; leg.q = q; }
      }
    }
    return legs;
  }
  // A deck on stilts does not shape the hill: the land runs on below it, cut away only where it would come too close.
  const CLEAR = 2.4; // metres kept free under the deck
  function hillside(px, pz, out) {
    let h = natural(px, pz) - def.stilts, near = Infinity;
    out.s = -1; out.d = 0; out.dist = Infinity;
    for (const { i, q } of nearLegs(px, pz)) {
      const k = i * 3, flat = Math.hypot(T[k], T[k + 2]) || 1, away = Math.sqrt(q) - width[i] / 2;
      h = Math.min(h, P[k + 1] - CLEAR + Math.max(0, away - 2) * 0.8);
      if (away < near) {
        const dx = px - P[k], dz = pz - P[k + 2];
        near = away; out.dist = away;
        out.s = clamp(i + clamp((dx * T[k] + dz * T[k + 2]) / flat, -1, 1), 0, length); out.d = (dx * -T[k + 2] + dz * T[k]) / flat;
      }
    }
    out.h = h;
    return out;
  }
  const info = { h: 0, dist: 0, s: 0, d: 0 };
  // Height of the ground everywhere, the road's own bed included (the road mesh lies just above it).
  // out.dist = distance outside the nearest road edge (negative on the road), out.s / out.d = where along it.
  function land3(px, pz, out = info) {
    if (def.stilts) return hillside(px, pz, out);
    const wild = natural(px, pz);
    let sum = 0, weight = 0, near = Infinity;
    out.s = -1; out.d = 0;
    for (const leg of nearLegs(px, pz)) {
      let i = leg.i;
      const at = (k) => { const a = px - P[k * 3], b = pz - P[k * 3 + 2]; return a * a + b * b; };
      while (i < n - 1 && at(i + 1) < at(i)) i++;
      while (i > 0 && at(i - 1) < at(i)) i--;
      const k = i * 3, dx = px - P[k], dz = pz - P[k + 2];
      const flat = Math.hypot(T[k], T[k + 2]) || 1;
      const along = clamp((dx * T[k] + dz * T[k + 2]) / flat, -1, 1);
      const d = (dx * -T[k + 2] + dz * T[k]) / flat; // sideways, + right
      const q = sections[which[i]], half = width[i] / 2;
      const beyond = Math.hypot(Math.max(0, Math.abs(d) - half), Math.max(0, Math.sqrt(Math.max(0, dx * dx + dz * dz - d * d)) - 1));
      const level = P[k + 1] - lift[i] - grade[i] * along * flat;
      const side = d > 0 ? slopeR[i] : slopeL[i];
      const tilt = -Math.tan(bank[i]) * clamp(d, -half - SHOULDER, half + SHOULDER);
      let h = level + tilt - 0.12;
      const out2 = Math.max(0, beyond - SHOULDER);
      h += side * smooth(0, 1, out2 / 30) + (side > 0 ? Math.min(out2, 6) * side * 0.02 : 0); // cliffs up or down beside the road
      if (q.gap || q.bridge) h -= (q.bridge ?? q.gap) * smooth(0, 1, Math.min(i - q.s0, q.s1 - i) / 9 + 0.1); // the drop below a jump or bridge
      const w = Math.pow(1 - Math.min(1, beyond / (REACH + 4)), 2) / Math.pow(beyond + 0.4, 3);
      sum += h * w; weight += w;
      if (beyond < near) { near = beyond; out.s = i + along; out.d = d; out.dist = Math.abs(d) - half; }
    }
    if (!weight) { out.h = wild; out.dist = Infinity; return out; }
    out.h = lerp(sum / weight, wild, smooth(SHOULDER + 2, REACH, near));
    return out;
  }
  const terrainHeight = (px, pz) => land3(px, pz).h;

  // ---- what a wheel stands on --------------------------------------------------------------------
  const gf = {}, gp = {};
  // Ground under a point: { y, nx, ny, nz, surface, s, d, road }. road is false when it is open land.
  function ground(px, py, pz, hint, out = {}) {
    project(px, py, pz, hint, gp);
    const f = frame(gp.s, gf);
    out.s = gp.s; out.d = gp.d;
    const edge = gp.d > 0 ? f.right : f.left;
    const reach = f.half + (EDGES[edge].solid ? EDGE_OFFSET + 0.6 : SHOULDER);
    if (!f.gap && Math.abs(gp.d) <= reach) {
      out.y = f.y - (f.ux * (px - f.x) + f.uz * (pz - f.z)) / f.uy;
      out.nx = f.ux; out.ny = f.uy; out.nz = f.uz;
      out.surface = Math.abs(gp.d) <= f.half ? f.surface : def.shoulder ?? 'gravel';
      out.road = true;
      return out;
    }
    const e = 1.5, y = terrainHeight(px, pz);
    const ax = terrainHeight(px + e, pz) - terrainHeight(px - e, pz), az = terrainHeight(px, pz + e) - terrainHeight(px, pz - e);
    const l = 1 / Math.hypot(ax, 2 * e, az);
    out.y = y; out.nx = -ax * l; out.ny = 2 * e * l; out.nz = -az * l;
    out.surface = def.wild ?? 'gravel'; out.road = false;
    return out;
  }

  // ---- race furniture ----------------------------------------------------------------------------
  const startS = 40; // front of the grid
  const finishS = length - (def.runout ?? 90);
  // Eight places, two by two, all behind the line
  const abreast = Math.min(1.9, frame(startS).half - 0.8);
  const gridSlot = (i) => ({ s: startS - 4 - Math.floor(i / 2) * 6 - (i % 2) * 2.5, d: i % 2 ? abreast : -abreast });
  const bags = [];
  const roll = rng(`${def.id}-bags`);
  for (let s = 170; s < finishS - 160; s += 105 + roll() * 70) {
    const at = Math.round(s), f = frame(at);
    if (gap[at] || sections[which[at]].kick || gap[Math.min(n - 1, at + 25)] || gap[Math.max(0, at - 25)]) continue;
    const middle = (roll() - 0.5) * f.half, count = 2 + (roll() < 0.4 ? 1 : 0);
    for (let k = 0; k < count; k++) bags.push({ id: bags.length, s: at + k * 7, d: clamp(middle, -Math.max(0.4, f.half - 1.2), Math.max(0.4, f.half - 1.2)) });
  }

  return {
    def, id: def.id, length, count: n, sections, bounds, startS, finishS, gridSlot, bags, land,
    P, T, U, R, width, curve, grade, bank, gap,
    frame, project, ground, terrainHeight, land3, natural,
    drop: P[1] - P[(n - 1) * 3 + 1],
  };
}
