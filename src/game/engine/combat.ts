// ─────────────────────────────────────────────────────────────────────────────
// Combat resolution: damage, status effects, explosions, loot, projectiles,
// danger zones, pickups, PLUS Run Juice (Relics, Combo/Fever, Loot Bug,
// Supply Drops, Ground Decals).
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef, StatusHit } from '../types';
import { css } from '../pixel/palette';// ─────────────────────────────────────────────────────────────────────────────
// Combat resolution: damage, status effects, explosions, loot, projectiles,
// danger zones, pickups, PLUS Run Juice (Relics, Combo/Fever, Loot Bug,
// Supply Drops, Ground Decals).
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef, StatusHit } from '../types';
import { css } from '../pixel/palette';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import { LW, LH, type Bullet, type Enemy, type Zone } from './entities';

export interface HitOpts {
  crit?: boolean; knock?: number; ang?: number; status?: StatusHit; chance?: number; dot?: boolean; color?: string;
}

export type RelicId = 'boom' | 'ricochet' | 'chain' | 'leech' | 'saw' | 'nova';
export const RELIC_IDS: RelicId[] = ['boom', 'ricochet', 'chain', 'leech', 'saw', 'nova'];

export const RELIC_META: Record<
  RelicId,
  { title: string; line: string; icon: string; color: string; desc: (lv: number) => string }
> = {
  boom: { title: 'BOOM ON KILL', line: 'RELIC • BOOM', icon: '✹', color: '#ff7a3a', desc: (lv) => `${42 + lv * 10}px • ${35 + lv * 20}%` },
  ricochet: { title: 'RICOCHET SHOTS', line: 'RELIC • RICOCHET', icon: '⟠', color: '#38f0ff', desc: (lv) => `+${lv} BOUNCE` },
  chain: { title: 'ARC SPARK', line: 'RELIC • ARC', icon: 'ϟ', color: '#70e8ff', desc: (lv) => `${Math.min(85, 25 + lv * 14)}% ZAP` },
  leech: { title: 'VAMPIRISM', line: 'RELIC • LEECH', icon: '♥', color: '#6dff9a', desc: (lv) => `+${Math.round(3 + lv * 2.5)} HP` },
  saw: { title: 'ORBIT SAW', line: 'RELIC • SAW', icon: '✺', color: '#ffd24a', desc: (lv) => `${Math.min(5, lv)} BLADES` },
  nova: { title: 'SHOCKWAVE', line: 'RELIC • NOVA', icon: '◎', color: '#d07aff', desc: (lv) => `${Math.max(2.6, 5.5 - (lv - 1) * 0.55).toFixed(1)}s` },
};

export interface LootBug {
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number; life: number; maxLife: number;
  flash: number; turnT: number; ang: number;
}

export interface SupplyDrop {
  x: number; y: number; r: number;
  prog: number; need: number; life: number; maxLife: number;
  dropT: number;
}

export interface Decal {
  x: number; y: number; r: number; color: string;
  kind: 'splat' | 'scorch'; life: number; maxLife: number; seed: number;
}

export interface RunJuice {
  combo: number;
  comboTimer: number;
  bestCombo: number;
  feverT: number;
  feverNext: number;
  relics: Record<RelicId, number>;
  leechKills: number;
  sawAng: number;
  novaCD: number;
  nextLootT: number;
  nextDropT: number;
  loot: LootBug | null;
  drop: SupplyDrop | null;
  decals: Decal[];
  sawHit: WeakMap<Enemy, number>;
}

const LOOT_HIT_ID = -999;
let fxDepth = 0;

const juiceMap = new WeakMap<Engine, RunJuice>();
const bulletBounces = new WeakMap<Bullet, number>();
const colCache = new WeakMap<EnemyDef, [string, string]>();

const defCols = (d: EnemyDef): [string, string] => {
  let c = colCache.get(d);
  if (!c) { c = [css(d.sprite.primary), css(d.sprite.secondary)]; colCache.set(d, c); }
  return c;
};

export function getJuice(eng: Engine): RunJuice {
  let j = juiceMap.get(eng);
  if (!j) {
    j = {
      combo: 0,
      comboTimer: 0,
      bestCombo: 0,
      feverT: 0,
      feverNext: 15,
      relics: { boom: 0, ricochet: 0, chain: 0, leech: 0, saw: 0, nova: 0 },
      leechKills: 0,
      sawAng: 0,
      novaCD: 4.5,
      nextLootT: 18,
      nextDropT: 28,
      loot: null,
      drop: null,
      decals: [],
      sawHit: new WeakMap(),
    };
    juiceMap.set(eng, j);
  }
  return j;
}

export const getRelic = (eng: Engine, id: RelicId) => getJuice(eng).relics[id];
export const isFever = (eng: Engine) => getJuice(eng).feverT > 0;
export const feverDmgMult = (eng: Engine) => (isFever(eng) ? 1.25 : 1);
export const feverCritAdd = (eng: Engine) => (isFever(eng) ? 0.15 : 0);

export function addRelic(eng: Engine, id: RelicId): number {
  const j = getJuice(eng);
  const next = Math.min(5, j.relics[id] + 1);
  j.relics[id] = next;
  const meta = RELIC_META[id];
  const p = eng.p;
  eng.ring(p.x, p.y, meta.color, 44, 0.42);
  eng.spark(p.x, p.y - 6, meta.color, 16, 125, 0.5, 2, true);
  eng.toast(`${meta.title} Lv.${next}`, `Relic دائمة • ${meta.desc(next)}`, 'upgrade');
  sfx.play('levelup');
  eng.buzz(28);
  return next;
}

export function addDecal(eng: Engine, x: number, y: number, r: number, color: string, kind: 'splat' | 'scorch') {
  const j = getJuice(eng);
  if (j.decals.length >= 110) j.decals.shift();
  const maxLife = kind === 'scorch' ? 24 : 18;
  j.decals.push({ x, y, r, color, kind, life: maxLife, maxLife, seed: Math.random() * 100 });
}

function pickSpotNearPlayer(eng: Engine, minD: number, maxD: number): { x: number; y: number } {
  const p = eng.p;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = minD + Math.random() * (maxD - minD);
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    if (x > 52 && y > 52 && x < eng.size - 52 && y < eng.size - 52 && !eng.hitsObstacle(x, y, 16)) {
      return { x, y };
    }
  }
  const a = Math.random() * Math.PI * 2;
  return {
    x: Math.max(52, Math.min(eng.size - 52, p.x + Math.cos(a) * minD)),
    y: Math.max(52, Math.min(eng.size - 52, p.y + Math.sin(a) * minD)),
  };
}

function spawnLootBug(eng: Engine) {
  const j = getJuice(eng);
  const pos = pickSpotNearPlayer(eng, 115, 165);
  const maxHp = Math.max(50, Math.round(eng.ws.damage * 4.5 + eng.level * 18));
  j.loot = {
    x: pos.x, y: pos.y, vx: 0, vy: 0, r: 9,
    hp: maxHp, maxHp, life: 14, maxLife: 14,
    flash: 0, turnT: 0.4, ang: Math.random() * Math.PI * 2,
  };
  eng.ring(pos.x, pos.y, '#ffd24a', 36, 0.45);
  eng.toast('GOLDEN LOOT!', 'الخنفساء الذهبية هربت — اقتلها!', 'swap');
  sfx.play('swap');
}

function spawnSupplyDrop(eng: Engine) {
  const j = getJuice(eng);
  const pos = pickSpotNearPlayer(eng, 95, 155);
  j.drop = { x: pos.x, y: pos.y, r: 28, prog: 0, need: 2.5, life: 24, maxLife: 24, dropT: 0.75 };
  eng.ring(pos.x, pos.y, '#2ff0c0', 48, 0.55);
  eng.toast('SUPPLY DROP!', 'صندوق إمداد — قف داخل الدائرة!', 'info');
  sfx.play('telegraph');
}

function damageLootBug(eng: Engine, dmg: number, ang?: number) {
  const j = getJuice(eng);
  const lb = j.loot;
  if (!lb) return;
  lb.hp -= dmg;
  lb.flash = 0.09;
  if (ang !== undefined) {
    lb.vx += Math.cos(ang) * 55;
    lb.vy += Math.sin(ang) * 55;
  }
  eng.spark(lb.x, lb.y, '#ffd24a', 4, 95, 0.25, 1, true);
  eng.addFloater(lb.x, lb.y - 12, String(Math.max(1, Math.round(dmg))), '#ffe45a', false);
  sfx.play('hit');

  if (lb.hp <= 0) {
    j.loot = null;
    eng.ring(lb.x, lb.y, '#ffd24a', 60, 0.45);
    eng.ring(lb.x, lb.y, '#ffffff', 34, 0.22);
    eng.spark(lb.x, lb.y, '#ffd24a', 24, 175, 0.6, 2, true);
    eng.spark(lb.x, lb.y, '#ffffff', 12, 130, 0.35, 1, true);
    addDecal(eng, lb.x, lb.y, 12, '#ffd24a', 'splat');
    for (let i = 0; i < 14; i++) addPickup(eng, lb.x, lb.y, 'coin');
    addPickup(eng, lb.x, lb.y, 'heal');
    addPickup(eng, lb.x, lb.y, 'shield');
    for (let i = 0; i < 3; i++) addGem(eng, lb.x, lb.y, 15);
    eng.shake(6);
    eng.buzz(75);
    eng.toast('JACKPOT! ★', 'كنز ذهبي ضخم!', 'swap');
    sfx.play('levelup');
    sfx.play('coin');
  }
}

export function hitLootBugAt(eng: Engine, x: number, y: number, r: number, dmg: number, ang?: number): boolean {
  const lb = getJuice(eng).loot;
  if (!lb) return false;
  if (Math.hypot(lb.x - x, lb.y - y) <= lb.r + r) {
    damageLootBug(eng, dmg, ang);
    return true;
  }
  return false;
}

export function hitLootBugSeg(eng: Engine, x0: number, y0: number, x1: number, y1: number, r: number, dmg: number): boolean {
  const lb = getJuice(eng).loot;
  if (!lb) return false;
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((lb.x - x0) * dx + (lb.y - y0) * dy) / l2));
  const d = Math.hypot(lb.x - (x0 + dx * t), lb.y - (y0 + dy * t));
  if (d <= lb.r + r) {
    damageLootBug(eng, dmg, Math.atan2(dy, dx));
    return true;
  }
  return false;
}

