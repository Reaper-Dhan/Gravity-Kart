// The world around the race: renderer, sky, light, land, road, edges, weather and the post chain.
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { rng, clamp, damp } from '../core/math.js';
import { drawCasters, MOVING } from '../core/casters.js';
import { createStill } from './still.js';
import { MOODS } from './moods.js';
import { QUALITY, createScaler } from './quality.js';
import { createMaterials, noiseTexture } from './assets.js';
import { installAtmosphere, removeAtmosphere, sunDirection } from './atmosphere.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { createRoad, preloadRoad } from './road.js';
import { createEdges } from './edges.js';
import { createGrass } from './grass.js';
import { createWater } from './water.js';
import { createSmoke } from './smoke.js';
import { createWeather } from './weather.js';
import { createLights } from './lights.js';
import { createProps } from './props.js';
import { createShade } from './shade.js';
import { createOcclusion } from './occlusion.js';
import { createPost } from './post.js';
import { createGpuTimer } from './gpuTimer.js';

export { QUALITY };

const DRESS = import.meta.glob('./dress/*.js');
const TIERS = ['lite', 'low', 'medium', 'high', 'ultra'];

// lets the browser paint the loading bar between long steps
const breathe = () => new Promise((done) => setTimeout(done));

function guessTier(renderer) {
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  if (/swiftshader|llvmpipe|mali|adreno|powervr|(U?HD) Graphics/i.test(gpu)) return 'low';
  if (/nvidia|geforce|rtx|radeon rx|apple m\d/i.test(gpu)) return 'high';
  return 'medium';
}

