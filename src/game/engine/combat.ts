// ─────────────────────────────────────────────────────────────────────────────
// Combat resolution: damage, status effects, explosions, loot, projectiles,
// danger zones and pickups.
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef, StatusHit } from '../types';
import { css } from '../pixel/palette';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import type { Enemy, Zone } from './entities';

export interface HitOpts {
  crit?: boolean; knock?: number; ang?: number; status?: StatusHit; chance?: number; dot?: boolean; color?: string;
}

const colCache = new WeakMap<EnemyDef, [string, string]>();
const defCols = (d: EnemyDef): [string, string] => {
  let c = colCache.get(d);
  if (!c) { c = [css(d.sprite.primary), css(d.sprite.secondary)]; colCache.set(d, c); }
  return c;
};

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
    eng.spark(e.x, e.y, o.crit ? '#ffd24a' : c1, o.crit ? 6 : 3, o.crit ? 130 : 90, 0.3, 1);
    sfx.play(o.crit ? 'crit' : 'hit');
    if (o.status && o.status.effect !== 'knockback' && Math.random() < (o.chance ?? o.status.chance)) applyStatus(e, o.status);
  }
  eng.addFloater(e.x + (Math.random() - 0.5) * 8, e.y - e.r - 3, String(Math.max(1, Math.round(d))), o.crit ? '#ffd24a' : o.dot ? (o.color ?? '#ff9a3a') : '#ffffff', !!o.crit);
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
  eng.spark(x, y, col, 12 + Math.round(r / 4), 140 + r, 0.5, 2, true);
  eng.spark(x, y, '#fff2c0', 8, 110, 0.3, 1, true);
  eng.spark(x, y, '#3a2a2a', 6, 90, 0.6, 2, false, 60);
  for (let i = 0; i < 3; i++) eng.smoke(x + (Math.random() - 0.5) * r * 0.6, y + (Math.random() - 0.5) * r * 0.4, '#5a5050', 4);
  eng.shake(2 + r / 22);
  sfx.play('explosion');
  if (team === 'p') {
    for (const e of eng.queryEnemies(x, y, r)) {
      const d = Math.hypot(e.x - x, e.y - y), fall = 1 - 0.4 * Math.min(1, d / (r + e.r));
      const isCrit = Math.random() < (o.crit ?? 0);
      damageEnemy(eng, e, dmg * fall * (isCrit ? (o.critMult ?? 2) : 1), { crit: isCrit, knock: o.knock ?? 120, ang: Math.atan2(e.y - y, e.x - x), status: o.status, chance: o.chance });
    }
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
  const a = Math.random() * 6.283, s = 20 + Math.random() * 50;
  eng.gems.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, v, tier: v >= 15 ? 3 : v >= 4 ? 2 : 1, pull: false, t: Math.random() * 6 });
}
export function addPickup(eng: Engine, x: number, y: number, type: 'heal' | 'shield' | 'ammo' | 'coin') {
  const a = Math.random() * 6.283, s = 25 + Math.random() * 45;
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
  if (Math.random() < (def.coin ?? 0.05)) addPickup(eng, x, y, 'coin');
  const w = eng.weapon;
  const low = w.def.ammoMode === 'ammo' ? w.ammo / Math.max(1, eng.ws.mag) < 0.4 : false;
  const ammoCh = w.def.ammoMode === 'ammo' ? 0.06 + (low ? 0.1 : 0) : w.def.ammoMode === 'heat' ? 0.012 : 0;
  if (Math.random() < ammoCh) addPickup(eng, x, y, 'ammo');
  const hpLow = eng.p.hp / eng.p.maxHp < 0.4;
  if (Math.random() < 0.016 + (hpLow ? 0.03 : 0)) addPickup(eng, x, y, 'heal');
  if (Math.random() < 0.012) addPickup(eng, x, y, 'shield');
  if (boss) { for (let i = 0; i < 14; i++) addPickup(eng, x, y, 'coin'); for (let i = 0; i < 3; i++) addPickup(eng, x, y, 'heal'); }
}

