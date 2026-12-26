// Online play, client side. See CONTRACT.md; the additions to it are:
//   loaded()                 call when the map from the 'race' event is ready; a 'startAt' event follows with the real GO time
//   kick(id)                 host
//   rematch(track?)          in results: vote to go again (the host's call ends the vote)
//   finish(ms, id?)          ms since GO; takeBag(bagId, id?), throwBag(bag, id?), hitThrown(thrownId, id?): id is a bot's when I run it
//   remote(id, atMs)         the state to draw, with .now = the same kart extrapolated to atMs for collisions and standings.
//                            Far karts are drawn a little in the past, between real states (adaptive delay); near ones are
//                            drawn at .now, so that what you bump into is what you see.
//   race, room, ping         getters
// 'race' RaceStart.startAt is provisional until the 'startAt' event (the same object is updated).
// Events beyond the contract: 'startAt'(serverMs), 'runner'({runner,mine}), 'error'({code,message}), 'kicked'({message}).
import { getTrack } from '../tracks/index.js';
import { SEND_MS, KEEPALIVE, KEEPALIVE_REPLY } from './shared.js';
import { encodeStates, decodeStates, STATES_UP, STATES_DOWN } from './codec.js';
import { createClock } from './clock.js';
import { createRemoteKart, createDelay } from './interp.js';

const SESSION_KEY = 'gravity-kart:seat';
const BURST = 6; // pings straight after connecting
const PING_RACING_MS = 3000;
const PING_IDLE_MS = 30000;
const KEEPALIVE_MS = 15000;
const NEAR = 12, FAR = 40; // m from my kart: drawn at the present inside NEAR, fully in the past beyond FAR
const DEAD_MS = 8000; // a ping unanswered this long means the link is gone
const MAX_BACKOFF_MS = 5000;

function browserEnv() {
  let storage = null;
  try { storage = globalThis.sessionStorage ?? null; } catch { /* blocked */ }
  return {
    WebSocket: globalThis.WebSocket,
    now: () => performance.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (h) => globalThis.clearTimeout(h),
    storage,
  };
}

function defaultUrl() {
  const url = new URL('ws', globalThis.document.baseURI); // the game may live in a folder of a larger site
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = url.hash = '';
  return url.href;
}

