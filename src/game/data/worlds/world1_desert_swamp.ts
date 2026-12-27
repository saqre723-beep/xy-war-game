import type { WorldDef } from '../../types';

export const WORLDS: WorldDef[] = [
  {
    id: 'world1_sunset_desert', name: 'Sunset Dunes', nameAr: 'كثبان الغروب', descAr: 'كثبان ذهبية وآثار حجرية تحت شمس الغروب؛ احذر العواصف وحارس المعبد.', unlockCost: 250, size: 2600,
    ground: { style: 'sand', a: '#DDA34C', b: '#A95332', accent: '#FFE0A0' }, fog: '#D8843C', fogAlpha: 0.14, vignette: 0.35, weather: 'sand', weatherDensity: 0.7, crates: 14,
    props: [
      { kind: 'rock', count: 36, solid: true, primary: '#B66C43', secondary: '#713E38', accent: '#F5BD70', scale: 1.15 },
      { kind: 'pillar', count: 18, solid: true, primary: '#E0B66F', secondary: '#956144', accent: '#FFF0B3', scale: 1.35 },
      { kind: 'rubble', count: 48, solid: false, primary: '#BD834F', secondary: '#845039', accent: '#F0C685', scale: 0.85 },
      { kind: 'crate', count: 12, solid: true, primary: '#BD763D', secondary: '#754332', accent: '#F7CB78', scale: 1 },
      { kind: 'barrel', count: 18, solid: true, primary: '#D8853B', secondary: '#81453B', accent: '#FFE28B', scale: 0.95 },
      { kind: 'crystal', count: 16, solid: false, primary: '#42CDBD', secondary: '#267F92', accent: '#B5FFDC', scale: 1.1 },
    ],
    waves: [
      { at: 0, until: 30, interval: 1.8, count: 2, mix: [{ id: 'e1_dune_scavenger', w: 8 }, { id: 'e1_sand_viper', w: 2 }] },
      { at: 30, until: 65, interval: 1.45, count: 3, mix: [{ id: 'e1_dune_scavenger', w: 5 }, { id: 'e1_sand_viper', w: 4 }, { id: 'e1_canyon_brute', w: 1 }] },
      { at: 65, until: 100, interval: 1.15, count: 4, mix: [{ id: 'e1_dune_scavenger', w: 4 }, { id: 'e1_sand_viper', w: 3 }, { id: 'e1_canyon_brute', w: 2 }, { id: 'e1_dust_spitter', w: 3 }] },
      { at: 100, until: 135, interval: 0.95, count: 5, mix: [{ id: 'e1_dune_scavenger', w: 3 }, { id: 'e1_sand_viper', w: 3 }, { id: 'e1_canyon_brute', w: 2 }, { id: 'e1_dust_spitter', w: 3 }, { id: 'e1_sand_bomber', w: 2 }] },
      { at: 135, interval: 0.8, count: 6, mix: [{ id: 'e1_dune_scavenger', w: 2 }, { id: 'e1_sand_viper', w: 3 }, { id: 'e1_canyon_brute', w: 3 }, { id: 'e1_dust_spitter', w: 3 }, { id: 'e1_sand_bomber', w: 3 }] },
    ],
    boss: { enemy: 'e1_boss_pharaoh_golem', at: 150 },
  },
  {
    id: 'world1_toxic_swamp', name: 'Venom Bog', nameAr: 'مستنقع السموم', descAr: 'مستنقع زمردي تضيئه بلورات سامة؛ تتربص الوحوش بين الأبواغ والجذور.', unlockCost: 550, size: 2800,
    ground: { style: 'grass', a: '#235D45', b: '#173F48', accent: '#BCF755' }, fog: '#2C8870', fogAlpha: 0.2, vignette: 0.42, weather: 'spores', weatherDensity: 0.85, crates: 16,
    props: [
      { kind: 'bush', count: 74, solid: false, primary: '#428C55', secondary: '#244E49', accent: '#A6E85D', scale: 1.25 },
      { kind: 'rock', count: 30, solid: true, primary: '#527C70', secondary: '#2B4858', accent: '#A1D894', scale: 1.15 },
      { kind: 'crystal', count: 28, solid: false, primary: '#97E84E', secondary: '#3B9871', accent: '#EDFF94', scale: 1.2 },
      { kind: 'barrel', count: 18, solid: true, primary: '#62996A', secondary: '#33575C', accent: '#D3FF6A', scale: 1 },
      { kind: 'lamp', count: 20, solid: true, primary: '#4C8C77', secondary: '#294C62', accent: '#D9FF75', scale: 1.15 },
      { kind: 'rubble', count: 42, solid: false, primary: '#507F60', secondary: '#2A4D52', accent: '#B1D965', scale: 0.9 },
    ],
    waves: [
      { at: 0, until: 35, interval: 1.65, count: 3, mix: [{ id: 'e1_bog_slime', w: 6 }, { id: 'e1_spore_stalker', w: 4 }] },
      { at: 35, until: 75, interval: 1.35, count: 4, mix: [{ id: 'e1_bog_slime', w: 4 }, { id: 'e1_spore_stalker', w: 4 }, { id: 'e1_swamp_charger', w: 3 }] },
      { at: 75, until: 110, interval: 1.1, count: 5, mix: [{ id: 'e1_bog_slime', w: 3 }, { id: 'e1_spore_stalker', w: 4 }, { id: 'e1_swamp_charger', w: 3 }, { id: 'e1_mire_turret', w: 3 }] },
      { at: 110, until: 145, interval: 0.9, count: 6, mix: [{ id: 'e1_bog_slime', w: 3 }, { id: 'e1_spore_stalker', w: 3 }, { id: 'e1_swamp_charger', w: 3 }, { id: 'e1_mire_turret', w: 3 }, { id: 'e1_plague_hulk', w: 2 }] },
      { at: 145, interval: 0.75, count: 7, mix: [{ id: 'e1_bog_slime', w: 2 }, { id: 'e1_spore_stalker', w: 3 }, { id: 'e1_swamp_charger', w: 3 }, { id: 'e1_mire_turret', w: 4 }, { id: 'e1_plague_hulk', w: 3 }] },
    ],
    boss: { enemy: 'e1_boss_rot_hydra', at: 165 },
  },
];