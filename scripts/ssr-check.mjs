// Dev-only: server-render every screen/panel with real data to catch render-time errors.
import { createServer } from 'vite';
import React from 'react';
import { renderToString } from 'react-dom/server';

class FakeImageData { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } }
const ctx = new Proxy({}, { get: (t, k) => (k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
const mkCanvas = () => ({ width: 1, height: 1, getContext: () => ctx, toDataURL: () => 'data:,' });
globalThis.ImageData = FakeImageData;
globalThis.document = { createElement: mkCanvas, hidden: false };
globalThis.navigator = { vibrate() {} };
globalThis.window = globalThis;
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const L = (p) => vite.ssrLoadModule(p);
const { Engine } = await L('/src/game/engine/Engine.ts');
const save = await L('/src/game/save.ts');
const P = await L('/src/components/MenuPanels.tsx');
const Title = (await L('/src/components/TitleScreen.tsx')).default;
const Hud = (await L('/src/components/GameHud.tsx')).default;
const Level = (await L('/src/components/LevelUpModal.tsx')).default;
const Editor = (await L('/src/components/ControlEditor.tsx')).default;
const Touch = (await L('/src/components/TouchControls.tsx')).default;
const O = await L('/src/components/GameOverlays.tsx');
const Rot = (await L('/src/components/RotateOverlay.tsx')).default;
const App = (await L('/src/App.tsx')).default;

const h = React.createElement;
const s = save.getSave();
const eng = new Engine(mkCanvas(), { heroId: 'h0_nova', worldId: 'world0_neon_yard', meta: s.meta, autoFire: true, vibration: true });
eng.time = 40; eng.pendingLevels = 1;
for (let i = 0; i < 120; i++) eng.update(1 / 60);
const hud = eng.hud();
eng.cards = (await L('/src/game/engine/weaponLogic.ts')).buildCards(eng);

const out = {
  App: renderToString(h(App)),
  Title: renderToString(h(Title, { onPlay() {} })),
  Heroes: renderToString(h(P.HeroesPanel, { save: s, onBack() {} })),
  Worlds: renderToString(h(P.WorldsPanel, { save: s, onBack() {} })),
  Armory: renderToString(h(P.ArmoryPanel, { save: s, onBack() {} })),
  Settings: renderToString(h(P.SettingsPanel, { save: s, onBack() {}, onEdit() {} })),
  Hud: renderToString(h(Hud, { hud, onPause() {} })),
  Level: renderToString(h(Level, { cards: eng.cards, level: 2, current: hud.weapon.def, currentLevel: 1, onPick() {} })),
  Editor: renderToString(h(Editor, { initial: s.controls, onSave() {}, onCancel() {} })),
  Touch: renderToString(h(Touch, { engine: eng, controls: s.controls, hud, locked: false, getCanvasRect: () => null })),
  Pause: renderToString(h(O.PauseMenu, { controls: s.controls, muted: false, volume: 0.7, onResume() {}, onEdit() {}, onQuit() {}, onControls() {}, onMute() {}, onVolume() {} })),
  Win: renderToString(h(O.WinOverlay, { onContinue() {}, onFinish() {} })),
  Result: renderToString(h(O.ResultScreen, { r: { victory: true, bossDefeated: true, kills: 10, time: 100, coins: 5, level: 3, heroId: 'h0_nova', worldId: 'world0_neon_yard', weaponName: 'X', newBestKills: true, newBestTime: false }, onRetry() {}, onMenu() {} })),
  Rotate: renderToString(h(Rot)),
};
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(9), v.length, v.length > 50 ? 'ok' : 'EMPTY');
console.log('cards:', eng.cards.map((c) => c.type === 'upgrade' ? `UP:${c.title} ${c.before}->${c.after}` : `SWAP:${c.weapon.name} Lv${c.newLevel}`).join(' | '));
await vite.close();
console.log('SSR OK');
