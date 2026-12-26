import { h, button, segmented, stepper } from '../dom.js';
import { course, km } from '../course.js';
import { settings, saveSettings } from '../settings.js';
import { rail, head, label, courseSheet } from './common.js';

const SKILLS = [[0.3, 'Easy'], [0.6, 'Medium'], [0.85, 'Hard'], [1, 'Expert']];

export function courseList(ui, selected, onpick) {
  const items = ui.trackIds.map((id, i) => {
    const c = course(id);
    return h('button', { type: 'button', class: 'course', 'aria-pressed': String(id === selected), 'data-id': id },
      h('span', { class: 'course-n' }, String(i + 1)), h('span', { class: 'course-name' }, c.def.name), h('span', { class: 'course-km' }, km(c.length)));
  });
  for (const item of items) item.addEventListener('click', () => {
    for (const other of items) other.setAttribute('aria-pressed', String(other === item));
    onpick(item.dataset.id);
  });
  const el = h('div', { class: 'courses', role: 'group', 'aria-label': 'Course' }, items);
  el.set = (id) => { for (const item of items) item.setAttribute('aria-pressed', String(item.dataset.id === id)); };
  el.items = items;
  return el;
}

export function tracks(ui) {
  if (!ui.trackIds.includes(settings.track)) [settings.track] = ui.trackIds;
  let sheet = courseSheet(settings.track);
  const right = rail('right wide', sheet);
  const list = courseList(ui, settings.track, (id) => {
    settings.track = id; saveSettings();
    const next = courseSheet(id);
    sheet.replaceWith(next); sheet = next;
    ui.emit('track', id);
  });
  const set = (key) => (v) => { settings[key] = v; saveSettings(); };
  const skill = segmented('Bot skill', SKILLS, settings.skill, set('skill'));
  const bots = stepper('Bots', { value: settings.bots, min: 0, max: 7, format: (n) => (n === 0 ? 'None' : String(n)) }, set('bots'));
  const start = button('Start race', () => ui.emit('solo', { track: settings.track, bots: settings.bots, skill: settings.skill }), { class: 'primary' });
  return {
    el: h('div', { class: 'screen' },
      rail('left', head('Race solo', ui.back), label('Course'), list,
        h('div', { class: 'row' }, label('Bots'), bots),
        label('Bot skill'), skill,
        h('div', { class: 'foot' }, start)),
      right),
    focus: start,
  };
}
