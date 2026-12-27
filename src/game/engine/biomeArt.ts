// ─────────────────────────────────────────────────────────────────────────────
// XY War: Pixel — HANDCRAFTED BIOME ART
//
// Every surface here is baked ONCE per world into offscreen canvases:
//   • 6 seamless 32×32 ground variants per biome (base / base-B / detail /
//     feature / feature-2 / feature-3)
//   • biome-matched arena rim walls + corner caps
//   • tall Y-sorted landmarks, ground seals and soft contact shadows
//   • one pooled ambient-critter life system (<= 24)
//   • optional atmosphere band (haze / mist / light shafts / starfield)
//
// Nothing in this module allocates per frame. The renderer only blits cached
// canvases and pushes a handful of cheap glow records.
// ─────────────────────────────────────────────────────────────────────────────
import type { WorldDef } from '../types';
import { TILE, hash2, hashStr, mulberry32, PixBuf } from '../pixel/composer';
import { css, mix, pack, px } from '../pixel/palette';
import { assignBiome, type BiomeArchetype } from './biomeSystems';

const TS = TILE;
const TAU = Math.PI * 2;
const OUT = 0x08060f;
const SHADOW = 0x000000;

// ═════════════════════════════════════════════════════════════════════════════
// 1. PALETTES
// ═════════════════════════════════════════════════════════════════════════════

export interface BiomePalette {
  deep: number;
  dark: number;
  mid: number;
  base: number;
  light: number;
  hi: number;
  accent: number;
  glow: number;
  detail: number;
  stone: number;
  stoneHi: number;
}

const PALS: Record<BiomeArchetype, BiomePalette> = {
  ancient_forest: {
    deep: 0x08180f, dark: 0x0f2a1a, mid: 0x17402a, base: 0x1f5a34,
    light: 0x2f7a3e, hi: 0x54a84e, accent: 0x8fd06a, glow: 0xa8ffd0,
    detail: 0xe8d36a, stone: 0x5a6a58, stoneHi: 0x9aa88e,
  },
  sun_desert: {
    deep: 0x2a1608, dark: 0x4a2c15, mid: 0x7a5228, base: 0xa97a3f,
    light: 0xc79a5b, hi: 0xe8d2a0, accent: 0xf5bd70, glow: 0xfff0b3,
    detail: 0xe8e0c8, stone: 0x8a6a4a, stoneHi: 0xc9a45e,
  },
  magma_forge: {
    deep: 0x120609, dark: 0x241016, mid: 0x3a1a22, base: 0x4a242c,
    light: 0x6a3a40, hi: 0x8a5a58, accent: 0xff6a1a, glow: 0xffd17b,
    detail: 0xff8a3a, stone: 0x2a1a22, stoneHi: 0x5a3a44,
  },
  frost_tundra: {
    deep: 0x08141f, dark: 0x0e2036, mid: 0x1a3550, base: 0x2c4a68,
    light: 0x4a7a9a, hi: 0x9fd8f0, accent: 0xa1feff, glow: 0xe3ffff,
    detail: 0xdff6ff, stone: 0x2c4a68, stoneHi: 0x9fd8f0,
  },
  cyber_ruins: {
    deep: 0x05080f, dark: 0x0a121c, mid: 0x101c2a, base: 0x1a2a3e,
    light: 0x2a3e58, hi: 0x4a6078, accent: 0x38e8ff, glow: 0xc4fbff,
    detail: 0xa06aff, stone: 0x2a3a4e, stoneHi: 0x6a8098,
  },
  toxic_swamp: {
    deep: 0x06120a, dark: 0x0a1a12, mid: 0x12281a, base: 0x1e3a26,
    light: 0x2e5a34, hi: 0x4a7a3e, accent: 0x7aff5a, glow: 0xedff94,
    detail: 0xa6e85d, stone: 0x2a3a24, stoneHi: 0x5a6a3a,
  },
  astral_void: {
    deep: 0x06040f, dark: 0x0a0818, mid: 0x141028, base: 0x241c40,
    light: 0x3a2f5e, hi: 0x5a4a8a, accent: 0xb98bff, glow: 0xffe58a,
    detail: 0xe8c46a, stone: 0x241c40, stoneHi: 0x4a3f6e,
  },
};

export interface GlowSet { warm: number; cool: number; accent: number; deep: number }

const GLOWS: Record<BiomeArchetype, GlowSet> = {
  ancient_forest: { warm: 0xffe08a, cool: 0xa8ffd0, accent: 0x8fd06a, deep: 0x0f2a1a },
  sun_desert: { warm: 0xffd9a0, cool: 0xfff0b3, accent: 0xf5bd70, deep: 0x4a2c15 },
  magma_forge: { warm: 0xff8a3a, cool: 0xffd17b, accent: 0xff6a1a, deep: 0x241016 },
  frost_tundra: { warm: 0xe3ffff, cool: 0x9fd8f0, accent: 0xa1feff, deep: 0x0e2036 },
  cyber_ruins: { warm: 0xc4fbff, cool: 0x38e8ff, accent: 0xa06aff, deep: 0x0a121c },
  toxic_swamp: { warm: 0xedff94, cool: 0x7aff5a, accent: 0xa6e85d, deep: 0x0a1a12 },
  astral_void: { warm: 0xffe58a, cool: 0xb98bff, accent: 0xc9a3ff, deep: 0x0a0818 },
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. PIXEL BUFFERS
// ═════════════════════════════════════════════════════════════════════════════

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Seamless 2-D value field built from integer-frequency sines. */
function sn(x: number, y: number, fx: number, fy: number, seed: number): number {
  const u = (x / TS) * TAU;
  const v = (y / TS) * TAU;
  const a = Math.sin(u * fx + seed * 1.7);
  const b = Math.sin(v * fy + seed * 2.3 + Math.cos(u * Math.max(1, fx - 1)) * 0.7);
  const c = Math.sin((u + v) * 2 + seed * 3.1);
  return clamp01(0.5 + a * 0.24 + b * 0.18 + c * 0.08);
}

class TB {
  readonly buf = new PixBuf(TS, TS);
  px(x: number, y: number, c: number): void {
    this.buf.set(wrap(Math.round(x), TS), wrap(Math.round(y), TS), pack(c, 255));
  }
  pxa(x: number, y: number, c: number, a: number): void {
    this.buf.set(wrap(Math.round(x), TS), wrap(Math.round(y), TS), pack(c, Math.max(0, Math.min(255, Math.round(a)))));
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }
  hline(x: number, y: number, w: number, c: number): void {
    for (let i = 0; i < w; i++) this.px(x + i, y, c);
  }
  vline(x: number, y: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) this.px(x, y + j, c);
  }
  dot(x: number, y: number, c: number): void { this.px(x, y, c); }
  disc(cx: number, cy: number, r: number, c: number): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r * r) this.px(x, y, c);
      }
    }
  }
  ring(cx: number, cy: number, r: number, c: number): void {
    for (let a = 0; a < TAU; a += 0.1) this.px(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number, t = 1): void {
    let x = Math.round(x0), y = Math.round(y0);
    const ex = Math.round(x1), ey = Math.round(y1);
    const dx = Math.abs(ex - x), dy = -Math.abs(ey - y);
    const sx = x < ex ? 1 : -1, sy = y < ey ? 1 : -1;
    let err = dx + dy;
    const o = Math.floor(t / 2);
    for (let n = 0; n < 900; n++) {
      this.rect(x - o, y - o, t, t, c);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  poly(pts: Array<[number, number]>, c: number): void {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
          xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.px(x, y, c);
      }
    }
  }
  toCanvas(): HTMLCanvasElement { return this.buf.toCanvas(); }
}

class SB {
  readonly w: number;
  readonly h: number;
  readonly buf: PixBuf;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.buf = new PixBuf(w, h);
  }
  px(x: number, y: number, c: number): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    this.buf.set(ix, iy, pack(c, 255));
  }
  pxa(x: number, y: number, c: number, a: number): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    this.buf.set(ix, iy, pack(c, Math.max(0, Math.min(255, Math.round(a)))));
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }
  hline(x: number, y: number, w: number, c: number): void {
    for (let i = 0; i < w; i++) this.px(x + i, y, c);
  }
  vline(x: number, y: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) this.px(x, y + j, c);
  }
  dot(x: number, y: number, c: number): void { this.px(x, y, c); }
  disc(cx: number, cy: number, r: number, c: number): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r * r) this.px(x, y, c);
      }
    }
  }
  ring(cx: number, cy: number, r: number, c: number): void {
    for (let a = 0; a < TAU; a += 0.1) this.px(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number, t = 1): void {
    let x = Math.round(x0), y = Math.round(y0);
    const ex = Math.round(x1), ey = Math.round(y1);
    const dx = Math.abs(ex - x), dy = -Math.abs(ey - y);
    const sx = x < ex ? 1 : -1, sy = y < ey ? 1 : -1;
    let err = dx + dy;
    const o = Math.floor(t / 2);
    for (let n = 0; n < 900; n++) {
      this.rect(x - o, y - o, t, t, c);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  poly(pts: Array<[number, number]>, c: number): void {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
          xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.px(x, y, c);
      }
    }
  }
  toCanvas(): HTMLCanvasElement { return this.buf.toCanvas(); }
}

function rotateCanvas(src: HTMLCanvasElement, deg: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (deg === 0) return src;
  const cv = document.createElement('canvas');
  cv.width = src.height;
  cv.height = src.width;
  const ctx = cv.getContext('2d');
  if (!ctx) return src;
  ctx.imageSmoothingEnabled = false;
  ctx.translate(cv.width / 2, cv.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return cv;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. SHARED SURFACE HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function baseFill(tb: TB, pal: BiomePalette, seed: number, ramp: number[], fx: number, fy: number): void {
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const n = sn(x, y, fx, fy, seed);
      let c = ramp[Math.min(ramp.length - 1, Math.floor(n * ramp.length))];
      const d = hash2(x, y, seed + 11);
      if (d > 0.88) c = mix(c, pal.hi, 0.28);
      else if (d < 0.09) c = mix(c, pal.dark, 0.3);
      tb.px(x, y, c);
    }
  }
}

function speckle(tb: TB, seed: number, count: number, color: number, size = 1): void {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(hash2(i, 3, seed + 21) * TS);
    const y = Math.floor(hash2(i, 9, seed + 22) * TS);
    tb.rect(x, y, size, size, color);
  }
}

function grassTuft(tb: TB, x: number, y: number, h: number, c: number, tip: number, seed: number): void {
  const bend = hash2(x, y, seed) > 0.5 ? 1 : -1;
  tb.px(x, y, c);
  tb.px(x + bend, y - 1, c);
  tb.px(x + bend, y - Math.max(1, h - 1), tip);
  tb.px(x + 1, y - Math.max(1, h - 2), tip);
}

function crack(tb: TB, pts: Array<[number, number]>, c: number, hi: number): void {
  for (let i = 0; i < pts.length - 1; i++) tb.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, 1);
  for (let i = 0; i < pts.length - 1; i += 2) tb.px(pts[i][0] + 1, pts[i][1], hi);
}

