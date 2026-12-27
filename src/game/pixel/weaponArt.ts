// XY War: Pixel — tactical wood-and-slate weapon pixel art.
//
// This module is deliberately independent of the DOM and of composer.ts.  The
// composer copies the returned RGB pixels into its PixBuf, which keeps the
// renderer testable in Node and avoids a circular import.  Every sprite is
// drawn facing +x at its native pixel size.  The final pass adds a one-pixel
// #151b23 outline around the complete silhouette (including hollow stocks).

export interface WeaponAnchor {
  x: number;
  y: number;
}

export interface TacticalWeaponImage {
  id: string;
  width: number;
  height: number;
  /** Canvas pixel at which the player's hand holds the weapon. */
  grip: WeaponAnchor;
  /** Canvas pixel at the outside of the barrel/suppressor muzzle. */
  muzzle: WeaponAnchor;
  /** Row-major 0xRRGGBB pixels; zero means transparent. */
  pixels: readonly number[];
}

export const TACTICAL_PALETTE = {
  outline: 0x151b23,
  slate: 0x586a78,
  highlight: 0x8fa0ab,
  charcoal: 0x222c38,
  wood: 0xa86022,
  woodShadow: 0x7e4416,
  woodHighlight: 0xc47830,
} as const;

const {
  outline: OUTLINE,
  slate: SLATE,
  highlight: HIGHLIGHT,
  charcoal: CHARCOAL,
  wood: WOOD,
  woodShadow: WOOD_SHADOW,
  woodHighlight: WOOD_HIGHLIGHT,
} = TACTICAL_PALETTE;

type Point = readonly [number, number];

class PixelPainter {
  private readonly data: number[];

  constructor(readonly width: number, readonly height: number) {
    this.data = new Array<number>(width * height).fill(0);
  }

  set(x: number, y: number, color: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.data[y * this.width + x] = color;
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[y * this.width + x] ?? 0;
  }

  rect(x: number, y: number, w: number, h: number, color: number): void {
    const x0 = Math.round(x), y0 = Math.round(y);
    const x1 = Math.round(x + w), y1 = Math.round(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, color);
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: number, thickness = 1): void {
    let ax = Math.round(x0), ay = Math.round(y0);
    const bx = Math.round(x1), by = Math.round(y1);
    const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
    let err = dx + dy;
    const t = Math.max(1, Math.round(thickness));
    for (let guard = 0; guard < 256; guard++) {
      for (let oy = 0; oy < t; oy++) {
        for (let ox = 0; ox < t; ox++) this.set(ax + ox, ay + oy, color);
      }
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; ax += sx; }
      if (e2 <= dx) { err += dx; ay += sy; }
    }
  }

  poly(points: readonly Point[], color: number): void {
    if (points.length < 3) return;
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const minX = Math.floor(Math.min(...xs)), maxX = Math.ceil(Math.max(...xs));
    const minY = Math.floor(Math.min(...ys)), maxY = Math.ceil(Math.max(...ys));
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        if (this.insidePolygon(x + 0.5, y + 0.5, points)) this.set(x, y, color);
      }
    }
  }

  disc(cx: number, cy: number, radius: number, color: number): void {
    const r2 = radius * radius;
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.set(x, y, color);
      }
    }
  }

  private insidePolygon(x: number, y: number, points: readonly Point[]): boolean {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const pi = points[i], pj = points[j];
      if (!pi || !pj) continue;
      const xi = pi[0], yi = pi[1];
      const xj = pj[0], yj = pj[1];
      const crosses = (yi > y) !== (yj > y);
      if (crosses && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  outline(): void {
    const source = this.data.slice();
    const at = (x: number, y: number): number => {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
      return source[y * this.width + x] ?? 0;
    };
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = y * this.width + x;
        if ((source[i] ?? 0) !== 0) continue;
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) {
          this.data[i] = OUTLINE;
        }
      }
    }
    // A shape that reaches the canvas edge cannot be outlined outside the
    // buffer.  Clamp that outer row/column to the same navy instead of leaving
    // an unoutlined wood/metal edge or clipping the muzzle anchor.
    for (let x = 0; x < this.width; x++) {
      const top = x, bottom = (this.height - 1) * this.width + x;
      if ((this.data[top] ?? 0) !== 0) this.data[top] = OUTLINE;
      if ((this.data[bottom] ?? 0) !== 0) this.data[bottom] = OUTLINE;
    }
    for (let y = 0; y < this.height; y++) {
      const left = y * this.width, right = y * this.width + this.width - 1;
      if ((this.data[left] ?? 0) !== 0) this.data[left] = OUTLINE;
      if ((this.data[right] ?? 0) !== 0) this.data[right] = OUTLINE;
    }
  }

  finish(): readonly number[] {
    return this.data.slice();
  }
}

