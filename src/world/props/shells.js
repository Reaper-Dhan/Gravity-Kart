// Things that roof the road: rock tunnel, snow gallery, lava tube. Each must hide the open cut in the terrain.
import { V } from './kit.js';
import { fbm2, noise2, clamp, smooth } from '../../core/math.js';

const STEP = 3;
const range = (from, to, step) => {
  const n = Math.max(1, Math.ceil((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

// Point at d metres sideways and y above the road surface, following road height but not bank.
function pos(kit, s, d, y) {
  const F = kit.track.frame(s, pos.F);
  const x = F.x + F.rx * d, z = F.z + F.rz * d;
  return V(x, F.y + F.ry * clamp(d, -F.half - 1, F.half + 1) + y, z);
}
pos.F = {};

// Cross-section of an arched bore: walls to 3 m then an ellipse. t 0..1 from left foot to right foot.
function bore(half, t, wall = 3.1, crown = 3.6) {
  const w = half + 1.15;
  if (t < 0.18) return [-w, -1 + (wall + 1) * (t / 0.18)];
  if (t > 0.82) return [w, -1 + (wall + 1) * ((1 - t) / 0.18)];
  const a = Math.PI * (1 - (t - 0.18) / 0.64);
  return [Math.cos(a) * w, wall + Math.sin(a) * crown];
}

// Height of the mountain over the bore at s, d (above road level).
function coverY(kit, s, d, half, spread, thick) {
  const p = pos(kit, s, d, 0), k = kit.track.frame(s).y;
  const t = Math.abs(d) / spread;
  const hump = thick * (1 - smooth(0.35, 1, t)) + fbm2(p.x / 11, p.z / 11, 61, 4) * 2.4 * (1 - t);
  return Math.max(k + hump, kit.ground(p.x, p.z) + 0.3 - smooth(0.85, 1, t) * 1.4) - k;
}

// The land bridged back over the road, joining the slopes on both sides.
function cover(kit, from, to, material, { left = 34, right = 34, thick = 9.5, color } = {}) {
  const S = range(from, to, 4);
  const across = (half, i, n) => -left + ((left + right) * i) / n;
  const N = 30;
  for (let c0 = 0; c0 < S.length - 1; c0 += 24) {
    const n = Math.min(24, S.length - 1 - c0);
    kit.build.grid(material, N, n, (i, j) => {
      const s = S[c0 + j], half = kit.track.frame(s).half, d = across(half, i, N);
      return pos(kit, s, d, coverY(kit, s, d, half, d < 0 ? left : right, thick));
    }, { uv: (i, j) => [across(0, i, N), S[c0 + j]], color, flip: false });
  }
  // places on the new ground where things may grow
  const spots = [];
  for (let s = from + 3; s < to - 3; s += 3.5) {
    const d = -left * 0.8 + kit.rand() * (left + right) * 0.8, half = kit.track.frame(s).half;
    spots.push(pos(kit, s, d, coverY(kit, s, d, half, d < 0 ? left : right, thick) - 0.5));
  }
  return spots;
}

// The face of the hill at a tunnel mouth: from the arch up to the cover.
function mouth(kit, s, material, facing, { left = 34, right = 34, thick = 9.5 }, color) {
  const half = kit.track.frame(s).half, w = half + 1.15, N = 44;
  const lower = (d) => {
    if (Math.abs(d) < w) return 3.1 + 3.6 * Math.sqrt(1 - (d / w) ** 2);
    const p = pos(kit, s, d, 0);
    return Math.min(0, kit.ground(p.x, p.z) - p.y) - 1.2;
  };
  const xs = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    xs.push(t < 0.22 ? -left + (left - w) * (t / 0.22) : t > 0.78 ? w + (right - w) * ((t - 0.78) / 0.22) : -w + 2 * w * ((t - 0.22) / 0.56));
  }
  // the side columns right next to the bore reach down to the road
  xs.splice(xs.findIndex((x) => x > -w + 1e-6), 0, -w + 0.01);
  xs.splice(xs.findIndex((x) => x >= w - 1e-6), 0, w - 0.01);
  kit.build.grid(material, xs.length - 1, 6, (i, j) => {
    const d = xs[i], lo = lower(d), hi = Math.max(lo, coverY(kit, s, d, half, d < 0 ? left : right, thick));
    const y = lo + ((hi - lo) * j) / 6;
    const p = pos(kit, s, d, y);
    if (j > 0 && j < 6) {
      const F = kit.track.frame(s), bulge = noise2(d / 2.3, y / 1.7, 5) * 0.55;
      p.x += F.tx * bulge * -facing; p.z += F.tz * bulge * -facing;
    }
    return p;
  }, { uv: (i, j) => [xs[i], lower(xs[i]) + j * 1.6], color, flip: facing < 0 });
}

// A voussoir ring of dressed stone round the mouth.
function portalRing(kit, s, material, facing) {
  const half = kit.track.frame(s).half, N = 22;
  const F = kit.track.frame(s), back = V(F.tx, 0, F.tz).multiplyScalar(-facing * 0.7);
  const ring = (i, grow) => {
    const [d, y] = bore(half, i / N);
    const k = 1 + grow / (half + 1.15);
    return pos(kit, s, d * k, y > 3.1 ? 3.1 + (y - 3.1) * (1 + grow / 3.6) : y);
  };
  for (let i = 0; i < N; i++) {
    const a = ring(i, 0).add(back), b = ring(i + 1, 0).add(back), c = ring(i + 1, 0.8).add(back), d = ring(i, 0.8).add(back);
    const shade = 0.8 + 0.35 * ((i * 7919) % 13) / 13;
    const col = [shade, shade, shade];
    if (facing > 0) kit.build.quad(material, a, b, c, d, col); else kit.build.quad(material, b, a, d, c, col);
    const c2 = c.clone().sub(back), d2 = d.clone().sub(back), a2 = a.clone().sub(back), b2 = b.clone().sub(back);
    kit.build.quad(material, d, c, c2, d2, col); kit.build.quad(material, a2, b2, b, a, col);
  }
}

export function tunnel(kit, from, to) {
  const lining = kit.mat('concrete'), rock = kit.mat('alpine_rock'), turf = kit.mat('forest_floor'), stone = kit.mat('stone_wall');
  const S = range(from, to, STEP), N = 24;
  for (let c0 = 0; c0 < S.length - 1; c0 += 20) {
    const n = Math.min(20, S.length - 1 - c0);
    kit.build.grid(lining, N, n, (i, j) => {
      const s = S[c0 + j], [d, y] = bore(kit.track.frame(s).half, i / N);
      return pos(kit, s, d, y);
    }, {
      flip: true,
      uv: (i, j) => [(i / N) * 17, S[c0 + j]],
      color: (i, j) => {
        const c = (i < 4 || i > N - 4 ? 0.42 : 0.62) + 0.18 * noise2(S[c0 + j] / 7, i / 3, 8);
        return [c, c * 0.97, c * 0.92];
      },
    });
  }
  const spec = { left: 36, right: 36, thick: 10 };
  const spots = cover(kit, from, to, turf, { ...spec, color: (i, j) => { const c = 0.75 + 0.25 * noise2(i / 3, j / 4, 2); return [c, c, c]; } });
  mouth(kit, from, rock, 1, spec); mouth(kit, to, rock, -1, spec);
  portalRing(kit, from, stone, 1); portalRing(kit, to, stone, -1);
  // lamps along the crown, both sides of a service duct
  const glow = kit.plain('sodium', { color: 0x221a10, emissive: 0xffb45c, emissiveIntensity: 3.2 });
  const housing = kit.plain('metal-dark', { color: 0x22252a, metalness: 0.7, roughness: 0.5 });
  for (let s = from + 6; s < to - 4; s += 9) {
    const half = kit.track.frame(s).half;
    for (const side of [-1, 1]) {
      const m = kit.matrix(pos(kit, s, side * half * 0.6, 3.1 + 3.6 * Math.sqrt(1 - (half * 0.6 / (half + 1.15)) ** 2) - 0.22), kit.yawAt(s));
      kit.build.box(housing, m, 0, 0.05, 0, 0.42, 0.14, 1.5, undefined, { skip: '', shadow: false });
      kit.build.box(glow, m, 0, -0.05, 0, 0.3, 0.07, 1.3, undefined, { skip: 't', shadow: false });
    }
  }
  for (let s = from + 14; s < to - 8; s += 26) kit.ctx.light({ position: pos(kit, s, 0, 5.4), color: 0xffa552, intensity: 60, distance: 24, decay: 2 });
  // reflectors on the walls
  const red = kit.plain('reflector', { color: 0x401208, emissive: 0xff5a20, emissiveIntensity: 1.4 });
  for (let s = from + 3; s < to; s += 6) for (const side of [-1, 1]) {
    const m = kit.matrix(pos(kit, s, side * (kit.track.frame(s).half + 1.1), 1.35), kit.yawAt(s));
    kit.build.box(red, m, 0, 0, 0, 0.04, 0.12, 0.22, undefined, { skip: '', shadow: false, cull: 160 });
  }
  return spots;
}

// Open-sided snow shed: mountain wall on the right (side +1), columns over the drop.
export function gallery(kit, from, to, open = -1) {
  const concrete = kit.mat('concrete'), turf = kit.mat('forest_floor'), rock = kit.mat('alpine_rock');
  const S = range(from, to, 4), back = -open;
  const roof = 5.3;
  const strip = (material, a, b, tint, flipNormal) => {
    for (let c0 = 0; c0 < S.length - 1; c0 += 20) {
      const n = Math.min(20, S.length - 1 - c0);
      kit.build.grid(material, 1, n, (i, j) => { const s = S[c0 + j], [d, y] = (i ? b : a)(kit.track.frame(s).half); return pos(kit, s, d, y); },
        { uv: (i, j) => { const [d, y] = (i ? b : a)(6); return [d + y, S[c0 + j]]; }, color: () => tint, flip: flipNormal });
    }
  };
  const inner = (h) => [back * (h + 1.2), -1], innerTop = (h) => [back * (h + 1.2), roof];
  const edge = (h) => [open * (h + 1.7), roof], edgeTop = (h) => [open * (h + 1.7), roof + 0.75];
  const dirLeft = open < 0;
  strip(concrete, inner, innerTop, [0.62, 0.6, 0.57], !dirLeft);            // back wall
  strip(concrete, innerTop, edge, [0.55, 0.54, 0.52], !dirLeft);             // ceiling
  strip(concrete, edge, edgeTop, [0.92, 0.9, 0.86], !dirLeft);               // eave
  // the hill lies on the roof and runs up to meet the slope
  const spread = 36;
  for (let c0 = 0; c0 < S.length - 1; c0 += 20) {
    const n = Math.min(20, S.length - 1 - c0), N = 16;
    kit.build.grid(turf, N, n, (i, j) => {
      const s = S[c0 + j], h = kit.track.frame(s).half, d = open * (h + 1.6) + back * ((spread + h) * i) / N;
      const p = pos(kit, s, d, 0), ground = kit.ground(p.x, p.z) - kit.track.frame(s).y + 0.3;
      const t = i / N;
      return pos(kit, s, d, Math.max(roof + 0.75 + 3.5 * smooth(0, 0.35, t) * (1 - smooth(0.7, 1, t)), ground) + fbm2(p.x / 9, p.z / 9, 3, 3) * t);
    }, { uv: (i, j) => [i * 2.4, S[c0 + j]], flip: !dirLeft });
  }
  // end walls closing the space above the roof and behind the back wall
  for (const [s, facing] of [[from, 1], [to, -1]]) {
    const h = kit.track.frame(s).half, N = 24;
    kit.build.grid(rock, N, 4, (i, j) => {
      const d = back * (h + 1.2 + ((spread - 1.2) * i) / N), p = pos(kit, s, d, 0), t = (i + 0.4) / N;
      const ground = kit.ground(p.x, p.z) - kit.track.frame(s).y;
      const lo = Math.min(ground, 0) - 1.2, hi = Math.max(roof + 0.75 + 3.5 * smooth(0, 0.35, t) * (1 - smooth(0.7, 1, t)), ground + 0.3);
      return pos(kit, s, d, lo + ((hi - lo) * j) / 4);
    }, { uv: (i, j) => [i * 1.4, j * 2], flip: facing * back < 0 });
    const beam = (d0, d1, y0, y1) => {
      const a = pos(kit, s, d0, y0), b = pos(kit, s, d1, y0), c = pos(kit, s, d1, y1), d = pos(kit, s, d0, y1);
      if (facing * back > 0) kit.build.quad(concrete, a, b, c, d, [0.95, 0.93, 0.9]); else kit.build.quad(concrete, b, a, d, c, [0.95, 0.93, 0.9]);
    };
    beam(open * (h + 1.7), back * (h + 1.2), roof, roof + 0.9);
  }
  // columns on their own footings down to the slope, with a haunch under the eave
  for (let s = from + 2; s < to - 1; s += 5.5) {
    const h = kit.track.frame(s).half, yaw = kit.yawAt(s);
    const top = pos(kit, s, open * (h + 1.45), roof), foot = pos(kit, s, open * (h + 1.45), 0);
    const down = Math.max(1.5, foot.y - kit.ground(foot.x, foot.z) + 1);
    const m = kit.matrix(foot, yaw);
    kit.build.box(concrete, m, 0, (roof - down) / 2, 0, 0.55, roof + down, 0.8, [0.9, 0.88, 0.84], { skip: 'bt' });
    kit.build.box(concrete, m, 0, roof - 0.22, 0, 0.75, 0.45, 1.6, [0.85, 0.83, 0.8], { skip: 't' });
    kit.build.tube(concrete, top.clone().setY(top.y - 0.35), pos(kit, s, open * (h - 0.6), roof - 0.05), 0.18, 0.14, 4, [0.75, 0.74, 0.7]);
  }
  const glow = kit.plain('gallery-lamp', { color: 0x333029, emissive: 0xfff0cc, emissiveIntensity: 1.5 });
  for (let s = from + 8; s < to - 6; s += 16) {
    const h = kit.track.frame(s).half;
    kit.build.box(glow, kit.matrix(pos(kit, s, back * (h * 0.5), roof - 0.08), kit.yawAt(s)), 0, 0, 0, 0.25, 0.08, 1.4, undefined, { skip: 't', shadow: false });
  }
}

// Natural lava tube: ribbed rock ceiling, glowing fissures and skylights.
export function lavaTube(kit, from, to) {
  const rock = kit.mat('basalt', { scale: 4.5 }), skin = kit.mat('basalt');
  const S = range(from, to, 2), N = 30;
  const wall = (s, i, grow = 0) => {
    const half = kit.track.frame(s).half;
    const [d, y] = bore(half, i / N, 2.6, 4.6);
    const rib = Math.pow(Math.abs(Math.sin(s * 0.42 + noise2(s / 9, i / 5, 4) * 1.6)), 6) * 0.3;
    const n = Math.max(0, fbm2(s / 6, i / 3.2, 71, 4) + 0.45) * 2.1 + rib * 0.6 + grow;
    const out = Math.abs(d) / (half + 1.15);
    return pos(kit, s, d * (1 + (n + (y < 3 ? 0 : -rib)) / (half + 1.15) * out), y + Math.max(0, n * (y > 3 ? 0.55 : 0)) - (y > 5 ? rib : 0));
  };
  for (let c0 = 0; c0 < S.length - 1; c0 += 24) {
    const n = Math.min(24, S.length - 1 - c0);
    kit.build.grid(rock, N, n, (i, j) => wall(S[c0 + j], i), {
      flip: true,
      uv: (i, j) => [(i / N) * 20, S[c0 + j]],
      color: (i, j) => {
        const c = 1.15 + 0.25 * noise2(S[c0 + j] / 11, i / 6, 9);
        return [c, c * 0.84, c * 0.78];
      },
    });
  }
  const spec = { left: 34, right: 34, thick: 11 };
  cover(kit, from, to, skin, { ...spec, color: () => [0.55, 0.5, 0.5] });
  mouth(kit, from, skin, 1, spec, () => [0.7, 0.62, 0.6]); mouth(kit, to, skin, -1, spec, () => [0.7, 0.62, 0.6]);

  const fire = kit.plain('crack', { color: 0x1a0500, emissive: 0xff5a0e, emissiveIntensity: 3.5 });
  const sky = kit.plain('skylight', { color: 0x000000, emissive: 0xffa070, emissiveIntensity: 2.2 });
  const r = kit.rand;
  // fissures creeping down the walls
  for (let s = from + 5; s < to - 5; s += 3 + r() * 9) {
    const side = r() < 0.5 ? 0 : 1;
    let i = side ? N - 2 - Math.floor(r() * 3) : 2 + Math.floor(r() * 3), at = s;
    let prev = wall(at, i, -0.12);
    for (let k = 0; k < 7; k++) {
      at += (r() - 0.35) * 0.9;
      const ni = clamp(i + (side ? -1 : 1) * (r() * 0.9), 0, N);
      const next = wall(at, ni, -0.12);
      if (prev.distanceTo(next) < 3) kit.build.tube(fire, prev, next, 0.05 * (1 - k / 8), 0.045 * (1 - k / 8), 3, undefined, { shadow: false, cull: 200 });
      prev = next; i = ni;
    }
    if (r() < 0.35) kit.ctx.light({ position: pos(kit, s, (side ? 1 : -1) * (kit.track.frame(s).half - 0.5), 1.2), color: 0xff4a10, intensity: 40, distance: 18, decay: 2 });
  }
  for (let s = from + 45; s < to - 30; s += 70 + r() * 30) {
    const mid = N / 2 + (r() - 0.5) * 6, F = kit.track.frame(s);
    kit.build.grid(sky, 6, 6, (i, j) => {
      const u = i / 6 - 0.5, v = j / 6 - 0.5, k = 1 - 0.55 * Math.hypot(u, v);
      return wall(s + v * 7 * k, mid + u * 5 * k, -0.22);
    }, { shadow: false, flip: true });
    kit.ctx.light({ position: pos(kit, s, (mid / N - 0.5) * F.half, 6), color: 0xffb080, intensity: 110, distance: 30, decay: 2 });
  }
  // hanging drips of frozen lava
  for (let s = from + 3; s < to - 3; s += 1.7) {
    const i = 9 + r() * (N - 18), p = wall(s, i, -0.1);
    const F = kit.track.frame(s), floor = F.y;
    const len = Math.min(0.2 + r() * r() * 1.1, p.y - floor - 4.8);
    if (len > 0.15) kit.build.tube(rock, p, p.clone().setY(p.y - len), 0.14 + r() * 0.14, 0.02, 5, [0.6, 0.5, 0.48], { shadow: false, cull: 220 });
  }
}
