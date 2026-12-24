// ============================================
// Small pictures of made figures
//
// Drawing a figure takes a millisecond or two, which is nothing for one and
// too much for a list that is drawn again on every change, so finished
// pictures are kept, the least recently used dropped first.
// ============================================

import { drawFigure, figureBoxOf } from './drawFigure';
import type { FigureRecipe } from './types';

export interface ThumbnailOptions {
  side?: 'front' | 'back';
  mirrored?: boolean;
  /** Height in real pixels; the width follows from the figure's box. */
  height?: number;
}

const KEEP = 128;
const canvases = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

function recall<T>(cache: Map<string, T>, key: string): T | undefined {
  const found = cache.get(key);
  if (found !== undefined) {
    cache.delete(key);
    cache.set(key, found);
  }
  return found;
}

function keep<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.set(key, value);
  if (cache.size > KEEP) cache.delete(cache.keys().next().value as string);
  return value;
}

/** The same text for the same choices, in whatever order they were made. */
export function recipeKey(recipe: FigureRecipe): string {
  const sorted = (record: Record<string, string> | undefined) =>
    Object.entries(record ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([sorted(recipe.parts), sorted(recipe.colours)]);
}

const keyOf = (
  recipe: FigureRecipe,
  { side = 'front', mirrored = false, height = 192 }: ThumbnailOptions
): string => `${side}|${mirrored}|${height}|${recipeKey(recipe)}`;

/**
 * The figure on a canvas of its own with a clear background, or null where
 * there is no canvas to draw on. The canvas is shared: draw it, never on it.
 */
export function figureCanvas(
  recipe: FigureRecipe,
  options: ThumbnailOptions = {}
): HTMLCanvasElement | null {
  const key = keyOf(recipe, options);
  const known = recall(canvases, key);
  if (known) return known;
  const height = options.height ?? 192;
  const box = figureBoxOf(recipe);
  const canvas = document.createElement('canvas');
  canvas.height = Math.max(1, Math.round(height));
  canvas.width = Math.max(1, Math.round((height * box.width) / box.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(canvas.width / box.width, canvas.height / box.height);
  drawFigure(ctx, recipe, options.side ?? 'front', { mirrored: options.mirrored });
  return keep(canvases, key, canvas);
}

/** The figure as a PNG data URL, for an `<img>`; null where there is no canvas to draw on. */
export function figureThumbnail(
  recipe: FigureRecipe,
  options: ThumbnailOptions = {}
): string | null {
  const key = keyOf(recipe, options);
  const known = recall(urls, key);
  if (known) return known;
  const canvas = figureCanvas(recipe, options);
  return canvas && keep(urls, key, canvas.toDataURL('image/png'));
}
