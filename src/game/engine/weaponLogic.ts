// ─────────────────────────────────────────────────────────────────────────────
// Single-weapon logic: snappier reloads, bigger mags, Lv.5 evolution,
// stackable Relic cards, ammo/heat, 12 archetypes.
// ─────────────────────────────────────────────────────────────────────────────
import type { WeaponArchetype, WeaponDef } from '../types';
import { WEAPONS } from '../data/autoLoader';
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

const RELIC_CARD_MAP = new WeakMap<LevelCard, RelicId>();
const RELIC_KIND: Record<RelicId, UpgKind> = {
  boom: 'dmg', ricochet: 'multi', chain: 'crit', leech: 'reload', saw: 'rate', nova: 'multi',
};
const RELIC_LINE_MAP: Record<string, RelicId> = Object.fromEntries(
  RELIC_IDS.map((id) => [RELIC_META[id].line, id]),
) as Record<string, RelicId>;

// ── Overclock cards (التطوير الجبار) — tagged like Relic cards ───────────────
const OC_CARD_MAP = new WeakMap<LevelCard, number>();

function getRelicFromCard(card: LevelCard): RelicId | null {
  if (card.type !== 'upgrade') return null;
  if (OC_CARD_MAP.has(card)) return null; // never misread an Overclock card as a Relic
  const hit = RELIC_CARD_MAP.get(card);
  if (hit) return hit;
  return RELIC_LINE_MAP[card.line] ?? null;
}

