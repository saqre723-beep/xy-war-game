// ─────────────────────────────────────────────────────────────────────────────
// Procedural Pixel Composer — every sprite is generated at runtime from compact
// recipes, cached in offscreen canvases. All coordinates are rounded to whole
// pixels; shading is 5-stop cel ramps with auto tinted 1px outlines.
// Pure buffer renderers (render*Buf) have no DOM dependency (testable in Node).
// ─────────────────────────────────────────────────────────────────────────────
import type { ColorLike, GroundStyle, PropKind, PropSpawn, SpriteRecipe, SpriteShape, WeaponDef } from '../types';
import { mix, pack, px, ramp, rgb, fromRgb, type Ramp } from './palette';

// ── tiny utils ───────────────────────────────────────────────────────────────
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class PixBuf {
  d: Uint32Array;
  constructor(public w: number, public h: number) { this.d = new Uint32Array(w * h); }
  set(x: number, y: number, c: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.d[y * this.w + x] = c;
  }
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.d[y * this.w + x];
  }
  toCanvas(): HTMLCanvasElement {
    const c = makeCanvas(this.w, this.h);
    const ctx = c.getContext('2d')!;
    const bytes = new Uint8ClampedArray(this.d.length * 4);
    bytes.set(new Uint8Array(this.d.buffer, this.d.byteOffset, this.d.length * 4));
    ctx.putImageData(new ImageData(bytes, this.w, this.h), 0, 0);
    return c;
  }
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d');
  if (ctx) ctx.imageSmoothingEnabled = false;
  return c;
}

const unpack = (p: number) => ((p & 255) << 16) | (p & 0xff00) | ((p >> 16) & 255);

/** 1px tinted dark outline around all opaque pixels. */
function outline(b: PixBuf) {
  const src = b.d.slice();
  const { w, h } = b;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((src[y * w + x] >>> 24) !== 0) continue;
      let n = 0;
      if (x > 0 && src[y * w + x - 1] >>> 24) n = src[y * w + x - 1];
      else if (x < w - 1 && src[y * w + x + 1] >>> 24) n = src[y * w + x + 1];
      else if (y > 0 && src[(y - 1) * w + x] >>> 24) n = src[(y - 1) * w + x];
      else if (y < h - 1 && src[(y + 1) * w + x] >>> 24) n = src[(y + 1) * w + x];
      if (n) b.d[y * w + x] = pack(mix(unpack(n), 0x120a30, 0.74));
    }
  }
}

function flashBuf(b: PixBuf, color = 0xffffff, amt = 0.88): PixBuf {
  const o = new PixBuf(b.w, b.h);
  for (let i = 0; i < b.d.length; i++) {
    const p = b.d[i];
    if (p >>> 24) o.d[i] = pack(mix(unpack(p), color, amt));
  }
  return o;
}

// ── painter (native coordinates → scaled pixel grid) ─────────────────────────
class Painter {
  constructor(public b: PixBuf, public u: number) {}
  rr(v: number) { return Math.round(v * this.u); }
  rect(x: number, y: number, w: number, h: number, c: ColorLike, a = 255) {
    const x0 = this.rr(x), y0 = this.rr(y);
    const x1 = Math.max(x0 + 1, this.rr(x + w)), y1 = Math.max(y0 + 1, this.rr(y + h));
    const p = pack(c, a);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.b.set(i, j, p);
  }
  dot(x: number, y: number, c: ColorLike) { this.rect(x, y, 1, 1, c); }
  ell(cx: number, cy: number, rx: number, ry: number, rp: Ramp, shine = false) {
    const u = this.u;
    const X = cx * u, Y = cy * u, RX = Math.max(0.6, rx * u), RY = Math.max(0.6, ry * u);
    const cs = [pack(rp.spec), pack(rp.hi), pack(rp.base), pack(rp.mid), pack(rp.deep)];
    for (let y = Math.floor(Y - RY); y <= Math.ceil(Y + RY); y++) {
      for (let x = Math.floor(X - RX); x <= Math.ceil(X + RX); x++) {
        const nx = (x + 0.5 - X) / RX, ny = (y + 0.5 - Y) / RY;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        const l = -0.5 * nx - 0.6 * ny + 0.62 * Math.sqrt(1 - d);
        const k = shine && l > 0.93 ? 0 : l > 0.72 ? 1 : l > 0.2 ? 2 : l > -0.25 ? 3 : 4;
        this.b.set(x, y, cs[k]);
      }
    }
  }
  box(x: number, y: number, w: number, h: number, rp: Ramp, rad = 1) {
    const x0 = this.rr(x), y0 = this.rr(y);
    const x1 = Math.max(x0 + 2, this.rr(x + w)), y1 = Math.max(y0 + 2, this.rr(y + h));
    const bh = y1 - y0;
    const hiRows = Math.max(1, Math.round(bh * 0.2)), loRows = Math.max(1, Math.round(bh * 0.22));
    const R = Math.min(Math.round(rad * this.u), Math.floor(Math.min(x1 - x0, bh) / 2));
    const cs = [pack(rp.hi), pack(rp.base), pack(rp.mid), pack(rp.deep)];
    for (let j = y0; j < y1; j++) {
      for (let i = x0; i < x1; i++) {
        const dx = Math.min(i - x0, x1 - 1 - i), dy = Math.min(j - y0, y1 - 1 - j);
        if (dx + dy < R) continue;
        let k = 1;
        if (j - y0 < hiRows) k = 0;
        else if (y1 - 1 - j < 1) k = 3;
        else if (y1 - j <= loRows) k = 2;
        else if (i - x0 === 0) k = 0;
        else if (i === x1 - 1) k = 2;
        this.b.set(i, j, cs[k]);
      }
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: ColorLike, t = 1) {
    let ax = this.rr(x0), ay = this.rr(y0);
    const bx = this.rr(x1), by = this.rr(y1);
    const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
    let err = dx + dy;
    const th = Math.max(1, Math.round(t * this.u));
    const p = pack(c);
    for (let n = 0; n < 400; n++) {
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) this.b.set(ax + i, ay + j, p);
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; ax += sx; }
      if (e2 <= dx) { err += dx; ay += sy; }
    }
  }
  /** glossy cartoon eye; pupil looks toward +x when dir>0 */
  eye(x: number, y: number, w: number, h: number, dir = 1, pupil: ColorLike = 0x1a1030) {
    const x0 = this.rr(x), y0 = this.rr(y);
    const ew = Math.max(2, this.rr(w)), eh = Math.max(2, this.rr(h));
    const white = pack(0xffffff), shade = pack(0xc3cbe6), pc = pack(pupil);
    for (let j = 0; j < eh; j++) for (let i = 0; i < ew; i++) this.b.set(x0 + i, y0 + j, eh >= 3 && j === eh - 1 ? shade : white);
    const pw = ew >= 3 ? ew - 1 : 1, ph = eh >= 3 ? eh - 1 : 1;
    const pxx = dir > 0 ? x0 + ew - pw : x0, pyy = y0 + (eh >= 3 ? 1 : 0);
    for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) this.b.set(pxx + i, pyy + j, pc);
    this.b.set(pxx, pyy, white);
  }
}

