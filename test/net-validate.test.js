import test from 'node:test';
import assert from 'node:assert/strict';
import { getTrack } from '../src/tracks/index.js';
import { createEntry, acceptState, acceptFinish } from '../server/validate.js';
import { encodeStates, STATES_UP } from '../src/net/codec.js';
import { createWorldNet, makeRoom, startRace, driver } from './net-harness.js';

const track = getTrack('alpine');
const drive = driver(track, 0, { top: 30, accel: 3, weave: 1 });
const at = (t) => ({ id: 0, t: t * 1000, ...drive(t) });
// a kart honestly driven up to second `to`
function honest(to) {
  const kart = createEntry(track, 0);
  for (let t = 0; t <= to; t += 1 / 15) assert.equal(acceptState(track, kart, at(t), t * 1000), 'ok', `t=${t}`);
  return kart;
}

test('an honest drive down the whole track is accepted', () => {
  let t = 0;
  const kart = createEntry(track, 0);
  while (drive(t).s < track.finishS) {
    assert.equal(acceptState(track, kart, at(t), t * 1000 + 100), 'ok', `t=${t}`);
    t += 1 / 15;
  }
  assert.equal(acceptFinish(track, kart, t * 1000, t * 1000 + 120), true);
});

test('each impossible claim is refused and leaves the kart where it was', () => {
  const kart = honest(10), now = 10100;
  const next = at(10.1);
  const refused = (change, why, elapsed = now) => {
    const before = { ...kart };
    assert.equal(acceptState(track, kart, { ...next, ...change }, elapsed), why);
    assert.deepEqual(kart, before);
  };
  refused({ x: NaN }, 'not a number');
  refused({ vx: 90 }, 'too fast');
  refused({ t: 20000 }, 'from the future');
  refused({ t: 5000 }, 'stale');
  refused({ ...drive(30), t: next.t }, 'too far');
  refused({ s: track.length + 50 }, 'past the end');
  refused({ x: next.x + 300 }, 'not where it says');
  refused({ y: next.y + 90 }, 'off the map');
  assert.equal(acceptState(track, kart, next, now), 'ok');
});

test('nobody skips checkpoints, jumps the start or claims an early finish', () => {
  const kart = createEntry(track, 0);
  assert.equal(acceptState(track, kart, { id: 0, ...drive(3), t: -500 }, -400), 'jumped the start');
  // a kart that saved up a lot of credit still has to pass the checkpoints in order
  const lazy = createEntry(track, 0);
  lazy.credit = 500;
  lazy.t = 0;
  const far = drive(11);
  assert.equal(acceptState(track, lazy, { id: 0, ...far, t: 30000 }, 30000), 'too far');
  const hop = createEntry(track, 0);
  hop.s = 45; hop.cp = 0; hop.t = 0;
  const there = driver(track, 0, { top: 30, accel: 3, weave: 0 });
  let t = 0;
  while (there(t).s < 205) t += 0.1;
  hop.credit = 500; hop.s = there(t).s - 5;
  assert.equal(acceptState(track, hop, { id: 0, ...there(t), t: 9000 }, 9000), 'skipped a checkpoint');

  assert.equal(acceptFinish(track, createEntry(track, 0), 90000, 90000), false, 'not at the line');
  const at_line = { ...createEntry(track, 0), s: track.finishS };
  assert.equal(acceptFinish(track, at_line, 1000, 1000), false, 'faster than physics');
  assert.equal(acceptFinish(track, at_line, 100000, 90000), false, 'ahead of the server clock');
  assert.equal(acceptFinish(track, at_line, 60000, 90000), false, 'long after the fact');
  assert.equal(acceptFinish(track, at_line, 89900, 90000), true);
});

test('only the owner or the bot runner may move a kart, and cheats get dropped', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 2, { bots: 1, track: 'alpine' });
  const [host, guest] = clients;
  startRace(world, clients);
  const room = world.hub.room(host.net.room.code);
  const bot = room.players.find((p) => p.bot).id;
  const send = (c, id) => c.net.sendStates([{ id, state: drive((c.net.now() - c.net.race.startAt) / 1000) }]);
  send(guest, bot); // not the runner
  send(guest, host.net.room.me); // somebody else's kart
  world.sched.run(200);
  assert.equal(room.race.karts[bot].x, null);
  assert.equal(room.race.karts[host.net.room.me].x, null);
  send(host, bot);
  world.sched.run(200);
  assert.notEqual(room.race.karts[bot].x, null);

  guest.net.finish(1000); // at the start line
  for (let i = 0; i < 60; i++) {
    world.sched.run(100);
    guest.net.sendStates([{ id: guest.net.room.me, state: drive(40) }]);
  }
  assert.equal(room.race.karts[guest.net.room.me].ms, null);
  assert.ok(guest.of('status').includes('reconnecting'), 'thrown off for repeated impossible states');
});

test('oversized state lists are refused', () => {
  const world = createWorldNet();
  const s = world.raw();
  s.send({ t: 'create', name: 'a' });
  const many = Array.from({ length: 12 }, (_, id) => ({ id, t: 0, state: drive(0) }));
  for (let i = 0; i < 40; i++) s.send(encodeStates(STATES_UP, many));
  assert.equal(s.state.closed, true);
});
