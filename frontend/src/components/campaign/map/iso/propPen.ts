// ============================================
// A pen that draws small solid things at the board's angle
//
// Scenery is described in three dimensions, in squares, about the middle of
// what it stands on: `a` to the east, `b` to the north and `z` up, as it
// stands before it is turned. The pen turns it, lays it out for the tactical
// view or for the view from above, leaves out the faces that look away, and
// draws the parts in an order that puts nearer ones over farther ones.
// ============================================

import { clear, mix, sequence, tone } from './artColour';

export type V3 = readonly [a: number, b: number, z: number];
export interface XY {
  readonly x: number;
  readonly y: number;
}
export interface Box {
  readonly u0: number;
  readonly v0: number;
  readonly z0: number;
  readonly u1: number;
  readonly v1: number;
  readonly z1: number;
}

/** How tall one square of height is drawn, in squares. */
export const RISE = 0.8;
const EPS = 1e-6;
/** Where the light comes from: over the viewer's left shoulder. */
const LIGHT: V3 = [0.16, 0.52, 0.84];

/**
 * Whether one part must be drawn before another: 1 when `a` is behind `b`,
 * -1 when it is in front, 0 when neither covers the other.
 */
export function behind(a: Box, b: Box): -1 | 0 | 1 {
  const first = a.u1 <= b.u0 + EPS || a.v1 <= b.v0 + EPS || a.z1 <= b.z0 + EPS;
  const second = b.u1 <= a.u0 + EPS || b.v1 <= a.v0 + EPS || b.z1 <= a.z0 + EPS;
  if (first === second) return 0;
  return first ? 1 : -1;
}

/** Parts sorted so that each comes after every part behind it. */
export function backToFront<T extends { readonly box: Box }>(parts: readonly T[]): T[] {
  const done: T[] = [];
  const state = new Uint8Array(parts.length);
  const visit = (i: number) => {
    if (state[i] !== 0) return;
    state[i] = 1;
    for (let j = 0; j < parts.length; j++) {
      if (j !== i && behind(parts[j].box, parts[i].box) === 1) visit(j);
    }
    done.push(parts[i]);
  };
  for (let i = 0; i < parts.length; i++) visit(i);
  return done;
}

export type Look = 'iso' | 'top';

export class PropPen {
  private readonly parts: { box: Box; draw: () => void }[] = [];

  constructor(
    readonly ctx: CanvasRenderingContext2D,
    /** Pixels for one square. */
    readonly s: number,
    /** Quarter turns, the camera's included. */
    readonly turn: number,
    readonly look: Look,
    readonly tint: string | undefined,
    readonly seed: number,
    /** How far through its round a piece that moves is, 0 to 1. */
    readonly beat = 0
  ) {}

  /** A number from 0 to 1 at a time, the same for the same piece. */
  random(salt = 0): () => number {
    return sequence(this.seed * 101 + salt);
  }

  /** East and north, turned, as the board's two axes towards the viewer. */
  board(a: number, b: number): readonly [number, number] {
    switch (this.turn & 3) {
      case 0:
        return [a, -b];
      case 1:
        return [b, a];
      case 2:
        return [-a, b];
      default:
        return [-b, -a];
    }
  }

  p(a: number, b: number, z: number): XY {
    if (this.look === 'top') {
      const [u, v] = this.board(a, b);
      return { x: u * this.s, y: v * this.s };
    }
    const [u, v] = this.board(a, b);
    return {
      x: (u - v) * this.s * Math.SQRT1_2,
      y: (u + v) * this.s * Math.SQRT1_2 * 0.5 - z * this.s * RISE,
    };
  }

  /** The part of the board and the height a part takes, which decides its order. */
  box(a0: number, b0: number, z0: number, a1: number, b1: number, z1: number): Box {
    const [ua, va] = this.board(a0, b0);
    const [ub, vb] = this.board(a1, b1);
    return {
      u0: Math.min(ua, ub),
      u1: Math.max(ua, ub),
      v0: Math.min(va, vb),
      v1: Math.max(va, vb),
      z0,
      z1,
    };
  }

  /** Keep something to draw, in its place among the other parts. */
  part(box: Box, draw: () => void): void {
    this.parts.push({ box, draw });
  }

  finish(): void {
    const order =
      this.look === 'top'
        ? [...this.parts].sort((x, y) => x.box.z1 - y.box.z1)
        : backToFront(this.parts);
    for (const part of order) {
      this.ctx.save();
      part.draw();
      this.ctx.restore();
    }
  }

