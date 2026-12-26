// Test bench for effects, cameras and sound. ?track=mesa&mode=chase&stub=1&live=1&audio=1
import { drawCasters } from '../src/core/casters.js';
import * as THREE from 'three';
import { getTrack } from '../src/tracks/index.js';
import { createKart, stepKart, createBot } from '../src/sim/index.js';
import { createFx, createCamera } from '../src/fx/index.js';

const q = new URLSearchParams(location.search);
const track = getTrack(q.get('track') ?? 'alpine');
const canvas = document.getElementById('view');

async function makeWorld() {
  if (!q.has('stub')) {
    const { createWorld } = await import('../src/world/index.js');
    return createWorld({ canvas, track, quality: q.get('q') ?? 'medium' });
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  drawCasters(renderer);
  renderer.toneMapping = THREE.AgXToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.35, 0.45, 0.65);
  scene.fog = new THREE.Fog(scene.background, 80, 500);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.15, 2000);
  const sun = new THREE.DirectionalLight(0xffc988, 3.5);
  sun.position.set(-60, 40, 30);
  scene.add(sun, new THREE.HemisphereLight(0x8fa6d8, 0x403428, 1.2));
  const pos = [], col = [], f = {};
  const edge = (s, d, list) => { track.frame(s, f); list.push(f.x + f.rx * d, f.y + f.ry * d, f.z + f.rz * d); };
  for (let s = 0; s < track.length - 2; s += 2) {
    track.frame(s, f);
    const h = f.half, shade = f.surface.startsWith('wet') || f.surface === 'asphalt' ? 0.05 : 0.18, c = f.gap ? null : [shade * 1.3, shade, shade * 0.8];
    if (!c) continue;
    for (const [a, b] of [[s, -h], [s + 2, -h], [s, h], [s, h], [s + 2, -h], [s + 2, h]]) { edge(a, b, pos); col.push(...c.map((v) => v * (Math.floor(s / 6) % 2 ? 1 : 0.85))); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return {
    renderer, scene, camera, sun, track,
    update() {}, render() { renderer.render(scene, camera); },
    resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); },
    lit: (o) => o,
    surfaceTint: (s) => new THREE.Color(...({ sand: [0.45, 0.28, 0.14], dirt: [0.28, 0.17, 0.09] }[s] ?? [0.25, 0.22, 0.18])),
  };
}

const world = await makeWorld();
world.resize(innerWidth, innerHeight, 1);
const fx = createFx(world);
const rig = createCamera(world.camera, track);
rig.mode = q.get('mode') ?? 'chase';

// stand-in karts, so the bench does not depend on the kart models
const COLORS = [0xb03020, 0x2050a0, 0xd0a020, 0x208040, 0x803090, 0xc05010, 0x30a0a0, 0x505050];
const karts = COLORS.map((color, i) => {
  const state = createKart(track, i);
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 2.2), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
  const driver = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.4), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  driver.position.set(0, 0.4, -0.3);
  group.add(body, driver);
  const wheel = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 16).rotateZ(Math.PI / 2);
  for (const [x, z] of [[0.55, 0.75], [-0.55, 0.75], [0.55, -0.75], [-0.55, -0.75]]) {
    const m = new THREE.Mesh(wheel, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }));
    m.position.set(x, -0.12, z);
    group.add(m);
  }
  world.lit(group);
  world.scene.add(group);
  return { id: `k${i}`, state, group, bot: createBot(track, { skill: 0.95 - i * 0.05, seed: i + 3 }) };
});
const me = karts[0];

let time = -0.5;
const override = {};
function step(dt) {
  time += dt;
  for (let n = 0; n < Math.round(dt * 120); n++) {
    for (const k of karts) {
      const others = karts.filter((o) => o !== k).map((o) => o.state);
      const input = { ...k.bot.input(k.state, others, time), ...(k === me ? override : null) };
      const events = stepKart(k.state, input, track, 1 / 120, { others, locked: time < 0, pushGrade: 0.8 });
      for (const e of events) { fx.event(k.id, k.state, e); audio?.event(k.id, k.state, e); if (k === me) rig.event(e); }
    }
  }
}
function draw(dt, opts = {}) {
  for (const k of karts) {
    const s = k.state;
    k.group.position.set(s.x, s.y, s.z);
    k.group.quaternion.set(s.qx, s.qy, s.qz, s.qw);
    k.group.visible = !(k === me && rig.mode === 'hood');
    fx.kart(k.id, s, dt);
    audio?.kart(k.id, s, dt, k === me);
  }
  rig.update(dt, me.state, { intro: 1, ...opts });
  audio?.listener(world.camera);
  fx.update(dt, world.camera);
  const s = me.state;
  world.update(dt, time, { x: s.x, y: s.y, z: s.z, s: s.s });
}
function show() {
  world.render(1 / 60, { speed: me.state.speed, blur: 0, focusDistance: 8 });
  const s = me.state;
  document.getElementById('info').textContent = `${track.id} s=${s.s.toFixed(0)} v=${(s.speed * 3.6).toFixed(0)}km/h ${s.wheels[2].surface} ${rig.mode} calls=${world.renderer.info.render.calls}`;
}

