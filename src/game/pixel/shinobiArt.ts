// ─────────────────────────────────────────────────────────────────────────────
// Bespoke 36×36 cel-shaded shinobi pixel art — 20 original, copyright-safe
// anime-shinobi characters drawn on a crisp 36×36 grid, facing right (+x).
//
// Each hero gets:
//   · 4 walk/idle frames (0..3): leg stride, torso bob, hair/cloak sway ±1px
//   · 1 attack frame (atk = true): raised arm + glowing energy effect
//   · 1px dark tinted outlines (composer's shared outline() pass)
//
// Silhouettes are built from bold spiky/flowing hair, expressive eyes,
// headbands/masks/cloaks/scrolls/armor — all ORIGINAL emblems (diamond /
// chevron / slash plates, embers, crescents, gold trim; no leaf spirals,
// no red clouds, no trademarked motifs).
// ─────────────────────────────────────────────────────────────────────────────
import type { ColorLike, SpriteRecipe } from '../types';
import { mix, ramp } from './palette';
import type { Painter } from './composer';

export const SHINOBI_SIZE = 36;

type HairStyle =
  | 'spiky' | 'bob' | 'shaggy' | 'buns' | 'ponytail' | 'long' | 'lowtail'
  | 'swept' | 'bowl' | 'mane' | 'twin' | 'layered';

type OutfitKind =
  | 'jacket' | 'tunic' | 'vest' | 'tactical' | 'coat' | 'robe' | 'bodysuit'
  | 'cloak' | 'wrap' | 'shirt' | 'haori' | 'suit' | 'trench' | 'commander' | 'armor';

type HeadKind = 'strip' | 'ribbon' | 'gem' | 'plate' | 'mark' | 'mask' | 'horns' | 'none';

type AccKind = 'none' | 'scroll' | 'urn' | 'blade' | 'hilt' | 'fan' | 'pup' | 'feathers';

type FxKind = 'orb' | 'pulse' | 'arc' | 'sparks' | 'wisps' | 'ring' | 'dagger' | 'steam';

