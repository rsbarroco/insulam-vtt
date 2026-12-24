// ============================================
// The squares a token covers on the tactical board
//
// Pure: no React, no canvas.
// ============================================

import { heightAt, type HeightGrid } from './heightGrid';
import { cellDepth, type Cell, type IsoView } from './projection';

/** The cell of a footprint nearest the viewer, which decides when it is drawn. */
export function nearestFootprintCell(
  cell: Cell,
  size: { width: number; height: number },
  view: IsoView
): Cell {
  let nearest = cell;
  let depth = -Infinity;
  for (let dy = 0; dy < size.height; dy++) {
    for (let dx = 0; dx < size.width; dx++) {
      const candidate = { x: cell.x + dx, y: cell.y + dy };
      const candidateDepth = cellDepth(candidate, view);
      if (candidateDepth > depth) {
        depth = candidateDepth;
        nearest = candidate;
      }
    }
  }
  return nearest;
}

/** The tallest cell under a footprint: a large token stands on the highest ground it covers. */
export function footprintHeight(
  cell: Cell,
  size: { width: number; height: number },
  heights: HeightGrid | null
): number {
  let tallest = 0;
  for (let dy = 0; dy < size.height; dy++) {
    for (let dx = 0; dx < size.width; dx++) {
      tallest = Math.max(tallest, heightAt(heights, cell.x + dx, cell.y + dy));
    }
  }
  return tallest;
}
