// ============================================
// What each piece of scenery looks like
//
// One function for each kind, drawing it with the pen of ./propPen.ts about
// the middle of the squares it covers. Unturned, a piece faces south. The
// same drawing serves the four views and the view from above.
// ============================================

import type { PropKindId } from '@/utils/mapScene';
import { clear, hash, mix, tone } from './artColour';
import type { PropPen, V3 } from './propPen';

/** Which sides a wall or a fence carries on to, in map directions. */
export const JOIN = { north: 1, east: 2, south: 4, west: 8 } as const;

export interface PropShadow {
  readonly round?: number;
  readonly box?: readonly [number, number, number, number];
  /** How tall the thing is, which decides how far the shadow falls. */
  readonly tall: number;
}

interface PropArt {
  /** Height in squares, to size the picture it is drawn on. */
  readonly tall: number;
  /** Squares it reaches past what it covers. */
  readonly over?: number;
  readonly colour?: string;
  readonly shadow: PropShadow;
  readonly draw: (pen: PropPen, colour: string, joins: number) => void;
}

const WOOD = '#a06d42';
const DARK_WOOD = '#6f4a30';
const STONE = '#a7a4a2';
const IRON = '#4b4a58';
const PLASTER = '#ecdfc2';
const UP: V3 = [0, 0, 1];

type Side = 'south' | 'east' | 'north' | 'west';
/** The bottom left corner of a side of a block, seen from outside, and the way along it. */
function sideOf(side: Side, a: number, b: number, z: number): [V3, V3] {
  switch (side) {
    case 'south':
      return [
        [-a, -b, z],
        [1, 0, 0],
      ];
    case 'east':
      return [
        [a, -b, z],
        [0, 1, 0],
      ];
    case 'north':
      return [
        [a, b, z],
        [-1, 0, 0],
      ];
    case 'west':
      return [
        [-a, b, z],
        [0, -1, 0],
      ];
  }
}
const SIDES: readonly Side[] = ['south', 'east', 'north', 'west'];

type Lit = (colour: string) => string;
type Ctx = CanvasRenderingContext2D;

/** Courses of stones on a face `w` by `h`. */
function stones(
  ctx: Ctx,
  lit: Lit,
  w: number,
  h: number,
  seed: number,
  course = 0.2,
  base = STONE
) {
  ctx.fillStyle = lit(tone(base, 0.62));
  ctx.fillRect(0, 0, w, h);
  const rows = Math.max(1, Math.round(h / course));
  const deep = h / rows;
  for (let row = 0; row < rows; row++) {
    let x = 0;
    let i = 0;
    while (x < w - 0.01) {
      let long = course * (1.3 + hash(seed, row, i) * 0.9);
      if (row % 2 === 1 && i === 0) long *= 0.55;
      if (w - x - long < course * 0.6) long = w - x;
      const pick = hash(seed + 5, row, i);
      const c = tone(
        mix(base, pick > 0.55 ? '#b9a88a' : '#8f98a6', pick * 0.4),
        0.9 + hash(seed + 9, row, i) * 0.2
      );
      ctx.fillStyle = lit(c);
      ctx.beginPath();
      ctx.roundRect(x + 0.011, row * deep + 0.011, long - 0.022, deep - 0.022, 0.03);
      ctx.fill();
      ctx.fillStyle = clear('#fff6df', 0.2);
      ctx.fillRect(x + 0.03, (row + 1) * deep - 0.034, long - 0.06, 0.018);
      x += long;
      i++;
    }
  }
}

/** Upright boards on a face. */
function boards(
  ctx: Ctx,
  lit: Lit,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  count: number,
  seed = 1
) {
  const each = w / count;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = lit(tone(colour, 0.92 + hash(seed, i) * 0.18));
    ctx.fillRect(x + i * each, y, each, h);
    ctx.fillStyle = lit(tone(colour, 0.55));
    ctx.fillRect(x + i * each, y, Math.min(0.012, each * 0.12), h);
  }
}

function edgeRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  thick = 0.016
) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = thick;
  ctx.strokeRect(x, y, w, h);
}

function roofTiles(ctx: Ctx, lit: Lit, w: number, h: number, colour: string, seed: number) {
  ctx.fillStyle = lit(tone(colour, 0.7));
  ctx.fillRect(0, 0, w, h);
  const deep = 0.17;
  const rows = Math.ceil(h / deep);
  for (let row = rows - 1; row >= 0; row--) {
    const y = row * deep;
    const top = Math.min(h, y + deep * 1.1);
    const wide = 0.2;
    for (let i = -1; i * wide < w; i++) {
      const x0 = i * wide + (row % 2) * wide * 0.5;
      const x1 = Math.min(w, x0 + wide);
      const x = Math.max(0, x0);
      if (x1 - x < 0.01) continue;
      const pick = hash(seed, row, i);
      ctx.fillStyle = lit(
        tone(
          mix(colour, pick > 0.5 ? '#e8b27a' : '#5a3a52', pick * 0.22),
          0.9 + hash(seed + 3, row, i) * 0.22
        )
      );
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, y + 0.05);
      ctx.quadraticCurveTo((x + x1) / 2, y - 0.02, x1, y + 0.05);
      ctx.lineTo(x1, top);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = lit(tone(colour, 0.5));
      ctx.lineWidth = 0.013;
      ctx.stroke();
    }
  }
}

function windowPane(ctx: Ctx, lit: Lit, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = lit(DARK_WOOD);
  ctx.fillRect(x - 0.05, y - 0.05, w + 0.1, h + 0.1);
  const g = ctx.createLinearGradient(x, y + h, x + w, y);
  g.addColorStop(0, '#ffe7a0');
  g.addColorStop(1, '#f0a850');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = lit(DARK_WOOD);
  ctx.fillRect(x + w / 2 - 0.014, y, 0.028, h);
  ctx.fillRect(x, y + h / 2 - 0.014, w, 0.028);
  ctx.fillStyle = lit('#c9a577');
  ctx.fillRect(x - 0.08, y - 0.09, w + 0.16, 0.05);
}

