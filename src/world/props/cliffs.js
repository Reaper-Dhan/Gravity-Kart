// Rock faces along 'rock' edges: a displaced wall that starts behind the barrier line and rounds off into the land.
import { V } from './kit.js';
import { fbm2, noise2, clamp, smooth } from '../../core/math.js';

const STEP = 2;

// opts: material, height(q) metres, strata (desert layers), jag (relief in metres), color(y, s) -> [r,g,b]
export function rockFaces(kit, opts) {
  const faces = [];
  for (const side of [-1, 1]) for (const [from, to] of kit.edgeRuns('rock', side)) faces.push(rockFace(kit, { ...opts, from, to, side }));
  return faces;
}

// One wall. Returns points along it (foot and brow) so callers can plant things there.
export function rockFace(kit, { from, to, side, material, height, strata = false, jag = 1.6, color, lean = 2.2 }) {
  const { track } = kit;
  const cols = Math.max(2, Math.ceil((to - from) / STEP)), foot = [], brow = [], F = {};
  const columns = [];
  for (let i = 0; i <= cols; i++) {
    const s = from + ((to - from) * i) / cols;
    track.frame(s, F);
    const q = F.section, rise = Math.max(3, side < 0 ? q.sl : q.sr);
    const taper = smooth(0, 14, Math.min(s - from, to - s) + 2);
    const H = Math.max(0.6, height(q, rise) * taper * (1 + 0.28 * fbm2(s / 37, side * 9, 5, 3)));
    // inside of a tight bend the wall must not fold over itself
    const radius = Math.abs(F.curve) > 1e-3 && Math.sign(F.curve) === side ? 1 / Math.abs(F.curve) : Infinity;
    const room = Math.max(1.2, radius - F.half - 2);
    const base = F.y + F.ry * side * F.half;
    const profile = [[0.85, -1.6], [0.8, 0.1]];
    const K = 9;
    for (let j = 1; j <= K; j++) {
      const t = j / K, y = H * t;
      let push = lean * t + jag * Math.max(0, fbm2(s / 9, y / 4.5 + side * 31, 11, 4) + 0.35) + 0.25 * jag * (noise2(s / 2.1, y / 1.3, 23) + 1);
      if (strata) push += (noise2(Math.floor((base + y) / 1.5) * 7.3, s / 40, 3) + 1) * 0.65;
      profile.push([0.9 + push * Math.min(1, t * 2.5), y]);
    }
    const top = profile.at(-1)[0];
    profile.push([top + 1.4, H + 0.5], [top + 4.5, H * 0.92], [top + 10, H * 0.55], [top + 17, null]);
    let along = 0, prev = null;
    const pts = profile.map(([out, y], j) => {
      out = 0.75 + Math.min(out - 0.75, room + (j > 11 ? 1 : 0));
      const p = V(F.x + F.rx * side * (F.half + out), 0, F.z + F.rz * side * (F.half + out));
      p.y = y === null ? Math.min(base + H * 0.4, kit.ground(p.x, p.z) - 1) : base + y;
      if (j > 10) p.y += fbm2(p.x / 6, p.z / 6, 41, 3) * 1.6;
      const other = kit.clearance(p.x, p.z, 6, s);
      if (other.dist < 1.4) {
        const oy = track.P[other.i * 3 + 1];
        if (p.y > oy - 1 && p.y < oy + 6) p.y = oy - 1;
      }
      if (prev) along += prev.distanceTo(p);
      prev = p;
      return { p, v: along };
    });
    columns.push({ s, pts, base, H });
    foot.push({ s, p: pts[1].p, H });
    brow.push({ s, p: pts[11].p, back: pts[13].p, H });
  }
  const rows = columns[0].pts.length - 1;
  // split so that each piece can be culled
  for (let c0 = 0; c0 < cols; c0 += 40) {
    const n = Math.min(40, cols - c0);
    kit.build.grid(material, n, rows, (i, j) => columns[c0 + i].pts[j].p, {
      uv: (i, j) => [columns[c0 + i].s, columns[c0 + i].pts[j].v],
      color: (i, j) => {
        const col = columns[c0 + i], p = col.pts[j].p;
        const ao = 0.6 + 0.4 * clamp((p.y - col.base) / 3, 0, 1);
        const base = color ? color(p.y, col.s, j) : [1, 1, 1];
        const mottle = 0.9 + 0.2 * noise2(p.x / 5 + p.y / 3, p.z / 5, 17);
        return [base[0] * ao * mottle, base[1] * ao * mottle, base[2] * ao * mottle];
      },
      flip: side > 0,
    });
  }
  return { side, foot, brow };
}