interface ShinobiDef {
  hair: { style: HairStyle; color: number; hi: number; dk: number };
  skin: number;
  eye: number;
  brow?: number;
  cheek?: number;
  eyeLid?: boolean;
  head: { kind: HeadKind; color?: number; mark?: number };
  outfit: {
    kind: OutfitKind;
    primary: number;
    secondary: number;
    accent: number;
    trim?: number;
    arm?: number;
    leg?: number;
  };
  acc?: { kind: AccKind; color?: number };
  fx: FxKind;
  glow: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// The 20 original Shadow Shinobi — each a distinct silhouette + palette.
// ─────────────────────────────────────────────────────────────────────────────
export const SHINOBI_DEFS: Record<string, ShinobiDef> = {
  // 1. Kairo Kazem — amber-gold spiky fan, navy slash band, teal eyes,
  //    tangerine/charcoal windbreaker, short teal scarf, cyan wind orb.
  sh_kairo: {
    hair: { style: 'spiky', color: 0xf5a623, hi: 0xffd27a, dk: 0xb06a10 },
    skin: 0xf2c9a8, eye: 0x1fb6c9, brow: 0x2a2030, cheek: 0xe8554a,
    head: { kind: 'strip', color: 0x22304a, mark: 0xdfe6f2 },
    outfit: { kind: 'jacket', primary: 0xf27d24, secondary: 0x2a2f38, accent: 0x1fb6c9, trim: 0x22304a, arm: 0x2a2f38, leg: 0x22304a },
    acc: { kind: 'none' },
    fx: 'orb', glow: 0x4fe0ff,
  },
  // 2. Hana Aoi — coral-pink flaring bob, ruby ribbon, emerald eyes, mint
  //    diamond gem, crimson sleeveless tunic, ivory crest, jade pulse.
  sh_hana: {
    hair: { style: 'bob', color: 0xe85a7d, hi: 0xffb3c6, dk: 0xa83a58 },
    skin: 0xf5d2bd, eye: 0x2fae5a, brow: 0x3a2030,
    head: { kind: 'gem', color: 0xc01e3a, mark: 0x7dffb0 },
    outfit: { kind: 'tunic', primary: 0xc02238, secondary: 0xf5ecd8, accent: 0x2a2030, trim: 0xf0c060, arm: 0x2a2030, leg: 0x2a2030 },
    acc: { kind: 'none' },
    fx: 'pulse', glow: 0x5dff9a,
  },
  // 3. Toma Riku — wild shaggy chestnut, red face-paint, slate fur-hooded
  //    tracker vest, tiny white pup on the shoulder.
  sh_toma: {
    hair: { style: 'shaggy', color: 0x7a4a28, hi: 0xb07a4a, dk: 0x4e2e14 },
    skin: 0xf2c9a8, eye: 0x2a2030, brow: 0x2a2030, cheek: 0xd03a2e,
    head: { kind: 'none' },
    outfit: { kind: 'vest', primary: 0x3e4550, secondary: 0xd8c8a8, accent: 0x2a2f38, trim: 0xb8a888, arm: 0x2a2f38, leg: 0x2a2f38 },
    acc: { kind: 'pup', color: 0xf5f0e8 },
    fx: 'sparks', glow: 0xffb347,
  },
  // 4. Mei Ling — espresso twin buns, rose gold-trimmed vest, huge
  //    crimson-gold rolled scroll strapped diagonally across her back.
  sh_mei: {
    hair: { style: 'buns', color: 0x3a2418, hi: 0x5c3a26, dk: 0x20120a },
    skin: 0xf2c9a8, eye: 0x4a3a2a, brow: 0x2a1a10,
    head: { kind: 'none' },
    outfit: { kind: 'vest', primary: 0xd05a78, secondary: 0x4a5236, accent: 0xe8b53a, trim: 0xe8b53a, arm: 0x2a2f38, leg: 0x4a5236 },
    acc: { kind: 'scroll', color: 0xc0242e },
    fx: 'sparks', glow: 0xffd24a,
  },
  // 5. Nori Kuro — jet high spiky ponytail, calm half-lidded eyes, olive
  //    tactical vest over charcoal mesh, ink-shadow wisps at the boots.
  sh_nori: {
    hair: { style: 'ponytail', color: 0x1a1a22, hi: 0x4a4a58, dk: 0x0d0d14 },
    skin: 0xf2c9a8, eye: 0x2a3a4a, brow: 0x1a1a22, eyeLid: true,
    head: { kind: 'strip', color: 0x2a2f38, mark: 0x8a9aff },
    outfit: { kind: 'tactical', primary: 0x4c5a3a, secondary: 0x2a2f38, accent: 0x8a9aff, trim: 0x2a2f38, arm: 0x2a2f38, leg: 0x2a2f38 },
    acc: { kind: 'none' },
    fx: 'wisps', glow: 0x8a9aff,
  },
  // 6. Yuki Shira — long flowing deep-indigo straight hair, blunt bangs,
  //    pale silver-white eyes, lavender-gray armored coat, frost wisps.
  sh_yuki: {
    hair: { style: 'long', color: 0x3a3a6a, hi: 0x5a5a8a, dk: 0x22224a },
    skin: 0xf5d2bd, eye: 0xe8f0ff, brow: 0x2a2a4a,
    head: { kind: 'none' },
    outfit: { kind: 'coat', primary: 0x8a8aa8, secondary: 0x2a3050, accent: 0xcfe8ff, trim: 0x5a5a7a, arm: 0x2a3050, leg: 0x2a3050 },
    acc: { kind: 'none' },
    fx: 'wisps', glow: 0xcfe8ff,
  },
  // 7. Daiki Kaze — long chestnut tied low, sleek bronze headband plate,
  //    pale eyes, ivory loose martial robe, bronze sash + forearm wraps.
  sh_daiki: {
    hair: { style: 'lowtail', color: 0x8a5a2e, hi: 0xc08a52, dk: 0x5a3a1a },
    skin: 0xf2c9a8, eye: 0xe8e0c8, brow: 0x4a3a2a,
    head: { kind: 'plate', color: 0xb0803a, mark: 0xe8c060 },
    outfit: { kind: 'robe', primary: 0xf0e8d0, secondary: 0xb0803a, accent: 0x8a5a2e, trim: 0xb0803a, arm: 0xb0803a, leg: 0x8a5a2e },
    acc: { kind: 'none' },
    fx: 'ring', glow: 0xffd24a,
  },
  // 8. Kenji Bura — glossy dark bowl-cut with white sheen, bold brows,
  //    bright jade bodysuit, amber leg wraps + waist belt.
  sh_kenji: {
    hair: { style: 'bowl', color: 0x2a2030, hi: 0xf0f0f0, dk: 0x141018 },
    skin: 0xf2c9a8, eye: 0x2a2030, brow: 0x141018,
    head: { kind: 'strip', color: 0x2a2030, mark: 0xe8a02a },
    outfit: { kind: 'bodysuit', primary: 0x2ea84e, secondary: 0x1a3a24, accent: 0xe8a02a, trim: 0xc0242e, arm: 0x2ea84e, leg: 0x2ea84e },
    acc: { kind: 'none' },
    fx: 'pulse', glow: 0xff7a3a,
  },
  // 9. Akira Doku — spiky crimson hair, cold amber eyes, charcoal
  //    high-collar coat with geometric gold-crimson slash trim, brass
  //    jointed blade curving behind the back.
  sh_akira: {
    hair: { style: 'spiky', color: 0xd0242a, hi: 0xff6a6a, dk: 0x8a1418 },
    skin: 0xf2c9a8, eye: 0xffb02a, brow: 0x2a1010,
    head: { kind: 'strip', color: 0x2a2f38, mark: 0xe8b53a },
    outfit: { kind: 'coat', primary: 0x2a2f38, secondary: 0x1a1d24, accent: 0xe8b53a, trim: 0xd0242a, arm: 0x2a2f38, leg: 0x1a1d24 },
    acc: { kind: 'blade', color: 0xc8a85a },
    fx: 'sparks', glow: 0xff5a3a,
  },
  // 10. Ryo Bakun — long bright-gold swept hair over one eye + high
  //     ponytail, dark scope lens, charcoal cloak with amber diamond
  //     embers, white clay satchel at the waist.
  sh_ryo: {
    hair: { style: 'ponytail', color: 0xf0c02a, hi: 0xffe07a, dk: 0xb08014 },
    skin: 0xf2c9a8, eye: 0x3a7ae8, brow: 0x2a2010,
    head: { kind: 'none' },
    outfit: { kind: 'cloak', primary: 0x2a2f38, secondary: 0x1a1d24, accent: 0xffb02a, trim: 0xffb02a, arm: 0x2a2f38, leg: 0x1a1d24 },
    acc: { kind: 'none' },
    fx: 'sparks', glow: 0xffd24a,
  },
  // 11. Zain Raml — short spiky copper-red hair, dark-rimmed teal eyes,
  //     tiny gold forehead mark, maroon desert wrap + white chest strap,
  //     large curved sandstone urn with swirling gold sand on his back.
  sh_zain: {
    hair: { style: 'spiky', color: 0xc05a2a, hi: 0xe8905a, dk: 0x8a3a14 },
    skin: 0xf0c890, eye: 0x1f8a8a, brow: 0x2a1a10,
    head: { kind: 'mark', color: 0x7a2a3a, mark: 0xe8b53a },
    outfit: { kind: 'wrap', primary: 0x7a2a3a, secondary: 0x4a1a24, accent: 0xf0e8d8, trim: 0xe8b53a, arm: 0x4a1a24, leg: 0x4a1a24 },
    acc: { kind: 'urn', color: 0xc8a878 },
    fx: 'ring', glow: 0xe8c060,
  },
  // 12. Shinji Gin — tall silver-white swept spiky hair, slate lower-face
  //     mask, tilted forehead strip over one eye, olive tactical vest over
  //     dark blue suit, crackling cyan arc on attack.
  sh_shinji: {
    hair: { style: 'swept', color: 0xe8e8f0, hi: 0xffffff, dk: 0xa8a8c0 },
    skin: 0xf5d2bd, eye: 0x4fe0ff, brow: 0x2a3040,
    head: { kind: 'mask', color: 0x3a4250, mark: 0x4fe0ff },
    outfit: { kind: 'tactical', primary: 0x4c5a3a, secondary: 0x2a3450, accent: 0x4fe0ff, trim: 0x2a3450, arm: 0x2a3450, leg: 0x2a3450 },
    acc: { kind: 'none' },
    fx: 'arc', glow: 0x4fe0ff,
  },
  // 13. Kazuki Rai — sharp jet windswept spikes with face-framing bangs,
  //     faint crimson eye glint, slate-and-white open shirt, thick violet
  //     braided cord belt, katana hilt behind the waist.
  sh_kazuki: {
    hair: { style: 'swept', color: 0x1a1a22, hi: 0x4a4a58, dk: 0x0d0d14 },
    skin: 0xf2c9a8, eye: 0xe0243a, brow: 0x1a1a22,
    head: { kind: 'none' },
    outfit: { kind: 'shirt', primary: 0xd8dce8, secondary: 0x2a3040, accent: 0x7a4ad8, trim: 0x2a3040, arm: 0xd8dce8, leg: 0x2a3040 },
    acc: { kind: 'hilt', color: 0x2a2030 },
    fx: 'sparks', glow: 0xa07aff,
  },
  // 14. Daichi Sen — huge wild spiky white lion-mane cascading past the
  //     shoulders, two vermilion cheek stripes, horned steel headband,
  //     crimson haori over dark-olive vest, giant gold-crimson scroll.
  sh_daichi: {
    hair: { style: 'mane', color: 0xf5f0e0, hi: 0xffffff, dk: 0xc8c0a8 },
    skin: 0xf2c9a8, eye: 0x2a2030, brow: 0x2a2030, cheek: 0xe0242a,
    head: { kind: 'horns', color: 0x8a90a0, mark: 0xe8c060 },
    outfit: { kind: 'haori', primary: 0xc0242e, secondary: 0x4a5236, accent: 0xe8c060, trim: 0x4a5236, arm: 0x4a5236, leg: 0x4a5236 },
    acc: { kind: 'scroll', color: 0xc0242e },
    fx: 'ring', glow: 0xff8a3a,
  },
  // 15. Aya Midori — golden-blonde twin low tails, glowing teal forehead
  //     diamond seal, teal-green haori over ivory tunic + dark sash,
  //     emerald healing glow.
  sh_aya: {
    hair: { style: 'twin', color: 0xe8c84a, hi: 0xffe08a, dk: 0xb08a20 },
    skin: 0xf5d2bd, eye: 0x2fae8a, brow: 0x3a2a10,
    head: { kind: 'gem', color: 0x2fae8a, mark: 0x7dffb0 },
    outfit: { kind: 'haori', primary: 0x2fae6a, secondary: 0xf0e8d8, accent: 0x2a2f38, trim: 0x2a2f38, arm: 0x2fae6a, leg: 0x2a2f38 },
    acc: { kind: 'none' },
    fx: 'pulse', glow: 0x5dff9a,
  },
  // 16. Takeshi En — glossy dark bowl-cut with white crescent sheen, huge
  //     fierce brows, bright grin, emerald suit + slate tactical vest,
  //     scarlet sash, fiery shoulder steam on attack.
  sh_takeshi: {
    hair: { style: 'bowl', color: 0x2a2030, hi: 0xf0f0f0, dk: 0x141018 },
    skin: 0xf2c9a8, eye: 0x2a2030, brow: 0x141018,
    head: { kind: 'strip', color: 0x2a2030, mark: 0xc0242e },
    outfit: { kind: 'suit', primary: 0x2ea84e, secondary: 0x4a5260, accent: 0xc0242e, trim: 0x2a2f38, arm: 0x2ea84e, leg: 0x2ea84e },
    acc: { kind: 'none' },
    fx: 'steam', glow: 0xff6a1a,
  },
  // 17. Shun Yami — sleek raven hair with long cheek-framing bangs and a
  //     low tail, glowing crimson-ringed eyes, obsidian trench cloak with
  //     dark-crimson crescent hem, drifting crow feather pixels.
  sh_shun: {
    hair: { style: 'lowtail', color: 0x1a1a22, hi: 0x3a3a48, dk: 0x0d0d14 },
    skin: 0xf2c9a8, eye: 0xe0243a, brow: 0x1a1a22,
    head: { kind: 'none' },
    outfit: { kind: 'trench', primary: 0x1a1a24, secondary: 0x0d0d14, accent: 0x7a1a2a, trim: 0x7a1a2a, arm: 0x1a1a24, leg: 0x0d0d14 },
    acc: { kind: 'feathers', color: 0x2a2a34 },
    fx: 'wisps', glow: 0xe0243a,
  },
  // 18. Arata Hikari — bright wide golden multi-spiked hair, calm sky-blue
  //     eyes, pure-ivory long commander coat with crimson zigzag-flame
  //     bottom trim over a navy suit, golden throwing dagger glint.
  sh_arata: {
    hair: { style: 'spiky', color: 0xf0b82a, hi: 0xffe07a, dk: 0xb07a14 },
    skin: 0xf5d2bd, eye: 0x4aa8e8, brow: 0x2a2010,
    head: { kind: 'none' },
    outfit: { kind: 'commander', primary: 0xf5f0e0, secondary: 0x2a3450, accent: 0xc0242e, trim: 0xc0242e, arm: 0x2a3450, leg: 0x2a3450 },
    acc: { kind: 'none' },
    fx: 'dagger', glow: 0xffd24a,
  },
  // 19. Reizo Mugen — sharp layered bright-orange spiky hair, pale-violet
  //     concentric ringed eyes, iron stud dots, charcoal high-collar coat
  //     with violet chevron trim, faint violet gravity ring on attack.
  sh_reizo: {
    hair: { style: 'layered', color: 0xf07a1a, hi: 0xffb060, dk: 0xb04a08 },
    skin: 0xf2c9a8, eye: 0xb08aff, brow: 0x2a1a10,
    head: { kind: 'strip', color: 0x2a2f38, mark: 0xb08aff },
    outfit: { kind: 'coat', primary: 0x2a2f38, secondary: 0x1a1d24, accent: 0x8a5ad8, trim: 0x8a5ad8, arm: 0x2a2f38, leg: 0x1a1d24 },
    acc: { kind: 'none' },
    fx: 'ring', glow: 0xb08aff,
  },
  // 20. Raigo Tetsu — massive wild long jet-black spiky hair fanning wide
  //     behind the head, glowing crimson eye, crimson-lacquered samurai
  //     plate armor over a navy suit, dark iron war fan on the back.
  sh_raigo: {
    hair: { style: 'mane', color: 0x1a1a22, hi: 0x4a4a58, dk: 0x0d0d14 },
    skin: 0xf2c9a8, eye: 0xff2438, brow: 0x1a1a22,
    head: { kind: 'none' },
    outfit: { kind: 'armor', primary: 0xc0242e, secondary: 0x2a3450, accent: 0xe8c060, trim: 0xe8c060, arm: 0x2a3450, leg: 0x2a3450 },
    acc: { kind: 'fan', color: 0x3a3a44 },
    fx: 'sparks', glow: 0xb08aff,
  },
};

export function hasShinobiArt(id?: string): boolean {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SHINOBI_DEFS, id);
}

