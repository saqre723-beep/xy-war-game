// Dev-only headless smoke test: runs the real Engine with a stubbed canvas.
import { createServer } from 'vite';

class FakeImageData { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } }
function fakeCtx() {
  const store = {};
  return new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function fakeCanvas(w = 1, h = 1) {
  const ctx = fakeCtx();
  return { width: w, height: h, getContext: () => ctx, toDataURL: () => 'data:,' };
}
globalThis.ImageData = FakeImageData;
globalThis.document = { createElement: () => fakeCanvas() };
globalThis.navigator = { vibrate() {} };
globalThis.window = globalThis;
globalThis.cancelAnimationFrame = () => {};

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { Engine } = await vite.ssrLoadModule('/src/game/engine/Engine.ts');
const data = await vite.ssrLoadModule('/src/game/data/autoLoader.ts');
const wl = await vite.ssrLoadModule('/src/game/engine/weaponLogic.ts');

const meta = { hp: 0, dmg: 0, speed: 0, magnet: 0 };
function mkEngine(heroId, worldId) {
  const e = new Engine(fakeCanvas(480, 270), { heroId, worldId, meta, autoFire: true, vibration: true });
  e.events = { onLevelUp() {}, onEnd() {}, onWin() {} };
  return e;
}
function aimNearest(e, t) {
  let best = null, bd = 1e9;
  for (const en of e.enemies) { const d = Math.hypot(en.x - e.p.x, en.y - e.p.y); if (d < bd) { bd = d; best = en; } }
  e.input.aimActive = true; e.input.aimMag = 1;
  e.input.aimAngle = best ? Math.atan2(best.y - e.p.y, best.x - e.p.x) : t;
}
function runSim(e, seconds, opts = {}) {
  const dt = 1 / 60;
  let ended = false, wins = 0;
  e.events.onEnd = () => { ended = true; };
  e.events.onWin = () => { wins++; };
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    // kite: move away from nearest enemy else orbit
    let mx = Math.cos(t * 0.5), my = Math.sin(t * 0.5);
    let best = null, bd = 1e9;
    for (const en of e.enemies) { const d = Math.hypot(en.x - e.p.x, en.y - e.p.y); if (d < bd) { bd = d; best = en; } }
    if (best && bd < 120) { mx = (e.p.x - best.x) / bd + Math.cos(t) * 0.4; my = (e.p.y - best.y) / bd + Math.sin(t) * 0.4; }
    e.input.moveX = mx; e.input.moveY = my;
    aimNearest(e, t);
    if (i % 90 === 45) e.input.abilityPressed = true;
    if (i % 120 === 100) e.input.dashPressed = true;
    if (e.phase === 'levelup') { const c = e.cards[Math.floor(Math.random() * e.cards.length)]; if (opts.noSwap && c.type === 'swap') { const u = e.cards.find((x) => x.type === 'upgrade'); e.chooseCard(u ?? c); } else e.chooseCard(c); }
    if (e.phase === 'won') e.continueRun();
    if (opts.immortal) e.p.hp = e.p.maxHp;
    e.update(dt); e.render();
    if (!Number.isFinite(e.p.x) || !Number.isFinite(e.p.y)) throw new Error('player NaN');
    for (const en of e.enemies) if (!Number.isFinite(en.x) || !Number.isFinite(en.y)) throw new Error('enemy NaN ' + en.def.id);
    if (ended) break;
  }
  return { ended, wins };
}

// 1) per-weapon test
for (const w of data.WEAPONS) {
  const e = mkEngine('h0_rookie', 'world0_neon_yard');
  e.swapWeapon(wl.makeWeapon(w, 1));
  e.time = 20;
  runSim(e, 25, { immortal: true, noSwap: true });
  console.log(`weapon ${w.id.padEnd(12)} kills=${String(e.kills).padStart(3)} lvl=${e.level} wLv=${e.weapon.level} ammo=${e.weapon.ammo}/${e.ws.mag} heat=${e.weapon.heat.toFixed(2)} enemies=${e.enemies.length} particles=${e.particles.length}`);
}
// 2) per-hero ability test (+ long run incl boss)
for (const h of data.HEROES) {
  const e = mkEngine(h.id, 'world0_neon_yard');
  const r = runSim(e, 200, { immortal: true });
  console.log(`hero ${h.id.padEnd(12)} kills=${e.kills} lvl=${e.level} weapon=${e.weapon.def.id} bossSpawned=${e.bossSpawned} bossDefeated=${e.bossDefeated} wins=${r.wins} time=${e.time.toFixed(0)} hp=${Math.round(e.p.hp)}`);
}
// 3) mortal run: should eventually die and call onEnd
{
  const e = mkEngine('h0_rookie', 'world0_neon_yard');
  e.time = 100;
  const r = runSim(e, 300, {});
  console.log(`mortal: ended=${r.ended} kills=${e.kills} time=${e.time.toFixed(0)} phase=${e.phase}`);
}
// 4) boss focus
{
  const e = mkEngine('h0_nova', 'world0_neon_yard');
  e.time = 148;
  runSim(e, 60, { immortal: true });
  console.log(`boss: spawned=${e.bossSpawned} hp=${e.boss ? Math.round(e.boss.hp) : 'dead'} enemies=${e.enemies.length}`);
  const hud = e.hud();
  console.log('hud ok', !!hud.weapon.def, hud.wave, hud.phase);
}
await vite.close();
console.log('SMOKE OK');
