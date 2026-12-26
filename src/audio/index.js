// All sound: kart voices, impacts, ambience, reverb, music and interface, under one limiter.
import { getTrack, TRACK_IDS } from '../tracks/index.js';
import { EDGES } from '../core/track.js';
import { clamp, smooth } from '../core/math.js';
import { createBank } from './bank.js';
import { createSynth } from './synth.js';
import { createVoice, ease } from './voice.js';

const ECHO = { tunnel: 0.55, tube: 0.65, gallery: 0.3, arcade: 0.25 };
const AMBIENCE = { alpine: ['amb_alpine', 0.55], skydeck: ['amb_alpine', 0.5], mesa: ['amb_mesa', 0.6], town: ['amb_town', 0.6], ember: ['amb_ember', 0.7], menu: ['amb_alpine', 0.25] };
const SFX = ['wind', 'roll_asphalt', 'roll_cobble', 'roll_dirt', 'roll_wood', 'roll_metal', 'wet', 'rattle', 'freewheel', 'skid', 'scrape', 'brake', 'push1', 'push2', 'push3', 'crash_small', 'crash_med', 'crash_big', 'wood1', 'wood2', 'straw1', 'straw2', 'metal1', 'metal2', 'sandbag', 'thud1', 'thud2', 'horn1', 'horn2', 'go', 'cheer', 'crowd', 'ui_move', 'ui_select', 'ui_back', 'ui_ready', 'ui_error', 'ui_join', 'ui_leave', 'ui_beep', 'ui_up', 'ui_down', 'ui_final', 'ui_win', 'ui_bag'];
const UI = { move: ['ui_move', 0.35], select: ['ui_select', 0.6], back: ['ui_back', 0.5], ready: ['ui_ready', 0.6], error: ['ui_error', 0.6], join: ['ui_join', 0.5], leave: ['ui_leave', 0.5], countdown: ['ui_beep', 0.8], go: ['go', 0.9], 'position-up': ['ui_up', 0.45], 'position-down': ['ui_down', 0.45], final: ['ui_final', 0.7], win: ['ui_win', 0.8], bag: ['ui_bag', 0.7] };

