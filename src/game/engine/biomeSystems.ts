// ─────────────────────────────────────────────────────────────────────────────
// XY War: Pixel — BIOME SYSTEMS
//
// CREATED / CHANGED PATHS
//   ✚ src/game/engine/biomeSystems.ts   ← this file (new, self-contained)
//   ✎ src/game/engine/Engine.ts         ← 7 tiny hook lines (see header there)
//   ✎ src/game/types.ts                 ← 2 optional WorldDef fields (biome,
//                                         biomeHazardScale) — nothing required
//
// WHAT THIS DOES
//   Every world in `WORLDS` is deterministically mapped (id → name → palette)
//   onto ONE of 7 radically different biome archetypes. Each archetype owns:
//     • a hand-authored spatial layout (never a random scatter clone)
//     • a "world rule" that changes how the arena plays
//     • periodic hazards that hurt/interact with player, enemies AND rivals
//     • destructible interactive props
//     • a 2.5s ARENA RULE banner at wave 1 + Arena Overdrive on boss waves
//
// All runtime state lives in a WeakMap<Engine, BiomeState>: Engine.ts only
// forwards `buildBiomeWorld / initBiome / updateBiome / renderBiomeOverlay`.
// ─────────────────────────────────────────────────────────────────────────────

import type { ColorLike, PropKind, PropSpawn, WorldDef } from '../types';
import type { Engine } from './Engine';
import type { Enemy, Obstacle, PropInst } from './entities';
import type { Rival } from './rival';
import { LH, LW } from './entities';
import { getPropSprite, hashStr, mulberry32 } from '../pixel/composer';
import { css } from '../pixel/palette';
import { sfx } from '../audio/sfx';

// ═════════════════════════════════════════════════════════════════════════════
// 1. ARCHETYPES
// ═════════════════════════════════════════════════════════════════════════════

export type BiomeArchetype =
  | 'ancient_forest'
  | 'sun_desert'
  | 'magma_forge'
  | 'frost_tundra'
  | 'cyber_ruins'
  | 'toxic_swamp'
  | 'astral_void';

export interface BiomeRuleInfo {
  arch: BiomeArchetype;
  nameEn: string;
  nameAr: string;
  /** One-line English description used by HUD/tooltips. */
  descEn: string;
  descAr: string;
}

export const BIOME_RULES: Record<BiomeArchetype, BiomeRuleInfo> = {
  ancient_forest: {
    arch: 'ancient_forest', nameEn: 'Healing Canopy', nameAr: 'غابة التجدد',
    descEn: 'Stand in the shrine ring to regenerate HP and recharge Dash faster.',
    descAr: 'قف داخل حلقة الضريح لتستعيد الصحة وتشحن الاندفاع أسرع.',
  },
  sun_desert: {
    arch: 'sun_desert', nameEn: 'Quicksand Pits', nameAr: 'رمال متحركة',
    descEn: 'Quicksand drags and slows everyone — dash to escape instantly.',
    descAr: 'الرمال المتحركة تسحب وتُبطئ الجميع — اندفع للخروج فوراً.',
  },
  magma_forge: {
    arch: 'magma_forge', nameEn: 'Erupting Vents', nameAr: 'ثوران الحمم',
    descEn: 'Fissures glow, then erupt. Bait monsters onto them before they blow.',
    descAr: 'تتوهج الشقوق ثم تنفجر. اجذب الوحوش إليها قبل الانفجار.',
  },
  frost_tundra: {
    arch: 'frost_tundra', nameEn: 'Slippery Ice', nameAr: 'جليد زلق',
    descEn: 'Ice keeps your momentum. Warm braziers melt grip zones and boost fire rate.',
    descAr: 'الجليد يحفظ زخمك. المشاعل تصهر مناطق ثبات وترفع معدل النار.',
  },
  cyber_ruins: {
    arch: 'cyber_ruins', nameEn: 'Pulsing Conduits', nameAr: 'بوابات طاقة',
    descEn: 'Shock conduits sweep the deck — read the stripes and step off.',
    descAr: 'بوابات الصدمة تكتسح الأرض — راقب الخطوط واخرج منها.',
  },
  toxic_swamp: {
    arch: 'toxic_swamp', nameEn: 'Acid Pools', nameAr: 'برك سامة',
    descEn: 'Pools burn you and poison monsters. Boardwalks and pads are safe.',
    descAr: 'البرك تحرقك وتسمم الوحوش. الألواح والأحجار آمنة.',
  },
  astral_void: {
    arch: 'astral_void', nameEn: 'Gravity Rifts', nameAr: 'شقوق الجاذبية',
    descEn: 'Rift rings drag the weak in and launch dashers out. Friction drops.',
    descAr: 'حلقات الشقوق تسحب الضعيف وتقذف المندفع. الاحتكاك ينخفض.',
  },
};

// Deterministic explicit mapping for the shipped world packs.
const PINNED: Record<string, BiomeArchetype> = {
  world0_neon_yard: 'cyber_ruins',
  world1_sunset_desert: 'sun_desert',
  world1_toxic_swamp: 'toxic_swamp',
  world2_frozen_citadel: 'frost_tundra',
  world2_ash_volcano: 'magma_forge',
};

/** Keyword scoring table — kept broad so future worlds snap onto a free archetype. */
const KEYWORDS: { arch: BiomeArchetype; words: string[]; weight: number }[] = [
  { arch: 'ancient_forest', words: ['forest', 'grove', 'jungle', 'wood', 'tree', 'moss', 'shrine', 'canopy', 'verdant', 'غابة', 'أدغال'], weight: 3 },
  { arch: 'sun_desert', words: ['desert', 'dune', 'sand', 'sunset', 'pharaoh', 'oasis', 'canyon', 'صحراء', 'كثبان', 'رمال'], weight: 3 },
  { arch: 'magma_forge', words: ['volcano', 'magma', 'lava', 'ash', 'ember', 'caldera', 'forge', 'obsidian', 'بركان', 'حمم', 'رماد'], weight: 3 },
  { arch: 'frost_tundra', words: ['frost', 'ice', 'snow', 'glacier', 'tundra', 'citadel', 'winter', 'cryo', 'جليد', 'قلعة', 'ثلج'], weight: 3 },
  { arch: 'cyber_ruins', words: ['neon', 'cyber', 'tech', 'reactor', 'facility', 'yard', 'grid', 'industrial', 'circuit', 'نيون', 'تقني'], weight: 3 },
  { arch: 'toxic_swamp', words: ['swamp', 'toxic', 'bog', 'venom', 'mire', 'plague', 'acid', 'rot', 'مستنقع', 'سموم', 'سام'], weight: 3 },
  { arch: 'astral_void', words: ['astral', 'void', 'sky', 'star', 'cosmic', 'spirit', 'ruin', 'rift', 'celest', 'سديم', 'جاذبية', 'فلك'], weight: 3 },
];

const GROUND_FALLBACK: Record<string, BiomeArchetype> = {
  grass: 'ancient_forest',
  sand: 'sun_desert',
  cobble: 'magma_forge',
  snow: 'frost_tundra',
  plates: 'cyber_ruins',
  void: 'astral_void',
};

const ARCH_ORDER: BiomeArchetype[] = [
  'ancient_forest', 'sun_desert', 'magma_forge', 'frost_tundra', 'cyber_ruins', 'toxic_swamp', 'astral_void',
];

/**
 * Deterministically assign ONE archetype to a world.
 * Order: explicit `world.biome` pin → known-id pin → keyword score → ground
 * style → seeded free pick. Never random per run (seeded by the world id).
 */
export function assignBiome(world: WorldDef): BiomeArchetype {
  if (world.biome && (ARCH_ORDER as string[]).includes(world.biome)) return world.biome as BiomeArchetype;
  const pin = PINNED[world.id];
  if (pin) return pin;

  // Name/id hits are worth more than flavour-text hits; the ground palette is
  // worth more than flavour text too, so a snowy world cannot be dragged to
  // "cyber" by one word in its blurb.
  const nameHay = (world.id + ' ' + world.name + ' ' + world.nameAr).toLowerCase();
  const descHay = world.descAr.toLowerCase();
  const score = new Map<BiomeArchetype, number>();
  const bump = (arch: BiomeArchetype, v: number) => score.set(arch, (score.get(arch) ?? 0) + v);
  for (const row of KEYWORDS) {
    for (const w of row.words) {
      const lw = w.toLowerCase();
      if (nameHay.includes(lw)) bump(row.arch, row.weight);
      if (descHay.includes(lw)) bump(row.arch, 1);
    }
  }
  const byGround = GROUND_FALLBACK[world.ground.style as string];
  if (byGround) bump(byGround, 2);
  if (score.size) {
    let best: BiomeArchetype | null = null, bestScore = 0;
    for (const arch of ARCH_ORDER) {
      const s = score.get(arch) ?? 0;
      if (s > bestScore) { bestScore = s; best = arch; }
    }
    if (best) return best;
  }
  if (byGround) return byGround;
  const idx = Math.floor(mulberry32(hashStr(world.id))() * ARCH_ORDER.length) % ARCH_ORDER.length;
  return ARCH_ORDER[idx];
}

export function biomeRuleOf(world: WorldDef): BiomeRuleInfo {
  return BIOME_RULES[assignBiome(world)];
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. STATE SHAPES
// ═════════════════════════════════════════════════════════════════════════════

type CircleKind = 'quicksand' | 'ice' | 'rift' | 'acid';
type RectKind = 'fissure' | 'conduit';
type InterKind = 'spore' | 'urn' | 'obsidian' | 'spire' | 'capacitor' | 'gaspod' | 'starcrystal';
type MarkKind = 'shrine' | 'obelisk' | 'caldera' | 'lake' | 'reactor' | 'rift';

interface CircleHazard { x: number; y: number; r: number; kind: CircleKind; seed: number }
interface RectHazard { x: number; y: number; a: number; len: number; w: number; kind: RectKind; seed: number }
interface InterProp { x: number; y: number; r: number; kind: InterKind; hp: number; dead: boolean; seed: number; flash: number; hitCd: number }
interface Landmark { x: number; y: number; r: number; kind: MarkKind; seed: number }
interface Brazier { x: number; y: number; r: number }
interface Lane { x: number; y: number; w: number; h: number }
interface Pad { x: number; y: number; r: number }
interface Cycle { phase: 'idle' | 'warn' | 'fire'; t: number; stagger: number }
interface SlowField { x: number; y: number; r: number; t: number; max: number }
interface Cloud { x: number; y: number; r: number; t: number; max: number; dps: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; dmg: number }

interface EnemyFx {
  slowT: number;
  slowMul: number;
  poisonT: number;
  poisonDps: number;
  poisonAcc: number;
  blindT: number;
  burnT: number;
  burnAcc: number;
}

export interface BiomeState {
  arch: BiomeArchetype;
  circles: CircleHazard[];
  rects: RectHazard[];
  props: InterProp[];
  marks: Landmark[];
  braziers: Brazier[];
  lanes: Lane[];
  pads: Pad[];
  paths: { x: number; y: number }[];
  cycles: Cycle[];
  slowFields: SlowField[];
  clouds: Cloud[];
  sparks: Spark[];
  t: number;
  healAcc: number;
  dotAcc: number;
  burst: number;
  slide: { x: number; y: number };
  lowFricT: number;
  ruleShown: boolean;
  bannerT: number;
  overdrive: boolean;
  overdriveWave: number;
  overdriveT: number;
  rateApplied: number;
  fx: WeakMap<Enemy, EnemyFx>;
  prev: WeakMap<Enemy, { x: number; y: number }>;
  /** Snapshot of placed covers, used to keep crates/spawns out of geometry. */
  solids: Obstacle[];
}

const STATES = new WeakMap<Engine, BiomeState>();

// ═════════════════════════════════════════════════════════════════════════════
// 3. TUNING CONSTANTS
// ═════════════════════════════════════════════════════════════════════════════

const EDGE = 104;            // arena-edge clearance (props + spawns)
const CENTER_CLEAR = 132;    // spawn-safe bubble around (0,0)/centre
const CORRIDOR = 48;         // min surface gap between covers (mobile friendly)
const RULE_BANNER_TIME = 2.5;
const OG = 128;              // obstacle grid cell (must match Engine.OG)

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);

