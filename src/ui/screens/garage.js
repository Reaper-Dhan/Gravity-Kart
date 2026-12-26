import { h, button, colour } from '../dom.js';
import { settings, saveSettings } from '../settings.js';
import { rail, head, label } from './common.js';

export function garage(ui) {
  const change = () => { saveSettings(); ui.emit('look', ui.look()); };
  const blurb = h('p', { class: 'blurb' });
  const pickKart = (k) => {
    blurb.textContent = k?.blurb ?? '';
    for (const b of karts) b.setAttribute('aria-pressed', String(b.dataset.id === String(k?.id)));
  };
  const karts = ui.karts.map((k) => h('button', { type: 'button', class: 'choice', 'data-id': k.id, onclick: () => { settings.kart = k.id; pickKart(k); change(); } }, k.name));

  const paintName = h('span', { class: 'paint-name' });
  const pickPaint = (p) => {
    paintName.textContent = p?.name ?? '';
    for (const b of swatches) b.setAttribute('aria-pressed', String(b.dataset.id === String(p?.id)));
  };
  const swatches = ui.paints.map((p) => h('button', { type: 'button', class: 'swatch', 'data-id': p.id, 'aria-label': p.name, title: p.name, onclick: () => { settings.paint = p.id; pickPaint(p); change(); } }));
  swatches.forEach((b, i) => { b.style.background = colour(ui.paints[i].color); });

  const plate = h('output', { class: 'big-number' }, String(settings.number));
  const number = h('input', { type: 'range', min: '1', max: '99', value: String(settings.number), 'aria-label': 'Race number' });
  const setNumber = (n) => { settings.number = n; plate.textContent = String(n); number.value = String(n); change(); };
  number.addEventListener('input', () => setNumber(Number(number.value)));
  const nudge = (text, by, name) => button(text, () => setNumber(Math.max(1, Math.min(99, settings.number + by))), { class: 'step', 'aria-label': name });

  const name = h('input', { type: 'text', class: 'field', maxlength: '16', value: settings.name, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Driver name' });
  name.addEventListener('change', () => { settings.name = name.value.trim().slice(0, 16) || settings.name; name.value = settings.name; change(); });

  pickKart(ui.karts.find((k) => k.id === ui.look().kart));
  pickPaint(ui.paints.find((p) => p.id === ui.look().paint));
  const done = button('Done', ui.back, { class: 'primary' });
  ui.emit('garage-open');
  return {
    el: h('div', { class: 'screen' },
      rail('left', head('Garage', ui.back), label('Kart'), h('div', { class: 'choices' }, karts), blurb, h('p', { class: 'note' }, 'Every kart drives the same. Pick the one you like.')),
      rail('right', label('Driver name'), name,
        label('Race number'), h('div', { class: 'number' }, plate, h('div', { class: 'number-set' }, nudge('−', -1, 'Number down'), number, nudge('+', 1, 'Number up'))),
        h('div', { class: 'row' }, label('Paint'), paintName), h('div', { class: 'swatches' }, swatches),
        h('div', { class: 'foot' }, done))),
    focus: karts.find((b) => b.getAttribute('aria-pressed') === 'true') ?? done,
    leave: () => ui.emit('garage-close'),
  };
}
