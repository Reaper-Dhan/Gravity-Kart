// A made-up clock, a network with latency, jitter and loss-like stalls, and karts that drive themselves
// along a real track. Everything runs in accelerated time: no sleeping, no flakiness.
import { createHub } from '../server/hub.js';
import { createNet } from '../src/net/index.js';
import { rng } from '../src/core/math.js';

export const SERVER_EPOCH = 1_700_000_000_000;

export function createScheduler() {
  let t = 0, order = 0;
  const queue = [];
  const after = (ms, fn) => {
    const item = { at: t + Math.max(0, ms), order: order++, fn };
    let i = queue.length;
    while (i && (queue[i - 1].at > item.at || (queue[i - 1].at === item.at && queue[i - 1].order > item.order))) i--;
    queue.splice(i, 0, item);
    return item;
  };
  return {
    get t() { return t; },
    after,
    cancel(item) { const i = queue.indexOf(item); if (i >= 0) queue.splice(i, 1); },
    every(ms, fn) { const go = () => { fn(); after(ms, go); }; after(ms, go); },
    run(ms) {
      const end = t + ms;
      while (queue.length && queue[0].at <= end) {
        const item = queue.shift();
        t = item.at;
        item.fn();
      }
      t = end;
    },
    /** Runs in small steps until done() or the limit; returns done(). */
    until(done, limit = 60000, step = 20) {
      for (let spent = 0; spent < limit && !done(); spent += step) this.run(step);
      return done();
    },
  };
}

/** A server with its network. `profile` is per direction: latency, jitter (ms), stall (ms) with chance `loss`. */
export function createWorldNet({ seed = 1, limits, timing } = {}) {
  const sched = createScheduler();
  const random = rng(seed);
  const sockets = new Map();
  const hub = createHub({
    now: () => SERVER_EPOCH + sched.t,
    random, limits, timing,
    send(id, data) { sockets.get(id)?.deliver(data); },
    close(id) { sockets.get(id)?.cut(); },
  });
  sched.every(1000 / 15, () => hub.tick());
  let next = 0;

  // TCP: nothing is lost or overtaken; a lost packet holds up everything behind it until it is sent again
  const pipe = (profile) => {
    let last = 0;
    return (fn) => {
      const { latency = 20, jitter = 0, stall = 0, loss = 0 } = profile;
      const at = Math.max(last, sched.t + latency + random() * jitter + (random() < loss ? stall : 0));
      last = at;
      sched.after(at - sched.t, fn);
    };
  };

  function socketClass(profile, ip, refs) {
    return class {
      constructor() {
        const id = `c${next++}`;
        const up = pipe(profile), down = pipe(profile);
        this.readyState = 0;
        this.send = (data) => up(() => { if (sockets.has(id)) hub.message(id, typeof data === 'string' ? data : data.slice()); });
        this.close = () => {
          if (this.readyState === 3) return;
          this.readyState = 3;
          up(() => { sockets.delete(id); hub.disconnect(id); });
          sched.after(0, () => this.onclose?.());
        };
        this.deliver = (data) => down(() => { if (this.readyState === 1) this.onmessage?.({ data: typeof data === 'string' ? data : data.slice().buffer }); });
        this.cut = () => down(() => { if (this.readyState === 3) return; this.readyState = 3; sockets.delete(id); this.onclose?.(); });
        up(() => {
          if (!hub.connect(id, ip)) return this.cut();
          sockets.set(id, this);
          down(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen?.(); } });
        });
        refs.current = this;
      }
    };
  }

  /** A real createNet() wired to this server. Its own clock is offset from the server's, as real ones are. */
  function client({ name = 'p', profile = {}, ip = `10.0.0.${next}`, storage, skew = random() * 1e6 } = {}) {
    const refs = {};
    const store = storage ?? new Map();
    const net = createNet({
      url: 'ws://test/ws',
      env: {
        WebSocket: socketClass(profile, ip, refs),
        now: () => sched.t + skew,
        setTimeout: (fn, ms) => sched.after(ms, fn),
        clearTimeout: (h) => sched.cancel(h),
        storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
      },
    });
    const log = [];
    for (const type of ['status', 'rooms', 'room', 'race', 'startAt', 'runner', 'bag', 'thrown', 'thrownGone', 'finish', 'results', 'chat', 'error', 'kicked']) {
      net.on(type, (data) => log.push({ type, data: structuredClone(data) }));
    }
    return {
      net, log, name, ip, store,
      /** The link dies without a goodbye; the client notices and dials again. */
      cable() { const ws = refs.current; ws.close(); },
      of: (type) => log.filter((e) => e.type === type).map((e) => e.data),
      last: (type) => log.findLast((e) => e.type === type)?.data,
    };
  }

  /** A bare socket for sending things no honest client would. */
  function raw(ip = '6.6.6.6') {
    const id = `raw${next++}`, got = [], state = { closed: null };
    sockets.set(id, { deliver: (d) => got.push(typeof d === 'string' ? JSON.parse(d) : d), cut: () => { state.closed = true; sockets.delete(id); } });
    const accepted = hub.connect(id, ip);
    return {
      id, got, state, accepted,
      send: (m) => hub.message(id, typeof m === 'string' || ArrayBuffer.isView(m) ? m : JSON.stringify(m)),
      drop: () => { sockets.delete(id); hub.disconnect(id); },
      last: (t) => got.findLast((m) => m.t === t),
    };
  }

  return { sched, hub, client, raw, serverNow: () => SERVER_EPOCH + sched.t };
}