function createState(arch: BiomeArchetype): BiomeState {
  return {
    arch, circles: [], rects: [], props: [], marks: [], braziers: [], lanes: [], pads: [], paths: [],
    cycles: [], slowFields: [], clouds: [], sparks: [],
    t: 0, healAcc: 0, dotAcc: 0, burst: 0,
    slide: { x: 0, y: 0 }, lowFricT: 0,
    ruleShown: false, bannerT: 0, overdrive: false, overdriveWave: 0, overdriveT: 0,
    rateApplied: 1, fx: new WeakMap(), prev: new WeakMap(), solids: [],
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. LAYOUT BUILDER (biome-specific rooms, never random scatter)
// ═════════════════════════════════════════════════════════════════════════════

interface Placed { x: number; y: number; sp: PropSpawn; variant: number; r: number }

class Layout {
  readonly S: number;
  readonly c: number;
  readonly rnd: () => number;
  readonly solids: Placed[] = [];
  readonly decor: Placed[] = [];

  constructor(readonly world: WorldDef, seed: number) {
    this.S = world.size ?? 2400;
    this.c = this.S / 2;
    this.rnd = mulberry32(seed);
  }

  /** Grab a prop recipe of `kind` from the world palette (falls back to ground colours). */
  spawn(kind: PropKind, solid: boolean, scale = 1): PropSpawn {
    const found = this.world.props.find((p) => p.kind === kind);
    if (found) return { ...found, count: 1, solid, scale: found.scale ?? scale };
    const g = this.world.ground;
    return { kind, count: 1, solid, primary: g.a, secondary: g.b, accent: g.accent, scale };
  }

  radiusOf(kind: PropKind, scale = 1): number {
    return getPropSprite(this.spawn(kind, true, scale), 0).r;
  }

  private insideArena(x: number, y: number, r: number): boolean {
    return x > EDGE + r && y > EDGE + r && x < this.S - EDGE - r && y < this.S - EDGE - r;
  }

  private clearOfSolids(x: number, y: number, r: number, corridor: number): boolean {
    for (const s of this.solids) if (dist(s.x, s.y, x, y) < s.r + r + corridor) return false;
    return true;
  }

  /** Can a SOLID cover stand here without trapping the player / blocking a lane? */
  canCover(x: number, y: number, r: number): boolean {
    if (!this.insideArena(x, y, r)) return false;
    if (dist(x, y, this.c, this.c) < CENTER_CLEAR + r) return false;
    return this.clearOfSolids(x, y, r, CORRIDOR);
  }

  solid(kind: PropKind, x: number, y: number, scale = 1): boolean {
    const sp = this.spawn(kind, true, scale);
    const r = getPropSprite(sp, 0).r;
    if (!this.canCover(x, y, r)) return false;
    this.solids.push({ x, y, sp, variant: Math.floor(this.rnd() * 3), r });
    return true;
  }

  deco(kind: PropKind, x: number, y: number, scale = 1): void {
    const sp = this.spawn(kind, false, scale);
    const r = getPropSprite(sp, 0).r;
    if (!this.insideArena(x, y, r)) return;
    if (dist(x, y, this.c, this.c) < 92) return;
    if (!this.clearOfSolids(x, y, r, 4)) return;
    this.decor.push({ x, y, sp, variant: Math.floor(this.rnd() * 3), r });
  }

  /** Scatter decorative dressing without ever blocking a corridor. */
  dress(kinds: PropKind[], count: number, scale = 1, radius?: { min: number; max: number }): void {
    const min = radius?.min ?? EDGE;
    const max = radius?.max ?? this.S - EDGE;
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 6; tries++) {
        let x = min + this.rnd() * (max - min);
        let y = min + this.rnd() * (max - min);
        if (radius) {
          const a = this.rnd() * Math.PI * 2;
          x = this.c + Math.cos(a) * (min + this.rnd() * (max - min));
          y = this.c + Math.sin(a) * (min + this.rnd() * (max - min));
        }
        if (dist(x, y, this.c, this.c) < 96) continue;
        if (this.clearOfSolids(x, y, 8, 2)) {
          this.deco(kinds[i % kinds.length], x, y, scale);
          break;
        }
      }
    }
  }

  /** Ring of covers with deliberate gate gaps → readable, mobile-friendly lanes. */
  ring(kind: PropKind, radius: number, count: number, scale: number, gates: number, yStretch = 1): void {
    const gatePhase = this.rnd() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = gatePhase + (i / count) * Math.PI * 2;
      let gated = false;
      for (let g = 0; g < gates; g++) {
        const ga = gatePhase + (g / gates) * Math.PI * 2 + Math.PI / gates;
        if (Math.abs(Math.atan2(Math.sin(a - ga), Math.cos(a - ga))) < 0.2) gated = true;
      }
      if (gated) continue;
      const x = this.c + Math.cos(a) * radius;
      const y = this.c + Math.sin(a) * radius * yStretch;
      this.solid(kind, x, y, scale);
    }
  }

  /** Deterministic wanders that keep clear of the centre bubble. */
  spots(count: number, rMin: number, rMax: number, clearance: number): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const a = this.rnd() * Math.PI * 2;
        const rad = rMin + this.rnd() * (rMax - rMin);
        const x = this.c + Math.cos(a) * rad;
        const y = this.c + Math.sin(a) * rad;
        if (x < EDGE || y < EDGE || x > this.S - EDGE || y > this.S - EDGE) continue;
        if (dist(x, y, this.c, this.c) < CENTER_CLEAR) continue;
        if (out.some((p) => dist(p.x, p.y, x, y) < clearance)) continue;
        out.push({ x, y });
        break;
      }
    }
    return out;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. PER-ARCHETYPE LAYOUTS
// ═════════════════════════════════════════════════════════════════════════════

type LayoutFn = (L: Layout, st: BiomeState) => void;

