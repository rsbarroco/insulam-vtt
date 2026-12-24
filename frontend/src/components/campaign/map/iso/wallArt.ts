// ============================================
// How a stretch of wall, a corner of it, a door and a window look
//
// Each is drawn once for every way it can stand and kept as a picture, as
// scenery is: a wall is drawn a square at a time, so a few dozen pictures
// make any building. Lengths are in squares, along the board's two axes
// towards the viewer (u to the right, v to the left).
//
// Everything here is drawn by code with the pen that draws the scenery, in
// the same light.
// ============================================

import type { WallMaterial } from '@/utils/mapScene';
import { PictureCache, pictureFor, type ArtFrame } from './artCache';
import { clear, hash, mix, noise, tone } from './artColour';
import type { PropPicture } from './drawProps';
import { makeCanvas } from './groundArt';
import { PropPen, RISE, type V3 } from './propPen';
import type { WallStand } from './wallLook';

type Ctx = CanvasRenderingContext2D;
type Lit = (colour: string) => string;
export type SolidMaterial = Exclude<WallMaterial, 'low'>;

/** How tall a wall stands, in squares up; the pen draws one as RISE squares of the screen. */
export const WALL_TALL: Record<WallStand, number> = {
  full: 1.9,
  half: 1.1,
  cut: 0.34,
  crest: 0.16,
};
/** A door's leaf in a wall that stands so. */
export const DOOR_TALL: Record<WallStand, number> = { full: 1.45, half: 1, cut: 0.74, crest: 0.74 };
/** How thick each is, in squares. */
export const WALL_THICK: Record<SolidMaterial, number> = {
  plaster: 0.16,
  stone: 0.22,
  brick: 0.18,
  planks: 0.1,
  rock: 0.3,
  palisade: 0.18,
};

export type WallPart =
  | 'wall'
  | 'window'
  | 'door-closed'
  | 'door-locked'
  | 'door-open'
  | 'node'
  | 'leaf';

export interface WallArtLook {
  readonly part: WallPart;
  readonly material: SolidMaterial;
  readonly stand: WallStand;
  /** The way it runs and how long it is; a corner has neither. */
  readonly du: number;
  readonly dv: number;
  readonly variant: number;
  /** Nothing as tall follows at its nearer end, so that end is closed off. */
  readonly ends: boolean;
  /** For a door: which of its two posts it has, the farther (1) and the nearer (2). */
  readonly posts?: number;
}

const TIMBER = '#84593a';
const LEAF = '#8a5a38';
const IRON = '#45434f';
const INK = '#2d2338';
const UP: V3 = [0, 0, 1];

const BASE: Record<SolidMaterial, string> = {
  plaster: '#ecdfc2',
  stone: '#aaa7a6',
  brick: '#b3674c',
  planks: '#a67448',
  rock: '#8f8a8c',
  palisade: '#946a44',
};
/** The colour of the top of each. */
const TOP: Record<SolidMaterial, string> = {
  plaster: '#8f6544',
  stone: '#c3beb8',
  brick: '#c98a6c',
  planks: '#b98a5c',
  rock: '#a9a3a2',
  palisade: '#c69a68',
};

// ── Faces ─────────────────────────────────────────────────────────────────

/**
 * Courses of blocks. The block across the end of a square is the same in
 * every drawing, so the courses run on from one square to the next.
 */
function courses(
  ctx: Ctx,
  lit: Lit,
  w: number,
  h: number,
  seed: number,
  o: { base: string; deep: number; long: number; gap: number; other: string; round: number }
) {
  ctx.fillStyle = lit(tone(o.base, 0.6));
  ctx.fillRect(0, 0, w, h);
  const each = Math.max(2, Math.round(1 / o.long));
  for (let row = 0; row * o.deep < h; row++) {
    const shift = row % 2 ? 0.5 / each : 0;
    for (let i = -1; i <= each * Math.ceil(w); i++) {
      const wobble = (at: number) =>
        at % each === 0 ? 0 : (hash(seed, row, at) - 0.5) * o.long * 0.5;
      const x0 = i / each + shift + wobble(i);
      const x1 = (i + 1) / each + shift + wobble(i + 1);
      if (x1 <= 0 || x0 >= w) continue;
      const across = i === -1 || i === each - 1;
      const s = across ? 3 : seed;
      const j = across ? 0 : i;
      const pick = hash(s + 5, row, j);
      ctx.fillStyle = lit(
        tone(
          mix(o.base, pick > 0.5 ? o.other : '#8a90a0', pick * 0.36),
          0.88 + hash(s + 9, row, j) * 0.24
        )
      );
      const y = row * o.deep;
      ctx.beginPath();
      ctx.roundRect(x0 + o.gap, y + o.gap, x1 - x0 - o.gap * 2, o.deep - o.gap * 2, o.round);
      ctx.fill();
      ctx.fillStyle = clear('#fff6df', 0.18);
      ctx.fillRect(x0 + o.gap * 2, y + o.deep - o.gap * 2.4, x1 - x0 - o.gap * 4, o.gap * 1.2);
    }
  }
}