function claimSupplyDrop(eng: Engine, d: SupplyDrop) {
  getJuice(eng).drop = null;
  eng.ring(d.x, d.y, '#2ff0c0', 95, 0.55);
  eng.spark(d.x, d.y, '#ffd24a', 22, 165, 0.55, 2, true);
  explode(eng, d.x, d.y, 95, Math.max(45, eng.ws.damage * 2.5), 'p', { color: '#2ff0c0', knock: 190 });
  eng.healPlayer(eng.p.maxHp * 0.3);
  eng.addShield(30);
  for (let i = 0; i < 6; i++) addPickup(eng, d.x, d.y, 'coin');
  const openRelics = RELIC_IDS.filter((id) => getRelic(eng, id) < 5);
  if (openRelics.length > 0) {
    addRelic(eng, openRelics[Math.floor(Math.random() * openRelics.length)]);
  } else {
    eng.addXp(Math.round(eng.xpToNext * 0.6));
    eng.toast('SUPPLY OPENED!', 'شفاء + درع + كوينز!', 'upgrade');
  }
}

export function updateRunJuice(eng: Engine, dt: number) {
  const j = getJuice(eng);
  if (eng.phase !== 'playing') return;

  // Decals fade
  for (const dc of j.decals) dc.life -= dt;
  if (j.decals.some((dc) => dc.life <= 0)) j.decals = j.decals.filter((dc) => dc.life > 0);

  // Combo & Fever timers
  if (j.feverT > 0) {
    j.feverT = Math.max(0, j.feverT - dt);
    j.comboTimer = Math.max(j.comboTimer, 0.4);
  }
  if (j.comboTimer > 0) {
    j.comboTimer -= dt;
    if (j.comboTimer <= 0) {
      j.combo = 0;
      j.feverNext = 15;
    }
  }

  // Relic: Orbit Saws (always active even with guns!)
  const sawLv = j.relics.saw;
  if (sawLv > 0) {
    const count = Math.min(5, sawLv);
    const radius = 36;
    j.sawAng += dt * 4.4;
    const dmg = Math.max(10, eng.ws.damage * (0.55 + 0.18 * sawLv) * feverDmgMult(eng));
    for (let i = 0; i < count; i++) {
      const a = j.sawAng + (i * Math.PI * 2) / count;
      const bx = eng.p.x + Math.cos(a) * radius;
      const by = eng.p.y + 2 + Math.sin(a) * radius * 0.9;
      for (const e of eng.queryEnemies(bx, by, 10)) {
        const last = j.sawHit.get(e) ?? -9;
        if (eng.anim - last < 0.36) continue;
        j.sawHit.set(e, eng.anim);
        damageEnemy(eng, e, dmg, { knock: 50, ang: Math.atan2(e.y - eng.p.y, e.x - eng.p.x) });
        eng.spark(bx, by, '#ffd24a', 3, 75, 0.18, 1, true);
      }
      hitLootBugAt(eng, bx, by, 10, dmg * 0.7, a);
      eng.ebullets = eng.ebullets.filter((eb) => {
        if (Math.hypot(eb.x - bx, eb.y - by) > 11) return true;
        eng.spark(eb.x, eb.y, '#ffffff', 3, 60, 0.15, 1, true);
        return false;
      });
    }
  }

  // Relic: Shockwave Nova
  const novaLv = j.relics.nova;
  if (novaLv > 0) {
    j.novaCD -= dt;
    if (j.novaCD <= 0) {
      j.novaCD = Math.max(2.6, 5.5 - (novaLv - 1) * 0.55);
      const r = 68 + novaLv * 14;
      const dmg = Math.max(18, eng.ws.damage * (1.2 + novaLv * 0.35) * feverDmgMult(eng));
      eng.ring(eng.p.x, eng.p.y, '#d07aff', r, 0.38);
      eng.ring(eng.p.x, eng.p.y, '#ffffff', r * 0.6, 0.2);
      eng.spark(eng.p.x, eng.p.y, '#d07aff', 14, 140, 0.4, 2, true);
      eng.shake(2.5);
      sfx.play('shot_orbit');
      for (const e of eng.queryEnemies(eng.p.x, eng.p.y, r)) {
        damageEnemy(eng, e, dmg, { knock: 165, ang: Math.atan2(e.y - eng.p.y, e.x - eng.p.x) });
      }
      hitLootBugAt(eng, eng.p.x, eng.p.y, r, dmg);
      eng.ebullets = eng.ebullets.filter((eb) => Math.hypot(eb.x - eng.p.x, eb.y - eng.p.y) > r);
    }
  }

  // Event 1: Golden Loot Bug
  if (!j.loot) {
    if (eng.time >= j.nextLootT) {
      j.nextLootT = eng.time + 38 + Math.random() * 14;
      spawnLootBug(eng);
    }
  } else {
    const lb = j.loot;
    lb.life -= dt;
    lb.flash = Math.max(0, lb.flash - dt);
    lb.turnT -= dt;
    const dx = lb.x - eng.p.x, dy = lb.y - eng.p.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (lb.turnT <= 0) {
      lb.turnT = 0.45 + Math.random() * 0.45;
      const flee = dist < 130 ? Math.atan2(dy, dx) : lb.ang;
      lb.ang = flee + (Math.random() - 0.5) * 1.4;
    }
    const spd = dist < 105 ? 78 : 54;
    lb.vx += (Math.cos(lb.ang) * spd - lb.vx) * Math.min(1, dt * 6);
    lb.vy += (Math.sin(lb.ang) * spd - lb.vy) * Math.min(1, dt * 6);
    lb.x += lb.vx * dt;
    lb.y += lb.vy * dt;
    if (lb.x < 40 || lb.x > eng.size - 40) { lb.ang = Math.PI - lb.ang; lb.x = Math.max(40, Math.min(eng.size - 40, lb.x)); }
    if (lb.y < 40 || lb.y > eng.size - 40) { lb.ang = -lb.ang; lb.y = Math.max(40, Math.min(eng.size - 40, lb.y)); }
    eng.pushOut(lb, lb.r);
    if (Math.random() < 0.25) eng.spark(lb.x, lb.y, '#ffd24a', 1, 20, 0.25, 1, true);
    if (lb.life <= 0) {
      eng.spark(lb.x, lb.y, '#ffd24a', 12, 90, 0.4, 2, true);
      j.loot = null;
      eng.toast('ESCAPED', 'هربت الخنفساء الذهبية', 'info');
    }
  }

  // Event 2: Supply Drop
  if (!j.drop) {
    if (eng.time >= j.nextDropT) {
      j.nextDropT = eng.time + 46 + Math.random() * 14;
      spawnSupplyDrop(eng);
    }
  } else {
    const d = j.drop;
    d.life -= dt;
    if (d.dropT > 0) {
      d.dropT = Math.max(0, d.dropT - dt);
      if (d.dropT === 0) {
        eng.ring(d.x, d.y, '#2ff0c0', 36, 0.35);
        eng.shake(2.5);
      }
    } else if (Math.hypot(eng.p.x - d.x, eng.p.y - d.y) <= d.r + eng.p.r) {
      d.prog += dt;
      if (Math.random() < 0.35) eng.spark(d.x + (Math.random() - 0.5) * 20, d.y + (Math.random() - 0.5) * 14, '#2ff0c0', 1, 35, 0.25, 1, true);
      if (d.prog >= d.need) claimSupplyDrop(eng, d);
    } else {
      d.prog = Math.max(0, d.prog - dt * 0.35);
    }
    if (d.life <= 0 && j.drop === d) j.drop = null;
  }

  void LW;
  void LH;
}

export function applyStatus(e: Enemy, hit: StatusHit) {
  const boss = e.def.behavior === 'boss';
  const d = hit.duration * (boss ? 0.4 : 1), pw = hit.power ?? 4;
  switch (hit.effect) {
    case 'burn': e.st.burn = Math.max(e.st.burn, d); e.dotPow.burn = Math.max(e.dotPow.burn, pw); break;
    case 'poison': e.st.poison = Math.max(e.st.poison, d * 1.3); e.dotPow.poison = Math.max(e.dotPow.poison, pw); break;
    case 'bleed': e.st.bleed = Math.max(e.st.bleed, d); e.dotPow.bleed = Math.max(e.dotPow.bleed, pw); break;
    case 'freeze': if (boss) e.st.slow = Math.max(e.st.slow, d); else e.st.freeze = Math.max(e.st.freeze, d); break;
    case 'slow': e.st.slow = Math.max(e.st.slow, d); break;
    case 'stun': e.st.stun = Math.max(e.st.stun, boss ? d * 0.4 : d); break;
    case 'armor_break': e.st.armor_break = Math.max(e.st.armor_break, d * 1.5); break;
    default: break;
  }
}

export function damageEnemy(eng: Engine, e: Enemy, dmg: number, o: HitOpts = {}): number {
  if (e.dead) return 0;
  let d = dmg;
  if (e.st.armor_break > 0) d *= 1.3;
  e.hp -= d;
  const [c1] = defCols(e.def);
  if (!o.dot) {
    e.flash = 0.09; e.squash = 1;
    let kn = o.knock ?? 0;
    if (o.status?.effect === 'knockback') kn += (o.status.power ?? 120);
    if (kn && o.ang !== undefined) {
      const kr = 1 - (e.def.knockResist ?? 0);
      e.vx += Math.cos(o.ang) * kn * kr * 2.2; e.vy += Math.sin(o.ang) * kn * kr * 2.2;
    }
    eng.spark(e.x, e.y, o.crit ? '#ffd24a' : c1, o.crit ? 8 : 4, o.crit ? 145 : 95, 0.3, o.crit ? 2 : 1);
    if (o.crit) eng.ring(e.x, e.y, '#ffd24a', 14 + e.r * 0.5, 0.16);
    sfx.play(o.crit ? 'crit' : 'hit');
    if (o.status && o.status.effect !== 'knockback' && Math.random() < (o.chance ?? o.status.chance)) applyStatus(e, o.status);

    // Relic: Arc Spark (chain lightning on hit)
    const chainLv = getRelic(eng, 'chain');
    if (chainLv > 0 && fxDepth === 0 && Math.random() < Math.min(0.85, 0.25 + chainLv * 0.14)) {
      const jumps = 1 + Math.floor(chainLv / 2);
      const hitSet = new Set<number>([e.id]);
      let cx = e.x, cy = e.y;
      const pts: number[] = [];
      fxDepth++;
      try {
        for (let k = 0; k < jumps; k++) {
          let next: Enemy | null = null, bestD = 96;
          for (const oe of eng.queryEnemies(cx, cy, 96)) {
            if (oe.dead || hitSet.has(oe.id)) continue;
            const dd = Math.hypot(oe.x - cx, oe.y - cy);
            if (dd < bestD) { bestD = dd; next = oe; }
          }
          if (!next) break;
          hitSet.add(next.id);
          const mx = (cx + next.x) * 0.5 + (Math.random() - 0.5) * 14;
          const my = (cy + next.y) * 0.5 + (Math.random() - 0.5) * 14;
          pts.push(cx, cy, mx, my, mx, my, next.x, next.y);
          damageEnemy(eng, next, Math.max(4, d * (0.45 + chainLv * 0.12)), { color: '#70e8ff' });
          cx = next.x; cy = next.y;
        }
        if (pts.length > 0) eng.beams.push({ pts, t: 0.13, max: 0.13, color: 0x70e8ff, w: 1, kind: 'bolt' });
      } finally {
        fxDepth--;
      }
    }
  }
  eng.addFloater(
    e.x + (Math.random() - 0.5) * 8,
    e.y - e.r - 3,
    String(Math.max(1, Math.round(d))),
    o.crit ? '#ffd24a' : o.dot ? (o.color ?? '#ff9a3a') : '#ffffff',
    !!o.crit,
  );
  if (e.hp <= 0) killEnemy(eng, e);
  return d;
}

