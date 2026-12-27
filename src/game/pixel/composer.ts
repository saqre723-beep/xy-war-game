// ─────────────────────────────────────────────────────────────────────────────
// Procedural Pixel Composer — every sprite is generated at runtime from compact
// recipes, cached in offscreen canvases. All coordinates are rounded to whole
// pixels; shading is 5-stop cel ramps with auto tinted 1px outlines.
// Pure buffer renderers (render*Buf) have no DOM dependency (testable in Node).
// ─────────────────────────────────────────────────────────────────────────────
import type { ColorLike, GroundStyle, PropKind, PropSpawn, SpriteRecipe, SpriteShape, WeaponDef, WeaponShape } from '../types';
import { mix, pack, px, ramp, rgb, fromRgb, type Ramp } from './palette';
import { drawShinobi, hasShinobiArt, SHINOBI_SIZE } from './shinobiArt';
import { renderTacticalWeapon } from './weaponArt';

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
export class Painter {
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
  dragon: { S: 40, foot: 35, float: 4 },
  croc: { S: 34, foot: 29, float: 0 },
  lion: { S: 32, foot: 28, float: 0 },
  snake: { S: 26, foot: 23, float: 0 },
  scorpion: { S: 30, foot: 26, float: 0 },
  spider: { S: 26, foot: 22, float: 0 },
  bat: { S: 26, foot: 21, float: 6 },
  turtle: { S: 28, foot: 24, float: 0 },
  skeleton: { S: 28, foot: 26, float: 0 },
  bird: { S: 28, foot: 22, float: 6 },
  mimic: { S: 26, foot: 23, float: 0 },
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

// ── 11 new creature shapes ───────────────────────────────────────────────────
function drawDragon(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), ac = ramp(rc.accent);
  const gl = rc.glow ?? rc.accent;
  const flap = [0, -3, -1, 2][f] ?? 0;
  const bob = [0, -1, 0, 1][f] ?? 0;
  // curved spiked tail
  P.line(12, 26 + bob, 5, 29 + bob, rp.mid, 2.2);
  P.line(5, 29 + bob, 2, 24 + bob, rp.base, 1.6);
  P.rect(1, 22 + bob, 2.6, 2.6, rc.accent); P.dot(1, 22 + bob, 0xffffff);
  // rear wing
  P.ell(10, 13 + flap + bob, 6, 7.5, sc);
  P.line(14, 18 + bob, 4, 7 + flap + bob, rp.hi, 1.4);
  P.line(11, 15 + bob, 5, 14 + flap + bob, rp.deep, 1);
  // main wing
  P.ell(18, 12 + flap + bob, 7.5, 6.2, sc, true);
  P.line(19, 17 + bob, 10, 4 + flap + bob, rp.spec, 1.5);
  P.line(14, 10 + flap + bob, 12, 16 + flap + bob, rp.deep, 1);
  P.line(18, 9 + flap + bob, 18, 17 + flap + bob, rp.deep, 1);
  P.dot(10, 4 + flap + bob, rc.accent);
  // legs + claws
  const lL = f === 1 ? 2 : 0, lR = f === 3 ? 2 : 0;
  P.box(13, 27 + bob, 4, 6 - lL, rp, 1); P.box(21, 27 + bob, 4, 6 - lR, rp, 1);
  P.rect(14, 33 - lL + bob, 4, 1.5, ac.base); P.rect(22, 33 - lR + bob, 4, 1.5, ac.base);
  // torso & plated belly
  P.ell(18.5, 24 + bob, 8.2, 6.4, rp, true);
  P.ell(20.5, 26.2 + bob, 5, 3.4, ac, true);
  // dorsal spines
  P.rect(12, 18 + bob, 1.6, 2.2, rc.accent); P.rect(16, 17 + bob, 1.6, 2.2, rc.accent);
  // neck & horned head
  P.box(23, 14 + bob, 6, 9, rp, 2);
  P.ell(28.5, 12.5 + bob, 5.4, 4.4, rp, true);
  P.box(29, 12 + bob, 7.5, 3.4, rp, 1);
  // horns
  P.line(25, 9 + bob, 22, 4 + bob, rc.accent, 1.4);
  P.line(28, 9 + bob, 26, 5 + bob, rc.accent, 1.2);
  // eye
  P.rect(28, 11 + bob, 2.4, 2, gl); P.dot(28, 11 + bob, 0xffffff);
  // jaw + fire breath on atk
  if (atk) {
    P.box(29, 15.8 + bob, 6.5, 2, sc, 0);
    P.rect(31, 14.8 + bob, 1, 1.2, 0xffffff); P.rect(33, 14.8 + bob, 1, 1.2, 0xffffff);
    P.rect(35, 14 + bob, 3, 2.5, gl); P.dot(37, 14.5 + bob, 0xffffff);
  } else {
    P.rect(30, 14.6 + bob, 5.5, 1, DARK); P.dot(34, 14.8 + bob, 0xffffff);
  }
}

function drawCroc(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x101812, 0.45));
  const wag = [0, 1.5, 0, -1.5][f] ?? 0;
  const g1 = f % 2 === 0 ? 1 : -1;
  // serrated tail
  P.line(12, 21, 2, 20 + wag, rp.mid, 3.4);
  P.line(4, 20 + wag, 1, 19.5 + wag, rp.deep, 2);
  P.rect(5, 17 + wag, 2, 2, rc.accent); P.rect(9, 16.5, 2, 2, rc.accent);
  // stubby legs
  P.box(10, 23, 3.6, 5 + g1 * 0.5, dk, 1); P.box(19, 23, 3.6, 5 - g1 * 0.5, dk, 1);
  P.rect(11, 27 + g1 * 0.5, 3, 1.4, rc.accent); P.rect(20, 27 - g1 * 0.5, 3, 1.4, rc.accent);
  // flat armored body + ridges
  P.ell(16, 20.5, 8.6, 4.4, rp, true);
  P.ell(16, 23.2, 6.8, 1.8, sc);
  for (let i = 0; i < 4; i++) P.rect(11 + i * 2.8, 15.2 + (i % 2) * 0.6, 2, 2, sc.deep);
  // head & long jaws
  P.ell(22.5, 18.5, 4.6, 3.8, rp, true);
  if (atk) {
    P.line(24, 17.6, 31, 14.5, rp.base, 2.2);
    P.line(24, 20.4, 31, 22.8, sc.base, 2);
    P.rect(26, 17.2, 1.2, 1.6, 0xffffff); P.rect(28.5, 16, 1.2, 1.6, 0xffffff);
    P.rect(27, 20.4, 1.2, 1.4, 0xffffff); P.rect(29.5, 21.2, 1.2, 1.4, 0xffffff);
    P.rect(25, 18.6, 4, 2.2, DARK);
  } else {
    P.box(24, 17.4, 8, 2.6, rp, 0);
    P.box(24, 20, 7.6, 1.8, sc, 0);
    for (let x = 25; x < 31; x += 2) P.dot(x, 19.8, 0xffffff);
    P.dot(30.5, 17.6, DARK);
  }
  // predatory raised eye
  P.rect(21.5, 14.2, 3, 2.6, rp.hi);
  P.rect(22.2, 14.8, 2, 1.6, rc.glow ?? rc.accent); P.dot(23, 14.8, DARK);
}

