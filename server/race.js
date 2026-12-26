// One race: who is in it, their last accepted states, the sandbags, the finish order.
// Plain data throughout so that a room can be stored and restored.
import { getTrack } from '../src/tracks/index.js';
import { createEntry, acceptState, acceptFinish } from './validate.js';

const THROW_GAP_MS = 500;
const MAX_LOOSE = 24;

export function createRace(trackId, seed, racers) {
  const track = getTrack(trackId);
  return {
    track: trackId, seed, startAt: 0, endAt: null, loadBy: 0,
    grid: racers.map((p) => p.id),
    karts: Object.fromEntries(racers.map((p, i) => [p.id, { ...createEntry(track, i), id: p.id, name: p.name, look: p.look, bot: p.bot, loaded: p.bot, left: false, nextThrow: 0 }])),
    bags: {}, thrown: {}, nextThrown: 1, runnerSeen: 0,
  };
}

export const raceStart = (race) => ({ track: race.track, seed: race.seed, startAt: race.startAt, grid: race.grid });

/** A decoded record from the kart's owner. Returns 'ok', 'stale' or the reason it was refused. */
export const takeState = (race, record, now) => acceptState(getTrack(race.track), race.karts[record.id], record, now - race.startAt);

/** First claim wins. Returns what to tell everyone or, marked `claimer`, only the one who was too late. */
export function takeBag(race, id, bagId, now, backMs) {
  const bag = getTrack(race.track).bags[bagId], kart = race.karts[id];
  if (!bag) return null;
  const held = race.bags[bagId];
  if (held && held.backAt > now) return { claimer: true, bagId, by: held.by, backAt: held.backAt };
  if (Math.abs(kart.s - bag.s) > 12 || Math.abs(kart.d - bag.d) > 5) return null;
  race.bags[bagId] = { by: id, backAt: now + backMs };
  return { bagId, by: id, backAt: now + backMs };
}

export function throwBag(race, id, m, now, lifeMs) {
  const kart = race.karts[id];
  if (now < kart.nextThrow || Object.keys(race.thrown).length >= MAX_LOOSE) return null;
  if (kart.x === null || Math.hypot(m.x - kart.x, m.y - kart.y, m.z - kart.z) > 25 || Math.abs(m.s - kart.s) > 25) return null;
  kart.nextThrow = now + THROW_GAP_MS;
  const thrown = { id: race.nextThrown++, by: id, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, s: m.s, d: m.d, at: now, until: now + lifeMs };
  race.thrown[thrown.id] = thrown;
  return thrown;
}

export function hitThrown(race, id, thrownId, now) {
  const bag = race.thrown[thrownId], kart = race.karts[id];
  if (!bag || (bag.by === id && now - bag.at < 1000) || Math.abs(kart.s - bag.s) > 45) return false;
  delete race.thrown[thrownId];
  return true;
}

export function expireThrown(race, now) {
  const gone = Object.values(race.thrown).filter((b) => b.until <= now).map((b) => b.id);
  for (const id of gone) delete race.thrown[id];
  return gone;
}

/** Returns the place taken, or 0 if the claim is not believed. */
export function finishKart(race, id, ms, now) {
  const kart = race.karts[id];
  if (!acceptFinish(getTrack(race.track), kart, ms, now - race.startAt)) return 0;
  kart.ms = ms;
  return Object.values(race.karts).filter((k) => k.ms !== null).length;
}

export const allFinished = (race) => Object.values(race.karts).every((k) => k.ms !== null || k.left);

/** Finishers by time, then everyone else by how far they got. */
export function standings(race) {
  return Object.values(race.karts)
    .sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || Number(a.left) - Number(b.left) || b.s - a.s)
    .map((k, i) => ({ id: k.id, name: k.name, look: k.look, bot: k.bot, place: i + 1, ms: k.ms, left: k.left }));
}
