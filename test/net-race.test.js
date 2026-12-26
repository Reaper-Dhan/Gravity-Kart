import test from 'node:test';
import assert from 'node:assert/strict';
import { getTrack } from '../src/tracks/index.js';
import { createWorldNet, makeRoom, startRace, driver, look } from './net-harness.js';

// Drives every client's karts (their own, and the bots while they run them) until `until` or the time is up.
function drive(world, clients, drivers, { ms, until = () => false, silent = new Set(), step = 50 }) {
  for (let spent = 0; spent < ms && !until(); spent += step) {
    world.sched.run(step);
    for (const c of clients) {
      const { net } = c;
      if (!net.race || net.status !== 'online' || silent.has(c)) continue;
      const room = net.room, t = (net.now() - net.race.startAt) / 1000;
      const mine = net.race.grid.filter((id) => id === room.me || (room.botRunner === room.me && room.players.find((p) => p.id === id)?.bot));
      net.sendStates(mine.map((id) => ({ id, state: drivers.get(id)(t) })));
      for (const id of mine) {
        c.done ??= new Set();
        const track = getTrack(net.race.track);
        if (!c.done.has(id) && drivers.get(id)(t).s >= track.finishS) {
          c.done.add(id);
          net.finish(t * 1000, id);
        }
      }
    }
  }
}
const grid = (clients, top = () => 30) => {
  const { race } = clients[0].net, track = getTrack(race.track);
  return new Map(race.grid.map((id, slot) => [id, driver(track, slot, { top: top(slot), accel: 3 })]));
};

test('eight clients race two kilometres over a bad network', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 8, { profile: { latency: 40, jitter: 60, stall: 200, loss: 0.02 } });
  startRace(world, clients);
  const starts = clients.map((c) => c.net.race.startAt);
  assert.equal(new Set(starts).size, 1);
  for (const c of clients) assert.ok(Math.abs(c.net.now() - world.serverNow()) < 40, 'clocks agree');
  const drivers = grid(clients, (slot) => 27 + slot * 0.7);
  drive(world, clients, drivers, { ms: 120000, until: () => clients.every((c) => c.net.room.phase === 'results') });
  for (const c of clients) {
    const rows = c.last('results');
    assert.equal(rows.length, 8);
    assert.ok(rows.every((r) => r.ms !== null), 'everyone finished');
    assert.deepEqual(rows.map((r) => r.ms), rows.map((r) => r.ms).sort((a, b) => a - b));
    assert.equal(c.of('finish').length, 8);
    assert.equal(c.net.status, 'online');
    assert.equal(c.of('error').length, 0);
  }
});

test('the race ends a set time after the first person finishes; stragglers are DNF', () => {
  const world = createWorldNet({ timing: { finishGraceMs: 5000 } });
  const clients = makeRoom(world, 2);
  startRace(world, clients);
  const drivers = grid(clients, (slot) => (slot ? 12 : 40));
  drive(world, clients, drivers, { ms: 120000, until: () => clients[0].net.room.phase === 'results' });
  const rows = clients[0].last('results');
  assert.deepEqual([rows[0].ms !== null, rows[1].ms], [true, null]);
});

test('loading is capped and late joiners watch until the next race', () => {
  const world = createWorldNet({ timing: { loadCapMs: 3000 } });
  const clients = makeRoom(world, 2);
  clients[0].net.start();
  world.sched.until(() => clients[1].net.race);
  const provisional = clients[0].net.race.startAt;
  clients[0].net.loaded();
  world.sched.run(1000);
  assert.equal(clients[0].of('startAt').length, 0);
  world.sched.run(3000);
  assert.equal(clients[0].of('startAt').length, 1, 'the second client never loaded, so the cap started the race');
  assert.equal(clients[0].net.race.startAt, clients[0].last('startAt'));
  assert.ok(Math.abs(clients[0].net.race.startAt - provisional) < 200);

  const late = world.client({ name: 'late' });
  late.net.join({ code: clients[0].net.room.code, name: 'late', look });
  world.sched.run(500);
  assert.equal(late.net.room.players.find((p) => p.id === late.net.room.me).spectator, true);
  assert.equal(late.net.race.grid.includes(late.net.room.me), false);
});

