// ─────────────────────────────────────────────────────────────────────────────
// Enemy spawning + the 8 AI archetypes (chaser, sprinter, tank, ranged_spitter,
// charger, splitter, bomber, boss). Pure data-driven via EnemyDef.
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef } from '../types';
import { getEnemy } from '../data/autoLoader';
import { getSpriteSet } from '../pixel/composer';
import { px } from '../pixel/palette';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import { LW, LH, newStatus, type Enemy } from './entities';
import { addZone, damageEnemy, killEnemy } from './combat';

// ── إعدادات التحكم في سرعة وعدد الوحوش (عدّل الأرقام هون بسهولة) ──────────────
export const MAX_ENEMIES = 45;          // أقصى عدد وحوش بنفس اللحظة (كان 150)
const SPAWN_INTERVAL_MULT = 1.85;       // كل ما كبر الرقم، أبطأ تصير الرسبنة
const BURST_MULT = 0.55;                // نسبة عدد الوحوش في كل دفعة
const MAX_BURST = 5;                    // أقصى عدد وحوش في الدفعة الواحدة
const MIN_INTERVAL = 1.8;               // أقل فاصل زمني بين دفعتين (بالثواني)

let lastSpawnAngle = 0;

export function spawnEnemyAt(eng: Engine, def: EnemyDef, x: number, y: number, hpMult: number): Enemy {
  const sp = getSpriteSet(def.sprite);
  const e: Enemy = {
    id: eng.nextId++, def, sp, x, y, vx: 0, vy: 0, r: sp.r, hp: def.hp * hpMult, maxHp: def.hp * hpMult, dead: false,
    face: 1, anim: Math.random() * 4, flash: 0, squash: 0, spawnT: 0.4, atk: 0, st: newStatus(),
    dotPow: { burn: 0, poison: 0, bleed: 0 }, dotT: 0, slowMul: 0.5, state: 'move', t: 0, cd: 1 + Math.random() * 1.5,
    dx: 0, dy: 0, phase2: false, phaseStep: 0, contactCD: 0, orbitCD: 0, hpMult, wob: Math.random() * 6, fuse: 0,
  };
  eng.enemies.push(e);
  return e;
}

function pickEdgePos(eng: Engine, angle: number, extra = 0): { x: number; y: number } {
  const cx = eng.cam.x + LW / 2;
  const cy = eng.cam.y + LH / 2;
  const pad = 28 + extra;
  const halfW = LW / 2 + pad;
  const halfH = LH / 2 + pad;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const tx = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
  const d = Math.min(tx, ty);
  return { x: cx + dx * d, y: cy + dy * d };
}

function squadSpot(eng: Engine, baseAngle: number, offsetAng = 0, extra = 0) {
  const offsets = [0, 0.2, -0.2, Math.PI / 2, -Math.PI / 2, Math.PI];
  for (let i = 0; i < offsets.length; i++) {
    const a = baseAngle + offsetAng + offsets[i];
    const pos = pickEdgePos(eng, a, extra + (i >= 3 ? 10 : 0));
    if (
      pos.x > 24 && pos.y > 24 &&
      pos.x < eng.size - 24 && pos.y < eng.size - 24 &&
      !eng.hitsObstacle(pos.x, pos.y, 12)
    ) {
      return pos;
    }
  }
  const fb = pickEdgePos(eng, baseAngle + Math.PI, extra);
  return {
    x: Math.max(24, Math.min(eng.size - 24, fb.x)),
    y: Math.max(24, Math.min(eng.size - 24, fb.y)),
  };
}

