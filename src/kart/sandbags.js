// Sandbags: stacked on karts, lying on the road as pick-ups, and flying after being thrown.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets } from './assets.js';
import { kartMaterial, paintUniforms } from './material.js';
import { rng } from '../core/math.js';
import { depthByKind, moving } from '../core/casters.js';

const BURLAP = 14, LEATHER = 7, PLY = 5, PAINT = 0;
let shared = null;

function tag(g, layer, tint = 0, ao = () => 1) {
  const n = g.attributes.position.count, data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([layer, ao(i) * 255, 0, tint], i * 4);
  g.setAttribute('data', new THREE.BufferAttribute(data, 4));
  const uv = g.attributes.uv.array;
  g.setAttribute('kuv', new THREE.BufferAttribute(Float32Array.from(uv), 2));
  g.deleteAttribute('uv');
  return g;
}

// A filled sack 0.36 x 0.14 x 0.22, resting on y = 0: slumped belly, pinched and tied ends, one leather strap.
function sack(segments = 18) {
  const shape = (u, v, out, grow = 0) => {
    const x = u * 2 - 1, a = v * Math.PI * 2;
    const pinch = Math.abs(x) > 0.78 ? 1 - (Math.abs(x) - 0.78) / 0.22 * 0.72 : 1;
    const full = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(x), 6) * 0.45)) * pinch;
    const c = Math.cos(a), s = Math.sin(a);
    const cr = Math.sin(a * 9 + x * 4) * (Math.abs(x) > 0.6 ? 0.008 : 0.002) + Math.sin(x * 23 + a * 3) * 0.0025;
    const py = Math.sign(s) * Math.pow(Math.abs(s), 0.7) * (s > 0 ? 0.078 : 0.06) * full;
    return out.set(x * 0.18, Math.max(0.004, 0.062 + py * (1 - 0.12 * Math.cos(x * 3)) + cr * full), Math.sign(c) * Math.pow(Math.abs(c), 0.75) * (0.112 + grow) * full + cr);
  };
  const skin = (u0, u1, nu, nv, grow, lift) => {
    const g = new THREE.PlaneGeometry(1, 1, nu, nv), p = g.attributes.position, uv = g.attributes.uv, out = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      shape(u0 + uv.getX(i) * (u1 - u0), uv.getY(i), out, grow);
      if (lift) out.y += (out.y - 0.062) * lift;
      p.setXYZ(i, out.x, out.y, out.z);
      uv.setXY(i, uv.getX(i) * (u1 - u0) * 1.6, uv.getY(i) * 2.6);
    }
    g.computeVertexNormals();
    return g;
  };
  const body = skin(0, 1, segments, segments, 0, 0);
  const parts = [tag(body, BURLAP, 0, (i) => 0.55 + Math.min(0.45, body.attributes.position.getY(i) * 5))];
  parts.push(tag(skin(0.57, 0.65, 2, segments, 0.004, 0.06), LEATHER));
  for (const side of [-1, 1]) {
    const tie = new THREE.TorusGeometry(0.036, 0.007, 6, 12);
    tie.rotateY(Math.PI / 2).translate(side * 0.172, 0.062, 0);
    parts.push(tag(tie, LEATHER));
  }
  return mergeGeometries(parts);
}

function init() {
  if (shared) return shared;
  if (!assets.textures) throw new Error('loadKarts() first');
  const material = kartMaterial({ uniforms: paintUniforms({ color: '#d8341f', accent: '#f2ece0' }, 0.3, 0.6) });
  const geometry = sack();
  // the pick-up stands beside a short marker stake with red and white tape, readable from far off
  const stake = tag(new THREE.BoxGeometry(0.035, 0.6, 0.035).translate(0.3, 0.3, 0), PLY);
  const bands = [0, 1, 2, 3].map((i) => tag(new THREE.BoxGeometry(0.042, 0.055, 0.042).translate(0.3, 0.38 + i * 0.055, 0), PAINT, i % 2 ? 2 : 1));
  const flag = tag(new THREE.PlaneGeometry(0.17, 0.11).translate(0.385, 0.54, 0.001), PAINT, 1);
  const back = tag(new THREE.PlaneGeometry(0.17, 0.11).rotateY(Math.PI).translate(0.385, 0.54, -0.001), PAINT, 1);
  const pickup = mergeGeometries([geometry, stake, ...bands, flag, back]);
  shared = { geometry, pickup, material };
  return shared;
}

