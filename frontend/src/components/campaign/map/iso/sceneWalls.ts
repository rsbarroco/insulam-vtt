// ============================================
// Drawing walls and doors on the tactical board
//
// The walls are the map's own, the same the top-down view draws: lines in map
// pixels. Here they are put down by the squares: a line from corner to
// corner, a rectangle, or a door or a window in the edge of a square, which
// cuts the wall it goes into. Each change is what the walls gain and lose, so
// it can be saved, and undone, together with the scene.
//
// Pure: no React.
// ============================================

import type { WallSegment, WallType } from '@/types/walls';
import { wallToMap, wallToSquares, type StampWall, type WallEdit } from '@/utils/sceneStamp';
import type { WallMaterial } from '@/utils/mapScene';
import type { Point } from './projection';

/** What the wall tool does on the board. */
export type WallMode = 'line' | 'room' | 'door' | 'locked' | 'window' | 'paint' | 'erase';

export type WallChange = WallEdit<WallSegment>;

export interface WallBoard {
  readonly cols: number;
  readonly rows: number;
  readonly gridSize: number;
}

/** How near the pointer must be to a wall to mean it, in squares. */
const REACH = 0.4;

const clamp = (value: number, most: number) => Math.max(0, Math.min(value, most));

/** The corner of the squares nearest a point of the board. */
export function nearestCorner(at: Point, board: WallBoard): Point {
  return { x: clamp(Math.round(at.x), board.cols), y: clamp(Math.round(at.y), board.rows) };
}

const inSquares = (wall: WallSegment, board: WallBoard) => wallToSquares(wall, board);

/** How far a point is from a wall, and where along it is nearest, as a fraction. */
function along(at: Point, wall: StampWall): { far: number; t: number; long: number } {
  const [dx, dy] = [wall.x2 - wall.x1, wall.y2 - wall.y1];
  const long = Math.hypot(dx, dy);
  const t = long ? clamp(((at.x - wall.x1) * dx + (at.y - wall.y1) * dy) / (long * long), 1) : 0;
  return { far: Math.hypot(at.x - wall.x1 - dx * t, at.y - wall.y1 - dy * t), t, long };
}

/** The wall under the pointer, or null. */
export function wallNear(
  at: Point,
  walls: readonly WallSegment[],
  board: WallBoard
): WallSegment | null {
  let best: WallSegment | null = null;
  let nearest = REACH;
  for (const wall of walls) {
    const { far } = along(at, inSquares(wall, board));
    // The last drawn of two on one line, as the one on top.
    if (far > nearest) continue;
    nearest = far;
    best = wall;
  }
  return best;
}

type Ends = Omit<StampWall, 'type'>;
const samePlace = (a: Ends, b: Ends) =>
  (a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2) ||
  (a.x1 === b.x2 && a.y1 === b.y2 && a.x2 === b.x1 && a.y2 === b.y1);

/** Lines added to the walls, but for the ones that are there already. */
export function addLines(
  lines: readonly StampWall[],
  walls: readonly WallSegment[],
  board: WallBoard,
  newId: () => string,
  /** What they are made of; absent, as the map says. */
  material?: WallMaterial
): WallChange | null {
  const there = walls.map((wall) => inSquares(wall, board));
  const add = lines
    .filter((line) => line.x1 !== line.x2 || line.y1 !== line.y2)
    .filter((line) => !there.some((wall) => samePlace(wall, line)))
    .map((line) => wallToMap({ ...line, ...(material ? { material } : {}) }, board, newId()));
  return add.length > 0 ? { add, remove: [] } : null;
}

/** The lines a drag from one corner to another draws: itself, or the rectangle between them. */
export function draggedLines(from: Point, to: Point, mode: 'line' | 'room'): StampWall[] {
  const line = (x1: number, y1: number, x2: number, y2: number): StampWall => ({
    x1,
    y1,
    x2,
    y2,
    type: 'wall',
  });
  if (from.x === to.x && from.y === to.y) return [];
  if (mode === 'line' || from.x === to.x || from.y === to.y)
    return [line(from.x, from.y, to.x, to.y)];
  return [
    line(from.x, from.y, to.x, from.y),
    line(to.x, from.y, to.x, to.y),
    line(to.x, to.y, from.x, to.y),
    line(from.x, to.y, from.x, from.y),
  ];
}

