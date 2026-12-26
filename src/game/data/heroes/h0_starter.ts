import type { HeroDef } from '../../types';

// Starter hero pack — PURE DATA. IDs are prefixed `h0_`.
export const HEROES: HeroDef[] = [
  {
    id: 'h0_rookie', name: 'Rookie', nameAr: 'المستجد',
    descAr: 'مقاتل متوازن يتعلم أسرع. اندفاعة هجومية قاتلة.',
    sprite: { shape: 'humanoid', primary: '#3d7bff', secondary: '#ffd1a0', accent: '#ffcf40', scale: 1, hat: 'cap', weaponStyle: 'hands' },
    unlockCost: 0,
    stats: { hp: 100, speed: 100, magnet: 48 },
    passive: { name: 'Quick Learner', nameAr: 'سريع التعلم', descAr: '+15% خبرة', mods: { xp: 0.15 } },
    ability: { archetype: 'dash', name: 'Blink Strike', nameAr: 'اندفاعة البرق', cooldown: 7, power: 38, radius: 24 },
  },
  {
    id: 'h0_nova', name: 'Nova', nameAr: 'نوفا',
    descAr: 'ساحرة النيون. انفجار نجمي يدفع الجميع بعيداً.',
    sprite: { shape: 'humanoid', primary: '#b23cff', secondary: '#f0c8b0', accent: '#ff5bd1', scale: 1, hat: 'wizard', cloak: '#5a1c9a', glow: '#ff5bd1', aura: '#ff5bd1', weaponStyle: 'arcane' },
    unlockCost: 160,
    stats: { hp: 90, speed: 100, magnet: 50 },
    passive: { name: 'Lucky Spark', nameAr: 'شرارة الحظ', descAr: '+12% ضربة حرجة', mods: { crit: 0.12 } },
    ability: { archetype: 'nova_blast', name: 'Star Nova', nameAr: 'انفجار النجم', cooldown: 11, power: 70, radius: 110 },
  },
  {
    id: 'h0_bulwark', name: 'Bulwark', nameAr: 'الحصن',
    descAr: 'فارس مدرّع بطيء لكنه صلب. درع طاقة يحميه.',
    sprite: { shape: 'humanoid', primary: '#7e8c99', secondary: '#e0b090', accent: '#ff9d2e', scale: 1.1, hat: 'helmet', weaponStyle: 'gauntlet' },
    unlockCost: 320,
    stats: { hp: 135, speed: 88, magnet: 46 },
    passive: { name: 'Iron Skin', nameAr: 'جلد حديدي', descAr: '-15% ضرر مستلم', mods: { armor: 0.15, hp: 0.05 } },
    ability: { archetype: 'shield', name: 'Aegis Field', nameAr: 'مجال الحماية', cooldown: 14, power: 55, duration: 4 },
  },
  {
    id: 'h0_comet', name: 'Comet', nameAr: 'المذنّب',
    descAr: 'صائدة النجوم. تستدعي وابل شهب من السماء.',
    sprite: { shape: 'humanoid', primary: '#ff7a2e', secondary: '#f6d2b8', accent: '#55e0ff', scale: 1, hat: 'hood', cloak: '#c2410c', glow: '#ffb347', aura: '#ff7a2e', weaponStyle: 'tech' },
    unlockCost: 520,
    stats: { hp: 95, speed: 106, magnet: 58 },
    passive: { name: 'Star Magnet', nameAr: 'مغناطيس النجوم', descAr: '+30% مدى الجذب، +8% ضرر', mods: { magnet: 0.3, dmg: 0.08 } },
    ability: { archetype: 'meteor_rain', name: 'Meteor Rain', nameAr: 'وابل الشهب', cooldown: 16, power: 55, radius: 44, count: 9 },
  },
];
