// What one kart throws up: by surface, by sliding, by what it hits.
import { SURFACES, EDGE_OFFSET } from '../core/track.js';
import { clamp, smooth } from '../core/math.js';

// albedo of loose material, linear RGB, when the world has no opinion
const TINTS = { dirt: [0.3, 0.2, 0.12], sand: [0.5, 0.33, 0.18], gravel: [0.32, 0.27, 0.2], ash: [0.1, 0.09, 0.09], basalt: [0.08, 0.07, 0.07], snow: [0.75, 0.78, 0.82] };
const DEFAULT_TINT = [0.28, 0.23, 0.17];
// tiles of the atlas
export const TILE = { puff: 0, clods: 4, grit: 5, mist: 6, dot: 7, straw: 8, chip: 9, weed: 10, glow: 11, birdUp: 12, birdDown: 13, moth: 14, sand: 15 };

const WHEEL_X = [0.55, -0.55, 0.55, -0.55], WHEEL_Z = [0.75, 0.75, -0.75, -0.75];
const FAR = 110; // beyond this a kart's particles are not worth their fill rate

export function createKartFx({ world, soft, hot, skids }) {
  const karts = new Map();
  const frame = {};
  const eye = { x: 0, y: 0, z: 0 };
  const F = [0, 0, 0], R = [0, 0, 0], U = [0, 1, 0]; // kart axes in the world
  const C = [0, 0, 0]; // scratch point
  const tint = { r: 0, g: 0, b: 0 };
  const skidColor = { r: 0, g: 0, b: 0 };
  const rand = (a, b) => a + Math.random() * (b - a);

  function axes(s) {
    const { qx: x, qy: y, qz: z, qw: w } = s;
    F[0] = 2 * (x * z + w * y); F[1] = 2 * (y * z - w * x); F[2] = 1 - 2 * (x * x + y * y);
    U[0] = 2 * (x * y - w * z); U[1] = 1 - 2 * (x * x + z * z); U[2] = 2 * (y * z + w * x);
    R[0] = -(1 - 2 * (y * y + z * z)); R[1] = -2 * (x * y + w * z); R[2] = -2 * (x * z - w * y);
  }
  // point given as right, up, forward of the centre of mass
  function local(s, r, u, f) {
    C[0] = s.x + R[0] * r + U[0] * u + F[0] * f;
    C[1] = s.y + R[1] * r + U[1] * u + F[1] * f;
    C[2] = s.z + R[2] * r + U[2] * u + F[2] * f;
  }

  const tints = new Map(); // world.surfaceTint makes a new Color each time
  function albedo(surface) {
    let c = tints.get(surface);
    if (c === undefined) tints.set(surface, (c = world.surfaceTint?.(surface) ?? null));
    const t = TINTS[surface] ?? DEFAULT_TINT;
    tint.r = c ? c.r : t[0]; tint.g = c ? c.g : t[1]; tint.b = c ? c.b : t[2];
    const top = Math.max(tint.r, tint.g, tint.b);
    if (top > 0.6 && surface !== 'snow') { const k = 0.6 / top; tint.r *= k; tint.g *= k; tint.b *= k; }
    return tint;
  }

  // a particle at C, moving with a share of the kart's velocity
  function start(pool, s, share, spread) {
    const p = pool.reset();
    p.x = C[0]; p.y = C[1]; p.z = C[2];
    p.vx = s.vx * share + rand(-spread, spread); p.vy = s.vy * share + rand(-spread, spread) * 0.5; p.vz = s.vz * share + rand(-spread, spread);
    p.nx = U[0]; p.ny = U[1]; p.nz = U[2];
    p.nd = U[0] * (s.x - U[0] * 0.36) + U[1] * (s.y - U[1] * 0.36) + U[2] * (s.z - U[2] * 0.36);
    return p;
  }
  const paint = (p, c, k = 1) => { p.r = c.r * k; p.g = c.g * k; p.b = c.b * k; };

  function puff(s, color, size, grow, life, alpha, share = 0.25) {
    const p = start(soft, s, share, 0.7);
    p.vy += rand(0.2, 0.9);
    p.size = size * rand(0.8, 1.2); p.grow = grow * rand(0.7, 1.3); p.life = life * rand(0.7, 1.3); p.alpha = alpha;
    p.tile = TILE.puff + (Math.random() * 4 | 0); p.rot = rand(0, 6.28); p.spin = rand(-0.6, 0.6);
    p.drag = 1.7; p.gravity = -0.15; p.soft = 0.35; p.fadeIn = 0.08;
    paint(p, color, shade * (color === WATER || color === SMOKE ? rand(0.85, 1.1) : rand(1.15, 1.55))); // airborne dust scatters more than the packed ground
    soft.add();
  }

  // hard little pieces that fall and bounce: gravel, straw, wood, sand grains
  function bits(s, tile, color, n, size, speed, share = 0.5, up = 2.5) {
    for (let i = 0; i < n; i++) {
      const p = start(soft, s, share, speed);
      p.vy += rand(0.3, up);
      p.size = p.grow = size * rand(0.6, 1.4); p.life = rand(0.6, 1.5); p.tile = tile; p.rot = rand(0, 6.28); p.spin = rand(-12, 12);
      p.drag = 0.4; p.gravity = 9.81; p.bounce = 0.3; p.fadeIn = 0.01;
      paint(p, color, rand(0.8, 1.3));
      soft.add();
    }
  }

  function sparks(s, n, awayR, share = 0.65) {
    for (let i = 0; i < n; i++) {
      const p = start(hot, s, share, 2);
      const out = rand(0.5, 3.5) * awayR;
      p.vx += R[0] * out; p.vz += R[2] * out; p.vy += rand(0.4, 3.2);
      p.size = p.grow = rand(0.012, 0.028); p.life = rand(0.12, 0.55); p.tile = TILE.dot; p.stretch = 0.018;
      p.drag = 0.9; p.gravity = 9.81; p.bounce = 0.45; p.fadeIn = 0.001;
      const heat = rand(0.5, 1);
      p.r = 9 * heat; p.g = 4.2 * heat * heat; p.b = 1.2 * heat * heat * heat;
      hot.add();
    }
  }

  const STRAW = { r: 0.62, g: 0.45, b: 0.16 }, WOOD = { r: 0.34, g: 0.2, b: 0.09 }, STONE = { r: 0.28, g: 0.25, b: 0.22 },
    SAND = { r: 0.46, g: 0.32, b: 0.18 }, SMOKE = { r: 0.5, g: 0.5, b: 0.52 }, WATER = { r: 0.42, g: 0.46, b: 0.54 };

  // debris of whatever stands at the edge the kart touched; strength 0..1
  function edgeDebris(s, side, strength, heavy) {
    track?.frame(s.s, frame);
    const edge = track ? (side > 0 ? frame.right : frame.left) : 'rail';
    const n = (k) => Math.round(k * strength + Math.random());
    if (edge === 'bales') {
      bits(s, TILE.straw, STRAW, n(heavy ? 40 : 3), 0.16, heavy ? 2.6 : 1.2);
      if (heavy || Math.random() < 0.15) puff(s, STRAW, 0.3, 1.2, 0.9, 0.18 + strength * 0.2);
    } else if (edge === 'fence') {
      bits(s, TILE.chip, WOOD, n(heavy ? 26 : 2), 0.1, heavy ? 3 : 1.4);
      if (heavy) puff(s, WOOD, 0.3, 1.1, 0.8, 0.25);
    } else if (edge === 'rail' || edge === 'wall') {
      sparks(s, n(heavy ? 44 : 5), -side);
      if (edge === 'wall' && heavy) { bits(s, TILE.clods, STONE, n(10), 0.09, 2); puff(s, STONE, 0.3, 1.4, 1, 0.25); }
    } else if (edge === 'rock' || edge === 'house') {
      bits(s, TILE.clods, STONE, n(heavy ? 20 : 2), 0.1, heavy ? 2.4 : 1);
      puff(s, STONE, 0.25, heavy ? 1.8 : 0.8, 1, 0.14 + strength * 0.2);
      if (heavy) sparks(s, n(10), -side);
    }
  }

  let track = null, shade = 1; // shade: how much of the sky the kart being drawn can see
  const ROOFED = /tunnel|gallery|tube|arcade/;
  function shelter(s) { shade = track && ROOFED.test(track.frame(s.s, frame).feature ?? '') ? 0.3 : 1; }

  function memory(id) {
    let m = karts.get(id);
    if (!m) karts.set(id, (m = { trails: [0, 1, 2, 3].map(() => skids.createTrail()), dust: 0, spray: 0, scrape: 0 }));
    return m;
  }

  return {
    setTrack(t) { track = t; },
    setEye(v) { eye.x = v.x; eye.y = v.y; eye.z = v.z; },
    kart(id, s, dt) {
      const m = memory(id);
      const near = Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z) < FAR;
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      axes(s);
      shelter(s);
      for (let i = 0; i < 4; i++) {
        const w = s.wheels[i], trail = m.trails[i];
        if (!w.contact) { trail.on = false; continue; }
        const surf = SURFACES[w.surface] ?? SURFACES.asphalt;
        const wet = surf.dust === 'spray', loose = surf.dust === 'dirt' || surf.dust === 'sand' || surf.dust === 'ash' || surf.dust === 'snow';
        const slip = Math.abs(w.slip), rear = i > 1;

        local(s, WHEEL_X[i], -0.36 + w.y, WHEEL_Z[i]);
        // marks on the road
        let mark, width = 0.12;
        if (loose) {
          const c = albedo(w.surface);
          const dark = surf.dust === 'snow' ? 0.8 : 0.5;
          skidColor.r = c.r * dark; skidColor.g = c.g * dark; skidColor.b = c.b * dark;
          mark = speed > 1 ? (surf.dust === 'ash' ? 0.14 : 0.32) + clamp(slip / 4, 0, 0.4) : 0;
          width = 0.14 + clamp(slip / 30, 0, 0.1);
        } else {
          skidColor.r = skidColor.g = skidColor.b = 0.008;
          mark = clamp((slip - 1.4) / 4, 0, 0.75);
          if (wet) mark = Math.max(mark, speed > 2 ? 0.16 : 0);
        }
        skids.mark(trail, C[0], C[1], C[2], s.s, width, mark, skidColor);
        if (!near) continue;

        // rear wheels do the throwing; fronts join in when they slide
        if (!rear && slip < 2.5) continue;
        if (loose) {
          m.dust += dt * (Math.max(0, speed - 2.5) * 2.2 + slip * 6) * (rear ? 1 : 0.35);
          while (m.dust >= 1) {
            m.dust -= 1;
            const c = albedo(w.surface);
            puff(s, c, 0.38, 1.5 + speed * 0.06, 1.7, (surf.dust === 'ash' ? 0.3 : 0.55) + clamp(slip * 0.05, 0, 0.25), 0.3);
            if (Math.random() < 0.5) bits(s, surf.dust === 'sand' ? TILE.sand : TILE.clods, c, 1, surf.dust === 'sand' ? 0.34 : 0.18, 0.9, 0.55, 1.2 + speed * 0.07);
          }
        } else if (wet) {
          m.spray += dt * Math.max(0, speed - 2) * 6;
          while (m.spray >= 1) {
            m.spray -= 1;
            // the tyre carries water over its top and throws it off behind: a rooster tail
            local(s, WHEEL_X[i] + rand(-0.06, 0.06), -0.05 + w.y, WHEEL_Z[i] - rand(0.2, 0.35));
            const p = start(soft, s, rand(0.55, 0.8), 0.35);
            p.vy += rand(0.5, 1.5) + speed * rand(0.1, 0.17);
            p.size = rand(0.18, 0.3); p.grow = rand(0.55, 1.0); p.life = rand(0.3, 0.6); p.alpha = 0.75; p.tile = Math.random() < 0.4 ? TILE.grit : TILE.mist;
            p.gravity = 8; p.drag = 0.6; p.stretch = 0.012; p.soft = 0.08; p.fadeIn = 0.03;
            paint(p, WATER, 3); // droplets catch every lamp
            soft.add();
            if (Math.random() < 0.18) puff(s, WATER, 0.22, 0.9 + speed * 0.03, 0.6, 0.11, 0.55);
          }
        } else if (slip > 2.4 && w.surface !== 'deck') { // painted boards give off no smoke
          m.dust += dt * (slip - 2) * 7;
          while (m.dust >= 1) { m.dust -= 1; puff(s, SMOKE, 0.18, 1.2, 1.1, clamp(0.05 + slip * 0.025, 0, 0.28), 0.3); }
        }
      }

      if (s.scrape > 0.04 && near) {
        const side = s.scrapeSide || 1;
        local(s, side * (0.68 + EDGE_OFFSET * 0.05), -0.12, rand(-0.6, 0.4));
        m.scrape += dt * (4 + speed * 1.6) * (0.4 + s.scrape);
        while (m.scrape >= 1) { m.scrape -= 1; edgeDebris(s, side, 0.3 + s.scrape * 0.5, false); }
      }
    },

    // forces are impact speeds in m/s
    event(id, s, e) {
      const m = memory(id);
      shelter(s);
      if (e.type === 'reset') { for (const t of m.trails) t.on = false; return; }
      if (e.type === 'bag' || e.type === 'drop') {
        axes(s);
        C[0] = e.x; C[1] = e.y + 0.1; C[2] = e.z;
        const big = e.type === 'bag';
        for (let i = 0; i < (big ? 12 : 3); i++) puff(s, SAND, 0.2, big ? 1.8 : 0.9, 1.2, big ? 0.45 : 0.25, big ? 0.3 : 0.1);
        bits(s, TILE.sand, SAND, big ? 16 : 3, 0.3, big ? 3 : 1, big ? 0.4 : 0.1, big ? 4 : 1.5);
        return;
      }
      if (Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z) > FAR) return;
      axes(s);
      if (e.type === 'hit') {
        const k = smooth(0.5, 9, e.force);
        local(s, e.side * 0.72, -0.05, 0.3);
        edgeDebris(s, e.side, 0.25 + 0.75 * k, true);
      } else if (e.type === 'bump') {
        const k = smooth(0.3, 5, e.force);
        local(s, 0, -0.05, 0);
        bits(s, TILE.chip, WOOD, Math.round(2 + 9 * k), 0.07, 2);
        if (k > 0.5) sparks(s, Math.round(k * 10), Math.random() - 0.5);
      } else if (e.type === 'land' || e.type === 'wreck') {
        const k = e.type === 'wreck' ? 1 : smooth(1.5, 7, e.force);
        const surface = s.wheels[2].surface;
        const surf = SURFACES[surface] ?? SURFACES.asphalt;
        for (let i = 0; i < 4; i++) {
          local(s, WHEEL_X[i], -0.34, WHEEL_Z[i]);
          if (surf.dust === 'spray') {
            for (let j = 0; j < 2 + k * 5; j++) puff(s, WATER, 0.15, 0.9 + k, 0.6, 0.25, 0.45);
          } else if (surf.dust !== 'none') {
            const c = albedo(surface);
            for (let j = 0; j < 1 + k * 4; j++) puff(s, c, 0.3, 1.2 + k * 1.6, 1.5, 0.25 + k * 0.25, 0.3);
            bits(s, TILE.clods, c, Math.round(k * 5), 0.14, 2);
          } else puff(s, SMOKE, 0.15, 0.7 + k, 0.6, 0.1 + k * 0.12, 0.3);
        }
        if (k > 0.45 && surf.dust === 'none') { local(s, 0, -0.3, -0.5); sparks(s, Math.round(k * 26), Math.random() - 0.5, 0.75); }
        if (e.type === 'wreck') { local(s, 0, 0, 0.4); bits(s, TILE.chip, WOOD, 30, 0.14, 4); }
      }
    },

    forget: (id) => karts.delete(id),
  };
}
