// ─────────────────────────────────────────────────────────────────────────────
// Enemy spawning + progressive wave unlocking (e4_ tiers every 2 waves) +
// the 8 AI archetypes (chaser, sprinter, tank, ranged_spitter, charger,
// splitter, bomber, boss). Pure data-driven via EnemyDef.
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef } from '../types';
import { getEnemy, listEnemies } from '../data/autoLoader';
import { getSpriteSet } from '../pixel/composer';
import { px } from '../pixel/palette';
import { sfx } from '../audio/sfx';
import type { Engine } from './Engine';
import { LW, LH, newStatus, type Enemy } from './entities';
import { addZone, damageEnemy, killEnemy } from './combat';
import { nearestTarget } from './rival';

// ── Hardcore wave scaling + density ──────────────────────────────────────────
export const MAX_ENEMIES = 65;          // Wave 1 cap (scales up to MAX_ENEMIES_CAP)
export const MAX_ENEMIES_CAP = 110;
export const BASE_ENEMY_HP_MULT = 2.0;  // 2.0x base HP from Wave 1
export const BASE_ENEMY_DMG_MULT = 1.8; // 1.8x base damage from Wave 1
export const HP_GROWTH_PER_WAVE = 0.18; // +18% HP per wave
export const DMG_GROWTH_PER_WAVE = 0.10; // +10% damage per wave
export const DMG_MULT_CAP = 4.2;        // total damage multiplier cap
export const SPD_GROWTH_PER_WAVE = 0.03; // +3% speed per wave
export const SPD_MULT_CAP = 1.5;        // speed capped at 1.5x
export const CYCLE_HP_STEP = 0.5;       // extra +50% HP per 5-wave cycle
export const CYCLE_BOSS_HP_STEP = 0.65; // extra boss tier per cycle
export const CYCLE_DMG_STEP = 0.18;     // extra +18% damage per cycle
export const CYCLE_SPD_STEP = 0.06;     // extra +6% speed per cycle
export const EBULLET_CAP = 120;         // hard cap on enemy projectiles
const SPAWN_INTERVAL_MULT = 0.95;
const BURST_MULT = 1.05;
const MAX_BURST = 8;                    // Wave 1 max burst (rises every 2 waves)
const MAX_BURST_CAP = 14;
const MIN_INTERVAL = 0.75;              // lowest spawn-interval floor at high waves
const XP_GROWTH_PER_WAVE = 0.06;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface WaveEnemyMults { hp: number; dmg: number; spd: number }

/** Enemy multipliers for a 1-based global wave number (per-wave + per-cycle). */
export function waveEnemyMults(wave: number): WaveEnemyMults {
  const w = Math.max(1, wave);
  const cyc = Math.floor((w - 1) / 5);
  return {
    hp: BASE_ENEMY_HP_MULT * (1 + HP_GROWTH_PER_WAVE * (w - 1)) * (1 + CYCLE_HP_STEP * cyc),
    dmg: Math.min(
      DMG_MULT_CAP,
      BASE_ENEMY_DMG_MULT * (1 + DMG_GROWTH_PER_WAVE * (w - 1)) * (1 + CYCLE_DMG_STEP * cyc),
    ),
    spd: Math.min(SPD_MULT_CAP, (1 + SPD_GROWTH_PER_WAVE * (w - 1)) * (1 + CYCLE_SPD_STEP * cyc)),
  };
}

export function scaleEnemyDefForWave(def: EnemyDef, wave: number): EnemyDef {
  const m = waveEnemyMults(wave), w = Math.max(1, wave);
  return {
    ...def,
    hp: Math.max(1, Math.round(def.hp * m.hp)),
    damage: Math.max(1, Math.round(def.damage * m.dmg)),
    speed: Math.max(1, Math.round(def.speed * m.spd)),
    xp: Math.max(1, Math.round(def.xp * (1 + XP_GROWTH_PER_WAVE * (w - 1)))),
  };
}

export function maxEnemiesForWave(wave: number): number {
  const w = Math.max(1, wave);
  return Math.min(MAX_ENEMIES_CAP, MAX_ENEMIES + Math.round((w - 1) * 2.5));
}

