// ============================================
// The pen: how every part of a figure is painted
//
// A part does not draw at once. It hands the pen shapes, each on a named
// layer, and the figure is painted when all parts have spoken, so a cloak can
// lie behind the legs from the front and over them from the back whatever
// order the parts are visited in.
//
// Painting takes two passes. The first lays every outline down in dark ink,
// a little wider than the shape: what is left showing afterwards is one
// heavier line round the whole figure. The second paints the shapes with a
// finer line of their own, so lines inside the figure stay light.
//
// Shading follows the form: the shape is laid over itself a few pixels
// towards the light, and what it leaves uncovered is the shadow side.
// ============================================

import { INK, lightOf, lineOf, mix, shadeOf } from './colour';

/** A point of a curve; a third member makes it a sharp corner. */
export type Pt = readonly [x: number, y: number, corner?: 1];
export type Path = readonly Pt[];
/** Moves a point of the drawing: how a pose bends what was set out standing still. */
export type Warp = (x: number, y: number) => readonly [x: number, y: number];

export interface SolidOptions {
  /** Width of the shape's own line; 0 for none. */
  line?: number;
  lineColour?: string;
  /** How far the shadow side reaches in, in pixels. Worked out from the size when absent. */
  shade?: number;
  shadeColour?: string;
  /** Strength of the lit edge, 0 to 1. */
  light?: number;
  /** Whether the shape is part of the figure's outer outline. */
  contour?: boolean;
  alpha?: number;
  /** Drawn on the shape, clipped to it, under its line. */
  inside?: (brush: Brush) => void;
}

interface Entry {
  layer: string;
  contours: readonly Path[];
  paint: (brush: Brush) => void;
  warp: Warp | null;
}

const TAU = Math.PI * 2;
/** The width of the ink left showing round the figure. */
const CONTOUR = 2.2;

// ── Curves ──────────────────────────────────────────────────────────────────

export function ellipse(cx: number, cy: number, rx: number, ry: number, turn = 0): Path {
  const n = 10;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU;
    const [x, y] = [Math.cos(a) * rx, Math.sin(a) * ry];
    return [cx + x * c - y * s, cy + x * s + y * c] as Pt;
  });
}