function metal(p: PixelPainter, x: number, y: number, w: number, h: number): void {
  p.rect(x, y, w, h, SLATE);
  if (h > 1) p.rect(x, y, w, 1, HIGHLIGHT);
  if (h > 2) p.rect(x, y + h - 1, w, 1, CHARCOAL);
}

function wood(p: PixelPainter, x: number, y: number, w: number, h: number): void {
  p.rect(x, y, w, h, WOOD);
  if (h > 1) p.rect(x, y, w, 1, WOOD_HIGHLIGHT);
  if (h > 2) p.rect(x, y + h - 1, w, 1, WOOD_SHADOW);
}

function woodPoly(p: PixelPainter, points: readonly Point[]): void {
  p.poly(points, WOOD);
  const first = points[0], second = points[1];
  if (first && second) p.line(first[0], first[1], second[0], second[1], WOOD_HIGHLIGHT);
}

function barrel(p: PixelPainter, x: number, y: number, w: number, h = 2, suppressed = false): void {
  p.rect(x, y, w, h, suppressed ? CHARCOAL : SLATE);
  if (!suppressed && h > 1) p.rect(x, y, w, 1, HIGHLIGHT);
  p.rect(x + w - 1, y, 1, h, CHARCOAL);
}

function scope(p: PixelPainter, x: number, y: number, w: number, h: number, mounts: readonly number[]): void {
  // Mounts are drawn first so the optic sits on the receiver rather than
  // floating above it.  The small light pixels are scope rings/rail highlights.
  for (const mx of mounts) {
    p.rect(mx, y + h - 1, 1, 3, SLATE);
    p.rect(mx - 1, y + h, 3, 1, CHARCOAL);
  }
  p.rect(x + 1, y + 1, w - 2, h - 2, CHARCOAL);
  p.rect(x, y + 1, 1, h - 2, SLATE);
  p.rect(x + w - 1, y + 1, 1, h - 2, SLATE);
  p.rect(x + 1, y, w - 2, 1, HIGHLIGHT);
  p.rect(x + 2, y + 1, w - 4, 1, SLATE);
  p.rect(x + 2, y + h - 2, w - 4, 1, CHARCOAL);
  p.rect(x + w - 2, y + 1, 1, h - 2, HIGHLIGHT);
}

function skeletonStock(p: PixelPainter, x: number, y: number, w: number, h: number): void {
  p.rect(x, y, w, h, SLATE);
  p.rect(x, y, 2, h, CHARCOAL);
  p.rect(x + 2, y + 1, w - 3, h - 2, 0);
  p.rect(x + 2, y, w - 2, 1, HIGHLIGHT);
  p.rect(x + w - 1, y, 1, h, CHARCOAL);
}

function drawM1911(p: PixelPainter): void {
  // Hammer, boxy slide, square guard, and a raked wooden grip panel.
  p.rect(2, 3, 2, 1, CHARCOAL);
  p.set(2, 2, CHARCOAL);
  metal(p, 3, 3, 10, 3);
  p.rect(4, 5, 9, 1, CHARCOAL);
  p.rect(12, 4, 3, 2, SLATE);
  p.rect(14, 4, 1, 2, CHARCOAL);
  p.rect(12, 2, 1, 1, CHARCOAL);
  p.rect(7, 6, 4, 1, CHARCOAL);
  p.rect(7, 7, 1, 2, CHARCOAL);
  p.rect(10, 7, 1, 2, CHARCOAL);
  p.rect(8, 7, 1, 2, CHARCOAL);
  woodPoly(p, [[4, 6], [8, 6], [7, 10], [3, 10]]);
  p.line(4, 7, 3, 9, CHARCOAL);
  p.line(5, 7, 4, 9, WOOD_HIGHLIGHT);
}

