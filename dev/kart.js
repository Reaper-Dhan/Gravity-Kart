// Kart studio: every body and paint under neutral light, with the KartState numbers on sliders.
// Screenshot hooks: studio.set({...}), studio.view(name), studio.grid(), studio.one().
import { drawCasters } from '../src/core/casters.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { KARTS, PAINTS, loadKarts, createKartModel, createSandbag, createBagField } from '../src/kart/index.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
drawCasters(renderer);
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa4ad);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.02).texture;
scene.environmentIntensity = 0.75;
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);

const sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
sun.position.set(3, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 20 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.012;
scene.add(sun);
const noise = document.createElement('canvas');
noise.width = noise.height = 512;
const g = noise.getContext('2d');
g.fillStyle = '#77736d';
g.fillRect(0, 0, 512, 512);
for (let i = 0; i < 30000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,20' : '220,215,200'},0.18)`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
const road = new THREE.CanvasTexture(noise);
road.wrapS = road.wrapT = THREE.RepeatWrapping;
road.repeat.set(30, 30);
road.colorSpace = THREE.SRGBColorSpace;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: road, roughness: 0.92 }));
ground.receiveShadow = true;
scene.add(ground);

await loadKarts();

const values = { kart: 0, paint: 0, steer: 0, tuck: 0, brake: 0, push: 0, bags: 0, lean: 0, speed: 0, lod: 0, won: 0, look: 0, lights: 0, wheel: 0, air: 0 };
const ranges = { kart: [0, KARTS.length - 1, 1], paint: [0, PAINTS.length - 1, 1], steer: [-1, 1], tuck: [0, 1], brake: [0, 1], push: [0, 1], bags: [0, 5, 1], lean: [-1, 1], speed: [0, 30], lod: [0, 2, 1], won: [-1, 1, 1], look: [0, 1, 1], lights: [0, 1, 1], wheel: [-0.07, 0.07], air: [0, 1] };
const panel = document.getElementById('panel'), inputs = {};
for (const key in values) {
  const label = document.createElement('label'), input = document.createElement('input');
  label.textContent = key;
  [input.type, input.min, input.max, input.step, input.value] = ['range', ranges[key][0], ranges[key][1], ranges[key][2] ?? 0.01, values[key]];
  input.oninput = () => set({ [key]: Number(input.value) });
  panel.append(label, input);
  inputs[key] = input;
}

const state = () => ({
  x: 0, y: 0.36, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, s: 0, d: 0,
  speed: 0, steer: 0, brake: 0, tuck: 0, push: 0, drift: 0, bags: 0, grounded: 4, air: 0, draft: 0, scrape: 0, finished: false,
  wheels: [0, 1, 2, 3].map(() => ({ y: 0, spin: 0, slip: 0, load: 1, contact: true, surface: 'asphalt' })),
});
let karts = [];
function clear() { for (const k of karts) k.model.dispose(); karts = []; }
function add(kart, paint, x, z, heading = 0, number = 7, name = 'Rosa') {
  const model = createKartModel({ kart: KARTS[kart].id, paint: PAINTS[paint].id, number, name });
  scene.add(model.group);
  const k = { model, state: state(), x, z };
  k.state.x = x; k.state.z = z;
  k.state.qy = Math.sin(heading / 2); k.state.qw = Math.cos(heading / 2);
  karts.push(k);
  return k;
}
function one() { clear(); add(values.kart, values.paint, 0, 0); apply(); }
const names = ['Rosa', 'Mbeki', 'Ines', 'Tariq', 'Yuki', 'Olek', 'Priya', 'Sven'];
function grid() {
  clear();
  for (let i = 0; i < 8; i++) add(i % KARTS.length, (i * 5) % PAINTS.length, ((i % 4) - 1.5) * 1.9, Math.floor(i / 4) * -3, 0, 11 + i * 7, names[i]);
  apply();
}
function lineup() {
  clear();
  KARTS.forEach((_, i) => add(i, [0, 4, 6, 2, 1][i], (i - 2) * 1.9, 0, 0.55, 3 + i * 11, names[i]));
  apply();
}
function apply() {
  for (const { model, state: s } of karts) {
    Object.assign(s, { steer: values.steer, tuck: values.tuck, brake: values.brake, push: values.push, bags: values.bags, speed: values.speed, wy: values.lean * 9 / Math.max(values.speed, 1), air: values.air, grounded: values.air > 0 ? 0 : 4, finished: values.won !== 0 });
    if (values.lean && !values.speed) { s.speed = 9; s.wy = values.lean; }
    for (const w of s.wheels) w.y = values.wheel;
    model.setDetail(values.lod);
    model.headlights(!!values.lights, karts.length === 1);
  }
}
const extra = () => ({ won: values.won > 0 ? true : values.won < 0 ? false : undefined, lookBack: !!values.look });
function settle(seconds = 2.5) { for (let t = 0; t < seconds; t += 1 / 60) for (const k of karts) k.model.update(k.state, 1 / 60, extra()); }
function set(v) {
  const rebuild = ('kart' in v && v.kart !== values.kart) || ('paint' in v && v.paint !== values.paint);
  Object.assign(values, v);
  for (const key in v) inputs[key].value = v[key];
  if (rebuild) one(); else apply();
  settle();
}

