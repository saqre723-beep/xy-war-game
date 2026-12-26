// Dev-only: exercises archetypes NOT used by the starter pack, with a real canvas backend.
import { createServer } from 'vite';
import * as NC from '@napi-rs/canvas';
globalThis.ImageData = NC.ImageData;
globalThis.document = { createElement: () => NC.createCanvas(1, 1), hidden: false };
globalThis.navigator = { vibrate() {} };
globalThis.window = globalThis;
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { Engine } = await vite.ssrLoadModule('/src/game/engine/Engine.ts');
const wl = await vite.ssrLoadModule('/src/game/engine/weaponLogic.ts');
const ab = await vite.ssrLoadModule('/src/game/engine/abilities.ts');
const en = await vite.ssrLoadModule('/src/game/engine/enemies.ts');
const data = await vite.ssrLoadModule('/src/game/data/autoLoader.ts');
const meta = { hp: 0, dmg: 0, speed: 0, magnet: 0 };
const mk = () => new Engine(NC.createCanvas(480, 270), { heroId: 'h0_rookie', worldId: 'world0_neon_yard', meta, autoFire: true, vibration: false });
function sim(e, sec) {
  for (let i = 0; i < sec * 60; i++) {
    let best = null, bd = 1e9;
    for (const x of e.enemies) { const d = Math.hypot(x.x - e.p.x, x.y - e.p.y); if (d < bd) { bd = d; best = x; } }
    e.input.moveX = Math.cos(i / 90); e.input.moveY = Math.sin(i / 70);
    e.input.aimActive = true; e.input.aimMag = 1; e.input.aimAngle = best ? Math.atan2(best.y - e.p.y, best.x - e.p.x) : 0;
    if (e.phase === 'levelup') e.chooseCard(e.cards[0]);
    e.p.hp = e.p.maxHp; e.update(1 / 60); e.render();
  }
}
const base = data.WEAPONS[0];
// 1) archetypes not in starter pack
for (const arch of ['mine', 'drone_summon', 'bullet', 'burst', 'shotgun']) {
  const e = mk(); e.time = 30;
  const def = { ...base, id: 'x_' + arch, archetype: arch, fireRate: 3, count: 3, radius: 50, damage: 12, ammoMode: 'ammo', mag: 8, reload: 1, pellets: arch === 'shotgun' ? 5 : 1, burst: 3, spread: 30 };
  e.swapWeapon(wl.makeWeapon(def, 4)); sim(e, 12);
  console.log('arch', arch.padEnd(12), 'kills', e.kills, 'mines', e.mines.length, 'drones', e.drones.length);
}
// 2) every status effect
for (const st of ['burn', 'freeze', 'slow', 'poison', 'stun', 'bleed', 'armor_break', 'knockback']) {
  const e = mk(); e.time = 30;
  const def = { ...base, id: 'x_' + st, status: { effect: st, chance: 1, duration: 2, power: 5 } };
  e.swapWeapon(wl.makeWeapon(def, 2)); sim(e, 8);
  console.log('status', st.padEnd(12), 'kills', e.kills);
}
// 3) every ability archetype
for (const a of ['dash', 'nova_blast', 'shield', 'heal', 'time_slow', 'turret', 'rage_buff', 'magnet_xp', 'decoy', 'meteor_rain']) {
  const e = mk(); e.time = 40; sim(e, 4);
  ab.useAbility(e, { archetype: a, name: a, nameAr: a, cooldown: 5, power: 40, duration: 4, radius: 80, count: 6 });
  sim(e, 6);
  console.log('ability', a.padEnd(12), 'ok kills', e.kills, 'turrets', e.turrets.length, 'decoy', !!e.decoy);
}
// 4) splitter + custom enemy through the data path
{
  const e = mk(); e.time = 5;
  const slime = data.getEnemy('e0_slime');
  const def = { ...slime, id: 'x_split', behavior: 'splitter', hp: 20, split: { into: 'e0_slime', count: 3 } };
  const s = en.spawnEnemyAt(e, def, e.p.x + 60, e.p.y, 1);
  sim(e, 1); s.hp = 1; e.killEnemy(s); sim(e, 1);
  console.log('splitter children', e.enemies.length);
  // boss death → won phase
  const boss = e.spawnEnemy('e0_overseer', e.p.x + 80, e.p.y, 1); boss.spawnT = 0; e.boss = boss; boss.hp = 1;
  e.killEnemy(boss); console.log('after boss kill phase=', e.phase, 'defeated=', e.bossDefeated);
  let res = null; e.events.onEnd = (r) => { res = r; }; e.continueRun(); e.finish(true); console.log('result', res && { kills: res.kills, coins: res.coins, victory: res.victory });
}
await vite.close();
console.log('SMOKE2 OK');