/** Contact-damage cooldown tightens as waves climb (0.55s → 0.30s). */
export function contactCooldownForWave(wave: number): number {
  return Math.max(0.3, 0.55 - (Math.max(1, wave) - 1) * 0.012);
}

/** Ranged-enemy fire-rate multiplier tightens as waves climb (1.0x → 0.68x delay). */
export function rangedFireDelayScale(wave: number): number {
  return Math.max(0.68, 1 - (Math.max(1, wave) - 1) * 0.03);
}

// دفعات الوحوش الجديدة — كل ويفين تنفتح دفعة جديدة تلقائياً
const E4_TIERS: string[][] = [
  ['e4_forest_wolf', 'e4_desert_cobra', 'e4_armor_beetle', 'e4_stone_turtle', 'e4_blood_bat'],           // ويف 1–2
  ['e4_swamp_croc', 'e4_savanna_lion', 'e4_venom_scorpion', 'e4_shadow_spider', 'e4_toxic_frog'],         // ويف 3–4
  ['e4_bone_warrior', 'e4_skull_archer', 'e4_frost_croc', 'e4_thunder_scorpion', 'e4_night_panther'],     // ويف 5–6
  ['e4_mimic_chest', 'e4_magma_turtle', 'e4_shadow_viper', 'e4_storm_eagle', 'e4_widow_spider'],          // ويف 7–8
  ['e4_fire_drake', 'e4_ice_drake', 'e4_phoenix', 'e4_royal_lion', 'e4_death_knight'],                    // ويف 9–10
  ['e4_black_dragon', 'e4_doom_croc', 'e4_hell_lion'],                                                    // ويف 11+
];

const EDGE_ANGLES = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
let lastSpawnAngle = 0;
let edgeTurn = 0;
const announcedTier = new WeakMap<Engine, number>();

function nextSquadEdge(): number {
  edgeTurn++;
  // Alternate cardinal screen edges every squad, with a gentle random jitter
  lastSpawnAngle = EDGE_ANGLES[edgeTurn % EDGE_ANGLES.length] + (Math.random() - 0.5) * 0.5;
  return lastSpawnAngle;
}

function pickInvaders(eng: Engine): string[] {
  const worldIds = new Set<string>();
  for (const wv of eng.world.waves) for (const m of wv.mix) worldIds.add(m.id);
  const allRegular = listEnemies().filter((d) => d.behavior !== 'boss');
  const outside = allRegular.filter((d) => !worldIds.has(d.id));
  const pool = outside.length > 0 ? outside : allRegular;
  if (pool.length === 0) return [];
  const want = Math.min(pool.length, Math.min(6, 1 + eng.cycle + Math.floor((Math.max(1, eng.wave) - 1) / 5)));
  const picked: string[] = [];
  const copy = pool.slice();
  for (let i = 0; i < want && copy.length > 0; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    picked.push(copy.splice(idx, 1)[0].id);
  }
  return picked;
}

