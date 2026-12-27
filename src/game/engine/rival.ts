// ─────────────────────────────────────────────────────────────────────────────
// Round 2/3 — Shinobi Rivals: up to 3 competitive AI heroes running
// concurrently in the same match. Each loots, contests Supply Drops + the
// Golden Loot Bug, hunts enemies, duels the player and the other rivals,
// dies and respawns stronger on its own timer. Uses real HEROES / WEAPONS
// data and the 10 ability archetypes. Also provides shared enemy targeting
// (`nearestTarget`, evaluating player/decoy AND every living rival) and boss
// focus tracking (`noteEnemyHit`).
// ─────────────────────────────────────────────────────────────────────────────
import type { AbilityDef, AbilityArchetype, HeroDef, WeaponArchetype, WeaponDef } from '../types';
import { HEROES, WEAPONS, getWeapon, starterWeapon } from '../data/autoLoader';
import { getSpriteSet, type SpriteSet } from '../pixel/composer';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import type { Enemy, Pickup, WStats, WeaponState } from './entities';
import { addDecal, addGem, addPickup, damageEnemy, getJuice, hitLootBugAt } from './combat';
import { computeStats, makeWeapon } from './weaponLogic';

export type RivalState = 'loot' | 'hunt' | 'contest' | 'duel' | 'retreat';
export type RivalKillBy = 'player' | 'enemy' | 'rival';

export const MAX_RIVALS = 3;
export const RIVAL_DUEL_RANGE = 172;
export const RIVAL_RESPAWN_MIN = 14;
export const RIVAL_RESPAWN_MAX = 18;
/** Staggered first spawns (~4s / ~10s / ~16s), one per slot. */
export const RIVAL_INITIAL_SPAWNS = [3.8, 10, 16];
export const RIVAL_COLOR = '#ff4f8a';
const RIVAL_CRIMSON = '#ff2a55';
const RIVAL_MAGENTA = 0xff4f8a;
const RIVAL_HOT = 0xff2a55;
/** Per-slot badge/ring identities: R1 crimson, R2 violet, R3 amber. */
export const RIVAL_SLOT_COLORS: { css: string; hex: number; light: string }[] = [
  { css: '#ff3b5c', hex: 0xff3b5c, light: '#ff8aa0' },
  { css: '#b84cff', hex: 0xb84cff, light: '#d8a8ff' },
  { css: '#ff9a2e', hex: 0xff9a2e, light: '#ffc46a' },
];
/** Rival burst damage vs the player (fair 3-rival balance) + slower PvP fire. */
const PVP_PLAYER_DMG = 0.42;
const PVP_PLAYER_RATE_SLOW = 1.3;

const RIVAL_HP_MULT = 1.8;
const RIVAL_DMG_STEP = 0.15;
const RIVAL_WAVE_HP = 0.08;
const RIVAL_CYCLE_HP = 0.06;
const RIVAL_BASE_DPS = 14.5;
const RIVAL_WAVE_DPS = 0.10;
const RIVAL_CYCLE_DPS = 0.18;
const RIVAL_DPS_CAP = 4.2;
const RIVAL_LEVEL_HP = 0.06;
const RIVAL_LEVEL_DMG = 0.04;
const RIVAL_WEAPON_DMG = 0.05;
const RIVAL_CLAIM_HEAL = 0.35;
const RIVAL_CLAIM_SHIELD = 30;
const RIVAL_BUG_CAPTURE = 1.9;
const RIVAL_LOOT_MAGNET_MULT = 2.0;
const RIVAL_MAGNET_BUFF = 150;
const RIVAL_JACKPOT_HEAL = 0.18;

export interface RivalProj {
  x: number; y: number; vx: number; vy: number; r: number; dmg: number;
  life: number; maxLife: number; color: number; kind: 'orb' | 'shard' | 'flame' | 'lob';
  aoe: number; pierce: number; hitP: boolean; hitE: number[]; spin: number;
}
export interface RivalSlash { x: number; y: number; ang: number; arc: number; r: number; t: number; max: number; }
export interface RivalMine { x: number; y: number; arm: number; life: number; dmg: number; radius: number; blink: number; }
export interface RivalTurret { x: number; y: number; t: number; cd: number; ang: number; dmg: number; }
export interface RivalDecoy { x: number; y: number; t: number; max: number; hp: number; r: number; flash: number; owner?: Rival }
export interface RivalMeteor { x: number; y: number; r: number; t: number; delay: number; dmg: number; }

export interface Rival {
  id: number; slot: number; colorCss: string; colorHex: number; colorLight: string;
  hero: HeroDef; sp: SpriteSet;
  x: number; y: number; vx: number; vy: number; r: number; face: 1 | -1;
  hp: number; maxHp: number; shield: number; maxShield: number;
  level: number; xp: number; xpToNext: number; coins: number; kills: number;
  weapon: WeaponState; ws: WStats; weaponLevel: number;
  mode: RivalState; aimAng: number; anim: number; flash: number; squash: number; inv: number;
  rageT: number; magnetT: number; retreatT: number; strafeDir: 1 | -1; strafeT: number;
  wave: number; cycle: number; res: number;
  threatDps: number; attackRate: number; moveSpeed: number; abilityMax: number;
  attackCD: number; abilityCD: number;
  castKind: AbilityArchetype | ''; castT: number; castTMax: number;
  castX: number; castY: number; castDx: number; castDy: number;
  dashT: number; dashDx: number; dashDy: number; dashDmg: number; dashHitP: boolean; dashHitE: number[]; dashHitR: number[];
  captureProg: number; wasContested: boolean;
  lootAtkCD: number; clashCD: number; crateCD: number; aggroT: number; calmT: number;
  sawCD: number; orbitCD: number;
  ownOrbitAng: number; ownOrbitPCD: number; ownOrbitECD: number;
  projs: RivalProj[]; slashes: RivalSlash[]; mines: RivalMine[]; turrets: RivalTurret[]; meteors: RivalMeteor[];
  decoy: RivalDecoy | null;
  dead: boolean; hasSpawned: boolean; respawnT: number;
}

const ARCH_MULT: Record<WeaponArchetype, number> = {
  bullet: 1.0, shotgun: 1.0, burst: 1.0, melee_arc: 1.25, boomerang: 1.1, laser: 1.0,
  lob_aoe: 1.15, chain_lightning: 1.15, orbit: 1.0, mine: 1.3, flamethrower: 0.9, drone_summon: 1.0,
};
const CAST_TIME: Record<AbilityArchetype, number> = {
  dash: 0.34, nova_blast: 0.45, shield: 0.25, heal: 0.3, time_slow: 0.35,
  turret: 0.35, rage_buff: 0.25, magnet_xp: 0.2, decoy: 0.3, meteor_rain: 0.6,
};
const ATTACK_SFX: Partial<Record<WeaponArchetype, 'shot_bullet' | 'shot_shotgun' | 'shot_burst' | 'shot_melee' | 'shot_boomerang' | 'shot_laser' | 'shot_lob' | 'shot_chain' | 'shot_flame' | 'shot_drone'>> = {
  bullet: 'shot_bullet', shotgun: 'shot_shotgun', burst: 'shot_burst', melee_arc: 'shot_melee', boomerang: 'shot_boomerang',
  laser: 'shot_laser', lob_aoe: 'shot_lob', chain_lightning: 'shot_chain', flamethrower: 'shot_flame', drone_summon: 'shot_drone',
};

export const rivalXpNeed = (lv: number) => Math.round(6 + lv * 4.5 + lv * lv * 0.55);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function attackRateFor(def: WeaponDef, ws: WStats): number {
  switch (def.archetype) {
    case 'bullet': return clamp(ws.rate * 0.62, 0.9, 4.4);
    case 'shotgun': return clamp(ws.rate * 0.85, 1.2, 2.4);
    case 'melee_arc': return clamp(ws.rate * 0.8, 1.1, 2.4);
    case 'lob_aoe': return clamp(ws.rate * 0.75, 0.9, 1.8);
    case 'laser': return clamp(ws.rate * 0.7, 0.9, 2.2);
    case 'flamethrower': return clamp(ws.rate * 0.35, 3.2, 6);
    case 'chain_lightning': return clamp(ws.rate * 0.45, 1.8, 3.4);
    case 'orbit': return 1;
    case 'mine': return 1.3;
    case 'drone_summon': return 2.6;
    case 'boomerang': return 1.4;
    case 'burst': return 2.8;
  }
}

/** Recompute rival combat stats from hero + weapon + level/respawn scaling. */
export function recalcRival(r: Rival) {
  const mods = r.hero.passive.mods;
  const waveScale = Math.min(RIVAL_DPS_CAP, (1 + RIVAL_WAVE_DPS * (r.wave - 1)) * (1 + RIVAL_CYCLE_DPS * r.cycle));
  r.threatDps = RIVAL_BASE_DPS * waveScale
    * (1 + RIVAL_DMG_STEP * r.res)
    * (1 + RIVAL_LEVEL_DMG * (r.level - 1))
    * (1 + RIVAL_WEAPON_DMG * Math.max(0, r.weaponLevel - 1 - r.res))
    * (r.rageT > 0 ? 1.28 : 1);
  r.ws = computeStats(r.weapon.def, r.weapon.upg, { dmg: 1, rate: 1, crit: 0 });
  r.attackRate = attackRateFor(r.weapon.def, r.ws);
  r.moveSpeed = (r.hero.stats?.speed ?? 100) * (1 + (mods.speed ?? 0)) * 0.95;
}