function plank(
  ctx: Ctx,
  lit: Lit,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  seed: number
) {
  ctx.fillStyle = lit(colour);
  ctx.fillRect(x, y, w, h);
  // A little grain along it.
  ctx.strokeStyle = lit(tone(colour, 0.76));
  ctx.lineWidth = 0.008;
  const along = w > h;
  for (let i = 0; i < 2; i++) {
    const t = 0.3 + i * 0.36 + hash(seed, i, 4) * 0.1;
    ctx.beginPath();
    if (along) {
      ctx.moveTo(x + 0.02, y + h * t);
      ctx.lineTo(x + w - 0.02, y + h * t);
    } else {
      ctx.moveTo(x + w * t, y + 0.02);
      ctx.lineTo(x + w * t, y + h - 0.02);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = lit(tone(colour, 0.52));
  ctx.lineWidth = 0.012;
  ctx.strokeRect(x, y, w, h);
}

function plasterFace(ctx: Ctx, lit: Lit, w: number, h: number, seed: number) {
  ctx.fillStyle = lit(BASE.plaster);
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = clear(i % 2 ? '#c9b48a' : '#fffaf0', 0.26);
    ctx.beginPath();
    ctx.ellipse(hash(seed, i, 1) * w, 0.2 + hash(seed, i, 2) * 1.6, 0.2, 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const foot = Math.min(0.17, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, foot);
  ctx.clip();
  courses(ctx, lit, w, foot, 2, {
    base: '#a5a09c',
    deep: 0.17,
    long: 0.34,
    gap: 0.012,
    other: '#b9a88a',
    round: 0.03,
  });
  ctx.restore();
  if (h < 0.6) {
    plank(ctx, lit, 0, h - 0.1, w, 0.1, TIMBER, seed);
    return;
  }
  // A post at either end is half in this square and half in the next.
  if (h > 1.4) {
    const brace = seed % 3;
    if (brace < 2) {
      const [x0, x1] = brace === 0 ? [0.06, 0.46 * w] : [w - 0.06, 0.54 * w];
      for (const [wide, colour] of [
        [0.095, tone(TIMBER, 0.5)],
        [0.072, TIMBER],
      ] as const) {
        ctx.strokeStyle = lit(colour);
        ctx.lineWidth = wide;
        ctx.beginPath();
        ctx.moveTo(x0, 0.98);
        ctx.lineTo(x1, h - 0.1);
        ctx.stroke();
      }
    }
    plank(ctx, lit, 0, 0.9, w, 0.085, TIMBER, seed + 1);
  }
  plank(ctx, lit, 0, 0.17, w, 0.075, TIMBER, seed + 2);
  plank(ctx, lit, -0.055, 0.2, 0.11, h, TIMBER, seed + 3);
  plank(ctx, lit, w - 0.055, 0.2, 0.11, h, TIMBER, seed + 4);
  plank(ctx, lit, 0, h - 0.13, w, 0.13, TIMBER, seed + 5);
  const g = ctx.createLinearGradient(0, h - 0.13, 0, h - 0.4);
  g.addColorStop(0, 'rgba(38, 24, 62, 0.3)');
  g.addColorStop(1, 'rgba(38, 24, 62, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h - 0.4, w, 0.27);
}

function boardsFace(ctx: Ctx, lit: Lit, w: number, h: number, seed: number) {
  const count = Math.max(1, Math.round(w * 5));
  const each = w / count;
  for (let i = 0; i < count; i++) {
    const colour = tone(BASE.planks, 0.86 + hash(seed, i) * 0.26);
    plank(ctx, lit, i * each, 0, each, h, colour, seed + i);
  }
  for (const at of h > 0.6 ? [0.16, h - 0.28] : [h - 0.14])
    plank(ctx, lit, 0, at, w, 0.1, tone(TIMBER, 0.92), seed + 40);
}

function rockFace(ctx: Ctx, lit: Lit, w: number, h: number, seed: number) {
  ctx.fillStyle = lit(tone(BASE.rock, 0.66));
  ctx.fillRect(0, 0, w, h);
  // Boulders piled up, the nearer ones lower.
  const rows = Math.max(1, Math.round(h / 0.46));
  for (let row = rows - 1; row >= 0; row--) {
    for (let i = -1; i < 3; i++) {
      const s = i === -1 || i === 1 ? 11 : seed;
      const x =
        ((i + 0.5 + (row % 2) * 0.5) / 2) * Math.max(1, w) +
        (s === seed ? (hash(s, row, 6) - 0.5) * 0.12 : 0);
      const y = (row + 0.45) * (h / rows);
      const rx = 0.3 + hash(s, row, i & 1) * 0.09;
      const ry = (h / rows) * (0.66 + hash(s + 1, row, i & 1) * 0.2);
      const colour = tone(
        mix(BASE.rock, '#9a8a78', hash(s + 2, row, i & 1) * 0.5),
        0.82 + hash(s + 3, row, i & 1) * 0.3
      );
      const blob = (k: number, dx: number, dy: number) => {
        ctx.beginPath();
        for (let p = 0; p <= 10; p++) {
          const angle = (p / 10) * Math.PI * 2;
          const r =
            0.86 +
            noise(Math.cos(angle) * 1.4 + 9 + row, Math.sin(angle) * 1.4 + (i & 1) * 5, s) * 0.3;
          const at = [x + dx + Math.cos(angle) * rx * r * k, y + dy + Math.sin(angle) * ry * r * k];
          if (p) ctx.lineTo(at[0], at[1]);
          else ctx.moveTo(at[0], at[1]);
        }
        ctx.closePath();
      };
      blob(1, 0, 0);
      ctx.fillStyle = lit(colour);
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = lit(tone(colour, 0.5));
      ctx.lineWidth = 0.02;
      ctx.stroke();
      blob(0.6, -rx * 0.18, ry * 0.24);
      ctx.fillStyle = clear('#fff4dc', 0.2);
      ctx.fill();
    }
  }
}

/** The outside of a wall of a material, `w` squares long and `h` up. */
function faceOf(material: SolidMaterial, ctx: Ctx, lit: Lit, w: number, h: number, seed: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  switch (material) {
    case 'plaster':
      plasterFace(ctx, lit, w, h, seed);
      break;
    case 'stone':
      courses(ctx, lit, w, h, seed, {
        base: BASE.stone,
        deep: 0.21,
        long: 0.36,
        gap: 0.011,
        other: '#b9a88a',
        round: 0.035,
      });
      break;
    case 'brick':
      courses(ctx, lit, w, h, seed, {
        base: BASE.brick,
        deep: 0.1,
        long: 0.25,
        gap: 0.008,
        other: '#d58f62',
        round: 0.012,
      });
      break;
    case 'planks':
      boardsFace(ctx, lit, w, h, seed);
      break;
    case 'rock':
      rockFace(ctx, lit, w, h, seed);
      break;
    case 'palisade':
      break;
  }
  // Darker towards the ground, so that it stands on it.
  const g = ctx.createLinearGradient(0, 0, 0, Math.min(h, 0.5));
  g.addColorStop(0, 'rgba(34, 22, 54, 0.3)');
  g.addColorStop(1, 'rgba(34, 22, 54, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// ── Solid parts ───────────────────────────────────────────────────────────

/** A straight stretch on the board: where it starts and the ways along it and across it. */
interface Run {
  readonly long: number;
  /** One square along it, and one across it towards the viewer, east and north on the pen. */
  readonly d: readonly [number, number];
  readonly n: readonly [number, number];
}

function runOf(du: number, dv: number): Run {
  const long = Math.hypot(du, dv) || 1;
  // On the pen north is away from the viewer: v runs the other way.
  const d = [du / long, -dv / long] as const;
  let n: readonly [number, number] = [d[1], -d[0]];
  if (n[0] - n[1] < 0) n = [-n[0], -n[1]];
  return { long, d, n };
}

/** A point `along` a run from its middle, `across` it towards the viewer, and `up`. */
const at = ({ d, n }: Run, along: number, across: number, up: number): V3 => [
  d[0] * along + n[0] * across,
  d[1] * along + n[1] * across,
  up,
];

/**
 * A slab along a run: from `s0` to `s1` of its length, `thick` across and
 * from `z0` to `z1` up, its long face drawn by `face`.
 */
function slab(
  pen: PropPen,
  run: Run,
  s0: number,
  s1: number,
  thick: number,
  z0: number,
  z1: number,
  colours: { side: string; top: string; under?: string },
  face?: (ctx: Ctx, lit: Lit, w: number, h: number) => void,
  ends = true
): void {
  const { ctx } = pen;
  const t = thick / 2;
  // Seen from outside, the long face runs from left to right one way or the other.
  const flip = run.d[0] + run.d[1] < 0;
  const [l, r] = flip ? [s1, s0] : [s0, s1];
  const w = s1 - s0;
  const along: V3 = [run.d[0] * (flip ? -1 : 1), run.d[1] * (flip ? -1 : 1), 0];
  // The end nearer the viewer is the one the run goes to.
  const nearEnd: V3 = [run.d[0], run.d[1], 0];
  pen.face(
    [at(run, s1, -t, z0), at(run, s1, t, z0), at(run, s1, t, z1), at(run, s1, -t, z1)],
    nearEnd,
    colours.side,
    false
  );
  const normal: V3 = [run.n[0], run.n[1], 0];
  pen.face(
    [at(run, l, t, z0), at(run, r, t, z0), at(run, r, t, z1), at(run, l, t, z1)],
    normal,
    // What shows at the soft edges of the drawing on it: a joint, not a bright line.
    colours.under ?? colours.side,
    false
  );
  if (face) pen.on(at(run, l, t, z0), along, UP, (c, lit) => face(c, lit, w, z1 - z0));
  pen.face(
    [at(run, s0, -t, z1), at(run, s1, -t, z1), at(run, s1, t, z1), at(run, s0, t, z1)],
    UP,
    colours.top,
    false
  );
  const line = (p: V3, q: V3, colour: string, wide: number) => {
    const [a, b] = [pen.p(...p), pen.p(...q)];
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = colour;
    ctx.lineWidth = wide * pen.s;
    ctx.lineCap = 'butt';
    ctx.stroke();
  };
  line(at(run, s0, -t, z1), at(run, s1, -t, z1), clear(INK, 0.62), 0.022);
  line(at(run, s0, t, z1), at(run, s1, t, z1), clear('#fff6df', 0.45), 0.014);
  if (z0 < 0.02) line(at(run, s0, t, z0), at(run, s1, t, z0), clear(INK, 0.5), 0.02);
  if (ends) {
    line(at(run, s1, -t, z0), at(run, s1, -t, z1), clear(INK, 0.55), 0.02);
    line(at(run, s1, -t, z1), at(run, s1, t, z1), clear(INK, 0.4), 0.014);
    line(at(run, s1, t, z0), at(run, s1, t, z1), clear('#fff6df', 0.3), 0.012);
  }
}

/** Shade on the ground along the foot of a stretch, on the side away from the light. */
function footShadow(pen: PropPen, run: Run, thick: number, h: number): void {
  const { ctx } = pen;
  const reach = 0.1 + Math.min(0.26, h * 0.16);
  for (const [k, alpha] of [
    [1, 0.09],
    [0.66, 0.1],
    [0.33, 0.12],
  ] as const) {
    const points = [
      at(run, -run.long / 2, 0, 0),
      at(run, run.long / 2, 0, 0),
      at(run, run.long / 2, thick / 2 + reach * k, 0),
      at(run, -run.long / 2, thick / 2 + reach * k, 0),
    ].map((p) => pen.p(...p));
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = clear('#22163a', alpha);
    ctx.fill();
  }
}

/** Pointed logs side by side; cut off, their rings show. */
function logs(pen: PropPen, run: Run, s0: number, s1: number, h: number, seed: number): void {
  const count = Math.max(1, Math.round((s1 - s0) * 5));
  const r = ((s1 - s0) / count) * 0.54;
  for (let i = 0; i < count; i++) {
    const [a, b] = at(run, s0 + ((i + 0.5) / count) * (s1 - s0), 0, 0);
    const colour = tone(BASE.palisade, 0.88 + hash(seed, i) * 0.24);
    const cut = h < 0.6;
    const tall = cut ? h : h - 0.16 + hash(seed, i, 2) * 0.1;
    pen.drum(a, b, 0, tall, r, r * 0.96, colour, false);
    if (cut) {
      pen.disc(a, b, tall, r, '#d3a873', true);
      pen.disc(a, b, tall, r * 0.45, '#bd8d59');
    } else pen.drum(a, b, tall, tall + 0.2, r * 0.96, 0.012, tone('#c79a66', 0.94), false);
  }
  if (h > 0.6) {
    for (const z of [h * 0.3, h * 0.72]) {
      const [p, q] = [at(run, s0, r * 0.8, z), at(run, s1, r * 0.8, z)];
      const [a, b] = [pen.p(...p), pen.p(...q)];
      const { ctx } = pen;
      ctx.lineCap = 'butt';
      for (const [wide, colour] of [
        [0.075, tone('#c2a878', 0.5)],
        [0.05, '#c2a878'],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = colour;
        ctx.lineWidth = wide * pen.s;
        ctx.stroke();
      }
    }
  }
}

/** A stretch of plain wall, or a part of one over a door or under a window. */
function wallSlab(
  pen: PropPen,
  look: WallArtLook,
  run: Run,
  s0: number,
  s1: number,
  z0: number,
  z1: number,
  ends = look.ends
): void {
  const { material, variant } = look;
  const seed = variant * 37 + 7;
  if (material === 'palisade') {
    if (z0 === 0) logs(pen, run, s0, s1, z1, seed);
    else slab(pen, run, s0, s1, WALL_THICK.palisade, z0, z1, { side: TIMBER, top: TOP.palisade });
    return;
  }
  const thick = WALL_THICK[material];
  slab(
    pen,
    run,
    s0,
    s1,
    thick,
    z0,
    z1,
    {
      side: BASE[material],
      top: TOP[material],
      under: material === 'plaster' ? tone(TIMBER, 0.86) : tone(BASE[material], 0.74),
    },
    // Over an opening the drawing goes on from the wall beside it.
    (ctx, lit, w, h) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.translate(0, -z0);
      faceOf(material, ctx, lit, w, z0 + h, seed);
      ctx.restore();
    },
    ends
  );
  if ((material === 'stone' || material === 'brick') && z1 > 0.6 && z1 === WALL_TALL[look.stand])
    slab(
      pen,
      run,
      s0,
      s1,
      thick + 0.05,
      z1 - 0.02,
      z1 + 0.05,
      { side: '#c0bab2', top: '#d2ccc3' },
      undefined,
      ends
    );
}

/** The leaf of a door, standing along a run. */
function leafSlab(pen: PropPen, run: Run, s0: number, s1: number, tall: number, look: WallArtLook) {
  const locked = look.part === 'door-locked';
  slab(pen, run, s0, s1, 0.07, 0, tall, { side: LEAF, top: tone(LEAF, 1.1) }, (ctx, lit, w, h) => {
    const count = Math.max(2, Math.round(w * 5));
    for (let i = 0; i < count; i++)
      plank(ctx, lit, (i / count) * w, 0, w / count, h, tone(LEAF, 0.88 + hash(5, i) * 0.22), i);
    ctx.fillStyle = lit(IRON);
    for (const share of [0.2, 0.74]) {
      ctx.fillRect(0, h * share, w * 0.82, 0.055);
      ctx.beginPath();
      ctx.arc(w * 0.82, h * share + 0.027, 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
    if (locked) {
      const x = w * 0.5;
      const y = h * 0.47;
      const k = Math.min(1, h * 1.1);
      ctx.strokeStyle = '#3a3440';
      ctx.lineWidth = 0.075 * k;
      ctx.beginPath();
      ctx.arc(x, y + 0.09 * k, 0.085 * k, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = '#d9d4dc';
      ctx.lineWidth = 0.04 * k;
      ctx.stroke();
      ctx.fillStyle = '#7e2430';
      ctx.beginPath();
      ctx.roundRect(x - 0.15 * k, y - 0.14 * k, 0.3 * k, 0.25 * k, 0.045);
      ctx.fill();
      ctx.fillStyle = '#e25a55';
      ctx.beginPath();
      ctx.roundRect(x - 0.125 * k, y - 0.115 * k, 0.25 * k, 0.2 * k, 0.035);
      ctx.fill();
      ctx.fillStyle = '#5c1622';
      ctx.fillRect(x - 0.018, y - 0.07 * k, 0.036, 0.1 * k);
    } else {
      ctx.strokeStyle = '#5a4210';
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.arc(w * 0.8, h * 0.47, 0.055, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#f0c75a';
      ctx.lineWidth = 0.026;
      ctx.stroke();
    }
  });
}

function drawLook(pen: PropPen, look: WallArtLook): void {
  const { part, material, stand } = look;
  const tall = WALL_TALL[stand];
  const thick = WALL_THICK[material];
  if (part === 'node') {
    // A post where walls meet or end, a little thicker than they are.
    const wide = nodeSize(material) / 2;
    if (material === 'palisade') {
      pen.drum(
        0,
        0,
        0,
        tall < 0.6 ? tall : tall + 0.08,
        wide,
        wide * 0.95,
        tone(BASE.palisade, 0.94),
        tall < 0.6
      );
      if (tall >= 0.6)
        pen.drum(0, 0, tall + 0.08, tall + 0.3, wide * 0.95, 0.015, '#c79a66', false);
      return;
    }
    const run: Run = { long: wide * 2, d: [1, 0], n: [0, -1] };
    const timber = material === 'plaster' || material === 'planks';
    const side = timber ? TIMBER : BASE[material];
    const high = tall + (tall > 0.6 ? (timber ? 0.03 : 0.07) : 0.03);
    slab(
      pen,
      run,
      -wide,
      wide,
      wide * 2,
      0,
      high,
      { side, top: tone(TOP[material], 1.08) },
      (ctx, lit, w, h) => {
        if (timber) plank(ctx, lit, 0, 0, w, h, side, 3);
        else faceOf(material, ctx, lit, w, h, 5);
      }
    );
    pen.on([wide, -wide, 0], [0, 1, 0], UP, (ctx, lit) => {
      if (timber) plank(ctx, lit, 0, 0, wide * 2, high, side, 4);
      else faceOf(material, ctx, lit, wide * 2, high, 6);
    });
    return;
  }
  const run = runOf(look.du, look.dv);
  const half = run.long / 2;
  if (part === 'leaf') {
    leafSlab(pen, run, -half, half, DOOR_TALL[stand], look);
    return;
  }
  footShadow(pen, run, thick, tall);
  if (part === 'wall') {
    // A hair over the one behind it, so that no seam shows.
    wallSlab(pen, look, run, -half - 0.014, half, 0, tall);
    return;
  }
  const posts = look.posts ?? 3;
  const post = Math.min(0.1, run.long * 0.2);
  const wide = Math.max(thick, 0.12) + 0.05;
  const wood = { side: TIMBER, top: tone(TIMBER, 1.15) };
  const grain = (ctx: Ctx, lit: Lit, w: number, h: number) =>
    plank(ctx, lit, 0, 0, w, h, TIMBER, 2);
  if (part === 'window') {
    // The wall under it, the glass, and the wall over it.
    const sill = stand === 'full' ? 0.72 : stand === 'half' ? 0.5 : Math.min(tall, 0.3);
    const head = stand === 'full' ? 1.46 : stand === 'half' ? 1.02 : 0.62;
    const edge = Math.min(0.2, run.long * 0.22);
    wallSlab(pen, look, run, -half, half, 0, sill);
    if (stand === 'full') wallSlab(pen, look, run, -half, -half + edge, sill, head);
    slab(
      pen,
      run,
      -half + edge,
      half - edge,
      0.03,
      sill,
      head,
      { side: '#a9cfe6', top: '#d9eef8' },
      (ctx, lit, w, h) => {
        const g = ctx.createLinearGradient(0, h, w, 0);
        g.addColorStop(0, '#d8effa');
        g.addColorStop(0.5, '#9cc8e2');
        g.addColorStop(1, '#7fb0d2');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = clear('#ffffff', 0.4);
        ctx.beginPath();
        ctx.moveTo(w * 0.12, h);
        ctx.lineTo(w * 0.34, h);
        ctx.lineTo(w * 0.16, 0);
        ctx.lineTo(0, 0);
        ctx.fill();
        ctx.fillStyle = lit('#5c3d28');
        ctx.fillRect(w / 2 - 0.02, 0, 0.04, h);
        ctx.fillRect(0, h / 2 - 0.018, w, 0.036);
        ctx.strokeStyle = lit('#5c3d28');
        ctx.lineWidth = 0.07;
        ctx.strokeRect(0, 0, w, h);
      }
    );
    slab(pen, run, -half + edge - 0.04, half - edge + 0.04, wide, sill - 0.03, sill + 0.03, wood);
    if (stand === 'full') {
      wallSlab(pen, look, run, half - edge, half, sill, head);
      wallSlab(pen, look, run, -half, half, head, tall);
    }
    return;
  }
  const door = DOOR_TALL[stand];
  const top = stand === 'full' ? door + 0.03 : door + 0.08;
  const [from, to] = [-half + (posts & 1 ? post : 0), half - (posts & 2 ? post : 0)];
  if (posts & 1) slab(pen, run, -half, -half + post, wide, 0, top, wood, grain);
  if (part !== 'door-open') leafSlab(pen, run, from, to, door, look);
  else {
    // A worn sill where the leaf was.
    slab(pen, run, from, to, wide * 0.8, 0, 0.02, { side: '#6b4a34', top: '#8d6848' });
  }
  if (posts & 2) slab(pen, run, half - post, half, wide, 0, top, wood, grain);
  if (stand === 'full') {
    slab(pen, run, -half, half, wide, top, top + 0.12, wood, grain);
    wallSlab(pen, look, run, -half, half, top + 0.12, tall);
  }
}

/** How wide the post is where walls of a material meet. */
export const nodeSize = (material: SolidMaterial): number =>
  WALL_THICK[material] + (material === 'planks' ? 0.05 : 0.03);

// ── Pictures ──────────────────────────────────────────────────────────────

/** Pixels for one square that walls are drawn at. */
const LEVELS = [16, 24, 36, 54, 80, 120, 176] as const;

const pictures = new PictureCache<PropPicture>(
  (picture) => picture.canvas.width * picture.canvas.height,
  16_000_000
);

const keyOf = (look: WallArtLook) =>
  `${look.part}:${look.material}:${look.stand}:${look.du}:${look.dv}:${look.variant}:${look.ends ? 1 : 0}:${look.posts ?? ''}`;

function drawPicture(look: WallArtLook, level: number): PropPicture {
  const reach = (Math.abs(look.du) + Math.abs(look.dv)) / 2 + 0.5;
  const footX = Math.ceil(reach * Math.SQRT1_2 * level) + 1;
  const footY = Math.ceil(
    (reach * Math.SQRT1_2 * 0.5 + (WALL_TALL[look.stand] + 0.8) * RISE) * level
  );
  const canvas = makeCanvas(footX * 2, footY + Math.ceil(reach * Math.SQRT1_2 * 0.5 * level) + 1);
  const ctx = canvas.getContext('2d')!;
  ctx.translate(footX, footY);
  drawLook(new PropPen(ctx, level, 0, 'iso', undefined, look.variant), look);
  return { canvas, level, footX, footY, solid: null };
}

/** The picture of a part of a wall for a size on screen, in pixels for one square. */
export function wallPicture(
  look: WallArtLook,
  pixels: number,
  frame: ArtFrame
): PropPicture | null {
  const best = LEVELS.find((level) => level >= pixels * 0.85) ?? LEVELS[LEVELS.length - 1];
  const key = keyOf(look);
  return pictureFor(
    pictures,
    [best, ...LEVELS.filter((level) => level !== best).reverse()].map((level) => `${key}:${level}`),
    frame,
    () => drawPicture(look, best)
  );
}

/** A corner of a wall of a material, filling a small canvas. */
export function drawWallSwatch(canvas: HTMLCanvasElement, material: WallMaterial): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const s = height / 1.72;
  const pen = new PropPen(ctx, s, 0, 'iso', undefined, 1);
  const base = { part: 'wall', stand: 'half', variant: 0, ends: true } as const;
  ctx.translate(width / 2, height * 0.62);
  if (material === 'low') {
    for (const way of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(way * s * 0.7, s * 0.35);
      ctx.lineTo(way * s * 0.7, s * -0.15);
      ctx.lineTo(0, -s * 0.5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(120, 112, 140, 0.4)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 112, 140, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    return;
  }
  drawLook(pen, { ...base, part: 'node', material, du: 0, dv: 0 });
  for (const [du, dv, x] of [
    [1, 0, 1],
    [0, 1, -1],
  ]) {
    const off = nodeSize(material) / 2 + 0.5;
    ctx.save();
    ctx.translate(x * off * s * Math.SQRT1_2, off * s * Math.SQRT1_2 * 0.5);
    drawLook(pen, { ...base, material, du, dv });
    ctx.restore();
  }
}