function plankRun(tb: TB, y: number, h: number, base: number, grain: number, gap: number): void {
  tb.hline(0, y, TS, gap);
  tb.rect(0, y + 1, TS, h - 2, base);
  for (let i = 0; i < TS; i += 8) {
    tb.vline(i + 4, y + 1, h - 2, gap);
    tb.px(i + 4, y + 2, grain);
    tb.px(i + 4, y + h - 3, grain);
  }
  for (let i = 0; i < 3; i++) {
    const gy = y + 2 + i * 2;
    tb.hline(2 + i * 5, gy, 5, grain);
    tb.hline(14 + i * 4, gy, 4, grain);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. GROUND TILES — six seamless variants per biome
// ═════════════════════════════════════════════════════════════════════════════

function forestTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 37;
    baseFill(tb, pal, s, [pal.dark, pal.mid, pal.base, pal.light], 3, 2);

    if (v === 0 || v === 1) {
      for (let i = 0; i < 9; i++) {
        const x = Math.floor(hash2(i, 1, s) * TS);
        const y = Math.floor(hash2(i, 5, s) * TS);
        grassTuft(tb, x, y, 2 + Math.floor(hash2(i, 8, s) * 2), pal.mid, pal.hi, s);
      }
      for (let i = 0; i < 3; i++) {
        const x = Math.floor(hash2(i, 2, s + 4) * TS);
        const y = Math.floor(hash2(i, 6, s + 5) * TS);
        tb.px(x, y, pal.light);
        tb.px(x + 1, y, pal.light);
        tb.px(x, y + 1, pal.hi);
        tb.px(x + 1, y + 1, pal.light);
      }
      speckle(tb, s, 10, pal.hi);
    }

    if (v === 2) {
      for (let i = 0; i < 5; i++) {
        const x = Math.floor(hash2(i, 3, s) * TS);
        const y = Math.floor(hash2(i, 7, s) * TS);
        tb.px(x, y, pal.detail);
        tb.px(x + 1, y, mix(pal.detail, pal.deep, 0.35));
        tb.px(x, y + 1, mix(pal.detail, pal.deep, 0.5));
      }
      for (let i = 0; i < 2; i++) {
        const x = 4 + i * 13 + Math.floor(hash2(i, 1, s) * 4);
        const y = 6 + Math.floor(hash2(i, 4, s) * 16);
        tb.rect(x, y, 2, 2, 0x6a4a24);
        tb.px(x, y, 0x8a6a34);
        tb.px(x + 1, y + 1, 0x4a3018);
      }
      for (let i = 0; i < 3; i++) {
        const x = Math.floor(hash2(i, 9, s) * TS);
        const y = Math.floor(hash2(i, 11, s) * TS);
        tb.px(x, y, pal.hi);
        tb.px(x + 1, y, pal.hi);
        tb.px(x, y + 1, pal.accent);
      }
    }

    if (v === 3) {
      const slabs: Array<[number, number, number, number]> = [[3, 4, 12, 8], [17, 2, 11, 7], [8, 17, 14, 8], [24, 20, 7, 6]];
      for (const [x, y, w, h] of slabs) {
        tb.rect(x + 1, y + 1, w, h, OUT);
        tb.rect(x, y, w, h, pal.stone);
        tb.hline(x, y, w, pal.stoneHi);
        tb.hline(x, y + h - 1, w, pal.dark);
        for (let i = 0; i < 4; i++) {
          const mx = x + Math.floor(hash2(i, x, s) * w);
          const my = y + Math.floor(hash2(i, y, s) * h);
          tb.px(mx, my, pal.mid);
        }
      }
      speckle(tb, s + 3, 7, pal.hi);
    }

    if (v === 4) {
      for (let i = 0; i < 4; i++) {
        const x = 2 + i * 8;
        tb.line(x, 0, x + 3, TS, pal.dark, 2);
        tb.line(x + 1, 2, x + 4, TS - 2, pal.mid, 1);
        for (let j = 0; j < 4; j++) tb.px(x + 2 + Math.floor(hash2(i, j, s) * 3), 4 + j * 7, pal.hi);
      }
      tb.rect(0, 0, TS, 2, pal.dark);
      speckle(tb, s, 12, pal.hi);
    }

    if (v === 5) {
      const flowers: Array<[number, number, number]> = [[6, 8, 0xe8d36a], [20, 5, 0xe88aa8], [25, 20, 0x9fc8ff], [11, 23, 0xf0e0a0]];
      for (const [x, y, c] of flowers) {
        tb.px(x, y, c);
        tb.px(x + 1, y, c);
        tb.px(x, y + 1, c);
        tb.px(x + 1, y + 1, pal.detail);
        tb.px(x, y + 2, pal.mid);
      }
      grassTuft(tb, 15, 14, 3, pal.mid, pal.hi, s);
      grassTuft(tb, 28, 27, 2, pal.mid, pal.accent, s);
      speckle(tb, s, 6, pal.hi);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function desertTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 41;
    baseFill(tb, pal, s, [pal.mid, pal.base, pal.light], 2, 3);
    // wind ripples
    for (let r = 0; r < 4; r++) {
      const y0 = 3 + r * 7;
      for (let x = 0; x < TS; x++) {
        const y = y0 + Math.round(Math.sin((x / TS) * TAU * 2 + r * 1.7) * 2);
        tb.px(x, y, pal.hi);
        tb.px(x, y + 1, mix(pal.light, pal.dark, 0.35));
      }
    }

    if (v === 0 || v === 1) {
      for (let i = 0; i < 4; i++) {
        const x = Math.floor(hash2(i, 2, s) * TS);
        const y = Math.floor(hash2(i, 6, s) * TS);
        tb.px(x, y, pal.dark);
        tb.px(x + 1, y, pal.mid);
        tb.px(x, y + 1, pal.mid);
      }
      speckle(tb, s, 6, pal.hi);
    }

    if (v === 2) {
      for (let i = 0; i < 3; i++) {
        const x = 5 + i * 9;
        tb.line(x, 4, x + 2, 10, pal.dark, 1);
        tb.line(x + 2, 10, x + 1, 16, pal.dark, 1);
        tb.px(x + 2, 10, pal.hi);
      }
      tb.rect(20, 22, 4, 1, pal.detail);
      tb.px(21, 23, pal.detail);
      tb.px(23, 21, pal.detail);
    }

    if (v === 3) {
      const clay = mix(pal.base, 0x9a5a3a, 0.45);
      for (let y = 0; y < TS; y++) {
        for (let x = 0; x < TS; x++) {
          const d = hash2(x, y, s + 31);
          let c = clay;
          if (d > 0.82) c = mix(clay, pal.light, 0.35);
          else if (d < 0.12) c = mix(clay, pal.dark, 0.3);
          tb.px(x, y, c);
        }
      }
      // raised plates
      tb.rect(2, 3, 9, 7, mix(clay, pal.light, 0.25));
      tb.hline(2, 3, 9, pal.hi);
      tb.rect(19, 17, 9, 7, mix(clay, pal.light, 0.2));
      tb.hline(19, 17, 9, pal.hi);
      crack(tb, [[4, 2], [7, 8], [6, 14], [11, 20], [10, 28]], pal.dark, pal.hi);
      crack(tb, [[20, 3], [18, 10], [23, 16], [21, 24], [26, 29]], pal.dark, pal.hi);
      crack(tb, [[14, 12], [19, 13], [22, 11]], pal.dark, pal.hi);
      crack(tb, [[2, 20], [8, 22], [12, 26]], pal.dark, pal.hi);
      crack(tb, [[27, 8], [24, 12], [25, 16]], pal.dark, pal.hi);
      tb.px(7, 8, pal.dark);
      tb.px(18, 10, pal.dark);
      speckle(tb, s, 7, pal.hi);
      tb.px(13, 24, pal.stone);
      tb.px(14, 24, pal.stoneHi);
    }

    if (v === 4) {
      tb.rect(0, 0, TS, TS, mix(pal.mid, pal.dark, 0.35));
      for (let a = 0; a < TAU; a += 0.1) {
        tb.px(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 5, pal.light);
        tb.px(16 + Math.cos(a) * 6, 16 + Math.sin(a) * 3, pal.hi);
      }
      for (let i = 0; i < 5; i++) {
        const x = Math.floor(hash2(i, 3, s) * TS);
        const y = Math.floor(hash2(i, 8, s) * TS);
        tb.px(x, y, pal.dark);
        tb.px(x + 1, y, pal.mid);
      }
    }

    if (v === 5) {
      tb.rect(3, 18, 10, 5, pal.stone);
      tb.hline(3, 18, 10, pal.stoneHi);
      tb.rect(4, 23, 8, 2, mix(pal.stone, pal.mid, 0.5));
      tb.rect(19, 7, 8, 4, mix(pal.stone, pal.mid, 0.4));
      tb.hline(19, 7, 8, pal.stoneHi);
      tb.rect(6, 20, 4, 1, pal.light);
      tb.px(24, 24, pal.detail);
      tb.px(25, 24, pal.detail);
      tb.px(25, 25, pal.detail);
      tb.px(12, 8, pal.detail);
      tb.px(13, 8, pal.detail);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function magmaTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 43;
    baseFill(tb, pal, s, [pal.deep, pal.dark, pal.mid], 3, 2);
    // basalt plates
    for (let row = 0; row < 3; row++) {
      const y = row * 11;
      for (let i = -1; i < 4; i++) {
        const x = i * 12 + (row % 2) * 6;
        tb.hline(x, y, 11, pal.deep);
        tb.vline(x, y, 10, pal.deep);
        tb.hline(x + 1, y + 1, 9, mix(pal.mid, pal.light, 0.3));
        tb.px(x + 2, y + 2, pal.light);
      }
    }

    if (v === 0 || v === 1) {
      for (let i = 0; i < 4; i++) {
        const x = Math.floor(hash2(i, 3, s) * TS);
        const y = Math.floor(hash2(i, 7, s) * TS);
        tb.disc(x, y, 1 + Math.floor(hash2(i, 9, s) * 2), mix(pal.mid, pal.stone, 0.5));
      }
      speckle(tb, s, 7, pal.detail);
    }

    if (v === 2) {
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(hash2(i, 2, s) * TS);
        const y = Math.floor(hash2(i, 5, s) * TS);
        tb.px(x, y, pal.hi);
        tb.px(x + 1, y, pal.detail);
      }
      for (let i = 0; i < 3; i++) {
        const x = 3 + i * 10;
        tb.line(x, 6, x + 2, 12, pal.accent, 1);
        tb.line(x + 2, 12, x + 1, 18, pal.accent, 1);
        tb.px(x + 1, 18, pal.glow);
      }
    }

    if (v === 3) {
      tb.rect(0, 0, TS, TS, mix(pal.deep, pal.accent, 0.12));
      crack(tb, [[2, 3], [7, 9], [6, 16], [13, 22], [12, 29]], pal.accent, pal.glow);
      crack(tb, [[19, 2], [17, 9], [22, 14], [20, 21], [26, 28]], pal.accent, pal.glow);
      crack(tb, [[10, 12], [15, 13], [18, 11]], pal.detail, pal.glow);
      tb.px(8, 9, pal.glow);
      tb.px(21, 14, pal.glow);
    }

    if (v === 4) {
      tb.poly([[10, 26], [15, 4], [20, 24]], pal.deep);
      tb.poly([[12, 25], [15, 8], [18, 23]], pal.stone);
      tb.line(15, 8, 16, 23, pal.stoneHi, 1);
      tb.px(13, 18, pal.accent);
      tb.px(17, 14, pal.accent);
      tb.px(16, 22, pal.glow);
      tb.rect(4, 26, 24, 2, mix(pal.deep, pal.accent, 0.25));
    }

    if (v === 5) {
      for (let row = 0; row < 3; row++) {
        const y = 3 + row * 10;
        for (let i = 0; i < 3; i++) {
          const x = 3 + i * 10 + (row % 2) * 4;
          tb.hline(x, y, 7, pal.deep);
          tb.hline(x + 1, y + 1, 5, pal.accent);
          tb.hline(x + 2, y + 2, 3, pal.glow);
        }
      }
      speckle(tb, s, 8, pal.hi);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function frostTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 47;
    baseFill(tb, pal, s, [pal.mid, pal.light, pal.hi], 2, 2);
    for (let i = 0; i < TS; i++) {
      const y = 6 + Math.round(Math.sin((i / TS) * TAU * 2 + s) * 3);
      tb.px(i, y, pal.detail);
      tb.px(i, y + 1, pal.light);
    }

    if (v === 0 || v === 1) {
      for (let i = 0; i < 3; i++) {
        const x = 3 + i * 10;
        const y = 18 + (i % 2) * 6;
        tb.disc(x, y, 4, pal.light);
        tb.disc(x - 1, y - 1, 3, pal.detail);
        tb.hline(x - 3, y - 3, 5, pal.hi);
      }
      speckle(tb, s, 8, pal.glow);
    }

    if (v === 2) {
      for (let i = 0; i < 5; i++) {
        const x = Math.floor(hash2(i, 2, s) * TS);
        const y = Math.floor(hash2(i, 6, s) * TS);
        tb.px(x, y, pal.glow);
        tb.px(x + 1, y, pal.hi);
        tb.px(x, y + 1, pal.hi);
      }
      tb.poly([[7, 24], [10, 15], [13, 24]], pal.light);
      tb.poly([[8, 23], [10, 17], [12, 23]], pal.detail);
      tb.px(10, 17, pal.glow);
    }

    if (v === 3) {
      tb.rect(0, 0, TS, TS, mix(pal.light, pal.hi, 0.35));
      for (let i = 0; i < TS; i++) {
        if ((i + Math.floor(s)) % 9 === 0) tb.vline(i, 0, TS, pal.detail);
      }
      crack(tb, [[2, 2], [8, 9], [7, 17], [14, 24], [13, 30]], pal.light, pal.glow);
      crack(tb, [[22, 1], [19, 8], [24, 15], [21, 23], [27, 29]], pal.light, pal.glow);
      crack(tb, [[10, 20], [16, 21], [20, 18]], pal.light, pal.glow);
      tb.poly([[18, 4], [24, 6], [20, 11]], mix(pal.hi, pal.glow, 0.4));
      tb.px(6, 8, pal.glow);
      tb.px(24, 16, pal.glow);
    }

    if (v === 4) {
      tb.rect(0, 0, TS, 4, pal.dark);
      tb.rect(0, 4, TS, 3, pal.mid);
      for (let i = 0; i < TS; i += 3) tb.px(i, 7, pal.hi);
      tb.rect(0, 8, TS, 3, pal.light);
      tb.rect(0, 11, TS, 21, mix(pal.base, pal.light, 0.4));
      crack(tb, [[4, 12], [9, 18], [8, 26]], pal.mid, pal.glow);
      crack(tb, [[21, 13], [19, 20], [24, 27]], pal.mid, pal.glow);
      for (let i = 0; i < 8; i++) tb.px(2 + i * 4, 9 + (i % 2), pal.detail);
    }

    if (v === 5) {
      for (let i = 0; i < 7; i++) {
        const x = Math.floor(hash2(i, 4, s) * TS);
        const y = Math.floor(hash2(i, 8, s) * TS);
        tb.px(x, y, pal.glow);
        tb.px(x + 1, y, pal.hi);
        tb.px(x, y + 1, pal.hi);
        tb.px(x - 1, y, pal.hi);
        tb.px(x, y - 1, pal.hi);
      }
      tb.px(14, 14, pal.detail);
      tb.px(15, 14, pal.detail);
      tb.px(14, 15, pal.detail);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function cyberTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 53;
    baseFill(tb, pal, s, [pal.dark, pal.mid, pal.base], 2, 2);
    for (let i = 0; i < TS; i += 16) {
      tb.vline(i, 0, TS, pal.deep);
      tb.hline(0, i, TS, pal.deep);
    }
    for (let y = 0; y < TS; y += 16) {
      for (let x = 0; x < TS; x += 16) {
        tb.px(x + 3, y + 3, pal.stoneHi);
        tb.px(x + 12, y + 3, pal.stoneHi);
        tb.px(x + 3, y + 12, pal.stoneHi);
        tb.px(x + 12, y + 12, pal.stoneHi);
      }
    }

    if (v === 0 || v === 1) {
      tb.rect(4, 5, 9, 6, pal.stone);
      tb.hline(4, 5, 9, pal.stoneHi);
      tb.rect(18, 19, 8, 7, mix(pal.stone, pal.dark, 0.3));
      for (let i = 0; i < 5; i++) tb.px(5 + i * 2, 8, pal.hi);
      speckle(tb, s, 5, pal.stoneHi);
    }

    if (v === 2) {
      for (let i = 0; i < 4; i++) {
        const x = 2 + i * 7;
        tb.line(x, 24, x + 5, 19, pal.detail, 1);
        tb.px(x + 2, 21, pal.accent);
      }
      tb.rect(3, 3, 6, 2, pal.accent);
      tb.rect(21, 25, 7, 2, pal.detail);
    }

    if (v === 3) {
      for (let y = 0; y < TS; y++) {
        for (let x = 0; x < TS; x++) {
          if ((x + y) % 12 < 6) tb.px(x, y, 0xe8c020);
          else tb.px(x, y, 0x1a1a22);
        }
      }
      tb.rect(0, 0, TS, 3, pal.deep);
      tb.rect(0, TS - 3, TS, 3, pal.deep);
      tb.hline(0, 3, TS, pal.hi);
    }

    if (v === 4) {
      tb.rect(0, 12, TS, 8, pal.deep);
      tb.hline(0, 12, TS, pal.stone);
      tb.hline(0, 19, TS, pal.stone);
      tb.hline(0, 15, TS, pal.accent);
      tb.hline(0, 16, TS, pal.glow);
      for (let i = 0; i < 4; i++) {
        tb.rect(4 + i * 8, 14, 3, 3, pal.detail);
        tb.px(5 + i * 8, 15, pal.glow);
      }
    }

    if (v === 5) {
      tb.rect(3, 3, 12, 10, pal.stone);
      tb.hline(3, 3, 12, pal.stoneHi);
      tb.rect(17, 17, 12, 10, mix(pal.stone, pal.dark, 0.2));
      for (let i = 0; i < 4; i++) {
        tb.px(5 + i * 3, 5, pal.hi);
        tb.px(19 + i * 3, 19, pal.hi);
      }
      tb.line(3, 13, 15, 13, pal.accent, 1);
      tb.line(17, 27, 29, 27, pal.detail, 1);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function swampTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 59;
    baseFill(tb, pal, s, [pal.dark, pal.mid, pal.base], 3, 2);
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(hash2(i, 2, s) * TS);
      const y = Math.floor(hash2(i, 6, s) * TS);
      tb.disc(x, y, 2 + Math.floor(hash2(i, 8, s) * 2), pal.light);
      tb.px(x, y - 1, pal.hi);
    }

    if (v === 0 || v === 1) {
      for (let i = 0; i < 3; i++) {
        const x = 4 + i * 10;
        tb.line(x, 6, x + 1, 12, pal.dark, 1);
        tb.line(x + 1, 12, x, 18, pal.dark, 1);
        tb.px(x, 18, pal.mid);
      }
      speckle(tb, s, 7, pal.accent);
    }

    if (v === 2) {
      for (let i = 0; i < 4; i++) {
        const x = 3 + i * 7;
        tb.vline(x, 20, 5, pal.mid);
        tb.px(x, 19, pal.hi);
        tb.px(x + 1, 18, pal.accent);
      }
      tb.px(20, 8, pal.detail);
      tb.px(21, 8, pal.detail);
      tb.px(20, 9, pal.hi);
    }

    if (v === 3) {
      tb.rect(0, 0, TS, TS, 0x3a2a18);
      plankRun(tb, 0, 8, 0x5a3a24, 0x7a5230, 0x1a1208);
      plankRun(tb, 8, 8, 0x5a3a24, 0x8a5a34, 0x1a1208);
      plankRun(tb, 16, 8, 0x4a301e, 0x7a5230, 0x1a1208);
      plankRun(tb, 24, 8, 0x5a3a24, 0x8a5a34, 0x1a1208);
      for (let i = 0; i < 6; i++) tb.px(2 + i * 5, 2 + (i % 3) * 8, pal.hi);
      tb.px(12, 12, pal.stoneHi);
      tb.px(20, 28, pal.stoneHi);
    }

    if (v === 4) {
      tb.disc(16, 16, 10, pal.deep);
      tb.disc(16, 16, 9, pal.stone);
      tb.disc(15, 15, 6, mix(pal.stone, pal.light, 0.4));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        tb.px(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 9, pal.hi);
      }
      tb.px(13, 14, pal.accent);
      tb.px(19, 18, pal.accent);
    }

    if (v === 5) {
      tb.rect(0, 0, TS, TS, 0x123a24);
      for (let i = 0; i < TS; i++) {
        tb.px(i, 3 + Math.round(Math.sin(i * 0.5) * 1), pal.accent);
        tb.px(i, 4, pal.detail);
      }
      for (let i = 0; i < 3; i++) {
        const x = 6 + i * 9;
        tb.ring(x, 18, 3 + i, pal.accent);
        tb.px(x, 18, pal.glow);
      }
      tb.rect(0, 26, TS, 6, mix(pal.dark, pal.mid, 0.5));
      speckle(tb, s, 5, pal.hi);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

function astralTiles(pal: BiomePalette, seed: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const tb = new TB();
    const s = seed + v * 61;
    baseFill(tb, pal, s, [pal.deep, pal.dark, pal.mid], 2, 2);
    for (let i = 0; i < TS; i += 16) {
      tb.vline(i, 0, TS, pal.deep);
      tb.hline(0, i, TS, pal.deep);
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(hash2(i, 2, s) * TS);
      const y = Math.floor(hash2(i, 6, s) * TS);
      tb.px(x, y, pal.detail);
    }

    if (v === 0 || v === 1) {
      for (let i = 0; i < 4; i++) {
        const x = 4 + i * 7;
        tb.line(x, 5, x + 2, 11, pal.light, 1);
        tb.line(x + 2, 11, x + 1, 18, pal.light, 1);
        tb.px(x + 1, 18, pal.accent);
      }
      speckle(tb, s, 5, pal.glow);
    }

    if (v === 2) {
      for (let i = 0; i < 3; i++) {
        const x = 5 + i * 9;
        tb.px(x, 6, pal.detail);
        tb.px(x + 1, 7, pal.detail);
        tb.px(x, 8, pal.detail);
      }
      tb.line(3, 24, 12, 21, pal.accent, 1);
      tb.line(12, 21, 18, 25, pal.accent, 1);
      tb.px(12, 21, pal.glow);
    }

    if (v === 3) {
      tb.rect(0, 0, TS, TS, mix(pal.dark, pal.mid, 0.5));
      for (let a = 0; a < TAU; a += 0.1) {
        tb.px(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 7, pal.detail);
        tb.px(16 + Math.cos(a) * 6, 16 + Math.sin(a) * 4, pal.accent);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        tb.px(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 7, pal.glow);
      }
      for (const [cx, cy] of [[4, 4], [27, 4], [4, 27], [27, 27]]) {
        tb.px(cx, cy, pal.detail);
        tb.px(cx + 1, cy, pal.accent);
        tb.px(cx, cy + 1, pal.accent);
      }
      tb.line(10, 10, 22, 22, pal.accent, 1);
      tb.line(22, 10, 10, 22, pal.accent, 1);
    }

    if (v === 4) {
      tb.rect(0, 0, TS, TS, mix(pal.deep, pal.dark, 0.5));
      crack(tb, [[3, 2], [8, 8], [7, 15], [13, 22], [12, 30]], pal.accent, pal.glow);
      crack(tb, [[22, 1], [19, 8], [24, 15], [21, 23], [27, 30]], pal.accent, pal.glow);
      crack(tb, [[10, 12], [16, 13], [19, 11]], pal.detail, pal.glow);
      tb.px(8, 8, pal.glow);
      tb.px(24, 15, pal.glow);
    }

    if (v === 5) {
      tb.rect(0, 0, TS, 2, pal.detail);
      tb.rect(0, TS - 2, TS, 2, pal.detail);
      for (let i = 0; i < 8; i++) {
        const x = 2 + i * 4;
        tb.px(x, 5, pal.accent);
        tb.px(x + 1, 6, pal.accent);
        tb.px(x, 7, pal.accent);
        tb.px(x + 2, 5, pal.glow);
      }
      tb.line(4, 20, 12, 26, pal.detail, 1);
      tb.line(12, 26, 20, 20, pal.detail, 1);
      tb.px(12, 26, pal.glow);
    }
    out.push(tb.toCanvas());
  }
  return out;
}

const TILE_BUILDERS: Record<BiomeArchetype, (pal: BiomePalette, seed: number) => HTMLCanvasElement[]> = {
  ancient_forest: forestTiles,
  sun_desert: desertTiles,
  magma_forge: magmaTiles,
  frost_tundra: frostTiles,
  cyber_ruins: cyberTiles,
  toxic_swamp: swampTiles,
  astral_void: astralTiles,
};

// ═════════════════════════════════════════════════════════════════════════════
// 5. ARENA RIM WALLS
// ═════════════════════════════════════════════════════════════════════════════

export interface BorderArt {
  size: number;
  top: HTMLCanvasElement;
  bottom: HTMLCanvasElement;
  left: HTMLCanvasElement;
  right: HTMLCanvasElement;
  corners: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  hasStars: boolean;
}

function drawWallFace(tb: TB, pal: BiomePalette, seed: number, side: 'top' | 'bottom' | 'left' | 'right'): void {
  const s = seed + side.length * 13;
  // back mass
  tb.rect(0, 0, TS, 18, pal.deep);
  for (let i = 0; i < TS; i++) {
    const h = 6 + Math.floor(hash2(i, 1, s) * 9);
    tb.rect(i, 18 - h, 1, h, mix(pal.dark, pal.mid, 0.4));
  }
  // face
  tb.rect(0, 18, TS, 14, pal.dark);
  for (let i = 0; i < TS; i += 3) {
    const h = 8 + Math.floor(hash2(i, 4, s) * 5);
    tb.rect(i, 18, 1, h, pal.mid);
    tb.px(i + 1, 19, pal.light);
  }
  tb.hline(0, 18, TS, pal.light);
  tb.hline(0, 19, TS, mix(pal.light, pal.hi, 0.4));
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 6; i++) {
    const x = Math.floor(hash2(i, 7, s) * TS);
    tb.rect(x, 22, 2, 5, pal.mid);
  }
  speckle(tb, s, 8, pal.hi);
}

function forestWall(tb: TB, pal: BiomePalette, seed: number): void {
  tb.rect(0, 0, TS, TS, pal.deep);
  for (let i = 0; i < 9; i++) {
    const x = Math.floor(hash2(i, 1, seed) * TS);
    const y = 2 + Math.floor(hash2(i, 3, seed) * 12);
    const r = 3 + Math.floor(hash2(i, 5, seed) * 4);
    tb.disc(x, y, r + 1, pal.deep);
    tb.disc(x, y, r, pal.dark);
    tb.disc(x - 1, y - 1, Math.max(1, r - 2), pal.mid);
    tb.px(x - 1, y - 2, pal.light);
  }
  for (let i = 0; i < 20; i++) {
    const x = Math.floor(hash2(i, 4, seed) * TS);
    const y = 2 + Math.floor(hash2(i, 7, seed) * 14);
    tb.px(x, y, i % 3 === 0 ? pal.light : pal.hi);
    if (i % 4 === 0) tb.px(x + 1, y, pal.mid);
  }
  drawWallFace(tb, pal, seed, 'top');
  // hanging vines + moss
  for (let i = 0; i < 4; i++) {
    const x = 4 + i * 8;
    const h = 6 + Math.floor(hash2(i, 8, seed) * 8);
    tb.vline(x, 18, h, pal.dark);
    for (let j = 0; j < h; j += 3) tb.px(x + (j % 2), 18 + j, pal.light);
  }
  for (let i = 0; i < 6; i++) {
    const x = Math.floor(hash2(i, 2, seed) * TS);
    tb.rect(x, 28, 3, 3, pal.mid);
    tb.px(x, 28, pal.hi);
  }
}

function desertWall(tb: TB, pal: BiomePalette, seed: number): void {
  tb.rect(0, 0, TS, TS, pal.deep);
  for (let row = 0; row < 4; row++) {
    const y = row * 5;
    const off = row % 2 ? 4 : 0;
    tb.rect(off, y, TS, 4, mix(pal.dark, pal.mid, 0.3 + row * 0.12));
    tb.hline(off, y, TS - off, pal.light);
    for (let i = 0; i < 4; i++) {
      const x = off + Math.floor(hash2(i, row, seed) * (TS - off));
      tb.px(x, y + 2, pal.hi);
    }
  }
  drawWallFace(tb, pal, seed, 'top');
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(hash2(i, 4, seed) * TS);
    tb.rect(x, 26, 4, 4, pal.mid);
    tb.hline(x, 26, 4, pal.light);
  }
  speckle(tb, seed, 6, pal.hi);
}

function magmaWall(tb: TB, pal: BiomePalette, seed: number): void {
  tb.rect(0, 0, TS, TS, pal.deep);
  // glowing lava beyond the rim
  tb.rect(0, 0, TS, 6, pal.deep);
  for (let i = 0; i < TS; i++) {
    const h = 2 + Math.floor(hash2(i, 1, seed) * 4);
    tb.rect(i, 0, 1, h, pal.accent);
    tb.px(i, h, pal.glow);
  }
  // jagged obsidian rim
  for (let i = 0; i < 7; i++) {
    const x = i * 5;
    const h = 5 + Math.floor(hash2(i, 3, seed) * 8);
    tb.poly([[x, 12], [x + 2, 12 - h], [x + 4, 12]], pal.deep);
    tb.poly([[x + 1, 12], [x + 2, 12 - h + 1], [x + 3, 12]], pal.stone);
    tb.px(x + 2, 12 - h + 2, pal.accent);
  }
  tb.rect(0, 12, TS, 20, pal.dark);
  for (let i = 0; i < TS; i += 4) {
    const h = 8 + Math.floor(hash2(i, 6, seed) * 8);
    tb.rect(i, 12, 2, h, pal.mid);
    tb.px(i + 1, 13, pal.accent);
  }
  tb.hline(0, 12, TS, pal.stoneHi);
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(hash2(i, 8, seed) * TS);
    tb.line(x, 20, x + 2, 26, pal.accent, 1);
    tb.px(x + 1, 26, pal.glow);
  }
  speckle(tb, seed, 5, pal.detail);
}

function frostWall(tb: TB, pal: BiomePalette, seed: number): void {
  tb.rect(0, 0, TS, TS, pal.deep);
  tb.rect(0, 0, TS, 3, pal.dark);
  for (let i = 0; i < 7; i++) {
    const x = i * 5;
    const h = 6 + Math.floor(hash2(i, 2, seed) * 10);
    tb.poly([[x, 14], [x + 2, 14 - h], [x + 4, 14]], pal.mid);
    tb.poly([[x + 1, 14], [x + 2, 14 - h + 1], [x + 3, 14]], pal.light);
    tb.line(x + 2, 14 - h + 1, x + 2, 12, pal.hi, 1);
  }
  tb.rect(0, 14, TS, 18, pal.dark);
  for (let i = 0; i < TS; i += 5) {
    const h = 8 + Math.floor(hash2(i, 5, seed) * 8);
    tb.rect(i, 14, 2, h, pal.mid);
    tb.px(i + 1, 15, pal.light);
  }
  tb.hline(0, 14, TS, pal.hi);
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 4; i++) {
    const x = Math.floor(hash2(i, 7, seed) * TS);
    tb.line(x, 20, x + 3, 27, pal.light, 1);
    tb.px(x + 1, 22, pal.glow);
  }
  speckle(tb, seed, 6, pal.glow);
}

