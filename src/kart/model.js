// One kart with its driver. All geometry and textures are shared; an instance owns bones, materials and a number plate.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets, WHEELS } from './assets.js';
import { kartMaterial, paintUniforms } from './material.js';
import { createRig } from './driver.js';
import { sandbagAssets } from './sandbags.js';
import { KARTS, PAINTS } from './catalog.js';
import { clamp, damp, hash } from '../core/math.js';

const STEER_LOCK = 0.38;
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.1, 0), 1.8);

function plateTexture(paint, number, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e9e4d6';
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = paint.color;
  g.lineWidth = 16;
  g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#16171a';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 140px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.fillText(String(number), 128, 136, 180);
  g.font = '700 60px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.fillText(name ? String(name).toUpperCase() : `No. ${number}`, 384, 46, 236);
  // grime and chips so the sticker does not look freshly printed
  let seed = hash(`${name}${number}`);
  for (let i = 0; i < 900; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = seed % 512, y = (seed >>> 9) % 256;
    g.fillStyle = i % 3 ? 'rgba(90,70,45,0.16)' : 'rgba(40,35,30,0.3)';
    g.fillRect(x, y, 1 + (seed >>> 20) % 4, 1 + (seed >>> 24) % 2);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.flipY = false;
  return t;
}

// A lens and a soft cone per lamp; the cone's brightness fades along its length through vertex colours.
function lampParts(positions) {
  const group = new THREE.Group();
  const lens = new THREE.CircleGeometry(0.042, 20);
  const cone = new THREE.CylinderGeometry(0.04, 0.75, 5, 20, 6, true).rotateX(-Math.PI / 2).translate(0, 0, 2.5);
  const colours = new Float32Array(cone.attributes.position.count * 3);
  for (let i = 0; i < cone.attributes.position.count; i++) {
    const k = Math.pow(1 - cone.attributes.position.getZ(i) / 5, 2.2);
    colours.set([k, k * 0.92, k * 0.72], i * 3);
  }
  cone.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 7.6, 5) });
  // faded towards its silhouette so the cone reads as lit air and not as a solid shape
  const beam = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec3 color; varying vec3 vC, vN, vV; void main() { vC = color; vN = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.0); vV = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec3 vC, vN, vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vC * f * f * f * 0.11, 1.0); }',
  });
  const at = positions.map((p) => new THREE.Matrix4().makeRotationX(0.07).setPosition(p[0], p[1], p[2] + 0.004));
  const lenses = mergeGeometries(at.map((m) => lens.clone().applyMatrix4(m))), cones = mergeGeometries(at.map((m) => cone.clone().applyMatrix4(m)));
  lens.dispose(); cone.dispose();
  group.add(new THREE.Mesh(lenses, glow), new THREE.Mesh(cones, beam));
  return { group, dispose() { lenses.dispose(); cones.dispose(); glow.dispose(); beam.dispose(); } };
}

const shadowMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // shared by all karts

