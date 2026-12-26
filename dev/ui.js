// Every screen with made-up data. window.screen_(name) switches; ?scene=snow|night|desert|ember picks the backdrop.
import { createUI } from '../src/ui/index.js';
import { createInput } from '../src/input.js';

Object.assign(document.body.style, { margin: '0', overflow: 'hidden', background: '#000' });

// A rough photograph stand-in: sky, ridges and a road, with grain, to test contrast.
const SCENES = {
  snow: ['#9cc3ea', '#f4f7fb', '#dfe8f2', '#c3d2e4', '#f7f9fc', '#b9c2cc'],
  night: ['#04060d', '#141b2c', '#0c101a', '#080b12', '#11141b', '#1d222c'],
  desert: ['#5d86bd', '#f4c98a', '#c4683a', '#98482a', '#d99a62', '#b87a4c'],
  ember: ['#1a0d14', '#c2461f', '#3a1a18', '#1e1112', '#241a19', '#3a2c29'],
};
function backdrop(scene) {
  const canvas = document.getElementById('backdrop'), w = canvas.width = innerWidth, hh = canvas.height = innerHeight;
  Object.assign(canvas.style, { position: 'fixed', inset: '0' });
  const g = canvas.getContext('2d'), [top, low, far, near, ground, road] = SCENES[scene] ?? SCENES.snow;
  const sky = g.createLinearGradient(0, 0, 0, hh * 0.6);
  sky.addColorStop(0, top); sky.addColorStop(1, low);
  g.fillStyle = sky; g.fillRect(0, 0, w, hh);
  const ridge = (base, amp, fill, seed) => {
    g.fillStyle = fill; g.beginPath(); g.moveTo(0, hh);
    for (let x = 0; x <= w + 20; x += 20) g.lineTo(x, hh * (base + amp * Math.sin(x * 0.004 + seed) * Math.sin(x * 0.011 + seed * 2)) + Math.sin(x * 0.13) * 4);
    g.lineTo(w, hh); g.fill();
  };
  ridge(0.44, 0.14, far, 1); ridge(0.56, 0.08, near, 4); ridge(0.66, 0.03, ground, 2);
  g.fillStyle = road; g.beginPath(); g.moveTo(w * 0.47, hh * 0.64); g.lineTo(w * 0.53, hh * 0.64); g.lineTo(w * 0.9, hh); g.lineTo(w * 0.1, hh); g.fill();
  // stand-in kart, where the chase camera puts it
  g.fillStyle = '#7d1f1a'; g.fillRect(w / 2 - hh * 0.07, hh * 0.7, hh * 0.14, hh * 0.08);
  g.fillStyle = '#111'; g.fillRect(w / 2 - hh * 0.095, hh * 0.74, hh * 0.035, hh * 0.07); g.fillRect(w / 2 + hh * 0.06, hh * 0.74, hh * 0.035, hh * 0.07);
  g.beginPath(); g.arc(w / 2, hh * 0.665, hh * 0.035, 0, 7); g.fill();
  for (let i = 0; i < 9000; i++) { g.fillStyle = i % 2 ? '#ffffff14' : '#00000018'; g.fillRect(Math.random() * w, Math.random() * hh, 2, 2); }
}
const query = new URLSearchParams(location.search);
let scene = query.get('scene') ?? 'snow';
backdrop(scene);
addEventListener('resize', () => backdrop(scene));

const karts = [['plank', 'The Plank', 'Ash boards, pram wheels and a leather seat.'], ['bullet', 'Bullet', 'A drop tank that found wheels.'], ['crate', 'Orchard Crate', 'Fruit boxes and confidence.'], ['tube', 'Tube Frame', 'Welded steel, nothing spare.'], ['tub', 'Bathtub', 'Enamelled, heavy-looking, quick.']].map(([id, name, blurb]) => ({ id, name, blurb, stats: {} }));
const paints = [['red', 'Signal red', '#c8261d'], ['orange', 'Marigold', '#ee7a10'], ['yellow', 'Canary', '#f2d40e'], ['green', 'Racing green', '#135c36'], ['lime', 'Lime', '#8fce2b'], ['cyan', 'Glacier', '#27b4d6'], ['blue', 'Cobalt', '#1d4fb8'], ['violet', 'Plum', '#6d2f7c'], ['pink', 'Rose', '#e0558f'], ['white', 'Chalk', '#ecebe6'], ['black', 'Coal', '#17181a'], ['silver', 'Tin', '#9aa1a8']].map(([id, name, color]) => ({ id, name, color }));