function cyberWall(tb: TB, pal: BiomePalette, seed: number): void {
  void seed;
  tb.rect(0, 0, TS, TS, pal.deep);
  tb.rect(0, 0, TS, 12, pal.dark);
  for (let i = 0; i < 4; i++) {
    const x = i * 8;
    tb.rect(x, 2, 7, 8, pal.mid);
    tb.hline(x, 2, 7, pal.stoneHi);
    tb.px(x + 3, 5, pal.hi);
  }
  tb.rect(0, 12, TS, 20, pal.mid);
  for (let i = 0; i < 4; i++) {
    const x = i * 8;
    tb.rect(x + 1, 14, 6, 12, pal.base);
    tb.hline(x + 1, 14, 6, pal.light);
    tb.px(x + 3, 17, pal.stoneHi);
    tb.px(x + 3, 23, pal.stoneHi);
  }
  // beacon strip
  for (let i = 0; i < TS; i += 6) {
    tb.rect(i, 20, 4, 3, i % 12 ? pal.accent : pal.detail);
    tb.px(i + 1, 21, pal.glow);
  }
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 3; i++) {
    const x = 4 + i * 10;
    tb.line(x, 24, x + 4, 28, pal.detail, 1);
  }
}

function swampWall(tb: TB, pal: BiomePalette, seed: number): void {
  tb.rect(0, 0, TS, TS, pal.deep);
  tb.rect(0, 0, TS, 5, 0x0a1a14);
  for (let i = 0; i < TS; i += 4) tb.px(i, 2 + (i % 3), pal.accent);
  for (let i = 0; i < 5; i++) {
    const x = i * 7;
    const h = 6 + Math.floor(hash2(i, 2, seed) * 9);
    tb.poly([[x, 14], [x + 2, 14 - h], [x + 5, 14]], pal.dark);
    tb.poly([[x + 1, 14], [x + 2, 14 - h + 2], [x + 4, 14]], pal.mid);
    tb.px(x + 2, 14 - h + 2, pal.hi);
  }
  tb.rect(0, 14, TS, 18, pal.mid);
  for (let i = 0; i < TS; i += 3) {
    const h = 8 + Math.floor(hash2(i, 5, seed) * 8);
    tb.rect(i, 14, 1, h, pal.dark);
    tb.px(i + 1, 15, pal.light);
  }
  tb.hline(0, 14, TS, pal.hi);
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 6; i++) {
    const x = Math.floor(hash2(i, 7, seed) * TS);
    tb.vline(x, 24, 4, pal.light);
    tb.px(x, 23, pal.accent);
  }
  speckle(tb, seed, 5, pal.accent);
}

