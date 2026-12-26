import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACK_IDS, getTrack } from '../src/tracks/index.js';

for (const id of TRACK_IDS) {
  const t = getTrack(id);
  test(`${id}: at least 2.2 km and downhill`, () => { assert.ok(t.finishS - t.startS >= 2200); assert.ok(t.drop > 200); });
  test(`${id}: frames are orthonormal and project() inverts frame()`, () => {
    for (let s = 5; s < t.length - 5; s += 7) {
      const f = t.frame(s);
      assert.ok(Math.abs(f.tx * f.ux + f.ty * f.uy + f.tz * f.uz) < 0.05, `frame skewed at ${s}`);
      assert.ok(f.uy > 0.8);
      if (f.section.kick || f.gap) continue;
      const p = t.project(f.x + f.rx * 2, f.y + f.ry * 2, f.z + f.rz * 2, s - 3);
      assert.ok(Math.abs(p.s - s) < 0.8 && Math.abs(p.d - 2) < 0.15 && Math.abs(p.h) < 0.2, `${s}: ${JSON.stringify(p)}`);
    }
  });
  test(`${id}: the land never pokes through the road`, () => {
    for (let s = 5; s < t.length - 5; s += 3) {
      const f = t.frame(s);
      if (f.section.kick || f.gap) continue;
      for (const k of [-0.95, -0.5, 0, 0.5, 0.95]) {
        const x = f.x + f.rx * f.half * k, y = f.y + f.ry * f.half * k, z = f.z + f.rz * f.half * k;
        const h = t.terrainHeight(x, z);
        assert.ok(h < y + 0.02, `land ${(h - y).toFixed(2)} m above the road at s=${s} k=${k}`);
      }
    }
  });
  test(`${id}: no road runs into another part of itself`, () => {
    for (let i = 0; i < t.count; i += 4) for (let j = i + 60; j < t.count; j += 4) {
      const gap = Math.hypot(t.P[i * 3] - t.P[j * 3], t.P[i * 3 + 2] - t.P[j * 3 + 2]);
      if (t.def.stilts && Math.abs(t.P[i * 3 + 1] - t.P[j * 3 + 1]) > 3.4) continue; // a deck may pass over itself
      assert.ok(gap > (t.width[i] + t.width[j]) / 2 + (t.def.stilts ? 3 : 6), `${i} and ${j} are ${gap.toFixed(1)} m apart`);
    }
  });
}