const VIEWS = {
  front34: [[2.1, 1.25, 2.4], [0, 0.35, 0], 36], back34: [[-1.9, 1.5, -2.5], [0, 0.35, 0], 36], side: [[4, 0.75, 0], [0, 0.38, 0], 32],
  front: [[0, 0.9, 3.8], [0, 0.38, 0], 30], top: [[0.01, 4.4, -0.4], [0, 0, 0], 34], right: [[-3.6, 1.6, 1.2], [0, 0.3, 0], 34], chase: [[0, 2.06, -4], [0, 0.55, 2], 55],
  helmet: [[0, 0.98, -0.56], [0, 0.52, 1.2], 75], close: [[1.15, 1.05, 0.95], [0, 0.42, -0.2], 34], wheel: [[1.45, 0.42, 1.3], [0.5, 0.24, 0.75], 28],
  head: [[0.55, 1.2, 0.35], [0, 0.82, -0.6], 34], line: [[0, 2.4, 9.5], [0, 0.3, 0], 36], grid: [[6.5, 3.6, 6.5], [0, 0.2, -1.4], 36],
};
function view(name) {
  const [p, t, fov] = VIEWS[name];
  camera.position.set(...p);
  controls.target.set(...t);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  controls.update();
}

window.studio = {
  set, view, one, grid, lineup,
  bare: (on = true) => document.body.classList.toggle('bare', on),
  stats: () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs.length, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries })))),
  field() {
    clear();
    const bags = createBagField({
      bags: [{ id: 0, s: 2, d: -0.9 }, { id: 1, s: 6, d: 1 }],
      frame: (s, o) => Object.assign(o, { x: 0, y: 0, z: s - 2, rx: -1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0 }),
    });
    bags.thrown([{ x: 0.2, y: 0.7, z: -0.4, s: 1, age: 0.2 }]);
    bags.update(0.1);
    scene.add(bags.group);
    const one = createSandbag();
    one.position.set(-0.3, 0, 0.5);
    scene.add(one);
    karts.push({ model: { dispose: () => { bags.dispose(); one.removeFromParent(); }, update: (s, dt) => bags.update(dt), setDetail() {}, headlights() {} }, state: state() });
  },
};

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
one();
settle();
view('front34');
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  for (const k of karts) {
    k.state.speed = values.speed;
    for (const w of k.state.wheels) w.spin += (values.speed * dt) / 0.24;
    k.model.update(k.state, dt, extra());
  }
  controls.update();
  renderer.render(scene, camera);
  document.getElementById('stats').textContent = `calls ${renderer.info.render.calls}  tris ${renderer.info.render.triangles}`;
  window.READY = true;
});
