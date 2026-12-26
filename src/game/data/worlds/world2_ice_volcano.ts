import type { WorldDef } from '../../types';

export const WORLDS: WorldDef[] = [
  {
    id: 'world2_frozen_citadel', name: 'Frozen Citadel', nameAr: 'القلعة الجليدية', descAr: 'اعبر أطلال مملكة متجمدة بين بلورات مضيئة وعواصف ثلجية، ثم واجه ملك الصقيع.', unlockCost: 900, size: 2800,
    ground: { style: 'snow', a: '#B3D7E7', b: '#647E9C', accent: '#79F4FF' }, fog: '#74C7F0', fogAlpha: 0.18, vignette: 0.38, weather: 'snow', weatherDensity: 0.9, crates: 16,
    props: [
      { kind: 'pillar', count: 24, solid: true, primary: '#58708F', secondary: '#23344F', accent: '#A6F3FF', scale: 1.3 },
      { kind: 'crystal', count: 34, solid: true, primary: '#66BDDF', secondary: '#294E82', accent: '#A1FEFF', scale: 1.1 },
      { kind: 'rock', count: 30, solid: true, primary: '#798BA5', secondary: '#36475F', accent: '#CAE6FA', scale: 1.05 },
      { kind: 'lamp', count: 14, solid: false, primary: '#456078', secondary: '#162C45', accent: '#8FFFFF', scale: 1 },
      { kind: 'rubble', count: 55, solid: false, primary: '#758DA7', secondary: '#33425B', accent: '#B0DAF2', scale: 0.85 },
      { kind: 'crate', count: 12, solid: true, primary: '#64809A', secondary: '#2C3F59', accent: '#99E8F7', scale: 1 },
      { kind: 'crystal', count: 20, solid: false, primary: '#B9EFFF', secondary: '#508AAF', accent: '#E3FFFF', scale: 0.6 },
    ],
    waves: [
      { at: 0, until: 35, interval: 4.4, count: 2, mix: [{ id: 'e2_frost_thrall', w: 7 }, { id: 'e2_ice_hound', w: 3 }] },
      { at: 35, until: 75, interval: 3.7, count: 3, mix: [{ id: 'e2_frost_thrall', w: 5 }, { id: 'e2_ice_hound', w: 3 }, { id: 'e2_cryo_wisp', w: 2 }] },
      { at: 75, until: 115, interval: 3.05, count: 4, mix: [{ id: 'e2_frost_thrall', w: 3 }, { id: 'e2_ice_hound', w: 2 }, { id: 'e2_cryo_wisp', w: 2 }, { id: 'e2_rime_shardling', w: 2 }, { id: 'e2_glacial_warden', w: 1 }] },
      { at: 115, until: 155, interval: 2.5, count: 5, mix: [{ id: 'e2_frost_thrall', w: 2 }, { id: 'e2_ice_hound', w: 3 }, { id: 'e2_cryo_wisp', w: 2 }, { id: 'e2_rime_shardling', w: 2 }, { id: 'e2_glacial_warden', w: 2 }] },
      { at: 155, interval: 2.1, count: 6, mix: [{ id: 'e2_frost_thrall', w: 2 }, { id: 'e2_ice_hound', w: 3 }, { id: 'e2_cryo_wisp', w: 3 }, { id: 'e2_rime_shardling', w: 2 }, { id: 'e2_glacial_warden', w: 3 }] },
    ],
    boss: { enemy: 'e2_boss_frost_monarch', at: 175 },
  },
  {
    id: 'world2_ash_volcano', name: 'Ash Volcano', nameAr: 'براكين الرماد', descAr: 'تقدم فوق البازلت المحترق وبين أنهار الحمم والجمر المتطاير، وتحد جبار الفوهة في قلب البركان.', unlockCost: 1350, size: 3000,
    ground: { style: 'cobble', a: '#292D40', b: '#48404C', accent: '#FF683D' }, fog: '#BF463F', fogAlpha: 0.16, vignette: 0.46, weather: 'embers', weatherDensity: 0.95, crates: 16,
    props: [
      { kind: 'rock', count: 42, solid: true, primary: '#62546C', secondary: '#25283C', accent: '#FF8550', scale: 1.25 },
      { kind: 'pillar', count: 22, solid: true, primary: '#65536A', secondary: '#30273C', accent: '#FFA258', scale: 1.4 },
      { kind: 'rubble', count: 60, solid: false, primary: '#79606A', secondary: '#332B40', accent: '#FF7848', scale: 0.85 },
      { kind: 'barrel', count: 18, solid: true, primary: '#9A6656', secondary: '#412E3D', accent: '#FFB55F', scale: 1 },
      { kind: 'crystal', count: 28, solid: true, primary: '#E8754D', secondary: '#783548', accent: '#FFD17B', scale: 1.15 },
      { kind: 'lamp', count: 16, solid: false, primary: '#7B5360', secondary: '#302538', accent: '#FFD475', scale: 1.1 },
      { kind: 'rock', count: 30, solid: false, primary: '#AC695E', secondary: '#4C3042', accent: '#FFAE5F', scale: 0.55 },
    ],
    waves: [
      { at: 0, until: 40, interval: 4.3, count: 2, mix: [{ id: 'e2_ember_imp', w: 7 }, { id: 'e2_magma_charger', w: 3 }] },
      { at: 40, until: 82, interval: 3.6, count: 3, mix: [{ id: 'e2_ember_imp', w: 5 }, { id: 'e2_magma_charger', w: 3 }, { id: 'e2_cinder_bomber', w: 2 }] },
      { at: 82, until: 125, interval: 2.95, count: 4, mix: [{ id: 'e2_ember_imp', w: 3 }, { id: 'e2_magma_charger', w: 2 }, { id: 'e2_cinder_bomber', w: 2 }, { id: 'e2_ash_pyromancer', w: 2 }, { id: 'e2_obsidian_brute', w: 1 }] },
      { at: 125, until: 165, interval: 2.45, count: 5, mix: [{ id: 'e2_ember_imp', w: 2 }, { id: 'e2_magma_charger', w: 3 }, { id: 'e2_cinder_bomber', w: 2 }, { id: 'e2_ash_pyromancer', w: 3 }, { id: 'e2_obsidian_brute', w: 2 }] },
      { at: 165, interval: 2.05, count: 6, mix: [{ id: 'e2_ember_imp', w: 2 }, { id: 'e2_magma_charger', w: 3 }, { id: 'e2_cinder_bomber', w: 3 }, { id: 'e2_ash_pyromancer', w: 3 }, { id: 'e2_obsidian_brute', w: 3 }] },
    ],
    boss: { enemy: 'e2_boss_caldera_titan', at: 185 },
  },
];