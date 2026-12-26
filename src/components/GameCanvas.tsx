import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine } from '../game/engine/Engine';
import type { HudSnapshot, LevelCard } from '../game/engine/entities';
import { getSave, updateSave, useSave } from '../game/save';
import { sfx } from '../game/audio/sfx';
import type { ControlSettings } from '../game/types';
import GameHud from './GameHud';
import TouchControls from './TouchControls';
import LevelUpModal from './LevelUpModal';
import ControlEditor from './ControlEditor';
import { PauseMenu, ResultScreen, WinOverlay, type ResultView } from './GameOverlays';

function useViewport() {
  const [v, setV] = useState({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 });
  useEffect(() => {
    const f = () => setV({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 });
    window.addEventListener('resize', f);
    window.addEventListener('orientationchange', f);
    return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); };
  }, []);
  return v;
}

interface Props { heroId: string; worldId: string; onExit: () => void; onRestart: () => void }

export default function GameCanvas({ heroId, worldId, onExit, onRestart }: Props) {
  const save = useSave();
  const view = useViewport();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engRef = useRef<Engine | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [cards, setCards] = useState<LevelCard[] | null>(null);
  const [lvl, setLvl] = useState(1);
  const [result, setResult] = useState<ResultView | null>(null);
  const [won, setWon] = useState(false);
  const [paused, setPaused] = useState(false);
  const [editing, setEditing] = useState(false);

  // integer-snapped pixel scale (in device pixels) → crisp 480×270
  const dpr = view.dpr;
  const scale = Math.max(1, Math.floor(Math.min((view.w * dpr) / 480, (view.h * dpr) / 270)));
  const cssW = (480 * scale) / dpr, cssH = (270 * scale) / dpr;
  const left = Math.round((view.w * dpr - 480 * scale) / 2) / dpr, top = Math.round((view.h * dpr - 270 * scale) / 2) / dpr;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const s0 = getSave();
    const eng = new Engine(cv, { heroId, worldId, meta: s0.meta, autoFire: s0.controls.autoFire, vibration: s0.controls.vibration });
    engRef.current = eng;
    eng.events = {
      onLevelUp: (c, lv) => { setCards(c); setLvl(lv); },
      onWin: () => { setWon(true); },
      onEnd: (r) => {
        const prev = getSave().best[r.worldId];
        const view2: ResultView = { ...r, newBestKills: !prev || r.kills > prev.kills, newBestTime: !prev || r.time > prev.time };
        updateSave((d) => {
          d.coins += r.coins;
          const b = d.best[r.worldId] ?? { kills: 0, time: 0 };
          d.best[r.worldId] = { kills: Math.max(b.kills, r.kills), time: Math.max(b.time, r.time) };
        });
        sfx.play(r.victory ? 'win' : 'lose');
        setWon(false); setResult(view2);
      },
    };
    eng.start();
    setEngine(eng);
    const iv = window.setInterval(() => setHud(eng.hud()), 66);

    const keys = new Set<string>();
    const sync = () => {
      let x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      let y = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      eng.input.moveX = x; eng.input.moveY = y;
    };
    const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    const kd = (e: KeyboardEvent) => {
      sfx.unlock();
      if (MOVE.includes(e.code)) { keys.add(e.code); sync(); e.preventDefault(); }
      else if (e.code === 'Space' || e.code === 'KeyE') { eng.input.abilityPressed = true; e.preventDefault(); }
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') eng.input.dashPressed = true;
      else if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) togglePause();
    };
    const ku = (e: KeyboardEvent) => { if (MOVE.includes(e.code)) { keys.delete(e.code); sync(); } };
    const hide = () => { if (document.hidden) pauseNow(); };
    const pauseNow = () => { if (eng.phase === 'playing') { eng.setPaused(true); setPaused(true); } };
    const togglePause = () => {
      if (eng.phase === 'playing') pauseNow();
      else if (eng.phase === 'paused') { eng.setPaused(false); setPaused(false); setEditing(false); }
    };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    document.addEventListener('visibilitychange', hide); window.addEventListener('blur', pauseNow);
    return () => {
      window.clearInterval(iv); eng.stop();
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      document.removeEventListener('visibilitychange', hide); window.removeEventListener('blur', pauseNow);
      engRef.current = null;
    };
  }, [heroId, worldId]);

  useEffect(() => {
    if (engine) engine.settings = { autoFire: save.controls.autoFire, vibration: save.controls.vibration };
  }, [engine, save.controls.autoFire, save.controls.vibration]);
  useEffect(() => { sfx.setMuted(save.audio.muted); sfx.setVolume(save.audio.volume); }, [save.audio.muted, save.audio.volume]);

  const getRect = useCallback(() => canvasRef.current?.getBoundingClientRect() ?? null, []);
  const pause = () => { if (engine?.phase === 'playing') { engine.setPaused(true); setPaused(true); sfx.play('ui'); } };
  const resume = () => { engine?.setPaused(false); setPaused(false); };
  const setControls = (patch: Partial<ControlSettings>) => updateSave((d) => { d.controls = { ...d.controls, ...patch }; });
  const pick = (c: LevelCard) => { engine?.chooseCard(c); setCards(null); };

  const locked = paused || !!cards || !!result || won || editing;
  return (
    <div className="fixed inset-0 overflow-hidden" style={{ background: '#101618', touchAction: 'none' }}>
      <canvas
        ref={canvasRef} width={480} height={270}
        style={{ position: 'absolute', left, top, width: cssW, height: cssH, imageRendering: 'pixelated', boxShadow: '0 0 0 2px #05090c' }}
      />
      {hud && !result && <GameHud hud={hud} onPause={pause} />}
      <TouchControls engine={engine} controls={save.controls} hud={hud} locked={locked} getCanvasRect={getRect} />
      {cards && hud && <LevelUpModal cards={cards} level={lvl} current={hud.weapon.def} currentLevel={hud.weapon.level} onPick={pick} />}
      {won && !result && <WinOverlay onContinue={() => { engine?.continueRun(); setWon(false); }} onFinish={() => { setWon(false); engine?.finish(true); }} />}
      {paused && !editing && !result && (
        <PauseMenu
          controls={save.controls} muted={save.audio.muted} volume={save.audio.volume}
          onResume={resume} onEdit={() => setEditing(true)}
          onQuit={() => { setPaused(false); engine?.setPaused(false); engine?.finish(false); }}
          onControls={setControls}
          onMute={(m) => updateSave((d) => { d.audio.muted = m; })}
          onVolume={(v) => updateSave((d) => { d.audio.volume = v; })}
        />
      )}
      {editing && (
        <ControlEditor
          initial={save.controls} abilityArch={hud?.ability.def.archetype}
          onCancel={() => setEditing(false)}
          onSave={(c) => { setControls(c); setEditing(false); }}
        />
      )}
      {result && <ResultScreen r={result} onRetry={onRestart} onMenu={onExit} />}
    </div>
  );
}
