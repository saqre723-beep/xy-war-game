// ─────────────────────────────────────────────────────────────────────────────
// SAFE palette helpers. px()/ramp() accept BOTH 0xRRGGBB numbers AND
// "#RRGGBB" / "#RGB" strings. Strings are NEVER fed to bitwise math directly.
// ─────────────────────────────────────────────────────────────────────────────
import type { ColorLike } from '../types';

const FALLBACK = 0x8a8f99;
let warned = 0;

/** Normalise any ColorLike to a clean 0xRRGGBB integer. Never returns NaN. */
export function px(c: ColorLike | undefined | null): number {
  if (typeof c === 'number') {
    if (!Number.isFinite(c)) return FALLBACK;
    return Math.max(0, Math.floor(c)) & 0xffffff;
  }
  if (typeof c === 'string') {
    let s = c.trim().toLowerCase();
    if (s.startsWith('#')) s = s.slice(1);
    else if (s.startsWith('0x')) s = s.slice(2);
    if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (/^[0-9a-f]{8}$/.test(s)) s = s.slice(0, 6);
    if (/^[0-9a-f]{6}$/.test(s)) return parseInt(s, 16) & 0xffffff;
  }
  if (warned++ < 5) console.warn('[palette] bad color, using fallback:', c);
  return FALLBACK;
}

/** CSS "#rrggbb" for any ColorLike. */
export function css(c: ColorLike | undefined | null, alpha?: number): string {
  const n = px(c);
  if (alpha !== undefined && alpha < 1) {
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, alpha)})`;
  }
  return '#' + n.toString(16).padStart(6, '0');
}

export function rgb(c: ColorLike): [number, number, number] {
  const n = px(c);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function fromRgb(r: number, g: number, b: number): number {
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (cl(r) << 16) | (cl(g) << 8) | cl(b);
}

export function mix(a: ColorLike, b: ColorLike, t: number): number {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  return fromRgb(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

export const lighten = (c: ColorLike, t: number) => mix(c, 0xffffff, t);
export const darken = (c: ColorLike, t: number) => mix(c, 0x000000, t);

/** Pack 0xRRGGBB into a little-endian ABGR uint32 for ImageData buffers. */
export function pack(c: ColorLike, a = 255): number {
  const n = px(c);
  return ((a << 24) | (((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255))) >>> 0;
}

export interface Ramp {
  spec: number; hi: number; base: number; mid: number; deep: number; outline: number;
}

const rampCache = new Map<number, Ramp>();

/** 5-stop cel-shaded ramp: warm highlights, cool shadows, tinted dark outline. */
export function ramp(c: ColorLike): Ramp {
  const base = px(c);
  const hit = rampCache.get(base);
  if (hit) return hit;
  const r: Ramp = {
    spec: mix(mix(base, 0xffffff, 0.78), 0xfff2c8, 0.25),
    hi: mix(mix(base, 0xffffff, 0.34), 0xffd9a0, 0.22),
    base,
    mid: mix(mix(base, 0x000000, 0.26), 0x3a4cb0, 0.16),
    deep: mix(mix(base, 0x000000, 0.52), 0x2a2a8a, 0.24),
    outline: mix(mix(base, 0x000000, 0.8), 0x1a1050, 0.35),
  };
  rampCache.set(base, r);
  return r;
}

/** Ramp stops as CSS strings (for DOM / canvas fillStyle). */
export function rampCss(c: ColorLike) {
  const r = ramp(c);
  return { spec: css(r.spec), hi: css(r.hi), base: css(r.base), mid: css(r.mid), deep: css(r.deep), outline: css(r.outline) };
}

export const RARITY_COLOR: Record<string, string> = {
  common: '#b8c4cc',
  rare: '#4aa8ff',
  epic: '#b46bff',
  legendary: '#ffb62e',
  mythic: '#ff4f6d',
};
export const RARITY_GLOW: Record<string, string> = {
  common: 'rgba(184,196,204,0.25)',
  rare: 'rgba(74,168,255,0.45)',
  epic: 'rgba(180,107,255,0.5)',
  legendary: 'rgba(255,182,46,0.55)',
  mythic: 'rgba(255,79,109,0.65)',
};
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary', 'mythic'] as const;
export const RARITY_AR: Record<string, string> = {
  common: 'عادي', rare: 'نادر', epic: 'ملحمي', legendary: 'أسطوري', mythic: 'خرافي',
};
