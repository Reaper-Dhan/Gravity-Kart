// Structures that hold the road up, or cross over it: stone bridge, timber trestle, steel causeway, jumps, rock arch.
import { V } from './kit.js';
import { fbm2, noise2, smooth } from '../../core/math.js';

const deck = (kit, s, d, drop = 0) => kit.at(s, d).setY(kit.at(s, d).y - drop);
// square timber or steel member between two points
const beam = (kit, mat, a, b, size, color, opts) => kit.build.tube(mat, a, b, size * 0.7, size * 0.7, 4, color, opts);

export function stoneBridge(kit, from, to) {
  const stone = kit.mat('stone_wall'), dressed = kit.mat('concrete');
  const n = Math.max(2, Math.round((to - from) / 24)), span = (to - from) / n, pierHalf = 1.6, N = 16;
  const groundUnder = (s) => kit.ground(kit.at(s).x, kit.at(s).z);
  for (let k = 0; k <= n; k++) {
    const s = from + k * span;
    if (k === 0 || k === n) continue;
    const half = kit.track.frame(s).half, top = kit.at(s).y - 0.5, foot = groundUnder(s) - 2;
    if (top - foot < 2) continue;
    // battered pier: wider at its foot, with a pointed cutwater on each side
    const P = (side, a, y) => { const flare = (top - y) * 0.035; return deck(kit, s + a * (pierHalf + flare), side * (half + 0.95 + flare)).setY(y); };
    const faces = [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]];
    for (const [[s0, a0], [s1, a1]] of faces) kit.build.quad(stone, P(s0, a0, foot), P(s1, a1, foot), P(s1, a1, top), P(s0, a0, top), [0.92, 0.9, 0.86]);
    for (const side of [-1, 1]) {
      const cap = top - 3, nose = (y) => deck(kit, s, side * (half + 2.4)).setY(y);
      kit.build.quad(stone, side > 0 ? P(side, 1, foot) : P(side, -1, foot), nose(foot), nose(cap), side > 0 ? P(side, 1, cap) : P(side, -1, cap));
      kit.build.quad(stone, nose(foot), side > 0 ? P(side, -1, foot) : P(side, 1, foot), side > 0 ? P(side, -1, cap) : P(side, 1, cap), nose(cap));
      kit.build.quad(dressed, side > 0 ? P(side, 1, cap) : P(side, -1, cap), nose(cap), nose(cap), side > 0 ? P(side, -1, cap) : P(side, 1, cap));
    }
  }
  // arches between the piers
  for (let k = 0; k < n; k++) {
    const a = from + k * span + (k ? pierHalf : 0), b = from + (k + 1) * span - (k < n - 1 ? pierHalf : 0);
    const room = kit.at((a + b) / 2).y - groundUnder((a + b) / 2) - 2;
    const rise = Math.max(0.5, Math.min((b - a) * 0.45, room));
    const under = (i) => { const s = a + ((b - a) * i) / N, x = (i / N) * 2 - 1; return [s, kit.at(s).y - 1.1 - rise * (1 - Math.sqrt(Math.max(0, 1 - x * x)))]; };
    for (const side of [-1, 1]) {
      const P = (s, y, out = 0.95) => deck(kit, s, side * (kit.track.frame(s).half + out)).setY(y);
      const wall = (lo, hi, out, mat, color) => kit.build.grid(mat, N, 1, (i, j) => { const [s] = under(i); return P(s, j ? hi(i) : lo(i), out); },
        { uv: (i, j) => [under(i)[0], j ? hi(i) : lo(i)], flip: side < 0, color: () => color });
      wall((i) => under(i)[1] + 0.55, (i) => kit.at(under(i)[0]).y + 0.02, 0.95, stone, [1, 0.97, 0.93]);
      wall((i) => under(i)[1], (i) => under(i)[1] + 0.55, 1.08, dressed, [1.05, 1.02, 0.96]);
      wall((i) => kit.at(under(i)[0]).y - 0.45, (i) => kit.at(under(i)[0]).y - 0.05, 1.14, dressed, [0.95, 0.93, 0.9]);
    }
    kit.build.grid(stone, 4, N, (i, j) => { const [s, y] = under(j), h = kit.track.frame(s).half + 1.08; return deck(kit, s, -h + (h * i) / 2).setY(y); },
      { uv: (i, j) => [i * 2.5, under(j)[0]], color: () => [0.62, 0.6, 0.57], flip: true });
  }
}