/** Roll crit + apply a full weapon hit. */
export function hitEnemy(eng: Engine, e: Enemy, base: number, crit: number, critMult: number, knock: number, ang: number, status?: StatusHit, chance?: number) {
  const isCrit = Math.random() < crit;
  return damageEnemy(eng, e, base * (isCrit ? critMult : 1) * (0.94 + Math.random() * 0.12), { crit: isCrit, knock, ang, status, chance });
}

export interface ExplodeOpts { crit?: number; critMult?: number; knock?: number; status?: StatusHit; chance?: number; color?: string; hurtEnemies?: boolean }

export function explode(eng: Engine, x: number, y: number, r: number, dmg: number, team: 'p' | 'e', o: ExplodeOpts = {}) {
  const col = o.color ?? (team === 'p' ? '#ffb347' : '#ff5a4a');
  eng.ring(x, y, col, r, 0.3);
  eng.ring(x, y, '#ffffff', r * 0.55, 0.16);
  eng.spark(x, y, col, 14 + Math.round(r / 4), 145 + r, 0.5, 2, true);
  eng.spark(x, y, '#fff2c0', 9, 115, 0.3, 1, true);
  eng.spark(x, y, '#3a2a2a', 6, 90, 0.6, 2, false, 60);
  for (let i = 0; i < 3; i++) eng.smoke(x + (Math.random() - 0.5) * r * 0.6, y + (Math.random() - 0.5) * r * 0.4, '#5a5050', 4);
  addDecal(eng, x, y, Math.min(26, Math.round(r * 0.55)), '#1a1214', 'scorch');
  eng.shake(2 + r / 20);
  sfx.play('explosion');
  if (team === 'p') {
    for (const e of eng.queryEnemies(x, y, r)) {
      const d = Math.hypot(e.x - x, e.y - y), fall = 1 - 0.4 * Math.min(1, d / (r + e.r));
      const isCrit = Math.random() < (o.crit ?? 0);
      damageEnemy(eng, e, dmg * fall * (isCrit ? (o.critMult ?? 2) : 1), { crit: isCrit, knock: o.knock ?? 120, ang: Math.atan2(e.y - y, e.x - x), status: o.status, chance: o.chance });
    }
    hitLootBugAt(eng, x, y, r, dmg * 0.9);
    eng.damageCrates(x, y, r, 1);
    eng.ebullets = eng.ebullets.filter((b) => Math.hypot(b.x - x, b.y - y) > r);
  } else {
    const p = eng.p;
    if (Math.hypot(p.x - x, p.y - y) < r + p.r) eng.hurtPlayer(dmg, x, y);
    if (o.hurtEnemies) for (const e of eng.queryEnemies(x, y, r)) damageEnemy(eng, e, dmg * 0.7, { knock: 90, ang: Math.atan2(e.y - y, e.x - x) });
  }
}

export function addZone(eng: Engine, x: number, y: number, r: number, dur: number, dmg: number, team: 'e' | 'p', fx: Zone['fx'], color: number, delay = 0, owner = 0) {
  eng.zones.push({ x, y, r, t: -delay, dur, dmg, team, fx, color, ang: 0, len: 0, w: 0, owner });
}

// ── loot ─────────────────────────────────────────────────────────────────────
function addGem(eng: Engine, x: number, y: number, v: number) {
  if (eng.gems.length > 200) { eng.gems[Math.floor(Math.random() * eng.gems.length)].v += v; return; }
  const a = Math.random() * 6.283, s = 22 + Math.random() * 55;
  eng.gems.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, v, tier: v >= 15 ? 3 : v >= 4 ? 2 : 1, pull: false, t: Math.random() * 6 });
}
export function addPickup(eng: Engine, x: number, y: number, type: 'heal' | 'shield' | 'ammo' | 'coin') {
  const a = Math.random() * 6.283, s = 28 + Math.random() * 50;
  eng.pickups.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, type, t: Math.random() * 6, pull: false });
}

export function dropLoot(eng: Engine, x: number, y: number, def: EnemyDef) {
  let v = def.xp, n = 0;
  while (v > 0 && n < 8) {
    const g = v >= 15 ? 15 : v >= 4 ? 4 : 1;
    n++;
    if (n === 8 && v > g) { addGem(eng, x, y, v); break; }
    addGem(eng, x, y, g); v -= g;
  }
  const boss = def.behavior === 'boss';
  // Generous coin drops (x4 value handled on pickup!)
  const coinChance = Math.min(1, Math.max(0.32, (def.coin ?? 0.25) * 1.4));
  if (Math.random() < coinChance) {
    addPickup(eng, x, y, 'coin');
    if (def.hp >= 90) addPickup(eng, x, y, 'coin');
  }
  const w = eng.weapon;
  const low = w.def.ammoMode === 'ammo' ? w.ammo / Math.max(1, eng.ws.mag) < 0.45 : false;
  const ammoCh = w.def.ammoMode === 'ammo' ? 0.08 + (low ? 0.14 : 0) : w.def.ammoMode === 'heat' ? 0.025 : 0;
  if (Math.random() < ammoCh) addPickup(eng, x, y, 'ammo');
  const hpLow = eng.p.hp / eng.p.maxHp < 0.45;
  if (Math.random() < 0.028 + (hpLow ? 0.05 : 0)) addPickup(eng, x, y, 'heal');
  if (Math.random() < 0.018) addPickup(eng, x, y, 'shield');
  if (boss) {
    for (let i = 0; i < 18; i++) addPickup(eng, x, y, 'coin');
    for (let i = 0; i < 3; i++) addPickup(eng, x, y, 'heal');
  }
}

export function killEnemy(eng: Engine, e: Enemy) {
  if (e.dead) return;
  e.dead = true; e.hp = 0;
  eng.kills++;

  // Combo & Fever trigger
  const j = getJuice(eng);
  j.combo++;
  j.comboTimer = 3.2;
  if (j.combo > j.bestCombo) j.bestCombo = j.combo;
  if (j.combo >= j.feverNext) {
    j.feverT = 7.0;
    j.feverNext = j.combo + 20;
    eng.ring(eng.p.x, eng.p.y, '#ffd24a', 58, 0.45);
    eng.spark(eng.p.x, eng.p.y, '#ff4fd8', 18, 150, 0.45, 2, true);
    eng.toast('FEVER! 🔥', 'سرعة +35% • كوينز ×2', 'swap');
    sfx.play('levelup');
    eng.buzz(40);
  } else if (j.combo > 0 && j.combo % 10 === 0) {
    eng.ring(e.x, e.y, '#ffd24a', 26, 0.25);
  }

  // Persistent ground battle splat
  const def = e.def, [c1, c2] = defCols(def);
  addDecal(eng, e.x, e.y, Math.max(5, Math.min(18, Math.round(e.r * 0.9))), c1, 'splat');

  eng.spark(e.x, e.y, c1, 10 + Math.round(e.r / 2), 140, 0.7, 2, false, 170);
  eng.spark(e.x, e.y, c2, 6, 105, 0.6, 1, false, 150);
  eng.spark(e.x, e.y, '#ffffff', 4, 95, 0.18, 2, true);
  eng.ring(e.x, e.y, j.feverT > 0 ? '#ffd24a' : '#ffffff', 12 + e.r, 0.18);
  sfx.play('kill');
  dropLoot(eng, e.x, e.y, def);

  // Built-in melee sustain so close combat stays thrilling and survivable
  if (eng.weapon.def.archetype === 'melee_arc' && fxDepth === 0 && eng.p.hp < eng.p.maxHp) {
    eng.p.hp = Math.min(eng.p.maxHp, eng.p.hp + 2);
    eng.spark(eng.p.x, eng.p.y - 4, '#6dff9a', 2, 40, 0.2, 1, true);
  }

  // Relic: Vampirism heal every few kills
  const leechLv = j.relics.leech;
  if (leechLv > 0) {
    j.leechKills++;
    const need = Math.max(1, 5 - leechLv);
    if (j.leechKills >= need) {
      j.leechKills = 0;
      const heal = Math.round(3 + leechLv * 2.5);
      if (eng.p.hp < eng.p.maxHp) {
        eng.p.hp = Math.min(eng.p.maxHp, eng.p.hp + heal);
        eng.addFloater(eng.p.x, eng.p.y - 16, `+${heal}`, '#6dff9a', false);
        eng.spark(eng.p.x, eng.p.y, '#6dff9a', 5, 55, 0.35, 1, true);
      }
    }
  }

  // Relic: Boom on Kill (chain depth guarded!)
  const boomLv = j.relics.boom;
  if (boomLv > 0 && fxDepth < 2 && def.behavior !== 'bomber') {
    fxDepth++;
    try {
      explode(eng, e.x, e.y, 42 + boomLv * 10, Math.max(10, eng.ws.damage * (0.35 + boomLv * 0.2)), 'p', {
        color: '#ff7a3a',
        knock: 105,
        crit: 0.1,
        critMult: 1.8,
      });
    } finally {
      fxDepth--;
    }
  }

  if (def.behavior === 'bomber') explode(eng, e.x, e.y, def.blast ?? 50, def.damage, 'e', { hurtEnemies: true });
  if (def.behavior === 'splitter' && def.split) {
    const child = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
    if (child) {
      child.x = e.x + 6; child.spawnT = 0.15;
      for (let i = 1; i < def.split.count; i++) {
        const c2e = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
        if (c2e) { c2e.x = e.x + Math.cos(i * 2.4) * 10; c2e.y = e.y + Math.sin(i * 2.4) * 10; c2e.spawnT = 0.15; }
      }
    }
  }
  if (def.behavior === 'boss') { eng.bossDown(e); return; }
  if (e.r >= 11) { eng.hitstop = Math.max(eng.hitstop, 0.025); eng.shake(2.6); }
}

