import type { WeaponDef } from '../../types';

// The complete gameplay weapon pack.  No other weapon pack should be imported
// by autoLoader.ts after this file is installed.
export const STARTER_WEAPON_ID = 'w_m1911';
export const FALLBACK_WEAPON_ID = 'w_mini_smg';

export const WEAPONS: WeaponDef[] = [
  {
    id: 'w_m1911', name: 'Tactical .45', nameAr: 'مسدس تكتيكي',
    descAr: 'مسدس سريع وموثوق للبدء، بذخيرة لا تنتهي ودقة متوازنة.',
    tagAr: 'بدء سريع وموثوق', rarity: 'common', archetype: 'bullet', shape: 'pistol', ammoMode: 'endless',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 10, fireRate: 4.8, speed: 360, range: 260, spread: 2,
    crit: 0.06, critMult: 1.8, knock: 18, minLevel: 1, weight: 1,
  },
  {
    id: 'w_p08', name: 'Toggle Pistol', nameAr: 'مسدس كلاسيكي',
    descAr: 'مسدس دقيق بضربات حرجة عالية وإيقاع هادئ وثابت.',
    tagAr: 'دقة وحرج عالٍ', rarity: 'rare', archetype: 'bullet', shape: 'pistol', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 15, fireRate: 3.4, speed: 420, range: 300, spread: 1,
    mag: 8, reload: 1.1, crit: 0.22, critMult: 2.2, knock: 20, minLevel: 1, weight: 0.9,
  },
  {
    id: 'w_revolver', name: 'Heavy Revolver', nameAr: 'ريفولفر ثقيل',
    descAr: 'طلقات ثقيلة وقوية مع دفع واضح عند الإصابة.',
    tagAr: 'ضربة ثقيلة ودفع', rarity: 'rare', archetype: 'bullet', shape: 'revolver', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 38, fireRate: 1.55, speed: 390, range: 280, spread: 2, pierce: 1,
    mag: 6, reload: 1.65, crit: 0.16, critMult: 2.1, knock: 65, minLevel: 2, weight: 0.8,
  },
  {
    id: 'w_mini_smg', name: 'Mini SMG', nameAr: 'رشاش مصغّر',
    descAr: 'رشاش سريع وخفيف للقتال القريب والمدى القصير.',
    tagAr: 'سرعة وحركة قريبة', rarity: 'common', archetype: 'bullet', shape: 'smg', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 6, fireRate: 12, speed: 340, range: 190, spread: 10,
    mag: 32, reload: 1.35, crit: 0.05, critMult: 1.6, knock: 8, minLevel: 1, weight: 1.2,
  },
  {
    id: 'w_g36c', name: 'Compact Carbine', nameAr: 'كاربين قصير',
    descAr: 'كاربين خفيف يجمع سرعة النيران مع مدى متوسط.',
    tagAr: 'كاربين سريع ومتوازن', rarity: 'common', archetype: 'bullet', shape: 'rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 11, fireRate: 7.2, speed: 390, range: 245, spread: 5,
    mag: 24, reload: 1.55, crit: 0.08, critMult: 1.8, knock: 12, minLevel: 1, weight: 1.1,
  },
  {
    id: 'w_g36_std', name: 'Tactical Rifle', nameAr: 'بندقية هجومية',
    descAr: 'بندقية آلية مستقرة بمخزن متوسط ودقة جيدة للمدى المتوسط.',
    tagAr: 'نيران آلية مستقرة', rarity: 'rare', archetype: 'bullet', shape: 'rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 15, fireRate: 5.8, speed: 420, range: 290, spread: 3.5,
    mag: 30, reload: 1.8, crit: 0.1, critMult: 1.9, knock: 16, minLevel: 2, weight: 1,
  },
  {
    id: 'w_bullpup_carry', name: 'Bullpup L-Series', nameAr: 'بولباب قياسي',
    descAr: 'هيكل مدمج ومخزن خلفي مع نيران دقيقة وسريعة.',
    tagAr: 'مدمج ودقة متوسطة', rarity: 'rare', archetype: 'bullet', shape: 'rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 14, fireRate: 6.4, speed: 410, range: 275, spread: 4,
    mag: 28, reload: 1.7, crit: 0.09, critMult: 1.9, knock: 14, minLevel: 3, weight: 0.95,
  },
  {
    id: 'w_aug', name: 'Scoped Bullpup', nameAr: 'بولباب بمنظار',
    descAr: 'رشقات ثلاثية دقيقة بمدٍ طويل وانتشار منخفض.',
    tagAr: 'رشقات دقيقة بعيدة', rarity: 'rare', archetype: 'burst', shape: 'burst_rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 10, fireRate: 2.4, burst: 3, speed: 450, range: 320, spread: 1.2,
    mag: 30, reload: 1.65, crit: 0.12, critMult: 2, knock: 10, minLevel: 3, weight: 0.9,
  },
  {
    id: 'w_ak_tactical', name: 'Modern AK', nameAr: 'بندقية مطوّرة',
    descAr: 'بندقية قوية بانتشار أوسع وضرر أعلى لكل طلقة.',
    tagAr: 'ضرر عالٍ وانتشار واسع', rarity: 'epic', archetype: 'bullet', shape: 'rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 22, fireRate: 5.2, speed: 400, range: 285, spread: 9,
    mag: 30, reload: 2, crit: 0.08, critMult: 1.9, knock: 28, minLevel: 4, weight: 0.75,
  },
  {
    id: 'w_m16_wood', name: 'Classic M-Rifle', nameAr: 'بندقية كلاسيكية',
    descAr: 'رشقات كلاسيكية سريعة ودقيقة بمدٍ طويل ونيران آلية.',
    tagAr: 'رشقات طويلة دقيقة', rarity: 'epic', archetype: 'burst', shape: 'burst_rifle', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 13, fireRate: 2.8, burst: 3, speed: 480, range: 360, spread: 1.5,
    mag: 30, reload: 1.9, crit: 0.14, critMult: 2, knock: 16, minLevel: 4, weight: 0.8,
  },
  {
    id: 'w_g36_gl', name: 'Assault GL', nameAr: 'بندقية بقذائف',
    descAr: 'نيران بندقية سريعة مع انفجار صغير في منطقة الإصابة.',
    tagAr: 'رصاص بانفجار موضعي', rarity: 'epic', archetype: 'bullet', shape: 'grenade_launcher', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 12, fireRate: 5.5, speed: 370, range: 270, spread: 4, radius: 42,
    mag: 24, reload: 2, crit: 0.07, critMult: 1.8, knock: 32, minLevel: 5, weight: 0.65,
  },
  {
    id: 'w_wood_marksman', name: 'Wood Marksman', nameAr: 'قناصة خشب',
    descAr: 'طلقة بعيدة قوية تخترق هدفين مع دقة عالية.',
    tagAr: 'اختراق 2 ودقة', rarity: 'epic', archetype: 'bullet', shape: 'sniper', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 48, fireRate: 1.35, speed: 560, range: 390, spread: 0.8, pierce: 2,
    mag: 8, reload: 2.1, crit: 0.22, critMult: 2.2, knock: 42, minLevel: 5, weight: 0.6,
  },
  {
    id: 'w_dmr_wood', name: 'Suppressed DMR', nameAr: 'قناصة كاتمة',
    descAr: 'قنص كاتم بضربة ثقيلة واختراق ثلاثة أهداف.',
    tagAr: 'اختراق 3 وضربة ثقيلة', rarity: 'legendary', archetype: 'bullet', shape: 'sniper', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 72, fireRate: 0.95, speed: 650, range: 450, spread: 0.35, pierce: 3,
    mag: 6, reload: 2.35, crit: 0.28, critMult: 2.4, knock: 58, minLevel: 6, weight: 0.45,
  },
  {
    id: 'w_tactical_sniper', name: 'Recon Sniper', nameAr: 'قناصة استطلاع',
    descAr: 'طلقة استطلاع بعيدة المدى تخترق أربعة أهداف بدقة شبه مستقيمة.',
    tagAr: 'اختراق 4 ومدى استطلاع', rarity: 'legendary', archetype: 'bullet', shape: 'sniper', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#c47830',
    damage: 110, fireRate: 0.68, speed: 720, range: 500, spread: 0.15, pierce: 4,
    mag: 5, reload: 2.6, crit: 0.34, critMult: 2.6, knock: 75, minLevel: 8, weight: 0.3,
  },
  {
    id: 'w_msr_sniper', name: 'Heavy Bolt Sniper', nameAr: 'قناصة ثقيلة',
    descAr: 'أقوى طلقة في الحزمة تخترق ستة أهداف مع ارتداد محسوس.',
    tagAr: 'اختراق 6 وأقوى قنص', rarity: 'mythic', archetype: 'bullet', shape: 'sniper', ammoMode: 'ammo',
    look: { primary: '#586a78', secondary: '#222c38', accent: '#a86022' }, color: '#8fa0ab',
    damage: 170, fireRate: 0.48, speed: 820, range: 560, spread: 0, pierce: 6,
    mag: 4, reload: 3, crit: 0.42, critMult: 2.8, knock: 100, minLevel: 10, weight: 0.18,
  },
];

export const TACTICAL_WEAPON_IDS: readonly string[] = WEAPONS.map((weapon) => weapon.id);

export function getTacticalWeapon(id: string | null | undefined): WeaponDef | undefined {
  if (!id) return undefined;
  return WEAPONS.find((weapon) => weapon.id === id);
}

/** Canonical starter used by Engine, heroes, rivals, and save migration. */
export function starterTacticalWeapon(): WeaponDef {
  const starter = getTacticalWeapon(STARTER_WEAPON_ID) ?? getTacticalWeapon(FALLBACK_WEAPON_ID);
  if (!starter) throw new Error('The tactical weapon pack did not load.');
  return starter;
}

/** Missing/removed IDs always resolve to a valid weapon in this pack. */
export function resolveTacticalWeaponId(id: string | null | undefined): string {
  return id && getTacticalWeapon(id) ? id : STARTER_WEAPON_ID;
}