function astralWall(tb: TB, pal: BiomePalette, seed: number): void {
  // crumbled rim: transparent gaps let the starfield through
  tb.rect(0, 0, TS, 4, pal.deep);
  for (let i = 0; i < 6; i++) {
    const x = i * 5;
    const h = 4 + Math.floor(hash2(i, 2, seed) * 7);
    tb.poly([[x, 12], [x + 2, 12 - h], [x + 4, 12]], pal.dark);
    tb.poly([[x + 1, 12], [x + 2, 12 - h + 1], [x + 3, 12]], pal.mid);
    tb.px(x + 2, 12 - h + 2, pal.detail);
  }
  tb.rect(0, 12, TS, 18, pal.dark);
  for (let i = 0; i < TS; i += 4) {
    const h = 8 + Math.floor(hash2(i, 5, seed) * 8);
    tb.rect(i, 12, 2, h, pal.mid);
    tb.px(i + 1, 13, pal.light);
  }
  tb.hline(0, 12, TS, pal.detail);
  tb.rect(0, 30, TS, 2, pal.deep);
  for (let i = 0; i < 4; i++) {
    const x = 3 + i * 8;
    tb.px(x, 22, pal.detail);
    tb.px(x + 1, 23, pal.accent);
    tb.px(x, 24, pal.detail);
    tb.px(x + 2, 22, pal.glow);
  }
  // knock out a few chunks so the starfield peeks through
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(hash2(i, 9, seed) * TS);
    const y = 4 + Math.floor(hash2(i, 11, seed) * 8);
    tb.pxa(x, y, 0, 0);
    tb.pxa(x + 1, y, 0, 0);
    tb.pxa(x, y + 1, 0, 0);
  }
}

const WALL_BUILDERS: Record<BiomeArchetype, (tb: TB, pal: BiomePalette, seed: number) => void> = {
  ancient_forest: forestWall,
  sun_desert: desertWall,
  magma_forge: magmaWall,
  frost_tundra: frostWall,
  cyber_ruins: cyberWall,
  toxic_swamp: swampWall,
  astral_void: astralWall,
};

function buildBorder(arch: BiomeArchetype, pal: BiomePalette, seed: number): BorderArt {
  const wall = new TB();
  WALL_BUILDERS[arch](wall, pal, seed);
  const wallCanvas = wall.toCanvas();

  // corner cap: same material, faces south + east
  const corner = new TB();
  const cSeed = seed + 101;
  WALL_BUILDERS[arch](corner, pal, cSeed);
  // heavy corner stone
  corner.rect(20, 20, 12, 12, pal.deep);
  corner.rect(21, 21, 10, 10, pal.mid);
  corner.hline(21, 21, 10, pal.light);
  corner.px(23, 23, pal.hi);
  corner.px(28, 28, pal.dark);
  const cornerCanvas = corner.toCanvas();

  return {
    size: TS,
    top: wallCanvas,
    bottom: rotateCanvas(wallCanvas, 180),
    left: rotateCanvas(wallCanvas, 270),
    right: rotateCanvas(wallCanvas, 90),
    corners: [
      cornerCanvas,
      rotateCanvas(cornerCanvas, 90),
      rotateCanvas(cornerCanvas, 270),
      rotateCanvas(cornerCanvas, 180),
    ],
    hasStars: arch === 'astral_void',
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 6. TALL LANDMARKS
// ═════════════════════════════════════════════════════════════════════════════

export interface LandmarkSprites {
  center: HTMLCanvasElement;
  satellite: HTMLCanvasElement;
  shadow: HTMLCanvasElement;
  centerW: number;
  centerH: number;
  satW: number;
  satH: number;
  shadowW: number;
  shadowH: number;
  centerYOff: number;
  satYOff: number;
  glow: number;
  glowR: number;
  glowY: number;
  satGlow: number;
  satGlowR: number;
  satGlowY: number;
}

interface LmGlow { c: number; r: number; f: number }

const LM_GLOW: Record<BiomeArchetype, { center: LmGlow; sat: LmGlow }> = {
  ancient_forest: { center: { c: 0xffe08a, r: 22, f: 0.46 }, sat: { c: 0x8fd06a, r: 14, f: 0.34 } },
  sun_desert: { center: { c: 0xffe0a0, r: 18, f: 0.3 }, sat: { c: 0xe8d2a0, r: 10, f: 0.3 } },
  magma_forge: { center: { c: 0xff8a3a, r: 34, f: 0.64 }, sat: { c: 0xff6a1a, r: 16, f: 0.36 } },
  frost_tundra: { center: { c: 0x9fe8ff, r: 20, f: 0.4 }, sat: { c: 0x9fe8ff, r: 12, f: 0.38 } },
  cyber_ruins: { center: { c: 0x38e8ff, r: 30, f: 0.3 }, sat: { c: 0x38e8ff, r: 16, f: 0.3 } },
  toxic_swamp: { center: { c: 0x7aff5a, r: 20, f: 0.4 }, sat: { c: 0x7aff5a, r: 12, f: 0.34 } },
  astral_void: { center: { c: 0xb98bff, r: 30, f: 0.35 }, sat: { c: 0xffe58a, r: 14, f: 0.3 } },
};

const LM_FEET: Record<BiomeArchetype, { center: number; sat: number }> = {
  ancient_forest: { center: -18, sat: 0 },
  sun_desert: { center: -14, sat: 0 },
  magma_forge: { center: -26, sat: 0 },
  frost_tundra: { center: -8, sat: 0 },
  cyber_ruins: { center: -24, sat: 0 },
  toxic_swamp: { center: -10, sat: 0 },
  astral_void: { center: -40, sat: 0 },
};

function drawTree(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const cx = w * 0.5;
  const base = h - 4;
  // roots
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.44;
    const len = w * (wide ? 0.23 : 0.2) * (0.65 + hash2(i, 2, seed) * 0.6);
    const ex = cx + Math.cos(a) * len;
    const ey = base + Math.abs(Math.sin(a)) * len * 0.32;
    sb.line(cx, base, ex, ey, OUT, 4);
    sb.line(cx, base, ex, ey, pal.dark, 3);
    sb.line(cx, base - 1, ex, ey - 1, pal.mid, 1);
  }
  // gnarled trunk
  const top = h * 0.3;
  for (let y = base; y > top; y -= 2) {
    const t = (base - y) / (base - top);
    const x = cx + Math.sin(t * 3.4 + seed) * w * 0.035 - t * w * 0.015;
    const tw = w * (0.17 - t * 0.065);
    sb.rect(x - tw / 2 - 1, y, tw + 2, 2, OUT);
    sb.rect(x - tw / 2, y, tw, 2, pal.dark);
    sb.rect(x - tw / 2 + 1, y, Math.max(1, tw - 2), 2, pal.mid);
    sb.px(x - tw / 2 + 1, y, pal.light);
  }
  // canopy
  const blobs: Array<[number, number, number]> = [
    [0.5, 0.16, 0.29], [0.31, 0.24, 0.21], [0.69, 0.24, 0.21],
    [0.41, 0.34, 0.19], [0.59, 0.34, 0.19], [0.5, 0.28, 0.23],
  ];
  for (const [bx, by, br] of blobs) {
    const x = bx * w, y = by * h, r = br * w;
    sb.disc(x, y, r + 1, OUT);
    sb.disc(x, y, r, pal.dark);
    sb.disc(x - r * 0.15, y - r * 0.18, r * 0.78, pal.base);
    sb.disc(x - r * 0.25, y - r * 0.3, r * 0.5, pal.mid);
    sb.disc(x - r * 0.3, y - r * 0.38, r * 0.28, pal.light);
  }
  // leaf speckles
  for (let i = 0; i < 26; i++) {
    const a = hash2(i, 1, seed) * TAU;
    const rad = Math.sqrt(hash2(i, 4, seed)) * w * 0.34;
    const x = cx + Math.cos(a) * rad;
    const y = h * 0.24 + Math.sin(a) * rad * 0.62;
    sb.px(x, y, i % 3 === 0 ? pal.hi : pal.light);
  }
  // hanging vines
  for (let i = 0; i < 3; i++) {
    const x = w * (0.3 + i * 0.2);
    const len = h * (0.1 + hash2(i, 6, seed) * 0.1);
    for (let j = 0; j < len; j += 2) {
      sb.px(x + Math.round(Math.sin(j * 0.4 + i) * 2), h * 0.34 + j, pal.dark);
      sb.px(x + Math.round(Math.sin(j * 0.4 + i) * 2) + 1, h * 0.34 + j, pal.mid);
    }
  }
  // hanging shrine lantern
  const lx = w * 0.63, ly = h * 0.48;
  sb.line(lx, h * 0.36, lx, ly, pal.deep, 1);
  sb.rect(lx - 3, ly, 7, 6, OUT);
  sb.rect(lx - 2, ly + 1, 5, 4, pal.stone);
  sb.rect(lx - 1, ly + 2, 3, 2, 0xffe08a);
  sb.px(lx, ly + 2, 0xfff3b0);
}

function drawArch(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const base = h - 4;
  const lw = w * (wide ? 0.15 : 0.18);
  const lx = w * (wide ? 0.17 : 0.2);
  const rx = w - lx - lw;
  const topY = h * 0.24;
  // pillars
  for (const x of [lx, rx]) {
    sb.rect(x - 1, topY - 1, lw + 2, base - topY + 1, OUT);
    sb.rect(x, topY, lw, base - topY, pal.dark);
    sb.rect(x + 1, topY, lw - 2, base - topY, pal.stone);
    sb.hline(x + 1, topY, lw - 2, pal.stoneHi);
    sb.vline(x + 1, topY + 1, base - topY - 1, pal.light);
    sb.vline(x + lw - 2, topY + 1, base - topY - 1, pal.dark);
    for (let i = 0; i < 4; i++) {
      const yy = topY + 8 + i * Math.floor((base - topY) / 5);
      sb.hline(x + 2, yy, lw - 4, mix(pal.stone, pal.dark, 0.4));
    }
    // moss
    for (let i = 0; i < 5; i++) {
      const mx = x + Math.floor(hash2(i, 2, seed) * lw);
      const my = topY + Math.floor(hash2(i, 5, seed) * (base - topY));
      sb.px(mx, my, pal.light);
      sb.px(mx + 1, my, pal.mid);
    }
  }
  // lintel
  const ly = topY - h * 0.08;
  sb.rect(lx - 2, ly - 1, rx + lw - lx + 4, h * 0.1 + 2, OUT);
  sb.rect(lx - 1, ly, rx + lw - lx + 2, h * 0.1, pal.stone);
  sb.hline(lx - 1, ly, rx + lw - lx + 2, pal.stoneHi);
  sb.hline(lx - 1, ly + h * 0.1 - 1, rx + lw - lx + 2, pal.dark);
  // keystone + rune
  const kx = w * 0.5, ky = ly + h * 0.045;
  sb.rect(kx - 4, ky - 4, 9, 9, pal.dark);
  sb.rect(kx - 3, ky - 3, 7, 7, pal.mid);
  sb.px(kx, ky - 2, pal.accent);
  sb.px(kx - 1, ky - 1, pal.accent);
  sb.px(kx + 1, ky, pal.accent);
  sb.px(kx - 1, ky + 1, pal.accent);
  sb.px(kx, ky + 2, pal.accent);
  // base rubble
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(hash2(i, 7, seed) * w);
    sb.rect(x, base - 2, 4, 3, pal.dark);
    sb.px(x, base - 2, pal.stone);
  }
}