export function damageCrates(eng: Engine, x: number, y: number, r: number, _dmg: number) {
  void _dmg;
  for (const c of eng.crates) {
    if (c.hp <= 0 || c.flash > 0.05) continue;
    if (Math.hypot(c.x - x, c.y - y) > r + c.r) continue;
    c.hp--; c.flash = 0.16;
    eng.spark(c.x, c.y - 4, '#c88a50', 4, 70, 0.3, 1);
    if (c.hp <= 0) {
      eng.spark(c.x, c.y, '#a8703a', 12, 120, 0.6, 2, false, 160);
      eng.spark(c.x, c.y, '#ffd24a', 7, 95, 0.4, 1, true);
      addDecal(eng, c.x, c.y, 10, '#6a4424', 'splat');
      eng.shake(1.8); sfx.play('kill');
      const mode = eng.weapon.def.ammoMode;
      if (mode === 'ammo') addPickup(eng, c.x, c.y, 'ammo');
      else if (mode === 'heat' && Math.random() < 0.5) addPickup(eng, c.x, c.y, 'ammo');
      if (Math.random() < 0.55) addPickup(eng, c.x, c.y, 'heal');
      if (Math.random() < 0.35) addPickup(eng, c.x, c.y, 'shield');
      for (let i = 0; i < 5; i++) addPickup(eng, c.x, c.y, 'coin');
      addGem(eng, c.x, c.y, 4); addGem(eng, c.x, c.y, 4);
    }
  }
  eng.crates = eng.crates.filter((c) => c.hp > 0);
}

// ── projectiles ──────────────────────────────────────────────────────────────
export function updateBullets(eng: Engine, dt: number) {
  const p = eng.p;
  const baseBounces = getRelic(eng, 'ricochet');
  for (const b of eng.bullets) {
    b.life -= dt;
    b.spin += dt * 18;
    if (b.grow) b.r = Math.min(11, b.r + b.grow * dt);
    const steps = Math.max(1, Math.ceil((b.speed * dt) / 9));
    const sdt = dt / steps;
    for (let s = 0; s < steps && b.life > -1; s++) {
      if (b.kind === 'boomerang') {
        if (!b.ret) {
          if (Math.hypot(b.x - b.ox, b.y - b.oy) >= b.maxDist) { b.ret = true; b.hit.length = 0; }
        } else {
          const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
          b.vx += (dx / d * b.speed * 1.2 - b.vx) * Math.min(1, sdt * 9); b.vy += (dy / d * b.speed * 1.2 - b.vy) * Math.min(1, sdt * 9);
          if (d < 12) { b.life = 0; break; }
        }
      }
      b.x += b.vx * sdt; b.y += b.vy * sdt;
      if (b.kind === 'grenade') continue;

      // Golden Loot Bug collision
      if (!b.hit.includes(LOOT_HIT_ID)) {
        const ang = Math.atan2(b.vy, b.vx);
        if (hitLootBugAt(eng, b.x, b.y, b.r, b.dmg, ang)) {
          b.hit.push(LOOT_HIT_ID);
          if (b.pierce <= 0 && b.kind !== 'boomerang' && b.kind !== 'flame') { b.life = 0; break; }
        }
      }

      for (const e of eng.queryEnemies(b.x, b.y, b.r)) {
        if (b.hit.includes(e.id)) continue;
        b.hit.push(e.id);
        const ang = Math.atan2(b.vy, b.vx);
        const isCrit = Math.random() < b.crit;
        damageEnemy(eng, e, b.dmg * (isCrit ? b.critMult : 1) * (0.94 + Math.random() * 0.12), { crit: isCrit, knock: b.knock, ang, status: b.status, chance: b.statusChance });

        // Relic: Ricochet to nearest other enemy
        if (baseBounces > 0 && b.kind !== 'flame' && b.kind !== 'boomerang') {
          let left = bulletBounces.get(b);
          if (left === undefined) left = baseBounces;
          if (left > 0) {
            let next: Enemy | null = null, bestD = 125;
            for (const oe of eng.queryEnemies(b.x, b.y, 125)) {
              if (oe.dead || b.hit.includes(oe.id)) continue;
              const dd = Math.hypot(oe.x - b.x, oe.y - b.y);
              if (dd < bestD) { bestD = dd; next = oe; }
            }
            if (next) {
              const na = Math.atan2(next.y - b.y, next.x - b.x);
              b.vx = Math.cos(na) * b.speed;
              b.vy = Math.sin(na) * b.speed;
              b.life = Math.max(b.life, 0.35);
              bulletBounces.set(b, left - 1);
              eng.spark(b.x, b.y, '#38f0ff', 3, 65, 0.16, 1, true);
              continue;
            }
          }
        }

        if (b.pierce <= 0) { b.life = 0; break; }
        b.pierce--;
      }
      if (b.life <= 0) break;
      if (b.kind !== 'flame' || b.life < b.maxLife * 0.6) {
        for (const c of eng.crates) {
          if (c.hp > 0 && Math.hypot(c.x - b.x, c.y - b.y) < c.r + b.r) {
            eng.damageCrates(c.x, c.y, 1, 1);
            if (b.kind !== 'boomerang') b.life = 0;
            break;
          }
        }
      }
    }
    if (b.life <= 0 && b.kind === 'grenade') {
      explode(eng, b.x, b.y, b.aoe, b.dmg, 'p', { crit: b.crit, critMult: b.critMult, knock: b.knock, status: b.status, chance: b.statusChance });
    } else if (b.life <= 0 && b.aoe > 0 && b.kind !== 'flame' && b.kind !== 'boomerang') {
      // Overclock super-rounds (weaponLogic shoot()): detonate for splash on death
      explode(eng, b.x, b.y, b.aoe, Math.max(1, Math.round(b.dmg * 0.55)), 'p', { crit: b.crit, critMult: b.critMult, knock: b.knock, status: b.status, chance: b.statusChance });
    } else if (b.life <= 0 && b.kind !== 'flame' && b.kind !== 'boomerang') {
      eng.spark(b.x, b.y, css(b.color), 2, 50, 0.15, 1, true);
    }
    if (b.x < 0 || b.y < 0 || b.x > eng.size || b.y > eng.size) b.life = Math.min(b.life, 0);
    if (b.kind === 'boomerang' && Math.random() < 0.5) eng.spark(b.x, b.y, css(b.color), 1, 20, 0.25, 1, true);
  }
  eng.bullets = eng.bullets.filter((b) => b.life > 0);
}

export function updateEBullets(eng: Engine, dt: number) {
  const p = eng.p;
  for (const b of eng.ebullets) {
    b.life -= dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (eng.hitsObstacle(b.x, b.y, b.r)) { b.life = 0; eng.spark(b.x, b.y, css(b.color), 3, 50, 0.2, 1, true); continue; }
    if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + b.r) {
      if (eng.hurtPlayer(b.dmg, b.x, b.y)) { b.life = 0; eng.spark(b.x, b.y, css(b.color), 5, 70, 0.25, 1, true); }
    }
    if (eng.decoy && Math.hypot(eng.decoy.x - b.x, eng.decoy.y - b.y) < 8) b.life = 0;
  }
  eng.ebullets = eng.ebullets.filter((b) => b.life > 0 && b.x > 0 && b.y > 0 && b.x < eng.size && b.y < eng.size);
}

export function updateZones(eng: Engine, dt: number, _real: number) {
  void _real;
  for (const z of eng.zones) {
    z.t += dt;
    if (z.t >= z.dur) {
      if (z.team === 'e') explode(eng, z.x, z.y, z.r, z.dmg, 'e', { color: '#ff4a5a' });
      else explode(eng, z.x, z.y, z.r, z.dmg, 'p', { color: '#ff9a3a', crit: 0.1, critMult: 2, knock: 160 });
      z.dur = -1;
    }
  }
  if (eng.zones.some((z) => z.dur < 0)) eng.zones = eng.zones.filter((z) => z.dur >= 0);
}

// ── pickups ──────────────────────────────────────────────────────────────────
export function updatePickups(eng: Engine, dt: number) {
  updateRunJuice(eng, dt);
  const p = eng.p, mr = eng.magnetR + 18, all = eng.buff.magnet > 0;
  for (const g of eng.gems) {
    g.t += dt;
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1;
    if (!g.pull && (all || d < mr)) g.pull = true;
    if (g.pull) {
      const sp = 210 + 400 * Math.max(0, 1 - d / 170);
      g.vx += (dx / d * (sp + 140) - g.vx) * Math.min(1, dt * 12); g.vy += (dy / d * (sp + 140) - g.vy) * Math.min(1, dt * 12);
    } else { g.vx *= Math.exp(-5 * dt); g.vy *= Math.exp(-5 * dt); }
    g.x += g.vx * dt; g.y += g.vy * dt;
    if (d < 12) {
      eng.addXp(g.v); g.v = 0;
      sfx.play('pickup', 1 + g.tier * 0.12);
      eng.spark(g.x, g.y, g.tier === 3 ? '#d45bff' : g.tier === 2 ? '#3ab8ff' : '#35e07a', 3, 40, 0.2, 1, true);
    }
  }
  eng.gems = eng.gems.filter((g) => g.v > 0);
  const feverCoins = isFever(eng) ? 8 : 4;
  for (const k of eng.pickups) {
    k.t += dt;
    const dx = p.x - k.x, dy = p.y - k.y, d = Math.hypot(dx, dy) || 1;
    const rad = k.type === 'coin' ? mr * 1.15 : mr * 0.85;
    if (!k.pull && (all || d < rad)) k.pull = true;
    if (k.pull) { k.vx += (dx / d * 380 - k.vx) * Math.min(1, dt * 11); k.vy += (dy / d * 380 - k.vy) * Math.min(1, dt * 11); }
    else { k.vx *= Math.exp(-5 * dt); k.vy *= Math.exp(-5 * dt); }
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (d < 13) {
      k.t = -999;
      const w = eng.weapon;
      switch (k.type) {
        case 'coin':
          eng.addCoins(feverCoins);
          eng.addFloater(k.x, k.y - 8, `+${feverCoins}`, '#ffd24a', false);
          sfx.play('coin');
          eng.spark(k.x, k.y, '#ffd24a', 4, 48, 0.22, 1, true);
          break;
        case 'heal': eng.healPlayer(Math.max(22, eng.p.maxHp * 0.28)); break;
        case 'shield': eng.addShield(28); break;
        case 'ammo':
          if (w.def.ammoMode === 'ammo') { w.ammo = eng.ws.mag; w.reloadT = 0; eng.addFloater(p.x, p.y - 14, 'AMMO', '#ffe45a', false); }
          else { w.heat = 0; w.overheat = 0; eng.addFloater(p.x, p.y - 14, 'COOLANT', '#8fe8ff', false); }
          sfx.play('pickup', 0.8); eng.spark(p.x, p.y, '#ffe45a', 8, 70, 0.3, 1, true); break;
      }
    }
  }
  eng.pickups = eng.pickups.filter((k) => k.t > -900);
}

