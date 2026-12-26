import { useEffect, useRef, useState } from 'react';
import { ENEMIES, defaultHero, defaultWorld, getHero, getWorld, starterWeapon } from '../game/data/autoLoader';
import { getGroundTiles, getSpriteSet, getVignette, getWeaponSprite, WEAPON_GRIP } from '../game/pixel/composer';
import type { HeroDef, WorldDef } from '../game/types';
import { updateSave, useSave } from '../game/save';
import { sfx } from '../game/audio/sfx';
import { ArmoryPanel, HeroesPanel, SettingsPanel, WorldsPanel } from './MenuPanels';
import ControlEditor from './ControlEditor';
import { PxButton, SpriteImg } from './ui';

function Backdrop({ world, hero }: { world: WorldDef; hero: HeroDef }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    ctx.imageSmoothingEnabled = false;
    const W = 240, H = 135, g = world.ground;
    const tiles = getGroundTiles(g.style, g.a, g.b, g.accent);
    const hs = getSpriteSet(hero.sprite);
    const foes = ENEMIES.filter((e) => e.behavior !== 'boss').slice(0, 6).map((e) => getSpriteSet(e.sprite));
    const boss = ENEMIES.find((e) => e.behavior === 'boss');
    const bs = boss ? getSpriteSet(boss.sprite) : null;
    const wp = getWeaponSprite(starterWeapon());
    const vig = getVignette(W, H, 0.95, world.fog);
    const sparks = Array.from({ length: 36 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 6 + Math.random() * 18, c: Math.floor(Math.random() * 3) }));
    let raf = 0, last = performance.now(), t = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      ctx.fillStyle = '#05080a'; ctx.fillRect(0, 0, W, H);
      const sc = t * 16;
      for (let ty = -1; ty < 6; ty++) for (let tx = -1; tx < 9; tx++) {
        const ix = tx + Math.floor(sc / 32), iy = ty;
        ctx.drawImage(tiles[Math.abs(ix * 7 + iy * 13) % 3], Math.round(tx * 32 - (sc % 32)), ty * 32);
      }
      type It = { y: number; f: () => void };
      const items: It[] = [];
      const hx = 168, hy = 84;
      items.push({ y: hy, f: () => {
        const fr = Math.floor(t * 9) % 4;
        ctx.drawImage(hs.frames[fr], Math.round(hx - hs.S / 2), Math.round(hy + hs.fo - hs.foot));
        const a = Math.PI + Math.sin(t * 1.3) * 0.12;
        ctx.save(); ctx.translate(Math.round(hx - 4), hy + 1); ctx.rotate(a); ctx.scale(1, -1);
        ctx.drawImage(wp.canvas, -WEAPON_GRIP.x, -WEAPON_GRIP.y); ctx.restore();
      } });
      foes.forEach((fs, i) => {
        const x = ((t * (22 + (i % 3) * 5) + i * 52) % 330) - 60 - (i % 2) * 8, y = 36 + ((i * 29) % 80);
        if (x > hx - 24) return;
        items.push({ y, f: () => { ctx.drawImage(fs.frames[Math.floor(t * 7 + i) % 4], Math.round(x), Math.round(y + fs.fo - fs.foot)); } });
      });
      if (bs) items.push({ y: 58, f: () => { ctx.globalAlpha = 0.55; ctx.drawImage(bs.frames[Math.floor(t * 3) % 4], 6, Math.round(34 + Math.sin(t) * 2)); ctx.globalAlpha = 1; } });
      items.sort((a, b) => a.y - b.y).forEach((i) => i.f());
      // muzzle bullets
      for (let i = 0; i < 4; i++) {
        const bx = hx - 12 - ((t * 150 + i * 60) % 160);
        ctx.fillStyle = '#ffe27a'; ctx.fillRect(Math.round(bx), hy + 1, 3, 2);
      }
      ctx.globalCompositeOperation = 'lighter';
      const cols = ['#2ff0c0', '#ff4fd8', '#ffe45a'];
      for (const s of sparks) { s.y -= s.v * dt; s.x += Math.sin(t + s.v) * 0.2; if (s.y < -2) { s.y = H + 2; s.x = Math.random() * W; } ctx.globalAlpha = 0.5 + Math.sin(t * 5 + s.v) * 0.4; ctx.fillStyle = cols[s.c]; ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(vig, 0, 0);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [world, hero]);
  return <canvas ref={ref} width={240} height={135} className="absolute inset-0 h-full w-full" style={{ objectFit: 'cover', imageRendering: 'pixelated' }} />;
}

type Panel = null | 'heroes' | 'worlds' | 'armory' | 'settings';

