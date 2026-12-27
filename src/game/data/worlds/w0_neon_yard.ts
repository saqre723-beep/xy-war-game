import type { WorldDef } from '../../types';

// Starter world — moody emerald-cyber ruins yard. ID prefix `world0_`.
export const WORLDS: WorldDef[] = [
  {
    id: 'world0_neon_yard', name: 'Neon Yard', nameAr: 'ساحة النيون',
    descAr: 'أطلال مدينة سايبر غارقة بالزمرد. الزعيم يظهر عند الدقيقة 2:30.',
    unlockCost: 0,
    size: 2400,
    ground: { style: 'plates', a: '#14262a', b: '#1a3034', accent: '#2ff0c0' },
    fog: '#0a3a34', fogAlpha: 0.12, vignette: 0.85,
    weather: 'neon_sparks', weatherDensity: 0.7,
    crates: 34,
    props: [
      { kind: 'pillar', count: 34, solid: true, primary: '#4a5c5e', secondary: '#2f3f42', accent: '#2ff0c0' },
      { kind: 'crate', count: 18, solid: true, primary: '#5a6a58', secondary: '#33402f', accent: '#ffb02e' },
      { kind: 'barrel', count: 16, solid: true, primary: '#2a8a7a', secondary: '#16443e', accent: '#ffd24a' },
      { kind: 'rock', count: 22, solid: true, primary: '#3f5258', secondary: '#26343a', accent: '#35e0a0' },
      { kind: 'crystal', count: 16, solid: true, primary: '#2fd8c8', secondary: '#127a78', accent: '#c8fff4' },
      { kind: 'lamp', count: 34, primary: '#3a4a4e', secondary: '#222c30', accent: '#ff4fd8' },
      { kind: 'console', count: 10, primary: '#3a4658', secondary: '#1e2634', accent: '#5fe3ff' },
      { kind: 'bush', count: 46, primary: '#1f8a62', secondary: '#0f4a38', accent: '#7affc0' },
      { kind: 'rubble', count: 80, primary: '#4a5a5e', secondary: '#2a383c', accent: '#35e0a0' },
    ],
    waves: [
      { at: 0, until: 32, interval: 1.5, count: 2, mix: [{ id: 'e0_slime', w: 1 }] },
      { at: 18, until: 70, interval: 1.4, count: 3, mix: [{ id: 'e0_slime', w: 5 }, { id: 'e0_mite', w: 2 }] },
      { at: 48, until: 100, interval: 1.3, count: 3, mix: [{ id: 'e0_slime', w: 4 }, { id: 'e0_mite', w: 3 }, { id: 'e0_spitter', w: 2 }] },
      { at: 80, until: 130, interval: 1.2, count: 4, mix: [{ id: 'e0_slime', w: 3 }, { id: 'e0_mite', w: 3 }, { id: 'e0_hulk', w: 1.5 }, { id: 'e0_spitter', w: 2 }, { id: 'e0_bomber', w: 1.5 }] },
      { at: 110, until: 150, interval: 1.1, count: 4, mix: [{ id: 'e0_slime', w: 3 }, { id: 'e0_mite', w: 2 }, { id: 'e0_hulk', w: 1.5 }, { id: 'e0_boar', w: 2 }, { id: 'e0_bomber', w: 1.5 }, { id: 'e0_spitter', w: 1.5 }] },
      { at: 150, interval: 1.0, count: 5, mix: [{ id: 'e0_slime', w: 3 }, { id: 'e0_mite', w: 3 }, { id: 'e0_hulk', w: 2 }, { id: 'e0_boar', w: 2 }, { id: 'e0_bomber', w: 2 }, { id: 'e0_spitter', w: 2 }] },
    ],
    boss: { enemy: 'e0_overseer', at: 150 },
  },
];