// The context is created at once but stays silent until unlock(); pass one in to render offline.
export function createAudio({ context } = {}) {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const ctx = context ?? new Context({ latencyHint: 'interactive' });
  const bank = createBank(ctx);
  const made = [];
  const node = (n, to) => { made.push(n); if (to) n.connect(to); return n; };
  const gain = (to, value = 1) => { const g = node(ctx.createGain(), to); g.gain.value = value; return g; };

  const limiter = node(ctx.createDynamicsCompressor(), ctx.destination);
  limiter.threshold.value = -9; limiter.knee.value = 4; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.18;
  const master = gain(limiter, 0.8);
  const effects = gain(master), music = gain(master, 0.55), duck = gain(music);
  const world = gain(effects), interfaceBus = gain(effects), ambience = gain(effects);
  const karts = gain(world);
  const synth = createSynth(ctx, karts);

  // reverb: an impulse of decaying noise
  const echo = gain(null, 0);
  const convolver = node(ctx.createConvolver(), gain(world, 0.9));
  const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = impulse.getChannelData(c);
    let low = 0;
    for (let i = 0; i < d.length; i++) { low += (Math.random() * 2 - 1 - low) * 0.45; d[i] = low * Math.exp((-i / ctx.sampleRate) * 4.2) * (i > ctx.sampleRate * 0.012 ? 1 : 0); }
  }
  convolver.buffer = impulse;
  karts.connect(echo); // joined to the reverb only where there is an echo: it costs as much as all karts together
  let echoing = false, dry = 0;
  const reverb = {};

  const voices = new Map();
  const ear = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0 };
  const frame = {};
  const beds = {}; // name -> { src, g }
  let scene = null, track = null, tune = null, progress = 0, leadS = 0, final = false, paused = false;
  let ready = false;
  for (const name of SFX) bank.load(name);

  function fadeOut(part, time = 1.2) {
    if (!part) return;
    part.g.gain.cancelScheduledValues(ctx.currentTime);
    part.g.gain.setTargetAtTime(0, ctx.currentTime, time / 4);
    part.src.stop(ctx.currentTime + time * 1.5);
    part.src.onended = () => { part.src.disconnect(); part.g.disconnect(); };
  }

  // starts a loop under its own fader once its file has arrived
  function bed(name, out, level, when) {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(out);
    const src = bank.loop(name, g, when);
    if (!src) return null;
    g.gain.setTargetAtTime(level, ctx.currentTime, 0.4);
    return { src, g, level };
  }

  function stopBeds() {
    for (const key in beds) { fadeOut(beds[key]); delete beds[key]; }
  }

  // called often: starts whatever the scene still lacks
  function settle() {
    if (!tune) return;
    const want = AMBIENCE[scene];
    if (!beds.ambience && want) beds.ambience = bed(want[0], ambience, want[1]);
    if (!beds.music && bank.has(tune) && (scene === 'menu' || bank.has(`${tune}_fire`))) {
      const when = ctx.currentTime + 0.05; // both layers on the same sample
      beds.music = bed(tune, duck, 0.8, when);
      if (scene !== 'menu') beds.fire = bed(`${tune}_fire`, duck, 0, when);
    }
    if (!beds.crowd && track) beds.crowd = bed('crowd', world, 0);
    if (!beds.lava && scene === 'ember') beds.lava = bed('lava', ambience, 0.35);
  }

  function setScene(next) {
    if (next === scene) return;
    scene = next;
    stopBeds();
    for (const v of voices.values()) v.dispose();
    voices.clear();
    synth.hush();
    progress = leadS = 0;
    final = false;
    track = TRACK_IDS.includes(next) ? getTrack(next) : null;
    karts.gain.setTargetAtTime(track ? 1 : 0.18, ctx.currentTime, 0.1);
    tune = next ? `music_${track?.def.sounds ?? next}` : null; // a map may borrow another's music
    if (!tune) return;
    bank.load(tune);
    if (next !== 'menu') bank.load(`${tune}_fire`);
    bank.load(AMBIENCE[next]?.[0] ?? 'amb_alpine');
    bank.load('crowd');
    if (next === 'ember') bank.load('lava');
  }

  function voice(id) {
    let v = voices.get(id);
    if (!v) voices.set(id, (v = createVoice(ctx, bank, karts)));
    return v;
  }

  // loudness of something at a kart, for events of karts other than the player's
  const near = (s) => { const d = Math.hypot(s.x - ear.x, s.y - ear.y, s.z - ear.z); return d < 8 ? 1 : d > 80 ? 0 : (8 / d) * smooth(80, 50, d); };
  const pick = (name, n) => `${name}${1 + (Math.random() * n | 0)}`;
  const vary = () => 0.9 + Math.random() * 0.2;

  function play(name, s, level, rate = vary()) {
    const d = Math.hypot(s.x - ear.x, s.y - ear.y, s.z - ear.z);
    const pan = d > 0.5 ? clamp(((s.x - ear.x) * ear.rx + (s.y - ear.y) * ear.ry + (s.z - ear.z) * ear.rz) / d, -1, 1) * 0.7 : 0;
    bank.shot(name, karts, level * near(s), rate, pan);
  }

  // impacts: forces are speeds in m/s
  function impact(s, e) {
    if (e.type === 'hit') {
      const k = smooth(0.5, 10, e.force);
      play(e.force > 7 ? 'crash_big' : e.force > 3 ? 'crash_med' : 'crash_small', s, 0.35 + k * 0.65);
      track?.frame(s.s, frame);
      const edge = track ? (e.side > 0 ? frame.right : frame.left) : 'fence';
      if (edge === 'bales') play(pick('straw', 2), s, 0.5 + k * 0.5);
      else if (edge === 'fence') play(pick('wood', 2), s, 0.4 + k * 0.6);
      else if (edge === 'rail') play(pick('metal', 2), s, 0.35 + k * 0.55);
      else if (EDGES[edge]?.solid) play(pick('thud', 2), s, 0.4 + k * 0.6, 0.8);
    } else if (e.type === 'bump') {
      play(pick('wood', 2), s, 0.2 + smooth(0.3, 5, e.force) * 0.6, 1.15);
      if (e.force > 2) play('crash_small', s, smooth(2, 5, e.force) * 0.7);
    } else if (e.type === 'land') {
      const k = smooth(1, 7, e.force);
      play(pick('thud', 2), s, 0.3 + k * 0.7, 1.05 - k * 0.25);
      if (k > 0.4) play('crash_small', s, k * 0.5, 0.8);
    } else if (e.type === 'wreck') {
      play('crash_big', s, 1, 0.85);
      play(pick('wood', 2), s, 0.9, 0.8);
    } else if (e.type === 'drop') play('sandbag', s, 0.35, 1.2);
    else if (e.type === 'bag') { play('sandbag', s, 1); play('crash_small', s, 0.4); }
  }

  return {
    context: ctx,
    async unlock() {
      if (ready) return;
      if (ctx.state === 'suspended' && ctx.resume && !context) await ctx.resume().catch(() => {});
      ready = ctx.state === 'running' || !!context;
    },
    // resolves when every sound asked for so far is decoded
    loaded: () => Promise.all([...SFX, tune, tune && `${tune}_fire`, AMBIENCE[scene]?.[0], scene && 'crowd', scene === 'ember' && 'lava'].filter((n) => n && n !== 'music_menu_fire').map(bank.load)),
    volume(kind, value) {
      const bus = { master, effects, sfx: effects, music }[kind];
      const k = { master: 0.8, effects: 1, sfx: 1, music: 0.55 }[kind];
      if (bus) bus.gain.setTargetAtTime(clamp(value, 0, 1) ** 1.6 * k, ctx.currentTime, 0.03);
    },
    scene: setScene,
    pause(on) {
      paused = on;
      world.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.05);
      duck.gain.setTargetAtTime(on ? 0.45 : 1, ctx.currentTime, 0.2);
    },
    // heard: false for a kart that others drown out
    kart(id, s, dt, isMe, heard = true) {
      if (!s) { voices.get(id)?.dispose(); voices.delete(id); return; }
      if (paused) return;
      const passed = voice(id).update(s, dt, ear, isMe, heard);
      if (passed && track) {
        const rx = s.x - ear.x, ry = s.y - ear.y, rz = s.z - ear.z, d = Math.max(1, Math.hypot(rx, ry, rz));
        synth.pass(passed, clamp((rx * ear.rx + ry * ear.ry + rz * ear.rz) / d, -1, 1), Math.min(1, 2.5 / d));
      }
      if (!isMe || !track) return;
      leadS = s.s;
      progress = (s.s - track.startS) / (track.finishS - track.startS);
      track.frame(s.s, frame);
      const wet = ECHO[frame.feature] ?? 0;
      synth.ride(s, Math.hypot(s.vx, s.vy, s.vz), dt, track.def.rain && !wet ? 1 : 0);
      dry = wet ? 0 : dry + dt;
      if (wet && !echoing) { echo.connect(convolver); echoing = true; } else if (echoing && dry > 3) { echo.disconnect(); echoing = false; }
      ease(reverb, 'echo', echo.gain, wet, ctx.currentTime, 0.25);
    },
    listener(camera) {
      const m = camera.matrixWorld.elements;
      ear.x = m[12]; ear.y = m[13]; ear.z = m[14];
      ear.rx = m[0]; ear.ry = m[1]; ear.rz = m[2];
      settle();
      if (beds.fire) ease(beds.fire, 'mix', beds.fire.g.gain, 0.85 * smooth(0.72, 0.77, progress) * smooth(1.05, 1, progress), ctx.currentTime, 0.8);
      if (beds.crowd && track) {
        // the crowd lines the start and the finish
        const by = Math.min(Math.abs(leadS - track.startS), Math.abs(leadS - track.finishS));
        ease(beds.crowd, 'mix', beds.crowd.g.gain, 0.5 * smooth(140, 15, by), ctx.currentTime, 0.4);
      }
      if (!final && progress > 0.75 && progress < 0.9) { final = true; bank.shot('ui_final', interfaceBus, 0.6); }
    },
    event(id, s, e) { if (track && !paused) impact(s, e); },
    ui(name) {
      if (name === 'finish') { bank.shot('cheer', interfaceBus, 0.8); bank.shot('ui_win', interfaceBus, 0.6); return; }
      const u = UI[name];
      if (u) bank.shot(u[0], interfaceBus, u[1]);
      else if (name) bank.shot('ui_move', interfaceBus, 0.3);
    },
    horn(id, s) { play(id.length % 2 ? 'horn1' : 'horn2', s, 0.8, 1); },
    count(n) { if (n > 0) bank.shot('ui_beep', interfaceBus, 0.8); },
    dispose() {
      stopBeds();
      for (const v of voices.values()) v.dispose();
      voices.clear();
      synth.dispose();
      bank.dispose();
      for (const n of made) n.disconnect();
      if (!context) ctx.close();
    },
  };
}
