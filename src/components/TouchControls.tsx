import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Engine } from '../game/engine/Engine';
import type { HudSnapshot } from '../game/engine/entities';
import type { ControlSettings } from '../game/types';
import { sfx } from '../game/audio/sfx';

export const BASE_R = 54;
export const BTN_R = 30;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const ABILITY_GLYPH: Record<string, string> = {
  dash: '»', nova_blast: '✸', shield: '◈', heal: '✚', time_slow: '◔', turret: '▣', rage_buff: '▲', magnet_xp: '◎', decoy: '☺', meteor_rain: '✹',
};

export function StickFace({ R, label, aim, threshold, knobRef, baseRef, style }: {
  R: number; label: string; aim?: boolean; threshold?: boolean; knobRef?: RefObject<HTMLDivElement | null>;
  baseRef?: RefObject<HTMLDivElement | null>; style?: CSSProperties;
}) {
  const col = aim ? '255,79,109' : '47,240,192';
  return (
    <div
      ref={baseRef}
      className="absolute"
      style={{
        width: R * 2, height: R * 2, borderRadius: '50%', background: `rgba(${col},0.09)`, border: `3px solid rgba(${col},0.5)`,
        boxShadow: '0 0 0 2px rgba(5,9,12,.6), inset 0 0 0 2px rgba(5,9,12,.6)', ...style,
      }}
    >
      {threshold && <div className="absolute rounded-full" style={{ inset: R * 0.38, border: `2px dashed rgba(${col},0.45)` }} />}
      <span className="absolute inset-x-0 text-center" style={{ bottom: R * 0.1, fontSize: Math.max(8, R * 0.2), color: `rgba(${col},.8)`, letterSpacing: '0.1em' }}>{label}</span>
      <div
        ref={knobRef}
        className="absolute"
        style={{
          width: R * 0.84, height: R * 0.84, left: R * 0.58, top: R * 0.58, borderRadius: '50%',
          background: `radial-gradient(circle at 35% 30%, rgba(${col},1), rgba(${col},0.5))`, border: '3px solid #05090c',
          boxShadow: `0 0 12px rgba(${col},.55)`, willChange: 'transform',
        }}
      />
    </div>
  );
}

export function ButtonFace({ r, label, glyph, color, cd = 0, ready = true, pressed, style }: {
  r: number; label: string; glyph: string; color: string; cd?: number; ready?: boolean; pressed?: boolean; style?: CSSProperties;
}) {
  return (
    <div
      className="absolute flex flex-col items-center justify-center overflow-hidden"
      style={{
        width: r * 2, height: r * 2, borderRadius: '50%',
        background: `radial-gradient(circle at 35% 28%, ${color}, #1a0f08 135%)`, border: '3px solid #05090c',
        boxShadow: '0 0 0 2px #05090c', animation: ready ? 'ready-pulse 1.1s ease-in-out infinite' : undefined,
        transform: pressed ? 'scale(0.92)' : undefined, filter: ready ? undefined : 'saturate(0.5) brightness(0.8)', ...style,
        ['--c' as string]: color,
      }}
    >
      <span style={{ fontSize: r * 0.95, lineHeight: 1, color: '#fff', textShadow: '2px 2px 0 #05090c' }}>{glyph}</span>
      <span style={{ fontSize: Math.max(7, r * 0.25), letterSpacing: '0.08em', color: '#fff', textShadow: '1px 1px 0 #05090c' }}>{label}</span>
      {cd > 0 && <div className="absolute inset-0" style={{ background: `conic-gradient(rgba(5,9,12,0.78) ${cd * 360}deg, transparent 0)` }} />}
    </div>
  );
}

interface Props {
  engine: Engine | null;
  controls: ControlSettings;
  hud: HudSnapshot | null;
  locked: boolean;
  getCanvasRect: () => DOMRect | null;
}