function pickRivalHero(eng: Engine, avoidIds: Set<string>): HeroDef {
  const pool = HEROES.length > 0 ? HEROES : [];
  if (pool.length === 0) return eng.hero;
  const fresh = pool.filter((h) => !avoidIds.has(h.id));
  if (fresh.length > 0) return fresh[Math.floor(Math.random() * fresh.length)];
  const notPlayer = pool.filter((h) => h.id !== eng.hero.id);
  if (notPlayer.length > 0) return notPlayer[Math.floor(Math.random() * notPlayer.length)];
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Hero ids the next spawn must avoid: the player + every other living rival (distinct roster). */
function rivalHeroAvoid(eng: Engine, self?: Rival): Set<string> {
  const used = new Set<string>([eng.hero.id]);
  for (const o of eng.rivals) {
    if (o && o !== self && o.hasSpawned && !o.dead) used.add(o.hero.id);
  }
  return used;
}

function pickRivalWeapon(hero: HeroDef, weaponLevel: number): WeaponDef {
  const pool = WEAPONS.filter((w) => (w.minLevel ?? 1) <= Math.max(2, weaponLevel + 1));
  const start = hero.startWeapon ? getWeapon(hero.startWeapon) : undefined;
  if (start && (pool.length === 0 || Math.random() < 0.45)) return start;
  if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
  return start ?? starterWeapon();
}

function spawnSpot(eng: Engine, slot: number): { x: number; y: number } {
  const p = eng.p, S = eng.size;
  // Each slot enters from a different arena edge sector, never on top of the player.
  const baseAng = slot * ((Math.PI * 2) / 3) + 0.6;
  for (let i = 0; i < 26; i++) {
    const a = baseAng + (Math.random() - 0.5) * 1.5, d = 200 + Math.random() * 110;
    const x = clamp(p.x + Math.cos(a) * d, 46, S - 46), y = clamp(p.y + Math.sin(a) * d, 46, S - 46);
    if (Math.hypot(x - p.x, y - p.y) < 180) continue;
    if (eng.hitsObstacle(x, y, 16)) continue;
    let bad = false;
    for (const o of eng.rivals) {
      if (o && o.hasSpawned && !o.dead && Math.hypot(x - o.x, y - o.y) < 120) { bad = true; break; }
    }
    if (bad) continue;
    return { x, y };
  }
  const a = baseAng + Math.PI;
  return { x: clamp(p.x + Math.cos(a) * 280, 46, S - 46), y: clamp(p.y + Math.sin(a) * 280, 46, S - 46) };
}

/** Spawn a fresh rival for `slot`, scaled to the current wave, cycle and its own respawn count. */
export function spawnRival(eng: Engine, slot: number, res: number): Rival {
  const hero = pickRivalHero(eng, rivalHeroAvoid(eng));
  const wave = Math.max(1, eng.wave), cycle = Math.max(0, eng.cycle), r0 = Math.max(0, res);
  const weaponLevel = 1 + r0;
  const def = pickRivalWeapon(hero, weaponLevel);
  const weapon = makeWeapon(def, weaponLevel);
  const sp = getSpriteSet(hero.sprite);
  const pos = spawnSpot(eng, slot);
  const mods = hero.passive.mods;
  const col = RIVAL_SLOT_COLORS[((slot % MAX_RIVALS) + MAX_RIVALS) % MAX_RIVALS];
  const maxHp = Math.max(20, Math.round(
    (hero.stats?.hp ?? 100) * (1 + (mods.hp ?? 0)) * RIVAL_HP_MULT
    * (1 + RIVAL_DMG_STEP * r0) * (1 + RIVAL_WAVE_HP * (wave - 1)) * (1 + RIVAL_CYCLE_HP * cycle),
  ));
  const r: Rival = {
    id: slot + 1, slot, colorCss: col.css, colorHex: col.hex, colorLight: col.light,
    hero, sp, x: pos.x, y: pos.y, vx: 0, vy: 0, r: sp.r, face: 1,
    hp: maxHp, maxHp, shield: 20 + r0 * 6, maxShield: 50 + r0 * 6,
    level: 1, xp: 0, xpToNext: rivalXpNeed(1), coins: 8 + r0 * 4, kills: 0,
    weapon, ws: computeStats(def, weapon.upg, { dmg: 1, rate: 1, crit: 0 }), weaponLevel,
    mode: 'loot', aimAng: 0, anim: 0, flash: 0, squash: 0, inv: 1.1, rageT: 0, magnetT: 0, retreatT: 0,
    strafeDir: Math.random() < 0.5 ? 1 : -1, strafeT: 0.6 + Math.random() * 1.2,
    wave, cycle, res: r0, threatDps: 0, attackRate: 1, moveSpeed: 100, abilityMax: 4,
    attackCD: 0.4, abilityCD: 2.2 + Math.random() * 1.5,
    castKind: '', castT: 0, castTMax: 0, castX: pos.x, castY: pos.y, castDx: 1, castDy: 0,
    dashT: 0, dashDx: 1, dashDy: 0, dashDmg: 0, dashHitP: false, dashHitE: [], dashHitR: [],
    captureProg: 0, wasContested: false, lootAtkCD: 0, clashCD: 0, crateCD: 0, aggroT: 0, calmT: 2 + Math.random() * 1.5,
    sawCD: 0, orbitCD: 0, ownOrbitAng: 0, ownOrbitPCD: 0, ownOrbitECD: 0,
    projs: [], slashes: [], mines: [], turrets: [], meteors: [], decoy: null, dead: false, hasSpawned: true, respawnT: 0,
  };
  recalcRival(r);
  r.abilityMax = Math.max(1.5, hero.ability.cooldown * (1 - Math.min(0.4, mods.abilityCd ?? 0)) * 0.9);
  return r;
}

/**
 * Pre-create the 3 rival slots (dead placeholders with staggered first-spawn
 * timers). Called from the Engine constructor; `updateRivals` swaps in real
 * heroes when each slot's timer expires.
 */
export function createRivalSlots(eng: Engine): Rival[] {
  const slots: Rival[] = [];
  for (let slot = 0; slot < MAX_RIVALS; slot++) {
    const col = RIVAL_SLOT_COLORS[slot];
    const sp = eng.heroSp;
    const def = starterWeapon();
    const weapon = makeWeapon(def, 1);
    const r: Rival = {
      id: slot + 1, slot, colorCss: col.css, colorHex: col.hex, colorLight: col.light,
      hero: eng.hero, sp, x: eng.p.x, y: eng.p.y, vx: 0, vy: 0, r: sp.r, face: 1,
      hp: 0, maxHp: 1, shield: 0, maxShield: 50,
      level: 1, xp: 0, xpToNext: rivalXpNeed(1), coins: 0, kills: 0,
      weapon, ws: computeStats(def, weapon.upg, { dmg: 1, rate: 1, crit: 0 }), weaponLevel: 1,
      mode: 'loot', aimAng: 0, anim: 0, flash: 0, squash: 0, inv: 0, rageT: 0, magnetT: 0, retreatT: 0,
      strafeDir: 1, strafeT: 1,
      wave: 1, cycle: 0, res: 0, threatDps: 0, attackRate: 1, moveSpeed: 100, abilityMax: 5,
      attackCD: 0, abilityCD: 3,
      castKind: '', castT: 0, castTMax: 0, castX: 0, castY: 0, castDx: 1, castDy: 0,
      dashT: 0, dashDx: 1, dashDy: 0, dashDmg: 0, dashHitP: false, dashHitE: [], dashHitR: [],
      captureProg: 0, wasContested: false, lootAtkCD: 0, clashCD: 0, crateCD: 0, aggroT: 0, calmT: 3,
      sawCD: 0, orbitCD: 0, ownOrbitAng: 0, ownOrbitPCD: 0, ownOrbitECD: 0,
      projs: [], slashes: [], mines: [], turrets: [], meteors: [], decoy: null,
      dead: true, hasSpawned: false, respawnT: RIVAL_INITIAL_SPAWNS[slot] + Math.random() * 0.9,
    };
    slots.push(r);
  }
  return slots;
}

/** Living rivals (spawned and not dead). */
export function aliveRivals(eng: Engine): Rival[] {
  return eng.rivals.filter((r) => r && r.hasSpawned && !r.dead);
}

/** Nearest living opponent for `r`: the player or another living rival. */
export interface RivalOpponent { x: number; y: number; vx: number; vy: number; r: number; isPlayer: boolean; rival: Rival | null }
export function nearestOpponent(eng: Engine, r: Rival): RivalOpponent {
  const p = eng.p;
  let best: RivalOpponent = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, r: p.r, isPlayer: true, rival: null };
  let bd = Math.hypot(p.x - r.x, p.y - r.y);
  for (const o of eng.rivals) {
    if (!o || o === r || !o.hasSpawned || o.dead) continue;
    const d = Math.hypot(o.x - r.x, o.y - r.y);
    if (d < bd) { bd = d; best = { x: o.x, y: o.y, vx: o.vx, vy: o.vy, r: o.r, isPlayer: false, rival: o }; }
  }
  return best;
}

// ── shared enemy targeting (bosses switch focus smoothly) ────────────────────
export interface TargetPoint { x: number; y: number; rival?: boolean; slot?: number }
const bossFocus = new WeakMap<Enemy, { p: number; bySlot: Map<number, number>; until: number }>();

export function noteEnemyHit(eng: Engine, e: Enemy, dmg: number, byRival: boolean | { slot: number }) {
  if (e.def.behavior !== 'boss') return;
  let f = bossFocus.get(e);
  const now = eng.anim;
  if (!f || now > f.until) { f = { p: 0, bySlot: new Map(), until: now + 7 }; bossFocus.set(e, f); }
  if (byRival === true) {
    const rv = nearestAliveRivalTo(eng, e.x, e.y);
    if (rv) f.bySlot.set(rv.slot, (f.bySlot.get(rv.slot) ?? 0) + dmg);
  } else if (byRival) {
    f.bySlot.set(byRival.slot, (f.bySlot.get(byRival.slot) ?? 0) + dmg);
  } else f.p += dmg;
}

