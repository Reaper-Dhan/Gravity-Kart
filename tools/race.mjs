// node tools/race.mjs <map> <out dir> [url]  A whole autopilot race on the built game: errors, frame times and a contact sheet of pictures.
import { chromium } from 'playwright-core';
const [map, out, url = 'http://127.0.0.1:8791'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = new Map();
  const note = (text) => errors.set(text.slice(0, 300), (errors.get(text.slice(0, 300)) ?? 0) + 1);
  page.on('console', (m) => { if (m.type() === 'error') note(m.text()); });
  page.on('pageerror', (e) => note(`PAGEERROR ${e.stack}`));
  const began = Date.now();
  await page.goto(`${url}/?solo=${map}&bots=7&autopilot`);
  while (!(await page.evaluate('window.READY'))) { if (Date.now() - began > 60000) throw new Error('never ready'); await page.waitForTimeout(100); }
  console.log(map, 'ready after', Date.now() - began, 'ms');
  await page.evaluate(() => { window.gaps = []; let last = performance.now(); const f = (t) => { gaps.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  let n = 0;
  const stats = [];
  for (;;) {
    await page.screenshot({ path: `${out}/${map}-full-${String(n++).padStart(2, '0')}.jpg`, quality: 85 });
    const now = await page.evaluate(() => ({ screen: gravityKart.ui.screen, s: Math.round(gravityKart.race.me.state.s), kmh: Math.round(gravityKart.race.me.state.speed * 3.6), ...gravityKart.world.stats() }));
    stats.push(now);
    if (now.screen === 'results' || n > 24) break;
    await page.waitForTimeout(10000);
  }
  const frames = await page.evaluate(() => { const g = gaps.slice(120).sort((a, b) => a - b); return { mean: g.reduce((a, b) => a + b, 0) / g.length, p50: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], p99: g[Math.floor(g.length * 0.99)], worst: g.at(-1) }; });
  console.log(map, JSON.stringify(Object.fromEntries(Object.entries(frames).map(([k, v]) => [k, +v.toFixed(1)]))));
  console.log(map, 'scale', stats.map((q) => q.scale.toFixed(2)).join(' '), '| calls', stats.map((q) => q.calls).join(' '), '| kmh', stats.map((q) => q.kmh).join(' '));
  console.log(map, 'result', await page.evaluate(() => gravityKart.race.rows().map((r) => `${r.place} ${r.name} ${r.ms === null ? '-' : (r.ms / 1000).toFixed(1)}`).join(', ')));
  for (const [text, count] of errors) console.log(map, 'ERROR x', count, text);
} finally { await browser.close(); }
