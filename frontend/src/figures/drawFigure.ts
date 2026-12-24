// ============================================
// Drawing a made figure
//
// STUB: a plain silhouette, so the tactical view has something to stand on
// the board. The character maker's slice replaces the body of this file and
// keeps its signature.
//
// The box is 256 x 384 with the feet at (128, 368) and a clear background.
// Both sides are drawn looking to the RIGHT of the screen: the front as seen
// walking down and right, the back walking up and right. `mirrored` looks
// left. The scene draws the shadow and the rings on the ground.
// ============================================

import type { FigureRecipe } from './types';

export const FIGURE_BOX = { width: 256, height: 384, footX: 128, footY: 368 } as const;

export function drawFigure(
  ctx: CanvasRenderingContext2D,
  recipe: FigureRecipe,
  side: 'front' | 'back',
  opts?: { mirrored?: boolean }
): void {
  const [cloth = '#5f7a8c', skin = '#d9b08c'] = [recipe.colours.clothes, recipe.colours.skin];
  ctx.save();
  if (opts?.mirrored) {
    ctx.translate(FIGURE_BOX.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2a2430';

  // Legs and body.
  ctx.beginPath();
  ctx.moveTo(100, 368);
  ctx.lineTo(96, 250);
  ctx.quadraticCurveTo(70, 200, 84, 150);
  ctx.quadraticCurveTo(128, 112, 172, 150);
  ctx.quadraticCurveTo(186, 200, 160, 250);
  ctx.lineTo(156, 368);
  ctx.lineTo(132, 368);
  ctx.lineTo(128, 280);
  ctx.lineTo(124, 368);
  ctx.closePath();
  ctx.fillStyle = cloth;
  ctx.fill();
  ctx.stroke();

  // Head, and on the front which way it looks.
  ctx.beginPath();
  ctx.arc(132, 82, 46, 0, Math.PI * 2);
  ctx.fillStyle = side === 'front' ? skin : cloth;
  ctx.fill();
  ctx.stroke();
  if (side === 'front') {
    ctx.beginPath();
    ctx.arc(140, 84, 5, 0, Math.PI * 2);
    ctx.arc(166, 84, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#2a2430';
    ctx.fill();
  }
  ctx.restore();
}
