// Living-world presentation only. No gameplay writes, collision changes, or
// calls to the simulation's RNG. Render passes read the state; updateEnv owns time.
import type { Engine } from './Engine';
import { LH, LW, type Enemy, type Player } from './entities';
import type { Rival } from './rival';
import type { GroundDef, SpriteRecipe } from '../types';
import { getShadow, getWeaponSprite, hash2, hashStr, mulberry32, PixBuf, TILE, type PropSprite, type SpriteSet } from '../pixel/composer';
import { css, mix, pack, px } from '../pixel/palette';

const TAU = Math.PI * 2;
const GUST_PERIOD = 6.8;
const TURN_TIME = 0.08;
const LEAF_CAP = 44;
const STREAK_CAP = 10;
const MOTE_CAP = 60; // footsteps, drifts, slides, and smoke share one pool
const EMIT_BUDGET = 12;
const GRASS_W = 32, GRASS_H = 16, GRASS_SLOTS = GRASS_W * GRASS_H;
const TRAMPLE = 16;
const CLOUD_W = 128, CLOUD_H = 96;
const CLOUD_BANDS = 2;
const NO_RIVALS: readonly Rival[] = [];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const unit = (x: number) => clamp(x, 0, 1);
const wrap = (x: number, span: number) => ((x % span) + span) % span;
const angleDiff = (a: number, b: number) => wrap(a - b + Math.PI, TAU) - Math.PI;

export type Biome = 'grass' | 'sand' | 'lava' | 'snow' | 'mystic' | 'stone';
const PALETTES: Record<Biome, { blades: readonly number[]; drift: readonly number[]; dust: number; air: number; density: number }> = {
  grass:  { blades: [0x528744, 0x70a94d, 0x83aa53], drift: [0x9dd15b, 0x5fbb55, 0xc9a34b], dust: 0xb3a477, air: 0xd7edbb, density: 0.64 },
  sand:   { blades: [0x9f743f, 0xb38b55, 0xbb925b], drift: [0xecd5a2, 0xc98e50, 0xe3b475], dust: 0xf2d7a4, air: 0xf6dfb1, density: 0.22 },
  lava:   { blades: [0x61404c, 0x8c483f, 0xb45a38], drift: [0xffa748, 0xdf6847, 0x957782], dust: 0xbf7462, air: 0xf0ae88, density: 0.17 },
  snow:   { blades: [0x8ca7bf, 0x9dbad2, 0xaac6dc], drift: [0xf4fbff, 0xb5d9fc, 0xd5f1ff], dust: 0xf3faff, air: 0xe6f5ff, density: 0.23 },
  mystic: { blades: [0x694d85, 0x9166ac, 0x785f8c], drift: [0xf3a1cf, 0xbc88ee, 0x8ce4cf], dust: 0xc47fe0, air: 0xe0bdf7, density: 0.43 },
  stone:  { blades: [0x687780, 0x798d94, 0x6d818c], drift: [0xa8bac1, 0x798d9d, 0xaccbd1], dust: 0xa4b0b8, air: 0xd2e3e9, density: 0.15 },
};

export function biomeOf(g: GroundDef): Biome {
  const style: string = g.style;
  if (style === 'sand' || style === 'desert') return 'sand';
  if (style === 'snow' || style === 'ice') return 'snow';
  if (style === 'void' || style === 'mystic') return 'mystic';
  if (style === 'lava' || style === 'magma') return 'lava';
  const base = mix(g.a, g.b, 0.5);
  const color = px(g.accent), r = color >> 16, green = (color >> 8) & 255, b = color & 255;
  const warmGround = (base >> 16) > ((base >> 8) & 255) + 12;
  if (r > green * 1.55 && r > b * 1.45 && warmGround) return 'lava';
  if (r > 128 && green > 100 && b < green * 0.72 && warmGround) return 'sand';
  if (b > green * 1.35 && b > r * 1.12) return 'mystic';
  if (b > 195 && r > 175 && green > 175 && (base & 255) > 155) return 'snow';
  return style === 'grass' || green > r * 1.18 && green > b * 1.18 ? 'grass' : 'stone';
}

interface Grass {
  key: Int32Array; last: Float64Array; stamp: Uint32Array;
  bend: Float32Array; press: Float32Array; target: Float32Array; weight: Float32Array;
  touched: Uint16Array; count: number; frame: number;
}
interface Leaf { x: number; y: number; phase: number; turn: number; vx: number; vy: number; kind: number; color: number }
interface Streak { x: number; y: number; vx: number; vy: number; len: number; age: number; life: number }
interface Mote { x: number; y: number; vx: number; vy: number; phase: number; age: number; life: number; size: number; color: string; smoke: boolean }
interface Node { x: number; y: number; vx: number; vy: number }
interface Gear { aim: number; kick: number; v: number }
interface Step { stride: number; nextDust: number; nextSlide: number; headingX: number; headingY: number; headingAt: number }
interface DashEcho { x: number; y: number; t: number; face: number; lean: number }

export interface FighterMotion extends Step {
  lift: number; lean: number; sx: number; sy: number; shift: number; head: number; idleFrame: number;
  lastFace: number; turn: number;
  ribbon: Node[]; ribbonBase: string; ribbonLight: string; ribbonReady: boolean;
  gear: Gear; lastAttack: number;
  echoes: DashEcho[]; echoIndex: number; nextEcho: number;
}
export interface MobMotion { lift: number; lean: number; sx: number; sy: number; shift: number }

