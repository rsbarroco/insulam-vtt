// ============================================
// Shaping a creature
//
// A creature is set out in its own space: `a` along its body towards the
// head, `s` out of its side towards the viewer, `h` up from the ground. Seen
// from the front the head comes towards the lower right; from behind it goes
// away to the upper right. One set of measures makes both views, and feet
// placed at height 0 stand flat on the board's tiles.
//
// Heads and other flat details are drawn in units of their own from a point,
// with `spot`, as the heads of the characters are.
// ============================================

import { ellipse, tube, type Path, type Pen, type Pt, type SolidOptions } from '../pen';
import { INK, isHexColour, lightOf, lineOf, mix, shadeOf } from '../colour';
import type { FigureRecipe } from '../types';
import { STILL, TAU, type Pose } from '../motion';
import { armTurn, beatOf, legWarp } from './moves';

export type P3 = readonly [a: number, s: number, h: number];

/** Points given in units of `u` pixels from (x, y). */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly u: number;
  p: (x: number, y: number, corner?: 1) => Pt;
  ps: (points: Path) => Path;
}

export function spot(x: number, y: number, u: number, turn = 0): Spot {
  const [c, s] = [Math.cos(turn) * u, Math.sin(turn) * u];
  const p = (px: number, py: number, corner?: 1): Pt => {
    const at = [x + px * c - py * s, y + px * s + py * c] as const;
    return corner ? [at[0], at[1], corner] : at;
  };
  return { x, y, u, p, ps: (points) => points.map(([px, py, corner]) => p(px, py, corner)) };
}

/** A record's own entry: names come from storage, and "constructor" is not a part. */
export const own = (record: Readonly<Record<string, unknown>> | undefined, key: string): unknown =>
  record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

export class Clay {
  constructor(
    readonly pen: Pen,
    readonly front: boolean,
    /** Where the middle of its stance is in the box, and the size of a unit. */
    readonly ox: number,
    readonly oy: number,
    readonly k: number,
    readonly recipe: FigureRecipe,
    readonly pose: Pose = STILL
  ) {
    pen.on('creature');
  }

  /** The recipe's choice for a part, or `fallback` where it has none. */
  part = (name: string, fallback: string): string => {
    const value = own(this.recipe.parts, name);
    return typeof value === 'string' && value ? value : fallback;
  };

  colour = (name: string, fallback: string): string => {
    const value = own(this.recipe.colours, name);
    return isHexColour(value) ? value : fallback;
  };

  /** The same creature with some choices of its own: a part that is drawn as another plan. */
  with(
    parts: Record<string, string>,
    colours: Record<string, string> = {},
    k = 1,
    [ox, oy]: readonly [number, number] = [this.ox, this.oy],
    pose = this.pose
  ): Clay {
    const { recipe } = this;
    return new Clay(
      this.pen,
      this.front,
      ox,
      oy,
      this.k * k,
      {
        v: 1,
        parts: { ...recipe.parts, ...parts },
        colours: { ...recipe.colours, ...colours },
      },
      pose
    );
  }

  /**
   * Draws a leg, foot and all, where the walk has it. `at` is its place in the
   * round of the legs, 0 to 1; `fore` is 1 for a leg that steps out in front
   * of the body, -1 for one that stays behind.
   */
  leg<T>(at: number, foot: P3, hip: number, draw: () => T, fore = 0, stride = 20): T {
    const { pose, front, k } = this;
    const warp =
      pose === STILL
        ? null
        : legWarp(pose, at, this.at(foot)[1], hip * k, front, stride * k, fore);
    let made!: T;
    this.pen.bent(warp, () => {
      made = draw();
    });
    return made;
  }

  /** The same for the outline of a leg that is painted as one with the body. */
  legPath(at: number, foot: P3, hip: number, path: Path, fore = 0, stride = 20): Path {
    const { pose, front, k } = this;
    const warp =
      pose === STILL
        ? null
        : legWarp(pose, at, this.at(foot)[1], hip * k, front, stride * k, fore);
    return warp
      ? path.map(([x, y, corner]): Pt => {
          const [wx, wy] = warp(x, y);
          return corner ? [wx, wy, corner] : [wx, wy];
        })
      : path;
  }

  /** Draws an arm turned about its shoulder, given on the drawing, as the pose has it. */
  arm(near: boolean, [x, y]: Pt, draw: () => void, share = 1): void {
    this.pen.turned(this.pose === STILL ? 0 : armTurn(this.pose, near) * share, x, y, draw);
  }