// One trestle bent: splayed posts, sills and cross braces down to the ground.
function bent(kit, mat, s, { legs = 4, splay = 0.11, size = 0.3, bay = 4.5, color }) {
  const half = kit.track.frame(s).half, top = kit.at(s).y - 0.5;
  const xs = Array.from({ length: legs }, (_, i) => (i / (legs - 1)) * 2 - 1);
  const feet = xs.map((x) => {
    let p = deck(kit, s, x * (half + 0.35)), y = top;
    for (let k = 0; k < 2; k++) { y = kit.ground(p.x, p.z) - 0.8; p = deck(kit, s, x * (half + 0.35 + (top - y) * splay)); }
    return p.setY(y);
  });
  const low = Math.min(...feet.map((p) => p.y)), H = top - low;
  if (H < 0.9) return;
  const along = (i, y) => feet[i].clone().lerp(deck(kit, s, xs[i] * (half + 0.35)).setY(top), Math.min(1, Math.max(0, (y - feet[i].y) / (top - feet[i].y))));
  for (let i = 0; i < legs; i++) beam(kit, mat, feet[i], along(i, top), size, color);
  beam(kit, mat, deck(kit, s, -half - 0.8, 0.45), deck(kit, s, half + 0.8, 0.45), size * 1.1, color);
  const bays = Math.max(1, Math.round(H / bay));
  for (let b = 0; b < bays; b++) {
    const y0 = low + (H * b) / bays, y1 = low + (H * (b + 1)) / bays;
    if (b) beam(kit, mat, along(0, y0), along(legs - 1, y0), size * 0.7, color);
    beam(kit, mat, along(0, y0), along(legs - 1, y1), size * 0.5, color);
    beam(kit, mat, along(legs - 1, y0), along(0, y1), size * 0.5, color);
  }
  return { along, low, top };
}

export function trestle(kit, from, to, { color = [0.85, 0.74, 0.62] } = {}) {
  const wood = kit.mat('wood_planks');
  let prev = null;
  for (let s = from; s <= to + 0.1; s += (to - from) / Math.round((to - from) / 5.5)) {
    const b = bent(kit, wood, s, { color });
    if (b && prev) {
      const levels = Math.floor((b.top - Math.max(b.low, prev.low)) / 7);
      for (const i of [0, 3]) {
        for (let l = 1; l <= levels; l++) beam(kit, wood, prev.along(i, prev.top - l * 7), b.along(i, b.top - l * 7), 0.2, color);
        beam(kit, wood, prev.along(i, prev.top - 0.2), b.along(i, Math.max(b.low, b.top - 5)), 0.15, color);
      }
    }
    prev = b;
  }
  for (let s = from; s < to; s += 6) {
    const e = Math.min(to, s + 6), h = kit.track.frame(s).half;
    for (const x of [-1, -0.33, 0.33, 1]) beam(kit, wood, deck(kit, s, x * h, 0.24), deck(kit, e, x * kit.track.frame(e).half, 0.24), 0.26, color);
    // plank ends showing along both edges
    for (let t = s; t < e; t += 0.75) for (const side of [-1, 1]) {
      kit.build.box(wood, kit.matrix(deck(kit, t, side * (h + 0.72), 0.1), kit.yawAt(t)), 0, 0, 0, 0.45, 0.14, 0.5, color, { skip: '', cull: 200 });
    }
  }
}

export function causeway(kit, from, to) {
  const rust = kit.mat('rusty_metal'), plate = kit.mat('metal_plate');
  const tone = [0.75, 0.68, 0.64], dark = [0.45, 0.4, 0.38];
  for (const side of [-1, 1]) {
    for (let s = from; s < to; s += 5) {
      const e = Math.min(to, s + 5);
      const P = (at, drop) => deck(kit, at, side * (kit.track.frame(at).half + 0.95), drop);
      const face = (y0, y1, mat, color) => (side > 0 ? kit.build.quad(mat, P(s, y1), P(e, y1), P(e, y0), P(s, y0), color) : kit.build.quad(mat, P(e, y1), P(s, y1), P(s, y0), P(e, y0), color));
      face(-0.02, 0.22, rust, tone); face(0.22, 1.25, plate, dark); face(1.25, 1.45, rust, tone);
      beam(kit, rust, P(s, 0.1), P(s, 1.4), 0.14, tone);
      beam(kit, rust, P(s, 1.35), P(e, 2.9), 0.16, dark); beam(kit, rust, P(s, 2.9), P(e, 1.35), 0.16, dark);
      beam(kit, rust, P(s, 2.9), P(e, 2.9), 0.3, tone);
      beam(kit, rust, P(s, 1.35), P(s, 2.9), 0.18, dark);
    }
  }
  for (let s = from; s < to; s += 8) {
    const e = Math.min(to, s + 8);
    kit.build.quad(plate, deck(kit, s, -kit.track.frame(s).half - 0.95, 0.5), deck(kit, s, kit.track.frame(s).half + 0.95, 0.5), deck(kit, e, kit.track.frame(e).half + 0.95, 0.5), deck(kit, e, -kit.track.frame(e).half - 0.95, 0.5), dark);
  }
  for (let s = from + 8; s < to - 4; s += 18) bent(kit, rust, s, { legs: 2, splay: 0.06, size: 0.9, bay: 7, color: tone });
}