export interface EnvState {
  t: number; biome: Biome; seed: number; rng: () => number;
  front: number; inverseWidth: number; windX: number; windY: number; gust: number;
  lookX: number; lookY: number; airCamX: number; airCamY: number;
  density: number; blade: string[]; tip: string[]; drift: string[]; dust: string[]; air: string;
  grass: Grass; leaves: Leaf[]; streaks: Streak[]; nextStreak: number;
  motes: Mote[]; cursor: number; budget: number;
  fighters: WeakMap<Player | Rival, FighterMotion>; steps: WeakMap<Enemy, Step>; mob: MobMotion;
  weapon: Engine['weapon'] | null; lastFlash: number; muzzleX: number; muzzleY: number;
}
const envs = new WeakMap<Engine, EnvState>();

export function getEnv(eng: Engine): EnvState {
  const cached = envs.get(eng);
  if (cached) return cached;
  const ground = eng.world.ground, biome = biomeOf(ground), pal = PALETTES[biome];
  const seed = hashStr(eng.world.id), rng = mulberry32(seed ^ 0x3d34fa11);
  const base = mix(ground.a, ground.b, 0.5);
  const leaves = Array.from({ length: LEAF_CAP }, (_, i): Leaf => ({
    x: rng() * LW, y: rng() * LH, phase: rng() * TAU, turn: rng() * TAU, vx: 12, vy: 0,
    kind: i % 5, color: i % pal.drift.length,
  }));
  const st: EnvState = {
    t: eng.anim, biome, seed, rng, front: -eng.size, inverseWidth: 1 / Math.max(160, eng.size * 0.135),
    windX: 13, windY: 0, gust: 0, lookX: 0, lookY: 0, airCamX: eng.cam.x, airCamY: eng.cam.y,
    density: pal.density,
    blade: pal.blades.map((c) => css(mix(c, base, 0.32))),
    tip: pal.blades.map((c) => css(mix(mix(c, ground.accent, 0.31), base, 0.14))),
    drift: pal.drift.map((c) => css(mix(c, ground.accent, 0.23))),
    dust: [0.34, 0.52, 0.74].map((k) => css(mix(base, pal.dust, k))),
    air: css(mix(pal.air, ground.accent, 0.15)),
    grass: {
      key: new Int32Array(GRASS_SLOTS).fill(-1), last: new Float64Array(GRASS_SLOTS), stamp: new Uint32Array(GRASS_SLOTS),
      bend: new Float32Array(GRASS_SLOTS), press: new Float32Array(GRASS_SLOTS), target: new Float32Array(GRASS_SLOTS),
      weight: new Float32Array(GRASS_SLOTS), touched: new Uint16Array(GRASS_SLOTS), count: 0, frame: 0,
    },
    leaves, streaks: Array.from({ length: STREAK_CAP }, (): Streak => ({ x: 0, y: 0, vx: 0, vy: 0, len: 0, age: 0, life: 0 })),
    nextStreak: 0,
    motes: Array.from({ length: MOTE_CAP }, (): Mote => ({ x: 0, y: 0, vx: 0, vy: 0, phase: 0, age: 0, life: 0, size: 1, color: '', smoke: false })),
    cursor: 0, budget: EMIT_BUDGET, fighters: new WeakMap(), steps: new WeakMap(),
    mob: { lift: 0, lean: 0, sx: 1, sy: 1, shift: 0 }, weapon: null, lastFlash: 0, muzzleX: 0, muzzleY: 0,
  };
  envs.set(eng, st);
  return st;
}

// One broad diagonal front passes every world position once per cycle. It wraps
// well beyond the edge; the smaller drifting harmonics keep the front uneven.
function localGust(st: EnvState, x: number, y: number): number {
  const t = st.t;
  const d = (x + y * 0.14 - st.front) * st.inverseWidth;
  if (Math.abs(d) >= 3) return 0;
  const layered = 0.90 + Math.sin(y * 0.021 + x * 0.010 - t * 2) * 0.085 + Math.sin(y * 0.053 + t * 3.1) * 0.05;
  return unit(Math.exp(-d * d * 1.6) * layered);
}
export function gustAt(eng: Engine, x: number, y: number): number { return localGust(getEnv(eng), x, y); }

function updateWind(eng: Engine, st: EnvState) {
  const pad = 3 / st.inverseWidth;
  st.front = (eng.size * 1.14 + pad * 2) * (st.t % GUST_PERIOD) / GUST_PERIOD - pad;
  st.gust = localGust(st, eng.p.x, eng.p.y);
  st.windX = 15 + Math.sin(st.t * 0.83) * 3 + st.gust * 59;
  st.windY = Math.sin(st.t * 0.59) * 4 + Math.sin(st.t * 1.5 + 0.8) * st.gust * 9;
}

function updateLook(eng: Engine, st: EnvState, dt: number) {
  const a = 15 * eng.aimShow * clamp(0.25 + eng.aimMag, 0, 1);
  const x = Math.cos(eng.aimCur) * a + eng.p.vx * 0.11;
  const y = Math.sin(eng.aimCur) * a + eng.p.vy * 0.11;
  const limit = 17 / Math.max(17, Math.hypot(x, y)), k = 1 - Math.exp(-8 * dt);
  st.lookX += (x * limit - st.lookX) * k;
  st.lookY += (y * limit - st.lookY) * k;
}

