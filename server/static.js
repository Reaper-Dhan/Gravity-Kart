// Read-only file server for the built game. Never serves anything outside `root`.
import { createReadStream } from 'node:fs';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { policy } from './policy.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream', '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};
const SQUEEZE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.glb', '.gltf', '.bin', '.hdr', '.txt', '.md']);
const CACHE_BYTES = 64 << 20; // of compressed copies held in memory

const gzip = promisify(zlib.gzip), brotli = promisify(zlib.brotliCompress);

function plain(res, status, message, headers) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(`${message}\n`);
}

const inside = (root, file) => file.startsWith(root + path.sep);

async function resolveFile(root, url) {
  let pathname;
  try { pathname = decodeURIComponent(url.split(/[?#]/, 1)[0]); } catch { return null; }
  if (!pathname.startsWith('/') || pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.split('/').some((part) => part.startsWith('.'))) return null; // no dotfiles, no ".."
  const base = path.resolve(root);
  const file = path.join(base, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  if (!inside(base, file)) return null;
  try {
    const real = await realpath(file); // a symlink must not lead out either
    if (!inside(await realpath(base), real)) return null;
    const info = await stat(real);
    // Vite puts a content hash in the names of what it builds; files copied from public/ keep theirs and may change
    const hashed = /^\/assets\/[^/]+-[\w-]{8}\.\w+$/.test(pathname);
    return info.isFile() ? { file: real, size: info.size, hashed, tag: `"${info.size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"` } : null;
  } catch {
    return null;
  }
}

/** Does the build compile WebAssembly (a mesh or texture decoder)? Only then does the policy allow it. */
export async function usesWasm(root) {
  try {
    const dir = path.join(root, 'assets');
    for (const name of await readdir(dir)) {
      if (name.endsWith('.wasm') || (name.endsWith('.js') && (await readFile(path.join(dir, name), 'utf8')).includes('WebAssembly.instantiate'))) return true;
    }
  } catch { /* not built */ }
  return false;
}

// A single range, as media elements ask for: [from, to], null for "send it all", false if it cannot be met.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to && from < size ? [from, to] : false;
}

export function staticHandler(root) {
  const squeezed = new Map();
  let held = 0, csp = null;

  async function compressed(found, kind) {
    const key = `${kind} ${found.file} ${found.tag}`;
    let body = squeezed.get(key);
    if (body) return body;
    const data = await readFile(found.file);
    body = kind === 'br' ? await brotli(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : await gzip(data);
    if (held + body.length <= CACHE_BYTES) { squeezed.set(key, body); held += body.length; }
    return body;
  }

  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      const found = await resolveFile(root, req.url ?? '/');
      if (!found) {
        if (await resolveFile(root, '/index.html')) return plain(res, 404, 'Not found');
        return plain(res, 503, 'The game is not built yet: run "npm run build", then reload.');
      }
      csp ??= usesWasm(root).then((wasm) => policy({ wasm }));
      const ext = path.extname(found.file).toLowerCase();
      const range = parseRange(req.headers.range, found.size);
      const accepts = String(req.headers['accept-encoding'] ?? '');
      const kind = range === null && SQUEEZE.has(ext) && found.size > 1024 && found.size < 24 << 20
        ? (/\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null) : null;
      const tag = kind ? `${found.tag.slice(0, -1)}-${kind}"` : found.tag;
      const headers = {
        ETag: tag,
        'Cache-Control': found.hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Content-Type': TYPES[ext] ?? 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        Vary: 'Accept-Encoding',
        'Content-Security-Policy': await csp,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
      };
      if (req.headers['if-none-match'] === tag) return res.writeHead(304, headers).end();
      if (range === false) return plain(res, 416, 'Range not satisfiable', { 'Content-Range': `bytes */${found.size}` });
      if (kind) {
        const body = await compressed(found, kind);
        res.writeHead(200, { ...headers, 'Content-Encoding': kind, 'Content-Length': body.length });
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
      const [from, to] = range ?? [0, found.size - 1];
      if (range) headers['Content-Range'] = `bytes ${from}-${to}/${found.size}`;
      res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': to - from + 1 });
      if (req.method === 'HEAD' || found.size === 0) return res.end();
      createReadStream(found.file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
    } catch {
      if (!res.headersSent) plain(res, 500, 'Server error');
      else res.destroy();
    }
  };
}
