// Pieces every menu shares.
import { h, button, clock } from '../dom.js';
import { course, km, planSvg, profileSvg, DIFFICULTY } from '../course.js';
import { bestTime } from '../settings.js';

export const rail = (side, ...children) => h('section', { class: `rail ${side}` }, children);
export const head = (title, back, note) => h('header', { class: 'head' },
  back && button('Back', back, { class: 'back' }),
  h('h1', {}, title),
  note && h('p', { class: 'note' }, note));
export const label = (text) => h('h2', { class: 'label' }, text);

export const stat = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, value));

const difficulty = (n) => h('span', { class: 'pips', 'aria-label': `${DIFFICULTY[n]}, ${n} of 3` },
  [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })), DIFFICULTY[n]);

export function courseSheet(id, { plan = true } = {}) {
  const c = course(id), best = bestTime(id);
  return h('article', { class: 'sheet' },
    h('h2', { class: 'sheet-name' }, c.def.name),
    h('p', { class: 'sheet-place' }, c.def.place),
    h('p', { class: 'sheet-blurb' }, c.def.blurb),
    plan && planSvg(c),
    h('dl', { class: 'stats' },
      stat('Length', km(c.length)), stat('Drop', `${Math.round(c.drop)} m`), stat('Average grade', `${c.grade.toFixed(1)}%`), stat('Difficulty', difficulty(c.difficulty))),
    h('figure', { class: 'elevation' }, profileSvg(c),
      h('ol', { class: 'marks', 'aria-label': 'Landmarks' }, c.marks.map((m) => h('li', { style: { left: `${(m.m / c.length) * 100}%` } }, m.label))),
      h('figcaption', {}, h('span', {}, 'Start'), h('span', {}, best === null ? 'No personal best yet' : `Your best ${clock(best)}`), h('span', {}, 'Finish'))));
}

export const HOWTO = [
  ['Gravity is your engine', 'There is no throttle. Pick a clean line and do not waste speed.'],
  ['Tuck to go faster', 'Get your head down on the straights. Sit up to steer and brake.'],
  ['Weight is speed', 'Sandbags make you faster downhill and worse in corners. Throw them when it matters.'],
];
export const howto = () => h('ol', { class: 'howto' }, HOWTO.map(([title, text], i) => h('li', {}, h('b', {}, String(i + 1)), h('div', {}, h('strong', {}, title), h('p', {}, text)))));
