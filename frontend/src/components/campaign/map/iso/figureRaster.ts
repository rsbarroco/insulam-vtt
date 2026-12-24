// ============================================
// Made figures drawn once, and the shape of a figure for picking
//
// A made figure is many vector paths. Each one is drawn to an offscreen
// canvas at one of a few sizes and that picture is what every frame uses, so
// a board of figures costs what a board of pictures does. The least recently
// used go when the pictures kept grow past a limit.
//
// A figure in motion is a few such pictures, one for each frame of the motion
// (figures/motion.ts). An arm drawn back or a body lying down reaches past the
// figure's box, so a frame is cut to what is drawn in it and says where that
// is. Frames not drawn yet are drawn between redraws (warmFrames), a few
// milliseconds at a time, and until then a figure holds the pose it had.
//
// A figure's outline is read from a small copy of it, so a click between its
// legs or beside its head lands on what is behind.
// ============================================

import { drawFigure, FIGURE_BOX, figureBoxOf } from '@/figures/drawFigure';
import { MOTIONS, poseOf, type MotionName } from '@/figures/motion';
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

/** A picture of a figure and where it goes, in units of the figure's box. */
export interface FigureFrame {
  readonly canvas: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const frames = new WeakMap<HTMLCanvasElement, FigureFrame>();
const kept = new Map<string, HTMLCanvasElement>();
let keptPixels = 0;

function blank(
  width: number,
  height: number,
  read = height === MASK_HEIGHT
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: read });
  return ctx ? { canvas, ctx } : null;
}

/** How long a frame may spend drawing figures at a size not yet kept. */
const FRAME_MS = 8;
/** Milliseconds this frame may still spend so; no limit outside a frame. */
let left = Infinity;
let coarse = false;
/** The tallest a frame of a motion is drawn, so that all of a board's fit in the room there is. */
let tallestFrame: number = RASTER_HEIGHTS[RASTER_HEIGHTS.length - 1];
/** Of a figure's box, about how much a frame covers once cut. */
const FRAME_SHARE = 0.4;

/**
 * Begins a frame of the scene. Zooming in asks for every figure at a new size
 * at once: past a few milliseconds the rest are drawn from a size already kept.
 *
 * `moving` is how many figures move on the board. Each keeps a round of frames,
 * and when those of all of them would not fit, all are drawn at a smaller size:
 * evicting them would have every figure drawn again on every breath.
 */
export function beginRasterFrame(moving = 0): void {
  left = FRAME_MS;
  coarse = false;
  const area = (height: number) =>
    height * height * (FIGURE_BOX.width / FIGURE_BOX.height) * FRAME_SHARE;
  const round = MOTIONS.idle.frames * moving;
  tallestFrame =
    [...RASTER_HEIGHTS].reverse().find((height) => area(height) * round <= MOST_PIXELS * 0.6) ??
    RASTER_HEIGHTS[0];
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
  keep(key, made.canvas);
  return made.canvas;
}

function keep(key: string, canvas: HTMLCanvasElement): void {
  kept.set(key, canvas);
  keptPixels += canvas.width * canvas.height;
  for (const [oldest, old] of kept) {
    if (keptPixels <= MOST_PIXELS || oldest === key) break;
    kept.delete(oldest);
    keptPixels -= old.width * old.height;
  }
}

/** Room round a figure's box for what a pose reaches past it, in the box's units. */
const REACH = 190;
let sheet: ReturnType<typeof blank> = null;
let small: ReturnType<typeof blank> = null;
/** The copy a frame's edges are looked for in is this many times smaller. */
const FIND = 8;