// ── tiny geometry helper ────────────────────────────────────────────────────
/** Filled triangle via scanline fill (works at any Painter scale u). */
function tri(P: Painter, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: ColorLike, a = 255) {
  const minY = Math.floor(Math.min(y0, y1, y2));
  const maxY = Math.ceil(Math.max(y0, y1, y2));
  const edges = [[x0, y0, x1, y1], [x1, y1, x2, y2], [x2, y2, x0, y0]];
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (const [ex0, ey0, ex1, ey1] of edges) {
      if ((y >= ey0 && y < ey1) || (y >= ey1 && y < ey0)) {
        const t = (y - ey0) / (ey1 - ey0);
        xs.push(ex0 + t * (ex1 - ex0));
      }
    }
    if (xs.length >= 2) {
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.floor(xs[i]), xb = Math.ceil(xs[i + 1]);
        if (xb > xa) P.rect(xa, y, xb - xa, 1, c, a);
      }
    }
  }
}

/** Small diamond gem (for crests / forehead seals). */
function diamond(P: Painter, cx: number, cy: number, r: number, c: ColorLike, hi: ColorLike) {
  tri(P, cx, cy - r, cx + r, cy, cx, cy + r, c);
  tri(P, cx, cy + r, cx - r, cy, cx, cy - r, c);
  P.dot(cx - Math.round(r * 0.35), cy - Math.round(r * 0.35), hi);
}

// ── frame animation values ──────────────────────────────────────────────────
const WALK_BOB = [0, -1, 0, -1];
const IDLE_BOB = [0, -0.5, 0, -0.5];
const WALK_SWAY = [0, 1, 0, -1];
const IDLE_SWAY = [0, 0.5, 0, -0.5];

// ── back layer: hair behind the body + back-mounted accessories ────────────
function drawHairBack(P: Painter, d: ShinobiDef, bob: number, sway: number) {
  const H = ramp(d.hair.color), HD = ramp(d.hair.dk);
  const s = sway * 0.4;
  switch (d.hair.style) {
    case 'long':
      // Flowing straight panels past the shoulders.
      P.rect(11.6 + s, 8 + bob, 2.8, 14, HD.base);
      P.rect(21.6 - s, 8 + bob, 2.8, 14, HD.base);
      P.rect(11.9 + s, 8 + bob, 1.4, 13, H.base);
      P.rect(21.9 - s, 8 + bob, 1.4, 13, H.base);
      break;
    case 'lowtail':
      // Long panels + a low tail behind the back.
      P.rect(11.8 + s, 8 + bob, 2.6, 13, HD.base);
      P.rect(21.8 - s, 8 + bob, 2.6, 13, HD.base);
      P.ell(13.6, 15 + bob, 2.6, 7.5, HD);
      P.ell(13.6, 14 + bob, 1.6, 6, H);
      break;
    case 'ponytail':
      // High ponytail sweeping back and up.
      tri(P, 14.5, 7 + bob, 7.5, 0.5 + bob, 10.5, 10 + bob, HD.base);
      tri(P, 14.5, 7 + bob, 9.5, 1.5 + bob, 11.5, 10.5 + bob, H.base);
      P.rect(13.8, 6.5 + bob, 1.8, 1.8, HD.base);
      break;
    case 'mane':
      // Huge cascading mane behind head and shoulders.
      tri(P, 13.5, 8 + bob, 6.5, 2 + bob, 10, 13 + bob, HD.base);
      tri(P, 22.5, 8 + bob, 29.5, 2 + bob, 26, 13 + bob, HD.base);
      tri(P, 12.5, 10 + bob, 6, 7 + bob, 9.5, 17 + bob, HD.base);
      tri(P, 23.5, 10 + bob, 30, 7 + bob, 26.5, 17 + bob, HD.base);
      tri(P, 13, 8 + bob, 7.5, 3 + bob, 10.5, 12.5 + bob, H.base);
      tri(P, 23, 8 + bob, 28.5, 3 + bob, 25.5, 12.5 + bob, H.base);
      break;
    case 'twin':
      // Two low side tails.
      P.ell(12.4 + s, 15 + bob, 2.2, 5, HD);
      P.ell(23.6 - s, 15 + bob, 2.2, 5, HD);
      P.ell(12.4 + s, 14 + bob, 1.4, 4, H);
      P.ell(23.6 - s, 14 + bob, 1.4, 4, H);
      break;
    case 'buns':
      // Two big round side buns.
      P.ell(11.8, 9 + bob, 2.8, 2.8, HD);
      P.ell(24.2, 9 + bob, 2.8, 2.8, HD);
      P.ell(11.8, 8.4 + bob, 2, 2, H);
      P.ell(24.2, 8.4 + bob, 2, 2, H);
      break;
    case 'bob':
      // Flared bob side panels.
      P.rect(11.6 + s, 8 + bob, 2.6, 8, HD.base);
      P.rect(21.8 - s, 8 + bob, 2.6, 8, HD.base);
      P.rect(11.9 + s, 8 + bob, 1.2, 7, H.base);
      P.rect(22.1 - s, 8 + bob, 1.2, 7, H.base);
      break;
    case 'swept':
      // Back-swept sweep behind the head.
      tri(P, 14.5, 7.5 + bob, 8, 2 + bob, 11, 11 + bob, HD.base);
      tri(P, 14.5, 7.5 + bob, 9.5, 3.5 + bob, 12, 11.5 + bob, H.base);
      break;
    default:
      break; // spiky / shaggy / bowl / layered: silhouette lives on top
  }
}

function drawAccBack(P: Painter, d: ShinobiDef, bob: number, sway: number) {
  const acc = d.acc;
  if (!acc || acc.kind === 'none') return;
  const c = acc.color ?? 0x8a6a3a;
  const cr = ramp(c), ch = ramp(mix(c, 0xffffff, 0.35));
  switch (acc.kind) {
    case 'scroll': {
      // Big rolled scroll strapped diagonally across the back.
      const s = sway * 0.5;
      P.line(9.5 + s, 9 + bob, 27 - s, 27 + bob, cr.base, 4.5);
      P.line(9.5 + s, 9 + bob, 27 - s, 27 + bob, ch.base, 1.2);
      P.ell(9.5 + s, 9 + bob, 2.6, 2.6, cr);
      P.ell(27 - s, 27 + bob, 2.6, 2.6, cr);
      P.dot(9.5 + s, 9 + bob, ch.hi);
      P.dot(27 - s, 27 + bob, ch.hi);
      break;
    }
    case 'urn': {
      // Large curved sandstone urn behind the back.
      const s = sway * 0.4;
      P.ell(11 + s, 20 + bob, 3.6, 4.8, cr);
      P.ell(11 + s, 19 + bob, 2.6, 3.8, ch);
      P.rect(8.6 + s, 16.5 + bob, 4.8, 1.4, ramp(mix(c, 0x1a1030, 0.3)).base);
      P.dot(7.6 + s, 19 + bob, ramp(0xe8c060).hi);
      P.dot(8.2 + s, 22 + bob, ramp(0xe8c060).base);
      break;
    }
    case 'blade': {
      // Brass jointed blade curving behind the back.
      const s = sway * 0.4;
      P.line(12 + s, 7 + bob, 26 - s, 25 + bob, cr.base, 2.2);
      P.line(12 + s, 7 + bob, 26 - s, 25 + bob, ch.base, 0.9);
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        P.dot(12 + s + (26 - s - 12 - s) * t, 7 + bob + 18 * t, ch.hi);
      }
      break;
    }
    case 'hilt': {
      // Katana hilt behind the waist.
      const s = sway * 0.3;
      P.rect(22.5 + s, 21.5 + bob, 1.6, 5.5, ramp(0x1a1420).base);
      P.rect(22 + s, 21 + bob, 2.6, 1.2, ramp(0x8a90a0).base);
      P.dot(22.3 + s, 27.5 + bob, ramp(0x8a90a0).hi);
      break;
    }
    case 'fan': {
      // Dark iron war fan folded behind the back.
      const s = sway * 0.3;
      P.line(13 + s, 22 + bob, 9.5 + s, 13 + bob, cr.base, 1.8);
      P.line(13 + s, 22 + bob, 12 + s, 12 + bob, cr.base, 1.8);
      P.line(13 + s, 22 + bob, 15.5 + s, 13.5 + bob, cr.base, 1.8);
      P.line(9.5 + s, 13 + bob, 15.5 + s, 13.5 + bob, ramp(mix(c, 0xffffff, 0.25)).base, 1.2);
      break;
    }
    default:
      break;
  }
}