export function spawnWaves(eng: Engine, dt: number) {
  const w = eng.world, t = eng.time;
  const hpMult = 1 + (t / 150) * 0.5;

  // تشغيل الموجة الحالية فقط (يمنع تراكم الموجات القديمة فوق الجديدة)
  let activeIdx = -1;
  let bestAt = -1;
  for (let i = 0; i < w.waves.length; i++) {
    const wv = w.waves[i];
    if (t >= wv.at && (wv.until === undefined || t < wv.until) && wv.at >= bestAt) {
      bestAt = wv.at;
      activeIdx = i;
    }
  }

  if (activeIdx >= 0) {
    const wv = w.waves[activeIdx];
    if (eng.spawnTimers[activeIdx] === undefined) {
      eng.spawnTimers[activeIdx] = activeIdx === 0 ? 1.0 : 1.5;
    }
    eng.spawnTimers[activeIdx] -= dt;
    if (eng.spawnTimers[activeIdx] <= 0 && wv.mix.length > 0) {
      const bossActive = !!(eng.boss && !eng.boss.dead);
      const crowdSlow = eng.enemies.length >= Math.floor(MAX_ENEMIES * 0.65) ? 1.45 : 1;
      const bossSlow = bossActive ? 2.2 : 1;
      eng.spawnTimers[activeIdx] = Math.max(MIN_INTERVAL, wv.interval * SPAWN_INTERVAL_MULT * crowdSlow * bossSlow);

      const baseCount = Math.max(1, Math.round(wv.count * BURST_MULT));
      const n = Math.min(bossActive ? 2 : MAX_BURST, baseCount + Math.floor(t / 180));
      const total = wv.mix.reduce((a, m) => a + m.w, 0);

      // تدوير اتجاه كل دفعة بشكل منظم لتنزل كمجموعة صغيرة واضحة من طرف الشاشة
      lastSpawnAngle = (lastSpawnAngle + 1.9 + Math.random() * 1.4) % (Math.PI * 2);

      for (let k = 0; k < n && eng.enemies.length < MAX_ENEMIES; k++) {
        let r = Math.random() * total, id = wv.mix[0].id;
        for (const m of wv.mix) { r -= m.w; if (r <= 0) { id = m.id; break; } }
        const def = getEnemy(id);
        if (!def) continue;
        const spread = (k - (n - 1) / 2) * 0.16;
        const pos = squadSpot(eng, lastSpawnAngle, spread, (k % 2) * 18);
        spawnEnemyAt(eng, def, pos.x, pos.y, hpMult);
      }
    }
  }

  if (!eng.bossSpawned && t >= w.boss.at) {
    const def = getEnemy(w.boss.enemy);
    eng.bossSpawned = true;
    if (def) {
      const p = eng.p, a = Math.random() * Math.PI * 2;
      const x = Math.max(60, Math.min(eng.size - 60, p.x + Math.cos(a) * 230)), y = Math.max(60, Math.min(eng.size - 60, p.y + Math.sin(a) * 200));
      const b = spawnEnemyAt(eng, def, x, y, 1);
      b.spawnT = 1.4; b.cd = 2.2; eng.boss = b;
      eng.toast('WARNING!', def.name + ' • ' + def.nameAr, 'boss');
      sfx.play('boss'); eng.shake(8); eng.buzz(200);
      eng.ring(x, y, '#ff4a5a', 90, 0.8);
    }
  }
}

const mv = { x: 0, y: 0 };

