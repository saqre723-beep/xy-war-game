// ─────────────────────────────────────────────────────────────────────────────
// Single-weapon logic: snappier reloads, bigger mags, Lv.5 evolution,
// stackable Relic cards, ammo/heat, 12 archetypes.
// ─────────────────────────────────────────────────────────────────────────────
import type { WeaponArchetype, WeaponDef } from '../types';
import { WEAPONS } from '../data/weapons/w_tactical_pack';
import { css, px, RARITY_COLOR, RARITY_ORDER } from '../pixel/palette';
import { getWeaponSprite } from '../pixel/composer';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import type { Bullet, Enemy, LevelCard, Upg, UpgKind, WStats, WeaponState } from './entities';
import {
  addRelic, damageEnemy, explode, feverCritAdd, feverDmgMult,
  getRelic, hitEnemy, hitLootBugAt, hitLootBugSeg, isFever,
  RELIC_IDS, RELIC_META, type RelicId,
} from './combat';

const ONE = { dmg: 1, rate: 1, crit: 0 };
const KINDS_ENDLESS: UpgKind[] = ['dmg', 'rate', 'multi', 'crit'];
const KINDS_RELOAD: UpgKind[] = ['dmg', 'rate', 'multi', 'reload', 'crit'];
export const availableKinds = (def: WeaponDef): UpgKind[] => (def.ammoMode === 'endless' ? KINDS_ENDLESS : KINDS_RELOAD);

// ── Weapon Overclock (Wave 8+) ───────────────────────────────────────────────
export const OVERCLOCK_UNLOCK_WAVE = 8;
export type OverclockKind = 'dmg' | 'multi' | 'rate' | 'super';
export interface OverclockState { unlocked: boolean; dmg: number; multi: number; rate: number; super: number }
export const emptyOverclock = (): OverclockState => ({ unlocked: false, dmg: 0, multi: 0, rate: 0, super: 0 });
export const OVERCLOCK_KINDS: OverclockKind[] = ['dmg', 'multi', 'rate', 'super'];
export const OVERCLOCK_DMG_STEP = 0.45;   // +45% damage per stack
export const OVERCLOCK_MULTI_STEP = 2;    // +2 projectiles / pellets / pierce / chains / count / burst
export const OVERCLOCK_RATE_STEP = 0.30;  // +30% fire rate per stack
export const overclockTier = (oc: OverclockState): number => oc.dmg + oc.multi + oc.rate + oc.super;

const OC_KIND_FOR_UPG: Record<OverclockKind, UpgKind> = { dmg: 'dmg', multi: 'multi', rate: 'rate', super: 'crit' };
const OC_LABEL: Record<OverclockKind, string> = { dmg: 'DAMAGE', multi: 'MULTI', rate: 'RATE', super: 'SUPER' };
const OC_LABEL_AR: Record<OverclockKind, string> = { dmg: 'ضرر', multi: 'تعدد', rate: 'سرعة', super: 'طلقات فائقة' };

const OC_CARD_MAP = new WeakMap<LevelCard, OverclockKind>();
function getOverclockFromCard(card: LevelCard): OverclockKind | null {
  if (card.type !== 'upgrade') return null;
  const hit = OC_CARD_MAP.get(card);
  if (hit) return hit;
  if (!card.line.startsWith('OVERCLOCK')) return null;
  if (card.line.includes('DAMAGE')) return 'dmg';
  if (card.line.includes('MULTI')) return 'multi';
  if (card.line.includes('RATE')) return 'rate';
  if (card.line.includes('SUPER')) return 'super';
  return null;
}

export function overclockCard(eng: Engine): LevelCard {
  const w = eng.weapon, def = w.def, oc = eng.overclock;
  const kind = OVERCLOCK_KINDS[overclockTier(oc) % OVERCLOCK_KINDS.length];
  const cur = oc[kind];
  const from = overclockTier(oc), to = from + 1;
  let title = '', before = '', after = '', icon = '⚡';
  if (kind === 'dmg') {
    title = `+${Math.round(OVERCLOCK_DMG_STEP * 100)}% OVERCLOCK DAMAGE`; icon = '✸';
    before = `+${Math.round(cur * OVERCLOCK_DMG_STEP * 100)}%`;
    after = `+${Math.round((cur + 1) * OVERCLOCK_DMG_STEP * 100)}%`;
  } else if (kind === 'multi') {
    const m = MULTI[def.archetype];
    const f = m.fmt ?? ((n: number) => String(n));
    const a = computeStats(def, w.upg, { ...ONE, oc });
    const b = computeStats(def, w.upg, { ...ONE, oc: { ...oc, multi: cur + 1 } });
    title = `+${OVERCLOCK_MULTI_STEP} ${m.line}`; icon = '✚';
    before = f(m.get(a)); after = f(m.get(b));
  } else if (kind === 'rate') {
    title = `+${Math.round(OVERCLOCK_RATE_STEP * 100)}% FIRE RATE`; icon = '»';
    before = `+${Math.round(cur * OVERCLOCK_RATE_STEP * 100)}%`;
    after = `+${Math.round((cur + 1) * OVERCLOCK_RATE_STEP * 100)}%`;
  } else {
    title = 'SUPER-ROUND OVERCLOCK'; icon = '✹';
    before = cur > 0 ? `SUPER x${cur}` : 'STANDARD ROUNDS';
    after = `SUPER x${cur + 1}`;
  }
  const card: LevelCard = {
    type: 'upgrade', kind: OC_KIND_FOR_UPG[kind], title, line: `OVERCLOCK • ${OC_LABEL[kind]}`,
    before, after, from, to, icon,
  };
  OC_CARD_MAP.set(card, kind);
  return card;
}

