import type { HeroDef } from '../../types';

export const HEROES: HeroDef[] = [
  // 1 — Pyromancer · nova_blast
  {
    id: 'h3_pyro_adept', name: 'Pyro Adept', nameAr: 'ساحر اللهب',
    descAr: 'يحرق أعداءه بنار قرمزية لا تنطفئ.',
    sprite: { shape: 'humanoid', primary: '#E8261C', secondary: '#7A0F12', accent: '#FFB02E', glow: '#FF6A1A', scale: 0.96, hat: 'wizard', weaponStyle: 'arcane' },
    unlockCost: 300, stats: { hp: 90, speed: 102, magnet: 46 }, startWeapon: 'w0_solar',
    passive: { name: 'Ember Heart', nameAr: 'قلب الجمر', descAr: 'ضرر وفرصة حرجة أعلى.', mods: { dmg: 0.12, crit: 0.04 } },
    ability: { archetype: 'nova_blast', name: 'Flame Nova', nameAr: 'انفجار اللهب', cooldown: 11, power: 70, radius: 90 },
  },
  // 2 — Frost mage · time_slow
  {
    id: 'h3_frost_witch', name: 'Frost Witch', nameAr: 'ساحرة الصقيع',
    descAr: 'برد قارس يجمّد الزمن والأعداء.',
    sprite: { shape: 'humanoid', primary: '#37D5F2', secondary: '#1B5E9E', accent: '#EAFBFF', glow: '#7DF3FF', scale: 0.97, hat: 'hood', weaponStyle: 'arcane' },
    unlockCost: 400, stats: { hp: 95, speed: 100, magnet: 48 }, startWeapon: 'w0_cryo',
    passive: { name: 'Glacial Mind', nameAr: 'عقل جليدي', descAr: 'قدرة أسرع ودرع إضافي.', mods: { abilityCd: 0.12, armor: 0.06 } },
    ability: { archetype: 'time_slow', name: 'Time Freeze', nameAr: 'تجميد الزمن', cooldown: 18, power: 0.55, duration: 4, radius: 150 },
  },
  // 3 — Storm caller · meteor_rain
  {
    id: 'h3_storm_caller', name: 'Storm Caller', nameAr: 'مستدعي العاصفة',
    descAr: 'ينادي الصواعق من قلب السحاب.',
    sprite: { shape: 'humanoid', primary: '#8A3BFF', secondary: '#3B1B8F', accent: '#FFE93B', glow: '#C9A6FF', scale: 1.0, hat: 'wizard', cloak: '#2A1466', weaponStyle: 'arcane' },
    unlockCost: 550, stats: { hp: 90, speed: 108 }, startWeapon: 'w0_tesla',
    passive: { name: 'Static Charge', nameAr: 'شحنة ساكنة', descAr: 'إطلاق أسرع وحركة أخف.', mods: { rate: 0.12, speed: 0.08 } },
    ability: { archetype: 'meteor_rain', name: 'Thunderfall', nameAr: 'سقوط الصواعق', cooldown: 22, power: 45, radius: 50, count: 7 },
  },
  // 4 — Venom alchemist · turret
  {
    id: 'h3_venom_alchemist', name: 'Venom Alchemist', nameAr: 'خيميائي السم',
    descAr: 'قوارير سامة وأبراج تنفث الموت.',
    sprite: { shape: 'humanoid', primary: '#22C55E', secondary: '#0F5132', accent: '#C6FF3B', glow: '#7CFF4A', scale: 0.98, hat: 'visor', weaponStyle: 'tech' },
    unlockCost: 700, stats: { hp: 95, speed: 104 }, startWeapon: 'w0_pump',
    passive: { name: 'Toxic Trade', nameAr: 'تجارة سامة', descAr: 'ضرر أعلى وعملات أكثر.', mods: { dmg: 0.1, coin: 0.15 } },
    ability: { archetype: 'turret', name: 'Toxin Turret', nameAr: 'برج السم', cooldown: 16, power: 12, duration: 10, count: 1 },
  },
  // 5 — Necromancer · decoy
  {
    id: 'h3_necromancer', name: 'Necromancer', nameAr: 'سيد الأموات',
    descAr: 'يوقظ العظام لتقاتل نيابةً عنه.',
    sprite: { shape: 'humanoid', primary: '#E9E4D0', secondary: '#3A2A55', accent: '#7CFFB0', glow: '#5CFFA0', scale: 1.02, hat: 'hood', cloak: '#1E1330', weaponStyle: 'arcane' },
    unlockCost: 850, stats: { hp: 100, speed: 98 }, startWeapon: 'w0_razor',
    passive: { name: 'Grave Harvest', nameAr: 'حصاد القبور', descAr: 'خبرة أكبر وتجدد بطيء للصحة.', mods: { xp: 0.12, regen: 0.5 } },
    ability: { archetype: 'decoy', name: 'Bone Servant', nameAr: 'خادم العظام', cooldown: 14, power: 90, duration: 7, count: 1 },
  },
  // 6 — Shadow warlock · dash
  {
    id: 'h3_shadow_warlock', name: 'Shadow Warlock', nameAr: 'ساحر الظلال',
    descAr: 'يتلاشى في العتمة ويضرب من الخلف.',
    sprite: { shape: 'humanoid', primary: '#C026D3', secondary: '#2B0B3A', accent: '#FF7AF5', glow: '#E040FB', scale: 1.06, hat: 'horns', cloak: '#12051C', aura: '#7A12A0', weaponStyle: 'arcane' },
    unlockCost: 1000, stats: { hp: 90, speed: 106 }, startWeapon: 'w0_rail',
    passive: { name: 'Dark Pact', nameAr: 'عهد الظلام', descAr: 'حرجية أعلى واندفاع أسرع.', mods: { crit: 0.08, dashCd: 0.15 } },
    ability: { archetype: 'dash', name: 'Shadow Step', nameAr: 'خطوة الظل', cooldown: 6, power: 25, duration: 0.25 },
  },
  // 7 — Druid · heal
  {
    id: 'h3_grove_druid', name: 'Grove Druid', nameAr: 'كاهن الغابة',
    descAr: 'قوة الطبيعة تشفي وتحمي.',
    sprite: { shape: 'humanoid', primary: '#4CAF3A', secondary: '#6B4423', accent: '#F4D35E', glow: '#9BEA5A', scale: 1.04, hat: 'hood', weaponStyle: 'hands' },
    unlockCost: 1150, stats: { hp: 105, speed: 98, magnet: 52 }, startWeapon: 'w0_pistol',
    passive: { name: 'Wild Growth', nameAr: 'نمو بري', descAr: 'تجدد للصحة وصحة أعلى.', mods: { regen: 1, hp: 0.12 } },
    ability: { archetype: 'heal', name: 'Verdant Bloom', nameAr: 'إزهار الحياة', cooldown: 22, power: 0.3 },
  },
  // 8 — Solar cleric · shield
  {
    id: 'h3_sun_cleric', name: 'Sun Cleric', nameAr: 'كاهن الشمس',
    descAr: 'نور مقدس يصدّ كل الضربات.',
    sprite: { shape: 'humanoid', primary: '#FFF4D6', secondary: '#E0A81E', accent: '#FFD23F', glow: '#FFE27A', scale: 1.05, hat: 'crown', cloak: '#C9871A', weaponStyle: 'arcane' },
    unlockCost: 1300, stats: { hp: 110, speed: 96 }, startWeapon: 'w0_solar',
    passive: { name: 'Radiance', nameAr: 'إشراق', descAr: 'صحة أعلى وقدرة أسرع.', mods: { hp: 0.1, abilityCd: 0.1 } },
    ability: { archetype: 'shield', name: 'Solar Aegis', nameAr: 'درع الشمس', cooldown: 16, power: 90, duration: 6 },
  },
  // 9 — Blood mage · rage_buff
  {
    id: 'h3_blood_mage', name: 'Blood Mage', nameAr: 'ساحر الدم',
    descAr: 'يستمد قوته من الدماء المسفوكة.',
    sprite: { shape: 'humanoid', primary: '#B3122E', secondary: '#3D0710', accent: '#FF4D6D', glow: '#FF1744', scale: 1.0, hat: 'horns', weaponStyle: 'arcane' },
    unlockCost: 1450, stats: { hp: 100, speed: 102 }, startWeapon: 'w0_razor',
    passive: { name: 'Crimson Thirst', nameAr: 'عطش قرمزي', descAr: 'ضرر عالٍ وتجدد للصحة.', mods: { dmg: 0.14, regen: 0.6 } },
    ability: { archetype: 'rage_buff', name: 'Blood Frenzy', nameAr: 'هيجان الدم', cooldown: 16, power: 0.4, duration: 6 },
  },
  // 10 — Sand mystic · dash
  {
    id: 'h3_dune_mystic', name: 'Dune Mystic', nameAr: 'عرّاف الكثبان',
    descAr: 'ريح الصحراء تحمله كالسراب.',
    sprite: { shape: 'humanoid', primary: '#E8A83A', secondary: '#8C4A1C', accent: '#FFF0B0', glow: '#FFC857', scale: 0.99, hat: 'headband', weaponStyle: 'hands' },
    unlockCost: 1600, stats: { hp: 92, speed: 112 }, startWeapon: 'w0_katana',
    passive: { name: 'Desert Wind', nameAr: 'ريح الصحراء', descAr: 'سرعة أعلى وغنائم أكثر.', mods: { speed: 0.1, coin: 0.12, dashCd: 0.12 } },
    ability: { archetype: 'dash', name: 'Sand Step', nameAr: 'عبور الرمال', cooldown: 7, power: 18, duration: 0.3 },
  },
  // 11 — Crystal sage · shield
  {
    id: 'h3_crystal_sage', name: 'Crystal Sage', nameAr: 'حكيم البلّور',
    descAr: 'أوجه بلورية تعكس الأذى.',
    sprite: { shape: 'humanoid', primary: '#E0F7FF', secondary: '#5B7CFA', accent: '#FF6AD5', glow: '#9CF0FF', scale: 1.08, hat: 'helmet', weaponStyle: 'arcane' },
    unlockCost: 1750, stats: { hp: 108, speed: 96 }, startWeapon: 'w0_pulse',
    passive: { name: 'Facet Armor', nameAr: 'درع الأوجه', descAr: 'حماية أعلى وخبرة أكبر.', mods: { armor: 0.1, xp: 0.12 } },
    ability: { archetype: 'shield', name: 'Prism Barrier', nameAr: 'حاجز المنشور', cooldown: 17, power: 110, duration: 6 },
  },
  // 12 — Gravity / void weaver (arcane eye) · magnet_xp
  {
    id: 'h3_void_weaver', name: 'Void Weaver', nameAr: 'ناسج الفراغ',
    descAr: 'عين تلتهم الضوء وتجذب كل شيء.',
    sprite: { shape: 'eyeball', primary: '#D81B9B', secondary: '#1A0B2E', accent: '#F3E5FF', glow: '#FF3DD1', scale: 1.1 },
    unlockCost: 1900, stats: { hp: 90, speed: 96, magnet: 62 }, startWeapon: 'w0_rail',
    passive: { name: 'Event Horizon', nameAr: 'أفق الحدث', descAr: 'مدى جذب أكبر وخبرة أكثر.', mods: { magnet: 0.3, xp: 0.1 } },
    ability: { archetype: 'magnet_xp', name: 'Singularity', nameAr: 'نقطة التفرد', cooldown: 15, power: 1, radius: 500 },
  },
  // 13 — Star astrologer · magnet_xp
  {
    id: 'h3_star_astrologer', name: 'Star Astrologer', nameAr: 'منجّم النجوم',
    descAr: 'يقرأ النجوم فيجذب الحظ إليه.',
    sprite: { shape: 'humanoid', primary: '#2A2D8F', secondary: '#0B0F3D', accent: '#FFD84D', glow: '#8FA3FF', scale: 1.09, hat: 'wizard', cloak: '#14185E', aura: '#3F4BD8', weaponStyle: 'arcane' },
    unlockCost: 2050, stats: { hp: 95, speed: 100, magnet: 56 }, startWeapon: 'w0_pulse',
    passive: { name: 'Fortune Stars', nameAr: 'نجوم الحظ', descAr: 'حرجية وخبرة أعلى.', mods: { crit: 0.06, xp: 0.15 } },
    ability: { archetype: 'magnet_xp', name: 'Stardust Pull', nameAr: 'سحب الغبار النجمي', cooldown: 14, power: 1, radius: 450 },
  },
  // 14 — Rune scholar · turret
  {
    id: 'h3_rune_scholar', name: 'Rune Scholar', nameAr: 'عالم الرونات',
    descAr: 'نقوش قديمة تنبض بالقوة.',
    sprite: { shape: 'humanoid', primary: '#1FA8A0', secondary: '#26324D', accent: '#FF9F1C', glow: '#FFB84D', scale: 0.95, hat: 'none', weaponStyle: 'tech' },
    unlockCost: 2200, stats: { hp: 92, speed: 100 }, startWeapon: 'w0_tesla',
    passive: { name: 'Glyph Memory', nameAr: 'ذاكرة النقوش', descAr: 'قدرة أسرع وإطلاق أسرع.', mods: { abilityCd: 0.15, rate: 0.08 } },
    ability: { archetype: 'turret', name: 'Rune Totem', nameAr: 'طوطم الرونات', cooldown: 15, power: 14, duration: 10, count: 1 },
  },
  // 15 — Plague doctor · time_slow
  {
    id: 'h3_plague_doctor', name: 'Plague Doctor', nameAr: 'طبيب الطاعون',
    descAr: 'ضباب الوباء يُبطئ كل من يقترب.',
    sprite: { shape: 'humanoid', primary: '#7C8F1A', secondary: '#1B1B1B', accent: '#D4FF3B', glow: '#B6E02B', scale: 1.01, hat: 'cap', weaponStyle: 'tech' },
    unlockCost: 2400, stats: { hp: 105, speed: 98 }, startWeapon: 'w0_grenade',
    passive: { name: 'Immune Mask', nameAr: 'قناع المناعة', descAr: 'ضرر وصحة ودرع أعلى.', mods: { dmg: 0.08, hp: 0.1, armor: 0.04 } },
    ability: { archetype: 'time_slow', name: 'Miasma Fog', nameAr: 'ضباب الوباء', cooldown: 18, power: 0.45, duration: 5, radius: 130 },
  },
  // 16 — Thunder monk · rage_buff
  {
    id: 'h3_thunder_monk', name: 'Thunder Monk', nameAr: 'راهب الرعد',
    descAr: 'قبضات تقدح بالبرق والغضب.',
    sprite: { shape: 'humanoid', primary: '#FF8A1F', secondary: '#5A2A0A', accent: '#FFF23B', glow: '#FFD93B', scale: 1.0, hat: 'headband', weaponStyle: 'hands' },
    unlockCost: 2550, stats: { hp: 100, speed: 108 }, startWeapon: 'w0_tesla',
    passive: { name: 'Inner Storm', nameAr: 'عاصفة داخلية', descAr: 'إطلاق أسرع وحركة أخف.', mods: { rate: 0.14, speed: 0.1 } },
    ability: { archetype: 'rage_buff', name: 'Thunder Fist', nameAr: 'قبضة الرعد', cooldown: 15, power: 0.45, duration: 5 },
  },
  // 17 — Magma shaman · nova_blast
  {
    id: 'h3_magma_shaman', name: 'Magma Shaman', nameAr: 'شامان الحمم',
    descAr: 'جلد منصهر وغضب بركاني.',
    sprite: { shape: 'humanoid', primary: '#FF5A12', secondary: '#2A1008', accent: '#FFC24A', glow: '#FF7B24', scale: 1.07, hat: 'helmet', cloak: '#3A140A', aura: '#FF4A0F', weaponStyle: 'hands' },
    unlockCost: 2700, stats: { hp: 115, speed: 94 }, startWeapon: 'w0_grenade',
    passive: { name: 'Molten Skin', nameAr: 'جلد منصهر', descAr: 'ضرر ودرع وصحة أعلى.', mods: { dmg: 0.1, armor: 0.08, hp: 0.08 } },
    ability: { archetype: 'nova_blast', name: 'Eruption', nameAr: 'ثوران البركان', cooldown: 13, power: 95, radius: 110 },
  },
  // 18 — Mirage illusionist · decoy
  {
    id: 'h3_mirage_illusionist', name: 'Mirage Illusionist', nameAr: 'واهم السراب',
    descAr: 'أوهام متعددة تُربك العدو.',
    sprite: { shape: 'humanoid', primary: '#19D3C5', secondary: '#C2185B', accent: '#FFE6A7', glow: '#5CF2E6', scale: 0.94, hat: 'none', cloak: '#7B1FA2', weaponStyle: 'arcane' },
    unlockCost: 2850, stats: { hp: 88, speed: 110 }, startWeapon: 'w0_razor',
    passive: { name: 'Haze', nameAr: 'ضباب الوهم', descAr: 'حركة أسرع واندفاع أقصر وحرجية.', mods: { speed: 0.1, dashCd: 0.15, crit: 0.04 } },
    ability: { archetype: 'decoy', name: 'Mirror Image', nameAr: 'صور السراب', cooldown: 13, power: 70, duration: 6, count: 2 },
  },
  // 19 — Spectral medium (ghost) · heal
  {
    id: 'h3_spectral_medium', name: 'Spectral Medium', nameAr: 'وسيط الأرواح',
    descAr: 'روح هائمة تشفي من تحالف معها.',
    sprite: { shape: 'ghost', primary: '#BFEFFF', secondary: '#6C8CFF', accent: '#FFFFFF', glow: '#8FF0FF', scale: 1.03 },
    unlockCost: 3000, stats: { hp: 100, speed: 104, magnet: 54 }, startWeapon: 'w0_cryo',
    passive: { name: 'Spirit Link', nameAr: 'رابط الروح', descAr: 'تجدد وخبرة وجذب أعلى.', mods: { regen: 0.8, xp: 0.12, magnet: 0.15 } },
    ability: { archetype: 'heal', name: 'Soul Mend', nameAr: 'شفاء الروح', cooldown: 20, power: 0.4 },
  },
  // 20 — Archmage · meteor_rain
  {
    id: 'h3_astral_archmage', name: 'Astral Archmage', nameAr: 'سيّد السحر الأعلى',
    descAr: 'يسخّر النجوم ويُمطر الكون ناراً.',
    sprite: { shape: 'humanoid', primary: '#7C4DFF', secondary: '#1A0F4D', accent: '#FFD700', glow: '#B388FF', scale: 1.14, hat: 'wizard', cloak: '#4A148C', aura: '#00E5FF', weaponStyle: 'arcane' },
    unlockCost: 3200, stats: { hp: 110, speed: 100, magnet: 54 }, startWeapon: 'w0_rail',
    passive: { name: 'Arcane Mastery', nameAr: 'إتقان الأرقان', descAr: 'ضرر وإطلاق وقدرة وخبرة أفضل.', mods: { dmg: 0.1, rate: 0.06, abilityCd: 0.1, xp: 0.08 } },
    ability: { archetype: 'meteor_rain', name: 'Astral Cataclysm', nameAr: 'كارثة النجوم', cooldown: 26, power: 70, radius: 60, count: 10 },
  },
];
