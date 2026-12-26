// Is this state possible? No physics is run here: a kart has to be near the road, no faster than gravity
// could make it, and it cannot get further down the track than it had time to drive.
import { PHYSICS } from './config.js';
import { MAX_RACERS } from '../src/net/shared.js';

const spot = {};

/** A kart as the server tracks it, standing in grid slot `slot`. */
export function createEntry(track, slot) {
  const { s, d } = track.gridSlot(slot % MAX_RACERS);
  return { t: -1e9, s, d, x: null, y: null, z: null, speed: 0, credit: 10, cp: Math.floor(s / PHYSICS.checkpointM), ms: null };
}

/**
 * Checks `r` (a decoded record) against the kart's last accepted state and, if it passes, accepts it.
 * elapsed = ms since GO on the server. Returns 'ok', 'stale' (late or repeated: harmless) or what is wrong.
 */
export function acceptState(track, kart, r, elapsed) {
  if (r.t <= kart.t || r.t < elapsed - 10000) return 'stale';
  if (r.t > elapsed + 500) return 'from the future';
  if (![r.x, r.y, r.z, r.vx, r.vy, r.vz, r.s, r.d, r.speed].every(Number.isFinite)) return 'not a number';
  if (Math.hypot(r.vx, r.vy, r.vz) > PHYSICS.maxSpeed || Math.abs(r.speed) > PHYSICS.maxSpeed) return 'too fast';
  if (r.s > track.length + 1) return 'past the end';
  if (r.t < 0 && r.s > track.startS + 4) return 'jumped the start';
  const credit = Math.min(PHYSICS.credit, kart.credit + (PHYSICS.maxSpeed * Math.max(0, r.t - Math.max(kart.t, 0))) / 1000);
  const advance = r.s - kart.s;
  if (advance > credit) return 'too far';
  const cp = Math.floor(r.s / PHYSICS.checkpointM);
  if (cp > kart.cp + 1) return 'skipped a checkpoint';
  track.project(r.x, r.y, r.z, r.s, spot);
  const half = track.width[Math.min(track.count - 1, Math.round(spot.s))] / 2;
  if (Math.abs(spot.s - r.s) > 8 || Math.abs(spot.d - r.d) > 4) return 'not where it says';
  if (Math.abs(spot.d) > half + PHYSICS.offRoad || Math.abs(spot.h) > PHYSICS.offHeight) return 'off the map';
  Object.assign(kart, { t: r.t, x: r.x, y: r.y, z: r.z, s: r.s, d: r.d, speed: r.speed, credit: credit - Math.max(0, advance), cp: Math.max(kart.cp, cp) });
  return 'ok';
}

/** May this kart be given a finish time of `ms`? elapsed = server ms since GO. */
export function acceptFinish(track, kart, ms, elapsed) {
  if (kart.s < track.finishS - 8) return false;
  if (ms < ((track.finishS - track.startS) / PHYSICS.maxSpeed) * 1000) return false;
  return ms <= elapsed + 300 && ms >= elapsed - 8000;
}