  /** Draws a tail, tentacle or plume that never quite rests, swaying about its root. */
  wag(amount: number, [x, y]: Pt, draw: () => void, late = 0): void {
    const { phase, lie, step, act, t } = this.pose;
    const lively = (lie > 0 ? 0 : 1) * (step === null ? 1 : 1.7);
    const swing =
      this.pose === STILL ? 0 : Math.sin((phase + late) * TAU) * lively + (act ? Math.sin(t * Math.PI) * 1.6 : 0);
    this.pen.turned(swing * amount, x, y, draw);
  }

  /** Draws the wings, beaten as the pose has them. */
  winged(flying: boolean, draw: () => void): void {
    const outer = this.pen.beat;
    this.pen.beat = this.pose === STILL ? 0 : beatOf(this.pose, flying);
    draw();
    this.pen.beat = outer;
  }

  at = ([a, s, h]: P3): Pt =>
    this.front
      ? [this.ox + (a * 0.88 - s * 0.46) * this.k, this.oy + (a * 0.3 + s * 0.32 - h) * this.k]
      : [this.ox + (a * 0.88 + s * 0.46) * this.k, this.oy + (-a * 0.24 + s * 0.32 - h) * this.k];

  limb(points: readonly P3[], widths: readonly number[], ends?: 'round' | 'blunt' | 'cut'): Path {
    return tube(
      points.map(this.at),
      widths.map((w) => w * this.k),
      ends
    );
  }

  ball(at: P3, rx: number, ry = rx, turn = 0): Path {
    const [x, y] = this.at(at);
    return ellipse(x, y, rx * this.k, ry * this.k, this.front ? turn : -turn);
  }

  spot(at: P3, u: number, turn = 0): Spot {
    const [x, y] = this.at(at);
    return spot(x, y, u * this.k, turn);
  }

  solid(path: Path, colour: string, options?: SolidOptions): this {
    this.pen.solid(path, colour, options);
    return this;
  }

  mass(paths: readonly Path[], colour: string, options?: SolidOptions): this {
    this.pen.mass(paths, colour, options);
    return this;
  }

  /** A line inside the drawing, `width` across at its widest. */
  crease(points: Path, colour: string, width = 2.4, alpha = 0.75, taper?: 'both' | 'end'): this {
    this.pen.stroke(points, width * this.k, lineOf(colour), alpha, taper);
    return this;
  }
}

/** The colour of what is on the far side of a body. */
export const far = (colour: string): string => shadeOf(colour, 0.24);

export interface EyeOptions {
  iris: string;
  /** An upright slit, a round pupil, or a plain glow. */
  kind?: 'round' | 'slit' | 'glow' | 'dark' | 'goat';
  /** How far the inner end of the upper lid comes down: anger. */
  scowl?: number;
  /** 1 when the inner corner is to the right, as the near eye's is. */
  inner?: 1 | -1;
}

/** An eye `w` by `h` units, half sizes, at (x, y) of the spot. */
export function eye(
  pen: Pen,
  at: Spot,
  x: number,
  y: number,
  w: number,
  h: number,
  { iris, kind = 'round', scowl = 0, inner = 1 }: EyeOptions
): void {
  const { u, p, ps } = at;
  const drop = (dx: number) => (scowl * (dx * inner + w)) / (2 * w);
  const lids = ps([
    [x - w, y + 1 + drop(-w) * 0.5],
    [x - w * 0.5, y - h * 0.75 + drop(-w * 0.5)],
    [x + w * 0.1, y - h + drop(0)],
    [x + w * 0.7, y - h * 0.6 + drop(w * 0.7)],
    [x + w, y + 0.6 + drop(w) * 0.5],
    [x + w * 0.5, y + h * 0.75],
    [x - w * 0.4, y + h * 0.8],
  ]);
  if (kind === 'glow') {
    const [cx, cy] = p(x, y);
    pen.within(ellipse(cx, cy, w * 2.6 * u, h * 2.4 * u), (b) => {
      b.fill(ellipse(cx, cy, w * 2.2 * u, h * 2 * u), iris, 0.22);
      b.fill(ellipse(cx, cy, w * 1.6 * u, h * 1.5 * u), iris, 0.3);
    });
    pen.flat(lids, iris);
    pen.flat(ellipse(cx, cy, w * 0.5 * u, h * 0.45 * u), '#fffbe8', 0.9);
    return;
  }
  const white =
    kind === 'dark' ? shadeOf(iris, 0.4) : kind === 'round' ? '#fbf4e6' : lightOf(iris, 0.3);
  pen.flat(lids, white);
  pen.within(lids, (b) => {
    const [cx, cy] = p(x + w * 0.12, y + 0.4);
    const r = Math.min(w * 0.82, h * 0.95) * u;
    if (kind !== 'dark') {
      b.fill(ellipse(cx, cy, r, h * 0.98 * u), shadeOf(iris, 0.45));
      b.fill(ellipse(cx, cy + r * 0.25, r * 0.78, h * 0.74 * u), lightOf(iris, 0.12));
    }
    const pupil = kind === 'slit' ? [0.24, 0.86] : kind === 'goat' ? [0.75, 0.26] : [0.5, 0.56];
    b.fill(ellipse(cx, cy, r * pupil[0], h * u * pupil[1]), '#180f1c');
    b.fill(ellipse(cx - r * 0.34 * b.lit, cy - h * 0.38 * u, r * 0.24, r * 0.28), '#ffffff');
  });
  pen.stroke(
    ps([
      [x - w - 0.8, y + 1.4 + drop(-w) * 0.5],
      [x - w * 0.5, y - h * 0.78 + drop(-w * 0.5)],
      [x + w * 0.1, y - h * 1.04 + drop(0)],
      [x + w * 0.7, y - h * 0.62 + drop(w * 0.7)],
      [x + w + 0.8, y + 1 + drop(w) * 0.5],
    ]),
    3 * u,
    INK
  );
}

