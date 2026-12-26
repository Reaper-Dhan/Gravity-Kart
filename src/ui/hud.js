// The race display. Built once; each frame writes only the text and transforms that changed.
import { h, s, clock, delta, colour } from './dom.js';
import { course, heightAt, km } from './course.js';
import { settings, bestTime, bestSplits, saveSplits } from './settings.js';
import { bus } from './bus.js';
import { prompt } from './keys.js';

// Start meter: main sends 0..1.2 with 1 = GO. Half-widths match race/order.js pushGrade over its 2.5 s run-up.
const METER_END = 1.2, GOOD = 0.09, PERFECT = 0.03;
const CHECKS = 50; // split points along a course
const BAG_KG = 25, FIELD = 8;
const ORDINAL = ['', 'st', 'nd', 'rd'];

// A text node that is only written when its content changes
const live = (tag, cls, initial = '') => {
  const node = document.createTextNode(initial), el = h(tag, { class: cls }, node);
  let last = initial;
  el.put = (text) => { if (text !== last) { last = text; node.data = text; } };
  return el;
};
const flag = (el, name) => { let last = false; return (on) => { if (on !== last) { last = on; el.classList.toggle(name, on); } }; };
const move = (el) => { let last = ''; return (t) => { if (t !== last) { last = t; el.style.transform = t; } }; };
const show = (el) => { let last = null; el.hidden = true; return (on) => { if (on !== last) { last = on; el.hidden = !on; } }; };