// A small periodic mask, rasterized once; two large pixel-stepped bands drift
// right at different rates. No filters, gradients, or path builds per frame.
let cloudMask: HTMLCanvasElement | undefined;
function getCloudMask(): HTMLCanvasElement {
  if (cloudMask) return cloudMask;
  const b = new PixBuf(CLOUD_W, CLOUD_H);
  for (let y = 0; y < CLOUD_H; y++) for (let x = 0; x < CLOUD_W; x++) {
    const u = TAU * x / CLOUD_W, v = TAU * y / CLOUD_H;
    const shape = Math.sin(u + v + Math.sin(v) * 0.48) + Math.sin(u * 2 - v) * 0.20 + Math.cos(v) * 0.22;
    const a = unit((shape + 0.05) / 0.91);
    if (a > 0) b.set(x, y, pack(0x080c19, Math.round(a * 6) * 41));
  }
  return cloudMask = b.toCanvas();
}
export function drawEnvCloudShadows(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const c = getCloudMask(), t = getEnv(eng).t;
  for (let i = 0; i < CLOUD_BANDS; i++) {
    const w = 640 + i * 192, h = 416 + i * 96;
    const x0 = -Math.round(wrap(camX * (0.86 - i * 0.09) - t * (6 + i * 5) + i * 244, w));
    const y0 = -Math.round(wrap(camY * 0.83 - t * (1.4 + i * 0.4) + i * 103, h));
    ctx.globalAlpha = i === 0 ? 0.065 : 0.055;
    for (let y = y0; y < LH; y += h) for (let x = x0; x < LW; x += w) ctx.drawImage(c, x, y, w, h);
  }
  ctx.globalAlpha = 1;
}

// Tufts are entirely hash-derived. Only recently trampled cells need state;
// a fixed tagged grid preserves their response while the camera scrolls.
const grassX = (tx: number, ty: number, seed: number) => tx * TILE + 6 + Math.floor(hash2(tx, ty, seed + 1) * 20);
const grassY = (tx: number, ty: number, seed: number) => ty * TILE + 9 + Math.floor(hash2(tx, ty, seed + 2) * 18);
const grassSlot = (tx: number, ty: number) => (ty & (GRASS_H - 1)) * GRASS_W + (tx & (GRASS_W - 1));
const inView = (eng: Engine, x: number, y: number, pad: number) =>
  x >= eng.cam.x - pad && x <= eng.cam.x + LW + pad && y >= eng.cam.y - pad && y <= eng.cam.y + LH + pad;

function pushGrass(eng: Engine, st: EnvState, x: number, y: number, vx: number) {
  const g = st.grass;
  const n = Math.ceil(eng.size / TILE);
  const x0 = Math.max(0, Math.floor((x - TRAMPLE) / TILE)), x1 = Math.min(n - 1, Math.floor((x + TRAMPLE) / TILE));
  const y0 = Math.max(0, Math.floor((y - TRAMPLE) / TILE)), y1 = Math.min(n - 1, Math.floor((y + TRAMPLE) / TILE));
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (hash2(tx, ty, st.seed) >= st.density) continue;
    const wx = grassX(tx, ty, st.seed), wy = grassY(tx, ty, st.seed);
    const dx = wx - x, dy = wy - y, d2 = dx * dx + dy * dy;
    if (d2 >= TRAMPLE * TRAMPLE) continue;
    const d = Math.sqrt(d2), weight = 1 - d / TRAMPLE;
    const i = grassSlot(tx, ty), key = ty * n + tx;
    if (g.key[i] !== key) {
      g.key[i] = key; g.bend[i] = 0; g.press[i] = 0; g.last[i] = st.t;
    }
    if (g.stamp[i] !== g.frame) {
      g.stamp[i] = g.frame; g.weight[i] = 0; g.touched[g.count++] = i;
    }
    if (weight > g.weight[i]) {
      g.weight[i] = weight;
      g.target[i] = clamp(dx / Math.max(4, d) * 4.8 - vx * 0.016, -4.9, 4.9) * weight;
    }
  }
}

function relaxGrass(st: EnvState, dt: number) {
  const g = st.grass, k = 1 - Math.exp(-25 * dt);
  for (let k0 = 0; k0 < g.count; k0++) {
    const i = g.touched[k0];
    const recover = Math.exp(-8 * Math.max(0, st.t - g.last[i] - dt));
    g.bend[i] = g.bend[i] * recover * (1 - k) + g.target[i] * k;
    g.press[i] = g.press[i] * recover * (1 - k) + g.weight[i] * k;
    g.last[i] = st.t;
  }
}

function grassBlocked(eng: Engine, x: number, y: number): boolean {
  if (eng.hitsObstacle(x, y, 9)) return true;
  for (const c of eng.crates) {
    if (Math.abs(c.x - x) < c.r + 7 && Math.abs(c.y - y) < c.r + 8) return true;
  }
  const c = eng.armoryCrate;
  return !!c && Math.abs(c.x - x) < c.r + 7 && Math.abs(c.y - y) < c.r + 8;
}

export function drawEnvGrass(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const st = getEnv(eng), g = st.grass, n = Math.ceil(eng.size / TILE);
  const x0 = Math.max(0, Math.floor((camX - 8) / TILE)), x1 = Math.min(n - 1, Math.floor((camX + LW + 8) / TILE));
  const y0 = Math.max(0, Math.floor(camY / TILE)), y1 = Math.min(n - 1, Math.floor((camY + LH + 8) / TILE));
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const h = hash2(tx, ty, st.seed);
    if (h >= st.density) continue;
    const wx = grassX(tx, ty, st.seed), wy = grassY(tx, ty, st.seed);
    const x = wx - camX, y = wy - camY;
    if (wx >= eng.size - 5 || wy >= eng.size - 4 || x < -8 || x > LW + 8 || y < 0 || y > LH + 8 || grassBlocked(eng, wx, wy)) continue;
    const i = grassSlot(tx, ty), recovery = g.key[i] === ty * n + tx ? Math.exp(-8 * (st.t - g.last[i])) : 0;
    const wind = 0.68 + 0.55 * Math.sin(st.t * 2.25 + wx * 0.044 + wy * 0.017) + localGust(st, wx, wy) * 2.9;
    const bend = wind + g.bend[i] * recovery, crush = g.press[i] * recovery;
    const count = 3 + Math.floor(hash2(tx, ty, st.seed + 3) * 3);
    const shade = Math.floor(h * 9) % st.blade.length;
    for (let j = 0; j < count; j++) {
      const h1 = hash2(tx * 7 + j, ty, st.seed + 4);
      const root = x + j * 2 - count + 1, ry = y - (j & 1);
      const height = Math.max(2, 3 + Math.floor(h1 * 4 - 2.8 * crush));
      const top = Math.round(bend * (0.62 + h1 * 0.55) + (j - (count - 1) * 0.5) * 0.44);
      const mid = Math.round(top * 0.4), midH = height >> 1;
      ctx.fillStyle = st.blade[shade];
      if (mid === 0) ctx.fillRect(root, ry - midH, 1, midH + 1);
      else {
        ctx.fillRect(root, ry - midH + 1, 1, midH);
        ctx.fillRect(root + Math.min(mid, 0), ry - midH, Math.abs(mid) + 1, 1);
      }
      ctx.fillStyle = st.tip[shade];
      const upper = height - midH - 1;
      if (top === mid) ctx.fillRect(root + mid, ry - height, 1, upper + 1);
      else {
        if (upper > 0) ctx.fillRect(root + mid, ry - height + 1, 1, upper);
        ctx.fillRect(root + Math.min(mid, top), ry - height, Math.abs(top - mid) + 1, 1);
      }
    }
  }
}

