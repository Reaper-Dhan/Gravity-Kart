// Baked scenery shadows. Everything beside the road stands still, so its shadows are drawn once for a square round the
// player, into a map of their own, and again only after a stretch of road. Each frame's shadow pass is left with
// the karts and sandbags. The map belongs to a second light that gives no light: see atmosphere.js for how it is read.
import * as THREE from 'three';
import { STILL } from '../core/casters.js';

const BACK = 260; // m from the light's camera to the middle: higher than any cliff that throws a shadow into the square

export function createStill(scene, direction) {
  const light = new THREE.DirectionalLight(0xffffff, 0), shadow = light.shadow, bakers = [];
  light.castShadow = true;
  shadow.autoUpdate = false;
  shadow.camera.layers.set(STILL);
  shadow.bias = -0.00008; // of the 520 m the map is deep: 4 cm. More, and sunlight creeps in under walls
  shadow.normalBias = 0.05;
  shadow.camera.near = 1;
  shadow.camera.far = BACK * 2;
  scene.add(light, light.target);

  const toSun = direction.clone().normalize(), right = new THREE.Vector3(), up = new THREE.Vector3(), mid = new THREE.Vector3(), ahead = new THREE.Vector3(), last = new THREE.Vector3(Infinity, 0, 0);
  new THREE.Matrix4().lookAt(toSun, new THREE.Vector3(), light.up).extractBasis(right, up, new THREE.Vector3());
  let reach = 64;

  return {
    bakes: 0,
    onBake(fn) { bakers.push(fn); },
    resize(q) {
      reach = q.stillReach;
      Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
      shadow.camera.updateProjectionMatrix();
      shadow.mapSize.set(q.stillSize, q.stillSize);
      shadow.map?.dispose();
      shadow.map = null;
      last.x = Infinity;
    },
    refresh() { last.x = Infinity; },
    update(focus, camera) {
      camera.getWorldDirection(ahead);
      mid.set(focus.x, focus.y, focus.z).addScaledVector(ahead, reach * 0.55);
      if (mid.distanceTo(last) < reach * 0.3) return;
      last.copy(mid);
      // whole texels, or the edges of the shadows would creep from one bake to the next
      const texel = (2 * reach) / shadow.mapSize.x, a = mid.dot(right), b = mid.dot(up);
      mid.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
      light.target.position.copy(mid);
      light.position.copy(mid).addScaledVector(toSun, BACK);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      for (const bake of bakers) bake(mid, reach * 1.5);
      shadow.needsUpdate = true;
      this.bakes++;
    },
    dispose() { light.dispose(); light.target.removeFromParent(); light.removeFromParent(); },
  };
}
