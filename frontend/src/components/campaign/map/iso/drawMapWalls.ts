// ============================================
// The walls and doors of the top-down view, standing on the tactical board
//
// A wall there is a line in map pixels that blocks sight. Here it is a low,
// see-through screen along the same line. It is cut where it crosses from one
// square to the next, and each piece is drawn with the nearer of the squares
// it stands between, so what is in front of it hides it and what is behind it
// shows through.
//
// Who may see which wall is the top-down view's rule (shownWalls), and who
// may open which door is doorAccess.ts's.
//
// Pure: no React.
// ============================================

import type { WallSegment } from '@/types/walls';
import { heightAt, type HeightGrid } from './heightGrid';
import {
  cellDepth,
  isoMetrics,
  projectPoint,
  type Cell,
  type IsoView,
  type Point,
} from './projection';
import { isKnown, type SceneSight } from './sceneSight';

type Ctx = CanvasRenderingContext2D;

const isDoor = (wall: WallSegment) => wall.type.startsWith('door');

/**
 * The walls a viewer is shown, as the top-down view shows them: the DM all of
 * them; anyone else the doors they can see, and the plain walls and windows
 * only without dynamic lighting, where darkness does not already mark them.
 */
export function shownWalls(
  walls: readonly WallSegment[],
  viewer: {
    isDM: boolean;
    lightingEnabled: boolean;
    canSee: (x: number, y: number) => boolean;
  }
): readonly WallSegment[] {
  if (viewer.isDM) return walls;
  if (!viewer.lightingEnabled) return walls;
  return walls.filter(
    (wall) => isDoor(wall) && viewer.canSee((wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2)
  );
}

interface Piece {
  readonly wall: WallSegment;
  /** Its ends, in cell space. */
  readonly a: Point;
  readonly b: Point;
  readonly height: number;
  /** It is nearer the viewer than the middle of its square. */
  readonly inFront: boolean;
  /** The piece with the middle of the wall in it, which carries a door's mark. */
  readonly middle: boolean;
  readonly dark: number;
}

/** The low walls' height, and a door's, in squares. */
const WALL_CELLS = 0.5;
const DOOR_CELLS = 0.85;

/** How near a wall may run to the line between two squares and still count as on it, in squares. */
const ON_LINE = 0.04;

export type WallPieces = ReadonlyMap<string, readonly Piece[]>;

/** Cut the walls into pieces, filed under the square each is drawn with. */
export function wallPieces(
  walls: readonly WallSegment[],
  view: IsoView,
  heights: HeightGrid | null,
  sight: SceneSight | null | undefined
): WallPieces {
  const filed = new Map<string, Piece[]>();
  const inside = (cell: Cell) =>
    cell.x >= 0 && cell.y >= 0 && cell.x < view.cols && cell.y < view.rows;
  const { gridSize, rows } = view;
  for (const wall of walls) {
    const from = { x: wall.x1 / gridSize, y: rows - wall.y1 / gridSize };
    const to = { x: wall.x2 / gridSize, y: rows - wall.y2 / gridSize };
    const cuts = new Set([0, 1]);
    for (const axis of ['x', 'y'] as const) {
      const span = to[axis] - from[axis];
      if (Math.abs(span) < ON_LINE * 2) continue;
      const low = Math.min(from[axis], to[axis]);
      const high = Math.max(from[axis], to[axis]);
      for (let line = Math.ceil(low); line <= high; line++) {
        const t = (line - from[axis]) / span;
        if (t > 0.001 && t < 0.999) cuts.add(t);
      }
    }
    const order = [...cuts].sort((p, q) => p - q);
    for (let i = 0; i + 1 < order.length; i++) {
      const point = (t: number): Point => ({
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
      });
      const a = point(order[i]);
      const b = point(order[i + 1]);
      const mid = point((order[i] + order[i + 1]) / 2);
      // The squares it stands between, or the one it crosses.
      const beside: Cell[] = [];
      const on = (axis: 'x' | 'y') =>
        Math.abs(a[axis] - Math.round(mid[axis])) < ON_LINE &&
        Math.abs(b[axis] - Math.round(mid[axis])) < ON_LINE;
      if (on('x')) {
        const x = Math.round(mid.x);
        beside.push({ x: x - 1, y: Math.floor(mid.y) }, { x, y: Math.floor(mid.y) });
      } else if (on('y')) {
        const y = Math.round(mid.y);
        beside.push({ x: Math.floor(mid.x), y: y - 1 }, { x: Math.floor(mid.x), y });
      } else beside.push({ x: Math.floor(mid.x), y: Math.floor(mid.y) });
      const squares = beside.filter(inside);
      const known = squares.filter((cell) => isKnown(sight, cell));
      if (known.length === 0) continue;
      const nearest = squares.reduce((p, q) => (cellDepth(q, view) > cellDepth(p, view) ? q : p));
      const depth = cellDepth({ x: mid.x - 0.5, y: mid.y - 0.5 }, view);
      const middle = order[i] <= 0.5 && order[i + 1] > 0.5;
      const key = `${nearest.x},${nearest.y}`;
      const piece: Piece = {
        wall,
        a,
        b,
        height: Math.max(...known.map((cell) => heightAt(heights, cell.x, cell.y))),
        inFront: depth > cellDepth(nearest, view) + 0.01,
        middle,
        dark: sight
          ? Math.min(...known.map((cell) => sight.shade[cell.y * sight.cols + cell.x]))
          : 0,
      };
      const list = filed.get(key);
      if (list) list.push(piece);
      else filed.set(key, [piece]);
    }
  }
  return filed;
}

type Rgb = readonly [number, number, number];
/** The faces and the top line of each kind, in the hues the top-down view gives them. */
const LOOKS: Record<WallSegment['type'], { face: Rgb; line: Rgb; solid: number }> = {
  wall: { face: [120, 112, 140], line: [226, 220, 240], solid: 0.34 },
  window: { face: [147, 197, 253], line: [205, 230, 255], solid: 0.26 },
  'door-closed': { face: [136, 90, 58], line: [196, 181, 253], solid: 0.9 },
  'door-locked': { face: [136, 90, 58], line: [252, 130, 130], solid: 0.9 },
  'door-open': { face: [136, 90, 58], line: [134, 239, 172], solid: 0.22 },
};

const shade = (colour: Rgb, alpha: number, dark: number) =>
  `rgba(${colour.map((c) => Math.round(c * (1 - dark * 0.75))).join(', ')}, ${alpha})`;

function drawPiece(ctx: Ctx, piece: Piece, view: IsoView, zoom: number, pointed: boolean): void {
  const { wall, a, b, height, dark } = piece;
  const look = LOOKS[wall.type];
  const door = isDoor(wall);
  const up = view.gridSize * (door ? DOOR_CELLS : WALL_CELLS);
  const p = projectPoint(a.x, a.y, height, view);
  const q = projectPoint(b.x, b.y, height, view);
  const lift = (point: Point, by = up): Point => ({ x: point.x, y: point.y - by });
  const shape = (points: readonly Point[]) => {
    ctx.beginPath();
    points.forEach((at, i) => (i ? ctx.lineTo(at.x, at.y) : ctx.moveTo(at.x, at.y)));
    ctx.closePath();
  };
  const line = (from: Point, to: Point, colour: string, width: number) => {
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(width * view.gridSize, 1.2 / zoom);
    ctx.stroke();
  };

  shape([p, q, lift(q), lift(p)]);
  ctx.fillStyle = shade(look.face, look.solid, dark);
  ctx.fill();
  if (door && wall.type !== 'door-open') {
    // Two rails across the planks.
    for (const share of [0.28, 0.72])
      line(lift(p, up * share), lift(q, up * share), shade([84, 54, 38], 0.9, dark), 0.035);
  }
  line(p, q, shade([40, 30, 50], 0.45, dark), 0.02);
  line(
    lift(p),
    lift(q),
    shade(look.line, pointed ? 1 : door ? 0.95 : 0.8, dark),
    pointed ? 0.07 : 0.04
  );
}

/** What belongs to a door as a whole: its two posts, and its leaf or its lock. */
function drawDoorMark(ctx: Ctx, piece: Piece, view: IsoView, zoom: number, pointed: boolean): void {
  const { wall, height, dark } = piece;
  const { gridSize, rows } = view;
  const at = (x: number, y: number, lift = 0): Point => {
    const p = projectPoint(x / gridSize, rows - y / gridSize, height, view);
    return { x: p.x, y: p.y - lift * gridSize };
  };
  const look = LOOKS[wall.type];
  ctx.lineCap = 'round';
  for (const [x, y] of [
    [wall.x1, wall.y1],
    [wall.x2, wall.y2],
  ]) {
    ctx.beginPath();
    const foot = at(x, y);
    const top = at(x, y, DOOR_CELLS + 0.06);
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(top.x, top.y);
    ctx.strokeStyle = shade([72, 46, 34], 0.95, dark);
    ctx.lineWidth = gridSize * 0.075;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  if (wall.type === 'door-open') {
    // The leaf, swung a quarter turn about its first post.
    const ex = wall.x1 + (wall.y2 - wall.y1) * 0.8;
    const ey = wall.y1 - (wall.x2 - wall.x1) * 0.8;
    const corners = [
      at(wall.x1, wall.y1),
      at(ex, ey),
      at(ex, ey, DOOR_CELLS),
      at(wall.x1, wall.y1, DOOR_CELLS),
    ];
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = shade(look.face, 0.8, dark);
    ctx.fill();
    ctx.strokeStyle = shade(look.line, pointed ? 1 : 0.85, dark);
    ctx.lineWidth = Math.max(gridSize * 0.03, 1 / zoom);
    ctx.stroke();
    return;
  }
  const knob = at(
    wall.x1 + (wall.x2 - wall.x1) * (wall.type === 'door-locked' ? 0.5 : 0.8),
    wall.y1 + (wall.y2 - wall.y1) * (wall.type === 'door-locked' ? 0.5 : 0.8),
    DOOR_CELLS * 0.5
  );
  ctx.beginPath();
  ctx.arc(knob.x, knob.y, gridSize * (wall.type === 'door-locked' ? 0.1 : 0.05), 0, Math.PI * 2);
  ctx.fillStyle =
    wall.type === 'door-locked' ? 'rgb(220, 70, 66)' : shade([235, 200, 120], 1, dark);
  ctx.fill();
}

export interface WallPainter {
  /** Whether any piece is drawn with a square, on the canvas or off it. */
  holds(key: string): boolean;
  /** Pieces that stand behind what is on a square, or in front of it. */
  draw(key: string, inFront: boolean): void;
}

export function paintWalls(
  ctx: Ctx,
  pieces: WallPieces,
  view: IsoView,
  zoom: number,
  pointedId: string | null | undefined
): WallPainter {
  return {
    holds: (key) => pieces.has(key),
    draw(key, inFront) {
      const list = pieces.get(key);
      if (!list) return;
      for (const piece of list) {
        if (piece.inFront !== inFront) continue;
        const pointed = piece.wall.id === pointedId;
        drawPiece(ctx, piece, view, zoom, pointed);
        if (piece.middle && isDoor(piece.wall)) drawDoorMark(ctx, piece, view, zoom, pointed);
      }
    },
  };
}

function distanceTo(at: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length));
  return Math.hypot(at.x - (a.x + dx * t), at.y - (a.y + dy * t));
}