export async function createWorld({ canvas, track, quality = 'auto', onProgress = () => {} }) {
  const mood = MOODS[track.id];
  installAtmosphere(mood);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'low', alpha: false, stencil: false, powerPreference: 'high-performance' });
  let auto = quality === 'auto';
  const guessed = guessTier(renderer);
  let tier = auto ? guessed : quality;
  let q = QUALITY[tier];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  drawCasters(renderer);
  renderer.info.autoReset = false;
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking each shader for its log stops the picture for a moment
  renderer.toneMappingExposure = mood.exposure;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.3, 12000);
  scene.fog = new THREE.FogExp2(new THREE.Color(...mood.fog.color), 0);
  scene.fog.density = track.frame(track.startS).y - mood.fog.below; // the haze floor, see atmosphere.js

  const sun = new SunLight(new THREE.Color(...mood.sun.color), mood.sun.intensity);
  sunDirection(mood, sun.position);
  sun.castShadow = true;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.035;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.layers.set(MOVING);
  scene.add(sun);
  const still = createStill(scene, sun.position);
  let fill = null;
  if (mood.sun.moon) scene.add((fill = new THREE.HemisphereLight(0x5a6c96, 0x2a2018, 0.7)));

  const time = { value: 0 };
  const noise = noiseTexture();
  const small = tier === 'low' || tier === 'medium';
  const materials = createMaterials(renderer, q.anisotropy, small ? 1024 : 0);

  // one bar for work that runs side by side: each part moves its own share of it
  const shares = { sky: 0.08, land: 0.47, dress: 0.2, textures: 0.1, shaders: 0.15 }, done = {};
  let shown = 0;
  const progress = (part, p) => {
    done[part] = Math.max(done[part] ?? 0, clamp(p, 0, 1));
    const total = Object.entries(done).reduce((sum, [k, v]) => sum + shares[k] * v, 0);
    if (total > shown) onProgress((shown = Math.min(1, total)));
  };
  progress('sky', 0.1);

  // everything that does not wait for something else starts now
  const loadDress = DRESS[`./dress/${track.id}.js`];
  const dressModule = loadDress?.().catch((e) => console.error(`dressing ${track.id} failed`, e));
  preloadRoad(materials, track);
  const terrain = createTerrain({ scene, track, mood, quality: q, materials, noise, onProgress: (p) => progress('land', p) });
  const [sky, land] = await Promise.all([createSky(renderer, track.id, mood, small).then((s) => (progress('sky', 1), s)), terrain.ready]);
  scene.add(sky.mesh);
  scene.environment = sky.env;
  scene.environmentIntensity = mood.env;
  await breathe();
  const reach = mood.view ?? 1, view = { far: q.view * reach }; // changes with the quality
  const ctx = { scene, track, mood, quality: q, materials, noise, time, sunVisibility: land.sunVisibility };
  const shade = createShade(land.shade);
  const occlusion = createOcclusion({ field: land.shade, heights: land.heights, track }), ahead = new THREE.Vector3();
  for (const mesh of land.districts) occlusion.mesh(mesh, true);
  const road = createRoad(ctx);
  const edges = createEdges(ctx);
  const grass = createGrass(ctx);
  const firstGrass = terrain.grass(grass.add);
  // every surface works out every lamp of the pool, lit or not: a map has no more of them than it needs
  const lampsOf = (tierOf) => Math.min(tierOf.lights, mood.lamps ?? Infinity);
  let lights = createLights(scene, lampsOf(q));
  const light = (params) => lights.add(params);
  const water = createWater({ ...ctx, seaY: land.seaY, centre: land.centre, light });
  const smoke = createSmoke({ scene, cone: land.cone, noise, time });
  const weather = () => createWeather({ scene, track, mood, quality: q, time });
  let falling = weather();
  const props = createProps(scene, occlusion);
  for (const part of [road, edges, grass]) for (const mesh of part.group?.children ?? []) occlusion.mesh(mesh);
  const place = { s: 0, above: 0 }; // where the player is, and how high the camera stands over that
  const updates = [], ready = []; // ready: work that needs the textures

  const scaler = createScaler();
  const timer = createGpuTimer(renderer);
  let post = null, lean = null, size = { w: canvas.clientWidth || 1600, h: canvas.clientHeight || 900, dpr: 1 };

  const toneOf = (tierOf) => (tierOf.post ? THREE.NoToneMapping : mood.toneMap === 'agx' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping);

  function apply() {
    scaler.reset(q);
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    sun.shadow.camera.far = q.shadowFar;
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    still.resize(q);
    if (post !== lean) post?.dispose();
    post = !q.post ? null : lean && q.lean ? lean : createPost({ renderer, scene, camera, mood, quality: q, noise, time });
    renderer.toneMapping = toneOf(q);
    resize(size.w, size.h, size.dpr);
  }

  function resize(w, h, dpr = 1) {
    size = { w, h, dpr };
    const ratio = Math.min(dpr, q.dpr);
    renderer.setPixelRatio(post ? ratio : ratio * scaler.scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post?.setSize(Math.round(w * ratio * scaler.scale), Math.round(h * ratio * scaler.scale));
    water.mirror?.setSize(w * ratio * scaler.scale, h * ratio * scaler.scale);
  }

  let haze = scene.fog.density;
  // automatic quality: how long the race has run, how long it has been too slow or comfortably fast
  let age = 0, slow = 0, fast = 0, retries = 3, judged = 0, began = 0, cpu = 0;
  const shaken = new THREE.Vector3();
  apply();
  // the short post chain a race falls back to is built now: building it when it is needed would freeze the picture
  if (auto && q.post && !q.msaa) lean = createPost({ renderer, scene, camera, mood, quality: QUALITY.low, noise, time });

  // shaders compile while the scenery is still loading: the land and road first, then whatever has been added since
  let compiling = null;
  function precompile() {
    if (compiling) return compiling;
    renderer.setRenderTarget(post?.target ?? null);
    compiling = renderer.compileAsync(scene, camera).then(() => { compiling = null; });
    renderer.setRenderTarget(null);
    return compiling;
  }
  const early = Promise.all([precompile(), post?.compile(), lean?.compile()]);

  let kit = null;
  await breathe();
  const dress = (await dressModule)?.default;
  if (dress) {
    try {
      kit = await dress({
        track, scene, renderer, materials, sun, view, occlusion, rng: rng(`${track.id}-dress`), quality: { ...q, name: tier },
        add: props.add, instanced: props.instanced, light,
        onUpdate: (fn) => updates.push(fn), onBake: (fn) => still.onBake(fn), onReady: (fn) => ready.push(fn),
        progress: (p) => { progress('dress', p); precompile(); },
        water: { y: water.y },
        landHeight: terrain.height,
      });
    } catch (e) {
      console.error(`dressing ${track.id} failed`, e); // a race without scenery beats no race
    }
  }
  progress('dress', 1);
  still.refresh();
  await materials.ready();
  // upload a few at a time so the page keeps painting
  const textures = materials.list().filter((t) => t.image);
  for (let i = 0; i < textures.length; i += 4) {
    for (const t of textures.slice(i, i + 4)) renderer.initTexture(t);
    progress('textures', (i + 4) / textures.length);
    await breathe();
  }
  for (const fn of ready) fn(renderer);
  progress('textures', 1);
  await firstGrass;

  function update(dt, t, focus) {
    began = performance.now();
    time.value = t;
    haze = damp(haze, track.frame(focus.s).y - mood.fog.below, 0.6, dt);
    if (Math.abs(haze - scene.fog.density) > 80) haze = scene.fog.density = track.frame(focus.s).y - mood.fog.below;
    scene.fog.density = haze;
    sky.setBase(haze);
    terrain.update(camera.position);
    props.update(focus, view.far * 1.3);
    edges.update(focus, view.far);
    road.update(focus, view.far * 2.2);
    grass.update(t, focus);
    falling.update(dt, focus);
    lights.update(dt, camera, focus);
    water.update(focus);
    place.s = focus.s; place.above = camera.position.y - focus.y;
    occlusion.update(camera, camera.getWorldDirection(ahead), view.far * 1.3);
    for (const fn of updates) fn(dt, t, focus, camera);
    still.update(focus, camera);
  }

  function setQuality(next) {
    auto = next === 'auto';
    use(auto ? guessed : next);
  }

  // Automatic changes happen in the middle of a race, where new shaders would stop the picture for seconds. So they keep
  // whatever is part of the shaders: the number of lights, and the post chain, which then only grades the picture.
  function use(name, racing = false) {
    if (name === tier) return;
    tier = name;
    const before = q;
    q = racing && before.post && !QUALITY[tier].post ? { ...QUALITY[tier], post: true, lean: true } : QUALITY[tier];
    world.quality = tier;
    view.far = q.view * reach;
    if (before.lights !== q.lights && !racing) {
      lights.dispose();
      lights = createLights(scene, lampsOf(q), lights.sources);
    }
    if (before.rain !== q.rain) { falling.dispose(); falling = weather(); }
    apply();
  }

  function render(dt, { speed = 0, blur = 1, focusDistance = 6, shake = 0 } = {}) {
    const starved = cpu > 6; // ms of our own code in a frame: 3 to 4 on a laptop that has nothing else to do
    if (scaler.tick(q, timer.ms)) resize(size.w, size.h, size.dpr);
    // Automatic quality starts from the GPU's name. The first seconds are not judged (shaders and textures are still
    // settling); after that it steps down when even the smallest picture cannot keep up, and back up once it can.
    // When the processor is what is short, a smaller picture is little help: there it steps down after two bad windows.
    age += dt;
    const judging = auto && age > 3;
    if (judging && scaler.windows !== judged) {
      judged = scaler.windows;
      const bad = scaler.share > 0.2 && (starved || scaler.scale <= q.minScale);
      slow = bad ? slow + 1 : Math.max(0, slow - 1);
      fast = tier !== guessed && scaler.share < 0.02 && cpu < 5 ? fast + 1 : 0;
      if (slow >= 2 && tier !== TIERS[0]) { slow = 0; use(TIERS[TIERS.indexOf(tier) - 1], true); }
      else if (fast >= 6 && retries > 0) { fast = 0; retries--; use(TIERS[TIERS.indexOf(tier) + 1], true); }
    }
    shaken.copy(camera.position);
    if (shake > 0) camera.position.set(shaken.x + (Math.random() - 0.5) * shake * 0.05, shaken.y + (Math.random() - 0.5) * shake * 0.05, shaken.z + (Math.random() - 0.5) * shake * 0.05);
    camera.updateMatrixWorld();
    renderer.info.reset();
    timer.begin();
    water.mirror?.render(renderer, scene, camera, place);
    if (post) post.render({ blur: blur * clamp((speed - 11) / 26, 0, 1) * 0.04, focusDistance });
    else renderer.render(scene, camera);
    timer.end();
    camera.position.copy(shaken);
    if (began) cpu += (Math.min(60, performance.now() - began) - cpu) * 0.08;
    began = 0;
  }

  const world = {
    renderer, scene, camera, sun, still, occlusion, track, quality: tier,
    update, render, resize, setQuality,
    stats: () => ({
      fps: Math.round(1 / scaler.frame), frameMs: +(scaler.frame * 1000).toFixed(2), gpuMs: +timer.ms.toFixed(2), cpuMs: +cpu.toFixed(2),
      calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, scale: scaler.scale, quality: tier,
    }),
    lit(object) {
      object.traverse((o) => {
        if (!o.isMesh || o.userData.shadow === true) return; // a mesh that only casts a shadow
        o.receiveShadow = true;
        o.castShadow = o.userData.shadow ?? !o.material.transparent;
        for (const m of [o.material].flat()) shade.patch(m);
      });
      return object;
    },
    // Builds the shaders of things added after loading. They stay out of the picture until then, or it would freeze.
    async warm(objects) {
      const waiting = [];
      for (const top of objects) top.traverse((o) => { if (o.isMesh && o.layers.mask) waiting.push([o, o.layers.mask]); });
      for (const [o] of waiting) o.layers.mask = 0;
      try { await compiling; await precompile(); } finally { for (const [o, mask] of waiting) o.layers.mask = mask; }
    },
    surfaceTint: (surface) => road.surfaceTint(surface),
    signal: (n) => kit?.signal?.(n), // start lights: 3, 2, 1 red, 0 green, null off
    dispose() {
      for (const part of [post === lean ? null : post, lean, road, edges, grass, water, smoke, falling, props, lights, terrain, sky, materials, timer]) part?.dispose();
      noise.dispose();
      shade.dispose();
      sun.dispose();
      still.dispose();
      fill?.dispose();
      // whatever the dress modules added
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) if (m) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
      });
      scene.clear();
      removeAtmosphere();
      renderer.dispose();
    },
  };

  // compile everything before the first visible frame
  const start = track.frame(track.startS);
  camera.position.set(start.x - start.tx * 8, start.y + 3, start.z - start.tz * 8);
  camera.lookAt(start.x + start.tx * 10, start.y, start.z + start.tz * 10);
  camera.updateMatrixWorld();
  update(0.016, 0, { x: start.x, y: start.y, z: start.z, s: track.startS });
  progress('shaders', 0.1);
  await early;
  await compiling;
  await precompile();
  progress('shaders', 0.7);
  await breathe();
  render(0.016);
  progress('shaders', 1);
  return world;
}