// ── character shapes ─────────────────────────────────────────────────────────
interface Nat { S: number; foot: number; float: number }
export const NATIVE: Record<SpriteShape, Nat> = {
  humanoid: { S: 28, foot: 26, float: 0 },
  blob: { S: 22, foot: 19, float: 0 },
  bug: { S: 22, foot: 19, float: 0 },
  brute: { S: 30, foot: 27, float: 0 },
  robot: { S: 26, foot: 24, float: 0 },
  ghost: { S: 24, foot: 21, float: 5 },
  eyeball: { S: 24, foot: 21, float: 8 },
  beast: { S: 30, foot: 27, float: 0 },
  bomb: { S: 22, foot: 20, float: 0 },
  golem: { S: 56, foot: 53, float: 0 },
};

const DARK = 0x140c24;

function drawHumanoid(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const cl = ramp(rc.primary), sk = ramp(rc.secondary), ac = ramp(rc.accent);
  const dk = ramp(mix(rc.primary, 0x14182a, 0.55));
  const boots = ramp(mix(rc.accent, 0x201830, 0.7));
  const bob = [0, -1, 0, -1][f] ?? 0;
  const lL = f === 1 ? 2 : 0, lR = f === 3 ? 2 : 0;
  const sway = [0, 1, 0, -1][f] ?? 0;
  const style = rc.weaponStyle ?? 'hands';
  const hand = style === 'gauntlet' ? ramp(0x9aa8b8) : style === 'tech' ? ramp(0x2a3040) : sk;
  if (rc.cloak !== undefined) {
    const cr = ramp(rc.cloak);
    P.box(7, 14 + bob, 14, 9, cr, 2);
    P.box(6 + sway, 21, 16, 3, cr, 1);
  }
  P.box(10, 20, 3, 4 - lL, dk, 1); P.box(15, 20, 3, 4 - lR, dk, 1);
  P.box(9, 24 - lL, 4, 2, boots, 1); P.box(15, 24 - lR, 4, 2, boots, 1);
  const armY = atk ? 12 : 14.5;
  P.box(7, armY + bob, 3, 6, cl, 1); P.box(18, armY + bob, 3, 6, cl, 1);
  P.box(7, armY + 5.5 + bob, 3, 2, hand, 1); P.box(18, armY + 5.5 + bob, 3, 2, hand, 1);
  P.box(9, 14 + bob, 10, 7, cl, 2);
  P.rect(9, 19.5 + bob, 10, 1.5, mix(rc.accent, 0x000000, 0.45));
  P.rect(13, 19.5 + bob, 2, 1.5, rc.accent);
  if (rc.glow !== undefined) { P.rect(13, 16 + bob, 2, 2, rc.glow); P.dot(13, 16 + bob, 0xffffff); }
  if (rc.hat === 'hood') {
    const hr = ramp(rc.cloak ?? rc.primary);
    P.ell(14, 10 + bob, 7, 6.6, hr);
    P.ell(14.4, 10.6 + bob, 4.6, 4.4, sk);
  } else {
    P.ell(14, 10 + bob, 5.3, 5, sk);
  }
  const ey = 9 + bob;
  if (rc.hat === 'helmet') {
    const hm = ramp(mix(rc.primary, 0xffffff, 0.15));
    P.ell(14, 8 + bob, 6.2, 5.6, hm, true);
    P.rect(9, 8.6 + bob, 10, 2.4, DARK);
    P.rect(10.5, 9.2 + bob, 2, 1.2, rc.accent); P.rect(15.5, 9.2 + bob, 2, 1.2, rc.accent);
    P.rect(13, 1.5 + bob, 2, 4, rc.accent);
  } else if (rc.hat === 'visor') {
    P.rect(9, 8.4 + bob, 10, 3, DARK); P.rect(10, 9.2 + bob, 8, 1.2, rc.accent);
  } else {
    P.eye(11, ey, 2, 3, 1); P.eye(15, ey, 2, 3, 1);
    P.rect(13, 12.8 + bob, 2, 1, mix(rc.secondary, 0x501020, 0.6));
  }
  switch (rc.hat) {
    case 'cap':
      P.ell(14, 6 + bob, 5.6, 3.6, ac, true);
      P.rect(14, 7.2 + bob, 8, 1.6, mix(rc.accent, 0x000000, 0.4));
      break;
    case 'wizard': {
      P.ell(14, 5.4 + bob, 8.6, 2, ac);
      for (let i = 0; i < 6; i++) {
        const w = 10 - i * 1.6;
        P.box(14 - w / 2 + (i > 3 ? 0.5 : 0), 4.6 - i * 0.95 + bob, w, 1.6, ramp(mix(rc.primary, rc.accent, 0.15)), 0);
      }
      P.rect(10, 3.8 + bob, 8, 1.2, rc.accent);
      break;
    }
    case 'crown':
      P.rect(10, 3.4 + bob, 8, 2.2, rc.accent);
      P.rect(10, 1.6 + bob, 1.6, 2, rc.accent); P.rect(13.2, 0.8 + bob, 1.6, 2.6, rc.accent); P.rect(16.4, 1.6 + bob, 1.6, 2, rc.accent);
      P.dot(13, 4.2 + bob, 0xff5a7a);
      break;
    case 'horns':
      P.rect(9, 3.6 + bob, 1.6, 2.6, rc.accent); P.rect(8, 2 + bob, 1.4, 2, rc.accent);
      P.rect(17.4, 3.6 + bob, 1.6, 2.6, rc.accent); P.rect(18.6, 2 + bob, 1.4, 2, rc.accent);
      break;
    case 'headband':
      P.rect(9, 7 + bob, 10, 1.8, rc.accent); P.rect(18.5, 8 + bob, 3, 1.2, rc.accent); P.rect(19.5, 9.4 + bob, 2.5, 1.2, rc.accent);
      break;
    default: break;
  }
  if (rc.cloak !== undefined) {
    const cr = ramp(rc.cloak);
    P.rect(9, 14 + bob, 10, 1, cr.hi);
  }
}

function drawBlob(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), g2 = ramp(rc.secondary);
  const sq = [0, 0.9, 0, 0.9][f] ?? 0;
  P.ell(11, 12.6, 8.8 + sq * 0.4, 6.6 - sq * 0.7, rp, true);
  P.ell(8.6, 9.6, 3.6, 2, g2, true);
  P.dot(15, 15, rc.accent); P.dot(6, 16, rc.accent); P.dot(16, 11.5, rc.accent); P.dot(13, 16.5, rc.accent);
  P.eye(6.5, 9.6 + sq * 0.3, 3, 4, 1); P.eye(12, 9.6 + sq * 0.3, 3, 4, 1);
  if (atk) { P.rect(7.5, 14.4, 7, 3, DARK); P.rect(8.5, 14.4, 1, 1, 0xffffff); P.rect(12.5, 14.4, 1, 1, 0xffffff); }
  else P.rect(9, 15, 4, 1, mix(rc.primary, 0x000000, 0.6));
  P.rect(3, 17.5, 1, 2, rp.mid); P.rect(18, 18, 1, 1.5, rp.mid);
}