function drawP08(p: PixelPainter): void {
  // Toggle-lock knob and a long, slender barrel distinguish the Luger-like pistol.
  p.rect(3, 2, 3, 2, SLATE);
  p.rect(2, 3, 2, 2, CHARCOAL);
  p.set(3, 2, HIGHLIGHT);
  metal(p, 4, 4, 7, 3);
  barrel(p, 10, 4, 7, 2);
  p.rect(16, 3, 1, 1, CHARCOAL);
  p.rect(5, 6, 4, 1, CHARCOAL);
  p.line(8, 6, 10, 7, CHARCOAL);
  p.line(10, 7, 10, 8, CHARCOAL);
  p.line(10, 8, 8, 9, CHARCOAL);
  p.rect(8, 7, 1, 2, CHARCOAL);
  woodPoly(p, [[5, 6], [9, 6], [7, 10], [3, 10]]);
  p.line(5, 7, 3, 9, CHARCOAL);
  p.line(6, 7, 5, 9, WOOD_HIGHLIGHT);
}

function drawRevolver(p: PixelPainter): void {
  // Curved grip, fluted cylinder, flat-top barrel, and exposed ejector rod.
  woodPoly(p, [[4, 6], [8, 6], [7, 11], [3, 11], [2, 9]]);
  p.line(4, 7, 3, 10, CHARCOAL);
  p.line(5, 7, 4, 10, WOOD_HIGHLIGHT);
  p.rect(3, 3, 2, 2, CHARCOAL);
  p.set(3, 2, CHARCOAL);
  metal(p, 7, 4, 5, 4);
  p.rect(8, 5, 1, 2, CHARCOAL);
  p.rect(10, 5, 1, 2, CHARCOAL);
  p.rect(9, 5, 1, 1, HIGHLIGHT);
  p.rect(11, 5, 1, 1, HIGHLIGHT);
  metal(p, 11, 4, 7, 2);
  p.rect(16, 3, 1, 1, CHARCOAL);
  p.rect(12, 7, 5, 1, CHARCOAL);
  p.rect(9, 8, 4, 1, CHARCOAL);
  p.rect(9, 9, 1, 1, CHARCOAL);
  p.rect(12, 9, 1, 1, CHARCOAL);
  p.rect(10, 8, 1, 1, CHARCOAL);
}

function drawMiniSmg(p: PixelPainter): void {
  // Thin folding stock, compact receiver, and a gray/wood two-tone magazine.
  p.line(5, 5, 1, 9, CHARCOAL);
  p.line(5, 6, 2, 10, SLATE);
  p.rect(1, 9, 2, 2, CHARCOAL);
  metal(p, 5, 4, 10, 4);
  p.rect(6, 7, 8, 1, CHARCOAL);
  wood(p, 12, 5, 6, 2);
  barrel(p, 17, 5, 3, 2, true);
  p.rect(7, 7, 3, 4, CHARCOAL);
  p.rect(8, 8, 1, 2, SLATE);
  p.rect(10, 7, 3, 3, SLATE);
  p.rect(10, 7, 3, 1, HIGHLIGHT);
  wood(p, 10, 10, 3, 2);
  p.rect(11, 12, 1, 1, WOOD_SHADOW);
  p.rect(13, 3, 1, 1, CHARCOAL);
}

function drawG36c(p: PixelPainter): void {
  skeletonStock(p, 1, 4, 6, 5);
  metal(p, 6, 4, 12, 4);
  p.rect(7, 3, 10, 1, CHARCOAL);
  p.rect(8, 2, 1, 1, CHARCOAL);
  p.rect(15, 2, 1, 1, CHARCOAL);
  p.rect(8, 8, 3, 3, CHARCOAL);
  p.line(8, 8, 7, 11, CHARCOAL);
  woodPoly(p, [[11, 7], [14, 7], [14, 10], [12, 11], [11, 10]]);
  metal(p, 17, 5, 5, 3);
  p.rect(18, 6, 1, 1, CHARCOAL);
  p.rect(20, 6, 1, 1, CHARCOAL);
  wood(p, 18, 8, 3, 3);
  p.rect(19, 11, 1, 1, WOOD_SHADOW);
  barrel(p, 21, 5, 3, 2, true);
}

