// Quality tiers. Numbers are budgets for an Intel Iris Xe ("medium" at 1600x900) and upwards.
// view: metres to which scenery is drawn. Land and sky go on behind it.
export const QUALITY = {
  low: { view: 180, post: false, scale: 0.85, minScale: 0.6, dpr: 1, msaa: 0, ao: false, blur: false, bloom: false, ssr: false,
    shadowSize: 1024, shadowFar: 55, chunkQuads: 32, grass: 0, lights: 4, rain: 2500, anisotropy: 2 },
  medium: { view: 280, post: true, scale: 1, minScale: 0.7, dpr: 1, msaa: 0, ao: false, blur: true, bloom: true, ssr: true,
    shadowSize: 1024, shadowFar: 60, chunkQuads: 32, grass: 0.55, lights: 6, rain: 5000, anisotropy: 4 },
  high: { view: 600, post: true, scale: 1, minScale: 0.75, dpr: 1.5, msaa: 4, ao: true, blur: true, bloom: true, ssr: true,
    shadowSize: 2048, shadowFar: 150, chunkQuads: 32, grass: 1, lights: 10, rain: 9000, anisotropy: 8 },
  ultra: { view: 1000, post: true, scale: 1, minScale: 0.85, dpr: 2, msaa: 4, ao: true, blur: true, bloom: true, ssr: true,
    shadowSize: 3072, shadowFar: 240, chunkQuads: 64, grass: 1.5, lights: 14, rain: 14000, anisotropy: 16 },
};

// Lowers the render scale when frames run long and raises it again when there is room.
export function createScaler() {
  let avg = 1 / 60, last = 0, hold = 2, scale = 1;
  return {
    get scale() { return scale; },
    get frame() { return avg; },
    reset(q) { scale = q.scale; hold = 2; last = 0; },
    // gpuMs: measured GPU time, or 0 when it cannot be measured
    tick(q, gpuMs) {
      const now = performance.now(), dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      if (dt > 0.25) return false; // tab was hidden or loading: says nothing about the GPU
      avg += (dt - avg) * 0.05;
      hold -= dt;
      if (hold > 0) return false;
      let next = scale;
      if (avg > 1 / 55 && (!gpuMs || gpuMs > 11)) next = Math.max(q.minScale, scale - 0.1);
      else if (avg < 1 / 58.5) next = Math.min(q.scale, scale + 0.05);
      if (next === scale) return false;
      hold = next < scale ? 1.5 : 6; // slow to raise, so it does not oscillate
      scale = next;
      return true;
    },
  };
}
