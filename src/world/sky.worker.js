// Reads and prepares a sky off the main thread: decoding and converting millions of floats would stall the page.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { sunDirection } from './atmosphere.js';

function fallback(mood) {
  const W = 256, H = 128, data = new Float32Array(W * H * 4), S = mood.fallbackSky, sun = sunDirection(mood);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const e = (0.5 - (j + 0.5) / H) * Math.PI, a = ((i + 0.5) / W - 0.5) * Math.PI * 2;
    const dot = Math.cos(a) * Math.cos(e) * sun.x + Math.sin(e) * sun.y + Math.sin(a) * Math.cos(e) * sun.z;
    const up = Math.pow(Math.max(0, Math.sin(e)), 0.55), down = Math.min(1, Math.max(0, -Math.sin(e) * 6));
    const glow = mood.sun.moon ? 0 : Math.pow(Math.max(0, dot), 40) * 2;
    for (let k = 0; k < 3; k++) {
      const sky = S.horizon[k] + (S.zenith[k] - S.horizon[k]) * up;
      data[(j * W + i) * 4 + k] = sky + (S.ground[k] - sky) * down + glow * mood.sun.color[k];
    }
    data[(j * W + i) * 4 + 3] = 1;
  }
  return { data, width: W, height: H };
}

// Shift columns so the photographed sun ends up at the map's sun azimuth.
function turn(image, from, mood) {
  const { data, width: W, height: H } = image;
  if (!from) return data;
  const sun = sunDirection(mood);
  const shift = ((Math.round(((Math.atan2(sun.z, sun.x) - Math.atan2(from[2], from[0])) / (Math.PI * 2)) * W) % W) + W) % W;
  const out = new Float32Array(data.length);
  for (let j = 0; j < H; j++) {
    const row = data.subarray(j * W * 4, (j + 1) * W * 4);
    out.set(row.subarray(0, (W - shift) * 4), j * W * 4 + shift * 4);
    out.set(row.subarray((W - shift) * 4), j * W * 4);
  }
  return out;
}

// mean luminance of the upper half, so that photographs of different exposure sit at the same level
function level({ data, width: W, height: H }) {
  let sum = 0, weight = 0;
  for (let j = 0; j < H / 2; j += 4) {
    const w = Math.cos((0.5 - (j + 0.5) / H) * Math.PI);
    for (let i = 0; i < W; i += 4) {
      const k = (j * W + i) * 4;
      sum += w * Math.min(8, data[k] * 0.21 + data[k + 1] * 0.72 + data[k + 2] * 0.07);
      weight += w;
    }
  }
  return sum / weight;
}

// average 2 x 2 blocks
function halve({ data, width, height }) {
  const W = width / 2, H = height / 2, out = new Float32Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (let k = 0; k < 4; k++) {
    const a = (j * 2 * width + i * 2) * 4 + k, b = a + width * 4;
    out[(j * W + i) * 4 + k] = (data[a] + data[a + 4] + data[b] + data[b + 4]) / 4;
  }
  return { data: out, width: W, height: H };
}

function halfFloats(data, gain, limit) {
  const out = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = THREE.DataUtils.toHalfFloat(Math.min(data[i] * gain, limit));
  return out;
}

self.onmessage = async ({ data: { url, sunsUrl, trackId, mood, small } }) => {
  let image, from = null;
  try {
    const [buffer, suns] = await Promise.all([
      fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))),
      fetch(sunsUrl).then((r) => r.json()),
    ]);
    image = new HDRLoader().setDataType(THREE.FloatType).parse(buffer);
    from = suns[trackId].dir;
    if (small) image = halve(image);
  } catch {
    image = fallback(mood);
  }
  const data = turn(image, from, mood);
  const gain = mood.skyLevel / level(image);
  const background = halfFloats(data, gain, 60000);
  // the sun itself is the directional light: left in the environment it would light everything twice
  const source = halfFloats(data, gain, mood.skyLevel * 8);
  self.postMessage({ background, source, width: image.width, height: image.height }, [background.buffer, source.buffer]);
};
