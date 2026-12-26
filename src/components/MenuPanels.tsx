import { useState, type ReactNode } from 'react';
import { ENEMIES, HEROES, WEAPONS, WORLDS } from '../game/data/autoLoader';
import { META_INFO, META_MAX, metaCost, updateSave, type MetaKey, type SaveData } from '../game/save';
import { RARITY_AR, RARITY_COLOR } from '../game/pixel/palette';
import { sfx } from '../game/audio/sfx';
import { AmmoBadge, ARCH_LABEL, PxButton, SpriteImg, Toggle, WeaponIcon, fmtTime, rarityStyle } from './ui';

export function PanelShell({ title, ar, coins, onBack, children, tabs }: { title: string; ar: string; coins: number; onBack: () => void; children: ReactNode; tabs?: ReactNode }) {
  return (
    <div className="safe-pad absolute inset-0 z-20 flex flex-col gap-2" style={{ background: 'rgba(6,12,15,0.9)' }}>
      <div className="flex items-center gap-3">
        <PxButton className="t-sm" onClick={onBack}>◀ BACK</PxButton>
        <div className="t-lg px-shadow text-[#2ff0c0]">{title}</div>
        <div className="rtl-box t-md text-[#8fa6b0]" dir="rtl">{ar}</div>
        <div className="flex-1" />
        {tabs}
        <div className="px-chip t-sm" style={{ borderColor: '#ffd24a', color: '#ffd24a' }}><i style={{ width: 9, height: 9, background: '#ffd24a', display: 'inline-block' }} />{coins}</div>
      </div>
      <div className="scroll min-h-0 flex-1 pb-2">{children}</div>
    </div>
  );
}

function Tabs({ tabs, value, onChange }: { tabs: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-1">
      {tabs.map((t) => (
        <button key={t} type="button" onClick={() => { sfx.play('ui'); onChange(t); }} className={`px-btn t-xs ${value === t ? 'px-btn-primary' : ''}`} style={{ padding: '4px 10px' }}>{t}</button>
      ))}
    </div>
  );
}

const Stat = ({ k, v, c = '#cfe0e6' }: { k: string; v: ReactNode; c?: string }) => (
  <div className="t-xs flex justify-between gap-2"><span className="text-[#8fa6b0]">{k}</span><span style={{ color: c }}>{v}</span></div>
);

