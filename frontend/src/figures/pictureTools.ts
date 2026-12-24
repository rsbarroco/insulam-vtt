// ============================================
// Making a figure from an uploaded picture: the work on its pixels
//
// Cutting off empty borders, finding the feet, clearing a plain background
// and standing a front and a back on one common foot. Rows run downwards from
// the top, as in a canvas; a picture is its RGBA bytes.
//
// Pure: no React, no canvas. figurePicture.ts reads and writes the files.
// ============================================

/** Four bytes to a pixel, as ImageData holds them. */
export interface Raster {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** At or under this alpha a pixel is empty: compression leaves faint dust in clear areas. */
const EMPTY = 12;
/** From this alpha on a pixel is part of the body, not of a soft shadow or a glow. */
const SOLID = 128;

// ── Files ───────────────────────────────────────────────────────────────────

/**
 * What a file is and how large its picture, read from its first bytes: the
 * name may say otherwise, and a huge picture is refused before it is opened.
 */
export function pictureHeader(
  bytes: Uint8Array
): { type: 'png' | 'webp'; width: number; height: number } | null {
  const text = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));
  const little = (at: number, count: number) => {
    let value = 0;
    for (let i = count - 1; i >= 0; i--) value = value * 256 + bytes[at + i];
    return value;
  };
  if (bytes.length < 30) return null;
  if (text(1, 3) === 'PNG' && text(12, 4) === 'IHDR') {
    const big = (at: number) =>
      ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    return { type: 'png', width: big(16), height: big(20) };
  }
  if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') return null;
  switch (text(12, 4)) {
    case 'VP8X':
      return { type: 'webp', width: little(24, 3) + 1, height: little(27, 3) + 1 };
    case 'VP8L': {
      const bits = little(21, 4);
      return {
        type: 'webp',
        width: (bits % 16384) + 1,
        height: (Math.floor(bits / 16384) % 16384) + 1,
      };
    }
    case 'VP8 ':
      return { type: 'webp', width: little(26, 2) % 16384, height: little(28, 2) % 16384 };
    default:
      return null;
  }
}

/** The size a picture is made smaller to so neither side passes `most`; never larger. */
export function fitWithin(
  width: number,
  height: number,
  most: number
): { width: number; height: number } {
  const scale = Math.min(1, most / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// ── Reading the pixels ──────────────────────────────────────────────────────

/** Whether part of the picture is clear: a hundredth of it, more than rounded corners take. */
export function hasClearArea({ data }: Raster): boolean {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] <= EMPTY) clear++;
  return clear * 100 >= data.length / 4;
}

/** The smallest box around everything drawn, or null when there is nothing. */
export function drawnBox({ data, width, height }: Raster): Rect | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= EMPTY) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The part of the picture in the box. */
export function crop(raster: Raster, box: Rect): Raster {
  if (box.width === raster.width && box.height === raster.height) return raster;
  const data = new Uint8ClampedArray(box.width * box.height * 4);
  for (let row = 0; row < box.height; row++) {
    const from = ((box.y + row) * raster.width + box.x) * 4;
    data.set(raster.data.subarray(from, from + box.width * 4), row * box.width * 4);
  }
  return { data, width: box.width, height: box.height };
}

/** Rows from the lowest one up that count as the feet, as a share of the height. */
const FEET_SHARE = 0.04;

/**
 * Where the figure stands, in pixels: under its lowest solid pixels, halfway
 * between the outermost of them, so between two feet. Null when nothing is
 * solid.
 */
export function findFeet({ data, width, height }: Raster): Spot | null {
  const box = drawnBox({ data, width, height });
  if (!box) return null;
  const solid = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= SOLID;
  let bottom = -1;
  for (let y = box.y + box.height - 1; y >= box.y && bottom < 0; y--) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (solid(x, y)) {
        bottom = y;
        break;
      }
    }
  }
  if (bottom < 0) return null;
  const top = Math.max(box.y, bottom - Math.max(1, Math.round(box.height * FEET_SHARE)) + 1);
  let left = width;
  let right = 0;
  for (let y = top; y <= bottom; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (!solid(x, y)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
    }
  }
  return { x: (left + right) / 2, y: bottom + 1 };
}

// ── Clearing a background ───────────────────────────────────────────────────

/** A colour is part of the background when this share of the border has it. */
const BORDER_SHARE = 0.08;
const MOST_COLOURS = 32;
/** Beyond the tolerance, how much further a colour of the outline must be to stay solid. */
const FADE = 60;

/** How far apart two colours are, 0 to 255: the largest difference of a channel. */
function apart(data: Uint8ClampedArray, at: number, colour: readonly number[]): number {
  return Math.max(
    Math.abs(data[at] - colour[0]),
    Math.abs(data[at + 1] - colour[1]),
    Math.abs(data[at + 2] - colour[2])
  );
}

