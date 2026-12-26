// Runs a race headless. Shared by the report and the tests.
import { createKart, stepKart, createBot } from '../src/sim/index.js';

export const DT = 1 / 120;

export function race(track, skills, { bags = [], limit = 420, seed = 7 } = {}) {
  const states = skills.map((_, i) => createKart(track, i));
  const bots = skills.map((skill, i) => createBot(track, { skill, seed: seed + i * 101 }));
  const karts = skills.map((skill, i) => {
    states[i].bags = bags[i] ?? 0;
    return { skill, bags: states[i].bags, time: 0, top: 0, avg: 0, s: 0, hits: 0, hardest: 0, bumps: 0, wrecks: 0, resets: 0, where: [], jumps: [], worstSide: 0 };
  });
  let spent = 0, steps = 0, left = skills.length;
  for (let t = 0; t < limit && left; t += DT) {
    const inputs = states.map((k, i) => bots[i].input(k, states, t));
    const before = performance.now();
    const all = states.map((k, i) => stepKart(k, inputs[i], track, DT, { others: states, pushGrade: skills[i] }));
    spent += performance.now() - before;
    steps++;
    states.forEach((k, i) => {
      const r = karts[i];
      if (r.time) return;
      r.top = Math.max(r.top, k.speed * 3.6);
      r.s = k.s;
      for (const e of all[i]) {
        if (e.type === 'hit') { r.hits++; r.hardest = Math.max(r.hardest, e.force); }
        else if (e.type === 'bump') r.bumps++;
        else if (e.type === 'wreck') r.wrecks++;
        else if (e.type === 'reset') { r.resets++; r.where.push(Math.round(r.lastS)); }
        else if (e.type === 'land' && r.airStart > 0.45) r.jumps.push(`${Math.round(r.lastS)}:${r.airStart.toFixed(1)}s/${e.force.toFixed(0)}`);
      }
      r.airStart = k.air;
      r.lastS = k.s;
      if (k.finished) { r.time = t; r.avg = ((track.finishS - track.startS) / t) * 3.6; left--; }
    });
  }
  return { karts, states, msPerFrame: ((spent / steps) * 2) / (skills.length / 8) };
}