import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import { LW, LH, type Bullet, type Enemy, type Zone } from './entities';

export interface HitOpts {
  crit?: boolean; knock?: number; ang?: number; status?: StatusHit; chance?: number; dot?: boolean; color?: string;
}

export type RelicId = 'boom' | 'ricochet' | 'chain' | 'leech' | 'saw' | 'nova';
export const RELIC_IDS: RelicId[] = ['boom', 'ricochet', 'chain', 'leech', 'saw', 'nova'];

export const RELIC_META: Record<
  RelicId,
  { title: string; line: string; icon: string; color: string; desc: (lv: number) => string }
> = {
  boom: { title: 'BOOM ON KILL', line: 'RELIC • BOOM', icon: '✹', color: '#ff7a3a', desc: (lv) => `${42 + lv * 10}px • ${35 + lv * 20}%` },
  ricochet: { title: 'RICOCHET SHOTS', line: 'RELIC • RICOCHET', icon: '⟠', color: '#38f0ff', desc: (lv) => `+${lv} BOUNCE` },
  chain: { title: 'ARC SPARK', line: 'RELIC • ARC', icon: 'ϟ', color: '#70e8ff', desc: (lv) => `${Math.min(85, 25 + lv * 14)}% ZAP` },
  leech: { title: 'VAMPIRISM', line: 'RELIC • LEECH', icon: '♥', color: '#6dff9a', desc: (lv) => `+${Math.round(3 + lv * 2.5)} HP` },
  saw: { title: 'ORBIT SAW', line: 'RELIC • SAW', icon: '✺', color: '#ffd24a', desc: (lv) => `${Math.min(5, lv)} BLADES` },
  nova: { title: 'SHOCKWAVE', line: 'RELIC • NOVA', icon: '◎', color: '#d07aff', desc: (lv) => `${Math.max(2.6, 5.5 - (lv - 1) * 0.55).toFixed(1)}s` },
};

export interface LootBug {
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number; life: number; maxLife: number;
  flash: number; turnT: number; ang: number;
}

export interface SupplyDrop {
  x: number; y: number; r: number;
  prog: number; need: number; life: number; maxLife: number;
  dropT: number;
}

export interface Decal {
  x: number; y: number; r: number; color: string;
  kind: 'splat' | 'scorch'; life: number; maxLife: number; seed: number;
}

export interface RunJuice {
  combo: number;
  comboTimer: number;
  bestCombo: number;
  feverT: number;
  feverNext: number;
  relics: Record<RelicId, number>;
  leechKills: number;
  sawAng: number;
  novaCD: number;
  nextLootT: number;
  nextDropT: number;
  loot: LootBug | null;
  drop: SupplyDrop | null;
  decals: Decal[];
  sawHit: WeakMap<Enemy, number>;
}

const LOOT_HIT_ID = -999;
let fxDepth = 0;

const juiceMap = new WeakMap<Engine, RunJuice>();
const bulletBounces = new WeakMap<Bullet, number>();
const colCache = new WeakMap<EnemyDef, [string, string]>();

const defCols = (d: EnemyDef): [string, string] => {
  let c = colCache.get(d);
  if (!c) { c = [css(d.sprite.primary), css(d.sprite.secondary)]; colCache.set(d, c); }
  return c;
};

export function getJuice(eng: Engine): RunJuice {
  let j = juiceMap.get(eng);
  if (!j) {
    j = {
      combo: 0,
      comboTimer: 0,
      bestCombo: 0,
      feverT: 0,
      feverNext: 15,
      relics: { boom: 0, ricochet: 0, chain: 0, leech: 0, saw: 0, nova: 0 },
      leechKills: 0,
      sawAng: 0,
      novaCD: 4.5,
      nextLootT: 18,
      nextDropT: 28,
      loot: null,
      drop: null,
      decals: [],
      sawHit: new WeakMap(),
    };
    juiceMap.set(eng, j);
  }
  return j;
}

export const getRelic = (eng: Engine, id: RelicId) => getJuice(eng).relics[id];
export const isFever = (eng: Engine) => getJuice(eng).feverT > 0;
export const feverDmgMult = (eng: Engine) => (isFever(eng) ? 1.25 : 1);
export const feverCritAdd = (eng: Engine) => (isFever(eng) ? 0.15 : 0);

export function addRelic(eng: Engine, id: RelicId): number {
  const j = getJuice(eng);
  const next = Math.min(5, j.relics[id] + 1);
  j.relics[id] = next;
  const meta = RELIC_META[id];
  const p = eng.p;
  eng.ring(p.x, p.y, meta.color, 44, 0.42);
  eng.spark(p.x, p.y - 6, meta.color, 16, 125, 0.5, 2, true);
  eng.toast(`${meta.title} Lv.${next}`, `Relic دائمة • ${meta.desc(next)}`, 'upgrade');
  sfx.play('levelup');
  eng.buzz(28);
  return next;
}

export function addDecal(eng: Engine, x: number, y: number, r: number, color: string, kind: 'splat' | 'scorch') {
  const j = getJuice(eng);
  if (j.decals.length >= 110) j.decals.shift();
  const maxLife = kind === 'scorch' ? 24 : 18;
  j.decals.push({ x, y, r, color, kind, life: maxLife, maxLife, seed: Math.random() * 100 });
}

function pickSpotNearPlayer(eng: Engine, minD: number, maxD: number): { x: number; y: number } {
  const p = eng.p;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = minD + Math.random() * (maxD - minD);
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    if (x > 52 && y > 52 && x < eng.size - 52 && y < eng.size - 52 && !eng.hitsObstacle(x, y, 16)) {
      return { x, y };
    }
  }
  const a = Math.random() * Math.PI * 2;
  return {
    x: Math.max(52, Math.min(eng.size - 52, p.x + Math.cos(a) * minD)),
    y: Math.max(52, Math.min(eng.size - 52, p.y + Math.sin(a) * minD)),
  };
}

function spawnLootBug(eng: Engine) {
  const j = getJuice(eng);
  const pos = pickSpotNearPlayer(eng, 115, 165);
  const maxHp = Math.max(50, Math.round(eng.ws.damage * 4.5 + eng.level * 18));
  j.loot = {
    x: pos.x, y: pos.y, vx: 0, vy: 0, r: 9,
    hp: maxHp, maxHp, life: 14, maxLife: 14,
    flash: 0, turnT: 0.4, ang: Math.random() * Math.PI * 2,
  };
  eng.ring(pos.x, pos.y, '#ffd24a', 36, 0.45);
  eng.toast('GOLDEN LOOT!', 'الخنفساء الذهبية هربت — اقتلها!', 'swap');
  sfx.play('swap');
}

function spawnSupplyDrop(eng: Engine) {
  const j = getJuice(eng);
  const pos = pickSpotNearPlayer(eng, 95, 155);
  j.drop = { x: pos.x, y: pos.y, r: 28, prog: 0, need: 2.5, life: 24, maxLife: 24, dropT: 0.75 };
  eng.ring(pos.x, pos.y, '#2ff0c0', 48, 0.55);
  eng.toast('SUPPLY DROP!', 'صندوق إمداد — قف داخل الدائرة!', 'info');
  sfx.play('telegraph');
}

function damageLootBug(eng: Engine, dmg: number, ang?: number) {
  const j = getJuice(eng);
  const lb = j.loot;
  if (!lb) return;
  lb.hp -= dmg;
  lb.flash = 0.09;
  if (ang !== undefined) {
    lb.vx += Math.cos(ang) * 55;
    lb.vy += Math.sin(ang) * 55;
  }
  eng.spark(lb.x, lb.y, '#ffd24a', 4, 95, 0.25, 1, true);
  eng.addFloater(lb.x, lb.y - 12, String(Math.max(1, Math.round(dmg))), '#ffe45a', false);
  sfx.play('hit');

  if (lb.hp <= 0) {
    j.loot = null;
    eng.ring(lb.x, lb.y, '#ffd24a', 60, 0.45);
    eng.ring(lb.x, lb.y, '#ffffff', 34, 0.22);
    eng.spark(lb.x, lb.y, '#ffd24a', 24, 175, 0.6, 2, true);
    eng.spark(lb.x, lb.y, '#ffffff', 12, 130, 0.35, 1, true);
    addDecal(eng, lb.x, lb.y, 12, '#ffd24a', 'splat');
    for (let i = 0; i < 14; i++) addPickup(eng, lb.x, lb.y, 'coin');
    addPickup(eng, lb.x, lb.y, 'heal');
    addPickup(eng, lb.x, lb.y, 'shield');
    for (let i = 0; i < 3; i++) addGem(eng, lb.x, lb.y, 15);
    eng.shake(6);
    eng.buzz(75);
    eng.toast('JACKPOT! ★', 'كنز ذهبي ضخم!', 'swap');
    sfx.play('levelup');
    sfx.play('coin');
  }
}

export function hitLootBugAt(eng: Engine, x: number, y: number, r: number, dmg: number, ang?: number): boolean {
  const lb = getJuice(eng).loot;
  if (!lb) return false;
  if (Math.hypot(lb.x - x, lb.y - y) <= lb.r + r) {
    damageLootBug(eng, dmg, ang);
    return true;
  }
  return false;
}

export function hitLootBugSeg(eng: Engine, x0: number, y0: number, x1: number, y1: number, r: number, dmg: number): boolean {
  const lb = getJuice(eng).loot;
  if (!lb) return false;
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((lb.x - x0) * dx + (lb.y - y0) * dy) / l2));
  const d = Math.hypot(lb.x - (x0 + dx * t), lb.y - (y0 + dy * t));
  if (d <= lb.r + r) {
    damageLootBug(eng, dmg, Math.atan2(dy, dx));
    return true;
  }
  return false;
}

