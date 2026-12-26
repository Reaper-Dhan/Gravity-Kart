// Sky Deck: the deck on its stilts, and the wood it winds through.
import { createKit } from '../props/kit.js';
import { startAndFinish, distanceBoards } from '../props/race.js';
import { stilts, railings, tyreRows, bendBoards, pennants, platform, station, parasols } from '../props/skyway.js';
import { broadleaves, bushes } from '../props/flora.js';
import { place } from '../props/models.js';
import { crowd } from '../props/crowd.js';
import { fbm2 } from '../../core/math.js';

const TALL = 10, WIDE = 3.5, LOW = 2.2; // a tree at scale 1: height, half its width, where the crown begins

// The largest tree up to k that touches no level of the deck nor what stands on it; 0 if none fits
function fitted(kit, x, z, y, k, stretch) {
  const near = kit.legs(x, z, WIDE * k + 5);
  for (; k > 0.28; k *= 0.82) {
    const clear = near.every((l) => {
      const out = l.out - 1.15;
      if (y + TALL * k * stretch < l.y - 0.9) return true; // stays below it
      if (out < 0.35) return false; // the trunk would come through
      return out > WIDE * k * 0.92 + 0.15 || y + LOW * k * stretch > l.y + 4;
    });
    if (clear) return k;
  }
  return 0;
}

export default async function skydeck(ctx) {
  const kit = createKit(ctx);
  const { track, rand } = kit, { bounds } = track;
  stilts(kit);
  railings(kit);
  tyreRows(kit);
  bendBoards(kit);
  pennants(kit);
  station(kit, 1, 33);
  startAndFinish(kit, { name: track.def.name, accent: '#f0a008' });
  distanceBoards(kit);
  parasols(kit, track.sections.filter((q) => Math.abs(q.turn) > 80).map((q, i) => [q.s0 - 9, i % 2 ? 1 : -1]));
  const people = [platform(kit, 3, 37, 1), platform(kit, track.finishS - 14, track.finishS + 40, -1), platform(kit, track.finishS + 4, track.finishS + 40, 1)].flat();
  ctx.progress?.(0.3);

  const wood = [], M = 150, GRID = 4.6;
  for (let x = bounds.minX - M; x < bounds.maxX + M; x += GRID) for (let z = bounds.minZ - M; z < bounds.maxZ + M; z += GRID) {
    const px = x + rand() * GRID, pz = z + rand() * GRID;
    const away = kit.clearance(px, pz, 100).dist;
    if (away > 60 && rand() < 0.35) continue; // the texture of the wood fills in between
    const y = kit.ground(px, pz), stretch = 0.85 + rand() * 0.4;
    const k = fitted(kit, px, pz, y, 0.7 + rand() * 0.65, stretch);
    if (!k) continue;
    const autumn = fbm2(px / 70, pz / 70, 41, 3) + (rand() - 0.5) * 0.7, t = 0.85 + rand() * 0.3;
    const color = autumn > 0.52 ? [1.9 * t, 0.85 * t, 0.5 * t] : autumn > 0.22 ? [1.55 * t, 1.15 * t, 0.6 * t] : autumn > 0 ? [1.2 * t, 1.08 * t, 0.75 * t] : [0.9 * t, t, 0.85 * t];
    wood.push({ x: px, y: y - 0.5 * k, z: pz, yaw: rand() * 6.3, scale: k, scaleY: k * stretch, color });
  }
  await broadleaves(kit, wood);
  ctx.progress?.(0.7);

  const low = [];
  for (let s = 0; s < track.length; s += 0.8) for (const side of [-1, 1]) {
    const p = kit.beside(s, side, 1.3 + rand() * rand() * 24), y = kit.ground(p.x, p.z), k = 0.6 + rand() * 0.8;
    if (kit.legs(p.x, p.z, 6).some((l) => l.out < 1 + k && y + 2 * k > l.y - 0.6)) continue;
    const t = 0.8 + rand() * 0.35;
    low.push({ x: p.x, y: y - 0.1, z: p.z, yaw: rand() * 6.3, scale: k, color: rand() < 0.15 ? [1.4 * t, t, 0.6 * t] : [0.9 * t, t, 0.8 * t] });
  }
  await bushes(kit, low);
  await place(kit, 'boulder', low.filter((_, i) => i % 40 === 7).map((b) => ({ ...b, color: undefined, scale: 0.6 + rand() * 1.3 })), { near: 35, far: 160 });
  await crowd(kit, people);
  kit.flush();
  return kit;
}