try { if (!query.has('howto')) localStorage.setItem('gravity-kart:howto', 'true'); } catch { /* blocked */ }
const input = createInput();
const ui = createUI(document.getElementById('ui'), { karts, paints });

const NAMES = ['Wilhelmina Brand', 'MMMMMMMMMMMMMMMM', 'Ana', 'Jo Okafor', 'Rustbucket Ron', 'Priya', 'Sixteen Letters!', 'Kai'];
const players = NAMES.slice(0, 6).map((name, i) => ({ id: `p${i}`, name, bot: i > 3, look: { kart: 'plank', paint: paints[i].id, number: [7, 23, 99, 4, 51, 12][i] }, ready: i % 2 === 0, online: i !== 3, ping: 24 + i * 9 }));
const room = { code: 'KRXTQ', public: true, host: 'p0', me: 'p0', track: 'alpine', bots: 2, phase: 'lobby', players };
const rooms = [['Wilhelmina Brand', 'alpine', 3, 'lobby'], ['MMMMMMMMMMMMMMMM', 'mesa', 8, 'lobby'], ['Ana', 'town', 5, 'race'], ['Jo Okafor', 'ember', 1, 'lobby']].map(([host, track, n, phase], i) => ({ code: `ABCD${'EFGH'[i]}`, host, track, players: n, max: 8, phase }));
const racers = NAMES.map((name, i) => ({ id: `p${i}`, name, paint: paints[i].id, progress: 0.56 - i * 0.031, me: i === 2, place: i + 1 }));
const hudData = { speed: 21.4, place: 3, total: 8, time: 83450, progress: 0.498, racers, bags: 3, draft: 0.55, tuck: 0.9, air: 0, wrongWay: false, stuck: false, visible: true, slope: 14 };
const rows = NAMES.map((name, i) => ({ id: `p${i}`, name, look: { paint: paints[i].id }, place: i + 1, ms: i === 7 ? null : 158320 + i * i * 410 + i * 1000, progress: i === 7 ? 0.83 : 1, me: i === 2 }));

window.screen_ = (which, extra = {}) => {
  if (which === 'title') ui.show('title');
  else if (which === 'online') { ui.show('online', extra); ui.rooms(rooms); }
  else if (which === 'lobby') {
    ui.show('title');
    ui.room(room);
    ui.show('lobby', { ...room, ...extra });
    ui.chat({ name: 'Ana', text: 'ready when you are' });
    ui.chat({ name: 'MMMMMMMMMMMMMMMM', text: 'one sec, picking a paint for this thing' });
  } else if (which === 'loading') { ui.show('loading', { track: extra.track ?? 'alpine' }); ui.loading(0.62); }
  else if (which === 'results') ui.show('results', { rows, track: 'alpine', online: false, best: 161200 });
  else if (which === 'hud' || which === 'race') {
    ui.show('loading', { track: extra.track ?? 'alpine' });
    ui.show('race', { track: extra.track ?? 'alpine', online: false });
    ui.hud({ ...hudData, ...extra });
    clearInterval(window.ticking);
    window.ticking = setInterval(() => ui.screen === 'race' && ui.hud({ ...hudData, ...extra }), 50);
    ui.tags([{ id: 'p0', name: NAMES[0], x: innerWidth * 0.4, y: innerHeight * 0.58, dist: 14, visible: true, paint: paints[0].id }, { id: 'p1', name: NAMES[1], x: innerWidth * 0.6, y: innerHeight * 0.55, dist: 47, visible: true, paint: paints[1].id }]);
    if (extra.lights !== undefined) ui.countdown(extra.lights);
    if (extra.meter !== undefined) ui.startMeter(extra.meter, extra.grade ?? null);
    if (extra.finished) ui.finish({ ms: 158320, place: 3, best: 161200 });
  } else if (which === 'pause') { window.screen_('hud'); ui.show('pause', { online: false }); }
  else ui.show(which, extra);
};
window.scene_ = (name) => backdrop(scene = name);
window.ui_ = ui;
window.input_ = input;
for (const type of ['solo', 'join', 'quick', 'create', 'start', 'ready', 'resume', 'rematch', 'restart', 'quit', 'leave', 'kick', 'room-settings', 'chat', 'track', 'look', 'rooms']) ui.on(type, (p) => console.log('LOG', type, JSON.stringify(p) ?? ''));
ui.on('resume', () => ui.show('race'));
ui.on('leave', () => window.screen_('online'));
input.on('pause', () => ui.show('pause', { online: false }));

window.screen_(query.get('screen') ?? 'title');
document.fonts.ready.then(() => { window.READY = true; });