function propSway(sp: PropSprite): number {
  const kind: string | undefined = sp.kind;
  switch (kind) {
    case 'tree': case 'bush': case 'plant': case 'grass': case 'banner': return 1;
    case 'torch': case 'lantern': case 'lamp': return 0.65;
    case undefined: return sp.h > sp.w * 0.85 ? 0.50 : 0;
    default: return 0; // named rocks, pillars, crates, consoles, and other hard objects
  }
}

// Returns the light emitter's world-X displacement so the halo follows the strip.
export function drawSwayProp(ctx: CanvasRenderingContext2D, eng: Engine, sp: PropSprite, wx: number, wy: number, sx: number, sy: number, flip: boolean): number {
  const sway = propSway(sp), dy = sy - sp.h, half = Math.floor(sp.w / 2);
  const sign = flip ? -1 : 1, dx = flip ? half - sp.w : sx - half;
  if (flip) { ctx.save(); ctx.translate(sx, 0); ctx.scale(-1, 1); }
  let light = 0;
  if (sway === 0 || sp.h < 4) ctx.drawImage(sp.canvas, dx, dy);
  else {
    const t = getEnv(eng).t, gust = gustAt(eng, wx, wy);
    const breeze = (0.8 + Math.sin(t * 2.4 + wx * 0.047 + wy * 0.014) * 0.9 + gust * 3.6) * sway;
    let y = 0;
    for (let i = 0; i < 4; i++) {
      const end = Math.floor(sp.h * (i + 1) / 4), h = end - y;
      const f = (3 - i) / 3, shift = Math.round(breeze * f * f);
      ctx.drawImage(sp.canvas, 0, y, sp.w, h, dx + sign * shift, dy + y, sp.w, h);
      if (sp.glowY >= y && sp.glowY < end) light = shift;
      y = end;
    }
  }
  if (flip) ctx.restore();
  return light;
}

export function propGlowFlicker(eng: Engine, sp: PropSprite, x: number, y: number): number {
  const kind: string | undefined = sp.kind;
  if (kind !== 'lamp' && kind !== 'torch' && kind !== 'lantern' && kind !== undefined) return 1;
  const t = getEnv(eng).t;
  return clamp(0.91 + Math.sin(t * 9 + x * 0.16) * 0.085 + Math.sin(t * 16 + y * 0.19) * 0.038 + gustAt(eng, x, y) * 0.035, 0.76, 1.07);
}

const LEAF_PARALLAX = 0.74, STREAK_PARALLAX = 0.26;
function updateAir(eng: Engine, st: EnvState, dt: number) {
  const cx = eng.cam.x, cy = eng.cam.y, dx = cx - st.airCamX, dy = cy - st.airCamY;
  st.airCamX = cx; st.airCamY = cy;
  const t = st.t, k = 1 - Math.exp(-3.6 * dt), rng = st.rng;
  for (const p of st.leaves) {
    const gust = localGust(st, cx + p.x, cy + p.y), wave = t * 2.0 + p.phase;
    const vx = 14 + gust * 100 + Math.sin(wave) * (7 + gust * 6);
    const vy = (st.biome === 'lava' ? -6 : 6) + st.windY * 0.6 + Math.cos(wave) * 9 + Math.sin(wave * 0.65) * 4;
    p.vx += (vx - p.vx) * k; p.vy += (vy - p.vy) * k;
    p.x += p.vx * dt - dx * LEAF_PARALLAX; p.y += p.vy * dt - dy * LEAF_PARALLAX;
    p.turn += dt * (3 + p.kind * 0.7 + gust * 5);
    if (p.x > LW + 20 || p.x < -32) { p.x = p.x > LW ? -18 - rng() * 12 : LW + 18; p.y = rng() * LH; }
    if (p.y > LH + 18) p.y = -14;
    else if (p.y < -18) p.y = LH + 14;
  }
  for (const s of st.streaks) {
    if (s.age < s.life) {
      s.age += dt; s.x += s.vx * dt - dx * STREAK_PARALLAX; s.y += s.vy * dt - dy * STREAK_PARALLAX;
      if (s.x > LW + s.len + 24 || s.y < -20 || s.y > LH + 20) s.age = s.life;
    } else if (st.gust > 0.50 && t >= st.nextStreak) {
      s.age = 0; s.x = -12 + rng() * (LW - 56); s.y = 8 + rng() * (LH - 16);
      s.vx = 245 + st.gust * 170 + rng() * 125; s.vy = st.windY + (rng() - 0.5) * 27;
      s.life = 0.25 + rng() * 0.44; s.len = 18 + rng() * 40;
      st.nextStreak = t + 0.052 + rng() * 0.105;
    }
  }
}

