// Names for physical key codes, in the player's own layout when the browser can tell us.
let layout = null;
globalThis.navigator?.keyboard?.getLayoutMap?.().then((m) => { layout = m; }, () => {});

const NAMES = { Space: 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: 'R Shift', ControlLeft: 'Ctrl', ControlRight: 'R Ctrl', AltLeft: 'Alt', AltRight: 'R Alt', Enter: 'Enter', Tab: 'Tab' };
export const keyName = (code) => (!code ? '—' : NAMES[code] ?? layout?.get(code)?.toUpperCase() ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num '));

const PAD = { tuck: 'RT', brake: 'LT', slide: 'B', drop: 'X', reset: 'View', camera: 'Y', horn: 'RB', look: 'LB', left: 'L stick', right: 'L stick', push: 'A' };
const TOUCH = { tuck: 'Tuck', brake: 'Brake', slide: 'Slide', drop: 'Bag', reset: 'Reset', camera: 'Cam', push: 'Tuck' };
export const prompt = (action, kind, keys) => (kind === 'pad' ? PAD[action] : kind === 'touch' ? TOUCH[action] ?? action : keyName(keys[action === 'push' ? 'tuck' : action]?.[0]));