function drawLion(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary), dk = ramp(mix(rc.primary, 0x1e140c, 0.42));
  const gait = [[0, 2], [2, 0], [0, 2], [2, 0]][f] ?? [0, 0];
  // tufted tail
  P.line(6, 17, 2.5, 12 + (f % 2), rp.mid, 1.4);
  P.ell(2.6, 11.2 + (f % 2), 2, 1.8, sc, true);
  // legs
  P.box(7, 20, 3.2, 7 - gait[0], dk, 1); P.box(10.5, 20, 3, 7 - gait[1], rp, 1);
  P.box(16.5, 20, 3.2, 7 - gait[1], dk, 1); P.box(20, 20, 3, 7 - gait[0], rp, 1);
  // muscular torso
  P.ell(13.8, 17.6, 8.6, 5.4, rp, true);
  // iconic shaggy mane
  P.ell(21.4, 14.2, 6.4, 6.6, sc, true);
  P.rect(17, 8, 2, 2.4, sc.hi); P.rect(20.5, 6.8, 2.4, 2.4, sc.hi); P.rect(24, 8.2, 2, 2.2, sc.base);
  P.rect(15.5, 14, 2, 2.6, sc.mid);
  // ears & face
  P.ell(19.5, 9.2, 1.8, 1.6, rp); P.ell(24.5, 9.2, 1.8, 1.6, rp);
  P.ell(23.5, 14.2, 4.4, 4, rp, true);
  P.ell(26.6, 15.8, 2.2, 1.8, ramp(mix(rc.primary, 0xffffff, 0.25)));
  P.dot(27.6, 14.8, DARK);
  // fierce eye
  P.rect(22.4, 12.6, 2.2, 1.8, rc.glow ?? rc.accent); P.dot(23.6, 12.8, DARK);
  // roaring jaw
  if (atk) {
    P.rect(25, 16.6, 3.4, 2.6, DARK);
    P.dot(25.6, 16.6, 0xffffff); P.dot(27.4, 16.6, 0xffffff);
  } else {
    P.rect(25.5, 16.8, 2.4, 1, DARK);
  }
}

function drawSnake(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const sw = [0, 1, 0, -1][f] ?? 0;
  // coiled base
  P.ell(11.5, 19.6, 8.4, 3.2, rp, true);
  P.ell(11.5, 17, 6.4, 2.8, rp, true);
  P.ell(11.5, 17.6, 4.2, 1.4, sc);
  P.rect(19, 19.2, 3, 1.6, rp.mid); P.dot(22, 18.8, rc.accent);
  // upright neck
  P.box(10 + sw * 0.4, 8, 4.6, 9, rp, 1);
  // flared cobra hood
  P.ell(12 + sw * 0.6, 10, 6.4, 4.6, sc, true);
  P.dot(8 + sw * 0.6, 9.6, rc.accent); P.dot(15.6 + sw * 0.6, 9.6, rc.accent);
  // head
  P.box(10 + sw * 0.6, 4.6, 7.6, 4.6, rp, 2);
  P.rect(14.6 + sw * 0.6, 5.6, 2, 1.6, rc.glow ?? rc.accent); P.dot(15.6 + sw * 0.6, 5.6, DARK);
  // tongue & fangs
  const tx = 17.8 + sw * 0.6;
  if (atk || f === 1) {
    P.line(tx, 7.6, tx + 3.4, 7.6, 0xff4a6a, 1);
    P.dot(tx + 4, 6.6, 0xff4a6a); P.dot(tx + 4, 8.6, 0xff4a6a);
  }
  P.dot(16.6 + sw * 0.6, 8.6, 0xffffff);
}

function drawScorpion(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const gl = rc.glow ?? rc.accent;
  // 4 pairs of skittering legs
  for (let i = 0; i < 4; i++) {
    const x = 9 + i * 3.4, ph = (f + i) % 2 ? 1.5 : -1.5;
    P.line(x, 19, x + ph, 24.5, sc.deep, 1.1);
  }
  // arched venom tail
  const sway = [0, 1, 0, -1][f] ?? 0;
  P.ell(6.5, 16.5, 2.8, 2.8, rp, true);
  P.ell(4.8, 12, 2.5, 2.8, sc, true);
  P.ell(7 + sway * 0.4, 7.5, 2.6, 2.4, rp, true);
  P.ell(11.5 + sway * 0.5, 5.2, 2.6, 2.2, sc, true);
  // glowing stinger tip
  P.line(14 + sway * 0.5, 5.2, 17.5 + sway * 0.5, 6.6, gl, 1.6);
  P.dot(18 + sway * 0.5, 7, 0xffffff);
  // armored body
  P.ell(14.5, 17.8, 7.2, 4.2, rp, true);
  P.rect(11, 15, 1.4, 5, sc.deep); P.rect(14.5, 14.5, 1.4, 5.4, sc.deep); P.rect(18, 15.4, 1.4, 4.6, sc.deep);
  // eyes
  P.dot(19.6, 16.2, gl); P.dot(21, 16.6, gl);
  // twin pincers
  const py = atk ? -2.5 : 0;
  P.line(20, 17.5, 23, 13.5 + py, sc.base, 1.6);
  P.ell(25, 12.2 + py, 2.8, 2, rp, true); P.rect(25.6, 12 + py, 2.4, 1, DARK);
  P.line(20, 19.5, 23.5, 20.5 - py * 0.5, sc.base, 1.6);
  P.ell(25.5, 21 - py * 0.5, 2.8, 2, rp, true); P.rect(26, 20.6 - py * 0.5, 2.4, 1, DARK);
}

function drawSpider(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const gl = rc.glow ?? rc.accent;
  // 8 angled arachnid legs
  for (let i = 0; i < 4; i++) {
    const lift = (f + i) % 2 ? -1.4 : 1.2;
    const base = 9 + i * 2.6;
    const outX = 2 + i * 1.4;
    P.line(base, 12, outX, 7 + lift, sc.base, 1); P.line(outX, 7 + lift, Math.max(1, outX - 1.5), 14 + lift, sc.deep, 1);
    P.line(base + 2, 13, 24 - i * 1.2, 8 - lift, sc.base, 1); P.line(24 - i * 1.2, 8 - lift, Math.min(24, 24.5 - i * 0.8), 16 - lift, sc.deep, 1);
  }
  // big rear abdomen + hourglass/accent mark
  P.ell(8.6, 12.6, 6.2, 5.4, rp, true);
  P.rect(6.8, 10.6, 3.2, 1.6, rc.accent); P.rect(7.6, 12.2, 1.6, 1.4, rc.accent); P.rect(6.8, 13.6, 3.2, 1.4, rc.accent);
  // front head + glowing cluster eyes + fangs
  P.ell(16.6, 13.4, 4, 3.4, sc, true);
  P.dot(16, 12, gl); P.dot(18, 12, gl); P.dot(17, 13.2, gl); P.dot(19, 13.2, gl);
  if (atk) {
    P.line(18.6, 16, 20.6, 18.5, 0xffffff, 1.2); P.line(16.4, 16, 17.6, 18.5, 0xffffff, 1.2);
  } else {
    P.dot(18.2, 16.4, 0xffffff); P.dot(16.8, 16.4, 0xffffff);
  }
}

