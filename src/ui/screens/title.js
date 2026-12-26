import { h } from '../dom.js';
import { settings } from '../settings.js';

const ITEMS = [
  ['tracks', 'Race solo', 'Four courses, up to seven bots'],
  ['online', 'Race online', 'Quick race, public rooms or friends'],
  ['garage', 'Garage', 'Kart, paint and number'],
  ['settings', 'Settings', 'Graphics, sound and controls'],
];

export function title(ui) {
  const items = ITEMS.map(([screen, name, note], i) => h('button', { type: 'button', class: 'index-item', onclick: () => ui.go(screen, { from: 'title' }) },
    h('span', { class: 'index-n' }, `0${i + 1}`), h('span', { class: 'index-name' }, name), h('span', { class: 'index-note' }, note)));
  return {
    el: h('div', { class: 'screen title' },
      h('div', { class: 'masthead' },
        h('h1', { class: 'wordmark' }, h('span', {}, 'Gravity'), ' ', h('span', {}, 'Kart')),
        h('p', { class: 'strapline' }, 'Downhill racing. No engine.')),
      h('nav', { class: 'index', 'aria-label': 'Main menu' }, items),
      h('footer', { class: 'byline' }, h('span', { class: 'plate-number' }, String(settings.number)), h('span', {}, settings.name))),
    focus: items[0],
  };
}