function drawBug(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  for (let i = 0; i < 3; i++) {
    const x = 6 + i * 4.2, ph = (f + i) % 2 ? 2 : -2;
    P.line(x, 14, x + ph, 19, rc.secondary, 1);
  }
  P.ell(11, 7.6, 5, 2.2, ramp(mix(rc.secondary, 0xffffff, 0.35)));
  P.ell(8, 12, 5.4, 4.2, rp, true);
  P.rect(6, 9, 1, 6, rc.secondary); P.rect(9, 9, 1, 6, rc.secondary);
  P.ell(13.6, 12.4, 3.5, 3.2, sc, true);
  P.ell(17.4, 11.8, 3.4, 3.1, rp, true);
  P.rect(18.2, 10.2, 2.2, 2.2, rc.accent); P.dot(18.2, 10.2, 0xffffff);
  P.rect(16, 10.4, 1.6, 1.8, rc.accent);
  P.rect(19.6, 14, atk ? 3 : 2, 1, DARK);
  P.line(18, 9.5, 20.5, 5.5, rc.secondary, 1); P.line(16, 9.5, 16.5, 5, rc.secondary, 1);
}

function drawBrute(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x141020, 0.55));
  const bob = [0, -1, 0, -1][f] ?? 0, lL = f === 1 ? 2 : 0, lR = f === 3 ? 2 : 0;
  P.box(8, 21, 5, 6 - lL, dk, 1); P.box(17, 21, 5, 6 - lR, dk, 1);
  P.box(6, 9 + bob, 18, 13, rp, 3);
  P.box(10, 13 + bob, 10, 7, sc, 2);
  P.dot(11, 14 + bob, rc.accent); P.dot(18, 14 + bob, rc.accent); P.dot(11, 18 + bob, rc.accent); P.dot(18, 18 + bob, rc.accent);
  P.rect(13, 15 + bob, 4, 1.6, rc.glow ?? rc.accent);
  P.ell(5, 11 + bob, 4.4, 4.4, rp, true); P.ell(25, 11 + bob, 4.4, 4.4, rp, true);
  P.rect(4.4, 5.4 + bob, 1.4, 3, rc.accent); P.rect(24.2, 5.4 + bob, 1.4, 3, rc.accent);
  const ay = atk ? -7 : 0;
  P.box(1.5, 12 + bob + ay * 0.4, 5, 9, sc, 2); P.box(23.5, 12 + bob + ay * 0.4, 5, 9, sc, 2);
  P.ell(4, 22 + bob + ay, 3.4, 3.4, sc, true); P.ell(26, 22 + bob + ay, 3.4, 3.4, sc, true);
  P.box(10, 2.6 + bob, 10, 7.4, ramp(mix(rc.secondary, rc.primary, 0.35)), 2);
  P.rect(11, 5.2 + bob, 3, 1, DARK); P.rect(16, 5.2 + bob, 3, 1, DARK);
  P.rect(11.6, 6.2 + bob, 2, 1.6, rc.glow ?? rc.accent); P.rect(16.4, 6.2 + bob, 2, 1.6, rc.glow ?? rc.accent);
  P.rect(11, 8.8 + bob, 1, 2, 0xfff2d0); P.rect(18, 8.8 + bob, 1, 2, 0xfff2d0);
}

function drawRobot(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x141020, 0.5));
  const bob = [0, -1, 0, -1][f] ?? 0, lL = f === 1 ? 2 : 0, lR = f === 3 ? 2 : 0;
  P.box(8, 19, 4, 5 - lL, dk, 1); P.box(14, 19, 4, 5 - lR, dk, 1);
  P.box(6, 11 + bob, 14, 9, rp, 2);
  P.rect(10, 14 + bob, 6, 3, rc.glow ?? rc.accent); P.dot(10, 14 + bob, 0xffffff);
  const ay = atk ? -4 : 0;
  P.box(2.5, 12 + bob + ay, 3.5, 8, sc, 1); P.box(20, 12 + bob + ay, 3.5, 8, sc, 1);
  P.box(7, 2.5 + bob, 12, 8, sc, 2);
  P.rect(8.5, 5 + bob, 9, 3, DARK); P.rect(9.5, 5.6 + bob, 3, 1.6, rc.accent); P.rect(13.6, 5.6 + bob, 3, 1.6, rc.accent);
  P.rect(12.6, 0 + bob, 1, 2.8, rc.secondary); P.ell(13, 0.8 + bob, 1.6, 1.6, ramp(rc.accent), true);
}

function drawGhost(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  P.ell(12, 9, 7.6, 7, rp, true);
  P.box(4.4, 9, 15.2, 8, rp, 0);
  for (let i = 0; i < 4; i++) P.ell(6 + i * 4, 17.6 + ((i + (f >> 1)) % 2) * 1.2, 2.2, 2.4, rp);
  P.ell(7, 8, 2, 1.4, sc);
  P.rect(8, 8, 2.4, 3.6, DARK); P.rect(13.6, 8, 2.4, 3.6, DARK);
  P.dot(8, 8, rc.glow ?? rc.accent); P.dot(13.6, 8, rc.glow ?? rc.accent);
  if (atk) P.ell(12, 14, 2.4, 2.4, ramp(DARK)); else P.rect(11, 13.6, 2, 1, DARK);
}

function drawEyeball(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), ac = ramp(rc.accent);
  const wing = [0, 1, 0, 1][f] ?? 0;
  P.ell(3.4, 8 - wing, 3.4, 2 + wing, sc); P.ell(20.6, 8 - wing, 3.4, 2 + wing, sc);
  for (let i = 0; i < 3; i++) {
    const x = 8.4 + i * 3.6, w = Math.sin(f * 1.6 + i) * 1;
    P.line(x, 17, x + w, 20.5, rc.secondary, 1);
  }
  P.ell(12, 11, 8.2, 8, rp, true);
  P.line(5, 7, 8, 9, 0xd24a6a, 1); P.line(6, 15, 9, 13, 0xd24a6a, 1); P.line(18, 5, 16, 8, 0xd24a6a, 1);
  const ir = atk ? 4.8 : 4.2;
  P.ell(14, 11.4, ir, ir, ac, true);
  P.ell(14.6, 11.6, atk ? 2.6 : 1.9, atk ? 2.8 : 2.3, ramp(DARK));
  P.dot(13, 9.6, 0xffffff); P.dot(14, 9.6, 0xffffff);
}

