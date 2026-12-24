// ============================================
// Spell zones in the tactical view — the same colour, hatching and edge as
// on the flat map (zoneLook.ts), laid on the tiles at their heights.
//
// Pure: no React, no component closures.
// ============================================

import { drawZoneNames, drawZoneSquare, edgeSpots, type ZoneLook } from '../zoneLook';
import { tokenBodyCentre, type IsoToken } from './drawFigures';
import { heightAt, type HeightGrid } from './heightGrid';
import { projectPoint, type IsoView } from './projection';

/** An area a spell left on the map: the squares it covers, as `x,y`. */
export interface IsoZone {
  readonly spell: string;
  readonly cells: ReadonlySet<string>;
  readonly look: ZoneLook;
  /** The squares within 10 feet of a wall's burning side (Wall of Fire). */
  readonly hot?: ReadonlySet<string>;
  /** A wall nobody moves through (Wall of Force, Stone, Ice). */
  readonly blocks?: boolean;
}

interface Board {
  readonly heights: HeightGrid | null;
  readonly view: IsoView;
}

const placeOn = (x: number, y: number, { heights, view }: Board) => {
  const height = heightAt(heights, x, y);
  return (u: number, v: number) => projectPoint(x + u, y + v, height, view);
};

/** The areas that cover one tile, drawn on its top. */
export function drawIsoZonesOn(
  ctx: CanvasRenderingContext2D,
  cell: { x: number; y: number },
  zones: readonly IsoZone[] | undefined,
  board: Board,
  zoom: number
): void {
  const key = `${cell.x},${cell.y}`;
  for (const { look, cells, hot, blocks } of zones ?? []) {
    const weight = !cells.has(key) ? 'faint' : blocks ? 'solid' : undefined;
    if (weight === 'faint' && !hot?.has(key)) continue;
    const has = (x: number, y: number) => cells.has(`${x},${y}`);
    drawZoneSquare(ctx, cell, { look, has, weight }, placeOn(cell.x, cell.y, board), 1 / zoom);
  }
}

/** Every area's name, on its edge and off whoever stands there, above everything on the board. */
export function drawIsoZoneNames(
  ctx: CanvasRenderingContext2D,
  zones: readonly IsoZone[] | undefined,
  board: Board & { readonly tokens?: readonly IsoToken[] },
  zoom: number
): void {
  if (!zones?.length) return;
  const standing = (board.tokens ?? []).map((token) => {
    const middle = tokenBodyCentre(token, board);
    const w = Math.max(token.size.width, token.size.height) * board.view.gridSize;
    return { x: middle.x - w / 2, y: middle.y - w * 0.75, w, h: w * 1.5 };
  });
  drawZoneNames(
    ctx,
    zones.map(({ spell, look, cells }) => ({
      spell,
      look,
      spots: edgeSpots(
        [...cells].flatMap((key) => {
          const [x, y] = key.split(',').map(Number);
          const at = placeOn(x, y, board);
          return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
        })
      ),
    })),
    1 / zoom,
    standing
  );
}