function bossAI(eng: Engine, e: Enemy, dt: number, ux: number, uy: number, spd: number) {
  const def = e.def, tgt = eng.target();
  const p2 = e.hp < e.maxHp * 0.5;
  if (p2 && !e.phase2) {
    e.phase2 = true; e.state = 'rest'; e.t = 1.3; e.cd = 1;
    eng.toast('ENRAGED!', def.nameAr + ' غاضب', 'boss');
    sfx.play('boss'); eng.shake(10); eng.buzz(150);
    eng.ring(e.x, e.y, '#ff4a5a', 110, 0.6);
    eng.spark(e.x, e.y, '#ff4a5a', 24, 200, 0.7, 2, true);
    const mix = eng.world.waves[eng.world.waves.length - 1]?.mix ?? [];
    for (let i = 0; i < 4 && mix.length && eng.enemies.length < MAX_ENEMIES + 4; i++) {
      const a = (i / 4) * 6.283 + 0.5;
      eng.spawnEnemy(mix[Math.floor(Math.random() * mix.length)].id, e.x + Math.cos(a) * 50, e.y + Math.sin(a) * 50, 1);
    }
  }
  const col = px(def.sprite.accent);
  switch (e.state) {
    case 'move': {
      mv.x = ux * spd; mv.y = uy * spd;
      e.cd -= dt;
      if (e.cd <= 0) {
        const a = e.phaseStep++ % 3;
        if (a === 0) { // slam
          addZone(eng, tgt.x, tgt.y, 58, 0.65, def.damage * 1.5, 'e', 'slam', 0xff4a5a, 0, e.id);
          if (p2) for (const s of [-1, 1]) addZone(eng, tgt.x + s * 78, tgt.y + (Math.random() - 0.5) * 60, 50, 0.75, def.damage * 1.3, 'e', 'slam', 0xff4a5a, 0.1, e.id);
          e.state = 'slam'; e.t = 0.7; sfx.play('telegraph');
        } else if (a === 1) { e.state = 'barrage'; e.t = 0; e.dx = 0; e.fuse = 0.2; sfx.play('telegraph'); }
        else { e.state = 'charge'; e.t = 0.62; e.dx = ux; e.dy = uy; sfx.play('telegraph'); }
      }
      break;
    }
    case 'slam':
      e.t -= dt; mv.x = 0; mv.y = 0;
      if (e.t <= 0) { e.atk = 0.4; eng.shake(5); e.state = 'rest'; e.t = p2 ? 0.5 : 0.9; }
      break;
    case 'barrage': {
      e.fuse -= dt; mv.x = -uy * spd * 0.4; mv.y = ux * spd * 0.4;
      if (e.fuse <= 0) {
        const n = p2 ? 18 : 12, off = e.dx * 0.31;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + off;
          eng.ebullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * 96, vy: Math.sin(a) * 96, r: 3, dmg: def.damage * 0.55, life: 4, color: col, kind: 'orb' });
        }
        e.atk = 0.2; e.dx++; e.fuse = 0.5; sfx.play('shot_burst');
        eng.spark(e.x, e.y, '#2ff0c0', 8, 90, 0.3, 1, true);
      }
      if (e.dx >= (p2 ? 5 : 3)) { e.state = 'rest'; e.t = 0.8; }
      break;
    }
    case 'charge':
      e.t -= dt; mv.x = 0; mv.y = 0;
      if (e.t > 0.18) { e.dx = ux; e.dy = uy; }
      if (e.t <= 0) { e.state = 'dash'; e.t = 0.55; sfx.play('dash'); }
      break;
    case 'dash':
      e.t -= dt; mv.x = e.dx * spd * 7.2; mv.y = e.dy * spd * 7.2;
      if (Math.random() < 0.6) eng.smoke(e.x, e.y + e.r, '#8a9aa6', 4);
      if (e.t <= 0) { e.state = 'rest'; e.t = 0.9; eng.shake(3); }
      break;
    default: // rest
      e.t -= dt; mv.x = 0; mv.y = 0;
      if (e.t <= 0) { e.state = 'move'; e.cd = p2 ? 0.9 : 1.7; }
  }
}

