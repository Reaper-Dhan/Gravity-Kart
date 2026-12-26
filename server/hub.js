// Rooms and the race flow. No sockets and no timers: the host feeds it connections and messages and calls
// tick(), so the same code runs in Node, in a Durable Object and in tests with a made-up clock.
import { KARTS, PAINTS } from '../src/kart/catalog.js';
import { MAX_RACERS, CODE_ALPHABET, CODE_LENGTH, MAX_PAYLOAD, KEEPALIVE, KEEPALIVE_REPLY } from '../src/net/shared.js';
import { encodeStates, decodeStates, STATES_UP, STATES_DOWN } from '../src/net/codec.js';
import { TRACK_IDS } from '../src/tracks/index.js';
import { LIMITS, TIMING } from './config.js';
import { parseMessage, sanitiseChat, bucket } from './protocol.js';
import * as racing from './race.js';

const BOT_NAMES = ['Marta', 'Okafor', 'Lindqvist', 'Paz', 'Renzo', 'Yuki', 'Dorsey', 'Anwar', 'Ingrid', 'Teo', 'Voss', 'Kamala'];
const CHAT_KEPT = 40;
const BUSY = new Set(['loading', 'countdown', 'race']);
const DRIVING = new Set(['countdown', 'race']);

export function createHub({ send, close, now = Date.now, random = Math.random, limits: limitOver, timing: timingOver }) {
  const limits = { ...LIMITS, ...limitOver }, timing = { ...TIMING, ...timingOver };
  const rooms = new Map();
  const conns = new Map();
  const guessers = new Map(); // address -> bucket, so reconnecting does not reset the count
  const fresh = new Map(); // room code -> kart id -> { record, from }: states waiting for the next tick
  let listDirty = false;

  const json = (conn, message) => { if (conn) send(conn, JSON.stringify(message)); };
  const fail = (conn, code, message) => json(conn, { t: 'error', code, message });
  const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const pick = (list) => list[Math.floor(random() * list.length)];

  const humans = (room) => room.players.filter((p) => !p.bot);
  const online = (room) => humans(room).filter((p) => p.conn);
  const player = (room, id) => room.players.find((p) => p.id === id);
  const racer = (room, id) => room.race?.karts[id];
  const broadcast = (room, message) => {
    const data = JSON.stringify(message);
    for (const p of online(room)) send(p.conn, data);
  };

  // ---- what clients are told ----------------------------------------------------------------------
  const view = (room, me) => ({
    code: room.code, public: room.public, host: room.host, me, track: room.track, bots: room.bots,
    phase: room.phase === 'loading' ? 'countdown' : room.phase,
    botRunner: room.runner,
    players: room.players.map((p) => ({
      id: p.id, name: p.name, bot: p.bot, look: p.look, ready: p.ready, online: p.bot || !!p.conn, place: p.place, ms: p.ms, ping: p.ping,
      ...(p.bot ? { skill: p.skill } : {}),
      spectator: !p.bot && !!room.race && !racer(room, p.id),
    })),
  });
  const sendRoom = (room, p) => json(p.conn, { t: 'room', room: view(room, p.id), token: p.token });
  function announce(room) {
    for (const p of online(room)) sendRoom(room, p);
    listDirty = true;
  }

  const listed = () => [...rooms.values()]
    .filter((r) => r.public && online(r).length && humans(r).length < MAX_RACERS)
    .slice(0, limits.maxListed)
    .map((r) => ({ code: r.code, host: (player(r, r.host) ?? humans(r)[0]).name, track: r.track, players: humans(r).length, max: MAX_RACERS, bots: r.bots, phase: r.phase }));

  // ---- membership ---------------------------------------------------------------------------------
  function freeId(room) {
    let id = 0;
    while (player(room, id) || racer(room, id)) id++;
    return id;
  }

  // bots fill what people leave free; the grid of a race under way is not touched
  function syncBots(room) {
    if (BUSY.has(room.phase)) return;
    const want = Math.max(0, Math.min(room.bots, MAX_RACERS - humans(room).length));
    const have = room.players.filter((p) => p.bot);
    for (const extra of have.slice(want)) room.players.splice(room.players.indexOf(extra), 1);
    for (let n = have.length; n < want; n++) {
      const names = BOT_NAMES.filter((x) => !room.players.some((p) => p.name === x));
      const used = new Set(room.players.map((p) => p.look.paint)); // told apart by colour on the road
      const look = { kart: pick(KARTS).id, paint: pick(PAINTS.filter((p) => !used.has(p.id))).id, number: 2 + Math.floor(random() * 97) };
      room.players.push({ id: freeId(room), name: pick(names), bot: true, look, skill: 0.55 + random() * 0.35, ready: true, place: null, ms: null, ping: 0 });
    }
  }

  function addPlayer(room, conn, m) {
    const link = conns.get(conn);
    const p = { id: freeId(room), name: m.name, bot: false, look: m.look, ready: false, conn, token: hex(), ip: link.ip, dropAt: null, hostAt: null, vote: null, place: null, ms: null, ping: 0 };
    room.players.push(p);
    Object.assign(link, { code: room.code, id: p.id, listing: false });
    room.host ??= p.id;
    room.touched = now();
    syncBots(room);
    welcome(room, p);
    announce(room);
  }

  // Everything somebody needs who was not here a moment ago.
  function welcome(room, p) {
    sendRoom(room, p);
    for (const line of room.chat) json(p.conn, { t: 'chat', ...line });
    const { race } = room;
    if (!race) return;
    json(p.conn, { t: 'race', race: racing.raceStart(race) });
    for (const [bagId, held] of Object.entries(race.bags)) if (held.backAt > now()) json(p.conn, { t: 'bag', bagId: Number(bagId), by: held.by, backAt: held.backAt });
    for (const bag of Object.values(race.thrown)) json(p.conn, { t: 'thrown', ...bag });
    for (const k of Object.values(race.karts)) if (k.ms !== null) json(p.conn, { t: 'finish', id: k.id, ms: k.ms });
    const records = Object.values(race.karts).filter((k) => k.last).map((k) => ({ id: k.id, t: k.last.t, state: k.last }));
    if (records.length) send(p.conn, encodeStates(STATES_DOWN, records));
    if (room.phase === 'results') json(p.conn, { t: 'results', rows: room.results });
  }

  function detach(conn) {
    const link = conns.get(conn);
    if (link) link.code = link.id = null;
  }

  function removePlayer(room, p) {
    room.players.splice(room.players.indexOf(p), 1);
    detach(p.conn);
    const kart = racer(room, p.id);
    if (kart) kart.left = true;
    if (!humans(room).length) return dropRoom(room);
    if (room.host === p.id) handOver(room);
    if (room.runner === p.id) chooseRunner(room, p.id);
    syncBots(room);
    announce(room);
    checkProgress(room);
  }

  function dropRoom(room, reason) {
    for (const p of online(room)) {
      detach(p.conn);
      json(p.conn, { t: 'kicked', reason });
    }
    rooms.delete(room.code);
    fresh.delete(room.code);
    listDirty = true;
  }

  function handOver(room) {
    const next = online(room).find((p) => p.id !== room.host) ?? humans(room).find((p) => p.id !== room.host);
    if (next) room.host = next.id;
  }

  // ---- the bot runner -----------------------------------------------------------------------------
  // The client that simulates the bots: a person who is in the race, the host for preference.
  function chooseRunner(room, not = null) {
    const able = online(room).filter((p) => !room.race || racer(room, p.id));
    const others = able.filter((p) => p.id !== not);
    const next = others.find((p) => p.id === room.host) ?? others[0] ?? able[0];
    if (room.race) room.race.runnerSeen = now();
    const id = next?.id ?? null;
    if (id === room.runner) return;
    room.runner = id;
    broadcast(room, { t: 'runner', id });
  }

  // ---- race flow ----------------------------------------------------------------------------------
  function startLoading(room) {
    const last = room.order ?? [];
    // shuffled, then the last race backwards: whoever came last starts at the front
    const grid = room.players.filter((p) => p.bot || p.conn)
      .map((p) => ({ p, key: random() })).sort((a, b) => a.key - b.key).map((k) => k.p)
      .sort((a, b) => last.indexOf(b.id) - last.indexOf(a.id))
      .slice(0, MAX_RACERS);
    room.race = racing.createRace(room.track, Math.floor(random() * 2 ** 31), grid);
    room.race.loadBy = now() + timing.loadCapMs;
    room.race.startAt = room.race.loadBy + timing.countdownMs; // provisional until everyone has loaded
    room.phase = 'loading';
    room.results = null;
    fresh.set(room.code, new Map());
    room.runner = null;
    chooseRunner(room);
    announce(room);
    broadcast(room, { t: 'race', race: racing.raceStart(room.race) });
  }

  function startCountdown(room) {
    room.phase = 'countdown';
    room.race.startAt = now() + timing.countdownMs;
    broadcast(room, { t: 'startAt', at: room.race.startAt });
    announce(room);
  }

  function checkProgress(room) {
    const { race } = room;
    if (!race) return;
    if (room.phase === 'loading') {
      const waiting = online(room).some((p) => race.karts[p.id] && !race.karts[p.id].loaded);
      if (!waiting || now() >= race.loadBy) startCountdown(room);
    } else if (room.phase === 'race' && (racing.allFinished(race) || (race.endAt && now() >= race.endAt) || now() >= race.startAt + timing.maxRaceMs)) finishRace(room);
  }

  function finishRace(room) {
    room.phase = 'results';
    room.results = racing.standings(room.race);
    room.order = room.results.map((r) => r.id);
    room.returnAt = now() + timing.resultsMs;
    for (const p of room.players) {
      const row = room.results.find((r) => r.id === p.id);
      p.place = row?.place ?? null;
      p.ms = row?.ms ?? null;
      p.ready = p.bot;
      p.vote = null;
    }
    broadcast(room, { t: 'results', rows: room.results });
    announce(room);
  }

  function toLobby(room, choice) {
    const votes = humans(room).map((p) => p.vote).filter(Boolean);
    const count = (t) => votes.filter((v) => v === t).length;
    const top = [...votes].sort((a, b) => count(b) - count(a))[0];
    room.track = choice ?? top ?? room.track;
    room.phase = 'lobby';
    room.race = null;
    room.results = null;
    room.runner = null;
    for (const p of room.players) { p.ready = p.bot; p.vote = null; }
    room.touched = now();
    syncBots(room);
    announce(room);
  }

  // ---- messages -----------------------------------------------------------------------------------
  function newRoom(conn, m) {
    const link = conns.get(conn);
    if (rooms.size >= limits.maxRooms) return fail(conn, 'full', 'The server is full. Try again soon.');
    if ([...rooms.values()].filter((r) => humans(r).some((p) => p.ip === link.ip)).length >= limits.maxRoomsPerIp) return fail(conn, 'limit', 'Too many rooms from your address.');
    let code;
    do code = Array.from({ length: CODE_LENGTH }, () => pick(CODE_ALPHABET)).join(''); while (rooms.has(code));
    const room = { code, public: m.public, host: null, track: m.track ?? pick(TRACK_IDS), bots: m.bots, phase: 'lobby', players: [], chat: [], banned: [], touched: now(), runner: null, race: null, results: null, order: null, returnAt: 0 };
    rooms.set(code, room);
    addPlayer(room, conn, m);
  }

  function join(room, conn, m) {
    if (room.banned.includes(conns.get(conn).ip)) return fail(conn, 'kicked', 'The host removed you from that room.');
    if (humans(room).length >= MAX_RACERS) return fail(conn, 'full', 'That room is full.');
    addPlayer(room, conn, m);
  }

  const guess = (conn) => guessers.get(conns.get(conn).ip).take();

  const outside = {
    create: (conn, m) => newRoom(conn, m),
    join(conn, m) {
      const room = rooms.get(m.code);
      if (!guess(conn)) return fail(conn, 'slow', 'Too many tries. Wait a minute.');
      if (!room) return fail(conn, 'no-room', 'No room has that code.');
      join(room, conn, m);
    },
    quick(conn, m) {
      const { ip } = conns.get(conn);
      const open = [...rooms.values()].filter((r) => r.public && online(r).length && humans(r).length < MAX_RACERS && !r.banned.includes(ip));
      open.sort((a, b) => Number(BUSY.has(a.phase)) - Number(BUSY.has(b.phase)) || humans(b).length - humans(a).length);
      if (open[0]) return join(open[0], conn, m);
      newRoom(conn, { ...m, public: true, bots: 5, track: null });
    },
    rejoin(conn, m) {
      const room = rooms.get(m.code);
      const p = room && humans(room).find((q) => q.token === m.token);
      if (!p) {
        guess(conn);
        return fail(conn, 'gone', 'That race has moved on without you.');
      }
      if (p.conn) { // the old socket has not noticed it is dead yet
        const old = p.conn;
        detach(old);
        close(old, 4000, 'replaced');
      }
      p.conn = conn;
      p.dropAt = p.hostAt = null;
      Object.assign(conns.get(conn), { code: room.code, id: p.id, listing: false });
      if (BUSY.has(room.phase) && room.runner === null) chooseRunner(room);
      welcome(room, p);
      announce(room);
    },
  };

  // A kart the sender may speak for: their own, or a bot's if they run the bots.
  const speaksFor = (room, p, id) => !!racer(room, id) && (id === p.id || (room.runner === p.id && racer(room, id).bot));

  const inside = {
    leave: (room, p) => removePlayer(room, p),
    look(room, p, m) { if (!BUSY.has(room.phase)) { p.look = m.look; announce(room); } },
    ready(room, p, m) { if (!BUSY.has(room.phase)) { p.ready = m.ready; announce(room); } },
    set(room, p, m) {
      if (p.id !== room.host || BUSY.has(room.phase)) return;
      room.track = m.track ?? room.track;
      room.bots = m.bots ?? room.bots;
      room.public = m.public ?? room.public;
      syncBots(room);
      announce(room);
    },
    kick(room, p, m) {
      const target = player(room, m.id);
      if (p.id !== room.host || !target || target === p) return;
      if (target.bot) {
        if (BUSY.has(room.phase)) return;
        room.players.splice(room.players.indexOf(target), 1);
        room.bots = room.players.filter((q) => q.bot).length;
        return announce(room);
      }
      if (target.ip !== p.ip) room.banned.push(target.ip);
      json(target.conn, { t: 'kicked', reason: 'The host removed you from the room.' });
      removePlayer(room, target);
    },
    start(room, p) {
      if (p.id !== room.host || BUSY.has(room.phase)) return;
      if (room.phase === 'results') toLobby(room);
      startLoading(room);
    },
    loaded(room, p) {
      const kart = racer(room, p.id);
      if (!kart) return;
      kart.loaded = true;
      checkProgress(room);
    },
    rematch(room, p, m) {
      if (room.phase !== 'results') return;
      p.ready = true;
      p.vote = m.track;
      if (p.id === room.host) return toLobby(room, m.track);
      if (online(room).every((q) => q.ready)) return toLobby(room);
      announce(room);
    },
    chat(room, p, m, link) {
      const text = sanitiseChat(m.text);
      if (!text) return;
      if (!link.chat.take()) return fail(p.conn, 'slow', 'You are sending messages too quickly.');
      const line = { from: p.id, name: p.name, text, at: now() };
      room.chat.push(line);
      if (room.chat.length > CHAT_KEPT) room.chat.shift();
      room.touched = now();
      broadcast(room, { t: 'chat', ...line });
    },
    take(room, p, m) {
      if (room.phase !== 'race' || !speaksFor(room, p, m.id)) return;
      const result = racing.takeBag(room.race, m.id, m.bag, now(), timing.bagBackMs);
      if (!result) return;
      const { claimer, ...bag } = result;
      if (claimer) json(p.conn, { t: 'bag', ...bag });
      else broadcast(room, { t: 'bag', ...bag });
    },
    throw(room, p, m) {
      if (room.phase !== 'race' || !speaksFor(room, p, m.id)) return;
      const bag = racing.throwBag(room.race, m.id, m, now(), timing.thrownMs);
      if (bag) broadcast(room, { t: 'thrown', ...bag });
    },
    hit(room, p, m) {
      if (room.phase !== 'race' || !speaksFor(room, p, m.id)) return;
      if (racing.hitThrown(room.race, m.id, m.thrown, now())) broadcast(room, { t: 'thrownGone', id: m.thrown, by: m.id });
    },
    finish(room, p, m, link) {
      if (room.phase !== 'race' || !speaksFor(room, p, m.id) || racer(room, m.id).ms !== null) return;
      const place = racing.finishKart(room.race, m.id, m.ms, now());
      if (!place) return strike(p.conn, link);
      if (!racer(room, m.id).bot) room.race.endAt ??= now() + timing.finishGraceMs;
      broadcast(room, { t: 'finish', id: m.id, ms: m.ms, place });
      checkProgress(room);
    },
  };

  function expel(conn, code, reason) {
    close(conn, code, reason);
    disconnect(conn);
  }
  function strike(conn, link) {
    if (!link.strikes.take()) expel(conn, 1008, 'too many bad messages');
  }

  function states(conn, link, room, p, data) {
    const message = decodeStates(data);
    if (!message || message.type !== STATES_UP || message.records.length > MAX_RACERS) return strike(conn, link);
    if (!DRIVING.has(room.phase)) return; // in flight from before, or sent while others still load
    let queue = fresh.get(room.code);
    if (!queue) fresh.set(room.code, (queue = new Map()));
    for (const record of message.records) {
      const kart = racer(room, record.id);
      // somebody who has just stopped being the runner may still have bot states in flight
      if (!speaksFor(room, p, record.id)) { if (!kart?.bot) strike(conn, link); continue; }
      const verdict = racing.takeState(room.race, record, now());
      if (verdict === 'ok') {
        kart.last = record;
        queue.set(record.id, { record, from: conn });
        if (kart.bot) room.race.runnerSeen = now();
      } else if (verdict !== 'stale') strike(conn, link);
    }
  }

  function message(conn, data) {
    const link = conns.get(conn);
    if (!link) return;
    link.heard = now();
    if (data === KEEPALIVE) return send(conn, KEEPALIVE_REPLY);
    if (data.length > MAX_PAYLOAD) return expel(conn, 1009, 'message too big');
    if (!link.rate.take()) return strike(conn, link);
    const room = link.code ? rooms.get(link.code) : null;
    const p = room ? player(room, link.id) : null;
    if (typeof data !== 'string') return p ? states(conn, link, room, p, data) : undefined;
    const m = parseMessage(data);
    if (!m) return strike(conn, link);
    if (m.t === 'ping') {
      if (p) p.ping = m.rtt;
      return json(conn, { t: 'pong', c: m.c, s: now() });
    }
    if (m.t === 'list') { link.listing = true; return json(conn, { t: 'rooms', rooms: listed() }); }
    if (m.t === 'unlist') { link.listing = false; return; }
    if (Object.hasOwn(outside, m.t)) {
      if (p) removePlayer(room, p);
      return outside[m.t](conn, m);
    }
    if (p) inside[m.t](room, p, m, link);
  }

  function connect(conn, ip) {
    let fromIp = 0;
    for (const link of conns.values()) if (link.ip === ip) fromIp++;
    if (conns.size >= limits.maxConnections || fromIp >= limits.maxPerIp) return false;
    if (!guessers.has(ip)) guessers.set(ip, bucket(limits.guesses, limits.guesses / 60, now));
    conns.set(conn, {
      ip, code: null, id: null, listing: false, heard: now(),
      rate: bucket(limits.burst, limits.perSecond, now), chat: bucket(limits.chatBurst, limits.chatPerSecond, now), strikes: bucket(limits.strikes, 0.5, now),
    });
    return true;
  }

  function disconnect(conn) {
    const link = conns.get(conn);
    if (!link) return;
    conns.delete(conn);
    const room = link.code ? rooms.get(link.code) : null;
    const p = room && player(room, link.id);
    if (!p || p.conn !== conn) return;
    p.conn = null;
    p.ready = false;
    p.dropAt = now() + timing.rejoinMs;
    if (room.host === p.id) p.hostAt = now() + timing.hostMs;
    if (room.runner === p.id) chooseRunner(room, p.id);
    announce(room);
    checkProgress(room);
  }

  // ---- time ---------------------------------------------------------------------------------------
  function flush(room) {
    const queue = fresh.get(room.code);
    if (!queue?.size) return;
    const items = [...queue.values()];
    queue.clear();
    for (const p of online(room)) {
      const records = items.filter((i) => i.from !== p.conn).map((i) => ({ id: i.record.id, t: i.record.t, state: i.record }));
      // droppable: on a clogged link, newer states are worth more than these
      if (records.length) send(p.conn, encodeStates(STATES_DOWN, records), true);
    }
  }

  function tickRoom(room, t) {
    for (const p of humans(room)) {
      if (p.hostAt && t >= p.hostAt && room.host === p.id && online(room).length) { p.hostAt = null; handOver(room); announce(room); }
    }
    for (const p of humans(room).filter((q) => q.dropAt && t >= q.dropAt)) removePlayer(room, p);
    if (!rooms.has(room.code)) return;
    const { race } = room;
    if (room.phase === 'loading') checkProgress(room);
    else if (room.phase === 'countdown') {
      flush(room);
      if (t >= race.startAt) {
        room.phase = 'race';
        race.runnerSeen = t;
        announce(room);
      }
    } else if (room.phase === 'race') {
      flush(room);
      for (const id of racing.expireThrown(race, t)) broadcast(room, { t: 'thrownGone', id });
      const botsDriving = Object.values(race.karts).some((k) => k.bot && k.ms === null);
      if (botsDriving && t - race.runnerSeen > timing.runnerMs) chooseRunner(room, room.runner);
      checkProgress(room);
    } else if (room.phase === 'results' && t >= room.returnAt) toLobby(room);
    else if (room.phase === 'lobby' && t - room.touched > timing.idleMs) dropRoom(room, 'The room was closed: nothing happened for a long while.');
  }

  function tick() {
    const t = now();
    for (const room of [...rooms.values()]) tickRoom(room, t);
    for (const [conn, link] of [...conns]) if (t - link.heard > timing.silentMs) expel(conn, 1001, 'silent');
    if (listDirty) {
      listDirty = false;
      const data = JSON.stringify({ t: 'rooms', rooms: listed() });
      for (const [conn, link] of conns) if (link.listing) send(conn, data);
    }
  }

  return {
    connect, message, disconnect, tick,
    /** Something has to move many times a second. */
    get busy() { return [...rooms.values()].some((r) => BUSY.has(r.phase) && online(r).length); },
    /** When tick() next has something to do, for a host that would rather sleep; null if never. */
    nextDeadline() {
      let next = Infinity;
      for (const room of rooms.values()) {
        for (const p of humans(room)) next = Math.min(next, p.dropAt ?? Infinity, p.hostAt ?? Infinity);
        if (room.phase === 'results') next = Math.min(next, room.returnAt);
        if (room.phase === 'lobby') next = Math.min(next, room.touched + timing.idleMs + 1);
      }
      return next === Infinity ? null : next;
    },
    get size() { return rooms.size; },
    get connections() { return conns.size; },
    room: (code) => rooms.get(code) ?? null,
    snapshot: () => [...rooms.values()],
    /** links: [{ conn, ip, heard }] for the sockets that are still open. */
    restore(saved, links) {
      for (const room of saved) rooms.set(room.code, room);
      for (const { conn, ip, heard } of links) if (connect(conn, ip) && heard) conns.get(conn).heard = heard;
      for (const room of rooms.values()) {
        for (const p of humans(room)) {
          const link = p.conn && conns.get(p.conn);
          if (link) Object.assign(link, { code: room.code, id: p.id });
          else if (p.conn) { p.conn = null; p.dropAt = now() + timing.rejoinMs; }
        }
      }
    },
  };
}
