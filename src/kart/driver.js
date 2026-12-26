// Poses the driver from a handful of numbers: analytic two-bone IK for arms and legs, spine and head on top.
// Everything is computed in kart space; rest rotations are identity, so a bone's world rotation is its delta from the A-pose.
import * as THREE from 'three';
import { lerp, clamp } from '../core/math.js';

const V = () => new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), qa = new THREE.Quaternion();
const va = V(), vb = V(), vc = V(), vd = V(), ve = V(), vf = V();

function basis(m, dir, pole) {
  va.copy(dir).normalize();
  vb.copy(pole).addScaledVector(va, -pole.dot(va)).normalize();
  return m.makeBasis(va, vb, vc.crossVectors(va, vb));
}
// rotation that takes the rest frame (dir, pole) onto the new one
function aim(out, restDir, restPole, dir, pole) {
  basis(m0, restDir, restPole).transpose();
  basis(m1, dir, pole).multiply(m0);
  return out.setFromRotationMatrix(m1);
}
const euler = new THREE.Euler();
const turn = (out, pitch, yaw, roll) => out.setFromEuler(euler.set(pitch, yaw, roll, 'ZYX'));

export function createRig(info) {
  const bones = [], index = {}, rest = [], parent = [], offset = [];
  for (const [i, b] of info.bones.entries()) {
    index[b.name] = i;
    rest.push(new THREE.Vector3(...b.head));
    parent.push(b.parent === null ? -1 : index[b.parent]);
    const bone = new THREE.Bone();
    offset.push(parent[i] < 0 ? rest[i].clone() : rest[i].clone().sub(rest[parent[i]]));
    bone.position.copy(offset[i]);
    if (parent[i] >= 0) bones[parent[i]].add(bone);
    bones.push(bone);
  }
  const inverses = rest.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const world = rest.map(() => new THREE.Quaternion()), at = rest.map((p) => p.clone());

  const set = (name, q) => {
    const i = index[name], p = parent[i];
    world[i].copy(q);
    if (p < 0) { bones[i].quaternion.copy(q); at[i].copy(bones[i].position); return; }
    bones[i].quaternion.copy(q0.copy(world[p]).invert().multiply(q));
    at[i].copy(offset[i]).applyQuaternion(world[p]).add(at[p]);
  };
  const place = (i) => at[i].copy(offset[i]).applyQuaternion(world[parent[i]]).add(at[parent[i]]);

  const limb = (a, b, c, poleZ) => {
    const A = index[a], B = index[b], C = index[c];
    const upper = rest[B].clone().sub(rest[A]), lower = rest[C].clone().sub(rest[B]);
    return { a, b, c, A, B, C, upper, lower, l1: upper.length(), l2: lower.length(), pole: new THREE.Vector3(0, 0, poleZ) };
  };
  const reach = (l, target, pole, end) => {
    place(l.A);
    vd.subVectors(target, at[l.A]);
    const d = clamp(vd.length(), Math.abs(l.l1 - l.l2) + 0.01, l.l1 + l.l2 - 0.003);
    vd.normalize();
    const along = (l.l1 * l.l1 + d * d - l.l2 * l.l2) / (2 * d), out = Math.sqrt(Math.max(0, l.l1 * l.l1 - along * along));
    ve.copy(pole).addScaledVector(vd, -pole.dot(vd)).normalize();
    ve.multiplyScalar(out).addScaledVector(vd, along).add(at[l.A]); // joint
    vf.copy(at[l.A]).addScaledVector(vd, d).sub(ve);                // lower segment
    set(l.a, aim(qa, l.upper, l.pole, vd.subVectors(ve, at[l.A]), pole));
    set(l.b, aim(qa, l.lower, l.pole, vf, pole));
    set(l.c, end);
  };

  const sides = ['l', 'r'].map((s) => {
    const hand = info.hands[s], wrist = rest[index[`hand_${s}`]];
    return {
      sign: s === 'l' ? 1 : -1,
      arm: limb(`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, -1),
      leg: limb(`thigh_${s}`, `calf_${s}`, `foot_${s}`, 1),
      clavicle: `clavicle_${s}`, ball: `ball_${s}`,
      grip: new THREE.Vector3(...hand.grip).sub(wrist),
      across: new THREE.Vector3(...hand.across), along: new THREE.Vector3(...hand.along),
      hand: V(), handQ: new THREE.Quaternion(), foot: V(), footQ: new THREE.Quaternion(), elbow: V(), knee: V(),
    };
  });

  const torso = new THREE.Quaternion(), tmp = new THREE.Quaternion(), rim = V(), tangent = V(), radial = V(), wristAt = V(), fist = V(), lap = V(), tmpV = V();
  const wheelU = V(), wheelV = V(), wheelN = V(), pushFoot = V();

  /**
   * a: kart anchors { seat, recline, wheel: { c, n, r }, feet }, p: smoothed animation numbers
   */
  function pose(a, p) {
    const recline = a.recline + p.tuck * 0.5 - p.brake * 0.14 - p.land * 0.14 - p.sad * 0.42 - p.push * 0.2 - p.back * 0.06;
    const roll = -p.lean * 0.2 + p.push * 0.16;
    const twist = p.back * 0.5;
    bones[index.pelvis].position.set(a.seat[0] + p.lean * 0.02 - p.push * 0.03, a.seat[1] - p.tuck * 0.025 - p.land * 0.02, a.seat[2] + p.tuck * 0.14);
    set('pelvis', turn(torso, -recline * 0.6, 0, roll * 0.3));
    set('spine_01', turn(torso, -recline * 0.82, twist * 0.2, roll * 0.55));
    set('spine_02', turn(torso, -recline * 0.95 + p.breath, twist * 0.5, roll * 0.8));
    set('spine_03', turn(torso, -recline + p.breath + p.land * 0.05, twist * 0.8, roll));
    const nod = p.tuck * 0.12 + p.land * 0.24 + p.sad * 0.85 + p.nod - p.cheer * 0.12;
    set('neck_01', turn(tmp, -recline * 0.3 + nod * 0.4, p.look * 0.45, roll * 0.4 + p.tilt * 0.5));
    set('head', turn(tmp, 0.06 + nod * 0.6, p.look, roll * 0.15 + p.tilt));

    wheelN.fromArray(a.wheel.n).normalize();
    wheelU.crossVectors(Y, wheelN).normalize();           // to the driver's right of screen, kart -x
    if (wheelU.x < 0) wheelU.negate();                    // kart +x: the left hand's side
    wheelV.crossVectors(wheelN, wheelU).normalize();
    if (wheelV.y < 0) wheelV.negate();

    for (let i = 0; i < 2; i++) {
      const s = sides[i];
      const left = s.sign > 0;
      // clavicles carry a little of the reach and the cheer
      set(s.clavicle, turn(tmp, -recline * 0.9, twist * 0.8 - s.sign * (0.16 - p.tuck * 0.05), roll + s.sign * p.cheer * 0.35));

      // hands: nine and three o'clock on the wheel, turning with it
      const angle = (left ? 0.18 : Math.PI - 0.18) + p.steer * (a.wheel.turn ?? 0.9);
      radial.copy(wheelU).multiplyScalar(Math.cos(angle)).addScaledVector(wheelV, Math.sin(angle));
      tangent.copy(wheelU).multiplyScalar(-Math.sin(angle)).addScaledVector(wheelV, Math.cos(angle)).multiplyScalar(s.sign);
      rim.fromArray(a.wheel.c).addScaledVector(radial, a.wheel.r);
      va.copy(wheelN).multiplyScalar(-1).addScaledVector(radial, -0.25);
      if (a.wheel.bars) { tangent.copy(radial).negate(); va.copy(tmpV.crossVectors(wheelU, wheelN)).multiplyScalar(tmpV.z > 0 ? 1 : -1).addScaledVector(wheelN, -0.35); } // fists over the bar, knuckles forward
      vd.copy(va);
      aim(s.handQ, s.across, s.along, tangent, vd);
      wristAt.copy(rim).sub(vb.copy(s.grip).applyQuaternion(s.handQ));

      // the free hand of a winner punches the air, a loser lets go into the lap
      if (p.cheer > 0.001) {
        const pump = Math.sin(p.time * 9 + (left ? 0 : 2.4));
        fist.set(s.sign * (0.34 + pump * 0.03), a.seat[1] + 0.78 + pump * 0.1, a.seat[2] - 0.1 + pump * 0.05);
        wristAt.lerp(fist, p.cheer);
        s.handQ.slerp(aim(tmp, s.across, s.along, va.set(-s.sign, 0, 0.3), vd.set(0, 1, 0.1)), p.cheer);
      }
      if (p.sad > 0.001) {
        lap.set(s.sign * 0.15, a.seat[1] + 0.14, a.seat[2] + 0.3);
        wristAt.lerp(lap, p.sad);
      }
      s.elbow.set(s.sign * (0.75 + p.tuck * 0.2), -0.55 - p.cheer * 0.3, -0.45);
      reach(s.arm, wristAt, s.elbow, s.handQ);

      // feet: on the pedals; braking pushes the right one, pushing off swings it over the side to the road
      const brake = left ? 0.35 : 1;
      s.foot.fromArray(a.feet[left ? 0 : 1]);
      s.foot.z += p.brake * brake * 0.05;
      s.foot.y += Math.sin(p.time * 31 + s.sign) * p.rough * 0.006;
      turn(s.footQ, -0.85 + p.brake * brake * 0.3, s.sign * 0.1, 0);
      s.knee.set(s.sign * 0.25, 1, 0.3);
      if (!left && p.push > 0.001) {
        const c = p.stride % 1, onGround = c < 0.62;
        const swing = onGround ? c / 0.62 : 1 - (c - 0.62) / 0.38;
        pushFoot.set(-0.56, -0.27 + (onGround ? 0 : Math.sin(((c - 0.62) / 0.38) * Math.PI) * 0.17), lerp(0.22, -0.5, swing));
        s.foot.lerp(pushFoot, p.push);
        s.footQ.slerp(turn(tmp, onGround ? 0.1 + swing * 0.5 : 0.2, -0.12, 0), p.push);
        s.knee.lerp(va.set(-0.55, 0.6, 0.6), p.push);
      }
      reach(s.leg, s.foot, s.knee, s.footQ);
      set(s.ball, s.footQ);
    }
  }

  return { bones, skeleton: new THREE.Skeleton(bones, inverses), root: bones[0], pose };
}
