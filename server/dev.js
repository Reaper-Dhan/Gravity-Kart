// `npm run dev`: the game server and Vite side by side. Extra arguments go to Vite (e.g. --port, --host).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const run = (args) => spawn(process.execPath, args, { stdio: 'inherit', cwd: here('..') });

// Vite's proxy keeps the browser's Origin, which is Vite's own address and not the game server's
process.env.ALLOWED_ORIGINS ??= [5170, 5171, 5172, 5173, 5174, 5175].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]).join(',');

const children = [
  run(['--watch-path=server', '--watch-path=src/net', here('index.js')]),
  run([here('../node_modules/vite/bin/vite.js'), ...process.argv.slice(2)]),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}
for (const child of children) {
  child.on('exit', (code) => stop(code ?? 0));
  child.on('error', (err) => { console.error(err.message); stop(1); });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
