// Rigid-body helpers that work in place on the state object (no allocation).
import { massOf } from './constants.js';

export const basis = { rx: 0, ry: 0, rz: 0, ux: 0, uy: 0, uz: 0, fx: 0, fy: 0, fz: 0 };

// The kart's right (-X), up (+Y) and forward (+Z) axes in the world.
export function axes(k, out = basis) {
  const x = k.qx, y = k.qy, z = k.qz, w = k.qw;
  out.rx = -(1 - 2 * (y * y + z * z)); out.ry = -2 * (x * y + w * z); out.rz = -2 * (x * z - w * y);
  out.ux = 2 * (x * y - w * z); out.uy = 1 - 2 * (x * x + z * z); out.uz = 2 * (y * z + w * x);
  out.fx = 2 * (x * z + w * y); out.fy = 2 * (y * z - w * x); out.fz = 1 - 2 * (x * x + y * y);
  return out;
}

// Box inertia about the kart's own axes: pitch (x), yaw (y), roll (z). Sandbags count.
export const inertia = { m: 0, x: 0, y: 0, z: 0 };
export function inertiaOf(bags, out = inertia) {
  const m = massOf(bags);
  out.m = m;
  out.x = (m / 12) * (0.9 * 0.9 + 2.1 * 2.1);
  out.y = (m / 12) * (1.35 * 1.35 + 2.1 * 2.1);
  out.z = (m / 12) * (1.35 * 1.35 + 0.9 * 0.9);
  return out;
}

// Orientation from a road frame: forward = tangent, up = up, plus a yaw (+ turns right).
export function setOrientation(k, f, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const fx = f.tx * c + f.rx * s, fy = f.ty * c + f.ry * s, fz = f.tz * c + f.rz * s;
  const rx = f.rx * c - f.tx * s, ry = f.ry * c - f.ty * s, rz = f.rz * c - f.tz * s;
  const m00 = -rx, m10 = -ry, m20 = -rz, m01 = f.ux, m11 = f.uy, m21 = f.uz, m02 = fx, m12 = fy, m22 = fz;
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) { const q = Math.sqrt(tr + 1) * 2; w = q / 4; x = (m21 - m12) / q; y = (m02 - m20) / q; z = (m10 - m01) / q; }
  else if (m00 > m11 && m00 > m22) { const q = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / q; x = q / 4; y = (m01 + m10) / q; z = (m02 + m20) / q; }
  else if (m11 > m22) { const q = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / q; x = (m01 + m10) / q; y = q / 4; z = (m12 + m21) / q; }
  else { const q = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / q; x = (m02 + m20) / q; y = (m12 + m21) / q; z = q / 4; }
  k.qx = x; k.qy = y; k.qz = z; k.qw = w;
}

export function integrateOrientation(k, dt) {
  const h = dt / 2, x = k.qx, y = k.qy, z = k.qz, w = k.qw, a = k.wx, b = k.wy, c = k.wz;
  const nx = x + h * (a * w + b * z - c * y), ny = y + h * (b * w + c * x - a * z);
  const nz = z + h * (c * w + a * y - b * x), nw = w - h * (a * x + b * y + c * z);
  const l = 1 / Math.hypot(nx, ny, nz, nw);
  k.qx = nx * l; k.qy = ny * l; k.qz = nz * l; k.qw = nw * l;
}

// Effective inverse mass of the body for an impulse along n at offset r from the centre of mass.
export function invMassAt(b, I, rx, ry, rz, nx, ny, nz) {
  const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
  const a = -(cx * b.rx + cy * b.ry + cz * b.rz), u = cx * b.ux + cy * b.uy + cz * b.uz, f = cx * b.fx + cy * b.fy + cz * b.fz;
  return 1 / I.m + (a * a) / I.x + (u * u) / I.y + (f * f) / I.z;
}

// Apply impulse j at offset r. spin scales how much of it turns the kart.
export function impulse(k, b, I, rx, ry, rz, jx, jy, jz, spin = 1) {
  k.vx += jx / I.m; k.vy += jy / I.m; k.vz += jz / I.m;
  twist(k, b, I, (ry * jz - rz * jy) * spin, (rz * jx - rx * jz) * spin, (rx * jy - ry * jx) * spin);
}

// Change angular velocity by an angular impulse given in world axes.
export function twist(k, b, I, tx, ty, tz) {
  const a = -(tx * b.rx + ty * b.ry + tz * b.rz) / I.x, u = (tx * b.ux + ty * b.uy + tz * b.uz) / I.y, f = (tx * b.fx + ty * b.fy + tz * b.fz) / I.z;
  k.wx += -b.rx * a + b.ux * u + b.fx * f;
  k.wy += -b.ry * a + b.uy * u + b.fy * f;
  k.wz += -b.rz * a + b.uz * u + b.fz * f;
}
