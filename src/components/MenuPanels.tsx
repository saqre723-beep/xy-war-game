import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ENEMIES, HEROES, WEAPONS, WORLDS, getEnemy } from '../game/data/autoLoader';
import {
  getGlow,
  getGroundTiles,
  getPropSprite,
  getShadow,
  getSpriteSet,
  getVignette,
  hashStr,
  mulberry32,
  tileVariant,
} from '../game/pixel/composer';
import type { WorldDef } from '../game/types';
import { META_INFO, META_MAX, metaCost, updateSave, type MetaKey, type SaveData } from '../game/save';
import { RARITY_AR, RARITY_COLOR, css } from '../game/pixel/palette';
import { sfx } from '../game/audio/sfx';
import { AmmoBadge, ARCH_LABEL, PxButton, SpriteImg, Toggle, WeaponIcon, fmtTime, rarityStyle } from './ui';

function WorldPreview({ world }: { world: WorldDef }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    ctx.imageSmoothingEnabled = false;
    const W = 160, H = 64, g = world.ground;
    const seed = hashStr(world.id);
    const rnd = mulberry32(seed);

    ctx.fillStyle = css(g.a);
    ctx.fillRect(0, 0, W, H);

    // 1. Ground tiles
    const tiles = getGroundTiles(g.style, g.a, g.b, g.accent);
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 5; tx++) {
        const v = tileVariant(tx + (seed % 17), ty + (seed % 11)) % tiles.length;
        ctx.drawImage(tiles[v], tx * 32, ty * 32);
      }
    }

    // 2. Flanking world props
    const slots = [
      { x: 20, y: 50 },
      { x: 140, y: 50 },
      { x: 40, y: 36 },
      { x: 120, y: 36 },
    ];
    if (world.props.length > 0) {
      slots.forEach((sl, i) => {
        const sp = world.props[i % world.props.length];
        const spr = getPropSprite({ ...sp, scale: Math.min(1, sp.scale ?? 1) }, i % 3);
        const dx = Math.round(sl.x - spr.w / 2);
        const dy = Math.round(sl.y - spr.h);
        if (spr.glow !== undefined) {
          const gl = getGlow(spr.glow, 16);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.65;
          ctx.drawImage(gl, Math.round(sl.x - gl.width / 2), Math.round(dy + spr.glowY - gl.height / 2));
          ctx.restore();
        }
        ctx.drawImage(spr.canvas, dx, dy);
      });
    }

    // 3. Enemies & boss showcase
    const drawUnit = (id: string, cx: number, footY: number, maxH: number) => {
      const def = getEnemy(id);
      if (!def) return;
      const set = getSpriteSet(def.sprite);
      const scale = set.S > maxH ? maxH / set.S : 1;
      const dw = Math.max(8, Math.round(set.S * scale));
      const dh = Math.max(8, Math.round(set.S * scale));
      const sh = getShadow(Math.round(dw * 0.62));
      ctx.drawImage(sh, Math.round(cx - sh.width / 2), Math.round(footY - sh.height / 2));
      ctx.drawImage(
        set.frames[0],
        Math.round(cx - dw / 2),
        Math.round(footY - set.foot * scale - set.float * scale * 0.35),
        dw,
        dh,
      );
    };

    const regIds: string[] = [];
    for (const wv of world.waves) {
      for (const m of wv.mix) {
        if (m.id !== world.boss.enemy && !regIds.includes(m.id)) {
          regIds.push(m.id);
          if (regIds.length >= 2) break;
        }
      }
      if (regIds.length >= 2) break;
    }
    if (regIds[0]) drawUnit(regIds[0], 50, 56, 26);
    if (regIds[1]) drawUnit(regIds[1], 110, 56, 26);

    const bossId = getEnemy(world.boss.enemy) ? world.boss.enemy : regIds[0];
    if (bossId) drawUnit(bossId, 80, 57, 46);

    // 4. Static weather snapshot
    const wt = world.weather;
    if (wt !== 'none') {
      const n = Math.round(18 * (world.weatherDensity ?? 0.7));
      ctx.save();
      for (let i = 0; i < n; i++) {
        const wx = Math.floor(rnd() * W);
        const wy = Math.floor(rnd() * H);
        if (wt === 'rain') {
          ctx.fillStyle = 'rgba(160,220,255,0.45)';
          ctx.fillRect(wx, wy, 1, 5);
        } else if (wt === 'snow') {
          ctx.fillStyle = 'rgba(240,250,255,0.85)';
          ctx.fillRect(wx, wy, 2, 2);
        } else if (wt === 'embers') {
          ctx.fillStyle = i % 2 ? '#ff9a3a' : '#ffe45a';
          ctx.fillRect(wx, wy, 1, 1);
        } else if (wt === 'sand') {
          ctx.fillStyle = 'rgba(245,205,130,0.45)';
          ctx.fillRect(wx, wy, 5, 1);
        } else if (wt === 'spores') {
          ctx.fillStyle = 'rgba(145,255,110,0.75)';
          ctx.fillRect(wx, wy, 2, 2);
        } else if (wt === 'neon_sparks') {
          ctx.fillStyle = i % 2 ? '#2ff0c0' : '#ff4fd8';
          ctx.fillRect(wx, wy, 2, 1);
        } else if (wt === 'void_dust') {
          ctx.fillStyle = i % 2 ? 'rgba(200,150,255,0.75)' : 'rgba(255,90,130,0.6)';
          ctx.fillRect(wx, wy, 1, 1);
        }
      }
      ctx.restore();
    }

    // 5. Fog tint + pixel vignette
    if ((world.fogAlpha ?? 0) > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.22, world.fogAlpha ?? 0);
      ctx.fillStyle = css(world.fog);
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    const vig = getVignette(W, H, Math.min(0.65, world.vignette ?? 0.4), world.fog);
    ctx.drawImage(vig, 0, 0);
  }, [world]);

  return (
    <canvas
      ref={ref}
      width={160}
      height={64}
      className="block h-full w-full"
      style={{ objectFit: 'cover', imageRendering: 'pixelated' }}
    />
  );
}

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
              <div
                className="relative overflow-hidden"
                style={{ height: 'calc(var(--u) * 22)', minHeight: 78, background: css(w.ground.a), border: '2px solid #05090c' }}
              >
                <WorldPreview world={w} />
                <div
                  className="absolute inset-x-0 bottom-0"
                  style={{ height: 3, background: css(w.ground.accent), boxShadow: `0 0 10px ${css(w.ground.accent)}` }}
                />
                <div className="t-xs absolute right-1 top-1 px-chip" style={{ background: 'rgba(5,9,12,0.82)' }}>{w.weather.toUpperCase().replace('_', ' ')}</div>
                <div className="t-xs absolute left-1 top-1 px-chip" style={{ background: 'rgba(5,9,12,0.82)' }}>{w.ground.style.toUpperCase()}</div>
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
