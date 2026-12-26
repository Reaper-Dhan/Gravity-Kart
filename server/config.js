// Limits and timing shared by the Node server and the Cloudflare Worker.
export const LIMITS = {
  maxConnections: 120,
  maxPerIp: 16,
  maxRooms: 40,
  maxRoomsPerIp: 6,
  maxListed: 30,
  burst: 90, // messages per socket: states 15/s, plus what a stalled link releases at once
  perSecond: 40,
  chatBurst: 5,
  chatPerSecond: 0.5,
  guesses: 20, // joins by code, and wrong tokens, per address, refilling over a minute
  strikes: 30, // malformed or impossible messages before the socket is closed; they are forgiven slowly
};

export const TIMING = {
  tickMs: 1000 / 15,
  loadCapMs: 60000,
  countdownMs: 10000, // the fly-by, then the lights
  finishGraceMs: 30000, // the race ends this long after the first person crosses the line
  maxRaceMs: 8 * 60000,
  resultsMs: 45000,
  rejoinMs: 60000,
  hostMs: 10000, // before an absent host's job passes on
  runnerMs: 2000, // bots silent for this long are given to somebody else
  idleMs: 15 * 60000,
  silentMs: 75000, // hidden tabs are only allowed to wake once a minute
  bagBackMs: 8000,
  thrownMs: 45000, // the game keeps a thrown bag on the road this long
};

export const PHYSICS = {
  maxSpeed: 55, // m/s: well above what gravity reaches on any of the tracks
  credit: 60, // m of progress that may be saved up through a stall
  checkpointM: 100,
  offRoad: 30, // m past the road's edge: open edges let a kart wander
  offHeight: 60, // m above or below: jumps and the drop under them
};
