import { h, button } from '../dom.js';
import { rail, head, label, howto } from './common.js';

export function pause(ui, data) {
  const online = data?.online ?? ui.state.online;
  const resume = button('Resume', () => ui.emit('resume'), { class: 'primary' });
  return {
    el: h('div', { class: 'screen pause' },
      rail('left', head('Paused', null, online ? 'The race carries on while this is open.' : 'The clock is stopped.'),
        h('div', { class: 'actions' }, resume,
          !online && button('Restart', () => { ui.resetHud(); ui.emit('restart'); }),
          button('Settings', () => ui.go('settings', { from: 'pause' })),
          button(online ? 'Leave race' : 'Quit to menu', () => ui.emit('quit'))),
        label('How to drive'), howto())),
    focus: resume,
    back: () => ui.emit('resume'),
  };
}
