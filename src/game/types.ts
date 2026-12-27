// ─────────────────────────────────────────────────────────────────────────────
// XY War: Pixel — shared data contracts.
// Every content pack (weapons / heroes / worlds / enemies) is PURE DATA that
// satisfies these interfaces. No draw code, no combat scripts per item.
// Colors: ColorLike = 0xRRGGBB number OR "#RRGGBB" / "#RGB" string (both safe).
// ─────────────────────────────────────────────────────────────────────────────

export type ColorLike = number | string;

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
export type AmmoMode = 'endless' | 'ammo' | 'heat';

export type WeaponArchetype =
  | 'bullet' | 'shotgun' | 'burst' | 'melee_arc' | 'boomerang' | 'laser'
  | 'lob_aoe' | 'chain_lightning' | 'orbit' | 'mine' | 'flamethrower' | 'drone_summon';

export type WeaponShape =
  | 'pistol' | 'revolver' | 'smg' | 'rifle' | 'sniper' | 'minigun'
  | 'shotgun' | 'autoshotgun' | 'burst_rifle'
  | 'sword' | 'katana' | 'greatsword' | 'dagger' | 'axe' | 'hammer' | 'spear' | 'scythe' | 'whip'
  | 'boomerang' | 'shuriken' | 'chakram' | 'kunai'
  | 'laser' | 'railgun' | 'staff' | 'orb'
  | 'grenade_launcher' | 'rpg' | 'mortar' | 'cannon' | 'bomb'
  | 'tesla' | 'sawblade' | 'ring_blades'
  | 'mine' | 'turret_box' | 'flamethrower' | 'sprayer' | 'drone';

export type AbilityArchetype =
  | 'dash' | 'nova_blast' | 'shield' | 'heal' | 'time_slow'
  | 'turret' | 'rage_buff' | 'magnet_xp' | 'decoy' | 'meteor_rain';

export type StatusEffect =
  | 'burn' | 'freeze' | 'slow' | 'poison' | 'stun' | 'bleed' | 'armor_break' | 'knockback';

export type EnemyBehavior =
  | 'chaser' | 'sprinter' | 'tank' | 'ranged_spitter' | 'charger' | 'splitter' | 'bomber' | 'boss';

export type WeatherType =
  | 'none' | 'rain' | 'snow' | 'embers' | 'sand' | 'spores' | 'neon_sparks' | 'void_dust';

export type SpriteShape =
  | 'humanoid' | 'blob' | 'bug' | 'brute' | 'robot' | 'ghost' | 'eyeball' | 'beast' | 'bomb' | 'golem'
  | 'dragon' | 'croc' | 'lion' | 'snake' | 'scorpion' | 'spider' | 'bat' | 'turtle' | 'skeleton' | 'bird' | 'mimic';
export type HatStyle = 'none' | 'cap' | 'hood' | 'helmet' | 'wizard' | 'crown' | 'horns' | 'headband' | 'visor';
export type WeaponStyle = 'hands' | 'gauntlet' | 'arcane' | 'tech';
export type GroundStyle = 'plates' | 'grass' | 'sand' | 'snow' | 'cobble' | 'void';
export type PropKind = 'rock' | 'pillar' | 'crate' | 'barrel' | 'lamp' | 'crystal' | 'bush' | 'rubble' | 'console';

/** Compact visual recipe — future packs need ZERO custom canvas code. */
export interface SpriteRecipe {
  shape: SpriteShape;
  primary: ColorLike;
  secondary: ColorLike;
  accent: ColorLike;
  scale: number;          // 1 = native size, 1.5 = 50% more pixels
  glow?: ColorLike;       // emissive eyes / core / outer glow
  hat?: HatStyle;         // humanoid only
  cloak?: ColorLike;      // humanoid only (cape color)
  aura?: ColorLike;       // pulsing ground ring / aura color
  weaponStyle?: WeaponStyle; // hand/glove styling for humanoids
  shinobiId?: string;       // bespoke shinobiArt.ts hero id (h4_*), when set overrides generic humanoid art
}

export interface StatusHit {
  effect: StatusEffect;
  chance: number;    // 0..1
  duration: number;  // seconds
  power?: number;    // dps for burn/poison/bleed, strength for knockback/slow
}

export interface WeaponLook { primary: ColorLike; secondary: ColorLike; accent: ColorLike }

