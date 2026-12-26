// GPU time per frame where the browser allows measuring it.
export function createGpuTimer(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const waiting = [];
  let active = null, ms = 0;
  return {
    get ms() { return ms; },
    begin() {
      if (!ext || waiting.length > 3) return;
      active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    end() {
      if (active) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(active); active = null; }
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = waiting.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - ms) * 0.1;
        gl.deleteQuery(q);
      }
    },
    dispose() { for (const q of waiting) gl.deleteQuery(q); waiting.length = 0; },
  };
}
