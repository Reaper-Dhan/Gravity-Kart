// Quality tiers. Numbers are budgets for an Intel Iris Xe ("medium" at 1600x900) and upwards.
// view: metres to which scenery is drawn. Land and sky go on behind it.
// lite is not on the menu: automatic quality falls back to it when something else on the machine takes the processor.
export const QUALITY = {
  lite: { view: 130, post: false, scale: 0.85, minScale: 0.55, dpr: 1, msaa: 0, ao: false, blur: false, bloom: false, ssr: false,
    shadowSize: 1024, shadowFar: 40, stillSize: 2048, stillReach: 60, chunkQuads: 32, grass: 0, lights: 3, rain: 1200, anisotropy: 2 },
  low: { view: 180, post: false, scale: 0.85, minScale: 0.6, dpr: 1, msaa: 0, ao: false, blur: false, bloom: false, ssr: false,
    shadowSize: 1024, shadowFar: 55, stillSize: 2048, stillReach: 60, chunkQuads: 32, grass: 0, lights: 3, rain: 2500, anisotropy: 2 },
  medium: { view: 280, post: true, scale: 1, startScale: 0.75, minScale: 0.6, dpr: 1, msaa: 0, ao: false, blur: true, bloom: true, ssr: true,
    shadowSize: 1024, shadowFar: 60, stillSize: 3072, stillReach: 72, chunkQuads: 32, grass: 0.55, lights: 3, rain: 5000, anisotropy: 4 },
  high: { view: 600, post: true, scale: 1, minScale: 0.75, dpr: 1.5, msaa: 4, ao: true, blur: true, bloom: true, ssr: true,
    shadowSize: 2048, shadowFar: 150, stillSize: 4096, stillReach: 130, chunkQuads: 32, grass: 1, lights: 10, rain: 9000, anisotropy: 8 },
  ultra: { view: 1000, post: true, scale: 1, minScale: 0.85, dpr: 2, msaa: 4, ao: true, blur: true, bloom: true, ssr: true,
    shadowSize: 3072, shadowFar: 240, stillSize: 6144, stillReach: 200, chunkQuads: 64, grass: 1.5, lights: 14, rain: 14000, anisotropy: 16 },
};

// Lowers the render scale when frames miss the screen's beat and raises it again when there is room. What counts is how
// many frames come late: on a laptop other programs share the GPU, so a frame that needs 7 of its 16 ms can still miss.
const LATE = 0.02, WINDOW = 1.2; // seconds
export function createScaler() {
  let avg = 1 / 60, last = 0, hold = 2, scale = 1, time = 0, frames = 0, late = 0, calm = 0, patience = 4, raised = Infinity, share = 0, windows = 0;
  const fresh = () => { time = frames = late = 0; };
  return {
    get scale() { return scale; },
    get frame() { return avg; },
    // how many of the last WINDOW's frames came late, and how many windows there have been
    get share() { return share; },
    get windows() { return windows; },
    reset(q) { scale = Math.min(q.scale, q.startScale ?? 1); hold = 2; last = calm = 0; patience = 4; raised = Infinity; share = 0; fresh(); },
    // gpuMs: measured GPU time, or 0 when it cannot be measured.
    tick(q, gpuMs) {
      const now = performance.now(), dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      if (dt > 0.25) return false; // tab was hidden or loading: says nothing about the GPU
      avg += (dt - avg) * 0.05;
      hold -= dt;
      if (hold > 0) return false;
      time += dt; frames++; raised += dt;
      if (dt > LATE) late++;
      if (time < WINDOW) return false;
      share = late / frames;
      windows++;
      fresh();
      let next = scale;
      if (share > 0.03 && (!gpuMs || gpuMs > 4)) { // under 4 ms fewer pixels would not help
        next = Math.max(q.minScale, scale - (share > 0.25 ? 0.1 : 0.05));
        if (raised < 6) patience = Math.min(60, patience * 2); // the last step up was one too many
        calm = 0;
      } else if (share < 0.01 && (calm += WINDOW) > patience) {
        next = Math.min(q.scale, scale + 0.05);
        calm = raised = 0;
      }
      if (Math.abs(next - scale) < 0.001) return false;
      hold = 0.4; // the change itself costs a frame
      scale = next;
      return true;
    },
  };
}
