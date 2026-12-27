// ─────────────────────────────────────────────────────────────────────────────
// XY War: Pixel — core engine. Owns all runtime state; helper modules
// (weaponLogic / enemies / combat / abilities) operate on this class.
// ─────────────────────────────────────────────────────────────────────────────
import type { AbilityDef, HeroDef, Mods, WorldDef } from '../types';
import { defaultHero, defaultWorld, getEnemy, getHero, getWeapon, getWorld, starterWeapon } from '../data/autoLoader';
import { getPropSprite, getSpriteSet, hashStr, mulberry32, type SpriteSet } from '../pixel/composer';
import { css } from '../pixel/palette';
import { sfx } from '../audio/sfx';
import type { MetaKey } from '../save';
import {
  LW, LH,
  type Beam, type Bullet, type Crate, type Decoy, type Drone, type EBullet, type Enemy, type Floater, type Gem,
  type Ghost, type HudSnapshot, type LevelCard, type Mine, type Obstacle, type Particle, type Pickup, type Player,
  type PropInst, type RunResult, type Slash, type Turret, type WStats, type WeaponState, type Zone,
} from './entities';
import {
  computeStats, buildCards, buildArmoryCards, makeWeapon, updateWeapon, updateWeaponSystems, applyCard, muzzlePos, setWeapon,
  emptyOverclock, OVERCLOCK_UNLOCK_WAVE, type OverclockState,
} from './weaponLogic';
import { spawnWaves, updateEnemies, spawnEnemyAt } from './enemies';
import { updateBullets, updateEBullets, updateZones, updatePickups, damageCrates, killEnemy } from './combat';
import { useAbility, dashStrike } from './abilities';
import { initWeather, updateWeather, type WeatherP } from './weather';
import { renderFrame } from './renderer';
import { updateRival, damageRivalByPlayer, damageRivalFromEnemy, noteEnemyHit as rivalNoteEnemyHit, type Rival } from './rival';

export interface InputState {
  moveX: number; moveY: number;
  aimActive: boolean; aimAngle: number; aimMag: number;
  mouseActive: boolean; mouseX: number; mouseY: number; mouseDown: boolean;
  abilityPressed: boolean; dashPressed: boolean;
}
export interface EngineOptions { heroId: string; worldId: string; meta: Record<MetaKey, number>; autoFire: boolean; vibration: boolean }
export interface EngineEvents { onLevelUp?: (cards: LevelCard[], level: number) => void; onEnd?: (r: RunResult) => void; onWin?: () => void }
export type Phase = 'playing' | 'paused' | 'levelup' | 'dying' | 'won' | 'ended';
export type WaveState = 'countdown' | 'active' | 'weapon_break';
export interface ArmoryCrate { x: number; y: number; r: number; born: number }

const EG = 48; // enemy grid cell
const OG = 128; // obstacle grid cell
const DASH_SPEED = 400, DASH_TIME = 0.17;
export const WAVE_COUNTDOWN = 5;
export const WEAPON_BREAK_TIME = 10;
export const FIGHT_BANNER_TIME = 1.1;
export const OVERCLOCK_BANNER_TIME = 3.6;
export const xpNeed = (lv: number) => Math.round(6 + lv * 4.5 + lv * lv * 0.55);

export class Engine {
  ctx: CanvasRenderingContext2D;
  hero: HeroDef; world: WorldDef; heroSp: SpriteSet;
  events: EngineEvents = {};
  settings: { autoFire: boolean; vibration: boolean };
  input: InputState = {
    moveX: 0, moveY: 0, aimActive: false, aimAngle: 0, aimMag: 0,
    mouseActive: false, mouseX: 0, mouseY: 0, mouseDown: false, abilityPressed: false, dashPressed: false,
  };

  size: number; cam = { x: 0, y: 0 }; camV = { x: 0, y: 0 };
  shakeAmt = 0; time = 0; anim = 0; phase: Phase = 'playing'; hitstop = 0; deathT = 0; edt = 0;
  p: Player; weapon: WeaponState; ws: WStats;
  mods: Required<Mods>; speedBase: number; magnetR: number;
  buff = { rage: 0, slow: 0, shield: 0, magnet: 0 };

  enemies: Enemy[] = []; bullets: Bullet[] = []; ebullets: EBullet[] = []; gems: Gem[] = []; pickups: Pickup[] = [];
  crates: Crate[] = []; particles: Particle[] = []; floaters: Floater[] = []; zones: Zone[] = [];
  mines: Mine[] = []; drones: Drone[] = []; turrets: Turret[] = []; decoy: Decoy | null = null;
  beams: Beam[] = []; slashes: Slash[] = []; ghosts: Ghost[] = [];
  props: PropInst[] = []; obstacles: Obstacle[] = []; obsGrid = new Map<number, Obstacle[]>(); obsN: number;
  weather: WeatherP[] = [];