/**
 * The door shown at an iso pixel, nearest the viewer first: on its panel, or
 * within `slop` pixels of its foot. Only among the doors given.
 */
export function pickDoor(
  at: Point,
  doors: readonly WallSegment[],
  view: IsoView,
  heights: HeightGrid | null,
  sight: SceneSight | null | undefined,
  slop: number
): WallSegment | null {
  const { stepH } = isoMetrics(view.gridSize);
  const up = view.gridSize * DOOR_CELLS;
  let found: WallSegment | null = null;
  let foundDepth = -Infinity;
  for (const door of doors) {
    if (!isDoor(door)) continue;
    for (const [, list] of wallPieces([door], view, heights, sight)) {
      for (const { a, b, height } of list) {
        const p = projectPoint(a.x, a.y, height, view);
        const q = projectPoint(b.x, b.y, height, view);
        const depth = p.y + q.y + height * stepH * 2;
        if (depth <= foundDepth) continue;
        const [l, r] = p.x <= q.x ? [p, q] : [q, p];
        const share = r.x === l.x ? 0 : (at.x - l.x) / (r.x - l.x);
        const foot = l.y + (r.y - l.y) * share;
        const onPanel = share >= 0 && share <= 1 && at.y <= foot && at.y >= foot - up;
        if (!onPanel && distanceTo(at, p, q) > slop) continue;
        found = door;
        foundDepth = depth;
      }
    }
  }
  return found;
}
