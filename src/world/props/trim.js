// The trim sheet: one small picture whose rows are planks, a bevelled board, cast metal, riveted plate and cloth, all
// running along u. Shutters, doors, beams, railings and gutters lie on whichever row fits their width and carry their
// colour in their vertices, so every painted or metal part of a stretch is one material and one draw call.
import * as THREE from 'three';

const N = 512, METRES = 2; // u repeats every METRES
const ROWS = { planks: [0, 176], board: [176, 88], metal: [264, 88], plate: [352, 96], cloth: [448, 64] }; // first line, height
const GUTTER = 3; // lines kept clear at both ends of a row, or the smaller mipmaps would mix neighbours
const PLANK = 1.2; // metres of planking across its row
const MEAN = 0.74; // average brightness of the sheet, taken out again by the material's colour

function draw() {
  let seed = 90210;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  // smooth noise of nu x nv cells over the sheet, tiling along u
  function noise(nu, nv) {
    const g = Float32Array.from({ length: nu * (nv + 2) }, random);
    return (x, y) => {
      const u = (x / N) * nu, v = (y / N) * nv, i = Math.floor(u), j = Math.floor(v);
      let a = u - i, b = v - j;
      a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i0 = i % nu, i1 = (i + 1) % nu, r0 = j * nu, r1 = r0 + nu;
      return (g[r0 + i0] * (1 - a) + g[r0 + i1] * a) * (1 - b) + (g[r1 + i0] * (1 - a) + g[r1 + i1] * a) * b;
    };
  }
  const grain = noise(10, 256), fine = noise(40, 400), patch = noise(24, 60), speck = noise(170, 170), broad = noise(6, 20);
  const height = new Float32Array(N * N), color = new Uint8Array(N * N * 4), arm = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 4);
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const [name, [y0, rows]] of Object.entries(ROWS)) for (let y = y0; y < y0 + rows; y++) for (let x = 0; x < N; x++) {
    const t = Math.min(1, Math.max(0, (y - y0 - GUTTER) / (rows - 2 * GUTTER - 1))), edge = Math.min(t, 1 - t);
    let h = 0, c = MEAN, rough = 0.62, metal = 0, ao = 1;
    const wear = patch(x, y) * 0.65 + speck(x, y) * 0.35;
    if (name === 'planks' || name === 'board') {
      const boards = name === 'planks' ? 6 : 1, k = Math.min(boards - 1, Math.floor(t * boards)), f = t * boards - k, rim = Math.min(f, 1 - f);
      const lines = grain(x, (y + k * 37) % N) * 0.6 + fine(x, y) * 0.4, side = boards > 1 ? 0.07 : 0.1;
      const gap = step(0, side, rim), chip = step(0.6, 0.72, wear + (1 - step(0, 0.2, rim)) * 0.14); // paint goes at the edges first
      h = gap * 1.6 + lines * 0.55 - chip * 0.35;
      c = MEAN * (0.86 + 0.2 * lines + 0.12 * (broad(x, y) - 0.5) + (boards > 1 ? 0.1 * (((k * 0.618) % 1) - 0.5) : 0)) * (0.5 + 0.5 * gap) * (1 - 0.24 * chip);
      rough = 0.55 + 0.16 * lines + 0.18 * chip;
      ao = 0.45 + 0.55 * gap;
    } else if (name === 'cloth') {
      h = (Math.sin((x / N) * Math.PI * 2 * 128) + Math.sin(y * Math.PI * 0.5)) * 0.1;
      c = MEAN * (0.95 + 0.1 * broad(x, y));
      rough = 0.85;
    } else {
      const bright = (1 - step(0.02, 0.1, edge)) * step(0.35, 0.6, wear), rust = step(0.6, 0.78, broad(x, y) * 0.5 + wear * 0.5);
      h = speck(x, y) * 0.3 + step(0, 0.08, edge) * 0.8;
      c = MEAN * (0.92 + 0.16 * fine(x, y) + 0.3 * bright - 0.16 * rust);
      rough = 0.36 + 0.14 * speck(x, y) + 0.24 * rust - 0.08 * bright;
      metal = 0.78 - 0.4 * rust;
      if (name === 'plate') { // a rivet every 12.5 cm near both edges
        const rx = ((x % 32) - 16) / 5, ry = (edge * (rows - 2 * GUTTER) - 13) / 5, r = Math.hypot(rx, ry);
        if (r < 1) h += Math.sqrt(1 - r * r) * 1.8;
        ao = 1 - 0.35 * step(1.7, 1, r) * step(0.8, 1, r);
      }
    }
    const i = y * N + x, s = Math.round(255 * Math.pow(Math.min(1, Math.max(0, c)), 1 / 2.2));
    height[i] = h;
    color.set([s, s, s, 255], i * 4);
    arm.set([ao * 255, rough * 255, metal * 255, 255], i * 4);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (a, b) => height[Math.min(N - 1, Math.max(0, b)) * N + ((a + N) % N)];
    const dx = at(x - 1, y) - at(x + 1, y), dy = at(x, y - 1) - at(x, y + 1), l = Math.hypot(dx, dy, 1.6);
    normal.set([(dx / l) * 127 + 128, (dy / l) * 127 + 128, (1.6 / l) * 127 + 128, 255], (y * N + x) * 4);
  }
  return { color, normal, arm };
}

let pixels = null; // the same for every map

export function createTrim(own) {
  pixels ??= draw();
  const texture = (data, space) => {
    const t = own(new THREE.DataTexture(data, N, N));
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (space) t.colorSpace = space;
    t.needsUpdate = true;
    return t;
  };
  const arm = texture(pixels.arm);
  const material = own(new THREE.MeshStandardMaterial({ name: 'trim', vertexColors: true, map: texture(pixels.color, THREE.SRGBColorSpace), normalMap: texture(pixels.normal), aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1 }));
  material.color.setScalar(1 / MEAN);
  return material;
}

// The row for a piece `low` metres wide and `high` long, as [v from, v to]. inner leaves the worn edges out, for bars that have none.
export function trimRow(kind, low, high, inner = false) {
  const name = kind === 'cloth' || (kind === 'paint' && high < 0.2) ? 'cloth' : kind === 'metal' ? (low > 0.5 ? 'plate' : 'metal') : low > 0.5 ? 'planks' : 'board';
  const [y, rows] = ROWS[name], pad = inner ? rows * 0.2 : GUTTER;
  return [(y + pad) / N, (y + rows - pad) / N];
}
export const along = (metres) => metres / METRES;
export const courses = (kind, low) => (kind === 'paint' && low > PLANK * 1.3 ? Math.min(12, Math.round(low / PLANK)) : 1);