export function killEnemy(eng: Engine, e: Enemy) {
  if (e.dead) return;
  e.dead = true; e.hp = 0;
  eng.kills++;
  const def = e.def, [c1, c2] = defCols(def);
  eng.spark(e.x, e.y, c1, 8 + Math.round(e.r / 2), 130, 0.7, 2, false, 170);
  eng.spark(e.x, e.y, c2, 5, 100, 0.6, 1, false, 150);
  eng.spark(e.x, e.y, '#ffffff', 3, 90, 0.18, 2, true);
  eng.ring(e.x, e.y, '#ffffff', 10 + e.r, 0.18);
  sfx.play('kill');
  dropLoot(eng, e.x, e.y, def);
  if (def.behavior === 'bomber') explode(eng, e.x, e.y, def.blast ?? 50, def.damage, 'e', { hurtEnemies: true });
  if (def.behavior === 'splitter' && def.split) {
    const child = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
    if (child) {
      child.x = e.x + 6; child.spawnT = 0.15;
      for (let i = 1; i < def.split.count; i++) {
        const c2 = eng.spawnEnemy(def.split.into, e.x, e.y, e.hpMult);
        if (c2) { c2.x = e.x + Math.cos(i * 2.4) * 10; c2.y = e.y + Math.sin(i * 2.4) * 10; c2.spawnT = 0.15; }
      }
    }
  }
  if (def.behavior === 'boss') { eng.bossDown(e); return; }
  if (e.r >= 11) { eng.hitstop = Math.max(eng.hitstop, 0.045); eng.shake(3); }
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
      eng.spark(c.x, c.y, '#ffd24a', 5, 90, 0.4, 1, true);
      eng.shake(1.5); sfx.play('kill');
      const mode = eng.weapon.def.ammoMode;
      if (mode === 'ammo') addPickup(eng, c.x, c.y, 'ammo');
      else if (mode === 'heat' && Math.random() < 0.5) addPickup(eng, c.x, c.y, 'ammo');
      if (Math.random() < 0.45) addPickup(eng, c.x, c.y, 'heal');
      if (Math.random() < 0.3) addPickup(eng, c.x, c.y, 'shield');
      for (let i = 0; i < 3; i++) addPickup(eng, c.x, c.y, 'coin');
      addGem(eng, c.x, c.y, 4); addGem(eng, c.x, c.y, 4);
    }
  }
  eng.crates = eng.crates.filter((c) => c.hp > 0);
}

// ── projectiles ──────────────────────────────────────────────────────────────
export function updateBullets(eng: Engine, dt: number) {
  const p = eng.p;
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
      for (const e of eng.queryEnemies(b.x, b.y, b.r)) {
        if (b.hit.includes(e.id)) continue;
        b.hit.push(e.id);
        const ang = Math.atan2(b.vy, b.vx);
        const isCrit = Math.random() < b.crit;
        damageEnemy(eng, e, b.dmg * (isCrit ? b.critMult : 1) * (0.94 + Math.random() * 0.12), { crit: isCrit, knock: b.knock, ang, status: b.status, chance: b.statusChance });
        if (b.pierce <= 0) { b.life = 0; break; }
        b.pierce--;
      }
      if (b.life <= 0) break;
      if (b.kind !== 'flame' || b.life < b.maxLife * 0.6) {
        for (const c of eng.crates) {
          if (c.hp > 0 && Math.hypot(c.x - b.x, c.y - b.y) < c.r + b.r) { eng.damageCrates(c.x, c.y, 1, 1); if (b.kind !== 'boomerang') b.life = 0; break; }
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
  const p = eng.p, mr = eng.magnetR, all = eng.buff.magnet > 0;
  for (const g of eng.gems) {
    g.t += dt;
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1;
    if (!g.pull && (all || d < mr)) g.pull = true;
    if (g.pull) {
      const sp = 170 + Math.min(1, g.t % 1000) * 0 + 380 * Math.max(0, 1 - d / 160);
      g.vx += (dx / d * (sp + 120) - g.vx) * Math.min(1, dt * 10); g.vy += (dy / d * (sp + 120) - g.vy) * Math.min(1, dt * 10);
    } else { g.vx *= Math.exp(-5 * dt); g.vy *= Math.exp(-5 * dt); }
    g.x += g.vx * dt; g.y += g.vy * dt;
    if (d < 10) {
      eng.addXp(g.v); g.v = 0;
      sfx.play('pickup', 1 + g.tier * 0.12);
      eng.spark(g.x, g.y, g.tier === 3 ? '#d45bff' : g.tier === 2 ? '#3ab8ff' : '#35e07a', 3, 40, 0.2, 1, true);
    }
  }
  eng.gems = eng.gems.filter((g) => g.v > 0);
  for (const k of eng.pickups) {
    k.t += dt;
    const dx = p.x - k.x, dy = p.y - k.y, d = Math.hypot(dx, dy) || 1;
    const rad = k.type === 'coin' ? mr : mr * 0.75;
    if (!k.pull && (all || d < rad)) k.pull = true;
    if (k.pull) { k.vx += (dx / d * 330 - k.vx) * Math.min(1, dt * 9); k.vy += (dy / d * 330 - k.vy) * Math.min(1, dt * 9); }
    else { k.vx *= Math.exp(-5 * dt); k.vy *= Math.exp(-5 * dt); }
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (d < 12) {
      k.t = -999;
      const w = eng.weapon;
      switch (k.type) {
        case 'coin': eng.addCoins(1); sfx.play('coin'); eng.spark(k.x, k.y, '#ffd24a', 3, 40, 0.2, 1, true); break;
        case 'heal': eng.healPlayer(Math.max(20, eng.p.maxHp * 0.25)); break;
        case 'shield': eng.addShield(25); break;
        case 'ammo':
          if (w.def.ammoMode === 'ammo') { w.ammo = eng.ws.mag; w.reloadT = 0; eng.addFloater(p.x, p.y - 14, 'AMMO', '#ffe45a', false); }
          else { w.heat = 0; w.overheat = 0; eng.addFloater(p.x, p.y - 14, 'COOLANT', '#8fe8ff', false); }
          sfx.play('pickup', 0.8); eng.spark(p.x, p.y, '#ffe45a', 8, 70, 0.3, 1, true); break;
      }
    }
  }
  eng.pickups = eng.pickups.filter((k) => k.t > -900);
}
