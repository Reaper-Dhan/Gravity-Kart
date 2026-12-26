// Old Harbour: a steep town at night in the rain, then the quay.
import { createKit } from '../props/kit.js';
import { townscape } from '../props/town-streets.js';
import { harbour } from '../props/harbour.js';
import { raceDay } from '../props/raceday.js';

export default async function town(ctx) {
  const kit = createKit(ctx);
  const glows = [];
  await townscape(kit, glows);
  ctx.progress?.(0.6);
  await harbour(kit, glows);
  ctx.progress?.(0.9);
  await raceDay(kit, { name: kit.track.def.name, accent: '#2ab7c9' });
  kit.flush();
  return kit;
}
