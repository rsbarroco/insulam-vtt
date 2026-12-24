// ============================================
// Scenery that makes its squares impassable
//
// Impassable squares are stored with the tile heights (`blocked`), where the
// DM also paints them by hand. A piece of scenery that blocks remembers which
// squares it closed itself (`holds`), so taking it away opens those and leaves
// the painted ones.
//
// Pure: no database.
// ============================================

import { isFlat, type TileHeights } from './tileHeights';
import { propFits, propSquares, type MapScene, type SceneProp } from './mapScene';

const standsAsBefore = (a: SceneProp, b: SceneProp) =>
  a.kind === b.kind && a.x === b.x && a.y === b.y && a.turn === b.turn && a.blocks === b.blocks;

/**
 * The scene and the impassable squares after a scene is replaced.
 *
 * - A piece left where it was keeps the squares it holds. One the DM opened
 *   by hand meanwhile stays open, and is no longer the piece's.
 * - A piece that is gone, moved or no longer blocks opens what it held.
 * - A new or moved piece that blocks closes the open squares it covers and
 *   holds them. One already closed by hand stays the DM's.
 * - A square opened this way that another blocking piece stands on is closed
 *   again, and held by that one.
 */
export function settleBlocking(
  before: MapScene | null,
  next: MapScene,
  blocked: readonly number[] | undefined
): { scene: MapScene; blocked: number[] } {
  const marks = blocked ? [...blocked] : new Array<number>(next.cols * next.rows).fill(0);
  const old = new Map((before?.props ?? []).map((prop) => [prop.id, prop]));
  const kept = new Set<string>();
  for (const prop of next.props) {
    const was = old.get(prop.id);
    if (was && standsAsBefore(was, prop)) kept.add(prop.id);
  }

  const opened = new Set<number>();
  for (const prop of old.values()) {
    if (kept.has(prop.id)) continue;
    for (const square of prop.holds ?? []) {
      if (marks[square] === 1) opened.add(square);
      marks[square] = 0;
    }
  }

  const props = next.props.map((prop): SceneProp => {
    const { holds: _sent, ...rest } = prop;
    if (!prop.blocks) return rest;
    const squares = propSquares(prop, next.cols);
    const own = kept.has(prop.id)
      ? [
          ...(old.get(prop.id)!.holds ?? []).filter((square) => marks[square] === 1),
          ...squares.filter((square) => marks[square] === 0 && opened.has(square)),
        ]
      : squares.filter((square) => marks[square] === 0);
    for (const square of own) marks[square] = 1;
    return own.length > 0 ? { ...rest, holds: own.sort((a, b) => a - b) } : rest;
  });
  return { scene: { ...next, props }, blocked: marks };
}

/**
 * A scene after the DM changed the impassable squares by hand: scenery lets go
 * of the ones that were opened. Null when nothing changes.
 */
export function releaseOpened(scene: MapScene, blocked: readonly number[] | undefined): MapScene | null {
  let changed = false;
  const props = scene.props.map((prop): SceneProp => {
    if (!prop.holds?.some((square) => blocked?.[square] !== 1)) return prop;
    changed = true;
    const { holds, ...rest } = prop;
    const own = holds.filter((square) => blocked?.[square] === 1);
    return own.length > 0 ? { ...rest, holds: own } : rest;
  });
  return changed ? { ...scene, props } : null;
}

/** Tile heights with these impassable squares, or null for a flat board with nothing on it. */
export function heightsWithBlocked(
  heights: TileHeights | null,
  size: { cols: number; rows: number },
  blocked: number[]
): TileHeights | null {
  const { blocked: _old, ...rest } = heights ?? {
    ...size,
    heights: new Array<number>(size.cols * size.rows).fill(0),
  };
  const next: TileHeights = blocked.includes(1) ? { ...rest, blocked } : rest;
  return isFlat(next.heights) && !next.difficult && !next.blocked && !next.cliff ? null : next;
}

/** The ground most squares have, for the squares a map without a picture gains. */
function commonestGround(ground: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const g of ground) counts.set(g, (counts.get(g) ?? 0) + 1);
  return [...counts].reduce((most, entry) => (entry[1] > most[1] ? entry : most), [0, 0])[0];
}

/**
 * A scene for a map whose size changed. The bottom-left square stays put, as
 * tokens and heights do. A piece that no longer fits is taken away, and what
 * it held on the squares that remain is opened. New squares have no ground,
 * or, on a map without a picture to show there, the commonest one.
 *
 * `heights` are the heights already resized.
 */
export function resizeScene(
  current: MapScene,
  cols: number,
  rows: number,
  heights: TileHeights | null,
  hasPicture: boolean
): { scene: MapScene; heights: TileHeights | null } {
  const ground = new Array<number>(cols * rows).fill(hasPicture ? 0 : commonestGround(current.ground));
  for (let y = 0; y < Math.min(rows, current.rows); y++) {
    for (let x = 0; x < Math.min(cols, current.cols); x++) ground[y * cols + x] = current.ground[y * current.cols + x];
  }
  const renumbered = current.props.map((prop): SceneProp => {
    if (!prop.holds) return prop;
    const { holds, ...rest } = prop;
    const own = holds
      .map((square) => ({ x: square % current.cols, y: Math.floor(square / current.cols) }))
      .filter(({ x, y }) => x < cols && y < rows)
      .map(({ x, y }) => y * cols + x);
    return own.length > 0 ? { ...rest, holds: own } : rest;
  });
  const before: MapScene = { ...current, cols, rows, ground, props: renumbered };
  const props = renumbered.filter((prop) => propFits(prop, { cols, rows }));
  const settled = settleBlocking(before, { ...before, props }, heights?.blocked);
  return { scene: settled.scene, heights: heightsWithBlocked(heights, { cols, rows }, settled.blocked) };
}
