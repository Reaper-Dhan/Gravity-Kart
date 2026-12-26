// The content security policy, for the Node server and for the headers file of the Cloudflare copy.
export function policy({ wasm = false, connect = [], script = [] } = {}) {
  return [
    "default-src 'self'",
    `script-src ${["'self'", ...(wasm ? ["'wasm-unsafe-eval'"] : []), ...script].join(' ')}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", // textures inside models arrive as blobs
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src ${["'self'", 'data:', 'blob:', ...connect].join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
