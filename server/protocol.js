// Shape, size and rate checks for everything a client can send. Nothing here touches a room.
import { CODE_ALPHABET, CODE_LENGTH, MAX_CHAT } from '../src/net/shared.js';
import { TRACK_IDS } from '../src/tracks/index.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, limit) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit;
const isSlug = (v) => typeof v === 'string' && /^[a-z0-9_-]{1,24}$/i.test(v);
const CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

// Names are shown to strangers. Look-alikes are folded first.
const FOLD = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };
const RUDE = /n+i+g+(?:g+|u+)(?:e+r+|a+)|f+a+g+g+o+t|f+u+c+k|c+u+n+t+(?!h)|h+i+t+l+e+r|m+a+d+a+r+c+h+o+d|b+h+e+n+c+h+o+d|c+h+u+t+i+y+a|b+i+t+c+h/;
export const isRude = (text) => RUDE.test(text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[0134578@$!|]/g, (c) => FOLD[c] ?? c).replace(/[^a-z]+/g, ''));

export function sanitiseName(raw) {
  const clean = String(raw ?? '').slice(0, 200).replace(/\s+/gu, ' ').replace(/[\p{C}<>]/gu, '').trim();
  const name = [...clean].slice(0, 16).join('').trim();
  return name && !isRude(name) ? name : 'Racer';
}

/** One line of plain text, or ''. The UI escapes it; this only tidies. */
export function sanitiseChat(raw) {
  const line = String(raw).slice(0, 640).replace(/\s+/gu, ' ').replace(/\p{C}/gu, '').replace(/(\p{M}{3})\p{M}+/gu, '$1').trim();
  return [...line].slice(0, MAX_CHAT).join('').replace(/\S+/gu, (w) => (isRude(w) ? '***' : w)).trim();
}

export function sanitiseLook(look) {
  return {
    kart: isSlug(look?.kart) ? look.kart : null,
    paint: isSlug(look?.paint) ? look.paint : null,
    number: isInt(look?.number, 0, 99) ? look.number : 1,
  };
}

const track = (v) => (TRACK_IDS.includes(v) ? v : null);
const bots = (v) => (isInt(v, 0, 7) ? v : null);
const who = (m) => isInt(m.id, 0, 255);
const entry = (m) => ({ name: sanitiseName(m.name), look: sanitiseLook(m.look) });
const just = (t) => () => ({ t });

const PARSERS = {
  list: just('list'),
  unlist: just('unlist'),
  leave: just('leave'),
  start: just('start'),
  loaded: just('loaded'),
  create: (m) => ({ t: 'create', ...entry(m), track: track(m.track), bots: bots(m.bots) ?? 0, public: m.public === true }),
  quick: (m) => ({ t: 'quick', ...entry(m) }),
  join: (m) => typeof m.code === 'string' && CODE.test(m.code.toUpperCase()) && { t: 'join', code: m.code.toUpperCase(), ...entry(m) },
  rejoin: (m) => typeof m.code === 'string' && CODE.test(m.code) && typeof m.token === 'string' && /^[a-f0-9]{32}$/.test(m.token)
    && { t: 'rejoin', code: m.code, token: m.token },
  look: (m) => ({ t: 'look', look: sanitiseLook(m.look) }),
  ready: (m) => typeof m.ready === 'boolean' && { t: 'ready', ready: m.ready },
  set: (m) => ({ t: 'set', track: track(m.track), bots: bots(m.bots), public: typeof m.public === 'boolean' ? m.public : null }),
  kick: (m) => who(m) && { t: 'kick', id: m.id },
  rematch: (m) => ({ t: 'rematch', track: track(m.track) }),
  chat: (m) => typeof m.text === 'string' && { t: 'chat', text: m.text },
  ping: (m) => isNum(m.c, 1e12) && { t: 'ping', c: m.c, rtt: isInt(m.rtt, 0, 60000) ? m.rtt : 0 },
  take: (m) => who(m) && isInt(m.bag, 0, 4095) && { t: 'take', id: m.id, bag: m.bag },
  throw: (m) => who(m) && [m.x, m.y, m.z, m.s, m.d].every((v) => isNum(v, 1e5)) && [m.vx, m.vy, m.vz].every((v) => isNum(v, 80))
    && { t: 'throw', id: m.id, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, s: m.s, d: m.d },
  hit: (m) => who(m) && isInt(m.thrown, 0, 1e9) && { t: 'hit', id: m.id, thrown: m.thrown },
  finish: (m) => who(m) && isInt(m.ms, 0, 3600000) && { t: 'finish', id: m.id, ms: m.ms },
};

/** Parse one text frame. Returns a clean message (unknown fields dropped) or null. */
export function parseMessage(text) {
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  if (!isObject(m) || typeof m.t !== 'string' || !Object.hasOwn(PARSERS, m.t)) return null;
  return PARSERS[m.t](m) || null;
}

/** Token bucket: take() is false once the burst is spent and refill has not caught up. */
export function bucket(burst, perSecond, now) {
  let tokens = burst, last = now();
  return {
    take() {
      const t = now();
      tokens = Math.min(burst, tokens + ((t - last) / 1000) * perSecond);
      last = t;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
}
