// Gravity Kart on Cloudflare: a Worker serves the game under /gravity-kart/ and hands its ws to one Durable
// Object, the Paddock, which runs the same rooms as the Node server.
//
// Cost: sockets are accepted through the hibernation API and keepalives are answered without waking the
// object, so an idle lobby costs next to nothing. A timer runs only while a race is on. Rooms are stored on
// each change so that a woken object finds them again.
import { DurableObject } from 'cloudflare:workers';
import { MAX_PAYLOAD, KEEPALIVE, KEEPALIVE_REPLY } from '../src/net/shared.js';
import { createHub } from './hub.js';
import { TIMING } from './config.js';

const HOME = '/gravity-kart/'; // the games site gives each game a folder

const sameOrigin = (request) => {
  const origin = request.headers.get('Origin');
  if (origin === null) return true; // not a browser; it could forge any value anyway
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // the route also matches /gravity-kart without the slash, where relative URLs would break
    if (url.pathname === '/' || url.pathname === HOME.slice(0, -1)) return Response.redirect(`${url.origin}${HOME}${url.search}`, 302);
    if (url.pathname !== `${HOME}ws`) return env.ASSETS.fetch(request);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });
    return env.PADDOCK.getByName('main').fetch(request);
  },
};

export class Paddock extends DurableObject {
  sockets = new Map(); // id -> WebSocket
  timer = null;
  saved = '';

  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(KEEPALIVE, KEEPALIVE_REPLY));
    this.hub = createHub({
      send: (id, data) => {
        try { this.sockets.get(id)?.send(data); } catch { /* its close event does the rest */ }
      },
      close: (id, code, reason) => {
        try { this.sockets.get(id)?.close(code, reason); } catch { /* already closed */ }
        this.sockets.delete(id);
      },
    });
    ctx.blockConcurrencyWhile(async () => {
      const links = ctx.getWebSockets().map((ws) => {
        const { id, ip, at } = ws.deserializeAttachment();
        this.sockets.set(id, ws);
        return { conn: id, ip, heard: ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? at };
      });
      this.saved = (await ctx.storage.get('rooms')) ?? '';
      this.hub.restore(this.saved ? JSON.parse(this.saved) : [], links);
    });
  }

  // keepalives never reach the hub, so hand it the recent ones before it looks for silent sockets
  tick() {
    for (const [id, ws] of this.sockets) {
      const at = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      if (at && Date.now() - at.getTime() < TIMING.silentMs / 2) this.hub.message(id, KEEPALIVE);
    }
    this.hub.tick();
  }

  // Run fast while racing; otherwise sleep until the next deadline.
  async settle() {
    if (this.hub.busy) {
      this.timer ??= setInterval(() => {
        this.hub.tick();
        if (!this.hub.busy) this.settle();
      }, TIMING.tickMs);
      return;
    }
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    this.hub.tick(); // sends the room list if it changed
    const rooms = this.hub.size ? JSON.stringify(this.hub.snapshot()) : '';
    if (rooms !== this.saved) {
      this.saved = rooms;
      await this.ctx.storage.put('rooms', rooms);
    }
    const next = Math.min(this.hub.nextDeadline() ?? Infinity, this.sockets.size ? Date.now() + TIMING.silentMs : Infinity);
    if (next !== Infinity) await this.ctx.storage.setAlarm(Math.max(Date.now() + 50, next));
  }

  async alarm() {
    this.tick();
    await this.settle();
  }

  async fetch(request) {
    const ip = request.headers.get('CF-Connecting-IP') ?? '?';
    const id = crypto.randomUUID();
    if (!this.hub.connect(id, ip)) return new Response('Full', { status: 503 });
    const [client, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment({ id, ip, at: Date.now() });
    this.sockets.set(id, socket);
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    const { id } = ws.deserializeAttachment();
    try {
      if (typeof data !== 'string' && data.byteLength > MAX_PAYLOAD) return ws.close(1009, 'message too big');
      this.hub.message(id, typeof data === 'string' ? data : new Uint8Array(data));
    } catch (err) {
      console.error('Message handling failed:', err);
    }
    // while the race timer runs there is nothing to store or schedule for a state packet
    if (this.timer === null || !this.hub.busy) await this.settle();
  }

  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }

  async gone(ws) {
    const { id } = ws.deserializeAttachment();
    this.sockets.delete(id);
    this.hub.disconnect(id);
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    await this.settle();
  }
}