function applyOverclock(eng: Engine, kind: OverclockKind) {
  const oc = eng.overclock;
  if (!oc.unlocked) return;
  oc[kind]++;
  const w = eng.weapon;
  eng.refreshStats();
  const tier = overclockTier(oc);
  const p = eng.p;
  eng.ring(p.x, p.y, '#ffd24a', 64, 0.5);
  eng.ring(p.x, p.y, '#ff3b4a', 42, 0.36);
  eng.spark(p.x, p.y - 6, '#ffd24a', 24, 165, 0.6, 2, true);
  eng.spark(p.x, p.y - 6, '#ff3b4a', 14, 130, 0.45, 1, true);
  eng.shake(5);
  eng.addFloater(p.x, p.y - 22, `OC x${tier}`, '#ffd24a', true);
  eng.toast(`⚡ OVERCLOCK ${OC_LABEL[kind]}!`, `التطوير الجبار • ${OC_LABEL_AR[kind]} • ${w.def.name}`, 'swap');
  sfx.play('levelup'); sfx.play('crit');
  eng.buzz(45);
}

const RELIC_CARD_MAP = new WeakMap<LevelCard, RelicId>();
const RELIC_KIND: Record<RelicId, UpgKind> = {
  boom: 'dmg', ricochet: 'multi', chain: 'crit', leech: 'reload', saw: 'rate', nova: 'multi',
};
const RELIC_LINE_MAP: Record<string, RelicId> = Object.fromEntries(
  RELIC_IDS.map((id) => [RELIC_META[id].line, id]),
) as Record<string, RelicId>;

function getRelicFromCard(card: LevelCard): RelicId | null {
  if (card.type !== 'upgrade') return null;
  const hit = RELIC_CARD_MAP.get(card);
  if (hit) return hit;
  return RELIC_LINE_MAP[card.line] ?? null;
}

function relicCard(eng: Engine, id: RelicId): LevelCard {
  const cur = getRelic(eng, id);
  const meta = RELIC_META[id];
  const card: LevelCard = {
    type: 'upgrade',
    kind: RELIC_KIND[id],
    title: meta.title,
    line: meta.line,
    before: meta.desc(cur || 1),
    after: meta.desc(cur + 1),
    from: cur,
    to: cur + 1,
    icon: meta.icon,
  };
  RELIC_CARD_MAP.set(card, id);
  return card;
}

export interface StatMods { dmg: number; rate: number; crit: number; oc?: OverclockState }

export function computeStats(def: WeaponDef, upg: Upg, m: StatMods): WStats {
  const totalUpg = upg.dmg + upg.rate + upg.multi + upg.reload + upg.crit;
  const evo = totalUpg >= 4 ? 1 : 0; // Lv.5+ Evolution bonus!
  const oc = m.oc;
  const ocDmg = oc?.dmg ?? 0, ocMulti = oc?.multi ?? 0, ocRate = oc?.rate ?? 0, ocSuper = oc?.super ?? 0;
  const mu = upg.multi + evo + ocMulti * OVERCLOCK_MULTI_STEP;
  let pellets = def.pellets ?? 1, burst = def.burst ?? 1, pierce = def.pierce ?? 0, chain = def.chain ?? 0;
  let count = def.count ?? 1, spread = def.spread ?? 0, radius = def.radius ?? 0, range = def.range ?? 240;

  // Heavy bullets get the legacy bonus only when the data does not explicitly
  // specify pierce.  Explicit values are authoritative (the tactical sniper
  // pack uses 2 → 3 → 4 → 6 without a hidden extra point).
  if (def.archetype === 'bullet' && def.damage >= 28 && def.pierce === undefined) pierce += 1;

  switch (def.archetype) {
    case 'bullet': pierce += mu; break;
    case 'shotgun': pellets += mu; break;
    case 'burst': burst += mu; break;
    case 'melee_arc': spread += 15 * mu; range += 5 * mu; break;
    case 'boomerang': case 'laser': pellets += mu; break;
    case 'lob_aoe': radius = (radius || 50) * (1 + 0.22 * mu); break;
    case 'chain_lightning': chain += mu; break;
    case 'orbit': case 'mine': case 'drone_summon': count += mu; break;
    case 'flamethrower': range *= 1 + 0.18 * mu; break;
  }

  // Overclock SUPER: piercing rounds + wider AoE/blast/reach
  if (ocSuper > 0) {
    pierce += ocSuper;
    if (radius > 0) radius *= 1 + 0.15 * ocSuper;
    if (def.archetype === 'melee_arc') { spread += 8 * ocSuper; range += 6 * ocSuper; }
    else if (def.archetype === 'chain_lightning') chain += ocSuper;
    else if (def.archetype === 'flamethrower') range *= 1 + 0.08 * ocSuper;
  }

  const rl = Math.pow(0.84, upg.reload);
  return {
    damage: def.damage * (1 + 0.25 * upg.dmg) * (evo ? 1.25 : 1) * m.dmg * (1 + OVERCLOCK_DMG_STEP * ocDmg),
    rate: Math.max(0.25, def.fireRate * (1 + 0.18 * upg.rate) * (evo ? 1.15 : 1) * m.rate * (1 + OVERCLOCK_RATE_STEP * ocRate)),
    pellets, burst, pierce, chain, count, spread,
    radius: def.archetype === 'mine' ? (def.radius ?? 50) * (1 + 0.15 * ocSuper) : radius, range,
    speed: def.speed ?? 340,
    mag: def.ammoMode === 'ammo' ? Math.max(3, Math.round((def.mag ?? 8) * 1.5 * (1 + 0.22 * upg.reload))) : 0,
    reload: Math.max(0.45, (def.reload ?? 1.4) * 0.62 * rl),
    heat: (def.heat ?? 0.05) * 0.8 * rl,
    cool: (def.cool ?? 0.4) * 1.35 / rl,
    crit: Math.min(0.85, (def.crit ?? 0.05) + m.crit + 0.08 * upg.crit),
    critMult: (def.critMult ?? 2) + 0.2 * upg.crit,
    knock: Math.max(def.archetype === 'melee_arc' ? 72 : 20, def.knock ?? 20),
    statusChance: def.status ? Math.min(1, def.status.chance + 0.15 * upg.crit) : 0,
  };
}

