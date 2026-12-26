// Mount Ember: basalt walls and columns, a lava tube, a steel causeway over the lava field, vents and dead woods.
import { createKit } from '../props/kit.js';
import { rockFaces } from '../props/cliffs.js';
import { lavaTube } from '../props/shells.js';
import { causeway, jumpRamp } from '../props/spans.js';
import { volcano } from '../props/volcano.js';
import { raceDay } from '../props/raceday.js';

export default async function ember(ctx) {
  const kit = createKit(ctx);
  const { track } = kit;
  const faces = rockFaces(kit, {
    material: kit.mat('basalt'), jag: 2, lean: 1.4,
    height: (q, rise) => (q.feature === 'tube' ? 0.6 : Math.min(15, 3 + rise * 0.5)),
  });
  for (const [a, b] of kit.featureRuns('tube')) lavaTube(kit, a, b);
  for (const [a, b] of kit.runs((q) => q.bridge)) causeway(kit, a, b);
  for (const q of track.sections) if (q.kick && track.sections[q.index + 1]?.gap) jumpRamp(kit, q, { material: 'rusty_metal', color: [0.7, 0.62, 0.58] });
  ctx.progress?.(0.4);
  await volcano(kit, faces);
  ctx.progress?.(0.9);
  await raceDay(kit, { name: track.def.name, accent: '#ff5a1f' });
  kit.flush();
  return kit;
}