/** Evenly spaced points along the smooth curve through `points`. */
export function along(points: Path, steps = 8): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t ** 3);
      out.push([at(p0[0], p1[0], p2[0], p3[0]), at(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/**
 * The outline of a tube along `points`, `widths` across at each of them:
 * limbs, tails, horns, braids and shafts. `blunt` cuts both ends square,
 * `cut` only the last and `open` only the first.
 */
export function tube(
  points: Path,
  widths: readonly number[],
  ends: 'round' | 'blunt' | 'cut' | 'open' = 'round'
): Path {
  const steps = 6;
  const line = along(points, steps);
  const left: Pt[] = [];
  const right: Pt[] = [];
  line.forEach(([x, y], i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / length;
    const ny = (b[0] - a[0]) / length;
    const at = i / steps;
    const k = Math.min(widths.length - 2, Math.floor(at));
    const f = at - k;
    const ease = f * f * (3 - 2 * f);
    const half = (widths[k] + (widths[k + 1] - widths[k]) * ease) / 2;
    left.push([x + nx * half, y + ny * half]);
    right.push([x - nx * half, y - ny * half]);
  });
  // A half round end: `d` points out of the tube and `n` to the side the outline arrives on.
  const cap = ([x, y]: [number, number], from: [number, number], width: number): Pt[] => {
    if (width < 1.5) return [];
    const length = Math.hypot(x - from[0], y - from[1]) || 1;
    const [dx, dy] = [((x - from[0]) / length) * width, ((y - from[1]) / length) * width];
    return [
      [0.36, 0.3],
      [0, 0.44],
      [-0.36, 0.3],
    ].map(([side, out]) => [x + dy * -side + dx * out, y - dx * -side + dy * out] as Pt);
  };
  const last = line.length - 1;
  const [roundStart, roundEnd] = [
    ends === 'round' || ends === 'cut',
    ends === 'round' || ends === 'open',
  ];
  const corners = (list: Pt[]): Pt[] =>
    list.map((p, i) =>
      (i === 0 && !roundStart) || (i === last && !roundEnd) ? ([p[0], p[1], 1] as Pt) : p
    );
  return [
    ...corners(left),
    ...(roundEnd ? cap(line[last], line[last - 1], widths[widths.length - 1]) : []),
    ...corners(right).reverse(),
    ...(roundStart ? cap(line[0], line[1], widths[0]) : []),
  ];
}

export const moved = (path: Path, dx: number, dy: number): Path =>
  path.map(([x, y, c]) => (c ? [x + dx, y + dy, c] : [x + dx, y + dy]));

/** A small repeatable number from 0 to 1, so texture never flickers between drawings. */
export const jitter = (n: number): number => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

/** One warp after another, `inner` first. */
export const after = (outer: Warp | null, inner: Warp | null): Warp | null =>
  outer && inner ? (x, y) => outer(...inner(x, y)) : (outer ?? inner);

export function turning(angle: number, cx: number, cy: number): Warp {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return (x, y) => [
    cx + (x - cx) * c - (y - cy) * s,
    cy + (x - cx) * s + (y - cy) * c,
  ];
}

// ── The brush: immediate drawing ────────────────────────────────────────────

export class Brush {
  /** Where the points it is given are drawn; null, where they say. */
  warp: Warp | null = null;

  /** `lit` is 1 when the light comes from the left of the drawing's own space, -1 from its right. */
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly lit: 1 | -1
  ) {}

  /** Adds a closed smooth curve through the points to the current path. */
  private trace(given: Path): void {
    const { ctx, warp } = this;
    const path = warp
      ? given.map(([x, y, corner]): Pt => {
          const [wx, wy] = warp(x, y);
          return corner ? [wx, wy, corner] : [wx, wy];
        })
      : given;
    const n = path.length;
    ctx.moveTo(path[0][0], path[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = path[(i + n - 1) % n];
      const p1 = path[i];
      const p2 = path[(i + 1) % n];
      const p3 = path[(i + 2) % n];
      // A sixth of the neighbours' distance is Catmull-Rom; corners have no tangent.
      const reach = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const handle = (from: Pt, to: Pt): [number, number] => {
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        const length = Math.hypot(dx, dy) || 1;
        const size = Math.min(length / 6, reach * 0.38);
        return [(dx / length) * size, (dy / length) * size];
      };
      const [ax, ay] = p1[2] ? [0, 0] : handle(p0, p2);
      const [bx, by] = p2[2] ? [0, 0] : handle(p1, p3);
      ctx.bezierCurveTo(p1[0] + ax, p1[1] + ay, p2[0] - bx, p2[1] - by, p2[0], p2[1]);
    }
    ctx.closePath();
  }

  fill(path: Path, colour: string, alpha = 1): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    this.trace(path);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.restore();
  }

  outline(path: Path, colour: string, width: number): void {
    const { ctx } = this;
    ctx.beginPath();
    this.trace(path);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }

  clipped(path: Path, paint: () => void): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    this.trace(path);
    ctx.clip();
    paint();
    ctx.restore();
  }

  /** What `path`, moved by (dx, dy), leaves uncovered: a crescent when clipped to `path`. */
  private crescent(path: Path, dx: number, dy: number, colour: string, alpha: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.rect(-400, -400, 1200, 1200);
    this.trace(moved(path, dx, dy));
    ctx.fillStyle = colour;
    ctx.fill('evenodd');
    ctx.restore();
  }

  /** A line that swells in the middle and thins at its ends, as a brush leaves it. */
  stroke(
    points: Path,
    width: number,
    colour: string,
    alpha = 1,
    taper: 'both' | 'end' = 'both'
  ): void {
    const widths = points.map((_, i) => {
      const t = points.length === 1 ? 0 : i / (points.length - 1);
      return taper === 'end'
        ? width * (1 - 0.88 * t)
        : width * (0.18 + 0.82 * Math.sin(Math.PI * t));
    });
    this.fill(
      tube(points, points.length === 2 && taper === 'both' ? [width, width * 0.35] : widths),
      colour,
      alpha
    );
  }

  solid(path: Path, colour: string, options: SolidOptions = {}): void {
    const { ctx, lit } = this;
    const xs = path.map((p) => p[0]);
    const ys = path.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const depth = options.shade ?? Math.min(9, Math.max(1.2, Math.min(x1 - x0, y1 - y0) * 0.17));
    const dark = options.shadeColour ?? shadeOf(colour);
    ctx.save();
    ctx.globalAlpha *= options.alpha ?? 1;
    this.fill(path, colour);
    this.clipped(path, () => {
      if (depth > 0) {
        // Two steps of shadow, with a faint third to soften the edge.
        this.crescent(path, -depth * 1.9 * lit, -depth * 1.2, dark, 0.2);
        this.crescent(path, -depth * 1.25 * lit, -depth * 0.85, dark, 0.3);
        this.crescent(path, -depth * 0.95 * lit, -depth * 0.65, dark, 0.55);
      }
      const light = options.light ?? 0.4;
      if (light > 0) {
        const rim = Math.max(1, depth * 0.5);
        this.crescent(path, rim * lit, rim * 1.1, lightOf(colour, 0.5), light);
      }
      options.inside?.(this);
    });
    const line = options.line ?? 1.5;
    if (line > 0) this.outline(path, options.lineColour ?? lineOf(colour), line);
    ctx.restore();
  }

  clippedAny(paths: readonly Path[], paint: () => void): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    for (const path of paths) this.trace(clockwise(path));
    ctx.clip();
    paint();
    ctx.restore();
  }

  /** Several shapes painted as one: each tone is laid over all of them before the next. */
  mass(paths: readonly Path[], colour: string, options: SolidOptions = {}): void {
    const { ctx, lit } = this;
    const shapes = paths.map(clockwise);
    const depths = shapes.map((path) => options.shade ?? depthOf(path));
    const dark = options.shadeColour ?? shadeOf(colour);
    const lay = (tone: string, by: number, down: number): void => {
      ctx.beginPath();
      shapes.forEach((path, i) => {
        this.trace(moved(path, depths[i] * by * lit, depths[i] * down));
      });
      ctx.fillStyle = tone;
      ctx.fill();
    };
    ctx.save();
    ctx.globalAlpha *= options.alpha ?? 1;
    const line = options.line ?? 1.5;
    if (line > 0)
      for (const path of shapes) this.outline(path, options.lineColour ?? lineOf(colour), line * 2);
    this.clippedAny(shapes, () => {
      lay(mix(colour, lightOf(colour, 0.5), options.light ?? 0.4), 0, 0);
      ctx.save();
      ctx.beginPath();
      shapes.forEach((path, i) => {
        const rim = Math.max(1, depths[i] * 0.5);
        this.trace(moved(path, rim * lit, rim * 1.1));
      });
      ctx.clip();
      lay(mix(colour, dark, 0.75), 0, 0);
      lay(mix(colour, dark, 0.44), -0.95, -0.65);
      lay(mix(colour, dark, 0.2), -1.25, -0.85);
      lay(colour, -1.9, -1.2);
      ctx.restore();
      options.inside?.(this);
    });
    ctx.restore();
  }
}

