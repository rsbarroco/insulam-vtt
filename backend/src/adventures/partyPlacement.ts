// ============================================
// Where the party's tokens arrive in a scene
//
// Pure: no database. The tokens take the scene's entry squares in order, one
// each; one with no square left, or whose square is taken, stands on the
// nearest open square.
// ============================================

import type { TileHeights } from '../utils/tileHeights';

interface Standing {
  position: { x: number; y: number };
  size: { width: number; height: number };
}

export interface Board {
  width: number;
  height: number;
  heights: TileHeights | null;
}

const squaresOf = ({ position, size }: Standing): string[] => {
  const squares: string[] = [];
  for (let dy = 0; dy < size.height; dy++) {
    for (let dx = 0; dx < size.width; dx++) squares.push(`${Math.floor(position.x) + dx},${Math.floor(position.y) + dy}`);
  }
  return squares;
};

/**
 * A place for each of `arriving`, in order. `wanted` is where it stood when
 * the scene was left, which it has back while nobody else stands there.
 */
export function placeParty<T extends Standing>(
  arriving: ReadonlyArray<{ token: T; wanted?: { x: number; y: number } }>,
  entry: ReadonlyArray<{ x: number; y: number }>,
  standing: readonly Standing[],
  board: Board
): Array<{ x: number; y: number }> {
  const taken = new Set(standing.flatMap(squaresOf));
  const blocked = board.heights?.blocked;
  const free = (position: { x: number; y: number }, size: Standing['size']): boolean =>
    position.x >= 0 &&
    position.y >= 0 &&
    position.x + size.width <= board.width &&
    position.y + size.height <= board.height &&
    squaresOf({ position, size }).every((square) => {
      const [x, y] = square.split(',').map(Number);
      return !taken.has(square) && blocked?.[y * board.width + x] !== 1;
    });
  // With no entry squares marked, the party comes in at the middle of the map.
  const starts = entry.length > 0 ? entry : [{ x: Math.floor(board.width / 2), y: Math.floor(board.height / 2) }];
  const nearest = (around: { x: number; y: number }, size: Standing['size']): { x: number; y: number } => {
    const reach = Math.max(board.width, board.height);
    for (let ring = 0; ring <= reach; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        // Only the ring's own squares: the ones inside were tried before.
        for (let dx = -ring; dx <= ring; dx += Math.abs(dy) === ring || ring === 0 ? 1 : 2 * ring) {
          const at = { x: around.x + dx, y: around.y + dy };
          if (free(at, size)) return at;
        }
      }
    }
    // A map with no open square at all: on the entry square, on top of whoever is there.
    return {
      x: Math.max(0, Math.min(around.x, board.width - size.width)),
      y: Math.max(0, Math.min(around.y, board.height - size.height)),
    };
  };

  const places: Array<{ x: number; y: number }> = new Array(arriving.length);
  const settle = (index: number, at: { x: number; y: number }) => {
    places[index] = at;
    for (const square of squaresOf({ position: at, size: arriving[index].token.size })) taken.add(square);
  };
  // Those with a place of their own first, so that nobody arriving takes it.
  arriving.forEach(({ token, wanted }, index) => {
    if (wanted && free(wanted, token.size)) settle(index, wanted);
  });
  let next = 0;
  arriving.forEach(({ token }, index) => {
    if (places[index]) return;
    while (next < starts.length && !free(starts[next], token.size)) next++;
    settle(index, next < starts.length ? starts[next++] : nearest(starts[starts.length - 1], token.size));
  });
  return places;
}
