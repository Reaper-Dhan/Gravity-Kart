import { h, button, clock, colour } from '../dom.js';
import { course } from '../course.js';
import { settings, bestTime } from '../settings.js';
import { rail } from './common.js';

export function results(ui, data) {
  const id = data.track ?? ui.state.track;
  const online = data.online ?? ui.state.online;
  const room = ui.state.room;
  const hosting = online && (data.host ?? (!!room && room.host === room.me));
  const player = (r) => room?.players.find((p) => p.id === r.id);
  const isMe = (r) => r.me ?? r.id === room?.me;
  const nameOf = (r) => r.name ?? player(r)?.name ?? '';
  const paintOf = (r) => colour(ui.paints.find((p) => p.id === (r.look?.paint ?? r.paint ?? player(r)?.look?.paint))?.color);
  const time = (r) => (Number.isFinite(r.ms) ? r.ms : null);

  const podium = h('ol', { class: 'podium', 'aria-hidden': 'true' });
  const body = h('tbody');
  const record = h('p', { class: 'record', hidden: true });

  function update(list) {
    const rows = [...list].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || (time(a) ?? 1e12) - (time(b) ?? 1e12));
    const winner = rows.length ? time(rows[0]) : null;
    const step = (i) => {
      const r = rows[i];
      if (!r) return null;
      const mark = h('i', { class: 'mark' });
      mark.style.background = paintOf(r);
      return h('li', { class: `step p${i + 1}` }, h('span', { class: 'step-name' }, nameOf(r)), mark, h('span', { class: 'step-block' }, String(i + 1)));
    };
    podium.replaceChildren(...[step(1), step(0), step(2)].filter(Boolean));
    body.replaceChildren(...rows.map((r, i) => {
      const t = time(r), mark = h('i', { class: 'mark' });
      mark.style.background = paintOf(r);
      const running = r.progress === undefined ? 'Racing' : `${Math.round(r.progress * 100)}%`;
      return h('tr', { class: `${isMe(r) ? 'me' : ''} ${t === null ? 'running' : ''}` },
        h('td', {}, String(r.place ?? i + 1)), h('td', {}, mark), h('td', { class: 'who' }, nameOf(r)),
        h('td', {}, t !== null ? clock(t) : r.dnf ? 'DNF' : running),
        h('td', {}, t === null || winner === null || i === 0 ? '' : `+${((t - winner) / 1000).toFixed(2)}`));
    }));

    const mine = rows.find(isMe), ms = mine && time(mine);
    const last = ui.state.finish; // what the best was before this run
    const improved = ms !== null && last && (last.best === null || last.ms < last.best);
    const best = data.best ?? bestTime(id);
    record.hidden = !improved && best === null;
    record.classList.toggle('new', !!improved);
    record.textContent = improved
      ? `New personal best ${clock(ms)}${last.best === null ? '' : `, ${((last.best - last.ms) / 1000).toFixed(2)} s faster`}`
      : `Your best ${clock(best)}`;
  }
  update(data.rows ?? []);

  const next = id && ui.trackIds[(ui.trackIds.indexOf(id) + 1) % ui.trackIds.length];
  // the server owns an online rematch; a solo one is simply the race again
  const again = button(!online ? 'Race again' : hosting ? 'Rematch' : 'Vote for a rematch', () => { ui.resetHud(); ui.emit(online ? 'rematch' : 'restart'); }, { class: 'primary' });
  return {
    el: h('div', { class: 'screen results' },
      rail('right wide',
        h('header', { class: 'head' }, h('h1', {}, 'Result'), id && h('p', { class: 'note' }, course(id).def.name)),
        podium,
        h('table', { class: 'classification' }, h('thead', {}, h('tr', {}, ['Pos', '', 'Driver', 'Time', 'Gap'].map((t) => h('th', {}, t)))), body),
        record,
        h('div', { class: 'foot' }, again,
          !online && next && button('Next course', () => { ui.resetHud(); settings.track = next; settings.save(); ui.emit('solo', { track: next, bots: settings.bots, skill: settings.skill }); }, { 'aria-label': `Next course: ${course(next).def.name}` }),
          button(online ? 'Leave' : 'Main menu', () => ui.emit(online ? 'leave' : 'quit'))))),
    focus: again,
    update,
    back: () => {},
  };
}