/** The path run clockwise, so that shapes laid over each other in one path add up. */
function clockwise(path: Path): Path {
  let area = 0;
  path.forEach(([x, y], i) => {
    const [nx, ny] = path[(i + 1) % path.length];
    area += x * ny - nx * y;
  });
  return area >= 0 ? path : [...path].reverse();
}

const depthOf = (path: Path): number => {
  const xs = path.map((p) => p[0]);
  const ys = path.map((p) => p[1]);
  const least = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return Math.min(9, Math.max(1.2, least * 0.17));
};

// ── The pen: collecting shapes by layer ─────────────────────────────────────

export class Pen {
  private entries: Entry[] = [];
  private current = '';
  private warp: Warp | null = null;
  /** How far the wings drawn next are beaten: 1 up, 0 as set out, -1 down. */
  beat = 0;

  /** Gives the warp of a whole layer, applied after those of `bent`. */
  bend: ((layer: string) => Warp | null) | null = null;
  /** Layers that are drawn at another's place: an arm brought across the chest. */
  rename: Readonly<Record<string, string>> = {};

  /** Draws with every point moved by `warp`, inside whatever warp is already on. */
  bent(warp: Warp | null, draw: () => void): void {
    const outer = this.warp;
    if (warp) this.warp = after(outer, warp);
    draw();
    this.warp = outer;
  }