export default function TouchControls({ engine, controls, hud, locked, getCanvasRect }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const mBase = useRef<HTMLDivElement>(null), mKnob = useRef<HTMLDivElement>(null);
  const aBase = useRef<HTMLDivElement>(null), aKnob = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ W: 800, H: 400 });
  const [press, setPress] = useState({ a: false, d: false });
  const st = useRef({ move: -1, aim: -1, ox: 0, oy: 0 });
  const eng = useRef(engine); eng.current = engine;
  const ctl = useRef(controls); ctl.current = controls;
  const [moveActive, setMoveActive] = useState(false);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const upd = () => { const r = el.getBoundingClientRect(); setSize({ W: r.width, H: r.height }); };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ui = clamp(size.H / 390, 0.7, 1.5);
  const L = controls.layout;
  const Rm = BASE_R * L.move.s * ui, Ra = BASE_R * L.aim.s * ui;
  const Rab = BTN_R * L.ability.s * ui, Rd = BTN_R * L.dash.s * ui;

  const resetInputs = () => {
    const en = eng.current;
    if (en) { en.input.moveX = 0; en.input.moveY = 0; en.input.aimActive = false; en.input.aimMag = 0; en.input.mouseDown = false; }
    st.current.move = -1; st.current.aim = -1;
    if (mKnob.current) mKnob.current.style.transform = '';
    if (aKnob.current) aKnob.current.style.transform = '';
    setMoveActive(false);
  };
  useEffect(() => { if (locked) resetInputs(); }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const rel = (e: React.PointerEvent) => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, W: r.width, H: r.height };
  };

  const updateMove = (x: number, y: number) => {
    const en = eng.current; if (!en) return;
    const R = BASE_R * ctl.current.layout.move.s * clamp(size.H / 390, 0.7, 1.5);
    const dx = x - st.current.ox, dy = y - st.current.oy, len = Math.hypot(dx, dy) || 0.0001;
    const mag = Math.min(1, len / R), eff = mag < 0.12 ? 0 : (mag - 0.12) / 0.88;
    en.input.moveX = (dx / len) * eff; en.input.moveY = (dy / len) * eff;
    const k = Math.min(len, R);
    if (mKnob.current) mKnob.current.style.transform = `translate(${(dx / len) * k}px, ${(dy / len) * k}px)`;
  };
  const updateAim = (x: number, y: number) => {
    const en = eng.current; if (!en) return;
    const c = ctl.current.layout.aim, ui2 = clamp(size.H / 390, 0.7, 1.5);
    const R = BASE_R * c.s * ui2, cx = c.x * size.W, cy = c.y * size.H;
    const dx = x - cx, dy = y - cy, len = Math.hypot(dx, dy) || 0.0001;
    en.input.aimActive = true; en.input.aimMag = Math.min(1, len / R);
    if (len > R * 0.1) en.input.aimAngle = Math.atan2(dy, dx);
    const k = Math.min(len, R);
    if (aKnob.current) aKnob.current.style.transform = `translate(${(dx / len) * k}px, ${(dy / len) * k}px)`;
  };
  const mouseMove = (e: React.PointerEvent) => {
    const en = eng.current, cr = getCanvasRect();
    if (!en || !cr) return;
    en.input.mouseActive = true;
    en.input.mouseX = ((e.clientX - cr.left) / cr.width) * 480; en.input.mouseY = ((e.clientY - cr.top) / cr.height) * 270;
  };

  const onDown = (e: React.PointerEvent) => {
    const en = eng.current;
    sfx.unlock();
    if (!en || locked) return;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      en.input.mouseDown = true; mouseMove(e);
      return;
    }
    en.input.mouseActive = false;
    const { x, y, W, H } = rel(e);
    const c = ctl.current, s = st.current, u = clamp(H / 390, 0.7, 1.5);
    const aimC = { x: c.layout.aim.x * W, y: c.layout.aim.y * H }, aimR = BASE_R * c.layout.aim.s * u;
    const mvC = { x: c.layout.move.x * W, y: c.layout.move.y * H }, mvR = BASE_R * c.layout.move.s * u;
    if (s.aim < 0 && Math.hypot(x - aimC.x, y - aimC.y) <= aimR * 1.9) {
      s.aim = e.pointerId; updateAim(x, y);
    } else if (s.move < 0 && (c.floating ? (c.layout.move.x < 0.5 ? x < W * 0.5 : x > W * 0.5) : Math.hypot(x - mvC.x, y - mvC.y) <= mvR * 1.9)) {
      s.move = e.pointerId;
      const o = c.floating ? { x, y } : mvC;
      s.ox = o.x; s.oy = o.y;
      if (mBase.current) { mBase.current.style.left = o.x - mvR + 'px'; mBase.current.style.top = o.y - mvR + 'px'; }
      setMoveActive(true);
      updateMove(x, y);
    } else return;
    root.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const en = eng.current; if (!en) return;
    if (e.pointerType === 'mouse') { mouseMove(e); return; }
    const s = st.current, { x, y } = rel(e);
    if (e.pointerId === s.move) updateMove(x, y);
    else if (e.pointerId === s.aim) updateAim(x, y);
  };
  const onUp = (e: React.PointerEvent) => {
    const en = eng.current; if (!en) return;
    if (e.pointerType === 'mouse') { en.input.mouseDown = false; return; }
    const s = st.current;
    if (e.pointerId === s.move) {
      s.move = -1; en.input.moveX = 0; en.input.moveY = 0; setMoveActive(false);
      if (mKnob.current) mKnob.current.style.transform = '';
      if (mBase.current) { mBase.current.style.left = L.move.x * size.W - Rm + 'px'; mBase.current.style.top = L.move.y * size.H - Rm + 'px'; }
    } else if (e.pointerId === s.aim) {
      s.aim = -1; en.input.aimActive = false; en.input.aimMag = 0;
      if (aKnob.current) aKnob.current.style.transform = '';
    }
  };

  const press1 = (which: 'a' | 'd') => (e: React.PointerEvent) => {
    e.stopPropagation();
    const en = eng.current; if (!en || locked) return;
    sfx.unlock();
    if (which === 'a') en.input.abilityPressed = true; else en.input.dashPressed = true;
    setPress((p) => ({ ...p, [which]: true }));
  };
  const rel1 = (which: 'a' | 'd') => () => setPress((p) => ({ ...p, [which]: false }));

  const ab = hud?.ability, dsh = hud?.dash;
  const glyph = ab ? ABILITY_GLYPH[ab.def.archetype] ?? '✦' : '✦';
  return (
    <div
      ref={root}
      className="absolute inset-0"
      style={{ touchAction: 'none', pointerEvents: locked ? 'none' : 'auto', zIndex: 20 }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <StickFace
        R={Rm} label="MOVE" baseRef={mBase} knobRef={mKnob}
        style={{ left: L.move.x * size.W - Rm, top: L.move.y * size.H - Rm, opacity: moveActive ? 1 : controls.floating ? 0.45 : 0.85 }}
      />
      <StickFace
        R={Ra} label="AIM" aim threshold={!controls.autoFire} baseRef={aBase} knobRef={aKnob}
        style={{ left: L.aim.x * size.W - Ra, top: L.aim.y * size.H - Ra, opacity: 0.9 }}
      />
      <div onPointerDown={press1('a')} onPointerUp={rel1('a')} onPointerCancel={rel1('a')} onPointerLeave={rel1('a')}>
        <ButtonFace
          r={Rab} label="SKILL" glyph={glyph} color="#ff9d2e" cd={ab && !ab.ready ? ab.cd : 0} ready={!!ab?.ready} pressed={press.a}
          style={{ left: L.ability.x * size.W - Rab, top: L.ability.y * size.H - Rab }}
        />
      </div>
      <div onPointerDown={press1('d')} onPointerUp={rel1('d')} onPointerCancel={rel1('d')} onPointerLeave={rel1('d')}>
        <ButtonFace
          r={Rd} label="DASH" glyph="»" color="#3ab8ff" cd={dsh && !dsh.ready ? dsh.cd : 0} ready={false} pressed={press.d}
          style={{ left: L.dash.x * size.W - Rd, top: L.dash.y * size.H - Rd, animation: dsh?.ready ? 'none' : undefined, filter: dsh?.ready ? 'none' : 'saturate(0.55) brightness(0.8)' }}
        />
      </div>
    </div>
  );
}