function nearestAliveRivalTo(eng: Engine, x: number, y: number): Rival | null {
  let best: Rival | null = null, bd = 1e9;
  for (const r of eng.rivals) {
    if (!r || !r.hasSpawned || r.dead) continue;
    const d = Math.hypot(r.x - x, r.y - y);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}

export function nearestTarget(eng: Engine, x: number, y: number, seeker?: Enemy): TargetPoint {
  const p = eng.target();
  // Favored combatant (boss focus): player or the rival slot that hit it hardest.
  let favPlayer = false, favSlot = -1;
  if (seeker && seeker.def.behavior === 'boss') {
    const f = bossFocus.get(seeker);
    if (f && eng.anim <= f.until) {
      let bestSlot = -1, bestDmg = 0;
      for (const [slot, dmg] of f.bySlot) if (dmg > bestDmg) { bestDmg = dmg; bestSlot = slot; }
      if (bestDmg > f.p * 1.15 && bestDmg > 0) favSlot = bestSlot;
      else if (f.p > bestDmg * 1.15 && f.p > 0) favPlayer = true;
    }
  }
  let bestX = p.x, bestY = p.y, bestD = Math.hypot(p.x - x, p.y - y) * (favPlayer ? 0.55 : 1);
  let bestSlot = -1;
  for (const r of eng.rivals) {
    if (!r || !r.hasSpawned || r.dead) continue;
    const tx = r.decoy ? r.decoy.x : r.x, ty = r.decoy ? r.decoy.y : r.y;
    const d = Math.hypot(tx - x, ty - y) * (r.slot === favSlot ? 0.55 : 1);
    if (d < bestD) { bestD = d; bestX = tx; bestY = ty; bestSlot = r.slot; }
  }
  return bestSlot >= 0
    ? { x: bestX, y: bestY, rival: true, slot: bestSlot }
    : { x: p.x, y: p.y };
}

/** Combatants standing inside a ready Supply Drop (player counts as one). */
export function dropCombatants(eng: Engine): { count: number; playerIn: boolean; rivalsIn: Rival[] } {
  const d = getJuice(eng).drop;
  const rivalsIn: Rival[] = [];
  if (!d || d.dropT > 0) return { count: 0, playerIn: false, rivalsIn };
  const p = eng.p;
  const playerIn = Math.hypot(p.x - d.x, p.y - d.y) <= d.r + p.r;
  for (const r of eng.rivals) {
    if (r && r.hasSpawned && !r.dead && Math.hypot(r.x - d.x, r.y - d.y) <= d.r + r.r) rivalsIn.push(r);
  }
  return { count: (playerIn ? 1 : 0) + rivalsIn.length, playerIn, rivalsIn };
}

/** True while 2+ combatants (player and/or rivals) contest a ready Supply Drop. */
export function isRivalContested(eng: Engine): boolean {
  return dropCombatants(eng).count >= 2;
}

/** True when combatant `r` shares its Supply Drop with at least one other fighter. */
export function rivalIsContested(eng: Engine, r: Rival): boolean {
  const c = dropCombatants(eng);
  return c.count >= 2 && c.rivalsIn.includes(r);
}

// ── damage entry points ──────────────────────────────────────────────────────
function applyRivalArmor(r: Rival, dmg: number): number {
  const armor = clamp(r.hero.passive.mods.armor ?? 0, 0, 0.5);
  return Math.max(1, dmg * (1 - armor));
}

/** Player bullet / melee / beam / explosion / relic / ability → a rival. `target` pins the exact
 *  rival (bullet collision); `killer` credits a rival attacker (rival-vs-rival duels). Returns raw dmg on hit, 0 if ignored. */
export function damageRivalByPlayer(eng: Engine, dmg: number, fromX: number, fromY: number, kind = 'bullet', crit = false, knock = 0, target?: Rival | null, killer?: Rival | null): number {
  const r = target ?? nearestAliveRivalTo(eng, fromX, fromY);
  if (!r || r.dead || !r.hasSpawned || eng.phase !== 'playing' || r.inv > 0) return 0;
  let d = applyRivalArmor(r, dmg);
  const shown = d;
  if (r.shield > 0) {
    const a = Math.min(r.shield, d);
    r.shield -= a; d -= a;
    eng.spark(r.x, r.y, '#5fb8ff', 5, 80, 0.25, 1, true);
  }
  r.hp -= d; r.flash = 0.09; r.squash = 1;
  if (knock > 0) {
    const a = Math.atan2(r.y - fromY, r.x - fromX);
    r.vx += Math.cos(a) * knock * 2.2; r.vy += Math.sin(a) * knock * 2.2;
  }
  if (r.mode === 'loot' && !killer) r.aggroT = 2.6;
  eng.spark(r.x, r.y, crit ? '#ffd24a' : r.colorCss, crit ? 10 : 6, crit ? 150 : 100, 0.3, crit ? 2 : 1, true);
  eng.spark(r.x, r.y, '#ffffff', crit ? 4 : 2, 80, 0.18, 1, true);
  if (crit) eng.ring(r.x, r.y, '#ffd24a', 16, 0.16);
  eng.addFloater(r.x + (Math.random() - 0.5) * 8, r.y - r.r - 6, String(Math.max(1, Math.round(shown))), crit ? '#ffd24a' : r.colorLight, crit);
  sfx.play(crit ? 'crit' : 'hit');
  eng.hitstop = Math.max(eng.hitstop, crit ? 0.03 : 0.012);
  void kind;
  if (r.hp <= 0) killRival(eng, r, killer && killer !== r ? 'rival' : 'player', killer ?? undefined);
  return Math.max(1, dmg);
}

/** Enemy contact / projectile / blast (or a rival's friendly fire via `target`) → rival. Returns true when the hit landed. */
export function damageRivalFromEnemy(eng: Engine, dmg: number, fromX: number, fromY: number, _source?: Enemy, target?: Rival | null): boolean {
  void _source;
  const r = target ?? nearestAliveRivalTo(eng, fromX, fromY);
  if (!r || r.dead || !r.hasSpawned || eng.phase !== 'playing' || r.inv > 0) return false;
  let d = applyRivalArmor(r, dmg);
  const shown = d;
  if (r.shield > 0) {
    const a = Math.min(r.shield, d);
    r.shield -= a; d -= a;
    eng.spark(r.x, r.y, '#5fb8ff', 4, 70, 0.22, 1, true);
  }
  r.hp -= d; r.flash = 0.09; r.squash = 1;
  const a = Math.atan2(r.y - fromY, r.x - fromX);
  r.vx += Math.cos(a) * 150; r.vy += Math.sin(a) * 150;
  eng.spark(r.x, r.y, '#ff5a4a', 5, 90, 0.3, 1, true);
  eng.addFloater(r.x + (Math.random() - 0.5) * 6, r.y - r.r - 5, '-' + Math.max(1, Math.round(shown)), '#ff9a3a', false);
  sfx.play('hit');
  if (r.hp <= 0) killRival(eng, r, 'enemy');
  return true;
}

/** Rival death → jackpot for the player (or smaller loot if an enemy got the kill) + slot respawn.
 *  `by === 'rival'`: the killer rival takes a cut; the player gets nothing. */
export function killRival(eng: Engine, r: Rival, by: RivalKillBy, killer?: Rival) {
  if (r.dead || !r.hasSpawned) return;
  r.dead = true; r.hp = 0;
  r.res++;
  eng.rivalRespawns++;
  r.respawnT = RIVAL_RESPAWN_MIN + Math.random() * (RIVAL_RESPAWN_MAX - RIVAL_RESPAWN_MIN);
  r.captureProg = 0; r.wasContested = false; r.castKind = ''; r.dashT = 0;
  r.projs.length = 0; r.slashes.length = 0; r.mines.length = 0; r.turrets.length = 0; r.meteors.length = 0; r.decoy = null;
  addDecal(eng, r.x, r.y, 14, r.colorCss, 'splat');
  eng.ring(r.x, r.y, r.colorCss, 72, 0.5);
  eng.ring(r.x, r.y, '#ffffff', 40, 0.3);
  eng.spark(r.x, r.y, r.colorCss, 26, 210, 0.7, 2, true);
  eng.spark(r.x, r.y, '#ffd24a', 14, 150, 0.5, 2, true);
  eng.shake(8); eng.buzz(120); sfx.play('explosion');
  if (by === 'player') {
    eng.rivalKills++;
    sfx.play('win'); sfx.play('crit');
    const coins = Math.max(10, Math.min(350, Math.ceil(r.coins * 0.5)));
    eng.addCoins(coins);
    eng.addFloater(r.x, r.y - 26, `+${coins} COINS`, '#ffd24a', true);
    const totalXp = Math.max(8, Math.round(eng.xpToNext * 0.45 + r.level * 6 + eng.wave * 2));
    const chunks = 6, each = Math.max(1, Math.round(totalXp / chunks));
    let left = totalXp;
    for (let i = 0; i < chunks; i++) {
      const v = i === chunks - 1 ? left : Math.min(each, left);
      left -= v;
      if (v > 0) addGem(eng, r.x, r.y, v);
    }
    addPickup(eng, r.x, r.y, 'heal');
    addPickup(eng, r.x, r.y, 'shield');
    for (let i = 0; i < 6; i++) addPickup(eng, r.x, r.y, 'coin');
    eng.hitstop = Math.max(eng.hitstop, 0.06);
    eng.toast('RIVAL KO!', `R${r.slot + 1} ${r.hero.name} • +${coins} coins • JACKPOT`, 'swap');
  } else if (by === 'rival' && killer && killer !== r && !killer.dead) {
    killer.kills++;
    const cut = Math.max(5, Math.ceil(r.coins * 0.3));
    killer.coins += cut;
    addRivalXp(eng, killer, Math.max(4, Math.round(r.level * 3 + eng.wave)));
    eng.addFloater(r.x, r.y - 26, `R${killer.slot + 1} KO!`, killer.colorLight, true);
    eng.toast(`R${killer.slot + 1} KO!`, `${r.hero.name} نوكاوت!`, 'warn');
    sfx.play('win');
  } else {
    const v = Math.max(4, 4 + eng.wave);
    addGem(eng, r.x, r.y, v);
    for (let i = 0; i < 3; i++) addPickup(eng, r.x, r.y, 'coin');
    eng.toast('RIVAL SLAIN!', 'الوحوش قضت على المنافس — غنائم صغيرة', 'info');
  }
}

// ── rival progression ────────────────────────────────────────────────────────
function addRivalXp(eng: Engine, r: Rival, v: number) {
  if (v <= 0 || r.dead) return;
  r.xp += v;
  rivalCheckLevel(eng, r);
}

export function rivalCheckLevel(eng: Engine, r: Rival) {
  let guard = 0;
  while (!r.dead && r.xp >= r.xpToNext && guard++ < 12) {
    r.xp -= r.xpToNext;
    r.level++;
    r.xpToNext = rivalXpNeed(r.level);
    r.maxHp = Math.round(r.maxHp * (1 + RIVAL_LEVEL_HP));
    r.hp = Math.min(r.maxHp, r.hp + r.maxHp * RIVAL_LEVEL_HP);
    r.maxShield = Math.max(r.maxShield, 42);
    r.shield = Math.min(r.maxShield, r.shield + 7);
    recalcRival(r);
    eng.ring(r.x, r.y, r.colorCss, 42, 0.42);
    eng.spark(r.x, r.y, r.colorCss, 14, 120, 0.5, 2, true);
    eng.addFloater(r.x, r.y - r.r - 12, `R${r.slot + 1} LV.${r.level}`, r.colorLight, true);
    sfx.play('levelup');
  }
}

function healRival(eng: Engine, r: Rival, amount: number, color = '#6dff9a') {
  const a = Math.min(Math.max(0, amount), r.maxHp - r.hp);
  if (a <= 0) return;
  r.hp += a;
  eng.addFloater(r.x, r.y - r.r - 8, `+${Math.round(a)}`, color, false);
  eng.spark(r.x, r.y, color, 5, 60, 0.35, 1, true);
  sfx.play('heal');
}

function addRivalShield(eng: Engine, r: Rival, amount: number) {
  if (amount <= 0) return;
  r.maxShield = Math.max(r.maxShield, 45);
  r.shield = Math.min(r.maxShield, r.shield + amount);
  eng.spark(r.x, r.y, '#5fb8ff', 6, 75, 0.3, 1, true);
  eng.addFloater(r.x, r.y - r.r - 8, `+${Math.round(amount)} SHIELD`, '#8fd0ff', false);
  sfx.play('shield');
}

function claimDropForRival(eng: Engine, r: Rival, d: { x: number; y: number; r: number }) {
  const j = getJuice(eng);
  j.drop = null;
  r.captureProg = 0; r.wasContested = false;
  for (const o of eng.rivals) { if (o !== r) { o.captureProg = 0; o.wasContested = false; } }
  healRival(eng, r, r.maxHp * RIVAL_CLAIM_HEAL);
  addRivalShield(eng, r, RIVAL_CLAIM_SHIELD);
  r.coins += 25 + eng.wave * 2;
  r.weaponLevel = Math.max(r.weaponLevel + 1, r.weapon.level + 1);
  r.weapon = makeWeapon(r.weapon.def, r.weaponLevel);
  recalcRival(r);
  addRivalXp(eng, r, Math.round(r.xpToNext * 0.4));
  eng.ring(d.x, d.y, r.colorCss, 95, 0.55);
  eng.ring(d.x, d.y, '#ffd24a', 58, 0.4);
  eng.spark(d.x, d.y, r.colorCss, 22, 175, 0.55, 2, true);
  eng.spark(d.x, d.y, '#ffd24a', 10, 120, 0.4, 1, true);
  eng.shake(5);
  eng.addFloater(r.x, r.y - r.r - 16, `R${r.slot + 1} CLAIMED!`, r.colorLight, true);
  eng.toast('SUPPLY DENIED!', `${r.hero.name} خطف صندوق الإمداد!`, 'warn');
  sfx.play('swap'); sfx.play('levelup');
}

function rivalJackpot(eng: Engine, r: Rival, x: number, y: number) {
  const j = getJuice(eng);
  j.loot = null;
  r.coins += 30 + eng.wave * 3;
  healRival(eng, r, r.maxHp * RIVAL_JACKPOT_HEAL);
  addRivalShield(eng, r, 18);
  addRivalXp(eng, r, Math.round(r.xpToNext * 0.35) + 6);
  eng.ring(x, y, r.colorCss, 62, 0.5);
  eng.ring(x, y, '#ffd24a', 36, 0.3);
  eng.spark(x, y, r.colorCss, 20, 170, 0.6, 2, true);
  eng.spark(x, y, '#ffd24a', 14, 130, 0.45, 1, true);
  addDecal(eng, x, y, 12, r.colorCss, 'splat');
  eng.shake(5);
  eng.addFloater(r.x, r.y - r.r - 16, `R${r.slot + 1} JACKPOT!`, '#ffd24a', true);
  eng.toast('RIVAL JACKPOT!', 'المنافس اصطاد الخنفساء الذهبية!', 'warn');
  sfx.play('levelup'); sfx.play('coin');
}

// ── rival AoE helper (never uses player `explode` so kills stay attributed) ──
function rivalExplode(eng: Engine, r: Rival, x: number, y: number, radius: number, dmg: number, col = RIVAL_MAGENTA) {
  const colorStr = col === RIVAL_MAGENTA ? r.colorCss : RIVAL_CRIMSON;
  eng.ring(x, y, colorStr, radius, 0.3);
  eng.ring(x, y, '#ffffff', radius * 0.55, 0.16);
  eng.spark(x, y, colorStr, 14 + Math.round(radius / 4), 140 + radius, 0.5, 2, true);
  eng.spark(x, y, '#fff2c0', 8, 110, 0.3, 1, true);
  addDecal(eng, x, y, Math.min(26, Math.round(radius * 0.55)), '#1a1214', 'scorch');
  eng.shake(2 + radius / 22);
  sfx.play('explosion');
  const p = eng.p;
  const dp = Math.hypot(p.x - x, p.y - y);
  if (dp <= radius + p.r) {
    const fall = 1 - 0.35 * Math.min(1, dp / (radius + p.r));
    eng.hurtPlayer(dmg * fall * PVP_PLAYER_DMG, x, y);
  }
  // other rivals caught in the blast (killer = owner, full damage)
  for (const o of eng.rivals) {
    if (!o || o === r || !o.hasSpawned || o.dead) continue;
    const od = Math.hypot(o.x - x, o.y - y);
    if (od <= radius + o.r) {
      const fall = 1 - 0.35 * Math.min(1, od / (radius + o.r));
      damageRivalByPlayer(eng, dmg * fall, x, y, 'explosion', false, 120, o, r);
    }
  }
  for (const e of eng.queryEnemies(x, y, radius)) {
    const d = Math.hypot(e.x - x, e.y - y);
    const fall = 1 - 0.4 * Math.min(1, d / (radius + e.r));
    damageEnemy(eng, e, dmg * 0.8 * fall, { rival: r, knock: 120, ang: Math.atan2(e.y - y, e.x - x) });
  }
  eng.damageCrates(x, y, radius, 1);
}

// ── abilities ────────────────────────────────────────────────────────────────
function startRivalCast(eng: Engine, r: Rival) {
  const a = r.hero.ability;
  const opp = nearestOpponent(eng, r);
  const dx = opp.x - r.x, dy = opp.y - r.y, d = Math.hypot(dx, dy) || 1;
  const sign = r.mode === 'retreat' ? -1 : 1;
  const ux = (dx / d) * sign, uy = (dy / d) * sign;
  r.castKind = a.archetype;
  r.castTMax = r.castT = CAST_TIME[a.archetype] ?? 0.35;
  r.castDx = ux; r.castDy = uy;
  if (a.archetype === 'meteor_rain') {
    r.castX = clamp(opp.x + opp.vx * 0.25, 24, eng.size - 24);
    r.castY = clamp(opp.y + opp.vy * 0.25, 24, eng.size - 24);
  } else { r.castX = r.x; r.castY = r.y; }
  r.aimAng = Math.atan2(uy, ux);
  r.abilityCD = r.abilityMax;
  r.attackCD = Math.max(r.attackCD, r.castT * 0.6);
  eng.ring(r.x, r.y, r.colorCss, 24, 0.3);
  eng.spark(r.x, r.y, r.colorCss, 6, 70, 0.3, 2, true);
  sfx.play('telegraph', 1.15);
}

function execRivalCast(eng: Engine, r: Rival) {
  const kind = r.castKind;
  const a = r.hero.ability as AbilityDef;
  r.castKind = ''; r.castT = 0; r.castTMax = 0;
  if (r.dead) return;
  const p = eng.p;
  const waveScale = Math.min(3, (1 + RIVAL_WAVE_DPS * (r.wave - 1)) * (1 + RIVAL_CYCLE_DPS * r.cycle));
  switch (kind) {
    case 'dash': {
      r.dashT = 0.17; r.dashDx = r.castDx; r.dashDy = r.castDy;
      r.dashDmg = Math.max(14, r.threatDps * 0.9);
      r.dashHitP = false; r.dashHitE = []; r.dashHitR = [];
      r.inv = Math.max(r.inv, 0.22);
      eng.spark(r.x, r.y, r.colorCss, 10, 110, 0.3, 2, true);
      sfx.play('dash');
      break;
    }
    case 'nova_blast': {
      const radius = a.radius ?? 100;
      const dmg = Math.max(16, r.threatDps * 0.85);
      eng.ring(r.x, r.y, r.colorCss, radius, 0.42);
      eng.ring(r.x, r.y, '#ffd24a', radius * 0.62, 0.26);
      eng.spark(r.x, r.y, r.colorCss, 26, radius * 1.7, 0.55, 2, true);
      eng.shake(6); sfx.play('explosion');
      if (Math.hypot(p.x - r.x, p.y - r.y) <= radius + p.r) eng.hurtPlayer(dmg * PVP_PLAYER_DMG, r.x, r.y);
      for (const o of eng.rivals) {
        if (!o || o === r || !o.hasSpawned || o.dead) continue;
        if (Math.hypot(o.x - r.x, o.y - r.y) <= radius + o.r) damageRivalByPlayer(eng, dmg, r.x, r.y, 'ability', false, 220, o, r);
      }
      for (const e of eng.queryEnemies(r.x, r.y, radius)) {
        damageEnemy(eng, e, dmg * 0.9, { rival: r, knock: 220, ang: Math.atan2(e.y - r.y, e.x - r.x) });
      }
      eng.damageCrates(r.x, r.y, radius, 1);
      break;
    }
    case 'shield': {
      const amt = Math.round((a.power * 1.4 + 15) * waveScale);
      addRivalShield(eng, r, amt);
      eng.ring(r.x, r.y, '#5fb8ff', 36, 0.4);
      break;
    }
    case 'heal': {
      const frac = clamp(a.power > 1 ? a.power / 100 : a.power, 0.15, 0.5);
      healRival(eng, r, r.maxHp * frac);
      eng.ring(r.x, r.y, '#6dff9a', 34, 0.4);
      break;
    }
    case 'time_slow': {
      const radius = a.radius ?? 130, dur = a.duration ?? 4;
      eng.ring(r.x, r.y, '#5fb8ff', radius, 0.55);
      eng.ring(r.x, r.y, r.colorCss, radius * 0.6, 0.35);
      eng.spark(r.x, r.y, '#9fdcff', 16, 130, 0.5, 1, true);
      for (const e of eng.queryEnemies(r.x, r.y, radius)) {
        e.st.slow = Math.max(e.st.slow, dur); e.slowMul = 0.5;
        eng.spark(e.x, e.y, '#9fdcff', 3, 55, 0.3, 1, true);
      }
      eng.addFloater(r.x, r.y - r.r - 12, 'TIME SLOW', '#9fdcff', false);
      sfx.play('ability');
      break;
    }
    case 'turret': {
      const n = clamp(Math.round(a.count ?? 1), 1, 3);
      for (let i = 0; i < n; i++) {
        const ang = r.aimAng + (i - (n - 1) / 2) * 0.9, d = 18 + i * 6;
        const tx = clamp(r.x + Math.cos(ang) * d, 14, eng.size - 14);
        const ty = clamp(r.y + Math.sin(ang) * d, 14, eng.size - 14);
        r.turrets.push({ x: tx, y: ty, t: a.duration ?? 10, cd: 0.35, ang: 0, dmg: Math.max(6, r.threatDps * 0.24) });
      }
      while (r.turrets.length > 6) r.turrets.shift();
      eng.spark(r.x, r.y, '#5fe3ff', 12, 80, 0.4, 1, true);
      sfx.play('shot_drone');
      break;
    }
    case 'rage_buff': {
      r.rageT = a.duration ?? 6;
      recalcRival(r);
      eng.ring(r.x, r.y, '#ff4a3a', 48, 0.4);
      eng.spark(r.x, r.y, '#ff4a3a', 14, 100, 0.5, 2, true);
      eng.addFloater(r.x, r.y - r.r - 12, 'RAGE!', '#ff7a6a', false);
      sfx.play('ability');
      break;
    }
    case 'magnet_xp': {
      r.magnetT = a.duration ?? 3;
      eng.ring(r.x, r.y, '#6dff9a', 160, 0.55);
      eng.spark(r.x, r.y, '#6dff9a', 12, 110, 0.45, 1, true);
      for (const g of eng.gems) {
        if (Math.hypot(g.x - r.x, g.y - r.y) <= 220) { const d = Math.hypot(r.x - g.x, r.y - g.y) || 1; g.vx += ((r.x - g.x) / d) * 150; g.vy += ((r.y - g.y) / d) * 150; }
      }
      sfx.play('ability');
      break;
    }
    case 'decoy': {
      const ang = Math.random() * Math.PI * 2;
      const dx = clamp(r.x + Math.cos(ang) * 38, 16, eng.size - 16), dy = clamp(r.y + Math.sin(ang) * 38, 16, eng.size - 16);
      r.decoy = { x: dx, y: dy, t: a.duration ?? 5, max: a.duration ?? 5, hp: Math.max(25, a.power * 4 + r.level * 10), r: 11, flash: 0, owner: r };
      eng.ring(dx, dy, r.colorCss, 30, 0.4);
      eng.spark(dx, dy, r.colorCss, 12, 90, 0.4, 2, true);
      sfx.play('ability');
      break;
    }
    case 'meteor_rain': {
      const n = clamp(Math.round(a.count ?? 6), 3, 12), radius = a.radius ?? 44;
      const dmg = Math.max(10, r.threatDps * 0.55);
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2, d = 16 + Math.random() * 96;
        const x = clamp(r.castX + Math.cos(ang) * d, 20, eng.size - 20);
        const y = clamp(r.castY + Math.sin(ang) * d, 20, eng.size - 20);
        const t = 0.5 + i * 0.085;
        r.meteors.push({ x, y, r: radius, t, delay: t, dmg });
      }
      while (r.meteors.length > 14) r.meteors.shift();
      eng.toast('RIVAL METEORS!', '', 'warn');
      sfx.play('telegraph');
      break;
    }
  }
}