export default function TitleScreen({ onPlay }: { onPlay: (heroId: string, worldId: string) => void }) {
  const save = useSave();
  const [panel, setPanel] = useState<Panel>(null);
  const [editing, setEditing] = useState(false);
  const hero = getHero(save.selectedHero) ?? defaultHero();
  const world = getWorld(save.selectedWorld) ?? defaultWorld();
  const go = (p: Panel) => { sfx.unlock(); setPanel(p); };

  return (
    <div className="fixed inset-0 overflow-hidden" style={{ background: '#101618' }} onPointerDown={() => sfx.unlock()}>
      <Backdrop world={world} hero={hero} />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(6,12,15,0.92) 0%, rgba(6,12,15,0.7) 42%, rgba(6,12,15,0) 75%)' }} />

      <div className="safe-pad absolute inset-0 flex flex-col">
        <div className="flex items-start justify-between">
          <div />
          <div className="flex items-center gap-2">
            <div className="px-chip t-md" style={{ borderColor: '#ffd24a', color: '#ffd24a', background: 'rgba(5,9,12,0.8)' }}>
              <i style={{ width: 'calc(var(--u)*3)', height: 'calc(var(--u)*3)', background: '#ffd24a', display: 'inline-block', boxShadow: '0 0 8px #ffd24a' }} />{save.coins}
            </div>
            <PxButton className="t-sm" onClick={() => { updateSave((d) => { d.audio.muted = !d.audio.muted; }); }} silent>{save.audio.muted ? '♪ OFF' : '♪ ON'}</PxButton>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2" style={{ width: 'calc(var(--u) * 92)', maxWidth: '58%', minWidth: 300 }}>
          <div>
            <div className="logo t-xl anim-pop" style={{ fontSize: 'calc(var(--u) * 15)' }}>XY WAR</div>
            <div className="flex items-center gap-2">
              <span className="px-shadow t-lg tracking-[0.4em]" style={{ color: '#2ff0c0' }}>PIXEL</span>
              <span className="rtl-box t-md text-[#cfe0e6]" dir="rtl">حرب إكس واي</span>
            </div>
          </div>

          <div className="px-panel-flat flex items-center gap-2 p-1.5" style={{ width: 'fit-content' }}>
            <SpriteImg recipe={hero.sprite} k={1} />
            <div className="min-w-0">
              <div className="t-sm px-shadow">{hero.name} <span className="rtl-box text-[#8fa6b0]" dir="rtl">{hero.nameAr}</span></div>
              <div className="t-xs text-[#2ff0c0]">▸ {world.name} <span className="rtl-box text-[#8fa6b0]" dir="rtl">{world.nameAr}</span></div>
            </div>
          </div>

          <PxButton variant="primary" className="t-lg anim-pop" style={{ padding: 'calc(var(--u) * 2.4) calc(var(--u) * 4)', letterSpacing: '0.2em' }} onClick={() => { sfx.play('swap'); onPlay(hero.id, world.id); }}>▶ PLAY <span className="rtl-box t-md">العب</span></PxButton>
          <div className="grid grid-cols-2 gap-2">
            <PxButton className="t-sm" onClick={() => go('heroes')}>☺ HEROES <span className="rtl-box">الأبطال</span></PxButton>
            <PxButton className="t-sm" onClick={() => go('worlds')}>◍ WORLDS <span className="rtl-box">العوالم</span></PxButton>
            <PxButton className="t-sm" onClick={() => go('armory')}>⚔ ARMORY <span className="rtl-box">الترسانة</span></PxButton>
            <PxButton className="t-sm" onClick={() => go('settings')}>⚙ SETTINGS <span className="rtl-box">الإعدادات</span></PxButton>
          </div>
        </div>
        <div className="t-xs text-[#4a6470]">v1.0 • STAGE 1 CORE • OFFLINE</div>
      </div>

      {panel === 'heroes' && <HeroesPanel save={save} onBack={() => setPanel(null)} />}
      {panel === 'worlds' && <WorldsPanel save={save} onBack={() => setPanel(null)} />}
      {panel === 'armory' && <ArmoryPanel save={save} onBack={() => setPanel(null)} />}
      {panel === 'settings' && <SettingsPanel save={save} onBack={() => setPanel(null)} onEdit={() => setEditing(true)} />}
      {editing && (
        <ControlEditor
          initial={save.controls} abilityArch={hero.ability.archetype}
          onCancel={() => setEditing(false)}
          onSave={(c) => { updateSave((d) => { d.controls = c; }); setEditing(false); }}
        />
      )}
    </div>
  );
}