  kills = 0; runCoins = 0; level = 1; xp = 0; xpToNext = xpNeed(1); pendingLevels = 0;
  boss: Enemy | null = null; bossSpawned = false; bossDefeated = false;
  cycle = 0; cycleTime = 0; bossKills = 0; lastBossId = ''; invaderIds: string[] = [];
  // ── wave flow: countdown → active → (every 2nd wave) weapon_break → countdown ──
  waveState: WaveState = 'countdown';
  wave = 1; waveLocalIdx = 0;
  waveCountdown = WAVE_COUNTDOWN; countdownLastTick = WAVE_COUNTDOWN + 1;
  weaponBreakT = 0;
  fightT = 0;
  armoryCrate: ArmoryCrate | null = null; armoryOpen = false;
  overclock: OverclockState = emptyOverclock();
  overclockUnlockT = 0;
  // ── Round 2: Shinobi Rival ────────────────────────────────────────────────
  rival: Rival | null = null; rivalKills = 0; rivalRespawns = 0; rivalSpawnT = 3.5; lastRivalHeroId = '';
  cards: LevelCard[] = [];
  aimCur = 0; aimMag = 0; aimDist = 120; aimShow = 0; firing = false;
  orbitT = 0; orbitAng = 0; orbitR = 14;
  spawnTimers: number[] = [];
  nextId = 1; toastObj: { id: number; text: string; sub: string; kind: string; t: number } | null = null; toastId = 0;
  private egHead: Int32Array; private egNext: Int32Array; private egN: number;
  private running = false; private raf = 0; private last = 0;
  rnd = mulberry32((Date.now() & 0xffff) + 7);

  constructor(public canvas: HTMLCanvasElement, opts: EngineOptions) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    ctx.imageSmoothingEnabled = false;
    this.settings = { autoFire: opts.autoFire, vibration: opts.vibration };
    this.hero = getHero(opts.heroId) ?? defaultHero();
    this.world = getWorld(opts.worldId) ?? defaultWorld();
    this.heroSp = getSpriteSet(this.hero.sprite);
    this.size = this.world.size ?? 2400;
    this.egN = Math.ceil(this.size / EG) + 1;
    this.egHead = new Int32Array(this.egN * this.egN).fill(-1);
    this.egNext = new Int32Array(1024);
    this.obsN = Math.ceil(this.size / OG) + 1;

