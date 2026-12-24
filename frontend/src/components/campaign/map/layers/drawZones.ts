// ============================================
// Spell zone layer — the areas spells left on the map (Spirit Guardians,
// Moonbeam, Web…), as the server keeps them in the fight's state. Each is
// the squares it covers (utils/areaSquares.ts, the server's own count), in
// the colour, hatching and edge of what it does (zoneLook.ts), with the
// spell's name on its edge, so everyone at the table sees where the saves
// will fall.
//
// Pure: no React, no component closures.
// ============================================

import type { Viewport } from './types';
import type { Cell } from '@/utils/areaSquares';
import { drawZoneNames, drawZoneSquare, edgeSpots, type Box, type ZoneLook } from '../zoneLook';

export interface DrawnZone {
  id: string;
  spell: string;
  cells: readonly Cell[];
  look: ZoneLook;
  /** The squares within 10 feet of a wall's burning side (Wall of Fire), tinted on their own. */
  hot?: readonly Cell[];
  /** A wall nobody moves through (Wall of Force, Stone, Ice): its squares are drawn solid. */
  blocks?: boolean;
}

export function drawZones(
  ctx: CanvasRenderingContext2D,
  zones: readonly DrawnZone[],
  viewport: Viewport,
  /** Where creatures stand, in map pixels: the names keep off them. */
  standing: readonly Box[] = []
): void {
  const { gridSize: g, zoom, mapHeight } = viewport;
  // Squares count from the bottom of the map, as tokens do; its pixels from the top.
  const place = (cell: Cell) => (u: number, v: number) => ({
    x: (cell.x + u) * g,
    y: (mapHeight - cell.y - v) * g,
  });
  for (const { cells, hot = [], look, blocks } of zones) {
    const covered = new Set(cells.map((cell) => `${cell.x},${cell.y}`));
    const has = (x: number, y: number) => covered.has(`${x},${y}`);
    for (const cell of hot)
      drawZoneSquare(ctx, cell, { look, has, weight: 'faint' }, place(cell), 1 / zoom);
    for (const cell of cells) {
      const weight = blocks ? ('solid' as const) : undefined;
      drawZoneSquare(ctx, cell, { look, has, weight }, place(cell), 1 / zoom);
    }
  }
  drawZoneNames(
    ctx,
    zones.map(({ spell, look, cells }) => ({
      spell,
      look,
      spots: edgeSpots(
        cells.flatMap((cell) => [
          place(cell)(0, 0),
          place(cell)(1, 0),
          place(cell)(0, 1),
          place(cell)(1, 1),
        ])
      ),
    })),
    1 / zoom,
    standing
  );
}
