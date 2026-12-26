// Where a file of public/assets is: inside a pack in the built game (tools/packs.js), or on its own.
import { files, urls } from 'virtual:packs';

const TRIES = 6;
const packs = new Map(), blobs = new Map();
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const address = (path) => new URL(path, document.baseURI).href;

// A busy server or a rate limit gets a second chance; a missing file does not.
async function get(url) {
  for (let n = 1; ; n++) {
    let res = null, error = null;
    try { res = await fetch(url); if (res.ok) return await res.blob(); } catch (e) { error = e; }
    if (n === TRIES || (res && !res.ok && res.status !== 429 && res.status < 500)) throw error ?? new Error(`${url}: ${res.status}`);
    const asked = Number(res?.headers.get('Retry-After')) * 1000;
    await wait(Math.min(asked || 500 * 2 ** n, 12000) + Math.random() * 500);
  }
}

function pack(name) {
  if (!packs.has(name)) {
    const loading = get(address(urls[name]));
    packs.set(name, loading);
    loading.catch(() => packs.delete(name)); // the next file that wants it tries again
  }
  return packs.get(name);
}

/** The contents of a file such as 'tex/snow/color.webp'. */
export async function assetBlob(path) {
  const place = files[path];
  if (!place) return get(address(`assets/${path}`));
  const [name, from, to, type] = place;
  return (await pack(name)).slice(from, to, type);
}

/** An address for loaders and workers that fetch by themselves. */
export function assetUrl(path) {
  if (!files[path]) return Promise.resolve(address(`assets/${path}`));
  if (!blobs.has(path)) {
    const url = assetBlob(path).then((b) => URL.createObjectURL(b));
    blobs.set(path, url);
    url.catch(() => blobs.delete(path));
  }
  return blobs.get(path);
}

export const assetJson = async (path) => JSON.parse(await (await assetBlob(path)).text());