export function makeWeapon(def: WeaponDef, level = 1): WeaponState {
  const upg: Upg = { dmg: 0, rate: 0, multi: 0, reload: 0, crit: 0 };
  const kinds = availableKinds(def);
  for (let i = 0; i < level - 1; i++) upg[kinds[i % kinds.length]]++;
  const ws = computeStats(def, upg, ONE);
  return { def, level, upg, ammo: ws.mag, reloadT: 0, reloadMax: 0, heat: 0, overheat: 0, cd: 0.1, burstLeft: 0, burstT: 0, idle: 0, kick: 0, flash: 0 };
}

export function setWeapon(eng: Engine, w: WeaponState) {
  eng.weapon = w;
  eng.refreshStats();
  w.ammo = eng.ws.mag; w.flash = 0.22;
  eng.drones.length = 0; eng.orbitT = 0;
  eng.bullets = eng.bullets.filter((b) => b.kind !== 'boomerang');
  const p = eng.p, col = RARITY_COLOR[w.def.rarity] ?? '#fff';
  eng.ring(p.x, p.y, col, 40, 0.4);
  eng.spark(p.x, p.y - 4, col, 16, 120, 0.5, 2, true);
  eng.toast('NEW: ' + w.def.name, `${w.def.nameAr}  •  Lv.${w.level}`, 'swap');
  sfx.play('swap'); eng.buzz(30);
}

// ── upgrade cards ────────────────────────────────────────────────────────────
interface MultiInfo { title: string; line: string; get: (s: WStats) => number; fmt?: (n: number) => string }
const MULTI: Record<WeaponArchetype, MultiInfo> = {
  bullet: { title: '+1 PIERCE / SHOT', line: 'PIERCE', get: (s) => s.pierce },
  shotgun: { title: '+1 PELLET', line: 'PELLETS', get: (s) => s.pellets },
  burst: { title: '+1 SHOT / BURST', line: 'BURST', get: (s) => s.burst },
  melee_arc: { title: '+15° ARC & REACH', line: 'ARC', get: (s) => s.spread, fmt: (n) => Math.round(n) + '°' },
  boomerang: { title: '+1 BOOMERANG', line: 'THROWN', get: (s) => s.pellets },
  laser: { title: '+1 PARALLEL BEAM', line: 'BEAMS', get: (s) => s.pellets },
  lob_aoe: { title: '+22% BLAST RADIUS', line: 'RADIUS', get: (s) => s.radius, fmt: (n) => Math.round(n) + 'px' },
  chain_lightning: { title: '+1 CHAIN JUMP', line: 'CHAINS', get: (s) => s.chain },
  orbit: { title: '+1 ORBIT BLADE', line: 'BLADES', get: (s) => s.count },
  mine: { title: '+1 MINE / DROP', line: 'MINES', get: (s) => s.count },
  flamethrower: { title: '+18% FLAME RANGE', line: 'RANGE', get: (s) => s.range, fmt: (n) => Math.round(n) + 'px' },
  drone_summon: { title: '+1 DRONE', line: 'DRONES', get: (s) => s.count },
};

const pct = (n: number) => (n < 0.1 ? (n * 100).toFixed(1) : Math.round(n * 100).toString()) + '%';

export function upgradeCard(def: WeaponDef, upg: Upg, level: number, kind: UpgKind): LevelCard {
  const a = computeStats(def, upg, ONE), b = computeStats(def, { ...upg, [kind]: upg[kind] + 1 }, ONE);
  let title = '', line = '', before = '', after = '', icon = '✦';
  switch (kind) {
    case 'dmg': title = '+25% DMG'; line = 'DAMAGE'; before = a.damage.toFixed(1); after = b.damage.toFixed(1); icon = '✸'; break;
    case 'rate': title = '+18% FIRE RATE'; line = 'RATE'; before = a.rate.toFixed(1) + '/s'; after = b.rate.toFixed(1) + '/s'; icon = '»'; break;
    case 'multi': {
      const m = MULTI[def.archetype]; const f = m.fmt ?? ((n: number) => String(n));
      title = m.title; line = m.line; before = f(m.get(a)); after = f(m.get(b)); icon = '✚'; break;
    }
    case 'reload':
      icon = '⟳';
      if (def.ammoMode === 'ammo') { title = 'FASTER RELOAD / +MAG'; line = 'RELOAD'; before = a.reload.toFixed(2) + 's'; after = b.reload.toFixed(2) + 's'; }
      else { title = 'LESS HEAT / FASTER COOL'; line = 'HEAT'; before = pct(a.heat * a.rate) + '/s'; after = pct(b.heat * b.rate) + '/s'; }
      break;
    case 'crit':
      title = def.status ? '+8% CRIT / ELEMENT' : '+8% CRIT CHANCE'; line = def.status ? 'CRIT • STATUS' : 'CRIT';
      before = pct(a.crit) + (def.status ? ' • ' + pct(a.statusChance) : ''); after = pct(b.crit) + (def.status ? ' • ' + pct(b.statusChance) : ''); icon = '★'; break;
  }
  if (level === 4) {
    title = `★ EVOLVE: ${title}`;
    line = 'EVO Lv.5';
  }
  return { type: 'upgrade', kind, title, line, before, after, from: level, to: level + 1, icon };
}

const RARITY_BASE: Record<string, number> = { common: 46, rare: 34, epic: 18, legendary: 8, mythic: 3 };

function pickSwaps(eng: Engine, n: number): WeaponDef[] {
  const pool = WEAPONS.filter((w) => w.id !== eng.weapon.def.id && (w.minLevel ?? 1) <= eng.level);
  const out: WeaponDef[] = [];
  const stage = Math.min(2.8, (eng.level - 1) / 6);
  while (out.length < n && pool.length) {
    const weights = pool.map((w) => RARITY_BASE[w.rarity] * (w.weight ?? 1) * (1 + RARITY_ORDER.indexOf(w.rarity) * stage));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0), i = 0;
    for (; i < weights.length - 1; i++) { r -= weights[i]; if (r <= 0) break; }
    out.push(pool[i]);
    pool.splice(i, 1);
  }
  return out;
}

