// node tools/online.mjs <url> <out dir> [seconds] [map]  Two real browsers in one online race with bots; compares what each sees.
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
if (!process.env.SHOT_LOCKED) process.exit(spawnSync('flock', ['-w', '600', '/tmp/gravity-kart-gpu.lock', process.execPath, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, SHOT_LOCKED: '1' } }).status ?? 1);
const [url, out, seconds = '20', map = 'mesa'] = process.argv.slice(2);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(page, js, timeout) { // polled from outside, because the page's own policy forbids eval
  const end = Date.now() + timeout;
  while (!(await page.evaluate(js))) { if (Date.now() > end) throw new Error(`timed out: ${js}`); await wait(150); }
}
const browsers = [];
async function player(tag) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  let n = 0;
  page.on('console', (m) => { if (m.type() === 'error' && n++ < 8) console.log(tag, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => { if (n++ < 8) console.log(tag, 'PAGEERROR', e.stack.slice(0, 500)); });
  await page.goto(`${url}/?autopilot`);
  await until(page, 'window.READY', 60000);
  await page.evaluate((name) => { gravityKart.settings.name = name; gravityKart.settings.quality = 'low'; }, tag);
  return page;
}
const look = `({ phase: gravityKart.room?.phase, t: Math.round(gravityKart.race?.time ?? 0), karts: gravityKart.race?.racers.map((r) => [r.name, r.kind, Math.round(r.view.s * 10) / 10, Math.round(r.view.speed * 3.6)]) })`;
try {
  const [a, b] = await Promise.all([player('Ana'), player('Ben')]);
  await a.evaluate((track) => { gravityKart.net.connect(); gravityKart.net.create({ name: 'Ana', look: { kart: 'comet', paint: gravityKart.settings.paint, number: 7 }, track, bots: 3, public: false }); }, map);
  await until(a, 'gravityKart.room?.code', 10000);
  const code = await a.evaluate('gravityKart.room.code');
  await b.evaluate((c) => { gravityKart.net.connect(); gravityKart.net.join({ code: c, name: 'Ben', look: { kart: gravityKart.settings.kart, paint: gravityKart.settings.paint, number: 9 } }); }, code);
  await until(b, 'gravityKart.room?.players.length >= 2', 10000);
  await wait(6000);
  await a.screenshot({ path: `${out}/online-lobby.jpg`, quality: 88 });
  await b.evaluate('gravityKart.net.setReady(true)'); await a.evaluate('gravityKart.net.setReady(true)');
  await wait(300);
  await a.evaluate('gravityKart.net.start()');
  await until(a, 'gravityKart.race?.time > 0 && gravityKart.room.phase === "race"', 60000);
  await wait(Number(seconds) * 1000);
  const [va, vb] = await Promise.all([a.evaluate(look), b.evaluate(look)]);
  console.log(JSON.stringify(va)); console.log(JSON.stringify(vb));
  await a.screenshot({ path: `${out}/online-a.jpg`, quality: 88 }); await b.screenshot({ path: `${out}/online-b.jpg`, quality: 88 });
} finally { await Promise.all(browsers.map((x) => x.close())); }
