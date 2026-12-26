// Server time on the client: several pings, trust the quick ones, and move towards the answer slowly
// so that nothing driven by the clock jumps.
const KEPT = 16;
const SLEW = 0.05; // of real time
const SNAP_MS = 400;

export function createClock(local) {
  const samples = [];
  let shown = 0, target = 0, last = local(), synced = false;

  return {
    /** sent/received are local times, server is the server's time in between. */
    sample(sent, server, received) {
      const rtt = Math.max(0, received - sent);
      samples.push({ rtt, offset: server - (sent + received) / 2 });
      if (samples.length > KEPT) samples.shift();
      // a slow round trip was probably slow in one direction only, which skews the offset
      const best = [...samples].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(1, Math.ceil(samples.length / 3)));
      const offsets = best.map((s) => s.offset).sort((a, b) => a - b);
      target = offsets[offsets.length >> 1];
      if (!synced || Math.abs(target - shown) > SNAP_MS) shown = target;
      synced = true;
    },
    now() {
      const t = local();
      const room = (t - last) * SLEW;
      last = t;
      shown += Math.max(-room, Math.min(room, target - shown));
      return t + shown;
    },
    get rtt() { return samples.length ? samples[samples.length - 1].rtt : 0; },
    get synced() { return synced; },
  };
}
