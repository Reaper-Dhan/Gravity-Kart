import test from 'node:test';
import assert from 'node:assert/strict';
import { getTrack } from '../src/tracks/index.js';
import { createClock } from '../src/net/clock.js';
import { createRemoteKart } from '../src/net/interp.js';
import { rng } from '../src/core/math.js';
import { createWorldNet, makeRoom, startRace, driver } from './net-harness.js';

test('the clock finds the server through jitter and never jumps afterwards', () => {
  const roll = rng(3);
  let local = 1000;
  const clock = createClock(() => local);
  const server = () => local + 5_000_000;
  const ping = () => {
    const up = 40 + (roll() < 0.3 ? roll() * 300 : roll() * 10), down = 40 + roll() * 10;
    const sent = local;
    local += up;
    const s = server();
    local += down;
    clock.sample(sent, s, local);
  };
  for (let i = 0; i < 8; i++) ping();
  assert.ok(Math.abs(clock.now() - server()) < 20, `${clock.now() - server()}`);
  let before = clock.now();
  for (let i = 0; i < 400; i++) {
    local += 16;
    if (i % 40 === 0) ping();
    const t = clock.now();
    assert.ok(t > before && t - before < 16 * 1.1 + 500, 'monotonic');
    before = t;
  }
  assert.ok(Math.abs(before - server()) < 20);
});

// Position error of another player's kart, as seen through the whole stack.
function measure(stall, apart, loss = 0.05) {
  const world = createWorldNet({ seed: 7 });
  const profile = { latency: 40, jitter: 20, stall, loss };
  const clients = makeRoom(world, 2, { profile, track: 'town' });
  const [a, b] = clients;
  startRace(world, clients);
  const track = getTrack('town');
  // side by side (drawn at the present) or far apart (drawn a little in the past)
  const them = b.net.room.me;
  const truth = new Map(a.net.race.grid.map((id, slot) => [id, driver(track, slot, { top: apart && id === them ? 30 : 24, accel: 3 })]));
  const now = [], drawn = [], jumps = [];
  let previous = null;
  for (let ms = 0; ms < 60000; ms += 16) {
    world.sched.run(16);
    for (const c of clients) c.net.sendStates([{ id: c.net.room.me, state: truth.get(c.net.room.me)((c.net.now() - c.net.race.startAt) / 1000) }]);
    const at = a.net.now(), seen = a.net.remote(them, at);
    if (!seen || ms < 12000) continue;
    const t = (at - a.net.race.startAt) / 1000, real = truth.get(them)(t);
    now.push(Math.hypot(seen.now.x - real.x, seen.now.y - real.y, seen.now.z - real.z));
    // the drawn kart runs behind on purpose once it is far off, so compare it with where it was
    let best = Infinity;
    for (let back = 0; back <= 0.9; back += 0.01) { const r = truth.get(them)(t - back); best = Math.min(best, Math.hypot(seen.x - r.x, seen.y - r.y, seen.z - r.z)); }
    drawn.push(best);
    if (previous) jumps.push(Math.hypot(seen.x - previous.x, seen.y - previous.y, seen.z - previous.z) / 0.016);
    previous = { x: seen.x, y: seen.y, z: seen.z };
  }
  const stats = (v) => { const s = [...v].sort((x, y) => x - y); return { mean: s.reduce((m, x) => m + x, 0) / s.length, p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) }; };
  return { now: stats(now), drawn: stats(drawn), speed: stats(jumps), top: apart ? 30 : 24 };
}

test('remote karts stay close and smooth through 80, 200 and 400 ms stalls', (t) => {
  const bounds = { 80: [0.5, 1.2], 200: [0.7, 2], 400: [1.2, 5] }; // mean, p95 (m) of the present-time estimate
  const f = (v) => `${v.mean.toFixed(2)}/${v.p95.toFixed(2)}/${v.max.toFixed(2)}`;
  for (const apart of [false, true]) {
    for (const stall of [80, 200, 400]) {
      const r = measure(stall, apart);
      t.diagnostic(`${apart ? 'far' : 'near'}, stall ${stall} ms: present error m (mean/p95/max) ${f(r.now)}; drawn off-path ${f(r.drawn)}; drawn speed m/s ${f(r.speed)} (true ${r.top})`);
      assert.ok(r.now.mean < bounds[stall][0], `mean ${r.now.mean}`);
      assert.ok(r.now.p95 < bounds[stall][1], `p95 ${r.now.p95}`);
      assert.ok(r.drawn.p95 < (apart ? 0.6 : bounds[stall][1]), `drawn ${r.drawn.p95}`);
      assert.ok(r.speed.max < r.top * 1.75, `no snapping: ${r.speed.max}`);
    }
  }
});

test('dead reckoning follows the road round a corner and stops when the line goes dead', () => {
  const track = getTrack('town'), truth = driver(track, 0, { top: 25, accel: 25, weave: 0 });
  const kart = createRemoteKart(track);
  for (let t = 4; t <= 6; t += 1 / 15) kart.push({ ...truth(t), t: t * 1000 });
  for (const ahead of [0.1, 0.25, 0.4]) {
    const got = createRemoteKart(track);
    for (let t = 4; t <= 6; t += 1 / 15) got.push({ ...truth(t), t: t * 1000 });
    const p = got.present((6 + ahead) * 1000), r = truth(6 + ahead);
    assert.ok(Math.hypot(p.x - r.x, p.z - r.z) < 0.6, `${ahead}`);
    assert.ok(p.wheels[0].surface);
  }
  const later = kart.present(20000);
  assert.ok(later.s - truth(6).s < 30, 'does not drive off on its own');
});
