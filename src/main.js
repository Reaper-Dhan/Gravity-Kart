// The whole program: menus, which map is loaded, and which race is running on it.
import './main.css';
import { TRACKS, TRACK_IDS, getTrack } from './tracks/index.js';
import { createWorld } from './world/index.js';
import { KARTS, PAINTS, loadKarts } from './kart/index.js';
import { createAudio } from './audio/index.js';
import { createNet } from './net/index.js';
import { createUI } from './ui/index.js';
import { createInput } from './input.js';
import { createRace } from './game.js';
import { createShowroom } from './race/showroom.js';
import { rng } from './core/math.js';

const stage = document.getElementById('stage');
const query = new URLSearchParams(location.search);
const BOT_NAMES = ['Marta', 'Okafor', 'Lindqvist', 'Paz', 'Renzo', 'Yuki', 'Dorsey', 'Anwar', 'Ingrid', 'Teo', 'Voss', 'Kamala'];
const INTRO_MS = 6500; // fly-by, then the lights

const ui = createUI(document.getElementById('ui'), { karts: KARTS, paints: PAINTS, tracks: TRACK_IDS.map((id) => TRACKS[id]) });
const { settings } = ui;
const input = createInput();
const audio = createAudio();
const net = createNet();
const autopilot = query.has('autopilot') && ['localhost', '127.0.0.1'].includes(location.hostname); // for tests: a bot drives
const localClock = () => performance.now();

let world = null, race = null, room = null, mode = 'menu', solo = null;
let loading = Promise.resolve(), wanted = 0;

const look = () => ({ kart: settings.kart, paint: settings.paint, number: settings.number });
const best = (id) => settings.bests?.[id] ?? null;
const raceSettings = () => ({ reducedMotion: settings.reducedMotion, fov: settings.fov, camera: settings.camera, motionBlur: settings.motionBlur, best });

// ---- maps ----------------------------------------------------------------------------------------
async function loadWorld(id, { quiet = false } = {}) {
  if (world?.trackId === id) return;
  const ticket = ++wanted;
  if (!quiet) ui.show('loading', { track: id });
  await loading.catch(() => {}); // one map at a time
  if (ticket !== wanted) throw new Error('superseded');
  loading = (async () => {
    const still = world && freeze();
    endRace();
    if (world) { world.dispose(); world.canvas.remove(); world = null; }
    const canvas = document.createElement('canvas'); // a fresh one: the old context goes with its map
    canvas.style.opacity = 0;
    stage.append(canvas);
    const made = await createWorld({ canvas, track: getTrack(id), quality: settings.quality, onProgress: (f) => ui.loading?.(f) });
    made.canvas = canvas; made.trackId = id;
    world = made;
    resize();
    canvas.style.opacity = 1;
    if (still) setTimeout(() => still.remove(), 500);
  })().catch((err) => { stage.replaceChildren(); throw err; });
  await loading;
}

// The old map's last picture stays up while the next map loads: two maps at once would not fit a small GPU.
function freeze() {
  const still = document.createElement('canvas');
  still.width = innerWidth; still.height = innerHeight;
  if (showroom) showroom.frame(0, performance.now() / 1000); else race?.frame(0); // a drawing buffer only lasts until the browser has shown it
  still.getContext('2d').drawImage(world.canvas, 0, 0, still.width, still.height);
  stage.prepend(still);
  return still;
}

function resize() {
  world?.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 2));
}

function endRace() { race?.dispose(); race = null; }

// ---- races ---------------------------------------------------------------------------------------
function field(seed, bots, skill) { // computer drivers, each with their own look
  const roll = rng(seed), names = [...BOT_NAMES].sort(() => roll() - 0.5), paints = PAINTS.filter((p) => p.id !== settings.paint).sort(() => roll() - 0.5);
  return Array.from({ length: bots }, (_, i) => ({
    id: `b${i}`, name: names[i % names.length], kind: 'bot', skill: Math.min(1, Math.max(0.15, skill + (roll() - 0.5) * 0.24)), seed: Math.floor(roll() * 1e9),
    look: { kart: KARTS[Math.floor(roll() * KARTS.length)].id, paint: paints[i % paints.length].id, number: 2 + Math.floor(roll() * 97) },
  }));
}