function drawBeast(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x141020, 0.5));
  const gait = [[0, 2], [2, 0], [0, 2], [2, 0]][f] ?? [0, 0];
  P.box(7, 20, 3, 7 - gait[0], dk, 1); P.box(11, 20, 3, 7 - gait[1], dk, 1);
  P.box(18, 20, 3, 7 - gait[1], dk, 1); P.box(22, 20, 3, 7 - gait[0], dk, 1);
  P.ell(13.6, 16.4, 10.8, 6.8, rp, true);
  for (let i = 0; i < 4; i++) P.rect(8 + i * 3, 8.6 + (i % 2), 1.6, 2.4, rc.secondary);
  P.line(3.5, 13.6, 0.8, 10.4, rc.primary, 1.4); P.dot(0.4, 9.8, rc.secondary);
  const hy = atk ? 1.6 : 0;
  P.ell(24, 15.6 + hy, 5.6, 5, sc, true);
  P.ell(27.6, 18 + hy, 2.4, 2.2, ramp(mix(rc.secondary, 0x000000, 0.2)));
  P.dot(28, 17.4 + hy, DARK);
  P.rect(21.6, 8.6 + hy, 1.6, 3.4, rc.accent); P.rect(25.4, 9.6 + hy, 1.6, 3, rc.accent);
  P.rect(24.4, 13.6 + hy, 2.4, 2.4, 0xffffff); P.rect(25.6, 14 + hy, 1.4, 2, rc.glow ?? DARK);
  P.rect(26.6, 20 + hy, 1, 2.4, 0xfff2d0);
}

function drawBomb(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  P.ell(7.6, 19, 2.6, 1.6, sc); P.ell(14.4, 19, 2.6, 1.6, sc);
  P.ell(11, 12.4, 7.8, 7.2, rp, true);
  P.rect(8.5, 4.4, 5, 2.4, sc.base);
  P.line(11, 4.2, 13, 1.4, 0xc8a060, 1);
  const sp = (f % 2 === 0 || atk) ? 2 : 1;
  P.rect(13 - (sp - 1) * 0.5, 0.2, sp + 0.6, sp + 0.6, rc.accent); P.dot(13.4, 0.6, 0xffffff);
  P.rect(6.4, 10.6, 3, 3.2, rc.accent); P.rect(12.6, 10.6, 3, 3.2, rc.accent);
  P.rect(6.4, 9.6, 3.4, 1, DARK); P.rect(12.2, 9.6, 3.4, 1, DARK);
  P.dot(7, 11, 0xffffff); P.dot(13.2, 11, 0xffffff);
  P.rect(8.6, 15.8, 4.8, 1, DARK);
}

function drawGolem(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x101420, 0.5));
  const bob = [0, -1, 0, -1][f] ?? 0, lL = f === 1 ? 3 : 0, lR = f === 3 ? 3 : 0;
  const gl = rc.glow ?? rc.accent;
  P.box(14, 38, 11, 11 - lL, dk, 2); P.box(31, 38, 11, 11 - lR, dk, 2);
  P.box(11, 48 - lL, 16, 5, rp, 2); P.box(29, 48 - lR, 16, 5, rp, 2);
  P.box(10, 16 + bob, 36, 24, rp, 4);
  P.box(13.5, 19.5 + bob, 13, 9, sc, 2); P.box(29.5, 19.5 + bob, 13, 9, sc, 2);
  P.box(13, 31 + bob, 30, 6, dk, 2);
  P.ell(28, 27 + bob, 7, 7, ramp(mix(rc.accent, 0x000000, 0.55)));
  P.ell(28, 27 + bob, 5, 5, ramp(rc.accent), true);
  P.rect(27, 25 + bob, 2, 2, 0xffffff);
  P.rect(27.5, 17 + bob, 1, 3, gl); P.rect(27.5, 35 + bob, 1, 3, gl);
  P.rect(15, 32.4 + bob, 4, 1.2, gl); P.rect(37, 32.4 + bob, 4, 1.2, gl);
  P.line(16, 21 + bob, 19, 25 + bob, rp.deep, 1); P.line(37, 21 + bob, 34, 26 + bob, rp.deep, 1);
  for (const [rx, ry] of [[12, 18], [44, 18], [12, 36], [44, 36]]) P.rect(rx, ry + bob, 2, 2, rp.spec);
  P.ell(7, 20 + bob, 8, 8, rp, true); P.ell(49, 20 + bob, 8, 8, rp, true);
  P.rect(5, 9 + bob, 2.4, 5, rc.accent); P.rect(48.6, 9 + bob, 2.4, 5, rc.accent); P.rect(9, 11 + bob, 2, 4, rc.accent); P.rect(45, 11 + bob, 2, 4, rc.accent);
  const ay = atk ? -16 : 0;
  P.box(1, 24 + bob + ay * 0.45, 10, 17, sc, 3); P.box(45, 24 + bob + ay * 0.45, 10, 17, sc, 3);
  P.ell(6, 43 + bob + ay, 7.4, 7, sc, true); P.ell(50, 43 + bob + ay, 7.4, 7, sc, true);
  P.rect(3, 41 + bob + ay, 6, 1.4, rp.deep); P.rect(47, 41 + bob + ay, 6, 1.4, rp.deep);
  P.box(19, 4 + bob, 18, 14, ramp(mix(rc.secondary, rc.primary, 0.3)), 3);
  P.rect(21, 9.6 + bob, 14, 3.4, DARK);
  const ey = atk ? 4 : 3;
  P.rect(22, 10.2 + bob, ey, 2.2, gl); P.rect(34 - ey, 10.2 + bob, ey, 2.2, gl);
  P.dot(22, 10.2 + bob, 0xffffff);
  P.rect(24, 15 + bob, 8, 1.4, DARK); P.rect(25, 15 + bob, 1, 1.4, 0xd8e0e8); P.rect(27.5, 15 + bob, 1, 1.4, 0xd8e0e8); P.rect(30, 15 + bob, 1, 1.4, 0xd8e0e8);
  P.rect(19, 0 + bob, 3, 6, rc.accent); P.rect(34, 0 + bob, 3, 6, rc.accent); P.rect(26.5, -1 + bob + 1, 3, 4, rc.accent);
  P.dot(19, 0 + bob, 0xffffff); P.dot(34, 0 + bob, 0xffffff);
}

const SHAPES: Record<SpriteShape, (P: Painter, rc: SpriteRecipe, f: number, atk: boolean) => void> = {
  humanoid: drawHumanoid, blob: drawBlob, bug: drawBug, brute: drawBrute, robot: drawRobot,
  ghost: drawGhost, eyeball: drawEyeball, beast: drawBeast, bomb: drawBomb, golem: drawGolem,
};

export function renderSpriteBuf(rc: SpriteRecipe, f: number, atk: boolean): PixBuf {
  const nat = NATIVE[rc.shape] ?? NATIVE.blob;
  const S = Math.max(10, Math.round(nat.S * (rc.scale || 1)));
  const u = S / nat.S;
  const b = new PixBuf(S, S);
  (SHAPES[rc.shape] ?? drawBlob)(new Painter(b, u), rc, f, atk);
  outline(b);
  return b;
}

