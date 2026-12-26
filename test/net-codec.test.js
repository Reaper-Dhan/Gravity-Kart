import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeStates, decodeStates, STATES_UP, HEADER, RECORD } from '../src/net/codec.js';
import { parseMessage, sanitiseChat, sanitiseName } from '../server/protocol.js';
import { CODE_ALPHABET, MAX_PAYLOAD, MAX_RACERS } from '../src/net/shared.js';
import { getTrack } from '../src/tracks/index.js';
import { rng } from '../src/core/math.js';
import { driver, createWorldNet } from './net-harness.js';

const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('a full grid fits in one small message and survives the round trip', () => {
  const roll = rng(5);
  const records = Array.from({ length: MAX_RACERS }, (_, id) => {
    const state = driver(getTrack('ember'), id)(60 + id);
    const q = [roll() - 0.5, roll() - 0.5, roll() - 0.5, roll() - 0.5], l = Math.hypot(...q);
    [state.qx, state.qy, state.qz, state.qw] = q.map((v) => v / l);
    Object.assign(state, { steer: -0.7, brake: 0.4, tuck: 0.8, bags: 5, grounded: 3, air: 1.5, scrapeSide: -1, finished: true });
    state.wheels[2] = { y: -0.08, slip: 3, load: 812, contact: false };
    return { id, t: 61234 + id * 10, state };
  });
  const bytes = encodeStates(STATES_UP, records);
  assert.equal(bytes.length, HEADER + 8 * RECORD);
  assert.ok(bytes.length <= MAX_PAYLOAD);
  const { type, records: out } = decodeStates(bytes);
  assert.equal(type, STATES_UP);
  out.forEach((o, i) => {
    const { id, t, state } = records[i];
    assert.equal(o.id, id);
    assert.equal(o.t, t);
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'd', 'speed']) close(o[k], state[k], 1 / 250, k);
    close(o.s, state.s, 1 / 16, 's');
    close(Math.abs(o.qx * state.qx + o.qy * state.qy + o.qz * state.qz + o.qw * state.qw), 1, 1e-5, 'rotation');
    for (const k of ['steer', 'brake', 'tuck']) close(o[k], state[k], 1 / 14, k);
    assert.deepEqual([o.bags, o.grounded, o.scrapeSide, o.finished], [5, 3, -1, true]);
    assert.deepEqual(o.wheels.map((w) => w.contact), [true, true, false, true]);
    close(o.wheels[2].y, -0.08, 0.002, 'wheel');
    close(o.wheels[2].load, 812, 812 * 0.05, 'load');
    close(o.wheels[2].slip, 3, 0.6, 'slip');
  });
});

test('nonsense bytes and text never throw', () => {
  const roll = rng(9);
  for (let i = 0; i < 4000; i++) {
    const bytes = Uint8Array.from({ length: Math.floor(roll() * 120) }, () => Math.floor(roll() * 256));
    if (i % 2 && bytes.length >= HEADER) { bytes[0] = 1; bytes[1] = Math.floor((bytes.length - HEADER) / RECORD); }
    const got = decodeStates(bytes);
    if (got) for (const r of got.records) assert.ok([r.x, r.y, r.z, r.qx, r.qw, r.s, r.t].every(Number.isFinite));
  }
  const types = ['create', 'join', 'rejoin', 'throw', 'finish', 'set', 'ping', 'constructor', '__proto__', 'nope'];
  const junk = [null, -1, 1e999, 'x', {}, [], true, 'ABCDE', 3.5];
  for (let i = 0; i < 4000; i++) {
    const pick = () => junk[Math.floor(roll() * junk.length)];
    const text = JSON.stringify({ t: types[Math.floor(roll() * types.length)], id: pick(), code: pick(), name: pick(), look: pick(), track: pick(), ms: pick(), x: pick(), c: pick() });
    parseMessage(roll() < 0.1 ? text.slice(0, roll() * text.length) : text);
  }
  assert.equal(parseMessage('{"t":"throw","id":1,"x":null}'), null);
});

test('names and chat are tidied; codes have no look-alike letters', () => {
  assert.equal(sanitiseName('  <b>Ann</b>\u202E  '), 'bAnn/b');
  assert.equal(sanitiseName('F U C K'), 'Racer');
  assert.equal(sanitiseChat('hi\u0000\u200B   there'), 'hi there');
  assert.equal([...sanitiseChat('x'.repeat(500))].length, 160);
  assert.doesNotMatch(CODE_ALPHABET, /[ILO0-9]/);
});

test('the hub survives a stream of random messages', () => {
  const world = createWorldNet({ limits: { strikes: 1e9, burst: 1e9, guesses: 1e9 } });
  const socks = [world.raw('1.1.1.1'), world.raw('2.2.2.2'), world.raw('3.3.3.3')];
  socks[0].send({ t: 'create', name: 'a', public: true, bots: 3 });
  const { code } = socks[0].last('room').room;
  const roll = rng(11), types = ['join', 'quick', 'leave', 'start', 'loaded', 'set', 'kick', 'rematch', 'ready', 'chat', 'take', 'throw', 'hit', 'finish', 'ping', 'list', 'look'];
  for (let i = 0; i < 6000; i++) {
    const s = socks[Math.floor(roll() * 3)], n = () => Math.floor(roll() * 9);
    if (roll() < 0.1) s.send(encodeStates(STATES_UP, [{ id: n(), t: -500 + n() * 400, state: driver(getTrack('town'), n())(n()) }]));
    else s.send({ t: types[Math.floor(roll() * types.length)], code, id: n(), bag: n(), thrown: n(), ms: n() * 1000, bots: n(), name: 'z', ready: true, text: 'yo', c: 1, x: 0, y: 0, z: 0, s: 0, d: 0, vx: 0, vy: 0, vz: 0, public: true });
    if (i % 20 === 0) world.sched.run(500);
  }
});