  /** How much light falls on a face that looks this way, about 1 for a flat top. */
  light(n: V3): number {
    const [u, v] = this.board(n[0], n[1]);
    const length = Math.hypot(u, v, n[2]) || 1;
    return 0.56 + (0.52 * (u * LIGHT[0] + v * LIGHT[1] + n[2] * LIGHT[2])) / length;
  }

  /** Whether a face that looks this way can be seen. */
  faces(n: V3): boolean {
    if (this.look === 'top') return n[2] > 0.01 * Math.hypot(...n);
    const [u, v] = this.board(n[0], n[1]);
    return u * 0.612 + v * 0.612 + n[2] * 0.5 > 0.01 * Math.hypot(u, v, n[2]);
  }

  /** Fill a flat shape through these points. */
  shape(points: readonly V3[], colour: string, edge = true): void {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach(([a, b, z], i) => {
      const q = this.p(a, b, z);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = edge ? tone(colour, 0.68) : colour;
    ctx.lineWidth = this.s * (edge ? 0.014 : 0.008);
    ctx.stroke();
  }

  /** A flat face, shaded by the way it looks. Not drawn when it looks away. */
  face(points: readonly V3[], n: V3, colour: string, edge = true): boolean {
    if (!this.faces(n)) return false;
    this.shape(points, tone(colour, this.light(n)), edge);
    return true;
  }

  /**
   * Draw on a flat face in its own measure: `o` is its bottom left corner,
   * `ex` one square to the right along it and `ey` one square up it. Nothing
   * is drawn when the face looks away. `lit` shades a colour as the face is.
   */
  on(
    o: V3,
    ex: V3,
    ey: V3,
    draw: (ctx: CanvasRenderingContext2D, lit: (c: string) => string) => void
  ) {
    const n: V3 = [
      ex[1] * ey[2] - ex[2] * ey[1],
      ex[2] * ey[0] - ex[0] * ey[2],
      ex[0] * ey[1] - ex[1] * ey[0],
    ];
    if (!this.faces(n)) return;
    const light = this.light(n);
    const at = this.p(o[0], o[1], o[2]);
    const right = this.p(o[0] + ex[0], o[1] + ex[1], o[2] + ex[2]);
    const up = this.p(o[0] + ey[0], o[1] + ey[1], o[2] + ey[2]);
    const { ctx } = this;
    ctx.save();
    ctx.transform(right.x - at.x, right.y - at.y, up.x - at.x, up.y - at.y, at.x, at.y);
    draw(ctx, (c) => tone(c, light));
    ctx.restore();
  }

  /** The faces of a block with square corners, drawn at once. */
  block(
    a0: number,
    b0: number,
    z0: number,
    a1: number,
    b1: number,
    z1: number,
    colour: string,
    edge = true
  ) {
    this.face(
      [
        [a0, b0, z0],
        [a1, b0, z0],
        [a1, b0, z1],
        [a0, b0, z1],
      ],
      [0, -1, 0],
      colour,
      edge
    );
    this.face(
      [
        [a1, b1, z0],
        [a0, b1, z0],
        [a0, b1, z1],
        [a1, b1, z1],
      ],
      [0, 1, 0],
      colour,
      edge
    );
    this.face(
      [
        [a0, b1, z0],
        [a0, b0, z0],
        [a0, b0, z1],
        [a0, b1, z1],
      ],
      [-1, 0, 0],
      colour,
      edge
    );
    this.face(
      [
        [a1, b0, z0],
        [a1, b1, z0],
        [a1, b1, z1],
        [a1, b0, z1],
      ],
      [1, 0, 0],
      colour,
      edge
    );
    this.face(
      [
        [a0, b0, z1],
        [a1, b0, z1],
        [a1, b1, z1],
        [a0, b1, z1],
      ],
      [0, 0, 1],
      colour,
      edge
    );
  }

  /** A block as a part of its own, with anything drawn on its faces after. */
  solid(
    a0: number,
    b0: number,
    z0: number,
    a1: number,
    b1: number,
    z1: number,
    colour: string,
    then?: () => void
  ): void {
    this.part(this.box(a0, b0, z0, a1, b1, z1), () => {
      this.block(a0, b0, z0, a1, b1, z1, colour);
      then?.();
    });
  }

  /** Half the width and half the height of a level circle of this radius. */
  ring(r: number): { rx: number; ry: number } {
    return { rx: r * this.s, ry: this.look === 'top' ? r * this.s : (r * this.s) / 2 };
  }

  disc(a: number, b: number, z: number, r: number, colour: string, edge = false): void {
    const { ctx } = this;
    const at = this.p(a, b, z);
    const { rx, ry } = this.ring(r);
    ctx.beginPath();
    ctx.ellipse(at.x, at.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = tone(colour, 0.66);
      ctx.lineWidth = this.s * 0.014;
      ctx.stroke();
    }
  }

  /** The curved side of an upright drum, light on the left, drawn at once. */
  drum(
    a: number,
    b: number,
    z0: number,
    z1: number,
    r0: number,
    r1: number,
    colour: string,
    cap = true
  ) {
    const { ctx } = this;
    if (this.look === 'iso') {
      const low = this.p(a, b, z0);
      const high = this.p(a, b, z1);
      const wide = Math.max(r0, r1) * this.s;
      const g = ctx.createLinearGradient(low.x - wide, 0, low.x + wide, 0);
      g.addColorStop(0, tone(colour, 0.92));
      g.addColorStop(0.28, tone(colour, 1.12));
      g.addColorStop(0.62, tone(colour, 0.86));
      g.addColorStop(1, tone(colour, 0.58));
      ctx.beginPath();
      ctx.ellipse(low.x, low.y, r0 * this.s, (r0 * this.s) / 2, 0, 0, Math.PI);
      ctx.lineTo(high.x - r1 * this.s, high.y);
      ctx.ellipse(
        high.x,
        high.y,
        Math.max(0.01, r1 * this.s),
        Math.max(0.01, (r1 * this.s) / 2),
        0,
        Math.PI,
        0,
        true
      );
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = tone(colour, 0.5);
      ctx.lineWidth = this.s * 0.012;
      ctx.stroke();
    }
    if (cap) this.disc(a, b, z1, r1, tone(colour, 1.06), true);
  }

  drumPart(
    a: number,
    b: number,
    z0: number,
    z1: number,
    r0: number,
    r1: number,
    colour: string,
    then?: () => void
  ) {
    const r = Math.max(r0, r1) * 0.8;
    this.part(this.box(a - r, b - r, z0, a + r, b + r, z1), () => {
      this.drum(a, b, z0, z1, r0, r1, colour);
      then?.();
    });
  }

  /** A round bar between two points, drawn at once. `thick` is in squares. */
  bar(from: V3, to: V3, thick: number, colour: string): void {
    const { ctx } = this;
    const p = this.p(...from);
    const q = this.p(...to);
    ctx.lineCap = 'round';
    for (const [w, c, dx, dy] of [
      [thick, tone(colour, 0.62), 0, 0],
      [thick * 0.7, colour, -0.06, -0.06],
      [thick * 0.26, tone(colour, 1.28), -0.16, -0.16],
    ] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w * this.s;
      ctx.beginPath();
      ctx.moveTo(p.x + dx * thick * this.s, p.y + dy * thick * this.s);
      ctx.lineTo(q.x + dx * thick * this.s, q.y + dy * thick * this.s);
      ctx.stroke();
    }
  }

  barPart(from: V3, to: V3, thick: number, colour: string): void {
    const t = thick / 2;
    this.part(
      this.box(
        Math.min(from[0], to[0]) - t,
        Math.min(from[1], to[1]) - t,
        Math.min(from[2], to[2]),
        Math.max(from[0], to[0]) + t,
        Math.max(from[1], to[1]) + t,
        Math.max(from[2], to[2])
      ),
      () => this.bar(from, to, thick, colour)
    );
  }

  /**
   * A clump of leaves made of balls `[a, b, z, r]`: dark beneath, light on the
   * upper left, with small leaves along the edges.
   */
  leaves(
    balls: readonly (readonly [number, number, number, number])[],
    colour: string,
    salt = 0
  ): void {
    const { ctx, s } = this;
    const next = this.random(salt + 7);
    const spots = balls
      .map(([a, b, z, r]) => ({
        ...this.p(a, b, z),
        r: r * s,
        z,
        front: this.board(a, b).reduce((m, n) => m + n, 0),
      }))
      .sort((x, y) => (this.look === 'top' ? x.z - y.z : x.front - y.front || x.z - y.z));
    const lowest = Math.max(...spots.map((q) => q.y + q.r));
    const highest = Math.min(...spots.map((q) => q.y - q.r));
    const fringe = (x: number, y: number, r: number, fill: string, count: number) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + next() * 0.4;
        const size = r * (0.2 + next() * 0.1);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93, size, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    for (const q of spots) fringe(q.x, q.y, q.r, tone(colour, 0.55), 11);
    for (const q of spots) {
      // Higher balls take more light than lower ones.
      const up = this.look === 'top' ? 0.7 : 1 - (q.y - highest) / Math.max(1, lowest - highest);
      const body = tone(colour, 0.7 + up * 0.34);
      fringe(q.x - q.r * 0.05, q.y - q.r * 0.07, q.r * 0.9, tone(body, 0.86), 10);
      fringe(q.x - q.r * 0.13, q.y - q.r * 0.17, q.r * 0.72, body, 9);
      fringe(
        q.x - q.r * 0.24,
        q.y - q.r * 0.32,
        q.r * 0.44,
        mix(body, mix(tone(colour, 1.16), '#cfe05a', 0.2), 0.5),
        8
      );
      for (let i = 0; i < 12; i++) {
        const a = next() * Math.PI * 2;
        const d = Math.sqrt(next()) * q.r * 0.86;
        const lit = Math.cos(a) + Math.sin(a) < 0;
        ctx.fillStyle = clear(lit ? tone(colour, 1.42) : tone(colour, 0.58), lit ? 0.5 : 0.36);
        ctx.beginPath();
        ctx.ellipse(
          q.x + Math.cos(a) * d,
          q.y + Math.sin(a) * d,
          s * 0.032,
          s * 0.018,
          a,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  }

  /**
   * A rock: a ball pushed out of shape and cut into flat faces. `r` is its
   * size along the three directions.
   */
  rock(a: number, b: number, z: number, r: V3, colour: string, salt: number, moss?: string): void {
    const next = this.random(salt);
    // Each cut slices a flat side off the ball.
    const cuts = Array.from({ length: 9 }, () => {
      const x = next() * 2 - 1;
      const y = next() * 2 - 1;
      const w = next() * 1.3 - 0.2;
      const long = Math.hypot(x, y, w) || 1;
      return [x / long, y / long, w / long, 0.7 + next() * 0.22] as const;
    });
    const ring = 9;
    const rows = 5;
    const at = (i: number, j: number): V3 => {
      const angle = ((i % ring) / ring) * Math.PI * 2 + (j % 2) * (Math.PI / ring);
      const lift = (j / rows) * (Math.PI / 2);
      const d: V3 = [
        Math.cos(angle) * Math.cos(lift),
        Math.sin(angle) * Math.cos(lift),
        Math.sin(lift),
      ];
      let out = 1;
      for (const [x, y, w, k] of cuts) {
        const along = d[0] * x + d[1] * y + d[2] * w;
        if (along > k) out = Math.min(out, k / along);
      }
      return [a + d[0] * r[0] * out, b + d[1] * r[1] * out, z + d[2] * r[2] * out];
    };
    const faces: { points: V3[]; n: V3; depth: number; high: number }[] = [];
    const add = (points: V3[]) => {
      const [p, q, t] = points;
      const e: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const f: V3 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
      const n: V3 = [
        e[1] * f[2] - e[2] * f[1],
        e[2] * f[0] - e[0] * f[2],
        e[0] * f[1] - e[1] * f[0],
      ];
      const mid = points.reduce(
        (m, v) =>
          [
            m[0] + v[0] / points.length,
            m[1] + v[1] / points.length,
            m[2] + v[2] / points.length,
          ] as const,
        [0, 0, 0] as V3
      );
      const [u, v] = this.board(mid[0], mid[1]);
      faces.push({ points, n, depth: u + v + mid[2], high: (mid[2] - z) / r[2] });
    };
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < ring; i++) {
        if (j % 2 === 0) {
          add([at(i, j), at(i + 1, j), at(i, j + 1)]);
          add([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
        } else {
          add([at(i, j), at(i + 1, j), at(i + 1, j + 1)]);
          add([at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
        }
      }
    }
    add(Array.from({ length: ring }, (_, i) => at(i, rows - 1)));
    faces.sort((x, y) => x.depth - y.depth);
    for (const f of faces) {
      const c = moss && f.high > 0.72 ? mix(colour, moss, 0.75) : colour;
      // Faces a little apart in shade read as one smooth stone with planes.
      const light = this.light(f.n);
      if (this.faces(f.n)) this.shape(f.points, tone(c, 0.35 + light * 0.72), false);
    }
  }

  rockPart(a: number, b: number, r: V3, colour: string, salt: number, moss?: string): void {
    this.part(
      this.box(a - r[0] * 0.62, b - r[1] * 0.62, 0, a + r[0] * 0.62, b + r[1] * 0.62, r[2]),
      () => this.rock(a, b, 0, r, colour, salt, moss)
    );
  }
}