export interface SpriteSet {
  frames: HTMLCanvasElement[];     // 0..3 walk, 4 attack
  flash: HTMLCanvasElement[];
  S: number; foot: number; fo: number; r: number; float: number;
}
const spriteCache = new Map<string, SpriteSet>();
const recipeKey = (rc: SpriteRecipe) =>
  [rc.shape, px(rc.primary), px(rc.secondary), px(rc.accent), rc.scale, rc.glow !== undefined ? px(rc.glow) : '-', rc.hat ?? '', rc.cloak !== undefined ? px(rc.cloak) : '-', rc.weaponStyle ?? ''].join('|');

export function getSpriteSet(rc: SpriteRecipe): SpriteSet {
  const key = recipeKey(rc);
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const nat = NATIVE[rc.shape] ?? NATIVE.blob;
  const frames: HTMLCanvasElement[] = [], flash: HTMLCanvasElement[] = [];
  let S = 0;
  for (let i = 0; i < 5; i++) {
    const b = renderSpriteBuf(rc, i % 4, i === 4);
    S = b.w;
    frames.push(b.toCanvas());
    flash.push(flashBuf(b).toCanvas());
  }
  const u = S / nat.S;
  const set: SpriteSet = {
    frames, flash, S, foot: Math.round(nat.foot * u), fo: Math.round(S * 0.2),
    r: Math.max(5, Math.round(S * (rc.shape === 'golem' ? 0.27 : 0.25))), float: Math.round(nat.float * u),
  };
  spriteCache.set(key, set);
  return set;
}

const tintCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();
/** Cached tinted copy (frozen = icy blue, enraged = red, burn = orange). */
export function tintCanvas(src: HTMLCanvasElement, color: number, amt: number): HTMLCanvasElement {
  let m = tintCache.get(src);
  if (!m) { m = new Map(); tintCache.set(src, m); }
  const key = color + ':' + amt;
  const hit = m.get(key);
  if (hit) return hit;
  const out = makeCanvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, src.width, src.height);
  const [tr, tg, tb] = rgb(color);
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 0) continue;
    img.data[i] += (tr - img.data[i]) * amt;
    img.data[i + 1] += (tg - img.data[i + 1]) * amt;
    img.data[i + 2] += (tb - img.data[i + 2]) * amt;
  }
  ctx.putImageData(img, 0, 0);
  m.set(key, out);
  return out;
}

// ── weapons ──────────────────────────────────────────────────────────────────
export const WEAPON_W = 24, WEAPON_H = 14, WEAPON_GRIP = { x: 5, y: 7 };

export function renderWeaponBuf(def: WeaponDef): { buf: PixBuf; tip: number } {
  const b = new PixBuf(WEAPON_W, WEAPON_H);
  const P = new Painter(b, 1);
  const pr = ramp(def.look.primary), sc = ramp(def.look.secondary), ac = px(def.look.accent);
  const acr = ramp(ac);
  let tip = 21;
  const y = 1; // vertical offset so the barrel line sits at row ~7
  switch (def.archetype) {
    case 'bullet':
      P.box(3, 7 + y, 4, 5, sc, 1); P.box(4, 4 + y, 12, 4, pr, 1); P.box(15, 5 + y, 5, 2, ramp(0x30353f), 0);
      P.rect(13, 3 + y, 2, 1, ac); P.rect(6, 5 + y, 5, 1, ac); tip = 20; break;
    case 'shotgun':
      P.box(0, 5 + y, 7, 5, sc, 1); P.box(6, 4 + y, 6, 5, pr, 1); P.box(7, 9 + y, 8, 3, sc, 1);
      P.box(11, 4 + y, 12, 2, ramp(0x2c3038), 0); P.box(11, 6 + y, 10, 2, ramp(0x3a3f4a), 0); P.rect(22, 3 + y, 1, 1, ac); tip = 23; break;
    case 'burst':
      P.box(3, 4 + y, 14, 5, pr, 1); P.box(8, 9 + y, 3, 4, sc, 0); P.box(17, 5 + y, 6, 3, ramp(0x2c3038), 0);
      P.rect(6, 5.6 + y, 9, 1, ac); P.box(0, 5 + y, 4, 4, sc, 1); P.rect(10, 3 + y, 3, 1, acr.hi); tip = 23; break;
    case 'melee_arc':
      P.box(0, 6 + y, 6, 3, sc, 1); P.rect(6, 4 + y, 2, 7, ac);
      P.box(8, 5.4 + y, 14, 3, pr, 0); P.rect(8, 5.4 + y, 14, 1, pr.spec); P.rect(22, 6.4 + y, 1, 1, pr.hi); tip = 23; break;
    case 'boomerang':
      P.line(14, 2 + y, 8, 7 + y, def.look.primary, 3); P.line(8, 7 + y, 14, 12 + y, def.look.primary, 3);
      P.line(14, 2 + y, 8, 7 + y, ac, 1); P.line(8, 7 + y, 14, 12 + y, ac, 1);
      P.ell(8.5, 7.4 + y, 2, 2, acr, true); tip = 15; break;
    case 'laser':
      P.box(0, 6 + y, 5, 5, sc, 1); P.box(4, 5 + y, 15, 4, pr, 1);
      for (const cx of [7, 10, 13]) P.rect(cx, 3 + y, 1, 8, ac);
      P.box(19, 5.4 + y, 4, 3, acr, 0); P.dot(22, 6 + y, 0xffffff); tip = 23; break;
    case 'lob_aoe':
      P.box(2, 4 + y, 16, 6, pr, 2); P.box(17, 2.6 + y, 5, 9, ramp(0x30353f), 1); P.rect(18, 5 + y, 3, 4, 0x0e0a18);
      P.box(7, 10 + y, 3, 3, sc, 0); P.rect(5, 4 + y, 1, 6, ac); P.rect(12, 4 + y, 1, 6, ac); tip = 22; break;
    case 'chain_lightning':
      P.box(0, 7 + y, 9, 3, sc, 1); P.box(8, 5 + y, 3, 7, pr, 1);
      P.ell(14.5, 7.6 + y, 4, 4, acr, true); P.rect(18, 3 + y, 4, 1, ac); P.rect(18, 11 + y, 4, 1, ac); P.rect(21, 2 + y, 1, 2, 0xffffff); P.rect(21, 11 + y, 1, 2, 0xffffff); tip = 22; break;
    case 'orbit':
      P.box(2, 6 + y, 6, 3, sc, 1); P.ell(13.5, 7.6 + y, 5.5, 5.5, pr, true);
      P.ell(13.5, 7.6 + y, 2.6, 2.6, acr, true);
      P.rect(19, 7 + y, 3, 1, pr.spec); P.rect(13, 1.4 + y, 1, 3, pr.spec); P.rect(13, 11.4 + y, 1, 3, pr.spec); tip = 19; break;
    case 'mine':
      P.box(1, 7 + y, 5, 3, sc, 1); P.box(4, 8 + y, 12, 4, sc, 1);
      P.ell(11, 6 + y, 5, 3, pr, true); P.rect(10, 4 + y, 2, 2, ac); P.dot(10, 4 + y, 0xffffff); tip = 17; break;
    case 'flamethrower':
      P.box(0, 3 + y, 7, 9, pr, 2); P.rect(1, 6 + y, 5, 1, ac); P.box(6, 8 + y, 4, 3, sc, 0);
      P.box(8, 5.4 + y, 12, 3, ramp(0x30353f), 0); P.box(19, 4 + y, 4, 5, ramp(0x454a56), 0); P.rect(22, 5.5 + y, 2, 2, ac); tip = 23; break;
    case 'drone_summon':
      P.box(2, 6 + y, 14, 6, pr, 2); P.rect(4, 7.4 + y, 7, 3, 0x0e0a18); P.rect(5, 8 + y, 5, 1, ac);
      P.rect(14, 1 + y, 1, 6, sc.base); P.ell(14.5, 1 + y, 1.6, 1.6, acr, true); P.rect(12, 8 + y, 3, 2, acr.base); tip = 17; break;
    default:
      P.box(2, 5 + y, 16, 4, pr, 1);
  }
  outline(b);
  return { buf: b, tip };
}

