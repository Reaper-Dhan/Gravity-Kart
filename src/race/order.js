// Who is ahead: finishers by time, then everybody else by how far down the hill they are.
export function rank(racers) {
  return racers.sort((a, b) => {
    if (a.ms !== null || b.ms !== null) return (a.ms ?? Infinity) - (b.ms ?? Infinity);
    return b.state.s - a.state.s;
  });
}

// Start push: pressing exactly at GO is worth 1; a jump start is worth nothing.
export const PUSH_WINDOW = 0.45;
export function pushGrade(pressedAt) { // seconds relative to GO
  if (pressedAt < -PUSH_WINDOW) return 0;
  return Math.max(0, 1 - Math.abs(pressedAt) / PUSH_WINDOW);
}