// ── legs ────────────────────────────────────────────────────────────────────
function drawLegs(P: Painter, d: ShinobiDef, strideL: number, strideR: number) {
  const legC = d.outfit.leg ?? d.outfit.secondary;
  const LR = ramp(legC), LD = ramp(mix(legC, 0x141020, 0.45));
  const boot = ramp(mix(legC, 0x100c1c, 0.6));
  // Left leg + boot
  P.rect(13.2 + strideL, 26.5, 3.4, 6.2, LR.base);
  P.rect(12.8 + strideL, 32.2, 4.2, 1.8, LD.base);
  P.rect(12.8 + strideL, 32.2, 4.2, 0.7, boot.hi);
  // Right leg + boot
  P.rect(19.4 + strideR, 26.5, 3.4, 6.2, LR.base);
  P.rect(19 + strideR, 32.2, 4.2, 1.8, LD.base);
  P.rect(19 + strideR, 32.2, 4.2, 0.7, boot.hi);
  // Amber leg wraps (Kenji-style accent) on both shins
  if (d.outfit.kind === 'bodysuit') {
    P.rect(13.4 + strideL, 29.5, 3, 1.2, ramp(d.outfit.accent).base);
    P.rect(19.6 + strideR, 29.5, 3, 1.2, ramp(d.outfit.accent).base);
  }
  // Ink-shadow wisps at the boots (Nori)
  if (d.fx === 'wisps' && d.hair.color === 0x1a1a22 && d.outfit.kind === 'tactical') {
    P.dot(12 + strideL, 33.4, ramp(0x1a1a2a).base);
    P.dot(18.6 + strideR, 33.4, ramp(0x1a1a2a).base);
    P.dot(11.4 + strideL, 32.8, ramp(0x24243a).base);
  }
}

