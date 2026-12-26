import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACK_IDS, getTrack } from '../src/tracks/index.js';
import { EDGES, EDGE_OFFSET } from '../src/core/track.js';
import { rng } from '../src/core/math.js';
import { createKart, stepKart, createBot, bagTouch, hitHazard } from '../src/sim/index.js';
import { place } from '../src/sim/rescue.js';
import { race, DT } from '../tools/sim-race.mjs';

const finite = (k) => ['x', 'y', 'z', 'qx', 'qw', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 's', 'd', 'speed'].every((n) => Number.isFinite(k[n]));
const MIXED = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
const BAGS = [2, 0, 4, 1, 3, 0, 2, 5];

for (const id of TRACK_IDS) {
  const track = getTrack(id);
  test(`${id}: one bot finishes cleanly, skill decides the time`, () => {
    const fast = race(track, [1]).karts[0], slow = race(track, [0.3]).karts[0];
    for (const r of [fast, slow]) {
      assert.ok(r.time > 105 && r.time < 220, `time ${r.time}`);
      assert.equal(r.resets, 0, `resets at ${r.where}`);
      const least = Math.min(75, (track.def.designSpeed ?? 19) * 4.4); // a narrow deck of U-turns is slower than a mountain road
      assert.ok(r.top > least && r.top < 135, `top ${r.top}`);
    }
    assert.ok(slow.time > fast.time + 7, `${slow.time} vs ${fast.time}`);
  });
  test(`${id}: eight bots all finish`, () => {
    const out = race(track, MIXED, { bags: BAGS });
    for (const r of out.karts) {
      assert.ok(r.time > 0 && r.time < 230, `skill ${r.skill} stopped at ${r.s}, time ${r.time}`);
      assert.ok(r.resets <= 2, `skill ${r.skill} reset at ${r.where}`);
      assert.equal(r.wrecks, 0);
    }
    assert.ok(out.states.every(finite));
  });
}

test('same inputs, same race', () => {
  const run = () => race(getTrack('mesa'), [1, 0.6, 0.3], { limit: 40 }).states.map((k) => [k.x, k.y, k.z, k.vx, k.qy]);
  assert.deepEqual(run(), run());
});

// Jumps: rolling up to a gap far slower than racing pace still clears it.
for (const id of TRACK_IDS) {
  const track = getTrack(id);
  for (const q of track.sections.filter((s) => s.gap)) {
    test(`${id}: gap at ${q.s0} is cleared from 65 km/h, empty or loaded`, () => {
      for (const bags of [0, 5]) {
        const k = createKart(track, 0);
        k.bags = bags; k.raceTime = 10;
        place(k, track, q.s0 - 25, 0, 18);
        k.safeS = k.s;
        let reset = false;
        for (let t = 0; t < 6 && k.s < q.s1 + 40; t += DT) reset ||= stepKart(k, { steer: 0, tuck: 0, brake: 0 }, track, DT, {}).some((e) => e.type === 'reset');
        assert.ok(!reset && k.s > q.s1 + 30, `bags ${bags}: ${reset ? 'fell' : 'stopped at ' + k.s}`);
      }
    });
  }
}

// Random hands on the controls, thrown at the barriers at 45 m/s, for minutes of race time.
for (const id of TRACK_IDS) {
  test(`${id}: barriers hold against fuzzed driving`, () => {
    const track = getTrack(id), roll = rng(`fuzz-${id}`), f = {};
    const k = createKart(track, 0);
    const input = { steer: 0, tuck: 0, brake: 0, slide: false, reset: false };
    let worst = 0, inside = true;
    for (let n = 0; n < 120 * 150; n++) {
      if (n % 240 === 0) {
        // fling it at the road edge from somewhere new
        const s = 60 + roll() * (track.length - 200);
        track.frame(s, f);
        if (!f.gap && !f.section.kick) {
          place(k, track, s, 0, 0);
          const angle = (roll() - 0.5) * 3.1, v = 45;
          k.vx = (f.tx * Math.cos(angle) + f.rx * Math.sin(angle)) * v; k.vy = f.ty * Math.cos(angle) * v; k.vz = (f.tz * Math.cos(angle) + f.rz * Math.sin(angle)) * v;
          k.raceTime = 10; k.finished = false; inside = true;
        }
      }
      if (n % 30 === 0) { input.steer = roll() * 2 - 1; input.tuck = roll(); input.brake = roll() < 0.2 ? roll() : 0; input.slide = roll() < 0.15; }
      if (stepKart(k, input, track, DT, {}).some((e) => e.type === 'reset')) inside = true;
      assert.ok(finite(k), `NaN at step ${n}`);
      track.frame(k.s, f);
      const edge = EDGES[k.d > 0 ? f.right : f.left], over = Math.abs(k.d) - (f.half + EDGE_OFFSET);
      // karts that have left by an open edge, a gap or over the top are the rescue's business
      if (over > 0 && (!edge.solid || f.gap || k.h > edge.height)) inside = false;
      else if (inside && edge.solid) worst = Math.max(worst, over);
    }
    // the centre of a kart can never be past the barrier face
    assert.ok(worst < 0.05, `centre ${worst.toFixed(2)} m beyond the barrier`);
  });
}

test('a side bash takes as much momentum from one kart as it gives the other', () => {
  const track = getTrack('mesa'), f = track.frame(50);
  const make = (d, push, bags) => {
    const k = createKart(track, 0);
    place(k, track, 50, d, 10);
    k.vx += f.rx * push; k.vz += f.rz * push; k.raceTime = 10; k.bags = bags;
    return k;
  };
  const pair = () => [make(-0.62, 3, 0), make(0.62, -3, 5)];
  const [a, b] = pair(), [a0, b0] = pair();
  stepKart(a0, undefined, track, DT, {}); stepKart(b0, undefined, track, DT, {});
  const events = [...stepKart(a, undefined, track, DT, { others: [b] })];
  events.push(...stepKart(b, undefined, track, DT, { others: [a] }));
  assert.ok(events.some((e) => e.type === 'bump'));
  const change = (k, k0) => (k.vx - k0.vx) * f.rx + (k.vz - k0.vz) * f.rz;
  const given = change(a, a0) * 160, taken = change(b, b0) * 285;
  assert.ok(given < -150, `the light kart is thrown back: ${given}`);
  assert.ok(Math.abs(given + taken) < Math.abs(given) * 0.3, `${given} vs ${taken}`);
});

test('a locked kart stands still, and the pieces of the API behave', () => {
  const track = getTrack('alpine'), k = createKart(track, 0);
  const z = k.z;
  for (let i = 0; i < 240; i++) stepKart(k, { steer: 0, tuck: 1, brake: 0 }, track, DT, { locked: true });
  assert.equal(k.z, z);
  assert.ok(bagTouch(k, { s: k.s, d: k.d }));
  k.bags = 1;
  const events = stepKart(k, { steer: 0, tuck: 0, brake: 0, drop: true }, track, DT, {});
  assert.equal(events.find((e) => e.type === 'drop') && k.bags, 0);
  hitHazard(k);
  assert.ok(k.vy > 0);
  assert.ok(createBot(track, {}).input(k, [k], 0));
});

test('eight karts cost under 2 ms of a 60 Hz frame', () => {
  const out = race(getTrack('alpine'), MIXED, { limit: 60 });
  assert.ok(out.msPerFrame < 2, `${out.msPerFrame} ms`);
});