export function buildCards(eng: Engine): LevelCard[] {
  const w = eng.weapon;
  const kinds = availableKinds(w.def).slice().sort(() => Math.random() - 0.5);
  const openRelics = RELIC_IDS.filter((id) => getRelic(eng, id) < 5).sort(() => Math.random() - 0.5);
  const swaps = pickSwaps(eng, 1);
  const cards: LevelCard[] = [];
  const ocUnlocked = eng.overclock.unlocked;

  // 1. Always offer 1 weapon upgrade card (shows EVOLVE at Lv.4 -> Lv.5)
  cards.push(upgradeCard(w.def, w.upg, w.level, kinds[0]));

  // 2. Wave 8+: one gold/mythic stackable Overclock card for the equipped weapon
  if (ocUnlocked) cards.push(overclockCard(eng));

  // 3. Permanent stackable Relics (1 slot after Overclock unlocks, 2 before)
  const relicSlots = ocUnlocked ? 1 : 2;
  const nRelics = Math.min(relicSlots, openRelics.length);
  for (let i = 0; i < nRelics; i++) cards.push(relicCard(eng, openRelics[i]));

  // Fill any missing Relic slots with extra weapon upgrades
  for (let i = 1; cards.length < 3 && i < kinds.length; i++) {
    cards.push(upgradeCard(w.def, w.upg, w.level, kinds[i]));
  }

  // 4. Offer 1 weapon swap card keeping almost all your level!
  const newLevel = Math.max(1, w.level - 1);
  for (const s of swaps) cards.push({ type: 'swap', weapon: s, newLevel });
  return cards;
}

/** 3–4 distinct armory weapon offers (never duplicates the equipped weapon). */
export function pickArmoryOffers(eng: Engine, n = 4): WeaponDef[] {
  const excl = (w: WeaponDef) => w.id !== eng.weapon.def.id;
  const gate = Math.max(eng.level, eng.wave);
  let pool = WEAPONS.filter((w) => excl(w) && (w.minLevel ?? 1) <= gate);
  if (pool.length < 3) pool = WEAPONS.filter(excl);
  const out: WeaponDef[] = [];
  const stage = Math.min(2.8, (eng.level - 1) / 6);
  while (out.length < n && pool.length) {
    const weights = pool.map((w) => RARITY_BASE[w.rarity] * (w.weight ?? 1) * (1 + RARITY_ORDER.indexOf(w.rarity) * stage));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0), i = 0;
    for (; i < weights.length - 1; i++) { r -= weights[i]; if (r <= 0) break; }
    out.push(pool[i]);
    pool.splice(i, 1);
  }
  return out;
}

/** Armory modal offers: 3–4 distinct weapons, keeping the current weapon level exactly. */
export function buildArmoryCards(eng: Engine): LevelCard[] {
  const level = eng.weapon.level;
  return pickArmoryOffers(eng, 4).map((weapon) => ({ type: 'swap', weapon, newLevel: level }));
}

export function applyCard(eng: Engine, card: LevelCard) {
  const ocKind = getOverclockFromCard(card);
  if (ocKind) {
    applyOverclock(eng, ocKind);
    return;
  }
  const relicId = getRelicFromCard(card);
  if (relicId) {
    addRelic(eng, relicId);
    return;
  }
  const w = eng.weapon;
  if (card.type === 'upgrade') {
    const wasBelowEvo = w.level < 5;
    w.upg[card.kind]++; w.level++;
    eng.refreshStats();
    if (card.kind === 'reload') w.ammo = eng.ws.mag;
    const p = eng.p;
    if (wasBelowEvo && w.level >= 5) {
      eng.ring(p.x, p.y, '#ffd24a', 72, 0.55);
      eng.ring(p.x, p.y, '#2ff0c0', 46, 0.35);
      eng.spark(p.x, p.y - 6, '#ffd24a', 26, 155, 0.65, 2, true);
      eng.shake(4.5);
      eng.toast(`★ EVOLVED! ${w.def.name}`, 'تطور السلاح! +25% ضرر +1 ميزة', 'swap');
      sfx.play('levelup');
      sfx.play('swap');
    } else {
      eng.ring(p.x, p.y, '#ffe45a', 34, 0.35);
      eng.spark(p.x, p.y - 6, '#ffe45a', 12, 90, 0.5, 1, true);
      eng.toast(`${w.def.name}  Lv.${w.level}`, card.title, 'upgrade');
      sfx.play('pickup', 1.4); sfx.play('heal');
    }
  } else {
    setWeapon(eng, makeWeapon(card.weapon, card.newLevel));
  }
}

// ── geometry helpers ─────────────────────────────────────────────────────────
export function muzzlePos(eng: Engine) {
  const p = eng.p, a = eng.aimCur;
  const sprite = getWeaponSprite(eng.weapon.def);
  const kick = eng.weapon.kick;
  if (sprite.anchored) {
    // The renderer rotates around gripX/gripY.  Rotate the native muzzle
    // offset as well, including its vertical component, so flashes and shells
    // stay on the barrel tip at every aim angle.
    const d = 3 + sprite.muzzle - kick;
    const dy = sprite.muzzleY - sprite.gripY;
    return {
      x: p.x + Math.cos(a) * d - Math.sin(a) * dy,
      y: p.y + 1 + Math.sin(a) * d + Math.cos(a) * dy,
    };
  }
  const d = 3 + sprite.muzzle - kick;
  return { x: p.x + Math.cos(a) * d, y: p.y + 1 + Math.sin(a) * d };
}

function mk(eng: Engine, x: number, y: number, ang: number, speed: number, o: Partial<Bullet>): Bullet {
  const ws = eng.ws, def = eng.weapon.def;
  const kind = o.kind ?? 'bullet';
  const ocSuper = eng.overclock.super;
  // Overclock SUPER: explosive super-rounds on real projectiles (explicit grenade aoe in `o` still wins)
  const superAoe = ocSuper > 0 && (kind === 'bullet' || kind === 'boomerang') ? 24 + 9 * ocSuper : 0;
  // WeaponDef.radius is the existing data-contract AoE field.  Honour it for
  // ordinary bullet projectiles so the assault/GL hybrid explodes every shot;
  // explicit projectile aoe values in `o` still take precedence below.
  const weaponAoe = kind === 'bullet' && def.archetype === 'bullet' ? def.radius ?? 0 : 0;
  const aoe = Math.max(superAoe, weaponAoe);
  return {
    x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r: 2,
    dmg: ws.damage * feverDmgMult(eng),
    life: 1, maxLife: 1, pierce: 0, hit: [],
    color: px(def.color), kind: 'bullet',
    crit: Math.min(0.95, ws.crit + feverCritAdd(eng)),
    critMult: ws.critMult, knock: ws.knock, status: def.status,
    statusChance: ws.statusChance, aoe, ox: x, oy: y, ret: false, speed, grow: 0, tx: 0, ty: 0, spin: 0, trail: 0, maxDist: 0, size: 2, ...o,
  };
}