// Scaffold under a jump ramp and the faces of both sides of the gap.
export function jumpRamp(kit, ramp, { material = 'wood_planks', color = [0.85, 0.74, 0.62] } = {}) {
  const gap = kit.track.sections[ramp.index + 1], mat = kit.mat(material);
  const lip = ramp.s1 - 0.2, land = gap.s1 + 0.4;
  for (let s = lip; s > ramp.s0; s -= 3) bent(kit, mat, s, { color, splay: 0.07 });
  for (let s = land; s < land + 12; s += 3.5) bent(kit, mat, s, { color, splay: 0.07 });
  const stripes = kit.plain('hazard', {
    map: kit.canvasTexture(512, 64, (g, w, h) => {
      g.fillStyle = '#d9a514'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#16140f';
      for (let x = -h; x < w; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 32 + h, 0); g.lineTo(x + h, 0); g.fill(); }
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(60,40,20,${Math.random() * 0.35})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 2); }
    }), roughness: 0.7,
  });
  for (const [s, facing] of [[lip + 0.25, -1], [land - 0.45, 1]]) {
    const h = kit.track.frame(s).half + 0.7;
    const l = deck(kit, s, -h, 0.02), r = deck(kit, s, h, 0.02), lb = deck(kit, s, -h, 0.75), rb = deck(kit, s, h, 0.75);
    const opts = { uv: [0, 0, 1, 0, 1, 1, 0, 1] };
    if (facing > 0) kit.build.quad(stripes, lb, rb, r, l, undefined, opts); else kit.build.quad(stripes, rb, lb, l, r, undefined, opts);
  }
  // boarded sides of the ramp
  for (const side of [-1, 1]) for (let s = ramp.s0; s < ramp.s1 - 0.5; s += 2) {
    const e = Math.min(ramp.s1, s + 2), P = (at, drop) => deck(kit, at, side * (kit.track.frame(at).half + 0.72), drop);
    const a = P(s, 1.3), b = P(e, 1.3), c = P(e, 0.02), d = P(s, 0.02);
    if (side > 0) kit.build.quad(mat, d, c, b, a, color); else kit.build.quad(mat, a, b, c, d, color);
  }
}

// A huge natural arch thrown across the road.
export function rockArch(kit, s, material, color) {
  const F = kit.track.frame(s), half = F.half, W = half + 9, roadY = F.y;
  const fwd = V(F.tx, 0, F.tz).normalize(), right = V(F.rx, 0, F.rz).normalize(), centre = V(F.x, F.y, F.z);
  const N = 44, M = 22;
  const spine = (i) => {
    const a = (i / N) * Math.PI, d = -Math.cos(a) * W;
    const p = centre.clone().addScaledVector(right, d);
    const foot = i === 0 || i === N ? 7 : 0;
    p.y = roadY + Math.pow(Math.sin(a), 0.7) * 13.5 - foot;
    if (i < 3 || i > N - 3) p.y = Math.min(p.y, kit.ground(p.x, p.z) - (i === 0 || i === N ? 4 : 0));
    return p;
  };
  kit.build.grid(material, M, N, (j, i) => {
    const a = (i / N) * Math.PI, ang = (j / M) * Math.PI * 2;
    const p = spine(i);
    const thick = 1 + 1.3 * Math.pow(Math.abs(Math.cos(a)), 3); // stout at the feet
    const radial = V(-Math.cos(a) * right.x, Math.sin(a), -Math.cos(a) * right.z);
    const bump = 1 + fbm2(i / 3.1 + Math.cos(ang) * 2, Math.sin(ang) * 3, 29, 4) * 0.55 + (noise2(Math.floor((p.y + Math.sin(ang) * 3) / 1.3) * 5.1, j / 7, 4)) * 0.16;
    const r = 2.9 * thick * bump, along = 4.2 * thick * bump * (0.8 + 0.3 * smooth(-1, 1, noise2(i / 5, 1, 2)));
    let out = Math.sin(ang) * r;
    // never hang low over the road
    if (Math.abs(p.clone().sub(centre).dot(right)) < half + 2) out = Math.max(out, -(p.y - roadY - 6.6));
    return p.addScaledVector(radial, out).addScaledVector(fwd, Math.cos(ang) * along);
  }, { uv: (j, i) => [(j / M) * 24, (i / N) * 50], color: (j, i) => color(spine(i).y + Math.sin((j / M) * Math.PI * 2) * 3) });
}
