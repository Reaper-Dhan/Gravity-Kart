// Where the sun of a map stands. Plain numbers: workers use it too.
export function sunDirection(mood) {
  const a = (mood.sun.azimuth * Math.PI) / 180, e = (mood.sun.elevation * Math.PI) / 180;
  return { x: Math.sin(a) * Math.cos(e), y: Math.sin(e), z: Math.cos(a) * Math.cos(e) };
}
