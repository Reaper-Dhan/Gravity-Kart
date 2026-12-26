// Procedural houses: walls with real window recesses, shutters, balconies, roofs. Also tower, fountain, false fronts.
import * as THREE from 'three';
import { V } from './kit.js';

const DETAIL = { cull: 230 };
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// Window panes painted once: 4 columns = lit warm, lit curtain, dark, shop front.
function windowTexture(kit, lit) {
  return kit.canvasTexture(1024, 256, (g) => {
    for (let k = 0; k < 4; k++) {
      const x = k * 256;
      if (lit && k !== 2) {
        const grad = g.createRadialGradient(x + 128, 90, 10, x + 128, 128, 200);
        grad.addColorStop(0, k === 3 ? '#fff1c8' : '#ffd58a'); grad.addColorStop(1, k === 1 ? '#5a2c14' : '#96551f');
        g.fillStyle = grad;
      } else if (lit) g.fillStyle = '#05080d';
      else {
        const grad = g.createLinearGradient(x, 0, x + 256, 256);
        grad.addColorStop(0, '#1b2733'); grad.addColorStop(0.55, '#0b1016'); grad.addColorStop(0.56, '#263544'); grad.addColorStop(1, '#10151b');
        g.fillStyle = grad;
      }
      g.fillRect(x, 0, 256, 256);
      if (k === 1) { g.fillStyle = lit ? 'rgba(150,70,35,.85)' : 'rgba(205,198,184,.8)'; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 110, 90, x + 40, 256); g.lineTo(x, 256); g.fill(); g.beginPath(); g.moveTo(x + 256, 0); g.quadraticCurveTo(x + 146, 90, x + 216, 256); g.lineTo(x + 256, 256); g.fill(); }
      if (k === 3) { g.fillStyle = 'rgba(30,16,8,.75)'; for (let i = 0; i < 9; i++) g.fillRect(x + 20 + i * 26, 170 - (i * 53) % 60, 16, 90); g.fillRect(x, 120, 256, 6); }
      g.fillStyle = lit ? '#1c140e' : '#d8d2c4';
      for (const [rx, ry, rw, rh] of [[0, 0, 256, 14], [0, 242, 256, 14], [0, 0, 14, 256], [242, 0, 14, 256], [122, 0, 12, 256], [0, 84, 256, 8]]) if (k < 3 || ry === 0 || ry === 242 || rw < 20) g.fillRect(x + rx, ry, rw, rh);
    }
  });
}

