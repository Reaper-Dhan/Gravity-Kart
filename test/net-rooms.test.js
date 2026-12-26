import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldNet, makeRoom, startRace, look } from './net-harness.js';

const humans = (room) => room.players.filter((p) => !p.bot);

test('create, list, join, ready, settings, bots make way for people', () => {
  const world = createWorldNet();
  const watcher = world.client({ name: 'w' });
  watcher.net.connect();
  watcher.net.listRooms();
  const [host, guest] = makeRoom(world, 2, { bots: 7, isPublic: true });
  world.sched.run(300);
  assert.match(host.net.room.code, /^[A-HJKMNP-Z]{5}$/);
  assert.equal(host.net.room.players.length, 8);
  assert.equal(host.net.room.players.filter((p) => p.bot).length, 6);
  assert.deepEqual(watcher.last('rooms').map((r) => [r.code, r.players, r.phase]), [[host.net.room.code, 2, 'lobby']]);

  guest.net.setReady(true);
  guest.net.setRoom({ track: 'mesa', bots: 0 }); // not the host: ignored
  world.sched.run(200);
  assert.equal(host.net.room.players[host.net.room.players.findIndex((p) => p.id === guest.net.room.me)].ready, true);
  assert.equal(host.net.room.track, 'town');
  host.net.setRoom({ track: 'mesa', bots: 2, public: false });
  world.sched.run(300);
  assert.deepEqual([guest.net.room.track, guest.net.room.players.length, watcher.last('rooms').length], ['mesa', 4, 0]);
});

test('quick play fills a public room, else opens one with bots', () => {
  const world = createWorldNet();
  const a = world.client(), b = world.client();
  a.net.quick({ name: 'a', look });
  world.sched.run(500);
  b.net.quick({ name: 'b', look });
  world.sched.run(500);
  assert.equal(a.net.room.code, b.net.room.code);
  assert.equal(a.net.room.public, true);
  assert.equal(a.net.room.players.length, 7);
});

test('full rooms, wrong codes and too many tries are refused', () => {
  const world = createWorldNet();
  const clients = makeRoom(world, 8);
  const late = world.client();
  late.net.join({ code: clients[0].net.room.code, name: 'x', look });
  world.sched.run(500);
  assert.equal(late.last('error').code, 'full');
  const guesser = world.raw('9.9.9.9');
  for (let i = 0; i < 25; i++) guesser.send({ t: 'join', code: 'ZZZZZ', name: 'g', look });
  assert.equal(guesser.got[0].code, 'no-room');
  assert.equal(guesser.got.at(-1).code, 'slow');
});

test('limits per address: connections and rooms', () => {
  const world = createWorldNet({ limits: { maxPerIp: 3, maxRoomsPerIp: 2 } });
  const socks = [0, 1, 2, 3].map(() => world.raw('5.5.5.5'));
  assert.deepEqual(socks.map((s) => s.accepted), [true, true, true, false]);
  for (const s of socks.slice(0, 3)) s.send({ t: 'create', name: 'a' });
  assert.equal(socks[2].got.at(-1).code, 'limit');
  assert.equal(world.hub.size, 2);
});

test('host powers, kick, chat rate limit, handover when the host leaves or vanishes', () => {
  const world = createWorldNet();
  const [host, a, b] = makeRoom(world, 3);
  for (let i = 0; i < 9; i++) a.net.chat(`<i>${i}</i>`);
  world.sched.run(300);
  assert.equal(host.of('chat').length, 5);
  assert.equal(host.of('chat')[0].text, '<i>0</i>'); // the UI escapes; the server keeps it as text
  assert.equal(a.last('error').code, 'slow');

  a.net.kick(b.net.room.me); // not the host
  world.sched.run(200);
  assert.equal(humans(host.net.room).length, 3);
  host.net.kick(b.net.room.me);
  world.sched.run(300);
  assert.match(b.last('kicked').message, /host/i);
  assert.equal(humans(host.net.room).length, 2);
  b.net.join({ code: host.net.room.code, name: 'again', look });
  world.sched.run(300);
  assert.equal(b.last('error').code, 'kicked');

  const code = a.net.room.code;
  host.net.close(); // vanishes
  world.sched.run(5000);
  assert.equal(a.net.room.host !== a.net.room.me, true, 'not passed on at once');
  world.sched.run(6000);
  assert.equal(a.net.room.host, a.net.room.me);
  world.sched.run(60000);
  assert.equal(humans(a.net.room).length, 1, 'the seat is given up after a minute');
  a.net.leave();
  world.sched.run(300);
  assert.equal(world.hub.room(code), null);
});

test('an idle lobby is cleaned up, and so is a socket that goes silent', () => {
  const world = createWorldNet({ timing: { idleMs: 60000 } });
  const [host] = makeRoom(world, 1);
  const mute = world.raw();
  world.sched.run(80000);
  assert.equal(world.hub.size, 0);
  assert.match(host.last('kicked').message, /closed/);
  assert.equal(mute.state.closed, true);
  assert.equal(world.hub.connections, 1, 'the real client keeps itself alive');
});

test('floods and junk get a client dropped', () => {
  const world = createWorldNet();
  const flood = world.raw('7.7.7.7'), junk = world.raw('8.8.8.8'), big = world.raw('4.4.4.4');
  for (let i = 0; i < 200; i++) flood.send({ t: 'list' });
  for (let i = 0; i < 40; i++) junk.send('{"t":');
  big.send('x'.repeat(5000));
  assert.deepEqual([flood.state.closed, junk.state.closed, big.state.closed], [true, true, true]);
});

test('results, votes and rematch; the grid is the last result backwards', () => {
  const world = createWorldNet({ timing: { maxRaceMs: 5000 } });
  const clients = makeRoom(world, 3, { bots: 2 });
  const [host, a, b] = clients;
  startRace(world, clients);
  world.sched.until(() => host.net.room.phase === 'results', 20000);
  const rows = a.last('results');
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => r.me).id, a.net.room.me);
  const first = host.net.race.grid;
  a.net.rematch('ember');
  world.sched.run(300);
  assert.equal(host.net.room.phase, 'results');
  b.net.rematch('ember');
  host.net.rematch();
  world.sched.run(500);
  assert.deepEqual([host.net.room.phase, host.net.room.track, host.net.race], ['lobby', 'ember', null]);
  host.net.start();
  world.sched.run(500);
  assert.deepEqual(host.net.race.grid, rows.map((r) => r.id).reverse());
  assert.equal(first.length, host.net.race.grid.length);
});

test('a room snapshot restores into a new hub with the same sockets', () => {
  const world = createWorldNet();
  const s = world.raw('1.2.3.4');
  s.send({ t: 'create', name: 'a', bots: 2 });
  const saved = JSON.parse(JSON.stringify(world.hub.snapshot()));
  const other = createWorldNet();
  other.hub.restore(saved, [{ conn: s.id, ip: '1.2.3.4' }]);
  assert.equal(other.hub.size, 1);
  assert.equal(other.hub.connections, 1);
  assert.equal(other.hub.nextDeadline() !== null, true);
});