test('a dropped player rejoins with the same seat and gets the race back', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 2);
  const [host, guest] = clients;
  startRace(world, clients);
  const drivers = grid(clients);
  drive(world, clients, drivers, { ms: 5000 });
  const me = guest.net.room.me, races = guest.of('race').length;
  guest.cable();
  world.sched.run(100);
  assert.equal(host.net.room.players.find((p) => p.id === me).online, false);
  drive(world, clients, drivers, { ms: 3000 });
  assert.equal(guest.net.status, 'online');
  assert.equal(guest.net.room.me, me);
  assert.equal(guest.of('race').length, races, 'the same race is not announced twice');
  assert.equal(host.net.room.players.find((p) => p.id === me).online, true);
  assert.ok(host.net.remote(me).now.s > 80);

  // a page reload: a new client with the old storage
  guest.net.close();
  const again = world.client({ storage: guest.store });
  again.net.connect();
  world.sched.run(1000);
  assert.equal(again.net.room.me, me);
  assert.ok(again.last('race'));
  assert.ok(again.net.remote(host.net.room.me));
});

test('the bot runner is replaced when it goes quiet or leaves, and the bots carry on', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 3, { bots: 3 });
  const [host, a, b] = clients;
  startRace(world, clients);
  const drivers = grid(clients);
  const bot = host.net.room.players.find((p) => p.bot).id;
  assert.equal(host.net.room.botRunner, host.net.room.me);
  drive(world, clients, drivers, { ms: 4000 });
  const before = a.net.remote(bot).now.s;

  drive(world, clients, drivers, { ms: 3000, silent: new Set([host]) }); // a hidden tab: connected but frozen
  assert.notEqual(a.net.room.botRunner, host.net.room.me);
  const runner = a.net.room.botRunner === a.net.room.me ? a : b;
  assert.equal(runner.last('runner').mine, true);
  drive(world, clients, drivers, { ms: 2000, silent: new Set([host]) });
  const watcher = runner === a ? b : a;
  assert.ok(watcher.net.remote(bot).now.s > before + 50, 'the bot moved on');

  runner.net.leave();
  world.sched.run(200);
  assert.notEqual(watcher.net.room.botRunner, null);
  const s = host.net.remote(bot).now.s;
  drive(world, [host, watcher], drivers, { ms: 3000 });
  const other = watcher.net.room.botRunner === watcher.net.room.me ? host : watcher;
  assert.ok(other.net.remote(bot).now.s > s + 50);
});

test('sandbags: first claim wins, back after eight seconds; thrown bags hit once', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 2);
  const [a, b] = clients;
  startRace(world, clients);
  const track = getTrack('town'), bag = track.bags[0];
  const drivers = new Map(a.net.race.grid.map((id, slot) => [id, driver(track, slot, { top: 30, accel: 3, weave: 0 })]));
  const reached = () => drivers.get(a.net.race.grid[0])((a.net.now() - a.net.race.startAt) / 1000).s >= bag.s - 1;
  drive(world, clients, drivers, { ms: 30000, until: reached, step: 20 });
  const ids = [a.net.room.me, b.net.room.me];
  // the server wants the claimant close to the bag and within its width
  const kart = world.hub.room(a.net.room.code).race.karts;
  for (const id of ids) Object.assign(kart[id], { s: bag.s, d: bag.d });
  a.net.takeBag(bag.id);
  b.net.takeBag(bag.id);
  world.sched.run(300);
  assert.deepEqual(a.of('bag').map((m) => m.by), [ids[0]]);
  assert.deepEqual(b.of('bag').map((m) => m.by), [ids[0], ids[0]], 'the loser is told who has it');
  world.sched.run(8000);
  for (const id of ids) Object.assign(kart[id], { s: bag.s, d: bag.d });
  b.net.takeBag(bag.id);
  world.sched.run(300);
  assert.equal(a.last('bag').by, ids[1]);
  b.net.takeBag(track.bags.at(-1).id); // far away
  world.sched.run(300);
  assert.equal(a.of('bag').length, 2);

  const from = kart[ids[0]];
  a.net.throwBag({ x: from.x, y: from.y, z: from.z, vx: 0, vy: 2, vz: 0, s: from.s, d: from.d });
  a.net.throwBag({ x: from.x + 500, y: from.y, z: from.z, vx: 0, vy: 0, vz: 0, s: from.s, d: 0 });
  world.sched.run(300);
  assert.equal(b.of('thrown').length, 1);
  const thrown = b.last('thrown').id;
  a.net.hitThrown(thrown); // own bag, straight away
  b.net.hitThrown(thrown);
  b.net.hitThrown(thrown);
  world.sched.run(300);
  assert.deepEqual(a.of('thrownGone'), [{ id: thrown, by: ids[1] }]);
});