export interface WeaponDef {
  id: string;
  name: string;
  nameAr: string;
  descAr: string;
  tagAr: string;               // short Arabic effect tag
  rarity: Rarity;
  archetype: WeaponArchetype;
  shape?: WeaponShape;         // optional visual silhouette override (auto-inferred if omitted)
  ammoMode: AmmoMode;
  look: WeaponLook;            // held-weapon / icon colors
  color: ColorLike;            // projectile / effect color
  damage: number;              // per hit
  fireRate: number;            // triggers per second
  speed?: number;              // projectile speed px/s
  range?: number;              // px (reach / beam length / lob distance)
  pellets?: number;            // shotgun pellets / bullets per shot
  burst?: number;              // shots per burst volley
  pierce?: number;             // extra enemies a shot passes through
  chain?: number;              // chain_lightning jumps
  count?: number;              // orbit blades / drones / mines
  spread?: number;             // degrees (cone / arc width)
  radius?: number;             // AoE radius px
  mag?: number;                // ammo mode: magazine size
  reload?: number;             // ammo mode: reload seconds
  heat?: number;               // heat mode: heat per shot (0..1)
  cool?: number;               // heat mode: cooling per second
  crit?: number;               // base crit chance 0..1
  critMult?: number;           // crit multiplier (default 2)
  knock?: number;              // knockback force
  status?: StatusHit;          // on-hit status
  minLevel?: number;           // earliest player level this can be offered
  weight?: number;             // extra offer weight (default 1)
}

export interface AbilityDef {
  archetype: AbilityArchetype;
  name: string;
  nameAr: string;
  cooldown: number;   // seconds
  power: number;      // damage / heal fraction / shield points / buff strength
  duration?: number;  // seconds (turret, rage, slow, decoy, shield)
  radius?: number;    // px
  count?: number;     // meteors etc.
}

export type ModKey =
  | 'dmg' | 'rate' | 'crit' | 'speed' | 'hp' | 'magnet' | 'xp' | 'coin'
  | 'regen' | 'abilityCd' | 'dashCd' | 'armor';
export type Mods = Partial<Record<ModKey, number>>;

export interface HeroDef {
  id: string;
  name: string;
  nameAr: string;
  descAr: string;
  sprite: SpriteRecipe;
  unlockCost: number;                 // coins, 0 = unlocked from start
  stats?: { hp?: number; speed?: number; magnet?: number }; // base 100 / 96 / 46
  passive: { name: string; nameAr: string; descAr: string; mods: Mods };
  ability: AbilityDef;
  startWeapon?: string;               // weapon id (default starter pistol)
}

export interface EnemyDef {
  id: string;
  name: string;
  nameAr: string;
  descAr: string;
  behavior: EnemyBehavior;
  sprite: SpriteRecipe;
  hp: number;
  speed: number;        // px/s
  damage: number;       // contact / projectile / blast damage
  xp: number;
  coin?: number;        // coin drop chance 0..1
  range?: number;       // spitter preferred distance
  fireRate?: number;    // spitter seconds between shots
  projSpeed?: number;
  blast?: number;       // bomber blast radius
  fuse?: number;        // bomber fuse seconds
  knockResist?: number; // 0..1
  split?: { into: string; count: number };
  weight?: number;
}

export interface PropSpawn {
  kind: PropKind;
  count: number;
  solid?: boolean;      // true = cover obstacle (blocks movement + enemy shots)
  primary: ColorLike;
  secondary: ColorLike;
  accent: ColorLike;
  scale?: number;
}

export interface WaveDef {
  at: number;           // start second
  until?: number;       // end second (default: forever)
  interval: number;     // seconds between spawn bursts
  count: number;        // enemies per burst
  mix: { id: string; w: number }[];
}

export interface WorldDef {
  id: string;
  name: string;
  nameAr: string;
  descAr: string;
  unlockCost: number;
  size?: number;        // square arena size in logical px (default 2400)
  ground: { style: GroundStyle; a: ColorLike; b: ColorLike; accent: ColorLike };
  fog: ColorLike;
  fogAlpha?: number;
  vignette?: number;    // 0..1 strength
  weather: WeatherType;
  weatherDensity?: number; // 0..1
  props: PropSpawn[];
  crates?: number;      // breakable supply crates
  waves: WaveDef[];
  boss: { enemy: string; at: number };
  /** Optional biome pin. Omitted → auto-assigned deterministically by
   *  id → name → palette in `engine/biomeSystems.ts`
   *  (`ancient_forest | sun_desert | magma_forge | frost_tundra |
   *    cyber_ruins | toxic_swamp | astral_void`). */
  biome?: string;
  /** Multiplies biome hazard cycle speed. 1 = default, 2 = twice as frantic. */
  biomeHazardScale?: number;
}

// Extra helper types shared by UI/engine
export interface ControlWidget { x: number; y: number; s: number }
export interface ControlLayout { move: ControlWidget; aim: ControlWidget; ability: ControlWidget; dash: ControlWidget }
export interface ControlSettings {
  layout: ControlLayout;
  preset: string;
  floating: boolean;
  autoFire: boolean;
  grid: boolean;
  vibration: boolean;
}