export function drawEnvLeaves(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const st = getEnv(eng), dx = (camX - st.airCamX) * LEAF_PARALLAX, dy = (camY - st.airCamY) * LEAF_PARALLAX;
  for (const p of st.leaves) {
    const x = Math.round(p.x - dx), y = Math.round(p.y - dy);
    if (x < -3 || x > LW + 3 || y < -3 || y > LH + 3) continue;
    const tumble = Math.sin(p.turn);
    ctx.globalAlpha = 0.36 + Math.abs(tumble) * 0.33;
    ctx.fillStyle = st.drift[p.color];
    if (st.biome === 'snow' && p.kind === 0) {
      ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
    } else if (p.kind > 1 && st.biome !== 'sand' && st.biome !== 'stone') {
      ctx.fillRect(x, y, 2, 1);
      if (Math.abs(tumble) > 0.46) ctx.fillRect(x + (tumble > 0 ? 1 : -1), y - 1, 2, 1);
    } else ctx.fillRect(x, y, 1, 1);
  }
  ctx.globalAlpha = 1;
}

export function drawEnvStreaks(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const st = getEnv(eng), dx = (camX - st.airCamX) * STREAK_PARALLAX, dy = (camY - st.airCamY) * STREAK_PARALLAX;
  ctx.fillStyle = st.air;
  for (const s of st.streaks) {
    if (s.age >= s.life) continue;
    const x = Math.round(s.x - dx), y = Math.round(s.y - dy);
    if (x < 0 || x - s.len > LW || y < -3 || y > LH + 3) continue;
    const fade = Math.min(1, s.age * 14, (1 - s.age / s.life) * 2.4);
    const w = Math.round(s.len / 3), skew = s.vy / s.vx * w;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = fade * (0.18 - i * 0.048);
      ctx.fillRect(x - (i + 1) * w, y - Math.round(skew * i), w, 1);
    }
  }
  ctx.globalAlpha = 1;
}

function makeStep(): Step {
  return { stride: -1, nextDust: 0, nextSlide: 0, headingX: 0, headingY: 0, headingAt: -1 };
}

export function fighterMotion(eng: Engine, actor: Player | Rival): FighterMotion {
  const st = getEnv(eng), cached = st.fighters.get(actor);
  if (cached) return cached;
  const r = 'hero' in actor ? actor : null;
  const recipe: SpriteRecipe = (r?.hero ?? eng.hero).sprite;
  const theme = mix(recipe.cloak ?? recipe.accent, recipe.glow ?? recipe.accent, 0.48);
  const m: FighterMotion = {
    ...makeStep(), lift: 0, lean: 0, sx: 1, sy: 1, shift: 0, head: 0, idleFrame: 0,
    lastFace: actor.face, turn: 0,
    ribbon: Array.from({ length: r ? 4 : 5 }, (): Node => ({ x: actor.x, y: actor.y, vx: 0, vy: 0 })),
    ribbonReady: false, ribbonBase: css(mix(theme, 0x171323, 0.30)),
    ribbonLight: css(mix(theme, r?.colorHex ?? 0xffffff, 0.30)),
    gear: { aim: r?.aimAng ?? eng.aimCur, kick: 0, v: 0 }, lastAttack: r?.attackCD ?? 0,
    echoes: r ? Array.from({ length: 5 }, (): DashEcho => ({ x: 0, y: 0, t: -10, face: 1, lean: 0 })) : [],
    echoIndex: 0, nextEcho: 0,
  };
  st.fighters.set(actor, m);
  return m;
}

function springGear(g: Gear, aim: number, recoil: number, fired: boolean, dt: number) {
  g.aim = aim + clamp(angleDiff(g.aim, aim) * Math.exp(-16 * dt), -0.18, 0.18);
  if (fired) g.v += 27 + recoil * 28;
  g.v = (g.v + (recoil * 1.9 - g.kick) * 210 * dt) * Math.exp(-14 * dt);
  g.kick = clamp(g.kick + g.v * dt, -0.45, 3);
}

function updateRibbon(st: EnvState, actor: Player | Rival, m: FighterMotion, sp: SpriteSet, dt: number, phase: number, rival: boolean) {
  const ns = m.ribbon, face = actor.face, t = st.t;
  const ax = actor.x + m.shift - face * sp.S * 0.125 * m.sx + m.lean * 0.45;
  const ay = actor.y + sp.fo - (sp.foot - sp.S * 0.39) * m.sy - m.lift;
  const seg = rival ? 3.6 : 4.05, gust = localGust(st, actor.x, actor.y);
  const tx = -face * 0.93 + 0.44 + gust * 1.22 - clamp(actor.vx * 0.022, -5.5, 5.5);
  const ty = 0.50 + st.windY * 0.020 - clamp(actor.vy * 0.018, -4.5, 4.5);
  const reset = !m.ribbonReady || Math.abs(ns[0].x - ax) + Math.abs(ns[0].y - ay) > 60;
  m.ribbonReady = true; ns[0].x = ax; ns[0].y = ay;
  const drag = Math.exp(-17 * dt), reach = seg * 1.13;
  const speed = Math.abs(actor.vx) + Math.abs(actor.vy), trail = Math.min(1, speed / 100);
  for (let i = 1; i < ns.length; i++) {
    const n = ns[i], root = ns[i - 1], wave = Math.sin(t * (6.4 + trail * 4) - i * 1.08 + phase);
    const ux = tx + wave * 0.22, uy = ty + wave * (0.32 + gust * 0.38 + trail * 0.24);
    const d = seg / Math.max(0.3, Math.hypot(ux, uy));
    const x = root.x + ux * d, y = root.y + uy * d;
    if (reset) { n.x = x; n.y = y; n.vx = 0; n.vy = 0; continue; }
    n.vx = (n.vx + (x - n.x) * 228 * dt) * drag; n.vy = (n.vy + (y - n.y) * 228 * dt) * drag;
    n.x += n.vx * dt; n.y += n.vy * dt;
    const dx = n.x - root.x, dy = n.y - root.y, d2 = dx * dx + dy * dy;
    if (d2 > reach * reach) {
      const cap = reach / Math.sqrt(d2);
      n.x = root.x + dx * cap; n.y = root.y + dy * cap;
    }
  }
}