    // aggregate modifiers (hero passive + meta upgrades)
    const m = this.hero.passive.mods;
    const g = (k: keyof Mods) => m[k] ?? 0;
    this.mods = {
      dmg: g('dmg') + 0.08 * opts.meta.dmg, rate: g('rate'), crit: g('crit'),
      speed: g('speed') + 0.04 * opts.meta.speed, hp: g('hp') + 0.1 * opts.meta.hp,
      magnet: g('magnet') + 0.15 * opts.meta.magnet, xp: g('xp'), coin: g('coin'), regen: g('regen'),
      abilityCd: g('abilityCd'), dashCd: g('dashCd'), armor: g('armor'),
    };
    const hp = Math.round((this.hero.stats?.hp ?? 100) * (1 + this.mods.hp));
    this.speedBase = (this.hero.stats?.speed ?? 100) * (1 + this.mods.speed);
    this.magnetR = (this.hero.stats?.magnet ?? 46) * (1 + this.mods.magnet);
    const c = this.size / 2;
    this.p = {
      x: c, y: c, vx: 0, vy: 0, r: this.heroSp.r, hp, maxHp: hp, shield: 0, maxShield: 50, face: 1, anim: 0, inv: 0, flash: 0,
      dashT: 0, dashCD: 0, dashDx: 1, dashDy: 0, dashDmg: 0, dashHit: [], abilityCD: 4, abilityMax: this.hero.ability.cooldown,
      squash: 0, moving: false,
    };
    const startDef = (this.hero.startWeapon ? getWeapon(this.hero.startWeapon) : undefined) ?? starterWeapon();
    this.weapon = makeWeapon(startDef, 1);
    this.ws = computeStats(startDef, this.weapon.upg, { dmg: 1, rate: 1, crit: 0 });
    this.refreshStats();
    this.weapon.ammo = this.ws.mag;
    this.cam.x = c - LW / 2; this.cam.y = c - LH / 2;
    this.buildWorld();
    this.weather = initWeather(this.world.weather, this.world.weatherDensity ?? 0.7);
    this.rivalSpawnT = 3.5 + Math.random() * 1.2;
    this.toast(this.hero.name.toUpperCase(), this.world.name, 'info');
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────
  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.0005, (now - this.last) / 1000));
      this.last = now;
      this.update(dt);
      this.render();
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }
  setPaused(p: boolean) {
    if (p && this.phase === 'playing') this.phase = 'paused';
    else if (!p && this.phase === 'paused') this.phase = 'playing';
  }
  advanceCycle() {
    const completed = this.wave;
    this.cycle++;
    this.cycleTime = 0;
    this.bossSpawned = false;
    this.spawnTimers = [];
    this.invaderIds = [];
    this.waveLocalIdx = 0;
    this.wave = completed + 1;
    this.armoryCrate = null;
    this.armoryOpen = false;
    this.fightT = 0;
    if (completed % 2 === 0) this.startWeaponBreak(this.wave);
    else this.startCountdown(this.wave);
  }

  // ── wave flow ──────────────────────────────────────────────────────────────
  private startCountdown(nextWave: number) {
    this.waveState = 'countdown';
    this.wave = nextWave;
    this.waveCountdown = WAVE_COUNTDOWN;
    this.countdownLastTick = WAVE_COUNTDOWN + 1;
    this.weaponBreakT = 0;
    this.armoryCrate = null;
    this.armoryOpen = false;
    this.fightT = 0;
    if (nextWave >= OVERCLOCK_UNLOCK_WAVE && !this.overclock.unlocked) this.unlockOverclock();
  }

  private beginNextWave() {
    this.waveState = 'active';
    this.waveCountdown = 0;
    this.fightT = FIGHT_BANNER_TIME;
    this.p.inv = Math.max(this.p.inv, 0.7);
    sfx.play('swap');
    this.buzz(18);
    if (this.wave === 1) {
      this.ring(this.p.x, this.p.y, '#ffd24a', 52, 0.45);
      this.spark(this.p.x, this.p.y - 6, '#ffd24a', 14, 120, 0.5, 2, true);
    }
  }

  private unlockOverclock() {
    if (this.overclock.unlocked) return;
    this.overclock.unlocked = true;
    this.overclockUnlockT = OVERCLOCK_BANNER_TIME;
    const p = this.p;
    this.ring(p.x, p.y, '#ffd24a', 112, 0.9);
    this.ring(p.x, p.y, '#ff3b4a', 72, 0.65);
    this.ring(p.x, p.y, '#38f0ff', 44, 0.45);
    this.spark(p.x, p.y - 6, '#ffd24a', 32, 205, 0.85, 2, true);
    this.spark(p.x, p.y - 6, '#ff3b4a', 20, 160, 0.7, 2, true);
    this.shake(9); this.buzz(160);
    sfx.play('win'); sfx.play('levelup');
    this.toast('⚡ OVERCLOCK UNLOCKED!', 'تم فتح التطوير الجبار!', 'swap');
  }

  private completeWave() {
    const completed = this.wave;
    const nextWave = completed + 1;
    this.wave = nextWave;
    this.waveLocalIdx = Math.min(this.world.waves.length - 1, this.waveLocalIdx + 1);
    this.spawnTimers = [];
    if (completed % 2 === 0) this.startWeaponBreak(nextWave);
    else this.startCountdown(nextWave);
  }

  private startWeaponBreak(nextWave: number) {
    this.waveState = 'weapon_break';
    this.wave = nextWave;
    this.weaponBreakT = WEAPON_BREAK_TIME;
    this.armoryOpen = false;
    this.fightT = 0;
    this.spawnArmoryCrate();
    sfx.play('telegraph');
    sfx.play('swap');
  }

  private endWeaponBreak() {
    if (this.waveState !== 'weapon_break') return;
    this.armoryCrate = null;
    this.armoryOpen = false;
    this.startCountdown(this.wave);
  }

  private spawnArmoryCrate() {
    const p = this.p, S = this.size;
    let cx = p.x, cy = p.y;
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 62 + Math.random() * 48;
      const x = Math.max(42, Math.min(S - 42, p.x + Math.cos(a) * d));
      const y = Math.max(42, Math.min(S - 42, p.y + Math.sin(a) * d));
      if (!this.hitsObstacle(x, y, 16)) { cx = x; cy = y; break; }
    }
    this.armoryCrate = { x: cx, y: cy, r: 15, born: this.anim };
    this.ring(cx, cy, '#ffd24a', 48, 0.6);
    this.ring(cx, cy, '#38f0ff', 30, 0.45);
    this.spark(cx, cy, '#ffd24a', 18, 125, 0.6, 2, true);
    this.spark(cx, cy, '#38f0ff', 8, 95, 0.45, 1, true);
  }

  private openArmory() {
    if (this.armoryOpen || !this.armoryCrate) return;
    this.armoryOpen = true;
    this.cards = buildArmoryCards(this);
    this.phase = 'levelup';
    const c = this.armoryCrate;
    this.ring(c.x, c.y, '#ffd24a', 56, 0.5);
    this.ring(c.x, c.y, '#38f0ff', 38, 0.4);
    this.spark(c.x, c.y, '#ffd24a', 22, 145, 0.6, 2, true);
    this.armoryCrate = null;
    sfx.play('swap'); sfx.play('levelup');
    this.events.onLevelUp?.(this.cards, this.level);
  }

  private updateWaveFlow(dt: number) {
    if (this.waveState === 'countdown') {
      this.waveCountdown = Math.max(0, this.waveCountdown - dt);
      const sec = Math.ceil(this.waveCountdown);
      if (sec > 0 && sec !== this.countdownLastTick) {
        this.countdownLastTick = sec;
        sfx.play('ui', 0.8 + (WAVE_COUNTDOWN - sec) * 0.1);
      }
      if (this.waveCountdown <= 0) this.beginNextWave();
      return;
    }
    if (this.waveState === 'weapon_break') {
      const cr = this.armoryCrate;
      if (cr) {
        const dx = this.p.x - cr.x, dy = this.p.y - cr.y, rr = this.p.r + cr.r + 4;
        if (dx * dx + dy * dy <= rr * rr) { this.openArmory(); return; }
      }
      this.weaponBreakT = Math.max(0, this.weaponBreakT - dt);
      if (this.weaponBreakT <= 0) this.endWeaponBreak();
      return;
    }
    // active: wave ends when cycleTime reaches the next wave's `at` inside this cycle
    if (this.waveLocalIdx + 1 < this.world.waves.length) {
      const nextAt = this.world.waves[this.waveLocalIdx + 1].at;
      if (this.cycleTime >= nextAt) this.completeWave();
    }
  }
  continueRun() {
    if (this.phase === 'won') {
      this.phase = 'playing';
      this.healPlayer(this.p.maxHp * 0.25);
      this.p.inv = Math.max(this.p.inv, 1.2);
      this.advanceCycle();
    }
  }
  finish(victory: boolean) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    const secs = this.time;
    const bonus = Math.floor(this.kills / 8) + Math.floor(secs / 20) + (this.bossDefeated ? 60 : 0);
    this.events.onEnd?.({
      victory: victory || this.bossDefeated, bossDefeated: this.bossDefeated, kills: this.kills, time: secs,
      coins: this.runCoins + bonus, level: this.level, heroId: this.hero.id, worldId: this.world.id, weaponName: this.weapon.def.name,
    });
  }

  private buildWorld() {
    const rnd = mulberry32(hashStr(this.world.id));
    const S = this.size, c = S / 2;
    const placed: Obstacle[] = [];
    for (const sp of this.world.props) {
      for (let i = 0; i < sp.count; i++) {
        const variant = Math.floor(rnd() * 3);
        const spr = getPropSprite(sp, variant);
        let x = 0, y = 0;
        for (let tries = 0; tries < 10; tries++) {
          x = 40 + rnd() * (S - 80); y = 40 + rnd() * (S - 80);
          if (Math.hypot(x - c, y - c) < 110) continue;
          if (!sp.solid) break;
          if (!placed.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + spr.r + 18)) break;
        }
        if (Math.hypot(x - c, y - c) < 110) continue;
        this.props.push({ x, y, sp: spr, flip: rnd() < 0.5 });
        if (sp.solid) {
          const ob = { x, y: y - 2, r: spr.r };
          placed.push(ob);
          this.obstacles.push(ob);
          const key = Math.floor(ob.y / OG) * this.obsN + Math.floor(ob.x / OG);
          const arr = this.obsGrid.get(key);
          if (arr) arr.push(ob); else this.obsGrid.set(key, [ob]);
        }
      }
    }
    this.props.sort((a, b) => a.y - b.y);
    for (let i = 0; i < (this.world.crates ?? 24); i++) {
      for (let tries = 0; tries < 8; tries++) {
        const x = 60 + rnd() * (S - 120), y = 60 + rnd() * (S - 120);
        if (Math.hypot(x - c, y - c) < 90 || this.hitsObstacle(x, y, 10)) continue;
        this.crates.push({ x, y, hp: 3, flash: 0, r: 9 });
        break;
      }
    }
  }

  // ── helpers used by modules ────────────────────────────────────────────────
  refreshStats() {
    const rage = this.buff.rage > 0;
    this.ws = computeStats(this.weapon.def, this.weapon.upg, {
      dmg: (1 + this.mods.dmg) * (rage ? 1.3 : 1), rate: (1 + this.mods.rate) * (rage ? 1.5 : 1), crit: this.mods.crit,
      oc: this.overclock,
    });
  }
  muzzle() { return muzzlePos(this); }
  toast(text: string, sub = '', kind = 'info') {
    this.toastObj = { id: ++this.toastId, text, sub, kind, t: 2.2 };
  }
  shake(a: number) { this.shakeAmt = Math.min(14, Math.max(this.shakeAmt, a)); }
  buzz(ms: number) { if (this.settings.vibration) navigator.vibrate?.(ms); }
  addFloater(x: number, y: number, text: string, color: string, big = false) {
    if (this.floaters.length > 46) this.floaters.shift();
    this.floaters.push({ x, y, vy: -34 - (big ? 8 : 0), life: big ? 0.85 : 0.6, max: big ? 0.85 : 0.6, text, color, big });
  }
  spark(x: number, y: number, color: string, n: number, spd: number, life = 0.4, size = 1, add = false, grav = 0) {
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 480) return;
      const a = Math.random() * 6.283, s = spd * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x, y, z: 0, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 0, life: life * (0.6 + Math.random() * 0.6), max: life,
        size, color, grav, drag: 3, kind: 'px', grow: 0, add,
      });
    }
  }
  ring(x: number, y: number, color: string, r: number, life = 0.3, add = true) {
    this.particles.push({ x, y, z: 0, vx: 0, vy: 0, vz: 0, life, max: life, size: 2, color, grav: 0, drag: 0, kind: 'ring', grow: r / life, add });
  }
  smoke(x: number, y: number, color: string, size = 3) {
    if (this.particles.length > 480) return;
    this.particles.push({
      x, y, z: 0, vx: (Math.random() - 0.5) * 14, vy: -8 - Math.random() * 10, vz: 0, life: 0.5, max: 0.5, size, color,
      grav: 0, drag: 2, kind: 'smoke', grow: 6, add: false,
    });
  }
  casing(x: number, y: number, ang: number) {
    const a = ang + Math.PI / 2 * (Math.cos(ang) > 0 ? 1 : -1) + (Math.random() - 0.5) * 0.8;
    this.particles.push({
      x, y, z: 6, vx: Math.cos(a) * 40 + this.p.vx * 0.2, vy: Math.sin(a) * 30, vz: 70 + Math.random() * 30, life: 0.7, max: 0.7,
      size: 1, color: '#e8b84a', grav: 320, drag: 1, kind: 'casing', grow: 0, add: false,
    });
  }

  queryEnemies(x: number, y: number, r: number): Enemy[] {
    const out: Enemy[] = [];
    const n = this.egN, m = r + 22;
    const x0 = Math.max(0, Math.floor((x - m) / EG)), x1 = Math.min(n - 1, Math.floor((x + m) / EG));
    const y0 = Math.max(0, Math.floor((y - m) / EG)), y1 = Math.min(n - 1, Math.floor((y + m) / EG));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let i = this.egHead[cy * n + cx];
        while (i >= 0) {
          const e = this.enemies[i];
          if (e && !e.dead) {
            const dx = e.x - x, dy = e.y - y, rr = r + e.r;
            if (dx * dx + dy * dy <= rr * rr) out.push(e);
          }
          i = this.egNext[i];
        }
      }
    }
    return out;
  }
  private buildEnemyGrid() {
    const n = this.egN;
    this.egHead.fill(-1);
    if (this.egNext.length < this.enemies.length) this.egNext = new Int32Array(this.enemies.length * 2);
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const cx = Math.min(n - 1, Math.max(0, Math.floor(e.x / EG))), cy = Math.min(n - 1, Math.max(0, Math.floor(e.y / EG)));
      this.egNext[i] = this.egHead[cy * n + cx];
      this.egHead[cy * n + cx] = i;
    }
  }
  pushOut(o: { x: number; y: number }, r: number) {
    const cx = Math.floor(o.x / OG), cy = Math.floor(o.y / OG);
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const arr = this.obsGrid.get(j * this.obsN + i);
        if (!arr) continue;
        for (const ob of arr) {
          const dx = o.x - ob.x, dy = o.y - ob.y, min = r + ob.r, d2 = dx * dx + dy * dy;
          if (d2 < min * min) {
            const d = Math.sqrt(d2) || 0.01, push = min - d;
            o.x += (dx / d) * push; o.y += (dy / d) * push;
          }
        }
      }
    }
  }
  hitsObstacle(x: number, y: number, r: number): boolean {
    const cx = Math.floor(x / OG), cy = Math.floor(y / OG);
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const arr = this.obsGrid.get(j * this.obsN + i);
        if (!arr) continue;
        for (const ob of arr) {
          const dx = x - ob.x, dy = y - ob.y, min = r + ob.r;
          if (dx * dx + dy * dy < min * min) return true;
        }
      }
    }
    return false;
  }
  damageCrates(x: number, y: number, r: number, dmg: number) { damageCrates(this, x, y, r, dmg); }
  killEnemy(e: Enemy) { killEnemy(this, e); }
  spawnEnemy(id: string, x: number, y: number, hpMult = 1): Enemy | null {
    const def = getEnemy(id);
    return def ? spawnEnemyAt(this, def, x, y, hpMult) : null;
  }

  target(): { x: number; y: number } { return this.decoy ?? this.p; }

  // ── Shinobi Rival bridges (combat / weaponLogic / abilities / enemies) ─────
  hitRivalByPlayer(dmg: number, fromX: number, fromY: number, kind = 'bullet', crit = false, knock = 0): number {
    return damageRivalByPlayer(this, dmg, fromX, fromY, kind, crit, knock);
  }
  hitRivalByEnemy(dmg: number, fromX: number, fromY: number, source?: Enemy): boolean {
    return damageRivalFromEnemy(this, dmg, fromX, fromY, source);
  }
  noteEnemyHit(e: Enemy, dmg: number, byRival: boolean) { rivalNoteEnemyHit(this, e, dmg, byRival); }

  hurtPlayer(dmg: number, fromX?: number, fromY?: number): boolean {
    const p = this.p;
    if (this.phase !== 'playing' || p.inv > 0) return false;
    let d = dmg * (1 - Math.min(0.7, this.mods.armor));
    if (this.buff.shield > 0) d *= 0.5;
    if (p.shield > 0) { const a = Math.min(p.shield, d); p.shield -= a; d -= a; this.spark(p.x, p.y, '#5fb8ff', 6, 80, 0.3, 1, true); }
    p.hp -= d;
    p.inv = 0.6; p.flash = 0.14; p.squash = 1;
    if (fromX !== undefined && fromY !== undefined) {
      const a = Math.atan2(p.y - fromY, p.x - fromX);
      p.vx += Math.cos(a) * 110; p.vy += Math.sin(a) * 110;
    }
    this.shake(5); this.buzz(40); this.hitstop = Math.max(this.hitstop, 0.05);
    this.addFloater(p.x, p.y - 14, '-' + Math.max(1, Math.round(dmg)), '#ff5a6a', true);
    this.spark(p.x, p.y, '#ff4a5a', 10, 110, 0.4, 2);
    sfx.play('hurt');
    if (p.hp <= 0) this.die();
    return true;
  }
  healPlayer(v: number) {
    const p = this.p; const a = Math.min(v, p.maxHp - p.hp);
    p.hp += a;
    this.addFloater(p.x, p.y - 14, '+' + Math.max(1, Math.round(v)), '#6dff9a', false);
    this.spark(p.x, p.y, '#6dff9a', 8, 50, 0.5, 1, true);
    sfx.play('heal');
  }
  addShield(v: number) {
    const p = this.p; p.maxShield = Math.max(p.maxShield, p.shield + v); p.shield = Math.min(p.maxShield, p.shield + v);
    this.ring(p.x, p.y, '#5fb8ff', 26, 0.35); sfx.play('shield');
  }
  addCoins(n: number) { this.runCoins += Math.max(1, Math.round(n * (1 + this.mods.coin))); }
  addXp(v: number) {
    this.xp += v * (1 + this.mods.xp);
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++; this.pendingLevels++;
      this.xpToNext = xpNeed(this.level);
    }
  }
  private die() {
    const p = this.p;
    this.phase = 'dying'; this.deathT = 1.3;
    this.spark(p.x, p.y, css(this.hero.sprite.primary), 26, 190, 0.9, 2, false, 120);
    this.spark(p.x, p.y, '#ffffff', 12, 140, 0.5, 1, true);
    this.ring(p.x, p.y, '#ff4a5a', 60, 0.5);
    this.shake(10); this.buzz(220); sfx.play('lose'); sfx.play('explosion');
  }
  bossDown(e: Enemy) {
    const firstWin = !this.bossDefeated;
    this.bossDefeated = true;
    this.bossKills++;
    this.boss = null;
    this.spark(e.x, e.y, '#ffffff', 40, 260, 1, 2, true);
    this.ring(e.x, e.y, '#2ff0c0', 120, 0.8);
    this.shake(12); this.buzz(300); sfx.play('win');
    this.zones.length = 0; this.ebullets.length = 0;
    for (const o of this.enemies) {
      if (o !== e && !o.dead && o.def.behavior !== 'boss') { o.hp = 0; this.killEnemy(o); }
    }
    if (firstWin) {
      this.phase = 'won';
      this.events.onWin?.();
    } else {
      this.addCoins(60 + this.cycle * 25);
      this.addXp(Math.round(this.xpToNext * 0.45));
      this.healPlayer(this.p.maxHp * 0.25);
      this.p.inv = Math.max(this.p.inv, 1.2);
      this.advanceCycle();
    }
  }

  // ── level up ───────────────────────────────────────────────────────────────
  private openLevelUp() {
    this.cards = buildCards(this);
    this.phase = 'levelup';
    this.p.hp = Math.min(this.p.maxHp, this.p.hp + this.p.maxHp * 0.12);
    this.ring(this.p.x, this.p.y, '#ffe45a', 70, 0.5);
    this.spark(this.p.x, this.p.y, '#ffe45a', 18, 120, 0.6, 2, true);
    sfx.play('levelup'); this.buzz(60);
    this.events.onLevelUp?.(this.cards, this.level - this.pendingLevels + 1);
  }
  chooseCard(card: LevelCard) {
    if (this.phase !== 'levelup') return;
    if (this.armoryOpen) {
      // Armory weapon pick: keeps the current weapon level exactly, then ends the break → next wave countdown.
      this.armoryOpen = false;
      this.cards = [];
      if (card.type === 'swap') applyCard(this, card);
      this.phase = 'playing';
      this.p.inv = Math.max(this.p.inv, 1.0);
      this.endWeaponBreak();
      return;
    }
    applyCard(this, card);
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
    this.cards = [];
    if (this.pendingLevels > 0) this.openLevelUp();
    else { this.phase = 'playing'; this.p.inv = Math.max(this.p.inv, 0.8); }
  }
  swapWeapon(w: WeaponState) { setWeapon(this, w); }

  // ── main update ────────────────────────────────────────────────────────────
  update(dt: number) {
    this.anim += dt;
    if (this.toastObj) { this.toastObj.t -= dt; if (this.toastObj.t <= 0) this.toastObj = null; }
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 22);
    if (this.fightT > 0) this.fightT = Math.max(0, this.fightT - dt);
    if (this.overclockUnlockT > 0) this.overclockUnlockT = Math.max(0, this.overclockUnlockT - dt);
    if (this.phase === 'dying') {
      this.updateEffects(dt * 0.6);
      this.deathT -= dt;
      if (this.deathT <= 0) this.finish(false);
      return;
    }
    if (this.phase !== 'playing') return;
    if (this.hitstop > 0) { this.hitstop -= dt; this.updateEffects(dt * 0.15); return; }
    this.updateWaveFlow(dt);
    if (this.phase !== 'playing') return; // armory modal opened on crate walk-over
    this.time += dt;
    if (this.waveState === 'active' && (!this.boss || this.boss.dead)) this.cycleTime += dt;
    this.edt = dt * (this.buff.slow > 0 ? 0.35 : 1);
    for (const k of ['rage', 'slow', 'shield', 'magnet'] as const) {
      if (this.buff[k] > 0) {
        this.buff[k] -= dt;
        if (this.buff[k] <= 0) { this.buff[k] = 0; if (k === 'rage') this.refreshStats(); }
      }
    }
    this.buildEnemyGrid();
    this.updatePlayer(dt);
    updateWeaponSystems(this, dt);
    updateRival(this, dt);
    spawnWaves(this, dt);
    updateEnemies(this, this.edt, dt);
    updateBullets(this, dt);
    updateEBullets(this, this.edt);
    updateZones(this, this.edt, dt);
    updatePickups(this, dt);
    this.updateEffects(dt);
    if (this.enemies.some((e) => e.dead)) this.enemies = this.enemies.filter((e) => !e.dead);
    this.updateCamera(dt);
    if (this.pendingLevels > 0 && this.phase === 'playing') this.openLevelUp();
  }

  private updatePlayer(dt: number) {
    const p = this.p, inp = this.input;
    // aim
    if (inp.aimActive) {
      this.aimMag = inp.aimMag;
      if (inp.aimMag > 0.1) this.aimTarget(inp.aimAngle);
      this.aimDist = this.ws.range * Math.max(0.4, inp.aimMag);
      this.aimShow = 1;
    } else if (inp.mouseActive) {
      const sx = p.x - this.cam.x, sy = p.y - this.cam.y;
      const dx = inp.mouseX - sx, dy = inp.mouseY - sy;
      if (Math.hypot(dx, dy) > 4) this.aimTarget(Math.atan2(dy, dx));
      this.aimDist = Math.hypot(dx, dy); this.aimMag = 1; this.aimShow = 1;
    } else this.aimShow = Math.max(0, this.aimShow - dt * 2.5);
    let da = this.aimGoal - this.aimCur;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    this.aimCur += da * Math.min(1, dt * 32);

    // intent
    const stickFire = inp.aimActive && (this.settings.autoFire || inp.aimMag >= 0.62 || inp.aimMag < 0.12);
    this.firing = stickFire || inp.mouseDown;
    if (this.firing) { p.face = Math.cos(this.aimCur) >= 0 ? 1 : -1; this.lastAim = this.anim; }
    else if (this.anim - this.lastAim > 0.6 && Math.abs(inp.moveX) > 0.2) p.face = inp.moveX > 0 ? 1 : -1;

    // dash / ability
    p.dashCD = Math.max(0, p.dashCD - dt);
    p.abilityCD = Math.max(0, p.abilityCD - dt);
    if (inp.dashPressed) { inp.dashPressed = false; this.tryDash(); }
    if (inp.abilityPressed) {
      inp.abilityPressed = false;
      if (p.abilityCD <= 0) {
        p.abilityMax = this.hero.ability.cooldown * (1 - Math.min(0.5, this.mods.abilityCd));
        p.abilityCD = p.abilityMax;
        useAbility(this, this.hero.ability as AbilityDef);
      } else sfx.play('empty');
    }

    // movement
    let mx = inp.moveX, my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const spd = this.speedBase * (this.buff.rage > 0 ? 1.08 : 1);
    if (p.dashT > 0) {
      p.dashT -= dt;
      const sp = p.dashDmg > 0 ? DASH_SPEED * 1.5 : DASH_SPEED;
      p.vx = p.dashDx * sp; p.vy = p.dashDy * sp;
      if (this.anim % 0.03 < dt) this.ghosts.push({ x: p.x, y: p.y, frame: Math.floor(p.anim) % 4, face: p.face, t: 0.28 });
      if (p.dashDmg > 0) dashStrike(this);
      if (p.dashT <= 0) { p.dashDmg = 0; p.dashHit.length = 0; }
    } else {
      const k = 1 - Math.exp(-dt * 15);
      p.vx += (mx * spd - p.vx) * k; p.vy += (my * spd - p.vy) * k;
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    this.pushOut(p, p.r - 1);
    const lim = p.r + 6;
    p.x = Math.max(lim, Math.min(this.size - lim, p.x)); p.y = Math.max(lim, Math.min(this.size - lim, p.y));
    const sp = Math.hypot(p.vx, p.vy);
    p.moving = sp > 14;
    if (p.moving) {
      const wasStep = Math.floor(p.anim);
      p.anim += dt * (4 + sp / 22);
      if (Math.floor(p.anim) !== wasStep && Math.floor(p.anim) % 2 === 0 && p.dashT <= 0) this.smoke(p.x, p.y + this.heroSp.fo, '#7a8c92', 1);
    } else p.anim = 0;
    p.inv = Math.max(0, p.inv - dt); p.flash = Math.max(0, p.flash - dt); p.squash = Math.max(0, p.squash - dt * 5);
    if (this.mods.regen > 0) p.hp = Math.min(p.maxHp, p.hp + this.mods.regen * dt);

    updateWeapon(this, dt, this.firing && this.phase === 'playing');
  }
  aimGoal = 0; lastAim = -9;
  private aimTarget(a: number) { this.aimGoal = a; }

  tryDash() {
    const p = this.p;
    if (p.dashCD > 0 || p.dashT > 0) return;
    let dx = this.input.moveX, dy = this.input.moveY;
    const l = Math.hypot(dx, dy);
    if (l < 0.2) { dx = Math.cos(this.aimCur); dy = Math.sin(this.aimCur); } else { dx /= l; dy /= l; }
    p.dashDx = dx; p.dashDy = dy; p.dashT = DASH_TIME; p.dashCD = 1.5 * (1 - Math.min(0.5, this.mods.dashCd));
    p.inv = Math.max(p.inv, DASH_TIME + 0.08);
    this.spark(p.x, p.y + 6, '#cfe8ff', 8, 60, 0.3, 1, true);
    sfx.play('dash'); this.buzz(12);
  }

  private updateCamera(dt: number) {
    const p = this.p;
    const look = this.aimShow > 0 ? 38 * this.aimShow * Math.min(1, this.aimMag + 0.3) : 0;
    const tx = p.x + Math.cos(this.aimCur) * look + p.vx * 0.12 - LW / 2;
    const ty = p.y + Math.sin(this.aimCur) * look + p.vy * 0.12 - LH / 2;
    const k = 1 - Math.exp(-dt * 6.5);
    const ox = this.cam.x, oy = this.cam.y;
    this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    this.cam.x = Math.max(0, Math.min(this.size - LW, this.cam.x));
    this.cam.y = Math.max(0, Math.min(this.size - LH, this.cam.y));
    this.camV.x = this.cam.x - ox; this.camV.y = this.cam.y - oy;
  }

  updateEffects(dt: number) {
    for (const g of this.ghosts) g.t -= dt;
    this.ghosts = this.ghosts.filter((g) => g.t > 0);
    for (const b of this.beams) b.t -= dt;
    this.beams = this.beams.filter((b) => b.t > 0);
    for (const s of this.slashes) s.t -= dt;
    this.slashes = this.slashes.filter((s) => s.t > 0);
    for (const q of this.particles) {
      q.life -= dt;
      const d = Math.exp(-q.drag * dt);
      q.vx *= d; q.vy *= d;
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind === 'casing') {
        q.vz -= q.grav * dt; q.z += q.vz * dt;
        if (q.z < 0) { q.z = 0; q.vz *= -0.4; q.vx *= 0.5; q.vy *= 0.5; if (Math.abs(q.vz) < 12) q.vz = 0; }
      } else { q.vy += q.grav * dt; q.size += q.grow * dt * (q.kind === 'smoke' ? 0.2 : 0); }
    }
    this.particles = this.particles.filter((q) => q.life > 0);
    for (const f of this.floaters) { f.life -= dt; f.y += f.vy * dt; f.vy *= Math.exp(-3 * dt); }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    for (const c of this.crates) c.flash = Math.max(0, c.flash - dt);
    if (this.weather.length) updateWeather(this.weather, this.world.weather, dt, this.camV.x, this.camV.y, this.anim);
  }

  // ── render + HUD ───────────────────────────────────────────────────────────
  render() { renderFrame(this); }

  hud(): HudSnapshot {
    const w = this.weapon, ws = this.ws, def = w.def, p = this.p;
    const b = this.boss;
    const t = this.toastObj;
    return {
      hp: p.hp, maxHp: p.maxHp, shield: p.shield, maxShield: p.maxShield, xp: this.xp, xpNeed: this.xpToNext, level: this.level,
      coins: this.runCoins, kills: this.kills, time: this.time,
      weapon: {
        def, level: w.level, mode: def.ammoMode, ammo: w.ammo, mag: ws.mag,
        reload: w.reloadT > 0 ? 1 - w.reloadT / Math.max(0.01, w.reloadMax) : -1, heat: w.heat, overheat: w.overheat > 0,
      },
      boss: b ? { name: b.def.name, nameAr: b.def.nameAr, hp: Math.max(0, b.hp), max: b.maxHp, phase2: b.phase2 } : null,
      ability: { def: this.hero.ability, ready: p.abilityCD <= 0, cd: p.abilityCD <= 0 ? 0 : p.abilityCD / Math.max(0.1, p.abilityMax) },
      dash: { ready: p.dashCD <= 0, cd: p.dashCD <= 0 ? 0 : p.dashCD / 1.5 },
      wave: this.wave,
      bossIn: this.bossSpawned ? 0 : Math.max(0, this.world.boss.at - this.cycleTime),
      bossActive: !!b,
      toast: t ? { id: t.id, text: t.text, sub: t.sub, kind: t.kind } : null,
      phase: this.phase, hero: this.hero,
    };
  }
}
