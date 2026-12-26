// node tools/plot.mjs [out.svg]  Plans of all tracks, plus a check that no road runs into another part of itself.
import { writeFileSync } from 'node:fs';
import { TRACK_IDS, getTrack } from '../src/tracks/index.js';
let svg = '', ox = 0;
for (const id of TRACK_IDS) {
  const t = getTrack(id), b = t.bounds, clash = [];
  for (let i = 0; i < t.count; i += 4) for (let j = i + 60; j < t.count; j += 4) {
    const h = Math.hypot(t.P[i * 3] - t.P[j * 3], t.P[i * 3 + 2] - t.P[j * 3 + 2]), dy = t.P[i * 3 + 1] - t.P[j * 3 + 1];
    if (h < (t.width[i] + t.width[j]) / 2 + 8) clash.push([i, j, Math.round(h), Math.round(dy)]);
  }
  console.log(id, `${t.length} m, drop ${Math.round(t.drop)} m, ${Math.round(b.maxX - b.minX)} x ${Math.round(b.maxZ - b.minZ)}, bags ${t.bags.length}, clashes ${clash.length}`, clash.length ? JSON.stringify([clash[0], clash.at(-1)]) : '');
  let d = '';
  for (let i = 0; i < t.count; i += 5) d += `${i ? 'L' : 'M'}${(ox - t.P[i * 3] + b.maxX + 20).toFixed(0)},${(b.maxZ - t.P[i * 3 + 2] + 40).toFixed(0)}`;
  let marks = ''; for (const q of t.sections) if (q.tag) { const f = t.frame(q.s0); marks += `<text x="${ox - f.x + b.maxX + 26}" y="${b.maxZ - f.z + 40}" font-size="16">${q.tag} ${q.s0}</text>`; }
  svg += `<path d="${d}" fill="none" stroke="#c33" stroke-width="9"/>${marks}<text x="${ox + 20}" y="24" font-size="28">${id} ${t.length} m</text>`;
  ox += b.maxX - b.minX + 200;
}
writeFileSync(process.argv[2] ?? 'plan.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${ox}" height="1900" style="background:#fff">${svg}</svg>`);