function drawBat(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const up = [0, -3.5, 1, -2][f] ?? 0;
  const wy = 11 + up;
  // wide scalloped wings
  P.ell(5.5, wy, 4.8, 3.8, sc, true);
  P.line(10, 12, 1.8, wy - 2.5, rp.hi, 1.2);
  P.ell(20.5, wy, 4.8, 3.8, sc, true);
  P.line(16, 12, 24.2, wy - 2.5, rp.hi, 1.2);
  // fuzzy body & pointed ears
  P.ell(13, 12.5, 4.8, 5, rp, true);
  P.line(10, 8.6, 9, 3.8, rp.base, 1.6); P.dot(9.4, 6.2, rc.accent);
  P.line(16, 8.6, 17, 3.8, rp.base, 1.6); P.dot(16.6, 6.2, rc.accent);
  // feet
  P.dot(11.4, 17.8, sc.mid); P.dot(14.6, 17.8, sc.mid);
  // glowing eyes + fangs
  P.rect(10.6, 10.6, 1.8, 1.8, rc.glow ?? rc.accent); P.rect(13.8, 10.6, 1.8, 1.8, rc.glow ?? rc.accent);
  if (atk) {
    P.rect(11, 13.6, 4, 2.2, DARK); P.dot(11.4, 13.6, 0xffffff); P.dot(14, 13.6, 0xffffff);
  } else {
    P.rect(11.6, 13.8, 2.8, 1, DARK); P.dot(11.6, 14.4, 0xffffff); P.dot(13.8, 14.4, 0xffffff);
  }
}

function drawTurtle(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const g1 = f % 2 === 0 ? 1 : -1;
  // tiny tail & 4 thick feet
  P.rect(2, 18.6, 3, 1.8, sc.mid);
  P.box(6.6, 18, 4.4, 4.6 + g1 * 0.5, sc, 1); P.box(14.6, 18, 4.4, 4.6 - g1 * 0.5, sc, 1);
  // thick shell dome + hex ridge markings
  P.ell(12, 14, 9.2, 7.2, rp, true);
  P.box(4, 17.6, 16, 2.8, sc, 1);
  P.line(7, 10, 17, 10, rp.deep, 1);
  P.line(12, 7, 12, 17, rp.deep, 1);
  P.line(7.5, 11, 9.5, 17, rp.deep, 1); P.line(16.5, 11, 14.5, 17, rp.deep, 1);
  // glowing shell gem/cracks
  P.rect(10.8, 11.4, 2.4, 2.4, rc.accent); P.dot(10.8, 11.4, 0xffffff);
  P.dot(7.4, 14, rc.accent); P.dot(16.4, 14, rc.accent);
  // tough head poking out right
  const hx = atk ? 23.2 : 21.5;
  P.box(18.5, 15.6, hx - 18.5 + 3, 3.8, sc, 1);
  P.ell(hx, 15.4, 3.4, 3, sc, true);
  P.rect(hx + 0.6, 14.2, 1.6, 1.4, rc.glow ?? rc.accent);
  if (atk) P.rect(hx + 1.6, 16.4, 2.4, 1.4, DARK);
}

function drawSkeleton(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const bn = ramp(rc.primary), sc = ramp(rc.secondary);
  const gl = rc.glow ?? rc.accent;
  const bob = [0, -1, 0, -1][f] ?? 0;
  const lL = f === 1 ? 2 : 0, lR = f === 3 ? 2 : 0;
  // bony legs
  P.line(11, 19, 10, 25 - lL, bn.base, 1.6); P.rect(9, 24.4 - lL, 3, 1.4, sc.base);
  P.line(15, 19, 16, 25 - lR, bn.base, 1.6); P.rect(15, 24.4 - lR, 3, 1.4, sc.base);
  // pelvis & spine + distinct ribcage
  P.rect(10.5, 18 + bob, 5, 2, bn.mid);
  P.rect(12.2, 11.6 + bob, 1.6, 7, bn.deep);
  for (let i = 0; i < 3; i++) P.rect(9.4, 12.6 + i * 2 + bob, 7.2, 1, bn.hi);
  // left arm
  P.line(9, 12.6 + bob, 6.4, 17.5 + bob, bn.base, 1.4);
  // weapon arm (rusty sword/bow limb)
  const ay = atk ? 8 : 13;
  P.line(17, 12.6 + bob, 20.5, ay + bob, bn.base, 1.4);
  P.line(21, ay + bob, 24.5, atk ? 13 + bob : 6 + bob, rc.accent, 1.6);
  P.rect(19.6, ay - 0.5 + bob, 3, 1.4, sc.base);
  // skull
  P.ell(13, 7.4 + bob, 5, 4.8, bn, true);
  P.rect(10.4, 10 + bob, 5.2, 2.6, bn.mid);
  P.rect(10.6, 6.8 + bob, 2, 2.2, DARK); P.rect(13.6, 6.8 + bob, 2, 2.2, DARK);
  P.dot(11.2, 7.4 + bob, gl); P.dot(14.2, 7.4 + bob, gl);
  P.dot(12.8, 9.2 + bob, DARK);
  P.dot(11.2, 11.4 + bob, DARK); P.dot(13, 11.4 + bob, DARK); P.dot(14.8, 11.4 + bob, DARK);
}

function drawBird(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const up = [0, -3.5, 0.5, -2][f] ?? 0;
  // fan tail feathers
  P.line(7, 14, 1.8, 11.5, sc.base, 2); P.line(7, 15, 2.2, 15.5, rc.accent, 1.8);
  // sweeping back wing
  P.ell(11, 9 + up, 5.2, 4, sc, true);
  P.line(13, 12, 5, 3 + up, rc.accent, 1.2);
  // main wing
  P.ell(15, 11.5 + up * 0.8, 6.6, 4.2, rp, true);
  P.line(11, 10 + up * 0.8, 7, 15 + up * 0.8, rc.accent, 1.1);
  // streamlined torso & talons
  P.ell(14.5, 14.5, 6.8, 4.2, rp, true);
  P.line(12.5, 18.5, 11.5, 21.2, 0xffc83a, 1.2); P.line(16.5, 18.5, 16.5, 21.2, 0xffc83a, 1.2);
  // head + crest feathers
  P.ell(20.5, 11.5, 3.8, 3.4, rp, true);
  P.line(19, 8.2, 16.5, 4.5, rc.accent, 1.3); P.line(20.5, 8, 19.5, 4.5, sc.hi, 1.2);
  // fierce eye
  P.rect(20.4, 10.6, 1.8, 1.6, rc.glow ?? 0xffffff); P.dot(21.4, 10.8, DARK);
  // sharp hooked beak
  P.rect(23.6, 11.2, 3, 2, 0xffc83a); P.dot(26, atk ? 13.4 : 12.6, 0xff9a2a);
}

