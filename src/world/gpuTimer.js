// GPU time per frame where the browser allows measuring it. Only now and then: asking whether a result can be trusted
// makes the page wait for the graphics process, and in every frame that would keep the two from working side by side.
const EVERY = 20;

export function createGpuTimer(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const waiting = [];
  let active = null, ms = 0, frame = 0;
  return {
    get ms() { return ms; },
    begin() {
      if (!ext || frame++ % EVERY || waiting.length) return;
      active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    end() {
      if (active) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(active); active = null; }
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = waiting.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - ms) * (ms ? 0.4 : 1);
        gl.deleteQuery(q);
      }
    },
    dispose() { for (const q of waiting) gl.deleteQuery(q); waiting.length = 0; },
  };
}
