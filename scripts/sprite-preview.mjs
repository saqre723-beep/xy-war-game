// Dev-only: renders PNG contact sheets of all procedural sprites (no browser needed).
import { createServer } from 'vite';
import zlib from 'node:zlib';
import fs from 'node:fs';

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const comp = await vite.ssrLoadModule('/src/game/pixel/composer.ts');
const data = await vite.ssrLoadModule('/src/game/data/autoLoader.ts');

function sheet(name, items, SC, W, bg = [0x1c, 0x26, 0x2c], opaque = false) {
  // flow layout
  const pos = []; let x = 6, y = 6, rowH = 0;
  for (const b of items) {
    const bw = b.w * SC, bh = b.h * SC;
    if (x + bw + 6 > W) { x = 6; y += rowH + 8; rowH = 0; }
    pos.push([x, y]); x += bw + 8; rowH = Math.max(rowH, bh);
  }
  const H = y + rowH + 8;
  const img = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) { img[i * 4] = bg[0]; img[i * 4 + 1] = bg[1]; img[i * 4 + 2] = bg[2]; img[i * 4 + 3] = 255; }
  items.forEach((b, k) => {
    const [ox, oy] = pos[k];
    for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) {
      const p = b.d[yy * b.w + xx]; if (!(p >>> 24) && !opaque) continue;
      const a = (p >>> 24) / 255;
      for (let dy = 0; dy < SC; dy++) for (let dx = 0; dx < SC; dx++) {
        const o = ((oy + yy * SC + dy) * W + ox + xx * SC + dx) * 4;
        img[o] = (p & 255) * a + img[o] * (1 - a); img[o + 1] = ((p >> 8) & 255) * a + img[o + 1] * (1 - a); img[o + 2] = ((p >> 16) & 255) * a + img[o + 2] * (1 - a);
      }
    }
  });
  fs.mkdirSync('scripts/out', { recursive: true });
  fs.writeFileSync(`scripts/out/${name}.png`, png(W, H, img));
}

const heroes = [];
for (const h of data.HEROES) for (const f of [0, 1, 4]) heroes.push(comp.renderSpriteBuf(h.sprite, f % 4, f === 4));
sheet('heroes', heroes, 4, 1100);

const en = [];
for (const e of data.ENEMIES) for (const f of [0, 1, 4]) en.push(comp.renderSpriteBuf(e.sprite, f % 4, f === 4));
sheet('enemies', en, 3, 1100);

const wp = data.WEAPONS.map((w) => comp.renderWeaponBuf(w).buf);
sheet('weapons', wp, 5, 1100);

const world = data.WORLDS[0];
const props = world.props.map((p) => comp.renderPropBuf(p.kind, p, 3).buf);
const pk = ['gem1', 'gem2', 'gem3', 'coin', 'heal', 'shield', 'ammo', 'crate'].map((k) => comp.renderPickupBuf(k));
sheet('props', [...props, ...pk], 4, 1100);

const g = world.ground;
const tiles = Array.from({ length: 8 }, (_, i) => comp.renderGroundBuf(g.style, g.a, g.b, g.accent, i));
const row = [];
sheet('ground', tiles, 3, 800, [0, 0, 0], true);
void row;
await vite.close();
console.log('done');
