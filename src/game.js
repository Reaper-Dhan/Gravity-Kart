// One race (or the demo race behind the menus): owns the karts, steps the physics, and feeds picture, sound and HUD.
import * as THREE from 'three';
import { createKart, stepKart, bagTouch, hitHazard, createBot } from './sim/index.js';
import { createKartModel, createBagField } from './kart/index.js';
import { createFx, createCamera } from './fx/index.js';
import { clamp, damp } from './core/math.js';
import { blendState, copyState } from './race/blend.js';
import { Thrown, addBag, BAG_BACK_MS, MAX_BAGS } from './race/bags.js';
import { rank, pushGrade, PUSH_WINDOW } from './race/order.js';

const STEP = 1 / 120;
const MAX_STEPS = 12; // after a long stall the race skips ahead instead of locking up
const HARD = 9; // m/s of impact that counts as the hardest knock
const IDLE = { steer: 0, tuck: 0, brake: 0, slide: false, drop: false, horn: false, look: false };
const DETAIL = { lite: [0, 9], low: [0, 14], medium: [3, 20], high: [16, 60], ultra: [35, 110] }; // metres to which full and middle models are drawn
const HEARD = 3; // how many other karts are heard, the nearest: each costs the sound thread as much as the player's own

/*
 options: world, track, audio, ui, input, settings,
   racers: [{ id, name, look: {kart, paint, number}, kind: 'me'|'bot'|'remote', slot, skill, seed }],
   clock(): ms in the same time base as startAt, startAt, net (online only), demo (menu background), onDone(rows)
*/
export function createRace(options) {
  const { world, track, audio, ui, input, settings, clock, net = null, demo = false } = options;
  let { startAt } = options;
  const began = clock();
  const fx = createFx(world);
  const camera = createCamera(world.camera, track, { reducedMotion: settings.reducedMotion, fov: settings.fov });
  if (demo) camera.mode = 'tv'; else if (settings.camera) camera.mode = settings.camera;
  const field = createBagField(track);
  world.lit(field.group);
  world.scene.add(field.group);
  const thrown = new Thrown(track);
  const taken = new Map(); // bag id -> clock ms when it is back
  const racers = [];
  const offs = [];
  let paused = false, over = false, disposed = false;
  let last = null, debt = 0, localThrow = 0;
  let pressedAt = null, counted = 4, place = 0, sinceHud = 0, doneAt = null;
  let shake = 0;

  for (const r of options.racers) {
    const model = createKartModel({ ...r.look, ...(track.def.kart && { kart: track.def.kart }), name: r.name }); // some places have karts of their own
    world.lit(model.group);
    world.scene.add(model.group);
    if (track.def.night) model.headlights(true, r.kind === 'me');
    const state = createKart(track, r.slot);
    racers.push({
      ...r, model, state, prev: copyState(state), view: copyState(state), ms: null, grade: r.kind === 'me' && !options.autopilot ? 0 : 0.5 + 0.5 * (r.skill ?? 0),
      bot: r.kind === 'bot' || r.kind === 'me' ? createBot(track, { skill: r.skill ?? 0.6, seed: r.seed ?? r.slot }) : null,
      input: IDLE, others: [], last: IDLE,
    });
  }
  world.warm([field.group, ...fx.meshes, ...racers.map((r) => r.model.group)]);
  const introOf = (now) => (demo ? 1 : clamp((now - began) / Math.max(1, startAt - began - 3600), 0, 1)); // the fly-by before the start
  const me = racers.find((r) => r.kind === 'me') ?? null;
  for (const r of racers) r.others = racers.filter((o) => o !== r).map((o) => o.state);
  const order = [...racers];
  const hudRacers = racers.map((r) => ({ id: r.id, name: r.name, paint: r.look.paint, me: r === me, progress: 0, place: 0 }));
  const hud = { racers: hudRacers, total: racers.length };
  const tags = racers.filter((r) => r !== me).map((r) => ({ id: r.id, name: r.name, x: 0, y: 0, dist: 0, visible: false, paint: r.look.paint }));
  const env = { others: null, locked: true, pushGrade: 0 };
  const focus = { x: 0, y: 0, z: 0, s: 0 };
  const point = new THREE.Vector3();
  camera.snap((me ?? racers[0]).state);

  // ---- network ---------------------------------------------------------------------------------
  const simulated = (r) => r.kind === 'me' || (r.kind === 'bot' && (!net || options.runsBots()));
  if (net) {
    offs.push(net.on('bag', ({ bagId, by, backAt }) => {
      taken.set(bagId, backAt); field.set(bagId, false);
      const r = racers.find((q) => q.claim === bagId);
      if (r) { r.claim = null; if (r.id !== by && r.state.bags > 0) r.state.bags--; } // somebody else was first
    }));
    offs.push(net.on('thrown', (b) => thrown.add(b)));
    offs.push(net.on('thrownGone', ({ id }) => thrown.remove(id)));
    offs.push(net.on('finish', ({ id, ms }) => { const r = racers.find((q) => q.id === id); if (r && r !== me) r.ms = ms; }));
  }

  // ---- rules -----------------------------------------------------------------------------------
  function pickBags(r, now) {
    if (r.state.bags >= MAX_BAGS || r.state.finished) return;
    for (const bag of track.bags) {
      if (Math.abs(bag.s - r.state.s) > 3 || taken.has(bag.id) || !bagTouch(r.state, bag)) continue;
      addBag(r.state);
      taken.set(bag.id, now + BAG_BACK_MS);
      field.set(bag.id, false);
      if (net) { r.claim = bag.id; net.takeBag(bag.id, r.id); }
      if (r === me) audio.ui('bag');
      break;
    }
  }

  function throwBag(r, e) {
    const bag = { x: e.x, y: e.y, z: e.z, vx: e.vx, vy: e.vy, vz: e.vz, s: r.state.s, d: r.state.d };
    if (net) net.throwBag(bag, r.id); else thrown.add({ id: `t${localThrow++}`, by: r.id, ...bag });
  }

  function finish(r, now) {
    r.state.finished = true;
    r.ms = now - startAt;
    if (net) net.finish(r.ms, r.id);
    if (r !== me) return;
    doneAt = now;
    rank(order);
    const best = settings.best?.(track.id) ?? null;
    ui.finish?.({ ms: r.ms, place: order.indexOf(r) + 1, best });
    audio.ui('finish');
    options.onFinish?.(r.ms);
  }

  // ---- physics ---------------------------------------------------------------------------------
  function step(now) {
    const t = (now - startAt) / 1000;
    env.locked = t < 0;
    for (const r of racers) {
      if (!simulated(r)) continue;
      copyState(r.state, r.prev);
      if (r === me && !r.state.finished && !options.autopilot) r.input = env.locked ? { ...IDLE, steer: r.input.steer, keys: r.input.keys, horn: r.input.horn } : r.input;
      else r.input = r.bot.input(r.state, r.others, t);
      env.others = r.others;
      env.pushGrade = r.grade;
      const events = stepKart(r.state, r.input, track, STEP, env);
      if (r === me && r.input.drop) r.input = { ...r.input, drop: false }; // edges last one step
      for (const e of events) handle(r, e);
      if (env.locked) continue;
      pickBags(r, now);
      const bag = thrown.under(r.id, r.state);
      if (bag) {
        hitHazard(r.state);
        thrown.remove(bag.id);
        net?.hitThrown(bag.id, r.id);
        handle(r, { type: 'bag', x: bag.x, y: bag.y, z: bag.z });
      }
      if (r.ms === null && r.state.s >= track.finishS) finish(r, now); // the physics marks the state finished by itself
    }
    thrown.step(STEP);
  }

  function handle(r, e) {
    if (e.type === 'drop') throwBag(r, e);
    if (e.type === 'reset') { // put back on the road: a cut, not a very fast flight there
      copyState(r.state, r.prev);
      if (r === me) camera.snap(r.state);
    }
    fx.event(r.id, r.view, e);
    audio.event(r.id, r.view, e);
    if (r !== me) return;
    if (e.type === 'hit' || e.type === 'bump' || e.type === 'wreck' || e.type === 'land' || e.type === 'bag') {
      const force = e.type === 'wreck' ? 1 : e.type === 'bag' ? 0.5 : clamp((e.force ?? 0) / HARD, 0, 1);
      shake = Math.max(shake, force);
      camera.event?.(e);
      input.rumble?.(force, 80 + force * 180);
    }
  }

  // ---- the start -------------------------------------------------------------------------------
  function countdown(now, buttons) {
    const t = (now - startAt) / 1000;
    if (demo) return;
    const n = Math.ceil(-t);
    if (n < counted && n >= 0 && t < 0.5) { counted = n; ui.countdown(n); audio.count(n); world.signal?.(n); if (n === 0) audio.ui('go'); }
    if (!me || options.autopilot) return;
    if (pressedAt === null && t > -2.5 && buttons.tuck > 0.5 && !me.heldBefore) { pressedAt = t; me.grade = pushGrade(t); ui.startMeter?.(clamp(1 + t / 2.5, 0, 1.2), me.grade); }
    me.heldBefore = t <= -2.5 && buttons.tuck > 0.5; // holding the key from the start is not timing
    if (pressedAt === null && t > PUSH_WINDOW) { pressedAt = t; me.grade = 0; ui.startMeter?.(1.2, 0); } else if (pressedAt === null && t > -2.5) ui.startMeter?.(1 + t / 2.5, null);
    if (pressedAt !== null && t > 1.2) ui.startMeter?.(null, me.grade);
  }

  // ---- every frame -----------------------------------------------------------------------------
  // late: ms since the screen's own beat. Everything is placed for the beat and not for the moment this code happens to
  // run, which wanders by some ms: karts would cover uneven distances from picture to picture.
  function frame(dt, late = 0) {
    const now = Math.max(last ?? -Infinity, clock() - late);
    last ??= now;
    let gone = (now - last) / 1000;
    last = now;
    const buttons = me && !paused ? input.read() : IDLE;
    if (me) {
      const keep = me.input;
      me.input = { ...buttons, drop: buttons.drop || (keep.drop && !me.state.finished) };
      if (buttons.horn && !me.horn) audio.horn(me.id, me.view);
      me.horn = buttons.horn;
    }
    if (paused && !net) { startAt += gone * 1000; gone = 0; dt = 0; }
    countdown(now, buttons);
    debt += gone;
    if (debt > MAX_STEPS * STEP) {
      if (net || debt > 0.5) debt = MAX_STEPS * STEP; // offline, a slow machine sees slow motion rather than a jump
      else { startAt += (debt - MAX_STEPS * STEP) * 1000; debt = MAX_STEPS * STEP; }
    }
    let at = now - debt * 1000;
    while (debt >= STEP) { at += STEP * 1000; step(at); debt -= STEP; }
    const mix = debt / STEP;

    for (const [id, back] of taken) if (now >= back) { taken.delete(id); field.set(id, true); }
    for (const r of racers) {
      if (simulated(r)) blendState(r.prev, r.state, mix, r.view);
      else {
        const seen = net?.remote(r.id, now);
        if (seen) { copyState(seen.now ?? seen, r.state); copyState(seen.now ?? seen, r.prev); copyState(seen, r.view); }
      }
    }
    if (net && !over) net.sendStates(racers.filter(simulated));

    const lead = me ?? rank(order)[0];
    const eye = world.camera.position;
    const [near, mid] = DETAIL[world.quality] ?? DETAIL.medium;
    for (const r of racers) r.far = Math.hypot(r.view.x - eye.x, r.view.y - eye.y, r.view.z - eye.z);
    for (const r of racers) {
      let nearer = 0;
      for (const o of racers) if (o !== lead && o.far < r.far) nearer++;
      r.model.setDetail(r.far < near ? 0 : r.far < mid ? 1 : 2, near === 0);
      r.model.update(r.view, dt, { horn: r.horn, won: r.ms !== null && order[0] === r, lookBack: r === me && buttons.look });
      r.model.headless(r === me && camera.mode === 'helmet' && !me.state.finished && !buttons.look && introOf(now) >= 1);
      r.model.group.visible = !(r === me && (camera.mode === 'hood' && !me.state.finished));
      if (dt) { fx.kart(r.id, r.view, dt); audio.kart(r.id, r.view, dt, r === lead, r === lead || nearer < HEARD); }
    }
    field.thrown(thrown.list);
    field.update(dt, lead.view);

    const intro = introOf(now);
    camera.update(dt, lead.view, { lookBack: buttons.look, others: lead.others, intro, finished: !!me?.state.finished });
    audio.listener(world.camera);
    fx.update(dt, world.camera);
    const seen = intro < 1 ? camera.focus : lead.view; // the fly-by looks at road far from the grid
    focus.x = seen.x; focus.y = seen.y; focus.z = seen.z; focus.s = seen.s;
    world.update(dt, now / 1000, focus);
    shake = damp(shake, 0, 6, dt);
    world.render(dt, { speed: intro < 1 ? 0 : lead.view.speed, blur: settings.motionBlur === false ? 0 : 1, focusDistance: 8, shake });
    if (!demo) drawHud(now, intro);
    if (!over && me && doneAt !== null && now - doneAt > 3200) { over = true; options.onDone?.(rows()); }
  }

  function drawHud(now, intro) {
    rank(order);
    const span = track.finishS - track.startS;
    for (let i = 0; i < racers.length; i++) {
      hudRacers[i].progress = clamp((racers[i].view.s - track.startS) / span, 0, 1);
      hudRacers[i].place = order.indexOf(racers[i]) + 1;
    }
    if (!me) return;
    const v = me.view, before = place;
    place = order.indexOf(me) + 1;
    const t = now - startAt;
    if (before && place !== before && t > 4000 && !me.state.finished) audio.ui(place < before ? 'position-up' : 'position-down');
    const f = track.frame(v.s, focusFrame);
    const forward = 2 * (v.qx * v.qz + v.qw * v.qy) * f.tx + 2 * (v.qy * v.qz - v.qw * v.qx) * f.ty + (1 - 2 * (v.qx * v.qx + v.qy * v.qy)) * f.tz;
    hud.speed = Math.hypot(v.vx, v.vy, v.vz); hud.place = place; hud.time = me.ms ?? Math.max(0, t);
    hud.progress = clamp((v.s - track.startS) / span, 0, 1);
    hud.bags = v.bags; hud.draft = v.draft; hud.tuck = v.tuck; hud.air = v.air; hud.slope = f.grade * 100;
    hud.wrongWay = forward < -0.3 && hud.speed > 1.5;
    hud.visible = intro >= 1;
    ui.hud(hud);
    let k = 0;
    const { clientWidth: w, clientHeight: h } = world.renderer.domElement;
    for (const r of racers) {
      if (r === me) continue;
      const tag = tags[k++];
      point.set(r.view.x, r.view.y + 1.15, r.view.z);
      tag.dist = point.distanceTo(world.camera.position);
      point.project(world.camera);
      tag.visible = intro >= 1 && point.z < 1 && tag.dist < 70 && Math.abs(point.x) < 1 && Math.abs(point.y) < 1;
      tag.x = (point.x * 0.5 + 0.5) * w; tag.y = (0.5 - point.y * 0.5) * h;
    }
    for (const a of tags) for (const b of tags) { // where names would overlap, the nearer kart keeps its own
      if (a !== b && a.visible && b.visible && a.dist > b.dist && Math.abs(a.x - b.x) < 130 && Math.abs(a.y - b.y) < 26) a.visible = false;
    }
    ui.tags?.(tags);
  }
  const focusFrame = {};

  function rows() {
    rank(order);
    return order.map((r, i) => ({ id: r.id, name: r.name, look: r.look, me: r === me, place: i + 1, ms: r.ms, progress: clamp((r.state.s - track.startS) / (track.finishS - track.startS), 0, 1) }));
  }

  return {
    frame, rows, racers, me, camera, track,
    get time() { return clock() - startAt; },
    pause(on) { paused = on; audio.pause?.(on); },
    setStart(at) { startAt = at; },
    resume(state) { if (state && me) { copyState(state, me.state); copyState(state, me.prev); camera.snap(me.state); } },
    setView(mode) { camera.mode = mode; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of offs) off();
      for (const r of racers) { world.scene.remove(r.model.group); r.model.dispose(); audio.kart(r.id, null, 0, false); fx.forget(r.id); }
      world.scene.remove(field.group);
      field.dispose?.();
      fx.dispose();
    },
  };
}
