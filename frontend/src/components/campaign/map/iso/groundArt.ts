// ============================================
// The ground of a built scene: materials, and how they meet
//
// Each material is drawn once as a tile that repeats every few squares. A
// block of squares is then put together from those tiles: every material is
// cut to the squares it covers, with an uneven edge that reaches a little
// over its neighbours, and broad light and dark patches are laid over all of
// it so the repeat does not show. Everything is drawn seen from above; the
// tactical view lays it over the tiles, and the top-down view shows it as it
// is.
// ============================================

import { GROUNDS, type Ground } from '@/utils/mapScene';
import { clear, hash, mix, noise, sequence, smoothstep, tone } from './artColour';

/** Squares after which a material repeats. */
const REPEAT = 6;
/** Squares on a side of one block of ground. */
export const BLOCK = 8;
/** Pixels drawn past a block's edge, so blocks leave no seam. */
export const BLEED = 2;
/** Pixels for each square that ground is drawn at. */
export const GROUND_LEVELS = [8, 16, 32, 64, 128] as const;

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

export const GROUND_COLOURS: Record<Ground, string> = {
  none: '#a39c89',
  grass: '#84ab52',
  dirt: '#b38d62',
  stone: '#aeaba3',
  cobble: '#a19a90',
  sand: '#e4cf98',
  water: '#4fa3bf',
  snow: '#edf2f7',
  wood: '#b98753',
  lava: '#ff8a30',
  rock: '#8d95a3',
};

/** Which material lies over which where two meet: later ones reach over earlier ones. */
const OVERLAP: readonly Ground[] = [
  'water',
  'lava',
  'none',
  'stone',
  'rock',
  'wood',
  'cobble',
  'sand',
  'dirt',
  'snow',
  'grass',
];

/** How far a material reaches over its neighbour, in squares, and how soft its edge is. */
const EDGE: Record<Ground, { reach: number; soft: number }> = {
  none: { reach: 0.02, soft: 0.05 },
  water: { reach: 0, soft: 0.05 },
  lava: { reach: 0, soft: 0.05 },
  stone: { reach: 0.03, soft: 0.05 },
  rock: { reach: 0.12, soft: 0.08 },
  wood: { reach: 0.02, soft: 0.04 },
  cobble: { reach: 0.09, soft: 0.08 },
  sand: { reach: 0.24, soft: 0.2 },
  dirt: { reach: 0.2, soft: 0.13 },
  snow: { reach: 0.2, soft: 0.09 },
  grass: { reach: 0.2, soft: 0.08 },
};

type Ctx = CanvasRenderingContext2D;

/** Draw something near the tile's edge again on the other side, so it repeats. */
function wrapped(ctx: Ctx, x: number, y: number, r: number, draw: () => void): void {
  for (const dx of [-REPEAT, 0, REPEAT]) {
    if (x + dx + r < 0 || x + dx - r > REPEAT) continue;
    for (const dy of [-REPEAT, 0, REPEAT]) {
      if (y + dy + r < 0 || y + dy - r > REPEAT) continue;
      ctx.save();
      ctx.translate(x + dx, y + dy);
      draw();
      ctx.restore();
    }
  }
}

