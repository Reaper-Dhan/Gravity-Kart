// The life of each place around the camera, and the air rushing past at speed.
import { rng, clamp, smooth } from '../core/math.js';
import { TILE } from './kartfx.js';

export function createAmbient({ world, soft, hot }) {
  const track = world.track, id = track?.id;
  const roll = rng(`fx-${id}`);
  const rand = (a, b) => a + Math.random() * (b - a);
  // things that drift in a box that follows the camera: positions are wrapped, never respawned
  function cloud(n, size) {
    const at = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) at[i] = roll();
    return { n, at, size };
  }
  const motes = cloud({ alpine: 110, skydeck: 90, mesa: 60, town: 0, ember: 130 }[id] ?? 60, 22);
  const mist = cloud(id === 'town' ? 14 : 0, 60);
  const wrap = (v, centre, size) => centre + ((((v - centre) % size) + size * 1.5) % size) - size / 2;

  const lamps = [];
  let lampTimer = 0;
  const weeds = [0, 1, 2].map((i) => ({ s: -1, d: 0, vd: 0, h: 0, vh: 0, rot: 0, size: 0.5 + i * 0.12 }));
  const devil = { x: 0, y: 0, z: 0, age: 0, life: -1, wait: 3 };
  const frame = {}, at = {};
  const last = { x: 0, y: 0, z: 0, set: false };
  let time = 0, streakDebt = 0, hint;

  function drift(camera, dt) {
    const e = camera.position;
    for (let i = 0; i < motes.n; i++) {
      const k = i * 4, a = motes.at, S = motes.size;
      const phase = a[k + 3] * 6.283;
      const rise = id === 'ember' ? 0.9 + a[k + 3] * 1.4 : id === 'mesa' ? 0 : 0.06;
      const x = wrap(a[k] * S + time * (id === 'mesa' ? 2.2 : 0.35) + Math.sin(time * 0.7 + phase) * 0.6, e.x, S);
      const y = wrap(a[k + 1] * S + time * rise + Math.sin(time * 0.9 + phase * 2) * 0.3, e.y, S * 0.5);
      const z = wrap(a[k + 2] * S + time * 0.2 + Math.cos(time * 0.6 + phase) * 0.6, e.z, S);
      if (id === 'ember') {
        const p = hot.reset();
        p.x = x; p.y = y; p.z = z; p.size = 0.012 + a[k + 3] * 0.022; p.tile = TILE.dot;
        const flicker = 0.55 + 0.45 * Math.sin(time * 11 + phase * 7);
        p.r = 3.2 * flicker; p.g = 0.9 * flicker; p.b = 0.12; p.alpha = 0.85;
        p.vx = 0.4; p.vy = rise; p.stretch = 0.02;
        hot.draw();
      } else {
        const p = soft.reset();
        p.x = x; p.y = y; p.z = z; p.tile = TILE.dot;
        p.size = id === 'mesa' ? 0.02 : 0.022 + a[k + 3] * 0.02;
        p.alpha = id === 'mesa' ? 0.25 : 0.55;
        if (id === 'mesa') { p.r = 0.5; p.g = 0.32; p.b = 0.18; } else { p.r = 0.9; p.g = 0.82; p.b = 0.5; }
        soft.draw();
      }
    }
    for (let i = 0; i < mist.n; i++) {
      const k = i * 4, a = mist.at, S = mist.size;
      const p = soft.reset();
      p.x = wrap(a[k] * S + time * 0.5, e.x, S);
      p.z = wrap(a[k + 2] * S + time * 0.2, e.z, S);
      p.y = e.y - 1.2 + a[k + 1] * 1.6;
      p.size = 6 + a[k + 3] * 7; p.tile = i % 4; p.rot = a[k + 3] * 6 + time * 0.02;
      p.alpha = 0.075 * smooth(3, 12, Math.hypot(p.x - e.x, p.z - e.z));
      p.r = 0.55; p.g = 0.6; p.b = 0.7;
      soft.draw();
    }
  }

  function birds() {
    // one flock wheeling over the valley, moved to stay within sight
    track.frame(clamp(Math.floor(((hint ?? 0) + 220) / 320) * 320, 0, track.length), frame);
    for (let i = 0; i < 9; i++) {
      const a = time * 0.16 + i * 0.23 + Math.sin(time * 0.3 + i) * 0.08;
      const r = 34 + (i % 3) * 5;
      const p = soft.reset();
      p.x = frame.x + Math.cos(a) * r; p.z = frame.z + Math.sin(a) * r; p.y = frame.y + 34 + Math.sin(time * 0.5 + i * 2) * 3 + (i % 4);
      const flap = Math.sin(time * 7 + i * 1.7);
      p.tile = flap > 0.1 ? TILE.birdUp : TILE.birdDown;
      p.size = 1.3; p.alpha = 0.9; p.r = p.g = p.b = 0.03;
      soft.draw();
    }
  }

  function tumbleweeds(dt) {
    for (const w of weeds) {
      if (w.s < hint - 12 || w.s > hint + 160 || Math.abs(w.d) > 14) {
        w.s = hint + rand(40, 150);
        const dir = Math.random() < 0.5 ? -1 : 1;
        w.d = -dir * 10; w.vd = dir * rand(1.2, 3); w.h = 1; w.vh = 0;
      }
      w.d += w.vd * dt;
      w.vh -= 6 * dt;
      w.h += w.vh * dt;
      if (w.h < 0) { w.h = 0; w.vh = rand(0.8, 2.6); }
      w.rot -= (w.vd / w.size) * dt * 2;
      track.frame(w.s, frame);
      if (frame.gap || frame.section.bridge) continue;
      const p = soft.reset();
      p.x = frame.x + frame.rx * w.d; p.y = frame.y + frame.ry * w.d + w.h + w.size * 0.45; p.z = frame.z + frame.rz * w.d;
      p.size = w.size * 1.3; p.tile = TILE.weed; p.rot = w.rot; p.alpha = 1;
      p.r = 0.22; p.g = 0.14; p.b = 0.065;
      soft.draw();
    }
  }

  function dustDevil(dt) {
    if (devil.life < 0) {
      if ((devil.wait -= dt) > 0) return;
      track.frame(hint + rand(60, 130), frame);
      const side = Math.random() < 0.5 ? -1 : 1, out = frame.half + rand(9, 22);
      devil.x = frame.x + frame.rx * out * side; devil.y = frame.y; devil.z = frame.z + frame.rz * out * side;
      devil.age = 0; devil.life = rand(9, 16);
    }
    devil.age += dt;
    if (devil.age > devil.life) { devil.life = -1; devil.wait = rand(4, 12); return; }
    const fade = smooth(0, 2, devil.age) * smooth(devil.life, devil.life - 2.5, devil.age);
    for (let i = 0; i < 46; i++) {
      const h = (i / 46 + time * 0.12) % 1;
      const a = time * (5 - h * 2.5) + i * 2.4;
      const r = 0.35 + h * h * 2.4;
      const p = soft.reset();
      p.x = devil.x + Math.cos(a) * r + Math.sin(time * 0.6 + h * 3) * h * 1.5 + devil.age * 0.6;
      p.z = devil.z + Math.sin(a) * r;
      p.y = devil.y + h * 9;
      p.size = 0.8 + h * 2.2; p.tile = i % 4; p.rot = a * 0.3;
      p.alpha = 0.28 * fade * (1 - h * 0.7) * Math.min(1, h * 8);
      p.r = 0.45; p.g = 0.27; p.b = 0.14;
      soft.draw();
    }
  }

  function moths(dt, camera) {
    if ((lampTimer -= dt) < 0) {
      lampTimer = 1.5;
      lamps.length = 0;
      world.scene.traverse((o) => { if (o.isPointLight && o.intensity > 0 && o.visible) lamps.push(o); });
    }
    let used = 0;
    for (let i = 0; i < lamps.length && used < 5; i++) {
      const l = lamps[i].matrixWorld.elements;
      if (Math.hypot(l[12] - camera.position.x, l[14] - camera.position.z) > 35) continue;
      used++;
      for (let j = 0; j < 7; j++) {
        const q = time * (2 + j * 0.37) + j * 1.9 + i;
        const p = soft.reset();
        p.x = l[12] + Math.sin(q) * (0.25 + 0.2 * Math.sin(q * 2.3));
        p.y = l[13] - 0.15 + Math.sin(q * 1.7) * 0.25;
        p.z = l[14] + Math.cos(q * 1.3) * (0.25 + 0.2 * Math.cos(q * 1.9));
        p.size = 0.05; p.tile = TILE.moth; p.rot = Math.sin(q * 9) * 0.5; p.alpha = 0.9;
        p.r = 1.6; p.g = 1.4; p.b = 1.0;
        soft.draw();
      }
    }
  }

  // still air made visible: faint specks the camera tears past, above 80 km/h
  function streaks(dt, camera) {
    const e = camera.position;
    const vx = (e.x - last.x) / dt, vy = (e.y - last.y) / dt, vz = (e.z - last.z) / dt;
    const speed = Math.hypot(vx, vy, vz);
    const usable = last.set && speed < 60; // a camera cut is not speed
    last.x = e.x; last.y = e.y; last.z = e.z; last.set = true;
    if (!usable || speed < 22) return;
    streakDebt += dt * (speed - 21) * 6;
    while (streakDebt >= 1) {
      streakDebt -= 1;
      const ahead = rand(5, 13) / speed, a = rand(0, 6.283), r = rand(1.1, 3.6);
      const m = camera.matrixWorld.elements;
      const p = soft.reset();
      p.x = e.x + vx * ahead + (m[0] * Math.cos(a) + m[4] * Math.sin(a)) * r;
      p.y = e.y + vy * ahead + (m[1] * Math.cos(a) + m[5] * Math.sin(a)) * r;
      p.z = e.z + vz * ahead + (m[2] * Math.cos(a) + m[6] * Math.sin(a)) * r;
      p.size = p.grow = 0.008; p.life = 0.5; p.tile = TILE.dot; p.fadeIn = 0.12;
      p.alpha = 0.22 * smooth(22, 32, speed);
      p.r = p.g = p.b = 0.8;
      // the air barely moves; the stretch is drawn as if it did, against the camera
      p.vx = vx * 1e-4; p.vy = vy * 1e-4; p.vz = vz * 1e-4; p.stretch = 220;
      soft.add();
    }
  }

  return {
    update(dt, camera) {
      time += dt;
      drift(camera, dt);
      if (dt > 0) streaks(dt, camera);
      if (!track) return;
      track.project(camera.position.x, camera.position.y, camera.position.z, hint, at);
      hint = at.s;
      if (id === 'alpine' || id === 'skydeck') birds();
      else if (id === 'mesa') { tumbleweeds(dt); dustDevil(dt); }
      else if (id === 'town') moths(dt, camera);
    },
  };
}
