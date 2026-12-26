// Getting a kart that has left the race back onto the road.
import { SHOULDER, EDGES, EDGE_OFFSET } from '../core/track.js';
import { setOrientation, basis as b } from './body.js';
import { REST_HEIGHT } from './constants.js';

const f = {};

export function place(k, track, s, d, speed) {
  track.frame(s, f);
  k.x = f.x + f.rx * d + f.ux * REST_HEIGHT; k.y = f.y + f.ry * d + f.uy * REST_HEIGHT; k.z = f.z + f.rz * d + f.uz * REST_HEIGHT;
  setOrientation(k, f);
  k.vx = f.tx * speed; k.vy = f.ty * speed; k.vz = f.tz * speed;
  k.wx = k.wy = k.wz = 0;
  k.s = s; k.d = d; k.h = REST_HEIGHT; k.speed = speed; k.steer = 0; k.air = 0; k.wreck = 0; k.hazard = 0;
  k.lost = k.stuck = k.fallen = k.flipped = 0;
}

// Where to put it back: the last good spot, but never short of a jump it has already fallen into.
function returnSpot(k, track) {
  let s = k.safeS;
  const from = Math.max(0, Math.floor(s) - 5), to = Math.min(track.count - 1, Math.floor(Math.max(s, k.s)) + 30);
  for (let i = from; i <= to; i++) {
    if (!track.gap[i]) continue;
    let end = i;
    while (end < track.count - 1 && track.gap[end]) end++;
    s = end + 6;
    break;
  }
  return Math.min(s, track.length - 12);
}

export function rescue(k, track, road, input, dt, events) {
  const edge = EDGES[k.d > 0 ? road.right : road.left];
  const outside = Math.abs(k.d) > road.half + (edge.solid ? EDGE_OFFSET + 0.7 : SHOULDER + 1);
  k.lost = outside ? k.lost + dt : 0;
  k.fallen = k.h < -2.5 ? k.fallen + dt : 0;
  k.flipped = b.ux * road.ux + b.uy * road.uy + b.uz * road.uz < 0.25 ? k.flipped + dt : 0;
  k.stuck = !k.finished && k.speed < 0.8 ? k.stuck + dt : 0;
  if (k.grounded >= 3 && !outside && !road.gap && !road.section.kick && k.flipped === 0 && k.fallen === 0) k.safeS = k.s;
  const asked = input.reset && !k.resetHeld && k.resetCool <= 0;
  k.resetHeld = !!input.reset;
  if (asked || k.lost > 1.2 || k.fallen > 0.7 || k.h < -12 || k.flipped > 1.3 || k.stuck > 2.5) {
    place(k, track, returnSpot(k, track), 0, k.finished ? 0 : 7);
    k.safeS = k.s;
    k.resetCool = 1.5; k.ghost = 1.5;
    events.push({ type: 'reset' });
  }
}
