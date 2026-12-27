import type { HudSnapshot } from '../game/engine/entities';
import { RARITY_COLOR } from '../game/pixel/palette';
import { Bar, WeaponIcon, fmtTime } from './ui';

const TOAST_COL: Record<string, string> = { swap: '#ffd24a', boss: '#ff4f6d', warn: '#ff9a3a', upgrade: '#6dff9a', info: '#2ff0c0' };

export default function GameHud({ hud, onPause }: { hud: HudSnapshot; onPause: () => void }) {
  const w = hud.weapon, rc = RARITY_COLOR[w.def.rarity] ?? '#fff';
  const hpf = hud.hp / hud.maxHp;
  const heatCol = w.heat > 0.8 ? '#ff4a3a' : w.heat > 0.5 ? '#ff9a3a' : '#ffd24a';
  const toast = hud.toast;
  return (
    <div
      className="safe-pad pointer-events-none absolute inset-0 z-30 flex flex-col justify-between"
      style={{ paddingTop: 'max(calc(var(--u) * 0.8), env(safe-area-inset-top))' }}
    >
      <div className="flex items-start justify-between gap-2">
        {/* top-left: HP / shield / XP / stats */}
        <div className="px-panel-flat p-1" style={{ width: 'calc(var(--u) * 52)' }}>
          <div className="relative">
            <Bar value={hud.hp} max={hud.maxHp} h={13} color={hpf > 0.35 ? 'linear-gradient(#ff6a7a,#d02a44)' : 'linear-gradient(#ff3a3a,#a00e24)'} className={hpf <= 0.3 ? 'anim-blink' : ''} />
            <div className="t-xs px-shadow absolute inset-0 flex items-center justify-center text-white">♥ {Math.ceil(hud.hp)}/{Math.round(hud.maxHp)}</div>
          </div>
          {hud.shield > 0 && (
            <div className="relative mt-0.5">
              <Bar value={hud.shield} max={Math.max(hud.maxShield, hud.shield)} h={9} color="linear-gradient(#8fd4ff,#3a8aff)" />
              <div className="t-xs px-shadow absolute inset-0 flex items-center justify-center text-white" style={{ fontSize: '0.7em' }}>◈ {Math.ceil(hud.shield)}</div>
            </div>
          )}
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="t-xs px-shadow text-[#ffe45a]">LV.{hud.level}</span>
            <Bar value={hud.xp} max={hud.xpNeed} h={8} color="linear-gradient(#7affc0,#14c08a)" className="flex-1" />
          </div>
          <div className="t-xs mt-0.5 flex items-center justify-between text-[#cfe0e6]">
            <span className="flex items-center gap-1"><i style={{ width: 8, height: 8, background: '#ffd24a', display: 'inline-block', boxShadow: '0 0 0 1px #05090c' }} />{hud.coins}</span>
            <span>☠ {hud.kills}</span>
            <span>⏱ {fmtTime(hud.time)}</span>
          </div>
        </div>

        {/* top-center: boss bar */}
        <div className="absolute left-1/2 -translate-x-1/2" style={{ top: 'max(calc(var(--u) * 0.8), env(safe-area-inset-top))', width: 'calc(var(--u) * 56)' }}>
          {hud.boss && (
            <div className="px-panel-flat p-1" style={{ borderColor: hud.boss.phase2 ? '#ff4f6d' : undefined }}>
              <div className="t-xs flex items-center justify-between">
                <span className="px-shadow" style={{ color: hud.boss.phase2 ? '#ff4f6d' : '#ffd0d4' }}>☠ {hud.boss.name.toUpperCase()}{hud.boss.phase2 ? ' • ENRAGED' : ''}</span>
                <span className="rtl-box text-[#cfe0e6]" dir="rtl">{hud.boss.nameAr}</span>
              </div>
              <Bar value={hud.boss.hp} max={hud.boss.max} h={11} color={hud.boss.phase2 ? 'linear-gradient(#ff5a3a,#a0101a)' : 'linear-gradient(#ff6a7a,#c0243e)'} stripes={hud.boss.phase2} />
            </div>
          )}
          {toast && (
            <div key={toast.id} className="anim-toast mt-2 text-center" style={{ marginTop: hud.boss ? 'calc(var(--u) * 1.5)' : 0 }}>
              <div className="t-lg px-shadow" style={{ color: TOAST_COL[toast.kind] ?? '#fff', textShadow: '3px 3px 0 #05090c' }}>{toast.text}</div>
              {toast.sub && <div className="t-sm rtl-box px-shadow text-[#e8f1f4]" dir="auto">{toast.sub}</div>}
            </div>
          )}
        </div>

        {/* top-right: weapon/ammo flush at top beside pause */}
        <div className="flex shrink-0 items-start gap-1.5">
          <div className="px-panel-flat p-1" style={{ width: 'calc(var(--u) * 38)', borderColor: rc }}>
            <div className="flex items-center gap-1.5">
              <div className="flex shrink-0 items-center justify-center" style={{ background: '#0a1115', border: `2px solid ${rc}`, padding: 1 }}>
                <WeaponIcon def={w.def} scale={2} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="t-xs truncate px-shadow" style={{ color: rc }}>{w.def.name}</div>
                <div className="flex items-center gap-1">
                  <span className="t-xs" style={{ background: '#05090c', color: '#ffe45a', padding: '0 4px', border: '1px solid #ffe45a55' }}>Lv.{w.level}</span>
                  <span className="t-xs text-[#8fa6b0]">{w.mode === 'endless' ? '∞' : w.mode === 'ammo' ? 'AMMO' : 'HEAT'}</span>
                </div>
              </div>
            </div>
            <div className="relative mt-0.5">
              {w.mode === 'endless' && <Bar value={1} max={1} h={10} color="linear-gradient(#7affc0,#14a07a)" stripes />}
              {w.mode === 'ammo' && (w.reload >= 0
                ? <Bar value={w.reload} max={1} h={10} color="linear-gradient(#ffe45a,#e69a1c)" stripes />
                : <Bar value={w.ammo} max={Math.max(1, w.mag)} h={10} color="linear-gradient(#ffe45a,#e8a020)" />)}
              {w.mode === 'heat' && <Bar value={w.heat} max={1} h={10} color={w.overheat ? 'linear-gradient(#ff5a3a,#a00e24)' : `linear-gradient(${heatCol},#c0501a)`} stripes={w.overheat} />}
              <div className={`t-xs px-shadow absolute inset-0 flex items-center justify-center text-white ${w.overheat ? 'anim-blink' : ''}`} style={{ fontSize: '0.72em' }}>
                {w.mode === 'endless' ? 'ENDLESS ∞' : w.mode === 'ammo' ? (w.reload >= 0 ? 'RELOADING…' : `${w.ammo} / ${w.mag}`) : w.overheat ? 'OVERHEAT!' : `HEAT ${Math.round(w.heat * 100)}%`}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="px-btn pointer-events-auto shrink-0 t-md"
            style={{ padding: 'calc(var(--u) * 1.1) calc(var(--u) * 2.2)' }}
            onClick={onPause}
            aria-label="Pause"
          >
            ❙❙
          </button>
        </div>
      </div>

      {/* bottom-center: wave / boss countdown */}
      <div className="flex justify-center">
        <div className="t-xs px-shadow rounded-none px-3 py-0.5 text-[#9fb8c2]" style={{ background: 'rgba(5,9,12,0.5)' }}>
          {hud.bossActive ? <span className="anim-blink text-[#ff4f6d]">☠ BOSS FIGHT</span> : hud.bossIn > 0 ? <>WAVE {hud.wave} • BOSS IN <span className="text-[#ffd24a]">{fmtTime(hud.bossIn)}</span></> : <>WAVE {hud.wave} • ENDLESS</>}
        </div>
      </div>
    </div>
  );
}
