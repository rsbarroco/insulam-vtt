// ============================================
// What each drawn wall looks like on the tactical board, and which are cut
//
// A wall stands full height unless the room it belongs to lies behind it, as
// the camera is turned: then it is cut low, so that the inside shows. Rooms
// are found from the walls themselves: squares closed in by them, with a gap
// no wider than a square taken as closed, so that an open doorway does not
// make a room a part of the open ground.
//
// Its material is the wall's own, the map's, or what the ground beside it
// suggests. A wall over a map's picture keeps the discreet look.
//
// Pure: no React, no canvas.
// ============================================

import type { WallSegment } from '@/types/walls';
import { GROUNDS, type MapScene, type WallMaterial } from '@/utils/mapScene';
import { wallsOfRoom } from '@/utils/sceneRules';
import { heightAt, inBounds, type HeightGrid } from './heightGrid';
import type { Point } from './projection';

export interface WallBoard {
  readonly cols: number;
  readonly rows: number;
  readonly gridSize: number;
}

/** Whether a viewer knows a square; null, they know them all. */
export type Known = ((x: number, y: number) => boolean) | null;

/** A rise that is itself a wall: a line along the face of it is only its edge. */
export const FACE = 4;

/** The ends of a wall in squares, y counted up from the south edge. */
export function wallEnds(wall: WallSegment, { gridSize, rows }: WallBoard): [Point, Point] {
  return [
    { x: wall.x1 / gridSize, y: rows - wall.y1 / gridSize },
    { x: wall.x2 / gridSize, y: rows - wall.y2 / gridSize },
  ];
}

// ── Rooms ─────────────────────────────────────────────────────────────────

/** Whether the line from `p` to `q` meets the one from `a` to `b`, ends included. */
function meet(p: Point, q: Point, a: Point, b: Point): boolean {
  const side = (o: Point, s: Point, t: Point) =>
    (s.x - o.x) * (t.y - o.y) - (s.y - o.y) * (t.x - o.x);
  const near = 1e-6;
  const [d1, d2] = [side(a, b, p), side(a, b, q)];
  const [d3, d4] = [side(p, q, a), side(p, q, b)];
  return d1 * d2 < -near && d3 * d4 <= near;
}

/**
 * The squares that are inside: closed in by walls, doors and faces of rock on
 * every side. 1 for each such square, row by row from the bottom left. What is
 * not `known` is only taken for a way out where a place has more sides open to
 * it than closed: half a room that is seen is a room, a lamp's light on a
 * field is not.
 */
export function indoorSquares(
  walls: readonly WallSegment[],
  board: WallBoard,
  heights: HeightGrid | null,
  known: Known = null
): Uint8Array {
  const { cols, rows } = board;
  /** Closed edges: to the west of (x, y), and to the south of it. */
  const west = new Uint8Array((cols + 1) * rows);
  const south = new Uint8Array(cols * (rows + 1));
  for (const wall of walls) {
    const [a, b] = wallEnds(wall, board);
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - 0.5));
    const x1 = Math.min(cols, Math.ceil(Math.max(a.x, b.x) + 0.5));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - 0.5));
    const y1 = Math.min(rows, Math.ceil(Math.max(a.y, b.y) + 0.5));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const here = { x: x + 0.5, y: y + 0.5 };
        if (y < rows && meet({ x: x - 0.5, y: y + 0.5 }, here, a, b)) west[y * (cols + 1) + x] = 1;
        if (x < cols && meet({ x: x + 0.5, y: y - 0.5 }, here, a, b)) south[y * cols + x] = 1;
      }
    }
  }
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows;
  const apart = (x: number, y: number, nx: number, ny: number) =>
    heights !== null && Math.abs(heightAt(heights, x, y) - heightAt(heights, nx, ny)) >= FACE;
  if (heights) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (x > 0 && apart(x, y, x - 1, y)) west[y * (cols + 1) + x] = 1;
        if (y > 0 && apart(x, y, x, y - 1)) south[y * cols + x] = 1;
      }
    }
  }
  /** Whether a wall comes to the corner at the south-west of (x, y). */
  const corner = new Uint8Array((cols + 1) * (rows + 1));
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      const touched =
        (y < rows && west[y * (cols + 1) + x]) ||
        (y > 0 && west[(y - 1) * (cols + 1) + x]) ||
        (x < cols && south[y * cols + x]) ||
        (x > 0 && south[y * cols + x - 1]);
      if (touched) corner[y * (cols + 1) + x] = 1;
    }
  }
  const cornerAt = (x: number, y: number) => corner[y * (cols + 1) + x] === 1;
  const shutWest = (x: number, y: number) =>
    west[y * (cols + 1) + x] === 1 || (cornerAt(x, y) && cornerAt(x, y + 1));
  const shutSouth = (x: number, y: number) =>
    south[y * cols + x] === 1 || (cornerAt(x, y) && cornerAt(x + 1, y));

  const part = new Int32Array(cols * rows).fill(-1);
  /** How much of the board's edge each part is open to. */
  const edges: number[] = [];
  /** Parts not wholly known that are more open than closed in. */
  const vague: boolean[] = [];
  for (let start = 0; start < part.length; start++) {
    if (part[start] !== -1 || (known && !known(start % cols, Math.floor(start / cols)))) continue;
    const id = edges.length;
    let edge = 0;
    let dim = 0;
    let closed = 0;
    part[start] = id;
    const stack = [start];
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % cols;
      const y = Math.floor(at / cols);
      const go = (nx: number, ny: number, shut: boolean, walled: boolean) => {
        if (!open(nx, ny)) {
          if (!walled) edge++;
          return;
        }
        const to = ny * cols + nx;
        if (shut) closed++;
        else if (known && !known(nx, ny)) dim++;
        else if (part[to] === -1) {
          part[to] = id;
          stack.push(to);
        }
      };
      go(x - 1, y, shutWest(x, y), west[y * (cols + 1) + x] === 1);
      go(x + 1, y, shutWest(x + 1, y), west[y * (cols + 1) + x + 1] === 1);
      go(x, y - 1, shutSouth(x, y), south[y * cols + x] === 1);
      go(x, y + 1, shutSouth(x, y + 1), south[(y + 1) * cols + x] === 1);
    }
    edges.push(edge);
    vague.push(dim > 0 && dim + edge > closed);
  }
  // The open ground is what reaches a good part of the board's edge, or the
  // most of it: a room built against the edge is a room all the same.
  const most = Math.max(0, ...edges);
  const outside = edges.map(
    (edge, id) => vague[id] || (edge > 0 && (edge === most || edge >= (cols + rows) * 2 * 0.25))
  );
  const inside = new Uint8Array(cols * rows);
  part.forEach((id, at) => {
    if (id !== -1 && !outside[id]) inside[at] = 1;
  });
  return inside;
}

