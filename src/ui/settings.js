// One live object for everything the player chooses, shared with main. Storage can be blocked: then it lives in memory.
const PREFIX = 'gravity-kart:';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* memory only */ }
};

export const ACTIONS = [
  ['tuck', 'Tuck / push off'], ['brake', 'Brake'], ['left', 'Steer left'], ['right', 'Steer right'], ['slide', 'Slide (rear brake)'],
  ['drop', 'Throw sandbag'], ['camera', 'Change camera'], ['horn', 'Horn'], ['look', 'Look back'],
];
const KEYS = {
  tuck: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], slide: ['Space'],
  drop: ['KeyE', 'ShiftLeft', 'ShiftRight'], camera: ['KeyC'], horn: ['KeyH'], look: ['KeyB'],
};
const defaults = () => ({
  name: `Driver ${10 + Math.floor(Math.random() * 90)}`, kart: null, paint: null, number: 1 + Math.floor(Math.random() * 99),
  track: 'alpine', bots: 5, skill: 0.6, bests: {}, // bests: { trackId: ms }
  quality: 'auto', master: 0.8, effects: 0.9, music: 0.6, camera: 'helmet', fov: 70, units: 'kmh', motionBlur: true, cbMarkers: false, touchSteer: 'zones',
  reducedMotion: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  keys: structuredClone(KEYS),
});

const stored = read('settings', {});
export const settings = { ...defaults(), ...stored, keys: { ...structuredClone(KEYS), ...stored.keys } };
export const saveSettings = () => write('settings', settings);
if (stored.name && !stored.firstPerson) settings.camera = 'helmet'; // the game was seen from behind the kart before
settings.firstPerson = true;
delete settings.keys.reset; // older versions had such a key
settings.save = saveSettings; // functions are dropped by JSON
saveSettings(); // keeps the random name and number for next time

export const resetKeys = () => { settings.keys = structuredClone(KEYS); saveSettings(); };

// Gives the key to one action and takes it from any other.
export function bindKey(action, code) {
  for (const list of Object.values(settings.keys)) { const i = list.indexOf(code); if (i >= 0) list.splice(i, 1); }
  settings.keys[action] = [code, ...settings.keys[action].slice(1)];
  saveSettings();
}

export const bestTime = (track) => settings.bests?.[track] ?? null;

// Times along the player's best run, for the split.
const splits = read('splits', {});
export const bestSplits = (track) => splits[track] ?? null;
export const saveSplits = (track, list) => { splits[track] = list; write('splits', splits); };

export const firstVisit = () => !read('howto', false);
export const seenHowto = () => write('howto', true);
