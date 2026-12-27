// ─────────────────────────────────────────────────────────────────────────────
// 10 hero active-ability archetypes, driven by AbilityDef data.
// ─────────────────────────────────────────────────────────────────────────────
import type { AbilityDef } from '../types';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import { addZone, applyStatus, damageEnemy } from './combat';

export function useAbility(eng: Engine, a: AbilityDef) {
  const p = eng.p;
  const power = a.power * (1 + eng.mods.dmg);
  sfx.play('ability'); eng.buzz(25);
  switch (a.archetype) {
    case 'dash': {
      let dx = eng.input.moveX, dy = eng.input.moveY;
      const l = Math.hypot(dx, dy);
      if (l < 0.2) { dx = Math.cos(eng.aimCur); dy = Math.sin(eng.aimCur); } else { dx /= l; dy /= l; }
      p.dashDx = dx; p.dashDy = dy; p.dashT = 0.22; p.dashDmg = power; p.dashHit = [];
      p.inv = Math.max(p.inv, 0.4);
      eng.spark(p.x, p.y, '#ffe45a', 10, 90, 0.3, 1, true);
      sfx.play('dash');
      break;
    }
    case 'nova_blast': {
      const r = a.radius ?? 100;
      eng.ring(p.x, p.y, '#ff5bd1', r, 0.45); eng.ring(p.x, p.y, '#ffffff', r * 0.6, 0.25);
      eng.spark(p.x, p.y, '#ff5bd1', 30, r * 1.8, 0.6, 2, true);
      eng.spark(p.x, p.y, '#ffffff', 14, r * 1.2, 0.4, 1, true);
      eng.shake(7); sfx.play('explosion');
      for (const e of eng.queryEnemies(p.x, p.y, r)) {
        damageEnemy(eng, e, power, { knock: 260, ang: Math.atan2(e.y - p.y, e.x - p.x) });
        if (!e.dead) applyStatus(e, { effect: 'stun', chance: 1, duration: 0.9 });
      }
      // every Shinobi Rival caught in the nova blast
      for (const rvN of eng.rivals) {
        if (rvN && rvN.hasSpawned && !rvN.dead && Math.hypot(rvN.x - p.x, rvN.y - p.y) <= r + rvN.r) {
          eng.hitRivalByPlayer(power, p.x, p.y, 'ability', false, 260, rvN);
          eng.spark(rvN.x, rvN.y, '#ff5bd1', 8, 110, 0.3, 1, true);
        }
      }
      eng.ebullets = eng.ebullets.filter((b) => Math.hypot(b.x - p.x, b.y - p.y) > r);
      eng.damageCrates(p.x, p.y, r, 1);
      break;
    }
    case 'shield':
      eng.addShield(a.power); eng.buff.shield = a.duration ?? 4; p.inv = Math.max(p.inv, 0.5);
      break;
    case 'heal':
      eng.healPlayer(p.maxHp * (a.power > 1 ? a.power / 100 : a.power));
      break;
    case 'time_slow':
      eng.buff.slow = a.duration ?? 4;
      eng.ring(p.x, p.y, '#5fb8ff', 120, 0.6);
      eng.toast('TIME SLOW', '', 'info');
      break;
    case 'turret':
      eng.turrets.push({ x: p.x + Math.cos(eng.aimCur) * 22, y: p.y + 6 + Math.sin(eng.aimCur) * 12, t: a.duration ?? 10, cd: 0.3, ang: 0, dmg: power });
      eng.spark(p.x + Math.cos(eng.aimCur) * 22, p.y + 6, '#5fe3ff', 12, 80, 0.4, 1, true);
      break;
    case 'rage_buff':
      eng.buff.rage = a.duration ?? 6; eng.refreshStats();
      eng.ring(p.x, p.y, '#ff4a3a', 50, 0.4); eng.spark(p.x, p.y, '#ff4a3a', 14, 100, 0.5, 2, true);
      eng.toast('RAGE!', '+50% FIRE RATE', 'info');
      break;
    case 'magnet_xp':
      eng.buff.magnet = a.duration ?? 3; for (const g of eng.gems) g.pull = true; for (const k of eng.pickups) k.pull = true;
      eng.ring(p.x, p.y, '#6dff9a', 160, 0.6);
      break;
    case 'decoy': {
      const d = a.duration ?? 5;
      eng.decoy = { x: p.x + Math.cos(eng.aimCur) * 40, y: p.y + Math.sin(eng.aimCur) * 40, t: d, max: d, hp: power };
      eng.spark(eng.decoy.x, eng.decoy.y, '#5fe3ff', 12, 80, 0.4, 1, true);
      break;
    }
    case 'meteor_rain': {
      const n = a.count ?? 8;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2, d = 30 + Math.random() * 140;
        const x = Math.max(20, Math.min(eng.size - 20, p.x + Math.cos(ang) * d)), y = Math.max(20, Math.min(eng.size - 20, p.y + Math.sin(ang) * d));
        addZone(eng, x, y, a.radius ?? 44, 0.75, power, 'p', 'meteor', 0xff9a3a, i * 0.11);
      }
      eng.toast('METEOR RAIN', a.nameAr, 'info');
      break;
    }
  }
}

/** Per-frame damage while the hero's `dash` ability lunge is active. */
export function dashStrike(eng: Engine) {
  const p = eng.p;
  for (const e of eng.queryEnemies(p.x, p.y, 16)) {
    if (p.dashHit.includes(e.id)) continue;
    p.dashHit.push(e.id);
    damageEnemy(eng, e, p.dashDmg, { crit: true, knock: 160, ang: Math.atan2(p.dashDy, p.dashDx) });
    eng.spark(e.x, e.y, '#ffe45a', 6, 120, 0.3, 1, true);
    eng.shake(3);
  }
  // every Shinobi Rival can be rammed by the dash (per-slot sentinels -(960+slot))
  for (const rv of eng.rivals) {
    if (!rv || !rv.hasSpawned || rv.dead) continue;
    const sentinel = -(960 + rv.slot);
    if (!p.dashHit.includes(sentinel) && Math.hypot(rv.x - p.x, rv.y - p.y) <= 16 + rv.r) {
      p.dashHit.push(sentinel);
      eng.hitRivalByPlayer(p.dashDmg, p.x - p.dashDx * 10, p.y - p.dashDy * 10, 'ability', true, 160, rv);
      eng.spark(rv.x, rv.y, '#ffe45a', 8, 130, 0.3, 1, true);
      eng.shake(3);
    }
  }
  eng.damageCrates(p.x, p.y, 16, 1);
}
