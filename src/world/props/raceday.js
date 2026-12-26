// What every course has: gates, signs, tyre stacks, banners, spectators and flags.
import { startAndFinish, chevrons, distanceBoards, tyreStacks, banners } from './race.js';
import { crowd, gather, flags, FLAG_COLORS } from './crowd.js';
import { V } from './kit.js';

// opts: name, accent, people: extra [{ from, to, side, count, out }]
export async function raceDay(kit, { name, accent, people = [] }) {
  const { track } = kit;
  startAndFinish(kit, { name, accent });
  chevrons(kit);
  distanceBoards(kit);
  tyreStacks(kit);

  const spots = [];
  for (let s = 10; s < 90; s += 14) spots.push({ s, side: -1 }, { s: s + 7, side: 1 });
  for (let s = track.finishS - 90; s < track.finishS + 60; s += 9) spots.push({ s, side: -1 }, { s, side: 1 });
  for (const q of track.sections) if (q.tag === 'landing' || q.tag === 'hairpin') for (let s = q.s0 + 4; s < q.s1 - 4; s += 16) spots.push({ s, side: (q.turn ?? 0) > 0 ? 1 : -1 });
  const allowed = (s, side) => !['house', 'rock', 'open'].includes(side < 0 ? track.frame(s).left : track.frame(s).right);
  banners(kit, spots.filter((b) => allowed(b.s, b.side)));

  const list = [];
  const groups = [
    { from: 2, to: 60, side: -1, count: 46 }, { from: 2, to: 60, side: 1, count: 30 },
    { from: track.finishS - 60, to: track.finishS + 70, side: -1, count: 130 }, { from: track.finishS - 60, to: track.finishS + 70, side: 1, count: 110 },
    ...track.sections.filter((q) => q.tag === 'hairpin' || q.tag === 'landing').map((q) => ({ from: q.s0, to: q.s0 + Math.min(q.len, 60), side: (q.turn ?? 0) > 0 ? -1 : 1, count: 20 })),
    ...people,
  ];
  for (const g of groups) {
    const edge = g.side < 0 ? track.frame((g.from + g.to) / 2).left : track.frame((g.from + g.to) / 2).right;
    if (edge === 'rock' && !g.force) continue;
    if (edge === 'house') continue;
    gather(kit, list, g.from, g.to, g.side, { out: 1.9, deep: 3, ...g });
  }
  await crowd(kit, list);

  const poles = [];
  for (const [from, to, step] of [[0, 70, 12], [track.finishS - 80, track.finishS + 60, 9]]) {
    for (let s = from; s < to; s += step) for (const side of [-1, 1]) {
      const edge = side < 0 ? track.frame(s).left : track.frame(s).right;
      if (edge === 'house' || edge === 'rock') continue;
      const p = kit.beside(s, side, 4.2);
      if (kit.clearance(p.x, p.z).dist < 2) continue;
      poles.push({ ...V(p.x, kit.ground(p.x, p.z), p.z), x: p.x, y: kit.ground(p.x, p.z) - 0.2, z: p.z, yaw: kit.yawAt(s) - Math.PI / 2, color: FLAG_COLORS[poles.length % FLAG_COLORS.length] });
    }
  }
  flags(kit, poles);
}
