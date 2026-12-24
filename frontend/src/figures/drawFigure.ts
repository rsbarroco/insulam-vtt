// ============================================
// Drawing a made figure from its recipe
//
// A character's box is 256 by 384 and the feet stand at (128, 368); a
// creature's is its body plan's own (creatures/index.ts). Unmirrored, the
// front view looks towards the lower right and the back view towards the
// upper right; `mirrored` turns either to the left. The light stays at the
// upper left whichever way the figure is turned. No shadow is drawn on the
// ground: that belongs to the scene the figure stands in.
//
// A recipe is data from storage, possibly from another version: a part or
// colour it names that is not known is left out or replaced, never an error.
// ============================================

import { drawCreature, planOf } from './creatures';
import { BACK_ORDER, drawParts, frameOf, FRONT_ORDER } from './person';
import { Brush, Pen } from './pen';
import type { FigureRecipe } from './types';

/** The box a figure is drawn in, and where in it the feet stand. */
export const FIGURE_BOX = { width: 256, height: 384, footX: 128, footY: 368 } as const;

export interface FigureBox {
  readonly width: number;
  readonly height: number;
  readonly footX: number;
  readonly footY: number;
}

/**
 * The box this recipe is drawn in, in the same units as a character's: a
 * creature wider than a person has a wider one, and stands where its own
 * footX and footY say. A character's is FIGURE_BOX.
 */
export const figureBoxOf = (recipe: FigureRecipe): FigureBox => planOf(recipe)?.box ?? FIGURE_BOX;

/**
 * Draws the figure into its box (figureBoxOf: 256 by 384 for a character) at
 * the context's origin. Scale and place it with the context's transform; nothing
 * outside the figure is painted.
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  recipe: FigureRecipe,
  side: 'front' | 'back',
  opts: { mirrored?: boolean } = {}
): void {
  const front = side === 'front';
  const plan = planOf(recipe);
  if (plan) {
    const mirrored = Boolean(opts.mirrored);
    const pen = new Pen();
    drawCreature(pen, plan, recipe, front);
    ctx.save();
    if (mirrored) {
      ctx.translate(plan.box.footX * 2, 0);
      ctx.scale(-1, 1);
    }
    pen.paint(new Brush(ctx, mirrored ? -1 : 1), ['creature']);
    ctx.restore();
    return;
  }
  // Both sides are drawn with the weapon arm at the left; the back is flipped.
  const flipped = front === Boolean(opts.mirrored);
  const pen = new Pen();
  drawParts(frameOf(recipe, pen, front));
  ctx.save();
  if (flipped) {
    ctx.translate(FIGURE_BOX.width, 0);
    ctx.scale(-1, 1);
  }
  pen.paint(new Brush(ctx, flipped ? -1 : 1), front ? FRONT_ORDER : BACK_ORDER);
  ctx.restore();
}