export function createArchitecture(kit, { night = false } = {}) {
  const map = windowTexture(kit, night);
  const glass = kit.plain(night ? 'glass-night' : 'glass-day', night
    ? { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 1.9, roughness: 0.15, metalness: 0.2 }
    : { map, roughness: 0.08, metalness: 0.55 });
  const paint = kit.plain('paint', { roughness: 0.62 });
  const iron = kit.plain('iron', { color: 0x1c1d20, metalness: 0.75, roughness: 0.45 });
  const r = kit.rand;
  const pick = (list) => list[Math.floor(r() * list.length)];

  // One storey of wall with `cols` openings, at local plane z = 0 facing +Z.
  function storey(m, mat, color, x0, width, y0, h, holes) {
    const q = (xa, ya, xb, yb) => {
      if (xb - xa < 0.01 || yb - ya < 0.01) return;
      kit.build.quad(mat, V(xa, ya, 0).applyMatrix4(m), V(xb, ya, 0).applyMatrix4(m), V(xb, yb, 0).applyMatrix4(m), V(xa, yb, 0).applyMatrix4(m), color, { u: xa, v: ya });
    };
    let x = x0;
    for (const o of holes) {
      q(x, y0, o.x, y0 + h);
      q(o.x, y0, o.x + o.w, o.y);
      q(o.x, o.y + o.h, o.x + o.w, y0 + h);
      x = o.x + o.w;
    }
    q(x, y0, x0 + width, y0 + h);
  }

  function opening(m, mat, color, o, kind, depth, frame) {
    const p = (x, y, z) => V(x, y, z).applyMatrix4(m);
    const a = p(o.x, o.y, 0), b = p(o.x + o.w, o.y, 0), c = p(o.x + o.w, o.y + o.h, 0), d = p(o.x, o.y + o.h, 0);
    const A = p(o.x, o.y, -depth), B = p(o.x + o.w, o.y, -depth), C = p(o.x + o.w, o.y + o.h, -depth), D = p(o.x, o.y + o.h, -depth);
    const inner = shade(color, 0.72);
    kit.build.quad(mat, a, b, B, A, inner, DETAIL); kit.build.quad(mat, D, C, c, d, shade(color, 0.5), DETAIL);
    kit.build.quad(mat, a, A, D, d, inner, DETAIL); kit.build.quad(mat, B, b, c, C, inner, DETAIL);
    if (kind === 'door') {
      kit.build.quad(paint, A, B, C, D, frame);
      for (const [px, py, pw, ph] of [[0.14, 0.1, 0.3, 0.34], [0.56, 0.1, 0.3, 0.34], [0.14, 0.52, 0.3, 0.38], [0.56, 0.52, 0.3, 0.38]]) {
        kit.build.box(paint, m, o.x + o.w * (px + pw / 2), o.y + o.h * (py + ph / 2), -depth + 0.02, o.w * pw, o.h * ph, 0.05, shade(frame, 0.78), { skip: 'bk', ...DETAIL });
      }
      return;
    }
    const k = kind === 'shop' ? 3 : Math.floor(r() * (night ? 3 : 2.4));
    kit.build.quad(glass, A, B, C, D, undefined, { uv: [k / 4, 0, (k + 1) / 4, 0, (k + 1) / 4, 1, k / 4, 1] });
  }

  /* A house front standing on z = 0 facing +Z, centred on x = 0, its foot at y = 0.
     style: { wall, wallMat, base, baseMat, trim, shutter, roofMat, floors, floorH, balcony, chalet, awning, flowers } */
  function house(m, w, depth, style, { detail = true } = {}) {
    const { floors, floorH = 2.9, wall, wallMat, trim } = style;
    const H = floors * floorH + 0.4, x0 = -w / 2;
    if (depth > 2) {
      const e = m.elements, mid = V(0, 0, -depth / 2).applyMatrix4(m);
      kit.ctx.occlusion?.addHouse(mid.x, mid.z, Math.atan2(e[8], e[10]), w / 2, depth / 2, mid.y - 2, mid.y + H);
    }
    const cols = Math.max(1, Math.floor((w - 0.5) / 2.3)), pitch = w / cols;
    const doorCol = Math.floor(r() * cols);
    for (let f = 0; f < floors; f++) {
      const y0 = f ? 0.4 + f * floorH : -1.2, h = f ? floorH : floorH + 1.6;
      const mat = f === 0 && style.baseMat ? style.baseMat : wallMat, color = f === 0 && style.base ? style.base : wall;
      const holes = [];
      for (let c = 0; c < cols; c++) {
        const cx = x0 + pitch * (c + 0.5);
        if (f === 0 && c === doorCol) holes.push({ x: cx - 0.55, y: 0.1, w: 1.1, h: 2.25, kind: 'door' });
        else if (f === 0 && style.shop && detail) holes.push({ x: cx - pitch * 0.38, y: 0.75, w: pitch * 0.76, h: 1.65, kind: 'shop' });
        else holes.push({ x: cx - 0.5, y: 0.4 + f * floorH + 0.85, w: 1, h: f === floors - 1 ? 1.25 : 1.5, kind: 'window' });
      }
      storey(m, mat, color, x0, w, y0, h, holes);
      for (const o of holes) {
        opening(m, mat, color, o, o.kind, detail ? 0.22 : 0.06, style.shutter ?? trim);
        if (!detail) continue;
        if (o.kind === 'door') { kit.build.box(paint, m, o.x + o.w / 2, o.y + o.h + 0.14, 0.08, o.w + 0.4, 0.14, 0.2, trim, { skip: 'k' }); continue; }
        kit.build.box(paint, m, o.x + o.w / 2, o.y - 0.07, 0.07, o.w + 0.26, 0.12, 0.2, trim, { skip: 'k', ...DETAIL });
        if (o.kind !== 'window') continue;
        kit.build.box(paint, m, o.x + o.w / 2, o.y + o.h + 0.09, 0.04, o.w + 0.24, 0.16, 0.1, trim, { skip: 'kb', ...DETAIL });
        if (style.shutter && r() > 0.12) for (const side of [-1, 1]) {
          const sx = o.x + o.w / 2 + side * (o.w / 2 + 0.27);
          kit.build.box(paint, m, sx, o.y + o.h / 2, 0.045, 0.46, o.h, 0.06, style.shutter, { skip: 'kb', ...DETAIL });
          for (let l = 0.12; l < o.h - 0.05; l += 0.16) kit.build.box(paint, m, sx, o.y + l, 0.085, 0.36, 0.05, 0.03, shade(style.shutter, 0.6), { skip: 'kblr', cull: 90, shadow: false });
        }
        if (style.flowers && r() < style.flowers) flowerBox(m, o.x + o.w / 2, o.y - 0.02, 0.24, o.w + 0.15);
      }
      if (f && detail && style.balcony && r() < style.balcony) balcony(m, 0, 0.4 + f * floorH - 0.08, style.chalet ? w - 0.2 : Math.min(w - 0.6, pitch * 1.3), style);
    }
    // sides and back
    const p = (x, y, z) => V(x, y, z).applyMatrix4(m), back = -depth;
    for (const [ax, az, bx, bz] of [[x0, back, x0, 0], [-x0, 0, -x0, back], [-x0, back, x0, back]]) {
      kit.build.quad(wallMat, p(ax, -1.2, az), p(bx, -1.2, bz), p(bx, H, bz), p(ax, H, az), shade(wall, 0.9));
    }
    if (detail) {
      // windows painted onto the flanks
      for (const side of [-1, 1]) for (let f = 1; f < floors; f++) for (let z = -1.8; z > back + 1; z -= 3) {
        const x = side * (w / 2 + 0.012), y = 0.4 + f * floorH + 0.85, k = Math.floor(r() * 3);
        const q = [p(x, y, z + side * 0.45), p(x, y, z - side * 0.45), p(x, y + 1.3, z - side * 0.45), p(x, y + 1.3, z + side * 0.45)];
        kit.build.quad(glass, ...q, undefined, { uv: [k / 4, 0, (k + 1) / 4, 0, (k + 1) / 4, 1, k / 4, 1], cull: 230 });
      }
      for (let f = 1; f < floors; f += style.chalet ? 9 : 1) kit.build.box(paint, m, 0, 0.4 + f * floorH - 0.06, 0.05, w, 0.12, 0.12, trim, { skip: 'kb', ...DETAIL });
      if (!style.chalet) {
        kit.build.tube(iron, p(x0 + 0.18, -0.4, 0.09), p(x0 + 0.18, H, 0.09), 0.06, 0.06, 6, undefined, DETAIL);
        kit.build.box(paint, m, 0, H - 0.12, 0.14, w + 0.1, 0.24, 0.3, trim, { skip: 'k' });
      }
      if (style.awning) awning(m, x0 + pitch * (doorCol + 0.5), 2.75, Math.min(pitch + 0.6, 3), style.awning);
      if (night && r() < 0.35) wallLamp(m, x0 + pitch * (doorCol + 0.5) + 0.9, 2.7);
    }
    roof(m, w, depth, H, style);
    return H;
  }

  function roof(m, w, depth, H, style) {
    const p = (x, y, z) => V(x, y, z).applyMatrix4(m);
    const mat = style.roofMat, over = style.chalet ? 1.1 : 0.45, col = style.roofColor ?? [1, 1, 1];
    const rise = style.chalet ? w * 0.27 : depth * 0.3;
    if (style.chalet) { // gable towards the road
      for (const side of [-1, 1]) {
        const eave = side * (w / 2 + over), ey = H - over * (rise / (w / 2));
        const q = [p(eave, ey, over + 0.2), p(eave, ey, -depth - over), p(0, H + rise, -depth - over), p(0, H + rise, over + 0.2)];
        if (side < 0) q.reverse();
        kit.build.quad(mat, q[0], q[1], q[2], q[3], col);
        const under = q.map((v) => v.clone().setY(v.y - 0.16));
        kit.build.quad(paint, under[3], under[2], under[1], under[0], shade(style.trim, 0.6));
        kit.build.tube(paint, p(eave, ey - 0.08, over + 0.2), p(0, H + rise - 0.08, over + 0.2), 0.11, 0.11, 4, shade(style.trim, 0.85));
      }
      for (const [z, flip] of [[0, false], [-depth, true]]) {
        const q = [p(-w / 2, H, z), p(w / 2, H, z), p(0, H + rise, z)];
        kit.build.quad(style.gableMat ?? style.wallMat, q[flip ? 1 : 0], q[flip ? 0 : 1], q[2], null, style.gable ?? style.wall);
      }
      if (style.gable) kit.build.box(glass, m, 0, H + rise * 0.34, 0.02, 0.8, 0.8, 0.02, undefined, { skip: 'kblrt', uv: [0.5, 0, 0.75, 0, 0.75, 1, 0.5, 1] });
    } else {
      for (const [z0, z1] of [[over, -depth / 2], [-depth - over, -depth / 2]]) {
        const ey = H - over * (rise / (depth / 2));
        const q = [p(-w / 2 - 0.12, ey, z0), p(w / 2 + 0.12, ey, z0), p(w / 2 + 0.12, H + rise, z1), p(-w / 2 - 0.12, H + rise, z1)];
        if (z0 < z1) q.reverse();
        kit.build.quad(mat, q[0], q[1], q[2], q[3], col);
      }
      for (const side of [-1, 1]) {
        const q = [p(side * w / 2, H, 0), p(side * w / 2, H, -depth), p(side * w / 2, H + rise, -depth / 2)];
        if (side < 0) q.reverse();
        kit.build.quad(style.wallMat, q[0], q[1], q[2], null, shade(style.wall, 0.85));
      }
    }
    const cx = (r() - 0.5) * w * 0.6, cz = -depth * (0.35 + r() * 0.3);
    kit.build.box(style.baseMat ?? style.wallMat, m, cx, H + rise * 0.7, cz, 0.6, rise * 0.9 + 0.7, 0.6, [0.8, 0.78, 0.75]);
    kit.build.box(iron, m, cx, H + rise * 1.15 + 0.4, cz, 0.75, 0.1, 0.75, undefined, { skip: '' });
  }

  function balcony(m, x, y, w, style) {
    const deep = style.chalet ? 0.55 : 0.45, wood = style.chalet ? style.trim : null;
    kit.build.box(paint, m, x, y, deep / 2, w, 0.12, deep, style.trim, { skip: 'k' });
    const rail = wood ? paint : iron, color = wood ?? undefined, t = wood ? 0.1 : 0.035, gap = wood ? 0.19 : 0.14;
    kit.build.box(rail, m, x, y + 1.0, deep - 0.05, w, 0.08, 0.08, color, { skip: '' });
    for (let i = -w / 2 + 0.06; i <= w / 2; i += gap) kit.build.box(rail, m, x + i, y + 0.52, deep - 0.05, t, 0.95, t * 0.6, color, { skip: 'bt', cull: 120 });
    for (const side of [-1, 1]) kit.build.box(rail, m, x + side * (w / 2 - 0.04), y + 1.0, deep / 2, 0.08, 0.08, deep, color, DETAIL);
    if (style.flowers) flowerBox(m, x, y + 0.92, deep + 0.06, w * 0.9);
  }

  // a trough of geraniums
  function flowerBox(m, x, y, z, w) {
    kit.build.box(paint, m, x, y - 0.1, z, w, 0.18, 0.2, [0.12, 0.06, 0.03], { skip: 'k', ...DETAIL });
    for (let i = -w / 2 + 0.08; i < w / 2; i += 0.13) {
      const green = r() < 0.45, s = 0.09 + r() * 0.09;
      const c = green ? [0.03, 0.09 + r() * 0.05, 0.02] : r() < 0.8 ? [0.5 + r() * 0.3, 0.015, 0.02] : [0.65, 0.2, 0.35];
      const q = V(x + i, y + 0.02 + r() * 0.08, z + (r() - 0.3) * 0.14);
      for (const a of [0.7, -0.7]) {
        const dx = Math.cos(a) * s / 2, dz = Math.sin(a) * s / 2;
        const pts = [V(q.x - dx, q.y - s / 2, q.z - dz), V(q.x + dx, q.y - s / 2, q.z + dz), V(q.x + dx * 0.4, q.y + s / 2, q.z + dz * 0.4), V(q.x - dx * 0.4, q.y + s / 2, q.z - dz * 0.4)].map((v) => v.applyMatrix4(m));
        kit.build.quad(paint, pts[0], pts[1], pts[2], pts[3], c, { cull: 90, shadow: false });
        kit.build.quad(paint, pts[1], pts[0], pts[3], pts[2], c, { cull: 90, shadow: false });
      }
    }
  }

  function awning(m, x, y, w, color) {
    const p = (xx, yy, z) => V(xx, yy, z).applyMatrix4(m), n = Math.max(2, Math.round(w / 0.35)), step = w / n;
    for (let i = 0; i < n; i++) {
      const a = x - w / 2 + i * step, b = a + step, c = i % 2 ? color : [0.72, 0.68, 0.6];
      const q = [p(a, y - 0.45, 0.55), p(b, y - 0.45, 0.55), p(b, y + 0.1, 0.02), p(a, y + 0.1, 0.02)];
      kit.build.quad(paint, q[0], q[1], q[2], q[3], c, { ...DETAIL, trim: 'cloth' });
      kit.build.quad(paint, q[1], q[0], q[3], q[2], shade(c, 0.6), { ...DETAIL, trim: 'cloth' });
      kit.build.quad(paint, p(a, y - 0.66, 0.55), p(b, y - 0.66, 0.55), q[1], q[0], c, { ...DETAIL, trim: 'cloth' });
    }
  }

  const lampGlow = kit.plain('lamp-glow', { color: 0x2a2418, emissive: 0xffc270, emissiveIntensity: 4 });
  function wallLamp(m, x, y) {
    kit.build.box(iron, m, x, y + 0.18, 0.16, 0.05, 0.05, 0.3, undefined, DETAIL);
    kit.build.box(lampGlow, m, x, y, 0.3, 0.16, 0.24, 0.16, undefined, { skip: '', shadow: false });
    kit.build.box(iron, m, x, y + 0.16, 0.3, 0.26, 0.07, 0.26, undefined, DETAIL);
  }

  // Church or bell tower: nave with a steep roof and a tower with a spire.
  function church(m, { wallMat, roofMat, color = [1.1, 1.05, 0.95] }) {
    const style = { wall: color, wallMat, roofMat, trim: [0.4, 0.34, 0.26], chalet: true, floors: 1, floorH: 7 };
    const p = (x, y, z) => V(x, y, z).applyMatrix4(m);
    kit.build.box(wallMat, m, 1.5, 3.5, -9, 9, 9.4, 13, color);
    roof(m.clone().multiply(new THREE.Matrix4().makeTranslation(1.5, 0, -2.5)), 9, 13, 8.2, style);
    const t = -5.6;
    kit.build.box(wallMat, m, t, 9, -4, 4.4, 20, 4.4, color);
    for (const y of [12, 19]) kit.build.box(paint, m, t, y, -4, 4.8, 0.3, 4.8, style.trim, { skip: '' });
    for (const [dx, dz, ry] of [[0, 2.22, 0], [2.22, 0, Math.PI / 2], [-2.22, 0, -Math.PI / 2]]) {
      const face = m.clone().multiply(new THREE.Matrix4().makeTranslation(t + dx, 0, -4 + dz)).multiply(new THREE.Matrix4().makeRotationY(ry));
      kit.build.box(paint, face, 0, 16.6, 0, 1.2, 2.2, 0.05, [0.02, 0.015, 0.012], { skip: 'kb' });
      clockFace(face, 0, 13.6);
    }
    const tip = p(t, 29, -4);
    kit.build.tube(roofMat, p(t, 19, -4), p(t, 22, -4), 3.3, 2.0, 4, [0.8, 0.8, 0.82]);
    kit.build.tube(roofMat, p(t, 22, -4), tip, 2.0, 0.05, 8, [0.7, 0.72, 0.75]);
    kit.build.tube(iron, tip, p(t, 30.6, -4), 0.05, 0.05, 4);
    kit.build.box(iron, m, t, 30.1, -4, 0.8, 0.08, 0.08, undefined, { skip: '' });
    for (const x of [-0.5, 2.7]) {
      const y = 2.6;
      kit.build.quad(glass, p(x, y, -2.47), p(x + 1, y, -2.47), p(x + 1, y + 2.6, -2.47), p(x, y + 2.6, -2.47), undefined, { uv: [0.5, 0, 0.75, 0, 0.75, 1, 0.5, 1] });
    }
  }
  const clockMat = kit.plain('clock', {
    map: kit.canvasTexture(256, 256, (g) => {
      g.fillStyle = '#e9e2cc'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
      g.strokeStyle = '#1d1a14'; g.lineWidth = 8; g.stroke();
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.beginPath(); g.moveTo(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); g.lineTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112); g.stroke(); }
      g.beginPath(); g.moveTo(128, 128); g.lineTo(128, 48); g.moveTo(128, 128); g.lineTo(184, 154); g.stroke();
    }), alphaTest: 0.5, transparent: false, roughness: 0.4, emissive: night ? 0x6a604a : 0x000000,
  });
  function clockFace(m, x, y) {
    const p = (a, b) => V(x + a, y + b, 0.04).applyMatrix4(m);
    kit.build.quad(clockMat, p(-0.9, -0.9), p(0.9, -0.9), p(0.9, 0.9), p(-0.9, 0.9), undefined, { uv: [0, 0, 1, 0, 1, 1, 0, 1] });
  }

  function fountain(m, mat) {
    const p = (x, y, z) => V(x, y, z).applyMatrix4(m), N = 8;
    const ring = (rad, y, i) => p(Math.cos((i / N) * Math.PI * 2) * rad, y, -Math.sin((i / N) * Math.PI * 2) * rad);
    for (let i = 0; i < N; i++) {
      kit.build.quad(mat, ring(1.7, -0.3, i), ring(1.7, -0.3, i + 1), ring(1.8, 0.75, i + 1), ring(1.8, 0.75, i));
      kit.build.quad(mat, ring(1.8, 0.75, i), ring(1.8, 0.75, i + 1), ring(1.5, 0.75, i + 1), ring(1.5, 0.75, i), [1.15, 1.12, 1.05]);
      kit.build.quad(mat, ring(1.5, 0.75, i), ring(1.5, 0.75, i + 1), ring(1.45, 0.2, i + 1), ring(1.45, 0.2, i), [0.6, 0.6, 0.58]);
    }
    const water = kit.plain('basin', { color: 0x12262a, roughness: 0.04, metalness: 0.6 });
    for (let i = 0; i < N; i++) kit.build.quad(water, ring(1.5, 0.6, i), ring(1.5, 0.6, i + 1), p(0, 0.6, 0), null);
    kit.build.tube(mat, p(0, 0, 0), p(0, 1.9, 0), 0.28, 0.2, 8);
    kit.build.tube(mat, p(0, 1.9, 0), p(0, 2.15, 0), 0.5, 0.55, 8);
    kit.build.tube(mat, p(0, 2.15, 0), p(0, 2.7, 0), 0.2, 0.02, 8);
    for (const a of [0, 2.1, 4.2]) kit.build.tube(water, p(Math.cos(a) * 0.5, 2.05, Math.sin(a) * 0.5), p(Math.cos(a) * 1.05, 0.62, Math.sin(a) * 1.05), 0.03, 0.05, 4);
  }

  return { house, church, fountain, balcony, wallLamp, awning, paint, iron, glass, lampGlow, pick, clockFace };
}