export interface WeaponSprite { canvas: HTMLCanvasElement; muzzle: number }
const weaponCache = new Map<string, WeaponSprite>();
export function getWeaponSprite(def: WeaponDef): WeaponSprite {
  const hit = weaponCache.get(def.id);
  if (hit) return hit;
  const { buf, tip } = renderWeaponBuf(def);
  const s = { canvas: buf.toCanvas(), muzzle: tip - WEAPON_GRIP.x + 1 };
  weaponCache.set(def.id, s);
  return s;
}
const iconCache = new Map<string, string>();
export function weaponIconURL(def: WeaponDef): string {
  const hit = iconCache.get(def.id);
  if (hit) return hit;
  const url = getWeaponSprite(def).canvas.toDataURL();
  iconCache.set(def.id, url);
  return url;
}
const heroIconCache = new Map<string, string>();
/** Data-URL of a recipe's idle frame (for DOM cards, codex, title). */
export function spriteURL(rc: SpriteRecipe, frame = 0): string {
  const key = recipeKey(rc) + '#' + frame;
  const hit = heroIconCache.get(key);
  if (hit) return hit;
  const url = getSpriteSet(rc).frames[frame].toDataURL();
  heroIconCache.set(key, url);
  return url;
}

// ── pickups & gems ───────────────────────────────────────────────────────────
export type PickupKind = 'gem1' | 'gem2' | 'gem3' | 'coin' | 'heal' | 'shield' | 'ammo' | 'crate' | 'crate_hit';

function diamond(P: Painter, cx: number, cy: number, hw: number, hh: number, col: ColorLike) {
  const rp = ramp(col);
  for (let j = -hh; j <= hh; j++) {
    const w = Math.round(hw * (1 - Math.abs(j) / (hh + 0.5)));
    for (let i = -w; i <= w; i++) {
      const k = i < -w * 0.2 && j <= 0 ? rp.hi : i >= 0 && j >= 0 ? rp.mid : j > 0 ? rp.base : rp.base;
      P.rect(cx + i, cy + j, 1, 1, k);
    }
  }
  P.dot(cx - Math.max(1, Math.round(hw * 0.4)), cy - Math.max(1, Math.round(hh * 0.4)), rp.spec);
}

export function renderPickupBuf(kind: PickupKind): PixBuf {
  const b = new PixBuf(kind.startsWith('crate') ? 20 : 14, kind.startsWith('crate') ? 20 : 14);
  const P = new Painter(b, 1);
  switch (kind) {
    case 'gem1': diamond(P, 7, 7, 3, 4, 0x35e07a); break;
    case 'gem2': diamond(P, 7, 7, 4, 5, 0x3ab8ff); break;
    case 'gem3': diamond(P, 7, 7, 5, 6, 0xd45bff); break;
    case 'coin': {
      P.ell(7, 7, 4.5, 4.5, ramp(0xffc83a), true); P.ell(7, 7, 2.6, 2.6, ramp(0xe0a020));
      P.rect(6.5, 5.2, 1, 3.6, 0xfff0a0); break;
    }
    case 'heal': {
      P.box(2, 3, 10, 9, ramp(0xe83a4a), 2); P.rect(6, 4.4, 2, 6, 0xffffff); P.rect(4, 6.4, 6, 2, 0xffffff); break;
    }
    case 'shield': {
      P.box(3, 2, 8, 7, ramp(0x3a8aff), 1); P.ell(7, 9, 4, 3.6, ramp(0x3a8aff)); P.rect(6.5, 3.6, 1, 6, 0xc8e8ff); P.rect(4.6, 5, 4.8, 1, 0xc8e8ff); break;
    }
    case 'ammo': {
      P.box(2, 6, 10, 6, ramp(0x6a7a3a), 1); P.rect(2, 8.4, 10, 1, 0xc8d060);
      for (const x of [3.4, 6.2, 9]) { P.box(x, 2, 2, 5, ramp(0xe8b84a), 0); P.rect(x, 2, 2, 1.4, 0xb06a2a); }
      break;
    }
    case 'crate': case 'crate_hit': {
      P.box(1, 3, 18, 16, ramp(0x8a5a32), 2);
      P.rect(1, 9, 18, 1, 0x4a2c18); P.rect(1, 14, 18, 1, 0x4a2c18);
      P.rect(2, 4, 2, 14, 0x5a3a20); P.rect(16, 4, 2, 14, 0x5a3a20);
      P.rect(8, 6, 4, 4, 0xffd24a); P.rect(9, 7, 2, 2, 0x4a2c18);
      P.dot(3, 5, 0xffe0a0); P.dot(16, 5, 0xffe0a0);
      break;
    }
  }
  outline(b);
  return kind === 'crate_hit' ? flashBuf(b) : b;
}
const pickupCache = new Map<string, HTMLCanvasElement>();
export function getPickupSprite(kind: PickupKind): HTMLCanvasElement {
  let c = pickupCache.get(kind);
  if (!c) { c = renderPickupBuf(kind).toCanvas(); pickupCache.set(kind, c); }
  return c;
}

// ── props ────────────────────────────────────────────────────────────────────
export interface PropSprite { canvas: HTMLCanvasElement; w: number; h: number; r: number; glow?: number; glowY: number }

