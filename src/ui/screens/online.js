import { h, button } from '../dom.js';
import { course } from '../course.js';
import { settings } from '../settings.js';
import { CODE_LENGTH } from '../../net/shared.js';
import { rail, head, label } from './common.js';

export const cleanCode = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

export function online(ui, data) {
  const code = h('input', { type: 'text', class: 'field code-in', maxlength: String(CODE_LENGTH), autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters', placeholder: 'Code', 'aria-label': 'Room code', value: cleanCode(data?.code) });
  const join = () => { const c = cleanCode(code.value); if (c) ui.emit('join', { code: c }); else { code.focus(); ui.toast('Type a room code first'); } };
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  const status = h('p', { class: 'status', role: 'status' });
  const setStatus = (s) => { status.textContent = s === 'connecting' ? 'Connecting…' : s === 'reconnecting' ? 'Cannot reach the server. Retrying…' : ''; };
  setStatus(ui.state.status);
  const quick = button('Quick race', () => ui.emit('quick'), { class: 'primary' });
  const open = button('Create public room', () => ui.emit('create', { track: settings.track, bots: settings.bots, public: true }));
  const closed = button('Create private room', () => ui.emit('create', { track: settings.track, bots: settings.bots, public: false }));
  const joinButton = button('Join', join);

  const list = h('ul', { class: 'rooms' });
  const empty = h('p', { class: 'note empty' }, 'Looking for open rooms…');
  const setRooms = (rooms) => {
    const keep = list.contains(document.activeElement) ? document.activeElement.dataset.code : null;
    list.replaceChildren(...rooms.map((r) => {
      const n = Array.isArray(r.players) ? r.players.length : r.players ?? 0, max = r.max ?? 8;
      const racing = r.phase && r.phase !== 'lobby';
      const item = h('button', { type: 'button', class: 'room', 'data-code': r.code, disabled: n >= max, onclick: () => ui.emit('join', { code: r.code }) },
        h('span', { class: 'room-host' }, r.host ?? r.name ?? r.code),
        h('span', { class: 'room-course' }, r.track ? course(r.track).def.name : ''),
        h('span', { class: 'room-count' }, `${n}/${max}`),
        h('span', { class: 'room-state' }, n >= max ? 'Full' : racing ? 'Racing' : 'Open'));
      return h('li', {}, item);
    }));
    empty.textContent = rooms.length ? '' : 'No open rooms right now. Create one and share the code.';
    if (keep) list.querySelector(`[data-code="${CSS.escape(keep)}"]`)?.focus();
  };
  if (data?.rooms) setRooms(data.rooms);
  const refresh = button('Refresh', () => ui.emit('rooms'), { class: 'small' });
  ui.emit('rooms');
  return {
    el: h('div', { class: 'screen' },
      rail('left', head('Race online', ui.back), quick, h('p', { class: 'note' }, 'Drops you into the next open race.'),
        label('Join a friend'), h('div', { class: 'join' }, code, joinButton),
        label('Host your own'), open, closed, status),
      rail('right wide', h('div', { class: 'row' }, label('Public rooms'), refresh), h('div', { class: 'room-head', 'aria-hidden': 'true' }, h('span', {}, 'Host'), h('span', {}, 'Course'), h('span', {}, 'Grid'), h('span', {}, '')), list, empty)),
    focus: data?.code ? joinButton : quick,
    rooms: setRooms,
    status: setStatus,
  };
}
