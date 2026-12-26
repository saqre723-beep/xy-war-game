// Dev-only: renders real engine frames with @napi-rs/canvas and saves PNGs for visual QA.
import { createServer } from 'vite';
import fs from 'node:fs';
import * as NC from '@napi-rs/canvas';

globalThis.ImageData = NC.ImageData;
globalThis.document = { createElement: () => NC.createCanvas(1, 1), hidden: false };
globalThis.navigator = { vibrate() {} };
globalThis.window = globalThis;

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { Engine } = await vite.ssrLoadModule('/src/game/engine/Engine.ts');
const wl = await vite.ssrLoadModule('/src/game/engine/weaponLogic.ts');
const data = await vite.ssrLoadModule('/src/game/data/autoLoader.ts');
fs.mkdirSync('scripts/out', { recursive: true });

function shot(e, name, scale = 2) {
  const out = NC.createCanvas(480 * scale, 270 * scale);
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = false;
  o.drawImage(e.canvas, 0, 0, 480 * scale, 270 * scale);
  fs.writeFileSync(`scripts/out/${name}.png`, out.toBuffer('image/png'));
}

function sim(e, seconds, opts = {}) {
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    let mx = Math.cos(t * 0.5), my = Math.sin(t * 0.5), best = null, bd = 1e9;
    for (const en of e.enemies) { const d = Math.hypot(en.x - e.p.x, en.y - e.p.y); if (d < bd) { bd = d; best = en; } }
    if (best && bd < 100) { mx = (e.p.x - best.x) / bd; my = (e.p.y - best.y) / bd; }
    e.input.moveX = mx * 0.7; e.input.moveY = my * 0.7;
    e.input.aimActive = true; e.input.aimMag = 1;
    e.input.aimAngle = best ? Math.atan2(best.y - e.p.y, best.x - e.p.x) : t;
    if (opts.skill && i % 200 === 150) e.input.abilityPressed = true;
    if (e.phase === 'levelup') e.chooseCard(e.cards.find((c) => c.type === 'upgrade') ?? e.cards[0]);
    if (e.phase === 'won') e.continueRun();
    e.p.hp = e.p.maxHp;
    e.update(dt); e.render();
    if (opts.until && opts.until(e)) break;
  }
}
const mk = (hero, weapon, time, lvl = 1) => {
  const e = new Engine(NC.createCanvas(480, 270), { heroId: hero, worldId: 'world0_neon_yard', meta: { hp: 0, dmg: 0, speed: 0, magnet: 0 }, autoFire: true, vibration: false });
  if (weapon) e.swapWeapon(wl.makeWeapon(data.getWeapon(weapon), lvl));
  e.time = time; e.toastObj = null;
  return e;
};

let e = mk('h0_rookie', 'w0_pistol', 20); sim(e, 22); shot(e, 'f1_pistol');
e = mk('h0_comet', 'w0_cryo', 60, 3); sim(e, 14); shot(e, 'f2_cryo');
e = mk('h0_nova', 'w0_tesla', 80, 4); sim(e, 18, { skill: true }); shot(e, 'f3_tesla');
e = mk('h0_bulwark', 'w0_razor', 148, 4); sim(e, 24, { until: (x) => x.zones.length > 0 && x.boss && x.time > 152 }); shot(e, 'f4_boss');
e = mk('h0_rookie', 'w0_katana', 70, 3); sim(e, 16); shot(e, 'f5_katana');
await vite.close();
console.log('frames done');
