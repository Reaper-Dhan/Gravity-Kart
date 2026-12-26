import { h, button, segmented } from '../dom.js';
import { settings, saveSettings, bindKey, resetKeys, ACTIONS } from '../settings.js';
import { keyName } from '../keys.js';
import { bus } from '../bus.js';
import { rail, head } from './common.js';

const PAGES = [['game', 'Driving'], ['display', 'Picture and sound'], ['keys', 'Controls']];
let page = 'game';

export function settingsScreen(ui) {
  const set = (key, value) => { settings[key] = value; saveSettings(); ui.applySettings(); ui.emit('settings', settings); };
  const field = (name, control) => h('div', { class: 'setting' }, h('span', { class: 'setting-name' }, name), control);
  const choice = (name, key, options) => field(name, segmented(name, options, settings[key], (v) => set(key, v)));
  const slider = (name, key, min, max, step, format) => {
    const out = h('output', {}, format(settings[key]));
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(settings[key]), 'aria-label': name });
    input.addEventListener('input', () => { out.textContent = format(Number(input.value)); set(key, Number(input.value)); });
    return field(name, h('div', { class: 'slider' }, input, out));
  };
  const percent = (v) => `${Math.round(v * 100)}%`;
  const off = [[false, 'Off'], [true, 'On']];

  let stopCapture = () => {};
  const bindings = () => {
    const rows = ACTIONS.map(([action, name]) => {
      const key = h('button', { type: 'button', class: 'bind', 'data-action': action, 'aria-label': `${name}: change key` });
      const draw = () => { key.textContent = keyName(settings.keys[action][0]); };
      key.addEventListener('click', () => {
        stopCapture();
        key.textContent = 'Press a key';
        key.classList.add('waiting');
        stopCapture = () => { bus.capture = null; key.classList.remove('waiting'); draw(); stopCapture = () => {}; };
        bus.capture = (code) => {
          stopCapture();
          if (!code) return;
          bindKey(action, code);
          ui.emit('settings', settings);
          for (const other of body.querySelectorAll('.bind')) other.textContent = keyName(settings.keys[other.dataset.action][0]);
        };
      });
      draw();
      return field(name, key);
    });
    return [h('div', { class: 'bindings' }, rows),
      button('Reset keys', () => { stopCapture(); resetKeys(); ui.emit('settings', settings); draw('keys'); body.querySelector('.bind')?.focus(); }),
      choice('Touch steering', 'touchSteer', [['zones', 'Thumb pad'], ['tilt', 'Tilt']]),
      h('p', { class: 'note' }, 'Gamepad: left stick steers, RT tuck, LT brake, A push, B slide, X throw, Y camera, LB look back, RB horn, View reset.')];
  };

  const PAGE = {
    game: () => [
      choice('Camera', 'camera', [['helmet', 'First person'], ['hood', 'Nose'], ['chase', 'Behind'], ['close', 'Close'], ['tv', 'TV']]),
      slider('Field of view', 'fov', 55, 90, 1, (v) => `${v}°`),
      choice('Speed', 'units', [['kmh', 'km/h'], ['mph', 'mph']]),
      choice('Motion blur', 'motionBlur', off),
      choice('Reduced motion', 'reducedMotion', off),
      choice('Shape and number markers', 'cbMarkers', off),
    ],
    display: () => [
      choice('Graphics', 'quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]),
      h('p', { class: 'note' }, 'Auto picks what your machine can hold at a steady frame rate.'),
      slider('Master volume', 'master', 0, 1, 0.05, percent),
      slider('Effects volume', 'effects', 0, 1, 0.05, percent),
      slider('Music volume', 'music', 0, 1, 0.05, percent),
    ],
    keys: bindings,
  };
  const body = h('div', { class: 'settings-body' });
  const draw = (id) => { stopCapture(); page = id; body.replaceChildren(...PAGE[id]()); };
  const tabs = segmented('Settings pages', PAGES, page, draw);
  tabs.classList.add('tabs');
  draw(page);
  return {
    el: h('div', { class: 'screen' }, rail('left settings', head('Settings', ui.back), tabs, body, h('div', { class: 'foot' }, button('Done', ui.back, { class: 'primary' })))),
    focus: tabs.querySelector('[aria-pressed="true"]'),
    leave: () => stopCapture(),
  };
}
