// Lays the build out for Cloudflare: node tools/headers.js [dist] [site]
// Copies dist/ into site/gravity-kart/ and writes site/_headers.
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { policy } from '../server/policy.js';
import { usesWasm } from '../server/static.js';

const [dist = 'dist', site = 'site'] = process.argv.slice(2);
const folder = '/gravity-kart/';
rmSync(site, { recursive: true, force: true });
cpSync(dist, `${site}${folder}`, { recursive: true });

// Cloudflare adds its analytics beacon to pages on the zone
const csp = policy({ wasm: await usesWasm(dist), script: ['https://static.cloudflareinsights.com'], connect: ['wss://games.r34p3r-dhan.in', 'https://cloudflareinsights.com'] });
writeFileSync(`${site}/_headers`, `${folder}*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000
${['js', 'css', 'woff2', 'pack'].map((ext) => `${folder}assets/*.${ext}\n  Cache-Control: public, max-age=31536000, immutable\n`).join('')}`);
console.log(`${site}${folder} written from ${dist}/`);
