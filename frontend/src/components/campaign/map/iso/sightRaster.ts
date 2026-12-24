// ============================================
// Sight and light on a lit map, sampled finer than its squares
//
// The top-down view paints its darkness from the sight and light polygons.
// The tactical view needs the same answer square by square, to know which
// tiles to leave out, and finer than that, for soft edges. Here the polygons
// are filled onto a grid of samples, `per` to a square's side, and the shared
// rule (utils/visibilityRule.ts) is applied to each: walls first, then Global
// Illumination, then darkvision, the viewer's own square and light, adding up.
//
// Samples are counted as map pixels are, from the top left. An even `per`
// keeps them off the lines between squares, where walls stand.
//
// Pure: no React, no canvas.
// ============================================

import { BRIGHT, DIM, type RulePolygon } from '@/utils/visibilityRule';
import type { SightRule } from '../sightRule';

export interface SightRaster {
  /** Samples along the side of a square. */
  readonly per: number;
  readonly width: number;
  readonly height: number;
  /** 1 where the rule says the point is seen at all. */
  readonly seen: Uint8Array;
  /** How well lit it is drawn, 0 to 1. The edges of light fade; the rule's do not. */
  readonly lit: Float32Array;
}

/** Call `run` for each stretch of samples whose middles are inside a polygon. */
function fillPolygon(
  poly: RulePolygon,
  step: number,
  width: number,
  height: number,
  run: (row: number, from: number, to: number) => void
): void {
  const { points } = poly;
  if (points.length < 3) return;
  let top = Infinity;
  let bottom = -Infinity;
  for (const { y } of points) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  // The edges that cross each row, filed once instead of tested by every row.
  const first = Math.max(0, Math.floor(top / step));
  const last = Math.min(height - 1, Math.floor(bottom / step));
  const crossings: number[][] = Array.from({ length: Math.max(0, last - first + 1) }, () => []);
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y === b.y) continue;
    const from = Math.max(first, Math.floor(Math.min(a.y, b.y) / step) - 1);
    const to = Math.min(last, Math.floor(Math.max(a.y, b.y) / step) + 1);
    for (let row = from; row <= to; row++) {
      const y = (row + 0.5) * step;
      // As isPointVisible counts them.
      if (a.y > y !== b.y > y)
        crossings[row - first].push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
    }
  }
  crossings.forEach((xs, index) => {
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i] / step - 0.5));
      const to = Math.min(width, Math.ceil(xs[i + 1] / step - 0.5));
      if (to > from) run(first + index, from, to);
    }
  });
}

/** Half light inside a radius, fading over a band across it, as drawLights.ts draws it. */
function zone(distance: number, radius: number, gridSize: number): number {
  if (radius <= 0) return 0;
  const band = Math.min(gridSize * 0.6, radius * 0.35);
  return DIM * Math.max(0, Math.min(1, (radius + band / 2 - distance) / band));
}

/** The rule at every sample of a map of `cols` by `rows` squares. */
export function rasterSight(
  rule: SightRule,
  board: { cols: number; rows: number; gridSize: number },
  per: number
): SightRaster {
  const width = board.cols * per;
  const height = board.rows * per;
  const step = board.gridSize / per;
  const inSight = new Uint8Array(width * height);
  const seen = new Uint8Array(width * height);
  const lit = new Float32Array(width * height);

  for (const viewer of rule.viewers) {
    const near = Math.max(viewer.darkvisionPx, viewer.selfPx);
    fillPolygon(viewer.sight, step, width, height, (row, from, to) => {
      const y = (row + 0.5) * step - viewer.cy;
      for (let i = row * width + from, x = from; x < to; x++, i++) {
        inSight[i] = 1;
        if (rule.globalIllumination) {
          seen[i] = 1;
          lit[i] = BRIGHT;
        } else if (Math.hypot((x + 0.5) * step - viewer.cx, y) <= near) {
          seen[i] = 1;
          lit[i] = DIM;
        }
      }
    });
  }
  if (rule.globalIllumination) return { per, width, height, seen, lit };

  for (const light of rule.lits) {
    fillPolygon(light.reach, step, width, height, (row, from, to) => {
      const y = (row + 0.5) * step - light.cy;
      for (let i = row * width + from, x = from; x < to; x++, i++) {
        if (!inSight[i]) continue;
        const distance = Math.hypot((x + 0.5) * step - light.cx, y);
        if (distance <= light.brightPx || distance <= light.dimPx) seen[i] = 1;
        lit[i] += zone(distance, light.dimPx, board.gridSize);
        lit[i] += zone(distance, light.brightPx, board.gridSize);
      }
    });
  }
  for (let i = 0; i < lit.length; i++) lit[i] = Math.min(BRIGHT, lit[i]);
  return { per, width, height, seen, lit };
}

/** How much of a square must be lit, on average, to be remembered: EXPLORED_ALPHA of exploration.ts. */
const EXPLORED_SHARE = 64 / 255;

/** The squares lit enough to be remembered, numbered from the top left as explored memory is. */
export function exploredCellsFromRaster(raster: SightRaster): Set<number> {
  const { per, width, height, lit } = raster;
  const cols = width / per;
  const totals = new Float32Array(cols * (height / per));
  for (let row = 0; row < height; row++) {
    const start = Math.floor(row / per) * cols;
    for (let x = 0; x < width; x++) totals[start + Math.floor(x / per)] += lit[row * width + x];
  }
  const cells = new Set<number>();
  totals.forEach((total, cell) => {
    if (total / (per * per) >= EXPLORED_SHARE) cells.add(cell);
  });
  return cells;
}