// ── torso / outfit ──────────────────────────────────────────────────────────
function drawTorso(P: Painter, d: ShinobiDef, bob: number, sway: number, atk: boolean) {
  const o = d.outfit;
  const PR = ramp(o.primary), SC = ramp(o.secondary), AC = ramp(o.accent);
  const TR = ramp(o.trim ?? mix(o.accent, 0x1a1030, 0.4));
  const y = 17.5 + bob;
  const s = sway * 0.3;
  switch (o.kind) {
    case 'jacket': {
      // Kairo: tangerine & charcoal windbreaker, teal high collar + scarf.
      P.rect(11.5, y, 13, 10, PR.base);
      P.rect(12.6, y + 1, 11, 4.2, SC.base);
      P.rect(11.5, y, 13, 1.4, ramp(mix(o.primary, 0xffffff, 0.25)).base);
      P.rect(13.6, y - 1.1, 8.8, 2.4, AC.base); // high collar
      P.rect(15, y - 1.6 + s, 6.4, 1.6, AC.base); // short scarf w/ sway
      P.rect(15, y - 1.6 + s, 6.4, 0.6, ramp(mix(o.accent, 0xffffff, 0.4)).base);
      P.rect(11.5, y + 8.6, 13, 1.2, TR.base);
      break;
    }
    case 'tunic': {
      // Hana: crimson sleeveless martial tunic, ivory diamond crest.
      P.rect(12, y, 12, 9.6, PR.base);
      P.rect(12, y, 12, 1.3, ramp(mix(o.primary, 0xffffff, 0.22)).base);
      diamond(P, 18, y + 4.2, 2.4, o.secondary, ramp(mix(o.secondary, 0xffffff, 0.5)).hi);
      P.rect(12, y + 8.4, 12, 1.2, TR.base);
      break;
    }
    case 'vest': {
      // Toma (fur trim) & Mei (rose gold trim) tracker/weapon vests.
      P.rect(11.8, y, 12.4, 10, PR.base);
      if (d.hair.style === 'shaggy') {
        // fur-trimmed hood collar line
        P.rect(11.8, y - 0.4, 12.4, 1.8, SC.base);
        for (let i = 0; i < 6; i++) P.dot(12.8 + i * 2.4, y + 0.4, ramp(mix(o.secondary, 0xffffff, 0.5)).hi);
      }
      P.rect(11.8, y, 12.4, 1.2, TR.base);
      P.rect(11.8, y + 8.8, 12.4, 1.2, TR.base);
      if (d.hair.style === 'buns') {
        // Mei: gold trim crossing the chest
        P.line(13, y + 2.5, 23, y + 5.5, TR.base, 1.4);
        P.line(23, y + 2.5, 13, y + 5.5, ramp(mix(o.trim ?? o.accent, 0x1a1030, 0.3)).base, 1);
      }
      break;
    }
    case 'tactical': {
      // Nori & Shinji: vest over mesh/suit base.
      P.rect(11.8, y, 12.4, 10, SC.base);
      P.rect(12.6, y + 0.8, 4.8, 8.4, PR.base);
      P.rect(18.6, y + 0.8, 4.8, 8.4, PR.base);
      P.line(12.6, y + 4.6, 23.4, y + 4.6, TR.base, 1.2);
      P.rect(12.6, y + 0.8, 4.8, 1.2, ramp(mix(o.primary, 0xffffff, 0.3)).base);
      P.rect(18.6, y + 0.8, 4.8, 1.2, ramp(mix(o.primary, 0xffffff, 0.3)).base);
      break;
    }
    case 'coat': {
      // Yuki (lavender armored coat) & Akira/Reizo (charcoal high-collar).
      const high = o.trim !== undefined && d.hair.color !== 0x8a8aa8;
      P.rect(11.2, y, 13.6, 10, PR.base);
      if (high) {
        P.rect(13, y - 1.6, 10, 2.6, PR.base);
        P.rect(13, y - 1.6, 10, 0.8, ramp(mix(o.primary, 0xffffff, 0.3)).base);
      } else {
        P.rect(12, y - 0.8, 12, 1.8, SC.base);
        P.rect(12, y - 0.8, 12, 0.7, ramp(mix(o.secondary, 0xffffff, 0.35)).base);
      }
      P.rect(11.2, y, 13.6, 1.3, ramp(mix(o.primary, 0xffffff, 0.22)).base);
      // geometric slash / chevron trim
      if (d.hair.color === 0xd0242a) {
        P.line(13.5, y + 2.4, 17, y + 1.2, TR.base, 1.4);
        P.line(17, y + 1.2, 20.5, y + 2.4, ramp(o.trim ?? o.accent).base, 1.4);
        P.line(20.5, y + 2.4, 24.5, y + 1.2, TR.base, 1.4);
      } else if (d.hair.color === 0xf07a1a) {
        for (let i = 0; i < 3; i++) {
          const cy = y + 2.2 + i * 2.2;
          P.line(13.5, cy, 16, cy + 1.4, TR.base, 1.3);
          P.line(16, cy + 1.4, 18.5, cy, TR.base, 1.3);
          P.line(18.5, cy, 21, cy + 1.4, TR.base, 1.3);
          P.line(21, cy + 1.4, 23.5, cy, TR.base, 1.3);
        }
      } else {
        P.rect(11.2, y + 8.6, 13.6, 1.2, TR.base);
      }
      break;
    }
    case 'robe': {
      // Daiki: ivory loose martial robe, bronze sash.
      P.rect(11.5, y, 13, 9.6, PR.base);
      P.rect(11.5, y, 13, 1.3, ramp(mix(o.primary, 0xffffff, 0.25)).base);
      P.rect(11.2, y + 5.4, 13.6, 1.8, SC.base); // sash
      P.rect(11.2, y + 5.4, 13.6, 0.7, ramp(mix(o.secondary, 0xffffff, 0.35)).base);
      P.rect(11.5, y + 8.8, 13, 1.2, TR.base);
      break;
    }
    case 'bodysuit': {
      // Kenji: bright jade full bodysuit, amber belt.
      P.rect(12, y, 12, 10, PR.base);
      P.rect(11.5, y + 7.2, 13, 1.6, AC.base);
      P.rect(11.5, y + 7.2, 13, 0.6, ramp(mix(o.accent, 0xffffff, 0.4)).base);
      P.line(13, y + 2, 23, y + 2, ramp(mix(o.primary, 0x141020, 0.35)).base, 1);
      break;
    }
    case 'cloak': {
      // Ryo: charcoal cloak with amber diamond embers + clay satchel.
      P.rect(11.5, y, 13, 9.6, PR.base);
      P.rect(11.5, y, 13, 1.3, ramp(mix(o.primary, 0xffffff, 0.18)).base);
      for (let i = 0; i < 4; i++) {
        diamond(P, 14 + i * 3.2, y + 3 + (i % 2) * 2.4, 1.1, o.accent, ramp(mix(o.accent, 0xffffff, 0.6)).hi);
      }
      P.rect(11.5, y + 8.6, 13, 1.2, TR.base);
      // white clay satchel at the waist
      P.rect(22.4, y + 6.4, 3, 3.2, ramp(0xf0e8d8).base);
      P.rect(22.4, y + 6.4, 3, 1, ramp(mix(0xf0e8d8, 0x1a1030, 0.25)).base);
      break;
    }
    case 'wrap': {
      // Zain: maroon desert wrap outfit, white chest strap.
      P.rect(11.8, y, 12.4, 10, PR.base);
      P.line(13, y + 1.5, 23, y + 6.5, AC.base, 1.8);
      P.line(23, y + 1.5, 13, y + 6.5, ramp(mix(o.accent, 0x1a1030, 0.3)).base, 1.2);
      P.rect(11.8, y + 8.8, 12.4, 1.2, TR.base);
      break;
    }
    case 'shirt': {
      // Kazuki: slate-and-white open shirt, violet braided cord belt.
      P.rect(12, y, 12, 10, PR.base);
      P.line(15, y, 18, y + 3.4, ramp(d.skin).base, 2);
      P.line(21, y, 18, y + 3.4, ramp(d.skin).base, 2);
      P.rect(11.5, y + 6.8, 13, 1.6, AC.base);
      for (let i = 0; i < 4; i++) P.dot(13.5 + i * 3.4, y + 7.6, ramp(mix(o.accent, 0xffffff, 0.4)).hi);
      break;
    }
    case 'haori': {
      // Daichi (crimson) & Aya (teal-green) sleeveless haori coats.
      P.rect(12, y, 12, 10, SC.base); // vest/tunic under
      P.rect(10.8, y, 14.4, 8.6, PR.base); // haori overlay
      P.line(18, y, 18, y + 8.4, ramp(mix(o.primary, 0x1a1030, 0.35)).base, 1.2);
      P.rect(10.8, y, 14.4, 1.2, ramp(mix(o.primary, 0xffffff, 0.25)).base);
      if (d.hair.style === 'twin') {
        P.rect(10.8, y + 6.4, 14.4, 1.4, ramp(o.accent).base); // dark sash
      } else {
        P.rect(10.8, y + 7.6, 14.4, 1.2, TR.base);
      }
      break;
    }
    case 'suit': {
      // Takeshi: emerald suit + slate tactical vest, scarlet sash.
      P.rect(12, y, 12, 10, PR.base);
      P.rect(12.6, y + 0.8, 10.8, 7.6, SC.base);
      P.rect(12.6, y + 0.8, 10.8, 1.2, ramp(mix(o.secondary, 0xffffff, 0.3)).base);
      P.rect(11.5, y + 6.6, 13, 1.6, AC.base);
      break;
    }
    case 'trench': {
      // Shun: obsidian trench cloak, dark-crimson hem band.
      P.rect(11.5, y, 13, 10, PR.base);
      P.rect(11.5, y, 13, 1.3, ramp(mix(o.primary, 0xffffff, 0.15)).base);
      P.rect(10.8, y + 7.8, 14.4, 2.2, ramp(mix(o.primary, 0x1a1030, 0.2)).base);
      for (let i = 0; i < 5; i++) {
        P.dot(12 + i * 3, y + 9.4, ramp(o.accent).base);
      }
      break;
    }
    case 'commander': {
      // Arata: ivory long commander coat, crimson zigzag-flame hem.
      P.rect(10.5, y, 15, 10.4, PR.base);
      P.rect(12.6, y + 1, 10.8, 8.4, SC.base); // navy suit under
      P.rect(10.5, y, 15, 1.3, ramp(mix(o.primary, 0xffffff, 0.3)).base);
      // zigzag flame trim along the bottom
      let zy = y + 8.6;
      for (let i = 0; i < 6; i++) {
        P.line(11 + i * 2.4, zy, 12.2 + i * 2.4, zy + 1.6, TR.base, 1.3);
        P.line(12.2 + i * 2.4, zy + 1.6, 13.4 + i * 2.4, zy, TR.base, 1.3);
      }
      break;
    }
    case 'armor': {
      // Raigo: crimson-lacquered samurai plate armor over navy suit.
      P.rect(12, y, 12, 10, SC.base);
      P.box(12.6, y + 0.6, 5.2, 6.4, PR, 1);
      P.box(18.2, y + 0.6, 5.2, 6.4, PR, 1);
      P.ell(11.4, y + 1.6, 2.6, 2.2, PR); // shoulder plates
      P.ell(24.6, y + 1.6, 2.6, 2.2, PR);
      P.line(12.6, y + 3.6, 23.4, y + 3.6, TR.base, 1);
      P.line(12.6, y + 0.6, 12.6, y + 7, ramp(mix(o.primary, 0x1a1030, 0.4)).base, 0.8);
      P.line(23.4, y + 0.6, 23.4, y + 7, ramp(mix(o.primary, 0x1a1030, 0.4)).base, 0.8);
      P.rect(11.4, y + 7.4, 13.2, 1.4, PR.base);
      break;
    }
    default:
      break;
  }
  if (atk) {
    // attack torso lean shadow line for dynamic feel
    P.rect(11.5, y + 9, 13, 0.8, ramp(mix(o.primary, 0x100c1c, 0.4)).base);
  }
}

// ── arms ─────────────────────────────────────────────────────────────────────
function drawArms(P: Painter, d: ShinobiDef, bob: number, atk: boolean) {
  const armC = d.outfit.arm ?? d.outfit.primary;
  const AR = ramp(armC);
  const hand = d.outfit.kind === 'tunic' ? ramp(d.outfit.accent) : ramp(d.skin);
  const y = 17.8 + bob;
  // Back (left) arm — always at the side.
  P.rect(7.6, y, 3.2, 8, AR.base);
  P.rect(7.4, y + 7.4, 3.6, 2.2, hand.base);
  // Front (right) arm — raised forward on attack.
  if (atk) {
    P.line(24.6, y + 1, 30.6, y - 6.5, AR.base, 3.2);
    P.line(24.6, y + 1, 30.6, y - 6.5, ramp(mix(armC, 0xffffff, 0.3)).base, 1);
    P.ell(31, y - 7, 2, 2, hand);
  } else {
    P.rect(25.2, y, 3.2, 8, AR.base);
    P.rect(25, y + 7.4, 3.6, 2.2, hand.base);
  }
  // Forearm wraps (Daiki)
  if (d.outfit.kind === 'robe') {
    P.rect(7.8, y + 4.4, 2.8, 1.2, ramp(d.outfit.accent).base);
    if (!atk) P.rect(25.4, y + 4.4, 2.8, 1.2, ramp(d.outfit.accent).base);
  }
}

// ── head + face ─────────────────────────────────────────────────────────────
function drawHead(P: Painter, d: ShinobiDef, bob: number) {
  const SR = ramp(d.skin);
  const y = 11.8 + bob;
  P.ell(18, y, 5.2, 6.2, SR);
  P.dot(12.9, y + 0.6, SR.mid);
  P.dot(23.1, y + 0.6, SR.mid);
  P.rect(16.6, y + 5, 2.8, 2, ramp(mix(d.skin, 0x8a5a3a, 0.4)).base);
}