function overclockCard(eng: Engine): LevelCard {
  const w = eng.weapon;
  const cur = Math.max(0, Math.floor(eng.overclockLevel) || 0);
  const a = computeStats(w.def, w.upg, ONE, cur);
  const b = computeStats(w.def, w.upg, ONE, cur + 1);
  const ch = MULTI[w.def.archetype];
  const stats = (s: WStats) =>
    `DMG ${Math.round(s.damage)} • ${s.rate.toFixed(1)}/s • ${ch.line} ${ch.fmt ? ch.fmt(ch.get(s)) : ch.get(s)}`;
  const card: LevelCard = {
    type: 'upgrade',
    kind: 'dmg', // dummy kind — applyCard intercepts via OC_CARD_MAP before generic upgrades
    title: '⚡ OVERCLOCK +1',
    line: 'OVERCLOCK • التطوير الجبار',
    before: stats(a),
    after: stats(b),
    from: cur,
    to: cur + 1,
    icon: '⚡',
  };
  OC_CARD_MAP.set(card, 1);
  return card;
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

export function computeStats(def: WeaponDef, upg: Upg, m: { dmg: number; rate: number; crit: number }, oc = 0): WStats {
  const totalUpg = upg.dmg + upg.rate + upg.multi + upg.reload + upg.crit;
  const evo = totalUpg >= 4 ? 1 : 0; // Lv.5+ Evolution bonus!
  const mu = upg.multi + evo;
  // ── Overclock (التطوير الجبار): stackable god-tier bonus beyond Lv.5 ──
  const ocLv = Math.max(0, Math.floor(oc) || 0);
  const ocDmg = 1 + 0.45 * ocLv;   // +45% weapon damage per Overclock level
  const ocRate = 1 + 0.3 * ocLv;   // +30% fire rate per Overclock level
  let pellets = def.pellets ?? 1, burst = def.burst ?? 1, pierce = def.pierce ?? 0, chain = def.chain ?? 0;
  let count = def.count ?? 1, spread = def.spread ?? 0, radius = def.radius ?? 0, range = def.range ?? 240;

  // Heavy bullet weapons naturally punch through at least 1 extra foe
  if (def.archetype === 'bullet' && def.damage >= 28) pierce += 1;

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

  // Overclock: +2 to the archetype's signature channel per level
  // (projectiles / pellets / pierce / chains / blades / burst / blast)
  if (ocLv > 0) {
    const add = 2 * ocLv;
    switch (def.archetype) {
      case 'bullet': pierce += add; break;
      case 'shotgun': pellets += add; break;
      case 'burst': burst += add; break;
      case 'melee_arc': spread += 10 * add; range += 3 * add; break;
      case 'boomerang': case 'laser': pellets += add; break;
      case 'lob_aoe': radius = (radius || 50) * (1 + 0.18 * add); break;
      case 'chain_lightning': chain += add; break;
      case 'orbit': case 'mine': case 'drone_summon': count += add; break;
      case 'flamethrower': range *= 1 + 0.12 * add; break;
    }
  }

  const rl = Math.pow(0.84, upg.reload);
  return {
    damage: def.damage * (1 + 0.25 * upg.dmg) * (evo ? 1.25 : 1) * m.dmg * ocDmg,
    rate: Math.max(0.25, def.fireRate * (1 + 0.18 * upg.rate) * (evo ? 1.15 : 1) * m.rate * ocRate),
    pellets, burst, pierce, chain, count, spread, radius: def.archetype === 'mine' ? (def.radius ?? 50) * (1 + 0.15 * ocLv) : radius, range,
    speed: def.speed ?? 340,
    mag: def.ammoMode === 'ammo' ? Math.max(3, Math.round((def.mag ?? 8) * 1.5 * (1 + 0.22 * upg.reload))) : 0,
    reload: Math.max(0.45, (def.reload ?? 1.4) * 0.62 * rl),
    heat: (def.heat ?? 0.05) * 0.8 * rl,
    cool: (def.cool ?? 0.4) * 1.35 / rl,
    crit: Math.min(0.95, (def.crit ?? 0.05) + m.crit + 0.08 * upg.crit + 0.04 * ocLv),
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

  // 1. Always offer 1 weapon upgrade card (shows EVOLVE at Lv.4 -> Lv.5)
  cards.push(upgradeCard(w.def, w.upg, w.level, kinds[0]));

  // 2. Offer 2 permanent stackable Relics (break single-weapon limits!)
  const nRelics = Math.min(2, openRelics.length);
  for (let i = 0; i < nRelics; i++) cards.push(relicCard(eng, openRelics[i]));

  // Fill any missing Relic slots with extra weapon upgrades
  for (let i = 1; cards.length < 3 && i < kinds.length; i++) {
    cards.push(upgradeCard(w.def, w.upg, w.level, kinds[i]));
  }

  // 3. Offer 1 weapon swap card keeping almost all your level!
  const newLevel = Math.max(1, w.level - 1);
  for (const s of swaps) cards.push({ type: 'swap', weapon: s, newLevel });

  // 4. Wave 8+: guaranteed Overclock card in the pool (modal stays at 4 cards;
  //    the Armory drop every 2 waves covers weapon swaps from here on)
  if (eng.overclockUnlocked) {
    cards.unshift(overclockCard(eng));
    if (cards.length > 4) cards.pop();
  }
  return cards;
}

// ── Armory Weapon Crate (weapon_break intermission) ──────────────────────────
// 3–4 distinct weapons at the player's CURRENT weapon level — swapping from
// the crate never penalizes weapon level. Reuses the level-up card modal.
export function buildArmoryCards(eng: Engine): LevelCard[] {
  const keepLevel = Math.max(1, eng.weapon.level);
  const pool = pickSwaps(eng, 4);
  const cards: LevelCard[] = pool.map((s) => ({ type: 'swap' as const, weapon: s, newLevel: keepLevel }));
  // Pad to at least 3 offers with upgrades of the current weapon if the
  // weapon pool runs dry (e.g. every weapon already unlocked/owned tier).
  const kinds = availableKinds(eng.weapon.def);
  let guard = 0;
  while (cards.length < 3 && guard++ < 6) {
    cards.push(upgradeCard(eng.weapon.def, eng.weapon.upg, eng.weapon.level, kinds[cards.length % kinds.length]));
  }
  return cards;
}

export function applyCard(eng: Engine, card: LevelCard) {
  const relicId = getRelicFromCard(card);
  if (relicId) {
    addRelic(eng, relicId);
    return;
  }
  // ── Overclock (التطوير الجبار): stackable beyond Lv.5, no weapon-level change ──
  if (OC_CARD_MAP.has(card)) {
    eng.overclockLevel = Math.max(0, Math.floor(eng.overclockLevel) || 0) + 1;
    eng.ocSuperRounds = true; // explosive golden super-rounds from the first pick
    eng.refreshStats();
    const p = eng.p;
    eng.ring(p.x, p.y, '#ffb020', 96, 0.6);
    eng.ring(p.x, p.y, '#ff3a5a', 64, 0.45);
    eng.spark(p.x, p.y - 6, '#ffb020', 34, 185, 0.7, 2, true);
    eng.spark(p.x, p.y - 6, '#ff3a5a', 20, 145, 0.6, 2, true);
    eng.shake(6);
    eng.toast(`⚡ OVERCLOCK Lv.${eng.overclockLevel}!`, 'التطوير الجبار! +45% ضرر +30% سرعة', 'upgrade');
    sfx.play('levelup'); sfx.play('boss');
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
  const d = 3 + getWeaponSprite(eng.weapon.def).muzzle - eng.weapon.kick;
  return { x: p.x + Math.cos(a) * d, y: p.y + 1 + Math.sin(a) * d };
}

function mk(eng: Engine, x: number, y: number, ang: number, speed: number, o: Partial<Bullet>): Bullet {
  const ws = eng.ws, def = eng.weapon.def;
  return {
    x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r: 2,
    dmg: ws.damage * feverDmgMult(eng),
    life: 1, maxLife: 1, pierce: 0, hit: [],
    color: px(def.color), kind: 'bullet',
    crit: Math.min(0.95, ws.crit + feverCritAdd(eng)),
    critMult: ws.critMult, knock: ws.knock, status: def.status,
    statusChance: ws.statusChance, aoe: 0, ox: x, oy: y, ret: false, speed, grow: 0, tx: 0, ty: 0, spin: 0, trail: 0, maxDist: 0, size: 2, ...o,
  };
}

function flash(eng: Engine, m: { x: number; y: number }) {
  const col = css(eng.weapon.def.color);
  const oc = eng.overclockLevel > 0;
  eng.weapon.flash = oc ? 0.17 : 0.08;
  eng.spark(m.x, m.y, col, oc ? 10 : 4, oc ? 155 : 95, oc ? 0.22 : 0.14, 2, true);
  eng.spark(m.x, m.y, '#ffffff', oc ? 5 : 2, oc ? 115 : 65, oc ? 0.14 : 0.09, 1, true);
  if (oc) eng.spark(m.x, m.y, '#ffb020', 6, 130, 0.2, 2, true); // golden overclock sparks
}

function shoot(eng: Engine, n: number, tight: boolean) {
  const ws = eng.ws, def = eng.weapon.def, a = eng.aimCur, m = eng.muzzle();
  const spread = tight ? 0 : ((ws.spread || def.spread || 0) * Math.PI) / 180;
  const shot = def.archetype === 'shotgun';
  const heavy = !shot && def.damage >= 28;
  // Overclock super-rounds: heavier tracers that detonate on death (combat.ts)
  const oc = eng.ocSuperRounds ? Math.max(1, Math.floor(eng.overclockLevel) || 1) : 0;
  const ocAoe = oc > 0 ? 26 + oc * 10 : 0;
  for (let i = 0; i < n; i++) {
    const off = n > 1 ? (i / (n - 1) - 0.5) * spread + (Math.random() - 0.5) * spread * 0.3 : (Math.random() - 0.5) * 0.04;
    const sp = ws.speed * (shot ? 0.86 + Math.random() * 0.28 : 1);
    eng.bullets.push(mk(eng, m.x, m.y, a + off, sp, {
      life: ws.range / sp, maxLife: ws.range / sp, pierce: ws.pierce,
      r: heavy ? 3 : 2,
      size: oc > 0 ? (heavy ? 6 : shot ? 4 : 5) : heavy ? 4 : shot ? 2 : 3,
      ...(oc > 0 ? { aoe: ocAoe } : {}),
    }));
  }
  flash(eng, m);
  eng.casing(m.x, m.y, a);
  if (heavy) eng.shake(1.8);
  eng.p.vx -= Math.cos(a) * (shot ? 26 : 5); eng.p.vy -= Math.sin(a) * (shot ? 26 : 5);
  eng.weapon.kick = shot ? 6 : heavy ? 5 : 3;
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
  hitLootBugSeg(eng, m.x, m.y, ex, ey, 5, dmg);
  eng.ebullets = eng.ebullets.filter((b) => segDist(b.x, b.y, m.x, m.y, ex, ey) > 6);
  for (const c of eng.crates) if (segDist(c.x, c.y, m.x, m.y, ex, ey) <= c.r + 3) eng.damageCrates(c.x, c.y, 2, 1);
  eng.beams.push({ pts: [m.x, m.y, ex, ey], t: 0.17, max: 0.17, color: px(def.color), w: eng.overclockLevel > 0 ? 9 : 5, kind: 'laser' });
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
  if (!best) {
    const ex = m.x + Math.cos(a) * ws.range * 0.8, ey = m.y + Math.sin(a) * ws.range * 0.8;
    zig(m.x, m.y, ex, ey);
    hitLootBugSeg(eng, m.x, m.y, ex, ey, 8, dmg0);
  } else {
    const hit = new Set<number>();
    let cur: Enemy | null = best, cx = m.x, cy = m.y, dmg = dmg0;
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