function flash(eng: Engine, m: { x: number; y: number }) {
  const def = eng.weapon.def;
  const col = css(def.color);
  const ocT = overclockTier(eng.overclock);
  eng.weapon.flash = 0.08 + (ocT > 0 ? 0.02 : 0);
  eng.spark(m.x, m.y, col, 4, 95, 0.14, 2, true);
  eng.spark(m.x, m.y, '#ffffff', 2, 65, 0.09, 1, true);
  if (ocT > 0) {
    const n = Math.min(10, 2 + ocT);
    eng.spark(m.x, m.y, '#ffd24a', n, 135, 0.2, 2, true);
    eng.spark(m.x, m.y, '#ff3b4a', Math.max(2, n - 2), 110, 0.16, 1, true);
  }
}

function shoot(eng: Engine, n: number, tight: boolean) {
  const ws = eng.ws, def = eng.weapon.def, a = eng.aimCur, m = eng.muzzle();
  const spread = tight ? 0 : ((ws.spread || def.spread || 0) * Math.PI) / 180;
  const shot = def.archetype === 'shotgun';
  const heavy = !shot && def.damage >= 28;
  // A zero spread must be truly straight.  For non-zero single-shot spread,
  // use a smaller jitter than the multi-projectile cone.
  const jitter = spread > 0 ? Math.min(0.04, spread * 0.25) : 0;
  for (let i = 0; i < n; i++) {
    const off = n > 1
      ? (i / (n - 1) - 0.5) * spread + (Math.random() - 0.5) * spread * 0.3
      : (Math.random() - 0.5) * jitter;
    const sp = ws.speed * (shot ? 0.86 + Math.random() * 0.28 : 1);
    eng.bullets.push(mk(eng, m.x, m.y, a + off, sp, { life: ws.range / sp, maxLife: ws.range / sp, pierce: ws.pierce, r: heavy ? 3 : 2, size: heavy ? 4 : shot ? 2 : 3 }));
  }
  flash(eng, m);
  eng.casing(m.x, m.y, a);
  if (heavy) eng.shake(1.8);
  const recoil = shot ? 26 : heavy ? Math.min(22, 5 + def.damage * 0.06) : 5;
  eng.p.vx -= Math.cos(a) * recoil; eng.p.vy -= Math.sin(a) * recoil;
  eng.weapon.kick = shot ? 6 : heavy ? Math.min(10, 5 + def.damage * 0.025) : 3;
}

function segDist(px0: number, py0: number, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  let t = ((px0 - x0) * dx + (py0 - y0) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px0 - (x0 + dx * t), py0 - (y0 + dy * t));
}

function beam(eng: Engine, ang: number) {
  const ws = eng.ws, def = eng.weapon.def, m = eng.muzzle();
  const ex = m.x + Math.cos(ang) * ws.range, ey = m.y + Math.sin(ang) * ws.range;
  const dmg = ws.damage * feverDmgMult(eng);
  const crit = Math.min(0.95, ws.crit + feverCritAdd(eng));
  for (const e of eng.enemies) {
    if (e.dead) continue;
    if (Math.abs(e.x - m.x) > ws.range + 30 || Math.abs(e.y - m.y) > ws.range + 30) continue;
    if (segDist(e.x, e.y, m.x, m.y, ex, ey) <= e.r + 4) hitEnemy(eng, e, dmg, crit, ws.critMult, ws.knock, ang, def.status, ws.statusChance);
  }
  for (const rv of eng.rivals) {
    if (rv && rv.hasSpawned && !rv.dead && segDist(rv.x, rv.y, m.x, m.y, ex, ey) <= rv.r + 4) {
      const isCrit = Math.random() < crit;
      eng.hitRivalByPlayer(dmg * (isCrit ? ws.critMult : 1), m.x, m.y, 'beam', isCrit, ws.knock, rv);
    }
  }
  hitLootBugSeg(eng, m.x, m.y, ex, ey, 5, dmg);
  eng.ebullets = eng.ebullets.filter((b) => segDist(b.x, b.y, m.x, m.y, ex, ey) > 6);
  for (const c of eng.crates) if (segDist(c.x, c.y, m.x, m.y, ex, ey) <= c.r + 3) eng.damageCrates(c.x, c.y, 2, 1);
  eng.beams.push({ pts: [m.x, m.y, ex, ey], t: 0.17, max: 0.17, color: px(def.color), w: 5, kind: 'laser' });
  eng.spark(ex, ey, css(def.color), 6, 80, 0.3, 1, true);
}

