// Gravity Kart server: serves dist/ and runs the rooms at /ws.
import http from 'node:http';
import os from 'node:os';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { MAX_PAYLOAD } from '../src/net/shared.js';
import { createHub } from './hub.js';
import { LIMITS, TIMING } from './config.js';
import { staticHandler } from './static.js';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const STALE_BYTES = 32 << 10; // queued on a socket beyond this, fresh states are dropped rather than queued

// Browsers always send Origin on a WebSocket: it must be the page this server is serving.
function originAllowed(req, allowed) {
  const { origin, host } = req.headers;
  if (origin === undefined) return true; // not a browser; it could forge any value anyway
  if (allowed.includes(origin)) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === String(host).toLowerCase();
  } catch {
    return false;
  }
}

export async function startServer({ port = 8791, host = '0.0.0.0', dist = DIST, limits: limitOver, timing: timingOver, allowedOrigins = [] } = {}) {
  const limits = { ...LIMITS, ...limitOver }, timing = { ...TIMING, ...timingOver };
  const sockets = new Map();
  const hub = createHub({
    limits, timing,
    send(id, data, droppable) {
      const ws = sockets.get(id);
      if (!ws || ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > 1 << 20) return ws.terminate(); // reader has stalled for good
      if (droppable && ws.bufferedAmount > STALE_BYTES) return;
      ws.send(data);
    },
    close(id, code, reason) { sockets.get(id)?.close(code, reason); },
  });

  const server = http.createServer(staticHandler(dist));
  server.maxConnections = limits.maxConnections * 4;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  const reject = (socket, status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if ((req.url ?? '').split('?')[0] !== '/ws') return reject(socket, '404 Not Found');
    if (!originAllowed(req, allowedOrigins)) return reject(socket, '403 Forbidden');
    const id = randomUUID();
    if (!hub.connect(id, req.socket.remoteAddress ?? '?')) return reject(socket, '503 Service Unavailable');
    socket.once('close', () => { if (!sockets.has(id)) hub.disconnect(id); }); // a handshake that failed
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(id, ws);
      ws.on('error', () => {}); // oversized or broken frames; 'close' follows
      ws.on('message', (data, isBinary) => {
        try {
          hub.message(id, isBinary ? data : data.toString());
        } catch (err) {
          console.error('Message handling failed:', err);
        }
      });
      ws.on('close', () => {
        sockets.delete(id);
        hub.disconnect(id);
      });
    });
  });

  // one steady tick: state batches and every deadline
  const timer = setInterval(() => {
    try {
      hub.tick();
    } catch (err) {
      console.error('Tick failed:', err);
    }
  }, timing.tickMs);

  await new Promise((resolve, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      server.off('error', fail);
      resolve();
    });
  });

  return {
    port: server.address().port,
    hub,
    async close() {
      clearInterval(timer);
      for (const ws of wss.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function main() {
  const port = Number(process.env.PORT || 8791);
  const host = process.env.HOST || '0.0.0.0';
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  let app;
  try {
    app = await startServer({ port, host, allowedOrigins });
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another number.` : err.message);
    process.exit(1);
  }
  console.log(`Gravity Kart server\n  This machine: http://localhost:${app.port}`);
  if (host === '0.0.0.0') {
    for (const i of Object.values(os.networkInterfaces()).flat()) if (i && i.family === 'IPv4' && !i.internal) console.log(`  Same network: http://${i.address}:${app.port}`);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => process.exit(0)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
