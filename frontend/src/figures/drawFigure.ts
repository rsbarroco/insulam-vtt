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

import { creatureFallen, drawCreature, planOf } from './creatures';
import { type Pose, STILL } from './motion';
import { toppled } from './parts/posing';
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
 * outside the figure is painted. In a pose (motion.ts) it can reach past the box:
 * an arm drawn back, a body lying down.
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  recipe: FigureRecipe,
  side: 'front' | 'back',
  opts: { mirrored?: boolean; pose?: Pose } = {}
): void {
  const front = side === 'front';
  const plan = planOf(recipe);
  const pose = opts.pose === STILL ? undefined : opts.pose;
  const mirrored = Boolean(opts.mirrored);
  const pen = new Pen();
  /** Turns what is drawn next as a falling body goes over. */
  const topple = (by: ReturnType<typeof toppled>, footX: number, footY: number): void => {
    if (!by) return;
    ctx.translate(footX + by.dx, footY + by.dy);
    ctx.rotate(by.angle);
    ctx.scale(by.squash, by.squash);
    ctx.translate(-footX, -footY);
  };
  if (plan) {
    const { footX, footY } = plan.box;
    drawCreature(pen, plan, recipe, front, pose);
    ctx.save();
    if (mirrored) {
      ctx.translate(footX * 2, 0);
      ctx.scale(-1, 1);
    }
    if (pose) topple(creatureFallen(plan, recipe, pose, front), footX, footY);
    pen.paint(new Brush(ctx, mirrored ? -1 : 1), ['creature']);
    ctx.restore();
    return;
  }
  // Both sides are drawn with the weapon arm at the left; the back is flipped.
  const flipped = front === mirrored;
  const f = frameOf(recipe, pen, front, undefined, pose);
  drawParts(f);
  ctx.save();
  if (flipped) {
    ctx.translate(FIGURE_BOX.width, 0);
    ctx.scale(-1, 1);
  }
  if (pose) topple(toppled(pose.lie, f.sk.height), FIGURE_BOX.footX, FIGURE_BOX.footY);
  pen.paint(new Brush(ctx, flipped ? -1 : 1), front ? FRONT_ORDER : BACK_ORDER);
  ctx.restore();
}