function claimSupplyDrop(eng: Engine, d: SupplyDrop) {
  getJuice(eng).drop = null;
  eng.ring(d.x, d.y, '#2ff0c0', 95, 0.55);
  eng.spark(d.x, d.y, '#ffd24a', 22, 165, 0.55, 2, true);
  explode(eng, d.x, d.y, 95, Math.max(45, eng.ws.damage * 2.5), 'p', { color: '#2ff0c0', knock: 190 });
  eng.healPlayer(eng.p.maxHp * 0.3);
  eng.addShield(30);
  for (let i = 0; i < 6; i++) addPickup(eng, d.x, d.y, 'coin');
  const openRelics = RELIC_IDS.filter((id) => getRelic(eng, id) < 5);
  if (openRelics.length > 0) {
    addRelic(eng, openRelics[Math.floor(Math.random() * openRelics.length)]);
  } else {
    eng.addXp(Math.round(eng.xpToNext * 0.6));
    eng.toast('SUPPLY OPENED!', 'شفاء + درع + كوينز!', 'upgrade');
  }
}

export function updateRunJuice(eng: Engine, dt: number) {
  const j = getJuice(eng);
  if (eng.phase !== 'playing') return;

  // Decals fade
  for (const dc of j.decals) dc.life -= dt;
  if (j.decals.some((dc) => dc.life <= 0)) j.decals = j.decals.filter((dc) => dc.life > 0);

  // Combo & Fever timers
  if (j.feverT > 0) {
    j.feverT = Math.max(0, j.feverT - dt);
    j.comboTimer = Math.max(j.comboTimer, 0.4);
  }
  if (j.comboTimer > 0) {
    j.comboTimer -= dt;
    if (j.comboTimer <= 0) {
      j.combo = 0;
      j.feverNext = 15;
    }
  }

  // Relic: Orbit Saws (always active even with guns!)
  const sawLv = j.relics.saw;
  if (sawLv > 0) {
    const count = Math.min(5, sawLv);
    const radius = 36;
    j.sawAng += dt * 4.4;
    const dmg = Math.max(10, eng.ws.damage * (0.55 + 0.18 * sawLv) * feverDmgMult(eng));
    for (let i = 0; i < count; i++) {
      const a = j.sawAng + (i * Math.PI * 2) / count;
      const bx = eng.p.x + Math.cos(a) * radius;
      const by = eng.p.y + 2 + Math.sin(a) * radius * 0.9;
      for (const e of eng.queryEnemies(bx, by, 10)) {
        const last = j.sawHit.get(e) ?? -9;
        if (eng.anim - last < 0.36) continue;
        j.sawHit.set(e, eng.anim);
        damageEnemy(eng, e, dmg, { knock: 50, ang: Math.atan2(e.y - eng.p.y, e.x - eng.p.x) });
        eng.spark(bx, by, '#ffd24a', 3, 75, 0.18, 1, true);
      }
      hitLootBugAt(eng, bx, by, 10, dmg * 0.7, a);
      eng.ebullets = eng.ebullets.filter((eb) => {
        if (Math.hypot(eb.x - bx, eb.y - by) > 11) return true;
        eng.spark(eb.x, eb.y, '#ffffff', 3, 60, 0.15, 1, true);
        return false;
      });
    }
  }

  // Relic: Shockwave Nova
  const novaLv = j.relics.nova;
  if (novaLv > 0) {
    j.novaCD -= dt;
    if (j.novaCD <= 0) {
      j.novaCD = Math.max(2.6, 5.5 - (novaLv - 1) * 0.55);
      const r = 68 + novaLv * 14;
      const dmg = Math.max(18, eng.ws.damage * (1.2 + novaLv * 0.35) * feverDmgMult(eng));
      eng.ring(eng.p.x, eng.p.y, '#d07aff', r, 0.38);
      eng.ring(eng.p.x, eng.p.y, '#ffffff', r * 0.6, 0.2);
      eng.spark(eng.p.x, eng.p.y, '#d07aff', 14, 140, 0.4, 2, true);
      eng.shake(2.5);
      sfx.play('shot_orbit');
      for (const e of eng.queryEnemies(eng.p.x, eng.p.y, r)) {
        damageEnemy(eng, e, dmg, { knock: 165, ang: Math.atan2(e.y - eng.p.y, e.x - eng.p.x) });
      }
      hitLootBugAt(eng, eng.p.x, eng.p.y, r, dmg);
      eng.ebullets = eng.ebullets.filter((eb) => Math.hypot(eb.x - eng.p.x, eb.y - eng.p.y) > r);
    }
  }

  // Event 1: Golden Loot Bug
  if (!j.loot) {
    if (eng.time >= j.nextLootT) {
      j.nextLootT = eng.time + 38 + Math.random() * 14;
      spawnLootBug(eng);
    }
  } else {
    const lb = j.loot;
    lb.life -= dt;
    lb.flash = Math.max(0, lb.flash - dt);
    lb.turnT -= dt;
    const dx = lb.x - eng.p.x, dy = lb.y - eng.p.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (lb.turnT <= 0) {
      lb.turnT = 0.45 + Math.random() * 0.45;
      const flee = dist < 130 ? Math.atan2(dy, dx) : lb.ang;
      lb.ang = flee + (Math.random() - 0.5) * 1.4;
    }
    const spd = dist < 105 ? 78 : 54;
    lb.vx += (Math.cos(lb.ang) * spd - lb.vx) * Math.min(1, dt * 6);
    lb.vy += (Math.sin(lb.ang) * spd - lb.vy) * Math.min(1, dt * 6);
    lb.x += lb.vx * dt;
    lb.y += lb.vy * dt;
    if (lb.x < 40 || lb.x > eng.size - 40) { lb.ang = Math.PI - lb.ang; lb.x = Math.max(40, Math.min(eng.size - 40, lb.x)); }
    if (lb.y < 40 || lb.y > eng.size - 40) { lb.ang = -lb.ang; lb.y = Math.max(40, Math.min(eng.size - 40, lb.y)); }
    eng.pushOut(lb, lb.r);
    if (Math.random() < 0.25) eng.spark(lb.x, lb.y, '#ffd24a', 1, 20, 0.25, 1, true);
    if (lb.life <= 0) {
      eng.spark(lb.x, lb.y, '#ffd24a', 12, 90, 0.4, 2, true);
      j.loot = null;
      eng.toast('ESCAPED', 'هربت الخنفساء الذهبية', 'info');
    }
  }

  // Event 2: Supply Drop
  if (!j.drop) {
    if (eng.time >= j.nextDropT) {
      j.nextDropT = eng.time + 46 + Math.random() * 14;
      spawnSupplyDrop(eng);
    }
  } else {
    const d = j.drop;
    d.life -= dt;
    if (d.dropT > 0) {
      d.dropT = Math.max(0, d.dropT - dt);
      if (d.dropT === 0) {
        eng.ring(d.x, d.y, '#2ff0c0', 36, 0.35);
        eng.shake(2.5);
      }
    } else if (Math.hypot(eng.p.x - d.x, eng.p.y - d.y) <= d.r + eng.p.r) {
      d.prog += dt;
      if (Math.random() < 0.35) eng.spark(d.x + (Math.random() - 0.5) * 20, d.y + (Math.random() - 0.5) * 14, '#2ff0c0', 1, 35, 0.25, 1, true);
      if (d.prog >= d.need) claimSupplyDrop(eng, d);
    } else {
      d.prog = Math.max(0, d.prog - dt * 0.35);
    }
    if (d.life <= 0 && j.drop === d) j.drop = null;
  }

  void LW;
  void LH;
}

export function applyStatus(e: Enemy, hit: StatusHit) {
  const boss = e.def.behavior === 'boss';
  const d = hit.duration * (boss ? 0.4 : 1), pw = hit.power ?? 4;
  switch (hit.effect) {
    case 'burn': e.st.burn = Math.max(e.st.burn, d); e.dotPow.burn = Math.max(e.dotPow.burn, pw); break;
    case 'poison': e.st.poison = Math.max(e.st.poison, d * 1.3); e.dotPow.poison = Math.max(e.dotPow.poison, pw); break;
    case 'bleed': e.st.bleed = Math.max(e.st.bleed, d); e.dotPow.bleed = Math.max(e.dotPow.bleed, pw); break;
    case 'freeze': if (boss) e.st.slow = Math.max(e.st.slow, d); else e.st.freeze = Math.max(e.st.freeze, d); break;
    case 'slow': e.st.slow = Math.max(e.st.slow, d); break;
    case 'stun': e.st.stun = Math.max(e.st.stun, boss ? d * 0.4 : d); break;
    case 'armor_break': e.st.armor_break = Math.max(e.st.armor_break, d * 1.5); break;
    default: break;
  }
}

export function damageEnemy(eng: Engine, e: Enemy, dmg: number, o: HitOpts = {}): number {
  if (e.dead) return 0;
  let d = dmg;
  if (e.st.armor_break > 0) d *= 1.3;
  e.hp -= d;
  const [c1] = defCols(e.def);
  if (!o.dot) {
    e.flash = 0.09; e.squash = 1;
    let kn = o.knock ?? 0;
    if (o.status?.effect === 'knockback') kn += (o.status.power ?? 120);
    if (kn && o.ang !== undefined) {
      const kr = 1 - (e.def.knockResist ?? 0);
      e.vx += Math.cos(o.ang) * kn * kr * 2.2; e.vy += Math.sin(o.ang) * kn * kr * 2.2;
    }
    eng.spark(e.x, e.y, o.crit ? '#ffd24a' : c1, o.crit ? 8 : 4, o.crit ? 145 : 95, 0.3, o.crit ? 2 : 1);
    if (o.crit) eng.ring(e.x, e.y, '#ffd24a', 14 + e.r * 0.5, 0.16);
    sfx.play(o.crit ? 'crit' : 'hit');
    if (o.status && o.status.effect !== 'knockback' && Math.random() < (o.chance ?? o.status.chance)) applyStatus(e, o.status);

    // Relic: Arc Spark (chain lightning on hit)
    const chainLv = getRelic(eng, 'chain');
    if (chainLv > 0 && fxDepth === 0 && Math.random() < Math.min(0.85, 0.25 + chainLv * 0.14)) {
      const jumps = 1 + Math.floor(chainLv / 2);
      const hitSet = new Set<number>([e.id]);
      let cx = e.x, cy = e.y;
      const pts: number[] = [];
      fxDepth++;
      try {
        for (let k = 0; k < jumps; k++) {
          let next: Enemy | null = null, bestD = 96;
          for (const oe of eng.queryEnemies(cx, cy, 96)) {
            if (oe.dead || hitSet.has(oe.id)) continue;
            const dd = Math.hypot(oe.x - cx, oe.y - cy);
            if (dd < bestD) { bestD = dd; next = oe; }
          }
          if (!next) break;
          hitSet.add(next.id);
          const mx = (cx + next.x) * 0.5 + (Math.random() - 0.5) * 14;
          const my = (cy + next.y) * 0.5 + (Math.random() - 0.5) * 14;
          pts.push(cx, cy, mx, my, mx, my, next.x, next.y);
          damageEnemy(eng, next, Math.max(4, d * (0.45 + chainLv * 0.12)), { color: '#70e8ff' });
          cx = next.x; cy = next.y;
        }
        if (pts.length > 0) eng.beams.push({ pts, t: 0.13, max: 0.13, color: 0x70e8ff, w: 1, kind: 'bolt' });
      } finally {
        fxDepth--;
      }
    }
  }
  eng.addFloater(
    e.x + (Math.random() - 0.5) * 8,
    e.y - e.r - 3,
    String(Math.max(1, Math.round(d))),
    o.crit ? '#ffd24a' : o.dot ? (o.color ?? '#ff9a3a') : '#ffffff',
    !!o.crit,
  );
  if (e.hp <= 0) killEnemy(eng, e);
  return d;
}