function drawFace(P: Painter, d: ShinobiDef, bob: number) {
  const y = 12.6 + bob;
  const browC = ramp(d.brow ?? 0x2a2030);
  const thick = d.hair.style === 'bowl';
  // Eyes (facing right)
  P.eye(15.5, y, 2.4, 3.2, 1, d.eye);
  P.eye(20.5, y, 2.4, 3.2, 1, d.eye);
  // Expressive eye extras
  if (d.eyeLid) {
    // Nori: calm half-lidded
    P.rect(15.1, y - 1.8, 2.8, 1.5, ramp(mix(d.skin, 0x2a2030, 0.55)).base);
    P.rect(20.1, y - 1.8, 2.8, 1.5, ramp(mix(d.skin, 0x2a2030, 0.55)).base);
  }
  if (d.eye === 0xe8f0ff || d.eye === 0xe8e0c8 || d.eye === 0xff2438 || d.eye === 0xe0243a || d.eye === 0xb08aff) {
    // pale / glowing / ringed eyes: extra shine + ring dots
    P.dot(15.8, y - 0.6, ramp(d.glow).hi);
    P.dot(20.8, y - 0.6, ramp(d.glow).hi);
    if (d.eye === 0xb08aff) {
      P.dot(15.2, y + 1, ramp(d.glow).base);
      P.dot(20.2, y + 1, ramp(d.glow).base);
    }
    if (d.eye === 0xe0243a) {
      P.dot(15, y - 0.2, ramp(0xff5a6a).hi);
      P.dot(20, y - 0.2, ramp(0xff5a6a).hi);
    }
  }
  if (d.eye === 0x3a7ae8) {
    // Ryo: dark scope lens over the visible blue eye
    P.rect(19.7, y - 0.8, 3.2, 2.8, ramp(0x141828).base);
    P.dot(20.6, y - 0.4, ramp(0x7ab8ff).hi);
  }
  if (d.eye === 0xe0243a && d.hair.style === 'swept' && d.hair.color === 0x1a1a22) {
    // Kazuki: faint crimson glint
    P.dot(15.8, y - 0.5, ramp(0xff5a6a).hi);
  }
  // Eyebrows
  P.rect(14.8, y - 3.6, 3.2, thick ? 1.9 : 1.2, browC.base);
  P.rect(20, y - 3.6, 3.2, thick ? 1.9 : 1.2, browC.base);
  // Mouth
  if (d.hair.style === 'bowl' && d.hair.color === 0x2a2030 && d.outfit.kind === 'suit') {
    P.rect(16.6, y + 3.2, 2.8, 1.1, ramp(0x2a1018).base); // Takeshi's grin
  } else {
    P.rect(17, y + 3, 2, 0.9, ramp(0x3a2030).base);
  }
  // Cheek paint
  if (d.cheek !== undefined) {
    const CR = ramp(d.cheek);
    if (d.hair.style === 'spiky' && d.hair.color === 0xf5a623) {
      // Kairo: 2 dashes per side
      P.rect(13.5, y + 1.4, 1.4, 0.8, CR.base);
      P.rect(13.5, y + 2.6, 1.4, 0.8, CR.base);
      P.rect(22.1, y + 1.4, 1.4, 0.8, CR.base);
      P.rect(22.1, y + 2.6, 1.4, 0.8, CR.base);
    } else if (d.hair.style === 'shaggy') {
      // Toma: angled red face-paint lines
      P.line(13.6, y + 0.6, 15.2, y + 2.2, CR.base, 1.2);
      P.line(22.4, y + 0.6, 20.8, y + 2.2, CR.base, 1.2);
    } else if (d.hair.style === 'mane' && d.hair.color === 0xf5f0e0) {
      // Daichi: two vertical vermilion stripes
      P.rect(13.8, y - 0.4, 1.2, 3.6, CR.base);
      P.rect(22, y - 0.4, 1.2, 3.6, CR.base);
    }
  }
}

function drawHeadgear(P: Painter, d: ShinobiDef, bob: number, sway: number) {
  const h = d.head;
  const y = 9.4 + bob;
  const s = sway * 0.5;
  switch (h.kind) {
    case 'strip': {
      const BR = ramp(h.color ?? 0x22304a);
      P.rect(12.2 + s, y, 11.6, 1.9, BR.base);
      P.rect(12.2 + s, y, 11.6, 0.6, ramp(mix(h.color ?? 0x22304a, 0xffffff, 0.3)).base);
      if (d.hair.color === 0xf5a623) {
        // Kairo: silver slash marks
        P.line(15.2, y + 1.6, 18.6, y + 0.2, h.mark ?? 0xdfe6f2, 1.4);
        P.line(18.6, y + 0.2, 21.4, y + 1.6, h.mark ?? 0xdfe6f2, 1);
      } else if (d.hair.color === 0x2ea84e) {
        // Kenji/Takeshi: amber mark
        P.dot(18, y + 0.9, h.mark ?? 0xe8a02a);
      } else if (d.hair.color === 0xd0242a || d.hair.color === 0xf07a1a) {
        P.dot(18, y + 0.9, h.mark ?? 0xe8b53a);
      }
      break;
    }
    case 'ribbon': {
      const BR = ramp(h.color ?? 0xc01e3a);
      P.rect(12.2, y, 11.6, 1.9, BR.base);
      // bow at the left side
      tri(P, 11.6, y + 1.9, 9.6, y + 0.6, 11.6, y + 0.6, BR.base);
      tri(P, 11.6, y + 1.9, 9.6, y + 3.2, 11.6, y + 3.2, BR.base);
      P.rect(11, y + 1.2, 1.4, 1.6, ramp(mix(h.color ?? 0xc01e3a, 0x1a1030, 0.4)).base);
      break;
    }
    case 'gem': {
      // Hana (mint) & Aya (teal) forehead diamond seal
      diamond(P, 18, y + 1.6, 2.2, h.color ?? 0x7dffb0, h.mark ?? 0xffffff);
      P.rect(12.2, y + 3.4, 11.6, 1.2, ramp(mix(h.color ?? 0x7dffb0, 0x1a1030, 0.5)).base);
      break;
    }
    case 'plate': {
      // Daiki: sleek bronze headband plate
      const PR = ramp(h.color ?? 0xb0803a);
      P.rect(12.4, y, 11.2, 2, PR.base);
      P.rect(12.4, y, 11.2, 0.7, ramp(mix(h.color ?? 0xb0803a, 0xffffff, 0.4)).base);
      P.rect(12.4, y + 1.7, 11.2, 0.5, ramp(mix(h.color ?? 0xb0803a, 0x1a1030, 0.4)).base);
      break;
    }
    case 'mark': {
      // Zain: tiny gold forehead mark
      P.rect(12.6, y + 2.6, 10.8, 1.2, ramp(mix(h.color ?? 0x7a2a3a, 0x1a1030, 0.4)).base);
      diamond(P, 18, y + 1.8, 1.2, h.mark ?? 0xe8b53a, ramp(mix(h.mark ?? 0xe8b53a, 0xffffff, 0.6)).hi);
      break;
    }
    case 'mask': {
      // Shinji: dark slate lower-face mask + tilted strip over one eye
      const MR = ramp(h.color ?? 0x3a4250);
      P.rect(12.6, y + 3.4, 10.8, 4.2, MR.base);
      P.rect(12.6, y + 3.4, 10.8, 0.8, ramp(mix(h.color ?? 0x3a4250, 0xffffff, 0.25)).base);
      // tilted band covering the right eye
      P.rect(17.8, y - 0.6, 6.8, 1.8, ramp(mix(h.color ?? 0x3a4250, 0x1a1030, 0.3)).base);
      P.dot(20.4, y - 0.1, h.mark ?? 0x4fe0ff);
      break;
    }
    case 'horns': {
      // Daichi: horned steel headband
      const HR = ramp(h.color ?? 0x8a90a0);
      P.rect(12.4, y, 11.2, 2, HR.base);
      tri(P, 13.4, y, 11.4, y - 3.6, 15.4, y, HR.base);
      tri(P, 22.6, y, 24.6, y - 3.6, 20.6, y, HR.base);
      tri(P, 13.4, y, 12.4, y - 2.4, 15, y, ramp(mix(h.color ?? 0x8a90a0, 0xffffff, 0.4)).base);
      tri(P, 22.6, y, 23.6, y - 2.4, 21, y, ramp(mix(h.color ?? 0x8a90a0, 0xffffff, 0.4)).base);
      break;
    }
    case 'none':
      break;
  }
}