/** 1 ▸ Living Grove — winding pilgrimage path → central mossy shrine ring. */
const layoutAncientForest: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  const r = Math.max(118, S * 0.075);
  st.marks.push({ x: c, y: c, r, kind: 'shrine', seed: 3 });

  // 4 carved corner pillars framing the shrine (wide gaps, never blocking).
  const off = r + 82;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      if (!L.solid('pillar', c + sx * off, c + sy * off, 1.3)) L.solid('pillar', c + sx * (off + 46), c + sy * (off + 46), 1.3);
    }
  }

  // Winding stone pilgrimage path, west → east, with flanking lantern stones.
  const N = 30;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = EDGE + 24 + t * (S - 2 * (EDGE + 24));
    const y = c + Math.sin(t * Math.PI * 2.5 - 0.5) * S * 0.115;
    st.paths.push({ x, y });
    L.deco('rubble', x + (L.rnd() - 0.5) * 22, y + (L.rnd() - 0.5) * 18, 0.62);
    if (i % 4 === 2) {
      for (const side of [-1, 1]) {
        const py = y + side * 84;
        if (!L.solid('pillar', x, py, 1)) L.deco('rock', x + 14, py, 0.9);
      }
    }
  }

  // Grove perimeter: tree-line covers with 4 gate lanes.
  L.ring('pillar', S * 0.34, 22, 1.45, 4);
  L.ring('rock', S * 0.455, 20, 1.1, 5);

  // Mossy undergrowth + thorn bushes (interactive: bramble slow bursts).
  L.dress(['bush', 'bush', 'rubble', 'rock'], 46, 1.05);
  for (const p of L.spots(9, S * 0.17, S * 0.46, 120)) {
    st.props.push({ x: p.x, y: p.y, r: 15, kind: 'spore', hp: 3, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
  // Healing ring also seeds a couple of safe pockets of reeds.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    L.deco('bush', c + Math.cos(a) * (r + 26), c + Math.sin(a) * (r + 26), 0.8);
  }
};

/** 2 ▸ Scorched Dunes — broken colonnade + cracked central obelisk. */
const layoutSunDesert: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  st.marks.push({ x: c, y: c, r: Math.max(44, S * 0.019), kind: 'obelisk', seed: 7 });

  // Two long colonnades → corridors between the pillars.
  const rows = [-0.245, 0.245];
  const colCount = 6;
  const top = EDGE + 150, bottom = S - EDGE - 150;
  for (const row of rows) {
    for (let i = 0; i < colCount; i++) {
      const y = top + (i / (colCount - 1)) * (bottom - top);
      L.solid('pillar', c + row * S, y, 1.45);
    }
  }
  // Half-buried ring of columns around the obelisk (gate lanes on the diagonals).
  L.ring('pillar', S * 0.19, 8, 1.2, 4);

  // Temple wall stubs near the edges: cover without long dead-ends.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const bx = c + sx * S * 0.355, by = c + sy * S * 0.355;
      for (let i = 0; i < 3; i++) L.solid('crate', bx + sx * i * 74, by + sy * (i % 2) * 60, 1.2);
    }
  }

  // Shifting quicksand craters (3–4).
  const pits = L.spots(4, S * 0.19, S * 0.34, S * 0.28);
  for (const p of pits) {
    st.circles.push({ x: p.x, y: p.y, r: Math.max(86, S * 0.045), kind: 'quicksand', seed: L.rnd() });
  }

  L.dress(['rubble', 'rock', 'rubble', 'bush'], 54, 1);
  for (const p of L.spots(7, S * 0.15, S * 0.44, 110)) {
    st.props.push({ x: p.x, y: p.y, r: 13, kind: 'urn', hp: 2, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

/** 3 ▸ Volcanic Caldera — basalt deck carved by glowing magma fissures. */
const layoutMagmaForge: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  st.marks.push({ x: c, y: c, r: Math.max(84, S * 0.036), kind: 'caldera', seed: 11 });

  // 3 magma fissures crossing the deck (ground hazards, walkable).
  const angles = [0.18, Math.PI / 3 + 0.18, (Math.PI * 2) / 3 + 0.18];
  for (const a of angles) {
    st.rects.push({ x: c, y: c, a, len: S * 0.66, w: Math.max(44, S * 0.019), kind: 'fissure', seed: L.rnd() });
  }
  st.cycles = st.rects.map((_, i) => ({ phase: 'idle', t: 3.2 + i * 0.55, stagger: i * 0.55 }));

  // Wide stone crossings: two rings of basalt with gate lanes on the axis gaps.
  L.ring('rock', S * 0.185, 8, 1.35, 4);
  L.ring('pillar', S * 0.315, 12, 1.35, 6);
  L.ring('rock', S * 0.44, 14, 1.1, 6);

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      L.solid('crate', c + sx * S * 0.13, c + sy * S * 0.13, 1.1);
    }
  }

  L.dress(['rubble', 'rock', 'lamp', 'rubble'], 58, 1);
  for (const p of L.spots(7, S * 0.14, S * 0.44, 118)) {
    st.props.push({ x: p.x, y: p.y, r: 15, kind: 'obsidian', hp: 3, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

/** 4 ▸ Frozen Citadel — central frozen lake, snowbanks, monolith arches. */
const layoutFrostTundra: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  const lakeR = Math.max(250, S * 0.115);
  st.marks.push({ x: c, y: c, r: lakeR, kind: 'lake', seed: 5 });
  st.circles.push({ x: c, y: c, r: lakeR, kind: 'ice', seed: 0.5 });

  // Satellite glassy patches.
  for (const p of L.spots(3, S * 0.24, S * 0.34, S * 0.3)) {
    st.circles.push({ x: p.x, y: p.y, r: Math.max(96, S * 0.042), kind: 'ice', seed: L.rnd() });
  }

  // Snowbank ring around the lake with 6 melted gates.
  L.ring('rock', lakeR + S * 0.075, 24, 1.15, 6);
  L.ring('crystal', lakeR + S * 0.15, 16, 1.0, 5);

  // Ancient monolith arches: paired pillars with a 92px walk gap.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const rad = S * 0.335;
    const mx = c + Math.cos(a) * rad, my = c + Math.sin(a) * rad;
    const tx = -Math.sin(a) * 46, ty = Math.cos(a) * 46;
    L.solid('pillar', mx + tx, my + ty, 1.35);
    L.solid('pillar', mx - tx, my - ty, 1.35);
  }

  // Warmth braziers on the lake rim: melt safe grip zones.
  for (let i = 0; i < 3; i++) {
    const a = 0.7 + (i / 3) * Math.PI * 2;
    st.braziers.push({ x: c + Math.cos(a) * lakeR * 0.86, y: c + Math.sin(a) * lakeR * 0.86, r: 78 });
  }

  L.dress(['rubble', 'crystal', 'rock', 'rubble'], 60, 0.95);
  for (const p of L.spots(6, S * 0.16, S * 0.44, 120)) {
    st.props.push({ x: p.x, y: p.y, r: 16, kind: 'spire', hp: 3, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

/** 5 ▸ Overclocked Facility — symmetric deck, armored walls, reactor core. */
const layoutCyberRuins: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  st.marks.push({ x: c, y: c, r: Math.max(74, S * 0.032), kind: 'reactor', seed: 13 });

  // Mirrored armored cover walls (4 quadrants, identical by construction).
  const wallOff = S * 0.135;
  const seg = S * 0.045;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (let i = 0; i < 3; i++) L.solid('crate', c + sx * (wallOff + i * seg), c + sy * wallOff, 1.25);
      for (let i = 0; i < 2; i++) L.solid('console', c + sx * wallOff, c + sy * (wallOff + (i + 1) * seg), 1.2);
    }
  }
  // Outer bulkheads: ring with 4 gate lanes.
  L.ring('crate', S * 0.33, 16, 1.35, 4);
  L.ring('console', S * 0.44, 12, 1.2, 6);

  // Floor conduits (timed shock tiles) — mirrored, wider than a corridor.
  const tile = Math.max(104, S * 0.042);
  const tOff = S * 0.215;
  const tiles: { x: number; y: number }[] = [
    { x: c - tOff, y: c - tOff }, { x: c + tOff, y: c - tOff },
    { x: c - tOff, y: c + tOff }, { x: c + tOff, y: c + tOff },
    { x: c, y: c - S * 0.30 }, { x: c, y: c + S * 0.30 },
    { x: c - S * 0.30, y: c }, { x: c + S * 0.30, y: c },
  ];
  for (const t of tiles) st.rects.push({ x: t.x, y: t.y, a: 0, len: tile, w: tile, kind: 'conduit', seed: L.rnd() });
  st.cycles = st.rects.map((_, i) => ({ phase: 'idle', t: 1.6 + i * 0.22, stagger: i * 0.22 }));

  L.dress(['console', 'rubble', 'lamp', 'rubble'], 44, 1);
  for (const p of L.spots(6, S * 0.15, S * 0.44, 116)) {
    st.props.push({ x: p.x, y: p.y, r: 14, kind: 'capacitor', hp: 3, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

/** 6 ▸ Venom Mire — boardwalk planks over bubbling acid pools. */
const layoutToxicSwamp: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  const laneW = 78;
  const laneOff = S * 0.155;
  // Cross-shaped boardwalks (safe) — 4 lanes + centre plaza.
  st.lanes.push({ x: c, y: c - laneOff, w: S - 2 * EDGE, h: laneW });
  st.lanes.push({ x: c, y: c + laneOff, w: S - 2 * EDGE, h: laneW });
  st.lanes.push({ x: c - laneOff, y: c, w: laneW, h: S - 2 * EDGE });
  st.lanes.push({ x: c + laneOff, y: c, w: laneW, h: S - 2 * EDGE });
  st.lanes.push({ x: c, y: c, w: S * 0.19, h: S * 0.19 });

  // Diagonal stepping pads connecting the lanes.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const rad = S * 0.30;
    st.pads.push({ x: c + Math.cos(a) * rad, y: c + Math.sin(a) * rad, r: 30 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rad = S * 0.42;
    st.pads.push({ x: c + Math.cos(a) * rad, y: c + Math.sin(a) * rad, r: 26 });
  }

  // Acid pools fill everything that is not a lane / pad.
  const poolCandidates = L.spots(10, S * 0.17, S * 0.45, S * 0.19);
  for (const p of poolCandidates) {
    let onSafe = false;
    for (const l of st.lanes) if (Math.abs(p.x - l.x) < l.w / 2 + 66 && Math.abs(p.y - l.y) < l.h / 2 + 66) onSafe = true;
    for (const pad of st.pads) if (dist(p.x, p.y, pad.x, pad.y) < pad.r + 70) onSafe = true;
    if (onSafe) continue;
    st.circles.push({ x: p.x, y: p.y, r: Math.max(84, S * 0.042), kind: 'acid', seed: L.rnd() });
  }

  // Fallen logs and root balls as cover, hugging the lanes.
  L.ring('rock', S * 0.24, 14, 1.2, 5);
  L.ring('crate', S * 0.325, 12, 1.15, 4);
  L.ring('rock', S * 0.40, 16, 1.05, 6);
  L.dress(['bush', 'rubble', 'bush', 'crystal'], 58, 1.1);

  for (const p of L.spots(7, S * 0.16, S * 0.44, 118)) {
    st.props.push({ x: p.x, y: p.y, r: 15, kind: 'gaspod', hp: 3, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

/** 7 ▸ Sky Ruins — floating flagstones framing the central rift ring. */
const layoutAstralVoid: LayoutFn = (L, st) => {
  const S = L.S, c = L.c;
  const riftR = Math.max(120, S * 0.062);
  st.marks.push({ x: c, y: c, r: riftR, kind: 'rift', seed: 17 });
  st.circles.push({ x: c, y: c, r: riftR, kind: 'rift', seed: 0 });

  // Two satellite gravity rings.
  const satellites = L.spots(2, S * 0.30, S * 0.315, S * 0.34);
  for (const p of satellites) st.circles.push({ x: p.x, y: p.y, r: Math.max(96, S * 0.04), kind: 'rift', seed: L.rnd() });

  // Floating flagstone platforms (safe footing / visual anchor).
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    st.pads.push({ x: c + Math.cos(a) * S * 0.20, y: c + Math.sin(a) * S * 0.20, r: 52 });
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    st.pads.push({ x: c + Math.cos(a) * S * 0.38, y: c + Math.sin(a) * S * 0.38, r: 44 });
  }

  // Symmetrical corner monoliths.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      L.solid('pillar', c + sx * S * 0.255, c + sy * S * 0.255, 1.6);
      L.solid('pillar', c + sx * S * 0.255, c + sy * S * 0.12, 1.25);
      L.solid('pillar', c + sx * S * 0.12, c + sy * S * 0.255, 1.25);
    }
  }
  L.ring('rock', S * 0.44, 14, 1.15, 6);
  L.dress(['rubble', 'crystal', 'rubble', 'lamp'], 52, 1);

  for (const p of L.spots(6, S * 0.16, S * 0.45, 120)) {
    st.props.push({ x: p.x, y: p.y, r: 14, kind: 'starcrystal', hp: 2, dead: false, seed: L.rnd(), flash: 0, hitCd: 0 });
  }
};

const LAYOUTS: Record<BiomeArchetype, LayoutFn> = {
  ancient_forest: layoutAncientForest,
  sun_desert: layoutSunDesert,
  magma_forge: layoutMagmaForge,
  frost_tundra: layoutFrostTundra,
  cyber_ruins: layoutCyberRuins,
  toxic_swamp: layoutToxicSwamp,
  astral_void: layoutAstralVoid,
};

// ═════════════════════════════════════════════════════════════════════════════
// 6. WORLD BUILD (replaces the plain random scatter in Engine.buildWorld)
// ═════════════════════════════════════════════════════════════════════════════

function registerObstacle(e: Engine, ob: Obstacle): void {
  e.obstacles.push(ob);
  const key = Math.floor(ob.y / OG) * e.obsN + Math.floor(ob.x / OG);
  const arr = e.obsGrid.get(key);
  if (arr) arr.push(ob); else e.obsGrid.set(key, [ob]);
}

/** Builds the whole arena: biome layout → covers → dressing → crates. */
export function buildBiomeWorld(e: Engine): void {
  const world = e.world;
  const arch = assignBiome(world);
  const st = createState(arch);
  const L = new Layout(world, hashStr(world.id) ^ 0x9e3779b9);

  LAYOUTS[arch](L, st);
  topUpCovers(L, st, coverTarget(L.S));

  // Covers (solid) → obstacles + sprites.
  for (const s of L.solids) {
    const inst: PropInst = { x: s.x, y: s.y, sp: getPropSprite(s.sp, s.variant), flip: L.rnd() < 0.5 };
    e.props.push(inst);
    const ob: Obstacle = { x: s.x, y: s.y - 2, r: s.r };
    st.solids.push(ob);
    registerObstacle(e, ob);
  }
  // Dressing (walk-through, keeps lanes readable).
  for (const d of L.decor) {
    const inst: PropInst = { x: d.x, y: d.y, sp: getPropSprite(d.sp, d.variant), flip: L.rnd() < 0.5 };
    e.props.push(inst);
  }
  e.props.sort((a, b) => a.y - b.y);

  placeCrates(e, L, st, world.crates ?? 24);
  STATES.set(e, st);
}

const COVER_PREF: Record<BiomeArchetype, PropKind> = {
  ancient_forest: 'pillar',
  sun_desert: 'pillar',
  magma_forge: 'rock',
  frost_tundra: 'pillar',
  cyber_ruins: 'crate',
  toxic_swamp: 'rock',
  astral_void: 'pillar',
};

/**
 * Density pass: the hand-authored rings/paths above define the biome's shape;
 * this fills the leftover floor with the biome's own cover kind so the arena
 * never feels like an empty field. Every candidate is validated against the
 * 48px corridor rule, the centre spawn bubble and all ground hazards.
 */
function topUpCovers(L: Layout, st: BiomeState, target: number): void {
  const kind = COVER_PREF[st.arch];
  let guard = 0;
  while (L.solids.length < target && guard < target * 24) {
    guard++;
    const a = L.rnd() * Math.PI * 2;
    const rad = Math.sqrt(L.rnd()) * L.S * 0.46;
    const x = L.c + Math.cos(a) * rad;
    const y = L.c + Math.sin(a) * rad;
    const scale = 0.85 + L.rnd() * 0.5;
    const r = L.radiusOf(kind, scale);
    // never pave over a ground hazard or its approach
    let onHazard = false;
    for (const c of st.circles) {
      if (c.kind === 'ice') continue;
      if (dist(c.x, c.y, x, y) < c.r + r + 10) onHazard = true;
    }
    for (const rc of st.rects) if (inRect(rc, x, y, r + 6)) onHazard = true;
    for (const l of st.lanes) if (Math.abs(x - l.x) < l.w / 2 + r && Math.abs(y - l.y) < l.h / 2 + r) onHazard = true;
    for (const pd of st.pads) if (dist(pd.x, pd.y, x, y) < pd.r + r) onHazard = true;
    for (const m of st.marks) if (dist(m.x, m.y, x, y) < m.r + r + 8) onHazard = true;
    if (onHazard) continue;
    L.solid(kind, x, y, scale);
  }
}

function coverTarget(size: number): number {
  return clamp(Math.round((size * size) / 62000), 48, 150);
}

function placeCrates(e: Engine, L: Layout, st: BiomeState, count: number): void {
  const total = clamp(count, 0, 60);
  let placed = 0;
  for (let i = 0; i < total * 4 && placed < total; i++) {
    const x = EDGE + L.rnd() * (L.S - 2 * EDGE);
    const y = EDGE + L.rnd() * (L.S - 2 * EDGE);
    if (dist(x, y, L.c, L.c) < CENTER_CLEAR * 0.8) continue;
    if (st.solids.some((o) => dist(o.x, o.y, x, y) < o.r + 26)) continue;
    if (st.circles.some((c) => dist(c.x, c.y, x, y) < c.r + 20)) continue;
    if (st.rects.some((r) => inRect(r, x, y, 16))) continue;
    e.crates.push({ x, y, hp: 3, flash: 0, r: 9 });
    placed++;
  }
}

/** Called once after rivals/weather exist: arms the world-rule banner. */
export function initBiome(e: Engine): void {
  let st = STATES.get(e);
  if (!st) {
    buildBiomeWorld(e);
    st = STATES.get(e);
  }
  if (!st) return;
  const rule = BIOME_RULES[st.arch];
  e.toast(rule.nameEn.toUpperCase(), rule.nameAr, 'info');
}

export function getBiomeArchetype(e: Engine): BiomeArchetype | null {
  return STATES.get(e)?.arch ?? null;
}

/** Read-only view of the live biome state (HUD hints, debug overlays, tests). */
export function getBiomeState(e: Engine): Readonly<BiomeState> | null {
  return STATES.get(e) ?? null;
}

// ═════════════════════════════════════════════════════════════════════════════
// 7. DAMAGE / STATUS BRIDGES (works on enemies, rivals and the player)
// ═════════════════════════════════════════════════════════════════════════════

type Pointish = { x?: number; y?: number; r?: number };

function pointOf(v: unknown): { x: number; y: number; r: number } | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Pointish;
  if (typeof p.x !== 'number' || typeof p.y !== 'number') return null;
  return { x: p.x, y: p.y, r: typeof p.r === 'number' ? p.r : 3 };
}

function hurtEnemy(e: Engine, en: Enemy, dmg: number, color: string, knockX = 0, knockY = 0): void {
  if (en.dead) return;
  en.hp -= dmg;
  e.noteEnemyHit(en, dmg, false);
  if (knockX !== 0 || knockY !== 0) {
    en.x = clamp(en.x + knockX, 20, e.size - 20);
    en.y = clamp(en.y + knockY, 20, e.size - 20);
    e.pushOut(en, en.r);
  }
  if (dmg >= 6) e.addFloater(en.x, en.y - 12, '-' + Math.max(1, Math.round(dmg)), color, false);
  if (en.hp <= 0) e.killEnemy(en);
}

function hurtRival(e: Engine, r: Rival, dmg: number): void {
  if (!r || r.dead || !r.hasSpawned) return;
  e.hitRivalByEnemy(dmg, r.x, r.y, undefined, r);
}

function fxOf(st: BiomeState, en: Enemy): EnemyFx {
  let f = st.fx.get(en);
  if (!f) {
    f = { slowT: 0, slowMul: 1, poisonT: 0, poisonDps: 0, poisonAcc: 0, blindT: 0, burnT: 0, burnAcc: 0 };
    st.fx.set(en, f);
  }
  return f;
}

function slowEnemy(st: BiomeState, en: Enemy, dur: number, mul: number): void {
  const f = fxOf(st, en);
  f.slowT = Math.max(f.slowT, dur);
  f.slowMul = Math.min(f.slowMul > 0 ? f.slowMul : 1, mul);
}

function poisonEnemy(st: BiomeState, en: Enemy, dur: number, dps: number): void {
  const f = fxOf(st, en);
  f.poisonT = Math.max(f.poisonT, dur);
  f.poisonDps = Math.max(f.poisonDps, dps);
}

function blindEnemy(st: BiomeState, en: Enemy, dur: number): void {
  const f = fxOf(st, en);
  f.blindT = Math.max(f.blindT, dur);
  f.slowMul = Math.min(f.slowMul > 0 ? f.slowMul : 1, 0.35);
  f.slowT = Math.max(f.slowT, dur);
}

// ═════════════════════════════════════════════════════════════════════════════
// 8. GEOMETRY HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function inCircle(c: CircleHazard, x: number, y: number, pad = 0): boolean {
  return dist(c.x, c.y, x, y) <= c.r + pad;
}

function inRect(r: RectHazard, x: number, y: number, pad = 0): boolean {
  const dx = x - r.x, dy = y - r.y;
  const cos = Math.cos(-r.a), sin = Math.sin(-r.a);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= r.len / 2 + pad && Math.abs(ly) <= r.w / 2 + pad;
}

function onLane(st: BiomeState, x: number, y: number): boolean {
  for (const l of st.lanes) {
    if (Math.abs(x - l.x) <= l.w / 2 && Math.abs(y - l.y) <= l.h / 2) return true;
  }
  return false;
}

function onPad(st: BiomeState, x: number, y: number): boolean {
  for (const p of st.pads) if (dist(p.x, p.y, x, y) <= p.r) return true;
  return false;
}

function inBrazer(st: BiomeState, x: number, y: number): boolean {
  for (const b of st.braziers) if (dist(b.x, b.y, x, y) <= b.r) return true;
  return false;
}

// ═════════════════════════════════════════════════════════════════════════════
// 9. HAZARD CYCLES (telegraph → fire)
// ═════════════════════════════════════════════════════════════════════════════

function stepCycles(
  cycles: Cycle[], dt: number, idle: number, warn: number, fire: number,
  onFire: (i: number) => void,
): void {
  for (let i = 0; i < cycles.length; i++) {
    const c = cycles[i];
    c.t -= dt;
    if (c.phase === 'idle') {
      if (c.t <= 0) { c.phase = 'warn'; c.t = warn; }
    } else if (c.phase === 'warn') {
      if (c.t <= 0) { c.phase = 'fire'; c.t = fire; onFire(i); }
    } else if (c.t <= 0) {
      c.phase = 'idle'; c.t = idle + c.stagger;
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 10. MAIN UPDATE
// ═════════════════════════════════════════════════════════════════════════════

export function updateBiome(e: Engine, dt: number): void {
  const st = STATES.get(e);
  if (!st) return;
  const live = e.phase === 'playing';
  st.t += dt;
  st.burst = Math.max(0, st.burst - dt);
  if (st.bannerT > 0) st.bannerT = Math.max(0, st.bannerT - dt);
  if (st.overdriveT > 0) st.overdriveT = Math.max(0, st.overdriveT - dt);
  if (st.lowFricT > 0) st.lowFricT = Math.max(0, st.lowFricT - dt);

  // ── world rule pill (wave 1) ──────────────────────────────────────────────
  if (!st.ruleShown && e.waveState === 'active' && e.wave === 1) {
    st.ruleShown = true;
    st.bannerT = RULE_BANNER_TIME;
    const rule = BIOME_RULES[st.arch];
    e.toast('ARENA RULE: ' + rule.nameEn.toUpperCase(), rule.nameAr, 'swap');
    e.ring(e.p.x, e.p.y, '#ffd24a', 90, 0.6);
    e.spark(e.p.x, e.p.y - 6, '#ffd24a', 16, 150, 0.6, 2, true);
    sfx.play('telegraph');
  }

  // ── Arena Overdrive on boss waves (5, 10, 15 …) ──────────────────────────
  const bossWave = e.waveState === 'active' && e.wave % 5 === 0;
  const bossUp = !!e.boss && !e.boss.dead;
  const wantOverdrive = bossWave || bossUp;
  if (wantOverdrive && !st.overdrive) {
    st.overdrive = true;
    st.overdriveWave = e.wave;
    st.overdriveT = 4;
    st.burst = 0.6;
    e.shake(8); e.buzz(120); sfx.play('telegraph');
    e.toast('⚡ ARENA OVERDRIVE', 'الميدان في حالة طوارئ!', 'swap');
    for (const m of st.marks) {
      e.ring(m.x, m.y, markGlow(st.arch), m.r * 1.3, 0.8);
      e.spark(m.x, m.y, markGlow(st.arch), 18, 170, 0.7, 2, true);
    }
  } else if (!wantOverdrive && st.overdrive) {
    st.overdrive = false;
  }

  let rateMult = 1;
  let dashMult = 1;
  // Per-world hazard pacing (WorldDef.biomeHazardScale, default 1).
  const hz = dt * clamp(e.world.biomeHazardScale ?? 1, 0.25, 3);

  // World-rule bookkeeping (player side).
  const p = e.p;

  // ── per-archetype simulation ─────────────────────────────────────────────
  switch (st.arch) {
    // ── 1 ▸ Living Grove ────────────────────────────────────────────────────
    case 'ancient_forest': {
      const shrine = st.marks.find((m) => m.kind === 'shrine');
      if (shrine && dist(p.x, p.y, shrine.x, shrine.y) <= shrine.r) {
        dashMult = 0.55;
        p.dashCD = Math.max(0, p.dashCD - dt * 0.9);
        if (live) {
          st.healAcc += dt * (st.overdrive ? 9 : 5);
          if (st.healAcc >= 4) {
            const amount = Math.floor(st.healAcc);
            st.healAcc -= amount;
            e.healPlayer(amount);
          }
          if (st.t % 0.22 < dt) e.spark(p.x + (Math.random() - 0.5) * 26, p.y + (Math.random() - 0.5) * 22, '#a8ffd0', 1, 26, 0.7, 1, true);
        }
      } else {
        st.healAcc = 0;
      }
      stepBrambleFields(e, st, dt, live);
      updateInteractive(e, st, dt, live);
      break;
    }

    // ── 2 ▸ Scorched Dunes ──────────────────────────────────────────────────
    case 'sun_desert': {
      for (const pit of st.circles) {
        if (pit.kind !== 'quicksand') continue;
        const inside = inCircle(pit, p.x, p.y, -6);
        if (inside && p.dashT <= 0) {
          const grip = st.overdrive ? 2.4 : 1.7;
          const k = 1 - Math.exp(-dt * 2.6);
          p.vx += (pit.x - p.x) * k * grip;
          p.vy += (pit.y - p.y) * k * grip;
          p.vx *= 1 - Math.min(0.6, dt * 3.2);
          p.vy *= 1 - Math.min(0.6, dt * 3.2);
          if (live && st.t % 0.3 < dt) e.smoke(p.x, p.y + 4, '#c9a45e', 3);
        }
        if (!live) continue;
        for (const en of e.enemies) {
          if (en.dead || en.def.behavior === 'boss') continue;
          if (inCircle(pit, en.x, en.y, en.r)) {
            const pull = 1 - Math.exp(-dt * 2.4);
            en.x += (pit.x - en.x) * pull;
            en.y += (pit.y - en.y) * pull;
            slowEnemy(st, en, 0.35, 0.45);
            e.pushOut(en, en.r);
          }
        }
        for (const r of e.rivals) {
          if (r.dead || !r.hasSpawned) continue;
          if (inCircle(pit, r.x, r.y)) hurtRival(e, r, 2.4 * dt * (st.overdrive ? 1.6 : 1));
        }
      }
      updateInteractive(e, st, dt, live);
      break;
    }

    // ── 3 ▸ Volcanic Caldera ────────────────────────────────────────────────
    case 'magma_forge': {
      const idle = st.overdrive ? 4.6 : 7.4;
      stepCycles(st.cycles, live ? hz : hz * 0.25, idle, 1.4, 0.55, (i) => {
        const rect = st.rects[i];
        if (!rect) return;
        eruptRect(e, st, rect, live);
      });
      if (live) updateInteractive(e, st, dt, live);
      break;
    }

    // ── 4 ▸ Frozen Citadel ──────────────────────────────────────────────────
    case 'frost_tundra': {
      const warm = inBrazer(st, p.x, p.y);
      if (warm) rateMult = st.overdrive ? 1.26 : 1.18;
      const onIce = !warm && st.circles.some((c) => c.kind === 'ice' && inCircle(c, p.x, p.y, -4));
      if (onIce && p.dashT <= 0) applySlide(e, st, dt, 1);
      else if (p.dashT <= 0) {
        st.slide.x += (p.vx - st.slide.x) * Math.min(1, dt * 22);
        st.slide.y += (p.vy - st.slide.y) * Math.min(1, dt * 22);
      }
      if (onIce) {
        for (const en of e.enemies) {
          if (en.dead || en.def.behavior === 'boss') continue;
          if (st.circles.some((c) => c.kind === 'ice' && inCircle(c, en.x, en.y, en.r))) slowEnemy(st, en, 0.3, 0.55);
        }
      }
      if (warm && live && st.t % 0.25 < dt) e.spark(p.x, p.y - 10, '#ffb35c', 2, 60, 0.4, 1, true);
      if (live) updateInteractive(e, st, dt, live);
      break;
    }

    // ── 5 ▸ Overclocked Facility ────────────────────────────────────────────
    case 'cyber_ruins': {
      const idle = st.overdrive ? 2.3 : 3.4;
      stepCycles(st.cycles, live ? hz : hz * 0.25, idle, 1.3, 0.45, (i) => {
        const tile = st.rects[i];
        if (!tile) return;
        zapRect(e, st, tile, live);
      });
      if (live) updateInteractive(e, st, dt, live);
      break;
    }

    // ── 6 ▸ Venom Mire ──────────────────────────────────────────────────────
    case 'toxic_swamp': {
      const safe = onLane(st, p.x, p.y) || onPad(st, p.x, p.y);
      let inPool = false;
      for (const pool of st.circles) {
        if (pool.kind !== 'acid') continue;
        const insidePlayer = !safe && inCircle(pool, p.x, p.y, -4);
        if (insidePlayer) {
          inPool = true;
          if (live) {
            st.dotAcc += dt * (st.overdrive ? 7 : 5);
            if (st.dotAcc >= 6) {
              const dmg = st.dotAcc;
              st.dotAcc = 0;
              e.hurtPlayer(dmg, pool.x, pool.y);
            }
            if (st.t % 0.24 < dt) e.smoke(p.x + (Math.random() - 0.5) * 14, p.y + 2, '#8ef06a', 2);
          }
        }
        if (!live) continue;
        for (const en of e.enemies) {
          if (en.dead || en.def.behavior === 'boss') continue;
          if (inCircle(pool, en.x, en.y, en.r)) poisonEnemy(st, en, 1.4, 11 * (st.overdrive ? 1.6 : 1));
        }
        for (const r of e.rivals) {
          if (r.dead || !r.hasSpawned) continue;
          if (inCircle(pool, r.x, r.y)) hurtRival(e, r, 2.6 * dt * (st.overdrive ? 1.6 : 1));
        }
      }
      if (!inPool) st.dotAcc = Math.max(0, st.dotAcc - dt * 4);
      stepClouds(e, st, dt, live);
      if (live) updateInteractive(e, st, dt, live);
      break;
    }

    // ── 7 ▸ Sky Ruins ───────────────────────────────────────────────────────
    case 'astral_void': {
      // low-friction surges
      if (st.lowFricT <= 0 && st.t % 9.5 < dt) {
        st.lowFricT = st.overdrive ? 4.6 : 3.2;
        if (live) e.toast('LOW FRICTION SURGE', 'انخفاض الاحتكاك', 'info');
      }
      if (st.lowFricT > 0 && p.dashT <= 0) applySlide(e, st, dt, 0.55);
      for (const ring of st.circles) {
        if (ring.kind !== 'rift') continue;
        const pullPhase = Math.sin(st.t * (st.overdrive ? 2.1 : 1.25) + ring.seed * 6.283) > 0;
        if (!live) continue;
        for (const en of e.enemies) {
          if (en.dead || en.def.behavior === 'boss') continue;
          const d = dist(ring.x, ring.y, en.x, en.y);
          if (pullPhase && d < ring.r * 2.4 && d > 6) {
            const strength = 1 - d / (ring.r * 2.4);
            const k = (1 - Math.exp(-dt * 2.2)) * strength * (en.maxHp > 260 ? 0.35 : 1);
            en.x += (ring.x - en.x) * k;
            en.y += (ring.y - en.y) * k;
            slowEnemy(st, en, 0.3, 0.7);
            e.pushOut(en, en.r);
          }
        }
        if (dist(ring.x, ring.y, p.x, p.y) < ring.r && p.dashT > 0) {
          const a = Math.atan2(p.y - ring.y, p.x - ring.x);
          p.vx += Math.cos(a) * 320 * dt * 12;
          p.vy += Math.sin(a) * 320 * dt * 12;
          if (st.burst <= 0) { e.ring(p.x, p.y, '#b98bff', 40, 0.35); st.burst = 0.18; }
        }
        if (dist(ring.x, ring.y, p.x, p.y) < ring.r && pullPhase) {
          const k = 1 - Math.exp(-dt * 0.9);
          p.vx += (ring.x - p.x) * k * 0.5;
          p.vy += (ring.y - p.y) * k * 0.5;
        }
        for (const r of e.rivals) {
          if (r.dead || !r.hasSpawned) continue;
          if (pullPhase && dist(ring.x, ring.y, r.x, r.y) < ring.r * 1.6) hurtRival(e, r, 1.6 * dt);
        }
      }
      stepSparks(e, st, dt, live);
      if (live) updateInteractive(e, st, dt, live);
      break;
    }
  }

  // ── shared post-processing: slow fields, poison, blind, momentum clamp ────
  applyEnemyFx(e, st, dt, live);

  // ── fire-rate bridge (braziers) ──────────────────────────────────────────
  if (rateMult !== st.rateApplied) {
    st.rateApplied = rateMult;
    e.biomeRateMult = rateMult;
    e.refreshStats();
  }
  e.biomeDashMult = dashMult;
}

/** Player carries momentum on ice / during low-friction surges. */
function applySlide(e: Engine, st: BiomeState, dt: number, strength: number): void {
  const p = e.p;
  const gain = Math.min(1, dt * 2.4 * strength);
  st.slide.x += (p.vx - st.slide.x) * gain;
  st.slide.y += (p.vy - st.slide.y) * gain;
  const extra = 2.4 * strength;
  p.x += (st.slide.x - p.vx) * extra * dt;
  p.y += (st.slide.y - p.vy) * extra * dt;
  const lim = p.r + 6;
  p.x = clamp(p.x, lim, e.size - lim);
  p.y = clamp(p.y, lim, e.size - lim);
  e.pushOut(p, p.r - 1);
  if (st.t % 0.16 < dt) e.spark(p.x, p.y + 5, '#bfefff', 1, 24, 0.3, 1, true);
}

/** Bramble slow fields left behind by spore bushes. */
function stepBrambleFields(e: Engine, st: BiomeState, dt: number, live: boolean): void {
  for (const f of st.slowFields) {
    f.t -= dt;
    if (!live) continue;
    for (const en of e.enemies) {
      if (en.dead || en.def.behavior === 'boss') continue;
      if (dist(f.x, f.y, en.x, en.y) <= f.r + en.r) {
        slowEnemy(st, en, 0.4, 0.42);
        poisonEnemy(st, en, 0.6, 4);
      }
    }
  }
  st.slowFields = st.slowFields.filter((f) => f.t > 0);
}

/** Lingering toxic clouds from gas pods. */
function stepClouds(e: Engine, st: BiomeState, dt: number, live: boolean): void {
  for (const c of st.clouds) {
    c.t -= dt;
    if (!live) continue;
    for (const en of e.enemies) {
      if (en.dead) continue;
      if (dist(c.x, c.y, en.x, en.y) <= c.r + en.r) {
        poisonEnemy(st, en, 0.8, c.dps);
        slowEnemy(st, en, 0.3, 0.6);
      }
    }
    for (const r of e.rivals) {
      if (r.dead || !r.hasSpawned) continue;
      if (dist(c.x, c.y, r.x, r.y) <= c.r) hurtRival(e, r, 3 * dt);
    }
  }
  st.clouds = st.clouds.filter((c) => c.t > 0);
}

/** Star-crystal homing sparks. */
function stepSparks(e: Engine, st: BiomeState, dt: number, live: boolean): void {
  for (const s of st.sparks) {
    s.life -= dt;
    let target: Enemy | null = null;
    let bd = Infinity;
    for (const en of e.enemies) {
      if (en.dead) continue;
      const d = dist(s.x, s.y, en.x, en.y);
      if (d < bd && d < 520) { bd = d; target = en; }
    }
    if (target && bd > 1) {
      const a = Math.atan2(target.y - s.y, target.x - s.x);
      s.vx += (Math.cos(a) * 340 - s.vx) * Math.min(1, dt * 6);
      s.vy += (Math.sin(a) * 340 - s.vy) * Math.min(1, dt * 6);
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (!live) continue;
    if (target && bd < target.r + 8) {
      hurtEnemy(e, target, s.dmg, '#ffe58a');
      e.spark(s.x, s.y, '#ffe58a', 6, 120, 0.3, 1, true);
      s.life = 0;
    }
  }
  st.sparks = st.sparks.filter((s) => s.life > 0);
}

/** Applies per-enemy slow multipliers (momentum clawback) + DoTs. */
function applyEnemyFx(e: Engine, st: BiomeState, dt: number, live: boolean): void {
  for (const en of e.enemies) {
    if (en.dead) continue;
    const prev = st.prev.get(en);
    const f = st.fx.get(en);
    if (f) {
      if (f.slowT > 0) {
        f.slowT -= dt;
        if (prev && f.slowMul < 0.999) {
          const dx = en.x - prev.x, dy = en.y - prev.y;
          en.x = prev.x + dx * f.slowMul;
          en.y = prev.y + dy * f.slowMul;
          e.pushOut(en, en.r);
        }
      } else {
        f.slowMul = 1;
      }
      if (f.blindT > 0) f.blindT -= dt;
      if (live && f.poisonT > 0) {
        f.poisonT -= dt;
        f.poisonAcc += f.poisonDps * dt;
        if (f.poisonAcc >= 4) {
          const dmg = f.poisonAcc;
          f.poisonAcc = 0;
          hurtEnemy(e, en, dmg, '#a6ff6a');
          if (st.t % 0.5 < dt) e.smoke(en.x, en.y - 4, '#8ef06a', 2);
        }
      }
      if (live && f.burnT > 0) {
        f.burnT -= dt;
        f.burnAcc += 12 * dt;
        if (f.burnAcc >= 5) {
          const dmg = f.burnAcc;
          f.burnAcc = 0;
          hurtEnemy(e, en, dmg, '#ff9a4a');
        }
      }
      if (f.slowT <= 0 && f.poisonT <= 0 && f.burnT <= 0 && f.blindT <= 0) st.fx.delete(en);
    }
    st.prev.set(en, { x: en.x, y: en.y });
  }
}

/** Magma fissure eruption: heavy damage + knockback to everyone standing on it. */
function eruptRect(e: Engine, st: BiomeState, rect: RectHazard, live: boolean): void {
  const col = '#ff7a3c';
  e.shake(st.overdrive ? 9 : 6);
  e.buzz(60);
  sfx.play('explosion');
  for (let i = 0; i < 10; i++) {
    const t = i / 9 - 0.5;
    const x = rect.x + Math.cos(rect.a) * rect.len * t;
    const y = rect.y + Math.sin(rect.a) * rect.len * t;
    e.spark(x, y, col, 5, 150, 0.7, 2, true, 40);
    e.smoke(x, y, '#5c3a34', 4);
  }
  e.ring(rect.x, rect.y, col, rect.len * 0.55, 0.5);
  if (!live) return;

  const dmgP = st.overdrive ? 20 : 15;
  if (inRect(rect, e.p.x, e.p.y, e.p.r)) {
    if (e.hurtPlayer(dmgP, rect.x, rect.y)) {
      const a = Math.atan2(e.p.y - rect.y, e.p.x - rect.x);
      e.p.vx += Math.cos(a) * 220;
      e.p.vy += Math.sin(a) * 220;
    }
  }
  for (const en of e.enemies) {
    if (en.dead) continue;
    if (inRect(rect, en.x, en.y, en.r)) {
      const a = Math.atan2(en.y - rect.y, en.x - rect.x);
      hurtEnemy(e, en, st.overdrive ? 46 : 34, col, Math.cos(a) * 90, Math.sin(a) * 90);
    }
  }
  for (const r of e.rivals) {
    if (r.dead || !r.hasSpawned) continue;
    if (inRect(rect, r.x, r.y, 8)) hurtRival(e, r, st.overdrive ? 34 : 26);
  }
}

/** Conduit shock tile: crisp warning stripes then a zap. */
function zapRect(e: Engine, st: BiomeState, tile: RectHazard, live: boolean): void {
  const col = '#5fe3ff';
  e.shake(3);
  sfx.play('empty'); // short electric tick; keeps to the verified sfx vocabulary
  for (let i = 0; i < 7; i++) {
    e.spark(tile.x + (Math.random() - 0.5) * tile.len, tile.y + (Math.random() - 0.5) * tile.w, col, 3, 130, 0.4, 2, true);
  }
  e.ring(tile.x, tile.y, col, tile.len * 0.7, 0.3);
  if (!live) return;

  if (inRect(tile, e.p.x, e.p.y, e.p.r)) e.hurtPlayer(st.overdrive ? 18 : 13, tile.x, tile.y);
  for (const en of e.enemies) {
    if (en.dead) continue;
    if (inRect(tile, en.x, en.y, en.r)) {
      hurtEnemy(e, en, st.overdrive ? 40 : 28, col);
      slowEnemy(st, en, 0.5, 0.5);
    }
  }
  for (const r of e.rivals) {
    if (r.dead || !r.hasSpawned) continue;
    if (inRect(tile, r.x, r.y, 8)) hurtRival(e, r, st.overdrive ? 28 : 20);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 11. INTERACTIVE PROPS
// ═════════════════════════════════════════════════════════════════════════════

function updateInteractive(e: Engine, st: BiomeState, dt: number, live: boolean): void {
  for (const pr of st.props) {
    pr.flash = Math.max(0, pr.flash - dt);
    pr.hitCd = Math.max(0, pr.hitCd - dt);
    if (pr.dead) continue;
    let hits = 0;
    // Player bullets — structural read keeps this safe for any Bullet shape.
    for (const b of e.bullets) {
      const pt = pointOf(b);
      if (!pt) continue;
      if (dist(pt.x, pt.y, pr.x, pr.y) <= pr.r + pt.r + 4) {
        hits++;
        e.spark(pt.x, pt.y, '#ffe58a', 3, 90, 0.25, 1, true);
      }
    }
    // Melee / beam / orbit weapons may not spawn readable bullets: honour the
    // aim ray so every weapon can pop these props.
    if (hits === 0 && pr.hitCd <= 0 && e.firing) {
      const d = dist(e.p.x, e.p.y, pr.x, pr.y);
      if (d < Math.min(360, e.ws.range + 48) && d > 1) {
        const a = Math.atan2(pr.y - e.p.y, pr.x - e.p.x);
        const diff = Math.abs(Math.atan2(Math.sin(a - e.aimCur), Math.cos(a - e.aimCur)));
        if (diff < 0.2) { hits = 1; pr.hitCd = 0.12; }
      }
    }
    if (hits > 0) {
      pr.hp -= hits;
      pr.flash = 0.12;
    }
    if (pr.hp <= 0 && !pr.dead) {
      pr.dead = true;
      breakInteractible(e, st, pr, live);
    }
  }
}

function breakInteractible(e: Engine, st: BiomeState, pr: InterProp, live: boolean): void {
  switch (pr.kind) {
    case 'spore': {
      // Thorn bush → bramble burst that slows everything caught inside.
      e.ring(pr.x, pr.y, '#7affc0', 70, 0.45);
      e.spark(pr.x, pr.y, '#4dff9a', 20, 180, 0.6, 2, true);
      st.slowFields.push({ x: pr.x, y: pr.y, r: 74, t: 4, max: 4 });
      if (!live) return;
      for (const en of e.enemies) {
        if (en.dead) continue;
        if (dist(pr.x, pr.y, en.x, en.y) < 76 + en.r) slowEnemy(st, en, 2.4, 0.32);
      }
      break;
    }
    case 'urn': {
      e.spark(pr.x, pr.y, '#ffd24a', 12, 150, 0.5, 2, true);
      e.ring(pr.x, pr.y, '#ffd24a', 44, 0.35);
      e.addCoins(4 + Math.round(e.rnd() * 3));
      e.addFloater(pr.x, pr.y - 12, '+COINS', '#ffd24a', false);
      if (!live) return;
      // Sand blast: blinds and slows nearby monsters for a moment.
      for (const en of e.enemies) {
        if (en.dead) continue;
        if (dist(pr.x, pr.y, en.x, en.y) < 150) {
          blindEnemy(st, en, 1.8);
          e.smoke(en.x, en.y - 6, '#e8cf9a', 3);
        }
      }
      e.smoke(pr.x, pr.y, '#e8cf9a', 6);
      break;
    }
    case 'obsidian': {
      e.shake(4);
      e.buzz(30);
      e.spark(pr.x, pr.y, '#ff8550', 24, 230, 0.7, 2, true, 30);
      e.ring(pr.x, pr.y, '#ffb56a', 82, 0.4);
      sfx.play('explosion');
      if (!live) return;
      for (const en of e.enemies) {
        if (en.dead) continue;
        if (dist(pr.x, pr.y, en.x, en.y) < 118 + en.r) hurtEnemy(e, en, 26, '#ff9a4a');
      }
      for (const r of e.rivals) {
        if (r.dead || !r.hasSpawned) continue;
        if (dist(pr.x, pr.y, r.x, r.y) < 118) hurtRival(e, r, 14);
      }
      break;
    }
    case 'spire': {
      e.ring(pr.x, pr.y, '#a1feff', 120, 0.55);
      e.spark(pr.x, pr.y, '#bff2ff', 22, 170, 0.6, 2, true);
      sfx.play('shield');
      if (!live) return;
      for (const en of e.enemies) {
        if (en.dead || en.def.behavior === 'boss') continue;
        if (dist(pr.x, pr.y, en.x, en.y) < 128 + en.r) {
          slowEnemy(st, en, 3.2, 0.3);
          hurtEnemy(e, en, 9, '#a1feff');
        }
      }
      for (const r of e.rivals) {
        if (r.dead || !r.hasSpawned) continue;
        if (dist(pr.x, pr.y, r.x, r.y) < 128) hurtRival(e, r, 8);
      }
      break;
    }
    case 'capacitor': {
      e.ring(pr.x, pr.y, '#5fe3ff', 96, 0.4);
      e.spark(pr.x, pr.y, '#5fe3ff', 18, 190, 0.5, 2, true);
      sfx.play('empty'); // short electric tick; keeps to the verified sfx vocabulary
      if (!live) return;
      // Chain zap: nearest monsters, then neighbours of those.
      const near = e.enemies.filter((en) => !en.dead && dist(pr.x, pr.y, en.x, en.y) < 190);
      near.sort((a, b) => dist(pr.x, pr.y, a.x, a.y) - dist(pr.x, pr.y, b.x, b.y));
      const hit = near.slice(0, 4);
      for (const en of hit) {
        e.spark(en.x, en.y, '#5fe3ff', 6, 120, 0.3, 2, true);
        hurtEnemy(e, en, 22, '#5fe3ff');
        slowEnemy(st, en, 0.6, 0.5);
      }
      for (const r of e.rivals) {
        if (r.dead || !r.hasSpawned) continue;
        if (dist(pr.x, pr.y, r.x, r.y) < 96) hurtRival(e, r, 12);
      }
      break;
    }
    case 'gaspod': {
      e.smoke(pr.x, pr.y, '#a6e85d', 6);
      e.ring(pr.x, pr.y, '#a6e85d', 78, 0.45);
      if (!live) return;
      st.clouds.push({ x: pr.x, y: pr.y, r: 96, t: 5.5, max: 5.5, dps: st.overdrive ? 18 : 13 });
      break;
    }
    case 'starcrystal': {
      e.ring(pr.x, pr.y, '#ffe58a', 70, 0.4);
      e.spark(pr.x, pr.y, '#fff3b0', 18, 180, 0.5, 2, true);
      if (!live) return;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.random();
        st.sparks.push({
          x: pr.x, y: pr.y, vx: Math.cos(a) * 210, vy: Math.sin(a) * 210, life: 2.6, dmg: 16,
        });
      }
      break;
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 12. RENDER (hazard decals, telegraphs, landmarks, rule pill, overdrive)
// ═════════════════════════════════════════════════════════════════════════════

const ARCH_COLORS: Record<BiomeArchetype, { hazard: string; hazard2: string; glow: string; deep: string }> = {
  ancient_forest: { hazard: '#4dff9a', hazard2: '#1f8a62', glow: '#a8ffd0', deep: '#0d3a28' },
  sun_desert: { hazard: '#f5bd70', hazard2: '#a9691f', glow: '#fff0b3', deep: '#4a2c15' },
  magma_forge: { hazard: '#ff7a3c', hazard2: '#8a2a1a', glow: '#ffd17b', deep: '#2a0f12' },
  frost_tundra: { hazard: '#a1feff', hazard2: '#2b6f92', glow: '#e3ffff', deep: '#122a44' },
  cyber_ruins: { hazard: '#5fe3ff', hazard2: '#1a5a78', glow: '#c4fbff', deep: '#0c2230' },
  toxic_swamp: { hazard: '#a6e85d', hazard2: '#2f7a3a', glow: '#edff94', deep: '#132a1c' },
  astral_void: { hazard: '#b98bff', hazard2: '#4a2f8a', glow: '#ffe58a', deep: '#1a1230' },
};

function markGlow(arch: BiomeArchetype): string {
  return ARCH_COLORS[arch].glow;
}

function colorOf(c: ColorLike): string {
  return css(c);
}

export function renderBiomeOverlay(e: Engine): void {
  const st = STATES.get(e);
  if (!st) return;
  const ctx = e.ctx;
  const col = ARCH_COLORS[st.arch];
  const accent = colorOf(e.world.ground.accent);
  const t = st.t;
  const od = st.overdrive;

  ctx.save();
  ctx.translate(-Math.round(e.cam.x), -Math.round(e.cam.y));
  ctx.globalCompositeOperation = 'source-over';

  // ── ground hazards ───────────────────────────────────────────────────────
  for (const c of st.circles) drawCircleHazard(ctx, c, t, od);

  // ── lanes / pads / pilgrimage paths ──────────────────────────────────────
  if (st.lanes.length) {
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#8a6b3a';
    for (const l of st.lanes) ctx.fillRect(l.x - l.w / 2, l.y - l.h / 2, l.w, l.h);
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = '#c9a45e';
    ctx.lineWidth = 2;
    for (const l of st.lanes) ctx.strokeRect(l.x - l.w / 2, l.y - l.h / 2, l.w, l.h);
    ctx.globalAlpha = 1;
  }
  if (st.pads.length) {
    for (const p of st.pads) {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (st.paths.length) {
    ctx.globalAlpha = 0.13;
    ctx.strokeStyle = col.glow;
    ctx.lineWidth = 46;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < st.paths.length; i++) {
      const p = st.paths[i];
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // ── periodic hazards (fissures / conduits) ───────────────────────────────
  for (let i = 0; i < st.rects.length; i++) {
    drawRectHazard(ctx, st.rects[i], st.cycles[i], t, od);
  }

  // ── landmarks ────────────────────────────────────────────────────────────
  for (const m of st.marks) drawLandmark(ctx, m, col, accent, t, od);

  // ── braziers ─────────────────────────────────────────────────────────────
  for (const b of st.braziers) {
    const pulse = 0.55 + Math.sin(t * 6 + b.x * 0.01) * 0.2;
    ctx.globalAlpha = 0.16 * pulse;
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#2a2028';
    ctx.beginPath(); ctx.arc(b.x, b.y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb35c';
    ctx.beginPath(); ctx.arc(b.x, b.y - 4 + Math.sin(t * 9) * 1.4, 5.5 * pulse + 2, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ── interactive props ────────────────────────────────────────────────────
  for (const pr of st.props) {
    if (pr.dead) continue;
    drawInteractProp(ctx, pr, col, t);
  }

  // ── lingering fields ─────────────────────────────────────────────────────
  for (const f of st.slowFields) {
    const k = f.t / f.max;
    ctx.globalAlpha = 0.18 * k;
    ctx.fillStyle = '#4dff9a';
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.5 * k;
    ctx.strokeStyle = '#7affc0';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 0.6;
      ctx.beginPath();
      ctx.moveTo(f.x + Math.cos(a) * (f.r * 0.35), f.y + Math.sin(a) * (f.r * 0.35));
      ctx.lineTo(f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  for (const c of st.clouds) {
    const k = c.t / c.max;
    ctx.globalAlpha = 0.2 * k;
    ctx.fillStyle = '#8ef06a';
    ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.34 * k;
    ctx.strokeStyle = '#c8ff8a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const a = t * 0.9 + i * 1.3;
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(a) * c.r * 0.4, c.y + Math.sin(a) * c.r * 0.4, c.r * (0.3 + 0.1 * Math.sin(t * 2 + i)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ── star sparks ──────────────────────────────────────────────────────────
  for (const s of st.sparks) {
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#ffe58a';
    ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ── overdrive ambience ───────────────────────────────────────────────────
  if (od) {
    ctx.globalAlpha = 0.08 + st.overdriveT * 0.02 + Math.sin(t * 5) * 0.03;
    ctx.fillStyle = col.hazard;
    ctx.fillRect(e.cam.x, e.cam.y, LW, LH);
  }

  // ── ARENA RULE pill ──────────────────────────────────────────────────────
  if (st.bannerT > 0) drawRulePill(ctx, e, st, col);

  ctx.restore();
}

function drawCircleHazard(
  ctx: CanvasRenderingContext2D, c: CircleHazard, t: number, od: boolean,
): void {
  const pulse = 0.5 + Math.sin(t * (od ? 4.4 : 2.6) + c.seed * 6.283) * 0.5;
  switch (c.kind) {
    case 'quicksand': {
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = '#8a5a24';
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
      // swirling spiral
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#e8cf9a';
      ctx.lineWidth = 2;
      for (let ring = 0; ring < 3; ring++) {
        const rr = c.r * (0.35 + ring * 0.22);
        ctx.beginPath();
        for (let i = 0; i <= 22; i++) {
          const a = (i / 22) * Math.PI * 2 * 1.6 + t * (1.1 + ring * 0.5) + c.seed * 6.283;
          const rad = rr * (0.75 + 0.25 * Math.sin(a * 2 + t * 2));
          const x = c.x + Math.cos(a) * rad, y = c.y + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'ice': {
      ctx.globalAlpha = 0.16 + pulse * 0.05;
      ctx.fillStyle = '#bfeaff';
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = '#e8ffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.stroke();
      // crack lines
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + c.seed * 6.283;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + Math.cos(a) * c.r * 0.9, c.y + Math.sin(a) * c.r * 0.9);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'acid': {
      ctx.globalAlpha = 0.2 + pulse * 0.06;
      ctx.fillStyle = '#3f7a1f';
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#a6e85d';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r - 2, 0, Math.PI * 2); ctx.stroke();
      // bubbles
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + t * 0.5 + c.seed * 5;
        const rad = c.r * (0.25 + 0.55 * ((i * 37 + Math.floor(t * 1.6)) % 10) / 10);
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = '#c8ff8a';
        ctx.beginPath(); ctx.arc(c.x + Math.cos(a) * rad, c.y + Math.sin(a) * rad, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'rift': {
      const spin = t * (od ? 1.4 : 0.8) + c.seed * 6.283;
      ctx.globalAlpha = 0.14 + pulse * 0.06;
      ctx.fillStyle = '#6a3fbf';
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = '#b98bff';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * (0.62 + i * 0.3), spin + i, spin + i + Math.PI * 1.35);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#ffe58a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r * 0.45, -spin, -spin + Math.PI * 1.1);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
  }
}

function drawRectHazard(
  ctx: CanvasRenderingContext2D, r: RectHazard, cyc: Cycle | undefined, t: number, od: boolean,
): void {
  const phase = cyc?.phase ?? 'idle';
  const warnK = phase === 'warn' ? 1 - Math.max(0, (cyc?.t ?? 0)) / (r.kind === 'conduit' ? 1.3 : 1.4) : 0;
  const firing = phase === 'fire';
  const isMagma = r.kind === 'fissure';
  const hot = isMagma ? '#ff7a3c' : '#5fe3ff';

  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.rotate(r.a);
  const L = r.len, W = r.w;

  if (isMagma) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#2a1418';
    ctx.fillRect(-L / 2, -W / 2 - 4, L, W + 8);
    const glowK = firing ? 1 : phase === 'warn' ? 0.35 + warnK * 0.65 : 0.22 + Math.sin(t * 2 + r.seed * 6) * 0.05;
    ctx.globalAlpha = 0.55 * glowK;
    ctx.fillStyle = hot;
    ctx.fillRect(-L / 2, -W / 2, L, W);
    ctx.globalAlpha = 0.85 * glowK;
    ctx.fillStyle = firing ? '#ffe0a0' : '#ffd17b';
    ctx.fillRect(-L / 2, -W / 6, L, W / 3);
    if (firing) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#fff3c0';
      ctx.fillRect(-L / 2, -W / 2 - 2, L, W + 4);
    }
    if (phase === 'warn') {
      // crisp pulsing warning ticks along the vent
      ctx.globalAlpha = 0.5 + warnK * 0.5;
      ctx.fillStyle = '#ffdf7a';
      const ticks = 12;
      for (let i = 0; i < ticks; i++) {
        const x = -L / 2 + (i / (ticks - 1)) * L;
        ctx.fillRect(x - 1.5, -W / 2 - 8, 3, 6);
      }
    }
  } else {
    // industrial floor conduit
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#0c2230';
    ctx.fillRect(-L / 2, -W / 2, L, W);
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#2d6a86';
    ctx.lineWidth = 2;
    ctx.strokeRect(-L / 2, -W / 2, L, W);
    // warning stripes appear during the 1.3s telegraph
    if (phase === 'warn' || firing) {
      ctx.globalAlpha = firing ? 0.85 : 0.35 + warnK * 0.45;
      const stripes = 6;
      for (let i = 0; i < stripes; i++) {
        const x = -L / 2 + (i / stripes) * L;
        ctx.fillStyle = ((i + Math.floor(t * 6)) % 2 === 0) ? '#ffd24a' : '#1a1a22';
        ctx.fillRect(x, -W / 2 + 2, L / stripes, W - 4);
      }
    }
    if (firing) {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#c4fbff';
      ctx.fillRect(-L / 2, -W / 2, L, W);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#eafeff';
      ctx.lineWidth = 3;
      ctx.strokeRect(-L / 2, -W / 2, L, W);
    } else if (phase === 'idle') {
      ctx.globalAlpha = 0.22 + Math.sin(t * (od ? 5 : 2.4) + r.seed * 6) * 0.08;
      ctx.fillStyle = hot;
      ctx.fillRect(-L / 2 + 4, -W / 2 + 4, L - 8, W - 8);
    }
  }
  ctx.restore();
}

function drawLandmark(
  ctx: CanvasRenderingContext2D, m: Landmark,
  col: { hazard: string; hazard2: string; glow: string; deep: string }, accent: string, t: number, od: boolean,
): void {
  const pulse = 0.5 + Math.sin(t * (od ? 4 : 1.8) + m.seed) * 0.5;
  const glowK = od ? 0.75 + pulse * 0.25 : 0.4 + pulse * 0.2;
  ctx.globalAlpha = 0.12 * glowK;
  ctx.fillStyle = col.glow;
  ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 1.05, 0, Math.PI * 2); ctx.fill();

  ctx.globalAlpha = 0.5 + pulse * 0.3;
  ctx.strokeStyle = col.hazard;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.stroke();

  ctx.globalAlpha = 0.32;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 0.66, 0, Math.PI * 2); ctx.stroke();

  switch (m.kind) {
    case 'shrine': {
      // mossy runes on the ring + 4 inner shrine stones
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = col.glow;
      ctx.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + t * 0.15;
        ctx.beginPath();
        ctx.moveTo(m.x + Math.cos(a) * (m.r - 10), m.y + Math.sin(a) * (m.r - 10));
        ctx.lineTo(m.x + Math.cos(a) * (m.r + 6), m.y + Math.sin(a) * (m.r + 6));
        ctx.stroke();
      }
      break;
    }
    case 'obelisk': {
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#e0b66f';
      ctx.beginPath();
      ctx.moveTo(m.x, m.y - m.r * 1.9);
      ctx.lineTo(m.x + m.r * 0.62, m.y - m.r * 0.2);
      ctx.lineTo(m.x + m.r * 0.34, m.y + m.r * 0.5);
      ctx.lineTo(m.x - m.r * 0.34, m.y + m.r * 0.5);
      ctx.lineTo(m.x - m.r * 0.62, m.y - m.r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#4a2c15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m.x - m.r * 0.12, m.y - m.r * 1.6);
      ctx.lineTo(m.x + m.r * 0.08, m.y - m.r * 0.6);
      ctx.lineTo(m.x - m.r * 0.05, m.y + m.r * 0.3);
      ctx.stroke();
      break;
    }
    case 'caldera': {
      ctx.globalAlpha = 0.28 + pulse * 0.12;
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = '#ffd17b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 0.55 + Math.sin(t * 3) * 2, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    case 'lake': {
      ctx.globalAlpha = 0.1 + pulse * 0.04;
      ctx.fillStyle = '#dff6ff';
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 1.02, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = '#eaffff';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r * (0.4 + i * 0.2), t * 0.3 + i, t * 0.3 + i + Math.PI);
        ctx.stroke();
      }
      break;
    }
    case 'reactor': {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = col.deep;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.7 + pulse * 0.3;
      ctx.fillStyle = col.hazard;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r * 0.32 + Math.sin(t * 4) * 2, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + t * 0.6;
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = col.hazard;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.x + Math.cos(a) * m.r * 0.35, m.y + Math.sin(a) * m.r * 0.35);
        ctx.lineTo(m.x + Math.cos(a) * m.r, m.y + Math.sin(a) * m.r);
        ctx.stroke();
      }
      break;
    }
    case 'rift': {
      for (let i = 0; i < 3; i++) {
        const a = t * (0.8 + i * 0.35) + i * 2;
        ctx.globalAlpha = 0.5 - i * 0.1;
        ctx.strokeStyle = i === 1 ? '#ffe58a' : '#c9a3ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r * (0.35 + i * 0.22), a, a + Math.PI * 1.2);
        ctx.stroke();
      }
      break;
    }
  }
  ctx.globalAlpha = 1;
}

function drawInteractProp(
  ctx: CanvasRenderingContext2D, pr: InterProp,
  col: { hazard: string; hazard2: string; glow: string; deep: string }, t: number,
): void {
  const bob = Math.sin(t * 2.4 + pr.seed * 6.283) * 1.6;
  const y = pr.y + bob;
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = col.deep;
  ctx.beginPath(); ctx.ellipse(pr.x, pr.y + pr.r * 0.7, pr.r * 0.9, pr.r * 0.4, 0, 0, Math.PI * 2); ctx.fill();

  const flash = pr.flash > 0;
  switch (pr.kind) {
    case 'spore': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#1f8a62';
      ctx.beginPath(); ctx.arc(pr.x, y, pr.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = flash ? '#ffffff' : '#7affc0';
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + t * 0.4;
        ctx.beginPath(); ctx.arc(pr.x + Math.cos(a) * pr.r * 0.5, y + Math.sin(a) * pr.r * 0.5, pr.r * 0.28, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'urn': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#bd763d';
      ctx.beginPath();
      ctx.moveTo(pr.x - pr.r * 0.7, y + pr.r * 0.6);
      ctx.quadraticCurveTo(pr.x - pr.r, y - pr.r * 0.4, pr.x - pr.r * 0.35, y - pr.r * 0.8);
      ctx.lineTo(pr.x + pr.r * 0.35, y - pr.r * 0.8);
      ctx.quadraticCurveTo(pr.x + pr.r, y - pr.r * 0.4, pr.x + pr.r * 0.7, y + pr.r * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = '#f7cb78';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pr.x - pr.r * 0.6, y); ctx.lineTo(pr.x + pr.r * 0.6, y); ctx.stroke();
      break;
    }
    case 'obsidian': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#3a2230';
      ctx.beginPath();
      ctx.moveTo(pr.x, y - pr.r * 1.5);
      ctx.lineTo(pr.x + pr.r * 0.7, y + pr.r * 0.5);
      ctx.lineTo(pr.x - pr.r * 0.7, y + pr.r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#ff8550';
      ctx.beginPath();
      ctx.moveTo(pr.x, y - pr.r * 1.1);
      ctx.lineTo(pr.x + pr.r * 0.28, y + pr.r * 0.2);
      ctx.lineTo(pr.x - pr.r * 0.28, y + pr.r * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'spire': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#8fdcff';
      ctx.beginPath();
      ctx.moveTo(pr.x, y - pr.r * 1.8);
      ctx.lineTo(pr.x + pr.r * 0.55, y + pr.r * 0.5);
      ctx.lineTo(pr.x - pr.r * 0.55, y + pr.r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = '#e3ffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(pr.x, y - pr.r * 1.6); ctx.lineTo(pr.x, y + pr.r * 0.2); ctx.stroke();
      break;
    }
    case 'capacitor': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#24455c';
      ctx.fillRect(pr.x - pr.r * 0.7, y - pr.r, pr.r * 1.4, pr.r * 1.8);
      ctx.globalAlpha = 0.6 + Math.abs(Math.sin(t * 4 + pr.seed * 6)) * 0.4;
      ctx.fillStyle = '#5fe3ff';
      ctx.fillRect(pr.x - pr.r * 0.35, y - pr.r * 0.6, pr.r * 0.7, pr.r * 1.1);
      break;
    }
    case 'gaspod': {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#3f7a1f';
      ctx.beginPath(); ctx.ellipse(pr.x, y, pr.r * 0.95, pr.r * 1.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#a6e85d';
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + t * 0.7;
        ctx.beginPath(); ctx.arc(pr.x + Math.cos(a) * pr.r * 0.4, y + Math.sin(a) * pr.r * 0.4, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'starcrystal': {
      const spin = t * 1.2 + pr.seed * 6;
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = flash ? '#ffffff' : '#ffe58a';
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = spin + (i / 4) * Math.PI * 2;
        const rr = i % 2 === 0 ? pr.r * 1.3 : pr.r * 0.5;
        const x = pr.x + Math.cos(a) * rr, yy = y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(pr.x, y, pr.r * 0.9, 0, Math.PI * 2); ctx.fill();
      break;
    }
  }
  ctx.globalAlpha = 1;
}

function drawRulePill(
  ctx: CanvasRenderingContext2D, e: Engine, st: BiomeState,
  col: { hazard: string; hazard2: string; glow: string; deep: string },
): void {
  const rule = BIOME_RULES[st.arch];
  const k = st.bannerT / RULE_BANNER_TIME;
  const cx = e.cam.x + LW / 2;
  const cy = e.cam.y + 44;
  const w = Math.min(LW - 24, 268);
  const h = 34;
  const slide = (1 - Math.min(1, (1 - k) * 6)) * 22;
  const y = cy - slide;

  ctx.save();
  ctx.globalAlpha = Math.min(1, k * 3);
  ctx.fillStyle = 'rgba(6,10,14,0.82)';
  ctx.fillRect(cx - w / 2, y - h / 2, w, h);
  ctx.strokeStyle = col.hazard;
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - w / 2 + 1, y - h / 2 + 1, w - 2, h - 2);
  ctx.fillStyle = col.hazard;
  ctx.globalAlpha = Math.min(1, k * 3) * 0.85;
  ctx.fillRect(cx - w / 2 + 1, y - h / 2 + 1, 4, h - 2);

  ctx.globalAlpha = Math.min(1, k * 3);
  ctx.fillStyle = col.glow;
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ARENA RULE: ' + rule.nameEn.toUpperCase(), cx, y - 6);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(rule.nameAr, cx, y + 9);
  ctx.restore();
}
