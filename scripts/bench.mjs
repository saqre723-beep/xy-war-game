// Dev-only perf probe (requires: npm i --no-save @napi-rs/canvas)
import { createServer } from 'vite';
import * as NC from '@napi-rs/canvas';
globalThis.ImageData = NC.ImageData;
globalThis.document = { createElement: () => NC.createCanvas(1, 1), hidden: false };
globalThis.navigator = { vibrate() {} };
globalThis.window = globalThis;
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { Engine } = await vite.ssrLoadModule('/src/game/engine/Engine.ts');
const wl = await vite.ssrLoadModule('/src/game/engine/weaponLogic.ts');
const data = await vite.ssrLoadModule('/src/game/data/autoLoader.ts');
for (const wid of ['w0_pistol', 'w0_cryo', 'w0_pulse']) {
  const e = new Engine(NC.createCanvas(480, 270), { heroId: 'h0_rookie', worldId: 'world0_neon_yard', meta: { hp: 0, dmg: 0, speed: 0, magnet: 0 }, autoFire: true, vibration: false });
  e.swapWeapon(wl.makeWeapon(data.getWeapon(wid), 6)); e.time = 200;
  let tu = 0, tr = 0, n = 0, maxE = 0;
  for (let i = 0; i < 1500; i++) {
    let best = null, bd = 1e9;
    for (const x of e.enemies) { const d = Math.hypot(x.x - e.p.x, x.y - e.p.y); if (d < bd) { bd = d; best = x; } }
    e.input.moveX = Math.cos(i / 80); e.input.moveY = Math.sin(i / 60);
    e.input.aimActive = true; e.input.aimMag = 1; e.input.aimAngle = best ? Math.atan2(best.y - e.p.y, best.x - e.p.x) : 0;
    if (e.phase === 'levelup') e.chooseCard(e.cards[0]);
    e.p.hp = e.p.maxHp;
    let t0 = performance.now(); e.update(1 / 60); tu += performance.now() - t0;
    t0 = performance.now(); e.render(); tr += performance.now() - t0; n++;
    maxE = Math.max(maxE, e.enemies.length);
  }
  console.log(wid, 'update ms/frame', (tu / n).toFixed(2), 'render ms/frame', (tr / n).toFixed(2), 'maxEnemies', maxE, 'particles', e.particles.length, 'bullets', e.bullets.length);
}
await vite.close();