export const sandbagAssets = () => init();

export function createSandbag() {
  const { geometry, material } = init();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return moving(mesh);
}

const THROWN = 24;
const REACH = 110, STEP = 4; // metres to which bags on the road are drawn, and how far the kart rolls between looks

export function createBagField(track) {
  const { geometry, pickup, material } = init();
  const group = new THREE.Group();
  const count = track.bags.length;
  const resting = new THREE.InstancedMesh(pickup, material, Math.max(1, count));
  const flying = new THREE.InstancedMesh(geometry, material, THROWN);
  const ringGeometry = new THREE.RingGeometry(0.38, 0.5, 40).rotateX(-Math.PI / 2);
  const tint = new Float32Array(ringGeometry.attributes.position.count * 3);
  for (let i = 0; i < ringGeometry.attributes.position.count; i++) {
    const p = ringGeometry.attributes.position, fade = Math.hypot(p.getX(i), p.getZ(i)) > 0.44 ? 0 : 1;
    tint.set([fade * 0.7, fade * 0.38, fade * 0.04], i * 3);
  }
  ringGeometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const ringMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const rings = new THREE.InstancedMesh(ringGeometry, ringMaterial, Math.max(1, count));

  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), spin = new THREE.Quaternion(), e = new THREE.Euler(), frame = {};
  const spots = new Map(), random = rng(`bags${count}`);
  for (const bag of track.bags) {
    track.frame(bag.s, frame);
    up.set(frame.ux, frame.uy, frame.uz);
    q.setFromUnitVectors(Y, up).multiply(spin.setFromAxisAngle(Y, random() * 0.9 - 0.45));
    p.set(frame.x + frame.rx * bag.d, frame.y + frame.ry * bag.d + 0.005, frame.z + frame.rz * bag.d);
    spots.set(bag.id, { position: p.clone(), quaternion: q.clone() });
  }
  let stale = true, lx = Infinity, lz = Infinity;
  const set = (id, visible) => {
    const s = spots.get(id);
    if (s) { s.there = visible; stale = true; }
  };
  // only the bags near the kart are drawn
  function gather(at) {
    lx = at.x; lz = at.z; stale = false;
    let n = 0;
    for (const s of spots.values()) {
      if (!s.there || Math.hypot(s.position.x - at.x, s.position.z - at.z) > REACH) continue;
      matrix.compose(s.position, s.quaternion, one);
      resting.setMatrixAt(n, matrix);
      rings.setMatrixAt(n++, matrix);
    }
    resting.count = rings.count = n;
    resting.visible = rings.visible = n > 0;
    resting.instanceMatrix.needsUpdate = rings.instanceMatrix.needsUpdate = true;
    if (n) for (const m of [resting, rings]) m.computeBoundingSphere();
  }
  for (const bag of track.bags) set(bag.id, true);
  resting.count = rings.count = 0;
  resting.castShadow = resting.receiveShadow = flying.castShadow = true;
  depthByKind(moving(resting)); depthByKind(moving(flying));
  flying.count = 0;
  flying.frustumCulled = false;
  group.add(resting, rings, flying);

  let time = 0, flight = null, warm = 30;

  // list: every thrown bag as race/bags.js moves it, { x, y, z, s, yaw, age, rest }; y is 0.13 above where it lands
  function thrown(list) { flight = list; }

  function update(dt, at) {
    time += dt;
    if (stale || Math.hypot(at.x - lx, at.z - lz) > STEP) gather(at);
    ringMaterial.opacity = 0.34 + 0.2 * Math.sin(time * 4);
    const n = flight ? Math.min(flight.length, THROWN) : 0;
    for (let i = 0; i < n; i++) {
      const b = flight[i], tumble = b.rest ? 0 : (b.age ?? time) * 7;
      q.setFromEuler(e.set(tumble, b.yaw ?? b.s ?? 0, tumble * 0.4));
      flying.setMatrixAt(i, matrix.compose(p.set(b.x, b.y - 0.128, b.z), q, one));
    }
    flying.count = n;
    flying.visible = n > 0 || warm-- > 0; // drawn empty at first, so its shaders are ready before the first throw
    if (n) flying.instanceMatrix.needsUpdate = true;
  }

  return {
    group, set, thrown, update,
    dispose() { resting.dispose(); flying.dispose(); rings.dispose(); ringGeometry.dispose(); ringMaterial.dispose(); group.removeFromParent(); },
  };
}