function ai(eng: Engine, e: Enemy, dt: number, sm: number) {
  const tgt = eng.target(), def = e.def;
  const dx = tgt.x - e.x, dy = tgt.y - e.y, dist = Math.hypot(dx, dy) || 1, ux = dx / dist, uy = dy / dist;
  const spd = def.speed * sm * (e.phase2 ? 1.3 : 1);
  mv.x = 0; mv.y = 0;
  switch (def.behavior) {
    case 'chaser': case 'splitter': case 'tank': {
      const w = Math.sin(e.wob + eng.anim * 2.2) * 0.18;
      mv.x = (ux - uy * w) * spd; mv.y = (uy + ux * w) * spd;
      break;
    }
    case 'sprinter': {
      const z = Math.sin(e.wob + eng.anim * 7) * 0.6;
      mv.x = (ux - uy * z) * spd; mv.y = (uy + ux * z) * spd;
      break;
    }
    case 'ranged_spitter': {
      const want = def.range ?? 120;
      const k = dist > want * 1.1 ? 1 : dist < want * 0.65 ? -0.9 : 0, st = Math.sin(e.wob + eng.anim * 0.8) > 0 ? 0.5 : -0.5;
      mv.x = (ux * k - uy * st) * spd; mv.y = (uy * k + ux * st) * spd;
      e.cd -= dt;
      if (e.state === 'move' && e.cd <= 0 && dist < want * 1.7) { e.state = 'wind'; e.t = 0.4; }
      if (e.state === 'wind') {
        e.t -= dt; mv.x *= 0.15; mv.y *= 0.15;
        if (e.t <= 0) {
          const ps = def.projSpeed ?? 120;
          eng.ebullets.push({ x: e.x, y: e.y - 2, vx: ux * ps, vy: uy * ps, r: 3, dmg: def.damage, life: 3.5, color: px(def.sprite.accent), kind: 'spit' });
          e.state = 'move'; e.cd = def.fireRate ?? 2.2; e.atk = 0.25;
          eng.spark(e.x + ux * 8, e.y + uy * 8, '#a6ff3a', 3, 40, 0.2, 1, true);
        }
      }
      break;
    }
    case 'charger': {
      if (e.state === 'move') {
        mv.x = ux * spd * 0.7; mv.y = uy * spd * 0.7;
        e.cd -= dt;
        if (e.cd <= 0 && dist < 200 && dist > 50) { e.state = 'wind'; e.t = 0.6; e.dx = ux; e.dy = uy; sfx.play('telegraph'); }
      } else if (e.state === 'wind') {
        e.t -= dt;
        if (e.t > 0.2) { e.dx = ux; e.dy = uy; }
        if (e.t <= 0) { e.state = 'dash'; e.t = 0.6; }
      } else if (e.state === 'dash') {
        e.t -= dt; mv.x = e.dx * def.speed * 4.8 * (sm > 0 ? 1 : 0); mv.y = e.dy * def.speed * 4.8 * (sm > 0 ? 1 : 0);
        if (Math.random() < 0.5) eng.smoke(e.x, e.y + e.r, '#8a7a6a', 3);
        if (e.t <= 0 || eng.hitsObstacle(e.x + e.dx * 10, e.y + e.dy * 10, e.r * 0.6)) { e.state = 'rest'; e.t = 0.9; }
      } else {
        e.t -= dt;
        if (e.t <= 0) { e.state = 'move'; e.cd = 1.6 + Math.random(); }
      }
      break;
    }
    case 'bomber': {
      if (e.state === 'move') {
        mv.x = ux * spd; mv.y = uy * spd;
        if (dist < 36) { e.state = 'fuse'; e.t = def.fuse ?? 0.8; sfx.play('telegraph'); }
      } else {
        e.t -= dt; mv.x = ux * spd * 0.2; mv.y = uy * spd * 0.2;
        if (e.t <= 0) killEnemy(eng, e);
      }
      break;
    }
    case 'boss': bossAI(eng, e, dt, ux, uy, spd); break;
  }
  if (e.state !== 'rest' && e.state !== 'dash' && Math.abs(ux) > 0.15) e.face = ux > 0 ? 1 : -1;
}

const STATUS_KEYS = ['burn', 'freeze', 'slow', 'poison', 'stun', 'bleed', 'armor_break'] as const;

