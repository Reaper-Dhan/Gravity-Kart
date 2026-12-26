// Shared PBR texture sets from public/assets/tex/<name>/, with plain stand-ins for missing files.
// Geometry UVs are in metres: a material repeats its texture once every `tile` metres.
import * as THREE from 'three';

const PLAIN = { grass: [96, 104, 58], forest_floor: [78, 70, 46], alpine_rock: [118, 112, 106], snow: [225, 230, 240], asphalt: [78, 78, 80], dirt: [128, 96, 68], sand: [176, 140, 100],
  gravel: [128, 118, 104], cobble: [100, 96, 92], wood_planks: [120, 92, 64], basalt: [66, 62, 62], volcanic_rock: [74, 66, 62], ash: [92, 86, 84], metal_plate: [110, 112, 116], concrete: [140, 138, 132],
  stone_wall: [128, 120, 108], red_rock: [150, 90, 60], straw: [190, 160, 90] };
const CLIFFS = ['alpine_rock', 'red_rock', 'volcanic_rock', 'basalt'], WALLS = ['stone_wall', 'brick', 'plaster', 'roof_tiles', 'slate', 'concrete'];
export const tileSize = (name) => (CLIFFS.includes(name) ? 4 : WALLS.includes(name) ? 2 : 2.5);
export const assetUrl = (path) => new URL(`assets/${path}`, document.baseURI).href;

export function createMaterials(renderer, anisotropy, maxSize) {
  const textures = new Map(), materials = new Map(), pending = [];
  const aniso = Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy());

  function solid(r, g, b) {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const x = c.getContext('2d');
    x.fillStyle = `rgb(${r},${g},${b})`;
    x.fillRect(0, 0, 4, 4);
    return c;
  }
  function average(image) { // linear mean colour, used to carry one scale's colour into another
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(image, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += Math.pow(d[i + k] / 255, 2.2);
    return new THREE.Vector3(...sum.map((v) => v / 256));
  }

  async function decode(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const size = maxSize ? { resizeWidth: maxSize, resizeHeight: maxSize, resizeQuality: 'high' } : {};
    return createImageBitmap(await res.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...size });
  }

  // The asphalt photograph has long cracks that would repeat as ruled lines: rebuild it from its clean strip.
  function heal(image) {
    const W = image.width, H = image.height, from = W * 0.19, width = Math.round(W * 0.4), feather = Math.round(width - W / 3);
    const patch = document.createElement('canvas');
    patch.width = width; patch.height = H;
    const p = patch.getContext('2d');
    p.drawImage(image, from, 0, width, H, 0, 0, width, H);
    p.globalCompositeOperation = 'destination-in';
    const fade = p.createLinearGradient(0, 0, feather, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, '#000');
    p.fillStyle = fade;
    p.fillRect(0, 0, width, H);
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const o = out.getContext('2d');
    o.drawImage(image, from, 0, width, H, 0, 0, W, H); // nothing transparent underneath
    for (let k = 0; k < 4; k++) {
      const x = Math.round((k % 3) * (W / 3) - feather), y = Math.round(((k % 3) * 0.37 * H) % H);
      for (const dx of [0, W]) for (const dy of [0, -H]) o.drawImage(patch, x + dx, y + dy);
    }
    return out;
  }

  function texture(name, kind) {
    const key = `${name}/${kind}`;
    if (textures.has(key)) return textures.get(key).base;
    const t = new THREE.Texture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    t.flipY = false; // bitmaps are flipped while decoding, off the main thread
    if (kind === 'color') t.colorSpace = THREE.SRGBColorSpace;
    t.userData.avg = new THREE.Vector3(0.2, 0.2, 0.2);
    const entry = { base: t, copies: [], done: false };
    pending.push(new Promise((done) => {
      const finish = (source) => {
        t.image = source;
        if (kind === 'color') t.userData.avg.copy(average(source));
        entry.done = true;
        for (const c of [t, ...entry.copies]) c.needsUpdate = true;
        done();
      };
      decode(assetUrl(`tex/${name}/${kind}.webp`)).then(
        (image) => finish(name === 'asphalt' ? heal(image) : image),
        () => finish(solid(...(kind === 'color' ? PLAIN[name] ?? [128, 128, 128] : kind === 'normal' ? [128, 128, 255] : [255, 230, 0]))),
      );
    }));
    textures.set(key, entry);
    return t;
  }

  // the same image with its own repeat
  function repeated(name, kind, tile) {
    const base = texture(name, kind), entry = textures.get(`${name}/${kind}`);
    const t = base.clone();
    t.repeat.set(1 / tile, 1 / tile);
    entry.copies.push(t);
    if (entry.done) t.needsUpdate = true;
    return t;
  }

  // scale = tile size in metres, tint = colour multiplier
  function get(name, { scale = tileSize(name), tint = 0xffffff } = {}) {
    const color = new THREE.Color(tint), key = `${name}|${scale}|${color.getHexString()}`;
    if (!materials.has(key)) {
      const arm = repeated(name, 'arm', scale);
      materials.set(key, new THREE.MeshStandardMaterial({ name, color, map: repeated(name, 'color', scale), normalMap: repeated(name, 'normal', scale), aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1 }));
    }
    return materials.get(key);
  }

  return {
    get,
    texture,
    ready: () => Promise.all(pending),
    list: () => [...textures.values()].flatMap((e) => [e.base, ...e.copies]),
    dispose() {
      for (const m of materials.values()) m.dispose();
      for (const e of textures.values()) for (const t of [e.base, ...e.copies]) t.dispose();
    },
  };
}

// Tileable 4-channel value noise for the ground and road shaders.
export function noiseTexture() {
  const N = 256, data = new Uint8Array(N * N * 4);
  let a = 12345;
  const random = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(N * N);
    for (const [period, amp] of [[32, 0.5], [16, 0.27], [8, 0.15], [4, 0.08]]) {
      const G = N / period, grid = Float32Array.from({ length: G * G }, random);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = x / period, v = y / period, i = u | 0, j = v | 0;
        let f = u - i, g = v - j;
        f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
        const i1 = (i + 1) % G, j1 = (j + 1) % G;
        sum[y * N + x] += amp * ((grid[j * G + i] * (1 - f) + grid[j * G + i1] * f) * (1 - g) + (grid[j1 * G + i] * (1 - f) + grid[j1 * G + i1] * f) * g);
      }
    }
    for (let p = 0; p < N * N; p++) data[p * 4 + c] = Math.max(0, Math.min(255, ((sum[p] - 0.5) * 1.6 + 0.5) * 255));
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
