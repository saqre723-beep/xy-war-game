import type { AbilityDef, EnemyDef, HeroDef, StatusEffect, StatusHit, WeaponDef } from '../types';
import type { SpriteSet, PropSprite } from '../pixel/composer';

export const LW = 480;
export const LH = 270;

export type StatusMap = Record<StatusEffect, number>;
export const newStatus = (): StatusMap => ({ burn: 0, freeze: 0, slow: 0, poison: 0, stun: 0, bleed: 0, armor_break: 0, knockback: 0 });

export interface Enemy {
  id: number; def: EnemyDef; sp: SpriteSet;
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number; dead: boolean; face: 1 | -1; anim: number;
  flash: number; squash: number; spawnT: number; atk: number;
  st: StatusMap; dotPow: { burn: number; poison: number; bleed: number }; dotT: number; slowMul: number;
  state: string; t: number; cd: number; dx: number; dy: number; phase2: boolean; phaseStep: number;
  contactCD: number; orbitCD: number; hpMult: number; wob: number; fuse: number;
}

export interface Bullet {
  x: number; y: number; vx: number; vy: number; r: number; dmg: number;
  life: number; maxLife: number; pierce: number; hit: number[];
  color: number; kind: 'bullet' | 'flame' | 'boomerang' | 'grenade' | 'drone' | 'turret';
  crit: number; critMult: number; knock: number; status?: StatusHit; statusChance: number;
  aoe: number; ox: number; oy: number; ret: boolean; speed: number; grow: number;
  tx: number; ty: number; spin: number; trail: number; maxDist: number; size: number;
}

export interface EBullet { x: number; y: number; vx: number; vy: number; r: number; dmg: number; life: number; color: number; kind: 'spit' | 'orb' | 'shard' }
export interface Gem { x: number; y: number; vx: number; vy: number; v: number; tier: 1 | 2 | 3; pull: boolean; t: number }
export interface Pickup { x: number; y: number; vx: number; vy: number; type: 'heal' | 'shield' | 'ammo' | 'coin'; t: number; pull: boolean }
export interface Crate { x: number; y: number; hp: number; flash: number; r: number }
export interface Particle {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; max: number; size: number; color: string; grav: number; drag: number;
  kind: 'px' | 'ring' | 'casing' | 'smoke' | 'spark'; grow: number; add: boolean;
}
export interface Floater { x: number; y: number; vy: number; life: number; max: number; text: string; color: string; big: boolean }
export interface Zone {
  x: number; y: number; r: number; t: number; dur: number; dmg: number; team: 'e' | 'p';
  fx: 'slam' | 'bomb' | 'meteor' | 'line'; color: number; ang: number; len: number; w: number; owner: number;
}
export interface Mine { x: number; y: number; arm: number; life: number; dmg: number; radius: number; crit: number; critMult: number; knock: number; status?: StatusHit; statusChance: number; blink: number }
export interface Drone { x: number; y: number; ang: number; kick: number; bob: number }
export interface Turret { x: number; y: number; t: number; cd: number; ang: number; dmg: number }
export interface Decoy { x: number; y: number; t: number; max: number; hp: number }
export interface Beam { pts: number[]; t: number; max: number; color: number; w: number; kind: 'laser' | 'bolt' }
export interface Slash { x: number; y: number; ang: number; arc: number; r: number; t: number; max: number; color: number }
export interface Ghost { x: number; y: number; frame: number; face: 1 | -1; t: number }
export interface Obstacle { x: number; y: number; r: number }
export interface PropInst { x: number; y: number; sp: PropSprite; flip: boolean }

export interface Upg { dmg: number; rate: number; multi: number; reload: number; crit: number }
export type UpgKind = keyof Upg;

export interface WStats {
  damage: number; rate: number; pellets: number; burst: number; pierce: number; chain: number; count: number;
  spread: number; radius: number; range: number; speed: number; mag: number; reload: number;
  heat: number; cool: number; crit: number; critMult: number; knock: number; statusChance: number;
}

export interface WeaponState {
  def: WeaponDef; level: number; upg: Upg;
  ammo: number; reloadT: number; reloadMax: number; heat: number; overheat: number;
  cd: number; burstLeft: number; burstT: number; idle: number; kick: number; flash: number;
}

export interface Player {
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number; shield: number; maxShield: number;
  face: 1 | -1; anim: number; inv: number; flash: number;
  dashT: number; dashCD: number; dashDx: number; dashDy: number; dashDmg: number; dashHit: number[];
  abilityCD: number; abilityMax: number; squash: number; moving: boolean;
}

export type LevelCard =
  | { type: 'upgrade'; kind: UpgKind; title: string; line: string; before: string; after: string; from: number; to: number; icon: string }
  | { type: 'swap'; weapon: WeaponDef; newLevel: number };

export interface RunResult {
  victory: boolean; bossDefeated: boolean; kills: number; time: number; coins: number;
  level: number; heroId: string; worldId: string; weaponName: string;
}

export interface HudSnapshot {
  hp: number; maxHp: number; shield: number; maxShield: number;
  xp: number; xpNeed: number; level: number; coins: number; kills: number; time: number;
  weapon: {
    def: WeaponDef; level: number; mode: 'endless' | 'ammo' | 'heat';
    ammo: number; mag: number; reload: number; heat: number; overheat: boolean;
  };
  boss: { name: string; nameAr: string; hp: number; max: number; phase2: boolean } | null;
  ability: { def: AbilityDef; ready: boolean; cd: number };
  dash: { ready: boolean; cd: number };
  wave: number; bossIn: number; bossActive: boolean;
  toast: { id: number; text: string; sub: string; kind: string } | null;
  phase: string; hero: HeroDef;
}
