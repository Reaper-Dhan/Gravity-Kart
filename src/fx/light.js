// How much light reaches a particle on this map, so dust is never brighter than the scene around it.
import * as THREE from 'three';
import { MOODS } from '../world/moods.js';

// light that is not sun or sky: street lamps in town, lava glow in ember
const FILL = { town: [0.25, 0.19, 0.13], ember: [0.07, 0.025, 0.01] };

export function createLight(world) {
  const id = world.track?.id;
  const mood = MOODS[id] ?? MOODS.alpine;
  const sky = mood.fallbackSky;
  const fill = FILL[id] ?? [0, 0, 0];
  const ambient = new THREE.Color(...[0, 1, 2].map((i) => (sky.zenith[i] * 0.5 + sky.horizon[i] * 0.5) * mood.env + fill[i]));
  const light = { sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() }, ambient: { value: ambient }, mood };
  light.update = () => {
    const sun = world.sun;
    if (!sun) return;
    light.sunDir.value.copy(sun.position);
    if (sun.target) light.sunDir.value.sub(sun.target.position);
    light.sunDir.value.normalize();
    light.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
  };
  light.update();
  return light;
}