// ── front hair (silhouette on top of the head) ──────────────────────────────
function drawHairFront(P: Painter, d: ShinobiDef, bob: number, sway: number) {
  const H = ramp(d.hair.color), HL = ramp(d.hair.hi), HD = ramp(d.hair.dk);
  const y = 8.2 + bob;
  const s = sway;
  switch (d.hair.style) {
    case 'spiky': {
      // Amber/crimson/copper/golden fan of spikes up and out.
      P.ell(18, y, 5.9, 4.4, H);
      const tips = [
        [12.5, y - 3.6], [15, y - 6.6], [18, y - 7.4], [21, y - 6.6], [23.5, y - 3.6],
      ];
      const bases = [
        [13, y + 0.4], [14.6, y - 0.6], [18, y - 1], [21.4, y - 0.6], [23, y + 0.4],
      ];
      for (let i = 0; i < tips.length; i++) {
        const [tx, ty] = tips[i];
        const [bx, by] = bases[i];
        tri(P, bx - 1.4, by, tx - s, ty, bx + 1.4, by, H.base);
        P.line(bx + 1.4, by, tx - s, ty, HL.base, 1);
      }
      // side spikes
      tri(P, 12.4, y + 0.2, 10.2 + s, y - 2.6, 13.8, y + 0.2, H.base);
      tri(P, 23.6, y + 0.2, 25.8 - s, y - 2.6, 22.2, y + 0.2, H.base);
      P.rect(12.6, y + 0.4, 2.2, 4, HD.base);
      P.rect(21.2, y + 0.4, 2.2, 4, HD.base);
      break;
    }
    case 'bob': {
      // Coral-pink flaring bob with side bangs.
      P.ell(18, y, 5.9, 4.6, H);
      P.rect(11.6 + s * 0.4, y - 0.4, 2.6, 7, HD.base);
      P.rect(21.8 - s * 0.4, y - 0.4, 2.6, 7, HD.base);
      // three pointed bangs over the forehead
      tri(P, 14.5, y + 1.2, 16, y - 2.4, 17.5, y + 1.2, H.base);
      tri(P, 17.5, y + 1.2, 19, y - 2.8, 20.5, y + 1.2, H.base);
      tri(P, 20.5, y + 1.2, 21.5, y - 2, 22.5, y + 1.2, H.base);
      P.line(16, y - 2.4, 17, y - 1.2, HL.base, 0.9);
      break;
    }
    case 'shaggy': {
      // Wild chunky tufts.
      P.ell(18, y, 5.9, 4.4, H);
      const tufts = [
        [12.6, y - 2.4, 10.4, y - 5], [15, y - 3.4, 13.6, y - 6.4], [18, y - 3.8, 18, y - 7],
        [21, y - 3.4, 22.4, y - 6.4], [23.4, y - 2.4, 25.6, y - 5],
      ];
      for (const [bx, by, tx, ty] of tufts) {
        tri(P, bx - 1.6, by, tx - s, ty, bx + 1.6, by, H.base);
        P.line(bx + 1.6, by, tx - s, ty, HL.base, 1);
      }
      P.rect(12.4, y, 2.2, 4.4, HD.base);
      P.rect(21.4, y, 2.2, 4.4, HD.base);
      break;
    }
    case 'buns': {
      // Espresso buns (drawn back) + short blunt bangs.
      P.ell(18, y, 5.9, 4.2, H);
      P.rect(12.6, y + 0.2, 10.8, 1.8, HD.base);
      tri(P, 14, y + 2, 15.6, y - 1.4, 17, y + 2, H.base);
      tri(P, 17, y + 2, 18.6, y - 1.8, 20, y + 2, H.base);
      tri(P, 20, y + 2, 21, y - 1.2, 22.2, y + 2, H.base);
      break;
    }
    case 'ponytail': {
      // Gold high ponytail (back) + swept front bangs.
      P.ell(18, y, 5.9, 4.4, H);
      P.rect(12.4, y - 0.2, 2.2, 4.6, HD.base);
      P.rect(21.4, y - 0.2, 2.2, 4.6, HD.base);
      tri(P, 14.5, y + 0.8, 12.5 + s, y - 3.4, 17, y + 0.8, H.base);
      tri(P, 17, y + 0.8, 19.5 - s, y - 3.8, 21.5, y + 0.8, H.base);
      P.line(12.5 + s, y - 3.4, 14, y - 1.6, HL.base, 0.9);
      break;
    }
    case 'long': {
      // Deep-indigo straight hair, blunt bangs.
      P.ell(18, y, 5.9, 4.4, H);
      P.rect(12.4, y, 2.4, 5, HD.base);
      P.rect(21.2, y, 2.4, 5, HD.base);
      P.rect(12.8, y, 1.2, 4.6, H.base);
      P.rect(21.6, y, 1.2, 4.6, H.base);
      P.rect(13, y + 0.6, 10, 1.6, HD.base); // blunt fringe
      P.rect(13, y + 0.6, 10, 0.6, HL.base);
      break;
    }
    case 'lowtail': {
      // Raven long hair with low tail (back) + cheek-framing bangs.
      P.ell(18, y, 5.9, 4.4, H);
      P.rect(12.6, y, 2.2, 4.6, HD.base);
      P.rect(21.2, y, 2.2, 4.6, HD.base);
      tri(P, 14.2, y + 1, 12.8 + s, y - 2.6, 16.8, y + 1, H.base);
      tri(P, 16.8, y + 1, 18.4, y - 3, 21.2 - s, y + 1, H.base);
      P.line(12.8 + s, y - 2.6, 14, y - 0.8, HL.base, 0.9);
      break;
    }
    case 'swept': {
      // Tall silver / jet windswept spikes sweeping backward.
      P.ell(18, y, 5.9, 4.4, H);
      const spikes = [
        [13.6, y - 1.4, 10.6, y - 5.4], [16.2, y - 3, 14.4, y - 7.6], [18.4, y - 3.4, 18.4, y - 8.4],
        [20.6, y - 3, 22.4, y - 7.6], [23, y - 1.4, 25.4, y - 5],
      ];
      for (const [bx, by, tx, ty] of spikes) {
        tri(P, bx - 1.5, by, tx - s, ty, bx + 1.5, by, H.base);
        P.line(bx + 1.5, by, tx - s, ty, HL.base, 1);
      }
      P.rect(12.4, y, 2.2, 4.4, HD.base);
      P.rect(21.4, y, 2.2, 4.4, HD.base);
      // face-framing bangs
      tri(P, 14.6, y + 1, 13.4 + s, y - 1.6, 17.2, y + 1, H.base);
      tri(P, 18.8, y + 1, 20 + s, y - 1.4, 21.6, y + 1, H.base);
      break;
    }
    case 'bowl': {
      // Glossy dark bowl cut with white sheen + fringe.
      P.ell(18, y, 6, 4.8, H);
      P.rect(11.9, y - 0.4, 12.2, 2, H.base);
      P.rect(11.9, y + 1.4, 12.2, 1.2, HD.base); // fringe
      P.line(14, y + 0.4, 17, y - 1.6, HL.base, 1);
      P.line(22, y + 0.4, 19, y - 1.6, HL.base, 1);
      if (d.hair.hi === 0xf0f0f0) {
        // white crescent sheen (Takeshi) or sheen line (Kenji)
        P.line(15.5, y - 2.2, 20.5, y - 2.2, HL.hi, 1.2);
      }
      break;
    }
    case 'mane': {
      // Huge wild spiky mane cascading (white lion / jet).
      P.ell(18, y, 6, 4.6, H);
      const spikes = [
        [12.4, y - 1, 9.4, y - 5], [15, y - 2.6, 13, y - 7.4], [18, y - 3, 18, y - 8.2],
        [21, y - 2.6, 23, y - 7.4], [23.6, y - 1, 26.6, y - 5],
      ];
      for (const [bx, by, tx, ty] of spikes) {
        tri(P, bx - 1.8, by, tx - s, ty, bx + 1.8, by, H.base);
        P.line(bx + 1.8, by, tx - s, ty, HL.base, 1.2);
      }
      P.rect(12.2, y, 2.4, 5.4, HD.base);
      P.rect(21.4, y, 2.4, 5.4, HD.base);
      // cascade spikes down the sides
      tri(P, 12.2, y + 3, 10.4 + s, y + 6.4, 14, y + 3, HD.base);
      tri(P, 23.8, y + 3, 25.6 - s, y + 6.4, 20, y + 3, HD.base);
      break;
    }
    case 'twin': {
      // Golden-blonde twin tails (back) + soft bangs.
      P.ell(18, y, 5.9, 4.4, H);
      P.rect(12.6, y, 2.2, 4.4, HD.base);
      P.rect(21.2, y, 2.2, 4.4, HD.base);
      tri(P, 14.4, y + 1, 13.2 + s, y - 2, 17.4, y + 1, H.base);
      tri(P, 18.6, y + 1, 19.8 - s, y - 2, 22.6, y + 1, H.base);
      break;
    }
    case 'layered': {
      // Layered bright-orange spikes, two tiers.
      P.ell(18, y, 5.9, 4.4, H);
      const inner = [[13.6, y - 1, 11.8, y - 4.2], [16.4, y - 2.4, 15.2, y - 5.6], [18, y - 2.8, 18, y - 6.2], [19.6, y - 2.4, 20.8, y - 5.6], [22.4, y - 1, 24.2, y - 4.2]];
      const outer = [[12.6, y - 0.2, 10, y - 5.4], [15.2, y - 1.6, 13.4, y - 7.6], [18, y - 2, 18, y - 8.6], [20.8, y - 1.6, 22.6, y - 7.6], [23.4, y - 0.2, 26, y - 5.4]];
      for (const [bx, by, tx, ty] of inner) tri(P, bx - 1.3, by, tx - s, ty, bx + 1.3, by, ramp(mix(d.hair.color, 0x1a1030, 0.2)).base);
      for (const [bx, by, tx, ty] of outer) {
        tri(P, bx - 1.6, by, tx - s, ty, bx + 1.6, by, H.base);
        P.line(bx + 1.6, by, tx - s, ty, HL.base, 1.1);
      }
      P.rect(12.4, y, 2.2, 4.4, HD.base);
      P.rect(21.4, y, 2.2, 4.4, HD.base);
      break;
    }
    default:
      break;
  }
}