function drawMimic(P: Painter, rc: SpriteRecipe, f: number, atk: boolean) {
  const rp = ramp(rc.primary), sc = ramp(rc.secondary);
  const hop = [0, -1, 0, -1][f] ?? 0;
  const open = atk ? 4.5 : (f % 2 === 0 ? 2.5 : 1.5);
  // sneaky little feet
  P.rect(7.5, 20.6, 2.8, 2, sc.deep); P.rect(15.5, 20.6, 2.8, 2, sc.deep);
  // chest base box
  P.box(4.5, 12.5 + hop, 17, 8.5, rp, 1);
  P.rect(4.5, 12.5 + hop, 2.2, 8.5, sc.base); P.rect(19.3, 12.5 + hop, 2.2, 8.5, sc.base);
  P.rect(4.5, 19.6 + hop, 17, 1.4, sc.mid);
  // lock plate
  P.rect(11.4, 13.5 + hop, 3.2, 3.4, rc.accent); P.dot(12.6, 14.8 + hop, DARK);
  // dark gaping maw + jagged teeth + tongue
  P.rect(5.5, 12 - open + hop, 15, open + 1.2, DARK);
  for (let x = 6.5; x < 19.5; x += 2.6) {
    P.dot(x, 12.2 + hop, 0xffffff);
    P.dot(x + 0.6, 12 - open + hop, 0xffffff);
  }
  // glowing eyes peering inside
  P.rect(8, 12.2 - open * 0.55 + hop, 2, 1.6, rc.glow ?? rc.accent);
  P.rect(16, 12.2 - open * 0.55 + hop, 2, 1.6, rc.glow ?? rc.accent);
  // curling tongue on attack
  if (atk) {
    P.line(13, 13.6 + hop, 17, 17 + hop, 0xff4a7a, 2);
    P.dot(17.6, 17.6 + hop, 0xff9ab8);
  }
  // hinged top chest lid
  P.box(4.5, 6.2 - open + hop, 17, 6.2, rp, 2);
  P.rect(4.5, 6.2 - open + hop, 2.2, 6.2, sc.base); P.rect(19.3, 6.2 - open + hop, 2.2, 6.2, sc.base);
  P.rect(4.5, 11.4 - open + hop, 17, 1.2, sc.hi);
}

const SHAPES: Record<SpriteShape, (P: Painter, rc: SpriteRecipe, f: number, atk: boolean) => void> = {
  humanoid: drawHumanoid, blob: drawBlob, bug: drawBug, brute: drawBrute, robot: drawRobot,
  ghost: drawGhost, eyeball: drawEyeball, beast: drawBeast, bomb: drawBomb, golem: drawGolem,
  dragon: drawDragon, croc: drawCroc, lion: drawLion, snake: drawSnake, scorpion: drawScorpion,
  spider: drawSpider, bat: drawBat, turtle: drawTurtle, skeleton: drawSkeleton, bird: drawBird, mimic: drawMimic,
};

export function renderSpriteBuf(rc: SpriteRecipe, f: number, atk: boolean): PixBuf {
  if (hasShinobiArt(rc.shinobiId)) {
    const S = Math.max(10, Math.round(SHINOBI_SIZE * (rc.scale || 1)));
    const u = S / SHINOBI_SIZE;
    const b = new PixBuf(S, S);
    drawShinobi(new Painter(b, u), rc, f, atk);
    outline(b);
    return b;
  }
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
  idle?: readonly HTMLCanvasElement[];
  S: number; foot: number; fo: number; r: number; float: number;
}
const spriteCache = new Map<string, SpriteSet>();
const recipeKey = (rc: SpriteRecipe) =>
  [rc.shape, px(rc.primary), px(rc.secondary), px(rc.accent), rc.scale, rc.glow !== undefined ? px(rc.glow) : '-', rc.hat ?? '', rc.cloak !== undefined ? px(rc.cloak) : '-', rc.weaponStyle ?? '', rc.shinobiId ?? ''].join('|');