export function updateEnemies(eng: Engine, edt: number, dt: number) {
  const p = eng.p;
  for (const e of eng.enemies) {
    if (e.dead) continue;
    e.flash = Math.max(0, e.flash - dt); e.squash = Math.max(0, e.squash - dt * 6);
    e.contactCD -= dt; e.orbitCD -= dt; e.atk = Math.max(0, e.atk - dt);
    if (e.spawnT > 0) { e.spawnT -= edt; continue; }
    for (const k of STATUS_KEYS) if (e.st[k] > 0) e.st[k] = Math.max(0, e.st[k] - edt);
    e.dotT += dt;
    if (e.dotT >= 0.5) {
      e.dotT -= 0.5;
      if (e.st.burn > 0) damageEnemy(eng, e, e.dotPow.burn * 0.5, { dot: true, color: '#ff9a3a' });
      if (!e.dead && e.st.poison > 0) damageEnemy(eng, e, e.dotPow.poison * 0.5, { dot: true, color: '#7aff5a' });
      if (!e.dead && e.st.bleed > 0) damageEnemy(eng, e, e.dotPow.bleed * 0.5, { dot: true, color: '#ff4a5a' });
      if (e.dead) continue;
    }
    if (e.st.burn > 0 && Math.random() < 0.25) eng.spark(e.x + (Math.random() - 0.5) * e.r, e.y - e.r * 0.5, '#ff9a3a', 1, 20, 0.35, 1, true);
    if (e.st.freeze > 0 && Math.random() < 0.15) eng.spark(e.x + (Math.random() - 0.5) * e.r, e.y, '#bfefff', 1, 20, 0.3, 1, true);
    const frozen = e.st.freeze > 0 || e.st.stun > 0;
    const sm = frozen ? 0 : e.st.slow > 0 ? e.slowMul : 1;
    ai(eng, e, edt, sm);
    const moving = Math.abs(mv.x) + Math.abs(mv.y) > 4;
    if (moving) e.anim += edt * (3 + Math.hypot(mv.x, mv.y) / 14);
    const k = Math.exp(-7 * edt);
    e.x += (mv.x + e.vx) * edt; e.y += (mv.y + e.vy) * edt;
    e.vx *= k; e.vy *= k;
    if (e.sp.float === 0) eng.pushOut(e, e.r * 0.8);
    // separation
    if (e.def.behavior !== 'boss') {
      for (const o of eng.queryEnemies(e.x, e.y, 1)) {
        if (o === e) continue;
        const ox = e.x - o.x, oy = e.y - o.y, d = Math.hypot(ox, oy) || 0.01, min = (e.r + o.r) * 0.92;
        if (d < min) { const push = ((min - d) / d) * (o.def.behavior === 'boss' ? 0.9 : 0.5); e.x += ox * push; e.y += oy * push; }
      }
    }
    // keep a ring around the hero instead of stacking on top of them
    if (e.state !== 'dash') {
      const pdx = e.x - p.x, pdy = e.y - p.y, pd = Math.hypot(pdx, pdy) || 0.01, pmin = (e.r + p.r) * 0.74;
      if (pd < pmin) { const k = ((pmin - pd) / pd) * 0.6; e.x += pdx * k; e.y += pdy * k; }
    }
    e.x = Math.max(8, Math.min(eng.size - 8, e.x)); e.y = Math.max(8, Math.min(eng.size - 8, e.y));
    // contact damage
    if (!frozen && e.def.behavior !== 'bomber' && e.contactCD <= 0) {
      const rr = e.r + p.r - 2, dx = p.x - e.x, dy = p.y - e.y;
      if (dx * dx + dy * dy < rr * rr) {
        const mult = e.state === 'dash' ? 1.6 : 1;
        if (eng.hurtPlayer(e.def.damage * mult, e.x, e.y)) { e.contactCD = 0.7; e.atk = 0.2; e.vx -= dx * 0.8; e.vy -= dy * 0.8; }
      }
    }
    // recycle far-away stragglers
    if (e.def.behavior !== 'boss' && Math.hypot(e.x - p.x, e.y - p.y) > 640) {
      const pos = squadSpot(eng, Math.random() * Math.PI * 2, 0, 12);
      e.x = pos.x; e.y = pos.y; e.spawnT = 0.3;
    }
  }
}
