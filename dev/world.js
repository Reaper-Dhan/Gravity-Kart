// Stand a camera on the road: ?map=alpine&q=medium&s=300
import { getTrack } from '../src/tracks/index.js';
import { createWorld } from '../src/world/index.js';

const params = new URLSearchParams(location.search);
const track = getTrack(params.get('map') ?? 'alpine');
const canvas = document.getElementById('c'), label = document.getElementById('s');
const t0 = performance.now();
const world = await createWorld({ canvas, track, quality: params.get('q') ?? 'medium', onProgress: (p) => { label.textContent = `loading ${Math.round(p * 100)}%`; } });
const loadMs = Math.round(performance.now() - t0);
const { camera } = world;
const resize = () => world.resize(innerWidth, innerHeight, devicePixelRatio);
addEventListener('resize', resize);
resize();

let s = 0, speed = 0, ride = 0, focus = null;
const f = {}, g = {};
function place(at, height = 2.2, back = 0, d = 0, look = 14) {
  s = at;
  track.frame(at, f);
  track.frame(Math.min(track.length, at + look), g);
  camera.position.set(f.x + f.rx * d - f.tx * back, f.y + height - f.ty * back, f.z + f.rz * d - f.tz * back);
  camera.lookAt(g.x + g.rx * d * 0.5, g.y + 0.9, g.z + g.rz * d * 0.5);
  focus = { x: f.x, y: f.y, z: f.z, s: at };
}
window.go = (at, d = 0) => { ride = 0; speed = 0; place(at, 2.2, 0, d); };
window.fly = (at, height = 40, back = 60) => { ride = 0; speed = 0; place(at, height, back, 0, 40); };
window.ride = (from, v = 18) => { s = from; ride = v; speed = v; };
window.view = (x, y, z, tx, ty, tz, at = s) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); const p = track.frame(at); focus = { x: p.x, y: p.y, z: p.z, s: at }; };
window.stats = () => ({ ...world.stats(), loadMs });
window.world = world;
window.go(Number(params.get('s') ?? 60));

let last = performance.now(), time = 0, frames = 0;
renderLoop();
function renderLoop() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;
  if (ride) { place((s + ride * dt) % track.length, 2.2, 0, 0); }
  world.update(dt, time, focus);
  world.render(dt, { speed });
  if (++frames % 30 === 0) { const st = world.stats(); label.textContent = `${track.id} s=${Math.round(s)} ${st.quality} x${st.scale.toFixed(2)} ${st.fps}fps gpu ${st.gpuMs}ms ${st.calls} calls ${(st.triangles / 1000) | 0}k`; }
  if (frames === 40) window.READY = true;
  requestAnimationFrame(renderLoop);
}
