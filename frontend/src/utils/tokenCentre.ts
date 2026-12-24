// ============================================
// Where a token's centre is, in map pixels
//
// The point a token sees from, and the points at which others see it. The
// server decides which tokens to send a player from it; the client draws
// sight from it and picks what a preview shows. It is the same file, byte for
// byte, in backend/src/utils and frontend/src/utils; a backend test fails if
// the two copies drift.
//
// Token grid coordinates count y from the bottom row, and a token covers
// `height` rows upward from its position. Map pixels count y from the top,
// so the centre is half the token's height below its top edge.
// ============================================

export interface CentredToken {
  position: { x: number; y: number };
  size?: { width: number; height: number } | null;
}

/** The centre of a token's box, in map pixels with y counted from the top. */
export function tokenCentre(token: CentredToken, gridSize: number, mapHeight: number): { x: number; y: number } {
  const width = token.size?.width ?? 1;
  const height = token.size?.height ?? 1;
  return {
    x: (token.position.x + width / 2) * gridSize,
    y: (mapHeight - token.position.y - height / 2) * gridSize,
  };
}

/**
 * The points of a creature's space at which others may see it, in map pixels:
 * its centre, and four in every square it covers, a quarter of the square in
 * from the corners. It is seen where any of them is. The centre alone hid a
 * creature standing diagonally past the end of a wall, since the line between
 * two centres there runs through the wall's very end. The points keep a
 * quarter square off the walls round the space, and each needs a clear line
 * of its own, so a corner where two walls join, and a closed door, still let
 * nothing through.
 */
export function spacePoints(
  token: CentredToken,
  gridSize: number,
  mapHeight: number
): Array<{ x: number; y: number }> {
  const points = [tokenCentre(token, gridSize, mapHeight)];
  const left = token.position.x * gridSize;
  const bottom = (mapHeight - token.position.y) * gridSize;
  for (let up = 0.25; up < (token.size?.height ?? 1); up += 0.5) {
    for (let along = 0.25; along < (token.size?.width ?? 1); along += 0.5) {
      points.push({ x: left + along * gridSize, y: bottom - up * gridSize });
    }
  }
  return points;
}