export function renderPropBuf(kind: PropKind, sp: PropSpawn, seed = 1): { buf: PixBuf; r: number; glowY: number } {
  const sc = sp.scale ?? 1;
  const rnd = mulberry32(seed);
  const pr = ramp(sp.primary), se = ramp(sp.secondary), ac = px(sp.accent);
  const dims: Record<PropKind, [number, number]> = {
    rock: [24, 18], pillar: [18, 38], crate: [24, 24], barrel: [16, 22], lamp: [12, 34],
    crystal: [18, 30], bush: [22, 14], rubble: [18, 9], console: [20, 22],
  };
  const [bw, bh] = dims[kind];
  const W = Math.round(bw * sc), H = Math.round(bh * sc);
  const b = new PixBuf(W, H);
  const P = new Painter(b, sc);
  let r = 7, glowY = 6;
  switch (kind) {
    case 'rock':
      P.ell(12, 11, 10, 6.6, se, true); P.ell(10, 9.6, 8, 5.6, pr, true); P.ell(17, 12, 5, 4, pr);
      P.dot(8, 6, ac); P.dot(9, 5.4, ac); P.dot(13, 6.4, ac); P.rect(11, 4.6, 3, 1, mix(ac, 0x000000, 0.4));
      r = 9; break;
    case 'pillar':
      P.box(2, 28, 14, 8, se, 1); P.box(3, 8, 12, 22, pr, 1);
      P.rect(3, 6, 4, 3, pr.base); P.rect(10, 4, 5, 5, pr.base); P.rect(7, 7, 3, 2, pr.mid);
      P.line(6, 12, 9, 18, se.deep, 1); P.line(9, 18, 7, 24, se.deep, 1);
      P.rect(10, 14, 2, 8, ac); P.rect(10, 14, 2, 1, 0xffffff);
      P.rect(3, 30, 3, 1, mix(ac, 0x1a4a30, 0.4)); P.rect(12, 26, 3, 2, mix(ac, 0x1a4a30, 0.5));
      r = 8; glowY = 18; break;
    case 'crate':
      P.box(1, 3, 22, 20, pr, 2); P.rect(1, 12, 22, 1, se.deep); P.rect(1, 18, 22, 1, se.deep);
      P.rect(2, 4, 3, 18, se.base); P.rect(19, 4, 3, 18, se.base);
      for (let i = 0; i < 4; i++) P.rect(8 + i * 3, 6, 2, 3, i % 2 ? 0x16120c : ac);
      P.dot(3, 5, pr.spec); r = 10; break;
    case 'barrel':
      P.box(2, 3, 12, 18, pr, 3); P.rect(2, 7, 12, 1, se.deep); P.rect(2, 16, 12, 1, se.deep);
      P.rect(5, 10, 6, 4, ac); P.rect(6, 11, 4, 2, 0x16120c); P.ell(8, 3.4, 5.4, 1.8, se, true); r = 7; break;
    case 'lamp':
      P.box(3, 30, 6, 4, se, 1); P.box(5, 8, 2, 23, pr, 0); P.box(1, 3, 10, 5, pr, 1);
      P.rect(2, 7, 8, 2, ac); P.rect(3, 8, 6, 1, 0xffffff); r = 3; glowY = 9; break;
    case 'crystal':
      for (const [cx, hw, top, col] of [[9, 5, 2, pr], [4, 3, 11, se], [14, 3.4, 13, se]] as const) {
        for (let y = top; y < 28; y++) {
          const t = y - top, w = Math.min(hw, 1 + t * 0.7) * (y > 24 ? 0.7 : 1);
          for (let x = -Math.round(w); x <= Math.round(w); x++) {
            const k = x < -w * 0.3 ? col.hi : x > w * 0.3 ? col.mid : col.base;
            P.rect(cx + x, y, 1, 1, k);
          }
        }
        P.rect(cx - 1, top + 3, 1, 5, col.spec);
      }
      P.dot(9, 3, 0xffffff); r = 7; glowY = 14; break;
    case 'bush':
      P.ell(6, 9, 5, 4, se, true); P.ell(15, 9, 5.4, 4.2, se, true); P.ell(10.5, 7, 6.4, 5, pr, true);
      for (let i = 0; i < 5; i++) P.dot(4 + rnd() * 14, 4 + rnd() * 6, ac);
      r = 5; break;
    case 'rubble':
      P.ell(5, 5.6, 4, 2.8, se, true); P.ell(11, 5, 3.4, 2.6, pr, true); P.ell(14, 6.6, 2.4, 1.8, se);
      P.dot(10, 3.4, ac); r = 4; break;
    case 'console':
      P.box(2, 10, 16, 11, se, 1); P.box(3, 2, 14, 10, pr, 2); P.rect(5, 4, 10, 6, 0x08141a);
      P.rect(6, 5, 8, 1, ac); P.rect(6, 7, 5, 1, mix(ac, 0xffffff, 0.3)); P.rect(6, 9, 7, 1, mix(ac, 0x000000, 0.35));
      P.rect(4, 13, 12, 2, pr.deep); P.dot(5, 13, ac); P.dot(8, 13, 0xff4a5a); r = 8; glowY = 6; break;
  }
  outline(b);
  return { buf: b, r: Math.round(r * sc), glowY: Math.round(glowY * sc) };
}

const propCache = new Map<string, PropSprite>();
export function getPropSprite(sp: PropSpawn, variant = 0): PropSprite {
  const key = [sp.kind, px(sp.primary), px(sp.secondary), px(sp.accent), sp.scale ?? 1, variant].join('|');
  const hit = propCache.get(key);
  if (hit) return hit;
  const { buf, r, glowY } = renderPropBuf(sp.kind, sp, 17 + variant * 31);
  const out: PropSprite = {
    canvas: buf.toCanvas(), w: buf.w, h: buf.h, r, glowY,
    glow: sp.kind === 'lamp' || sp.kind === 'crystal' || sp.kind === 'console' ? px(sp.accent) : undefined,
  };
  propCache.set(key, out);
  return out;
}