function drawG36Std(p: PixelPainter): void {
  skeletonStock(p, 1, 5, 7, 5);
  metal(p, 7, 5, 15, 4);
  // Raised arched carry-handle/optic bridge with a circular recess.
  p.rect(10, 2, 9, 2, SLATE);
  p.rect(10, 1, 2, 5, SLATE);
  p.rect(17, 1, 2, 5, SLATE);
  p.rect(12, 1, 5, 1, HIGHLIGHT);
  p.disc(14.5, 3, 1.6, CHARCOAL);
  p.set(14, 2, HIGHLIGHT);
  p.rect(8, 8, 3, 3, CHARCOAL);
  p.line(8, 8, 7, 11, CHARCOAL);
  woodPoly(p, [[12, 8], [15, 8], [15, 10], [13, 11], [12, 10]]);
  metal(p, 20, 5, 7, 4);
  for (const x of [21, 23, 25]) p.rect(x, 6, 1, 2, CHARCOAL);
  barrel(p, 26, 6, 4, 2);
  p.rect(28, 5, 2, 1, CHARCOAL);
}

function drawBullpupCarry(p: PixelPainter): void {
  // Flat-top bullpup with rear magazine and a rectangular carry-handle loop.
  p.rect(1, 4, 2, 6, CHARCOAL);
  metal(p, 3, 4, 21, 5);
  p.rect(4, 8, 4, 3, WOOD);
  p.rect(4, 8, 4, 1, WOOD_HIGHLIGHT);
  p.rect(5, 11, 2, 1, WOOD_SHADOW);
  p.rect(11, 8, 4, 3, WOOD);
  p.line(11, 8, 10, 11, CHARCOAL);
  p.rect(10, 11, 3, 1, WOOD_SHADOW);
  // Loop is cleared in the middle, leaving a readable handle silhouette.
  p.rect(9, 1, 10, 2, SLATE);
  p.rect(9, 1, 2, 5, SLATE);
  p.rect(17, 1, 2, 5, SLATE);
  p.rect(11, 2, 6, 1, 0);
  p.rect(10, 1, 8, 1, HIGHLIGHT);
  p.rect(21, 1, 1, 4, CHARCOAL);
  p.rect(20, 4, 3, 1, SLATE);
  for (const x of [17, 19, 21]) p.rect(x, 6, 1, 2, CHARCOAL);
  barrel(p, 22, 5, 4, 2);
}

function drawAug(p: PixelPainter): void {
  // Sloped AUG-like chassis, rear magazine, wide guard, and swept scope bridge.
  p.rect(1, 4, 2, 6, CHARCOAL);
  p.poly([[3, 4], [19, 4], [23, 6], [21, 8], [5, 8], [3, 6]], SLATE);
  p.line(4, 4, 19, 4, HIGHLIGHT);
  p.line(5, 8, 21, 8, CHARCOAL);
  woodPoly(p, [[5, 8], [8, 8], [8, 10], [6, 11], [5, 10]]);
  p.rect(11, 8, 7, 1, CHARCOAL);
  p.rect(11, 9, 1, 2, CHARCOAL);
  p.rect(17, 9, 1, 2, CHARCOAL);
  p.rect(12, 11, 5, 1, CHARCOAL);
  p.poly([[8, 3], [17, 1], [21, 3], [19, 4], [10, 4]], SLATE);
  p.line(9, 3, 17, 2, HIGHLIGHT);
  p.rect(12, 2, 5, 1, CHARCOAL);
  wood(p, 18, 8, 3, 3);
  p.rect(19, 11, 1, 1, WOOD_SHADOW);
  barrel(p, 21, 5, 4, 2);
}