/** Soft round patches of a colour. */
function patches(
  ctx: Ctx,
  next: () => number,
  count: number,
  colour: string,
  r: number,
  alpha: number
) {
  for (let i = 0; i < count; i++) {
    const radius = r * (0.6 + next() * 0.8);
    wrapped(ctx, next() * REPEAT, next() * REPEAT, radius, () => {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      g.addColorStop(0, clear(colour, alpha));
      g.addColorStop(1, clear(colour, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/** A closed shape with a gently uneven outline. */
function lumpy(
  ctx: Ctx,
  next: () => number,
  rx: number,
  ry: number,
  uneven = 0.18,
  points = 7
): void {
  const ring = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * Math.PI * 2;
    const r = 1 - uneven / 2 + (next() - 0.5) * uneven * 2;
    return [Math.cos(a) * rx * r, Math.sin(a) * ry * r] as const;
  });
  ctx.beginPath();
  for (let i = 0; i < points; i++) {
    const [x, y] = ring[i];
    const [nx, ny] = ring[(i + 1) % points];
    if (i === 0) {
      const [px, py] = ring[points - 1];
      ctx.moveTo((px + x) / 2, (py + y) / 2);
    }
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.closePath();
}

function fillTile(ctx: Ctx, colour: string) {
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, REPEAT, REPEAT);
}

const PAINT: Record<Ground, (ctx: Ctx, next: () => number) => void> = {
  none(ctx, next) {
    const base = GROUND_COLOURS.none;
    fillTile(ctx, base);
    patches(ctx, next, 26, tone(base, 1.25), 1, 0.35);
    patches(ctx, next, 26, tone(base, 0.8), 1, 0.25);
  },
  grass(ctx, next) {
    const base = GROUND_COLOURS.grass;
    fillTile(ctx, base);
    patches(ctx, next, 40, mix(base, '#c3cc62', 0.55), 0.85, 0.4);
    patches(ctx, next, 40, mix(base, '#3f7a4e', 0.6), 0.8, 0.38);
    ctx.lineCap = 'round';
    for (let i = 0; i < 820; i++) {
      const light = next();
      const size = 0.05 + next() * 0.09;
      const lean = (next() - 0.5) * 0.08;
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.2, () => {
        ctx.strokeStyle = clear(light > 0.5 ? '#b5cf6c' : '#4f8044', 0.5);
        ctx.lineWidth = 0.018;
        for (const [dx, k] of [
          [-0.03, 0.8],
          [0, 1],
          [0.03, 0.75],
        ]) {
          ctx.beginPath();
          ctx.moveTo(dx, 0);
          ctx.quadraticCurveTo(dx, -size * k * 0.6, dx * 1.8 + lean, -size * k);
          ctx.stroke();
        }
      });
    }
    for (let i = 0; i < 26; i++) {
      const colour = ['#f7f1d5', '#f3d96b', '#e8c3d8'][Math.floor(next() * 3)];
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.05, () => {
        ctx.fillStyle = clear(colour, 0.85);
        ctx.beginPath();
        ctx.arc(0, 0, 0.022, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  },
  dirt(ctx, next) {
    const base = GROUND_COLOURS.dirt;
    fillTile(ctx, base);
    patches(ctx, next, 40, tone(base, 1.28), 0.8, 0.45);
    patches(ctx, next, 40, mix(base, '#7d5a3e', 0.7), 0.7, 0.35);
    for (let i = 0; i < 190; i++) {
      const r = 0.018 + next() * next() * 0.06;
      const flat = 0.6 + next() * 0.3;
      const colour = mix(next() > 0.45 ? '#9d8468' : '#cbb392', base, next() * 0.5);
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.12, () => {
        ctx.fillStyle = clear('#5d4130', 0.35);
        ctx.beginPath();
        ctx.ellipse(r * 0.15, r * 0.3, r * 1.12, r * flat * 1.12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * flat, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const length = 0.08 + next() * 0.16;
      const bend = (next() - 0.5) * 0.08;
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.3, () => {
        ctx.strokeStyle = clear('#85613f', 0.35);
        ctx.lineWidth = 0.014;
        ctx.beginPath();
        ctx.moveTo(-length, 0);
        ctx.quadraticCurveTo(0, bend, length, bend * 0.4);
        ctx.stroke();
      });
    }
  },
  stone(ctx, next) {
    const base = GROUND_COLOURS.stone;
    fillTile(ctx, '#7f7b78');
    // Slabs in courses half a square deep, their joints out of step.
    for (let row = 0; row < REPEAT * 2; row++) {
      let x = (row % 2) * 0.35;
      const end = x + REPEAT;
      while (x < end - 0.01) {
        let width = [0.5, 0.75, 1][Math.floor(next() * 3)];
        if (end - x - width < 0.45) width = end - x;
        const shade = 0.93 + next() * 0.16;
        const warm = next();
        const lumps = next;
        const g = 0.022;
        const w = width - g * 2;
        const h = 0.5 - g * 2;
        wrapped(ctx, x + g, row / 2 + g, width + 0.1, () => {
          const colour = tone(mix(base, warm > 0.6 ? '#b8a98d' : '#9ca5ad', warm * 0.3), shade);
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.roundRect(0, 0, w, h, 0.05);
          ctx.fill();
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = clear('#ffffff', 0.3);
          ctx.lineWidth = 0.045;
          ctx.beginPath();
          ctx.moveTo(0.02, h);
          ctx.lineTo(0.02, 0.02);
          ctx.lineTo(w, 0.02);
          ctx.stroke();
          ctx.strokeStyle = clear('#4b4356', 0.24);
          ctx.beginPath();
          ctx.moveTo(0, h - 0.01);
          ctx.lineTo(w - 0.01, h - 0.01);
          ctx.lineTo(w - 0.01, 0);
          ctx.stroke();
          ctx.restore();
        });
        // A chip or a crack on some.
        if (lumps() > 0.72) {
          const cx = x + 0.12 + lumps() * (width - 0.24);
          const cy = row / 2 + 0.1 + lumps() * 0.3;
          const dx = (lumps() - 0.5) * 0.3;
          wrapped(ctx, cx, cy, 0.4, () => {
            ctx.strokeStyle = clear('#5c5560', 0.4);
            ctx.lineWidth = 0.013;
            ctx.beginPath();
            ctx.moveTo(0, -0.08);
            ctx.lineTo(dx * 0.4, 0);
            ctx.lineTo(dx, 0.05);
            ctx.stroke();
          });
        }
        x += width;
      }
    }
    patches(ctx, next, 18, '#6e7a62', 0.6, 0.16);
  },
  rock(ctx, next) {
    // Bare, uneven stone: no slabs or joints.
    const base = GROUND_COLOURS.rock;
    fillTile(ctx, base);
    patches(ctx, next, 30, tone(base, 1.2), 0.9, 0.45);
    patches(ctx, next, 30, tone(base, 0.74), 0.8, 0.4);
    for (let i = 0; i < 90; i++) {
      const r = 0.05 + next() * next() * 0.22;
      const shade = 0.86 + next() * 0.3;
      const seed = Math.floor(next() * 1e6);
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.4, () => {
        ctx.fillStyle = clear('#3f3a4a', 0.28);
        ctx.translate(r * 0.12, r * 0.2);
        lumpy(ctx, sequence(seed), r, r * 0.7, 0.35);
        ctx.fill();
        ctx.translate(-r * 0.12, -r * 0.2);
        ctx.fillStyle = tone(base, shade);
        lumpy(ctx, sequence(seed), r, r * 0.7, 0.35);
        ctx.fill();
      });
    }
  },
  cobble(ctx, next) {
    fillTile(ctx, '#776c60');
    patches(ctx, next, 30, '#5a5049', 0.5, 0.4);
    const step = 0.25;
    const count = REPEAT / step;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        const x = (col + (row % 2) * 0.5 + (next() - 0.5) * 0.22) * step;
        const y = (row + 0.5 + (next() - 0.5) * 0.18) * step;
        const rx = step * (0.47 + next() * 0.07);
        const ry = step * (0.43 + next() * 0.06);
        const colour = tone(
          mix(
            ['#a89f93', '#b3a58f', '#97969a', '#a3917f'][Math.floor(next() * 4)],
            '#a19a90',
            0.35
          ),
          0.88 + next() * 0.24
        );
        const turn = next() * 3;
        const shape = Math.floor(next() * 1e6);
        wrapped(ctx, x, y, 0.2, () => {
          ctx.save();
          ctx.rotate(turn * 0.15);
          ctx.fillStyle = tone(colour, 0.72);
          lumpy(ctx, sequence(shape), rx, ry, 0.12);
          ctx.fill();
          ctx.translate(-0.008, -0.012);
          ctx.fillStyle = colour;
          lumpy(ctx, sequence(shape), rx * 0.88, ry * 0.86, 0.12);
          ctx.fill();
          ctx.translate(-rx * 0.22, -ry * 0.28);
          ctx.fillStyle = clear('#fff6df', 0.24);
          lumpy(ctx, sequence(shape), rx * 0.45, ry * 0.36, 0.12);
          ctx.fill();
          ctx.restore();
        });
      }
    }
  },
  sand(ctx, next) {
    const base = GROUND_COLOURS.sand;
    fillTile(ctx, base);
    patches(ctx, next, 34, '#f6e8bd', 0.9, 0.5);
    patches(ctx, next, 30, '#cfae72', 0.8, 0.33);
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const length = 0.25 + next() * 0.4;
      const rise = 0.04 + next() * 0.05;
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.8, () => {
        for (const [dy, colour, alpha] of [
          [0.018, '#fff7dc', 0.6],
          [0, '#bd9a60', 0.32],
        ] as const) {
          ctx.strokeStyle = clear(colour, alpha);
          ctx.lineWidth = 0.02;
          ctx.beginPath();
          ctx.moveTo(-length, dy);
          ctx.quadraticCurveTo(-length / 2, dy - rise, 0, dy);
          ctx.quadraticCurveTo(length / 2, dy + rise, length, dy);
          ctx.stroke();
        }
      });
    }
    for (let i = 0; i < 260; i++) {
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.03, () => {
        ctx.fillStyle = clear('#a98650', 0.4);
        ctx.beginPath();
        ctx.arc(0, 0, 0.009, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  },
  water(ctx, next) {
    const base = GROUND_COLOURS.water;
    fillTile(ctx, base);
    patches(ctx, next, 30, '#2f7ba3', 1.1, 0.45);
    patches(ctx, next, 28, '#7cc7cf', 0.8, 0.35);
    ctx.lineCap = 'round';
    for (let i = 0; i < 95; i++) {
      const length = 0.1 + next() * 0.22;
      const rise = 0.035 + next() * 0.035;
      const bright = next();
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.6, () => {
        ctx.strokeStyle = bright > 0.4 ? clear('#dff4f2', 0.5) : clear('#256c94', 0.4);
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.moveTo(-length, 0);
        ctx.quadraticCurveTo(-length / 2, -rise, 0, 0);
        ctx.quadraticCurveTo(length / 2, rise, length, 0);
        ctx.stroke();
      });
    }
  },
  snow(ctx, next) {
    const base = GROUND_COLOURS.snow;
    fillTile(ctx, base);
    patches(ctx, next, 34, '#c5d6e8', 0.9, 0.5);
    patches(ctx, next, 30, '#ffffff', 0.7, 0.7);
    ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const length = 0.12 + next() * 0.3;
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.6, () => {
        ctx.strokeStyle = clear('#a9c0d8', 0.4);
        ctx.lineWidth = 0.028;
        ctx.beginPath();
        ctx.moveTo(-length, 0);
        ctx.quadraticCurveTo(0, -length * 0.3, length, 0.02);
        ctx.stroke();
      });
    }
    for (let i = 0; i < 130; i++) {
      wrapped(ctx, next() * REPEAT, next() * REPEAT, 0.03, () => {
        ctx.fillStyle = clear('#ffffff', 0.95);
        ctx.beginPath();
        ctx.arc(0, 0, 0.012, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  },
  wood(ctx, next) {
    const base = GROUND_COLOURS.wood;
    fillTile(ctx, '#6b472d');
    const deep = 0.25;
    for (let row = 0; row < REPEAT / deep; row++) {
      const start = next() * 2;
      let x = start;
      while (x < start + REPEAT - 0.01) {
        let length = 1.5 + Math.floor(next() * 3) * 0.5;
        if (start + REPEAT - x - length < 1) length = start + REPEAT - x;
        const colour = tone(
          mix(base, next() > 0.5 ? '#9c6a3c' : '#cf9f68', next() * 0.45),
          0.94 + next() * 0.12
        );
        const seed = Math.floor(next() * 1e6);
        wrapped(ctx, x, row * deep, length + 0.1, () => {
          const grain = sequence(seed);
          const w = length - 0.02;
          const h = deep - 0.022;
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.roundRect(0.01, 0.011, w, h, 0.018);
          ctx.fill();
          ctx.save();
          ctx.clip();
          ctx.lineWidth = 0.011;
          for (let g = 0; g < 5; g++) {
            const y = 0.03 + grain() * (h - 0.05);
            const from = grain() * w * 0.5;
            ctx.strokeStyle = clear('#6a4122', 0.16 + grain() * 0.2);
            ctx.beginPath();
            ctx.moveTo(from, y);
            ctx.bezierCurveTo(
              from + w * 0.2,
              y - 0.02,
              from + w * 0.4,
              y + 0.02,
              from + w * (0.4 + grain() * 0.5),
              y
            );
            ctx.stroke();
          }
          ctx.strokeStyle = clear('#ffe9bd', 0.32);
          ctx.lineWidth = 0.024;
          ctx.beginPath();
          ctx.moveTo(0, 0.018);
          ctx.lineTo(length, 0.018);
          ctx.stroke();
          ctx.restore();
          ctx.fillStyle = clear('#4b2f1e', 0.65);
          for (const nx of [0.06, length - 0.06]) {
            for (const ny of [0.07, deep - 0.06]) {
              ctx.beginPath();
              ctx.arc(nx, ny, 0.011, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        });
        x += length;
      }
    }
  },
  lava(ctx, next) {
    fillTile(ctx, GROUND_COLOURS.lava);
    patches(ctx, next, 40, '#ffd75a', 0.7, 0.75);
    patches(ctx, next, 26, '#d8401f', 0.7, 0.6);
    const step = 0.6;
    const count = REPEAT / step;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (next() < 0.2) continue;
        const x = (col + (row % 2) * 0.5 + (next() - 0.5) * 0.35) * step;
        const y = (row + 0.5 + (next() - 0.5) * 0.35) * step;
        const r = step * (0.3 + next() * 0.17);
        const seed = Math.floor(next() * 1e6);
        wrapped(ctx, x, y, 0.5, () => {
          ctx.fillStyle = clear('#b3301c', 0.75);
          lumpy(ctx, sequence(seed), r * 1.13, r * 0.99, 0.35, 8);
          ctx.fill();
          ctx.fillStyle = '#4a2a2c';
          lumpy(ctx, sequence(seed), r, r * 0.86, 0.35, 8);
          ctx.fill();
          ctx.translate(-r * 0.12, -r * 0.14);
          ctx.fillStyle = '#64393a';
          lumpy(ctx, sequence(seed), r * 0.62, r * 0.48, 0.35, 8);
          ctx.fill();
        });
      }
    }
  },
};

const tiles = new Map<string, HTMLCanvasElement>();

/** One material's repeating tile, at a number of pixels for each square. */
export function groundTile(ground: Ground, level: number): HTMLCanvasElement {
  const key = `${ground}:${level}`;
  let tile = tiles.get(key);
  if (!tile) {
    tile = makeCanvas(REPEAT * level, REPEAT * level);
    const ctx = tile.getContext('2d')!;
    ctx.scale(level, level);
    PAINT[ground](ctx, sequence(GROUNDS.indexOf(ground) * 7919 + 17));
    tiles.set(key, tile);
  }
  return tile;
}

/** A small swatch of a material, for a button. */
export function groundSwatch(ground: Ground, pixels: number): HTMLCanvasElement {
  const swatch = makeCanvas(pixels, pixels);
  const ctx = swatch.getContext('2d')!;
  ctx.drawImage(groundTile(ground, 64), 0, 0, 96, 96, 0, 0, pixels, pixels);
  return swatch;
}

/** Samples of an edge for each square. */
const SAMPLES = 8;

/**
 * How far a point in or near a square is from the nearest square covered in
 * a material, 0 when it is on one. Looks one square round.
 */
export function distanceToGround(
  px: number,
  py: number,
  covered: (x: number, y: number) => boolean
): number {
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  if (covered(cx, cy)) return 0;
  let nearest = Infinity;
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (!covered(x, y)) continue;
      const dx = Math.max(x - px, 0, px - x - 1);
      const dy = Math.max(y - py, 0, py - y - 1);
      nearest = Math.min(nearest, Math.hypot(dx, dy));
    }
  }
  return nearest;
}

/** A small picture of opacity, drawn large and smooth over a block. */
function field(
  x0: number,
  y0: number,
  size: number,
  colour: readonly [number, number, number],
  opacity: (x: number, y: number) => number
): HTMLCanvasElement {
  const n = Math.round(size * SAMPLES) + 1;
  const canvas = makeCanvas(n, n);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(n, n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const at = (j * n + i) * 4;
      image.data[at] = colour[0];
      image.data[at + 1] = colour[1];
      image.data[at + 2] = colour[2];
      image.data[at + 3] = Math.round(255 * opacity(x0 + i / SAMPLES, y0 + j / SAMPLES));
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** What a block needs to know of the map: the ground at a square, rows counted down from the top. */
export type GroundAt = (x: number, down: number) => number;

/** Names a block by what is on and round it, so an unchanged one is never drawn twice. */
export function blockSignature(bx: number, by: number, at: GroundAt): string {
  let signature = '';
  for (let y = by * BLOCK - 1; y <= (by + 1) * BLOCK; y++) {
    for (let x = bx * BLOCK - 1; x <= (bx + 1) * BLOCK; x++)
      signature += String.fromCharCode(48 + at(x, y));
  }
  return signature;
}

/**
 * One block of ground seen from above, BLOCK squares on a side with BLEED
 * pixels round it. Squares with no ground are left clear when `overPicture`
 * is set, so the map's picture shows there.
 */
export function drawGroundBlock(
  bx: number,
  by: number,
  at: GroundAt,
  level: number,
  overPicture: boolean
): HTMLCanvasElement {
  const pixels = BLOCK * level + BLEED * 2;
  const canvas = makeCanvas(pixels, pixels);
  const ctx = canvas.getContext('2d')!;
  const x0 = bx * BLOCK - BLEED / level;
  const y0 = by * BLOCK - BLEED / level;
  const size = pixels / level;

  const present = new Set<number>();
  for (let y = by * BLOCK - 1; y <= (by + 1) * BLOCK; y++) {
    for (let x = bx * BLOCK - 1; x <= (bx + 1) * BLOCK; x++) present.add(at(x, y));
  }
  const layers = OVERLAP.map((name) => ({ name, index: GROUNDS.indexOf(name) })).filter(
    ({ index }) => present.has(index)
  );
  const cut = makeCanvas(pixels, pixels);
  const cutCtx = cut.getContext('2d')!;
  const lay = (picture: HTMLCanvasElement, target: Ctx) => {
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = 'high';
    // The samples lie on the picture's pixel centres, half a sample in.
    const s = level / SAMPLES;
    target.drawImage(picture, -s / 2, -s / 2, picture.width * s, picture.height * s);
  };

  for (const { name, index } of layers) {
    if (name === 'none' && overPicture) continue;
    const covered = (x: number, y: number) => at(x, y) === index;
    cutCtx.setTransform(1, 0, 0, 1, 0, 0);
    cutCtx.globalCompositeOperation = 'source-over';
    cutCtx.clearRect(0, 0, pixels, pixels);
    cutCtx.setTransform(1, 0, 0, 1, -x0 * level, -y0 * level);
    cutCtx.fillStyle = cutCtx.createPattern(groundTile(name, level), 'repeat')!;
    cutCtx.fillRect(x0 * level, y0 * level, pixels, pixels);
    cutCtx.setTransform(1, 0, 0, 1, 0, 0);

    if (layers.length > 1) {
      const { reach, soft } = EDGE[name];
      const edgeAt = (x: number, y: number) =>
        reach *
        (0.25 + 1.5 * noise(x * 3.1, y * 3.1, index)) *
        (0.6 + 0.8 * noise(x * 7.3, y * 7.3, index + 40));
      const near = (x: number, y: number) => distanceToGround(x, y, covered);
      if (name === 'water' || name === 'lava') {
        // Shallows and a line of foam where water meets land; a glowing rim on lava.
        const land = (x: number, y: number) => at(x, y) !== index;
        const wobble = (x: number, y: number) => (noise(x * 4, y * 4, 77) - 0.5) * 0.14;
        const rim: readonly [number, number, number] =
          name === 'water' ? [150, 215, 208] : [255, 222, 110];
        lay(
          field(
            x0,
            y0,
            size,
            rim,
            (x, y) => 0.6 * (1 - smoothstep(0.1, 0.62, distanceToGround(x, y, land) + wobble(x, y)))
          ),
          cutCtx
        );
        if (name === 'water') {
          lay(
            field(x0, y0, size, [240, 251, 248], (x, y) => {
              const d = distanceToGround(x, y, land) + wobble(x, y) * 1.4;
              return 0.75 * smoothstep(0.17, 0.25, d) * (1 - smoothstep(0.27, 0.36, d));
            }),
            cutCtx
          );
        }
      }
      // The edge casts a soft shade on what it lies over.
      lay(
        field(x0, y0, size, name === 'snow' ? [90, 110, 150] : [62, 44, 40], (x, y) => {
          const d = near(x, y);
          return d > 0.6 || reach === 0 ? 0 : 0.34 * (1 - smoothstep(0, 0.17, d - edgeAt(x, y)));
        }),
        ctx
      );
      const mask = field(x0, y0, size, [0, 0, 0], (x, y) => {
        const d = near(x, y);
        if (d === 0) return 1;
        const edge = edgeAt(x, y);
        return 1 - smoothstep(Math.max(0, edge - soft / 2), edge + soft / 2, d);
      });
      cutCtx.globalCompositeOperation = 'destination-in';
      lay(mask, cutCtx);
    }
    ctx.drawImage(cut, 0, 0);
  }

  // Broad patches of light and dark, and a small difference between squares.
  const shadeAt = (x: number, y: number) =>
    (noise(x * 0.31, y * 0.31, 5) - 0.5) * 0.75 +
    (noise(x * 0.9, y * 0.9, 6) - 0.5) * 0.45 +
    (hash(Math.floor(x), Math.floor(y), 7) - 0.5) * 0.14;
  ctx.globalCompositeOperation = 'source-atop';
  lay(
    field(x0, y0, size, [255, 246, 205], (x, y) => Math.max(0, shadeAt(x, y)) * 0.3),
    ctx
  );
  lay(
    field(x0, y0, size, [44, 38, 84], (x, y) => Math.max(0, -shadeAt(x, y)) * 0.3),
    ctx
  );
  return canvas;
}

// ── The sides of raised tiles ─────────────────────────────────────────────

/** Pixels for a square's edge, and for four height steps, of a side's picture. */
export const SIDE = { width: 128, height: 96, steps: 4 } as const;

export type SideKind = 'earth' | 'sandstone' | 'rock' | 'masonry' | 'planks' | 'basalt';

/** What the sides of a raised tile are made of. */
export const SIDE_OF: Record<Ground, SideKind> = {
  none: 'earth',
  grass: 'earth',
  dirt: 'earth',
  stone: 'masonry',
  cobble: 'masonry',
  sand: 'sandstone',
  water: 'rock',
  snow: 'rock',
  wood: 'planks',
  lava: 'basalt',
  rock: 'rock',
};

const VARIANTS = 4;
const sides = new Map<string, HTMLCanvasElement>();

function strata(ctx: Ctx, next: () => number, base: string, bands: number, contrast: number) {
  const { width, height } = SIDE;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < bands; i++) {
    const y = ((i + 0.3 + next() * 0.4) / bands) * height;
    const thick = (height / bands) * (0.35 + next() * 0.5);
    ctx.fillStyle = clear(tone(base, next() > 0.5 ? 1 + contrast : 1 - contrast), 0.55);
    ctx.beginPath();
    // The same height at both ends, so neighbouring tiles join up.
    const mid = (next() - 0.5) * 9;
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(width / 2, y + mid * 2, width, y);
    ctx.lineTo(width, y + thick);
    ctx.quadraticCurveTo(width / 2, y + thick + mid, 0, y + thick);
    ctx.fill();
  }
}

/** One stretch of a side, as wide as a square and four height steps deep. */
export function sidePicture(
  kind: SideKind,
  face: 'left' | 'right',
  variant: number
): HTMLCanvasElement {
  const pick = variant % VARIANTS;
  const key = `${kind}:${face}:${pick}`;
  let canvas = sides.get(key);
  if (canvas) return canvas;
  const { width, height } = SIDE;
  canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const next = sequence(kind.length * 131 + kind.charCodeAt(0) * 17 + pick * 977);

  if (kind === 'earth' || kind === 'sandstone') {
    strata(
      ctx,
      sequence(kind.length * 31),
      kind === 'earth' ? '#96704d' : '#d5b27a',
      4,
      kind === 'earth' ? 0.2 : 0.18
    );
    const stones = kind === 'earth' ? 9 : 4;
    for (let i = 0; i < stones; i++) {
      const r = 3 + next() * 8;
      ctx.save();
      ctx.translate(14 + next() * (width - 28), 10 + next() * (height - 20));
      const seed = Math.floor(next() * 1e6);
      const colour = kind === 'earth' ? mix('#a89a8a', '#8a7360', next()) : '#e6cc98';
      ctx.fillStyle = clear('#3e2a24', 0.4);
      ctx.translate(0, 1.6);
      lumpy(ctx, sequence(seed), r * 1.08, r * 0.8, 0.25);
      ctx.fill();
      ctx.translate(0, -1.6);
      ctx.fillStyle = colour;
      lumpy(ctx, sequence(seed), r, r * 0.74, 0.25);
      ctx.fill();
      ctx.translate(-r * 0.2, -r * 0.22);
      ctx.fillStyle = clear('#fff2d6', 0.28);
      lumpy(ctx, sequence(seed), r * 0.5, r * 0.3, 0.25);
      ctx.fill();
      ctx.restore();
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const x = 6 + next() * (width - 12);
      const y = next() * height;
      ctx.strokeStyle = clear('#5b3d2a', 0.3);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 5, y + 5, x + (next() - 0.3) * 18, y + 7 + next() * 6);
      ctx.stroke();
    }
  } else if (kind === 'rock' || kind === 'basalt') {
    const base = kind === 'rock' ? '#8d95a3' : '#584a50';
    strata(ctx, sequence(97), base, 3, 0.14);
    // Broad facets, lit from the left.
    for (let i = 0; i < 9; i++) {
      const x = next() * width;
      const y = next() * height;
      const w = 14 + next() * 24;
      const h = 14 + next() * 26;
      const light = next() > 0.5;
      ctx.fillStyle = clear(light ? tone(base, 1.35) : tone(base, 0.6), 0.32);
      ctx.beginPath();
      ctx.moveTo(x, y - h / 2);
      ctx.lineTo(x + w / 2, y - h * 0.1);
      ctx.lineTo(x + w * 0.3, y + h / 2);
      ctx.lineTo(x - w * 0.4, y + h * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      const x = 10 + next() * (width - 20);
      const y = next() * height * 0.6;
      ctx.strokeStyle = kind === 'basalt' ? clear('#ff8a30', 0.75) : clear('#3f4254', 0.42);
      ctx.lineWidth = kind === 'basalt' ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (next() - 0.5) * 18, y + 13);
      ctx.lineTo(x + (next() - 0.5) * 26, y + 28 + next() * 12);
      ctx.stroke();
    }
  } else if (kind === 'masonry') {
    ctx.fillStyle = '#6d6768';
    ctx.fillRect(0, 0, width, height);
    const courses = 4;
    const deep = height / courses;
    for (let row = 0; row < courses; row++) {
      let x = row % 2 === 0 ? 0 : -24;
      while (x < width) {
        const w = 48;
        const colour = tone(
          mix('#a9a5a0', next() > 0.5 ? '#b9a98d' : '#969ea8', next() * 0.45),
          0.9 + next() * 0.18
        );
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.roundRect(x + 1.4, row * deep + 1.4, w - 2.8, deep - 2.8, 4);
        ctx.fill();
        ctx.fillStyle = clear('#fff6e2', 0.28);
        ctx.fillRect(x + 4, row * deep + 2.4, w - 8, 2.6);
        ctx.fillStyle = clear('#3d3550', 0.2);
        ctx.fillRect(x + 3, (row + 1) * deep - 5, w - 6, 3);
        x += w;
      }
    }
  } else {
    ctx.fillStyle = '#5b3b26';
    ctx.fillRect(0, 0, width, height);
    const boards = 5;
    const w = width / boards;
    for (let i = 0; i < boards; i++) {
      const colour = tone(mix('#ad7b4b', '#8d5f38', next() * 0.7), 0.94 + next() * 0.12);
      ctx.fillStyle = colour;
      ctx.fillRect(i * w + 1, 0, w - 2, height);
      ctx.fillStyle = clear('#ffe5b8', 0.25);
      ctx.fillRect(i * w + 2, 0, 2.4, height);
      ctx.strokeStyle = clear('#5a3820', 0.35);
      ctx.lineWidth = 1.2;
      for (let g = 0; g < 3; g++) {
        const x = i * w + 6 + next() * (w - 11);
        ctx.beginPath();
        ctx.moveTo(x, next() * 20);
        ctx.quadraticCurveTo(x + 3, height / 2, x, height - next() * 20);
        ctx.stroke();
      }
    }
  }

  ctx.fillStyle = face === 'left' ? 'rgba(52, 34, 74, 0.1)' : 'rgba(38, 26, 66, 0.4)';
  ctx.fillRect(0, 0, width, height);
  sides.set(key, canvas);
  return canvas;
}

/** How deep the lip of a tile's top hangs over its side, in the side's pixels. */
export const LIP_HEIGHT = 40;
const lips = new Map<string, HTMLCanvasElement>();

/** The edge of a tile's top hanging over its side, or null where nothing hangs. */
export function lipPicture(
  ground: Ground,
  face: 'left' | 'right',
  variant: number
): HTMLCanvasElement | null {
  if (ground === 'dirt' || ground === 'none') return null;
  const pick = variant % VARIANTS;
  const key = `${ground}:${face}:${pick}`;
  let canvas = lips.get(key);
  if (canvas) return canvas;
  const { width } = SIDE;
  canvas = makeCanvas(width, LIP_HEIGHT);
  const ctx = canvas.getContext('2d')!;
  const next = sequence(pick * 313 + ground.charCodeAt(0) * 7);
  const dim = face === 'left' ? 0.94 : 0.72;
  const base = tone(GROUND_COLOURS[ground], dim);

  if (ground === 'stone' || ground === 'cobble' || ground === 'wood') {
    // A course of cap stones, or the ends of the boards.
    const deep = ground === 'wood' ? 9 : 12;
    ctx.fillStyle = clear('#2f2440', 0.35);
    ctx.fillRect(0, deep, width, 4);
    const count = ground === 'wood' ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const w = width / count;
      ctx.fillStyle = tone(base, 0.96 + next() * 0.1);
      ctx.fillRect(i * w, 0, w - 1.6, deep);
      ctx.fillStyle = clear('#fff4d8', face === 'left' ? 0.35 : 0.18);
      ctx.fillRect(i * w, 0, w - 1.6, 2.4);
    }
  } else {
    const drips = ground === 'water' || ground === 'lava' ? 5 : ground === 'sand' ? 4 : 8;
    const long = { grass: 17, snow: 20, sand: 8, water: 38, lava: 26 }[ground as 'grass'] ?? 14;
    const outline = (extra: number) => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(width, 0);
      ctx.lineTo(width, 7 + extra);
      const drop = sequence(pick * 97 + ground.length);
      for (let i = drips; i > 0; i--) {
        const x1 = ((i - 1) / drips) * width;
        const mid = ((i - 0.5) / drips) * width;
        ctx.quadraticCurveTo(
          mid + width / drips / 3,
          long * (0.6 + drop() * 0.9) + extra,
          x1,
          7 + extra
        );
      }
      ctx.closePath();
    };
    ctx.fillStyle = clear('#2f2440', 0.32);
    outline(3.5);
    ctx.fill();
    ctx.fillStyle = ground === 'water' ? clear(base, 0.85) : base;
    outline(0);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = clear(ground === 'lava' ? '#ffe27a' : '#fffbe0', face === 'left' ? 0.3 : 0.15);
    ctx.fillRect(0, 0, width, 4);
    ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const x = next() * width;
      ctx.strokeStyle = clear(
        ground === 'grass'
          ? next() > 0.5
            ? '#c2d574'
            : '#416f40'
          : tone(GROUND_COLOURS[ground], 0.75),
        ground === 'grass' ? 0.5 : 0.18
      );
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(x, 1);
      ctx.lineTo(x + (next() - 0.5) * 5, 7 + next() * 9);
      ctx.stroke();
    }
    ctx.restore();
  }
  lips.set(key, canvas);
  return canvas;
}

// ── Small upright things that grow by themselves ──────────────────────────

export const TUFT = { width: 48, height: 40, foot: 34 } as const;
const tufts = new Map<string, HTMLCanvasElement | null>();

/** A tuft of grass, a few pebbles or a drift, standing on a square; null where nothing grows. */
export function tuftPicture(ground: Ground, variant: number): HTMLCanvasElement | null {
  const key = `${ground}:${variant % VARIANTS}`;
  const kept = tufts.get(key);
  if (kept !== undefined) return kept;
  if (ground !== 'grass' && ground !== 'dirt' && ground !== 'sand' && ground !== 'snow') {
    tufts.set(key, null);
    return null;
  }
  const canvas = makeCanvas(TUFT.width, TUFT.height);
  const ctx = canvas.getContext('2d')!;
  const next = sequence((variant % VARIANTS) * 59 + ground.charCodeAt(0));
  const mid = TUFT.width / 2;
  if (ground === 'grass') {
    ctx.fillStyle = clear('#2f5a3a', 0.28);
    ctx.beginPath();
    ctx.ellipse(mid, TUFT.foot, 13, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const blades = 7;
    for (let i = 0; i < blades; i++) {
      const x = mid + (i - (blades - 1) / 2) * 2.9;
      const lean = (i - (blades - 1) / 2) * 3.2 + (next() - 0.5) * 4;
      const tall = 13 + next() * 12;
      ctx.fillStyle = mix('#5d9148', '#a9c863', next());
      ctx.beginPath();
      ctx.moveTo(x - 1.7, TUFT.foot);
      ctx.quadraticCurveTo(x + lean * 0.2, TUFT.foot - tall * 0.6, x + lean, TUFT.foot - tall);
      ctx.quadraticCurveTo(x + lean * 0.5, TUFT.foot - tall * 0.45, x + 1.7, TUFT.foot);
      ctx.fill();
    }
  } else {
    const colour = { dirt: '#a8967f', sand: '#c9ab74', snow: '#ffffff' }[ground];
    for (let i = 0; i < 3; i++) {
      const r = 3 + next() * 4;
      const x = mid + (i - 1) * 9 + (next() - 0.5) * 4;
      const y = TUFT.foot - r * 0.4 + (next() - 0.5) * 3;
      ctx.fillStyle = clear('#3c2c40', ground === 'snow' ? 0.12 : 0.3);
      ctx.beginPath();
      ctx.ellipse(x + 1.5, y + r * 0.55, r * 1.15, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tone(colour, 0.85);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tone(colour, 1.1);
      ctx.beginPath();
      ctx.ellipse(x - r * 0.18, y - r * 0.2, r * 0.68, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  tufts.set(key, canvas);
  return canvas;
}
