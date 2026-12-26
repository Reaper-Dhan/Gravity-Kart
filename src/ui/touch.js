// On-screen controls for phones: a thumb steering pad (or tilt) on the left, pedals on the right.
import { bus } from './bus.js';
import { settings } from './settings.js';
import { h } from './dom.js';

const TILT_FULL = 22; // degrees of roll for full lock

export function createTouch(press) {
  const state = { steer: 0, tuck: 0, brake: 0, slide: false };
  const released = [];
  let tilt = 0, asked = false;

  const hold = (label, cls, set) => {
    const el = h('button', { type: 'button', class: `touch-btn ${cls}`, tabindex: '-1' }, label);
    const ids = new Set();
    const update = () => { el.classList.toggle('on', ids.size > 0); set(ids.size > 0); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); ids.add(e.pointerId); update(); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, (e) => { ids.delete(e.pointerId); update(); });
    released.push(() => { ids.clear(); update(); });
    return el;
  };
  const tap = (label, action, fn) => h('button', { type: 'button', class: `touch-tap ${action}`, tabindex: '-1', onpointerdown: (e) => { e.preventDefault(); fn(); } }, label);

  const knob = h('span', { class: 'touch-knob' });
  const pad = h('div', { class: 'touch-steer', 'aria-label': 'Steering' }, h('span', {}, '◀'), knob, h('span', {}, '▶'));
  let finger = null;
  const steerFrom = (e) => {
    const r = pad.getBoundingClientRect();
    state.steer = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width * 0.34)));
    knob.style.transform = `translateX(${state.steer * r.width * 0.32}px)`;
  };
  const steerEnd = () => { finger = null; state.steer = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); finger = e.pointerId; pad.setPointerCapture?.(finger); steerFrom(e); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === finger) steerFrom(e); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, (e) => { if (e.pointerId === finger) steerEnd(); });
  released.push(steerEnd);

  const root = h('div', { class: 'gk-touch', hidden: true },
    h('div', { class: 'touch-top' }, tap('Pause', 'pause', () => bus.emit('pause')), tap('Camera', 'camera', () => press('camera')), tap('Reset', 'reset', () => press('reset'))),
    pad,
    h('div', { class: 'touch-pedals' },
      tap('Bag', 'drop', () => press('drop')),
      hold('Slide', 'slide', (on) => { state.slide = on; }),
      hold('Brake', 'brake', (on) => { state.brake = on ? 1 : 0; }),
      hold('Tuck', 'tuck', (on) => { state.tuck = on ? 1 : 0; })));
  document.body.append(root);

  const onTilt = (e) => {
    if (e.beta === null) return;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    const roll = angle === 90 ? e.beta : angle === 270 || angle === -90 ? -e.beta : e.gamma;
    tilt = Math.max(-1, Math.min(1, roll / TILT_FULL));
    if (!finger && settings.touchSteer === 'tilt') state.steer = Math.abs(tilt) < 0.08 ? 0 : tilt;
  };
  // iOS only hands out the motion sensor from inside a tap
  const askTilt = () => {
    if (asked || settings.touchSteer !== 'tilt') return;
    asked = true;
    const ask = globalThis.DeviceOrientationEvent?.requestPermission;
    if (ask) ask.call(DeviceOrientationEvent).then((r) => { if (r === 'granted') window.addEventListener('deviceorientation', onTilt); }, () => { asked = false; });
    else window.addEventListener('deviceorientation', onTilt);
  };
  window.addEventListener('pointerup', askTilt);

  const show = () => {
    root.hidden = bus.kind !== 'touch' || bus.menu || !document.querySelector('.gk-hud:not([hidden])');
    pad.hidden = settings.touchSteer === 'tilt';
  };
  const offs = [bus.on('device', show), bus.on('menu', show), bus.on('hud', show)];
  show();

  return {
    state,
    release() { for (const fn of released) fn(); },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener('pointerup', askTilt);
      window.removeEventListener('deviceorientation', onTilt);
      root.remove();
    },
  };
}