function drawAkTactical(p: PixelPainter): void {
  // Hollow triangular wooden stock and a prominent curved wooden magazine.
  woodPoly(p, [[1, 4], [8, 4], [8, 8], [4, 10], [1, 8]]);
  p.poly([[3, 5], [6, 5], [6, 7], [4, 8], [3, 7]], 0);
  p.rect(1, 4, 2, 5, CHARCOAL);
  p.rect(8, 5, 13, 4, CHARCOAL);
  metal(p, 10, 4, 9, 3);
  for (const x of [11, 13, 15, 17]) p.rect(x, 5, 1, 1, CHARCOAL);
  woodPoly(p, [[10, 8], [13, 8], [12, 12], [9, 12]]);
  p.line(10, 9, 10, 11, WOOD_HIGHLIGHT);
  woodPoly(p, [[14, 8], [18, 8], [18, 10], [16, 12], [14, 11]]);
  p.line(15, 9, 15, 10, WOOD_HIGHLIGHT);
  p.rect(12, 1, 6, 3, SLATE);
  p.rect(13, 1, 4, 1, HIGHLIGHT);
  p.rect(14, 2, 2, 1, CHARCOAL);
  p.rect(11, 4, 8, 1, CHARCOAL);
  metal(p, 19, 5, 6, 4);
  for (const x of [20, 22, 24]) p.rect(x, 6, 1, 2, CHARCOAL);
  p.rect(22, 9, 3, 3, CHARCOAL);
  barrel(p, 25, 5, 5, 2);
  p.rect(28, 4, 2, 1, CHARCOAL);
  p.rect(28, 7, 2, 1, CHARCOAL);
}

function drawM16Wood(p: PixelPainter): void {
  // Solid triangular wooden buttstock and classic M-rifle furniture.
  woodPoly(p, [[1, 4], [8, 4], [8, 8], [4, 9], [1, 7]]);
  p.rect(1, 4, 2, 4, CHARCOAL);
  p.line(3, 5, 7, 5, WOOD_HIGHLIGHT);
  p.rect(8, 7, 3, 3, CHARCOAL);
  p.line(8, 7, 7, 10, CHARCOAL);
  wood(p, 11, 7, 4, 3);
  p.rect(11, 7, 4, 1, HIGHLIGHT);
  // Angled rear carry handle.
  p.line(9, 4, 13, 2, SLATE);
  p.line(13, 2, 18, 4, SLATE);
  p.line(10, 4, 13, 3, CHARCOAL);
  p.line(14, 3, 17, 4, CHARCOAL);
  metal(p, 15, 4, 11, 4);
  for (const x of [17, 19, 21, 23]) p.rect(x, 5, 1, 2, CHARCOAL);
  p.poly([[25, 4], [27, 1], [28, 4]], CHARCOAL);
  p.line(26, 3, 27, 2, HIGHLIGHT);
  barrel(p, 26, 5, 5, 2);
}

function drawG36Gl(p: PixelPainter): void {
  skeletonStock(p, 1, 5, 7, 5);
  metal(p, 7, 5, 14, 4);
  p.rect(10, 2, 9, 2, SLATE);
  p.rect(10, 1, 2, 5, SLATE);
  p.rect(17, 1, 2, 5, SLATE);
  p.rect(12, 1, 5, 1, HIGHLIGHT);
  p.disc(14.5, 3, 1.6, CHARCOAL);
  p.rect(8, 8, 3, 3, CHARCOAL);
  p.line(8, 8, 7, 11, CHARCOAL);
  woodPoly(p, [[12, 8], [15, 8], [15, 10], [13, 11], [12, 10]]);
  metal(p, 19, 4, 7, 4);
  for (const x of [20, 22, 24]) p.rect(x, 5, 1, 2, CHARCOAL);
  // Underslung rectangular grenade launcher and its separate stub grip.
  metal(p, 18, 8, 9, 3);
  p.rect(19, 9, 6, 1, CHARCOAL);
  p.rect(26, 8, 2, 3, CHARCOAL);
  p.rect(16, 10, 3, 3, CHARCOAL);
  p.rect(17, 11, 1, 1, SLATE);
  barrel(p, 25, 5, 6, 2);
}

function drawWoodMarksman(p: PixelPainter): void {
  // Continuous wooden stock/forend with a slender dual-ring scope.
  woodPoly(p, [[1, 4], [10, 4], [10, 8], [5, 9], [1, 7]]);
  p.rect(1, 4, 2, 4, CHARCOAL);
  p.line(3, 5, 9, 5, WOOD_HIGHLIGHT);
  metal(p, 10, 4, 8, 4);
  p.rect(11, 7, 3, 3, CHARCOAL);
  woodPoly(p, [[14, 7], [17, 7], [17, 9], [15, 10], [14, 9]]);
  wood(p, 17, 5, 11, 4);
  p.line(18, 6, 27, 6, WOOD_SHADOW);
  scope(p, 11, 1, 13, 3, [13, 20]);
  barrel(p, 27, 5, 7, 2, true);
  p.rect(30, 3, 1, 2, CHARCOAL);
  p.set(30, 2, CHARCOAL);
}