function borderPixels(width: number, height: number): number[] {
  const pixels: number[] = [];
  for (let x = 0; x < width; x++) pixels.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) pixels.push(y * width, y * width + width - 1);
  return pixels;
}

/**
 * The colours the border is made of: one for a plain background, a few for a
 * gradient or for the squares some programs draw where a picture is clear.
 */
function borderColours({ data, width, height }: Raster, tolerance: number): number[][] {
  const found: Array<{ colour: number[]; count: number }> = [];
  let total = 0;
  for (const pixel of borderPixels(width, height)) {
    const at = pixel * 4;
    if (data[at + 3] <= EMPTY) continue;
    total++;
    const known = found.find(({ colour }) => apart(data, at, colour) <= tolerance);
    if (known) known.count++;
    else if (found.length < MOST_COLOURS)
      found.push({ colour: [data[at], data[at + 1], data[at + 2]], count: 1 });
  }
  found.sort((a, b) => b.count - a.count);
  return found
    .filter(({ count }, index) => index === 0 || count >= total * BORDER_SHARE)
    .map(({ colour }) => colour);
}

/**
 * The picture with its background clear: every pixel that can be reached from
 * the border through colours of the border. `tolerance` is how different a
 * colour may be, 0 to 255. What the figure encloses stays, as the gap between
 * an arm and the body. The given picture is not changed.
 */
export function clearBackground(raster: Raster, tolerance: number): Raster {
  const { width, height } = raster;
  const data = new Uint8ClampedArray(raster.data);
  const colours = borderColours(raster, tolerance);
  const distance = (at: number) =>
    colours.reduce((nearest, colour) => Math.min(nearest, apart(raster.data, at, colour)), 256);
  const cleared = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let end = 0;
  const visit = (pixel: number) => {
    if (cleared[pixel]) return;
    const at = pixel * 4;
    if (raster.data[at + 3] > EMPTY && distance(at) > tolerance) return;
    cleared[pixel] = 1;
    queue[end++] = pixel;
  };
  borderPixels(width, height).forEach(visit);
  for (let next = 0; next < end; next++) {
    const pixel = queue[next];
    const x = pixel % width;
    if (x > 0) visit(pixel - 1);
    if (x < width - 1) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel < width * (height - 1)) visit(pixel + width);
  }
  // The outline was blended with the background: fade what is still close to
  // it, or a rim of the old colour goes round the figure.
  for (let next = 0; next < end; next++) {
    const pixel = queue[next];
    data[pixel * 4 + 3] = 0;
    const x = pixel % width;
    for (const beside of [
      x > 0 ? pixel - 1 : -1,
      x < width - 1 ? pixel + 1 : -1,
      pixel - width,
      pixel + width,
    ]) {
      if (beside < 0 || beside >= cleared.length || cleared[beside]) continue;
      const at = beside * 4;
      const share = Math.min(1, (distance(at) - tolerance) / FADE);
      data[at + 3] = Math.min(data[at + 3], Math.round(raster.data[at + 3] * share));
    }
  }
  return { data, width, height };
}

// ── A front and a back on one foot ──────────────────────────────────────────

/** One side of a figure: its size and its foot, in its own pixels. */
export interface Side {
  readonly width: number;
  readonly height: number;
  readonly foot: Spot;
}

/** Where both sides go on pictures of one size, so that one foot serves both. */
export interface Sheet {
  readonly width: number;
  readonly height: number;
  readonly foot: Spot;
  /** Each side's place on its picture, in the order given. */
  readonly places: readonly Rect[];
}

/**
 * A figure has one foot and one size for its two pictures. The back is made as
 * tall as the front, and each is given the empty border that puts its foot in
 * the same place.
 */
export function layOut(sides: readonly Side[]): Sheet {
  const [front] = sides;
  const scaled = sides.map((side) => {
    const scale = front.height / side.height;
    return {
      width: side.width * scale,
      height: front.height,
      foot: { x: side.foot.x * scale, y: side.foot.y * scale },
    };
  });
  const most = (of: (side: Side) => number) => Math.max(...scaled.map(of));
  const foot = { x: Math.ceil(most((s) => s.foot.x)), y: Math.ceil(most((s) => s.foot.y)) };
  const width = foot.x + Math.ceil(most((s) => s.width - s.foot.x));
  const height = foot.y + Math.ceil(most((s) => s.height - s.foot.y));
  return {
    width,
    height,
    foot,
    places: scaled.map((side) => ({
      x: foot.x - side.foot.x,
      y: foot.y - side.foot.y,
      width: side.width,
      height: side.height,
    })),
  };
}
