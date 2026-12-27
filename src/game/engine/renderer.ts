// ─────────────────────────────────────────────────────────────────────────────
// Canvas 2D renderer — logical 480×270, no smoothing, every coordinate rounded.
// Includes: persistent battle decals, Supply Drop zone, Golden Loot Bug,
// Relic Orbit Saws, Fever Aura, directional edge arrows, Combo/Relic overlay.
// ─────────────────────────────────────────────────────────────────────────────
import {
  getGlow, getGroundTiles, getPickupSprite, getShadow, getVignette, getWeaponSprite, tileVariant, tintCanvas,
  TILE, WEAPON_GRIP, type SpriteSet,
} from '../pixel/composer';
import { css, px } from '../pixel/palette';
import type { Engine, ArmoryCrate } from './Engine';
import { LH, LW, type Enemy } from './entities';
import { getJuice, RELIC_IDS, RELIC_META, type LootBug, type SupplyDrop } from './combat';
import { isRivalContested, type Rival, type RivalDecoy } from './rival';
import { WEATHER_FX } from './weather';

interface Item { y: number; k: number; o: unknown }
interface Cache {
  tiles: HTMLCanvasElement[]; tN: number; variants: Uint8Array; vignette: HTMLCanvasElement; fog: string;
  list: Item[]; cssMap: Map<number, string>;
}
const caches = new WeakMap<Engine, Cache>();

function getCache(eng: Engine): Cache {
  let c = caches.get(eng);
  if (c) return c;
  const w = eng.world, g = w.ground;
  const tN = Math.ceil(eng.size / TILE);
  const variants = new Uint8Array(tN * tN);
  for (let y = 0; y < tN; y++) for (let x = 0; x < tN; x++) variants[y * tN + x] = tileVariant(x, y);
  c = {
    tiles: getGroundTiles(g.style, g.a, g.b, g.accent), tN, variants,
    vignette: getVignette(LW, LH, w.vignette ?? 0.8, w.fog), fog: css(w.fog, w.fogAlpha ?? 0.1), list: [], cssMap: new Map(),
  };
  caches.set(eng, c);
  return c;
}
const cc = (c: Cache, n: number) => {
  let s = c.cssMap.get(n);
  if (!s) { s = css(n); c.cssMap.set(n, s); }
  return s;
};

// ── pixel primitives ─────────────────────────────────────────────────────────
function pixDisc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r - dy * dy + 0.25));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}
function pixRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  if (r < 1) return;
  let x = r, y = 0, err = 1 - r;
  while (x >= y) {
    ctx.fillRect(cx + x, cy + y, 1, 1); ctx.fillRect(cx - x, cy + y, 1, 1); ctx.fillRect(cx + x, cy - y, 1, 1); ctx.fillRect(cx - x, cy - y, 1, 1);
    ctx.fillRect(cx + y, cy + x, 1, 1); ctx.fillRect(cx - y, cy + x, 1, 1); ctx.fillRect(cx + y, cy - x, 1, 1); ctx.fillRect(cx - y, cy - x, 1, 1);
    y++;
    if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; }
  }
}
function pixLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, t = 1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  const o = Math.floor(t / 2);
  for (let n = 0; n < 700; n++) {
    ctx.fillRect(x0 - o, y0 - o, t, t);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

const GLYPH: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'], '+': ['000', '010', '111', '010', '000'], '-': ['000', '000', '111', '000', '000'],
  A: ['010', '101', '111', '101', '101'], M: ['101', '111', '111', '101', '101'], O: ['111', '101', '101', '101', '111'],
  C: ['111', '100', '100', '100', '111'], L: ['100', '100', '100', '100', '111'], P: ['111', '101', '111', '100', '100'],
  R: ['110', '101', '110', '101', '101'], Y: ['101', '101', '010', '010', '010'], N: ['110', '101', '101', '101', '101'], T: ['111', '010', '010', '010', '010'],
  B: ['110', '101', '110', '101', '110'], D: ['110', '101', '101', '101', '110'], E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'], G: ['111', '100', '101', '101', '111'], H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'], J: ['001', '001', '001', '101', '111'], K: ['101', '101', '110', '101', '101'],
  Q: ['111', '101', '101', '111', '001'], S: ['111', '100', '111', '001', '111'], U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'], W: ['101', '101', '111', '111', '101'], X: ['101', '101', '010', '101', '101'],
  Z: ['111', '001', '010', '100', '111'], '!': ['010', '010', '010', '000', '010'], ':': ['000', '010', '000', '010', '000'],
};

/** Total Weapon Overclock stacks for the current run. */
function ocTier(eng: Engine): number {
  const o = eng.overclock;
  return o.dmg + o.multi + o.rate + o.super;
}
function glyphs(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, s: number) {
  for (let i = 0; i < text.length; i++) {
    const g = GLYPH[text[i]];
    if (!g) continue;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') ctx.fillRect(x + (i * 4 + c) * s, y + r * s, s, s);
  }
}
function drawText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, color: string, s: number) {
  const x = Math.round(cx - ((text.length * 4 - 1) * s) / 2);
  y = Math.round(y);
  ctx.fillStyle = '#10081c';
  glyphs(ctx, text, x + s, y, s); glyphs(ctx, text, x - s, y, s); glyphs(ctx, text, x, y + s, s); glyphs(ctx, text, x, y - s, s);
  ctx.fillStyle = color;
  glyphs(ctx, text, x, y, s);
}

