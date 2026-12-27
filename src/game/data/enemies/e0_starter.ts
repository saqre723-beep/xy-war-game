import type { EnemyDef } from '../../types';

// Starter enemy pack — PURE DATA. IDs are prefixed `e0_`.
export const ENEMIES: EnemyDef[] = [
  {
    id: 'e0_slime', name: 'Glitch Slime', nameAr: 'هلام العطل', descAr: 'هلام نيون يطاردك بلا توقف.',
    behavior: 'chaser', hp: 14, speed: 38, damage: 8, xp: 1, coin: 0.06, weight: 1,
    sprite: { shape: 'blob', primary: '#35e0a0', secondary: '#9bffd6', accent: '#1c6a5a', scale: 1, glow: '#9bffd6' },
  },
  {
    id: 'e0_mite', name: 'Skitter Mite', nameAr: 'عثّة سريعة', descAr: 'سريعة وهشّة وتتعرّج في حركتها.',
    behavior: 'sprinter', hp: 8, speed: 82, damage: 6, xp: 1, coin: 0.04,
    sprite: { shape: 'bug', primary: '#ffb02e', secondary: '#c2701a', accent: '#ff3d5a', scale: 1, glow: '#ff3d5a' },
  },
  {
    id: 'e0_hulk', name: 'Scrap Hulk', nameAr: 'عملاق الخردة', descAr: 'بطيء وضخم ويتحمل الكثير.',
    behavior: 'tank', hp: 90, speed: 25, damage: 16, xp: 6, coin: 0.3, knockResist: 0.75,
    sprite: { shape: 'brute', primary: '#8a6a58', secondary: '#c49a7a', accent: '#ff7a2e', scale: 1, glow: '#ff9d4a' },
  },
  {
    id: 'e0_spitter', name: 'Spore Eye', nameAr: 'عين البذور', descAr: 'تحوم بعيداً وتبصق كرات سامة.',
    behavior: 'ranged_spitter', hp: 22, speed: 42, damage: 9, xp: 3, coin: 0.12, range: 125, fireRate: 2.3, projSpeed: 125,
    sprite: { shape: 'eyeball', primary: '#e8f0d8', secondary: '#7a3a9a', accent: '#a6ff3a', scale: 1, glow: '#a6ff3a' },
  },
  {
    id: 'e0_boar', name: 'Rust Boar', nameAr: 'خنزير الصدأ', descAr: 'يتأهب ثم يندفع بسرعة جنونية.',
    behavior: 'charger', hp: 50, speed: 48, damage: 14, xp: 4, coin: 0.15, knockResist: 0.4,
    sprite: { shape: 'beast', primary: '#b4533a', secondary: '#e2a070', accent: '#fff2c0', scale: 1, glow: '#ff5a3a' },
  },
  {
    id: 'e0_bomber', name: 'Bomb Bot', nameAr: 'روبوت القنبلة', descAr: 'يركض نحوك وينفجر. أسقطه من بعيد!',
    behavior: 'bomber', hp: 16, speed: 64, damage: 26, xp: 3, coin: 0.1, blast: 54, fuse: 0.85,
    sprite: { shape: 'bomb', primary: '#3a3f52', secondary: '#6a7088', accent: '#ff4a3a', scale: 1, glow: '#ff4a3a' },
  },
  {
    id: 'e0_overseer', name: 'The Overseer', nameAr: 'المراقب', descAr: 'حارس الساحة العملاق. يغضب عند نصف صحته.',
    behavior: 'boss', hp: 1900, speed: 34, damage: 24, xp: 140, coin: 1, knockResist: 0.97, blast: 66,
    sprite: { shape: 'golem', primary: '#4a5a6a', secondary: '#7a8c9c', accent: '#2ff0c0', scale: 1, glow: '#2ff0c0', aura: '#2ff0c0' },
  },
];
