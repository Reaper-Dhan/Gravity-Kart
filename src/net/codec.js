// Kart states on the wire: 48 bytes a kart, quantised.
// Message: [type u8][count u8][base i32 ms] then records. Record time = base + dt, in ms since GO (negative before).
// Wheel spin and surface are left out: the receiver gets them from speed and the track, which is smoother.
import { clamp } from '../core/math.js';

export const STATES_UP = 1; // client -> server
export const STATES_DOWN = 2; // server -> client
export const HEADER = 6;
export const RECORD = 48;

const Q = Math.SQRT1_2; // the three smaller parts of a unit quaternion lie within ±1/√2
const int = (v, lo, hi) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : 0);
const nib = (a, b) => (int(a * 15, 0, 15) << 4) | int(b * 15, 0, 15);
const slipCode = (v) => int(Math.sqrt(Math.max(0, v)) * 4, 0, 15);
// Logarithmic, so the sim's choice of unit for wheel load does not matter
const loadCode = (v) => (v > 0 ? int(Math.log2(v) * 8 + 128, 1, 255) : 0);
const loadValue = (c) => (c ? 2 ** ((c - 128) / 8) : 0);

function packQuat(x, y, z, w) {
  const q = [x, y, z, w];
  let big = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[big])) big = i;
  const sign = q[big] < 0 ? -1 : 1, norm = sign / (Math.hypot(x, y, z, w) || 1);
  let out = big;
  for (let i = 0; i < 4; i++) if (i !== big) out = out * 1024 + int((q[i] * norm / Q) * 511 + 511, 0, 1022);
  return out >>> 0;
}
function unpackQuat(n, out) {
  const big = n >>> 30, q = [0, 0, 0, 0];
  let shift = 20, sum = 0;
  for (let i = 0; i < 4; i++) {
    if (i === big) continue;
    q[i] = ((((n >>> shift) & 1023) - 511) / 511) * Q;
    sum += q[i] * q[i];
    shift -= 10;
  }
  q[big] = Math.sqrt(Math.max(0, 1 - sum));
  [out.qx, out.qy, out.qz, out.qw] = q;
}

const put24 = (view, at, v) => { view.setUint16(at, v & 0xffff, true); view.setInt8(at + 2, v >> 16); };
const get24 = (view, at) => view.getInt8(at + 2) * 65536 + view.getUint16(at, true);

function writeRecord(view, at, id, dt, k) {
  view.setUint8(at, id);
  view.setInt16(at + 1, int(dt, -32768, 32767), true);
  put24(view, at + 3, int(k.x * 256, -8388608, 8388607));
  put24(view, at + 6, int(k.y * 256, -8388608, 8388607));
  put24(view, at + 9, int(k.z * 256, -8388608, 8388607));
  view.setUint32(at + 12, packQuat(k.qx, k.qy, k.qz, k.qw), true);
  view.setInt16(at + 16, int(k.vx * 256, -32768, 32767), true);
  view.setInt16(at + 18, int(k.vy * 256, -32768, 32767), true);
  view.setInt16(at + 20, int(k.vz * 256, -32768, 32767), true);
  view.setInt8(at + 22, int(k.wx * 12, -127, 127));
  view.setInt8(at + 23, int(k.wy * 12, -127, 127));
  view.setInt8(at + 24, int(k.wz * 12, -127, 127));
  view.setUint16(at + 25, int(k.s * 16, 0, 65535), true);
  view.setInt16(at + 27, int(k.d * 256, -32768, 32767), true);
  view.setInt16(at + 29, int(k.speed * 256, -32768, 32767), true);
  view.setInt8(at + 31, int(k.steer * 127, -127, 127));
  view.setUint8(at + 32, nib(k.brake, k.tuck));
  view.setUint8(at + 33, nib(k.push, k.drift));
  view.setUint8(at + 34, int(k.bags, 0, 7) | (int(k.grounded, 0, 4) << 3) | (k.finished ? 64 : 0));
  let flags = k.scrapeSide > 0 ? 16 : k.scrapeSide < 0 ? 32 : 0;
  for (let i = 0; i < 4; i++) if (k.wheels?.[i]?.contact) flags |= 1 << i;
  view.setUint8(at + 35, flags);
  view.setUint8(at + 36, int(k.air * 32, 0, 255));
  view.setUint8(at + 37, nib(k.draft, k.scrape));
  for (let i = 0; i < 4; i++) {
    const w = k.wheels?.[i];
    view.setInt8(at + 38 + i, int((w?.y ?? 0) * 500, -127, 127));
    view.setUint8(at + 44 + i, loadCode(w?.load ?? 0));
  }
  view.setUint8(at + 42, (slipCode(k.wheels?.[0]?.slip ?? 0) << 4) | slipCode(k.wheels?.[1]?.slip ?? 0));
  view.setUint8(at + 43, (slipCode(k.wheels?.[2]?.slip ?? 0) << 4) | slipCode(k.wheels?.[3]?.slip ?? 0));
}

