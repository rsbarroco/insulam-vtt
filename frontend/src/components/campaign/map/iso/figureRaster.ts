// ============================================
// Made figures drawn once, and the shape of a figure for picking
//
// A made figure is many vector paths. Each one is drawn to an offscreen
// canvas at one of a few sizes and that picture is what every frame uses, so
// a board of figures costs what a board of pictures does. The least recently
// used go when the pictures kept grow past a limit.
//
// A figure's outline is read from a small copy of it, so a click between its
// legs or beside its head lands on what is behind.
// ============================================

import { drawFigure, figureBoxOf } from '@/figures/drawFigure';
import type { FigureRecipe } from '@/figures/types';

/** Heights a figure is kept at, in pixels. The smallest that is large enough is used. */
export const RASTER_HEIGHTS = [96, 192, 384, 768] as const;
/** All the kept pictures together, in pixels: about 64 MB. */
const MOST_PIXELS = 16_000_000;
/** The small copy the outline is read from. */
const MASK_HEIGHT = RASTER_HEIGHTS[0];
/** How opaque a pixel is before it counts as the figure, of 255. */
const SOLID = 40;

export type FigureSide = 'front' | 'back';

/** Which pixels of a figure's box are the figure. */
export interface FigureMask {
  readonly width: number;
  readonly height: number;
  readonly solid: Uint8Array;
  /** The first row with anything in it, as a share of the height: the top of the head. */
  readonly top: number;
}

export function rasterHeight(wanted: number): number {
  return (
    RASTER_HEIGHTS.find((height) => height >= wanted) ?? RASTER_HEIGHTS[RASTER_HEIGHTS.length - 1]
  );
}

const recipeKeys = new WeakMap<FigureRecipe, string>();
function recipeKey(recipe: FigureRecipe): string {
  let key = recipeKeys.get(recipe);
  if (key === undefined) {
    const sorted = (record: Record<string, string>) =>
      Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1));
    key = JSON.stringify([sorted(recipe.parts), sorted(recipe.colours)]);
    recipeKeys.set(recipe, key);
  }
  return key;
}

const kept = new Map<string, HTMLCanvasElement>();
let keptPixels = 0;

function blank(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: height === MASK_HEIGHT });
  return ctx ? { canvas, ctx } : null;
}

/** How long a frame may spend drawing figures at a size not yet kept. */
const FRAME_MS = 8;
/** Milliseconds this frame may still spend so; no limit outside a frame. */
let left = Infinity;
let coarse = false;

/**
 * Begins a frame of the scene. Zooming in asks for every figure at a new size
 * at once: past a few milliseconds the rest are drawn from a size already kept.
 */
export function beginRasterFrame(): void {
  left = FRAME_MS;
  coarse = false;
}

/** Ends it. True when some figure was drawn so, and the next frame should draw it sharper. */
export function endRasterFrame(): boolean {
  left = Infinity;
  return coarse;
}

/** A made figure as a picture at least `wanted` pixels tall, if the sizes go that far. */
export function figureRaster(
  recipe: FigureRecipe,
  side: FigureSide,
  mirrored: boolean,
  wanted: number
): HTMLCanvasElement | null {
  let height = rasterHeight(wanted);
  const keyAt = (size: number) => `${side}|${mirrored}|${size}|${recipeKey(recipe)}`;
  if (!kept.has(keyAt(height)) && left <= 0) {
    coarse = coarse || height !== RASTER_HEIGHTS[0];
    height =
      [...RASTER_HEIGHTS].reverse().find((size) => kept.has(keyAt(size))) ?? RASTER_HEIGHTS[0];
  }
  const key = keyAt(height);
  const found = kept.get(key);
  if (found) {
    // Moved to the end: the first in the map is the least recently used.
    kept.delete(key);
    kept.set(key, found);
    return found;
  }
  const began = performance.now();
  const box = figureBoxOf(recipe);
  const made = blank(Math.round((height * box.width) / box.height), height);
  if (!made) return null;
  made.ctx.scale(height / box.height, height / box.height);
  drawFigure(made.ctx, recipe, side, { mirrored });
  left -= performance.now() - began;
  kept.set(key, made.canvas);
  keptPixels += made.canvas.width * height;
  for (const [oldest, canvas] of kept) {
    if (keptPixels <= MOST_PIXELS || oldest === key) break;
    kept.delete(oldest);
    keptPixels -= canvas.width * canvas.height;
  }
  return made.canvas;
}

/** The mask of a picture's pixels, given as RGBA. */
export function maskOf(rgba: Uint8ClampedArray, width: number, height: number): FigureMask {
  const solid = new Uint8Array(width * height);
  let top = height;
  for (let i = 0; i < solid.length; i++) {
    if (rgba[i * 4 + 3] < SOLID) continue;
    solid[i] = 1;
    top = Math.min(top, Math.floor(i / width));
  }
  return { width, height, solid, top: top === height ? 0 : top / height };
}

/** Whether a point of the box, as shares of its width and height, is on the figure or right beside it. */
export function maskHit(mask: FigureMask, x: number, y: number): boolean {
  const column = Math.floor(x * mask.width);
  const row = Math.floor(y * mask.height);
  for (let r = Math.max(0, row - 1); r <= Math.min(mask.height - 1, row + 1); r++) {
    for (let c = Math.max(0, column - 1); c <= Math.min(mask.width - 1, column + 1); c++) {
      if (mask.solid[r * mask.width + c]) return true;
    }
  }
  return false;
}

const masks = new WeakMap<object, FigureMask | null>();

/** The mask of a picture or a kept figure; null when its pixels cannot be read. */
function maskFrom(
  source: HTMLImageElement | HTMLCanvasElement,
  width: number,
  height: number
): FigureMask | null {
  const known = masks.get(source);
  if (known !== undefined) return known;
  let mask: FigureMask | null = null;
  try {
    const small = blank(Math.max(1, Math.round((MASK_HEIGHT * width) / height)), MASK_HEIGHT);
    if (small) {
      small.ctx.drawImage(source, 0, 0, small.canvas.width, MASK_HEIGHT);
      const { data } = small.ctx.getImageData(0, 0, small.canvas.width, MASK_HEIGHT);
      mask = maskOf(data, small.canvas.width, MASK_HEIGHT);
    }
  } catch {
    // Pixels the browser will not give: the figure is picked by its box.
  }
  masks.set(source, mask);
  return mask;
}

export function madeFigureMask(
  recipe: FigureRecipe,
  side: FigureSide,
  mirrored: boolean
): FigureMask | null {
  const raster = figureRaster(recipe, side, mirrored, MASK_HEIGHT);
  return raster && maskFrom(raster, raster.width, raster.height);
}

export function pictureMask(
  image: (HTMLImageElement | HTMLCanvasElement) & { naturalWidth: number; naturalHeight: number }
): FigureMask | null {
  return maskFrom(image, image.naturalWidth, image.naturalHeight);
}