async function demo(id = settings.track) { // the menus sit over a race that nobody is playing
  mode = 'menu';
  await loadWorld(TRACKS[id] ? id : 'alpine', { quiet: !!world });
  if (mode !== 'menu') return;
  endRace();
  race = createRace({
    world, track: getTrack(world.trackId), audio, ui, input, settings: raceSettings(), clock: localClock, startAt: localClock() + 400, demo: true,
    racers: field(`demo${Date.now()}`, 6, 0.75).map((r, i) => ({ ...r, slot: i })),
  });
  audio.scene('menu');
}

async function startSolo({ track, bots, skill }) {
  mode = 'solo'; solo = { track, bots, skill };
  settings.track = track; settings.save?.();
  await loadWorld(track);
  if (mode !== 'solo') return;
  endRace();
  const others = field(`${track}${Date.now()}`, bots, skill);
  const racers = [...others.map((r, i) => ({ ...r, slot: i })), { id: 'me', name: settings.name, kind: 'me', look: look(), slot: bots, skill: 0.6 }];
  race = createRace({
    world, track: getTrack(track), audio, ui, input, settings: raceSettings(), clock: localClock, startAt: localClock() + INTRO_MS + 3600, racers,
    autopilot,
    onFinish: keepBest, onDone: (rows) => showResults(rows, false),
  });
  audio.scene(track);
  ui.show('race', { track, online: false });
}

function keepBest(ms) {
  const id = race.track.id, was = best(id);
  if (was !== null && was <= ms) return;
  settings.bests = { ...settings.bests, [id]: ms };
  settings.save?.();
}

function showResults(rows, online) { ui.show('results', { rows, track: race.track.id, online, host: !!room && room.host === room.me, best: best(race.track.id) }); }

// ---- online --------------------------------------------------------------------------------------
async function startOnline(info) {
  mode = 'online';
  await loadWorld(info.track);
  if (mode !== 'online' || !room) return;
  endRace();
  net.loaded?.();
  const people = new Map(room.players.map((p) => [p.id, p]));
  const racers = info.grid.filter((id) => people.has(id)).map((id, slot) => {
    const p = people.get(id);
    return { id, name: p.name, look: p.look, kind: p.bot ? 'bot' : id === room.me ? 'me' : 'remote', slot, skill: p.skill ?? 0.7, seed: info.seed + slot };
  });
  race = createRace({
    world, track: getTrack(info.track), audio, ui, input, settings: raceSettings(), clock: () => net.now(), startAt: info.startAt, racers, net,
    autopilot,
    runsBots: () => room?.botRunner === room?.me,
    onFinish: keepBest, onDone: (rows) => showResults(rows, true),
  });
  if (race.me && net.now() > info.startAt + 3000) race.resume(net.remote(room.me, net.now())?.now); // back after a reload
  audio.scene(info.track);
  ui.show('race', { track: info.track, online: true });
}

net.on('status', (s) => ui.status?.(s));
net.on('rooms', (list) => ui.rooms(list));
net.on('room', (r) => {
  const before = room;
  room = r;
  ui.room(r);
  if (!before && ['loading', 'countdown', 'race'].includes(r.phase)) { mode = 'online'; return; } // rejoining or watching: the race event does the rest
  if (!before || (r.phase === 'lobby' && before.phase !== 'lobby')) {
    mode = 'online';
    ui.show('lobby', r);
    audio.scene('menu');
    demoOnline(r.track);
  } else if (r.phase === 'lobby' && before.track !== r.track) demoOnline(r.track);
});
const demoOnline = (id) => demo(id).then(() => {
  if (!room) return;
  mode = 'online';
  if (ui.screen !== 'garage' && ui.screen !== 'settings') ui.show('lobby', room);
}, () => {});
net.on('race', (info) => run(startOnline(info)));
net.on('startAt', (at) => race?.setStart?.(at));
net.on('results', (rows) => ui.results(rows));
net.on('chat', (m) => ui.chat(m));
net.on('error', (e) => { audio.ui('error'); ui.toast(e.message ?? String(e)); });
net.on('kicked', (why) => { room = null; ui.toast(why?.message ?? 'You left the room.'); toMenu(); });