function drawObelisk(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const base = h - 5;
  const cx = w * 0.5;
  const topY = h * 0.1;
  const bw = w * (wide ? 0.2 : 0.26);
  const tw = bw * 0.55;
  // obelisk silhouette
  sb.poly([[cx - bw / 2 - 1, base + 1], [cx + bw / 2 + 1, base + 1], [cx + tw / 2 + 1, topY - 1], [cx - tw / 2 - 1, topY - 1]], OUT);
  sb.poly([[cx - bw / 2, base], [cx + bw / 2, base], [cx + tw / 2, topY], [cx - tw / 2, topY]], pal.stone);
  sb.poly([[cx - bw / 2 + 2, base - 1], [cx - bw / 2 + 4, topY + 1], [cx - tw / 2 + 2, topY + 1], [cx - bw / 2 + 2, base - 1]], pal.stoneHi);
  sb.poly([[cx + bw / 2 - 3, base - 1], [cx + tw / 2 - 1, topY + 1], [cx + tw / 2 - 3, topY + 1], [cx + bw / 2 - 5, base - 1]], pal.dark);
  // glyph band
  const gy = h * 0.42;
  sb.rect(cx - bw * 0.28, gy, bw * 0.56, h * 0.12, mix(pal.dark, pal.stone, 0.5));
  for (let i = 0; i < 4; i++) {
    sb.px(cx - bw * 0.2 + i * bw * 0.14, gy + 3, pal.detail);
    sb.px(cx - bw * 0.2 + i * bw * 0.14, gy + 5, pal.accent);
  }
  // cracks
  sb.line(cx + 2, topY + 4, cx - 1, h * 0.34, pal.dark, 1);
  sb.line(cx - 1, h * 0.34, cx + 2, h * 0.55, pal.dark, 1);
  sb.line(cx + 2, h * 0.55, cx, h * 0.78, pal.dark, 1);
  // sand drift
  sb.rect(cx - bw * 0.7, base - 2, bw * 1.4, 4, pal.light);
  sb.hline(cx - bw * 0.7, base - 2, bw * 1.4, pal.hi);
  if (wide) {
    // two broken flanking columns
    for (const side of [-1, 1]) {
      const x = cx + side * w * 0.31;
      const colH = h * (0.34 + hash2(side > 0 ? 1 : 0, 3, seed) * 0.16);
      sb.rect(x - 5, base - colH, 11, colH, OUT);
      sb.rect(x - 4, base - colH, 9, colH, pal.stone);
      sb.hline(x - 4, base - colH, 9, pal.stoneHi);
      for (let i = 0; i < 3; i++) sb.vline(x - 2 + i * 2, base - colH + 3, colH - 6, pal.dark);
      sb.rect(x - 6, base - 2, 13, 3, pal.light);
    }
  }
}

function drawCauldron(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const cx = w * 0.5;
  const base = h - 8;
  const bw = w * (wide ? 0.68 : 0.56);
  const bowlTop = h * 0.52;
  // legs
  for (const side of [-1, 0, 1]) {
    const x = cx + side * bw * 0.3;
    sb.rect(x - 3, base - 6, 7, 8, OUT);
    sb.rect(x - 2, base - 6, 5, 8, pal.dark);
    sb.px(x - 2, base - 6, pal.stone);
  }
  // bowl
  sb.poly([[cx - bw / 2 - 1, bowlTop - 1], [cx + bw / 2 + 1, bowlTop - 1], [cx + bw * 0.32, base + 1], [cx - bw * 0.32, base + 1]], OUT);
  sb.poly([[cx - bw / 2, bowlTop], [cx + bw / 2, bowlTop], [cx + bw * 0.32, base], [cx - bw * 0.32, base]], pal.dark);
  sb.poly([[cx - bw / 2 + 2, bowlTop + 2], [cx + bw / 2 - 2, bowlTop + 2], [cx + bw * 0.28, base - 1], [cx - bw * 0.28, base - 1]], pal.stone);
  // rim
  sb.rect(cx - bw / 2 - 2, bowlTop - 3, bw + 4, 4, pal.stoneHi);
  sb.hline(cx - bw / 2 - 2, bowlTop - 3, bw + 4, pal.hi);
  // lava
  sb.rect(cx - bw * 0.4, bowlTop + 1, bw * 0.8, 7, pal.accent);
  sb.hline(cx - bw * 0.38, bowlTop + 1, bw * 0.76, pal.glow);
  for (let i = 0; i < 5; i++) {
    const x = cx - bw * 0.32 + i * bw * 0.14;
    sb.px(x, bowlTop + 2 + (i % 2), 0xfff3c0);
  }
  // glowing cracks on bowl
  for (let i = 0; i < 4; i++) {
    const x = cx - bw * 0.24 + i * bw * 0.16;
    sb.line(x, bowlTop + 8, x + 2, base - 2, pal.accent, 1);
    sb.px(x + 1, base - 3, pal.glow);
  }
  // embers
  for (let i = 0; i < 5; i++) {
    const x = cx + (hash2(i, 2, seed) - 0.5) * bw * 0.8;
    const y = bowlTop - 6 - hash2(i, 5, seed) * 18;
    sb.px(x, y, pal.glow);
    sb.px(x + 1, y + 1, pal.accent);
  }
  // side handles
  for (const side of [-1, 1]) {
    sb.rect(cx + side * bw * 0.52 - 2, bowlTop + 4, 4, 8, pal.dark);
    sb.px(cx + side * bw * 0.52, bowlTop + 6, pal.stoneHi);
  }
}

function drawMonolith(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const base = h - 4;
  const shards: Array<[number, number, number]> = wide
    ? [[0.24, 0.12, 0.2], [0.76, 0.12, 0.2]]
    : [[0.5, 0.06, 0.3]];
  for (const [fx, fy, fr] of shards) {
    const x = w * fx;
    const top = h * fy;
    const r = w * fr;
    // dark silhouette
    sb.poly([[x - r - 1, base + 1], [x + r + 1, base + 1], [x + r * 0.7, top - 1], [x + r * 0.1, top - r * 0.2], [x - r * 0.6, top + r * 0.1]], OUT);
    // body
    sb.poly([[x - r, base], [x + r, base], [x + r * 0.65, top], [x + r * 0.1, top - r * 0.15], [x - r * 0.55, top + r * 0.12]], pal.mid);
    // lit left face
    sb.poly([[x - r, base], [x - r * 0.2, base], [x + r * 0.05, top - r * 0.1], [x - r * 0.5, top + r * 0.12]], pal.light);
    sb.poly([[x - r * 0.85, base], [x - r * 0.4, base], [x - r * 0.2, top + r * 0.2], [x - r * 0.55, top + r * 0.14]], pal.hi);
    // shadow right face
    sb.poly([[x + r * 0.2, base], [x + r, base], [x + r * 0.65, top], [x + r * 0.3, top + r * 0.1]], pal.dark);
    // internal cracks
    sb.line(x - r * 0.1, top + r * 0.3, x + r * 0.2, h * 0.5, pal.detail, 1);
    sb.line(x + r * 0.2, h * 0.5, x - r * 0.15, h * 0.72, pal.detail, 1);
    sb.px(x - r * 0.1, h * 0.5, pal.glow);
    // snow cap
    sb.hline(x - r * 0.7, top + r * 0.1, r * 1.1, pal.hi);
  }
  if (wide) {
    // low central altar leaves the spawn lane open
    const ax = w * 0.5, ay = base - 16;
    sb.rect(ax - 12, ay, 24, 17, OUT);
    sb.rect(ax - 11, ay + 1, 22, 15, pal.mid);
    sb.hline(ax - 11, ay + 1, 22, pal.light);
    sb.rect(ax - 7, ay + 5, 14, 6, pal.dark);
    sb.px(ax, ay + 7, pal.accent);
    sb.px(ax - 1, ay + 8, pal.glow);
    sb.px(ax + 1, ay + 8, pal.glow);
  }
  // snow base
  sb.disc(w * 0.5, base, w * 0.42, pal.light);
  sb.disc(w * 0.5, base - 1, w * 0.38, pal.detail);
  for (let i = 0; i < 8; i++) {
    const x = w * (0.1 + hash2(i, 2, seed) * 0.8);
    sb.px(x, base - 2 - Math.floor(hash2(i, 4, seed) * 3), pal.hi);
  }
}

