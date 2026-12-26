// One of a small pool: each message is a job, so the load spreads over the cores whatever their number.
import { getTrack } from '../tracks/index.js';
import { createGround } from './ground.js';
import { MOODS } from './moods.js';

let ground = null, job = {};

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    job = data;
    ground = createGround(getTrack(data.trackId), MOODS[data.trackId]);
    return;
  }
  if (data.type === 'land') { job.land = data; return; } // the whole height field, or the finished shade
  let out = null;
  if (data.type === 'heights') out = ground.heightRows(data.j0, data.j1);
  else if (data.type === 'lit') out = ground.litRows(job.land.heights, job.land.top, data.j0, data.j1);
  else if (data.type === 'build') out = ground.build(data.chunk, job.quads, job.land.shade);
  else if (data.type === 'grass') out = ground.grassStrip(data.s0, job.density, job.reach);
  self.postMessage(out, out ? [out.buffer, out.pos?.buffer, out.nor?.buffer, out.data?.buffer, out.index?.buffer, out.coarse?.buffer, out.spots?.buffer].filter(Boolean) : []);
};
