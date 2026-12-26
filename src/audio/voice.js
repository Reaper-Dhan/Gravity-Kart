// The sound of one kart: looping layers that follow what its wheels are doing.
import { SURFACES } from '../core/track.js';
import { clamp, smooth } from '../core/math.js';

const GROUP = { asphalt: 'roll_asphalt', wet: 'roll_asphalt', basalt: 'roll_asphalt', cobble: 'roll_cobble', wetcobble: 'roll_cobble', dirt: 'roll_dirt', gravel: 'roll_dirt', sand: 'roll_dirt', ash: 'roll_dirt', snow: 'roll_dirt', ice: 'roll_asphalt', wood: 'roll_wood', deck: 'roll_wood', metal: 'roll_metal' };
const ROLLS = ['roll_asphalt', 'roll_cobble', 'roll_dirt', 'roll_wood', 'roll_metal'];
const SOUND = 340;
const FAINT = 0.015; // quieter than this under everything else, nobody hears it

// only touch a parameter when it has really moved, so a steady kart schedules nothing
export function ease(layer, key, param, value, time, tau = 0.05) {
  if (Math.abs((layer[key] ?? -1) - value) < 0.004) return;
  layer[key] = value;
  param.setTargetAtTime(value, time, tau);
}

export function createVoice(ctx, bank, out) {
  const input = ctx.createGain(), air = ctx.createBiquadFilter(), pan = ctx.createStereoPanner(), level = ctx.createGain();
  air.type = 'lowpass';
  air.frequency.value = 18000;
  level.gain.value = 0;
  input.connect(air).connect(pan).connect(level).connect(out);
  const layers = new Map();
  const nodes = {};
  let loud = 1, wasPush = 0, wasBrake = 0, brakeWait = 0, dist = -1, closing = 0, doppler = 1, rush = 0;
  const amounts = { roll_asphalt: 0, roll_cobble: 0, roll_dirt: 0, roll_wood: 0, roll_metal: 0 };

  function layer(name, gain, rate, dt) {
    let l = layers.get(name);
    if (!l) {
      if (gain * loud < FAINT) return;
      const g = ctx.createGain();
      g.gain.value = 0;
      const src = bank.loop(name, g, ctx.currentTime, Math.random() * 3);
      if (!src) return;
      let filter = null;
      if (name === 'wind') { filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; g.connect(filter).connect(input); } else g.connect(input);
      layers.set(name, (l = { src, g, filter, quiet: 0 }));
    }
    ease(l, 'gain', l.g.gain, gain, ctx.currentTime, 0.06);
    ease(l, 'rate', l.src.playbackRate, rate * doppler, ctx.currentTime, 0.08);
    l.quiet = gain * loud < FAINT * 0.7 ? l.quiet + dt : 0;
    if (l.quiet > 2) { l.src.stop(); l.src.disconnect(); l.g.disconnect(); l.filter?.disconnect(); layers.delete(name); }
    return l;
  }

  return {
    // mine: the kart the camera follows (it changes in the demo race behind the menus)
    // returns how fast it went by, in m/s, in the moment another kart passes close to the ear, else 0
    update(s, dt, ear, mine, heard = true) {
      const now = ctx.currentTime;
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      const rx = s.x - ear.x, ry = s.y - ear.y, rz = s.z - ear.z, d = Math.hypot(rx, ry, rz);

      let gain = 1, side = 0, passed = 0;
      if (mine) gain = d > 9 ? Math.pow(9 / d, 0.8) : 1;
      else {
        gain = !heard || d > 45 ? 0 : Math.min(1, 4.5 / Math.max(d, 1)) * smooth(45, 25, d);
        side = d > 0.5 ? clamp((rx * ear.rx + ry * ear.ry + rz * ear.rz) / d, -1, 1) * 0.8 : 0;
        if (dist >= 0 && dt > 0) closing += (clamp((dist - d) / dt, -35, 35) - closing) * Math.min(1, dt * 8);
        doppler = SOUND / (SOUND - closing);
        rush = Math.max(rush - dt * 6, closing);
        if (closing < 0 && rush > 1.5) { if (d < 7) passed = rush; rush = 0; }
        dist = d;
        ease(nodes, 'cut', air.frequency, clamp(18000 / (1 + d / 14), 900, 18000), now, 0.1);
      }
      ease(nodes, 'level', level.gain, gain, now, 0.07);
      ease(nodes, 'pan', pan.pan, side, now, 0.07);
      loud = gain;
      if (gain <= 0 && !layers.size) return 0;

      let contact = 0, slip = 0, load = 0, rough = 0, wet = 0;
      for (const k of ROLLS) amounts[k] = 0;
      for (const w of s.wheels) {
        if (!w.contact) continue;
        const surface = SURFACES[w.surface] ?? SURFACES.asphalt;
        contact += 0.25;
        slip = Math.max(slip, Math.abs(w.slip));
        load += w.load;
        rough += surface.rough / 4;
        if (surface.dust === 'spray') wet += 0.25;
        amounts[GROUP[w.surface] ?? 'roll_asphalt'] += 0.25;
      }
      load = clamp(load / (160 * 9.81), 0.5, 1.5); // wheel loads are newtons

      const roll = smooth(0.2, 7, speed) * (0.3 + 0.7 * clamp(speed / 28, 0, 1.2)) * (0.6 + 0.4 * load);
      for (const k of ROLLS) if (amounts[k] > 0 || layers.has(k)) layer(k, amounts[k] * roll, 0.72 + speed * 0.018, dt);
      layer('wet', wet * smooth(1, 20, speed) * 0.7, 0.85 + speed * 0.012, dt);
      layer('rattle', contact * smooth(3, 22, speed) * clamp(rough * 45, 0, 1) * 0.55, 0.85 + speed * 0.01, dt);
      layer('freewheel', s.brake > 0.2 ? 0 : smooth(0.4, 4, speed) * smooth(30, 8, speed) * 0.16 * (mine ? 1 : 0.5), clamp(0.45 + speed / 13, 0.5, 2.1), dt);
      layer('skid', contact * smooth(1.2, 6, slip) * (wet ? 0.35 : 0.75) * smooth(1, 5, speed), 0.85 + Math.min(slip, 8) * 0.03, dt);
      layer('scrape', clamp(s.scrape * 1.4, 0, 1) * smooth(0.5, 5, speed), 0.8 + speed * 0.012, dt);

      if (!mine && layers.has('wind')) layer('wind', 0, 1, dt);
      if (mine) {
        // a tucked driver cuts the buffeting and leaves a thinner, higher rush
        const wind = smooth(3, 34, speed);
        const l = layer('wind', Math.pow(wind, 1.4) * (1.15 - 0.4 * s.tuck), 0.85 + wind * 0.3 + s.tuck * 0.12, dt);
        if (l) ease(l, 'cutoff', l.filter.frequency, 500 + speed * speed * 9 + s.tuck * 1800, now, 0.1);
      }

      if (s.push > 0.8 && wasPush <= 0.8) bank.shot(`push${1 + (Math.random() * 3 | 0)}`, input, 0.7, 0.9 + Math.random() * 0.2);
      wasPush = s.push;
      brakeWait -= dt;
      if (s.brake > 0.6 && wasBrake <= 0.6 && speed > 9 && brakeWait <= 0) { bank.shot('brake', input, 0.4, 0.9 + Math.random() * 0.25); brakeWait = 2.5; }
      wasBrake = s.brake;
      return passed;
    },
    // where one-shot sounds of this kart go
    input,
    dispose() {
      for (const l of layers.values()) { l.src.stop(); l.src.disconnect(); }
      layers.clear();
      level.disconnect();
    },
  };
}
