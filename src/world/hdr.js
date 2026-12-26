// Radiance .hdr files and half floats in plain JavaScript, so that the sky worker need not carry a copy of three.js.

// -> { data: Float32Array rgba, width, height }, top row first
export function parseHdr(buffer) {
  const bytes = new Uint8Array(buffer);
  let at = 0;
  const line = () => { let s = ''; while (at < bytes.length && bytes[at] !== 10) s += String.fromCharCode(bytes[at++]); at++; return s; };
  if (!line().startsWith('#?')) throw new Error('not an .hdr file');
  while (line() !== '');
  const [, H, W] = line().match(/-Y (\d+) \+X (\d+)/).map(Number);
  const data = new Float32Array(W * H * 4), row = new Uint8Array(W * 4);
  for (let j = 0; j < H; j++) {
    if (W >= 8 && W < 32768 && bytes[at] === 2 && bytes[at + 1] === 2) { // run lengths, one channel after the other
      at += 4;
      for (let c = 0; c < 4; c++) for (let i = 0; i < W;) {
        const n = bytes[at++];
        if (n > 128) { const v = bytes[at++]; for (let k = n - 128; k > 0; k--) row[4 * i++ + c] = v; } else for (let k = n; k > 0; k--) row[4 * i++ + c] = bytes[at++];
      }
    } else { row.set(bytes.subarray(at, at + W * 4)); at += W * 4; }
    for (let i = 0; i < W; i++) {
      const k = i * 4, scale = row[k + 3] ? 2 ** (row[k + 3] - 128) / 255 : 0, o = (j * W + i) * 4;
      data[o] = row[k] * scale; data[o + 1] = row[k + 1] * scale; data[o + 2] = row[k + 2] * scale; data[o + 3] = 1;
    }
  }
  return { data, width: W, height: H };
}

const float = new Float32Array(1), bits = new Uint32Array(float.buffer);
/** Positive numbers only, which is all that light needs. */
export function toHalf(v) {
  if (!(v > 6e-8)) return 0;
  if (v >= 65504) return 0x7bff;
  if (v < 6.104e-5) return Math.round(v * 16777216);
  float[0] = v;
  return (((bits[0] >>> 23) - 112) << 10) + ((bits[0] >>> 13) & 1023);
}
