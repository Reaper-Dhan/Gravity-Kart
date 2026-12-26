// Tiny DOM builders. Text always goes in as text, never as markup.
const SVG = 'http://www.w3.org/2000/svg';

function fill(el, props, children) {
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.setAttribute('class', value);
    else if (key === 'style') Object.assign(el.style, value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}
export const h = (tag, props = {}, ...children) => fill(document.createElement(tag), props, children);
export const s = (tag, props = {}, ...children) => fill(document.createElementNS(SVG, tag), props, children);

export const button = (label, onclick, props = {}) => h('button', { type: 'button', ...props, class: `btn ${props.class ?? ''}`, onclick }, label);

// One choice out of a few. options: [[value, label]]
export function segmented(label, options, value, onpick) {
  const buttons = options.map(([v, text]) => h('button', { type: 'button', class: 'seg', 'aria-pressed': String(v === value), 'data-v': String(v) }, text));
  buttons.forEach((b, i) => b.addEventListener('click', () => {
    for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
    onpick(options[i][0]);
  }));
  const el = h('div', { class: 'segs', role: 'group', 'aria-label': label }, buttons);
  el.set = (v) => { for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
  return el;
}

// Minus, value, plus: easy with a thumb, a mouse or a d-pad.
export function stepper(label, { value, min, max, format = String }, onchange) {
  const output = h('output', { class: 'step-value' }, format(value));
  const set = (v) => {
    value = Math.max(min, Math.min(max, v));
    output.textContent = format(value);
    onchange(value);
  };
  return h('div', { class: 'stepper', role: 'group', 'aria-label': label },
    button('−', () => set(value - 1), { class: 'step', 'aria-label': `${label}: less` }),
    output,
    button('+', () => set(value + 1), { class: 'step', 'aria-label': `${label}: more` }));
}

export function clock(ms) {
  if (!Number.isFinite(ms)) return '–:––.––';
  const cs = Math.floor(Math.max(0, ms) / 10), m = Math.floor(cs / 6000), sec = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${m}:${sec < 10 ? '0' : ''}${sec}.${c < 10 ? '0' : ''}${c}`;
}
export const delta = (seconds) => `${seconds < 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)}`;
export const colour = (c) => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : c ?? '#888888');