// ---- menus ---------------------------------------------------------------------------------------
function toMenu(screen = 'title') {
  room = null;
  ui.show(screen);
  run(demo());
}

function run(promise) {
  promise.catch((err) => {
    if (err.message === 'superseded') return;
    console.error(err);
    ui.toast('That did not work. Reload the page if it happens again.');
  });
}

let paused = false;
function pause(on) {
  if (!race || mode === 'menu' || race.me?.state.finished) return;
  paused = on;
  race.pause(on && mode === 'solo');
  ui.show(on ? 'pause' : 'race', { track: race.track.id, online: mode === 'online' });
}

ui.on('solo', (o) => run(startSolo(o)));
ui.on('restart', () => { paused = false; run(startSolo(solo)); });
ui.on('resume', () => pause(false));
ui.on('quit', () => { paused = false; if (mode === 'online') net.leave(); toMenu(); });
ui.on('create', (o) => net.create({ name: settings.name, look: look(), ...o }));
ui.on('join', (o) => net.join({ name: settings.name, look: look(), ...o }));
ui.on('quick', () => net.quick({ name: settings.name, look: look() }));
ui.on('rooms', () => { net.connect(); net.listRooms(); });
ui.on('leave', () => { net.leave(); toMenu('online'); });
ui.on('ready', (on) => net.setReady(on));
ui.on('start', () => net.start());
ui.on('rematch', () => net.rematch());
ui.on('room-settings', (o) => net.setRoom(o));
ui.on('kick', (id) => net.kick?.(id));
ui.on('chat', (text) => net.chat(text));
ui.on('look', () => { if (room) net.setLook(look()); showroom?.set(look()); });
ui.on('ui-sound', (name) => audio.ui(name));
ui.on('settings', applySettings);
let previewTimer = 0;
ui.on('track', (id) => { settings.track = id; clearTimeout(previewTimer); previewTimer = setTimeout(() => { if (mode === 'menu') run(demo(id)); }, 350); });

function applySettings() {
  audio.volume('master', settings.master); audio.volume('effects', settings.effects); audio.volume('music', settings.music);
  if (world && settings.quality !== 'auto' && world.quality !== settings.quality) { world.setQuality(settings.quality); resize(); }
}

input.on('pause', () => pause(!paused));
input.on('camera', () => { if (race && mode !== 'menu') { settings.camera = race.camera.next(); settings.save?.(); } });

// ---- garage: the kart stands on the start line with the camera walking round it ------------------
let showroom = null;
ui.on('garage-open', () => {
  if (!world) return;
  endRace();
  showroom?.dispose();
  showroom = createShowroom(world, getTrack(world.trackId), look());
});
ui.on('garage-close', () => {
  showroom?.dispose();
  showroom = null;
  if (room) demoOnline(room.track); else if (mode === 'menu') run(demo());
});

// ---- the loop ------------------------------------------------------------------------------------
let before = performance.now(), refreshed = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - before) / 1000));
  before = now;
  if (!world) return;
  if (showroom) showroom.frame(dt, now / 1000);
  else race?.frame(dt, Math.max(0, performance.now() - now));
  if (mode === 'solo' && ui.screen === 'results' && now - refreshed > 500) { refreshed = now; ui.results(race.rows()); } // bots still coming in
}

addEventListener('resize', resize);
const wake = () => { audio.unlock(); removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); };
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);

async function boot() {
  ui.show('loading', { track: settings.track });
  applySettings();
  await loadKarts();
  requestAnimationFrame(frame);
  if (query.has('solo')) await startSolo({ track: query.get('solo') || settings.track, bots: Number(query.get('bots') ?? 7), skill: Number(query.get('skill') ?? 0.6) });
  else {
    await demo();
    ui.show('title');
    if (query.has('room')) { net.connect(); net.join({ code: query.get('room'), name: settings.name, look: look() }); }
  }
  window.READY = true; // for screenshots and tests
}
window.gravityKart = { get race() { return race; }, get world() { return world; }, get room() { return room; }, net, ui, settings };
run(boot());
