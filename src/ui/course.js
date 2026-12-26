// Drawings and figures of a course, all read from the same track data that is driven on.
import { getTrack } from '../tracks/index.js';
import { s } from './dom.js';

const FEATURES = { tunnel: 'Tunnel', gallery: 'Gallery', village: 'Village', bridge: 'Bridge', trestle: 'Trestle', tube: 'Lava tube', causeway: 'Causeway', ramp: 'Jump', crest: 'Crest', steps: 'Steps', quay: 'Quay', arch: 'Arch', wash: 'Sand wash' };
const cache = new Map();

export function course(id) {
  let c = cache.get(id);
  if (c) return c;
  const track = getTrack(id), { P, startS, finishS } = track;
  const length = finishS - startS;
  const drop = P[startS * 3 + 1] - P[Math.round(finishS) * 3 + 1];
  const points = [];
  for (let m = 0; ; m = Math.min(length, m + 8)) {
    const i = Math.round(startS + m), k = i * 3;
    points.push({ m, x: P[k], y: P[k + 1], z: P[k + 2], gap: track.gap[i] === 1 });
    if (m === length) break;
  }
  const marks = [];
  for (const q of track.sections) {
    const label = FEATURES[q.tag];
    const at = q.s0 + q.len / 2 - startS;
    if (label && at > length * 0.04 && at < length * 0.96 && !marks.some((k) => at - k.m < length * 0.085)) marks.push({ m: at, label });
  }
  let minY = Infinity, maxY = -Infinity;
  for (const p of points) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  c = { id, def: track.def, length, drop, grade: (drop / length) * 100, difficulty: track.def.difficulty ?? 1, points, marks, minY, maxY };
  cache.set(id, c);
  return c;
}

export const km = (m) => `${(m / 1000).toFixed(2)} km`;
export const DIFFICULTY = ['', 'Open', 'Technical', 'Expert'];

// Height of the road at progress 0..1, as 0 (bottom) .. 1 (top)
export function heightAt(c, progress) {
  const at = Math.max(0, Math.min(1, progress)) * (c.points.length - 1), i = Math.min(c.points.length - 2, Math.floor(at)), t = at - i;
  return (c.points[i].y * (1 - t) + c.points[i + 1].y * t - c.minY) / (c.maxY - c.minY || 1);
}

// Plan seen from above: the start heading points up the page (track +Z up, right is -X).
export function planSvg(c) {
  const xs = c.points.map((p) => -p.x), ys = c.points.map((p) => -p.z);
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX, hh = Math.max(...ys) - minY;
  const turn = hh > w * 1.25; // lay long courses on their side so they use the box
  const X = (i) => (turn ? -(ys[i]) : xs[i]), Y = (i) => (turn ? xs[i] : ys[i]);
  const all = c.points.map((_, i) => [X(i), Y(i)]);
  const left = Math.min(...all.map((p) => p[0])), top = Math.min(...all.map((p) => p[1]));
  const width = Math.max(...all.map((p) => p[0])) - left, height = Math.max(...all.map((p) => p[1])) - top;
  const pad = Math.max(width, height) * 0.05;
  let d = '', pen = 'M';
  all.forEach(([x, y], i) => {
    if (c.points[i].gap) { pen = 'M'; return; }
    d += `${pen}${(x - left).toFixed(0)} ${(y - top).toFixed(0)}`; pen = 'L';
  });
  const at = (i) => ({ cx: all[i][0] - left, cy: all[i][1] - top });
  const r = Math.max(width, height) * 0.018;
  return s('svg', { class: 'plan', viewBox: `${-pad} ${-pad} ${width + pad * 2} ${height + pad * 2}`, role: 'img', 'aria-label': `Plan of ${c.def.name}` },
    s('path', { class: 'plan-road', d }),
    s('circle', { class: 'plan-start', r, ...at(0) }),
    s('rect', { class: 'plan-finish', x: at(all.length - 1).cx - r, y: at(all.length - 1).cy - r, width: r * 2, height: r * 2 }));
}

const profilePath = (c, W, H, top) => c.points.map((p, i) => `${i ? 'L' : 'M'}${((p.m / c.length) * W).toFixed(1)} ${(top + (1 - (p.y - c.minY) / (c.maxY - c.minY || 1)) * (H - top)).toFixed(1)}`).join('');

// Elevation: the hill is the engine, so this is the picture that matters. Stretched to fit, so no text inside.
export function profileSvg(c) {
  const W = 1000, H = 200, line = profilePath(c, W, H - 24, 8);
  return s('svg', { class: 'profile', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Elevation: ${Math.round(c.drop)} metres of drop over ${km(c.length)}` },
    s('path', { class: 'profile-fill', d: `${line}L${W} ${H}L0 ${H}Z` }),
    c.marks.map((m) => s('line', { class: 'profile-mark', x1: (m.m / c.length) * W, x2: (m.m / c.length) * W, y1: 0, y2: H })),
    s('path', { class: 'profile-line', d: line }));
}