export function getSpriteSet(rc: SpriteRecipe): SpriteSet {
  const key = recipeKey(rc);
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const shinobi = hasShinobiArt(rc.shinobiId);
  const nat = shinobi ? { S: SHINOBI_SIZE, foot: 33, float: 0 } : (NATIVE[rc.shape] ?? NATIVE.blob);
  const frames: HTMLCanvasElement[] = [], flash: HTMLCanvasElement[] = [];
  let S = 0;
  for (let i = 0; i < 5; i++) {
    const b = renderSpriteBuf(rc, i % 4, i === 4);
    S = b.w;
    frames.push(b.toCanvas());
    flash.push(flashBuf(b).toCanvas());
  }
  const u = S / nat.S;
  const set: SpriteSet = shinobi
    ? {
      frames, flash, S,
      idle: Array.from({ length: 4 }, (_, f) => {
        const b = new PixBuf(S, S);
        drawShinobi(new Painter(b, u), rc, f, false, true);
        outline(b);
        return b.toCanvas();
      }),
      foot: Math.round(33 * u), fo: Math.round(S * 0.2),
      r: Math.max(7, Math.min(9, Math.round(S * 0.22))), float: 0,
    }
    : {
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

// ── weapons (39 crisp 1px silhouettes, auto-matched by shape / id / name) ────
export const WEAPON_W = 24, WEAPON_H = 14, WEAPON_GRIP = { x: 5, y: 7 };

export function inferWeaponShape(def: WeaponDef): WeaponShape {
  if (def.shape) return def.shape;
  const k = (def.id + ' ' + def.name).toLowerCase();
  const has = (re: RegExp) => re.test(k);
  switch (def.archetype) {
    case 'orbit':
      return has(/saw|buzz|grind|shred|disc|razor|wheel/) ? 'sawblade' : 'ring_blades';
    case 'drone_summon':
      return 'drone';
    case 'mine':
      return has(/turret|sentry/) ? 'turret_box' : 'mine';
    case 'flamethrower':
      return has(/spray|acid|chem|toxin|cryo|frost|sludge|mist|hose|foam|poison|venom/) ? 'sprayer' : 'flamethrower';
    case 'chain_lightning':
      if (has(/staff|rod|wand|scepter|spire/)) return 'staff';
      if (has(/orb|sphere|core/)) return 'orb';
      return 'tesla';
    case 'laser':
      if (has(/rail|gauss|coil|sniper|lance/)) return 'railgun';
      if (has(/staff|wand|rod|scepter|beam/)) return 'staff';
      return 'laser';
    case 'boomerang':
      if (has(/shuriken|star|ninja/)) return 'shuriken';
      if (has(/chakram|ring|disc|halo|saw|wheel|razor/)) return 'chakram';
      return 'boomerang';
    case 'melee_arc':
      if (has(/katana|wakizashi|tachi|nodachi|samurai|saber|sabre/)) return 'katana';
      if (has(/claymore|greatsword|great_sword|zweihander|buster|colossus|titan|broad/)) return 'greatsword';
      if (has(/scythe|reap|sickle|eclipse|harvest/)) return 'scythe';
      if (has(/hammer|maul|mace|mallet|sledge|club|crush|warhammer/)) return 'hammer';
      if (has(/axe|hatchet|cleaver|halberd|battleaxe|tomahawk/)) return 'axe';
      if (has(/spear|pike|lance|trident|glaive|harpoon|polearm/)) return 'spear';
      if (has(/whip|lash|chain|flail|cord/)) return 'whip';
      if (has(/kunai/)) return 'kunai';
      if (has(/dagger|knife|shiv|fang|claw|dirk|stiletto|tanto|kris/)) return 'dagger';
      return 'sword';
    case 'lob_aoe':
      if (has(/mortar|howitzer|artillery|shell/)) return 'mortar';
      if (has(/rpg|bazooka|rocket|missile|panzer|javelin/)) return 'rpg';
      if (has(/cannon|bunker|flak|boom|siege|nuke|doomsday/)) return 'cannon';
      if (has(/bomb|pipe|molotov|dynamite|c4|flask|orb|potion|jar/)) return 'bomb';
      return 'grenade_launcher';
    case 'shotgun':
      if (has(/cannon|blunder|howitzer/)) return 'cannon';
      if (has(/auto|aa12|aa-12|saiga|striker|drum|sweeper|flak|scatter|spas|jackhammer/)) return 'autoshotgun';
      return 'shotgun';
    case 'bullet':
    case 'burst':
    default:
      if (has(/shuriken|star/)) return 'shuriken';
      if (has(/kunai|knife|dagger|dart|needle|fang|shiv|throwing/)) return 'kunai';
      if (has(/chakram|disc|saw|razor/)) return 'chakram';
      if (has(/javelin|spear|harpoon|arrow|bolt/)) return 'spear';
      if (has(/rpg|bazooka|rocket|missile|salvo|pod|stinger/)) return 'rpg';
      if (has(/rail|gauss/)) return 'railgun';
      if (has(/cannon|flak|antimateriel|anti_mat/)) return 'cannon';
      if (has(/minigun|gatling|rotary|vulcan|chaingun|valkyrie|spinner|shredder|devastator|hellfire|lmg|m249|m60|pkm|browning|rpk|negev|(?:^|[\s_-])mg(?:$|[\s_-])/)) return 'minigun';
      if (has(/sniper|dmr|awp|awm|barrett|kar98|mosin|marksman|bolt_action|50cal/)) return 'sniper';
      if (has(/revolver|magnum|python|deagle|desert|peacemaker|sheriff|cowboy|judge|hand_cannon/)) return 'revolver';
      if (has(/smg|mac10|mac-10|mac_10|uzi|mp5|mp7|mp9|p90|vector|tec9|tec-9|ppsh|thompson|tommy|pdw|scorpion|skorpion|viper/)) return 'smg';
      if (has(/pistol|glock|beretta|usp|m1911|1911|sidearm|luger|makarov|9mm|walther|flare|blaster|pocket|(?:^|[\s_-])m9(?:$|[\s_-])/)) return 'pistol';
      if (has(/famas|m16|m4|ak|scar|aug|galil|carbine|rifle|assault|pulse|plasma|g36|fal|hk|tar|(?:^|[\s_-])(?:ar|br)(?:$|[\s_-])/)) {
        return def.archetype === 'burst' ? 'burst_rifle' : 'rifle';
      }
      if (def.archetype === 'burst') return 'burst_rifle';
      if ((def.damage >= 35 || (def.range ?? 0) >= 340) && def.fireRate <= 1.8) return 'sniper';
      if ((def.mag ?? 0) >= 38 && def.fireRate >= 8) return 'minigun';
      if ((def.mag ?? 0) >= 24 && def.fireRate >= 6) return 'smg';
      if ((def.mag ?? 0) >= 16) return 'rifle';
      if (def.damage >= 24 && def.fireRate <= 2.5) return 'revolver';
      return 'pistol';
  }
}

export interface RenderedWeaponBuffer {
  buf: PixBuf;
  tip: number;
  /** Native canvas anchors are present for the dedicated tactical pack. */
  grip?: { x: number; y: number };
  muzzle?: { x: number; y: number };
}

export function renderWeaponBuf(def: WeaponDef): RenderedWeaponBuffer {
  const tactical = renderTacticalWeapon(def.id);
  if (tactical) {
    const tacticalBuf = new PixBuf(tactical.width, tactical.height);
    for (let y = 0; y < tactical.height; y++) {
      for (let x = 0; x < tactical.width; x++) {
        const color = tactical.pixels[y * tactical.width + x];
        if (color) tacticalBuf.set(x, y, pack(color));
      }
    }
    return { buf: tacticalBuf, tip: tactical.muzzle.x, grip: tactical.grip, muzzle: tactical.muzzle };
  }
  const b = new PixBuf(WEAPON_W, WEAPON_H);
  const pr = ramp(def.look.primary), sc = ramp(def.look.secondary), ac = px(def.look.accent);
  const acr = ramp(ac);
  const st = ramp(0x526070), dk = ramp(0x232934);
  const set = (x: number, y: number, c: ColorLike) => b.set(Math.round(x), Math.round(y), pack(c));
  const fr = (x: number, y: number, w: number, h: number, c: ColorLike) => {
    const x0 = Math.round(x), y0 = Math.round(y);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) b.set(x0 + i, y0 + j, pack(c));
  };
  const hl = (x: number, y: number, w: number, c: ColorLike) => fr(x, y, w, 1, c);
  const vl = (x: number, y: number, h: number, c: ColorLike) => fr(x, y, 1, h, c);
  const ln = (x0: number, y0: number, x1: number, y1: number, c: ColorLike) => {
    let ax = Math.round(x0), ay = Math.round(y0);
    const bx = Math.round(x1), by = Math.round(y1);
    const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay), sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
    let err = dx + dy;
    const p = pack(c);
    for (let n = 0; n < 80; n++) {
      b.set(ax, ay, p);
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; ax += sx; }
      if (e2 <= dx) { err += dx; ay += sy; }
    }
  };
  const disc = (cx: number, cy: number, r: number, c: ColorLike) => {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) set(x, y, c);
  };

  let tip = 21;
  switch (inferWeaponShape(def)) {
    case 'pistol':
      fr(5, 4, 11, 3, pr.base); hl(5, 4, 11, pr.hi); hl(5, 6, 11, pr.deep);
      set(6, 4, pr.spec); fr(8, 4, 2, 1, dk.base); hl(7, 5, 5, ac); set(14, 3, ac);
      fr(16, 5, 2, 1, dk.base); set(17, 4, st.hi);
      fr(5, 7, 3, 2, sc.base); fr(4, 9, 3, 3, sc.mid); vl(4, 9, 3, sc.hi);
      set(8, 7, dk.base); set(8, 8, dk.base); set(7, 8, dk.base);
      tip = 18; break;
    case 'revolver':
      set(5, 4, st.hi); set(6, 5, st.base);
      fr(5, 6, 3, 2, sc.base); fr(4, 8, 2, 3, sc.mid); set(3, 10, sc.deep);
      fr(8, 4, 4, 4, st.base); hl(8, 4, 4, st.hi); vl(9, 5, 2, dk.base); vl(11, 5, 2, dk.base);
      hl(12, 4, 9, pr.hi); hl(12, 5, 9, pr.base); hl(12, 6, 6, pr.deep);
      set(12, 5, ac); set(20, 3, ac);
      tip = 21; break;
    case 'smg':
      fr(2, 5, 2, 2, dk.base); vl(2, 4, 3, st.mid);
      fr(4, 4, 11, 4, pr.base); hl(4, 4, 11, pr.hi); hl(4, 7, 11, pr.deep); hl(6, 5, 5, ac);
      set(5, 3, dk.base); set(13, 3, ac);
      fr(4, 8, 3, 3, sc.base); vl(4, 8, 3, sc.mid);
      fr(10, 8, 2, 3, dk.base); fr(11, 11, 2, 2, dk.base); vl(10, 8, 3, st.hi); set(12, 12, ac);
      fr(15, 5, 4, 2, dk.base); set(16, 5, st.hi); set(18, 5, ac);
      tip = 19; break;
    case 'rifle':
      fr(1, 5, 4, 4, sc.base); hl(1, 5, 4, sc.hi); fr(1, 7, 2, 2, sc.deep);
      fr(5, 5, 9, 3, pr.base); hl(5, 5, 9, pr.hi); hl(5, 7, 9, pr.deep);
      fr(6, 4, 5, 1, dk.base); set(7, 3, ac); set(17, 4, dk.base);
      fr(5, 8, 2, 3, sc.mid); set(4, 10, sc.deep);
      fr(10, 8, 2, 2, dk.base); fr(11, 10, 2, 2, st.mid); set(10, 9, ac);
      fr(14, 5, 4, 3, sc.base); hl(14, 5, 4, sc.hi);
      hl(18, 6, 4, dk.base); set(18, 5, st.hi); set(21, 5, ac); set(22, 6, dk.deep);
      tip = 22; break;
    case 'burst_rifle':
      fr(1, 5, 4, 4, sc.base); fr(2, 9, 2, 3, dk.base);
      fr(5, 4, 11, 4, pr.base); hl(5, 4, 11, pr.hi); hl(5, 7, 11, pr.deep);
      hl(7, 5, 7, ac); set(13, 5, 0xffffff);
      fr(7, 2, 5, 2, dk.base); hl(8, 2, 3, ac);
      fr(6, 8, 2, 3, sc.mid);
      fr(16, 4, 5, 3, dk.base); set(17, 5, ac); set(19, 5, ac); fr(21, 5, 2, 1, st.hi);
      tip = 22; break;
    case 'sniper':
      fr(1, 5, 5, 3, sc.base); hl(2, 4, 3, sc.hi); fr(1, 8, 2, 2, sc.deep);
      fr(6, 5, 7, 2, pr.base); hl(6, 5, 7, pr.hi);
      fr(7, 2, 7, 2, dk.base); vl(8, 4, 1, st.mid); vl(12, 4, 1, st.mid);
      set(7, 2, ac); set(13, 2, ac); set(13, 3, 0xffffff);
      fr(6, 7, 2, 3, sc.mid); fr(9, 7, 2, 2, dk.base);
      hl(13, 5, 9, dk.base); hl(13, 4, 6, st.hi);
      fr(21, 4, 2, 3, st.base); set(22, 5, ac);
      ln(16, 6, 17, 9, dk.base);
      tip = 22; break;
    case 'minigun':
      fr(3, 2, 6, 1, dk.base); set(3, 3, st.mid); set(8, 3, st.mid);
      fr(2, 4, 8, 5, pr.base); hl(2, 4, 8, pr.hi); hl(2, 8, 8, pr.deep); hl(4, 6, 4, ac);
      fr(4, 9, 5, 3, sc.base); hl(5, 9, 3, 0xffd24a);
      hl(10, 4, 12, st.hi); hl(10, 5, 11, dk.deep); hl(10, 6, 12, pr.hi); hl(10, 7, 11, dk.deep); hl(10, 8, 12, st.base);
      fr(14, 3, 2, 6, sc.mid); fr(19, 3, 2, 6, ac);
      tip = 22; break;
    case 'shotgun':
      fr(1, 7, 4, 3, sc.base); fr(3, 6, 3, 2, sc.hi); set(1, 9, sc.deep);
      fr(6, 4, 5, 4, pr.base); hl(6, 4, 5, pr.hi); hl(6, 7, 5, pr.deep); set(8, 5, ac);
      fr(11, 4, 11, 2, dk.base); hl(11, 4, 11, st.hi); set(21, 3, ac);
      hl(11, 6, 9, st.base);
      fr(13, 6, 5, 2, sc.base); set(14, 7, sc.deep); set(16, 7, sc.deep);
      tip = 22; break;
    case 'autoshotgun':
      fr(1, 4, 4, 4, sc.base); hl(1, 4, 4, sc.hi);
      fr(5, 3, 13, 4, pr.base); hl(5, 3, 13, pr.hi); hl(5, 6, 13, pr.deep); hl(7, 4, 7, ac);
      disc(11, 9, 2.7, dk.base); disc(11, 9, 1.5, sc.base); set(11, 9, ac);
      fr(5, 7, 2, 3, sc.mid);
      fr(18, 3, 4, 4, dk.base); hl(18, 3, 4, st.hi); set(21, 4, ac);
      tip = 22; break;
    case 'sword':
      fr(1, 6, 2, 2, ac); fr(3, 6, 3, 2, sc.base); set(4, 6, sc.deep);
      fr(6, 3, 2, 8, ac); vl(6, 3, 8, acr.hi);
      fr(8, 5, 11, 4, pr.base); hl(8, 5, 12, pr.spec); hl(8, 6, 10, pr.hi); hl(8, 7, 9, pr.mid); hl(8, 8, 11, pr.deep);
      fr(19, 6, 2, 2, pr.hi); set(21, 6, pr.spec); set(22, 7, 0xffffff);
      tip = 22; break;
    case 'katana':
      fr(1, 7, 5, 2, sc.base); set(2, 7, ac); set(4, 7, ac); set(1, 8, sc.deep);
      fr(6, 5, 1, 5, ac); set(6, 5, 0xfff0a8);
      fr(7, 6, 5, 2, pr.base); hl(7, 6, 5, pr.spec); hl(7, 8, 4, dk.base);
      fr(11, 5, 6, 2, pr.base); hl(11, 5, 6, pr.spec); hl(11, 6, 6, pr.mid); hl(11, 7, 5, dk.base);
      fr(16, 4, 4, 2, pr.hi); hl(16, 4, 4, 0xffffff);
      fr(20, 3, 2, 2, 0xffffff); set(22, 2, pr.spec);
      tip = 22; break;
    case 'greatsword':
      fr(1, 6, 2, 2, ac); fr(3, 6, 3, 2, sc.base);
      fr(6, 3, 2, 8, sc.mid); set(6, 3, ac); set(6, 10, ac);
      fr(8, 4, 11, 6, pr.base); hl(8, 4, 12, pr.spec); hl(8, 5, 11, pr.hi); hl(8, 9, 11, pr.deep);
      hl(10, 6, 7, ac); set(10, 7, 0xffffff);
      fr(19, 5, 2, 4, pr.hi); fr(21, 6, 2, 2, pr.spec);
      tip = 22; break;
    case 'dagger':
      fr(3, 6, 4, 2, sc.base); fr(7, 5, 1, 4, ac);
      fr(8, 5, 5, 3, pr.base); hl(8, 5, 6, pr.spec); fr(13, 6, 4, 1, 0xffffff); set(17, 6, pr.spec);
      tip = 17; break;
    case 'kunai':
      hl(2, 5, 3, ac); hl(2, 7, 3, ac); set(2, 6, ac); set(4, 6, ac);
      hl(5, 6, 4, sc.base);
      fr(9, 5, 4, 3, pr.base); fr(10, 4, 3, 5, pr.hi); fr(13, 5, 3, 3, pr.base); fr(16, 6, 3, 1, pr.spec);
      tip = 19; break;
    case 'axe':
      fr(1, 6, 17, 2, sc.base); hl(1, 6, 17, sc.hi); set(1, 7, ac);
      fr(14, 5, 4, 4, dk.base);
      fr(13, 2, 7, 3, pr.base); fr(14, 8, 6, 4, pr.base);
      hl(15, 2, 4, pr.spec); fr(13, 9, 6, 3, pr.base);
      vl(19, 2, 4, 0xffffff); vl(20, 3, 8, pr.spec); vl(19, 9, 3, 0xffffff);
      set(20, 2, ac); set(20, 11, ac);
      tip = 21; break;
    case 'hammer':
      fr(1, 6, 14, 2, sc.base); hl(1, 6, 14, sc.hi); fr(1, 5, 2, 4, ac);
      fr(14, 2, 7, 10, pr.base); hl(14, 2, 7, pr.spec); hl(14, 11, 7, pr.deep);
      vl(14, 2, 10, sc.mid); vl(20, 2, 10, st.hi);
      fr(16, 5, 3, 4, ac); set(17, 6, 0xffffff);
      tip = 21; break;
    case 'spear':
      fr(1, 6, 2, 2, ac); hl(3, 6, 12, sc.hi); hl(3, 7, 12, sc.base);
      fr(14, 5, 2, 4, ac); set(14, 9, ac); set(13, 10, ac);
      fr(16, 5, 3, 4, pr.base); hl(16, 5, 4, pr.spec); hl(16, 8, 3, pr.deep);
      fr(19, 6, 3, 2, pr.hi); set(22, 6, 0xffffff);
      tip = 22; break;
    case 'scythe':
      ln(2, 9, 17, 3, sc.base); ln(2, 10, 17, 4, sc.mid); set(2, 9, ac);
      fr(16, 2, 3, 3, dk.base);
      ln(18, 2, 21, 5, pr.mid); ln(21, 5, 20, 10, pr.base); ln(20, 10, 16, 12, pr.hi);
      fr(17, 3, 3, 2, pr.base); fr(18, 5, 2, 4, pr.hi); fr(17, 9, 2, 2, pr.spec);
      ln(17, 4, 19, 6, ac); ln(19, 6, 18, 9, ac); set(16, 11, 0xffffff);
      tip = 21; break;
    case 'whip':
      fr(2, 7, 5, 2, sc.base); set(7, 6, ac); set(7, 9, ac);
      ln(7, 7, 10, 4, pr.base); ln(10, 4, 14, 9, pr.hi); ln(14, 9, 18, 4, pr.base); ln(18, 4, 21, 6, ac);
      fr(21, 5, 2, 2, 0xffffff);
      tip = 22; break;
    case 'boomerang':
      ln(16, 2, 7, 7, pr.base); ln(15, 2, 6, 7, pr.hi); ln(17, 2, 8, 7, pr.deep);
      ln(7, 7, 16, 12, pr.base); ln(6, 7, 15, 12, pr.hi); ln(8, 7, 17, 12, pr.deep);
      ln(14, 3, 8, 7, ac); ln(8, 7, 14, 11, ac);
      fr(15, 2, 3, 1, 0xffffff); fr(15, 11, 3, 1, 0xffffff);
      tip = 18; break;
    case 'shuriken':
      disc(12, 7, 2.6, pr.base); b.set(12, 7, 0);
      fr(11, 2, 2, 4, pr.hi); set(12, 1, 0xffffff); set(13, 3, ac);
      fr(11, 8, 2, 4, pr.mid); set(11, 12, 0xffffff); set(10, 10, ac);
      fr(14, 6, 4, 2, pr.hi); set(18, 7, 0xffffff); set(16, 5, ac);
      fr(6, 6, 4, 2, pr.mid); set(5, 6, 0xffffff); set(7, 8, ac);
      tip = 18; break;
    case 'chakram':
      fr(4, 6, 4, 2, sc.base);
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        const d = Math.hypot(dx, dy);
        if (d >= 2.8 && d <= 5.1) set(13 + dx, 7 + dy, d < 3.6 ? ac : (dx + dy < 0 ? pr.spec : pr.base));
      }
      set(13, 2, 0xffffff); set(18, 7, ac); set(13, 12, ac);
      tip = 18; break;
    case 'sawblade':
      fr(2, 6, 5, 2, sc.base);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (dx * dx + dy * dy <= 16) set(12 + dx, 7 + dy, dx + dy < -2 ? pr.hi : dx + dy > 2 ? pr.mid : pr.base);
      }
      disc(12, 7, 1.5, sc.base); set(12, 7, ac);
      for (const [tx, ty] of [[12, 2], [16, 3], [17, 7], [16, 11], [12, 12], [8, 11], [7, 7], [8, 3]]) set(tx, ty, pr.spec);
      tip = 18; break;
    case 'ring_blades':
      fr(2, 6, 5, 2, sc.base);
      disc(12, 7, 2.2, ac); set(11, 6, 0xffffff);
      fr(10, 2, 4, 2, pr.spec); set(14, 2, ac);
      fr(16, 8, 3, 2, pr.spec); set(19, 9, ac);
      fr(8, 10, 3, 2, pr.spec); set(7, 11, ac);
      tip = 19; break;
    case 'laser':
      fr(1, 5, 4, 4, sc.base);
      fr(5, 4, 6, 5, pr.base); hl(5, 4, 6, pr.hi);
      fr(11, 5, 7, 3, ac); hl(11, 6, 7, 0xffffff);
      vl(12, 4, 5, dk.base); vl(15, 4, 5, dk.base); vl(18, 4, 5, st.hi);
      fr(19, 5, 3, 3, sc.base); set(22, 6, 0xffffff);
      fr(5, 9, 2, 3, sc.mid);
      tip = 22; break;
    case 'railgun':
      fr(1, 4, 5, 5, sc.base); fr(2, 6, 2, 2, ac);
      fr(6, 4, 5, 4, pr.base); hl(6, 4, 5, pr.hi); fr(6, 8, 2, 3, dk.base);
      fr(11, 3, 11, 2, pr.base); hl(11, 3, 11, pr.spec);
      hl(11, 5, 11, ac); set(13, 5, 0xffffff); set(17, 5, 0xffffff); set(21, 5, 0xffffff);
      fr(11, 6, 11, 2, st.base); hl(11, 7, 11, dk.base);
      tip = 22; break;
    case 'staff':
      fr(1, 6, 15, 2, sc.base); hl(1, 6, 15, sc.hi); set(1, 7, ac);
      fr(15, 4, 3, 1, pr.hi); fr(15, 9, 3, 1, pr.hi); fr(15, 5, 2, 4, pr.base);
      fr(17, 5, 4, 4, ac); fr(18, 4, 2, 6, ac); set(21, 6, 0xffffff); set(18, 5, 0xffffff);
      tip = 21; break;
    case 'orb':
      fr(4, 9, 6, 2, sc.base); set(3, 8, pr.hi); set(10, 8, pr.hi);
      disc(12, 6, 3.8, pr.base); disc(11, 5, 2.2, ac); set(10, 4, 0xffffff);
      set(17, 4, ac); set(18, 8, ac); set(6, 3, ac);
      tip = 17; break;
    case 'grenade_launcher':
      fr(1, 6, 4, 3, sc.base);
      fr(6, 3, 7, 6, sc.base); hl(6, 3, 7, sc.hi); vl(8, 3, 6, dk.base); vl(11, 3, 6, dk.base); hl(6, 5, 7, ac);
      fr(5, 9, 2, 3, dk.base);
      fr(13, 4, 8, 4, pr.base); hl(13, 4, 8, pr.hi); fr(20, 4, 2, 4, dk.deep);
      tip = 21; break;
    case 'rpg':
      fr(1, 4, 3, 6, dk.base); hl(1, 4, 3, st.hi);
      fr(4, 5, 13, 4, pr.base); hl(4, 5, 13, pr.hi); hl(4, 8, 13, pr.deep);
      fr(7, 9, 2, 3, sc.base); fr(12, 9, 2, 2, sc.base);
      set(9, 4, dk.base); set(9, 3, ac);
      fr(17, 4, 2, 6, ac); fr(19, 5, 2, 4, ac); fr(21, 6, 2, 2, 0xffffff);
      tip = 22; break;
    case 'mortar':
      fr(2, 9, 7, 2, dk.base); fr(3, 8, 5, 1, st.mid);
      ln(5, 8, 17, 2, pr.base); ln(5, 9, 17, 3, pr.mid); ln(6, 7, 18, 1, pr.hi); ln(7, 10, 19, 4, pr.deep);
      fr(17, 1, 3, 4, sc.base); set(19, 2, ac);
      ln(12, 6, 15, 11, dk.base);
      tip = 20; break;
    case 'cannon':
      fr(1, 6, 2, 2, sc.base);
      fr(3, 4, 6, 6, pr.base); fr(9, 5, 9, 4, pr.base); hl(3, 4, 15, pr.hi); vl(7, 4, 6, ac);
      fr(18, 3, 4, 8, dk.base); hl(18, 3, 4, st.hi); fr(21, 4, 1, 6, 0x0b0812);
      tip = 22; break;
    case 'bomb':
      disc(11, 8, 4.2, pr.base); disc(9.5, 6.5, 1.8, pr.hi); set(9, 5.5, 0xffffff);
      fr(9, 2, 4, 2, sc.base);
      set(12, 1, 0xc8a060); set(14, 2, ac); set(15, 1, 0xffffff); set(15, 3, 0xffd24a);
      tip = 15; break;
    case 'tesla':
      fr(1, 6, 5, 3, sc.base);
      fr(6, 5, 7, 4, pr.base); vl(7, 4, 6, sc.hi); vl(9, 4, 6, sc.hi); vl(11, 4, 6, sc.hi);
      fr(13, 5, 3, 4, ac); set(14, 6, 0xffffff);
      fr(16, 2, 5, 1, st.hi); set(16, 3, st.base); set(21, 3, ac);
      fr(16, 11, 5, 1, st.base); set(16, 10, st.base); set(21, 10, ac);
      set(20, 5, 0xffffff); set(19, 7, ac); set(20, 8, 0xffffff);
      tip = 21; break;
    case 'mine':
      fr(1, 7, 4, 2, sc.base);
      fr(5, 6, 13, 4, pr.base); fr(7, 4, 9, 2, sc.base); hl(5, 6, 13, pr.hi); hl(5, 9, 13, pr.deep);
      fr(10, 3, 3, 2, ac); set(11, 3, 0xffffff);
      set(6, 7, ac); set(16, 7, ac);
      tip = 18; break;
    case 'turret_box':
      fr(4, 5, 13, 6, pr.base); hl(4, 5, 13, pr.hi); fr(6, 7, 9, 3, dk.base); hl(7, 8, 4, ac);
      fr(17, 6, 4, 2, st.hi); vl(13, 1, 4, st.base); set(13, 1, ac);
      tip = 21; break;
    case 'flamethrower':
      fr(1, 3, 6, 8, pr.base); hl(1, 3, 6, pr.spec); hl(2, 6, 4, ac); fr(1, 10, 6, 1, pr.deep);
      fr(6, 9, 4, 2, dk.base); set(9, 8, sc.base);
      fr(7, 5, 12, 3, st.base); hl(7, 5, 12, st.hi); fr(17, 4, 3, 5, dk.base);
      fr(20, 5, 2, 3, ac); set(22, 6, 0xffffff);
      tip = 22; break;
    case 'sprayer':
      fr(2, 2, 6, 7, ac); vl(3, 3, 4, 0xffffff); fr(2, 2, 6, 1, st.hi);
      fr(6, 6, 7, 4, pr.base); hl(6, 6, 7, pr.hi);
      fr(13, 6, 5, 2, st.base); fr(18, 4, 3, 6, pr.base); vl(20, 4, 6, ac);
      tip = 21; break;
    case 'drone':
      fr(7, 5, 10, 5, pr.base); hl(7, 5, 10, pr.hi); fr(10, 7, 5, 2, 0x0a1018); hl(11, 7, 3, ac);
      fr(3, 5, 4, 2, sc.base); vl(3, 3, 2, st.base); hl(1, 3, 5, ac);
      fr(17, 5, 4, 2, sc.base); vl(20, 3, 2, st.base); hl(18, 3, 5, ac);
      fr(11, 10, 3, 2, dk.base); set(13, 11, ac);
      tip = 21; break;
    default:
      fr(4, 5, 14, 3, pr.base); hl(4, 5, 14, pr.hi); fr(5, 8, 3, 3, sc.base);
  }
  outline(b);
  return { buf: b, tip };
}

