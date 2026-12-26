// node tools/bag-report.mjs  Whole races with the sandbag rules of the real game: what do bags and knocks cost?
import { getTrack, TRACK_IDS } from '../src/tracks/index.js';
import { createKart, stepKart, createBot, bagTouch, hitHazard } from '../src/sim/index.js';
import { Thrown, addBag, BAG_BACK_MS, MAX_BAGS } from '../src/race/bags.js';
for (const id of process.argv[2] ? [process.argv[2]] : TRACK_IDS) for (const seed of [1, 2, 3]) {
  const track = getTrack(id), thrown = new Thrown(track), taken = new Map(), log = [];
  const karts = Array.from({ length: 8 }, (_, i) => ({ state: createKart(track, i), bot: createBot(track, { skill: 0.48 + ((i * 37 + seed * 11) % 24) / 100, seed: seed * 100 + i }), done: null }));
  for (const k of karts) k.others = karts.filter((o) => o !== k).map((o) => o.state);
  let n = 0, bagId = 0;
  for (; n < 120 * 260 && karts.some((k) => k.done === null); n++) {
    const t = n / 120;
    karts.forEach((k, i) => {
      const before = k.state.speed;
      for (const e of stepKart(k.state, k.bot.input(k.state, k.others, t), track, 1 / 120, { others: k.others, locked: false, pushGrade: 0.8 })) {
        if (e.type === 'drop') thrown.add({ id: bagId++, by: i, ...e, s: k.state.s });
        if (e.type === 'reset' || e.type === 'wreck' || (e.type === 'hit' && e.force > 5)) log.push(`${e.type}${e.force ? e.force.toFixed(0) : ''}@${Math.round(k.state.s)}(${Math.round(before * 3.6)}km/h,${k.state.bags}b)`);
      }
      for (const b of track.bags) if (Math.abs(b.s - k.state.s) < 3 && k.state.bags < MAX_BAGS && !(taken.get(b.id) > t * 1000) && bagTouch(k.state, b)) { addBag(k.state); taken.set(b.id, t * 1000 + BAG_BACK_MS); break; }
      const b = thrown.under(i, k.state);
      if (b) { const v = k.state.speed; hitHazard(k.state); thrown.remove(b.id); log.push(`BAG@${Math.round(k.state.s)}(${Math.round(v * 3.6)}->${Math.round(k.state.speed * 3.6)})`); }
      if (k.done === null && k.state.s >= track.finishS) k.done = t;
    });
    thrown.step(1 / 120);
  }
  console.log(id, seed, karts.map((k) => k.done?.toFixed(0) ?? '-').join(' '), '|', log.join(' ') || 'clean');
}