let audio = null;
if (q.has('audio')) {
  const { createAudio } = await import('../src/audio/index.js');
  audio = createAudio();
  audio.scene(track.id);
  addEventListener('pointerdown', () => audio.unlock());
}

window.gk = {
  world, fx, rig, track, karts, override,
  // run the race for some seconds (no drawing except the last moments, so particles exist), then render
  go(seconds, opts) {
    const dt = 1 / 60;
    for (let t = 0; t < seconds; t += dt) { step(dt); draw(dt, opts); }
    show();
    return { s: +me.state.s.toFixed(0), kmh: +(me.state.speed * 3.6).toFixed(0), surface: me.state.wheels[2].surface };
  },
  // jump every kart to s with a given speed, then settle
  warp(at, speed = 20) {
    time = Math.max(time, 5);
    const f = {};
    karts.forEach((k, i) => {
      track.frame(at - i * 4, f);
      const d = i ? (i % 2 ? 1.8 : -1.8) : 0;
      const s = k.state;
      s.x = f.x + f.rx * d; s.y = f.y + 0.4; s.z = f.z + f.rz * d;
      s.s = at - i * 4; s.safeS = s.s;
      const yaw = Math.atan2(f.tx, f.tz), pitch = Math.asin(-f.ty);
      const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      s.qx = e.x; s.qy = e.y; s.qz = e.z; s.qw = e.w;
      s.vx = f.tx * speed; s.vy = f.ty * speed; s.vz = f.tz * speed; s.wx = s.wy = s.wz = 0;
    });
    rig.snap(me.state);
  },
  view(mode) { rig.mode = mode; draw(1 / 60); show(); },
  redraw(opts) { draw(0, opts); show(); },
};
// Renders what a ride sounds like, without a speaker: a WAV as base64.
// script: list of [seconds, fn(state) or null]; null lets the sim drive.
window.gk.renderAudio = async function (script, { music = true } = {}) {
  const { createAudio } = await import('../src/audio/index.js');
  const total = script.reduce((a, [t]) => a + t, 0), rate = 44100, tick = 1 / 30;
  const context = new OfflineAudioContext(2, Math.ceil(total * rate), rate);
  const sound = createAudio({ context });
  await sound.unlock();
  if (!music) sound.volume('music', 0);
  sound.scene(track.id);
  await sound.loaded();
  audio = sound;
  let at = 0, part = 0, left = script[0][0];
  const frame = () => {
    while (left <= 0 && part < script.length - 1) left += script[++part][0];
    left -= tick;
    const fake = script[part][1];
    if (fake) {
      time += tick;
      fake(me.state);
      sound.kart(me.id, me.state, tick, true);
    } else {
      step(tick);
      for (const k of karts) sound.kart(k.id, k.state, tick, k === me);
    }
    const s = me.state;
    rig.update(tick, s, { intro: 1 });
    sound.listener(world.camera);
  };
  frame();
  // 128-sample blocks: suspend times must land on them
  for (at = tick; at < total - tick; at += tick) context.suspend(Math.round((at * rate) / 128) * 128 / rate).then(() => { frame(); context.resume(); });
  const buffer = await context.startRendering();
  audio = null;
  const n = buffer.length, out = new DataView(new ArrayBuffer(44 + n * 4));
  const text = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, n * 4, true);
  const L = buffer.getChannelData(0), R = buffer.getChannelData(1);
  for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
  let bin = '';
  const bytes = new Uint8Array(out.buffer);
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
};

window.gk.go(0.5);
window.READY = true;
if (q.has('live')) {
  let last = performance.now();
  const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); draw(dt); show(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