export function createHud({ paints, announce }) {
  const paintColour = (p) => colour(paints.find((q) => q.id === p)?.color ?? p);

  // position and running order
  const place = live('span', 'pos-n', '1'), suffix = live('span', 'pos-s', 'st'), total = live('span', 'pos-t', '/ 8');
  const rows = Array.from({ length: FIELD }, () => {
    const rank = live('span', 'tower-rank'), name = live('span', 'tower-name'), mark = h('i', { class: 'mark' });
    const el = h('li', {}, rank, mark, name);
    return { el, rank, name, mark, show: show(el), move: move(el), me: flag(el, 'me'), id: null, paint: null };
  });
  const tower = h('ol', { class: 'tower', 'aria-label': 'Running order' }, rows.map((r) => r.el));

  // course strip with the whole field on it
  const stripArt = s('svg', { class: 'strip-art', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const dots = Array.from({ length: FIELD }, () => { const el = h('i', { class: 'dot' }); return { el, show: show(el), move: move(el), me: flag(el, 'me'), paint: null, num: null }; });
  const field = h('div', { class: 'strip-field' }, stripArt, dots.map((d) => d.el));
  const togo = live('span', 'strip-togo'), courseName = live('span', 'strip-name');
  const strip = h('div', { class: 'plate strip' }, h('div', { class: 'strip-head' }, courseName, togo), field);

  // clock
  const time = live('div', 'timer', '0:00.00'), split = live('span', 'split'), best = live('span', 'best');
  const splitShow = show(split), ahead = flag(split, 'ahead');
  const timing = h('div', { class: 'plate timing' }, time, h('div', { class: 'timing-sub' }, split, best));

  // speed, tuck and draft
  const speed = live('span', 'speed-n', '0'), unit = live('span', 'speed-u', 'km/h');
  const meter = (label, cls) => {
    const fill = h('i'), el = h('div', { class: `meter ${cls}` }, h('span', {}, label), h('b', {}, fill));
    const set = move(fill);
    return { el, set: (v) => set(`scaleX(${Math.round(v * 50) / 50})`), on: flag(el, 'on') };
  };
  const tuck = meter('Tuck', 'tuck'), draft = meter('Draft', 'draft');
  const speedo = h('div', { class: 'speedo' }, h('div', { class: 'plate meters' }, tuck.el, draft.el), h('div', { class: 'plate speed' }, speed, unit));

  // the hill and the weight: what this game is about
  const wedge = h('i', { class: 'wedge-line' }), tilt = move(wedge);
  const grade = live('span', 'grade-n', '0%'), gradeWord = live('span', 'grade-w', 'flat');
  const cells = Array.from({ length: 5 }, () => h('i')), cellFlags = cells.map((c) => flag(c, 'on'));
  const weight = live('span', 'load-kg', 'No sandbags'), effect = live('span', 'load-fx', 'Drive over bags to load up');
  const throwKey = live('kbd', 'load-key'), throwShow = show(throwKey);
  const gravity = h('div', { class: 'plate gravity' },
    h('div', { class: 'grade' }, h('div', { class: 'wedge' }, wedge), h('div', {}, grade, gradeWord)),
    h('div', { class: 'load' }, h('div', { class: 'load-head' }, h('div', { class: 'cells', 'aria-hidden': 'true' }, cells), weight, throwKey), effect));

  // centre messages
  const wrong = h('div', { class: 'notice wrong' }, 'Wrong way'), wrongShow = show(wrong);
  const offText = live('span', ''), off = h('div', { class: 'notice off' }, offText), offShow = show(off);
  const finishPlace = live('span', 'finish-place'), finishTime = live('span', 'finish-time'), finishBest = live('span', 'finish-best', 'New personal best'), bestShow = show(finishBest);
  const banner = h('div', { class: 'finish' }, h('div', { class: 'chequer' }), h('div', { class: 'finish-body' }, h('strong', {}, 'Finish'), finishPlace, finishTime, finishBest)), finishShow = show(banner);

  // start lights and push meter
  const lamps = [h('i'), h('i'), h('i')], lampWord = live('strong', 'lamp-word');
  const lights = h('div', { class: 'lights', 'aria-hidden': 'true' }, h('div', { class: 'lamps' }, lamps), lampWord), lightsShow = show(lights);
  const needle = h('i', { class: 'needle' }), needleMove = move(needle), pushHint = live('span', 'push-hint');
  const zone = (cls, half) => h('b', { class: cls, style: { left: `${((1 - half) / METER_END) * 100}%`, width: `${((half * 2) / METER_END) * 100}%` } });
  const track = h('div', { class: 'push-track' }, zone('good', GOOD), zone('sweet', PERFECT), h('div', { class: 'needle-run' }, needle));
  const push = h('div', { class: 'plate push' }, track, pushHint), pushShow = show(push);

  const el = h('div', { class: 'gk-hud', hidden: true },
    h('div', { class: 'hud-pos' }, h('div', { class: 'plate pos' }, place, suffix, total), tower),
    strip, timing, speedo, gravity,
    h('div', { class: 'hud-mid' }, lights, push, wrong, off, banner));

  const intro = flag(el, 'intro');
  let c = null, fieldW = 0, fieldH = 0, wasPlace = 0, wasWrong = false, lightTimer = 0, gradeSeen = null;
  let check = 0, run = [];
  const resize = new ResizeObserver(([entry]) => { fieldW = entry.contentRect.width; fieldH = entry.contentRect.height; });
  resize.observe(field);

  function setCourse(id) {
    if (!id || c?.id === id) return;
    c = course(id);
    const line = c.points.map((p, i) => `${i ? 'L' : 'M'}${((p.m / c.length) * 1000).toFixed(1)} ${(100 - heightAt(c, p.m / c.length) * 100).toFixed(1)}`).join('');
    stripArt.replaceChildren(s('path', { class: 'strip-fill', d: `${line}L1000 112L0 112Z` }), s('path', { class: 'strip-line', d: line }));
    courseName.put(c.def.name);
  }

  function countdown(n) {
    clearTimeout(lightTimer);
    const on = n !== null && n !== undefined;
    lightsShow(on);
    if (!on) return;
    const lit = n > 0 ? 4 - Math.min(3, n) : 3;
    lamps.forEach((l, i) => { l.className = i < lit ? (n > 0 ? 'red' : 'green') : ''; });
    lampWord.put(n > 0 ? String(n) : 'Go');
    announce(n > 0 ? String(n) : 'Go');
    if (n <= 0) lightTimer = setTimeout(() => { lightsShow(false); pushShow(false); }, 1300);
  }

  function startMeter(value, result) {
    const on = value !== null && value !== undefined;
    pushShow(on);
    if (!on) return;
    needleMove(`translateX(${((Math.max(0, Math.min(METER_END, value)) / METER_END) * 100).toFixed(1)}%)`);
    const graded = result !== null && result !== undefined;
    const word = !graded ? null : result > 0.85 ? 'Perfect push' : result > 0.5 ? 'Good push' : result > 0 ? 'Weak push' : 'Jumped the gun';
    pushHint.put(word ?? (bus.kind === 'touch' ? 'Tap Tuck as the lights go green' : `Press ${prompt('push', bus.kind, settings.keys)} as the lights go green`));
    if (graded && word !== gradeSeen) announce(word);
    gradeSeen = word;
  }

  function finish({ ms, place: p, best: previous }) {
    finishShow(true);
    finishPlace.put(`${p}${ORDINAL[p] ?? 'th'} place`); finishTime.put(clock(ms));
    const improved = previous === null || ms < previous;
    bestShow(improved);
    if (improved && c) { run[CHECKS] = ms; saveSplits(c.id, run); }
    announce(`Finished ${p}${ORDINAL[p] ?? 'th'} in ${clock(ms)}${improved ? ', a new personal best' : ''}`);
  }

  function update(d) {
    intro(d.visible === false);
    const metric = settings.units !== 'mph';
    speed.put(String(Math.round(Math.abs(d.speed ?? 0) * (metric ? 3.6 : 2.23694))));
    unit.put(metric ? 'km/h' : 'mph');

    const p = d.place ?? 1;
    place.put(String(p)); suffix.put(ORDINAL[p] ?? 'th'); total.put(`/ ${d.total ?? 1}`);
    if (p !== wasPlace) { if (wasPlace) announce(`Position ${p}`); wasPlace = p; }

    time.put(clock(d.time ?? 0));
    const record = c ? bestTime(c.id) : null;
    best.put(record === null ? 'No best yet' : `Best ${clock(record)}`);
    const reached = Math.floor((d.progress ?? 0) * CHECKS);
    if (c && d.time > 0 && reached > check && reached < CHECKS) {
      for (let k = check + 1; k <= reached; k++) run[k] = Math.round(d.time);
      check = reached;
      const ref = bestSplits(c.id)?.[reached];
      splitShow(!!ref);
      if (ref) { split.put(delta((d.time - ref) / 1000)); ahead(d.time < ref); }
    }

    const racers = d.racers ?? [];
    for (let i = 0; i < FIELD; i++) {
      const r = racers[i], row = rows[i], dot = dots[i];
      row.show(!!r); dot.show(!!r && !!c);
      if (!r) continue;
      if (row.paint !== r.paint) { row.paint = dot.paint = r.paint; const col = paintColour(r.paint); row.mark.style.background = col; dot.el.style.background = col; }
      row.name.put(r.name ?? ''); row.rank.put(String(r.place ?? i + 1)); row.me(!!r.me); dot.me(!!r.me);
      row.move(`translateY(${((r.place ?? i + 1) - 1) * 100}%)`);
      if (!c) continue;
      if (settings.cbMarkers) { const n = String(r.place ?? i + 1); if (dot.num !== n) { dot.num = n; dot.el.dataset.n = n; } }
      else if (dot.num !== null) { dot.num = null; delete dot.el.dataset.n; }
      dot.move(`translate(${Math.round(Math.max(0, Math.min(1, r.progress ?? 0)) * fieldW)}px,${Math.round((1 - heightAt(c, r.progress ?? 0)) * fieldH)}px)`);
    }
    if (c) {
      const left = Math.max(0, (1 - (d.progress ?? 0)) * c.length);
      togo.put(left >= 1000 ? `${km(left)} to go` : `${Math.round(left / 10) * 10} m to go`);
    }

    tuck.set(d.tuck ?? 0); tuck.on((d.tuck ?? 0) > 0.6);
    draft.set(d.draft ?? 0); draft.on((d.draft ?? 0) > 0.15);

    const slope = Math.round(d.slope ?? 0); // percent, + is downhill
    grade.put(`${Math.abs(slope)}%`);
    gradeWord.put(slope > 1 ? 'downhill' : slope < -1 ? 'uphill' : 'flat');
    tilt(`rotate(${Math.max(-35, Math.min(35, slope * 1.8))}deg)`);

    const bags = Math.max(0, Math.min(5, d.bags ?? 0));
    for (let i = 0; i < 5; i++) cellFlags[i](i < bags);
    weight.put(bags ? `+${bags * BAG_KG} kg` : 'No sandbags');
    effect.put(bags === 0 ? 'Drive over bags to load up' : bags < 4 ? 'Faster downhill, wider in corners' : 'Very heavy: brake early');
    throwShow(bags > 0 && bus.kind !== 'touch');
    throwKey.put(prompt('drop', bus.kind, settings.keys));

    const isWrong = !!d.wrongWay;
    wrongShow(isWrong);
    if (isWrong && !wasWrong) announce('Wrong way');
    wasWrong = isWrong;
    offShow(!!d.stuck);
    if (d.stuck) offText.put(`Stuck? ${bus.kind === 'touch' ? 'Tap Reset' : `Press ${prompt('reset', bus.kind, settings.keys)}`} to get back on the road`);
  }

  function reset() {
    countdown(null); pushShow(false); wrongShow(false); offShow(false); finishShow(false); splitShow(false);
    wasPlace = 0; wasWrong = false; gradeSeen = null; check = 0; run = [];
    for (const r of rows) r.show(false);
    for (const d of dots) d.show(false);
  }

  return { el, update, countdown, startMeter, finish, setCourse, reset, dispose() { clearTimeout(lightTimer); resize.disconnect(); el.remove(); } };
}
