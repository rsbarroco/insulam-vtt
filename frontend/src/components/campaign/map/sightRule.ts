// ============================================
// What a set of viewer tokens makes out on a lit map: the shared visibility
// rule (utils/visibilityRule.ts) with its inputs taken from the raycasts of
// ./vision.ts. Both views of the map build it here, so that a token, a door
// or a square seen in one is seen in the other.
//
// Pure: no React, no canvas.
// ============================================

import type { Token } from '@/types';
import type { LightSource } from '@/types/walls';
import { isPointVisible } from '@/utils/raycasting';
import { isSeen, type InsideFn, type Lit, type Viewer } from '@/utils/visibilityRule';
import type { VisionState } from './vision';

export interface SightRule {
  readonly viewers: readonly Viewer[];
  readonly lits: readonly Lit[];
  readonly globalIllumination: boolean;
  /** Whether a point in map pixels is made out by any of the viewers. */
  readonly canSee: (x: number, y: number) => boolean;
}

const inside: InsideFn = (p, poly) => poly.points.length >= 3 && isPointVisible(p, poly);

/** The rule for these viewers and lights. `vision` must be computed from the same two lists. */
export function sightRule(
  myTokens: readonly Token[],
  enabledLights: readonly LightSource[],
  vision: VisionState,
  globalIllumination: boolean,
  gridSize: number
): SightRule {
  const viewers: Viewer[] = myTokens.map((t, i) => ({
    cx: vision.tokenSight[i].cx,
    cy: vision.tokenSight[i].cy,
    sight: vision.tokenSight[i].poly,
    darkvisionPx: (t.sightRadius ?? 0) * gridSize,
    selfPx: (Math.max(t.size.width, t.size.height) / 2) * gridSize,
  }));
  const lits: Lit[] = enabledLights.map((l, i) => ({
    cx: l.x,
    cy: l.y,
    reach: vision.lightVision[i].poly,
    brightPx: l.brightRadius * gridSize,
    dimPx: l.dimRadius * gridSize,
  }));
  // Closed doors lie exactly on a sight polygon's boundary, so each viewer
  // tests the point nudged 2px toward itself, as the door filter always has.
  const canSee = (x: number, y: number) =>
    viewers.some((v) => {
      const dx = v.cx - x;
      const dy = v.cy - y;
      const d = Math.hypot(dx, dy) || 1;
      return isSeen(
        { x: x + (dx / d) * 2, y: y + (dy / d) * 2 },
        [v],
        lits,
        globalIllumination,
        inside
      );
    });
  return { viewers, lits, globalIllumination, canSee };
}
