// Planar reflection: the scene once more, seen from under the water, at a third of the size. Only where there is water to
// see it in, so the rest of the course pays nothing.
import * as THREE from 'three';

const NEAR = 160; // m of road before and after the water where it may be in view

export function createMirror(y, sections, quality) {
  const camera = new THREE.PerspectiveCamera(), hidden = [], plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const share = quality.msaa ? 0.5 : 0.34;
  const uniforms = { gkMirror: { value: target.texture }, gkMirrorMatrix: { value: new THREE.Matrix4() }, gkMirrorOn: { value: 0 } };
  const flip = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1), handed = new THREE.Matrix4().makeScale(1, -1, 1);

  return {
    uniforms,
    hide(...objects) { hidden.push(...objects); },
    setSize(w, h) { target.setSize(Math.max(4, Math.round(w * share)), Math.max(4, Math.round(h * share))); },
    render(renderer, scene, eye, { s, above }) {
      // from the driver's own eyes the wall of the quay hides the water
      const wanted = above > 1.1 && eye.position.y > y + 0.2 && sections.some((p) => s > p.s0 - NEAR && s < p.s1 + NEAR);
      uniforms.gkMirrorOn.value = wanted ? 1 : 0;
      if (!wanted) return;
      // mirrored twice, once in the world and once in the picture, so that triangles keep their front
      camera.matrixAutoUpdate = false;
      camera.matrixWorldAutoUpdate = false;
      camera.matrixWorld.multiplyMatrices(flip, eye.matrixWorld).multiply(handed);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      camera.position.setFromMatrixPosition(camera.matrixWorld);
      camera.projectionMatrix.copy(eye.projectionMatrix);
      uniforms.gkMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      // the near plane is laid on the water: nothing below it gets into the picture (Lengyel's oblique frustum)
      plane.normal.set(0, 1, 0); plane.constant = -y + 0.05;
      plane.applyMatrix4(camera.matrixWorldInverse);
      const P = camera.projectionMatrix.elements;
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      q.set((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1; P[14] = clip.w;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      const shadows = renderer.shadowMap.autoUpdate, were = hidden.map((o) => o.visible);
      renderer.shadowMap.autoUpdate = false;
      for (const o of hidden) o.visible = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      hidden.forEach((o, i) => { o.visible = were[i]; });
      renderer.shadowMap.autoUpdate = shadows;
    },
    dispose() { target.dispose(); },
  };
}