function drawDmrWood(p: PixelPainter): void {
  // Wooden DMR with a railed upper, folded bipod, and long suppressor.
  woodPoly(p, [[1, 4], [9, 4], [9, 9], [5, 10], [1, 8]]);
  p.rect(1, 4, 2, 5, CHARCOAL);
  p.line(3, 5, 8, 5, WOOD_HIGHLIGHT);
  p.rect(9, 8, 3, 3, CHARCOAL);
  p.line(9, 8, 8, 11, CHARCOAL);
  wood(p, 12, 8, 4, 3);
  p.rect(12, 8, 4, 1, HIGHLIGHT);
  metal(p, 10, 4, 16, 4);
  p.rect(11, 3, 14, 1, CHARCOAL);
  metal(p, 21, 5, 8, 4);
  for (const x of [22, 24, 26]) p.rect(x, 6, 1, 2, CHARCOAL);
  p.line(24, 8, 22, 11, CHARCOAL);
  p.line(24, 8, 27, 10, CHARCOAL);
  scope(p, 12, 1, 14, 4, [14, 22]);
  p.rect(18, 0, 2, 1, CHARCOAL);
  barrel(p, 28, 5, 8, 3, true);
  p.rect(29, 5, 6, 1, SLATE);
}

function drawTacticalSniper(p: PixelPainter): void {
  // Stepped wooden stock, quad-rail handguard, and oversized flared scope.
  woodPoly(p, [[1, 4], [8, 4], [8, 5], [11, 5], [11, 8], [6, 9], [1, 8]]);
  p.rect(1, 4, 2, 5, CHARCOAL);
  p.line(3, 5, 8, 5, WOOD_HIGHLIGHT);
  p.rect(11, 8, 3, 3, CHARCOAL);
  woodPoly(p, [[14, 8], [17, 8], [17, 10], [15, 11], [14, 10]]);
  p.rect(17, 4, 11, 5, CHARCOAL);
  p.rect(18, 4, 9, 1, SLATE);
  for (const x of [19, 21, 23, 25]) p.rect(x, 5, 1, 3, SLATE);
  p.line(23, 8, 22, 10, CHARCOAL);
  p.rect(22, 10, 3, 1, CHARCOAL);
  // Scope tube and tall mounts; the front shade flares outward.
  scope(p, 12, 1, 16, 4, [15, 23]);
  p.poly([[26, 1], [29, 0], [29, 5], [26, 4]], CHARCOAL);
  p.line(27, 1, 28, 1, HIGHLIGHT);
  p.rect(19, 0, 2, 1, CHARCOAL);
  barrel(p, 27, 5, 10, 3, true);
  p.rect(29, 5, 7, 1, SLATE);
}

function drawMsrSniper(p: PixelPainter): void {
  // Longest sprite: adjustable skeleton stock, heavy receiver, shroud and optic.
  p.rect(1, 4, 3, 7, CHARCOAL);
  p.rect(4, 4, 9, 2, SLATE);
  p.rect(4, 8, 9, 2, SLATE);
  p.rect(10, 4, 3, 6, SLATE);
  p.rect(5, 6, 5, 2, 0);
  p.rect(4, 2, 7, 2, SLATE);
  p.rect(5, 2, 5, 1, HIGHLIGHT);
  p.rect(1, 5, 1, 5, HIGHLIGHT);
  p.rect(2, 6, 1, 1, CHARCOAL);
  p.rect(2, 9, 1, 1, CHARCOAL);
  p.poly([[14, 4], [24, 4], [26, 6], [24, 9], [14, 9]], SLATE);
  p.line(15, 4, 23, 4, HIGHLIGHT);
  p.rect(17, 9, 4, 3, CHARCOAL);
  p.rect(18, 10, 2, 1, SLATE);
  woodPoly(p, [[12, 8], [15, 8], [14, 12], [11, 12]]);
  p.line(12, 9, 12, 11, WOOD_HIGHLIGHT);
  metal(p, 24, 5, 10, 4);
  for (const x of [26, 28, 30, 32]) p.rect(x, 6, 1, 2, CHARCOAL);
  p.line(30, 8, 28, 12, CHARCOAL);
  p.line(30, 8, 33, 11, CHARCOAL);
  // Massive optic, tall mounts, turret knobs, and flared sunshade.
  scope(p, 16, 1, 17, 4, [18, 29]);
  p.poly([[31, 1], [34, 0], [34, 5], [31, 4]], CHARCOAL);
  p.line(32, 1, 33, 1, HIGHLIGHT);
  p.rect(22, 0, 3, 1, CHARCOAL);
  p.rect(23, 1, 1, 1, HIGHLIGHT);
  barrel(p, 33, 5, 8, 4, true);
  p.rect(34, 5, 6, 1, SLATE);
}

