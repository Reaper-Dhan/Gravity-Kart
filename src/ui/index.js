// The whole interface: menus, race display, name tags and messages, as plain DOM over the 3D canvas.
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-ext-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-ext-600.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import './ui.css';
import { TRACK_IDS } from '../tracks/index.js';
import { h, button, colour } from './dom.js';
import { bus } from './bus.js';
import { moveFocus, focusables } from './nav.js';
import { settings, saveSettings, firstVisit, seenHowto } from './settings.js';
import { createHud } from './hud.js';
import { howto } from './screens/common.js';
import { title } from './screens/title.js';
import { tracks } from './screens/tracks.js';
import { garage } from './screens/garage.js';
import { online } from './screens/online.js';
import { lobby } from './screens/lobby.js';
import { pause } from './screens/pause.js';
import { settingsScreen } from './screens/settings.js';
import { loading } from './screens/loading.js';
import { results } from './screens/results.js';

const SCREENS = { title, tracks, garage, online, lobby, pause, settings: settingsScreen, loading, results };
const PARENT = { tracks: 'title', garage: 'title', online: 'title', settings: 'title' };
const TAGS = 8;

export function createUI(root, { karts = [], paints = [], tracks: trackList } = {}) {
  const trackIds = Array.isArray(trackList) && trackList.length ? trackList.map((t) => t.id ?? t) : TRACK_IDS;
  const handlers = new Map(), offs = [];
  const emit = (type, payload) => { for (const fn of handlers.get(type) ?? []) fn(payload); };
  const sound = (name) => emit('ui-sound', name);

  root.classList.add('gk');
  const layer = h('div', { class: 'gk-layer' });
  const speech = h('div', { class: 'sr', 'aria-live': 'assertive' });
  const announce = (text) => { speech.textContent = text; };
  const toasts = h('div', { class: 'toasts', role: 'status' });
  const modal = h('div', { class: 'modal', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How to drive' });
  const hud = createHud({ paints, announce });
  const tagLayer = h('div', { class: 'tags', 'aria-hidden': 'true' });
  const tags = Array.from({ length: TAGS }, () => {
    const name = document.createTextNode(''), dist = document.createTextNode(''), mark = h('i', { class: 'mark' });
    const el = h('div', { class: 'tag', hidden: true }, mark, h('b', {}, name), h('small', {}, dist));
    tagLayer.append(el);
    return { el, name, dist, mark, paint: null, transform: '' };
  });
  root.append(tagLayer, hud.el, layer, toasts, modal, speech);

  const state = { track: null, online: false, room: null, chat: [], finish: null, status: null };
  let current = null, name = null, returnTo = 'title';

  // main builds karts straight from the settings, so they must always name a real body and paint
  if (karts.length && !karts.some((k) => k.id === settings.kart)) settings.kart = karts[Math.floor(Math.random() * karts.length)].id;
  if (paints.length && !paints.some((p) => p.id === settings.paint)) settings.paint = paints[Math.floor(Math.random() * paints.length)].id;
  saveSettings();
  const look = () => ({ kart: settings.kart, paint: settings.paint, number: settings.number });
  const applySettings = () => {
    root.classList.toggle('calm', settings.reducedMotion);
    root.classList.toggle('cb', settings.cbMarkers);
  };

  const ctx = {
    karts, paints, trackIds, state, emit, look, applySettings,
    go: (screen, data) => show(screen, data),
    back: () => back(),
    toast: (text) => toast(text),
    resetHud: () => { state.finish = null; hud.reset(); },
  };

  function show(screen, data = {}) {
    if (screen === 'hud') screen = 'race';
    if (screen === 'lobby' && name === 'lobby') return void current.update(data); // keeps the chat line being typed
    if (screen === 'loading' && name === 'loading' && current.track === data.track) return;
    if (data.track) state.track = data.track;
    if (data.online !== undefined) state.online = data.online;
    if (screen === 'settings') returnTo = data.from ?? (name === 'pause' ? 'pause' : 'title');
    if (screen === 'loading') ctx.resetHud();
    if (screen === 'title') { state.online = false; state.room = null; state.chat.length = 0; }

    current?.leave?.();
    const previous = name;
    name = screen;
    modal.hidden = true;
    const racing = screen === 'race';
    hud.el.hidden = !(racing || screen === 'pause');
    hud.el.classList.toggle('behind', screen === 'pause');
    tagLayer.hidden = !racing;
    bus.setMenu(!racing);
    if (racing) {
      current = null;
      layer.replaceChildren();
      if (previous !== 'pause' && previous !== 'settings') ctx.resetHud();
      hud.setCourse(state.track);
      document.activeElement?.blur();
    } else {
      current = SCREENS[screen](ctx, data);
      layer.replaceChildren(current.el);
      current.focus?.focus({ preventScroll: true });
      if (screen === 'title' && firstVisit()) openHowto();
    }
    bus.emit('hud');
  }

  function back() {
    if (!modal.hidden) { closeHowto(); return; }
    if (document.activeElement?.matches?.('input[type="text"]') && name === 'lobby') { current.focus.focus(); return; }
    sound('back');
    if (current?.back) { current.back(); return; }
    if (name === 'lobby') { emit('leave'); return; } // main answers with the room browser
    if (name === 'settings' && returnTo === 'pause') { show('pause'); return; }
    if (name === 'garage' && state.room) { show('lobby', state.room); return; }
    if (PARENT[name]) show(PARENT[name]);
  }

  function openHowto() {
    const ok = button('Got it', closeHowto, { class: 'primary' });
    modal.replaceChildren(h('div', { class: 'modal-body' }, h('h2', {}, 'Three things to know'), howto(), ok));
    modal.hidden = false;
    ok.focus();
  }
  function closeHowto() {
    seenHowto();
    modal.hidden = true;
    current?.focus?.focus();
  }

  function toast(text) {
    const el = h('p', {}, text);
    toasts.append(el);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    setTimeout(() => el.remove(), 3600);
  }

  const scope = () => (modal.hidden ? layer : modal);
  offs.push(
    bus.on('move', (dir) => { if (bus.menu && moveFocus(scope(), dir)) sound('move'); }),
    bus.on('back', () => { if (bus.menu) back(); }),
    bus.on('menu-button', () => { if (name === 'pause') current.back(); }),
    bus.on('confirm', (from) => {
      if (from !== 'pad' || !bus.menu) return; // Enter already clicks the focused button
      const el = document.activeElement;
      if (el && scope().contains(el)) el.click(); else focusables(scope())[0]?.focus();
    }),
  );
  const clicked = (e) => { if (e.target.closest('button')) sound(e.target.closest('.back') ? 'back' : 'select'); };
  root.addEventListener('click', clicked, true);
  const onDevice = () => root.classList.toggle('touch', bus.kind === 'touch');
  offs.push(bus.on('device', onDevice));
  onDevice();
  applySettings();
  bus.emit('hud');

  return {
    on(type, fn) {
      let set = handlers.get(type);
      if (!set) handlers.set(type, set = new Set());
      set.add(fn);
      return () => set.delete(fn);
    },
    show,
    get screen() { return name; },
    settings,
    hud: (data) => hud.update(data),
    countdown: (n) => hud.countdown(n),
    startMeter: (value, grade) => hud.startMeter(value, grade),
    finish(result) { state.finish = result; hud.finish(result); },
    loading(fraction, tip) { if (name === 'loading') current.progress(fraction, tip); }, // quiet map loads stay quiet
    toast(text) { toast(text); },
    // live rows: { id, name, look, me, place, ms (null = still racing), progress }
    results(rows) { if (name === 'results') current.update(rows); else show('results', { rows }); },
    // call on every 'room' from the network
    room(next) {
      state.room = next;
      state.online = true;
      state.track = next.track ?? state.track;
      if (name === 'lobby') current.update(next);
    },
    rooms(list) { if (name === 'online') current.rooms(list); },
    status(next) {
      state.status = next;
      if (name === 'online') current.status(next);
      else if (next === 'reconnecting') toast('Connection lost. Reconnecting…');
    },
    chat(msg) {
      state.chat.push(msg);
      if (state.chat.length > 60) state.chat.shift();
      if (name === 'lobby') current.chat(msg); else if (name === 'race') toast(`${msg.name ?? ''}: ${msg.text}`);
    },
    // screen positions of other racers, CSS pixels: [{ id, name, x, y, dist, visible, paint }]
    tags(list) {
      for (let i = 0; i < TAGS; i++) {
        const tag = tags[i], t = list?.[i];
        const on = !!t && t.visible !== false;
        if (tag.el.hidden === on) tag.el.hidden = !on;
        if (!on) continue;
        if (tag.name.data !== t.name) tag.name.data = t.name;
        const metres = `${Math.round(t.dist)} m`;
        if (tag.dist.data !== metres) tag.dist.data = metres;
        if (tag.paint !== t.paint) { tag.paint = t.paint; tag.mark.style.background = colour(paints.find((p) => p.id === t.paint)?.color); }
        const scale = Math.round(Math.max(0.7, Math.min(1, 1.1 - t.dist / 120)) * 20) / 20;
        const transform = `translate(${Math.round(t.x)}px,${Math.round(t.y)}px) translate(-50%,-100%) scale(${scale})`;
        if (tag.transform !== transform) tag.el.style.transform = tag.transform = transform;
      }
    },
    dispose() {
      current?.leave?.();
      for (const off of offs) off();
      root.removeEventListener('click', clicked, true);
      hud.dispose();
      root.replaceChildren();
      root.classList.remove('gk', 'calm', 'cb');
      bus.setMenu(false);
    },
  };
}