/** Draw one frame of a motion, cut to what is in it. */
function drawFrame(
  recipe: FigureRecipe,
  side: FigureSide,
  mirrored: boolean,
  height: number,
  motion: MotionName,
  index: number
): HTMLCanvasElement | null {
  const box = figureBoxOf(recipe);
  const scale = height / box.height;
  const width = Math.ceil((box.width + REACH * 2) * scale);
  const tall = Math.ceil((box.height + REACH * 2) * scale);
  sheet ??= blank(width, tall, true);
  small ??= blank(1, 1, true);
  if (!sheet || !small) return null;
  if (sheet.canvas.width < width) sheet.canvas.width = width;
  if (sheet.canvas.height < tall) sheet.canvas.height = tall;
  sheet.ctx.setTransform(1, 0, 0, 1, 0, 0);
  sheet.ctx.clearRect(0, 0, width, tall);
  sheet.ctx.setTransform(scale, 0, 0, scale, REACH * scale, REACH * scale);
  drawFigure(sheet.ctx, recipe, side, { mirrored, pose: poseOf(motion, index) });

  const cut = { x: 0, y: 0, right: width, bottom: tall };
  try {
    const w = Math.ceil(width / FIND);
    const h = Math.ceil(tall / FIND);
    if (small.canvas.width < w) small.canvas.width = w;
    if (small.canvas.height < h) small.canvas.height = h;
    small.ctx.clearRect(0, 0, w, h);
    small.ctx.drawImage(sheet.canvas, 0, 0, w * FIND, h * FIND, 0, 0, w, h);
    const { data } = small.ctx.getImageData(0, 0, w, h);
    const edge = { left: w, top: h, right: -1, bottom: -1 };
    for (let i = 3, n = 0; i < data.length; i += 4, n++) {
      if (data[i] === 0) continue;
      const x = n % w;
      const y = Math.floor(n / w);
      edge.left = Math.min(edge.left, x);
      edge.right = Math.max(edge.right, x);
      edge.top = Math.min(edge.top, y);
      edge.bottom = Math.max(edge.bottom, y);
    }
    if (edge.right >= 0) {
      // A square more each way, for a thin tip the small copy lost.
      cut.x = Math.max(0, (edge.left - 1) * FIND);
      cut.y = Math.max(0, (edge.top - 1) * FIND);
      cut.right = Math.min(width, (edge.right + 2) * FIND);
      cut.bottom = Math.min(tall, (edge.bottom + 2) * FIND);
    }
  } catch {
    // Pixels the browser will not give: the frame is kept whole.
  }
  const w = cut.right - cut.x;
  const h = cut.bottom - cut.y;
  const made = blank(w, h);
  if (!made) return null;
  made.ctx.drawImage(sheet.canvas, cut.x, cut.y, w, h, 0, 0, w, h);
  frames.set(made.canvas, {
    canvas: made.canvas,
    x: cut.x / scale - REACH,
    y: cut.y / scale - REACH,
    width: w / scale,
    height: h / scale,
  });
  return made.canvas;
}

interface WantedFrame {
  readonly key: string;
  readonly draw: () => HTMLCanvasElement | null;
}
/** Frames asked for and not drawn yet, first come first. */
const wanted = new Map<string, WantedFrame>();

/**
 * One frame of a made figure's motion, or null while it is not drawn: the
 * figure is then drawn standing. A frame that loops asks for
 * its whole round, so that a breath starts once all of it is there.
 */
export function figureFrame(
  recipe: FigureRecipe,
  side: FigureSide,
  mirrored: boolean,
  pixels: number,
  motion: MotionName,
  index: number
): FigureFrame | null {
  const height = Math.min(rasterHeight(pixels), tallestFrame);
  const { frames: count, loops } = MOTIONS[motion];
  const keyAt = (at: number) => `${motion}${at}|${side}|${mirrored}|${height}|${recipeKey(recipe)}`;
  const ask = (at: number): WantedFrame => ({
    key: keyAt(at),
    draw: () => drawFrame(recipe, side, mirrored, height, motion, at),
  });
  let whole = true;
  if (loops) {
    for (let at = 0; at < count; at++) {
      const key = keyAt(at);
      if (kept.has(key)) continue;
      whole = false;
      wanted.set(key, ask(at));
    }
  }
  const key = keyAt(index);
  const found = kept.get(key);
  if (found && whole) {
    kept.delete(key);
    kept.set(key, found);
    return frames.get(found) ?? null;
  }
  // A breath can wait; a blow or a body on the ground cannot.
  if (loops && motion !== 'down' && motion !== 'prone' && motion !== 'walk') return null;
  if (found) return frames.get(found) ?? null;
  if (left <= 0) {
    coarse = true;
    wanted.set(key, ask(index));
    // The frame before stays until this one is drawn: half fallen, not on its feet again.
    for (let back = 1; back < count && (loops || back <= index); back++) {
      const before = kept.get(keyAt((index - back + count) % count));
      if (before) return frames.get(before) ?? null;
    }
    const last = keyAt(MOTIONS.fall.frames - 1).replace(motion, 'fall');
    const fallen = motion === 'down' ? kept.get(last) : undefined;
    return (fallen && frames.get(fallen)) ?? null;
  }
  const began = performance.now();
  const canvas = ask(index).draw();
  left -= performance.now() - began;
  wanted.delete(key);
  if (!canvas) return null;
  keep(key, canvas);
  return frames.get(canvas) ?? null;
}

/** Draw frames asked for, for about this long. True when some are still to be drawn. */
export function warmFrames(ms: number): boolean {
  const end = performance.now() + ms;
  for (const [key, { draw }] of wanted) {
    if (performance.now() >= end) return true;
    wanted.delete(key);
    if (kept.has(key)) continue;
    const canvas = draw();
    if (canvas) keep(key, canvas);
  }
  return false;
}

export const framesWanted = (): boolean => wanted.size > 0;

/** What the kept pictures take, for the record: their number and pixels. */
export const rasterUse = (): { pictures: number; pixels: number } => ({
  pictures: kept.size,
  pixels: keptPixels,
});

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

/** The mask of a frame, for picking a body that lies on the ground. */
export const frameMask = ({ canvas }: FigureFrame): FigureMask | null =>
  maskFrom(canvas, canvas.width, canvas.height);

export function pictureMask(
  image: (HTMLImageElement | HTMLCanvasElement) & { naturalWidth: number; naturalHeight: number }
): FigureMask | null {
  return maskFrom(image, image.naturalWidth, image.naturalHeight);
}