/** Pointed teeth along a line, each `size` units long, pointing along (dx, dy). */
export function teeth(
  pen: Pen,
  at: Spot,
  points: ReadonlyArray<readonly [x: number, y: number, size: number]>,
  dx = 0,
  dy = 1
): void {
  for (const [x, y, size] of points) {
    const w = size * 0.3;
    pen.solid(
      at.ps([
        [x - w * Math.abs(dy) - w * dx * 0.2, y - w * Math.abs(dx), 1],
        [x + w * Math.abs(dy), y + w * Math.abs(dx), 1],
        [x + dx * size, y + dy * size, 1],
      ]),
      '#fff6e2',
      { shade: 0, line: 1 }
    );
  }
}

/** A horn, claw or tusk: a tapering curve with rings on it. */
export function horn(pen: Pen, points: Path, width: number, colour: string, rings = 0): void {
  const path = tube(
    points,
    points.map((_, i) => width * (1 - (i / (points.length - 1)) * 0.88)),
    'cut'
  );
  pen.solid(path, colour, { shade: Math.max(1, width * 0.2) });
  if (!rings) return;
  pen.within(path, (b) => {
    for (let i = 1; i <= rings; i++) {
      const t = (i / (rings + 1)) * (points.length - 1) * 0.86;
      const j = Math.min(points.length - 2, Math.floor(t));
      const f = t - j;
      const [p, q] = [points[j], points[j + 1]];
      const [x, y] = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const [nx, ny] = [(-(q[1] - p[1]) / l) * width * 0.6, ((q[0] - p[0]) / l) * width * 0.6];
      b.stroke(
        [
          [x - nx, y - ny],
          [x + (q[0] - p[0]) * 0.06, y + (q[1] - p[1]) * 0.06],
          [x + nx, y + ny],
        ],
        1.6,
        shadeOf(colour, 0.6),
        0.8
      );
    }
  });
}

/** Tufts along a line, for manes, ruffs, ridges and flames: a comb of points leaning one way. */
export function comb(
  line: ReadonlyArray<readonly [number, number]>,
  lengths: readonly number[],
  lean: readonly [number, number],
  back = 4
): Path {
  const out: Pt[] = [];
  for (let i = 0; i < line.length; i++) {
    const [x, y] = line[i];
    const reach = lengths[i % lengths.length];
    out.push([x + lean[0] * reach, y + lean[1] * reach, 1]);
    const next = line[i + 1];
    if (next)
      out.push([
        (x + next[0]) / 2 + lean[0] * reach * 0.3,
        (y + next[1]) / 2 + lean[1] * reach * 0.3,
        1,
      ]);
  }
  const base = [...line].reverse().map(([x, y]) => [x - lean[0] * back, y - lean[1] * back] as Pt);
  return [...out, ...base];
}

/** A soft patch of another colour. */
export function patch(
  pen: Pen,
  onto: readonly Path[],
  path: Path,
  colour: string,
  alpha = 1
): void {
  pen.withinAny(onto, (b) => b.fill(path, colour, alpha));
}

export { INK, lightOf, lineOf, mix, shadeOf };
