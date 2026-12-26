// Shadow housekeeping that three.js leaves to us.
import * as THREE from 'three';

// Who casts into which map: scenery into one that is drawn now and then (world/still.js), what moves into the sun's own,
// drawn every frame.
export const STILL = 2, MOVING = 3;
export const still = (mesh) => (mesh.layers.enable(STILL), mesh);
export const moving = (mesh) => (mesh.layers.enable(MOVING), mesh);

// Meshes that exist for their shadow alone. They are hidden while the picture is gathered and drawn, so they cost
// nothing there, and shown for the shadow pass. `mesh.userData.casts` says whether the mesh takes part at all.
const only = new Set();

export function shadowOnly(mesh) {
  mesh.visible = false;
  mesh.castShadow = mesh.userData.shadow = mesh.userData.casts = true;
  only.add(mesh);
  return mesh;
}
export const forgetCaster = (mesh) => only.delete(mesh);

// three.js draws all shadows with one depth material and looks its shader up afresh whenever the kind of mesh changes
// (plain, skinned, instanced), dozens of times a frame. With a material per kind it never changes.
const depth = { isSkinnedMesh: new THREE.MeshDepthMaterial(), isInstancedMesh: new THREE.MeshDepthMaterial() };
export function depthByKind(mesh) {
  const m = mesh.material;
  if (m.alphaTest > 0 || m.alphaToCoverage || mesh.instanceColor) return mesh; // these already get one of their own
  for (const kind in depth) if (mesh[kind]) mesh.customDepthMaterial = depth[kind];
  return mesh;
}

export function drawCasters(renderer) {
  const pass = renderer.shadowMap, render = pass.render;
  pass.render = (...args) => {
    for (const mesh of only) mesh.visible = mesh.userData.casts;
    render.apply(pass, args);
    for (const mesh of only) mesh.visible = false;
  };
}