function drawPylon(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  void seed;
  const w = sb.w, h = sb.h;
  const base = h - 5;
  const cx = w * 0.5;
  const bw = w * (wide ? 0.24 : 0.3);
  const topY = h * 0.1;
  // column
  sb.rect(cx - bw / 2 - 1, topY - 1, bw + 2, base - topY + 1, OUT);
  sb.rect(cx - bw / 2, topY, bw, base - topY, pal.dark);
  sb.rect(cx - bw / 2 + 1, topY, bw - 2, base - topY, pal.stone);
  sb.hline(cx - bw / 2 + 1, topY, bw - 2, pal.stoneHi);
  for (let y = topY + 6; y < base; y += 10) {
    sb.hline(cx - bw / 2 + 1, y, bw - 2, pal.dark);
    sb.px(cx - bw / 2 + 3, y + 2, pal.hi);
  }
  // hazard base
  for (let i = 0; i < 6; i++) {
    const x = cx - bw / 2 + i * (bw / 6);
    sb.rect(x, base - 14, bw / 6, 12, i % 2 ? 0x1a1a22 : 0xe8c020);
  }
  sb.hline(cx - bw / 2, base - 14, bw, pal.deep);
  // conduit line
  sb.vline(cx, topY + 4, base - topY - 20, pal.accent);
  sb.vline(cx + 1, topY + 4, base - topY - 20, pal.glow);
  for (let i = 0; i < 5; i++) {
    const y = topY + 10 + i * 12;
    sb.rect(cx - 3, y, 7, 2, pal.detail);
    sb.px(cx - 2, y, pal.glow);
  }
  // glowing core
  const cy = h * 0.32;
  sb.disc(cx, cy, bw * 0.34 + 1, OUT);
  sb.disc(cx, cy, bw * 0.34, pal.deep);
  sb.disc(cx, cy, bw * 0.24, pal.accent);
  sb.disc(cx, cy, bw * 0.12, pal.glow);
  // antenna
  sb.line(cx, topY, cx, topY - h * 0.08, pal.dark, 2);
  sb.px(cx, topY - h * 0.08, pal.detail);
  sb.px(cx + 2, topY - h * 0.06, pal.accent);
  // side vents / cables
  for (const side of [-1, 1]) {
    sb.rect(cx + side * bw * 0.62 - 2, base - 20, 4, 18, pal.dark);
    sb.px(cx + side * bw * 0.62, base - 18, pal.accent);
    sb.line(cx + side * bw * 0.62, base - 2, cx + side * w * 0.36, base + 1, pal.deep, 2);
  }
  if (wide) {
    for (const side of [-1, 1]) {
      const x = cx + side * w * 0.3;
      sb.rect(x - 4, base - 30, 9, 30, pal.dark);
      sb.rect(x - 3, base - 28, 7, 26, pal.stone);
      sb.rect(x - 2, base - 24, 5, 8, pal.accent);
      sb.px(x - 1, base - 22, pal.glow);
    }
  }
}

function drawRootArch(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  const w = sb.w, h = sb.h;
  const base = h - 4;
  const cx = w * 0.5;
  // two thick roots curving into an arch
  for (const side of [-1, 1]) {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const x = cx + side * (w * 0.34 * (1 - t) + w * 0.04 * Math.sin(t * Math.PI));
      const y = base - t * h * 0.72;
      pts.push([x, y]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      sb.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], OUT, 7);
      sb.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], pal.dark, 5);
      sb.line(pts[i][0] - 1, pts[i][1], pts[i + 1][0] - 1, pts[i + 1][1], pal.mid, 2);
    }
    // root toes
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + side * (0.5 + i * 0.35);
      sb.line(cx + side * w * 0.34, base, cx + side * w * 0.34 + Math.cos(a) * w * 0.1, base + Math.abs(Math.sin(a)) * 4, pal.dark, 3);
    }
  }
  // canopy / root crown
  const cy = h * 0.2;
  sb.disc(cx, cy, w * 0.24 + 1, OUT);
  sb.disc(cx, cy, w * 0.24, pal.dark);
  sb.disc(cx, cy - 2, w * 0.2, pal.mid);
  sb.disc(cx - w * 0.06, cy - w * 0.08, w * 0.12, pal.base);
  // hanging moss
  for (let i = 0; i < 7; i++) {
    const x = cx + (hash2(i, 2, seed) - 0.5) * w * 0.5;
    const len = h * (0.06 + hash2(i, 5, seed) * 0.14);
    for (let j = 0; j < len; j += 2) sb.px(x + Math.round(Math.sin(j * 0.5 + i) * 1), cy + w * 0.16 + j, pal.light);
  }
  // glowing acid bulb
  const by = h * 0.42;
  sb.line(cx, cy + w * 0.18, cx, by - 4, pal.dark, 1);
  sb.disc(cx, by, 5, OUT);
  sb.disc(cx, by, 4, pal.accent);
  sb.px(cx - 1, by - 1, pal.glow);
  if (wide) {
    for (const side of [-1, 1]) {
      const x = cx + side * w * 0.36;
      sb.disc(x, base - 6, 5, pal.dark);
      sb.disc(x, base - 7, 4, pal.accent);
      sb.px(x - 1, base - 8, pal.glow);
    }
  }
}

function drawFloatingObelisk(sb: SB, pal: BiomePalette, seed: number, wide: boolean): void {
  void seed;
  const w = sb.w, h = sb.h;
  const cx = w * 0.5;
  const top = h * 0.06;
  const bottom = h * 0.56;
  const bw = w * (wide ? 0.22 : 0.28);
  const tw = bw * 0.5;
  // floating stone
  sb.poly([[cx - bw / 2 - 1, bottom + 1], [cx + bw / 2 + 1, bottom + 1], [cx + tw / 2 + 1, top - 1], [cx - tw / 2 - 1, top - 1]], OUT);
  sb.poly([[cx - bw / 2, bottom], [cx + bw / 2, bottom], [cx + tw / 2, top], [cx - tw / 2, top]], pal.stone);
  sb.poly([[cx - bw / 2 + 1, bottom - 1], [cx - tw / 2 + 1, top + 1], [cx - tw / 2 + 3, top + 1], [cx - bw / 2 + 3, bottom - 1]], pal.stoneHi);
  sb.poly([[cx + bw / 2 - 2, bottom - 1], [cx + tw / 2 - 1, top + 1], [cx + tw / 2 - 3, top + 1], [cx + bw / 2 - 4, bottom - 1]], pal.dark);
  // gold / violet runes
  for (let i = 0; i < 5; i++) {
    const y = top + h * 0.08 + i * h * 0.07;
    sb.px(cx - 2, y, i % 2 ? pal.accent : pal.detail);
    sb.px(cx + 1, y + 1, i % 2 ? pal.detail : pal.accent);
    sb.px(cx, y + 3, pal.glow);
  }
  // orbiting sparks
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const x = cx + Math.cos(a) * w * 0.34;
    const y = h * 0.34 + Math.sin(a) * h * 0.12;
    sb.px(x, y, i % 2 ? pal.glow : pal.accent);
    sb.px(x + 1, y + 1, pal.detail);
  }
  // rune base below (the "floor" of the floating landmark)
  const by = h * 0.72;
  sb.ring(cx, by, w * 0.3, pal.dark);
  sb.ring(cx, by, w * 0.24, pal.accent);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    sb.px(cx + Math.cos(a) * w * 0.3, by + Math.sin(a) * w * 0.14, pal.detail);
  }
  sb.px(cx, by, pal.glow);
  // glow tether
  for (let i = 0; i < 4; i++) sb.px(cx, bottom + 2 + i * 2, pal.accent);
  if (wide) {
    for (const side of [-1, 1]) {
      const x = cx + side * w * 0.34;
      sb.poly([[x - 4, by + 2], [x + 4, by + 2], [x + 2, by - 10], [x - 2, by - 10]], pal.mid);
      sb.px(x, by - 6, pal.glow);
    }
  }
}

const LANDMARK_BUILDERS: Record<BiomeArchetype, (sb: SB, pal: BiomePalette, seed: number, wide: boolean) => void> = {
  ancient_forest: drawTree,
  sun_desert: drawObelisk,
  magma_forge: drawCauldron,
  frost_tundra: drawMonolith,
  cyber_ruins: drawPylon,
  toxic_swamp: drawRootArch,
  astral_void: drawFloatingObelisk,
};

const SATELLITE_BUILDERS: Record<BiomeArchetype, (sb: SB, pal: BiomePalette, seed: number, wide: boolean) => void> = {
  ...LANDMARK_BUILDERS,
  ancient_forest: drawArch,
};

function buildShadow(): HTMLCanvasElement {
  const sb = new SB(72, 24);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 72; x++) {
      const dx = (x - 36) / 34;
      const dy = (y - 12) / 10;
      const d = dx * dx + dy * dy;
      if (d <= 1) {
        const a = Math.round(70 * (1 - d) + 18);
        sb.pxa(x, y, SHADOW, a);
      }
    }
  }
  return sb.toCanvas();
}