function readRecord(view, at, base) {
  const k = { id: view.getUint8(at), t: base + view.getInt16(at + 1, true) };
  k.x = get24(view, at + 3) / 256;
  k.y = get24(view, at + 6) / 256;
  k.z = get24(view, at + 9) / 256;
  unpackQuat(view.getUint32(at + 12, true), k);
  k.vx = view.getInt16(at + 16, true) / 256;
  k.vy = view.getInt16(at + 18, true) / 256;
  k.vz = view.getInt16(at + 20, true) / 256;
  k.wx = view.getInt8(at + 22) / 12;
  k.wy = view.getInt8(at + 23) / 12;
  k.wz = view.getInt8(at + 24) / 12;
  k.s = view.getUint16(at + 25, true) / 16;
  k.d = view.getInt16(at + 27, true) / 256;
  k.speed = view.getInt16(at + 29, true) / 256;
  k.steer = view.getInt8(at + 31) / 127;
  const a = view.getUint8(at + 32), b = view.getUint8(at + 33), c = view.getUint8(at + 34), flags = view.getUint8(at + 35), e = view.getUint8(at + 37);
  k.brake = (a >> 4) / 15; k.tuck = (a & 15) / 15;
  k.push = (b >> 4) / 15; k.drift = (b & 15) / 15;
  k.bags = c & 7; k.grounded = Math.min(4, (c >> 3) & 7); k.finished = (c & 64) !== 0;
  k.scrapeSide = flags & 16 ? 1 : flags & 32 ? -1 : 0;
  k.air = view.getUint8(at + 36) / 32;
  k.draft = (e >> 4) / 15; k.scrape = (e & 15) / 15;
  const s1 = view.getUint8(at + 42), s2 = view.getUint8(at + 43);
  const slips = [s1 >> 4, s1 & 15, s2 >> 4, s2 & 15];
  k.wheels = [0, 1, 2, 3].map((i) => ({
    y: view.getInt8(at + 38 + i) / 500,
    spin: 0,
    slip: (slips[i] / 4) ** 2,
    load: loadValue(view.getUint8(at + 44 + i)),
    contact: (flags & (1 << i)) !== 0,
    surface: null,
  }));
  return k;
}

/** records: [{ id, t, state }] -> Uint8Array */
export function encodeStates(type, records) {
  const base = records.length ? Math.round(Math.min(...records.map((r) => r.t))) : 0;
  const bytes = new Uint8Array(HEADER + records.length * RECORD);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, type);
  view.setUint8(1, records.length);
  view.setInt32(2, base, true);
  records.forEach((r, i) => writeRecord(view, HEADER + i * RECORD, r.id, r.t - base, r.state));
  return bytes;
}

/** -> { type, records } or null when the bytes are not a states message. */
export function decodeStates(data) {
  const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
  if (bytes.byteLength < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = view.getUint8(0), count = view.getUint8(1), base = view.getInt32(2, true);
  if ((type !== STATES_UP && type !== STATES_DOWN) || bytes.byteLength !== HEADER + count * RECORD) return null;
  const records = [];
  for (let i = 0; i < count; i++) records.push(readRecord(view, HEADER + i * RECORD, base));
  return { type, records };
}