export interface WeaponSprite {
  canvas: HTMLCanvasElement;
  /** Legacy distance along +x; retained for older renderer call sites. */
  muzzle: number;
  /** Native canvas pivot and muzzle coordinates. */
  gripX: number;
  gripY: number;
  muzzleX: number;
  muzzleY: number;
  /** True when the sprite has bespoke per-weapon anchors. */
  anchored: boolean;
  width: number;
  height: number;
}
const weaponCache = new Map<string, WeaponSprite>();
export function getWeaponSprite(def: WeaponDef): WeaponSprite {
  // Weapon IDs are the cache namespace: two shapes must never share art.
  const hit = weaponCache.get(def.id);
  if (hit) return hit;
  const { buf, tip, grip, muzzle } = renderWeaponBuf(def);
  const g = grip ?? WEAPON_GRIP;
  const m = muzzle ?? { x: tip, y: WEAPON_GRIP.y };
  const s: WeaponSprite = {
    canvas: buf.toCanvas(),
    muzzle: m.x - g.x + 1,
    gripX: g.x, gripY: g.y, muzzleX: m.x, muzzleY: m.y,
    anchored: !!grip && !!muzzle,
    width: buf.w, height: buf.h,
  };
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
export interface PropSprite { canvas: HTMLCanvasElement; w: number; h: number; r: number; glow?: string; glowY: number; kind?: PropKind }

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
    kind: sp.kind,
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
