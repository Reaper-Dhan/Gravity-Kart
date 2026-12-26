// Any number of lamps, a fixed handful of real point lights (so shaders never recompile).
import * as THREE from 'three';

export function createLights(scene, count, sources = []) {
  const pool = Array.from({ length: count }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 10, 2);
    scene.add(l);
    return { light: l, source: null, fade: 0 };
  });
  for (const s of sources) s.taken = false;
  const best = []; // the nearest lamps, nearest first; the same list every frame

  return {
    sources,
    add({ position = [0, 0, 0], color = 0xffffff, intensity = 10, distance = 20, decay = 2 } = {}) {
      const s = { position: new THREE.Vector3(), color: new THREE.Color(color), intensity, distance, decay, score: 0, taken: false };
      Array.isArray(position) ? s.position.fromArray(position) : s.position.copy(position);
      sources.push(s);
      return s;
    },
    // the lamps that matter are those lighting what is just ahead
    update(dt, camera, focus) {
      if (!pool.length) return;
      const e = camera.matrixWorld.elements, fx = -e[8], fz = -e[10];
      const x = focus.x + fx * 12, z = focus.z + fz * 12;
      best.length = 0;
      for (const s of sources) {
        const a = s.position.x - x, b = s.position.y - focus.y, c = s.position.z - z;
        s.score = Math.sqrt(a * a + b * b + c * c) - s.distance;
        if (best.length === pool.length) { if (s.score >= best[best.length - 1].score) continue; best.pop(); }
        let i = best.length;
        while (i > 0 && best[i - 1].score > s.score) { best[i] = best[i - 1]; i--; }
        best[i] = s;
      }
      for (const slot of pool) {
        if (slot.source && best.includes(slot.source)) slot.fade = Math.min(1, slot.fade + dt * 4);
        else if ((slot.fade = Math.max(0, slot.fade - dt * 4)) === 0 && slot.source) { slot.source.taken = false; slot.source = null; }
      }
      for (const s of best) {
        if (s.taken) continue;
        const slot = pool.find((p) => !p.source);
        if (!slot) break;
        slot.source = s;
        s.taken = true;
      }
      for (const { light, source, fade } of pool) {
        if (!source) { light.intensity = 0; continue; }
        light.position.copy(source.position);
        light.color.copy(source.color);
        light.intensity = source.intensity * fade;
        light.distance = source.distance;
        light.decay = source.decay;
      }
    },
    dispose() { for (const { light } of pool) { scene.remove(light); light.dispose(); } },
  };
}