function pickNextBoss(eng: Engine): EnemyDef | undefined {
  if (eng.cycle === 0) {
    return getEnemy(eng.world.boss.enemy) ?? listEnemies().find((d) => d.behavior === 'boss');
  }
  const bosses = listEnemies().filter((d) => d.behavior === 'boss');
  if (bosses.length === 0) return getEnemy(eng.world.boss.enemy);
  if (bosses.length === 1) return bosses[0];
  const others = bosses.filter((b) => b.id !== eng.lastBossId);
  const pool = others.length > 0 ? others : bosses;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function spawnEnemyAt(eng: Engine, rawDef: EnemyDef, x: number, y: number, hpMult: number): Enemy {
  const def = scaleEnemyDefForWave(rawDef, eng.wave);
  const hp = Math.max(1, def.hp * hpMult);
  const sp = getSpriteSet(def.sprite);
  const e: Enemy = {
    id: eng.nextId++, def, sp, x, y, vx: 0, vy: 0, r: sp.r, hp, maxHp: hp, dead: false,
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
  const pad = 44 + extra; // always outside the camera view
  const halfW = LW / 2 + pad;
  const halfH = LH / 2 + pad;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const tx = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
  const d = Math.min(tx, ty);
  return { x: cx + dx * d, y: cy + dy * d };
}

function squadSpot(eng: Engine, baseAngle: number, offsetAng = 0, extra = 0) {
  const offsets = [
    0, 0.25, -0.25, Math.PI / 2, -Math.PI / 2, Math.PI,
    1.1, -1.1, 2.0, -2.0, Math.PI + 0.4, Math.PI - 0.4,
  ];
  const p = eng.p;
  for (let i = 0; i < offsets.length; i++) {
    const a = baseAngle + offsetAng + offsets[i];
    const pos = pickEdgePos(eng, a, extra + (i >= 3 ? 14 : 0));
    if (
      pos.x <= 24 || pos.y <= 24 ||
      pos.x >= eng.size - 24 || pos.y >= eng.size - 24 ||
      eng.hitsObstacle(pos.x, pos.y, 12)
    ) continue;
    // never drop a squad on top of the player or any living rival
    if (Math.hypot(pos.x - p.x, pos.y - p.y) < 132) continue;
    let nearRival = false;
    for (const rv of eng.rivals) {
      if (rv && rv.hasSpawned && !rv.dead && Math.hypot(pos.x - rv.x, pos.y - rv.y) < 118) { nearRival = true; break; }
    }
    if (nearRival) continue;
    return pos;
  }
  const fb = pickEdgePos(eng, baseAngle + offsetAng + Math.PI, extra + 24);
  let x = clamp(fb.x, 24, eng.size - 24), y = clamp(fb.y, 24, eng.size - 24);
  if (Math.hypot(x - p.x, y - p.y) < 132) {
    const dx = x - p.x || 1, dy = y - p.y || 0, d = Math.hypot(dx, dy) || 1;
    x = clamp(p.x + (dx / d) * 150, 24, eng.size - 24);
    y = clamp(p.y + (dy / d) * 150, 24, eng.size - 24);
  }
  return { x, y };
}

function pickWildId(tier: number): string | null {
  const newest = E4_TIERS[tier].filter((id) => !!getEnemy(id));
  const earlier: string[] = [];
  for (let i = 0; i < tier; i++) {
    for (const id of E4_TIERS[i]) if (getEnemy(id)) earlier.push(id);
  }
  if (newest.length === 0 && earlier.length === 0) return null;
  if (newest.length > 0 && (earlier.length === 0 || Math.random() < 0.58)) {
    return newest[Math.floor(Math.random() * newest.length)];
  }
  return earlier[Math.floor(Math.random() * earlier.length)];
}

export function spawnWaves(eng: Engine, dt: number) {
  // Regular spawning runs ONLY while the wave is live (paused during countdown & weapon break).
  if (eng.waveState !== 'active') return;
  const w = eng.world, t = eng.cycleTime;
  const wave = Math.max(1, eng.wave);
  const maxEnemiesNow = maxEnemiesForWave(wave);
  const tier = Math.min(E4_TIERS.length - 1, Math.floor((wave - 1) / 2));
  const idx = Math.max(0, Math.min(w.waves.length - 1, eng.waveLocalIdx));
  const wv = w.waves[idx];

  if (wv) {
    // New E4 enemy batch every 2 waves: quick notice + immediate drop from the current edge
    const prevTier = announcedTier.get(eng);
    if (prevTier === undefined) {
      announcedTier.set(eng, tier);
    } else if (tier > prevTier) {
      announcedTier.set(eng, tier);
      const fresh = E4_TIERS[tier].filter((id) => !!getEnemy(id));
      if (fresh.length > 0) {
        eng.toast('NEW ENEMIES!', 'ظهرت وحوش جديدة!', 'warn');
        const drop = 2 + Math.min(2, Math.floor((wave - 1) / 6));
        const edge = lastSpawnAngle || nextSquadEdge();
        for (let s = 0; s < drop && eng.enemies.length < maxEnemiesNow; s++) {
          const fid = fresh[s % fresh.length];
          const fdef = getEnemy(fid);
          if (!fdef) continue;
          const pos = squadSpot(eng, edge + s * 0.65, 0, 14);
          spawnEnemyAt(eng, fdef, pos.x, pos.y, 1);
        }
      }
    }

    if (eng.cycle > 0 && eng.invaderIds.length === 0) {
      eng.invaderIds = pickInvaders(eng);
    }

    if (eng.spawnTimers[idx] === undefined) eng.spawnTimers[idx] = idx === 0 ? 0.8 : 1.2;
    eng.spawnTimers[idx] -= dt;
    if (eng.spawnTimers[idx] <= 0 && (wv.mix.length > 0 || eng.invaderIds.length > 0)) {
      const bossActive = !!(eng.boss && !eng.boss.dead);
      const crowdSlow = eng.enemies.length >= Math.floor(maxEnemiesNow * 0.7) ? 1.25 : 1;
      const bossSlow = bossActive ? 1.7 : 1;
      // Every wave: bursts come faster, burst size grows, and the interval floor drops.
      const wavePace = Math.max(0.5, 1 - 0.035 * (wave - 1));
      const minInterval = Math.max(MIN_INTERVAL, 1.15 - 0.03 * (wave - 1));
      eng.spawnTimers[idx] = Math.max(
        minInterval,
        wv.interval * SPAWN_INTERVAL_MULT * wavePace * crowdSlow * bossSlow,
      );

      const baseCount = Math.max(1, Math.round(wv.count * BURST_MULT));
      const maxBurstNow = bossActive ? 4 : Math.min(MAX_BURST_CAP, MAX_BURST + Math.floor((wave - 1) / 2));
      const n = Math.min(maxBurstNow, baseCount + Math.floor((wave - 1) * 0.55));
      const total = wv.mix.reduce((a, m) => a + m.w, 0);
      const wildChance = Math.min(0.72, 0.45 + tier * 0.05 + Math.min(0.08, (wave - 1) * 0.005));
      const invaderChance = eng.cycle > 0 && eng.invaderIds.length > 0
        ? Math.min(0.45, 0.22 + (eng.cycle - 1) * 0.08)
        : 0;

      // Alternate cardinal edges so each squad enters as a readable pack
      const edge = nextSquadEdge();

      for (let k = 0; k < n && eng.enemies.length < maxEnemiesNow; k++) {
        let id = '';
        const roll = Math.random();
        if (roll < wildChance) {
          id = pickWildId(tier) ?? '';
        }
        if (!id && invaderChance > 0 && Math.random() < invaderChance) {
          id = eng.invaderIds[Math.floor(Math.random() * eng.invaderIds.length)];
        }
        if (!id && wv.mix.length > 0) {
          let r = Math.random() * total;
          id = wv.mix[0].id;
          for (const m of wv.mix) { r -= m.w; if (r <= 0) { id = m.id; break; } }
        }
        const def = id ? getEnemy(id) : undefined;
        if (!def) continue;
        const spread = (k - (n - 1) / 2) * 0.16;
        const pos = squadSpot(eng, edge, spread, (k % 2) * 18);
        spawnEnemyAt(eng, def, pos.x, pos.y, 1);
      }
    }
  } else if (eng.cycle > 0 && eng.invaderIds.length === 0) {
    eng.invaderIds = pickInvaders(eng);
  }

  if (!eng.bossSpawned && t >= w.boss.at) {
    const def = pickNextBoss(eng);
    eng.bossSpawned = true;
    if (def) {
      eng.lastBossId = def.id;
      const p = eng.p;
      // Boss arrives 210–250px away, avoiding obstacles and never on top of any rival
      let bx = clamp(p.x + 230, 60, eng.size - 60);
      let by = clamp(p.y + 200, 60, eng.size - 60);
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2, d = 210 + Math.random() * 40;
        const x = clamp(p.x + Math.cos(a) * d, 60, eng.size - 60);
        const y = clamp(p.y + Math.sin(a) * d, 60, eng.size - 60);
        if (eng.hitsObstacle(x, y, 20)) continue;
        let nearRival = false;
        for (const rv of eng.rivals) {
          if (rv && rv.hasSpawned && !rv.dead && Math.hypot(x - rv.x, y - rv.y) < 170) { nearRival = true; break; }
        }
        if (nearRival) continue;
        bx = x; by = y; break;
      }
      const bossHpMult = 1 + eng.cycle * CYCLE_BOSS_HP_STEP; // extra boss tier on top of wave scaling
      const b = spawnEnemyAt(eng, def, bx, by, bossHpMult);
      b.spawnT = 1.4; b.cd = 2.2; eng.boss = b;
      const tag = eng.cycle > 0 ? `WARNING! • LV.${eng.cycle + 1}` : 'WARNING!';
      eng.toast(tag, def.name + ' • ' + def.nameAr, 'boss');
      sfx.play('boss'); eng.shake(8); eng.buzz(200);
      eng.ring(bx, by, '#ff4a5a', 90, 0.8);
    } else {
      eng.advanceCycle();
    }
  }
}

const mv = { x: 0, y: 0 };

function bossAI(eng: Engine, e: Enemy, dt: number, ux: number, uy: number, spd: number) {
  const def = e.def, tgt = nearestTarget(eng, e.x, e.y, e);
  const p2 = e.hp < e.maxHp * 0.5;
  if (p2 && !e.phase2) {
    e.phase2 = true; e.state = 'rest'; e.t = 1.3; e.cd = 1;
    eng.toast('ENRAGED!', def.nameAr + ' غاضب', 'boss');
    sfx.play('boss'); eng.shake(10); eng.buzz(150);
    eng.ring(e.x, e.y, '#ff4a5a', 110, 0.6);
    eng.spark(e.x, e.y, '#ff4a5a', 24, 200, 0.7, 2, true);
    const maxEnemiesNow = maxEnemiesForWave(eng.wave);
    const mix = eng.world.waves[eng.world.waves.length - 1]?.mix ?? [];
    const summons = 4 + Math.min(4, Math.floor((eng.wave - 1) / 4));
    for (let i = 0; i < summons && mix.length && eng.enemies.length < maxEnemiesNow + 4; i++) {
      const a = (i / summons) * 6.283 + 0.5;
      const summonId = eng.cycle > 0 && eng.invaderIds.length > 0 && i % 2 === 1
        ? eng.invaderIds[Math.floor(Math.random() * eng.invaderIds.length)]
        : mix[Math.floor(Math.random() * mix.length)].id;
      eng.spawnEnemy(summonId, e.x + Math.cos(a) * 50, e.y + Math.sin(a) * 50, Math.max(1, e.hpMult));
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
        for (let i = 0; i < n && eng.ebullets.length < EBULLET_CAP; i++) {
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
  const tgt = nearestTarget(eng, e.x, e.y), def = e.def;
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
      if (e.state === 'move' && e.cd <= 0 && dist < want * 1.7) { e.state = 'wind'; e.t = 0.34; }
      if (e.state === 'wind') {
        e.t -= dt; mv.x *= 0.15; mv.y *= 0.15;
        if (e.t <= 0) {
          const ps = def.projSpeed ?? 120;
          if (eng.ebullets.length < EBULLET_CAP) {
            eng.ebullets.push({ x: e.x, y: e.y - 2, vx: ux * ps, vy: uy * ps, r: 3, dmg: def.damage, life: 3.5, color: px(def.sprite.accent), kind: 'spit' });
          }
          e.state = 'move'; e.cd = (def.fireRate ?? 2.2) * rangedFireDelayScale(eng.wave); e.atk = 0.25;
          eng.spark(e.x + ux * 8, e.y + uy * 8, '#a6ff3a', 3, 40, 0.2, 1, true);
        }
      }
      break;
    }
    case 'charger': {
      if (e.state === 'move') {
        mv.x = ux * spd * 0.7; mv.y = uy * spd * 0.7;
        e.cd -= dt;
        if (e.cd <= 0 && dist < 200 && dist > 50) { e.state = 'wind'; e.t = 0.52; e.dx = ux; e.dy = uy; sfx.play('telegraph'); }
      } else if (e.state === 'wind') {
        e.t -= dt;
        if (e.t > 0.18) { e.dx = ux; e.dy = uy; }
        if (e.t <= 0) { e.state = 'dash'; e.t = 0.6; }
      } else if (e.state === 'dash') {
        e.t -= dt; mv.x = e.dx * def.speed * 4.8 * (sm > 0 ? 1 : 0); mv.y = e.dy * def.speed * 4.8 * (sm > 0 ? 1 : 0);
        if (Math.random() < 0.5) eng.smoke(e.x, e.y + e.r, '#8a7a6a', 3);
        if (e.t <= 0 || eng.hitsObstacle(e.x + e.dx * 10, e.y + e.dy * 10, e.r * 0.6)) { e.state = 'rest'; e.t = 0.72; }
      } else {
        e.t -= dt;
        if (e.t <= 0) { e.state = 'move'; e.cd = 1.4 + Math.random() * 0.8; }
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
      if (pd < pmin) { const k2 = ((pmin - pd) / pd) * 0.6; e.x += pdx * k2; e.y += pdy * k2; }
      // and around every living Shinobi Rival
      for (const rv of eng.rivals) {
        if (!rv || !rv.hasSpawned || rv.dead) continue;
        const rdx = e.x - rv.x, rdy = e.y - rv.y, rd = Math.hypot(rdx, rdy) || 0.01, rmin = (e.r + rv.r) * 0.78;
        if (rd < rmin) {
          const k3 = ((rmin - rd) / rd) * (e.def.behavior === 'boss' ? 0.25 : 0.55);
          e.x += rdx * k3; e.y += rdy * k3;
        }
      }
    }
    e.x = Math.max(8, Math.min(eng.size - 8, e.x)); e.y = Math.max(8, Math.min(eng.size - 8, e.y));
    // contact damage vs player
    if (!frozen && e.def.behavior !== 'bomber' && e.contactCD <= 0) {
      const rr = e.r + p.r - 2, dx = p.x - e.x, dy = p.y - e.y;
      if (dx * dx + dy * dy < rr * rr) {
        const mult = e.state === 'dash' ? 1.6 : 1;
        if (eng.hurtPlayer(e.def.damage * mult, e.x, e.y)) { e.contactCD = contactCooldownForWave(eng.wave); e.atk = 0.2; e.vx -= dx * 0.8; e.vy -= dy * 0.8; }
      }
    }
    // contact damage vs every living Shinobi Rival (shared enemy cooldown)
    if (!frozen && e.def.behavior !== 'bomber' && e.contactCD <= 0) {
      for (const rv of eng.rivals) {
        if (!rv || !rv.hasSpawned || rv.dead) continue;
        const rr = e.r + rv.r - 2, dx = rv.x - e.x, dy = rv.y - e.y;
        if (dx * dx + dy * dy < rr * rr) {
          const mult = e.state === 'dash' ? 1.6 : 1;
          if (eng.hitRivalByEnemy(e.def.damage * mult, e.x, e.y, e, rv)) {
            e.contactCD = contactCooldownForWave(eng.wave); e.atk = 0.2; e.vx -= dx * 0.8; e.vy -= dy * 0.8;
            break;
          }
        }
        if (e.contactCD > 0) break;
      }
    }
    // recycle far-away stragglers (only when far from the player AND every rival)
    if (e.def.behavior !== 'boss' && Math.hypot(e.x - p.x, e.y - p.y) > 640) {
      let nearAny = false;
      for (const rv of eng.rivals) {
        if (rv && rv.hasSpawned && !rv.dead && Math.hypot(e.x - rv.x, e.y - rv.y) <= 640) { nearAny = true; break; }
      }
      if (!nearAny) {
        const pos = squadSpot(eng, Math.random() * Math.PI * 2, 0, 12);
        e.x = pos.x; e.y = pos.y; e.spawnT = 0.3;
      }
    }
  }
}