function buildLandmarkSprites(arch: BiomeArchetype, pal: BiomePalette, seed: number): LandmarkSprites {
  const centerW = 96, centerH = 112;
  const satW = 64, satH = 80;
  const center = new SB(centerW, centerH);
  LANDMARK_BUILDERS[arch](center, pal, seed, true);
  const satellite = new SB(satW, satH);
  SATELLITE_BUILDERS[arch](satellite, pal, seed + 77, false);
  const g = LM_GLOW[arch];
  return {
    center: center.toCanvas(),
    satellite: satellite.toCanvas(),
    shadow: buildShadow(),
    centerW, centerH, satW, satH,
    shadowW: 72, shadowH: 24,
    centerYOff: LM_FEET[arch].center,
    satYOff: LM_FEET[arch].sat,
    glow: g.center.c,
    glowR: g.center.r,
    glowY: Math.round(centerH * g.center.f),
    satGlow: g.sat.c,
    satGlowR: g.sat.r,
    satGlowY: Math.round(satH * g.sat.f),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 7. GROUND SEALS / DECALS
// ═════════════════════════════════════════════════════════════════════════════

export interface DecalArt {
  img: HTMLCanvasElement;
  w: number;
  h: number;
  ox: number;
  oy: number;
  additive: boolean;
  alpha: number;
  pulse: number;
  glow: number;
  glowR: number;
}

function buildDecals(arch: BiomeArchetype, pal: BiomePalette, seed: number): DecalArt[] {
  const out: DecalArt[] = [];
  if (arch === 'ancient_forest') {
    const sb = new SB(104, 44);
    for (let a = 0; a < TAU; a += 0.06) {
      const x = 52 + Math.cos(a) * 44;
      const y = 22 + Math.sin(a) * 15;
      sb.px(x, y, pal.stone);
      sb.px(x + 1, y, pal.stoneHi);
      if (Math.floor(a * 10) % 3 === 0) sb.px(x, y + 2, pal.mid);
    }
    for (let i = 0; i < 10; i++) {
      const x = 8 + Math.floor(hash2(i, 2, seed) * 88);
      const y = 6 + Math.floor(hash2(i, 5, seed) * 32);
      sb.px(x, y, pal.light);
    }
    out.push({ img: sb.toCanvas(), w: 104, h: 44, ox: 0, oy: 4, additive: false, alpha: 0.7, pulse: 0, glow: pal.glow, glowR: 26 });
  } else if (arch === 'sun_desert') {
    const sb = new SB(88, 26);
    for (let a = 0; a < TAU * 1.6; a += 0.08) {
      const r = 4 + a * 3.2;
      const x = 44 + Math.cos(a) * r;
      const y = 13 + Math.sin(a) * r * 0.38;
      sb.px(x, y, pal.light);
      sb.px(x + 1, y, pal.hi);
    }
    for (let i = 0; i < 8; i++) {
      const x = 6 + Math.floor(hash2(i, 3, seed) * 76);
      sb.px(x, 8 + Math.floor(hash2(i, 6, seed) * 12), pal.stoneHi);
    }
    out.push({ img: sb.toCanvas(), w: 88, h: 26, ox: 0, oy: 8, additive: false, alpha: 0.65, pulse: 0, glow: pal.glow, glowR: 18 });
  } else if (arch === 'magma_forge') {
    const sb = new SB(104, 48);
    sb.disc(52, 26, 24, pal.deep);
    sb.disc(52, 26, 21, pal.stone);
    sb.disc(52, 26, 17, pal.accent);
    sb.disc(52, 26, 11, pal.glow);
    sb.disc(50, 24, 5, 0xfff3c0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      sb.px(52 + Math.cos(a) * 20, 26 + Math.sin(a) * 20, pal.dark);
    }
    out.push({ img: sb.toCanvas(), w: 104, h: 48, ox: 0, oy: 0, additive: true, alpha: 0.55, pulse: 1, glow: 0xff8a3a, glowR: 40 });
  } else if (arch === 'frost_tundra') {
    const sb = new SB(104, 48);
    sb.disc(52, 24, 23, pal.light);
    sb.disc(52, 24, 20, mix(pal.light, pal.hi, 0.5));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.4;
      sb.line(52, 24, 52 + Math.cos(a) * 20, 24 + Math.sin(a) * 14, pal.hi, 1);
    }
    for (let i = 0; i < 10; i++) {
      const x = 12 + Math.floor(hash2(i, 2, seed) * 80);
      const y = 8 + Math.floor(hash2(i, 5, seed) * 32);
      sb.px(x, y, pal.glow);
    }
    out.push({ img: sb.toCanvas(), w: 104, h: 48, ox: 0, oy: 0, additive: true, alpha: 0.32, pulse: 0.7, glow: 0x9fe8ff, glowR: 34 });
  } else if (arch === 'cyber_ruins') {
    const sb = new SB(104, 48);
    for (let a = 0; a < TAU; a += 0.05) {
      const x = 52 + Math.cos(a) * 40;
      const y = 24 + Math.sin(a) * 15;
      sb.px(x, y, pal.dark);
      sb.px(x + 1, y, pal.stone);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const x = 52 + Math.cos(a) * 30;
      const y = 24 + Math.sin(a) * 11;
      sb.rect(x, y, 3, 2, i % 2 ? pal.accent : pal.detail);
    }
    sb.ring(52, 24, 12, pal.accent);
    sb.px(52, 24, pal.glow);
    out.push({ img: sb.toCanvas(), w: 104, h: 48, ox: 0, oy: 0, additive: true, alpha: 0.42, pulse: 0.9, glow: 0x38e8ff, glowR: 32 });
  } else if (arch === 'toxic_swamp') {
    const sb = new SB(112, 56);
    // half-sunk boardwalk planks ringing the shrine
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU;
      const x = Math.round(56 + Math.cos(a) * 40);
      const y = Math.round(28 + Math.sin(a) * 15);
      sb.rect(x - 5, y, 10, 3, pal.mid);
      sb.rect(x - 5, y, 10, 1, pal.light);
      sb.px(x - 3, y + 1, pal.dark);
      sb.px(x + 3, y + 1, pal.dark);
      if (i % 3 === 0) sb.px(x + 1, y + 2, pal.glow);
    }
    // acid seeps / bubbles
    for (let i = 0; i < 14; i++) {
      const a = hash2(i, 2, seed) * TAU;
      const r = 8 + hash2(i, 3, seed) * 32;
      const x = Math.round(56 + Math.cos(a) * r);
      const y = Math.round(28 + Math.sin(a) * r * 0.38);
      sb.disc(x, y, 2 + Math.floor(hash2(i, 4, seed) * 2), i % 2 ? pal.accent : pal.glow);
      sb.px(x, y - 1, pal.hi);
    }
    sb.ring(56, 28, 19, pal.dark);
    sb.ring(56, 28, 17, pal.accent);
    out.push({ img: sb.toCanvas(), w: 112, h: 56, ox: 0, oy: 18, additive: false, alpha: 0.62, pulse: 0.4, glow: pal.glow, glowR: 30 });
  } else if (arch === 'astral_void') {
    const sb = new SB(112, 56);
    for (let a = 0; a < TAU; a += 0.05) {
      const x = 56 + Math.cos(a) * 46;
      const y = 28 + Math.sin(a) * 17;
      sb.px(x, y, pal.detail);
      sb.px(x + 1, y, pal.accent);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      const x = 56 + Math.cos(a) * 34;
      const y = 28 + Math.sin(a) * 12;
      sb.px(x, y, pal.glow);
      sb.px(x + 1, y + 1, pal.accent);
    }
    sb.line(38, 18, 74, 38, pal.accent, 1);
    sb.line(74, 18, 38, 38, pal.accent, 1);
    sb.px(56, 28, pal.glow);
    out.push({ img: sb.toCanvas(), w: 112, h: 56, ox: 0, oy: 31, additive: true, alpha: 0.5, pulse: 1, glow: 0xb98bff, glowR: 38 });
  }
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// 8. ATMOSPHERE BANDS + STARFIELD
// ═════════════════════════════════════════════════════════════════════════════

export interface AtmosphereArt {
  img: HTMLCanvasElement;
  alpha: number;
  speed: number;
  parallax: number;
  vertical: boolean;
}

function hazeCanvas(seed: number, color: number, strength: number): HTMLCanvasElement {
  const sb = new SB(160, 64);
  for (let y = 0; y < 64; y++) {
    const band = Math.sin((y / 64) * Math.PI * 2 + seed * 0.1) * 0.5 + 0.5;
    const a = Math.round(band * strength * 150);
    if (a <= 0) continue;
    for (let x = 0; x < 160; x++) {
      const n = 0.55 + 0.45 * Math.sin((x / 160) * Math.PI * 4 + y * 0.22 + seed);
      sb.pxa(x, y, color, Math.round(a * n));
    }
  }
  return sb.toCanvas();
}

function shaftCanvas(seed: number): HTMLCanvasElement {
  const sb = new SB(160, 270);
  const rng = mulberry32(seed ^ 0x71a3);
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(rng() * 160);
    const w = 2 + Math.floor(rng() * 3);
    const c = i % 2 ? 0x38e8ff : 0xa06aff;
    for (let y = 0; y < 270; y++) {
      const fade = Math.sin((y / 270) * Math.PI);
      const a = Math.round(20 * fade * (0.6 + rng() * 0.4));
      if (a <= 0) continue;
      for (let k = 0; k < w; k++) sb.pxa(x + k, y, c, a);
    }
  }
  return sb.toCanvas();
}

function buildAtmosphere(arch: BiomeArchetype, pal: BiomePalette, seed: number): AtmosphereArt | null {
  switch (arch) {
    case 'sun_desert':
      return { img: hazeCanvas(seed, 0xe8d2a0, 0.6), alpha: 0.2, speed: 7, parallax: 0.55, vertical: false };
    case 'magma_forge':
      return { img: hazeCanvas(seed, 0xff8a3a, 0.5), alpha: 0.18, speed: 13, parallax: 0.6, vertical: false };
    case 'frost_tundra':
      return { img: hazeCanvas(seed, 0xdff6ff, 0.55), alpha: 0.2, speed: 4, parallax: 0.4, vertical: false };
    case 'cyber_ruins':
      return { img: shaftCanvas(seed), alpha: 0.16, speed: 0, parallax: 0.8, vertical: true };
    case 'toxic_swamp':
      return { img: hazeCanvas(seed, 0x6a8a4a, 0.55), alpha: 0.18, speed: 3, parallax: 0.45, vertical: false };
    case 'astral_void':
      return { img: buildStarfield(seed), alpha: 0.07, speed: 2, parallax: 0.3, vertical: false };
    default:
      void pal;
      return null;
  }
}

function buildStarfield(seed: number): HTMLCanvasElement {
  const sb = new SB(64, 64);
  const rng = mulberry32(seed ^ 0x51a7);
  for (let i = 0; i < 58; i++) {
    const x = Math.floor(rng() * 64);
    const y = Math.floor(rng() * 64);
    const b = rng();
    const c = b > 0.86 ? 0xffe58a : b > 0.66 ? 0xb98bff : 0xdfe8ff;
    const a = 90 + Math.floor(rng() * 150);
    sb.pxa(x, y, c, a);
    if (b > 0.92) {
      sb.pxa((x + 1) & 63, y, c, Math.floor(a * 0.5));
      sb.pxa(x, (y + 1) & 63, c, Math.floor(a * 0.5));
    }
  }
  return sb.toCanvas();
}

// ═════════════════════════════════════════════════════════════════════════════
// 9. AMBIENT CRITTERS (pooled, <= 24)
// ═════════════════════════════════════════════════════════════════════════════

interface Critter {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ph: number;
  age: number;
  life: number;
  size: number;
  kind: number;
}

export interface AmbientState {
  arch: BiomeArchetype;
  list: Critter[];
  rng: () => number;
}

const AMBIENT_COUNT = 24;

function respawn(c: Critter, arch: BiomeArchetype, camX: number, camY: number, viewW: number, viewH: number, rng: () => number): void {
  const m = 24;
  c.ph = rng() * TAU;
  c.age = 0;
  c.life = 2.2 + rng() * 3.4;
  c.size = rng() < 0.25 ? 2 : 1;
  switch (arch) {
    case 'ancient_forest':
      c.kind = rng() < 0.5 ? 0 : rng() < 0.7 ? 1 : 2;
      c.x = camX + rng() * viewW;
      c.y = camY + rng() * viewH;
      c.vx = (rng() - 0.5) * 10;
      c.vy = (rng() - 0.5) * 8;
      break;
    case 'sun_desert':
      c.kind = rng() < 0.6 ? 0 : 1;
      c.x = camX + rng() * viewW;
      c.y = camY + rng() * viewH;
      c.vx = 18 + rng() * 26;
      c.vy = (rng() - 0.5) * 5;
      break;
    case 'magma_forge':
      c.kind = rng() < 0.55 ? 0 : rng() < 0.8 ? 1 : 2;
      c.x = camX + rng() * viewW;
      c.y = camY + viewH * (0.35 + rng() * 0.7);
      c.vx = (rng() - 0.5) * 8;
      c.vy = 16 + rng() * 26;
      break;
    case 'frost_tundra':
      c.kind = rng() < 0.75 ? 0 : 1;
      c.x = camX + rng() * viewW;
      c.y = camY - 10 + rng() * viewH * 0.6;
      c.vx = (rng() - 0.5) * 10;
      c.vy = 7 + rng() * 10;
      break;
    case 'cyber_ruins':
      c.kind = rng() < 0.65 ? 0 : 1;
      c.x = camX + rng() * viewW;
      c.y = camY + viewH * (0.4 + rng() * 0.65);
      c.vx = (rng() - 0.5) * 4;
      c.vy = 5 + rng() * 9;
      break;
    case 'toxic_swamp':
      c.kind = rng() < 0.6 ? 0 : 1;
      c.x = camX + rng() * viewW;
      c.y = camY + rng() * viewH;
      c.vx = (rng() - 0.5) * 6;
      c.vy = -(2 + rng() * 5);
      break;
    default:
      c.kind = rng() < 0.7 ? 0 : 1;
      c.x = camX + rng() * viewW;
      c.y = camY + rng() * viewH;
      c.vx = (rng() - 0.5) * 7;
      c.vy = -(3 + rng() * 7);
      break;
  }
  c.x = Math.max(camX - m, Math.min(camX + viewW + m, c.x));
  c.y = Math.max(camY - m, Math.min(camY + viewH + m, c.y));
}

export function createAmbient(arch: BiomeArchetype): AmbientState {
  const rng = mulberry32(hashStr(arch) ^ 0x2f6e2b1);
  const list: Critter[] = [];
  for (let i = 0; i < AMBIENT_COUNT; i++) {
    const c: Critter = { x: 0, y: 0, vx: 0, vy: 0, ph: 0, age: 0, life: 0, size: 1, kind: 0 };
    respawn(c, arch, 0, 0, 480, 270, rng);
    c.age = rng() * c.life;
    list.push(c);
  }
  return { arch, list, rng };
}

export function updateAmbient(st: AmbientState, dt: number, camX: number, camY: number, viewW: number, viewH: number): void {
  const rng = st.rng;
  for (const c of st.list) {
    c.age += dt;
    const outside = c.x < camX - 40 || c.x > camX + viewW + 40 || c.y < camY - 40 || c.y > camY + viewH + 40;
    if (c.age >= c.life || outside) {
      respawn(c, st.arch, camX, camY, viewW, viewH, rng);
      continue;
    }
    const t = c.age;
    switch (st.arch) {
      case 'ancient_forest':
        c.x += (c.vx + Math.sin(t * 2.1 + c.ph) * 7) * dt;
        c.y += (c.vy + Math.cos(t * 1.7 + c.ph) * 5) * dt;
        break;
      case 'sun_desert':
        c.x += c.vx * dt;
        c.y += Math.sin(t * 7 + c.ph) * 3 * dt;
        break;
      case 'magma_forge':
        c.x += (c.vx + Math.sin(t * 3 + c.ph) * 8) * dt;
        c.y -= c.vy * dt;
        break;
      case 'frost_tundra':
        c.x += (c.vx + Math.sin(t * 1.6 + c.ph) * 10) * dt;
        c.y += c.vy * dt;
        break;
      case 'cyber_ruins':
        c.x += (c.vx + Math.sin(t * 2.4 + c.ph) * 2) * dt;
        c.y -= c.vy * dt;
        break;
      case 'toxic_swamp':
        c.x += (c.vx + Math.sin(t * 1.2 + c.ph) * 3) * dt;
        c.y += c.vy * dt;
        break;
      default:
        c.x += (c.vx + Math.sin(t * 0.9 + c.ph) * 6) * dt;
        c.y -= Math.abs(c.vy) * dt;
        break;
    }
  }
}