function chain(eng: Engine) {
  const ws = eng.ws, def = eng.weapon.def, a = eng.aimCur, m = eng.muzzle();
  const dmg0 = ws.damage * feverDmgMult(eng);
  const crit = Math.min(0.95, ws.crit + feverCritAdd(eng));
  let best: Enemy | null = null, bs = 1e9;
  for (const e of eng.enemies) {
    if (e.dead) continue;
    const dx = e.x - m.x, dy = e.y - m.y, d = Math.hypot(dx, dy);
    if (d > ws.range + e.r) continue;
    let da = Math.atan2(dy, dx) - a;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da > 0.65) continue;
    const s = d * (1 + da * 2.2);
    if (s < bs) { bs = s; best = e; }
  }
  const pts: number[] = [];
  const zig = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 14));
    let px0 = x0, py0 = y0;
    for (let i = 1; i <= n; i++) {
      const t = i / n, jx = i === n ? 0 : (Math.random() - 0.5) * 9, jy = i === n ? 0 : (Math.random() - 0.5) * 9;
      const nx = x0 + (x1 - x0) * t + jx, ny = y0 + (y1 - y0) * t + jy;
      pts.push(px0, py0, nx, ny); px0 = nx; py0 = ny;
    }
  };
  // Shinobi Rivals are also valid arc-lightning anchors (best-scoring one starts the arc)
  let rv: (typeof eng.rivals)[number] | null = null;
  let rvScore = 1e9;
  for (const cand of eng.rivals) {
    if (!cand || !cand.hasSpawned || cand.dead) continue;
    const dx = cand.x - m.x, dy = cand.y - m.y, d = Math.hypot(dx, dy);
    if (d > ws.range + cand.r) continue;
    let da = Math.atan2(dy, dx) - a;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da > 0.65) continue;
    const s = d * (1 + da * 2.2) * 0.92;
    if (s < rvScore) { rvScore = s; rv = cand; }
  }
  const startOnRival = rvScore < bs && !!rv;
  if (!best && !startOnRival) {
    const ex = m.x + Math.cos(a) * ws.range * 0.8, ey = m.y + Math.sin(a) * ws.range * 0.8;
    zig(m.x, m.y, ex, ey);
    hitLootBugSeg(eng, m.x, m.y, ex, ey, 8, dmg0);
  } else {
    const hit = new Set<number>();
    let cur: Enemy | null = startOnRival ? null : best, cx = m.x, cy = m.y, dmg = dmg0;
    if (startOnRival && rv) {
      zig(cx, cy, rv.x, rv.y);
      const isCrit = Math.random() < crit;
      const dealt = eng.hitRivalByPlayer(dmg * (isCrit ? ws.critMult : 1), cx, cy, 'chain', isCrit, ws.knock, rv);
      cx = rv.x; cy = rv.y; dmg *= 0.85;
      if (dealt > 0) {
        let nxt: Enemy | null = null, nd = 96;
        for (const o of eng.queryEnemies(cx, cy, 96)) {
          if (o.dead) continue;
          const d = Math.hypot(o.x - cx, o.y - cy);
          if (d < nd) { nd = d; nxt = o; }
        }
        cur = nxt;
      } else cur = best;
    }
    for (let j = 0; j <= ws.chain && cur; j++) {
      zig(cx, cy, cur.x, cur.y);
      hit.add(cur.id);
      hitEnemy(eng, cur, dmg, crit, ws.critMult, ws.knock, Math.atan2(cur.y - cy, cur.x - cx), def.status, ws.statusChance);
      eng.spark(cur.x, cur.y, css(def.color), 4, 70, 0.2, 1, true);
      cx = cur.x; cy = cur.y; dmg *= 0.85;
      let nxt: Enemy | null = null, nd = 96;
      for (const o of eng.queryEnemies(cx, cy, 96)) {
        if (hit.has(o.id)) continue;
        const d = Math.hypot(o.x - cx, o.y - cy);
        if (d < nd) { nd = d; nxt = o; }
      }
      cur = nxt;
    }
  }
  eng.beams.push({ pts, t: 0.13, max: 0.13, color: px(def.color), w: 1, kind: 'bolt' });
  flash(eng, m);
}

function melee(eng: Engine) {
  const ws = eng.ws, def = eng.weapon.def, a = eng.aimCur, p = eng.p;
  const half = (ws.spread * Math.PI) / 360, ox = p.x, oy = p.y + 1;
  const dmg = ws.damage * feverDmgMult(eng);
  const crit = Math.min(0.95, ws.crit + feverCritAdd(eng));
  eng.slashes.push({ x: ox, y: oy, ang: a, arc: half * 2, r: ws.range, t: 0.18, max: 0.18, color: px(def.color) });
  p.vx += Math.cos(a) * 85; p.vy += Math.sin(a) * 85;
  eng.weapon.kick = -5;
  for (const e of eng.queryEnemies(ox, oy, ws.range + 4)) {
    const dx = e.x - ox, dy = e.y - oy, d = Math.hypot(dx, dy) || 1;
    let da = Math.atan2(dy, dx) - a;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da <= half + Math.atan2(e.r, d)) hitEnemy(eng, e, dmg, crit, ws.critMult, ws.knock, Math.atan2(dy, dx), def.status, ws.statusChance);
  }
  for (const rvM of eng.rivals) {
    if (!rvM || !rvM.hasSpawned || rvM.dead) continue;
    const dx = rvM.x - ox, dy = rvM.y - oy, d = Math.hypot(dx, dy) || 1;
    let da = Math.atan2(dy, dx) - a;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (d <= ws.range + rvM.r && da <= half + Math.atan2(rvM.r, d)) {
      const isCrit = Math.random() < crit;
      eng.hitRivalByPlayer(dmg * (isCrit ? ws.critMult : 1), ox, oy, 'melee', isCrit, ws.knock, rvM);
    }
  }
  hitLootBugAt(eng, ox + Math.cos(a) * ws.range * 0.65, oy + Math.sin(a) * ws.range * 0.65, ws.range * 0.55, dmg, a);
  let deflected = 0;
  eng.ebullets = eng.ebullets.filter((b) => {
    const dx = b.x - ox, dy = b.y - oy, d = Math.hypot(dx, dy);
    if (d > ws.range + 10) return true;
    let da = Math.atan2(dy, dx) - a;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da > half + 0.2) return true;
    eng.spark(b.x, b.y, '#ffffff', 4, 80, 0.2, 1, true); deflected++;
    return false;
  });
  if (deflected) { eng.addFloater(p.x, p.y - 18, 'PARRY', '#9fe8ff', false); sfx.play('crit'); }
  eng.damageCrates(ox + Math.cos(a) * ws.range * 0.6, oy + Math.sin(a) * ws.range * 0.6, ws.range * 0.45, 1);
}

