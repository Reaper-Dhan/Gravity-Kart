// The garage view: the player's kart on the start line, with the camera walking slowly round it.
import { createKart } from '../sim/index.js';
import { createKartModel } from '../kart/index.js';

export function createShowroom(world, track, look) {
  const slot = createKart(track, 1); // on the ground, at rest
  const focus = { x: slot.x, y: slot.y, z: slot.z, s: slot.s };
  const f = track.frame(slot.s);
  let model = null, angle = 0.7, key = '';

  function set(next) {
    const now = JSON.stringify(next);
    if (now === key) return;
    key = now;
    drop();
    model = createKartModel({ ...next, name: '' });
    world.lit(model.group);
    model.setDetail(0);
    world.scene.add(model.group);
  }
  function drop() {
    if (!model) return;
    world.scene.remove(model.group);
    model.dispose();
    model = null;
  }
  set(look);

  return {
    set,
    frame(dt, time) {
      angle += dt * 0.16;
      slot.steer = Math.sin(time * 0.5) * 0.5;
      model.update(slot, dt, {});
      const a = Math.sin(angle) * f.tx * 3.6 + Math.cos(angle) * f.rx * 3.6, b = Math.sin(angle) * f.tz * 3.6 + Math.cos(angle) * f.rz * 3.6;
      const { camera } = world;
      camera.position.set(slot.x + a, slot.y + 0.95, slot.z + b);
      camera.fov = 38;
      camera.lookAt(slot.x, slot.y + 0.12, slot.z);
      camera.updateProjectionMatrix();
      world.update(dt, time, focus);
      world.render(dt, { speed: 0, blur: 0, focusDistance: 3.6, shake: 0 });
    },
    dispose: drop,
  };
}
