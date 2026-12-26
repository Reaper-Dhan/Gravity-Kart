// node tools/sim-report.mjs [track]  Races the bots on every track and prints how it went.
import { TRACK_IDS, getTrack } from '../src/tracks/index.js';
import { race } from './sim-race.mjs';

const ids = process.argv[2] ? [process.argv[2]] : TRACK_IDS;
for (const id of ids) {
  const track = getTrack(id);
  console.log(`\n${id}: ${Math.round(track.finishS - track.startS)} m, drop ${Math.round(track.drop)} m`);
  const rows = [];
  for (const skill of [1, 0.75, 0.5, 0.3]) rows.push({ who: `solo ${skill}`, ...race(track, [skill]).karts[0] });
  const field = race(track, [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3], { bags: [2, 0, 4, 1, 3, 0, 2, 5] });
  field.karts.forEach((k) => rows.push({ who: `field ${k.skill} (${k.bags} bags)`, ...k }));
  for (const r of rows) {
    console.log(`  ${r.who.padEnd(20)} ${r.time ? r.time.toFixed(1).padStart(6) + ' s' : `DNF at ${r.s.toFixed(0)}`}  top ${r.top.toFixed(0)} km/h  avg ${r.avg.toFixed(0)}  hits ${r.hits} (hardest ${r.hardest.toFixed(1)})  bumps ${r.bumps}  wrecks ${r.wrecks}  resets ${r.resets}${r.where.length ? ' at ' + r.where.join(',') : ''}  air ${r.jumps.join(' ') || '-'}`);
  }
  console.log(`  step cost ${field.msPerFrame.toFixed(3)} ms per 60 Hz frame (8 karts)`);
}