function drawHudText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 8, align: CanvasTextAlign = 'left') {
  ctx.save();
  ctx.font = `900 ${size}px monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#05090c';
  ctx.strokeText(text, Math.round(x), Math.round(y));
  ctx.fillStyle = color;
  ctx.fillText(text, Math.round(x), Math.round(y));
  ctx.restore();
}

const SHUR = [
  ['...#...', '...#...', '..###..', '#######', '..###..', '...#...', '...#...'],
  ['##...##', '###.###', '.#####.', '..###..', '.#####.', '###.###', '##...##'],
];

function drawSpr(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, sp: SpriteSet, x: number, y: number, face: number, sx: number, sy: number, hover: number) {
  const w = Math.round(sp.S * sx), h = Math.round(sp.S * sy);
  const dy = Math.round(y + sp.fo - hover - sp.foot * sy);
  if (face < 0) {
    ctx.save(); ctx.translate(Math.round(x), 0); ctx.scale(-1, 1);
    ctx.drawImage(img, -Math.round(w / 2), dy, w, h);
    ctx.restore();
  } else ctx.drawImage(img, Math.round(x - w / 2), dy, w, h);
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  const s = getShadow(w);
  ctx.drawImage(s, Math.round(x - s.width / 2), Math.round(y - s.height / 2));
}

// ── main ─────────────────────────────────────────────────────────────────────
export function renderFrame(eng: Engine) {
  const ctx = eng.ctx, c = getCache(eng), j = getJuice(eng);
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  const sh = eng.shakeAmt;
  const shx = sh > 0.3 ? Math.round((Math.random() * 2 - 1) * sh) : 0, shy = sh > 0.3 ? Math.round((Math.random() * 2 - 1) * sh) : 0;
  const camX = Math.round(eng.cam.x) + shx, camY = Math.round(eng.cam.y) + shy;
  const anim = eng.anim;
  ctx.fillStyle = '#05080a';
  ctx.fillRect(0, 0, LW, LH);

  // ground
  const tx0 = Math.max(0, Math.floor(camX / TILE)), ty0 = Math.max(0, Math.floor(camY / TILE));
  const tx1 = Math.min(c.tN - 1, Math.floor((camX + LW) / TILE)), ty1 = Math.min(c.tN - 1, Math.floor((camY + LH) / TILE));
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) ctx.drawImage(c.tiles[c.variants[ty * c.tN + tx]], tx * TILE - camX, ty * TILE - camY);

  // persistent battle scars & slime splats
  for (const dc of j.decals) {
    const sx = Math.round(dc.x - camX), sy = Math.round(dc.y - camY);
    if (sx < -30 || sx > LW + 30 || sy < -30 || sy > LH + 30) continue;
    const fade = Math.min(1, dc.life / 4);
    ctx.globalAlpha = (dc.kind === 'scorch' ? 0.38 : 0.32) * fade;
    ctx.fillStyle = dc.color;
    pixDisc(ctx, sx, sy, Math.max(2, Math.round(dc.r * 0.7)));
    if (dc.kind === 'splat') {
      ctx.fillRect(sx + Math.round(Math.cos(dc.seed) * dc.r), sy + Math.round(Math.sin(dc.seed) * dc.r * 0.6), 2, 2);
      ctx.fillRect(sx + Math.round(Math.cos(dc.seed + 2.1) * dc.r * 0.9), sy + Math.round(Math.sin(dc.seed + 2.1) * dc.r * 0.5), 2, 1);
    } else {
      ctx.globalAlpha = 0.22 * fade;
      ctx.fillStyle = '#050608';
      pixDisc(ctx, sx, sy, Math.max(1, Math.round(dc.r * 0.35)));
    }
  }
  ctx.globalAlpha = 1;

  drawZones(eng, ctx, camX, camY);
  drawTelegraphs(eng, ctx, camX, camY);
  if (j.drop) drawSupplyDrop(eng, ctx, j.drop, camX, camY);
  if (eng.armoryCrate) drawArmoryBeacon(eng, ctx, eng.armoryCrate, camX, camY);
  if (eng.rival) drawRivalGround(eng, ctx, camX, camY);

  // flat pickups
  for (const g of eng.gems) {
    const sx = Math.round(g.x - camX), sy = Math.round(g.y - camY);
    if (sx < -10 || sx > LW + 10 || sy < -10 || sy > LH + 10) continue;
    const bob = Math.round(Math.sin(g.t * 5) * 1.5);
    shadow(ctx, sx, sy + 5, 7);
    const img = getPickupSprite(g.tier === 3 ? 'gem3' : g.tier === 2 ? 'gem2' : 'gem1');
    ctx.drawImage(img, sx - 7, sy - 9 + bob);
    if (Math.floor(g.t * 3) % 5 === 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(sx + 3, sy - 7 + bob, 1, 1); ctx.fillRect(sx + 2, sy - 6 + bob, 3, 1); ctx.fillRect(sx + 3, sy - 5 + bob, 1, 1); }
  }
  for (const k of eng.pickups) {
    const sx = Math.round(k.x - camX), sy = Math.round(k.y - camY);
    if (sx < -10 || sx > LW + 10 || sy < -10 || sy > LH + 10) continue;
    const bob = Math.round(Math.sin(k.t * 4) * 1.5);
    shadow(ctx, sx, sy + 5, 8);
    const img = getPickupSprite(k.type);
    if (k.type === 'coin') {
      const w = Math.max(2, Math.round(14 * Math.abs(Math.cos(k.t * 5))));
      ctx.drawImage(img, sx - Math.round(w / 2), sy - 9 + bob, w, 14);
    } else ctx.drawImage(img, sx - 7, sy - 10 + bob);
  }
  for (const m of eng.mines) {
    const sx = Math.round(m.x - camX), sy = Math.round(m.y - camY);
    shadow(ctx, sx, sy + 2, 10);
    ctx.fillStyle = '#10081c'; pixDisc(ctx, sx, sy, 5);
    ctx.fillStyle = '#4a5260'; pixDisc(ctx, sx, sy, 4);
    ctx.fillStyle = '#7a8494'; ctx.fillRect(sx - 2, sy - 3, 3, 1);
    ctx.fillStyle = m.arm > 0 || Math.floor(m.blink * 4) % 2 ? '#ff3a3a' : '#601818'; ctx.fillRect(sx - 1, sy - 1, 2, 2);
  }

  // y-sorted entities
  const list = c.list; list.length = 0;
  const p = eng.p;
  for (const e of eng.enemies) {
    const sx = e.x - camX, sy = e.y - camY;
    if (sx < -50 || sx > LW + 50 || sy < -70 || sy > LH + 50) continue;
    list.push({ y: e.y, k: 1, o: e });
  }
  for (const cr of eng.crates) { const sy = cr.y - camY, sx = cr.x - camX; if (sx > -20 && sx < LW + 20 && sy > -20 && sy < LH + 30) list.push({ y: cr.y, k: 3, o: cr }); }
  for (const t of eng.turrets) list.push({ y: t.y, k: 4, o: t });
  if (eng.decoy) list.push({ y: eng.decoy.y, k: 5, o: eng.decoy });
  if (j.loot) list.push({ y: j.loot.y, k: 6, o: j.loot });
  if (eng.armoryCrate) list.push({ y: eng.armoryCrate.y, k: 7, o: eng.armoryCrate });
  if (eng.rival) list.push({ y: eng.rival.y, k: 8, o: eng.rival });
  if (eng.rival?.decoy) list.push({ y: eng.rival.decoy.y, k: 9, o: eng.rival.decoy });
  if (eng.phase !== 'dying' && eng.phase !== 'ended') list.push({ y: p.y, k: 2, o: p });
  list.sort((a, b) => a.y - b.y);

  const props = eng.props;
  let lo = 0, hi = props.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (props[mid].y < camY - 4) lo = mid + 1; else hi = mid; }
  let pi = lo;
  const glows: { x: number; y: number; col: number }[] = [];
  const drawProp = (i: number) => {
    const pr = props[i], sp = pr.sp;
    const sx = Math.round(pr.x - camX), sy = Math.round(pr.y - camY);
    if (sx < -30 || sx > LW + 30) return;
    shadow(ctx, sx, sy - 1, sp.w * 0.8);
    const dx = sx - Math.round(sp.w / 2), dy = sy - sp.h;
    if (pr.flip && sp.glow === undefined) {
      ctx.save(); ctx.translate(sx, 0); ctx.scale(-1, 1); ctx.drawImage(sp.canvas, -Math.round(sp.w / 2), dy); ctx.restore();
    } else ctx.drawImage(sp.canvas, dx, dy);
    if (sp.glow !== undefined) glows.push({ x: sx, y: dy + sp.glowY, col: sp.glow });
  };
  for (const it of list) {
    while (pi < props.length && props[pi].y <= it.y) drawProp(pi++);
    switch (it.k) {
      case 1: drawEnemy(eng, ctx, it.o as Enemy, camX, camY); break;
      case 2: drawPlayer(eng, ctx, camX, camY); break;
      case 3: {
        const cr = it.o as { x: number; y: number; flash: number };
        const sx = Math.round(cr.x - camX), sy = Math.round(cr.y - camY);
        shadow(ctx, sx, sy + 6, 18);
        ctx.drawImage(getPickupSprite(cr.flash > 0 ? 'crate_hit' : 'crate'), sx - 10, sy - 14);
        break;
      }
      case 4: {
        const t = it.o as { x: number; y: number; ang: number; t: number };
        const sx = Math.round(t.x - camX), sy = Math.round(t.y - camY);
        shadow(ctx, sx, sy + 3, 14);
        ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 6, sy - 5, 13, 10);
        ctx.fillStyle = '#4a5a70'; ctx.fillRect(sx - 5, sy - 4, 11, 8);
        ctx.fillStyle = '#7a8aa4'; ctx.fillRect(sx - 5, sy - 4, 11, 2);
        ctx.fillStyle = '#10081c'; pixLine(ctx, sx, sy - 3, sx + Math.cos(t.ang) * 9, sy - 3 + Math.sin(t.ang) * 9, 3);
        ctx.fillStyle = '#5fe3ff'; pixLine(ctx, sx, sy - 3, sx + Math.cos(t.ang) * 8, sy - 3 + Math.sin(t.ang) * 8, 1);
        ctx.fillStyle = Math.floor(anim * 6) % 2 ? '#5fe3ff' : '#2a6a8a'; ctx.fillRect(sx - 1, sy, 3, 2);
        if (t.t < 2 && Math.floor(anim * 10) % 2) { ctx.globalAlpha = 0.5; ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 6, sy - 5, 13, 10); ctx.globalAlpha = 1; }
        break;
      }
      case 5: {
        const d = it.o as { x: number; y: number; t: number; max: number };
        const sx = d.x - camX, sy = d.y - camY;
        shadow(ctx, sx, sy + eng.heroSp.fo, 14);
        ctx.globalAlpha = 0.55 + Math.sin(anim * 18) * 0.15;
        drawSpr(ctx, tintCanvas(eng.heroSp.frames[0], 0x5fe3ff, 0.65), eng.heroSp, sx, sy, 1, 1, 1, 0);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#5fe3ff'; pixRing(ctx, Math.round(sx), Math.round(sy + eng.heroSp.fo), 10 + Math.round((1 - d.t / d.max) * 3));
        break;
      }
      case 6: drawLootBug(eng, ctx, it.o as LootBug, camX, camY); break;
      case 7: drawArmoryCrate(eng, ctx, it.o as ArmoryCrate, camX, camY); break;
      case 8: drawRival(eng, ctx, it.o as Rival, camX, camY); break;
      case 9: drawRivalDecoy(eng, ctx, it.o as RivalDecoy, camX, camY); break;
    }
  }
  while (pi < props.length && props[pi].y < camY + LH + 60) drawProp(pi++);

  // companions & Relic orbit saws
  drawDrones(eng, ctx, camX, camY);
  drawOrbit(eng, ctx, camX, camY);
  if (j.relics.saw > 0 && eng.phase !== 'dying') drawRelicSaws(eng, ctx, j.relics.saw, j.sawAng, camX, camY);

  // light pass
  ctx.globalCompositeOperation = 'lighter';
  for (const g of glows) { ctx.globalAlpha = 0.85; ctx.drawImage(getGlow(g.col, 26), g.x - 26, g.y - 26); }
  if (eng.phase !== 'dying') {
    const feverOn = j.feverT > 0;
    ctx.globalAlpha = feverOn ? 0.82 : 0.55;
    const gc = getGlow(feverOn ? 0xffd24a : eng.hero.sprite.accent, feverOn ? 44 : 34);
    ctx.drawImage(gc, Math.round(p.x - camX) - Math.round(gc.width / 2), Math.round(p.y - camY) - Math.round(gc.height / 2));
    // Weapon Overclock: gold/crimson aura that intensifies with each stack
    const ocT = ocTier(eng);
    if (ocT > 0) {
      const px0 = Math.round(p.x - camX), py0 = Math.round(p.y - camY);
      const pulse = 0.75 + Math.sin(anim * 9) * 0.25;
      ctx.globalAlpha = Math.min(0.9, 0.3 + ocT * 0.07) * pulse;
      const gRed = getGlow(0xff3b4a, 46);
      ctx.drawImage(gRed, px0 - Math.round(gRed.width / 2), py0 - Math.round(gRed.height / 2));
      ctx.globalAlpha = Math.min(0.85, 0.28 + ocT * 0.06) * pulse;
      const gGold = getGlow(0xffd24a, 32);
      ctx.drawImage(gGold, px0 - Math.round(gGold.width / 2), py0 - Math.round(gGold.height / 2));
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  drawAim(eng, ctx, camX, camY);
  drawBullets(eng, ctx, c, camX, camY);
  drawBeams(eng, ctx, camX, camY);
  if (eng.rival) drawRivalOverlay(eng, ctx, c, camX, camY);

  // particles
  for (let pass = 0; pass < 2; pass++) {
    ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
    for (const q of eng.particles) {
      if (q.add !== (pass === 1)) continue;
      const sx = Math.round(q.x - camX), sy = Math.round(q.y - camY - q.z);
      if (sx < -80 || sx > LW + 80 || sy < -80 || sy > LH + 80) continue;
      const f = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      if (q.kind === 'ring') {
        ctx.globalAlpha = Math.min(1, f * 1.4) * 0.9;
        pixRing(ctx, sx, sy, Math.round((q.max - q.life) * q.grow));
      } else if (q.kind === 'smoke') {
        ctx.globalAlpha = f * 0.4;
        const s = Math.max(1, Math.round(q.size));
        ctx.fillRect(sx - (s >> 1), sy - (s >> 1), s, s);
      } else if (q.kind === 'casing') {
        ctx.globalAlpha = 1; ctx.fillRect(sx, sy, 1, 2);
      } else {
        ctx.globalAlpha = Math.min(1, f * 1.8);
        const s = Math.max(1, Math.round(q.size * (0.5 + f * 0.5)));
        ctx.fillRect(sx, sy, s, s);
      }
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  // damage numbers
  for (const f of eng.floaters) {
    const sx = f.x - camX, sy = f.y - camY;
    if (sx < -30 || sx > LW + 30 || sy < -20 || sy > LH + 20) continue;
    const k = f.life / f.max;
    ctx.globalAlpha = Math.min(1, k * 2.5);
    const s = f.big ? (k > 0.88 ? 3 : 2) : 1;
    drawText(ctx, f.text, sx, sy, f.color, s);
  }
  ctx.globalAlpha = 1;

  drawWeather(eng, ctx, c);

  // atmosphere
  ctx.drawImage(c.vignette, 0, 0);
  ctx.fillStyle = c.fog; ctx.fillRect(0, 0, LW, LH);
  if (j.feverT > 0) {
    const fa = 0.08 + Math.sin(anim * 11) * 0.035;
    ctx.fillStyle = `rgba(255,210,74,${fa})`;
    ctx.fillRect(0, 0, LW, 4); ctx.fillRect(0, LH - 4, LW, 4); ctx.fillRect(0, 0, 4, LH); ctx.fillRect(LW - 4, 0, 4, LH);
  }
  if (eng.buff.slow > 0) { ctx.fillStyle = 'rgba(70,130,255,0.12)'; ctx.fillRect(0, 0, LW, LH); }
  if (eng.buff.rage > 0) { ctx.fillStyle = `rgba(255,50,30,${0.05 + Math.sin(anim * 10) * 0.02})`; ctx.fillRect(0, 0, LW, LH); }
  const hpf = p.hp / p.maxHp;
  if (hpf < 0.3 && eng.phase !== 'dying') {
    const a = (0.3 - hpf) * 0.5 + Math.sin(anim * 6) * 0.03;
    ctx.fillStyle = `rgba(200,20,40,${Math.max(0, a)})`;
    ctx.fillRect(0, 0, LW, 6); ctx.fillRect(0, LH - 6, LW, 6); ctx.fillRect(0, 0, 6, LH); ctx.fillRect(LW - 6, 0, 6, LH);
  }
  if (p.flash > 0) { ctx.fillStyle = `rgba(255,60,60,${p.flash * 1.4})`; ctx.fillRect(0, 0, LW, LH); }
  if (eng.phase === 'dying') { ctx.fillStyle = `rgba(0,0,0,${Math.min(0.7, (1.3 - eng.deathT) * 0.6)})`; ctx.fillRect(0, 0, LW, LH); }

  // directional arrows + crisp HUD overlays
  if (eng.phase === 'playing' || eng.phase === 'paused') {
    drawWaveFlowOverlay(eng, ctx);
    if (j.loot) drawEdgeArrow(ctx, j.loot.x, j.loot.y, camX, camY, '#ffd24a', 'LOOT', anim);
    if (j.drop) drawEdgeArrow(ctx, j.drop.x, j.drop.y, camX, camY, '#2ff0c0', 'DROP', anim);
    if (eng.armoryCrate) drawEdgeArrow(ctx, eng.armoryCrate.x, eng.armoryCrate.y, camX, camY, '#ffd24a', 'ARMORY', anim);
    if (eng.rival) drawEdgeArrow(ctx, eng.rival.x, eng.rival.y, camX, camY, '#ff4f8a', 'RIVAL', anim);
    drawRunOverlay(eng, ctx);
  }
}

// ── wave flow: armory crate, countdown, FIGHT!, weapon break, Overclock unlock ──
function bannerBand(ctx: CanvasRenderingContext2D, y: number, h: number, border: string, fill = 'rgba(5,9,12,0.74)') {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(0, y, LW, h);
  ctx.fillStyle = border;
  ctx.fillRect(0, y, LW, 1); ctx.fillRect(0, y + h - 1, LW, 1);
  ctx.globalAlpha *= 0.22;
  ctx.fillRect(0, y + 1, LW, 2);
  ctx.restore();
}

function drawArmoryBeacon(eng: Engine, ctx: CanvasRenderingContext2D, cr: ArmoryCrate, camX: number, camY: number) {
  const sx = Math.round(cr.x - camX), sy = Math.round(cr.y - camY);
  if (sx < -60 || sx > LW + 60 || sy < -60 || sy > LH + 60) return;
  const t = eng.anim, pulse = (t * 1.4) % 1, pulse2 = (t * 1.05 + 0.5) % 1;
  ctx.save();
  ctx.fillStyle = '#ffd24a';
  ctx.globalAlpha = 0.2 + Math.sin(t * 6) * 0.07;
  pixDisc(ctx, sx, sy + 5, 17);
  ctx.globalAlpha = 0.9 * (1 - pulse);
  pixRing(ctx, sx, sy + 5, 15 + Math.round(pulse * 22));
  ctx.fillStyle = '#38f0ff';
  ctx.globalAlpha = 0.85 * (1 - pulse2);
  pixRing(ctx, sx, sy + 5, 11 + Math.round(pulse2 * 26));
  // rotating sparkle ticks
  ctx.fillStyle = '#ffe45a';
  ctx.globalAlpha = 0.75 + Math.sin(t * 9) * 0.25;
  for (let i = 0; i < 4; i++) {
    const a = t * 1.8 + i * Math.PI / 2;
    ctx.fillRect(Math.round(sx + Math.cos(a) * 23), Math.round(sy + 5 + Math.sin(a) * 12), 2, 2);
  }
  ctx.restore();
}

function drawArmoryCrate(eng: Engine, ctx: CanvasRenderingContext2D, cr: ArmoryCrate, camX: number, camY: number) {
  const sx = Math.round(cr.x - camX), sy = Math.round(cr.y - camY);
  if (sx < -44 || sx > LW + 44 || sy < -54 || sy > LH + 44) return;
  const bob = Math.round(Math.sin(eng.anim * 4.5) * 1.5);
  const blink = Math.floor(eng.anim * 7) % 2 === 0;
  // gold + cyan halo
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.9;
  ctx.drawImage(getGlow(0xffd24a, 34), sx - 34, sy - 34 + bob);
  ctx.globalAlpha = 0.55 + Math.sin(eng.anim * 8) * 0.18;
  ctx.drawImage(getGlow(0x38f0ff, 24), sx - 24, sy - 24 + bob);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  shadow(ctx, sx, sy + 9, 24);
  // armory crate body (34×34 from the 24×24 crate sprite)
  const img = getPickupSprite('crate');
  ctx.drawImage(img, sx - 17, sy - 23 + bob, 34, 34);
  // gold frame
  ctx.fillStyle = '#8a4a08';
  ctx.fillRect(sx - 19, sy - 24 + bob, 38, 2); ctx.fillRect(sx - 19, sy + 10 + bob, 38, 2);
  ctx.fillRect(sx - 19, sy - 24 + bob, 2, 36); ctx.fillRect(sx + 17, sy - 24 + bob, 2, 36);
  ctx.fillStyle = blink ? '#ffe45a' : '#ffd24a';
  ctx.fillRect(sx - 18, sy - 25 + bob, 36, 1); ctx.fillRect(sx - 18, sy + 11 + bob, 36, 1);
  ctx.fillRect(sx - 19, sy - 23 + bob, 1, 34); ctx.fillRect(sx + 18, sy - 23 + bob, 1, 34);
  // glowing cyan core with gold star
  ctx.fillStyle = '#051418';
  ctx.fillRect(sx - 6, sy - 13 + bob, 12, 12);
  ctx.fillStyle = blink ? '#38f0ff' : '#1a8aa0';
  ctx.fillRect(sx - 5, sy - 12 + bob, 10, 10);
  ctx.fillStyle = blink ? '#ffffff' : '#ffd24a';
  ctx.fillRect(sx - 1, sy - 10 + bob, 2, 6); ctx.fillRect(sx - 3, sy - 8 + bob, 6, 2);
  // spinning sparkles
  ctx.fillStyle = '#ffffff';
  const sp = Math.floor(eng.anim * 9) % 4;
  ctx.fillRect(sx - 14 + sp * 8, sy - 22 - sp * 2 + bob, 2, 2);
  ctx.fillStyle = '#38f0ff';
  ctx.fillRect(sx + 14 - sp * 7, sy - 18 + sp * 2 + bob, 2, 2);
  // labels
  drawHudText(ctx, 'ARMORY', sx, sy - 32 + bob, '#ffe45a', 8, 'center');
  if (blink) drawHudText(ctx, 'WALK OVER!', sx, sy + 19 + bob, '#38f0ff', 6, 'center');
}

function drawWaveFlowOverlay(eng: Engine, ctx: CanvasRenderingContext2D) {
  const anim = eng.anim;
  const cx = LW / 2;

  // Weapon break: top/center timer + Arabic + drain bar
  if (eng.waveState === 'weapon_break') {
    const sec = Math.max(0, Math.ceil(eng.weaponBreakT));
    const frac = Math.max(0, Math.min(1, eng.weaponBreakT / 10));
    const blink = sec <= 3 && Math.floor(anim * 6) % 2 === 0;
    bannerBand(ctx, 38, 62, blink ? '#ff5a4a' : '#38f0ff');
    drawHudText(ctx, `WEAPON DROP — ${sec}s`, cx, 51, blink ? '#ff6a5a' : '#ffe45a', 12, 'center');
    drawHudText(ctx, 'استراحة الأسلحة', cx, 66, '#9fe8ff', 10, 'center');
    ctx.fillStyle = '#05090c'; ctx.fillRect(cx - 70, 77, 140, 7);
    ctx.fillStyle = '#123038'; ctx.fillRect(cx - 69, 78, 138, 5);
    const w = Math.max(1, Math.round(138 * frac));
    ctx.fillStyle = '#ffd24a'; ctx.fillRect(cx - 69, 78, w, 5);
    ctx.fillStyle = '#38f0ff'; ctx.fillRect(cx - 69, 78, Math.max(1, Math.round(w * 0.4)), 2);
    drawHudText(ctx, 'GRAB THE ARMORY CRATE! • خذ صندوق السلاح', cx, 92, '#ffd24a', 6, 'center');
  }

  // Wave countdown: WAVE X / الموجة X + large ticking 5→1
  if (eng.waveState === 'countdown') {
    const remain = Math.max(0, eng.waveCountdown);
    const sec = Math.max(1, Math.ceil(remain));
    const frac = remain - Math.floor(remain);
    bannerBand(ctx, 36, 74, sec <= 2 ? '#ff5a4a' : '#ffd24a');
    drawText(ctx, `WAVE ${eng.wave}`, cx, 41, '#ffe45a', 2);
    drawHudText(ctx, `الموجة ${eng.wave}`, cx, 58, '#ffffff', 10, 'center');
    const pop = frac > 0.78 ? 6 : 5;
    const numCol = sec <= 2 ? '#ff6a5a' : '#ffe45a';
    // pulse ring behind the big number
    ctx.fillStyle = numCol;
    ctx.globalAlpha = 0.35 + 0.35 * (1 - frac);
    pixRing(ctx, Math.round(cx), 86, 13 + Math.round((1 - frac) * 6));
    ctx.globalAlpha = 1;
    drawText(ctx, String(sec), cx, Math.round(86 - (pop * 5) / 2), numCol, pop);
    // red sub-tick dots
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i < sec ? '#ffd24a' : '#3a2a10';
      ctx.fillRect(cx - 18 + i * 8, 104, 5, 2);
    }
  }

  // Weapon Overclock unlock banner (Wave 8+)
  if (eng.overclockUnlockT > 0) {
    const k = eng.overclockUnlockT / 3.6; // 1 → 0
    const a = Math.min(1, (1 - k) * 10, k * 2.2);
    const pulse = 0.5 + 0.5 * Math.sin(anim * 12);
    ctx.save();
    ctx.globalAlpha = a;
    bannerBand(ctx, 112, 56, pulse > 0.5 ? '#ffd24a' : '#ff3b4a', 'rgba(24,4,8,0.86)');
    ctx.fillStyle = '#ff3b4a';
    ctx.globalAlpha = a * 0.22 * pulse;
    ctx.fillRect(0, 113, LW, 54);
    ctx.globalAlpha = a;
    drawText(ctx, 'WAVE 8: OVERCLOCK UNLOCKED!', cx + 1, 118, '#ff3b4a', 2);
    drawText(ctx, 'WAVE 8: OVERCLOCK UNLOCKED!', cx, 117, '#ffe45a', 2);
    drawHudText(ctx, 'تم فتح التطوير الجبار!', cx, 136, '#ffb45a', 12, 'center');
    drawHudText(ctx, 'LEVEL-UP CARDS CAN NOW STACK OVERCLOCK BOOSTS', cx, 153, '#fff2c0', 6, 'center');
    // moving shine sparkles across the band
    for (let i = 0; i < 10; i++) {
      const sx = Math.round(((anim * 70 + i * 53) % (LW + 20)) - 10);
      const sy = 114 + ((i * 17) % 50);
      ctx.fillStyle = i % 2 ? '#ffd24a' : '#ff8a4a';
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.restore();
  }

  // FIGHT! flash at wave start
  if (eng.fightT > 0) {
    const f = eng.fightT / 1.1;
    const a = Math.min(1, f * 2.4);
    const pop = f > 0.82 ? 4 : 3;
    ctx.save();
    ctx.globalAlpha = a;
    drawText(ctx, 'FIGHT!', cx + 1, 78 + 1, '#ff3b4a', pop);
    drawText(ctx, 'FIGHT!', cx, 78, '#ffe45a', pop);
    drawHudText(ctx, 'قِتال!', cx, 78 + pop * 7 + 2, '#ffffff', 9, 'center');
    ctx.restore();
  }
}

// ── layers ───────────────────────────────────────────────────────────────────
function drawSupplyDrop(eng: Engine, ctx: CanvasRenderingContext2D, d: SupplyDrop, camX: number, camY: number) {
  const sx = Math.round(d.x - camX), sy = Math.round(d.y - camY), r = Math.round(d.r);
  if (sx < -r - 20 || sx > LW + r + 20 || sy < -r - 50 || sy > LH + r + 20) return;
  const rvD = eng.rival && !eng.rival.dead ? eng.rival : null;
  const pInD = Math.hypot(eng.p.x - d.x, eng.p.y - d.y) <= d.r + eng.p.r;
  const rInD = !!rvD && Math.hypot(rvD.x - d.x, rvD.y - d.y) <= d.r + rvD.r;
  const contested = pInD && rInD && d.dropT <= 0;
  const pulse = Math.sin(eng.anim * 7) * 0.1;
  ctx.fillStyle = '#2ff0c0';
  ctx.globalAlpha = 0.12 + pulse;
  pixDisc(ctx, sx, sy, r);
  if (contested) {
    // Both fighters inside: magenta contest flash
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.1 + Math.abs(Math.sin(eng.anim * 9)) * 0.14;
    pixDisc(ctx, sx, sy, r);
    ctx.globalAlpha = 0.55 + Math.sin(eng.anim * 14) * 0.3;
    pixRing(ctx, sx, sy, r + 2);
  }
  if (d.prog > 0) {
    ctx.fillStyle = '#ffd24a';
    ctx.globalAlpha = 0.25;
    pixDisc(ctx, sx, sy, Math.max(2, Math.round(r * (d.prog / d.need))));
  }
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = d.prog > 0 ? '#ffd24a' : '#2ff0c0';
  pixRing(ctx, sx, sy, r);
  pixRing(ctx, sx, sy, r - 1);
  ctx.globalAlpha = 1;

  // Parachute crate dropping in
  const h = d.dropT > 0 ? Math.round((d.dropT / 0.75) * 90) : Math.round(Math.sin(eng.anim * 5) * 1.5);
  shadow(ctx, sx, sy + 4, 16);
  ctx.drawImage(getPickupSprite('crate'), sx - 10, sy - 12 - h);
  if (d.dropT > 0) {
    ctx.fillStyle = '#e8f8ff';
    pixDisc(ctx, sx, sy - 26 - h, 8);
    ctx.fillStyle = '#10081c';
    pixLine(ctx, sx - 6, sy - 20 - h, sx - 4, sy - 10 - h, 1);
    pixLine(ctx, sx + 6, sy - 20 - h, sx + 4, sy - 10 - h, 1);
  }
  const label = d.prog > 0 ? `${Math.round((d.prog / d.need) * 100)}%` : 'HOLD';
  drawHudText(ctx, label, sx, sy - r - 6, d.prog > 0 ? '#ffd24a' : '#2ff0c0', 7, 'center');
  // Rival capture bar (magenta) when the shinobi is claiming the crate
  if (rvD && rvD.captureProg > 0.01 && d.dropT <= 0) {
    const frac = Math.min(1, rvD.captureProg / (d.need + 0.35));
    const rw = 34, rbx = sx - 17, rby = sy - r - 19;
    ctx.fillStyle = '#05090c'; ctx.fillRect(rbx - 1, rby - 1, rw + 2, 5);
    ctx.fillStyle = '#3a1424'; ctx.fillRect(rbx, rby, rw, 3);
    ctx.fillStyle = '#ff4f8a'; ctx.fillRect(rbx, rby, Math.max(1, Math.round(rw * frac)), 3);
    drawHudText(ctx, `RIVAL ${Math.round(frac * 100)}%`, sx, rby - 6, '#ff8ab0', 6, 'center');
  }
  if (contested) {
    const blink = Math.floor(eng.anim * 8) % 2 === 0;
    drawHudText(ctx, 'CONTESTED!', sx, sy + r + 9, blink ? '#ffffff' : '#ff4f8a', 7, 'center');
  }
}

function drawLootBug(eng: Engine, ctx: CanvasRenderingContext2D, lb: LootBug, camX: number, camY: number) {
  const sx = Math.round(lb.x - camX), sy = Math.round(lb.y - camY);
  if (sx < -24 || sx > LW + 24 || sy < -24 || sy > LH + 24) return;
  const bob = Math.round(Math.sin(eng.anim * 14) * 1.5);
  const flap = Math.floor(eng.anim * 22) % 2;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.75;
  ctx.drawImage(getGlow(0xffd24a, 20), sx - 20, sy - 20);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  shadow(ctx, sx, sy + 6, 16);

  // Shimmering wings
  ctx.fillStyle = '#fff3b0';
  ctx.fillRect(sx - 9, sy - 5 + bob - flap, 6, 3);
  ctx.fillRect(sx + 3, sy - 5 + bob - flap, 6, 3);
  // Golden shell body
  ctx.fillStyle = '#10081c'; pixDisc(ctx, sx, sy + bob, 8);
  ctx.fillStyle = lb.flash > 0 ? '#ffffff' : '#ffaa1a'; pixDisc(ctx, sx, sy + bob, 7);
  ctx.fillStyle = lb.flash > 0 ? '#ffffff' : '#ffd84a'; pixDisc(ctx, sx - 1, sy - 1 + bob, 5);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 3, sy - 4 + bob, 2, 2);
  // Sparkling eyes
  ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 3, sy + 1 + bob, 2, 2); ctx.fillRect(sx + 2, sy + 1 + bob, 2, 2);
  ctx.fillStyle = '#2ff0c0'; ctx.fillRect(sx - 3, sy + 1 + bob, 1, 1); ctx.fillRect(sx + 2, sy + 1 + bob, 1, 1);

  // Mini HP bar + escape timer bar
  const w = 18;
  ctx.fillStyle = '#05090c'; ctx.fillRect(sx - 9, sy - 15, w, 5);
  ctx.fillStyle = '#ffd24a'; ctx.fillRect(sx - 8, sy - 14, Math.max(1, Math.round((w - 2) * (lb.hp / lb.maxHp))), 2);
  ctx.fillStyle = '#ff6a4a'; ctx.fillRect(sx - 8, sy - 11, Math.max(1, Math.round((w - 2) * (lb.life / lb.maxLife))), 1);
}

function drawRelicSaws(eng: Engine, ctx: CanvasRenderingContext2D, lv: number, ang: number, camX: number, camY: number) {
  const count = Math.min(5, lv);
  const p = eng.p;
  const fr = SHUR[Math.floor(eng.anim * 22) % 2];
  for (let i = 0; i < count; i++) {
    const a = ang + (i * Math.PI * 2) / count;
    const bx = Math.round(p.x - camX + Math.cos(a) * 36);
    const by = Math.round(p.y - camY + 2 + Math.sin(a) * 32);
    ctx.fillStyle = '#10081c';
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (fr[r][c] === '#') ctx.fillRect(bx - 3 + c + ox, by - 3 + r + oy, 1, 1);
    }
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      if (fr[r][c] === '#') {
        ctx.fillStyle = r === 3 && c === 3 ? '#ff4f6d' : '#ffd24a';
        ctx.fillRect(bx - 3 + c, by - 3 + r, 1, 1);
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45;
    ctx.drawImage(getGlow(0xffd24a, 9), bx - 9, by - 9);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

function drawEdgeArrow(ctx: CanvasRenderingContext2D, wx: number, wy: number, camX: number, camY: number, color: string, label: string, anim: number) {
  const sx = wx - camX, sy = wy - camY;
  if (sx > 16 && sx < LW - 16 && sy > 16 && sy < LH - 16) return;
  const cx = LW / 2, cy = LH / 2;
  const dx = sx - cx, dy = sy - cy;
  const ang = Math.atan2(dy, dx);
  const padX = 24, padY = 54;
  const tx = Math.abs(Math.cos(ang)) > 0.001 ? (LW / 2 - padX) / Math.abs(Math.cos(ang)) : 9999;
  const ty = Math.abs(Math.sin(ang)) > 0.001 ? (LH / 2 - padY) / Math.abs(Math.sin(ang)) : 9999;
  const d = Math.min(tx, ty);
  const pulse = Math.sin(anim * 10) * 2;
  const ax = Math.round(cx + Math.cos(ang) * (d + pulse));
  const ay = Math.round(cy + Math.sin(ang) * (d + pulse));
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(ang);
  ctx.fillStyle = '#05090c';
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
  ctx.restore();
  drawHudText(ctx, label, ax, ay + 11, color, 6, 'center');
}

function drawRunOverlay(eng: Engine, ctx: CanvasRenderingContext2D) {
  const j = getJuice(eng);

  // Combo & Fever badge — tucked neatly under HP box (left)
  if (j.combo >= 3 || j.feverT > 0) {
    const x = 10, y = 52;
    if (j.feverT > 0) {
      drawHudText(ctx, `FEVER! x2 COINS`, x, y, '#ffd24a', 8, 'left');
      const w = 68;
      ctx.fillStyle = '#05090c'; ctx.fillRect(x, y + 6, w, 4);
      ctx.fillStyle = Math.floor(eng.anim * 10) % 2 ? '#ffd24a' : '#ff4fd8';
      ctx.fillRect(x + 1, y + 7, Math.max(1, Math.round((w - 2) * (j.feverT / 7))), 2);
      drawHudText(ctx, `x${j.combo} COMBO`, x, y + 16, '#ffffff', 7, 'left');
    } else {
      const col = j.combo >= 10 ? '#ff9a3a' : '#2ff0c0';
      drawHudText(ctx, `x${j.combo} COMBO`, x, y, col, 8, 'left');
      const w = 52;
      ctx.fillStyle = '#05090c'; ctx.fillRect(x, y + 6, w, 3);
      ctx.fillStyle = col;
      ctx.fillRect(x + 1, y + 7, Math.max(1, Math.round((w - 2) * (j.comboTimer / 3.2))), 1);
    }
  }

  // Active Relics strip — tucked neatly under Weapon box (right)
  const owned = RELIC_IDS.filter((id) => j.relics[id] > 0);
  if (owned.length > 0) {
    let rx = LW - 10;
    const ry = 46;
    for (let i = owned.length - 1; i >= 0; i--) {
      const id = owned[i];
      const meta = RELIC_META[id];
      const lv = j.relics[id];
      rx -= 20;
      ctx.fillStyle = 'rgba(5,9,12,0.82)';
      ctx.fillRect(rx, ry, 18, 15);
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 1;
      ctx.strokeRect(rx + 0.5, ry + 0.5, 17, 14);
      drawHudText(ctx, meta.icon, rx + 6, ry + 8, meta.color, 7, 'center');
      drawHudText(ctx, String(lv), rx + 14, ry + 11, '#ffffff', 6, 'center');
      rx -= 3;
    }
  }

  // Mini Versus Strip — YOU vs Shinobi Rival (status + level/kills/coins)
  drawRivalStrip(eng, ctx);
}

// ── Shinobi Rival rendering ──────────────────────────────────────────────────
function drawRivalGround(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const r = eng.rival;
  if (!r || r.dead) return;
  const anim = eng.anim;
  // Mines: soft danger disc + blinking charge + fuse bar
  for (const m of r.mines) {
    const sx = Math.round(m.x - camX), sy = Math.round(m.y - camY);
    if (sx < -40 || sx > LW + 40 || sy < -40 || sy > LH + 40) continue;
    ctx.save();
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.12 + Math.sin(anim * 6 + m.x) * 0.04;
    pixDisc(ctx, sx, sy, m.radius);
    ctx.globalAlpha = 0.5;
    pixRing(ctx, sx, sy, m.radius);
    ctx.globalAlpha = 1;
    shadow(ctx, sx, sy + 2, 10);
    ctx.fillStyle = '#10081c'; pixDisc(ctx, sx, sy, 5);
    ctx.fillStyle = m.arm > 0 ? '#6a4a56' : '#c04a70'; pixDisc(ctx, sx, sy, 4);
    ctx.fillStyle = m.arm > 0 ? '#ffd24a' : '#ff4f8a'; ctx.fillRect(sx - 2, sy - 2, 2, 2);
    ctx.fillStyle = Math.floor(m.blink * 8) % 2 ? '#ffffff' : '#ff2a55'; ctx.fillRect(sx - 1, sy - 1, 2, 2);
    const lf = Math.max(0, Math.min(1, m.life / 8));
    ctx.fillStyle = '#05090c'; ctx.fillRect(sx - 6, sy - 10, 13, 3);
    ctx.fillStyle = '#ff8ab0'; ctx.fillRect(sx - 5, sy - 9, Math.max(1, Math.round(11 * lf)), 1);
    ctx.restore();
  }
  // Turrets: base shadow + soft hostile ring in the flat layer
  for (const t of r.turrets) {
    const sx = Math.round(t.x - camX), sy = Math.round(t.y - camY);
    if (sx < -24 || sx > LW + 24 || sy < -24 || sy > LH + 24) continue;
    ctx.save();
    ctx.globalAlpha = 0.1 + Math.sin(anim * 5 + t.x) * 0.03;
    ctx.fillStyle = '#ff4f8a'; pixDisc(ctx, sx, sy + 2, 15);
    ctx.globalAlpha = 0.45; pixRing(ctx, sx, sy + 2, 15);
    ctx.globalAlpha = 1;
    shadow(ctx, sx, sy + 3, 14);
    ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 6, sy - 6, 13, 11);
    ctx.fillStyle = '#4a2a3c'; ctx.fillRect(sx - 5, sy - 5, 11, 9);
    ctx.fillStyle = '#ff4f8a'; ctx.fillRect(sx - 5, sy - 5, 11, 2);
    ctx.fillStyle = '#10081c'; pixLine(ctx, sx, sy - 1, sx + Math.cos(t.ang) * 10, sy - 1 + Math.sin(t.ang) * 10, 3);
    ctx.fillStyle = '#ff8ab0'; pixLine(ctx, sx, sy - 1, sx + Math.cos(t.ang) * 9, sy - 1 + Math.sin(t.ang) * 9, 1);
    ctx.fillStyle = Math.floor(anim * 6) % 2 ? '#ff4f8a' : '#ffd24a'; ctx.fillRect(sx - 1, sy + 2, 3, 2);
    ctx.fillStyle = '#05090c'; ctx.fillRect(sx - 6, sy - 11, 13, 3);
    ctx.fillStyle = '#5fe3ff'; ctx.fillRect(sx - 5, sy - 10, Math.max(1, Math.round(11 * Math.max(0, Math.min(1, t.t / 10)))), 1);
    ctx.restore();
  }
  // Meteor rain telegraphs
  for (const m of r.meteors) {
    const sx = Math.round(m.x - camX), sy = Math.round(m.y - camY), rr = Math.round(m.r);
    if (sx < -rr - 30 || sx > LW + rr + 30 || sy < -rr - 30 || sy > LH + rr + 30) continue;
    const prog = Math.max(0, Math.min(1, 1 - m.t / Math.max(0.01, m.delay)));
    ctx.save();
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.1 + prog * 0.16;
    pixDisc(ctx, sx, sy, rr);
    ctx.globalAlpha = 0.28 + prog * 0.3;
    pixDisc(ctx, sx, sy, Math.max(1, Math.round(rr * prog)));
    ctx.globalAlpha = 0.85;
    pixRing(ctx, sx, sy, rr); pixRing(ctx, sx, sy, rr - 1);
    // falling crimson ember with gold head
    const h = Math.round((1 - prog) * 150 + 24);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = '#ff2a55'; pixLine(ctx, sx, sy - h, sx + 8, sy - h - 18, 2);
    ctx.fillStyle = '#ffd24a'; pixDisc(ctx, sx, sy - h, 3);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawRivalOverlay(eng: Engine, ctx: CanvasRenderingContext2D, c: Cache, camX: number, camY: number) {
  const r = eng.rival;
  if (!r || r.dead) return;
  const anim = eng.anim;

  // Rival projectiles: orbs, shards, flamethrower blooms, lobbed shells
  for (const pr of r.projs) {
    const sx = Math.round(pr.x - camX), sy = Math.round(pr.y - camY);
    if (sx < -26 || sx > LW + 26 || sy < -26 || sy > LH + 26) continue;
    const gs = pr.kind === 'flame' ? 15 : pr.kind === 'lob' ? 8 : 10;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pr.kind === 'flame' ? 0.55 : 0.8;
    ctx.drawImage(getGlow(pr.color, gs), sx - gs, sy - gs);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (pr.kind === 'flame') {
      const rr = Math.max(2, Math.round(pr.r + 2));
      ctx.fillStyle = '#ff4f8a'; ctx.globalAlpha = 0.55; pixDisc(ctx, sx, sy, rr);
      ctx.fillStyle = '#ffd24a'; ctx.globalAlpha = 0.8; pixDisc(ctx, sx, sy, Math.max(1, rr - 2));
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.8; ctx.fillRect(sx, sy, 1, 1);
    } else if (pr.kind === 'shard') {
      const tx = -pr.vx * 0.035, ty = -pr.vy * 0.035;
      ctx.fillStyle = '#ff4f8a'; pixLine(ctx, sx, sy, sx + tx, sy + ty, 2);
      ctx.fillStyle = '#ffffff'; pixLine(ctx, sx, sy, sx + tx * 0.5, sy + ty * 0.5, 1);
    } else {
      const rr = Math.max(2, Math.round(pr.r));
      ctx.fillStyle = '#10081c'; pixDisc(ctx, sx, sy, rr + 1);
      ctx.fillStyle = cc(c, pr.color); pixDisc(ctx, sx, sy, rr);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 1, sy - 1, 2, 2);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Rival melee arcs
  for (const s of r.slashes) {
    const prog = 1 - s.t / s.max, sx = Math.round(s.x - camX), sy = Math.round(s.y - camY);
    if (sx < -130 || sx > LW + 130 || sy < -130 || sy > LH + 130) continue;
    const head = prog * 1.25, n = Math.max(16, Math.ceil((s.r * s.arc) / 1.6)), rin = s.r * 0.52;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const u = i / n;
      if (u > head || u < head - 0.8) continue;
      const a = s.ang - s.arc / 2 + s.arc * u, fade = 1 - (head - u) / 0.8;
      const cx = Math.cos(a), cy = Math.sin(a);
      const taper = Math.sin(Math.PI * Math.min(1, u));
      const r0 = rin + (1 - taper) * s.r * 0.3;
      for (let rr = r0; rr <= s.r; rr += 1) {
        const k = (rr - r0) / Math.max(1, s.r - r0);
        ctx.fillStyle = k > 0.82 ? '#ffffff' : k > 0.45 ? '#ff8ab0' : '#ff4f8a';
        ctx.globalAlpha = Math.max(0, fade * (0.3 + k * 0.6) * (1 - prog * 0.4));
        ctx.fillRect(Math.round(sx + cx * rr), Math.round(sy + cy * rr), 1, 1);
      }
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Ability cast telegraph: pulsing rings + aim line + label
  if (r.castKind) {
    const sx = Math.round(r.x - camX), sy = Math.round(r.y - camY);
    const prog = Math.max(0, Math.min(1, 1 - r.castT / Math.max(0.01, r.castTMax)));
    const pulse = 1 + Math.sin(anim * 24) * 0.12;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.2 + prog * 0.3;
    pixDisc(ctx, sx, sy, Math.round((r.r + 8) * pulse) + Math.round(prog * 6));
    ctx.globalAlpha = 0.9;
    pixRing(ctx, sx, sy, Math.round((r.r + 10) * pulse));
    ctx.fillStyle = '#ffffff';
    pixRing(ctx, sx, sy, Math.round((r.r + 7) * pulse));
    const len = r.castKind === 'dash' ? 92 : r.castKind === 'meteor_rain' ? Math.hypot(r.castX - r.x, r.castY - r.y) : 56;
    const dirX = r.castKind === 'meteor_rain' ? (r.castX - r.x) : r.castDx * len;
    const dirY = r.castKind === 'meteor_rain' ? (r.castY - r.y) : r.castDy * len;
    const dd = Math.hypot(dirX, dirY) || 1;
    const tx = Math.round(sx + (dirX / dd) * Math.max(len, r.r + 12));
    const ty = Math.round(sy + (dirY / dd) * Math.max(len, r.r + 12));
    const nx = Math.round(sx + (dirX / dd) * (r.r + 10));
    const ny = Math.round(sy + (dirY / dd) * (r.r + 10));
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.45 + prog * 0.35;
    pixLine(ctx, nx, ny, tx, ty, 2);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.7 + prog * 0.25;
    pixLine(ctx, nx, ny, tx, ty, 1);
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(tx - 2, ty - 2, 4, 4);
    ctx.restore();
    const label = r.castKind.replace('_', ' ').toUpperCase();
    drawHudText(ctx, label, sx, sy - r.r - 27, '#ff8ab0', 6, 'center');
  }

  // Rival Supply Drop capture ring
  const j = getJuice(eng);
  if (j.drop && j.drop.dropT <= 0 && r.captureProg > 0) {
    const sx = Math.round(r.x - camX), sy = Math.round(r.y - camY);
    const prog = Math.max(0, Math.min(1, r.captureProg / (j.drop.need + 0.35)));
    const steps = Math.max(6, Math.round(28 * prog));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ff4f8a';
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < steps; i++) {
      const a = anim * 3 + (i / 28) * Math.PI * 2;
      ctx.fillRect(Math.round(sx + Math.cos(a) * (r.r + 10)), Math.round(sy + Math.sin(a) * (r.r + 10)), 2, 2);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function drawRival(eng: Engine, ctx: CanvasRenderingContext2D, r: Rival, camX: number, camY: number) {
  const sp = r.sp, anim = eng.anim;
  const sx = Math.round(r.x - camX), sy = Math.round(r.y - camY);
  if (sx < -70 || sx > LW + 70 || sy < -90 || sy > LH + 70) return;
  const rage = r.rageT > 0;
  const moving = Math.hypot(r.vx, r.vy) > 16;
  const frame = r.castKind || r.dashT > 0 ? 4 : moving ? Math.floor(r.anim) % 4 : 0;
  let img = r.flash > 0.06 ? sp.flash[frame] : sp.frames[frame];
  if (r.flash <= 0.06) {
    if (rage) img = tintCanvas(img, 0xff2a55, 0.38);
    else if (r.mode === 'retreat') img = tintCanvas(img, 0xffb45a, 0.22);
  }
  const hover = sp.float ? sp.float + Math.sin(anim * 3) * 1.5 : 0;
  const br = Math.sin(anim * 4 + 1.3);
  const sxs = 1 - br * 0.018 + r.squash * 0.14, sys = 1 + br * 0.03 - r.squash * 0.12;

  // Hostile magenta/crimson aura + elliptical ring underneath
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = getGlow(rage ? 0xff2a55 : 0xff4f8a, 34);
  ctx.globalAlpha = (rage ? 0.68 : 0.5) + Math.sin(anim * 7) * 0.1;
  ctx.drawImage(glow, sx - Math.round(glow.width / 2), sy + 4 - Math.round(glow.height / 2));
  ctx.fillStyle = '#ff4f8a';
  ctx.globalAlpha = 0.8 + Math.sin(anim * 9) * 0.15;
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    ctx.fillRect(Math.round(sx + Math.cos(a) * 17), Math.round(sy + 5 + Math.sin(a) * 7), 1, 1);
  }
  ctx.fillStyle = rage ? '#ff2a55' : '#ffb0c8';
  for (let i = 0; i < 8; i++) {
    const a = anim * 1.7 + (i / 8) * Math.PI * 2;
    ctx.fillRect(Math.round(sx + Math.cos(a) * 20), Math.round(sy + 5 + Math.sin(a) * 8.5), 2, 2);
  }
  ctx.restore();
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  shadow(ctx, sx, sy + sp.fo - 1, sp.S * 0.55);

  // Weapon — magenta-tinted rival copy of its real weapon sprite
  const wa = r.aimAng, ws = getWeaponSprite(r.weapon.def);
  const drawWeapon = () => {
    const wx = Math.round(sx + Math.cos(wa) * 3), wy = Math.round(sy + 1 + Math.sin(wa) * 3);
    ctx.save();
    ctx.translate(wx, wy); ctx.rotate(wa);
    if (Math.cos(wa) < 0) ctx.scale(1, -1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    const wg = getGlow(0xff4f8a, 14);
    ctx.drawImage(wg, Math.round(-WEAPON_GRIP.x - wg.width / 2), Math.round(-WEAPON_GRIP.y - wg.height / 2));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(ws.canvas, -WEAPON_GRIP.x, -WEAPON_GRIP.y);
    ctx.globalAlpha = 0.42;
    ctx.drawImage(tintCanvas(ws.canvas, 0xff4f8a, 0.6), -WEAPON_GRIP.x, -WEAPON_GRIP.y);
    ctx.restore();
  };
  const behind = Math.sin(wa) < -0.55;
  if (behind) drawWeapon();

  const blink = r.inv > 0 && r.dashT <= 0 && Math.floor(anim * 22) % 2 === 0;
  ctx.globalAlpha = blink ? 0.45 : r.mode === 'retreat' ? 0.86 : 1;
  drawSpr(ctx, img, sp, sx, sy, r.face, sxs, sys, hover);
  ctx.globalAlpha = 1;
  if (!behind) drawWeapon();

  // Rival's own orbit blades (when it wields an orbit weapon)
  if (r.weapon.def.archetype === 'orbit') {
    const n = Math.max(1, Math.min(6, Math.round(r.ws.count || 1)));
    const radius = Math.max(30, Math.min(48, r.ws.radius || 36));
    const fr = SHUR[Math.floor(anim * 18) % 2];
    for (let i = 0; i < n; i++) {
      const a = r.ownOrbitAng + (i * Math.PI * 2) / n;
      const bx = Math.round(sx + Math.cos(a) * radius), by = Math.round(sy + 2 + Math.sin(a) * radius * 0.9);
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.fillStyle = '#10081c';
        for (let rr = 0; rr < 7; rr++) for (let cc2 = 0; cc2 < 7; cc2++) if (fr[rr][cc2] === '#') ctx.fillRect(bx - 3 + cc2 + ox, by - 3 + rr + oy, 1, 1);
      }
      for (let rr = 0; rr < 7; rr++) for (let cc2 = 0; cc2 < 7; cc2++) if (fr[rr][cc2] === '#') {
        ctx.fillStyle = rr === 3 && cc2 === 3 ? '#ff4f8a' : '#ffd24a';
        ctx.fillRect(bx - 3 + cc2, by - 3 + rr, 1, 1);
      }
    }
  }

  // Shield bubble
  if (r.shield > 0) {
    ctx.save();
    ctx.fillStyle = '#ff5fa8';
    ctx.globalAlpha = 0.55 + Math.sin(anim * 12) * 0.15;
    const sr = Math.round(r.r + 8);
    pixRing(ctx, sx, sy, sr); pixRing(ctx, sx, sy, sr - 1);
    ctx.fillStyle = '#5fb8ff';
    ctx.globalAlpha = 0.35;
    pixRing(ctx, sx, sy, sr - 3);
    ctx.restore();
  }

  // Overhead name + LV + HP/shield bar
  const top = Math.round(sy + sp.fo - sp.foot - sp.S - hover);
  drawHudText(ctx, `${r.hero.name.toUpperCase()} • LV.${r.level}`, sx, top - 9, '#ff8ab0', 6, 'center');
  const bw = 30, bx = Math.round(sx - bw / 2), by = top - 4;
  ctx.fillStyle = '#10081c'; ctx.fillRect(bx - 1, by - 1, bw + 2, 5);
  ctx.fillStyle = '#3a1424'; ctx.fillRect(bx, by, bw, 3);
  const hpf = Math.max(0, Math.min(1, r.hp / Math.max(1, r.maxHp)));
  ctx.fillStyle = rage ? '#ff2a55' : hpf > 0.5 ? '#ff4f8a' : hpf > 0.25 ? '#ffb45a' : '#ff2a55';
  ctx.fillRect(bx, by, Math.max(1, Math.round(bw * hpf)), 2);
  if (r.shield > 0) {
    const maxS = Math.max(1, r.maxShield || 50);
    ctx.fillStyle = '#5fb8ff';
    ctx.fillRect(bx, by + 1, Math.max(1, Math.round(bw * Math.min(1, r.shield / maxS))), 1);
  }
  ctx.globalAlpha = 1;
}

function drawRivalDecoy(eng: Engine, ctx: CanvasRenderingContext2D, dc: RivalDecoy, camX: number, camY: number) {
  const sx = Math.round(dc.x - camX), sy = Math.round(dc.y - camY);
  if (sx < -40 || sx > LW + 40 || sy < -46 || sy > LH + 40) return;
  const anim = eng.anim;
  const sp = eng.rival?.sp ?? eng.heroSp;
  const a = Math.max(0, Math.min(1, dc.t / Math.max(0.1, dc.max)));
  shadow(ctx, sx, sy + sp.fo, 14);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = (0.55 * Math.min(1, a * 2.5)) + Math.sin(anim * 18) * 0.1;
  const ghost = dc.flash > 0 ? sp.flash[0] : tintCanvas(sp.frames[0], dc.flash > 0 ? 0xffffff : 0xff4f8a, 0.7);
  drawSpr(ctx, ghost, sp, sx, sy, 1, 1, 1, 2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#ff4f8a';
  pixRing(ctx, sx, Math.round(sy + sp.fo), 11);
  pixRing(ctx, sx, Math.round(sy + sp.fo), 10);
  ctx.restore();
  ctx.globalAlpha = 1;
  drawHudText(ctx, 'DECOY', sx, Math.round(sy + sp.fo - sp.S - 6), '#ff8ab0', 6, 'center');
}

function drawRivalStrip(eng: Engine, ctx: CanvasRenderingContext2D) {
  const anim = eng.anim;
  const w = 150, h = 27, x = Math.round(LW / 2 - w / 2);
  const bossOn = !!(eng.boss && !eng.boss.dead);
  const y = bossOn ? 31 : 4;
  const rv = eng.rival && !eng.rival.dead ? eng.rival : null;
  const contested = rv ? isRivalContested(eng) : false;
  ctx.save();
  ctx.fillStyle = 'rgba(5,9,12,0.82)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = contested && Math.floor(anim * 8) % 2 ? '#ffffff' : '#ff4f8a';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = '#ff4f8a';
  ctx.fillRect(x + 1, y + 1, w - 2, 1);
  let status: string, scol: string;
  if (!rv) {
    status = `RESPAWN ${Math.max(0, Math.ceil(eng.rivalSpawnT))}s`;
    scol = '#ffd24a';
  } else if (contested) {
    status = 'CONTESTED!';
    scol = Math.floor(anim * 8) % 2 ? '#ffffff' : '#ff4f8a';
  } else {
    status = 'ALIVE';
    scol = '#6dff9a';
  }
  const cx = x + w / 2;
  drawHudText(ctx, status, cx, y + 8, scol, 6, 'center');
  drawHudText(ctx, `YOU L${eng.level} K${eng.kills} C${eng.runCoins}`, x + 6, y + 16, '#9fe8ff', 6, 'left');
  drawHudText(
    ctx,
    rv ? `RIVAL L${rv.level} K${rv.kills} C${rv.coins}` : 'RIVAL L- K0 C0',
    x + w - 6, y + 22, '#ff8ab0', 6, 'right',
  );
  ctx.restore();
}

function drawZones(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  for (const z of eng.zones) {
    if (z.t < 0) continue;
    const sx = Math.round(z.x - camX), sy = Math.round(z.y - camY), r = Math.round(z.r);
    if (sx < -r - 10 || sx > LW + r + 10 || sy < -r - 10 || sy > LH + r + 10) continue;
    const prog = Math.min(1, z.t / z.dur), col = z.team === 'e' ? '#ff3a4a' : '#ff9a3a';
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.1 + prog * 0.14 + (Math.floor(z.t * 14) % 2 && prog > 0.6 ? 0.1 : 0);
    pixDisc(ctx, sx, sy, r);
    ctx.globalAlpha = 0.28 + prog * 0.2;
    pixDisc(ctx, sx, sy, Math.round(r * prog));
    ctx.globalAlpha = 0.85; pixRing(ctx, sx, sy, r); pixRing(ctx, sx, sy, r - 1);
    if (z.fx === 'meteor') {
      const h = (1 - prog) * 160;
      const mx = Math.round(sx + h * 0.35), my = Math.round(sy - h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ff6a1a'; pixLine(ctx, mx, my, mx + 10, my - 24, 3);
      ctx.fillStyle = '#ffb347'; pixDisc(ctx, mx, my, 6);
      ctx.fillStyle = '#fff2c0'; pixDisc(ctx, mx, my, 3);
    }
  }
  ctx.globalAlpha = 1;
}

function drawTelegraphs(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  for (const e of eng.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    const sx = Math.round(e.x - camX), sy = Math.round(e.y - camY);
    if (sx < -200 || sx > LW + 200 || sy < -200 || sy > LH + 200) continue;
    const dir = e.def.behavior;
    if ((dir === 'charger' && e.state === 'wind') || (dir === 'boss' && e.state === 'charge')) {
      const len = dir === 'boss' ? 190 : 150, w = Math.round(e.r * 0.9);
      const nx = -e.dy * w, ny = e.dx * w;
      const prog = dir === 'boss' ? 1 - e.t / 0.62 : 1 - e.t / 0.6;
      ctx.fillStyle = '#ff3a4a';
      ctx.globalAlpha = 0.35 + prog * 0.5;
      pixLine(ctx, sx + nx, sy + ny, sx + nx + e.dx * len, sy + ny + e.dy * len, 1);
      pixLine(ctx, sx - nx, sy - ny, sx - nx + e.dx * len, sy - ny + e.dy * len, 1);
      ctx.globalAlpha = 0.18 + prog * 0.25;
      for (let i = 20; i < len; i += 16) { const ox = sx + e.dx * i, oy = sy + e.dy * i; pixLine(ctx, ox + nx * 0.5, oy + ny * 0.5, ox - nx * 0.5, oy - ny * 0.5, 1); }
    }
    if (dir === 'bomber' && e.state === 'fuse') {
      const r = Math.round(e.def.blast ?? 50), prog = 1 - e.t / (e.def.fuse ?? 0.8);
      ctx.fillStyle = '#ff3a4a';
      ctx.globalAlpha = 0.12 + (Math.floor(eng.anim * 12) % 2 ? 0.12 : 0);
      pixDisc(ctx, sx, sy, r);
      ctx.globalAlpha = 0.3; pixDisc(ctx, sx, sy, Math.round(r * prog));
      ctx.globalAlpha = 0.8; pixRing(ctx, sx, sy, r);
    }
  }
  ctx.globalAlpha = 1;
}

function drawEnemy(eng: Engine, ctx: CanvasRenderingContext2D, e: Enemy, camX: number, camY: number) {
  const sp = e.sp, anim = eng.anim;
  const sx = e.x - camX, sy = e.y - camY;
  const frame = e.atk > 0 ? 4 : Math.floor(e.anim) % 4;
  let img = e.flash > 0 ? sp.flash[frame] : sp.frames[frame];
  if (e.flash <= 0) {
    if (e.st.freeze > 0) img = tintCanvas(img, 0x9fdcff, 0.55);
    else if (e.phase2) img = tintCanvas(img, 0xff3030, 0.3);
    else if (e.state === 'fuse') img = Math.floor(anim * 14) % 2 ? tintCanvas(img, 0xff3030, 0.6) : img;
    else if (e.st.stun > 0) img = Math.floor(anim * 10) % 2 ? tintCanvas(img, 0xffee66, 0.4) : img;
    else if (e.st.burn > 0) img = tintCanvas(img, 0xff7a20, 0.28);
    else if (e.st.poison > 0) img = tintCanvas(img, 0x7aff5a, 0.28);
  }
  const hover = sp.float ? sp.float + Math.sin(anim * 3 + e.id) * 1.5 : 0;
  let sxs = 1 + Math.sin(anim * 5 + e.id) * 0.025 + e.squash * 0.2, sys = 1 - Math.sin(anim * 5 + e.id) * 0.025 - e.squash * 0.16;
  let alpha = 1;
  if (e.spawnT > 0) {
    const k = 1 - Math.min(1, e.spawnT / (e.def.behavior === 'boss' ? 1.4 : 0.4));
    alpha = 0.25 + 0.75 * k; sxs *= 0.6 + 0.4 * k; sys *= 0.6 + 0.4 * k;
  }
  if (e.state === 'wind' || e.state === 'charge') { const w = 1 + Math.sin(anim * 40) * 0.04; sxs *= w; sys *= 2 - w; }
  shadow(ctx, sx, sy + sp.fo - 1, sp.S * 0.55);
  ctx.globalAlpha = alpha;
  drawSpr(ctx, img, sp, sx, sy, e.face, sxs, sys, hover);
  ctx.globalAlpha = 1;
  if (e.def.behavior !== 'boss' && e.hp < e.maxHp && e.spawnT <= 0) {
    const w = Math.max(8, Math.round(e.r * 1.6)), bx = Math.round(sx - w / 2), by = Math.round(sy - sp.foot + sp.fo - 3 - hover);
    ctx.fillStyle = '#10081c'; ctx.fillRect(bx - 1, by - 1, w + 2, 4);
    ctx.fillStyle = '#4a1a24'; ctx.fillRect(bx, by, w, 2);
    ctx.fillStyle = e.hp / e.maxHp > 0.5 ? '#6dff9a' : e.hp / e.maxHp > 0.25 ? '#ffd24a' : '#ff5a6a';
    ctx.fillRect(bx, by, Math.max(1, Math.round(w * (e.hp / e.maxHp))), 2);
  }
}

function drawPlayer(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const p = eng.p, sp = eng.heroSp, anim = eng.anim, hero = eng.hero;
  const sx = p.x - camX, sy = p.y - camY;
  const fy = Math.round(sy + sp.fo);
  if (hero.sprite.aura !== undefined || getJuice(eng).feverT > 0) {
    ctx.fillStyle = getJuice(eng).feverT > 0 ? '#ffd24a' : css(hero.sprite.aura!);
    ctx.globalAlpha = 0.4 + Math.sin(anim * 5) * 0.14;
    const rx = 14 + Math.round(Math.sin(anim * 4)), ry = Math.round(rx * 0.42);
    for (let i = 0; i < 48; i++) { const a = (i / 48) * 6.283; ctx.fillRect(Math.round(sx + Math.cos(a) * rx), Math.round(fy + Math.sin(a) * ry), 1, 1); }
    ctx.globalAlpha = 1;
  }
  for (const g of eng.ghosts) {
    ctx.globalAlpha = (g.t / 0.28) * 0.5;
    drawSpr(ctx, tintCanvas(sp.frames[g.frame], px(hero.sprite.accent), 0.7), sp, g.x - camX, g.y - camY, g.face, 1, 1, 0);
  }
  ctx.globalAlpha = 1;
  shadow(ctx, sx, fy - 1, sp.S * 0.55);
  const frame = p.moving ? Math.floor(p.anim) % 4 : 0;
  const img = p.flash > 0.06 ? sp.flash[frame] : sp.frames[frame];
  const br = Math.sin(anim * 4);
  const sxs = 1 - br * 0.02 + p.squash * 0.14, sys = 1 + br * 0.035 - p.squash * 0.12;
  const a = eng.aimCur, ws = getWeaponSprite(eng.weapon.def), w = eng.weapon;
  const ocT = ocTier(eng);
  const drawWeapon = () => {
    const d = 3 - w.kick;
    const wx = Math.round(sx + Math.cos(a) * d), wy = Math.round(sy + 1 + Math.sin(a) * d);
    ctx.save(); ctx.translate(wx, wy); ctx.rotate(a);
    if (Math.cos(a) < 0) ctx.scale(1, -1);
    if (ocT > 0) {
      // Overclock: crimson halo + brighter gold-tinted weapon sprite
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.85, 0.4 + ocT * 0.07 + Math.sin(anim * 11) * 0.1);
      const g = getGlow(0xff3b4a, 18 + Math.min(8, ocT * 2));
      ctx.drawImage(g, Math.round(-WEAPON_GRIP.x - g.width / 2), Math.round(-WEAPON_GRIP.y - g.height / 2));
      ctx.restore();
    }
    ctx.drawImage(ws.canvas, -WEAPON_GRIP.x, -WEAPON_GRIP.y);
    if (ocT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.72, 0.28 + ocT * 0.07);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(tintCanvas(ws.canvas, 0xffd24a, 0.7), -WEAPON_GRIP.x, -WEAPON_GRIP.y);
      ctx.restore();
    }
    ctx.restore();
    const st = hero.sprite.weaponStyle;
    ctx.fillStyle = st === 'gauntlet' ? '#9aa8b8' : st === 'tech' ? '#2a3040' : css(hero.sprite.secondary);
    ctx.fillRect(wx - 1, wy - 1, 3, 3);
    ctx.fillStyle = '#10081c'; ctx.fillRect(wx - 2, wy - 1, 1, 3); ctx.fillRect(wx + 2, wy - 1, 1, 3);
  };
  const behind = Math.sin(a) < -0.55;
  if (behind) drawWeapon();
  const blink = p.inv > 0 && p.dashT <= 0 && Math.floor(anim * 22) % 2 === 0;
  ctx.globalAlpha = blink ? 0.45 : 1;
  drawSpr(ctx, img, sp, sx, sy, p.face, sxs, sys, 0);
  ctx.globalAlpha = 1;
  if (!behind) drawWeapon();
  if (p.shield > 0 || eng.buff.shield > 0) {
    ctx.fillStyle = '#5fb8ff';
    ctx.globalAlpha = 0.45 + Math.sin(anim * 12) * 0.15;
    pixRing(ctx, Math.round(sx), Math.round(sy), 15); pixRing(ctx, Math.round(sx), Math.round(sy), 14);
    ctx.globalAlpha = 0.07; pixDisc(ctx, Math.round(sx), Math.round(sy), 14);
    ctx.globalAlpha = 1;
  }
  if (w.flash > 0.02) {
    const m = eng.muzzle(), mx = Math.round(m.x - camX), my = Math.round(m.y - camY);
    const fl = Math.round(2 + w.flash * 40 + (ocT > 0 ? 2 + Math.min(7, ocT) : 0));
    ctx.globalCompositeOperation = 'lighter';
    if (ocT > 0) {
      // Overclock: stronger gold/crimson muzzle flash
      const gs = Math.round(12 + Math.min(22, ocT * 4));
      ctx.globalAlpha = Math.min(0.95, 0.5 + ocT * 0.07);
      ctx.drawImage(getGlow(0xffd24a, gs), mx - gs, my - gs);
      ctx.globalAlpha = 0.85;
      ctx.drawImage(getGlow(0xff3b4a, Math.round(gs * 0.7)), mx - Math.round(gs * 0.7), my - Math.round(gs * 0.7));
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ff3b4a';
      ctx.fillRect(mx - fl, my - 1, fl * 2 + 1, 3); ctx.fillRect(mx - 1, my - fl, 3, fl * 2 + 1);
      ctx.fillStyle = '#ffe45a';
      ctx.fillRect(mx - fl + 2, my, Math.max(1, fl * 2 - 3), 1); ctx.fillRect(mx, my - fl + 2, 1, Math.max(1, fl * 2 - 3));
    } else {
      ctx.fillStyle = css(eng.weapon.def.look.accent);
      ctx.fillRect(mx - fl, my, fl * 2 + 1, 1); ctx.fillRect(mx, my - fl, 1, fl * 2 + 1);
    }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(mx - 1, my - 1, 3, 3);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

function drawDrones(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const look = eng.weapon.def.look;
  for (const d of eng.drones) {
    const sx = Math.round(d.x - camX), sy = Math.round(d.y - camY);
    shadow(ctx, sx, sy + 16, 8);
    ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 4, sy - 3, 9, 7);
    ctx.fillStyle = css(look.primary); ctx.fillRect(sx - 3, sy - 2, 7, 5);
    ctx.fillStyle = css(look.accent); ctx.fillRect(sx - 1 + Math.round(Math.cos(d.ang)), sy - 1 + Math.round(Math.sin(d.ang)), 3, 2);
    ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 7, sy - 5, 5, 2); ctx.fillRect(sx + 3, sy - 5, 5, 2);
    ctx.fillStyle = Math.floor(eng.anim * 30) % 2 ? '#e8f4ff' : '#8aa0c0'; ctx.fillRect(sx - 6, sy - 5, 4, 1); ctx.fillRect(sx + 4, sy - 5, 4, 1);
  }
}

function drawOrbit(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const def = eng.weapon.def;
  if (def.archetype !== 'orbit' || eng.phase === 'dying') return;
  const p = eng.p, n = eng.ws.count, active = eng.orbitT > 0;
  const fr = SHUR[Math.floor(eng.anim * (active ? 18 : 7)) % 2];
  const body = css(def.look.primary), core = css(def.look.accent);
  for (let i = 0; i < n; i++) {
    const a = eng.orbitAng + (i * Math.PI * 2) / n;
    const bx = Math.round(p.x - camX + Math.cos(a) * eng.orbitR), by = Math.round(p.y - camY + 2 + Math.sin(a) * eng.orbitR * 0.92);
    ctx.globalAlpha = active ? 1 : 0.65;
    ctx.fillStyle = '#10081c';
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (fr[r][c] === '#') ctx.fillRect(bx - 3 + c + ox, by - 3 + r + oy, 1, 1);
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (fr[r][c] === '#') { ctx.fillStyle = r === 3 && c === 3 ? core : body; ctx.fillRect(bx - 3 + c, by - 3 + r, 1, 1); }
    if (active) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.7;
      ctx.drawImage(getGlow(def.color, 10), bx - 10, by - 10);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

function drawAim(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  if (eng.aimShow <= 0.02 || eng.phase === 'dying' || eng.phase === 'ended') return;
  const a = eng.aimCur, ws = eng.ws, def = eng.weapon.def, m = eng.muzzle();
  const mx = m.x - camX, my = m.y - camY, ca = Math.cos(a), sa = Math.sin(a);
  let D = Math.min(ws.range, 190);
  if (def.archetype === 'lob_aoe') D = Math.max(56, Math.min(ws.range, eng.aimDist));
  else if (def.archetype === 'melee_arc') D = ws.range * 0.95;
  else if (def.archetype === 'orbit') D = ws.radius + 8;
  const al = eng.aimShow;
  ctx.fillStyle = '#ff3b4a';
  for (let seg = 0; seg < 3; seg++) {
    ctx.globalAlpha = al * (0.42 - seg * 0.12);
    const s0 = 8 + (seg * (D - 8)) / 3, s1 = 8 + ((seg + 1) * (D - 8)) / 3;
    for (let i = s0; i < s1; i += 2) ctx.fillRect(Math.round(mx + ca * i), Math.round(my + sa * i), 1, 1);
  }
  const rx = Math.round(mx + ca * D), ry = Math.round(my + sa * D);
  const pulse = eng.firing ? 1 : 0, o = 4 + pulse + Math.round(Math.sin(eng.anim * 6) * 0.6);
  ctx.globalAlpha = al * 0.9;
  ctx.fillRect(rx - o - 2, ry, 3, 1); ctx.fillRect(rx + o, ry, 3, 1); ctx.fillRect(rx, ry - o - 2, 1, 3); ctx.fillRect(rx, ry + o, 1, 3);
  ctx.fillStyle = '#ffd0d4'; ctx.fillRect(rx, ry, 1, 1);
  ctx.globalAlpha = 1;
}

function drawBullets(eng: Engine, ctx: CanvasRenderingContext2D, c: Cache, camX: number, camY: number) {
  const many = eng.bullets.length > 140;
  const ocT = ocTier(eng);
  ctx.globalCompositeOperation = 'lighter';
  for (const b of eng.bullets) {
    const sx = Math.round(b.x - camX), sy = Math.round(b.y - camY);
    if (sx < -20 || sx > LW + 20 || sy < -40 || sy > LH + 20) continue;
    if (b.kind === 'flame') {
      const f = b.life / b.maxLife, r = Math.max(1, Math.round(b.r));
      ctx.fillStyle = cc(c, b.color);
      ctx.globalAlpha = Math.min(1, f * 1.5) * 0.55; pixDisc(ctx, sx, sy, r);
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha = Math.min(1, f * 1.5) * 0.5; pixDisc(ctx, sx, sy, Math.max(1, Math.round(r * 0.45)));
    } else if (!many && b.kind !== 'grenade' && b.kind !== 'boomerang') {
      const superRound = b.aoe > 0 && b.kind === 'bullet';
      const gs = superRound ? 11 + Math.min(8, ocT * 2) : ocT > 0 ? 9 + Math.min(6, ocT) : 8;
      ctx.globalAlpha = superRound ? 0.95 : 0.85;
      ctx.drawImage(getGlow(superRound || ocT > 0 ? 0xffb020 : b.color, gs), sx - gs, sy - gs);
    }
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  for (const b of eng.bullets) {
    if (b.kind === 'flame') continue;
    const sx = Math.round(b.x - camX), sy = Math.round(b.y - camY);
    if (sx < -20 || sx > LW + 20 || sy < -40 || sy > LH + 20) continue;
    if (b.kind === 'boomerang') {
      const ws = getWeaponSprite(eng.weapon.def);
      if (ocT > 0) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(0.85, 0.45 + ocT * 0.07);
        ctx.drawImage(getGlow(0xffb020, 15 + Math.min(8, ocT * 2)), sx - (15 + Math.min(8, ocT * 2)), sy - (15 + Math.min(8, ocT * 2)));
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(b.spin);
      ctx.drawImage(ws.canvas, -11, -8);
      if (ocT > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55; ctx.drawImage(tintCanvas(ws.canvas, 0xffd24a, 0.7), -11, -8); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      ctx.restore();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; ctx.drawImage(getGlow(b.color, 12), sx - 12, sy - 12);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    } else if (b.kind === 'grenade') {
      const prog = 1 - b.life / b.maxLife, h = Math.round(Math.sin(prog * Math.PI) * 26);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(sx - 2, sy + 1, 5, 2);
      ctx.fillStyle = '#10081c'; ctx.fillRect(sx - 3, sy - h - 3, 6, 6);
      ctx.fillStyle = '#4a6a2a'; ctx.fillRect(sx - 2, sy - h - 2, 4, 4);
      ctx.fillStyle = '#9ab870'; ctx.fillRect(sx - 2, sy - h - 2, 2, 1);
      ctx.fillStyle = Math.floor(eng.anim * 14) % 2 ? '#ff4a3a' : '#ffd24a'; ctx.fillRect(sx, sy - h - 1, 1, 1);
    } else {
      const sp = b.speed || 1, tx = -b.vx / sp, ty = -b.vy / sp, col = cc(c, b.color), s = b.size;
      const superRound = b.aoe > 0 && b.kind === 'bullet';
      const over = ocT > 0 || superRound;
      // Overclock: heavier crimson/gold tracer behind the regular tail
      if (over) {
        const tl = s * (5 + Math.min(5, ocT)) + (superRound ? 4 : 0);
        ctx.globalAlpha = 0.38; ctx.fillStyle = '#ff3b4a';
        pixLine(ctx, sx, sy, sx + tx * tl, sy + ty * tl, Math.max(1, s));
        ctx.globalAlpha = 0.6; ctx.fillStyle = '#ffb020';
        pixLine(ctx, sx, sy, sx + tx * (tl * 0.82), sy + ty * (tl * 0.82), Math.max(1, s - 1));
      }
      // Longer, brighter pixel tracer tail
      ctx.globalAlpha = 0.55; ctx.fillStyle = col;
      pixLine(ctx, sx, sy, sx + tx * (s * 4), sy + ty * (s * 4), Math.max(1, s - 1));
      ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffffff';
      pixLine(ctx, sx, sy, sx + tx * (s * 2), sy + ty * (s * 2), 1);
      ctx.globalAlpha = 1;
      if (superRound) {
        ctx.fillStyle = '#ff3b4a';
        ctx.fillRect(sx - (s >> 1) - 2, sy - (s >> 1) - 2, s + 4, s + 4);
        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(sx - (s >> 1) - 1, sy - (s >> 1) - 1, s + 2, s + 2);
      }
      ctx.fillStyle = col;
      ctx.fillRect(sx - (s >> 1) - 1, sy - (s >> 1) - 1, s + 2, s + 2);
      ctx.fillStyle = superRound ? '#fff2c0' : '#ffffff'; ctx.fillRect(sx - (s >> 1), sy - (s >> 1), s, s);
      ctx.fillStyle = superRound ? '#ffb020' : col; ctx.fillRect(sx - (s >> 1) + 1, sy - (s >> 1) + 1, Math.max(1, s - 2), Math.max(1, s - 2));
    }
  }
  for (const b of eng.ebullets) {
    const sx = Math.round(b.x - camX), sy = Math.round(b.y - camY);
    if (sx < -10 || sx > LW + 10 || sy < -10 || sy > LH + 10) continue;
    const col = cc(c, b.color);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8; ctx.drawImage(getGlow(b.color, 8), sx - 8, sy - 8);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#10081c'; pixDisc(ctx, sx, sy, b.r + 1);
    ctx.fillStyle = col; pixDisc(ctx, sx, sy, b.r);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 1, sy - 1, 2, 2);
  }
}

function drawBeams(eng: Engine, ctx: CanvasRenderingContext2D, camX: number, camY: number) {
  const ocT = ocTier(eng);
  for (const b of eng.beams) {
    const f = b.t / b.max;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = css(b.color);
    for (let i = 0; i < b.pts.length; i += 4) {
      const x0 = b.pts[i] - camX, y0 = b.pts[i + 1] - camY, x1 = b.pts[i + 2] - camX, y1 = b.pts[i + 3] - camY;
      if (b.kind === 'laser') {
        if (ocT > 0) {
          // Overclock: hotter crimson outer beam + gold core
          ctx.fillStyle = '#ff3b4a';
          ctx.globalAlpha = 0.3 * f; pixLine(ctx, x0, y0, x1, y1, Math.max(3, Math.round(b.w * 2.6 * f)));
          ctx.fillStyle = '#ffb020';
          ctx.globalAlpha = 0.55 * f; pixLine(ctx, x0, y0, x1, y1, Math.max(2, Math.round(b.w * 1.2 * f)));
          ctx.fillStyle = css(b.color);
        }
        ctx.globalAlpha = 0.35 * f; pixLine(ctx, x0, y0, x1, y1, Math.max(2, Math.round(b.w * 1.8 * f)));
        ctx.globalAlpha = 0.9 * f; pixLine(ctx, x0, y0, x1, y1, Math.max(1, Math.round(b.w * 0.6 * f)));
        ctx.fillStyle = ocT > 0 ? '#fff2c0' : '#ffffff'; ctx.globalAlpha = f; pixLine(ctx, x0, y0, x1, y1, 1); ctx.fillStyle = css(b.color);
      } else {
        if (ocT > 0) {
          ctx.fillStyle = '#ff3b4a'; ctx.globalAlpha = 0.35 * f; pixLine(ctx, x0, y0, x1, y1, 5);
          ctx.fillStyle = '#ffb020'; ctx.globalAlpha = 0.6 * f; pixLine(ctx, x0, y0, x1, y1, 3);
          ctx.fillStyle = css(b.color);
        }
        ctx.globalAlpha = 0.4 * f; pixLine(ctx, x0, y0, x1, y1, 3);
        ctx.globalAlpha = f; ctx.fillStyle = ocT > 0 ? '#fff2c0' : '#ffffff'; pixLine(ctx, x0, y0, x1, y1, 1); ctx.fillStyle = css(b.color);
      }
    }
  }
  for (const s of eng.slashes) {
    const prog = 1 - s.t / s.max, sx = s.x - camX, sy = s.y - camY;
    ctx.globalCompositeOperation = 'lighter';
    const colS = ocT > 0 ? '#ffb020' : css(s.color);
    const head = prog * 1.3, n = Math.max(24, Math.ceil((s.r * s.arc) / 1.4)), rin = s.r * 0.58;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      if (u > head || u < head - 0.75) continue;
      const a = s.ang - s.arc / 2 + s.arc * u, fade = 1 - (head - u) / 0.75;
      const cx = Math.cos(a), cy = Math.sin(a);
      const taper = Math.sin(Math.PI * u), r0 = rin + (1 - taper) * s.r * 0.3;
      for (let rr = r0; rr <= s.r; rr += 1) {
        const k = (rr - r0) / Math.max(1, s.r - r0);
        ctx.fillStyle = k > 0.82 ? (ocT > 0 ? '#fff2c0' : '#ffffff') : ocT > 0 && k < 0.4 ? '#ff3b4a' : colS;
        ctx.globalAlpha = Math.max(0, fade * (0.25 + k * 0.7) * (1 - prog * 0.45));
        ctx.fillRect(Math.round(sx + cx * rr), Math.round(sy + cy * rr), 1, 1);
      }
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function drawWeather(eng: Engine, ctx: CanvasRenderingContext2D, c: Cache) {
  const type = eng.world.weather;
  if (type === 'none' || !eng.weather.length) return;
  const fx = WEATHER_FX[type];
  ctx.globalCompositeOperation = fx.add ? 'lighter' : 'source-over';
  for (const q of eng.weather) {
    let a = fx.alpha;
    if (fx.flicker) a *= 0.5 + 0.5 * Math.sin(eng.anim * 5 + q.ph * 3);
    if (a <= 0.02) continue;
    ctx.globalAlpha = a;
    ctx.fillStyle = fx.colors[q.c];
    const x = Math.round(q.x), y = Math.round(q.y);
    switch (fx.shape) {
      case 'streak': ctx.fillRect(x, y, 1, 3); ctx.fillRect(x - 1, y + 3, 1, 1); break;
      case 'dash': ctx.fillRect(x, y, 4, 1); break;
      case 'spark': ctx.fillRect(x, y, q.s, q.s); ctx.globalAlpha = a * 0.4; ctx.fillRect(x, y + q.s, 1, 2); break;
      default: ctx.fillRect(x, y, q.s, q.s);
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  void c;
}
