// Everything in the picture that is not solid: dust, spray, sparks, debris, tyre marks, air and ambient life.
import * as THREE from 'three';
import { assetUrl } from '../core/files.js';
import { createPool } from './particles.js';
import { createLight } from './light.js';
import { createSkids } from './skids.js';
import { createKartFx } from './kartfx.js';
import { createAmbient } from './ambient.js';

export { createCamera } from './camera.js';

export function createFx(world) {
  const atlas = new THREE.Texture();
  assetUrl('fx/atlas.webp').then((url) => new THREE.ImageLoader().loadAsync(url)).then((image) => { atlas.image = image; atlas.needsUpdate = true; }).catch((e) => console.warn('fx atlas', e));
  atlas.premultiplyAlpha = false;
  const light = createLight(world);
  const soft = createPool(2600, atlas, light);
  const hot = createPool(900, atlas, light, true);
  world.scene.add(soft.mesh, hot.mesh);
  const skids = createSkids(world);
  const karts = createKartFx({ world, soft, hot, skids });
  karts.setTrack(world.track ?? null);
  const ambient = createAmbient({ world, soft, hot });

  return {
    meshes: [soft.mesh, hot.mesh],
    kart: karts.kart,
    forget: karts.forget,
    event: karts.event,
    update(dt, camera) {
      const step = Math.min(dt, 0.1);
      light.update();
      karts.setEye(camera.position);
      soft.step(step);
      hot.step(step);
      ambient.update(step, camera);
      soft.flush();
      hot.flush();
      skids.flush();
    },
    dispose() {
      world.scene.remove(soft.mesh, hot.mesh);
      soft.dispose();
      hot.dispose();
      skids.dispose();
      atlas.dispose();
    },
  };
}