interface TacticalSpec {
  id: string;
  width: number;
  height: number;
  grip: WeaponAnchor;
  muzzle: WeaponAnchor;
  draw: (p: PixelPainter) => void;
}

const SPECS: readonly TacticalSpec[] = [
  { id: 'w_m1911', width: 16, height: 11, grip: { x: 5, y: 7 }, muzzle: { x: 15, y: 4 }, draw: drawM1911 },
  { id: 'w_p08', width: 18, height: 11, grip: { x: 5, y: 7 }, muzzle: { x: 17, y: 4 }, draw: drawP08 },
  { id: 'w_revolver', width: 19, height: 12, grip: { x: 4, y: 8 }, muzzle: { x: 18, y: 4 }, draw: drawRevolver },
  { id: 'w_mini_smg', width: 21, height: 13, grip: { x: 7, y: 8 }, muzzle: { x: 20, y: 5 }, draw: drawMiniSmg },
  { id: 'w_g36c', width: 25, height: 12, grip: { x: 9, y: 8 }, muzzle: { x: 24, y: 5 }, draw: drawG36c },
  { id: 'w_g36_std', width: 30, height: 12, grip: { x: 10, y: 9 }, muzzle: { x: 29, y: 6 }, draw: drawG36Std },
  { id: 'w_bullpup_carry', width: 27, height: 12, grip: { x: 12, y: 9 }, muzzle: { x: 26, y: 5 }, draw: drawBullpupCarry },
  { id: 'w_aug', width: 26, height: 12, grip: { x: 13, y: 9 }, muzzle: { x: 25, y: 5 }, draw: drawAug },
  { id: 'w_ak_tactical', width: 30, height: 13, grip: { x: 11, y: 9 }, muzzle: { x: 29, y: 5 }, draw: drawAkTactical },
  { id: 'w_m16_wood', width: 31, height: 11, grip: { x: 9, y: 8 }, muzzle: { x: 30, y: 5 }, draw: drawM16Wood },
  { id: 'w_g36_gl', width: 31, height: 13, grip: { x: 10, y: 9 }, muzzle: { x: 30, y: 5 }, draw: drawG36Gl },
  { id: 'w_wood_marksman', width: 34, height: 11, grip: { x: 12, y: 8 }, muzzle: { x: 33, y: 5 }, draw: drawWoodMarksman },
  { id: 'w_dmr_wood', width: 36, height: 12, grip: { x: 10, y: 9 }, muzzle: { x: 35, y: 6 }, draw: drawDmrWood },
  { id: 'w_tactical_sniper', width: 37, height: 12, grip: { x: 12, y: 9 }, muzzle: { x: 36, y: 6 }, draw: drawTacticalSniper },
  { id: 'w_msr_sniper', width: 42, height: 13, grip: { x: 13, y: 9 }, muzzle: { x: 41, y: 6 }, draw: drawMsrSniper },
];

const SPEC_BY_ID = new Map<string, TacticalSpec>(SPECS.map((spec) => [spec.id, spec]));

export const TACTICAL_WEAPON_IDS: readonly string[] = SPECS.map((spec) => spec.id);

export function isTacticalWeaponId(id: string): boolean {
  return SPEC_BY_ID.has(id);
}

/** Render one of the fifteen native-size sprites, or null for another pack. */
export function renderTacticalWeapon(id: string): TacticalWeaponImage | null {
  const spec = SPEC_BY_ID.get(id);
  if (!spec) return null;
  const p = new PixelPainter(spec.width, spec.height);
  spec.draw(p);
  p.outline();
  return {
    id: spec.id,
    width: spec.width,
    height: spec.height,
    grip: { ...spec.grip },
    muzzle: { ...spec.muzzle },
    pixels: p.finish(),
  };
}
