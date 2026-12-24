// ============================================
// What a built scene does to walking, for the reach the tactical view shows
//
// Where the scene counts in the rules, undergrowth and furniture are Difficult
// Terrain (utils/sceneRules.ts says which), and nobody walks through a wall, a
// window or a closed door. Like the rest of the reach it is a hint: the table
// can still put a token where it likes.
//
// Pure: no React.
// ============================================

import type { WallSegment } from '@/types/walls';
import type { ZoneTerrain } from '../zoneTerrain';
import type { Cell } from './projection';

/** The spell areas' terrain with the scenery's among it: the dearest of the two counts. */
export function withRoughGround(
  terrain: ZoneTerrain | null,
  rough: ReadonlySet<number>,
  size: { width: number; height: number },
  cols: number
): ZoneTerrain | null {
  if (rough.size === 0) return terrain;
  return (origin) => {
    const step = terrain?.(origin) ?? { extra: 0, halved: false, blocked: false };
    if (step.extra >= 1) return step;
    for (let y = origin.y; y < origin.y + size.height; y++)
      for (let x = origin.x; x < origin.x + size.width; x++)
        if (rough.has(y * cols + x)) return { ...step, extra: 1 };
    return step;
  };
}

/** Whether a step from one square to a neighbour goes through a wall; its ends count, so no corner is cut. */
export type Crossing = (from: Cell, to: Cell) => boolean;

export function wallCrossing(
  walls: readonly WallSegment[],
  rows: number,
  gridSize: number
): Crossing | null {
  const lines = walls
    .filter((wall) => wall.type !== 'door-open')
    .map((wall) => ({
      a: { x: wall.x1 / gridSize, y: rows - wall.y1 / gridSize },
      b: { x: wall.x2 / gridSize, y: rows - wall.y2 / gridSize },
    }));
  if (lines.length === 0) return null;
  // Filed under every square a wall runs by, so that a step asks only about its own.
  const near = new Map<string, typeof lines>();
  for (const line of lines) {
    const [left, right] = [Math.min(line.a.x, line.b.x), Math.max(line.a.x, line.b.x)];
    const [low, high] = [Math.min(line.a.y, line.b.y), Math.max(line.a.y, line.b.y)];
    for (let y = Math.floor(low - 0.51); y <= Math.floor(high + 0.51); y++) {
      for (let x = Math.floor(left - 0.51); x <= Math.floor(right + 0.51); x++) {
        const key = `${x},${y}`;
        const list = near.get(key);
        if (list) list.push(line);
        else near.set(key, [line]);
      }
    }
  }
  const side = (a: Cell, b: Cell, p: Cell) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return (from, to) => {
    const p = { x: from.x + 0.5, y: from.y + 0.5 };
    const q = { x: to.x + 0.5, y: to.y + 0.5 };
    return (near.get(`${from.x},${from.y}`) ?? []).some(
      ({ a, b }) => side(p, q, a) * side(p, q, b) <= 1e-9 && side(a, b, p) * side(a, b, q) < 0
    );
  };
}