// Fronts stand a little behind the barrier so balconies and awnings stay off the road.
/* Lay houses along one side of a road run, fronts on the barrier line, without ever entering the road.
   make(index, rand) -> { w, depth, style }. back = extra metres behind the barrier line. */
export function terrace(kit, arch, from, to, side, make, { out = 1.15, back = 0, gap = 0, skip, detail = true, onHouse } = {}) {
  const P = new THREE.Vector3(), r = kit.rand;
  let s = from + 0.3, n = 0;
  while (s < to - 3) {
    const spec = make(n++, r);
    const w = Math.min(spec.w, to - s);
    const a = kit.beside(s, side, out + back), b = kit.beside(s + w, side, out + back);
    let dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 2.5 || skip?.(s, w, n)) { s += w + gap; continue; }
    dx /= len; dz /= len;
    // unit normal from the road towards the house
    let ox = -dz, oz = dx;
    if ((kit.beside(s + w / 2, side, out + 3).x - a.x) * ox + (kit.beside(s + w / 2, side, out + 3).z - a.z) * oz < 0) { ox = -ox; oz = -oz; }
    const mid = P.set((a.x + b.x) / 2, Math.min(a.y, b.y) - 0.05, (a.z + b.z) / 2);
    let push = 0, ok = false;
    for (; push < 4 && !ok; push += 0.25) {
      ok = true;
      for (let k = 0; k <= 4 && ok; k++) ok = kit.clearance(mid.x + dx * len * (k / 4 - 0.5) + ox * push, mid.z + dz * len * (k / 4 - 0.5) + oz * push).dist >= 0.7 + back * 0.5;
    }
    if (!ok) { s += w + gap; continue; }
    push -= 0.25;
    // shallower where another stretch of road runs behind
    let depth = spec.depth;
    while (depth > 1.5 && [-0.5, 0, 0.5].some((k) => kit.clearance(mid.x + dx * len * k + ox * (push + depth), mid.z + dz * len * k + oz * (push + depth)).dist < 1.2)) depth -= 1;
    if (depth > 1.5) {
      const m = kit.matrix(V(mid.x + ox * push, mid.y, mid.z + oz * push), Math.atan2(-ox, -oz));
      const H = arch.house(m, len - 0.04, depth, spec.style, { detail });
      onHouse?.(m, len, depth, H, s);
    }
    s += w + gap;
  }
}
