import { useLayoutEffect, useRef, useState } from 'react';
import type { ControlSettings, ControlWidget } from '../game/types';
import { PRESETS, cloneLayout, defaultControls } from '../game/save';
import { sfx } from '../game/audio/sfx';
import { ABILITY_GLYPH, BASE_R, BTN_R, ButtonFace, StickFace } from './TouchControls';
import { PxButton, Toggle } from './ui';

type Key = 'move' | 'aim' | 'ability' | 'dash';
const NAMES: Record<Key, string> = { move: 'MOVE STICK', aim: 'AIM STICK', ability: 'ABILITY', dash: 'DASH' };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Props { initial: ControlSettings; abilityArch?: string; onSave: (c: ControlSettings) => void; onCancel: () => void }

export default function ControlEditor({ initial, abilityArch = 'dash', onSave, onCancel }: Props) {
  const [cs, setCs] = useState<ControlSettings>(() => ({ ...initial, layout: cloneLayout(initial.layout) }));
  const [sel, setSel] = useState<Key>('move');
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: Key; dx: number; dy: number } | null>(null);
  const rect = () => rootRef.current!.getBoundingClientRect();
  const [dim, setDim] = useState({ W: 800, H: 400 });
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const upd = () => { const r = el.getBoundingClientRect(); setDim({ W: r.width, H: r.height }); };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { W, H } = dim;
  const ui = clamp(H / 390, 0.7, 1.5);

  const setW = (k: Key, patch: Partial<ControlWidget>) => setCs((c) => ({ ...c, preset: 'CUSTOM', layout: { ...c.layout, [k]: { ...c.layout[k], ...patch } } }));
  const snap = (v: number) => (cs.grid ? Math.round(v / 0.025) * 0.025 : v);

  const down = (k: Key) => (e: React.PointerEvent) => {
    e.stopPropagation(); sfx.unlock();
    const r = rect(), w = cs.layout[k];
    setSel(k);
    drag.current = { key: k, dx: e.clientX - r.left - w.x * r.width, dy: e.clientY - r.top - w.y * r.height };
    try { rootRef.current?.setPointerCapture(e.pointerId); } catch {}
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const r = rect();
    setW(d.key, { x: clamp(snap((e.clientX - r.left - d.dx) / r.width), 0.05, 0.95), y: clamp(snap((e.clientY - r.top - d.dy) / r.height), 0.08, 0.95) });
  };
  const up = () => { drag.current = null; };

  const R = (k: Key) => (k === 'move' || k === 'aim' ? BASE_R : BTN_R) * cs.layout[k].s * ui;
  const sizeVal = cs.layout[sel].s;
  const applyPreset = (name: string) => { sfx.play('ui'); setCs((c) => ({ ...c, preset: name, layout: cloneLayout(PRESETS[name]) })); };

  const widget = (k: Key) => {
    const w = cs.layout[k], r = R(k), left = w.x * W - r, top = w.y * H - r;
    const outline = sel === k ? { outline: '3px dashed #ffe45a', outlineOffset: 4 } : {};
    return (
      <div key={k} onPointerDown={down(k)} className="z-10" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: 0, touchAction: 'none' }}>
        {k === 'move' && <StickFace R={r} label="MOVE" threshold={false} style={{ left, top, ...outline, cursor: 'grab' }} />}
        {k === 'aim' && <StickFace R={r} label="AIM" aim threshold={!cs.autoFire} style={{ left, top, ...outline, cursor: 'grab' }} />}
        {k === 'ability' && <ButtonFace r={r} label="SKILL" glyph={ABILITY_GLYPH[abilityArch] ?? '✦'} color="#ff9d2e" ready style={{ left, top, ...outline, cursor: 'grab' }} />}
        {k === 'dash' && <ButtonFace r={r} label="DASH" glyph="»" color="#3ab8ff" ready={false} style={{ left, top, ...outline, cursor: 'grab' }} />}
        <span className="t-xs absolute px-shadow" style={{ left: w.x * W, top: top - 14, transform: 'translateX(-50%)', color: sel === k ? '#ffe45a' : '#8fa6b0', whiteSpace: 'nowrap' }}>{NAMES[k]}</span>
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 z-[60]"
      style={{ background: 'rgba(4,8,10,0.9)', touchAction: 'none' }}
      onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    >
      {cs.grid && (
        <div className="pointer-events-none absolute inset-0 z-0" style={{ backgroundImage: 'linear-gradient(rgba(47,240,192,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(47,240,192,0.12) 1px, transparent 1px)', backgroundSize: '5% 8.5%' }} />
      )}
      {(['move', 'aim', 'ability', 'dash'] as Key[]).map(widget)}

      <div
        className="px-panel absolute left-1/2 z-20 flex -translate-x-1/2 flex-col overflow-hidden p-2"
        style={{ top: 'max(6px, env(safe-area-inset-top))', width: 'calc(var(--u) * 102)', maxWidth: '54%', minWidth: 290, maxHeight: '78%' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* pinned header */}
        <div className="shrink-0 pb-1 text-center">
          <div className="t-md px-shadow text-[#2ff0c0]">EDIT CONTROLS <span className="rtl-box t-xs text-[#cfe0e6]">تعديل التحكم</span></div>
          <div className="t-xs text-[#8fa6b0]">DRAG A WIDGET • PICK ONE • RESIZE BELOW</div>
        </div>

        {/* scrollable middle */}
        <div className="scroll min-h-0 flex-1 space-y-1.5 py-1">
          <div className="grid grid-cols-2 gap-1">
            {Object.keys(PRESETS).map((p) => (
              <button key={p} type="button" onClick={() => applyPreset(p)} className={`px-btn t-xs ${cs.preset === p ? 'px-btn-primary' : ''}`} style={{ padding: '3px 6px' }}>{p}</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="t-xs w-16 shrink-0 text-[#ffe45a]">{NAMES[sel]}</span>
            <PxButton variant="ghost" silent onClick={() => setW(sel, { s: clamp(+(sizeVal - 0.05).toFixed(2), 0.6, 1.6) })} className="t-xs" style={{ padding: '2px 8px' }}>−</PxButton>
            <input type="range" className="px-range min-w-0 flex-1" min={0.6} max={1.6} step={0.05} value={sizeVal} onChange={(e) => setW(sel, { s: parseFloat(e.target.value) })} />
            <PxButton variant="ghost" silent onClick={() => setW(sel, { s: clamp(+(sizeVal + 0.05).toFixed(2), 0.6, 1.6) })} className="t-xs" style={{ padding: '2px 8px' }}>+</PxButton>
            <span className="t-xs w-9 shrink-0 text-right">{Math.round(sizeVal * 100)}%</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <Toggle label="MOVE STICK FLOATING" value={cs.floating} onChange={(v) => setCs({ ...cs, floating: v })} />
            <Toggle label="AUTO-FIRE" sub={cs.autoFire ? 'ON: hold AIM = fire' : 'OFF: drag past ring'} value={cs.autoFire} onChange={(v) => setCs({ ...cs, autoFire: v })} />
            <Toggle label="GRID" value={cs.grid} onChange={(v) => setCs({ ...cs, grid: v })} />
            <Toggle label="VIBRATION" value={cs.vibration} onChange={(v) => { if (v) navigator.vibrate?.(30); setCs({ ...cs, vibration: v }); }} />
          </div>
        </div>

        {/* pinned footer — always visible */}
        <div className="mt-1 flex shrink-0 gap-1.5 border-t border-[#2a3e48] pt-1.5">
          <PxButton variant="ghost" className="t-xs flex-1" style={{ padding: 'calc(var(--u) * 1.2) calc(var(--u) * 1.5)' }} onClick={() => setCs(defaultControls())}>RESET</PxButton>
          <PxButton variant="danger" className="t-xs flex-1" style={{ padding: 'calc(var(--u) * 1.2) calc(var(--u) * 1.5)' }} onClick={onCancel}>CANCEL</PxButton>
          <PxButton variant="primary" className="t-xs flex-1" style={{ padding: 'calc(var(--u) * 1.2) calc(var(--u) * 1.5)' }} onClick={() => onSave(cs)}>✓ SAVE <span className="rtl-box">حفظ</span></PxButton>
        </div>
      </div>
    </div>
  );
}
