import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { createNet } from '../src/net/index.js';

const get = (port, url, headers = {}) => new Promise((resolve, reject) => {
  http.get({ port, path: url, headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject);
});

test('the Node server: files, ranges, compression, policy, origin check, and a real client', async (t) => {
  const dist = await mkdtemp(path.join(tmpdir(), 'kart-'));
  await mkdir(path.join(dist, 'assets'));
  await writeFile(path.join(dist, 'index.html'), '<!doctype html><title>k</title>');
  await writeFile(path.join(dist, 'assets', 'index-Ab12_cd9.js'), 'export const x = 1;\n'.repeat(500));
  await writeFile(path.join(dist, 'assets', 'song.mp3'), Buffer.from('0123456789'));
  const app = await startServer({ port: 0, host: '127.0.0.1', dist });
  t.after(async () => { await app.close(); await rm(dist, { recursive: true, force: true }); });

  const page = await get(app.port, '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /script-src 'self';/);
  assert.doesNotMatch(page.headers['content-security-policy'], /unsafe-eval|script-src[^;]*unsafe-inline/);
  const js = await get(app.port, '/assets/index-Ab12_cd9.js', { 'accept-encoding': 'br, gzip' });
  assert.equal(js.headers['content-encoding'], 'br');
  assert.match(js.headers['cache-control'], /immutable/);
  assert.ok(js.body.length < 200);
  assert.equal((await get(app.port, '/assets/index-Ab12_cd9.js', { 'if-none-match': js.headers.etag, 'accept-encoding': 'br' })).status, 304);
  const range = await get(app.port, '/assets/song.mp3', { range: 'bytes=2-5' });
  assert.deepEqual([range.status, String(range.body), range.headers['content-range'], range.headers['content-type']], [206, '2345', 'bytes 2-5/10', 'audio/mpeg']);
  assert.equal(String((await get(app.port, '/assets/song.mp3', { range: 'bytes=-3' })).body), '789');
  assert.equal((await get(app.port, '/assets/song.mp3', { range: 'bytes=50-' })).status, 416);
  assert.equal((await get(app.port, '/assets/song.mp3')).headers['cache-control'], 'no-cache');
  for (const bad of ['/../package.json', '/%2e%2e/%2e%2e/etc/passwd', '/.env', '/nope']) assert.equal((await get(app.port, bad)).status, 404, bad);

  const refused = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { origin: 'https://evil.example' });
  const [error] = await once(refused, 'error');
  assert.match(error.message, /403/);

  const net = createNet({ url: `ws://127.0.0.1:${app.port}/ws`, env: { WebSocket, storage: null } });
  t.after(() => net.close());
  const room = new Promise((resolve) => net.on('room', resolve));
  net.create({ name: 'real', look: { kart: 'a', paint: 'b', number: 3 }, track: 'town', bots: 2 });
  assert.equal((await room).players.length, 3);
});
