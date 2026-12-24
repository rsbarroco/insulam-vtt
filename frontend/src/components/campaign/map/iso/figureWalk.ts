// ============================================
// A token walking to where it was put down
//
// The token's position in the store is its new square from the start; only
// the drawing lags behind, stepping from square to square. A walk is a list
// of squares and a start time, and where the token is drawn is worked out
// from the clock, so nothing is stored from frame to frame.
//
// Pure: no React, no canvas.
// ============================================

import { facingAfterWalk, type Square } from '@/figures/tokenWalk';
import type { Facing } from '@/figures/types';
import { footprintHeight } from './footprint';
import type { HeightGrid } from './heightGrid';

/** One square's step, and the longest a whole walk may take: a long one goes faster. */
export const WALK_STEP_MS = 190;
export const WALK_MAX_MS = 1700;

export interface Walk {
  /** Every square of the walk, the one it starts from first. */
  readonly squares: readonly Square[];
  readonly startedAt: number;
  readonly stepMs: number;
  /** The way the token faced before its first step. */
  readonly facing: Facing | undefined;
}

/** Where a walking token is drawn. */
export interface WalkPose {
  /** Bottom-left corner of its footprint, between squares. */
  readonly at: Square;
  /** The height of the ground its feet are on. */
  readonly height: number;
  /** Which way the step it is on looks. */
  readonly facing: Facing | undefined;
  /** Squares walked so far, which says where in a stride its legs are. */
  readonly squares: number;
}

/** How far along a walk is: the square it left, and how much of the next step is done. */
function progress(walk: Walk, now: number): { index: number; share: number } | null {
  const steps = Math.max(0, now - walk.startedAt) / walk.stepMs;
  const index = Math.floor(steps);
  return index >= walk.squares.length - 1 ? null : { index, share: steps - index };
}

/**
 * Start a walk from `from` over `squares`. One that begins while the token is
 * still on its last walk goes on from where that one is, so quick moves
 * after each other do not make it jump.
 */
export function beginWalk(
  from: Square,
  squares: readonly Square[],
  facing: Facing | undefined,
  now: number,
  running?: Walk
): Walk {
  const under = running ? progress(running, now) : null;
  const last = running?.squares[running.squares.length - 1];
  const goesOn = running && under && last && last.x === from.x && last.y === from.y;
  const left = goesOn ? running.squares.slice(under.index) : [from];
  const all = [...left, ...squares];
  const stepMs = Math.min(WALK_STEP_MS, WALK_MAX_MS / Math.max(1, all.length - 1));
  return {
    squares: all,
    startedAt: goesOn ? now - under.share * stepMs : now,
    stepMs,
    facing: goesOn
      ? facingAfterWalk(
          running.squares[0],
          running.squares.slice(1, under.index + 1),
          running.facing
        )
      : facing,
  };
}

/** Where a token is on its walk, or null once it has arrived. */
export function walkPose(
  walk: Walk,
  now: number,
  size: { width: number; height: number },
  heights: HeightGrid | null
): WalkPose | null {
  const under = progress(walk, now);
  if (!under) return null;
  const { index, share } = under;
  const from = walk.squares[index];
  const to = walk.squares[index + 1];
  const low = footprintHeight(from, size, heights);
  const high = footprintHeight(to, size, heights);
  // Up before it crosses the edge, down after: the feet never pass through
  // the side of a tile.
  const lift = high > low ? Math.min(1, share * 2) : Math.max(0, share * 2 - 1);
  return {
    at: { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share },
    height: low + (high - low) * lift,
    facing: facingAfterWalk(walk.squares[0], walk.squares.slice(1, index + 2), walk.facing),
    squares: index + share,
  };
}

/**
 * The tokens of a scene, the walking ones where they are now. Walks that are
 * over, or whose token has since been put elsewhere, are taken out of `walks`.
 */
export function onTheirWalks<
  T extends { id: string; cell: Square; size: { width: number; height: number } },
>(
  tokens: readonly T[],
  walks: Map<string, Walk>,
  now: number,
  heights: HeightGrid | null
): readonly (T & { walk?: WalkPose })[] {
  if (walks.size === 0) return tokens;
  return tokens.map((token) => {
    const walk = walks.get(token.id);
    if (!walk) return token;
    const end = walk.squares[walk.squares.length - 1];
    const there = end.x === token.cell.x && end.y === token.cell.y;
    const pose = there ? walkPose(walk, now, token.size, heights) : null;
    if (pose) return { ...token, walk: pose };
    walks.delete(token.id);
    return token;
  });
}