  /** Draws as set out, whatever warp is on: the water a fish leaps from. */
  unbent(draw: () => void): void {
    const outer = this.warp;
    this.warp = null;
    draw();
    this.warp = outer;
  }

  /** Draws turned by `angle` about a point: an arm about its shoulder. */
  turned(angle: number, x: number, y: number, draw: () => void): void {
    this.bent(angle ? turning(angle, x, y) : null, draw);
  }

  on(layer: string): this {
    this.current = layer;
    return this;
  }

  solid(path: Path, colour: string, options: SolidOptions = {}): this {
    return this.add(
      (b) => b.solid(path, colour, options),
      ...(options.contour === false ? [] : [path])
    );
  }

  stroke(
    points: Path,
    width: number,
    colour: string,
    alpha = 1,
    taper: 'both' | 'end' = 'both'
  ): this {
    return this.add((b) => b.stroke(points, width, colour, alpha, taper));
  }

  flat(path: Path, colour: string, alpha = 1): this {
    return this.add((b) => b.fill(path, colour, alpha));
  }

  /** Paint of any kind kept inside a shape already drawn: shadows it receives, patterns. */
  within(path: Path, paint: (brush: Brush) => void): this {
    return this.add((b) => b.clipped(path, () => paint(b)));
  }

  /** Several shapes that are one body: one shadow and one light over them all, and no line where they meet. */
  mass(paths: readonly Path[], colour: string, options: SolidOptions = {}): this {
    return this.add(
      (b) => b.mass(paths, colour, options),
      ...(options.contour === false ? [] : paths)
    );
  }

  /** Paint kept inside any of several shapes. */
  withinAny(paths: readonly Path[], paint: (brush: Brush) => void): this {
    return this.add((b) => b.clippedAny(paths, () => paint(b)));
  }

  /** Paint of any kind: a figure of its own, put among this one's shapes. */
  custom(paint: (brush: Brush) => void): this {
    return this.add(paint);
  }

  private add(paint: Entry['paint'], ...contours: Path[]): this {
    const { warp } = this;
    const layer = this.rename[this.current] ?? this.current;
    this.entries.push({ layer, paint, contours, warp: after(this.bend?.(layer) ?? null, warp) });
    return this;
  }

  /** Paints the layers named in `order`, first at the back. A layer it does not name is not painted. */
  paint(brush: Brush, order: readonly string[]): void {
    const sorted = order
      .map((layer) => this.entries.filter((entry) => entry.layer === layer))
      .flat();
    for (const { contours, warp } of sorted) {
      brush.warp = warp;
      for (const contour of contours) brush.outline(contour, INK, CONTOUR * 2);
    }
    for (const { paint, warp } of sorted) {
      brush.warp = warp;
      paint(brush);
    }
    brush.warp = null;
  }
}
