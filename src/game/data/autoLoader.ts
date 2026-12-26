// ─────────────────────────────────────────────────────────────────────────────
// Zero-touch plug-in loader. Drop a new file into any of:
//   ./weapons/*.ts  -> export const WEAPONS: WeaponDef[]
//   ./heroes/*.ts   -> export const HEROES:  HeroDef[]
//   ./worlds/*.ts   -> export const WORLDS:  WorldDef[]
//   ./enemies/*.ts  -> export const ENEMIES: EnemyDef[]
// and it is auto-registered at build time. Duplicate IDs are warned + skipped.
// ─────────────────────────────────────────────────────────────────────────────
import type { EnemyDef, HeroDef, WeaponDef, WorldDef } from '../types';

const weaponMods = import.meta.glob('./weapons/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const heroMods = import.meta.glob('./heroes/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const worldMods = import.meta.glob('./worlds/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const enemyMods = import.meta.glob('./enemies/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;

function collect<T extends { id: string; name: string }>(
  mods: Record<string, Record<string, unknown>>,
  exportName: string,
  kind: string,
): T[] {
  const out: T[] = [];
  const seen = new Map<string, string>();
  for (const path of Object.keys(mods).sort()) {
    const arr = mods[path]?.[exportName];
    if (!Array.isArray(arr)) {
      console.warn(`[autoLoader] ${path}: no named export "${exportName}" (array) — skipped`);
      continue;
    }
    for (const item of arr as T[]) {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') {
        console.warn(`[autoLoader] ${path}: invalid ${kind} entry (needs id + name) — skipped`);
        continue;
      }
      if (seen.has(item.id)) {
        console.warn(`[autoLoader] duplicate ${kind} id "${item.id}" in ${path} (first seen in ${seen.get(item.id)}) — skipped`);
        continue;
      }
      seen.set(item.id, path);
      out.push(item);
    }
  }
  return out;
}

export const WEAPONS: WeaponDef[] = collect<WeaponDef>(weaponMods, 'WEAPONS', 'weapon');
export const HEROES: HeroDef[] = collect<HeroDef>(heroMods, 'HEROES', 'hero');
export const WORLDS: WorldDef[] = collect<WorldDef>(worldMods, 'WORLDS', 'world');
export const ENEMIES: EnemyDef[] = collect<EnemyDef>(enemyMods, 'ENEMIES', 'enemy');

const wMap = new Map(WEAPONS.map((x) => [x.id, x]));
const hMap = new Map(HEROES.map((x) => [x.id, x]));
const woMap = new Map(WORLDS.map((x) => [x.id, x]));
const eMap = new Map(ENEMIES.map((x) => [x.id, x]));

export const getWeapon = (id: string): WeaponDef | undefined => wMap.get(id);
export const getHero = (id: string): HeroDef | undefined => hMap.get(id);
export const getWorld = (id: string): WorldDef | undefined => woMap.get(id);
export const getEnemy = (id: string): EnemyDef | undefined => eMap.get(id);

export const listWeapons = (): WeaponDef[] => WEAPONS;
export const listHeroes = (): HeroDef[] => HEROES;
export const listWorlds = (): WorldDef[] => WORLDS;
export const listEnemies = (): EnemyDef[] => ENEMIES;

/** Safe fallbacks so a half-empty registry never crashes the game. */
export const STARTER_WEAPON_ID = 'w0_pistol';
export const starterWeapon = (): WeaponDef => wMap.get(STARTER_WEAPON_ID) ?? WEAPONS[0];
export const defaultHero = (): HeroDef => HEROES[0];
export const defaultWorld = (): WorldDef => WORLDS[0];

if (typeof console !== 'undefined') {
  console.info(`[autoLoader] loaded ${WEAPONS.length} weapons, ${HEROES.length} heroes, ${WORLDS.length} worlds, ${ENEMIES.length} enemies`);
}