function pixelLine(ctx: CanvasRenderingContext2D, x: number, y: number, ex: number, ey: number) {
  x = Math.round(x); y = Math.round(y); ex = Math.round(ex); ey = Math.round(ey);
  const dx = Math.abs(ex - x), dy = -Math.abs(ey - y), sx = x < ex ? 1 : -1, sy = y < ey ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    ctx.fillRect(x, y, 1, 1);
    if (x === ex && y === ey) break;
    const e = err * 2;
    if (e >= dy) { err += dy; x += sx; }
    if (e <= dx) { err += dx; y += sy; }
  }
}

export function drawEnvRibbon(ctx: CanvasRenderingContext2D, m: FighterMotion, camX: number, camY: number) {
  if (!m.ribbonReady) return;
  const ns = m.ribbon;
  for (let i = ns.length - 1; i >= 1; i--) {
    const a = ns[i - 1], b = ns[i], x = a.x - camX, y = a.y - camY, ex = b.x - camX, ey = b.y - camY;
    ctx.fillStyle = m.ribbonBase;
    pixelLine(ctx, x, y + 1, ex, ey + 1);
    ctx.fillStyle = m.ribbonLight;
    pixelLine(ctx, x, y, ex, ey);
  }
}

const heavyCycle = (e: Enemy) => e.anim * 0.5 + e.id * 0.37;
const recoilLean = (vx: number, fallback: number, flash: number, squash: number) =>
  (Math.abs(vx) >= 8 ? Math.sign(vx) : fallback * 0.5) * (unit(flash * 9) * 1.75 + unit(squash) * 0.85);
const rebound = (squash: number) => squash - Math.sin(Math.PI * unit(squash)) * 0.28 * (1 - unit(squash));

function updateFighter(eng: Engine, st: EnvState, actor: Player | Rival, sp: SpriteSet, dt: number) {
  const r = 'hero' in actor ? actor : null, p = actor, m = fighterMotion(eng, actor);
  const phase = r ? (r.slot + 1) * 1.31 : 0;
  const speed = Math.hypot(p.vx, p.vy), moving = speed > 14, dash = p.dashT > 0;
  if (m.lastFace !== p.face) { m.lastFace = p.face; m.turn = TURN_TIME; }
  else m.turn = Math.max(0, m.turn - dt);
  const breath = Math.sin(st.t * 3.15 + phase), hit = rebound(p.squash);
  const cast = r?.castKind && r.castTMax > 0 ? unit(1 - r.castT / r.castTMax) : 0;
  const anticipation = r?.castKind ? unit(1 - cast * 4) * 0.11 : 0;
  const follow = r?.castKind ? Math.sin(cast * Math.PI) * 0.10 : 0;
  m.lift = (sp.float > 0 ? sp.float + breath * 0.8 : 0) + (dash ? 1.15 : moving ? Math.abs(Math.sin(p.anim * Math.PI)) * 1.8 : (1 + breath) * 0.32);
  m.sx = (1 - breath * (moving ? 0.011 : 0.030) + hit * 0.14 + anticipation - follow * 0.4 + (dash ? 0.13 : 0)) * (1 - 0.28 * (m.turn / TURN_TIME) ** 2);
  m.sy = 1 + breath * (moving ? 0.013 : 0.034) - hit * 0.12 - anticipation + follow - (dash ? 0.07 : 0);
  m.lean = clamp(p.vx * 0.020, -2, 2) + recoilLean(p.vx, -p.face, p.flash, p.squash);
  m.head = moving ? 0 : Math.sin(st.t * 3.1 + phase + 0.9) * 0.78;
  m.shift = moving ? 0 : Math.sin(st.t * 1.8 + phase) * 0.86;
  m.idleFrame = Math.floor(st.t * 1.8 + phase) & 3;
  updateRibbon(st, actor, m, sp, dt, phase, !!r);
  const foot = p.y + sp.fo;
  if (dash && st.t >= m.nextDust) {
    m.nextDust = st.t + 0.042;
    dust(st, p.x - p.dashDx * 4, foot - p.dashDy * 3, p.dashDx * 80, p.dashDy * 64, 2);
  }
  if (r && dash && st.t >= m.nextEcho) {
    const e = m.echoes[m.echoIndex];
    m.echoIndex = (m.echoIndex + 1) % m.echoes.length;
    m.nextEcho = st.t + 0.036; e.x = p.x; e.y = p.y; e.face = p.face; e.t = st.t; e.lean = p.dashDx * 3;
  }
  if (!dash) steps(st, m, p.x, foot, p.vx, p.vy, p.anim, moving, 2);
  else m.stride = -1;
  if (r) {
    const fired = r.attackCD > m.lastAttack + 0.045;
    springGear(m.gear, r.aimAng, fired ? 0.65 : 0, fired, dt);
    m.lastAttack = r.attackCD;
  }
}

