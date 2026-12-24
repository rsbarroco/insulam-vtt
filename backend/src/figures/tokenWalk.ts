// ============================================
// Which way a token faces after a move, and the squares it walks.
// Byte-identical in backend/src/figures and frontend/src/figures
// (visionParity.test.ts checks): the server stores the facing a move ends
// with, and the client turns the figure the same way as it walks there.
//
// Facing is only for looks. No rule reads it.
// ============================================

import type { Facing } from './types';

export interface Square {
  x: number;
  y: number;
}

/** The most squares a move's path may list; a longer one is walked straight. */
export const MAX_WALK_SQUARES = 200;

/**
 * The way a step looks, from map cells (x east, y north). A diagonal step
 * goes two ways at once: it keeps the facing the token has when that is one
 * of them, and otherwise looks along the longer side, east or west on a tie.
 * No step at all keeps the facing.
 */
export function stepFacing(from: Square, to: Square, current?: Facing): Facing | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return current;
  const across: Facing | null = dx === 0 ? null : dx > 0 ? 1 : 3;
  const along: Facing | null = dy === 0 ? null : dy > 0 ? 0 : 2;
  if (across === null) return along as Facing;
  if (along === null) return across;
  if (Math.abs(dx) === Math.abs(dy)) return current === along ? along : across;
  return Math.abs(dx) > Math.abs(dy) ? across : along;
}

/** The squares of the straightest walk between two squares, from the first step to the last square. */
export function straightWalk(from: Square, to: Square): Square[] {
  const squares: Square[] = [];
  const at = { x: from.x, y: from.y };
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let i = 1; i <= steps; i++) {
    at.x = Math.round(from.x + ((to.x - from.x) * i) / steps);
    at.y = Math.round(from.y + ((to.y - from.y) * i) / steps);
    squares.push({ x: at.x, y: at.y });
  }
  return squares;
}

/**
 * The path a move says it took, when it is one: a list of whole squares,
 * each next to the one before, from beside `from` to `to`. Anything else is
 * null, and the move is walked straight. Rebuilt from x and y, so nothing
 * that arrives beside them is passed on.
 */
export function walkedPath(raw: unknown, from: Square, to: Square): Square[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_WALK_SQUARES) return null;
  const squares: Square[] = [];
  let before = from;
  for (const entry of raw as unknown[]) {
    if (entry === null || typeof entry !== 'object') return null;
    const { x, y } = entry as Partial<Square>;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    const square = { x: x as number, y: y as number };
    if (Math.max(Math.abs(square.x - before.x), Math.abs(square.y - before.y)) !== 1) return null;
    squares.push(square);
    before = square;
  }
  return before.x === to.x && before.y === to.y ? squares : null;
}

/** The facing a token has after walking these squares from `from`. */
export function facingAfterWalk(
  from: Square,
  squares: readonly Square[],
  current?: Facing
): Facing | undefined {
  let facing = current;
  let before = from;
  for (const square of squares) {
    facing = stepFacing(before, square, facing);
    before = square;
  }
  return facing;
}