function trigger(eng: Engine) {
  const w = eng.weapon, ws = eng.ws, def = w.def, a = eng.aimCur, m = eng.muzzle(), p = eng.p;
  switch (def.archetype) {
    case 'bullet': shoot(eng, ws.pellets, false); sfx.play('shot_bullet'); break;
    case 'shotgun': shoot(eng, ws.pellets, false); eng.shake(1.8); sfx.play('shot_shotgun'); break;
    case 'burst': shoot(eng, 1, true); w.burstLeft = ws.burst - 1; w.burstT = 0.065; sfx.play('shot_burst'); break;
    case 'melee_arc': melee(eng); sfx.play('shot_melee'); break;
    case 'boomerang': {
      const n = ws.pellets;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 0.3;
        eng.bullets.push(mk(eng, m.x, m.y, a + off, ws.speed, { kind: 'boomerang', r: 6, size: 8, life: 7, maxLife: 7, pierce: 999, maxDist: ws.range }));
      }
      w.kick = 3; flash(eng, m); sfx.play('shot_boomerang'); break;
    }
    case 'laser': {
      const n = ws.pellets;
      for (let i = 0; i < n; i++) beam(eng, a + (i - (n - 1) / 2) * 0.13);
      eng.shake(2.4); w.kick = 7; p.vx -= Math.cos(a) * 40; p.vy -= Math.sin(a) * 40;
      flash(eng, m); sfx.play('shot_laser'); break;
    }
    case 'lob_aoe': {
      const dist = Math.max(56, Math.min(ws.range, eng.aimDist));
      const t = dist / ws.speed;
      eng.bullets.push(mk(eng, m.x, m.y, a, ws.speed, { kind: 'grenade', r: 3, size: 4, life: t, maxLife: t, aoe: ws.radius, tx: m.x + Math.cos(a) * dist, ty: m.y + Math.sin(a) * dist }));
      w.kick = 4; flash(eng, m); sfx.play('shot_lob'); break;
    }
    case 'chain_lightning': chain(eng); sfx.play('shot_chain'); break;
    case 'orbit': eng.orbitT = 0.5; sfx.play('shot_orbit'); break;
    case 'mine': {
      const n = ws.count;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 0.7, d = 22 + i * 3;
        eng.mines.push({ x: p.x + Math.cos(a + off) * d, y: p.y + 4 + Math.sin(a + off) * d, arm: 0.45, life: 14, dmg: ws.damage * feverDmgMult(eng), radius: ws.radius, crit: Math.min(0.95, ws.crit + feverCritAdd(eng)), critMult: ws.critMult, knock: ws.knock, status: def.status, statusChance: ws.statusChance, blink: 0 });
      }
      while (eng.mines.length > 14) eng.mines.shift();
      w.kick = 2; sfx.play('shot_mine'); break;
    }
    case 'flamethrower': {
      const sp = ws.speed * (0.85 + Math.random() * 0.3), off = (Math.random() - 0.5) * 0.3;
      const life = ws.range / ws.speed;
      eng.bullets.push(mk(eng, m.x, m.y, a + off, sp, { kind: 'flame', r: 3, size: 3, life, maxLife: life, pierce: 999, grow: 18 / life * 0.5 }));
      w.flash = 0.05; w.kick = 1; p.vx -= Math.cos(a) * 2; p.vy -= Math.sin(a) * 2; sfx.play('shot_flame'); break;
    }
    case 'drone_summon': {
      for (const d of eng.drones) {
        const off = (Math.random() - 0.5) * 0.08, sp = 380, life = ws.range / sp;
        eng.bullets.push(mk(eng, d.x, d.y, a + off, sp, { kind: 'drone', r: 2, size: 2, life, maxLife: life, pierce: ws.pierce }));
        d.kick = 3;
        eng.spark(d.x, d.y, css(def.color), 2, 50, 0.1, 1, true);
      }
      w.flash = 0.05; sfx.play('shot_drone'); break;
    }
  }
}

function startReload(eng: Engine) {
  const w = eng.weapon;
  if (w.reloadT > 0) return;
  w.reloadT = w.reloadMax = eng.ws.reload;
  sfx.play('reload');
}

export function updateWeapon(eng: Engine, dt: number, firing: boolean) {
  const w = eng.weapon, ws = eng.ws, def = w.def;
  const cdRate = isFever(eng) ? 1.35 : 1;
  w.cd = Math.max(-dt, w.cd - dt * cdRate);
  w.kick = w.kick > 0 ? Math.max(0, w.kick - dt * 40) : Math.min(0, w.kick + dt * 40);
  w.flash = Math.max(0, w.flash - dt);
  if (firing) w.idle = 0; else w.idle += dt;
  if (def.ammoMode === 'ammo') {
    if (w.reloadT > 0) { w.reloadT -= dt * (isFever(eng) ? 1.25 : 1); if (w.reloadT <= 0) { w.reloadT = 0; w.ammo = ws.mag; } }
    else if (w.ammo <= 0) startReload(eng);
    else if (w.idle > 1.8 && w.ammo < ws.mag) startReload(eng);
  } else if (def.ammoMode === 'heat') {
    if (w.overheat > 0) { w.overheat -= dt; w.heat = Math.max(0, w.heat - dt * 1.15); if (w.overheat <= 0) { w.overheat = 0; w.heat = 0; } }
    else w.heat = Math.max(0, w.heat - ws.cool * dt * (w.idle > 0.15 ? 1 : 0.25));
  }
  if (w.burstLeft > 0) {
    w.burstT -= dt;
    if (w.burstT <= 0) { w.burstLeft--; w.burstT = 0.065; shoot(eng, 1, true); sfx.play('shot_burst'); }
  }
  const blocked = w.reloadT > 0 || w.overheat > 0 || (def.ammoMode === 'ammo' && w.ammo <= 0);
  if (!firing) return;
  if (blocked) {
    if (w.cd <= 0) { w.cd = 0.3; if (w.overheat > 0) sfx.play('empty'); }
    return;
  }
  let guard = 0;
  while (w.cd <= 0 && guard++ < 3) {
    trigger(eng);
    w.cd += 1 / ws.rate;
    if (def.ammoMode === 'ammo') {
      w.ammo = Math.max(0, w.ammo - (def.archetype === 'burst' ? ws.burst : 1));
      if (w.ammo <= 0) { startReload(eng); break; }
    } else if (def.ammoMode === 'heat') {
      w.heat += ws.heat;
      if (w.heat >= 1) {
        w.heat = 1; w.overheat = 0.9;
        eng.toast('OVERHEAT!', 'venting…', 'warn'); sfx.play('empty');
        eng.spark(eng.p.x, eng.p.y - 8, '#ffb347', 10, 80, 0.5, 1, true);
        break;
      }
    }
  }
}

