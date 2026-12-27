import type { CSSProperties, ReactNode } from 'react';
import type { SpriteRecipe, WeaponDef } from '../game/types';
import { getSpriteSet, spriteURL, weaponIconURL } from '../game/pixel/composer';
import { RARITY_COLOR, RARITY_GLOW } from '../game/pixel/palette';
import { sfx } from '../game/audio/sfx';

export function PxButton({
  children, onClick, variant = 'default', className = '', disabled, style, silent,
}: {
  children: ReactNode; onClick?: () => void; variant?: 'default' | 'primary' | 'gold' | 'danger' | 'ghost';
  className?: string; disabled?: boolean; style?: CSSProperties; silent?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={`px-btn ${variant === 'default' ? '' : 'px-btn-' + variant} ${className}`}
      style={style}
      onClick={() => { sfx.unlock(); if (!silent) sfx.play('ui'); onClick?.(); }}
    >
      {children}
    </button>
  );
}

export function Toggle({ label, sub, value, onChange }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-between gap-3 text-left"
      style={{ touchAction: 'manipulation' }}
      onClick={() => { sfx.unlock(); sfx.play('ui'); onChange(!value); }}
    >
      <span className="min-w-0">
        <span className="t-sm block truncate px-shadow">{label}</span>
        {sub && <span className="t-xs block truncate text-[#8fa6b0]">{sub}</span>}
      </span>
      <span className={`tgl ${value ? 'on' : ''}`} />
    </button>
  );
}

export function WeaponIcon({ def, scale = 3, className = '' }: { def: WeaponDef; scale?: number; className?: string }) {
  return <img className={`pix ${className}`} alt={def.name} src={weaponIconURL(def)} width={24 * scale} height={14 * scale} draggable={false} />;
}

export function SpriteImg({ recipe, k = 3, frame = 0, className = '' }: { recipe: SpriteRecipe; k?: number; frame?: number; className?: string }) {
  const S = getSpriteSet(recipe).S;
  return <img className={`pix ${className}`} alt="" src={spriteURL(recipe, frame)} width={S * k} height={S * k} draggable={false} />;
}

export function Bar({ value, max, color, back = '#1a0f16', h = 8, stripes = false, className = '' }: { value: number; max: number; color: string; back?: string; h?: number; stripes?: boolean; className?: string }) {
  const f = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ height: h, background: back, border: '2px solid #05090c', boxShadow: 'inset 0 0 0 1px #2a3e48' }}>
      <div className={`absolute inset-y-0 left-0 ${stripes ? 'stripes' : ''}`} style={{ width: `${f * 100}%`, background: color }} />
      <div className="absolute inset-x-0 top-0" style={{ height: '30%', background: 'rgba(255,255,255,0.28)' }} />
    </div>
  );
}

export const rarityStyle = (r: string): CSSProperties => ({
  borderColor: RARITY_COLOR[r] ?? '#999',
  boxShadow: `inset 0 0 0 2px #05090c, 0 0 14px ${RARITY_GLOW[r] ?? 'transparent'}, 0 4px 0 #05090c`,
});

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
};

export const ARCH_LABEL: Record<string, string> = {
  bullet: 'BULLET', shotgun: 'SHOTGUN', burst: 'BURST', melee_arc: 'MELEE ARC', boomerang: 'BOOMERANG', laser: 'LASER',
  lob_aoe: 'LOB AOE', chain_lightning: 'CHAIN', orbit: 'ORBIT', mine: 'MINE', flamethrower: 'FLAME', drone_summon: 'DRONES',
};

export function AmmoBadge({ mode }: { mode: 'endless' | 'ammo' | 'heat' }) {
  const c = mode === 'endless' ? '#6dff9a' : mode === 'ammo' ? '#ffe45a' : '#ff8a4a';
  return <span className="px-chip t-xs" style={{ color: c, borderColor: c }}>{mode === 'endless' ? '∞ ENDLESS' : mode === 'ammo' ? '▮ AMMO' : '♨ HEAT'}</span>;
}
