import { useEffect, useRef } from 'react';
import type { LevelCard } from '../game/engine/entities';
import type { WeaponDef } from '../game/types';
import { RARITY_AR, RARITY_COLOR } from '../game/pixel/palette';
import { sfx } from '../game/audio/sfx';
import { AmmoBadge, ARCH_LABEL, WeaponIcon, rarityStyle } from './ui';

interface Props { cards: LevelCard[]; level: number; current: WeaponDef; currentLevel: number; onPick: (c: LevelCard) => void }

const isOverclockCard = (c: LevelCard): boolean => c.type === 'upgrade' && c.line.startsWith('OVERCLOCK');

export default function LevelUpModal({ cards, level, current, currentLevel, onPick }: Props) {
  const t0 = useRef(performance.now());
  useEffect(() => { t0.current = performance.now(); }, [cards]);
  const pick = (c: LevelCard) => {
    if (performance.now() - t0.current < 420) return;
    sfx.unlock(); sfx.play('ui');
    onPick(c);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const i = parseInt(e.key, 10) - 1;
      if (i >= 0 && i < cards.length) pick(cards[i]);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const isArmory = cards.length > 0 && cards.every((c) => c.type === 'swap');

  return (
    <div className="safe-pad absolute inset-0 z-40 flex flex-col items-center justify-center gap-2" style={{ background: isArmory ? 'radial-gradient(circle at 50% 40%, rgba(34,28,8,0.88), rgba(3,6,8,0.95))' : 'radial-gradient(circle at 50% 40%, rgba(10,30,34,0.86), rgba(3,6,8,0.95))', touchAction: 'none' }}>
      <div className="text-center">
        {isArmory ? (
          <>
            <div className="t-xl logo anim-pop" style={{ color: '#7df3ff', textShadow: '0 4px 0 #0b5a72, 0 8px 0 #05090c, 0 0 22px rgba(255,210,74,0.55)' }}>ARMORY DROP!</div>
            <div className="t-sm px-shadow text-[#9fb8c2]">PICK A WEAPON • KEEPS Lv.{currentLevel} <span style={{ color: '#ffd24a' }}>{current.name}</span> • <span style={{ color: '#7df3ff' }}>3–4 DISTINCT WEAPONS</span></div>
            <div className="rtl-box t-xs px-shadow" style={{ color: '#7df3ff' }}>اختر سلاحك • يحتفظ بالمستوى {currentLevel} • استراحة الأسلحة</div>
          </>
        ) : (
          <>
            <div className="t-xl logo anim-pop" style={{ color: '#ffe45a', textShadow: '0 4px 0 #b06a08, 0 8px 0 #05090c' }}>LEVEL UP!</div>
            <div className="t-sm px-shadow text-[#9fb8c2]">LV.{level} • UPGRADE <span style={{ color: '#6dff9a' }}>{current.name}</span> Lv.{currentLevel} <span className="text-[#ffd24a]">OR</span> SWAP IT</div>
          </>
        )}
      </div>
      <div className="flex w-full max-w-[860px] items-stretch justify-center gap-2" style={{ height: 'calc(var(--u) * 62)' }}>
        {cards.map((c, i) => {
          const delay = `${i * 70}ms`;
          if (c.type === 'upgrade') {
            const oc = isOverclockCard(c);
            if (oc) {
              return (
                <button
                  key={'uoc' + c.kind + i} type="button" onClick={() => pick(c)}
                  className="px-panel anim-pop relative flex min-w-0 flex-1 flex-col items-stretch text-center"
                  style={{
                    animationDelay: delay, maxWidth: 210, touchAction: 'manipulation',
                    borderColor: '#ffd24a',
                    background: 'linear-gradient(180deg, #2a1010 0%, #14161c 55%, #0a1115 100%)',
                    boxShadow: '0 0 0 2px rgba(255,59,74,0.55), 0 0 22px rgba(255,210,74,0.45), 0 0 38px rgba(255,59,74,0.3)',
                  }}
                >
                  <div className="t-xs px-shadow flex items-center justify-between px-1.5 py-0.5" style={{ background: 'linear-gradient(90deg,#ffd24a,#ff7a3c 55%,#ff3b4a)', color: '#2a0a04', textShadow: 'none' }}>
                    <span>⚡ OVERCLOCK</span><span className="rtl-box">التطوير الجبار</span>
                  </div>
                  <div className="flex flex-1 flex-col items-center justify-center gap-1 px-1.5 py-1">
                    <div className="relative flex items-center justify-center" style={{ background: '#1a0a0c', border: '2px solid #ff7a3c', padding: 4, boxShadow: 'inset 0 0 12px rgba(255,59,74,0.55)' }}>
                      <WeaponIcon def={current} scale={3} />
                      <span className="absolute -right-2 -top-2 flex items-center justify-center t-md" style={{ width: 'calc(var(--u)*7)', height: 'calc(var(--u)*7)', background: '#ffd24a', color: '#3a0d00', border: '2px solid #ff3b4a', boxShadow: '0 0 10px rgba(255,59,74,0.8)' }}>{c.icon}</span>
                    </div>
                    <div className="t-md px-shadow leading-tight" style={{ color: '#ffd24a', textShadow: '0 0 10px rgba(255,59,74,0.85)' }}>{c.title}</div>
                    <div className="t-xs" style={{ color: '#ff9a7a' }}>{c.line}</div>
                    <div className="t-md flex items-center justify-center gap-1.5 px-shadow">
                      <span className="text-[#ffb49a]">{c.before}</span><span className="text-[#ffe45a]">→</span><span className="text-white" style={{ textShadow: '0 0 8px #ffd24a, 0 0 14px #ff3b4a' }}>{c.after}</span>
                    </div>
                  </div>
                  <div className="t-xs px-shadow truncate py-0.5" style={{ background: '#1a0a0c', color: '#ffd24a' }}>OC.{c.from} → OC.{c.to} • STACKABLE</div>
                  <span className="t-xs absolute left-1 bottom-6 text-[#7a4a3a]">[{i + 1}]</span>
                </button>
              );
            }
            return (
              <button
                key={'u' + c.kind + i} type="button" onClick={() => pick(c)}
                className="px-panel anim-pop relative flex min-w-0 flex-1 flex-col items-stretch text-center"
                style={{ animationDelay: delay, borderColor: '#6dff9a', maxWidth: 210, touchAction: 'manipulation' }}
              >
                <div className="t-xs px-shadow flex items-center justify-between px-1.5 py-0.5" style={{ background: 'linear-gradient(#27d6a4,#14a07a)', color: '#04241c', textShadow: 'none' }}>
                  <span>▲ UPGRADE</span><span className="rtl-box">ترقية</span>
                </div>
                <div className="flex flex-1 flex-col items-center justify-center gap-1 px-1.5 py-1">
                  <div className="relative flex items-center justify-center" style={{ background: '#0a1115', border: '2px solid #2a3e48', padding: 4 }}>
                    <WeaponIcon def={current} scale={3} />
                    <span className="absolute -right-2 -top-2 flex items-center justify-center t-md" style={{ width: 'calc(var(--u)*7)', height: 'calc(var(--u)*7)', background: '#ffe45a', color: '#3a2200', border: '2px solid #05090c' }}>{c.icon}</span>
                  </div>
                  <div className="t-md px-shadow leading-tight" style={{ color: '#6dff9a' }}>{c.title}</div>
                  <div className="t-xs text-[#8fa6b0]">{c.line}</div>
                  <div className="t-md flex items-center justify-center gap-1.5 px-shadow">
                    <span className="text-[#9fb8c2]">{c.before}</span><span className="text-[#ffe45a]">→</span><span className="text-white" style={{ textShadow: '0 0 8px #6dff9a' }}>{c.after}</span>
                  </div>
                </div>
                <div className="t-xs px-shadow truncate py-0.5" style={{ background: '#0a1115', color: '#ffe45a' }}>Lv.{c.from} → Lv.{c.to}</div>
                <span className="t-xs absolute left-1 bottom-6 text-[#4a6470]">[{i + 1}]</span>
              </button>
            );
          }
          const w = c.weapon, rc = RARITY_COLOR[w.rarity];
          return (
            <button
              key={'s' + w.id + i} type="button" onClick={() => pick(c)}
              className="px-panel anim-pop relative flex min-w-0 flex-1 flex-col items-stretch text-center"
              style={{
                animationDelay: delay, maxWidth: 210, touchAction: 'manipulation', ...rarityStyle(w.rarity),
                ...(isArmory ? { boxShadow: `0 0 0 2px rgba(255,210,74,0.4), 0 0 18px ${rc}66` } : {}),
              }}
            >
              <div className="t-xs px-shadow flex items-center justify-between px-1.5 py-0.5" style={{ background: isArmory ? `linear-gradient(90deg,#ffd24a,${rc})` : rc, color: '#0a0a12', textShadow: 'none' }}>
                <span>{isArmory ? '⇄ PICK' : '⇄ SWAP'}</span><span className="rtl-box">{isArmory ? 'اختيار' : 'تبديل'}</span>
              </div>
              <div className="flex flex-1 flex-col items-center justify-center gap-0.5 px-1.5 py-1">
                <div className="flex items-center justify-center" style={{ background: '#0a1115', border: `2px solid ${rc}`, padding: 4 }}>
                  <WeaponIcon def={w} scale={3} />
                </div>
                <div className="t-sm px-shadow w-full truncate" style={{ color: rc }}>{w.name}</div>
                <div className="rtl-box t-xs w-full truncate text-[#cfe0e6]" dir="rtl">{w.nameAr}</div>
                <div className="flex flex-wrap items-center justify-center gap-1">
                  <span className="px-chip t-xs" style={{ color: '#ff9a9a' }}>DMG {Math.round(w.damage * (w.pellets ?? 1) * (w.burst ?? 1))}</span>
                  <AmmoBadge mode={w.ammoMode} />
                </div>
                <div className="t-xs text-[#8fa6b0]">{ARCH_LABEL[w.archetype]} • <span style={{ color: rc }}>{w.rarity.toUpperCase()} {RARITY_AR[w.rarity]}</span></div>
                <div className="rtl-box t-xs w-full truncate" dir="rtl" style={{ color: '#9fe8ff' }}>{w.tagAr}</div>
              </div>
              <div className="t-xs px-shadow truncate py-0.5" style={{ background: '#0a1115', color: '#ffe45a' }}>
                {isArmory ? `KEEPS Lv.${c.newLevel} • ARMORY DROP` : `NEW Lv.${c.newLevel} • REPLACES ${current.name.split(' ')[0].toUpperCase()}`}
              </div>
              <span className="t-xs absolute left-1 bottom-6 text-[#4a6470]">[{i + 1}]</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