// ── persistent weapon systems: orbit blades, drones, mines, turrets, decoy ───
export function updateWeaponSystems(eng: Engine, dt: number) {
  const w = eng.weapon, ws = eng.ws, def = w.def, p = eng.p;
  if (def.archetype === 'drone_summon') {
    while (eng.drones.length < ws.count) eng.drones.push({ x: p.x, y: p.y - 10, ang: 0, kick: 0, bob: Math.random() * 6 });
    while (eng.drones.length > ws.count) eng.drones.pop();
    const n = eng.drones.length;
    eng.drones.forEach((d, i) => {
      const a = eng.anim * 1.7 + (i * Math.PI * 2) / n;
      const tx = p.x + Math.cos(a) * 26 + Math.cos(eng.aimCur) * 8, ty = p.y - 14 + Math.sin(a) * 11 + Math.sin(eng.aimCur) * 5 + Math.sin(eng.anim * 4 + d.bob) * 1.5;
      const k = Math.min(1, dt * 9);
      d.x += (tx - d.x) * k; d.y += (ty - d.y) * k; d.kick = Math.max(0, d.kick - dt * 20); d.ang = eng.aimCur;
    });
  } else eng.drones.length = 0;

  eng.orbitT = Math.max(0, eng.orbitT - dt);
  if (def.archetype === 'orbit') {
    const active = eng.orbitT > 0;
    eng.orbitR += ((active ? ws.radius : 16) - eng.orbitR) * Math.min(1, dt * (active ? 10 : 6));
    eng.orbitAng += dt * (active ? 7 : 3);
    if (active) {
      const n = ws.count;
      const dmg = ws.damage * feverDmgMult(eng);
      const crit = Math.min(0.95, ws.crit + feverCritAdd(eng));
      for (let i = 0; i < n; i++) {
        const a = eng.orbitAng + (i * Math.PI * 2) / n;
        const bx = p.x + Math.cos(a) * eng.orbitR, by = p.y + 2 + Math.sin(a) * eng.orbitR * 0.92;
        for (const e of eng.queryEnemies(bx, by, 9)) {
          if (e.orbitCD > 0) continue;
          e.orbitCD = 0.85 / ws.rate;
          hitEnemy(eng, e, dmg, crit, ws.critMult, ws.knock, Math.atan2(e.y - p.y, e.x - p.x), def.status, ws.statusChance);
          eng.spark(bx, by, css(def.color), 3, 70, 0.2, 1, true);
        }
        hitLootBugAt(eng, bx, by, 9, dmg * 0.7, a);
        for (const rvO of eng.rivals) {
          if (!rvO || !rvO.hasSpawned || rvO.dead || rvO.orbitCD > 0) continue;
          if (Math.hypot(rvO.x - bx, rvO.y - by) <= 9 + rvO.r) {
            rvO.orbitCD = 0.35;
            const isCrit = Math.random() < crit;
            eng.hitRivalByPlayer(dmg * (isCrit ? ws.critMult : 1), bx, by, 'orbit', isCrit, ws.knock, rvO);
          }
        }
        eng.ebullets = eng.ebullets.filter((b) => {
          if (Math.hypot(b.x - bx, b.y - by) > 10) return true;
          eng.spark(b.x, b.y, '#ffffff', 3, 60, 0.15, 1, true); return false;
        });
        for (const c of eng.crates) if (Math.hypot(c.x - bx, c.y - by) < c.r + 6) eng.damageCrates(c.x, c.y, 2, 1);
      }
    }
  } else eng.orbitR = 14;

  for (const m of eng.mines) {
    m.arm -= dt; m.life -= dt; m.blink += dt;
    let boom = m.life <= 0;
    if (!boom && m.arm <= 0 && eng.queryEnemies(m.x, m.y, 20).length) boom = true;
    if (boom) {
      m.life = -1;
      explode(eng, m.x, m.y, m.radius, m.dmg, 'p', { crit: m.crit, critMult: m.critMult, knock: m.knock, status: m.status, chance: m.statusChance });
    }
  }
  if (eng.mines.some((m) => m.life < 0)) eng.mines = eng.mines.filter((m) => m.life >= 0);

  for (const t of eng.turrets) {
    t.t -= dt; t.cd -= dt;
    let best: Enemy | null = null, bd = 200;
    for (const e of eng.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - t.x, e.y - t.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) {
      t.ang = Math.atan2(best.y - t.y, best.x - t.x);
      if (t.cd <= 0) {
        t.cd = 0.2;
        eng.bullets.push(mk(eng, t.x + Math.cos(t.ang) * 8, t.y - 4 + Math.sin(t.ang) * 8, t.ang, 400, { kind: 'turret', dmg: t.dmg, life: 0.6, maxLife: 0.6, crit: 0.05, color: 0x5fe3ff, status: undefined, knock: 14 }));
        eng.spark(t.x + Math.cos(t.ang) * 9, t.y - 4 + Math.sin(t.ang) * 9, '#5fe3ff', 2, 50, 0.1, 1, true);
        sfx.play('shot_drone');
      }
    }
    if (t.t <= 0) eng.spark(t.x, t.y, '#5fe3ff', 14, 100, 0.5, 2, true);
  }
  if (eng.turrets.some((t) => t.t <= 0)) eng.turrets = eng.turrets.filter((t) => t.t > 0);

  if (eng.decoy) {
    eng.decoy.t -= dt;
    if (eng.decoy.t <= 0) {
      explode(eng, eng.decoy.x, eng.decoy.y, 70, eng.decoy.hp, 'p', { color: '#5fe3ff' });
      eng.decoy = null;
    }
  }
}

export { damageEnemy };
