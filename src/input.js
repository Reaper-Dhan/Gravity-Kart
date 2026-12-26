// Keyboard, gamepad and touch merged into the sim's Input. Menu navigation goes out on the same events.
import { bus } from './ui/bus.js';
import { settings } from './ui/settings.js';
import { createTouch } from './ui/touch.js';

const DEAD = 0.14, REPEAT_FIRST = 380, REPEAT = 130;
const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const typing = (el) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && (el.type === 'text' || el.type === 'search'));
const stick = (v) => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * Math.min(1, (a - DEAD) / (0.96 - DEAD)) ** 1.4; };

export function createInput() {
  const out = { steer: 0, tuck: 0, brake: 0, slide: false, drop: false, reset: false, horn: false, look: false };
  const held = new Set(), listeners = [], offs = [];
  let drop = false, reset = false, padIndex = null, frame = 0;
  const prev = new Array(17).fill(false);
  let moveDir = null, moveAt = 0;

  const listen = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); listeners.push(() => target.removeEventListener(type, fn, opts)); };
  const actionOf = (code) => { for (const [action, codes] of Object.entries(settings.keys)) if (codes.includes(code)) return action; return null; };
  const down = (action) => settings.keys[action].some((c) => held.has(c));
  const press = (action) => { // one-shot actions
    if (action === 'drop') drop = true;
    else if (action === 'reset') reset = true;
    else if (action === 'camera') bus.emit('camera');
  };
  const touch = createTouch(press);
  const releaseAll = () => { held.clear(); touch.release(); drop = reset = false; };

  listen(window, 'keydown', (e) => {
    bus.setKind('keyboard');
    if (bus.capture) {
      e.preventDefault();
      if (!e.repeat) bus.capture(e.code === 'Escape' ? null : e.code);
      return;
    }
    if (e.metaKey || e.ctrlKey && !actionOf(e.code)) return; // leave browser shortcuts alone
    if (typing(e.target)) {
      if (e.code === 'Escape') { e.preventDefault(); bus.emit('back'); } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { e.preventDefault(); bus.emit('move', ARROWS[e.code]); }
      return;
    }
    if (bus.menu) {
      if (ARROWS[e.code]) { e.preventDefault(); bus.emit('move', ARROWS[e.code]); } else if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); if (!e.repeat) bus.emit('back'); } else if (e.code === 'Enter' && !e.repeat) bus.emit('confirm');
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP' && !actionOf(e.code)) { e.preventDefault(); if (!e.repeat) { releaseAll(); bus.emit('pause'); } return; }
    const action = actionOf(e.code);
    if (!action) return;
    e.preventDefault();
    held.add(e.code);
    if (!e.repeat) press(action);
  });
  listen(window, 'keyup', (e) => held.delete(e.code));
  listen(window, 'blur', releaseAll);
  listen(document, 'visibilitychange', () => { if (document.hidden) releaseAll(); });
  listen(window, 'pointerdown', (e) => bus.setKind(e.pointerType === 'touch' ? 'touch' : bus.kind === 'touch' ? 'keyboard' : bus.kind), true);
  listen(window, 'gamepaddisconnected', (e) => { if (e.gamepad.index === padIndex) { padIndex = null; bus.setKind('keyboard'); } });
  offs.push(bus.on('menu', releaseAll));

  const pad = () => {
    const pads = navigator.getGamepads?.() ?? [];
    if (padIndex !== null && pads[padIndex]) return pads[padIndex];
    for (const p of pads) if (p && p.mapping === 'standard') { padIndex = p.index; return p; }
    return null;
  };

  const RACE_BUTTONS = { 2: 'drop', 3: 'camera', 8: 'reset' };
  function poll(now) {
    frame = requestAnimationFrame(poll);
    const p = pad();
    if (!p) return;
    const menu = bus.menu;
    for (let i = 0; i < prev.length; i++) {
      const on = p.buttons[i]?.pressed ?? false;
      if (on && !prev[i]) {
        bus.setKind('pad');
        if (menu) {
          if (i === 0) bus.emit('confirm', 'pad');
          else if (i === 1) bus.emit('back');
          else if (i === 9) bus.emit('menu-button');
        } else if (i === 9) bus.emit('pause');
        else if (RACE_BUTTONS[i]) press(RACE_BUTTONS[i]);
      }
      prev[i] = on;
    }
    const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
    if (Math.abs(x) > 0.5) bus.setKind('pad');
    const dir = !menu ? null : prev[12] || y < -0.6 ? 'up' : prev[13] || y > 0.6 ? 'down' : prev[14] || x < -0.6 ? 'left' : prev[15] || x > 0.6 ? 'right' : null;
    if (dir && (dir !== moveDir || now >= moveAt)) { moveAt = now + (dir !== moveDir ? REPEAT_FIRST : REPEAT); bus.setKind('pad'); bus.emit('move', dir); }
    moveDir = dir;
  }
  frame = requestAnimationFrame(poll);

  return {
    read() {
      let steer = (down('right') ? 1 : 0) - (down('left') ? 1 : 0), tuck = down('tuck') ? 1 : 0, brake = down('brake') ? 1 : 0;
      let slide = down('slide'), horn = down('horn'), look = down('look');
      const p = bus.menu ? null : pad();
      if (p) {
        const x = stick(p.axes[0] ?? 0) || (p.buttons[15].pressed ? 1 : 0) - (p.buttons[14].pressed ? 1 : 0);
        if (Math.abs(x) > Math.abs(steer)) steer = x;
        tuck = Math.max(tuck, p.buttons[0].pressed ? 1 : 0, p.buttons[7].value > 0.05 ? p.buttons[7].value : 0);
        brake = Math.max(brake, p.buttons[6].value > 0.05 ? p.buttons[6].value : 0);
        slide ||= p.buttons[1].pressed; look ||= p.buttons[4].pressed; horn ||= p.buttons[5].pressed;
      }
      const t = touch.state;
      if (Math.abs(t.steer) > Math.abs(steer)) steer = t.steer;
      tuck = Math.max(tuck, t.tuck); brake = Math.max(brake, t.brake); slide ||= t.slide;
      const idle = bus.menu || typing(document.activeElement);
      out.steer = idle ? 0 : steer; out.tuck = idle ? 0 : tuck; out.brake = idle ? 0 : brake;
      out.slide = !idle && slide; out.horn = !idle && horn; out.look = !idle && look;
      out.drop = !idle && drop; out.reset = !idle && reset;
      drop = reset = false;
      return out;
    },
    // 'camera' | 'pause' | 'confirm' | 'move' (dir) | 'back'
    on(type, fn) { const off = bus.on(type, fn); offs.push(off); return off; },
    rumble(strength, ms) {
      if (settings.reducedMotion) return;
      if (bus.kind === 'touch') { if (strength > 0.3) navigator.vibrate?.(Math.min(ms, 60)); return; }
      if (bus.kind === 'pad') pad()?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => {});
    },
    get kind() { return bus.kind; },
    dispose() {
      cancelAnimationFrame(frame);
      for (const off of [...listeners, ...offs]) off();
      touch.dispose();
    },
  };
}