// ── ground tiles ─────────────────────────────────────────────────────────────
export const TILE = 32;
export function renderGroundBuf(style: GroundStyle, a: ColorLike, bcol: ColorLike, accent: ColorLike, variant: number): PixBuf {
  const b = new PixBuf(TILE, TILE);
  const rnd = mulberry32(1000 + variant * 77 + style.length * 13);
  const ca = px(a), cb = px(bcol), ac = px(accent);
  const base = mix(ca, cb, 0.35 + (variant % 4) * 0.12);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const n = rnd();
    let c = n < 0.08 ? mix(base, 0x000000, 0.14) : n > 0.94 ? mix(base, 0xffffff, 0.06) : base;
    if (style === 'void' || style === 'plates') c = n < 0.04 ? mix(base, ac, 0.06) : c;
    b.set(x, y, pack(c));
  }
  const dotc = (x: number, y: number, c: number) => b.set(x, y, pack(c));
  if (style === 'plates') {
    const hi = mix(base, 0xffffff, 0.09), lo = mix(base, 0x000000, 0.42);
    for (let i = 0; i < TILE; i++) {
      dotc(i, 0, hi); dotc(0, i, hi); dotc(i, TILE - 1, lo); dotc(TILE - 1, i, lo);
      dotc(i, TILE - 2, mix(base, 0x000000, 0.18)); dotc(TILE - 2, i, mix(base, 0x000000, 0.18));
    }
    if (variant === 4 || variant === 5) { // cracks
      let x = 6 + Math.floor(rnd() * 18), y = 2;
      for (let k = 0; k < 22; k++) { dotc(x, y, lo); if (rnd() < 0.3) dotc(x + 1, y, mix(base, 0x000000, 0.3)); y++; x += Math.floor(rnd() * 3) - 1; if (y > 29) break; }
    }
    if (variant === 6) { // neon seam
      for (let i = 2; i < TILE - 2; i++) { dotc(i, TILE - 3, mix(base, ac, 0.75)); dotc(i, TILE - 4, mix(base, ac, 0.22)); }
      dotc(2, TILE - 3, 0xffffff);
    }
    if (variant === 7) { // moss + rivets
      for (let k = 0; k < 26; k++) dotc(1 + Math.floor(rnd() * 8), 1 + Math.floor(rnd() * 8), mix(base, 0x2fd08a, 0.28 + rnd() * 0.2));
      for (const [x, y] of [[3, 3], [28, 3], [3, 28], [28, 28]]) { dotc(x, y, hi); dotc(x + 1, y, lo); dotc(x, y + 1, lo); }
    }
    if (variant === 3) { // puddle
      for (let y = 11; y < 21; y++) for (let x = 8; x < 25; x++) {
        const nx = (x - 16) / 8.5, ny = (y - 16) / 4.8;
        if (nx * nx + ny * ny < 1) dotc(x, y, mix(base, ac, 0.1 + (ny < -0.4 ? 0.1 : 0)));
      }
      dotc(12, 14, mix(base, 0xffffff, 0.35)); dotc(13, 14, mix(base, 0xffffff, 0.25));
    }
  } else if (style === 'grass') {
    for (let k = 0; k < 14; k++) { const x = 1 + Math.floor(rnd() * 29), y = 2 + Math.floor(rnd() * 28); dotc(x, y, mix(base, 0x000000, 0.3)); dotc(x + 1, y - 1, mix(base, ac, 0.3)); dotc(x - 1, y - 1, mix(base, ac, 0.3)); }
  } else if (style === 'sand') {
    for (let k = 0; k < 4; k++) { const y = 4 + k * 8 + Math.floor(rnd() * 3); const o = Math.floor(rnd() * 8); for (let x = 0; x < TILE; x++) dotc(x, y + Math.round(Math.sin((x + o) * 0.35) * 1.4), mix(base, 0x000000, 0.12)); }
  } else if (style === 'snow') {
    for (let k = 0; k < 8; k++) dotc(Math.floor(rnd() * 32), Math.floor(rnd() * 32), 0xffffff);
    for (let k = 0; k < 10; k++) dotc(Math.floor(rnd() * 32), Math.floor(rnd() * 32), mix(base, 0x5a78c8, 0.3));
  } else if (style === 'cobble') {
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      const ox = col * 8 + (row % 2) * 4, oy = row * 8;
      for (let i = 0; i < 8; i++) { dotc((ox + i) % TILE, oy, mix(base, 0x000000, 0.35)); dotc((ox + 7) % TILE, oy + i, mix(base, 0x000000, 0.35)); dotc((ox + i) % TILE, oy + 1, mix(base, 0xffffff, 0.06)); }
    }
  } else { // void
    for (let k = 0; k < 3; k++) dotc(Math.floor(rnd() * 32), Math.floor(rnd() * 32), mix(base, ac, 0.6));
    if (variant % 3 === 0) for (let i = 0; i < TILE; i++) { dotc(i, 15, mix(base, ac, 0.1)); dotc(15, i, mix(base, ac, 0.1)); }
  }
  return b;
}
const groundCache = new Map<string, HTMLCanvasElement[]>();
export function getGroundTiles(style: GroundStyle, a: ColorLike, bcol: ColorLike, accent: ColorLike): HTMLCanvasElement[] {
  const key = [style, px(a), px(bcol), px(accent)].join('|');
  let t = groundCache.get(key);
  if (!t) { t = Array.from({ length: 8 }, (_, i) => renderGroundBuf(style, a, bcol, accent, i).toCanvas()); groundCache.set(key, t); }
  return t;
}
/** weighted variant pick: mostly plain tiles, rare detail tiles */
export function tileVariant(ix: number, iy: number): number {
  const h = hash2(ix, iy, 9);
  if (h < 0.58) return Math.floor(h * 6.9) % 3;
  if (h < 0.72) return 4 + (h < 0.65 ? 0 : 1);
  if (h < 0.8) return 6;
  if (h < 0.88) return 7;
  if (h < 0.93) return 3;
  return Math.floor(h * 100) % 3;
}

// ── glows, shadows, vignette ─────────────────────────────────────────────────
const glowCache = new Map<string, HTMLCanvasElement>();
/** Stepped (pixel-crisp) radial glow; draw with globalCompositeOperation='lighter'. */
export function getGlow(color: ColorLike, radius: number): HTMLCanvasElement {
  const r = Math.max(3, Math.round(radius));
  const key = px(color) + ':' + r;
  let c = glowCache.get(key);
  if (c) return c;
  const size = r * 2 + 1;
  const b = new PixBuf(size, size);
  const [cr, cg, cb] = rgb(color);
  const steps = [0.09, 0.14, 0.22, 0.34];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d >= 1) continue;
    const k = Math.min(steps.length - 1, Math.floor((1 - d) * steps.length));
    b.set(x, y, pack(fromRgb(cr, cg, cb), Math.round(steps[k] * 255)));
  }
  c = b.toCanvas();
  glowCache.set(key, c);
  return c;
}

const shadowCache = new Map<number, HTMLCanvasElement>();
export function getShadow(w: number): HTMLCanvasElement {
  const W = Math.max(4, Math.round(w));
  let c = shadowCache.get(W);
  if (c) return c;
  const H = Math.max(3, Math.round(W * 0.42));
  const b = new PixBuf(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x + 0.5 - W / 2) / (W / 2), ny = (y + 0.5 - H / 2) / (H / 2);
    const d = nx * nx + ny * ny;
    if (d <= 1) b.set(x, y, pack(0x05060c, d < 0.5 ? 120 : 78));
  }
  c = b.toCanvas();
  shadowCache.set(W, c);
  return c;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function getVignette(w: number, h: number, strength: number, tint: ColorLike): HTMLCanvasElement {
  const b = new PixBuf(w, h);
  const [tr, tg, tb] = rgb(mix(tint, 0x000000, 0.75));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = (x + 0.5) / w * 2 - 1, ny = (y + 0.5) / h * 2 - 1;
    const d = Math.sqrt(nx * nx * 0.8 + ny * ny * 1.1);
    const t = Math.max(0, Math.min(1, (d - 0.62) / 0.8));
    const level = t * t * strength * 4.4; // 0..~4 steps
    const thr = BAYER[(y & 3) * 4 + (x & 3)] / 16;
    const steps = Math.floor(level) + (level - Math.floor(level) > thr ? 1 : 0);
    if (steps > 0) b.set(x, y, pack(fromRgb(tr, tg, tb), Math.min(215, steps * 44)));
  }
  return b.toCanvas();
}