/** Roll crit + apply a full weapon hit. */
export function hitEnemy(eng: Engine, e: Enemy, base: number, crit: number, critMult: number, knock: number, ang: number, status?: StatusHit, chance?: number) {
  const isCrit = Math.random() < crit;
  return damageEnemy(eng, e, base * (isCrit ? critMult : 1) * (0.94 + Math.random() * 0.12), { crit: isCrit, knock, ang, status, chance });
}

export interface ExplodeOpts { crit?: number; critMult?: number; knock?: number; status?: StatusHit; chance?: number; color?: string; hurtEnemies?: boolean }

export function explode(eng: Engine, x: number, y: number, r: number, dmg: number, team: 'p' | 'e', o: ExplodeOpts = {}) {
  const col = o.color ?? (team === 'p' ? '#ffb347' : '#ff5a4a');
  eng.ring(x, y, col, r, 0.3);
  eng.ring(x, y, '#ffffff', r * 0.55, 0.16);
  eng.spark(x, y, col, 14 + Math.round(r / 4), 145 + r, 0.5, 2, true);
  eng.spark(x, y, '#fff2c0', 9, 115, 0.3, 1, true);
  eng.spark(x, y, '#3a2a2a', 6, 90, 0.6, 2, false, 60);
  for (let i = 0; i < 3; i++) eng.smoke(x + (Math.random() - 0.5) * r * 0.6, y + (Math.random() - 0.5) * r * 0.4, '#5a5050', 4);
  addDecal(eng, x, y, Math.min(26, Math.round(r * 0.55)), '#1a1214', 'scorch');
  eng.shake(2 + r / 20);
  sfx.play('explosion');
  if (team === 'p') {
    for (const e of eng.queryEnemies(x, y, r)) {
      const d = Math.hypot(e.x - x, e.y - y), fall = 1 - 0.4 * Math.min(1, d / (r + e.r));
      const isCrit = Math.random() < (o.crit ?? 0);
      damageEnemy(eng, e, dmg * fall * (isCrit ? (o.critMult ?? 2) : 1), { crit: isCrit, knock: o.knock ?? 120, ang: Math.atan2(e.y - y, e.x - x), status: o.status, chance: o.chance });
    }
    hitLootBugAt(eng, x, y, r, dmg * 0.9);
    eng.damageCrates(x, y, r, 1);
    eng.ebullets = eng.ebullets.filter((b) => Math.hypot(b.x - x, b.y - y) > r);
  } else {
    const p = eng.p;
    if (Math.hypot(p.x - x, p.y - y) < r + p.r) eng.hurtPlayer(dmg, x, y);
    if (o.hurtEnemies) for (const e of eng.queryEnemies(x, y, r)) damageEnemy(eng, e, dmg * 0.7, { knock: 90, ang: Math.atan2(e.y - y, e.x - x) });
  }
}

export function addZone(eng: Engine, x: number, y: number, r: number, dur: number, dmg: number, team: 'e' | 'p', fx: Zone['fx'], color: number, delay = 0, owner = 0) {
  eng.zones.push({ x, y, r, t: -delay, dur, dmg, team, fx, color, ang: 0, len: 0, w: 0, owner });
}

// ── loot ─────────────────────────────────────────────────────────────────────
function addGem(eng: Engine, x: number, y: number, v: number) {
  if (eng.gems.length > 200) { eng.gems[Math.floor(Math.random() * eng.gems.length)].v += v; return; }
  const a = Math.random() * 6.283, s = 22 + Math.random() * 55;
  eng.gems.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, v, tier: v >= 15 ? 3 : v >= 4 ? 2 : 1, pull: false, t: Math.random() * 6 });
}
export function addPickup(eng: Engine, x: number, y: number, type: 'heal' | 'shield' | 'ammo' | 'coin') {
  const a = Math.random() * 6.283, s = 28 + Math.random() * 50;
  eng.pickups.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, type, t: Math.random() * 6, pull: false });
}

export function dropLoot(eng: Engine, x: number, y: number, def: EnemyDef) {
  let v = def.xp, n = 0;
  while (v > 0 && n < 8) {
    const g = v >= 15 ? 15 : v >= 4 ? 4 : 1;
    n++;
    if (n === 8 && v > g) { addGem(eng, x, y, v); break; }
    addGem(eng, x, y, g); v -= g;
  }
  const boss = def.behavior === 'boss';
  // Generous coin drops (x4 value handled on pickup!)
  const coinChance = Math.min(1, Math.max(0.32, (def.coin ?? 0.25) * 1.4));
  if (Math.random() < coinChance) {
    addPickup(eng, x, y, 'coin');
    if (def.hp >= 90) addPickup(eng, x, y, 'coin');
  }
  const w = eng.weapon;
  const low = w.def.ammoMode === 'ammo' ? w.ammo / Math.max(1, eng.ws.mag) < 0.45 : false;
  const ammoCh = w.def.ammoMode === 'ammo' ? 0.08 + (low ? 0.14 : 0) : w.def.ammoMode === 'heat' ? 0.025 : 0;
  if (Math.random() < ammoCh) addPickup(eng, x, y, 'ammo');
  const hpLow = eng.p.hp / eng.p.maxHp < 0.45;
  if (Math.random() < 0.028 + (hpLow ? 0.05 : 0)) addPickup(eng, x, y, 'heal');
  if (Math.random() < 0.018) addPickup(eng, x, y, 'shield');
  if (boss) {
    for (let i = 0; i < 18; i++) addPickup(eng, x, y, 'coin');
    for (let i = 0; i < 3; i++) addPickup(eng, x, y, 'heal');
  }
}

export function killEnemy(eng: Engine, e: Enemy) {
  if (e.dead) return;
  e.dead = true; e.hp = 0;
  eng.kills++;

  // Combo & Fever trigger
  const j = getJuice(eng);
  j.combo++;
  j.comboTimer = 3.2;
  if (j.combo > j.bestCombo) j.bestCombo = j.combo;
  if (j.combo >= j.feverNext) {
    j.feverT = 7.0;
    j.feverNext = j.combo + 20;
    eng.ring(eng.p.x, eng.p.y, '#ffd24a', 58, 0.45);
    eng.spark(eng.p.x, eng.p.y, '#ff4fd8', 18, 150, 0.45, 2, true);
    eng.toast('FEVER! 🔥', 'سرعة +35% • كوينز ×2', 'swap');
    sfx.play('levelup');
    eng.buzz(40);
  } else if (j.combo > 0 && j.combo % 10 === 0) {
    eng.ring(e.x, e.y, '#ffd24a', 26, 0.25);
  }

  // Persistent ground battle splat
  const def = e.def, [c1, c2] = defCols(def);
  addDecal(eng, e.x, e.y, Math.max(5, Math.min(18, Math.round(e.r * 0.9))), c1, 'splat');

  eng.spark(e.x, e.y, c1, 10 + Math.round(e.r / 2), 140, 0.7, 2, false, 170);
  eng.spark(e.x, e.y, c2, 6, 105, 0.6, 1, false, 150);
  eng.spark(e.x, e.y, '#ffffff', 4, 95, 0.18, 2, true);
  eng.ring(e.x, e.y, j.feverT > 0 ? '#ffd24a' : '#ffffff', 12 + e.r, 0.18);
  sfx.play('kill');
  dropLoot(eng, e.x, e.y, def);

  // Built-in melee sustain so close combat stays thrilling and survivable
  if (eng.weapon.def.archetype === 'melee_arc' && fxDepth === 0 && eng.p.hp < eng.p.maxHp) {
    eng.p.hp = Math.min(eng.p.maxHp, eng.p.hp + 2);
    eng.spark(eng.p.x, eng.p.y - 4, '#6dff9a', 2, 40, 0.2, 1, true);
  }

  // Relic: Vampirism heal every few kills
  const leechLv = j.relics.leech;
  if (leechLv > 0) {
    j.leechKills++;
    const need = Math.max(1, 5 - leechLv);
    if (j.leechKills >= need) {
      j.leechKills = 0;
      const heal = Math.round(3 + leechLv * 2.5);
      if (eng.p.hp < eng.p.maxHp) {
        eng.p.hp = Math.min(eng.p.maxHp, eng.p.hp + heal);
        eng.addFloater(eng.p.x, eng.p.y - 16, `+${heal}`, '#6dff9a', false);
        eng.spark(eng.p.x, eng.p.y, '#6dff9a', 5, 55, 0.35, 1, true);
      }
    }
  }

  // Relic: Boom on Kill (chain depth guarded!)
  const boomLv = j.relics.boom;
  if (boomLv > 0 && fxDepth < 2 && def.behavior !== 'bomber') {
    fxDepth++;
    try {
      explode(eng, e.x, e.y, 42 + boomLv * 10, Math.max(10, eng.ws.damage * (0.35 + boomLv * 0.2)), 'p', {
        color: '#ff7a3a',
        knock: 105,
        crit: 0.1,
        critMult: 1.8,
      });
    } finally {
      fxDepth--;
    }
  }

  if (def.behavior === 'bomber') explode(eng, e.x, e.y, def.blast ?? 50, def.damage, 'e', { hurtEnemies: true });
  if (def.behavior === 'splitter' && def.split) {
    const child = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
    if (child) {
      child.x = e.x + 6; child.spawnT = 0.15;
      for (let i = 1; i < def.split.count; i++) {
        const c2e = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
        if (c2e) { c2e.x = e.x + Math.cos(i * 2.4) * 10; c2e.y = e.y + Math.sin(i * 2.4) * 10; c2e.spawnT = 0.15; }
      }
    }
  }
  if (def.behavior === 'boss') { eng.bossDown(e); return; }
  if (e.r >= 11) { eng.hitstop = Math.max(eng.hitstop, 0.025); eng.shake(2.6); }
}

