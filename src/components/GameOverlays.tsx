import type { RunResult } from '../game/engine/entities';
import type { ControlSettings } from '../game/types';
import { getHero, getWorld } from '../game/data/autoLoader';
import { sfx } from '../game/audio/sfx';
import { PxButton, SpriteImg, Toggle, fmtTime } from './ui';

export function PauseMenu({
  controls, muted, volume, onResume, onEdit, onQuit, onControls, onMute, onVolume,
}: {
  controls: ControlSettings; muted: boolean; volume: number; onResume: () => void; onEdit: () => void; onQuit: () => void;
  onControls: (patch: Partial<ControlSettings>) => void; onMute: (m: boolean) => void; onVolume: (v: number) => void;
}) {
  return (
    <div className="safe-pad absolute inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(3,6,8,0.78)' }}>
      <div className="px-panel anim-pop flex flex-col gap-2 p-3" style={{ width: 'calc(var(--u) * 100)', maxWidth: 520, minWidth: 300 }}>
        <div className="t-lg px-shadow text-center tracking-widest text-[#2ff0c0]">PAUSED</div>
        <PxButton variant="primary" className="t-md" onClick={onResume}>▶ RESUME</PxButton>
        <PxButton className="t-md" onClick={onEdit}>✥ EDIT CONTROLS</PxButton>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-1">
          <Toggle label="AUTO-FIRE" value={controls.autoFire} onChange={(v) => onControls({ autoFire: v })} />
          <Toggle label="VIBRATION" value={controls.vibration} onChange={(v) => onControls({ vibration: v })} />
          <Toggle label="MOVE FLOATING" value={controls.floating} onChange={(v) => onControls({ floating: v })} />
          <Toggle label="SOUND" value={!muted} onChange={(v) => onMute(!v)} />
        </div>
        <div className="flex items-center gap-2 px-1">
          <span className="t-xs w-14 shrink-0">VOLUME</span>
          <input type="range" className="px-range flex-1" min={0} max={1} step={0.05} value={volume} onChange={(e) => onVolume(parseFloat(e.target.value))} />
        </div>
        <PxButton variant="danger" className="t-sm" onClick={onQuit}>✖ QUIT RUN</PxButton>
      </div>
    </div>
  );
}

export function WinOverlay({ onContinue, onFinish }: { onContinue: () => void; onFinish: () => void }) {
  return (
    <div className="safe-pad absolute inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(3,6,8,0.7)' }}>
      <div className="px-panel anim-pop flex flex-col items-center gap-2 p-4 text-center" style={{ minWidth: 300 }}>
        <div className="t-xl logo" style={{ color: '#ffe45a', textShadow: '0 4px 0 #b06a08, 0 8px 0 #05090c' }}>BOSS DOWN!</div>
        <div className="rtl-box t-md text-[#cfe0e6]" dir="rtl">تم هزيمة الزعيم! 🎉</div>
        <div className="t-sm text-[#9fb8c2]">+60 BONUS COINS • keep fighting or bank your run</div>
        <div className="flex w-full gap-2">
          <PxButton variant="primary" className="t-md flex-1" onClick={onContinue}>CONTINUE ∞</PxButton>
          <PxButton variant="gold" className="t-md flex-1" onClick={onFinish}>FINISH RUN</PxButton>
        </div>
      </div>
    </div>
  );
}

export interface ResultView extends RunResult { newBestKills: boolean; newBestTime: boolean }

export function ResultScreen({ r, onRetry, onMenu }: { r: ResultView; onRetry: () => void; onMenu: () => void }) {
  const hero = getHero(r.heroId), world = getWorld(r.worldId);
  const win = r.victory;
  return (
    <div className="safe-pad absolute inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(3,6,8,0.88)' }}>
      <div className="px-panel anim-pop flex items-center gap-4 p-4" style={{ width: 'calc(var(--u) * 140)', maxWidth: 680, minWidth: 330 }}>
        {hero && <div className="anim-bob shrink-0"><SpriteImg recipe={hero.sprite} k={win ? 4 : 3} frame={win ? 0 : 0} className={win ? '' : 'opacity-60 grayscale'} /></div>}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="t-xl logo" style={{ color: win ? '#ffe45a' : '#ff4f6d', textShadow: `0 4px 0 ${win ? '#b06a08' : '#7a1226'}, 0 8px 0 #05090c` }}>{win ? 'VICTORY!' : 'DEFEATED'}</div>
          <div className="rtl-box t-sm text-[#9fb8c2]" dir="rtl">{win ? 'نصر مبين!' : 'انتهت المحاولة — حاول مجدداً'}</div>
          <div className="t-sm grid grid-cols-2 gap-x-4 gap-y-0.5">
            <span className="text-[#8fa6b0]">WORLD</span><span className="truncate text-right">{world?.name}</span>
            <span className="text-[#8fa6b0]">TIME</span><span className="text-right">{fmtTime(r.time)} {r.newBestTime && <b className="text-[#ffe45a]">NEW BEST!</b>}</span>
            <span className="text-[#8fa6b0]">KILLS</span><span className="text-right">{r.kills} {r.newBestKills && <b className="text-[#ffe45a]">NEW BEST!</b>}</span>
            <span className="text-[#8fa6b0]">LEVEL</span><span className="text-right">{r.level}</span>
            <span className="text-[#8fa6b0]">WEAPON</span><span className="truncate text-right">{r.weaponName}</span>
            <span className="text-[#8fa6b0]">COINS</span><span className="text-right text-[#ffd24a]">+{r.coins}</span>
          </div>
          <div className="mt-1 flex gap-2">
            <PxButton variant="primary" className="t-md flex-1" onClick={() => { sfx.play('ui'); onRetry(); }}>↻ RETRY</PxButton>
            <PxButton className="t-md flex-1" onClick={onMenu}>☰ MENU</PxButton>
          </div>
        </div>
      </div>
    </div>
  );
}
