// ============================================
// Spell zone layer — the areas spells left on the map (Spirit Guardians,
// Moonbeam, Web…), as the server keeps them in the fight's state. Each is
// the squares it covers (zoneCells.ts, the server's own count), tinted, with
// its outline and the spell's name on a pill, so everyone at the table sees
// where the saves will fall.
//
// Pure: no React, no component closures.
// ============================================

import type { Viewport } from './types';
import type { Cell } from '../zoneCells';

export interface DrawnZone {
  id: string;
  spell: string;
  cells: readonly Cell[];
  /** Where the name goes. */
  label: Cell | null;
  /** The squares within 10 feet of a wall's burning side (Wall of Fire), tinted on their own. */
  hot?: readonly Cell[];
  /** A wall nobody moves through (Wall of Force, Stone, Ice): its squares are drawn solid. */
  blocks?: boolean;
}

const FILL = 'rgba(124, 92, 196, 0.22)';
const WALL_FILL = 'rgba(70, 60, 110, 0.6)';
const HOT_FILL = 'rgba(230, 110, 30, 0.22)';
const EDGE = 'rgba(124, 92, 196, 0.9)';
const LABEL_PILL = 'rgba(0, 0, 0, 0.72)';
const LABEL_TEXT = '#ffffff';

export function drawZones(
  ctx: CanvasRenderingContext2D,
  zones: readonly DrawnZone[],
  viewport: Viewport
): void {
  const { gridSize: g, zoom } = viewport;
  for (const zone of zones) {
    if (zone.cells.length === 0) continue;
    ctx.save();
    const covered = new Set(zone.cells.map((cell) => `${cell.x},${cell.y}`));
    ctx.fillStyle = HOT_FILL;
    for (const cell of zone.hot ?? []) ctx.fillRect(cell.x * g, cell.y * g, g, g);
    ctx.fillStyle = zone.blocks ? WALL_FILL : FILL;
    for (const cell of zone.cells) ctx.fillRect(cell.x * g, cell.y * g, g, g);
    // The outline: each square's side that has no square of the zone beyond it.
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 2 / zoom;
    ctx.beginPath();
    for (const { x, y } of zone.cells) {
      if (!covered.has(`${x},${y - 1}`)) {
        ctx.moveTo(x * g, y * g);
        ctx.lineTo((x + 1) * g, y * g);
      }
      if (!covered.has(`${x},${y + 1}`)) {
        ctx.moveTo(x * g, (y + 1) * g);
        ctx.lineTo((x + 1) * g, (y + 1) * g);
      }
      if (!covered.has(`${x - 1},${y}`)) {
        ctx.moveTo(x * g, y * g);
        ctx.lineTo(x * g, (y + 1) * g);
      }
      if (!covered.has(`${x + 1},${y}`)) {
        ctx.moveTo((x + 1) * g, y * g);
        ctx.lineTo((x + 1) * g, (y + 1) * g);
      }
    }
    ctx.stroke();
    if (zone.label) {
      const fontSize = Math.max(10, 11 / zoom);
      ctx.font = `bold ${fontSize}px 'Inter', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pad = 4 / zoom;
      const w = ctx.measureText(zone.spell).width;
      const h = fontSize + pad * 2;
      const cx = (zone.label.x + 0.5) * g;
      const top = zone.label.y * g - h - 2 / zoom;
      ctx.fillStyle = LABEL_PILL;
      ctx.fillRect(cx - w / 2 - pad, top, w + pad * 2, h);
      ctx.fillStyle = LABEL_TEXT;
      ctx.fillText(zone.spell, cx, top + h / 2);
    }
    ctx.restore();
  }
}