function doorLeaf(ctx: Ctx, lit: Lit, x: number, w: number, h: number, colour = '#7d5133') {
  ctx.fillStyle = lit(DARK_WOOD);
  ctx.beginPath();
  ctx.moveTo(x - 0.06, 0);
  ctx.lineTo(x - 0.06, h * 0.78);
  ctx.quadraticCurveTo(x + w / 2, h * 1.22, x + w + 0.06, h * 0.78);
  ctx.lineTo(x + w + 0.06, 0);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, h * 0.76);
  ctx.quadraticCurveTo(x + w / 2, h * 1.12, x + w, h * 0.76);
  ctx.lineTo(x + w, 0);
  ctx.clip();
  boards(ctx, lit, x, 0, w, h * 1.1, colour, 4, 3);
  ctx.fillStyle = lit(IRON);
  ctx.fillRect(x, h * 0.2, w * 0.75, 0.035);
  ctx.fillRect(x, h * 0.66, w * 0.75, 0.035);
  ctx.beginPath();
  ctx.arc(x + w * 0.82, h * 0.43, 0.03, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A house `w` by `d` squares, its ridge along its width and its door to the south. */
function house(pen: PropPen, roof: string, w: number, d: number, chimneyAt: number): void {
  const a = w / 2 - 0.24;
  const b = d / 2 - 0.26;
  const tall = 1.5;
  const eave = tall - 0.06;
  const ridge = tall + b * 0.98;
  const over = 0.19;
  const seed = pen.seed;

  pen.part(pen.box(-a, -b, 0, a, b, tall), () => {
    for (const side of SIDES) {
      const along = side === 'south' || side === 'north' ? a * 2 : b * 2;
      const [o, ex] = sideOf(side, a, b, 0);
      pen.on(o, ex, UP, (ctx, lit) => {
        const gable = side === 'east' || side === 'west';
        ctx.fillStyle = lit(PLASTER);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(along, 0);
        ctx.lineTo(along, tall);
        if (gable) ctx.lineTo(along / 2, ridge - 0.05);
        ctx.lineTo(0, tall);
        ctx.closePath();
        ctx.fill();
        ctx.save();
        ctx.clip();
        for (let i = 0; i < 12; i++) {
          ctx.fillStyle = clear(i % 2 ? '#c8b48c' : '#fffaf0', 0.28);
          ctx.beginPath();
          ctx.ellipse(
            hash(seed, i, 1) * along,
            hash(seed, i, 2) * tall,
            0.22,
            0.06,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        // The timber frame.
        const beam = lit('#7a5234');
        const dark = lit('#4c3122');
        const post = (x: number, y: number, ww: number, h: number) => {
          ctx.fillStyle = beam;
          ctx.fillRect(x, y, ww, h);
          edgeRect(ctx, x, y, ww, h, dark, 0.011);
        };
        const bays = Math.round(along / 0.95);
        for (let i = 0; i <= bays; i++) {
          const x = Math.min(along - 0.1, Math.max(0, (i / bays) * along - 0.05));
          post(x, 0.2, 0.1, gable && i > 0 && i < bays ? 2 : tall);
        }
        post(0, tall - 0.12, along, 0.11);
        post(0, 0.72, along, 0.075);
        if (gable) {
          ctx.strokeStyle = dark;
          ctx.lineWidth = 0.105;
          ctx.beginPath();
          ctx.moveTo(along * 0.27, tall);
          ctx.lineTo(along * 0.5, tall + 0.42);
          ctx.lineTo(along * 0.73, tall);
          ctx.stroke();
          ctx.strokeStyle = beam;
          ctx.lineWidth = 0.08;
          ctx.stroke();
        }
        // Shade under the eaves.
        if (!gable) {
          const g = ctx.createLinearGradient(0, tall, 0, tall - 0.55);
          g.addColorStop(0, 'rgba(38, 24, 62, 0.5)');
          g.addColorStop(1, 'rgba(38, 24, 62, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, tall - 0.55, along, 0.55);
        }
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, along, 0.24);
        ctx.clip();
        stones(ctx, lit, along, 0.24, seed + along, 0.12);
        ctx.restore();
        if (side === 'south') {
          doorLeaf(ctx, lit, along / 2 - 0.26, 0.52, 1.08);
          for (let i = 0; i < bays; i++) {
            const mid = ((i + 0.5) / bays) * along;
            if (Math.abs(mid - along / 2) > 0.55)
              windowPane(ctx, lit, mid - 0.17, 0.82, 0.34, 0.38);
          }
        } else {
          for (let i = 0; i < bays; i++) {
            if (bays > 2 && i % 2 === 1) continue;
            windowPane(ctx, lit, ((i + 0.5) / bays) * along - 0.15, 0.82, 0.3, 0.36);
          }
        }
        ctx.strokeStyle = lit('#5e452f');
        ctx.lineWidth = 0.018;
        ctx.strokeRect(0, 0, along, 0.001);
      });
    }
  });

  const A = a + over;
  const B = b + over;
  const low = eave - over * 0.95;
  const length = Math.hypot(B, ridge - low);
  const up = (s: number): V3 => [0, (s * B) / length, (ridge - low) / length];
  pen.part(pen.box(-A, -B, tall, A, B, ridge), () => {
    // Boards along the gables, then the two slopes.
    for (const s of [1, -1]) {
      pen.face(
        [
          [s * A, -B, low - 0.1],
          [s * A, -B, low + 0.02],
          [s * A, 0, ridge + 0.02],
          [s * A, B, low + 0.02],
          [s * A, B, low - 0.1],
          [s * A, 0, ridge - 0.14],
        ],
        [s, 0, 0],
        '#8a5c3a'
      );
    }
    const slope = (s: 1 | -1) =>
      pen.on([-s * A, -s * B, low], [s, 0, 0], up(s), (ctx, lit) => {
        roofTiles(ctx, lit, A * 2, length, roof, seed + s);
        edgeRect(ctx, 0, 0, A * 2, length, lit(tone(roof, 0.42)), 0.022);
        const g = ctx.createLinearGradient(0, 0, 0, length);
        g.addColorStop(0, 'rgba(40, 22, 62, 0.22)');
        g.addColorStop(0.6, 'rgba(40, 22, 62, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, A * 2, length);
      });
    // The slope away from the viewer first.
    const nearSouth = pen.board(0, -1).reduce((m, n) => m + n, 0) > 0;
    slope(nearSouth ? -1 : 1);
    slope(nearSouth ? 1 : -1);
    pen.face(
      [
        [-A, -B, low - 0.09],
        [A, -B, low - 0.09],
        [A, -B, low],
        [-A, -B, low],
      ],
      [0, -1, 0],
      '#8a5c3a'
    );
    pen.face(
      [
        [A, B, low - 0.09],
        [-A, B, low - 0.09],
        [-A, B, low],
        [A, B, low],
      ],
      [0, 1, 0],
      '#8a5c3a'
    );
    pen.bar([-A, 0, ridge + 0.03], [A, 0, ridge + 0.03], 0.13, tone(roof, 0.88));
    // The chimney comes out of the slope, on the side away from the door.
    const at = chimneyAt * a;
    const cb = b * 0.42;
    const foot = ridge - (cb + 0.16) * ((ridge - low) / B);
    const c = 0.17;
    const stack = () => {
      for (const side of SIDES) {
        const [o, ex] = sideOf(side, c, c, foot);
        const h = ridge + 0.38 - foot;
        pen.on([o[0] + at, o[1] + cb, o[2]], ex, UP, (ctx, lit) =>
          stones(ctx, lit, c * 2, h, 3, 0.13, '#a58d80')
        );
      }
      pen.block(
        at - c - 0.05,
        cb - c - 0.05,
        ridge + 0.36,
        at + c + 0.05,
        cb + c + 0.05,
        ridge + 0.46,
        '#8f8688'
      );
      pen.face(
        [
          [at - 0.1, cb - 0.1, ridge + 0.461],
          [at + 0.1, cb - 0.1, ridge + 0.461],
          [at + 0.1, cb + 0.1, ridge + 0.461],
          [at - 0.1, cb + 0.1, ridge + 0.461],
        ],
        UP,
        '#3c3040'
      );
    };
    stack();
    // Seen from the door's side, the front slope hides the foot of the stack.
    if (nearSouth && pen.look === 'iso') {
      pen.ctx.save();
      pen.ctx.beginPath();
      const q = [pen.p(-A, -B, low), pen.p(A, -B, low), pen.p(A, 0, ridge), pen.p(-A, 0, ridge)];
      q.forEach((point, i) =>
        i === 0 ? pen.ctx.moveTo(point.x, point.y) : pen.ctx.lineTo(point.x, point.y)
      );
      pen.ctx.clip();
      slope(1);
      pen.ctx.restore();
      pen.bar([-A, 0, ridge + 0.03], [A, 0, ridge + 0.03], 0.13, tone(roof, 0.88));
    }
  });
}

/** A run of stone wall or fence through the middle of its square, towards each side it joins. */
function arms(joins: number): Side[] {
  return SIDES.filter((side) => joins & JOIN[side]);
}

function wallRun(pen: PropPen, joins: number): void {
  const half = 0.17;
  const tall = 1.05;
  const runs: [number, number, number, number][] = [];
  const has = (side: Side) => arms(joins).includes(side);
  const west = has('west') ? -0.5 : -half;
  const east = has('east') ? 0.5 : half;
  runs.push([west, -half, east, half]);
  if (has('south')) runs.push([-half, -0.5, half, -half]);
  if (has('north')) runs.push([-half, half, half, 0.5]);
  for (const [a0, b0, a1, b1] of runs) {
    pen.part(pen.box(a0, b0, 0, a1, b1, tall), () => {
      const ma = (a0 + a1) / 2;
      const mb = (b0 + b1) / 2;
      const ha = (a1 - a0) / 2;
      const hb = (b1 - b0) / 2;
      for (const side of SIDES) {
        // A face where two runs meet is inside the wall.
        if (runs.length > 1) {
          const inside = (side === 'south' && b0 === half) || (side === 'north' && b1 === -half);
          if (inside) continue;
        }
        const [o, ex] = sideOf(side, ha, hb, 0);
        const along = side === 'south' || side === 'north' ? ha * 2 : hb * 2;
        pen.on([o[0] + ma, o[1] + mb, 0], ex, UP, (ctx, lit) => {
          stones(ctx, lit, along, tall, pen.seed + side.length, 0.21);
          const g = ctx.createLinearGradient(0, 0, 0, 0.45);
          g.addColorStop(0, 'rgba(40, 30, 60, 0.35)');
          g.addColorStop(1, 'rgba(40, 30, 60, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, along, 0.45);
        });
      }
    });
    const lip = 0.045;
    const grow = (edge: number, out: number) => (Math.abs(edge) === 0.5 ? edge : edge + out);
    pen.part(pen.box(a0, b0, tall, a1, b1, tall + 0.13), () =>
      pen.block(
        grow(a0, -lip),
        b0 === half ? b0 : grow(b0, -lip),
        tall,
        grow(a1, lip),
        b1 === -half ? b1 : grow(b1, lip),
        tall + 0.13,
        '#bdb8b1',
        true
      )
    );
  }
}

function fenceRun(pen: PropPen, joins: number): void {
  const reach = arms(joins);
  const post = (a: number, b: number) =>
    pen.part(pen.box(a - 0.05, b - 0.05, 0, a + 0.05, b + 0.05, 0.82), () => {
      pen.block(a - 0.055, b - 0.055, 0, a + 0.055, b + 0.055, 0.74, WOOD);
      const top: V3 = [a, b, 0.84];
      pen.face(
        [[a - 0.055, b - 0.055, 0.74], [a + 0.055, b - 0.055, 0.74], top],
        [0, -1, 0.5],
        WOOD
      );
      pen.face(
        [[a + 0.055, b - 0.055, 0.74], [a + 0.055, b + 0.055, 0.74], top],
        [1, 0, 0.5],
        WOOD
      );
      pen.face(
        [[a + 0.055, b + 0.055, 0.74], [a - 0.055, b + 0.055, 0.74], top],
        [0, 1, 0.5],
        WOOD
      );
      pen.face(
        [[a - 0.055, b + 0.055, 0.74], [a - 0.055, b - 0.055, 0.74], top],
        [-1, 0, 0.5],
        WOOD
      );
    });
  post(0, 0);
  const straight = reach.length === 2 && (joins === 5 || joins === 10);
  if (reach.length === 1 || straight)
    for (const side of reach)
      if (reach.length === 1) {
        const [, d] = [0, way(side)];
        post(d[0] * 0.44, d[1] * 0.44);
      }
  for (const side of reach) {
    const [da, db] = way(side);
    for (const z of [0.26, 0.55]) {
      const t = 0.028;
      const h = 0.055;
      const a0 = da === 0 ? -t : Math.min(da * 0.05, da * 0.5);
      const a1 = da === 0 ? t : Math.max(da * 0.05, da * 0.5);
      const b0 = db === 0 ? -t : Math.min(db * 0.05, db * 0.5);
      const b1 = db === 0 ? t : Math.max(db * 0.05, db * 0.5);
      pen.solid(a0, b0, z - h, a1, b1, z + h, '#b8834f');
    }
  }
}
function way(side: Side): readonly [number, number] {
  return { south: [0, -1], north: [0, 1], east: [1, 0], west: [-1, 0] }[side] as [number, number];
}

function trunk(pen: PropPen, tall: number, r: number, colour: string, lean = 0): void {
  const { ctx, s } = pen;
  if (pen.look === 'top') {
    pen.disc(0, 0, 0, r, colour);
    return;
  }
  const foot = pen.p(0, 0, 0);
  const top = pen.p(0, 0, tall);
  const x = top.x + lean * s;
  const g = ctx.createLinearGradient(foot.x - r * s, 0, foot.x + r * s, 0);
  g.addColorStop(0, tone(colour, 1));
  g.addColorStop(0.3, tone(colour, 1.18));
  g.addColorStop(1, tone(colour, 0.55));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(foot.x - r * 1.75 * s, foot.y + r * 0.35 * s);
  ctx.quadraticCurveTo(foot.x - r * 0.95 * s, foot.y - r * 0.6 * s, x - r * 0.62 * s, top.y);
  ctx.lineTo(x + r * 0.62 * s, top.y);
  ctx.quadraticCurveTo(
    foot.x + r * 0.95 * s,
    foot.y - r * 0.6 * s,
    foot.x + r * 1.75 * s,
    foot.y + r * 0.35 * s
  );
  ctx.quadraticCurveTo(
    foot.x + r * 0.8 * s,
    foot.y + r * 0.35 * s,
    foot.x + r * 0.35 * s,
    foot.y + r * 0.95 * s
  );
  ctx.quadraticCurveTo(
    foot.x - r * 0.1 * s,
    foot.y + r * 0.3 * s,
    foot.x - r * 0.7 * s,
    foot.y + r * 0.85 * s
  );
  ctx.quadraticCurveTo(
    foot.x - r * 0.8 * s,
    foot.y + r * 0.35 * s,
    foot.x - r * 1.75 * s,
    foot.y + r * 0.35 * s
  );
  ctx.fill();
  ctx.strokeStyle = clear(tone(colour, 0.45), 0.6);
  ctx.lineWidth = s * 0.014;
  for (const k of [-0.35, 0.05, 0.42]) {
    ctx.beginPath();
    ctx.moveTo(foot.x + k * r * 1.3 * s, foot.y);
    ctx.quadraticCurveTo(foot.x + k * r * s, (foot.y + top.y) / 2, x + k * r * 0.7 * s, top.y);
    ctx.stroke();
  }
}

function blades(
  pen: PropPen,
  count: number,
  tall: number,
  colours: readonly string[],
  heads?: (x: number, y: number, i: number) => void
) {
  const { ctx, s } = pen;
  const next = pen.random(3);
  const spots = Array.from({ length: count }, () => {
    const a = (next() - 0.5) * 0.86;
    const b = (next() - 0.5) * 0.86;
    return { at: pen.p(a, b, 0), k: next(), lean: next() - 0.5, h: tall * (0.6 + next() * 0.6) };
  }).sort((p, q) => p.at.y - q.at.y);
  spots.forEach(({ at, k, lean, h }, i) => {
    const up = pen.look === 'top' ? 0.35 : RISE_K;
    const x = at.x + lean * 0.32 * h * s;
    const y = at.y - h * up * s;
    ctx.fillStyle = mix(colours[0], colours[1], k);
    ctx.strokeStyle = clear(tone(colours[0], 0.5), 0.5);
    ctx.lineWidth = s * 0.007;
    ctx.beginPath();
    ctx.moveTo(at.x - 0.026 * s, at.y);
    ctx.quadraticCurveTo(at.x + lean * 0.05 * s, at.y - h * up * 0.6 * s, x, y);
    ctx.quadraticCurveTo(at.x + lean * 0.12 * s, at.y - h * up * 0.45 * s, at.x + 0.026 * s, at.y);
    ctx.fill();
    ctx.stroke();
    heads?.(x, y, i);
  });
}
const RISE_K = 0.8;

const TAU = Math.PI * 2;

/** A soft round glow about a flame at a height, `r` squares wide. */
function glowAt(pen: PropPen, z: number, r: number, x = 0, y = 0): void {
  const { ctx, s } = pen;
  const mid = pen.p(x, y, z);
  const g = ctx.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, s * r);
  g.addColorStop(0, 'rgba(255, 210, 120, 0.6)');
  g.addColorStop(0.4, 'rgba(255, 186, 90, 0.2)');
  g.addColorStop(1, 'rgba(255, 170, 80, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(mid.x, mid.y, s * r, 0, TAU);
  ctx.fill();
}

/** One tongue of a small flame, its foot at a height. */
function flameAt(
  pen: PropPen,
  z: number,
  lean: number,
  wide: number,
  tall: number,
  colour: string,
  x = 0,
  y = 0
): void {
  const { ctx, s } = pen;
  const foot = pen.p(x, y, z);
  const up = tall * (pen.look === 'top' ? 0.4 : 1) * s;
  const w = wide * s;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(foot.x + lean * s, foot.y - up);
  ctx.bezierCurveTo(
    foot.x + w * 0.4,
    foot.y - up * 0.62,
    foot.x + w * 1.1,
    foot.y - up * 0.4,
    foot.x + w * 0.7,
    foot.y
  );
  ctx.quadraticCurveTo(foot.x, foot.y + w * 0.4, foot.x - w * 0.7, foot.y);
  ctx.bezierCurveTo(
    foot.x - w * 1.1,
    foot.y - up * 0.36,
    foot.x - w * 0.2,
    foot.y - up * 0.55,
    foot.x + lean * s,
    foot.y - up
  );
  ctx.fill();
}

export const PROP_ART: Record<PropKindId, PropArt> = {
  oak: {
    tall: 3.5,
    over: 0.75,
    colour: '#6d9a45',
    shadow: { round: 0.85, tall: 0.9 },
    draw(pen, colour) {
      const next = pen.random(1);
      pen.part(pen.box(-0.2, -0.2, 0, 0.2, 0.2, 1.3), () => {
        trunk(pen, 1.45, 0.17, '#8a623f');
        if (pen.look === 'iso') {
          pen.bar([0, 0, 1], [0.42, -0.1, 1.62], 0.1, '#8a623f');
          pen.bar([0, 0, 0.95], [-0.38, 0.12, 1.5], 0.09, '#8a623f');
        }
      });
      const balls: [number, number, number, number][] = [[0, 0, 2.62, 0.62]];
      for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * TAU + next() * 0.5;
        balls.push([
          Math.cos(angle) * 0.62,
          Math.sin(angle) * 0.62,
          1.92 + next() * 0.42,
          0.42 + next() * 0.13,
        ]);
      }
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * TAU + next();
        balls.push([
          Math.cos(angle) * 0.36,
          Math.sin(angle) * 0.36,
          2.62 + next() * 0.32,
          0.4 + next() * 0.1,
        ]);
      }
      pen.part(pen.box(-1, -1, 1.3, 1, 1, 3.4), () => pen.leaves(balls, colour, 1));
    },
  },
  birch: {
    tall: 3.7,
    over: 0.5,
    colour: '#a4b84e',
    shadow: { round: 0.6, tall: 0.9 },
    draw(pen, colour) {
      const next = pen.random(2);
      const lean = (next() - 0.5) * 0.16;
      pen.part(pen.box(-0.1, -0.1, 0, 0.1, 0.1, 1.6), () => {
        trunk(pen, 2.5, 0.095, '#e8e4da', lean);
        const { ctx, s } = pen;
        if (pen.look === 'top') return;
        ctx.strokeStyle = clear('#4b4450', 0.75);
        ctx.lineCap = 'round';
        for (let i = 0; i < 9; i++) {
          const z = 0.15 + i * 0.17;
          const at = pen.p(0, 0, z);
          const x = at.x + (lean * s * z) / 2.5 + (next() - 0.5) * 0.09 * s;
          ctx.lineWidth = s * (0.014 + next() * 0.014);
          ctx.beginPath();
          ctx.moveTo(x - 0.025 * s, at.y);
          ctx.lineTo(x + 0.03 * s, at.y + 0.008 * s);
          ctx.stroke();
        }
      });
      const balls: [number, number, number, number][] = [];
      for (let i = 0; i < 12; i++) {
        const z = 1.55 + (i / 11) * 1.65;
        const wide = 0.46 * Math.sin(((i + 1.6) / 13.2) * Math.PI);
        const angle = i * 2.4 + next();
        balls.push([Math.cos(angle) * wide, Math.sin(angle) * wide, z, 0.25 + next() * 0.09]);
      }
      pen.part(pen.box(-0.7, -0.7, 1.6, 0.7, 0.7, 3.5), () => pen.leaves(balls, colour, 2));
    },
  },
  pine: {
    tall: 3.9,
    over: 0.45,
    colour: '#3f7d5a',
    shadow: { round: 0.72, tall: 0.95 },
    draw(pen, colour) {
      pen.part(pen.box(-0.14, -0.14, 0, 0.14, 0.14, 0.6), () => trunk(pen, 0.8, 0.12, '#7a5338'));
      pen.part(pen.box(-0.8, -0.8, 0.6, 0.8, 0.8, 3.8), () => {
        const { ctx, s } = pen;
        const next = pen.random(4);
        const tiers = 5;
        for (let i = 0; i < tiers; i++) {
          const k = i / (tiers - 1);
          const wide = (0.8 - k * 0.52) * s;
          const at = pen.p(0, 0, 0.45 + i * 0.56);
          const peak = pen.p(0, 0, 0.45 + i * 0.56 + 1.12 - k * 0.12);
          if (pen.look === 'top') {
            const points = 13;
            ctx.fillStyle = tone(colour, 0.66 + k * 0.42);
            ctx.beginPath();
            for (let j = 0; j <= points * 2; j++) {
              const angle = (j / (points * 2)) * TAU + i * 0.5;
              const r = wide * (j % 2 ? 0.76 : 1);
              ctx.lineTo(at.x + Math.cos(angle) * r, at.y + Math.sin(angle) * r);
            }
            ctx.fill();
            ctx.strokeStyle = tone(colour, 0.5);
            ctx.lineWidth = s * 0.014;
            ctx.stroke();
            continue;
          }
          const skirt = (dx: number, scale: number) => {
            const points = 7;
            ctx.beginPath();
            ctx.moveTo(peak.x + dx, peak.y);
            ctx.quadraticCurveTo(
              at.x + wide * 0.34 * scale + dx,
              (at.y + peak.y) / 2,
              at.x + wide * scale + dx,
              at.y
            );
            for (let j = points; j > 0; j--) {
              const x1 = at.x + (((j - 1) / points) * 2 - 1) * wide * scale + dx;
              const mid = at.x + (((j - 0.5) / points) * 2 - 1) * wide * scale + dx;
              const sag = Math.cos((((j - 0.5) / points) * 2 - 1) * 1.45) * wide * 0.42;
              const up = Math.cos((((j - 1) / points) * 2 - 1) * 1.45) * wide * 0.24;
              ctx.quadraticCurveTo(mid + wide * 0.05, at.y + sag + wide * 0.17, x1, at.y + up);
            }
            ctx.quadraticCurveTo(
              at.x - wide * 0.34 * scale + dx,
              (at.y + peak.y) / 2,
              peak.x + dx,
              peak.y
            );
          };
          const g = ctx.createLinearGradient(at.x - wide, 0, at.x + wide, 0);
          const lift = 0.94 + k * 0.16;
          g.addColorStop(0, tone(colour, lift * 1.04));
          g.addColorStop(0.35, tone(colour, lift * 1.2));
          g.addColorStop(0.7, tone(colour, lift * 0.82));
          g.addColorStop(1, tone(colour, lift * 0.56));
          skirt(0, 1);
          ctx.fillStyle = g;
          ctx.fill();
          ctx.strokeStyle = clear(tone(colour, 0.36), 0.75);
          ctx.lineWidth = s * 0.016;
          ctx.stroke();
          ctx.save();
          ctx.clip();
          // The tier above shades this one; needles catch the light on the left.
          if (i < tiers - 1) {
            const shade = ctx.createLinearGradient(0, peak.y, 0, at.y);
            shade.addColorStop(0.25, clear(tone(colour, 0.3), 0.6));
            shade.addColorStop(0.75, clear(tone(colour, 0.3), 0));
            ctx.fillStyle = shade;
            ctx.fillRect(at.x - wide, peak.y, wide * 2, at.y - peak.y + wide);
          }
          ctx.lineCap = 'round';
          for (let j = 0; j < 16; j++) {
            const t = next() * 2 - 1;
            const x = at.x + t * wide * 0.85;
            const y = at.y + Math.cos(t * 1.4) * wide * 0.3 - next() * wide * 0.3;
            ctx.strokeStyle = clear(t < 0.1 ? tone(colour, 1.5) : tone(colour, 0.4), 0.5);
            ctx.lineWidth = s * 0.017;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + t * 0.05 * s, y - 0.085 * s);
            ctx.stroke();
          }
          ctx.restore();
        }
      });
    },
  },
  deadTree: {
    tall: 3,
    over: 0.5,
    shadow: { round: 0.42, tall: 0.8 },
    draw(pen) {
      const next = pen.random(5);
      const bark = '#8c7a6c';
      pen.part(pen.box(-0.7, -0.7, 0, 0.7, 0.7, 3), () => {
        const grow = (
          from: V3,
          angle: number,
          lift: number,
          length: number,
          thick: number,
          left: number
        ) => {
          const to: V3 = [
            from[0] + Math.cos(angle) * length * (1 - lift),
            from[1] + Math.sin(angle) * length * (1 - lift),
            from[2] + length * lift,
          ];
          if (left > 0) {
            const forks = left > 1 ? 3 : 2;
            for (let i = 0; i < forks; i++)
              grow(
                to,
                angle + (i / forks) * TAU + next(),
                0.5 + next() * 0.3,
                length * (0.55 + next() * 0.2),
                thick * 0.55,
                left - 1
              );
          }
          pen.bar(from, to, thick, bark);
        };
        for (let i = 0; i < 4; i++)
          grow([0, 0, 1.15 + i * 0.12], (i / 4) * TAU + next(), 0.58, 0.72, 0.115, 2);
        trunk(pen, 1.6, 0.16, bark);
      });
    },
  },
  bush: {
    tall: 0.9,
    over: 0.15,
    colour: '#6f9c4b',
    shadow: { round: 0.46, tall: 0.2 },
    draw(pen, colour) {
      const next = pen.random(6);
      const balls: [number, number, number, number][] = [[0, 0, 0.42, 0.3]];
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * TAU + next() * 0.5;
        balls.push([
          Math.cos(angle) * 0.27,
          Math.sin(angle) * 0.27,
          0.2 + next() * 0.08,
          0.2 + next() * 0.06,
        ]);
      }
      pen.part(pen.box(-0.4, -0.4, 0, 0.4, 0.4, 0.8), () => {
        pen.leaves(balls, colour, 3);
        const { ctx, s } = pen;
        for (let i = 0; i < 8; i++) {
          const angle = next() * TAU;
          const at = pen.p(Math.cos(angle) * 0.34, Math.sin(angle) * 0.34, 0.28 + next() * 0.3);
          ctx.fillStyle = '#c8433f';
          ctx.beginPath();
          ctx.arc(at.x, at.y, s * 0.027, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 240, 220, 0.8)';
          ctx.beginPath();
          ctx.arc(at.x - s * 0.008, at.y - s * 0.009, s * 0.009, 0, TAU);
          ctx.fill();
        }
      });
    },
  },
  rocks: {
    tall: 0.8,
    over: 0.05,
    colour: '#a3a4a8',
    shadow: { round: 0.44, tall: 0.18 },
    draw(pen, colour) {
      pen.rockPart(-0.08, 0.06, [0.33, 0.3, 0.58], colour, 11, '#7f9a52');
      pen.rockPart(0.27, -0.18, [0.17, 0.18, 0.27], tone(colour, 0.95), 12);
      pen.rockPart(-0.27, -0.3, [0.13, 0.12, 0.17], tone(colour, 1.05), 13);
    },
  },
  boulder: {
    tall: 1.6,
    over: 0.05,
    colour: '#9d9ea6',
    shadow: { round: 0.95, tall: 0.4 },
    draw(pen, colour) {
      pen.rockPart(-0.05, 0.08, [0.8, 0.72, 1.3], colour, 21, '#7f9a52');
      pen.rockPart(0.62, -0.55, [0.27, 0.25, 0.4], tone(colour, 1.03), 22);
      pen.rockPart(-0.68, -0.58, [0.2, 0.22, 0.26], tone(colour, 0.95), 23);
    },
  },
  stump: {
    tall: 0.5,
    shadow: { round: 0.32, tall: 0.12 },
    draw(pen) {
      pen.part(pen.box(-0.3, -0.3, 0, 0.3, 0.3, 0.4), () => {
        for (let i = 0; i < 5; i++) {
          const angle = (i / 5) * TAU + 0.4;
          pen.bar(
            [Math.cos(angle) * 0.16, Math.sin(angle) * 0.16, 0.1],
            [Math.cos(angle) * 0.36, Math.sin(angle) * 0.36, 0],
            0.09,
            '#83603f'
          );
        }
        pen.drum(0, 0, 0, 0.38, 0.27, 0.23, '#8f6844');
        pen.disc(0, 0, 0.38, 0.2, '#dcb781');
        const { ctx, s } = pen;
        const at = pen.p(0, 0, 0.38);
        ctx.strokeStyle = clear('#8f6238', 0.6);
        ctx.lineWidth = s * 0.012;
        for (const r of [0.05, 0.1, 0.15]) {
          const { rx, ry } = pen.ring(r);
          ctx.beginPath();
          ctx.ellipse(at.x - s * 0.012, at.y, rx, ry, 0, 0, TAU);
          ctx.stroke();
        }
      });
    },
  },
  log: {
    tall: 0.6,
    shadow: { box: [-0.85, -0.22, 0.85, 0.22], tall: 0.14 },
    draw(pen) {
      const bark = '#8d6646';
      pen.part(pen.box(-0.85, -0.2, 0, 0.85, 0.2, 0.42), () => {
        pen.bar([0.1, 0.05, 0.3], [0.25, 0.22, 0.6], 0.09, bark);
        pen.bar([-0.8, 0, 0.21], [0.8, 0, 0.21], 0.4, bark);
        const { ctx, s } = pen;
        const next = pen.random(8);
        ctx.lineCap = 'round';
        for (let i = 0; i < 16; i++) {
          const a = -0.7 + next() * 1.3;
          const z = 0.1 + next() * 0.26;
          const from = pen.p(a, -0.02, z);
          const to = pen.p(a + 0.12 + next() * 0.14, -0.02, z);
          ctx.strokeStyle = clear(i % 3 ? '#4f3527' : '#c39a6c', 0.5);
          ctx.lineWidth = s * 0.015;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
        }
        const moss = pen.p(-0.3, 0, 0.36);
        const along = pen.p(1, 0, 0);
        ctx.fillStyle = clear('#86a552', 0.85);
        ctx.beginPath();
        ctx.ellipse(
          moss.x,
          moss.y,
          s * 0.2,
          s * 0.05,
          Math.atan(along.y / (along.x || 0.001)),
          0,
          TAU
        );
        ctx.fill();
        for (const side of [1, -1]) {
          pen.on([side * 0.87, -side * 0.2, 0.01], [0, side, 0], UP, (c, lit) => {
            c.fillStyle = lit('#7c5638');
            c.beginPath();
            c.arc(0.2, 0.2, 0.2, 0, TAU);
            c.fill();
            c.fillStyle = lit('#e0bd88');
            c.beginPath();
            c.arc(0.2, 0.2, 0.165, 0, TAU);
            c.fill();
            c.strokeStyle = lit('#a67c4e');
            c.lineWidth = 0.013;
            for (const r of [0.05, 0.09, 0.13]) {
              c.beginPath();
              c.arc(0.2, 0.2, r, 0, TAU);
              c.stroke();
            }
          });
        }
      });
    },
  },
  flowers: {
    tall: 0.6,
    over: 0.05,
    colour: '#e2607a',
    shadow: { round: 0, tall: 0 },
    draw(pen, colour) {
      const { ctx, s } = pen;
      pen.part(pen.box(-0.5, -0.5, 0, 0.5, 0.5, 0.5), () => {
        blades(pen, 34, 0.24, ['#4f8a48', '#92bd58']);
        const next = pen.random(9);
        const shades = [colour, mix(colour, '#ffd86b', 0.6), mix(colour, '#ffffff', 0.55)];
        blades(pen, 15, 0.42, ['#4f8a48', '#6fa450'], (x, y, i) => {
          const petal = shades[i % 3];
          const r = s * (0.042 + next() * 0.018);
          ctx.fillStyle = petal;
          ctx.strokeStyle = tone(petal, 0.6);
          ctx.lineWidth = s * 0.008;
          for (let k = 0; k < 5; k++) {
            const angle = (k / 5) * TAU + i;
            ctx.beginPath();
            ctx.ellipse(
              x + Math.cos(angle) * r * 0.75,
              y + Math.sin(angle) * r * 0.55,
              r * 0.6,
              r * 0.48,
              angle,
              0,
              TAU
            );
            ctx.fill();
            ctx.stroke();
          }
          ctx.fillStyle = '#ffdc62';
          ctx.beginPath();
          ctx.arc(x, y, r * 0.42, 0, TAU);
          ctx.fill();
        });
      });
    },
  },
  tallGrass: {
    tall: 1.1,
    over: 0.12,
    colour: '#8bb04f',
    shadow: { round: 0.36, tall: 0.05 },
    draw(pen, colour) {
      const { ctx, s } = pen;
      pen.part(pen.box(-0.5, -0.5, 0, 0.5, 0.5, 0.9), () => {
        blades(pen, 46, 0.78, [tone(colour, 0.68), tone(colour, 1.22)]);
        blades(pen, 9, 0.95, [tone(colour, 0.8), colour], (x, y) => {
          ctx.fillStyle = '#d9b867';
          ctx.beginPath();
          ctx.ellipse(x, y, s * 0.022, s * 0.062, 0.2, 0, TAU);
          ctx.fill();
        });
      });
    },
  },
  houseSmall: {
    tall: 3.4,
    over: 0.15,
    colour: '#c1603f',
    shadow: { box: [-1.26, -1.24, 1.26, 1.24], tall: 0.75 },
    draw: (pen, colour) => house(pen, colour, 3, 3, -0.5),
  },
  houseLarge: {
    tall: 3.4,
    over: 0.15,
    colour: '#5f7f9c',
    shadow: { box: [-2.26, -1.24, 2.26, 1.24], tall: 0.75 },
    draw: (pen, colour) => house(pen, colour, 5, 3, 0.55),
  },
  tower: {
    tall: 5.4,
    over: 0.2,
    colour: '#7d5a8c',
    shadow: { round: 0.95, tall: 1.2 },
    draw(pen, colour) {
      const { ctx, s } = pen;
      const r = 0.82;
      const tall = 3.05;
      const ringWall = (z0: number, z1: number, r0: number, r1: number, seed: number) =>
        pen.part(pen.box(-r0 * 0.75, -r0 * 0.75, z0, r0 * 0.75, r0 * 0.75, z1), () => {
          pen.drum(0, 0, z0, z1, r0, r1, STONE);
          if (pen.look === 'top') return;
          const rows = Math.round((z1 - z0) / 0.24);
          for (let row = 0; row < rows; row++) {
            const k = row / rows;
            const rr = (r0 + (r1 - r0) * k) * s;
            const at = pen.p(0, 0, z0 + (z1 - z0) * k);
            const next = pen.p(0, 0, z0 + ((z1 - z0) * (row + 1)) / rows);
            for (let i = 0; i < 8; i++) {
              const from = ((i + (row % 2) * 0.5) / 8) * Math.PI;
              const to = Math.min(Math.PI, from + Math.PI / 8);
              const pick = hash(seed, row, i);
              if (pick > 0.35) {
                ctx.fillStyle = clear(pick > 0.7 ? '#c7b491' : '#6f7890', 0.3);
                ctx.beginPath();
                ctx.ellipse(at.x, at.y, rr, rr / 2, 0, from, to);
                ctx.ellipse(next.x, next.y, rr, rr / 2, 0, to, from, true);
                ctx.fill();
              }
              ctx.strokeStyle = clear('#4a4458', 0.42);
              ctx.lineWidth = s * 0.014;
              ctx.beginPath();
              ctx.moveTo(at.x + Math.cos(from) * rr, at.y + (Math.sin(from) * rr) / 2);
              ctx.lineTo(next.x + Math.cos(from) * rr, next.y + (Math.sin(from) * rr) / 2);
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.ellipse(at.x, at.y, rr, rr / 2, 0, 0, Math.PI);
            ctx.stroke();
          }
        });
      ringWall(0, 0.35, r + 0.1, r + 0.05, 1);
      ringWall(0.35, tall, r, r - 0.06, 2);
      ringWall(tall, tall + 0.4, r + 0.12, r + 0.12, 3);
      pen.part(pen.box(-0.7, -0.7, 0.36, 0.7, 0.7, 0.37 + tall), () => {
        const [o, ex] = sideOf('south', 0, r * 0.99, 0.02);
        pen.on([o[0] - 0.24, o[1], o[2]], ex, UP, (c, lit) => doorLeaf(c, lit, 0, 0.48, 1.02));
        for (const side of SIDES) {
          const [at, along] = sideOf(side, r * 0.96, r * 0.96, 1.95);
          const mid: V3 = [
            along[0] === 0 ? at[0] : -along[0] * 0.1,
            along[1] === 0 ? at[1] : -along[1] * 0.1,
            1.95,
          ];
          pen.on(mid, along, UP, (c, lit) => {
            c.fillStyle = lit('#6a6470');
            c.beginPath();
            c.roundRect(-0.05, -0.05, 0.3, 0.56, 0.12);
            c.fill();
            c.fillStyle = '#ffcf76';
            c.beginPath();
            c.roundRect(0.02, 0.02, 0.16, 0.42, 0.08);
            c.fill();
          });
        }
      });
      pen.part(pen.box(-0.9, -0.9, tall + 0.4, 0.9, 0.9, 5.3), () => {
        const z0 = tall + 0.36;
        const z1 = 5.2;
        const wide = 1.08;
        const at = pen.p(0, 0, z0);
        const top = pen.p(0, 0, z1);
        const { rx, ry } = pen.ring(wide);
        const g = ctx.createLinearGradient(at.x - rx, 0, at.x + rx, 0);
        g.addColorStop(0, tone(colour, 0.98));
        g.addColorStop(0.32, tone(colour, 1.28));
        g.addColorStop(0.65, tone(colour, 0.86));
        g.addColorStop(1, tone(colour, 0.52));
        ctx.fillStyle = g;
        ctx.strokeStyle = tone(colour, 0.42);
        ctx.lineWidth = s * 0.02;
        ctx.beginPath();
        ctx.ellipse(at.x, at.y, rx, ry, 0, 0, pen.look === 'top' ? TAU : Math.PI);
        if (pen.look === 'iso') ctx.lineTo(top.x, top.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.save();
        ctx.clip();
        const rows = 9;
        for (let i = 1; i < rows; i++) {
          const k = i / rows;
          const y = at.y + (top.y - at.y) * k;
          ctx.strokeStyle = clear(tone(colour, 0.4), 0.55);
          ctx.lineWidth = s * 0.016;
          const bits = 14;
          for (let j = 0; j < bits; j++) {
            const from = (j + (i % 2) * 0.5) / bits;
            const span = pen.look === 'top' ? TAU : Math.PI;
            const a0 = from * span;
            const a1 = a0 + span / bits;
            const x0 = at.x + Math.cos(a0) * rx * (1 - k);
            const y0 = y + Math.sin(a0) * ry * (1 - k);
            const x1 = at.x + Math.cos(a1) * rx * (1 - k);
            const y1 = y + Math.sin(a1) * ry * (1 - k);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + s * 0.06, x1, y1);
            ctx.stroke();
          }
        }
        ctx.restore();
        pen.bar([0, 0, z1 - 0.05], [0, 0, z1 + 0.14], 0.05, '#e0b04a');
      });
    },
  },
  ruin: {
    tall: 1.6,
    shadow: { box: [-0.98, -0.25, 0.98, 0.25], tall: 0.3 },
    draw(pen) {
      const next = pen.random(10);
      const half = 0.19;
      const heights = [1.3, 1.05, 0.72, 0.8, 0.42, 0.24].map((h) => h + next() * 0.16);
      heights.forEach((h, i) => {
        const a0 = -0.98 + i * 0.327;
        const a1 = a0 + 0.327;
        pen.part(pen.box(a0, -half, 0, a1, half, h), () => {
          const before = heights[i - 1] ?? 0;
          const after = heights[i + 1] ?? 0;
          pen.on([a0, -half, 0], [1, 0, 0], UP, (c, lit) =>
            stones(c, lit, 0.327, h, i * 7 + 1, 0.19, '#aaa396')
          );
          pen.on([a1, half, 0], [-1, 0, 0], UP, (c, lit) =>
            stones(c, lit, 0.327, h, i * 7 + 2, 0.19, '#aaa396')
          );
          if (h > after)
            pen.on([a1, -half, after], [0, 1, 0], UP, (c, lit) =>
              stones(c, lit, half * 2, h - after, i + 3, 0.19, '#aaa396')
            );
          if (h > before)
            pen.on([a0, half, before], [0, -1, 0], UP, (c, lit) =>
              stones(c, lit, half * 2, h - before, i + 4, 0.19, '#aaa396')
            );
          pen.face(
            [
              [a0, -half, h],
              [a1, -half, h],
              [a1, half, h],
              [a0, half, h],
            ],
            UP,
            i % 2 ? '#b3ad9e' : '#93a066'
          );
        });
      });
      pen.rockPart(0.55, -0.36, [0.13, 0.11, 0.15], '#aaa396', 31);
      pen.rockPart(0.16, -0.34, [0.09, 0.1, 0.1], '#b8b0a0', 32);
      pen.rockPart(0.7, 0.36, [0.12, 0.11, 0.14], '#a19b90', 33);
    },
  },
  wall: {
    tall: 1.3,
    shadow: { box: [-0.5, -0.2, 0.5, 0.2], tall: 0.3 },
    draw: (pen, _colour, joins) => wallRun(pen, joins),
  },
  fence: {
    tall: 1,
    shadow: { box: [-0.5, -0.05, 0.5, 0.05], tall: 0.2 },
    draw: (pen, _colour, joins) => fenceRun(pen, joins),
  },
  gate: {
    tall: 2.4,
    colour: '#8a5a38',
    shadow: { box: [-0.5, -0.2, 0.5, 0.2], tall: 0.55 },
    draw(pen, colour) {
      const deep = 0.22;
      const tall = 1.72;
      for (const s of [-1, 1]) {
        const a0 = s < 0 ? -0.5 : 0.35;
        const a1 = a0 + 0.15;
        pen.part(pen.box(a0, -deep, 0, a1, deep, tall), () => {
          for (const side of SIDES) {
            const [o, ex] = sideOf(side, 0.075, deep, 0);
            const along = side === 'south' || side === 'north' ? 0.15 : deep * 2;
            pen.on([o[0] + a0 + 0.075, o[1], 0], ex, UP, (c, lit) =>
              stones(c, lit, along, tall, 3, 0.19)
            );
          }
          pen.face(
            [
              [a0, -deep, tall],
              [a1, -deep, tall],
              [a1, deep, tall],
              [a0, deep, tall],
            ],
            UP,
            STONE
          );
        });
      }
      pen.part(pen.box(-0.35, -0.05, 0, 0.35, 0.05, tall), () => {
        for (const [o, ex] of [
          [
            [-0.35, -0.05, 0],
            [1, 0, 0],
          ],
          [
            [0.35, 0.05, 0],
            [-1, 0, 0],
          ],
        ] as [V3, V3][]) {
          pen.on(o, ex, UP, (c, lit) => {
            boards(c, lit, 0, 0, 0.7, tall, colour, 6, 9);
            c.fillStyle = lit(IRON);
            for (const y of [0.25, 0.85, 1.4]) c.fillRect(0, y, 0.7, 0.07);
            c.fillStyle = lit('#2c2333');
            c.fillRect(0.343, 0, 0.014, tall);
            c.strokeStyle = lit('#d9b257');
            c.lineWidth = 0.022;
            for (const x of [0.27, 0.43]) {
              c.beginPath();
              c.arc(x, 0.74, 0.045, 0, TAU);
              c.stroke();
            }
            const g = c.createLinearGradient(0, tall, 0, tall - 0.6);
            g.addColorStop(0, 'rgba(36, 24, 60, 0.5)');
            g.addColorStop(1, 'rgba(36, 24, 60, 0)');
            c.fillStyle = g;
            c.fillRect(0, tall - 0.6, 0.7, 0.6);
          });
        }
      });
      pen.part(pen.box(-0.5, -deep, tall, 0.5, deep, tall + 0.34), () => {
        for (const side of SIDES) {
          const [o, ex] = sideOf(side, 0.5, deep + 0.03, tall);
          const along = side === 'south' || side === 'north' ? 1 : deep * 2 + 0.06;
          pen.on(o, ex, UP, (c, lit) => stones(c, lit, along, 0.3, 5, 0.3, '#b3aea6'));
        }
        pen.block(-0.5, -deep - 0.07, tall + 0.3, 0.5, deep + 0.07, tall + 0.4, '#c2bdb4');
      });
    },
  },
  stairs: {
    tall: 0.8,
    shadow: { box: [-0.42, -0.45, 0.42, 0.5], tall: 0.12 },
    draw(pen) {
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        const b0 = -0.48 + (i * 0.98) / steps;
        const b1 = -0.48 + ((i + 1) * 0.98) / steps;
        const z = ((i + 1) / steps) * 0.625;
        pen.solid(-0.4, b0, 0, 0.4, b1, z, i % 2 ? '#aba7a2' : '#b5b0a8', () => {
          pen.on([-0.4, b0, z - 0.156], [1, 0, 0], UP, (c, lit) => {
            c.fillStyle = lit('#d5d0c6');
            c.fillRect(0, 0.125, 0.8, 0.03);
            c.fillStyle = lit('#7c7884');
            c.fillRect(0, 0, 0.8, 0.02);
          });
        });
      }
    },
  },
  bridge: {
    tall: 1.1,
    over: 0.1,
    shadow: { box: [-1.5, -0.42, 1.5, 0.42], tall: 0.12 },
    draw(pen) {
      const rise = (a: number) => 0.1 + 0.2 * Math.cos((a / 3) * Math.PI);
      const boardsCount = 14;
      for (const b of [-0.44, 0.44]) {
        pen.part(pen.box(-1.5, b - 0.04, -0.1, 1.5, b + 0.04, 0.05), () => {
          for (let i = 0; i < 6; i++) {
            const a0 = -1.5 + i * 0.5;
            pen.bar([a0, b, rise(a0) - 0.1], [a0 + 0.5, b, rise(a0 + 0.5) - 0.1], 0.11, DARK_WOOD);
          }
        });
      }
      for (let i = 0; i < boardsCount; i++) {
        const a0 = -1.5 + (i / boardsCount) * 3;
        const a1 = a0 + 3 / boardsCount - 0.015;
        const z = rise((a0 + a1) / 2);
        pen.part(pen.box(a0, -0.46, 0.05, a1, 0.46, 0.35), () =>
          pen.block(
            a0,
            -0.46,
            z - 0.05,
            a1,
            0.46,
            z,
            tone('#b98654', 0.9 + hash(pen.seed, i) * 0.2)
          )
        );
      }
      for (const b of [-0.44, 0.44]) {
        for (const a of [-1.4, -0.47, 0.47, 1.4])
          pen.barPart([a, b, rise(a)], [a, b, rise(a) + 0.55], 0.085, WOOD);
        pen.part(pen.box(-1.4, b - 0.03, 0.36, 1.4, b + 0.03, 0.9), () => {
          for (const [a0, a1] of [
            [-1.4, -0.47],
            [-0.47, 0.47],
            [0.47, 1.4],
          ])
            pen.bar([a0, b, rise(a0) + 0.5], [a1, b, rise(a1) + 0.5], 0.065, '#b8834f');
        });
      }
    },
  },
  well: {
    tall: 2,
    over: 0.1,
    colour: '#a8573c',
    shadow: { round: 0.46, tall: 0.35 },
    draw(pen, colour) {
      const { ctx, s } = pen;
      pen.part(pen.box(-0.3, -0.3, 0, 0.3, 0.3, 0.55), () => {
        pen.drum(0, 0, 0, 0.5, 0.42, 0.42, STONE);
        if (pen.look === 'iso') {
          for (let row = 0; row < 3; row++) {
            const at = pen.p(0, 0, row * 0.17);
            const up = pen.p(0, 0, (row + 1) * 0.17);
            ctx.strokeStyle = clear('#4a4458', 0.5);
            ctx.lineWidth = s * 0.016;
            ctx.beginPath();
            ctx.ellipse(up.x, up.y, 0.42 * s, 0.21 * s, 0, 0, Math.PI);
            ctx.stroke();
            for (let i = 0; i < 6; i++) {
              const angle = ((i + (row % 2) * 0.5 + 0.2) / 6) * Math.PI;
              ctx.beginPath();
              ctx.moveTo(at.x + Math.cos(angle) * 0.42 * s, at.y + Math.sin(angle) * 0.21 * s);
              ctx.lineTo(up.x + Math.cos(angle) * 0.42 * s, up.y + Math.sin(angle) * 0.21 * s);
              ctx.stroke();
            }
          }
        }
        pen.disc(0, 0, 0.5, 0.45, '#bab5ad', true);
        pen.disc(0, 0, 0.5, 0.31, '#3a3448');
        const water = pen.p(0, 0, 0.44);
        ctx.fillStyle = '#4c8fb0';
        ctx.beginPath();
        ctx.ellipse(water.x, water.y, 0.27 * s, pen.look === 'top' ? 0.27 * s : 0.1 * s, 0, 0, TAU);
        ctx.fill();
      });
      for (const a of [-0.4, 0.4]) pen.solid(a - 0.045, -0.045, 0.5, a + 0.045, 0.045, 1.38, WOOD);
      pen.barPart([-0.4, 0, 1.12], [0.4, 0, 1.12], 0.08, DARK_WOOD);
      pen.barPart([0.06, 0, 0.8], [0.06, 0, 1.1], 0.022, '#d8c08c');
      pen.drumPart(0.06, 0, 0.62, 0.82, 0.075, 0.095, WOOD);
      const A = 0.55;
      const B = 0.44;
      const low = 1.3;
      const ridge = 1.76;
      const length = Math.hypot(B, ridge - low);
      pen.part(pen.box(-A, -B, 1.39, A, B, ridge), () => {
        for (const k of [1, -1]) {
          pen.face(
            [
              [k * A, -B, low],
              [k * A, 0, ridge],
              [k * A, B, low],
            ],
            [k, 0, 0],
            WOOD
          );
        }
        const slope = (k: number) =>
          pen.on(
            [-k * A, -k * B, low],
            [k, 0, 0],
            [0, (k * B) / length, (ridge - low) / length],
            (c, lit) => {
              roofTiles(c, lit, A * 2, length, colour, 4);
              edgeRect(c, 0, 0, A * 2, length, lit(tone(colour, 0.42)), 0.02);
            }
          );
        slope(-1);
        slope(1);
      });
    },
  },
  cart: {
    tall: 1.2,
    over: 0.1,
    shadow: { box: [-0.75, -0.4, 0.6, 0.4], tall: 0.3 },
    draw(pen) {
      const wheel = (b: number, out: 1 | -1) =>
        pen.part(
          pen.box(-0.4, Math.min(b, b + out * 0.06), 0, 0.3, Math.max(b, b + out * 0.06), 0.68),
          () => {
            const o: V3 = out < 0 ? [-0.39, b + out * 0.06, 0] : [0.29, b + out * 0.06, 0];
            pen.on(o, [out < 0 ? 1 : -1, 0, 0], UP, (c, lit) => {
              c.strokeStyle = lit('#4d3222');
              c.lineWidth = 0.1;
              c.beginPath();
              c.arc(0.34, 0.34, 0.29, 0, TAU);
              c.stroke();
              c.strokeStyle = lit('#a5754a');
              c.lineWidth = 0.062;
              c.stroke();
              c.lineWidth = 0.045;
              for (let i = 0; i < 4; i++) {
                const angle = (i / 4) * Math.PI;
                c.beginPath();
                c.moveTo(0.34 + Math.cos(angle) * 0.27, 0.34 + Math.sin(angle) * 0.27);
                c.lineTo(0.34 - Math.cos(angle) * 0.27, 0.34 - Math.sin(angle) * 0.27);
                c.stroke();
              }
              c.fillStyle = lit('#5b3c28');
              c.beginPath();
              c.arc(0.34, 0.34, 0.08, 0, TAU);
              c.fill();
            });
          }
        );
      wheel(0.32, 1);
      wheel(-0.32, -1);
      for (const b of [-0.2, 0.2]) pen.barPart([0.5, b, 0.42], [0.98, b, 0.28], 0.06, WOOD);
      pen.part(pen.box(-0.72, -0.3, 0.38, 0.5, 0.3, 0.8), () => {
        pen.block(-0.72, -0.3, 0.38, 0.5, 0.3, 0.46, DARK_WOOD);
        // The load, between the boards.
        const { ctx, s } = pen;
        const next = pen.random(12);
        pen.face(
          [
            [-0.72, 0.3, 0.46],
            [0.5, 0.3, 0.46],
            [0.5, 0.3, 0.76],
            [-0.72, 0.3, 0.76],
          ],
          [0, 1, 0],
          WOOD
        );
        pen.face(
          [
            [-0.72, 0.3, 0.46],
            [-0.72, -0.3, 0.46],
            [-0.72, -0.3, 0.76],
            [-0.72, 0.3, 0.76],
          ],
          [-1, 0, 0],
          WOOD
        );
        const sacks = [
          [-0.45, 0.08, 0.72],
          [-0.02, 0.1, 0.7],
          [0.28, 0.02, 0.66],
          [-0.2, -0.12, 0.76],
        ] as const;
        for (const [a, b, z] of sacks) {
          const at = pen.p(a, b, z);
          const g = ctx.createRadialGradient(
            at.x - s * 0.07,
            at.y - s * 0.09,
            0,
            at.x,
            at.y,
            s * 0.25
          );
          g.addColorStop(0, '#f0dcae');
          g.addColorStop(1, '#a98a5a');
          ctx.fillStyle = g;
          ctx.strokeStyle = '#6d5236';
          ctx.lineWidth = s * 0.014;
          ctx.beginPath();
          ctx.ellipse(at.x, at.y, s * 0.21, s * 0.16, next() - 0.5, 0, TAU);
          ctx.fill();
          ctx.stroke();
        }
        const wall = (o: V3, ex: V3, w: number) =>
          pen.on(o, ex, UP, (c, lit) => {
            for (let i = 0; i < 2; i++) {
              c.fillStyle = lit(tone('#b8834f', 1 - i * 0.07));
              c.fillRect(0, i * 0.19 - 0.06, w, 0.18);
              edgeRect(c, 0, i * 0.19 - 0.06, w, 0.18, lit('#5b3b26'), 0.014);
            }
            c.fillStyle = lit(DARK_WOOD);
            for (const x of [0.04, w / 2 - 0.03, w - 0.1]) c.fillRect(x, -0.06, 0.06, 0.38);
          });
        const [so, sx] = sideOf('south', 0.61, 0.3, 0.46);
        wall([so[0] - 0.11, so[1], so[2]], sx, 1.22);
        const [no, nx] = sideOf('north', 0.61, 0.3, 0.46);
        if (pen.faces([0, 1, 0])) wall([no[0] - 0.11, no[1], no[2]], nx, 1.22);
        const [eo, ex] = sideOf('east', 0.5, 0.3, 0.46);
        wall(eo, ex, 0.6);
        const [wo, wx] = sideOf('west', 0.72, 0.3, 0.46);
        if (pen.faces([-1, 0, 0])) wall(wo, wx, 0.6);
      });
    },
  },
  lamp: {
    tall: 2.7,
    shadow: { round: 0.16, tall: 0.5 },
    draw(pen) {
      const { ctx, s } = pen;
      pen.drumPart(0, 0, 0, 0.12, 0.17, 0.15, IRON);
      pen.drumPart(0, 0, 0.12, 0.3, 0.1, 0.06, IRON);
      pen.barPart([0, 0, 0.3], [0, 0, 1.95], 0.075, '#565566');
      pen.part(pen.box(-0.2, -0.2, 1.95, 0.2, 0.2, 2.6), () => {
        const mid = pen.p(0, 0, 2.2);
        const g = ctx.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, s * 0.62);
        g.addColorStop(0, `rgba(255, 224, 130, ${0.6 + 0.1 * Math.sin(pen.beat * TAU)})`);
        g.addColorStop(0.4, 'rgba(255, 200, 100, 0.2)');
        g.addColorStop(1, 'rgba(255, 190, 90, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, s * 0.62, 0, TAU);
        ctx.fill();
        pen.block(-0.13, -0.13, 1.93, 0.13, 0.13, 1.99, IRON);
        for (const side of SIDES) {
          const [o, ex] = sideOf(side, 0.11, 0.11, 1.99);
          pen.on(o, ex, UP, (c) => {
            const glow = c.createLinearGradient(0, 0, 0, 0.36);
            glow.addColorStop(0, '#ffb04a');
            glow.addColorStop(0.5, '#fff1b8');
            glow.addColorStop(1, '#ffcf6a');
            c.fillStyle = glow;
            c.fillRect(0, 0, 0.22, 0.36);
            c.fillStyle = '#3b394a';
            for (const x of [0, 0.196]) c.fillRect(x, 0, 0.024, 0.36);
            c.fillRect(0.1, 0, 0.016, 0.36);
          });
        }
        const top: V3 = [0, 0, 2.58];
        const e = 0.17;
        const z = 2.35;
        const roof: [V3, V3, V3][] = [
          [
            [-e, -e, z],
            [e, -e, z],
            [0, -1, 0.7],
          ],
          [
            [e, -e, z],
            [e, e, z],
            [1, 0, 0.7],
          ],
          [
            [e, e, z],
            [-e, e, z],
            [0, 1, 0.7],
          ],
          [
            [-e, e, z],
            [-e, -e, z],
            [-1, 0, 0.7],
          ],
        ];
        for (const [p, q, n] of roof) pen.face([p, q, top], n, '#5b5a6c');
      });
    },
  },
  campfire: {
    tall: 1.3,
    over: 0.25,
    shadow: { round: 0, tall: 0 },
    draw(pen) {
      const { ctx, s } = pen;
      const next = pen.random(13);
      pen.part(pen.box(-0.5, -0.5, -0.1, 0.5, 0.5, 0), () => {
        const at = pen.p(0, 0, 0);
        const ground = (r: number, inner: string, outer: string) => {
          const { rx, ry } = pen.ring(r);
          ctx.save();
          ctx.translate(at.x, at.y);
          ctx.scale(1, ry / rx);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
          g.addColorStop(0, inner);
          g.addColorStop(1, outer);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, TAU);
          ctx.fill();
          ctx.restore();
        };
        ground(0.75, 'rgba(255, 176, 70, 0.55)', 'rgba(255, 150, 60, 0)');
        ground(0.33, 'rgba(60, 40, 44, 0.95)', 'rgba(80, 54, 46, 0.55)');
      });
      for (let i = 0; i < 9; i++) {
        const angle = (i / 9) * TAU;
        const r = 0.08 + next() * 0.025;
        pen.rockPart(
          Math.cos(angle) * 0.36,
          Math.sin(angle) * 0.36,
          [r, r, r * 1.3],
          '#a19c9c',
          40 + i
        );
      }
      pen.part(pen.box(-0.22, -0.22, 0, 0.22, 0.22, 1.2), () => {
        for (let i = 0; i < 5; i++) {
          const angle = (i / 5) * TAU + 0.3;
          pen.bar(
            [Math.cos(angle) * 0.24, Math.sin(angle) * 0.24, 0.03],
            [Math.cos(angle) * 0.03, Math.sin(angle) * 0.03, 0.32],
            0.085,
            '#7a4e33'
          );
        }
        const flame = (x: number, wide: number, high: number, colour: string, quick = 1) => {
          const at = pen.p(0, 0, 0.12);
          const k = pen.look === 'top' ? 0.35 : 1;
          const px = at.x + x * s;
          // Each tongue reaches up and leans in its own time.
          const lick = Math.sin(pen.beat * TAU * quick);
          const tall = high * (1 + 0.13 * lick);
          const tip = px + 0.05 * s * Math.sin(pen.beat * TAU * (quick > 0 ? 2 : 1));
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.moveTo(tip, at.y - tall * k * s);
          ctx.bezierCurveTo(
            px + wide * 0.25 * s,
            at.y - tall * 0.7 * k * s,
            px + wide * s,
            at.y - tall * 0.42 * k * s,
            px + wide * 0.72 * s,
            at.y - 0.02 * s
          );
          ctx.quadraticCurveTo(px, at.y + 0.09 * s, px - wide * 0.72 * s, at.y - 0.02 * s);
          ctx.bezierCurveTo(
            px - wide * 1.05 * s,
            at.y - tall * 0.36 * k * s,
            px - wide * 0.1 * s,
            at.y - tall * 0.52 * k * s,
            tip,
            at.y - tall * k * s
          );
          ctx.fill();
        };
        flame(-0.09, 0.13, 0.46, '#ee6a2c', 2);
        flame(0.11, 0.12, 0.5, '#ee6a2c', -1);
        flame(0, 0.2, 0.76, '#f2792f');
        flame(-0.05, 0.09, 0.34, '#ffb03e', -2);
        flame(0.02, 0.135, 0.52, '#ffb93f', 2);
        flame(0.01, 0.075, 0.31, '#fff0a6');
        for (let i = 0; i < 6; i++) {
          const spark = pen.p((next() - 0.5) * 0.4, (next() - 0.5) * 0.4, 0.75 + ((next() + pen.beat) % 1) * 0.5);
          ctx.fillStyle = 'rgba(255, 207, 90, 0.7)';
          ctx.beginPath();
          ctx.arc(spark.x, spark.y, s * 0.014, 0, TAU);
          ctx.fill();
        }
      });
    },
  },
  torch: {
    tall: 1.95,
    shadow: { round: 0.14, tall: 0.42 },
    draw(pen) {
      // Three splayed feet, a pole, and an iron basket with a fire in it.
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * TAU + 0.5;
        pen.barPart(
          [Math.cos(angle) * 0.24, Math.sin(angle) * 0.24, 0.02],
          [0, 0, 0.34],
          0.055,
          '#6b4a36'
        );
      }
      pen.barPart([0, 0, 0.3], [0, 0, 1.2], 0.075, '#7a5540');
      pen.drumPart(0, 0, 1.14, 1.34, 0.08, 0.15, IRON);
      pen.part(pen.box(-0.16, -0.16, 1.32, 0.16, 0.16, 1.95), () => {
        glowAt(pen, 1.5, 0.5);
        flameAt(pen, 1.32, 0, 0.17, 0.52, '#ee6a2c');
        flameAt(pen, 1.32, 0.02, 0.12, 0.38, '#ffb03e');
        flameAt(pen, 1.32, 0.01, 0.06, 0.22, '#fff0a6');
      });
    },
  },
  candle: {
    tall: 0.75,
    colour: '#f0e4c4',
    shadow: { round: 0.16, tall: 0.1 },
    draw(pen, colour) {
      pen.drumPart(0, 0, 0, 0.05, 0.24, 0.27, '#8b6a48');
      const candles: [number, number, number, number][] = [
        [-0.08, 0.05, 0.34, 0.06],
        [0.1, 0.07, 0.22, 0.055],
        [0.01, -0.1, 0.26, 0.055],
      ];
      for (const [x, y, tall, r] of candles) {
        pen.drumPart(x, y, 0.05, tall, r, r * 0.92, colour);
        pen.part(pen.box(x - 0.03, y - 0.03, tall, x + 0.03, y + 0.03, tall + 0.2), () => {
          glowAt(pen, tall + 0.08, 0.2, x, y);
          flameAt(pen, tall, 0, 0.045, 0.17, '#ffb03e', x, y);
          flameAt(pen, tall, 0, 0.022, 0.09, '#fff6c8', x, y);
        });
      }
    },
  },
  banner: {
    tall: 2.6,
    colour: '#a83a48',
    shadow: { round: 0.16, tall: 0.45 },
    draw(pen, colour) {
      pen.drumPart(0, 0.06, 0, 0.1, 0.17, 0.14, STONE);
      pen.barPart([0, 0.06, 0.1], [0, 0.06, 2.45], 0.07, WOOD);
      pen.barPart([-0.4, 0, 2.2], [0.4, 0, 2.2], 0.055, DARK_WOOD);
      pen.part(pen.box(-0.34, -0.05, 0.7, 0.34, 0.01, 2.18), () => {
        const cloth = (c: Ctx, lit: Lit) => {
          // The hem swings, and the folds go with it.
          const sway = Math.sin(pen.beat * TAU) * 0.05;
          const lift = Math.sin(pen.beat * TAU * 2) * 0.02;
          const trace = () => {
            c.beginPath();
            c.moveTo(0, 1.5);
            c.lineTo(0.68, 1.5);
            c.quadraticCurveTo(0.72 - sway * 0.6, 0.9, 0.67 + sway, 0.12 + lift);
            c.lineTo(0.34 + sway * 0.9, 0.36);
            c.lineTo(0.01 + sway, 0.12 - lift);
            c.quadraticCurveTo(-0.03 - sway * 0.6, 0.9, 0, 1.5);
          };
          trace();
          c.fillStyle = lit(colour);
          c.fill();
          c.save();
          c.clip();
          for (const [x, w, dark] of [
            [0.08, 0.1, false],
            [0.24, 0.08, true],
            [0.44, 0.1, false],
            [0.58, 0.08, true],
          ] as const) {
            c.fillStyle = dark ? 'rgba(40, 20, 60, 0.22)' : 'rgba(255, 240, 210, 0.2)';
            c.fillRect(x + sway * 0.9, 0, w, 1.5);
          }
          c.strokeStyle = lit('#e6c063');
          c.lineWidth = 0.09;
          trace();
          c.stroke();
          // A plain sun: a disc with rays.
          c.fillStyle = lit('#f0cd70');
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * TAU;
            c.save();
            c.translate(0.34, 0.92);
            c.rotate(angle);
            c.beginPath();
            c.moveTo(0.11, -0.035);
            c.lineTo(0.2, 0);
            c.lineTo(0.11, 0.035);
            c.fill();
            c.restore();
          }
          c.beginPath();
          c.arc(0.34, 0.92, 0.09, 0, TAU);
          c.fill();
          c.restore();
          c.strokeStyle = lit(tone(colour, 0.5));
          c.lineWidth = 0.018;
          trace();
          c.stroke();
        };
        pen.on([-0.34, -0.03, 0.7], [1, 0, 0], UP, cloth);
        pen.on([0.34, -0.03, 0.7], [-1, 0, 0], UP, cloth);
        if (pen.look === 'top') pen.bar([-0.34, -0.03, 2.1], [0.34, -0.03, 2.1], 0.1, colour);
      });
      pen.part(pen.box(-0.05, 0, 2.45, 0.05, 0.1, 2.6), () =>
        pen.drum(0, 0.06, 2.42, 2.58, 0.06, 0.012, '#e0b04a', false)
      );
    },
  },
  statue: {
    tall: 2.7,
    shadow: { round: 0.42, tall: 0.55 },
    draw(pen) {
      const { ctx, s } = pen;
      const c = '#b4b4b6';
      pen.solid(-0.4, -0.4, 0, 0.4, 0.4, 0.16, '#a3a09e');
      pen.solid(-0.31, -0.31, 0.16, 0.31, 0.31, 0.62, '#b1aeaa', () => {
        for (const side of SIDES) {
          const [o, ex] = sideOf(side, 0.31, 0.31, 0.16);
          pen.on(o, ex, UP, (g, lit) => {
            edgeRect(g, 0.07, 0.07, 0.48, 0.31, lit('#7d7a80'), 0.022);
            if (side === 'south') {
              g.fillStyle = lit('#8a8078');
              g.fillRect(0.14, 0.16, 0.34, 0.03);
              g.fillRect(0.14, 0.24, 0.34, 0.03);
            }
          });
        }
      });
      pen.solid(-0.36, -0.36, 0.62, 0.36, 0.36, 0.7, '#bcb9b4');
      pen.part(pen.box(-0.25, -0.25, 0.7, 0.25, 0.25, 2.6), () => {
        const front = pen.board(0, -1).reduce((m, n) => m + n, 0) > 0;
        const ball = (a: number, b: number, z: number, r: number, squash = 1) => {
          const at = pen.p(a, b, z);
          const g = ctx.createRadialGradient(
            at.x - r * 0.35 * s,
            at.y - r * 0.4 * s,
            0,
            at.x,
            at.y,
            r * 1.1 * s
          );
          g.addColorStop(0, tone(c, 1.25));
          g.addColorStop(0.5, c);
          g.addColorStop(1, tone(c, 0.62));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(at.x, at.y, r * s, r * squash * s, 0, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = clear(tone(c, 0.4), 0.7);
          ctx.lineWidth = s * 0.011;
          ctx.stroke();
        };
        const sword = () => {
          pen.bar([0, -0.23, 0.78], [0, -0.23, 1.58], 0.065, tone(c, 0.92));
          pen.bar([-0.15, -0.23, 1.52], [0.15, -0.23, 1.52], 0.06, tone(c, 0.92));
          pen.bar([0, -0.23, 1.56], [0, -0.23, 1.76], 0.05, tone(c, 0.92));
        };
        if (!front) sword();
        pen.drum(0, 0, 0.7, 1.72, 0.27, 0.17, c, false);
        for (let i = 0; i < 6; i++) {
          const angle = ((i + 0.6) / 6.6) * Math.PI;
          const low = pen.p(0, 0, 0.72);
          const high = pen.p(0, 0, 1.6);
          if (pen.look === 'top') break;
          ctx.strokeStyle = clear(tone(c, 0.45), 0.5);
          ctx.lineWidth = s * 0.017;
          ctx.beginPath();
          ctx.moveTo(low.x + Math.cos(angle) * 0.26 * s, low.y + Math.sin(angle) * 0.13 * s);
          ctx.quadraticCurveTo(
            low.x + Math.cos(angle) * 0.2 * s,
            (low.y + high.y) / 2,
            high.x + Math.cos(angle) * 0.14 * s,
            high.y
          );
          ctx.stroke();
        }
        ball(0, 0, 1.76, 0.215, 0.62);
        for (const a of [-0.2, 0.2]) {
          pen.bar([a, 0, 1.78], [a * 1.05, -0.12, 1.5], 0.12, c);
          pen.bar([a * 1.05, -0.12, 1.5], [a * 0.15, -0.23, 1.62], 0.095, c);
        }
        if (front) sword();
        ball(0, 0, 2.12, 0.155, 1.12);
        if (front) {
          const at = pen.p(0, -0.1, 2.1);
          ctx.fillStyle = clear(tone(c, 0.32), 0.72);
          ctx.beginPath();
          ctx.ellipse(at.x, at.y, s * 0.075, s * 0.1, 0, 0, TAU);
          ctx.fill();
        }
      });
    },
  },
  barrel: {
    tall: 0.95,
    shadow: { round: 0.31, tall: 0.2 },
    draw(pen) {
      const { ctx, s } = pen;
      pen.part(pen.box(-0.22, -0.22, 0, 0.22, 0.22, 0.78), () => {
        pen.drum(0, 0, 0, 0.38, 0.24, 0.3, '#ad7748', false);
        pen.drum(0, 0, 0.38, 0.76, 0.3, 0.24, '#ad7748');
        if (pen.look === 'iso') {
          for (let i = 1; i < 8; i++) {
            const angle = (i / 8) * Math.PI;
            const [low, mid, high] = [0, 0.38, 0.76].map((z) => pen.p(0, 0, z));
            ctx.strokeStyle = clear('#5c3a23', 0.55);
            ctx.lineWidth = s * 0.012;
            ctx.beginPath();
            ctx.moveTo(low.x + Math.cos(angle) * 0.24 * s, low.y + Math.sin(angle) * 0.12 * s);
            ctx.quadraticCurveTo(
              mid.x + Math.cos(angle) * 0.34 * s,
              mid.y + Math.sin(angle) * 0.17 * s,
              high.x + Math.cos(angle) * 0.24 * s,
              high.y + Math.sin(angle) * 0.12 * s
            );
            ctx.stroke();
          }
          for (const [z, r] of [
            [0.13, 0.268],
            [0.62, 0.268],
          ]) {
            const at = pen.p(0, 0, z);
            for (const [w, colour, lift] of [
              [0.075, '#3c3a48', 0],
              [0.02, '#8f8fa3', 0.018],
            ] as const) {
              ctx.strokeStyle = colour;
              ctx.lineWidth = w * s;
              ctx.beginPath();
              ctx.ellipse(at.x, at.y - lift * s, r * s, (r * s) / 2, 0, 0, Math.PI);
              ctx.stroke();
            }
          }
        }
        pen.disc(0, 0, 0.75, 0.2, '#8a5d38');
        const top = pen.p(0, 0, 0.75);
        ctx.strokeStyle = clear('#4f321f', 0.6);
        ctx.lineWidth = s * 0.01;
        for (const x of [-0.09, 0, 0.09]) {
          const { ry } = pen.ring(0.18);
          ctx.beginPath();
          ctx.moveTo(top.x + x * s - ry * 0.3, top.y - ry * 0.8);
          ctx.lineTo(top.x + x * s + ry * 0.3, top.y + ry * 0.8);
          ctx.stroke();
        }
      });
    },
  },
  crate: {
    tall: 1.1,
    shadow: { box: [-0.36, -0.36, 0.36, 0.36], tall: 0.2 },
    draw(pen) {
      const crate = (a: number, b: number, z: number, h: number, colour: string) =>
        pen.part(pen.box(a - h, b - h, z, a + h, b + h, z + h * 2), () => {
          const face = (c: Ctx, lit: Lit) => {
            const w = h * 2;
            boards(c, lit, 0, 0, w, w, colour, 4, 5);
            c.fillStyle = lit(tone(colour, 1.12));
            c.strokeStyle = lit(tone(colour, 0.5));
            c.lineWidth = 0.013;
            const t = w * 0.16;
            c.save();
            c.beginPath();
            c.rect(0, 0, w, w);
            c.clip();
            c.lineWidth = t + 0.02;
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(w, w);
            c.stroke();
            c.strokeStyle = lit(tone(colour, 1.08));
            c.lineWidth = t;
            c.stroke();
            c.restore();
            c.strokeStyle = lit(tone(colour, 0.5));
            c.lineWidth = 0.013;
            for (const [x, y, ww, hh] of [
              [0, 0, w, t],
              [0, w - t, w, t],
              [0, 0, t, w],
              [w - t, 0, t, w],
            ]) {
              c.fillRect(x, y, ww, hh);
              c.strokeRect(x, y, ww, hh);
            }
          };
          for (const side of SIDES) {
            const [o, ex] = sideOf(side, h, h, z);
            pen.on([o[0] + a, o[1] + b, z], ex, UP, face);
          }
          pen.on([a - h, b - h, z + h * 2], [1, 0, 0], [0, 1, 0], face);
        });
      crate(0.02, 0.06, 0, 0.32, '#bd8a52');
      crate(-0.1, 0.12, 0.64, 0.15, '#a9764a');
    },
  },
  table: {
    tall: 1.05,
    shadow: { box: [-0.82, -0.36, 0.82, 0.36], tall: 0.2 },
    draw(pen) {
      const { ctx, s } = pen;
      for (const a of [-0.72, 0.72])
        for (const b of [-0.27, 0.27])
          pen.solid(a - 0.05, b - 0.05, 0, a + 0.05, b + 0.05, 0.54, DARK_WOOD);
      pen.solid(-0.85, -0.38, 0.54, 0.85, 0.38, 0.63, '#b57f4d', () => {
        pen.on([-0.85, -0.38, 0.631], [1, 0, 0], [0, 1, 0], (c, lit) => {
          for (let i = 0; i < 4; i++) {
            c.fillStyle = lit(tone('#b98550', 0.94 + (i % 2) * 0.12));
            c.fillRect(0, i * 0.19, 1.7, 0.19);
            c.fillStyle = lit('#75492a');
            c.fillRect(0, i * 0.19, 1.7, 0.012);
          }
        });
      });
      const dish = (a: number, b: number) =>
        pen.part(pen.box(a - 0.1, b - 0.1, 0.64, a + 0.1, b + 0.1, 0.66), () => {
          pen.disc(a, b, 0.65, 0.12, '#e9e3d6', true);
          pen.disc(a, b, 0.66, 0.075, '#c98a4c');
        });
      dish(-0.5, -0.16);
      dish(0.42, 0.14);
      pen.drumPart(-0.12, 0.14, 0.64, 0.8, 0.055, 0.05, '#8c5d3a');
      pen.drumPart(0.1, -0.2, 0.64, 0.78, 0.05, 0.046, '#8c5d3a');
      pen.part(pen.box(0.0, 0, 0.64, 0.06, 0.06, 1), () => {
        pen.drum(0.03, 0.03, 0.64, 0.84, 0.028, 0.028, '#f5ecd2');
        const at = pen.p(0.03, 0.03, 0.9);
        ctx.fillStyle = '#ffc44e';
        ctx.beginPath();
        ctx.ellipse(at.x, at.y, s * 0.02, s * 0.045, 0, 0, TAU);
        ctx.fill();
      });
    },
  },
  bench: {
    tall: 0.55,
    shadow: { box: [-0.46, -0.16, 0.46, 0.16], tall: 0.1 },
    draw(pen) {
      for (const a of [-0.34, 0.34])
        pen.solid(a - 0.045, -0.13, 0, a + 0.045, 0.13, 0.32, DARK_WOOD);
      for (const [b0, b1] of [
        [-0.17, -0.01],
        [0.01, 0.17],
      ])
        pen.solid(-0.47, b0, 0.32, 0.47, b1, 0.39, '#b8834f');
    },
  },
  bed: {
    tall: 1.2,
    colour: '#a8434e',
    shadow: { box: [-0.42, -0.92, 0.42, 0.92], tall: 0.2 },
    draw(pen, colour) {
      const { ctx, s } = pen;
      pen.solid(-0.42, 0.84, 0, 0.42, 0.92, 0.86, WOOD, () =>
        pen.on([-0.42, 0.84, 0.3], [1, 0, 0], UP, (c, lit) =>
          boards(c, lit, 0.06, 0, 0.72, 0.5, '#8d5f3a', 5)
        )
      );
      pen.solid(-0.42, -0.92, 0, 0.42, -0.85, 0.5, WOOD);
      pen.solid(-0.41, -0.85, 0.08, 0.41, 0.84, 0.28, DARK_WOOD);
      pen.solid(-0.38, -0.85, 0.28, 0.38, 0.84, 0.44, '#f0e8d8');
      pen.solid(-0.41, -0.86, 0.3, 0.41, 0.3, 0.49, colour, () => {
        pen.on([-0.41, -0.86, 0.491], [1, 0, 0], [0, 1, 0], (c, lit) => {
          c.strokeStyle = lit(tone(colour, 1.3));
          c.lineWidth = 0.035;
          for (let i = 0; i < 4; i++) {
            c.beginPath();
            c.moveTo(0, 0.12 + i * 0.24);
            c.lineTo(0.82, 0.12 + i * 0.24);
            c.stroke();
          }
          c.fillStyle = lit('#f4ecdc');
          c.fillRect(0, 1, 0.82, 0.16);
        });
      });
      pen.part(pen.box(-0.28, 0.42, 0.45, 0.28, 0.78, 0.58), () => {
        const at = [
          pen.p(-0.27, 0.45, 0.5),
          pen.p(0.27, 0.45, 0.5),
          pen.p(0.27, 0.76, 0.5),
          pen.p(-0.27, 0.76, 0.5),
        ];
        ctx.lineJoin = 'round';
        ctx.beginPath();
        at.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.strokeStyle = '#b9ae9c';
        ctx.lineWidth = s * 0.14;
        ctx.stroke();
        ctx.fillStyle = '#fffaf0';
        ctx.strokeStyle = '#fffaf0';
        ctx.lineWidth = s * 0.1;
        ctx.stroke();
        ctx.fill();
      });
    },
  },
  bookshelf: {
    tall: 2,
    shadow: { box: [-0.46, 0.05, 0.46, 0.44], tall: 0.45 },
    draw(pen) {
      const tall = 1.62;
      const b = 0.2;
      pen.part(pen.box(-0.46, 0.04, 0, 0.46, 0.44, tall), () => {
        pen.block(-0.46, 0.04, 0, 0.46, 0.44, tall, '#8f6140');
        pen.on([-0.46, 0.04, 0], [1, 0, 0], UP, (c, lit) => {
          const colours = [
            '#a8434e',
            '#3f6f8f',
            '#5f8a4f',
            '#c79a45',
            '#7a5590',
            '#d8ccb0',
            '#8a4a34',
          ];
          for (let shelf = 0; shelf < 4; shelf++) {
            const y = 0.1 + shelf * 0.38;
            c.fillStyle = lit('#3d2a26');
            c.fillRect(0.06, y, 0.8, 0.33);
            let x = 0.08;
            let i = 0;
            while (x < 0.82) {
              const w = 0.04 + hash(pen.seed, shelf, i) * 0.045;
              const h = 0.2 + hash(pen.seed + 3, shelf, i) * 0.1;
              if (hash(pen.seed + 7, shelf, i) > 0.13 && x + w < 0.85) {
                const colour = colours[Math.floor(hash(pen.seed + 5, shelf, i) * colours.length)];
                c.fillStyle = lit(colour);
                c.fillRect(x, y, w, h);
                c.fillStyle = 'rgba(255, 238, 200, 0.4)';
                c.fillRect(x, y + h * 0.72, w, 0.02);
                c.fillStyle = 'rgba(30, 16, 40, 0.4)';
                c.fillRect(x + w - 0.012, y, 0.012, h);
              }
              x += w + 0.004;
              i++;
            }
            c.fillStyle = lit('#b07c50');
            c.fillRect(0.03, y - 0.05, 0.86, 0.05);
          }
        });
      });
      pen.solid(-0.5, 0.04 - b * 0.2, tall, 0.5, 0.47, tall + 0.09, '#a87650');
    },
  },
};