export function HeroesPanel({ save, onBack }: { save: SaveData; onBack: () => void }) {
  const [tab, setTab] = useState('ROSTER');
  const buyMeta = (k: MetaKey) => {
    const lv = save.meta[k], cost = metaCost(lv);
    if (lv >= META_MAX || save.coins < cost) { sfx.play('empty'); return; }
    sfx.play('levelup');
    updateSave((d) => { d.coins -= cost; d.meta[k]++; });
  };
  return (
    <PanelShell title="HEROES" ar="الأبطال" coins={save.coins} onBack={onBack} tabs={<Tabs tabs={['ROSTER', 'UPGRADES']} value={tab} onChange={setTab} />}>
      {tab === 'ROSTER' ? (
        <div className="flex gap-2.5 pb-1" style={{ minWidth: 'min-content' }}>
          {HEROES.map((h) => {
            const owned = save.unlockedHeroes.includes(h.id), sel = save.selectedHero === h.id;
            return (
              <div key={h.id} className="px-panel flex shrink-0 flex-col gap-1.5 p-2" style={{ width: 'calc(var(--u) * 52)', minWidth: 170, borderColor: sel ? '#2ff0c0' : undefined }}>
                <div className="flex items-center gap-2">
                  <div className="anim-bob flex shrink-0 items-center justify-center" style={{ background: '#0a1115', border: '2px solid #2a3e48', width: 84, height: 84 }}>
                    <SpriteImg recipe={h.sprite} k={Math.max(2, Math.floor(76 / Math.max(20, Math.round(28 * (h.sprite.scale || 1)))))} className={owned ? '' : 'brightness-0 opacity-60'} />
                  </div>
                  <div className="min-w-0">
                    <div className="t-md px-shadow truncate">{h.name}</div>
                    <div className="rtl-box t-sm text-[#cfe0e6]" dir="rtl">{h.nameAr}</div>
                  </div>
                </div>
                <div className="rtl-box t-xs text-[#9fb8c2]" dir="rtl">{h.descAr}</div>
                <div className="px-panel-flat p-1.5">
                  <Stat k="HP" v={h.stats?.hp ?? 100} c="#ff7a8a" />
                  <Stat k="SPEED" v={h.stats?.speed ?? 100} c="#9fe8ff" />
                  <Stat k="PASSIVE" v={h.passive.name} c="#6dff9a" />
                  <div className="rtl-box t-xs text-[#6dff9a]" dir="rtl">{h.passive.nameAr}: {h.passive.descAr}</div>
                  <Stat k="SKILL" v={h.ability.name} c="#ff9d2e" />
                  <div className="t-xs flex justify-between"><span className="text-[#8fa6b0]">{h.ability.archetype.toUpperCase()}</span><span>{h.ability.cooldown}s CD</span></div>
                  <div className="rtl-box t-xs text-[#ff9d2e]" dir="rtl">{h.ability.nameAr}</div>
                </div>
                {owned ? (
                  <PxButton variant={sel ? 'ghost' : 'primary'} className="t-sm" disabled={sel} onClick={() => updateSave((d) => { d.selectedHero = h.id; })}>{sel ? '✔ SELECTED' : 'SELECT'}</PxButton>
                ) : (
                  <PxButton variant="gold" className="t-sm" disabled={save.coins < h.unlockCost} onClick={() => { sfx.play('swap'); updateSave((d) => { d.coins -= h.unlockCost; d.unlockedHeroes.push(h.id); d.selectedHero = h.id; }); }}>🔒 UNLOCK {h.unlockCost}</PxButton>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mx-auto flex max-w-[640px] flex-col gap-2">
          <div className="rtl-box t-sm text-center text-[#9fb8c2]" dir="rtl">ترقيات دائمة تُطبَّق على كل المحاولات</div>
          {(Object.keys(META_INFO) as MetaKey[]).map((k) => {
            const info = META_INFO[k], lv = save.meta[k], max = lv >= META_MAX, cost = metaCost(lv);
            return (
              <div key={k} className="px-panel flex items-center gap-3 p-2">
                <div className="t-lg flex shrink-0 items-center justify-center" style={{ width: 'calc(var(--u)*10)', height: 'calc(var(--u)*10)', background: '#0a1115', border: '2px solid #2a3e48', color: '#2ff0c0' }}>{info.icon}</div>
                <div className="min-w-0 flex-1">
                  <div className="t-md px-shadow">{info.label} <span className="rtl-box t-sm text-[#8fa6b0]" dir="rtl">{info.ar}</span></div>
                  <div className="t-xs text-[#8fa6b0]">{info.per} per level</div>
                  <div className="mt-1 flex gap-1">
                    {Array.from({ length: META_MAX }, (_, i) => <i key={i} style={{ width: 'calc(var(--u)*4)', height: 'calc(var(--u)*2.2)', background: i < lv ? '#2ff0c0' : '#0a1115', border: '2px solid #05090c', boxShadow: i < lv ? '0 0 6px #2ff0c0' : undefined }} />)}
                  </div>
                </div>
                <PxButton variant="gold" className="t-sm" disabled={max || save.coins < cost} onClick={() => buyMeta(k)}>{max ? 'MAX' : `+ ${cost}`}</PxButton>
              </div>
            );
          })}
        </div>
      )}
    </PanelShell>
  );
}

export function WorldsPanel({ save, onBack }: { save: SaveData; onBack: () => void }) {
  return (
    <PanelShell title="WORLDS" ar="العوالم" coins={save.coins} onBack={onBack}>
      <div className="flex gap-2.5 pb-1" style={{ minWidth: 'min-content' }}>
        {WORLDS.map((w) => {
          const owned = save.unlockedWorlds.includes(w.id), sel = save.selectedWorld === w.id, best = save.best[w.id];
          return (
            <div key={w.id} className="px-panel flex shrink-0 flex-col gap-1.5 p-2" style={{ width: 'calc(var(--u) * 70)', minWidth: 230, borderColor: sel ? '#2ff0c0' : undefined }}>
              <div className="relative overflow-hidden" style={{ height: 'calc(var(--u) * 20)', background: `linear-gradient(135deg, ${String(w.ground.a)}, ${String(w.ground.b)})`, border: '2px solid #05090c' }}>
                <div className="absolute inset-x-0 bottom-0" style={{ height: 4, background: String(w.ground.accent), boxShadow: `0 0 12px ${String(w.ground.accent)}` }} />
                <div className="t-xs absolute right-1 top-1 px-chip">{w.weather.toUpperCase().replace('_', ' ')}</div>
                <div className="t-xs absolute left-1 top-1 px-chip">{w.ground.style.toUpperCase()}</div>
              </div>
              <div className="t-md px-shadow">{w.name} <span className="rtl-box t-sm text-[#cfe0e6]" dir="rtl">{w.nameAr}</span></div>
              <div className="rtl-box t-xs text-[#9fb8c2]" dir="rtl">{w.descAr}</div>
              <div className="px-panel-flat p-1.5">
                <Stat k="BOSS" v={fmtTime(w.boss.at)} c="#ff7a8a" />
                <Stat k="BEST KILLS" v={best?.kills ?? '—'} />
                <Stat k="BEST TIME" v={best ? fmtTime(best.time) : '—'} />
              </div>
              {owned ? (
                <PxButton variant={sel ? 'ghost' : 'primary'} className="t-sm" disabled={sel} onClick={() => updateSave((d) => { d.selectedWorld = w.id; })}>{sel ? '✔ SELECTED' : 'SELECT'}</PxButton>
              ) : (
                <PxButton variant="gold" className="t-sm" disabled={save.coins < w.unlockCost} onClick={() => { sfx.play('swap'); updateSave((d) => { d.coins -= w.unlockCost; d.unlockedWorlds.push(w.id); d.selectedWorld = w.id; }); }}>🔒 UNLOCK {w.unlockCost}</PxButton>
              )}
            </div>
          );
        })}
        <div className="px-panel-flat t-sm flex shrink-0 flex-col items-center justify-center gap-1 p-3 text-center text-[#6a8590]" style={{ width: 'calc(var(--u) * 40)', minWidth: 150 }}>
          <div className="t-lg">?</div>
          <div>MORE WORLDS SOON</div>
          <div className="rtl-box" dir="rtl">عوالم جديدة قريباً</div>
        </div>
      </div>
    </PanelShell>
  );
}

export function ArmoryPanel({ save, onBack }: { save: SaveData; onBack: () => void }) {
  const [tab, setTab] = useState('WEAPONS');
  return (
    <PanelShell title="ARMORY" ar="الترسانة" coins={save.coins} onBack={onBack} tabs={<Tabs tabs={['WEAPONS', 'ENEMIES']} value={tab} onChange={setTab} />}>
      {tab === 'WEAPONS' ? (
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(calc(var(--u) * 54), 1fr))' }}>
          {WEAPONS.map((w) => (
            <div key={w.id} className="px-panel flex flex-col gap-1 p-2" style={rarityStyle(w.rarity)}>
              <div className="flex items-center gap-2">
                <div className="flex shrink-0 items-center justify-center" style={{ background: '#0a1115', border: `2px solid ${RARITY_COLOR[w.rarity]}`, padding: 4 }}><WeaponIcon def={w} scale={3} /></div>
                <div className="min-w-0">
                  <div className="t-sm px-shadow truncate" style={{ color: RARITY_COLOR[w.rarity] }}>{w.name}</div>
                  <div className="rtl-box t-xs text-[#cfe0e6]" dir="rtl">{w.nameAr}</div>
                  <div className="t-xs text-[#8fa6b0]">{w.rarity.toUpperCase()} {RARITY_AR[w.rarity]}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1"><span className="px-chip t-xs">{ARCH_LABEL[w.archetype]}</span><AmmoBadge mode={w.ammoMode} /></div>
              <div className="t-xs grid grid-cols-3 gap-1 text-center">
                <span className="px-chip justify-center" style={{ color: '#ff9a9a' }}>DMG {w.damage}{w.pellets ? '×' + w.pellets : ''}</span>
                <span className="px-chip justify-center" style={{ color: '#9fe8ff' }}>{w.fireRate}/s</span>
                <span className="px-chip justify-center" style={{ color: '#ffe45a' }}>{w.status ? w.status.effect.toUpperCase() : 'CRIT ' + Math.round((w.crit ?? 0.05) * 100) + '%'}</span>
              </div>
              <div className="rtl-box t-xs" dir="rtl" style={{ color: '#9fe8ff' }}>{w.tagAr}</div>
              <div className="rtl-box t-xs text-[#9fb8c2]" dir="rtl">{w.descAr}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(calc(var(--u) * 54), 1fr))' }}>
          {ENEMIES.map((e) => (
            <div key={e.id} className="px-panel flex items-center gap-2 p-2">
              <div className="flex shrink-0 items-center justify-center" style={{ background: '#0a1115', border: '2px solid #2a3e48', width: 84, height: 84 }}>
                <SpriteImg recipe={e.sprite} k={e.behavior === 'boss' ? 1 : 2} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="t-sm px-shadow truncate">{e.name}</div>
                <div className="rtl-box t-xs text-[#cfe0e6]" dir="rtl">{e.nameAr}</div>
                <div className="t-xs text-[#ffd24a]">{e.behavior.toUpperCase().replace('_', ' ')}</div>
                <div className="t-xs text-[#8fa6b0]">HP {e.hp} • SPD {e.speed} • DMG {e.damage}</div>
                <div className="rtl-box t-xs text-[#9fb8c2]" dir="rtl">{e.descAr}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </PanelShell>
  );
}

export function SettingsPanel({ save, onBack, onEdit }: { save: SaveData; onBack: () => void; onEdit: () => void }) {
  const c = save.controls;
  const set = (patch: Partial<typeof c>) => updateSave((d) => { d.controls = { ...d.controls, ...patch }; });
  const [confirm, setConfirm] = useState(false);
  return (
    <PanelShell title="SETTINGS" ar="الإعدادات" coins={save.coins} onBack={onBack}>
      <div className="mx-auto flex max-w-[720px] flex-col gap-2">
        <div className="px-panel flex flex-col gap-2.5 p-3">
          <Toggle label="SOUND" sub="Offline synth audio" value={!save.audio.muted} onChange={(v) => updateSave((d) => { d.audio.muted = !v; })} />
          <div className="flex items-center gap-3"><span className="t-sm w-20 shrink-0">VOLUME</span><input type="range" className="px-range flex-1" min={0} max={1} step={0.05} value={save.audio.volume} onChange={(e) => updateSave((d) => { d.audio.volume = parseFloat(e.target.value); })} /><span className="t-sm w-10 text-right">{Math.round(save.audio.volume * 100)}</span></div>
          <Toggle label="AUTO-FIRE" sub="ON: hold AIM stick = fire • OFF: drag past the ring" value={c.autoFire} onChange={(v) => set({ autoFire: v })} />
          <Toggle label="MOVE STICK FLOATING" sub="Appears where your thumb lands" value={c.floating} onChange={(v) => set({ floating: v })} />
          <Toggle label="VIBRATION" sub="Haptic feedback on hits" value={c.vibration} onChange={(v) => { if (v) navigator.vibrate?.(40); set({ vibration: v }); }} />
          <Toggle label="GRID (editor)" value={c.grid} onChange={(v) => set({ grid: v })} />
        </div>
        <PxButton variant="primary" className="t-md" onClick={onEdit}>✥ EDIT CONTROLS</PxButton>
        <div className="px-panel-flat t-xs p-2 text-[#8fa6b0]">
          DESKTOP: WASD / ARROWS move • MOUSE aim • LEFT-CLICK fire • SPACE / E ability • SHIFT dash • ESC pause
        </div>
        <PxButton variant="danger" className="t-sm" onClick={() => { if (!confirm) { setConfirm(true); return; } try { localStorage.removeItem('xywar.pixel.save.v1'); } catch { /* ignore */ } location.reload(); }}>
          {confirm ? 'TAP AGAIN TO ERASE ALL PROGRESS' : 'RESET PROGRESS'}
        </PxButton>
      </div>
    </PanelShell>
  );
}