// ── front-layer accessories ─────────────────────────────────────────────────
function drawAccFront(P: Painter, d: ShinobiDef, bob: number, sway: number) {
  const acc = d.acc;
  if (!acc || acc.kind === 'none') return;
  const s = sway;
  switch (acc.kind) {
    case 'pup': {
      // Toma: tiny white fox/wolf-pup peeking on the shoulder
      const PR = ramp(acc.color ?? 0xf5f0e8);
      P.ell(11.8 + s * 0.5, 16.4 + bob, 2.4, 2, PR);
      tri(P, 10.8 + s * 0.5, 15.2 + bob, 10 + s * 0.5, 13.4 + bob, 11.8 + s * 0.5, 15.2 + bob, PR.base);
      tri(P, 12.8 + s * 0.5, 15.2 + bob, 13.6 + s * 0.5, 13.4 + bob, 11.8 + s * 0.5, 15.2 + bob, PR.base);
      P.dot(11.2 + s * 0.5, 16.4 + bob, ramp(0x1a1a22).base);
      P.dot(12.4 + s * 0.5, 16.4 + bob, ramp(0x1a1a22).base);
      P.dot(11.8 + s * 0.5, 17.2 + bob, ramp(0xe8554a).base);
      break;
    }
    case 'feathers': {
      // Shun: tiny dark crow feather pixels drifting near the shoulders
      const FR = ramp(acc.color ?? 0x2a2a34);
      P.rect(10.6 + s, 18.4 + bob, 1.4, 3.4, FR.base);
      P.rect(10.9 + s, 18 + bob, 0.8, 2.4, ramp(mix(acc.color ?? 0x2a2a34, 0xffffff, 0.2)).base);
      P.rect(25 - s, 18.8 + bob, 1.4, 3, FR.base);
      P.rect(24.7 - s, 18.4 + bob, 0.8, 2.2, ramp(mix(acc.color ?? 0x2a2a34, 0xffffff, 0.2)).base);
      P.dot(11.6 + s, 17.6 + bob, FR.base);
      P.dot(24.4 - s, 18 + bob, FR.base);
      break;
    }
    default:
      break;
  }
}

// ── attack energy effects ───────────────────────────────────────────────────
function drawFx(P: Painter, d: ShinobiDef, bob: number) {
  const GR = ramp(d.glow);
  if (d.fx === 'steam') {
    // Takeshi: fiery orange-red steam flaring from the shoulders
    for (const [x, off] of [[13, 0], [18, 1], [23, 0]]) {
      P.ell(x, 15.4 + bob - off, 1.8, 2.4, GR);
      P.ell(x, 13.6 + bob - off, 1.4, 1.8, ramp(mix(d.glow, 0xffffff, 0.35)));
      P.dot(x, 12.6 + bob - off, GR.hi);
    }
    return;
  }
  const hx = 31.5, hy = 5.1 + bob; // raised-hand energy point
  switch (d.fx) {
    case 'orb': {
      // Kairo: cyan wind orb
      P.ell(hx, hy, 3.2, 3.2, GR, true);
      P.ell(hx, hy, 1.6, 1.6, ramp(mix(d.glow, 0xffffff, 0.5)));
      P.dot(hx, hy, 0xffffff);
      P.dot(hx + 3.6, hy - 2.6, GR.base);
      P.dot(hx - 3.4, hy + 2.4, GR.base);
      break;
    }
    case 'pulse': {
      // Hana / Kenji / Aya: jade / orange pulse rings
      P.ell(hx, hy, 3.6, 3.6, GR, true);
      P.ell(hx, hy, 2.2, 2.2, ramp(mix(d.glow, 0x1a1030, 0.25)));
      P.dot(hx, hy, ramp(mix(d.glow, 0xffffff, 0.6)).hi);
      P.dot(hx + 4, hy - 2.2, GR.base);
      P.dot(hx - 3.8, hy + 2, GR.base);
      break;
    }
    case 'arc': {
      // Shinji: crackling cyan arc
      P.line(hx - 1.5, hy + 2.5, hx + 1.5, hy - 0.5, GR.base, 2);
      P.line(hx + 1.5, hy - 0.5, hx - 0.5, hy - 3, GR.base, 1.6);
      P.line(hx - 0.5, hy - 3, hx + 2.5, hy - 1.5, ramp(mix(d.glow, 0xffffff, 0.4)).base, 1.2);
      P.dot(hx + 3.4, hy - 2.4, GR.hi);
      P.dot(hx - 2.4, hy + 1.4, GR.base);
      break;
    }
    case 'sparks': {
      // Toma / Mei / Akira / Ryo / Kazuki / Raigo: radiating sparks
      P.ell(hx, hy, 2.2, 2.2, GR, true);
      P.dot(hx, hy, ramp(mix(d.glow, 0xffffff, 0.6)).hi);
      const offs = [[3.6, -2.2], [-3.4, 1.6], [2.2, 3.4], [-2.6, -3.2], [4.2, 1.4], [-4.2, -0.6]];
      for (const [ox, oy] of offs) P.dot(hx + ox, hy + oy, GR.base);
      break;
    }
    case 'wisps': {
      // Nori / Yuki / Shun: drifting wisps trailing from the hand
      P.ell(hx - 0.4, hy + 0.6, 2.4, 2, GR, true);
      P.ell(hx - 2.4, hy + 2.2, 1.8, 1.5, GR);
      P.ell(hx - 4.2, hy + 3.6, 1.4, 1.2, ramp(mix(d.glow, 0x1a1030, 0.2)));
      P.dot(hx + 1.6, hy - 1.4, GR.hi);
      break;
    }
    case 'ring': {
      // Daiki / Zain / Daichi / Reizo: gravity / vortex ring
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        P.dot(hx + Math.cos(a) * 4.2, hy + Math.sin(a) * 4.2, i % 2 ? GR.base : GR.hi);
      }
      P.ell(hx, hy, 2, 2, GR, true);
      P.dot(hx, hy, ramp(mix(d.glow, 0xffffff, 0.6)).hi);
      break;
    }
    case 'dagger': {
      // Arata: golden throwing dagger glint
      P.line(hx - 1.5, hy + 2.4, hx + 2.5, hy - 2.4, GR.base, 2.2);
      P.line(hx - 1.5, hy + 2.4, hx + 2.5, hy - 2.4, ramp(mix(d.glow, 0xffffff, 0.5)).base, 0.9);
      P.rect(hx - 2.6, hy + 2, 2.4, 1.2, ramp(mix(d.glow, 0x1a1030, 0.4)).base);
      P.dot(hx + 2.8, hy - 2.6, 0xffffff);
      break;
    }
    default:
      break;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main entry — called by composer.ts on a 36×36 native grid (u = S/36).
// ─────────────────────────────────────────────────────────────────────────────
export function drawShinobi(P: Painter, rc: SpriteRecipe, f: number, atk: boolean, idle = false): void {
  const def = SHINOBI_DEFS[rc.shinobiId ?? ''];
  if (!def) return;
  const frame = ((Math.floor(f) % 4) + 4) % 4;
  const bob = (idle ? IDLE_BOB : WALK_BOB)[frame];
  const sway = (idle ? IDLE_SWAY : WALK_SWAY)[frame];
  // Walk stride: right leg forward on frame 1, left leg forward on frame 3.
  const strideR = idle ? 0 : frame === 1 ? 1.4 : frame === 3 ? -1.4 : 0;
  const strideL = idle ? 0 : frame === 3 ? 1.4 : frame === 1 ? -1.4 : 0;

  drawHairBack(P, def, bob, sway);
  drawAccBack(P, def, bob, sway);
  drawLegs(P, def, strideL, strideR);
  drawTorso(P, def, bob, sway, atk);
  drawArms(P, def, bob, atk);
  drawHead(P, def, bob);
  drawFace(P, def, bob);
  drawHeadgear(P, def, bob, sway);
  drawHairFront(P, def, bob, sway);
  drawAccFront(P, def, bob, sway);
  if (atk) drawFx(P, def, bob);
}
