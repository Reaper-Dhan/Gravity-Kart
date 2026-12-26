// Take screenshots of a page in a real GPU-backed headless Chrome. One runs at a time (a lock), so parallel work does not fight over the GPU.
//   node tools/shot.mjs <url> <out.png> [--wait=<js expression, default window.READY>] [--eval=<js before the shot>] [--size=1600x900] [--delay=ms] [--fps] [--timeout=ms]
// Repeat pairs by separating with "--": the page is kept and --eval runs before each shot: node tools/shot.mjs URL a.png --eval="go(1)" -- b.png --eval="go(2)"
import { execFileSync, spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

if (!process.env.SHOT_LOCKED) {
  const r = spawnSync('flock', ['-w', '900', '/tmp/gravity-kart-gpu.lock', process.execPath, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, SHOT_LOCKED: '1' } });
  process.exit(r.status ?? 1);
}
const groups = [[]];
for (const a of process.argv.slice(2)) a === '--' ? groups.push([]) : groups.at(-1).push(a);
const opt = (list, name, or) => { const v = list.find((a) => a === `--${name}` || a.startsWith(`--${name}=`)); return v === undefined ? or : v.includes('=') ? v.slice(v.indexOf('=') + 1) : true; };
const url = groups[0].shift();
const [w, h] = String(opt(groups[0], 'size', '1600x900')).split('x').map(Number);
const timeout = Number(opt(groups[0], 'timeout', 120000));
export const GPU_ARGS = ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: GPU_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  let shown = 0;
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning' || m.text().startsWith('LOG')) && shown++ < 40) console.log(`[${m.type()}] ${m.text().slice(0, 600)}`); });
  page.on('pageerror', (e) => console.log(`[pageerror] ${e.stack?.slice(0, 1200) ?? e}`));
  await page.goto(url, { timeout });
  await page.waitForFunction(String(opt(groups[0], 'wait', 'window.READY')), null, { timeout, polling: 200 });
  for (const g of groups) {
    const js = opt(g, 'eval');
    if (js) { const v = await page.evaluate(js); if (v !== undefined) console.log(JSON.stringify(v)); }
    await page.waitForTimeout(Number(opt(g, 'delay', 600)));
    if (opt(g, 'fps')) console.log('fps', await page.evaluate(() => new Promise((ok) => { let n = 0; const t = performance.now(); const f = () => { n++; const d = performance.now() - t; d > 3000 ? ok((n / d * 1000).toFixed(1)) : requestAnimationFrame(f); }; f(); })));
    const out = g.find((a) => !a.startsWith('--'));
    if (out) { await page.screenshot({ path: out, quality: out.endsWith(".jpg") ? 88 : undefined }); console.log('saved', out); }
  }
} finally { await browser.close(); }