export function drawAmbient(st: AmbientState, ctx: CanvasRenderingContext2D, camX: number, camY: number, anim: number): void {
  const cx = Math.round(camX), cy = Math.round(camY);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const c of st.list) {
    if (c.age >= c.life) continue;
    const x = Math.round(c.x - cx), y = Math.round(c.y - cy);
    if (x < -6 || x > 486 || y < -6 || y > 276) continue;
    const u = c.age / c.life;
    const fade = Math.min(1, c.age * 3, (1 - u) * 3);
    switch (st.arch) {
      case 'ancient_forest': {
        if (c.kind === 0) {
          const glow = 0.12 + 0.1 * Math.sin(anim * 4 + c.ph);
          ctx.globalAlpha = fade * glow;
          ctx.fillStyle = '#ffe08a';
          ctx.fillRect(x - 1, y - 1, 3, 3);
          ctx.globalAlpha = fade * 0.9;
          ctx.fillStyle = '#fff3b0';
          ctx.fillRect(x, y, 1, 1);
        } else if (c.kind === 1) {
          const flap = Math.floor(anim * 18 + c.ph) % 2;
          ctx.globalAlpha = fade * 0.75;
          ctx.fillStyle = '#e8d36a';
          ctx.fillRect(x - 2, y - (flap ? 1 : 0), 2, 2);
          ctx.fillRect(x + 1, y - (flap ? 1 : 0), 2, 2);
          ctx.fillStyle = '#8a6a34';
          ctx.fillRect(x, y, 1, 2);
        } else {
          ctx.globalAlpha = fade * 0.5;
          ctx.fillStyle = '#d8e8a0';
          ctx.fillRect(x, y, 1, 1);
        }
        break;
      }
      case 'sun_desert': {
        ctx.globalAlpha = fade * (c.kind === 0 ? 0.38 : 0.5);
        ctx.fillStyle = c.kind === 0 ? '#e8d2a0' : '#f5bd70';
        if (c.kind === 0) {
          ctx.fillRect(x, y, 2, 1);
          ctx.fillRect(x - 1, y + 1, 1, 1);
          ctx.fillRect(x + 1, y - 1, 1, 1);
        } else ctx.fillRect(x, y, 1, 1);
        break;
      }
      case 'magma_forge': {
        if (c.kind === 0) {
          ctx.globalAlpha = fade * 0.85;
          ctx.fillStyle = '#ff8a3a';
          ctx.fillRect(x, y, c.size, c.size);
          ctx.globalAlpha = fade * 0.25;
          ctx.fillStyle = '#ffd17b';
          ctx.fillRect(x - 1, y - 1, c.size + 2, c.size + 2);
        } else if (c.kind === 1) {
          ctx.globalAlpha = fade * 0.4;
          ctx.fillStyle = '#6a5560';
          ctx.fillRect(x, y, 1, 1);
        } else {
          ctx.globalAlpha = fade * 0.9;
          ctx.fillStyle = '#ffd17b';
          ctx.fillRect(x, y, 1, 1);
        }
        break;
      }
      case 'frost_tundra': {
        if (c.kind === 0) {
          ctx.globalAlpha = fade * 0.8;
          ctx.fillStyle = '#e3ffff';
          ctx.fillRect(x, y, 1, 1);
          if (Math.floor(anim * 6 + c.ph) % 5 === 0) {
            ctx.globalAlpha = fade * 0.35;
            ctx.fillRect(x - 1, y, 3, 1);
            ctx.fillRect(x, y - 1, 1, 3);
          }
        } else {
          ctx.globalAlpha = fade * 0.7;
          ctx.fillStyle = '#9fd8f0';
          ctx.fillRect(x, y, 2, 2);
          ctx.globalAlpha = fade * 0.3;
          ctx.fillRect(x - 1, y - 1, 4, 4);
        }
        break;
      }
      case 'cyber_ruins': {
        ctx.globalAlpha = fade * (c.kind === 0 ? 0.85 : 0.6);
        ctx.fillStyle = c.kind === 0 ? '#38e8ff' : '#a06aff';
        ctx.fillRect(x, y, 1, c.kind === 0 ? 2 : 1);
        ctx.globalAlpha = fade * 0.2;
        ctx.fillRect(x, y - 2, 1, 5);
        break;
      }
      case 'toxic_swamp': {
        if (c.kind === 0) {
          ctx.globalAlpha = fade * 0.7;
          ctx.fillStyle = '#7aff5a';
          ctx.fillRect(x, y, 2, 1);
          ctx.fillRect(x, y + 1, 1, 1);
          ctx.fillRect(x + 1, y + 1, 1, 1);
          ctx.globalAlpha = fade * 0.3;
          ctx.fillRect(x, y, 3, 3);
        } else {
          ctx.globalAlpha = fade * 0.45;
          ctx.fillStyle = '#4a7a3e';
          ctx.fillRect(x, y, 1, 1);
        }
        break;
      }
      default: {
        if (c.kind === 0) {
          ctx.globalAlpha = fade * 0.85;
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(x, y, 1, 1);
          ctx.globalAlpha = fade * 0.2;
          ctx.fillRect(x - 1, y - 1, 3, 3);
        } else {
          const a = anim * 1.4 + c.ph;
          const ox = Math.round(Math.cos(a) * 3);
          const oy = Math.round(Math.sin(a) * 2);
          ctx.globalAlpha = fade * 0.8;
          ctx.fillStyle = '#b98bff';
          ctx.fillRect(x + ox, y + oy, 1, 1);
          ctx.globalAlpha = fade * 0.25;
          ctx.fillRect(x + ox - 1, y + oy - 1, 3, 3);
        }
        break;
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ═════════════════════════════════════════════════════════════════════════════
// 10. FEATURE-AWARE TILE SELECTION
// ═════════════════════════════════════════════════════════════════════════════

export interface BiomeFeatureCircle { x: number; y: number; r: number; kind: string }
export interface BiomeFeatureRect { x: number; y: number; a: number; len: number; w: number; kind: string }
export interface BiomeFeatureLane { x: number; y: number; w: number; h: number }
export interface BiomeFeaturePad { x: number; y: number; r: number }
export interface BiomeFeatureBrazier { x: number; y: number; r: number }

export interface BiomeFeatures {
  paths?: readonly { x: number; y: number }[];
  lanes?: readonly BiomeFeatureLane[];
  pads?: readonly BiomeFeaturePad[];
  circles?: readonly BiomeFeatureCircle[];
  rects?: readonly BiomeFeatureRect[];
  braziers?: readonly BiomeFeatureBrazier[];
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 0.0001) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function nearPath(paths: readonly { x: number; y: number }[] | undefined, x: number, y: number, pad: number): boolean {
  if (!paths || paths.length < 2) return false;
  for (let i = 1; i < paths.length; i++) {
    if (segDist(x, y, paths[i - 1].x, paths[i - 1].y, paths[i].x, paths[i].y) < pad) return true;
  }
  return false;
}

function circleAt(circles: readonly BiomeFeatureCircle[] | undefined, kind: string, x: number, y: number, pad: number): boolean {
  if (!circles) return false;
  for (const c of circles) {
    if (c.kind !== kind) continue;
    if (Math.hypot(c.x - x, c.y - y) <= c.r + pad) return true;
  }
  return false;
}

function rectAt(rects: readonly BiomeFeatureRect[] | undefined, kind: string, x: number, y: number, pad: number): boolean {
  if (!rects) return false;
  for (const r of rects) {
    if (r.kind !== kind) continue;
    const dx = x - r.x, dy = y - r.y;
    const ca = Math.cos(-r.a), sa = Math.sin(-r.a);
    const lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
    if (Math.abs(lx) <= r.len / 2 + pad && Math.abs(ly) <= r.w / 2 + pad) return true;
  }
  return false;
}

function laneAt(lanes: readonly BiomeFeatureLane[] | undefined, x: number, y: number, pad: number): boolean {
  if (!lanes) return false;
  for (const l of lanes) if (Math.abs(x - l.x) <= l.w / 2 + pad && Math.abs(y - l.y) <= l.h / 2 + pad) return true;
  return false;
}

function padAt(pads: readonly BiomeFeaturePad[] | undefined, x: number, y: number, pad: number): boolean {
  if (!pads) return false;
  for (const p of pads) if (Math.hypot(p.x - x, p.y - y) <= p.r + pad) return true;
  return false;
}

export function selectBiomeTile(art: BiomeArt, feats: BiomeFeatures | null, tx: number, ty: number): number {
  const T = art.tile;
  const x = tx * T + T * 0.5;
  const y = ty * T + T * 0.5;
  const h = hash2(tx, ty, art.seed);
  let v = h < 0.56 ? 0 : 1;
  if (h > 0.94) v = 2;
  if (!feats || v === 2) return v;

  switch (art.arch) {
    case 'ancient_forest':
      if (nearPath(feats.paths, x, y, 24)) v = 3;
      else if (h > 0.82) v = 5;
      else if (h > 0.72) v = 4;
      break;
    case 'sun_desert':
      if (circleAt(feats.circles, 'quicksand', x, y, 4)) v = 4;
      else if (h > 0.9) v = 5;
      else if (h > 0.8) v = 3;
      break;
    case 'magma_forge':
      if (rectAt(feats.rects, 'fissure', x, y, 10)) v = 3;
      else if (h > 0.9) v = 4;
      else if (h > 0.8) v = 5;
      break;
    case 'frost_tundra':
      if (circleAt(feats.circles, 'ice', x, y, -2)) v = 3;
      else if (circleAt(feats.circles, 'ice', x, y, 9)) v = 4;
      else if (h > 0.9) v = 5;
      break;
    case 'cyber_ruins':
      if (rectAt(feats.rects, 'conduit', x, y, 8)) v = 4;
      else if (rectAt(feats.rects, 'conduit', x, y, 48)) v = 3;
      else if (h > 0.9) v = 5;
      break;
    case 'toxic_swamp':
      if (laneAt(feats.lanes, x, y, 6)) v = 3;
      else if (padAt(feats.pads, x, y, 2)) v = 4;
      else if (circleAt(feats.circles, 'acid', x, y, -4)) v = 5;
      break;
    case 'astral_void':
      if (circleAt(feats.circles, 'rift', x, y, -2)) v = 3;
      else if (circleAt(feats.circles, 'rift', x, y, 10)) v = 5;
      else if (h > 0.9) v = 4;
      break;
  }
  return v % art.ground.length;
}

// ═════════════════════════════════════════════════════════════════════════════
// 11. PUBLIC ART BUNDLE + CACHE
// ═════════════════════════════════════════════════════════════════════════════

export interface BiomeArt {
  arch: BiomeArchetype;
  tile: number;
  seed: number;
  pal: BiomePalette;
  ground: HTMLCanvasElement[];
  border: BorderArt;
  landmark: LandmarkSprites;
  decals: DecalArt[];
  atmosphere: AtmosphereArt | null;
  starfield: HTMLCanvasElement | null;
  glow: GlowSet;
  voidColor: string;
}

const ART_CACHE = new WeakMap<WorldDef, BiomeArt>();

function buildArt(world: WorldDef): BiomeArt {
  const arch = assignBiome(world);
  const base = PALS[arch];
  const tint = px(world.ground.accent);
  const pal: BiomePalette = {
    deep: base.deep,
    dark: base.dark,
    mid: base.mid,
    base: base.base,
    light: base.light,
    hi: base.hi,
    accent: mix(base.accent, tint, 0.16),
    glow: mix(base.glow, tint, 0.1),
    detail: mix(base.detail, tint, 0.12),
    stone: base.stone,
    stoneHi: base.stoneHi,
  };
  const seed = hashStr(world.id) ^ 0x5bd1e995;
  return {
    arch,
    tile: TS,
    seed,
    pal,
    ground: TILE_BUILDERS[arch](pal, seed),
    border: buildBorder(arch, pal, seed + 7),
    landmark: buildLandmarkSprites(arch, pal, seed + 13),
    decals: buildDecals(arch, pal, seed + 17),
    atmosphere: buildAtmosphere(arch, pal, seed + 19),
    starfield: arch === 'astral_void' ? buildStarfield(seed + 23) : null,
    glow: GLOWS[arch],
    voidColor: css(pal.deep),
  };
}

/** Bake (once per WorldDef) and return the full handcrafted art bundle. */
export function getBiomeArt(world: WorldDef): BiomeArt {
  const hit = ART_CACHE.get(world);
  if (hit) return hit;
  const art = buildArt(world);
  ART_CACHE.set(world, art);
  return art;
}

/** Miniature world card: tiles + rim + central landmark silhouette. */
export function renderWorldPreview(world: WorldDef, w: number, h: number): HTMLCanvasElement {
  const art = getBiomeArt(world);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = css(art.pal.deep);
  ctx.fillRect(0, 0, cv.width, cv.height);

  const T = art.tile;
  for (let y = 0; y < cv.height; y += T) {
    for (let x = 0; x < cv.width; x += T) {
      const i = ((x / T) * 7 + (y / T) * 13) % art.ground.length;
      ctx.drawImage(art.ground[i], x, y);
    }
  }
  const b = art.border;
  for (let x = 0; x < cv.width; x += b.size) {
    ctx.drawImage(b.top, x, 0);
    ctx.drawImage(b.bottom, x, cv.height - b.size);
  }
  for (let y = 0; y < cv.height; y += b.size) {
    ctx.drawImage(b.left, 0, y);
    ctx.drawImage(b.right, cv.width - b.size, y);
  }
  const lm = art.landmark;
  const sc = Math.min(1, (cv.width * 0.52) / lm.centerW, (cv.height * 0.62) / lm.centerH);
  const lw = Math.max(1, Math.round(lm.centerW * sc));
  const lh = Math.max(1, Math.round(lm.centerH * sc));
  const foot = Math.round(cv.height * 0.78);
  ctx.drawImage(lm.shadow, Math.round(cv.width / 2 - lm.shadowW / 2), foot - 6);
  ctx.drawImage(lm.center, Math.round(cv.width / 2 - lw / 2), foot - lh, lw, lh);
  return cv;
}