// Borrowed scratch pose: consume immediately in drawEnemy. Existing state,
// facing, position, collisions, timings and damage are never modified here.
export function envMobMotion(eng: Engine, e: Enemy): MobMotion {
  const st = getEnv(eng), m = st.mob, behavior = e.def.behavior, t = st.t;
  const speed = Math.hypot(e.vx, e.vy), moving = speed > 12 && e.st.freeze <= 0;
  const ph = t + e.id * 0.19, sine = Math.sin(ph * 3.3);
  const nativeHover = e.sp.float > 0 ? e.sp.float + sine * 0.9 : 0;
  m.lift = nativeHover; m.lean = clamp(e.vx * 0.012, -1.6, 1.6); m.shift = 0;
  m.sx = 1 - sine * 0.021; m.sy = 1 + sine * 0.025;
  switch (behavior) {
    case 'swarm':
      if (moving) { m.lift += Math.abs(Math.sin(ph * 14.4)) * 1.6; m.lean = clamp(e.vx * 0.026, -2.5, 2.5); m.shift = Math.sin(ph * 34) * 0.75; }
      break;
    case 'charger': case 'tank': case 'boss': {
      const heavy = behavior !== 'charger';
      if (e.state === 'wind') {
        const load = unit(1 - e.t / 0.6);
        m.sx += 0.10 + load * 0.14; m.sy -= 0.13 + load * 0.08; m.shift = Math.sin(ph * 49) * (1 + load * 1.2);
        m.lean = -e.dx * (0.8 + load); m.lift = nativeHover;
      } else if (e.state === 'charge' || e.state === 'launch' || e.state === 'dash') {
        m.sx += 0.22 * Math.abs(e.dx) - 0.07 * Math.abs(e.dy);
        m.sy += 0.20 * Math.abs(e.dy) - 0.13 * Math.abs(e.dx);
        m.lean = e.dx * 3; m.lift += 0.9;
      } else if (moving) {
        const stride = Math.abs(Math.sin((heavy ? heavyCycle(e) : e.anim) * Math.PI));
        const contact = Math.max(0, 1 - stride * 3.4);
        m.lift += stride * (heavy ? 1.2 : 1.7);
        m.sx += contact * 0.10; m.sy -= contact * 0.10;
      }
      break;
    }
    case 'ranged': {
      const shot = unit(e.atk * 4.5) ** 1.4;
      m.lift = Math.max(2.3, e.sp.float) + Math.sin(ph * 2.8) * 1.55;
      m.shift = -e.dx * shot * 2.4; m.lean = -e.dx * shot * 2.8;
      m.sy -= shot * 0.11; m.sx += shot * 0.07;
      break;
    }
    case 'splitter': {
      const jiggle = Math.sin(ph * (moving ? 6.8 : 4.4));
      m.sx += jiggle * 0.15; m.sy -= jiggle * 0.16;
      m.lift += Math.max(0, -jiggle) * (moving ? 1.6 : 0.55);
      break;
    }
    case 'bomber': {
      const armed = e.state === 'fuse', progress = armed ? unit(1 - e.fuse / Math.max(0.01, e.def.fuse ?? 0.9)) : 0;
      const pulse = armed ? 0.105 + progress * 0.15 + Math.sin(ph * 18 + progress * 8) * (0.048 + progress * 0.042) : 0;
      m.sx += pulse; m.sy += pulse;
      m.lift += moving ? Math.abs(Math.sin(e.anim * Math.PI)) * 1.3 : 0;
      if (armed) m.shift = Math.sin(ph * 48) * progress * 1.2;
      break;
    }
    default:
      if (moving && e.sp.float <= 0) m.lift += Math.abs(Math.sin(e.anim * Math.PI)) * 1.4;
      break;
  }
  const hit = rebound(e.squash);
  m.lean += recoilLean(e.vx, -e.face, e.flash, e.squash);
  m.sx += hit * 0.17; m.sy -= hit * 0.14;
  return m;
}

export function drawEnvShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, lift: number, wind: number) {
  const h = Math.max(0, lift), s = getShadow(w * (1 - Math.min(0.37, h * 0.062)));
  ctx.drawImage(s, Math.round(x - s.width / 2 + 0.55 + h * 0.28 + wind * 0.010), Math.round(y - s.height / 2 + h * 0.16));
}

function emit(st: EnvState, x: number, y: number, vx: number, vy: number, smoke: boolean) {
  if (st.budget <= 0) return;
  st.budget--;
  const m = st.motes[st.cursor], rng = st.rng;
  st.cursor = (st.cursor + 1) % MOTE_CAP;
  m.x = x + (rng() - 0.5) * 3; m.y = y + (rng() - 0.5) * 2;
  m.vx = vx + (rng() - 0.5) * (smoke ? 8 : 18); m.vy = vy - rng() * 7;
  m.age = 0; m.life = smoke ? 0.40 + rng() * 0.25 : 0.21 + rng() * 0.23;
  m.phase = rng() * TAU; m.size = rng() < (smoke ? 0.55 : 0.22) ? 2 : 1;
  m.color = smoke ? st.air : st.dust[Math.floor(rng() * st.dust.length)]; m.smoke = smoke;
}

function dust(st: EnvState, x: number, y: number, vx: number, vy: number, n: number) {
  for (let i = 0; i < n; i++) emit(st, x, y, -vx * 0.12, -3 - vy * 0.10, false);
}

function steps(st: EnvState, m: Step, x: number, y: number, vx: number, vy: number, stride: number, moving: boolean, weight: number) {
  if (!moving) { m.stride = -1; return; }
  const tick = Math.floor(stride), mag = Math.max(1, Math.hypot(vx, vy)), ux = vx / mag, uy = vy / mag;
  if (m.stride >= 0 && tick > m.stride && st.t >= m.nextDust) {
    const sign = tick & 1 ? -1 : 1;
    dust(st, x - ux * 4 - uy * sign * 2, y - uy * 4 + ux * sign * 2, vx, vy, weight);
    m.nextDust = st.t + 0.072;
  }
  m.stride = tick;
  if (mag > 36) {
    const dot = ux * m.headingX + uy * m.headingY;
    if (st.t - m.headingAt < 0.25 && dot < -0.30 && st.t >= m.nextSlide) {
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.43, along = Math.cos(a), across = Math.sin(a);
        const ax = m.headingX * along - m.headingY * across, ay = m.headingY * along + m.headingX * across;
        emit(st, x + ax * 5, y + ay * 4, ax * 30, ay * 25 - 3, false);
      }
      m.nextSlide = st.t + 0.20;
    }
    m.headingAt = st.t; m.headingX = ux; m.headingY = uy;
  }
}