export function createNet(options = {}) {
  const env = { ...browserEnv(), ...options.env };
  const listeners = new Map();
  const clock = createClock(env.now);
  let socket = null, address = options.url ?? null, status = 'offline', wanted = null;
  let attempts = 0, retry = null, beat = null, waiting = 0, nextPing = 0, nextKeep = 0, pings = 0;
  let session = null, room = null, race = null, browsing = false, pendingEnter = null;
  let track = null, delay = createDelay(), sentAt = -Infinity, lastSent = [];
  const karts = new Map();
  const heard = new Set(); // chat lines already passed on: the history is sent again after a reconnect

  try {
    const saved = JSON.parse(env.storage?.getItem(SESSION_KEY) ?? 'null');
    if (typeof saved?.code === 'string' && typeof saved?.token === 'string') session = saved;
  } catch { /* nothing usable stored */ }
  function remember(next) {
    session = next;
    try {
      if (next) env.storage?.setItem(SESSION_KEY, JSON.stringify(next));
      else env.storage?.removeItem(SESSION_KEY);
    } catch { /* private mode: memory only */ }
  }

  function emit(type, payload) {
    for (const fn of [...(listeners.get(type) ?? [])]) {
      try { fn(payload); } catch (err) { console.error(err); }
    }
  }
  function setStatus(next) {
    if (status === next) return;
    status = next;
    emit('status', next);
  }

  const open = () => socket?.readyState === 1;
  const raw = (message) => { if (open()) socket.send(typeof message === 'string' || ArrayBuffer.isView(message) ? message : JSON.stringify(message)); };

  function forgetRoom() {
    remember(null);
    room = race = null;
    karts.clear();
    heard.clear();
  }

  // returns false for the race we already have, which is sent again after a reconnect
  function setRace(next) {
    if (race && race.seed === next.seed && race.track === next.track) {
      if (race.startAt !== next.startAt) startAt(next.startAt);
      return false;
    }
    race = { track: next.track, seed: next.seed, startAt: next.startAt, grid: next.grid };
    track = getTrack(next.track);
    karts.clear();
    delay = createDelay();
    sentAt = -Infinity;
    lastSent = [];
    return true;
  }
  function startAt(at) {
    race.startAt = at;
    emit('startAt', at);
  }

  function receiveStates(data) {
    const message = decodeStates(data);
    if (!message || message.type !== STATES_DOWN || !race) return;
    let lateness = null;
    for (const s of message.records) {
      let kart = karts.get(s.id);
      if (!kart) karts.set(s.id, (kart = createRemoteKart(track)));
      kart.push(s);
      lateness = Math.max(lateness ?? -Infinity, clock.now() - race.startAt - s.t);
    }
    if (lateness !== null) delay.arrived(lateness);
  }

  function receive(data) {
    if (typeof data !== 'string') return receiveStates(data);
    if (data === KEEPALIVE_REPLY) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    switch (m.t) {
      case 'pong':
        waiting = 0;
        clock.sample(m.c, m.s, env.now());
        if (++pings < BURST) env.setTimeout(ping, 120);
        break;
      case 'rooms': emit('rooms', m.rooms); break;
      case 'room': {
        const was = room?.botRunner;
        room = m.room;
        remember({ code: room.code, token: m.token });
        pendingEnter = null;
        if (room.phase === 'lobby') { race = null; karts.clear(); }
        emit('room', room);
        if (race && was !== room.botRunner) emit('runner', { runner: room.botRunner, mine: room.botRunner === room.me });
        break;
      }
      case 'race':
        if (setRace(m.race)) emit('race', race);
        break;
      case 'startAt':
        if (race) startAt(m.at);
        break;
      case 'runner':
        if (!room) break;
        room.botRunner = m.id;
        emit('runner', { runner: m.id, mine: m.id === room.me });
        break;
      case 'chat': {
        const { t, ...line } = m, key = `${line.at}:${line.from}:${line.text}`;
        if (heard.has(key)) break;
        heard.add(key);
        emit('chat', line);
        break;
      }
      case 'bag': case 'thrown': case 'thrownGone': case 'finish': case 'results': {
        const { t, ...rest } = m;
        emit(t, t === 'results' ? rest.rows.map((r) => ({ ...r, me: r.id === room?.me })) : rest);
        break;
      }
      case 'kicked': forgetRoom(); emit('kicked', { message: m.reason }); break;
      case 'error':
        if (m.code === 'gone') forgetRoom(); // the seat we tried to reclaim is not there any more
        pendingEnter = null;
        emit('error', { code: m.code, message: m.message });
        break;
    }
  }

  function ping() {
    if (!open()) return;
    nextPing = env.now() + (pings < BURST ? PING_RACING_MS : race ? PING_RACING_MS : PING_IDLE_MS);
    if (!waiting) waiting = env.now();
    raw({ t: 'ping', c: env.now(), rtt: Math.round(clock.rtt) });
  }

  function heartbeat() {
    beat = env.setTimeout(heartbeat, 1000);
    const t = env.now();
    if (waiting && t - waiting > DEAD_MS) return drop();
    if (t >= nextPing) ping();
    if (t >= nextKeep) { nextKeep = t + KEEPALIVE_MS; raw(KEEPALIVE); }
  }

  function dial() {
    retry = null;
    let ws;
    try {
      ws = new env.WebSocket(address);
    } catch (err) {
      console.error(err);
      return lost();
    }
    socket = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (ws !== socket) return;
      attempts = waiting = pings = nextPing = 0;
      nextKeep = env.now() + KEEPALIVE_MS;
      if (pendingEnter) raw(pendingEnter);
      else if (session) raw({ t: 'rejoin', code: session.code, token: session.token });
      if (browsing) raw({ t: 'list' });
      setStatus('online');
      heartbeat();
    };
    ws.onmessage = (event) => { if (ws === socket) receive(event.data); };
    ws.onerror = () => {}; // 'close' follows
    ws.onclose = () => { if (ws === socket) lost(); };
  }

  function lost() {
    env.clearTimeout(beat);
    socket = null;
    if (!wanted) return;
    setStatus('reconnecting');
    retry = env.setTimeout(dial, Math.min(MAX_BACKOFF_MS, 400 * 2 ** attempts++));
  }
  function drop() { // do not wait for a close handshake that a dead link will never finish
    const dead = socket;
    lost();
    try { dead?.close(); } catch { /* already gone */ }
  }

  function enter(message) {
    const had = !!session;
    forgetRoom();
    pendingEnter = message;
    if (had) raw({ t: 'leave' });
    raw(message);
    if (!wanted) api.connect();
  }

  const me = () => room?.me;
  function sendRecords(list) {
    if (!race || !open()) return;
    const t = clock.now() - race.startAt;
    raw(encodeStates(STATES_UP, list.map(({ id, state }) => ({ id, t, state }))));
  }

  // how much of the interpolation delay a kart this far from mine is drawn with
  function lag(there) {
    const mine = lastSent.find((k) => k.id === me())?.state;
    if (!mine || !there) return 1;
    return Math.max(0, Math.min(1, (Math.hypot(there.x - mine.x, there.y - mine.y, there.z - mine.z) - NEAR) / (FAR - NEAR)));
  }

  function remote(id, atMs = clock.now()) {
    const kart = karts.get(id);
    if (!kart || !race) return null;
    const t = atMs - race.startAt;
    const now = kart.present(t);
    const drawn = kart.delayed(t - delay.at(t) * lag(now));
    drawn.now = now;
    return drawn;
  }

  const api = {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    connect() {
      if (wanted) return;
      wanted = true;
      address ??= defaultUrl();
      setStatus('connecting');
      dial();
    },
    // Stops reconnecting. The seat token stays, so a reload can still come back within the minute.
    close() {
      wanted = null;
      env.clearTimeout(retry);
      env.clearTimeout(beat);
      socket?.close();
      socket = null;
      setStatus('offline');
    },
    get status() { return status; },
    get room() { return room; },
    get race() { return race; },
    get ping() { return clock.rtt; },

    listRooms() { browsing = true; raw({ t: 'list' }); },
    create({ name, look, track: id, bots = 0, public: open_ = false }) { enter({ t: 'create', name, look, track: id, bots, public: open_ }); },
    join({ code, name, look }) { enter({ t: 'join', code: String(code).trim().toUpperCase(), name, look }); },
    quick({ name, look }) { enter({ t: 'quick', name, look }); },
    leave() {
      pendingEnter = null;
      raw({ t: 'leave' });
      forgetRoom();
    },
    setLook(look) { raw({ t: 'look', look }); },
    setReady(ready) { raw({ t: 'ready', ready: !!ready }); },
    setRoom({ track: id, bots, public: open_ }) { raw({ t: 'set', track: id, bots, public: open_ }); },
    kick(id) { raw({ t: 'kick', id }); },
    start() { raw({ t: 'start' }); },
    loaded() { raw({ t: 'loaded' }); },
    rematch(id) { raw({ t: 'rematch', track: id }); },
    chat(text) { raw({ t: 'chat', text: String(text).slice(0, 400) }); },

    now: () => clock.now(),
    sendStates(list) {
      lastSent = list;
      const t = env.now();
      if (t - sentAt < SEND_MS - 5) return; // a frame early is better than a frame late
      sentAt = t;
      sendRecords(list);
    },
    remote,
    takeBag(bag, id = me()) { raw({ t: 'take', bag, id }); },
    throwBag({ x, y, z, vx, vy, vz, s, d }, id = me()) { raw({ t: 'throw', id, x, y, z, vx, vy, vz, s, d }); },
    hitThrown(thrown, id = me()) { raw({ t: 'hit', thrown, id }); },
    finish(ms, id = me()) {
      sendRecords(lastSent); // the server must have seen the kart at the line before it accepts the time
      raw({ t: 'finish', ms: Math.round(ms), id });
    },
  };
  return api;
}