// ── Materials ─────────────────────────────────────────────────────────────

const ground = (name: (typeof GROUNDS)[number]) => GROUNDS.indexOf(name);
const NONE = ground('none');
const WOOD = ground('wood');
const HARD = new Set([ground('stone'), ground('cobble'), ground('lava'), ground('water'), ground('rock')]);

/** What is beside a wall: the squares on either side of it, sampled along it. */
function besideWall(wall: WallSegment, board: WallBoard): [Point, Point][] {
  const [a, b] = wallEnds(wall, board);
  const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (-(b.y - a.y) / long) * 0.5, y: ((b.x - a.x) / long) * 0.5 };
  const steps = Math.min(40, Math.max(1, Math.round(long)));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 0.5) / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    return [
      { x: Math.floor(x + n.x), y: Math.floor(y + n.y) },
      { x: Math.floor(x - n.x), y: Math.floor(y - n.y) },
    ];
  });
}

/** What a wall that says nothing of itself is taken to be made of. */
function suggested(
  wall: WallSegment,
  scene: MapScene | null,
  heights: HeightGrid | null,
  board: WallBoard,
  hasPicture: boolean,
  known: Known
): WallMaterial {
  if (!scene) return 'low';
  const shown = ({ x, y }: Point) => inBounds(board, x, y) && (!known || known(x, y));
  const beside = besideWall(wall, board);
  const faces = beside.filter(
    ([p, q]) =>
      shown(p) &&
      shown(q) &&
      Math.abs(heightAt(heights, p.x, p.y) - heightAt(heights, q.x, q.y)) >= FACE
  );
  if (faces.length * 2 > beside.length) return 'rock';
  let [wood, hard, built] = [0, 0, 0];
  for (const at of beside.flat()) {
    if (!shown(at)) continue;
    const { x, y } = at;
    const here = scene.ground[y * scene.cols + x];
    if (here !== NONE) built++;
    if (here === WOOD) wood++;
    if (HARD.has(here)) hard++;
  }
  if (built === 0) return hasPicture ? 'low' : 'stone';
  if (wood > 0) return 'plaster';
  return hard > 0 ? 'stone' : 'planks';
}

/**
 * What each wall is made of: what it says itself; for a house's own walls,
 * what houses are built of; what the map says; or what is beside it.
 */
export function wallMaterials(
  walls: readonly WallSegment[],
  scene: MapScene | null,
  heights: HeightGrid | null,
  board: WallBoard,
  hasPicture: boolean,
  known: Known = null
): Map<string, WallMaterial> {
  const fits = scene && scene.cols === board.cols && scene.rows === board.rows ? scene : null;
  const housed = new Map<string, WallMaterial>();
  for (const prop of fits?.props ?? []) {
    if (!prop.room) continue;
    for (const wall of wallsOfRoom(prop, fits!, walls, board.gridSize))
      housed.set(wall.id, prop.kind === 'tower' ? 'stone' : 'plaster');
  }
  return new Map(
    walls.map((wall) => [
      wall.id,
      wall.material ??
        housed.get(wall.id) ??
        fits?.wallMaterial ??
        suggested(wall, fits, heights, board, hasPicture, known),
    ])
  );
}

// ── Which are cut ─────────────────────────────────────────────────────────

/**
 * How a stretch of wall stands: whole, behind the room it closes in; at the
 * height of a yard wall, out in the open; cut off low, before a room; or as
 * only the edge of the rock it runs along.
 */
export type WallStand = 'full' | 'half' | 'cut' | 'crest';

/** What is known of the square on one side of a wall. Off the board there is none. */
export interface Beside {
  readonly known: boolean;
  readonly indoors: boolean;
  readonly height: number;
}

/**
 * How a stretch stands, by the squares behind it and before it as the camera
 * sees them. A room behind it must show, whatever is before it.
 */
export function wallStand(
  far: Beside | null,
  near: Beside | null,
  material: WallMaterial
): WallStand {
  if (
    material === 'rock' &&
    far?.known &&
    near?.known &&
    Math.abs(far.height - near.height) >= FACE
  )
    return 'crest';
  if (far?.known && far.indoors) return 'cut';
  return near?.known && near.indoors ? 'full' : 'half';
}

/** What wallPieces needs to know of the walls as buildings. */
export interface WallLooks {
  /** By the wall's id. */
  readonly materials: ReadonlyMap<string, WallMaterial>;
  readonly indoors: Uint8Array;
}