/** The edge of a square nearest a point, a square long. */
function nearestEdge(at: Point, board: WallBoard): Ends {
  const x = clamp(Math.floor(at.x), board.cols - 1);
  const y = clamp(Math.floor(at.y), board.rows - 1);
  const [fx, fy] = [at.x - x, at.y - y];
  const least = Math.min(fx, 1 - fx, fy, 1 - fy);
  if (least === fx) return { x1: x, y1: y, x2: x, y2: y + 1 };
  if (least === 1 - fx) return { x1: x + 1, y1: y, x2: x + 1, y2: y + 1 };
  if (least === fy) return { x1: x, y1: y, x2: x + 1, y2: y };
  return { x1: x, y1: y + 1, x2: x + 1, y2: y + 1 };
}

/**
 * A door or a window where the pointer is. In a wall it takes a square's
 * length of it, on the squares' own lines where the wall runs along them, and
 * what is left on either side stays; a door or a window that is there already
 * becomes the new kind; with no wall near, it stands in the nearest edge of a
 * square by itself. Null when it is there already.
 */
export function putInWall(
  at: Point,
  type: WallType,
  walls: readonly WallSegment[],
  board: WallBoard,
  newId: () => string,
  /** What it is made of when it stands by itself; in a wall it is of that wall. */
  material?: WallMaterial
): WallChange | null {
  const wall = wallNear(at, walls, board);
  if (!wall) {
    const edge = { ...nearestEdge(at, board), type, ...(material ? { material } : {}) };
    return { add: [wallToMap(edge, board, newId())], remove: [] };
  }
  if (wall.type === type) return null;
  const line = inSquares(wall, board);
  const { t, long } = along(at, line);
  const own = line.material ? { material: line.material } : {};
  const whole = (ends: Ends, kind: WallType) =>
    wallToMap({ ...ends, ...own, type: kind }, board, newId());
  // Another kind of opening, or a wall no longer than one: all of it changes.
  if (wall.type !== 'wall' || long <= 1.01) return { add: [whole(line, type)], remove: [wall] };
  const [ux, uy] = [(line.x2 - line.x1) / long, (line.y2 - line.y1) / long];
  // How far the wall's start is past a line of the squares, for a wall along them.
  const start = ux !== 0 ? line.x1 : line.y1;
  const forward = ux !== 0 ? ux : uy;
  const straight = Math.abs(ux) > 0.999 || Math.abs(uy) > 0.999;
  let from = t * long - 0.5;
  if (straight) {
    const on = Math.floor(start + forward * t * long);
    from = forward > 0 ? on - start : start - on - 1;
  }
  from = clamp(from, long - 1);
  const spot = (d: number) => ({ x: line.x1 + ux * d, y: line.y1 + uy * d });
  const piece = (a: number, b: number, kind: WallType) => {
    const [p, q] = [spot(a), spot(b)];
    return whole({ x1: p.x, y1: p.y, x2: q.x, y2: q.y }, kind);
  };
  return {
    add: [
      ...(from > 0.02 ? [piece(0, from, 'wall')] : []),
      piece(from, from + 1, type),
      ...(from + 1 < long - 0.02 ? [piece(from + 1, long, 'wall')] : []),
    ],
    remove: [wall],
  };
}

/** A wall made of something else, or again of what the map says. Null when it is already. */
export function withMaterial(
  wall: WallSegment,
  material: WallMaterial | undefined,
  newId: () => string
): WallChange | null {
  if (wall.material === material) return null;
  const { material: _was, ...rest } = wall;
  return { add: [{ ...rest, id: newId(), ...(material ? { material } : {}) }], remove: [wall] };
}
