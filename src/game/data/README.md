# XY War: Pixel — content plug-ins (zero core edits)

Drop **one new `.ts` file** in the right folder. `autoLoader.ts` finds it automatically (`import.meta.glob`).
Duplicate ids are warned + skipped (never crash). Everything is PURE DATA — no draw/combat code.

| Folder       | Export (exact name)         | Interface    | Id prefix (starter pack) |
|--------------|-----------------------------|--------------|--------------------------|
| `weapons/`   | `export const WEAPONS: WeaponDef[]` | `WeaponDef`  | `w0_`     |
| `heroes/`    | `export const HEROES: HeroDef[]`    | `HeroDef`    | `h0_`     |
| `worlds/`    | `export const WORLDS: WorldDef[]`   | `WorldDef`   | `world0_` |
| `enemies/`   | `export const ENEMIES: EnemyDef[]`  | `EnemyDef`   | `e0_`     |

Use a NEW prefix per chat/pack (`w1_`, `h1_`, `world1_`, `e1_` …). Types live in `../types.ts`.
Colors are `0xRRGGBB` numbers **or** `"#RRGGBB"` / `"#RGB"` strings (`px()` / `ramp()` accept both).
Files are loaded alphabetically, so `w1_*.ts` registers after `w0_*.ts`.

```ts
import type { WeaponDef } from '../../types';
export const WEAPONS: WeaponDef[] = [
  { id: 'w1_example', name: 'Example', nameAr: 'مثال', tagAr: 'وسم قصير', descAr: 'وصف قصير.',
    rarity: 'rare', archetype: 'bullet', ammoMode: 'ammo',
    look: { primary: '#6b7a8c', secondary: '#3a2f2a', accent: '#ffd24a' }, color: '#ffe27a',
    damage: 10, fireRate: 4, speed: 340, range: 260, mag: 20, reload: 1.2 },
];
```