export function damageCrates(eng: Engine, x: number, y: number, r: number, _dmg: number) {
  void _dmg;
  for (const c of eng.crates) {
    if (c.hp <= 0 || c.flash > 0.05) continue;
    if (Math.hypot(c.x - x, c.y - y) > r + c.r) continue;
    c.hp--; c.flash = 0.16;
    eng.spark(c.x, c.y - 4, '#c88a50', 4, 70, 0.3, 1);
    if (c.hp <= 0) {
      eng.spark(c.x, c.y, '#a8703a', 12, 120, 0.6, 2, false, 160);
      eng.spark(c.x, c.y, '#ffd24a', 7, 95, 0.4, 1, true);
      addDecal(eng, c.x, c.y, 10, '#6a4424', 'splat');
      eng.shake(1.8); sfx.play('kill');
      const mode = eng.weapon.def.ammoMode;
      if (mode === 'ammo') addPickup(eng, c.x, c.y, 'ammo');
      else if (mode === 'heat' && Math.random() < 0.5) addPickup(eng, c.x, c.y, 'ammo');
      if (Math.random() < 0.55) addPickup(eng, c.x, c.y, 'heal');
      if (Math.random() < 0.35) addPickup(eng, c.x, c.y, 'shield');
      for (let i = 0; i < 5; i++) addPickup(eng, c.x, c.y, 'coin');
      addGem(eng, c.x, c.y, 4); addGem(eng, c.x, c.y, 4);
    }
  }
  eng.crates = eng.crates.filter((c) => c.hp > 0);
}

// ── projectiles ──────────────────────────────────────────────────────────────
export function updateBullets(eng: Engine, dt: number) {
  const p = eng.p;
  const baseBounces = getRelic(eng, 'ricochet');
  for (const b of eng.bullets) {
    b.life -= dt;
    b.spin += dt * 18;
    if (b.grow) b.r = Math.min(11, b.r + b.grow * dt);
    const steps = Math.max(1, Math.ceil((b.speed * dt) / 9));
    const sdt = dt / steps;
    for (let s = 0; s < steps && b.life > -1; s++) {
      if (b.kind === 'boomerang') {
        if (!b.ret) {
          if (Math.hypot(b.x - b.ox, b.y - b.oy) >= b.maxDist) { b.ret = true; b.hit.length = 0; }
        } else {
          const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
          b.vx += (dx / d * b.speed * 1.2 - b.vx) * Math.min(1, sdt * 9); b.vy += (dy / d * b.speed * 1.2 - b.vy) * Math.min(1, sdt * 9);
          if (d < 12) { b.life = 0; break; }
        }
      }
      b.x += b.vx * sdt; b.y += b.vy * sdt;
      if (b.kind === 'grenade') continue;

      // Golden Loot Bug collision
      if (!b.hit.includes(LOOT_HIT_ID)) {
        const ang = Math.atan2(b.vy, b.vx);
        if (hitLootBugAt(eng, b.x, b.y, b.r, b.dmg, ang)) {
          b.hit.push(LOOT_HIT_ID);
          if (b.pierce <= 0 && b.kind !== 'boomerang' && b.kind !== 'flame') { b.life = 0; break; }
        }
      }

      for (const e of eng.queryEnemies(b.x, b.y, b.r)) {
        if (b.hit.includes(e.id)) continue;
        b.hit.push(e.id);
        const ang = Math.atan2(b.vy, b.vx);
        const isCrit = Math.random() < b.crit;
        damageEnemy(eng, e, b.dmg * (isCrit ? b.critMult : 1) * (0.94 + Math.random() * 0.12), { crit: isCrit, knock: b.knock, ang, status: b.status, chance: b.statusChance });

        // Relic: Ricochet to nearest other enemy
        if (baseBounces > 0 && b.kind !== 'flame' && b.kind !== 'boomerang') {
          let left = bulletBounces.get(b);
          if (left === undefined) left = baseBounces;
          if (left > 0) {
            let next: Enemy | null = null, bestD = 125;
            for (const oe of eng.queryEnemies(b.x, b.y, 125)) {
              if (oe.dead || b.hit.includes(oe.id)) continue;
              const dd = Math.hypot(oe.x - b.x, oe.y - b.y);
              if (dd < bestD) { bestD = dd; next = oe; }
            }
            if (next) {
              const na = Math.atan2(next.y - b.y, next.x - b.x);
              b.vx = Math.cos(na) * b.speed;
              b.vy = Math.sin(na) * b.speed;
              b.life = Math.max(b.life, 0.35);
              bulletBounces.set(b, left - 1);
              eng.spark(b.x, b.y, '#38f0ff', 3, 65, 0.16, 1, true);
              continue;
            }
          }
        }

        if (b.pierce <= 0) { b.life = 0; break; }
        b.pierce--;
      }
      if (b.life <= 0) break;
      if (b.kind !== 'flame' || b.life < b.maxLife * 0.6) {
        for (const c of eng.crates) {
          if (c.hp > 0 && Math.hypot(c.x - b.x, c.y - b.y) < c.r + b.r) {
            eng.damageCrates(c.x, c.y, 1, 1);
            if (b.kind !== 'boomerang') b.life = 0;
            break;
          }
        }
      }
    }
    if (b.life <= 0 && b.kind === 'grenade') {
      explode(eng, b.x, b.y, b.aoe, b.dmg, 'p', { crit: b.crit, critMult: b.critMult, knock: b.knock, status: b.status, chance: b.statusChance });
    } else if (b.life <= 0 && b.kind !== 'flame' && b.kind !== 'boomerang') {
      eng.spark(b.x, b.y, css(b.color), 2, 50, 0.15, 1, true);
    }
    if (b.x < 0 || b.y < 0 || b.x > eng.size || b.y > eng.size) b.life = Math.min(b.life, 0);
    if (b.kind === 'boomerang' && Math.random() < 0.5) eng.spark(b.x, b.y, css(b.color), 1, 20, 0.25, 1, true);
  }
  eng.bullets = eng.bullets.filter((b) => b.life > 0);
}

export function updateEBullets(eng: Engine, dt: number) {
  const p = eng.p;
  for (const b of eng.ebullets) {
    b.life -= dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (eng.hitsObstacle(b.x, b.y, b.r)) { b.life = 0; eng.spark(b.x, b.y, css(b.color), 3, 50, 0.2, 1, true); continue; }
    if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + b.r) {
      if (eng.hurtPlayer(b.dmg, b.x, b.y)) { b.life = 0; eng.spark(b.x, b.y, css(b.color), 5, 70, 0.25, 1, true); }
    }
    if (eng.decoy && Math.hypot(eng.decoy.x - b.x, eng.decoy.y - b.y) < 8) b.life = 0;
  }
  eng.ebullets = eng.ebullets.filter((b) => b.life > 0 && b.x > 0 && b.y > 0 && b.x < eng.size && b.y < eng.size);
}

export function updateZones(eng: Engine, dt: number, _real: number) {
  void _real;
  for (const z of eng.zones) {
    z.t += dt;
    if (z.t >= z.dur) {
      if (z.team === 'e') explode(eng, z.x, z.y, z.r, z.dmg, 'e', { color: '#ff4a5a' });
      else explode(eng, z.x, z.y, z.r, z.dmg, 'p', { color: '#ff9a3a', crit: 0.1, critMult: 2, knock: 160 });
      z.dur = -1;
    }
  }
  if (eng.zones.some((z) => z.dur < 0)) eng.zones = eng.zones.filter((z) => z.dur >= 0);
}

// ── pickups ──────────────────────────────────────────────────────────────────
export function updatePickups(eng: Engine, dt: number) {
  updateRunJuice(eng, dt);
  const p = eng.p, mr = eng.magnetR + 18, all = eng.buff.magnet > 0;
  for (const g of eng.gems) {
    g.t += dt;
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1;
    if (!g.pull && (all || d < mr)) g.pull = true;
    if (g.pull) {
      const sp = 210 + 400 * Math.max(0, 1 - d / 170);
      g.vx += (dx / d * (sp + 140) - g.vx) * Math.min(1, dt * 12); g.vy += (dy / d * (sp + 140) - g.vy) * Math.min(1, dt * 12);
    } else { g.vx *= Math.exp(-5 * dt); g.vy *= Math.exp(-5 * dt); }
    g.x += g.vx * dt; g.y += g.vy * dt;
    if (d < 12) {
      eng.addXp(g.v); g.v = 0;
      sfx.play('pickup', 1 + g.tier * 0.12);
      eng.spark(g.x, g.y, g.tier === 3 ? '#d45bff' : g.tier === 2 ? '#3ab8ff' : '#35e07a', 3, 40, 0.2, 1, true);
    }
  }
  eng.gems = eng.gems.filter((g) => g.v > 0);
  const feverCoins = isFever(eng) ? 8 : 4;
  for (const k of eng.pickups) {
    k.t += dt;
    const dx = p.x - k.x, dy = p.y - k.y, d = Math.hypot(dx, dy) || 1;
    const rad = k.type === 'coin' ? mr * 1.15 : mr * 0.85;
    if (!k.pull && (all || d < rad)) k.pull = true;
    if (k.pull) { k.vx += (dx / d * 380 - k.vx) * Math.min(1, dt * 11); k.vy += (dy / d * 380 - k.vy) * Math.min(1, dt * 11); }
    else { k.vx *= Math.exp(-5 * dt); k.vy *= Math.exp(-5 * dt); }
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (d < 13) {
      k.t = -999;
      const w = eng.weapon;
      switch (k.type) {
        case 'coin':
          eng.addCoins(feverCoins);
          eng.addFloater(k.x, k.y - 8, `+${feverCoins}`, '#ffd24a', false);
          sfx.play('coin');
          eng.spark(k.x, k.y, '#ffd24a', 4, 48, 0.22, 1, true);
          break;
        case 'heal': eng.healPlayer(Math.max(22, eng.p.maxHp * 0.28)); break;
        case 'shield': eng.addShield(28); break;
        case 'ammo':
          if (w.def.ammoMode === 'ammo') { w.ammo = eng.ws.mag; w.reloadT = 0; eng.addFloater(p.x, p.y - 14, 'AMMO', '#ffe45a', false); }
          else { w.heat = 0; w.overheat = 0; eng.addFloater(p.x, p.y - 14, 'COOLANT', '#8fe8ff', false); }
          sfx.play('pickup', 0.8); eng.spark(p.x, p.y, '#ffe45a', 8, 70, 0.3, 1, true); break;
      }
    }
  }
  eng.pickups = eng.pickups.filter((k) => k.t > -900);
}
