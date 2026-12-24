// ============================================
// FigureCanvas — a made figure, drawn at the size it is shown
// ============================================

import { useEffect, useRef } from 'react';
import { drawFigure, FIGURE_BOX } from '@/figures/drawFigure';
import type { FigureRecipe } from '@/figures/types';

/** The part of the figure's box that is shown, in the box's own pixels. */
export interface FigureView {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WHOLE_FIGURE: FigureView = {
  x: 0,
  y: 0,
  width: FIGURE_BOX.width,
  height: FIGURE_BOX.height,
};

interface FigureCanvasProps {
  recipe: FigureRecipe;
  side?: 'front' | 'back';
  mirrored?: boolean;
  /** Height in CSS pixels; the width keeps the view's shape. */
  height: number;
  view?: FigureView;
  /** What a screen reader says; without it the canvas is decoration. */
  label?: string;
  className?: string;
}

export default function FigureCanvas({
  recipe,
  side = 'front',
  mirrored = false,
  height,
  view = WHOLE_FIGURE,
  label,
  className,
}: FigureCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.round((height * view.width) / view.height);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const density = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = canvas.height / view.height;
    ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    drawFigure(ctx, recipe, side, { mirrored });
  }, [recipe, side, mirrored, width, height, view]);

  return (
    <canvas
      ref={ref}
      style={{ width, height }}
      className={className}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