function updateMobDust(st: EnvState, e: Enemy) {
  const behavior = e.def.behavior, heavy = behavior === 'tank' || behavior === 'boss', windup = e.state === 'wind' && (heavy || behavior === 'charger');
  if ((!heavy && !windup && e.r < 11) || behavior === 'ranged' || behavior === 'flyer' || e.sp.float > 0 || st.budget <= 0) return;
  let m = st.steps.get(e);
  if (!m) { m = makeStep(); st.steps.set(e, m); }
  if (windup) {
    if (st.t >= m.nextDust) {
      dust(st, e.x - e.dx * 4, e.y + e.sp.fo, e.dx * 92, e.dy * 75, 3);
      m.nextDust = st.t + 0.10;
    }
    m.stride = -1;
  } else steps(st, m, e.x, e.y + e.sp.fo, e.vx, e.vy, heavy ? heavyCycle(e) : e.anim, e.st.freeze <= 0 && e.vx * e.vx + e.vy * e.vy > 144, heavy ? 3 : 2);
}

function updateMotes(st: EnvState, dt: number) {
  const drag = Math.exp(-4 * dt);
  for (const m of st.motes) {
    if (m.age >= m.life) continue;
    m.age += dt;
    if (m.smoke) {
      m.x += (m.vx + 7 + st.windX * 0.31 + Math.sin(m.age * 14 + m.phase) * 13) * dt;
      m.y += (m.vy + Math.cos(m.age * 12 + m.phase) * 4) * dt;
      m.vx *= drag;
    } else { m.x += (m.vx + st.windX * 0.07) * dt; m.y += m.vy * dt; m.vx *= drag; m.vy *= drag; }
  }
}
export function drawEnvMotes(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number, smoke: boolean) {
  for (const m of getEnv(eng).motes) {
    if (m.smoke !== smoke || m.age >= m.life) continue;
    const x = Math.round(m.x - camX), y = Math.round(m.y - camY);
    if (x < -4 || x > LW + 4 || y < -4 || y > LH + 4) continue;
    const u = m.age / m.life;
    ctx.globalAlpha = (1 - u) * (smoke ? 0.47 : 0.66);
    ctx.fillStyle = m.color;
    const w = m.size + (smoke && u > 0.52 ? 1 : 0);
    ctx.fillRect(x, y, w, m.size);
    if (smoke && w > 1) ctx.fillRect(x + 1, y - 1, 1, 1);
  }
  ctx.globalAlpha = 1;
}

function updatePlayerGear(eng: Engine, st: EnvState, m: FighterMotion, dt: number) {
  const w = eng.weapon, arch = w.def.archetype, p = eng.p;
  if (w !== st.weapon) { st.weapon = w; st.lastFlash = 0; m.gear.kick = m.gear.v = 0; }
  const fired = w.flash > 0.02 && (w.idle === 0 || w.flash > st.lastFlash + 0.018);
  st.lastFlash = w.flash;
  springGear(m.gear, eng.aimCur, w.kick, fired, dt);
  if (w.flash <= 0.02) return;
  const a = m.gear.aim, dx = Math.cos(a), dy = Math.sin(a), d = 3 - m.gear.kick, tip = getWeaponSprite(w.def).muzzle;
  st.muzzleX = Math.round(p.x + m.shift + dx * d) + dx * tip;
  st.muzzleY = Math.round(p.y + 1 - m.lift + dy * d) + dy * tip;
  if (fired && arch !== 'melee_arc' && arch !== 'orbit' && arch !== 'boomerang' && arch !== 'mine' && arch !== 'drone_summon') {
    emit(st, st.muzzleX, st.muzzleY, dx * 18, -10 + dy * 8, true);
    if (w.kick > 0.70 || arch === 'burst') emit(st, st.muzzleX, st.muzzleY, dx * 11, -13 + dy * 7, true);
  }
}

/** Tick once after the simulation. Frozen gameplay still allows ambient drift. */
export function updateEnv(eng: Engine, dt: number, actors = true) {
  const st = getEnv(eng);
  st.t = eng.anim;
  updateWind(eng, st);
  updateAir(eng, st, dt);
  updateMotes(st, dt);
  if (!actors) return;
  st.budget = EMIT_BUDGET;
  updateLook(eng, st, dt);
  const p = eng.p, g = st.grass;
  g.frame++; g.count = 0;
  if (eng.phase !== 'dying' && eng.phase !== 'ended') {
    updateFighter(eng, st, p, eng.heroSp, dt);
    updatePlayerGear(eng, st, fighterMotion(eng, p), dt);
    pushGrass(eng, st, p.x, p.y + eng.heroSp.fo * 0.45, p.vx);
  }
  for (const r of eng.rivals ?? NO_RIVALS) {
    if (!r?.hasSpawned || r.dead || !inView(eng, r.x, r.y, 82)) continue;
    updateFighter(eng, st, r, r.sp, dt);
    pushGrass(eng, st, r.x, r.y + r.sp.fo * 0.45, r.vx);
  }
  for (const e of eng.enemies) {
    if (e.dead || e.spawnT > 0 || !inView(eng, e.x, e.y, 42)) continue;
    pushGrass(eng, st, e.x, e.y + e.sp.fo * 0.45, e.vx);
    updateMobDust(st, e);
  }
  relaxGrass(st, dt);
}