/**
 * The truth for one kart: accelerates from its grid slot, weaving gently. t = seconds since GO.
 */
export function driver(track, slot, { top = 30, accel = 3, weave = 1.6, period = 4 } = {}) {
  const grid = track.gridSlot(slot);
  const reach = top / accel;
  const where = (t) => {
    const u = Math.max(0, t);
    const s = grid.s + (u < reach ? 0.5 * accel * u * u : 0.5 * accel * reach * reach + top * (u - reach));
    const ease = Math.min(1, u / 3);
    const d = grid.d * (1 - ease) + ease * (grid.d * 0.3 + weave * Math.sin((u / period) * Math.PI * 2 + slot));
    return { s: Math.min(s, track.length - 1), d };
  };
  const at = (t) => {
    const { s, d } = where(t), f = track.frame(s);
    return { s, d, x: f.x + f.rx * d + f.ux * 0.36, y: f.y + f.ry * d + f.uy * 0.36, z: f.z + f.rz * d + f.uz * 0.36, f };
  };
  return (t) => {
    const p = at(t), q = at(t + 0.01), o = at(t - 0.01);
    const vx = (q.x - o.x) / 0.02, vy = (q.y - o.y) / 0.02, vz = (q.z - o.z) / 0.02;
    const yaw = Math.atan2(vx || p.f.tx, vz || p.f.tz);
    return {
      x: p.x, y: p.y, z: p.z, s: p.s, d: p.d, vx, vy, vz,
      qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), wx: 0, wy: 0, wz: 0,
      speed: (q.s - o.s) / 0.02, steer: 0.1, brake: 0, tuck: 1, push: 0, drift: 0, bags: 1, grounded: 4, air: 0, draft: 0, scrape: 0, scrapeSide: 0, finished: false,
      wheels: [0, 1, 2, 3].map(() => ({ y: 0.01, spin: 0, slip: 0.2, load: 400, contact: true, surface: p.f.surface })),
    };
  };
}

export const look = { kart: 'a', paint: 'red', number: 7 };

/** Host creates a room, the others join it. Returns the clients, in order. */
export function makeRoom(world, count, { bots = 0, track = 'town', isPublic = false, profile } = {}) {
  const clients = Array.from({ length: count }, (_, i) => world.client({ name: `p${i}`, profile, ip: `10.1.0.${i}` }));
  const [host, ...rest] = clients;
  host.net.create({ name: 'p0', look, track, bots, public: isPublic });
  world.sched.until(() => host.net.room);
  const { code } = host.net.room;
  rest.forEach((c, i) => c.net.join({ code, name: `p${i + 1}`, look }));
  world.sched.until(() => clients.every((c) => c.net.room?.players.filter((p) => !p.bot).length === count));
  return clients;
}

/** Start, load, and wait for GO. */
export function startRace(world, clients) {
  clients[0].net.start();
  world.sched.until(() => clients.every((c) => c.net.race));
  for (const c of clients) c.net.loaded();
  world.sched.until(() => clients.every((c) => c.net.room.phase === 'race'), 30000);
}
