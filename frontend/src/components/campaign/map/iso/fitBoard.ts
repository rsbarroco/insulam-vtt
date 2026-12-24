// ============================================
// How far up the things on the board reach
//
// "Fit the map" shows the whole of it: the trees, the walls and the figures at
// its far corner as well as its squares. Only what the viewer is shown counts.
//
// Pure: no React, no canvas.
// ============================================

import type { MapScene } from '@/utils/mapScene';
import { heightAt, tallestHeight, type HeightGrid } from './heightGrid';
import { footprintCentre, isoMetrics, projectPoint, type Cell, type IsoView } from './projection';
import { PROP_ART } from './propArt';
import { RISE } from './propPen';
import { placedProps } from './drawTerrain';

/** A figure's height and a tall wall's, in squares of the screen, with room for a name. */
const FIGURE = 2;
const WALL = 1.6;

/** The highest point of the screen, in iso pixels, that anything on the board reaches. */
export function topOfBoard(
  view: IsoView,
  heights: HeightGrid | null,
  shown: {
    readonly scene: MapScene | null;
    readonly hidden?: ReadonlySet<string>;
    readonly walls: readonly { x1: number; y1: number; x2: number; y2: number }[];
    readonly figures: readonly { cell: Cell; size: { width: number; height: number } }[];
  }
): number {
  const { gridSize, cols, rows } = view;
  const { halfH } = isoMetrics(gridSize);
  let top = Infinity;
  for (const [x, y] of [
    [0, 0],
    [cols, 0],
    [0, rows],
    [cols, rows],
  ])
    top = Math.min(top, projectPoint(x, y, 0, view).y);
  if (heights && tallestHeight(heights) > 0)
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const height = heightAt(heights, x, y);
        if (height > 0) top = Math.min(top, projectPoint(x + 0.5, y + 0.5, height, view).y - halfH);
      }
  if (shown.scene)
    for (const { prop, foot } of placedProps(shown.scene, heights, view)) {
      if (shown.hidden?.has(prop.id)) continue;
      top = Math.min(
        top,
        foot.y - (PROP_ART[prop.kind].tall * RISE + 0.1) * (prop.scale ?? 1) * gridSize
      );
    }
  for (const { x1, y1, x2, y2 } of shown.walls)
    for (const [x, y] of [
      [x1, y1],
      [x2, y2],
    ])
      top = Math.min(
        top,
        projectPoint(x / gridSize, rows - y / gridSize, 0, view).y - WALL * gridSize
      );
  for (const { cell, size } of shown.figures) {
    const foot = footprintCentre(cell, size, heightAt(heights, cell.x, cell.y), view);
    top = Math.min(top, foot.y - FIGURE * Math.max(size.width, size.height) * gridSize);
  }
  return top;
}