export function createKartModel({ kart = KARTS[0].id, paint = PAINTS[0].id, number = 1, name = '' } = {}) {
  const pick = (list, v) => (v && typeof v === 'object' ? v : list.find((x) => x.id === v) ?? list[0]);
  const look = pick(PAINTS, paint);
  const body = pick(KARTS, kart);
  const data = assets.karts.get(body.id);
  if (!data) throw new Error('loadKarts() first');
  const info = data.info;
  const seed = (hash(`${name}${number}`) % 997) / 997;

  const group = new THREE.Group();
  const uniforms = paintUniforms(look, seed, 1, body.wear ?? 0);
  const detailMaterial = kartMaterial({ uniforms });
  const paintMaterial = kartMaterial({ clearcoat: true, uniforms });
  const driverMaterial = kartMaterial({ uniforms: { ...uniforms, uDirt: { value: 0 }, uWear: { value: 0 } } });

  // kart skeleton
  const bones = [], rest = [];
  for (const b of info.bones) {
    const bone = new THREE.Bone();
    const world = new THREE.Vector3(...b.pos);
    bone.position.copy(world);
    if (b.parent >= 0) { bone.position.sub(rest[b.parent]); bones[b.parent].add(bone); }
    bones.push(bone); rest.push(world);
  }
  for (let i = 0; i < bones.length; i++) if (info.bones[i].parent < 0) group.add(bones[i]);
  const skeleton = new THREE.Skeleton(bones, rest.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)));
  const identity = new THREE.Matrix4();

  const skinned = (geometry, material, skel) => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(skel, identity);
    mesh.boundingSphere = BOUNDS.clone();
    mesh.receiveShadow = true;
    mesh.userData.shadow = false;
    group.add(mesh);
    return mesh;
  };
  // Shadows come from coarser copies, drawn into the shadow map only: the full karts would cost a million triangles there.
  const caster = (geometry, skel) => {
    const mesh = skinned(geometry, shadowMaterial, skel);
    mesh.receiveShadow = false;
    mesh.castShadow = mesh.userData.shadow = true;
    return mesh;
  };
  const detail = skinned(data.lods[0].detail, detailMaterial, skeleton);
  const painted = skinned(data.lods[0].paint, paintMaterial, skeleton);

  const rig = createRig(assets.driver.info);
  bones[0].add(rig.root);
  const driver = skinned(assets.driver.parts.driver0, driverMaterial, rig.skeleton);

  const casters = [caster(data.lods[1].shadow, skeleton), caster(assets.driver.parts.driver1, rig.skeleton)] // these follow the detail, one step coarser;

  const plateMap = plateTexture(look, number, name);
  const plateMaterial = new THREE.MeshStandardMaterial({ map: plateMap, roughness: 0.32, metalness: 0 });
  const plate = skinned(data.plate, plateMaterial, skeleton);

  const bagShape = sandbagAssets();
  const bags = new THREE.InstancedMesh(bagShape.geometry, bagShape.material, info.bags.length);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    info.bags.forEach((b, i) => bags.setMatrixAt(i, m.compose(new THREE.Vector3(...b.p), q.setFromEuler(e.set(b.tilt ?? 0, b.yaw, b.roll ?? 0, 'YXZ')), one)));
  }
  bags.count = 0;
  bags.castShadow = bags.receiveShadow = true;
  bags.boundingSphere = BOUNDS.clone();
  bones[0].add(bags);

  let lamps = null, light = null, level = 0, lit = false, fresh = true;
  const axis = new THREE.Vector3(...info.wheel.n).normalize();
  const tie = info.ties.map((t) => ({ from: new THREE.Vector3(...t.inner), to: new THREE.Vector3(...t.outer), rest: new THREE.Vector3(...t.outer).sub(new THREE.Vector3(...t.inner)).normalize() }));
  const va = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const anim = { time: seed * 20, steer: 0, tuck: 0, brake: 0, push: 0, stride: 0, lean: 0, land: 0, cheer: 0, sad: 0, back: 0, look: 0, tilt: 0, nod: 0, breath: 0, rough: 0 };
  let speed = 0, accel = 0, air = 0, headV = 0, headX = 0, landV = 0;

  function update(state, dt, extra = {}) {
    group.position.set(state.x, state.y, state.z);
    group.quaternion.set(state.qx, state.qy, state.qz, state.qw);
    dt = Math.min(dt, 0.1);
    if (fresh) { speed = state.speed; anim.steer = state.steer; anim.tuck = state.tuck; fresh = false; }
    anim.time += dt;
    anim.steer = damp(anim.steer, state.steer, 18, dt);
    anim.tuck = damp(anim.tuck, state.tuck, 8, dt);
    anim.brake = damp(anim.brake, state.brake, 12, dt);
    // the sim's push value beats once per kick; the leg follows the same beat
    anim.push = damp(anim.push, state.push > 0.05 ? 1 : 0, 7, dt);
    if (anim.push > 0.01) anim.stride += dt * 1.43;
    accel = damp(accel, dt > 0 ? (state.speed - speed) / dt : 0, 5, dt);
    speed = state.speed;
    const lateral = clamp(((state.wy ?? 0) * state.speed) / 9, -1, 1);
    anim.lean = damp(anim.lean, lateral, 6, dt);
    if (state.grounded > 0 && air > 0.12) landV += clamp(air * 9, 1.5, 7);
    air = state.grounded > 0 ? 0 : state.air;
    // two damped springs: the landing crouch and a head that lags behind the kart
    landV += (-90 * anim.land - 11 * landV) * dt;
    anim.land = clamp(anim.land + landV * dt, -0.3, 1);
    anim.rough = state.grounded > 0 ? clamp(state.speed / 25, 0, 1) * (1 + state.drift) : 0;
    headV += (-140 * headX - 13 * headV - accel * 0.35 + Math.sin(anim.time * 37) * anim.rough * 1.1) * dt;
    headX = clamp(headX + headV * dt, -0.2, 0.2);
    anim.nod = headX;
    anim.tilt = anim.lean * 0.1 + Math.sin(anim.time * 23) * anim.rough * 0.008;
    anim.breath = Math.sin(anim.time * 2.1) * 0.012;
    anim.cheer = damp(anim.cheer, extra.won === true ? 1 : 0, 4, dt);
    anim.sad = damp(anim.sad, extra.won === false && state.finished ? 1 : 0, 2.5, dt);
    anim.back = damp(anim.back, extra.lookBack ? 1 : 0, 9, dt);
    anim.look = damp(anim.look, extra.lookBack ? 1.9 : -anim.steer * 0.22 - anim.cheer * Math.sin(anim.time * 1.7) * 0.4, 8, dt);

    // body flex: the sprung mass rolls, dives and bottoms out a little on top of its wheels
    const chassis = bones[0];
    chassis.position.y = -anim.land * 0.028 + Math.sin(anim.time * 43) * anim.rough * 0.0025;
    chassis.rotation.set(clamp(-accel * 0.0022, -0.02, 0.025), 0, anim.lean * 0.018);
    bones[1].quaternion.setFromAxisAngle(axis, -anim.steer * (info.wheel.turn ?? 0.9));

    for (let i = 0; i < 4; i++) {
      const wheel = state.wheels[i], arm = bones[2 + i * 3], hub = bones[3 + i * 3], spin = bones[4 + i * 3];
      const y = clamp(wheel.y, -0.07, 0.07);
      hub.position.y = WHEELS[i][1] + y;
      hub.rotation.y = i < 2 ? -anim.steer * STEER_LOCK : 0;
      spin.rotation.x = wheel.spin;
      const reach = Math.abs(WHEELS[i][0] - rest[2 + i * 3].x);
      arm.rotation.z = Math.atan2(y - chassis.position.y, reach) * Math.sign(WHEELS[i][0]);
    }
    for (let i = 0; i < 2; i++) {
      const t = tie[i], hub = bones[3 + i * 3], bone = bones[14 + i];
      va.copy(t.to).sub(rest[3 + i * 3]).applyAxisAngle(Y, hub.rotation.y).add(hub.position).sub(t.from).sub(chassis.position);
      const length = va.length();
      bone.quaternion.setFromUnitVectors(t.rest, va.divideScalar(length));
    }

    rig.pose(info, anim);
    bags.count = level < 2 ? clamp(Math.round(state.bags), 0, info.bags.length) : 0;
  }

  function setDetail(next) {
    next = clamp(next | 0, 0, 2);
    if (next === level) return;
    level = next;
    detail.geometry = level ? data.lods[level].whole : data.lods[0].detail;
    painted.visible = level < 1;
    driver.geometry = assets.driver.parts[`driver${level}`];
    casters[0].geometry = data.lods[Math.min(2, level + 1)].shadow;
    casters[1].geometry = assets.driver.parts[`driver${Math.min(2, level + 1)}`];
    casters[0].visible = level < 2; // far away the shadow is a few pixels
    casters[1].visible = level < 1;
    plate.visible = level < 1;
    if (lamps) lamps.group.visible = lit && level < 2;
    if (level === 2) bags.count = 0;
  }

  // seen from the driver's own eyes: no helmet round the camera
  const skull = rig.bones[assets.driver.info.bones.findIndex((b) => b.name === 'head')];
  const headless = (on) => { skull.scale.setScalar(on ? 0.001 : 1); };

  // real: also light the road (only worth it for the player's own kart; adding a light recompiles shaders once)
  function headlights(on, real = false) {
    if (on && !lamps) { lamps = lampParts(info.lamps); bones[0].add(lamps.group); }
    lit = on;
    if (lamps) lamps.group.visible = on && level < 2;
    if (on && real && !light) {
      light = new THREE.SpotLight(0xffdfae, 140, 45, 0.5, 0.6, 1.6);
      light.position.set(0, info.lamps[0][1] + 0.25, info.lamps[0][2] + 0.1);
      light.target.position.set(0, -0.6, 12);
      bones[0].add(light, light.target);
    }
    if (light) light.intensity = on ? 140 : 0;
  }

  return {
    group, update, setDetail, headlights, headless,
    dispose() {
      for (const m of [detailMaterial, paintMaterial, driverMaterial, plateMaterial]) m.dispose();
      plateMap.dispose(); bags.dispose(); lamps?.dispose(); light?.dispose();
      skeleton.dispose(); rig.skeleton.dispose();
      group.removeFromParent();
    },
  };
}
