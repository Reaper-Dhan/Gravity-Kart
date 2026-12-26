import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DataUtils, FloatType } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { parseHdr, toHalf } from '../src/world/hdr.js';

test('the small .hdr reader agrees with the one of three.js', async () => {
  const file = await readFile(new URL('../public/assets/sky/town.hdr', import.meta.url));
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const ours = parseHdr(buffer), theirs = new HDRLoader().setDataType(FloatType).parse(buffer);
  assert.equal(ours.width, theirs.width);
  assert.equal(ours.height, theirs.height);
  let worst = 0;
  for (let i = 0; i < ours.data.length; i++) worst = Math.max(worst, Math.abs(ours.data[i] - theirs.data[i]) / (theirs.data[i] || 1));
  assert.ok(worst < 1e-3, `off by ${worst}`);
});

test('half floats agree with those of three.js', () => {
  for (const v of [0, 1e-9, 1e-6, 5e-5, 1e-4, 0.01, 0.1, 0.5, 1, 1.37, 2, 100.5, 60000, 65504]) {
    const back = DataUtils.fromHalfFloat(toHalf(v));
    assert.ok(Math.abs(back - v) <= Math.max(v * 0.001, 6e-8), `${v} -> ${back}`);
  }
});
