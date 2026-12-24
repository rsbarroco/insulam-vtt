// ============================================
// Opening and saving the pictures of a figure
//
// The browser's part of making a figure from a picture: files in, files out.
// The work on the pixels is in pictureTools.ts.
// ============================================

import { fitWithin, layOut, pictureHeader, type Raster, type Side } from './pictureTools';

const MB = 1024 * 1024;

/** A canvas that says its size as a picture does, which is what the scene draws. */
export type CanvasPicture = HTMLCanvasElement & {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
};

/** What is opened at all, and the longest side it is worked on and stored at. */
export const PICTURE_LIMITS = {
  fileBytes: 60 * MB,
  pixels: 80_000_000,
  storedSide: 1024,
} as const;

/** Why a picture cannot be used, in words for whoever chose it. */
export class PictureProblem extends Error {}

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new PictureProblem('This browser cannot work on pictures.');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

function load(address: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new PictureProblem('This picture could not be opened. The file may be damaged.'));
    image.src = address;
  });
}

function read(image: HTMLImageElement): Raster {
  const { width, height } = fitWithin(
    image.naturalWidth,
    image.naturalHeight,
    PICTURE_LIMITS.storedSide
  );
  const ctx = context(width, height);
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/** Opens a chosen file, made smaller when it is larger than a figure needs. */
export async function openPictureFile(file: File): Promise<Raster> {
  if (file.size > PICTURE_LIMITS.fileBytes)
    throw new PictureProblem(
      `This file is ${Math.round(file.size / MB)} MB, too large to open here. Choose one under ${PICTURE_LIMITS.fileBytes / MB} MB.`
    );
  const header = pictureHeader(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  if (!header) throw new PictureProblem('Choose a PNG or WebP picture.');
  if (header.width * header.height > PICTURE_LIMITS.pixels)
    throw new PictureProblem(
      `This picture is ${header.width} by ${header.height} pixels, too large to open here. Make it smaller first: 2,000 pixels tall is more than enough.`
    );
  const address = URL.createObjectURL(file);
  try {
    return read(await load(address));
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** Opens a picture the server already holds. */
export async function openStoredPicture(address: string): Promise<Raster> {
  return read(await load(address));
}

/** The pixels as something the scene can draw. */
export function pictureOf(raster: Raster): CanvasPicture {
  const { width, height } = raster;
  const ctx = context(width, height);
  const pixels = ctx.createImageData(width, height);
  pixels.data.set(raster.data);
  ctx.putImageData(pixels, 0, 0);
  return Object.assign(ctx.canvas, { naturalWidth: width, naturalHeight: height });
}

const blobOf = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));

/** The canvas as a file of at most `limit` bytes: PNG, else WebP, else smaller. */
async function fileOf(canvas: HTMLCanvasElement, limit: number): Promise<File> {
  let now = canvas;
  while (Math.max(now.width, now.height) >= 128) {
    for (const type of ['image/png', 'image/webp']) {
      const blob = await blobOf(now, type);
      // A browser that cannot write WebP gives a PNG again.
      if (blob && blob.type === type && blob.size <= limit)
        return new File([blob], `figure.${type.slice(6)}`, { type });
    }
    const smaller = context(Math.round(now.width * 0.75), Math.round(now.height * 0.75));
    smaller.drawImage(now, 0, 0, smaller.canvas.width, smaller.canvas.height);
    now = smaller.canvas;
  }
  throw new PictureProblem(
    `The server takes pictures of up to ${(limit / MB).toFixed(1)} MB, and this one cannot be made that small.`
  );
}

export interface PreparedSide extends Side {
  readonly picture: CanvasPicture;
}

export interface FigureFiles {
  /** The front, and the back when there is one. */
  readonly files: File[];
  readonly footX: number;
  readonly footY: number;
  /** How much taller the pictures are than the front's body. */
  readonly taller: number;
}

/** The files of a figure: one for each side, of one size, standing on one foot. */
export async function figureFiles(
  sides: readonly PreparedSide[],
  limit: number
): Promise<FigureFiles> {
  const sheet = layOut(sides);
  // Two sides on one sheet may be larger than either was.
  const size = fitWithin(sheet.width, sheet.height, PICTURE_LIMITS.storedSide);
  const scale = size.height / sheet.height;
  const files: File[] = [];
  for (const [index, { picture }] of sides.entries()) {
    const place = sheet.places[index];
    const ctx = context(size.width, size.height);
    ctx.drawImage(
      picture,
      place.x * scale,
      place.y * scale,
      place.width * scale,
      place.height * scale
    );
    files.push(await fileOf(ctx.canvas, limit));
  }
  return {
    files,
    footX: sheet.foot.x / sheet.width,
    footY: sheet.foot.y / sheet.height,
    taller: sheet.height / sides[0].height,
  };
}
