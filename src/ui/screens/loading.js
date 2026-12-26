import { h } from '../dom.js';
import { course, km, planSvg, profileSvg } from '../course.js';
import { settings } from '../settings.js';
import { bus } from '../bus.js';
import { prompt } from '../keys.js';
import { stat } from './common.js';

const TIPS = [
  'Brake before the corner, not in it. Speed you keep on the straight is free.',
  'Sit in another kart’s slipstream, then pull out as you reach it.',
  'A sandbag thrown on the racing line makes a mess of whoever is behind.',
  'Land jumps with the wheels straight.',
  'On dirt and snow a little slide turns you; a big one stops you.',
];

export function loading(ui, data) {
  const id = data?.track ?? ui.state.track ?? ui.trackIds[0], c = course(id);
  const bar = h('i'), pct = h('span', { class: 'load-pct' }, '0%');
  const tip = h('p', { class: 'tip' }, data?.tip ?? TIPS[Math.floor(Math.random() * TIPS.length)]);
  const set = (fraction, text) => {
    const f = Math.max(0, Math.min(1, fraction ?? 0));
    bar.style.transform = `scaleX(${f})`;
    pct.textContent = `${Math.round(f * 100)}%`;
    if (text) tip.textContent = text;
  };
  set(data?.progress);
  const keys = bus.kind === 'touch' ? null : h('p', { class: 'load-keys' },
    [['tuck', 'Tuck'], ['brake', 'Brake'], ['slide', 'Slide'], ['drop', 'Throw bag'], ['reset', 'Reset']].map(([a, n]) => h('span', {}, h('kbd', {}, prompt(a, bus.kind, settings.keys)), n)));
  return {
    el: h('div', { class: 'screen loading' },
      h('div', { class: 'load-text' },
        h('p', { class: 'sheet-place' }, c.def.place),
        h('h1', {}, c.def.name),
        h('p', { class: 'sheet-blurb' }, c.def.blurb),
        h('dl', { class: 'stats' }, stat('Length', km(c.length)), stat('Drop', `${Math.round(c.drop)} m`), stat('Average grade', `${c.grade.toFixed(1)}%`))),
      h('div', { class: 'load-plan' }, planSvg(c)),
      h('div', { class: 'load-bottom' }, profileSvg(c), tip, keys, h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Loading' }, h('b', {}, bar), pct))),
    progress: set,
    track: id,
    back: () => {},
  };
}
