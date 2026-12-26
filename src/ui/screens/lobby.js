import { h, button, segmented, stepper, colour } from '../dom.js';
import { rail, head, label, courseSheet } from './common.js';
import { courseList } from './tracks.js';

export const inviteLink = (code) => `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;

export function lobby(ui, data) {
  let state = data ?? ui.state.room ?? { code: '', players: [], track: ui.trackIds[0], bots: 0, public: false };
  const count = () => (typeof state.bots === 'number' ? state.bots : state.bots?.count ?? 0);
  const host = () => state.host === state.me;
  const mine = () => state.players.find((p) => p.id === state.me);

  const code = h('strong', { class: 'room-code' });
  const link = h('input', { type: 'text', class: 'field link', readonly: true, hidden: true, 'aria-label': 'Invite link' });
  const copy = button('Copy invite link', async () => {
    const url = inviteLink(state.code);
    try { await navigator.clipboard.writeText(url); ui.toast('Invite link copied'); } catch { link.hidden = false; link.value = url; link.focus(); link.select(); }
  });
  const list = h('ol', { class: 'entries', 'aria-label': 'Drivers' });
  const tally = h('span', { class: 'note' });

  const chatLog = h('ol', { class: 'chat-log', 'aria-live': 'polite' });
  const chatIn = h('input', { type: 'text', class: 'field', maxlength: '160', autocomplete: 'off', placeholder: 'Message', 'aria-label': 'Chat message' });
  const send = () => { const text = chatIn.value.trim(); if (text) ui.emit('chat', text); chatIn.value = ''; };
  chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) send(); });
  const addChat = (m) => {
    const from = m.name ?? state.players.find((p) => p.id === (m.from ?? m.id))?.name ?? '';
    chatLog.append(h('li', {}, from && h('b', {}, from), m.text ?? ''));
    while (chatLog.children.length > 60) chatLog.firstChild.remove();
    chatLog.scrollTop = chatLog.scrollHeight;
  };

  const settingsBox = h('div', { class: 'host-box' });
  const ready = button('Ready', () => { ui.emit('ready', !mine()?.ready); });
  const start = button('Start race', () => ui.emit('start'), { class: 'primary' });
  const change = (patch) => ui.emit('room-settings', { track: state.track, bots: count(), public: !!state.public, ...patch });

  let settingsKey = '';
  function drawSettings() {
    const key = `${host()}|${state.track}|${count()}|${!!state.public}`;
    if (key === settingsKey) return;
    settingsKey = key;
    const focused = settingsBox.contains(document.activeElement) ? [...settingsBox.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    const humans = state.players.filter((p) => !p.bot).length;
    settingsBox.replaceChildren(...(host()
      ? [label('Course'), courseList(ui, state.track, (track) => change({ track })),
        h('div', { class: 'row' }, label('Bots'), stepper('Bots', { value: count(), min: 0, max: Math.max(0, 8 - humans) }, (bots) => change({ bots }))),
        h('div', { class: 'row' }, label('Room'), segmented('Room visibility', [[true, 'Public'], [false, 'Private']], !!state.public, (pub) => change({ public: pub })))]
      : [courseSheet(state.track), h('p', { class: 'note' }, `${count()} bots. The host picks the course and starts.`)]).flat());
    if (focused >= 0) settingsBox.querySelectorAll('button')[focused]?.focus();
  }

  function update(next) {
    state = next;
    code.textContent = state.code;
    const humans = state.players.filter((p) => !p.bot);
    const waiting = humans.filter((p) => !p.ready && p.id !== state.host).length;
    tally.textContent = `${state.players.length} of 8${waiting ? `, ${waiting} not ready` : ' on the grid'}`;
    list.replaceChildren(...state.players.map((p, i) => h('li', { class: `${p.id === state.me ? 'me' : ''} ${p.online === false ? 'gone' : ''}` },
      h('span', { class: 'entry-n' }, String(p.look?.number ?? i + 1)),
      h('i', { class: 'mark' }),
      h('span', { class: 'entry-name' }, p.name),
      host() && !p.bot && p.id !== state.me
        ? button('Remove', () => ui.emit('kick', p.id), { class: 'small', 'aria-label': `Remove ${p.name}` })
        : h('span', { class: 'entry-tag' }, p.id === state.host ? 'Host' : p.bot ? 'Bot' : p.ping ? `${Math.round(p.ping)} ms` : ''),
      h('span', { class: `entry-state ${p.ready || p.bot ? 'ok' : ''}` }, p.online === false ? 'Lost' : p.ready || p.bot ? 'Ready' : 'Not ready'))));
    [...list.querySelectorAll('.mark')].forEach((el, i) => { el.style.background = colour(ui.paints.find((q) => q.id === state.players[i].look?.paint)?.color); });
    const me = mine();
    ready.textContent = me?.ready ? 'Cancel ready' : 'I’m ready';
    ready.classList.toggle('primary', !host() && !me?.ready);
    start.hidden = !host();
    drawSettings();
  }
  update(state);
  for (const m of ui.state.chat) addChat(m);

  return {
    el: h('div', { class: 'screen lobby' },
      rail('left', head('Lobby', ui.back),
        h('div', { class: 'code-block' }, label('Room code'), code), h('div', { class: 'join' }, copy, button('Garage', () => ui.go('garage'))), link,
        h('div', { class: 'row' }, label('Grid'), tally), list,
        h('div', { class: 'foot' }, ready, start)),
      rail('right', settingsBox, label('Chat'), chatLog, h('div', { class: 'join' }, chatIn, button('Send', send)))),
    focus: host() ? start : ready,
    update,
    chat: addChat,
  };
}
