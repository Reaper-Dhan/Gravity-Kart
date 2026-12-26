// Scanned CC0 models (tools/assets/models.py): load once, then scatter with two levels of detail.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl } from '../../core/files.js';
import { scatter } from './scatter.js';

export async function loadModel(kit, name) {
  const gltf = await new GLTFLoader().loadAsync(await assetUrl(`props/${name}.glb`));
  const out = {};
  for (const level of ['lod0', 'lod1']) {
    const parts = [];
    gltf.scene.getObjectByName(level).traverse((o) => {
      if (!o.isMesh) return;
      kit.own(o.geometry); kit.own(o.material);
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (o.material[key]) kit.own(o.material[key]);
      parts.push({ geometry: o.geometry, material: o.material });
    });
    out[level] = parts;
  }
  return out;
}

export async function place(kit, name, items, { near = 45, far = 350, tint } = {}) {
  if (!items.length) return;
  const model = await loadModel(kit, name);
  for (const { material } of [...model.lod0, ...model.lod1]) {
    // weathered stone and wood: the scans carry a sheen that reads as wet plastic
    material.metalness = 0; material.metalnessMap = material.roughnessMap = null; material.roughness = 0.9;
    if (tint) material.color.set(tint);
  }
  scatter(kit, [
    { far: near, castShadow: true, parts: model.lod0 },
    { far, castShadow: false, parts: model.lod1, flat: near * 1.6 },
  ], items);
}