// ── attacks ──────────────────────────────────────────────────────────────────
function zigPts(pts: number[], x0: number, y0: number, x1: number, y1: number) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 14));
  let px0 = x0, py0 = y0;
  for (let i = 1; i <= n; i++) {
    const t = i / n, jx = i === n ? 0 : (Math.random() - 0.5) * 9, jy = i === n ? 0 : (Math.random() - 0.5) * 9;
    const nx = x0 + (x1 - x0) * t + jx, ny = y0 + (y1 - y0) * t + jy;
    pts.push(px0, py0, nx, ny); px0 = nx; py0 = ny;
  }
}

function nearestEnemyTo(eng: Engine, x: number, y: number, radius: number, exclude?: number[]): Enemy | null {
  let best: Enemy | null = null, bd = radius;
  for (const e of eng.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    if (exclude && exclude.includes(e.id)) continue;
    const d = Math.hypot(e.x - x, e.y - y) - e.r;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** `opp` is the chosen opponent (player or rival) when aiming at a fighter; `tgt` is the aim point. */
function rivalFire(eng: Engine, r: Rival, aim: number, tgt: { x: number; y: number }, opp: RivalOpponent | null, _pd: number) {
  void _pd;
  const def = r.weapon.def, ws = r.ws, p = eng.p;
  const rate = Math.max(0.2, r.attackRate);
  const power = (r.threatDps * (ARCH_MULT[def.archetype] ?? 1)) / rate;
  const mx = r.x + Math.cos(aim) * 10, my = r.y - 2 + Math.sin(aim) * 10;
  const pushProj = (ang: number, speed: number, life: number, dmg: number, o: Partial<RivalProj> = {}) => {
    if (r.projs.length > 55) r.projs.shift();
    r.projs.push({
      x: mx, y: my, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r: 3, dmg,
      life, maxLife: life, color: r.colorHex, kind: 'orb', aoe: 0, pierce: 0, hitP: false, hitE: [], spin: 0, ...o,
    });
  };
  switch (def.archetype) {
    case 'bullet': {
      const sp = clamp(ws.speed * 0.78, 150, 360), range = clamp(ws.range, 140, 300);
      pushProj(aim + (Math.random() - 0.5) * 0.07, sp, range / sp, power, { r: 3 });
      break;
    }
    case 'shotgun': {
      const n = clamp(Math.round(ws.pellets || 5), 2, 9), spread = ((ws.spread || 30) * Math.PI) / 180;
      const sp = clamp(ws.speed * 0.72, 140, 330), range = clamp(ws.range, 110, 190);
      for (let i = 0; i < n; i++) {
        const ang = aim + (i / (n - 1) - 0.5) * spread + (Math.random() - 0.5) * 0.05;
        pushProj(ang, sp * (0.88 + Math.random() * 0.24), range / sp, power / n, { r: 2.4 });
      }
      break;
    }
    case 'burst': {
      const n = clamp(Math.round(ws.burst || 3), 1, 5), sp = clamp(ws.speed * 0.85, 180, 380), range = clamp(ws.range, 150, 300);
      for (let i = 0; i < n; i++) pushProj(aim + (i - (n - 1) / 2) * 0.05 + (Math.random() - 0.5) * 0.03, sp, range / sp, power / n, { r: 2.6 });
      break;
    }
    case 'laser': {
      const sp = 640;
      pushProj(aim, sp, Math.min(ws.range, 320) / sp, power, { r: 2.2, kind: 'shard', color: r.colorHex });
      break;
    }
    case 'boomerang': {
      const sp = 250;
      pushProj(aim, sp, clamp(ws.range * 1.6, 180, 380) / sp, power, { r: 5, color: r.colorHex, pierce: 1, spin: 1 });
      break;
    }
    case 'lob_aoe': {
      const sp = clamp(ws.speed * 0.62, 190, 280), range = clamp(ws.range, 110, 280);
      const tx = tgt.x, ty = tgt.y;
      const flight = clamp(Math.hypot(tx - mx, ty - my) / sp, 0.36, Math.max(0.42, range / sp));
      const ang = Math.atan2(ty - my, tx - mx);
      pushProj(ang, sp, flight, power, { r: 4, color: RIVAL_HOT, aoe: Math.max(34, ws.radius || 50) });
      break;
    }
    case 'flamethrower': {
      const sp = 170, fl = clamp(clamp(ws.range, 90, 150) / sp, 0.4, 0.9);
      for (let k = 0; k < 2; k++) {
        pushProj(aim + (k === 0 ? -0.12 : 0.12) + (Math.random() - 0.5) * 0.08, sp * (0.9 + Math.random() * 0.2), fl * (0.85 + Math.random() * 0.3), power / 2, { r: 5, kind: 'flame', pierce: 999, color: r.colorHex });
      }
      break;
    }
    case 'drone_summon': {
      const sp = 360, px0 = Math.cos(aim + Math.PI / 2) * 10, py0 = Math.sin(aim + Math.PI / 2) * 10;
      for (const s of [-1, 1]) pushProj(aim + s * 0.02, sp, 0.6, power / 2, { r: 2.6, x: mx + px0 * s, y: my + py0 * s });
      break;
    }
    case 'melee_arc': {
      const half = (((ws.spread || 100) * Math.PI) / 180) / 2, reach = clamp(ws.range + 8, 48, 110);
      r.slashes.push({ x: r.x, y: r.y + 1, ang: aim, arc: half * 2, r: reach, t: 0.2, max: 0.2 });
      if (opp) {
        const od = Math.hypot(opp.x - r.x, opp.y - r.y);
        let da = Math.abs(angDiff(Math.atan2(opp.y - r.y, opp.x - r.x), aim));
        da = Math.min(da, Math.abs(da - Math.PI * 2));
        if (od <= reach + opp.r && da <= half + Math.atan2(opp.r, Math.max(10, od))) {
          if (opp.isPlayer) {
            if (eng.hurtPlayer(power * PVP_PLAYER_DMG, r.x, r.y)) eng.spark(p.x, p.y, r.colorCss, 6, 110, 0.25, 2, true);
          } else if (opp.rival) {
            damageRivalByPlayer(eng, power, r.x, r.y, 'melee', false, 110, opp.rival, r);
          }
        }
      }
      for (const e of eng.queryEnemies(r.x, r.y, reach + 26)) {
        const d = Math.hypot(e.x - r.x, e.y - r.y), da = Math.abs(angDiff(Math.atan2(e.y - r.y, e.x - r.x), aim));
        if (d <= reach + e.r && da <= half + Math.atan2(e.r, Math.max(10, d))) {
          damageEnemy(eng, e, power * 0.85, { rival: r, knock: 110, ang: Math.atan2(e.y - r.y, e.x - r.x) });
        }
      }
      r.vx += Math.cos(aim) * 60; r.vy += Math.sin(aim) * 60;
      break;
    }
    case 'chain_lightning': {
      const range = clamp(ws.range, 140, 300);
      const pts: number[] = [];
      let cx = mx, cy = my, dmg = power, hitAny = false;
      if (opp) {
        const od = Math.hypot(opp.x - r.x, opp.y - r.y);
        if (od <= range + opp.r && Math.abs(angDiff(Math.atan2(opp.y - r.y, opp.x - r.x), aim)) < 0.75) {
          zigPts(pts, cx, cy, opp.x, opp.y);
          if (opp.isPlayer) eng.hurtPlayer(power * PVP_PLAYER_DMG, r.x, r.y);
          else if (opp.rival) damageRivalByPlayer(eng, power, r.x, r.y, 'chain', false, 60, opp.rival, r);
          cx = opp.x; cy = opp.y; dmg *= 0.6; hitAny = true;
        }
      }
      const hitIds: number[] = [];
      for (let j = 0; j <= Math.min(3, Math.round(ws.chain) + 1); j++) {
        const ne = nearestEnemyTo(eng, cx, cy, 140, hitIds);
        if (!ne) break;
        zigPts(pts, cx, cy, ne.x, ne.y);
        hitIds.push(ne.id);
        damageEnemy(eng, ne, dmg, { rival: r, knock: 60, ang: Math.atan2(ne.y - cy, ne.x - cx) });
        cx = ne.x; cy = ne.y; dmg *= 0.72; hitAny = true;
      }
      if (hitAny) eng.beams.push({ pts, t: 0.14, max: 0.14, color: r.colorHex, w: 2, kind: 'bolt' });
      break;
    }
    case 'mine': {
      r.mines.push({ x: r.x + Math.cos(aim) * 16, y: r.y + Math.sin(aim) * 16, arm: 0.6, life: 10, dmg: power, radius: Math.max(30, ws.radius || 46), blink: 0 });
      while (r.mines.length > 8) r.mines.shift();
      break;
    }
    case 'orbit': break;
  }
  eng.spark(mx, my, r.colorCss, 3, 70, 0.12, 1, true);
  const snd = ATTACK_SFX[def.archetype];
  if (snd) sfx.play(snd, 0.95);
}

function rivalOrbitBlades(eng: Engine, r: Rival, dt: number) {
  if (r.weapon.def.archetype !== 'orbit') return;
  const p = eng.p, n = clamp(Math.round(r.ws.count || 1), 1, 6), radius = clamp(r.ws.radius || 36, 30, 48);
  r.ownOrbitAng += dt * 4.4;
  const dmg = Math.max(5, r.threatDps * 0.42);
  for (let i = 0; i < n; i++) {
    const a = r.ownOrbitAng + (i * Math.PI * 2) / n;
    const bx = r.x + Math.cos(a) * radius, by = r.y + 2 + Math.sin(a) * radius * 0.9;
    if (r.ownOrbitPCD <= 0 && Math.hypot(p.x - bx, p.y - by) <= 9 + p.r) {
      if (eng.hurtPlayer(dmg * PVP_PLAYER_DMG, bx, by)) {
        r.ownOrbitPCD = 0.62;
        eng.spark(p.x, p.y, r.colorCss, 5, 90, 0.22, 1, true);
      }
    }
    // rival-vs-rival orbit hits
    for (const o of eng.rivals) {
      if (!o || o === r || !o.hasSpawned || o.dead) continue;
      if (Math.hypot(o.x - bx, o.y - by) <= 9 + o.r) {
        damageRivalByPlayer(eng, dmg, bx, by, 'orbit', false, 40, o, r);
        eng.spark(bx, by, r.colorCss, 3, 70, 0.2, 1, true);
        break;
      }
    }
    if (r.ownOrbitECD <= 0) {
      for (const e of eng.queryEnemies(bx, by, 9)) {
        r.ownOrbitECD = 0.42;
        damageEnemy(eng, e, dmg, { rival: r, knock: 40, ang: Math.atan2(e.y - r.y, e.x - r.x) });
        eng.spark(bx, by, r.colorCss, 3, 70, 0.2, 1, true);
        break;
      }
    }
  }
}

// ── loot seeking ─────────────────────────────────────────────────────────────
function findHealPickup(eng: Engine, r: Rival): Pickup | null {
  let best: Pickup | null = null, bs = 760;
  const hurt = r.hp / Math.max(1, r.maxHp);
  for (const k of eng.pickups) {
    if (k.t <= -900 || (k.type !== 'heal' && k.type !== 'shield')) continue;
    const d = Math.hypot(k.x - r.x, k.y - r.y);
    const s = d * (k.type === 'shield' && hurt >= 0.28 ? 1.35 : 1);
    if (s < bs) { bs = s; best = k; }
  }
  return best;
}

function findLootTarget(eng: Engine, r: Rival): { x: number; y: number } | null {
  const p = eng.p;
  let best: { x: number; y: number } | null = null, bs = 1e9;
  const consider = (x: number, y: number, bias: number) => {
    const d = Math.hypot(x - r.x, y - r.y);
    if (d > 640) return;
    const dp = Math.hypot(x - p.x, y - p.y);
    let oppD = dp;
    for (const o of eng.rivals) {
      if (!o || o === r || !o.hasSpawned || o.dead) continue;
      oppD = Math.min(oppD, Math.hypot(x - o.x, y - o.y));
    }
    const s = d + (d > oppD - 10 ? 170 : 0) + bias;
    if (s < bs) { bs = s; best = { x, y }; }
  };
  for (const g of eng.gems) if (g.v > 0) consider(g.x, g.y, -Math.min(45, g.v * 1.6));
  for (const k of eng.pickups) {
    if (k.t <= -900) continue;
    const bias = k.type === 'heal' ? -95 : k.type === 'shield' ? -55 : k.type === 'coin' ? -22 : 30;
    consider(k.x, k.y, bias);
  }
  if (bs > 380) for (const c of eng.crates) { if (c.hp > 0) consider(c.x, c.y, 55); }
  return best;
}

function updateRivalLoot(eng: Engine, r: Rival, dt: number) {
  const p = eng.p, mods = r.hero.passive.mods;
  const baseMag = 64 * (1 + (mods.magnet ?? 0));
  const mag = baseMag * (r.mode === 'loot' ? RIVAL_LOOT_MAGNET_MULT : 1) + (r.magnetT > 0 ? RIVAL_MAGNET_BUFF : 0);
  const magnetAll = r.magnetT > 0;
  const oppCloser = (x: number, y: number, d: number) => {
    if (magnetAll) return false;
    if (Math.hypot(p.x - x, p.y - y) < d - 10) return true;
    for (const o of eng.rivals) {
      if (!o || o === r || !o.hasSpawned || o.dead) continue;
      if (Math.hypot(o.x - x, o.y - y) < d - 10) return true;
    }
    return false;
  };
  for (const g of eng.gems) {
    if (g.v <= 0) continue;
    const dx = r.x - g.x, dy = r.y - g.y, d = Math.hypot(dx, dy) || 1;
    if (oppCloser(g.x, g.y, d)) continue;
    if (d < mag) {
      const pull = 150 + 280 * Math.max(0, 1 - d / Math.max(1, mag));
      g.vx += (dx / d * pull - g.vx) * Math.min(1, dt * 12);
      g.vy += (dy / d * pull - g.vy) * Math.min(1, dt * 12);
    }
    if (d < 15) {
      const v = g.v; g.v = 0;
      addRivalXp(eng, r, Math.max(1, Math.round(v * 0.85)));
      eng.spark(g.x, g.y, r.colorLight, 2, 55, 0.2, 1, true);
    }
  }
  for (const k of eng.pickups) {
    if (k.t <= -900) continue;
    const dx = r.x - k.x, dy = r.y - k.y, d = Math.hypot(dx, dy) || 1;
    if (oppCloser(k.x, k.y, d)) continue;
    if (d < mag) {
      const pull = 160 + 290 * Math.max(0, 1 - d / Math.max(1, mag));
      k.vx += (dx / d * pull - k.vx) * Math.min(1, dt * 12);
      k.vy += (dy / d * pull - k.vy) * Math.min(1, dt * 12);
    }
    if (d < 14) {
      k.t = -999;
      switch (k.type) {
        case 'coin': r.coins += 4; eng.spark(k.x, k.y, '#ffd24a', 2, 50, 0.18, 1, true); break;
        case 'heal': healRival(eng, r, Math.max(22, r.maxHp * 0.28)); break;
        case 'shield': addRivalShield(eng, r, 28); break;
        case 'ammo': r.coins += 2; break;
      }
    }
  }
  // smash crates the rival bumps into
  if (r.crateCD <= 0) {
    for (const c of eng.crates) {
      if (c.hp <= 0) continue;
      if (Math.hypot(c.x - r.x, c.y - r.y) <= c.r + r.r + 3) {
        r.crateCD = 0.38;
        eng.damageCrates(c.x, c.y, c.r + 8, 1);
        break;
      }
    }
  }
}

// ── projectiles + sub-entities ───────────────────────────────────────────────
function updateRivalProjs(eng: Engine, r: Rival, dt: number) {
  const p = eng.p;
  for (const pr of r.projs) {
    pr.life -= dt;
    pr.spin += dt * 16;
    if (pr.kind === 'flame') {
      pr.vx *= Math.exp(-dt * 1.4); pr.vy *= Math.exp(-dt * 1.4);
      if (pr.spin >= 0.3) { pr.spin = 0; pr.hitE.length = 0; }
    }
    const steps = Math.max(1, Math.ceil((Math.hypot(pr.vx, pr.vy) * dt) / 10));
    const sdt = dt / steps;
    for (let s = 0; s < steps && pr.life > 0; s++) {
      pr.x += pr.vx * sdt; pr.y += pr.vy * sdt;
      const boom = (scale: number) => { pr.pierce = -1; pr.life = 0; rivalExplode(eng, r, pr.x, pr.y, pr.aoe, pr.dmg * scale, RIVAL_HOT); };
      if (pr.x < 4 || pr.y < 4 || pr.x > eng.size - 4 || pr.y > eng.size - 4) {
        if (pr.aoe > 0) boom(0.9); else pr.life = 0;
        break;
      }
      if (eng.hitsObstacle(pr.x, pr.y, Math.max(2, Math.round(pr.r)))) {
        if (pr.aoe > 0) boom(0.9); else { pr.life = 0; eng.spark(pr.x, pr.y, r.colorCss, 3, 60, 0.18, 1, true); }
        break;
      }
      // Golden Loot Bug — rival shots can steal the kill
      const j = getJuice(eng), lb = j.loot;
      if (lb && !pr.hitE.includes(-999) && Math.hypot(lb.x - pr.x, lb.y - pr.y) <= lb.r + pr.r) {
        pr.hitE.push(-999);
        const alive = !!j.loot;
        hitLootBugAt(eng, pr.x, pr.y, pr.r, pr.dmg * 0.85, Math.atan2(pr.vy, pr.vx));
        if (alive && !j.loot) rivalJackpot(eng, r, lb.x, lb.y);
        if (pr.aoe > 0) { boom(0.8); break; }
      }
      // player hit (tuned PvP damage vs the player)
      if (!pr.hitP && Math.hypot(p.x - pr.x, p.y - pr.y) <= p.r + pr.r) {
        pr.hitP = true;
        if (pr.aoe > 0) { boom(1); break; }
        if (eng.hurtPlayer(pr.dmg * PVP_PLAYER_DMG, pr.x - pr.vx * 0.04, pr.y - pr.vy * 0.04)) {
          eng.spark(pr.x, pr.y, r.colorCss, 5, 85, 0.22, 1, true);
          eng.hitstop = Math.max(eng.hitstop, 0.02);
        }
        if (pr.kind !== 'flame') {
          if (pr.pierce <= 0) { pr.life = 0; break; }
          pr.pierce--;
        }
      }
      // other-rival hits (decoy first, then body; full damage, killer-credited)
      let hitOtherRival = false;
      for (const o of eng.rivals) {
        if (!o || o === r || !o.hasSpawned || o.dead) continue;
        const dc = o.decoy;
        const decoyId = -(910 + o.slot), bodyId = -(900 + o.slot);
        if (dc && !pr.hitE.includes(decoyId) && Math.hypot(dc.x - pr.x, dc.y - pr.y) <= dc.r + pr.r) {
          pr.hitE.push(decoyId);
          dc.hp -= pr.dmg; dc.flash = 0.12;
          eng.spark(pr.x, pr.y, '#5fe3ff', 4, 70, 0.2, 1, true);
          if (dc.hp <= 0) dc.t = 0;
          hitOtherRival = true;
        } else if (!pr.hitE.includes(bodyId) && Math.hypot(o.x - pr.x, o.y - pr.y) <= o.r + pr.r) {
          pr.hitE.push(bodyId);
          damageRivalByPlayer(eng, pr.dmg, pr.x - pr.vx * 0.03, pr.y - pr.vy * 0.03, pr.kind, false, 70, o, r);
          hitOtherRival = true;
        }
        if (r.dead || o.dead) break;
      }
      if (hitOtherRival) {
        if (pr.aoe > 0) { boom(0.85); break; }
        if (pr.kind !== 'flame') {
          if (pr.pierce <= 0) { pr.life = 0; break; }
          pr.pierce--;
        }
      }
      // enemy hits
      for (const e of eng.queryEnemies(pr.x, pr.y, pr.r)) {
        if (e.dead || pr.hitE.includes(e.id)) continue;
        pr.hitE.push(e.id);
        if (pr.aoe > 0) { boom(0.85); break; }
        damageEnemy(eng, e, pr.dmg, { rival: r, knock: 70, ang: Math.atan2(pr.vy, pr.vx) });
        if (pr.kind !== 'flame') {
          if (pr.pierce <= 0) { pr.life = 0; break; }
          pr.pierce--;
        }
      }
    }
    if (pr.life <= 0 && pr.aoe > 0 && pr.pierce !== -1) rivalExplode(eng, r, pr.x, pr.y, pr.aoe, pr.dmg * 0.9, RIVAL_HOT);
  }
  r.projs = r.projs.filter((pr) => pr.life > 0);
}

function updateRivalSubs(eng: Engine, r: Rival, dt: number) {
  const p = eng.p;
  for (const s of r.slashes) s.t -= dt;
  if (r.slashes.length > 0) r.slashes = r.slashes.filter((s) => s.t > 0);

  // Mines
  for (const m of r.mines) {
    m.life -= dt; m.arm -= dt; m.blink += dt;
    if (m.arm <= 0 && m.life > 0) {
      let trig = Math.hypot(p.x - m.x, p.y - m.y) <= 22 + p.r;
      if (!trig) {
        for (const o of eng.rivals) {
          if (!o || o === r || !o.hasSpawned || o.dead) continue;
          if (Math.hypot(o.x - m.x, o.y - m.y) <= 22 + o.r) { trig = true; break; }
        }
      }
      if (!trig) for (const e of eng.queryEnemies(m.x, m.y, 22)) { if (!e.dead) { trig = true; break; } }
      if (trig) { rivalExplode(eng, r, m.x, m.y, m.radius, m.dmg, r.colorHex); m.life = 0; }
    }
  }
  if (r.mines.length > 0) r.mines = r.mines.filter((m) => m.life > 0);

  // Turrets
  for (const t of r.turrets) {
    t.t -= dt; t.cd -= dt;
    if (t.t <= 0) continue;
    const e0 = nearestEnemyTo(eng, t.x, t.y, 250);
    const oppT = nearestOpponent(eng, r);
    const pdT = Math.hypot(oppT.x - t.x, oppT.y - t.y);
    const eDist = e0 ? Math.hypot(e0.x - t.x, e0.y - t.y) : 1e9;
    let has = false, tx = 0, ty = 0;
    if (pdT < 200 && pdT < eDist && r.mode !== 'loot' && r.mode !== 'contest') { tx = oppT.x; ty = oppT.y; has = true; }
    else if (e0) { tx = e0.x; ty = e0.y; has = true; }
    else if (pdT < 180 && r.mode !== 'loot') { tx = oppT.x; ty = oppT.y; has = true; }
    if (!has) continue;
    const want = Math.atan2(ty - t.y, tx - t.x);
    t.ang += angDiff(want, t.ang) * Math.min(1, dt * 9);
    if (t.cd <= 0) {
      t.cd = 0.42;
      if (r.projs.length > 70) r.projs.shift();
      const a = t.ang + (Math.random() - 0.5) * 0.06;
      r.projs.push({
        x: t.x + Math.cos(a) * 8, y: t.y - 3 + Math.sin(a) * 8, vx: Math.cos(a) * 330, vy: Math.sin(a) * 330, r: 2.4,
        dmg: t.dmg, life: 0.64, maxLife: 0.64, color: r.colorHex, kind: 'shard', aoe: 0, pierce: 0, hitP: false, hitE: [], spin: 0,
      });
      eng.spark(t.x + Math.cos(a) * 8, t.y + Math.sin(a) * 8, r.colorCss, 2, 45, 0.15, 1, true);
    }
  }
  if (r.turrets.length > 0) r.turrets = r.turrets.filter((t) => t.t > 0);

  // Meteor rain
  for (const m of r.meteors) {
    m.t -= dt;
    if (m.t <= 0) rivalExplode(eng, r, m.x, m.y, m.r, m.dmg, RIVAL_HOT);
  }
  if (r.meteors.length > 0) r.meteors = r.meteors.filter((m) => m.t > 0);

  // Decoy
  if (r.decoy) {
    r.decoy.t -= dt; r.decoy.flash = Math.max(0, r.decoy.flash - dt);
    if (r.decoy.t <= 0 || r.decoy.hp <= 0) {
      const dc = r.decoy; r.decoy = null;
      eng.spark(dc.x, dc.y, r.colorCss, 12, 120, 0.35, 2, true);
      rivalExplode(eng, r, dc.x, dc.y, 40, Math.max(6, r.threatDps * 0.4), r.colorHex);
    }
  }
}

// ── state machine ────────────────────────────────────────────────────────────
function pickRivalMode(eng: Engine, r: Rival): RivalState {
  const p = eng.p, j = getJuice(eng);
  const opp = nearestOpponent(eng, r);
  const pd = Math.hypot(opp.x - r.x, opp.y - r.y);
  const playerDist = Math.hypot(p.x - r.x, p.y - r.y);
  const d = j.drop;
  if (d && d.dropT <= 0) {
    const c = dropCombatants(eng);
    const rIn = c.rivalsIn.includes(r);
    const anyIn = c.count > 0;
    if (rIn && c.count >= 2) return 'duel';
    if (rIn || anyIn || Math.hypot(d.x - r.x, d.y - r.y) < 480) return 'contest';
  }
  const lb = j.loot;
  if (lb) {
    const rd = Math.hypot(lb.x - r.x, lb.y - r.y);
    if (rd <= 46 + r.r) return 'contest';
    if (pd < RIVAL_DUEL_RANGE && (r.calmT <= 0 || !opp.isPlayer || r.aggroT > 0)) return 'duel';
    if (rd < 480 || Math.hypot(lb.x - p.x, lb.y - p.y) < 190) return 'contest';
  }
  if (pd < RIVAL_DUEL_RANGE && (r.calmT <= 0 || !opp.isPlayer || r.aggroT > 0)) return 'duel';
  if (r.aggroT > 0) return 'hunt';
  if (pd < 360 || playerDist < 360 || eng.queryEnemies(r.x, r.y, 420).length > 0) return 'hunt';
  return 'loot';
}

function attackReach(r: Rival): number {
  const ws = r.ws;
  switch (r.weapon.def.archetype) {
    case 'melee_arc': return clamp(ws.range + 12, 46, 112);
    case 'orbit': return clamp(ws.radius || 36, 30, 50) + 16;
    case 'mine': return 150;
    case 'lob_aoe': return clamp(ws.range, 110, 300);
    case 'chain_lightning': return clamp(ws.range, 140, 300);
    case 'flamethrower': return clamp(ws.range, 90, 165);
    case 'shotgun': return clamp(ws.range, 100, 210);
    default: return clamp(ws.range, 140, 320);
  }
}

function attackNeedsLos(arch: WeaponArchetype): boolean {
  return arch === 'bullet' || arch === 'shotgun' || arch === 'burst' || arch === 'laser'
    || arch === 'boomerang' || arch === 'drone_summon' || arch === 'flamethrower';
}

function hasLos(eng: Engine, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  const steps = Math.ceil(d / 16);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (eng.hitsObstacle(x0 + dx * t, y0 + dy * t, 3)) return false;
  }
  return true;
}


/** One rival's tick — loots, contests, hunts, duels (player or a rival), retreats, casts, attacks. */
function updateRivalOne(eng: Engine, r: Rival, dt: number) {
  const p = eng.p, j = getJuice(eng);

  // timers
  r.inv = Math.max(0, r.inv - dt);
  r.flash = Math.max(0, r.flash - dt);
  r.squash = Math.max(0, r.squash - dt * 5);
  r.rageT = Math.max(0, r.rageT - dt);
  r.magnetT = Math.max(0, r.magnetT - dt);
  r.attackCD = Math.max(0, r.attackCD - dt);
  r.abilityCD = Math.max(0, r.abilityCD - dt);
  r.lootAtkCD = Math.max(0, r.lootAtkCD - dt);
  r.clashCD = Math.max(0, r.clashCD - dt);
  r.crateCD = Math.max(0, r.crateCD - dt);
  r.aggroT = Math.max(0, r.aggroT - dt);
  r.calmT = Math.max(0, r.calmT - dt);
  r.sawCD = Math.max(0, r.sawCD - dt);
  r.orbitCD = Math.max(0, r.orbitCD - dt);
  r.ownOrbitPCD = Math.max(0, r.ownOrbitPCD - dt);
  r.ownOrbitECD = Math.max(0, r.ownOrbitECD - dt);
  r.strafeT -= dt;
  if (r.strafeT <= 0) { r.strafeT = 0.65 + Math.random() * 1.4; r.strafeDir = Math.random() < 0.5 ? 1 : -1; }

  // follow wave / cycle scaling mid-life
  const liveWave = Math.max(1, eng.wave), liveCycle = Math.max(0, eng.cycle);
  if (liveWave !== r.wave || liveCycle !== r.cycle) {
    const dw = Math.max(0, liveWave - r.wave), dc = Math.max(0, liveCycle - r.cycle);
    r.wave = liveWave; r.cycle = liveCycle;
    if (dw > 0) r.maxHp = Math.round(r.maxHp * (1 + RIVAL_WAVE_HP * dw));
    if (dc > 0) r.maxHp = Math.round(r.maxHp * (1 + RIVAL_CYCLE_HP * dc));
    r.hp = Math.min(r.maxHp, r.hp + r.maxHp * 0.04 * Math.min(3, dw + dc));
  }
  recalcRival(r);
  rivalCheckLevel(eng, r);
  if (r.dead) return;

  // retreat: below 28% HP → run for heals/shields until 42% HP or 5.5s
  const hpFrac = r.hp / Math.max(1, r.maxHp);
  if (r.retreatT > 0) {
    r.retreatT += dt;
    if (hpFrac >= 0.42 || r.retreatT > 5.5) r.retreatT = 0;
  } else if (hpFrac < 0.28) r.retreatT = 0.001;

  const contestedNow = rivalIsContested(eng, r);
  const baseMode = pickRivalMode(eng, r);
  r.mode = r.retreatT > 0 && !contestedNow ? 'retreat' : baseMode;

  const opp0 = nearestOpponent(eng, r);
  const oppDist0 = Math.hypot(opp0.x - r.x, opp0.y - r.y);

  // ability casts
  if (r.castKind) {
    r.castT -= dt;
    if (r.castT <= 0) {
      execRivalCast(eng, r);
      if (r.dead || eng.phase !== 'playing') return;
    }
  } else if (r.abilityCD <= 0 && r.mode !== 'loot' && oppDist0 < 320) {
    startRivalCast(eng, r);
  }

  // ── movement intent (toward/away from the nearest opponent) ────────────────
  const opp = nearestOpponent(eng, r);
  const pd = Math.hypot(opp.x - r.x, opp.y - r.y) || 1;
  const ux = (opp.x - r.x) / pd, uy = (opp.y - r.y) / pd;
  const spd = r.moveSpeed;
  let mvx = 0, mvy = 0;
  const size = eng.size;
  switch (r.mode) {
    case 'loot': {
      const t = findLootTarget(eng, r);
      if (t) {
        const dx = t.x - r.x, dy = t.y - r.y, d = Math.hypot(dx, dy) || 1;
        if (d > 7) { mvx = (dx / d) * spd * 0.92; mvy = (dy / d) * spd * 0.92; }
      } else {
        const a = eng.anim * 0.45 + r.hero.name.length + r.slot;
        const gx = size / 2 + Math.cos(a) * 110, gy = size / 2 + Math.sin(a * 1.3) * 110;
        const dx = gx - r.x, dy = gy - r.y, d = Math.hypot(dx, dy) || 1;
        if (d > 16) { mvx = (dx / d) * spd * 0.55; mvy = (dy / d) * spd * 0.55; }
      }
      break;
    }
    case 'hunt': {
      const e = nearestEnemyTo(eng, r.x, r.y, 460);
      const eD = e ? Math.hypot(e.x - r.x, e.y - r.y) : 1e9;
      const goOpp = !e || (pd < 300 && eD > pd * 1.15) || (r.aggroT > 0 && pd < eD);
      const tx = goOpp ? opp.x : e!.x, ty = goOpp ? opp.y : e!.y;
      const dx = tx - r.x, dy = ty - r.y, d = Math.hypot(dx, dy) || 1;
      const want = goOpp ? 134 : 104;
      const radial = d > want + 18 ? 1 : d < want - 18 ? -0.85 : 0;
      mvx = (dx / d) * radial * spd - (dy / d) * r.strafeDir * spd * 0.62;
      mvy = (dy / d) * radial * spd + (dx / d) * r.strafeDir * spd * 0.62;
      break;
    }
    case 'duel': {
      const want = 116;
      const radial = pd > want + 16 ? 1 : pd < want - 16 ? -1 : 0;
      mvx = ux * radial * spd * 0.9 - uy * r.strafeDir * spd * 0.78;
      mvy = uy * radial * spd * 0.9 + ux * r.strafeDir * spd * 0.78;
      const margin = 46;
      if (r.x < margin) mvx += spd; else if (r.x > size - margin) mvx -= spd;
      if (r.y < margin) mvy += spd; else if (r.y > size - margin) mvy -= spd;
      break;
    }
    case 'contest': {
      const dr = j.drop;
      if (dr && dr.dropT <= 0) {
        const dx = dr.x - r.x, dy = dr.y - r.y, d = Math.hypot(dx, dy) || 1;
        if (d > dr.r * 0.6) { mvx = (dx / d) * spd; mvy = (dy / d) * spd; }
        else { mvx = (-dy / d) * r.strafeDir * spd * 0.36; mvy = (dx / d) * r.strafeDir * spd * 0.36; }
      } else if (j.loot) {
        const lb = j.loot;
        const tx = clamp(lb.x + lb.vx * 0.22, 30, size - 30), ty = clamp(lb.y + lb.vy * 0.22, 30, size - 30);
        const dx = tx - r.x, dy = ty - r.y, d = Math.hypot(dx, dy) || 1;
        if (d > 16) { mvx = (dx / d) * spd; mvy = (dy / d) * spd; }
      }
      break;
    }
    case 'retreat': {
      const pk = findHealPickup(eng, r);
      if (pk) {
        const dx = pk.x - r.x, dy = pk.y - r.y, d = Math.hypot(dx, dy) || 1;
        mvx = (dx / d) * spd * 1.05; mvy = (dy / d) * spd * 1.05;
      } else {
        mvx = -ux * spd - uy * r.strafeDir * spd * 0.38;
        mvy = -uy * spd + ux * r.strafeDir * spd * 0.38;
        if (r.x < 96 || r.y < 96 || r.x > size - 96 || r.y > size - 96) {
          const cx = size / 2 - r.x, cy = size / 2 - r.y, cd = Math.hypot(cx, cy) || 1;
          mvx += (cx / cd) * spd * 0.7; mvy += (cy / cd) * spd * 0.7;
        }
      }
      break;
    }
  }

  // ── movement integration ──────────────────────────────────────────────────
  if (r.dashT > 0) {
    r.dashT -= dt;
    r.vx = r.dashDx * 345; r.vy = r.dashDy * 345;
    if (!r.dashHitP && Math.hypot(p.x - r.x, p.y - r.y) <= p.r + r.r + 4) {
      r.dashHitP = true;
      if (eng.hurtPlayer(r.dashDmg * PVP_PLAYER_DMG, r.x, r.y)) eng.spark(p.x, p.y, r.colorCss, 8, 120, 0.25, 2, true);
    }
    for (const o of eng.rivals) {
      if (!o || o === r || !o.hasSpawned || o.dead || r.dashHitR.includes(o.slot)) continue;
      if (Math.hypot(o.x - r.x, o.y - r.y) <= o.r + r.r + 4) {
        r.dashHitR.push(o.slot);
        damageRivalByPlayer(eng, r.dashDmg, r.x, r.y, 'ability', true, 150, o, r);
        if (r.dead) return;
      }
    }
    for (const e of eng.queryEnemies(r.x, r.y, r.r + 6)) {
      if (e.dead || r.dashHitE.includes(e.id)) continue;
      r.dashHitE.push(e.id);
      damageEnemy(eng, e, r.dashDmg * 0.8, { rival: r, knock: 150, ang: Math.atan2(e.y - r.y, e.x - r.x) });
    }
    if (r.dashT <= 0) { r.dashHitP = false; r.dashHitE.length = 0; r.dashHitR.length = 0; }
  } else {
    if (r.castKind) { mvx *= 0.3; mvy *= 0.3; }
    const k = 1 - Math.exp(-dt * 9);
    r.vx += (mvx - r.vx) * k; r.vy += (mvy - r.vy) * k;
  }
  r.x += r.vx * dt; r.y += r.vy * dt;
  eng.pushOut(r, r.r - 1);
  const lim = r.r + 6;
  r.x = clamp(r.x, lim, size - lim); r.y = clamp(r.y, lim, size - lim);
  const spdNow = Math.hypot(r.vx, r.vy);
  if (spdNow > 14) r.anim += dt * (4 + spdNow / 22); else r.anim = 0;

  // body push with the player (both get displaced, rival more)
  if (r.dashT <= 0) {
    const sx = r.x - p.x, sy = r.y - p.y, sd = Math.hypot(sx, sy) || 0.01, minD = (r.r + p.r) * 0.82;
    if (sd < minD) {
      const push = (minD - sd) * 0.5;
      r.x += (sx / sd) * push; r.y += (sy / sd) * push;
      p.x -= (sx / sd) * push * 0.6; p.y -= (sy / sd) * push * 0.6;
    }
  }
  // enemy body separation + clash damage (mutual)
  if (r.dashT <= 0) {
    for (const e of eng.queryEnemies(r.x, r.y, r.r + 34)) {
      if (e.dead || e.spawnT > 0) continue;
      const ex = r.x - e.x, ey = r.y - e.y, ed = Math.hypot(ex, ey) || 0.01, minE = (r.r + e.r) * 0.78;
      if (ed >= minE) continue;
      const push = (minE - ed) * (e.def.behavior === 'boss' ? 0.25 : 0.55);
      r.x += (ex / ed) * push; r.y += (ey / ed) * push;
      if (e.def.behavior !== 'boss') { e.x -= (ex / ed) * push * 0.85; e.y -= (ey / ed) * push * 0.85; }
      if (r.clashCD <= 0 && r.mode !== 'loot') {
        r.clashCD = 0.5;
        damageEnemy(eng, e, Math.max(4, r.threatDps * 0.55), { rival: r, knock: 60, ang: Math.atan2(e.y - r.y, e.x - r.x) });
        if (!r.dead) eng.hitRivalByEnemy(e.def.damage * 0.45, e.x, e.y, e, r);
        if (r.dead) return;
      }
      if (r.dead) return;
    }
  }

  // ── contest races: Supply Drop + Golden Loot Bug ──────────────────────────
  const d = j.drop;
  if (d && d.dropT <= 0) {
    const c = dropCombatants(eng);
    const rIn = c.rivalsIn.includes(r);
    if (rIn) {
      if (c.count >= 2) {
        r.captureProg += dt * 0.5;
        if (!r.wasContested) {
          r.wasContested = true;
          eng.toast('CONTESTED!', 'تنافس على صندوق الإمداد!', 'warn');
          sfx.play('telegraph');
        }
        if (Math.random() < 0.5) eng.spark(d.x + (Math.random() - 0.5) * 32, d.y + (Math.random() - 0.5) * 20, r.colorCss, 1, 45, 0.25, 1, true);
      } else {
        r.wasContested = false;
        r.captureProg += dt;
      }
    } else {
      r.wasContested = false;
      r.captureProg = Math.max(0, r.captureProg - dt * 0.65);
    }
    if (j.drop === d && r.captureProg >= d.need + 0.35) claimDropForRival(eng, r, d);
  } else {
    r.wasContested = false;
    const lb = j.loot;
    if (lb && r.mode !== 'loot') {
      const rd = Math.hypot(lb.x - r.x, lb.y - r.y);
      let oppNear = Math.hypot(lb.x - p.x, lb.y - p.y) <= 48;
      if (!oppNear) {
        for (const o of eng.rivals) {
          if (o && o !== r && o.hasSpawned && !o.dead && Math.hypot(lb.x - o.x, lb.y - o.y) <= 48) { oppNear = true; break; }
        }
      }
      if (rd <= 46 + r.r) {
        r.captureProg += dt * (oppNear ? 0.5 : 1);
        if (oppNear) {
          if (!r.wasContested) {
            r.wasContested = true;
            eng.toast('CONTESTED!', 'تنافس على الخنفساء الذهبية!', 'warn');
            sfx.play('telegraph');
          }
        } else r.wasContested = false;
        if (r.lootAtkCD <= 0) {
          r.lootAtkCD = 0.55;
          const alive = !!j.loot;
          hitLootBugAt(eng, lb.x, lb.y, 30, Math.max(8, r.threatDps * 0.75), Math.atan2(lb.y - r.y, lb.x - r.x));
          if (alive && !j.loot) rivalJackpot(eng, r, lb.x, lb.y);
        }
        if (j.loot && r.captureProg >= RIVAL_BUG_CAPTURE) {
          const alive = !!j.loot;
          hitLootBugAt(eng, lb.x, lb.y, 90, lb.hp + 999, Math.atan2(lb.y - r.y, lb.x - r.x));
          if (alive && !j.loot) rivalJackpot(eng, r, lb.x, lb.y);
          r.captureProg = 0;
        }
      } else {
        r.captureProg = Math.max(0, r.captureProg - dt * 0.65);
      }
    } else {
      r.captureProg = Math.max(0, r.captureProg - dt * 0.65);
    }
  }
  if (r.dead) return;

  updateRivalLoot(eng, r, dt);
  if (r.dead) return;
  rivalOrbitBlades(eng, r, dt);
  if (r.dead) return;

  // ── aim + attacks ─────────────────────────────────────────────────────────
  const eNear = nearestEnemyTo(eng, r.x, r.y, 440);
  const eDist = eNear ? Math.hypot(eNear.x - r.x, eNear.y - r.y) : 1e9;
  const oppNow = nearestOpponent(eng, r);
  const pdOpp = Math.hypot(oppNow.x - r.x, oppNow.y - r.y);
  let tx = 0, ty = 0, hasTarget = false;
  let chosenOpp: RivalOpponent | null = null;
  if (r.mode === 'duel' || r.mode === 'retreat') {
    tx = oppNow.x + oppNow.vx * 0.12; ty = oppNow.y + oppNow.vy * 0.12; hasTarget = true; chosenOpp = oppNow;
  } else if (r.mode === 'contest') {
    if (pdOpp < 190) { tx = oppNow.x + oppNow.vx * 0.12; ty = oppNow.y + oppNow.vy * 0.12; hasTarget = true; chosenOpp = oppNow; }
    else if (eNear && eDist < 320) { tx = eNear.x; ty = eNear.y; hasTarget = true; }
  } else if (r.mode === 'hunt') {
    if (eNear && (eDist < pdOpp * 0.85 || r.aggroT > 0)) { tx = eNear.x; ty = eNear.y; hasTarget = true; }
    else if (pdOpp < 360) { tx = oppNow.x + oppNow.vx * 0.12; ty = oppNow.y + oppNow.vy * 0.12; hasTarget = true; chosenOpp = oppNow; }
    else if (eNear) { tx = eNear.x; ty = eNear.y; hasTarget = true; }
  } else if (r.aggroT > 0) {
    if (eNear && eDist < 260) { tx = eNear.x; ty = eNear.y; hasTarget = true; }
    else if (pdOpp < 300) { tx = oppNow.x + oppNow.vx * 0.12; ty = oppNow.y + oppNow.vy * 0.12; hasTarget = true; chosenOpp = oppNow; }
  }
  if (hasTarget) {
    const wantAng = Math.atan2(ty - r.y, tx - r.x);
    r.aimAng += angDiff(wantAng, r.aimAng) * Math.min(1, dt * 11);
    r.face = Math.cos(r.aimAng) >= 0 ? 1 : -1;
  } else if (Math.abs(r.vx) > 20) r.face = r.vx > 0 ? 1 : -1;

  if (hasTarget && r.attackCD <= 0 && !r.castKind && r.dashT <= 0) {
    const arch = r.weapon.def.archetype;
    const dist = Math.hypot(tx - r.x, ty - r.y);
    if (dist <= attackReach(r) && (!attackNeedsLos(arch) || hasLos(eng, r.x, r.y - 2, tx, ty))) {
      rivalFire(eng, r, Math.atan2(ty - r.y, tx - r.x), { x: tx, y: ty }, chosenOpp, pdOpp);
      // slightly slower fire rate when the target is the player (3-rival fairness)
      const slow = chosenOpp?.isPlayer ? PVP_PLAYER_RATE_SLOW : 1;
      r.attackCD = (1 / Math.max(0.2, r.attackRate)) * slow;
    }
  }

  updateRivalSubs(eng, r, dt);
  if (r.dead) return;
  updateRivalProjs(eng, r, dt);
}

/**
 * Manager for all 3 rival slots: staggered first spawns, independent
 * respawns (fresh shinobi, escalating), per-rival AI ticks, pairwise body
 * separation, and a global rival-projectile cap for mobile FPS.
 */
export function updateRivals(eng: Engine, dt: number) {
  if (eng.phase !== 'playing') return;
  if (!eng.rivals || eng.rivals.length === 0) eng.rivals = createRivalSlots(eng);
  for (let slot = 0; slot < eng.rivals.length; slot++) {
    const r = eng.rivals[slot];
    if (!r) continue;
    if (r.dead || !r.hasSpawned) {
      r.respawnT -= dt;
      if (r.respawnT <= 0) {
        const fresh = spawnRival(eng, slot, r.res);
        eng.rivals[slot] = fresh;
        const returning = fresh.res > 0;
        eng.ring(fresh.x, fresh.y, fresh.colorCss, 64, 0.55);
        eng.ring(fresh.x, fresh.y, '#ffd24a', 36, 0.4);
        eng.spark(fresh.x, fresh.y, fresh.colorCss, 22, 175, 0.6, 2, true);
        eng.spark(fresh.x, fresh.y, '#ffd24a', 10, 120, 0.45, 1, true);
        eng.addFloater(fresh.x, fresh.y - fresh.r - 16, returning ? `R${slot + 1} RETURNS! LV.${fresh.level}` : `R${slot + 1} SHINOBI!`, fresh.colorLight, true);
        eng.toast(returning ? `R${slot + 1} RETURNS!` : `R${slot + 1} SHINOBI RIVAL!`, `${fresh.hero.name} • ${fresh.weapon.def.name}`, 'warn');
        sfx.play('telegraph'); sfx.play('boss');
      }
      continue;
    }
    updateRivalOne(eng, r, dt);
    if (eng.phase !== 'playing') return;
  }
  // pairwise rival body separation (rival-vs-rival contact)
  const list = eng.rivals;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a || !a.hasSpawned || a.dead) continue;
    for (let k = i + 1; k < list.length; k++) {
      const b = list[k];
      if (!b || !b.hasSpawned || b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, minD = (a.r + b.r) * 0.82;
      if (d < minD) {
        const push = ((minD - d) / d) * 0.4;
        a.x -= dx * push; a.y -= dy * push;
        b.x += dx * push; b.y += dy * push;
      }
    }
  }
  // global rival projectile cap (all 3 rivals together)
  let total = 0;
  for (const r of list) if (r) total += r.projs.length;
  while (total > 180) {
    let trimmed = false;
    for (const r of list) {
      if (r && r.projs.length > 0 && total <= 180) { r.projs.shift(); total--; trimmed = true; }
    }
    if (!trimmed) break;
  }
}

/** Back-compat alias (single-rival call sites). */
export function updateRival(eng: Engine, dt: number) {
  updateRivals(eng, dt);
}
