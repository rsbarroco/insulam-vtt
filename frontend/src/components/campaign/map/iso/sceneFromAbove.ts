// ============================================
// A built scene for the top-down view
//
// That view draws one picture under its grid, fog and tokens. A built scene
// becomes that picture: the map's own one, if it has one, with the ground and
// the tops of the scenery on it.
// ============================================

import { useMemo } from 'react';
import type { MapScene } from '@/utils/mapScene';
import { drawPropTops } from './drawProps';
import { drawGroundFromAbove } from './drawTerrain';
import { makeCanvas } from './groundArt';

const LEVELS = [64, 32, 16, 8] as const;
/** Pixels the map's picture may have: about 40 MB. */
const ROOM = 10_000_000;

/** The scene seen from above, drawn over the map's picture if there is one. */
export function sceneFromAbove(
  scene: MapScene,
  picture: HTMLImageElement | null,
  room = ROOM
): HTMLCanvasElement {
  const level =
    LEVELS.find((l) => scene.cols * scene.rows * l * l <= room) ?? LEVELS[LEVELS.length - 1];
  const canvas = makeCanvas(scene.cols * level, scene.rows * level);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingQuality = 'high';
  if (picture) ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  drawGroundFromAbove(ctx, scene, level, picture !== null);
  drawPropTops(ctx, scene, level);
  return canvas;
}

/** What the top-down view draws as the map: its picture, with the built scene on it. */
export function useMapPicture(
  picture: HTMLImageElement | null,
  scene: MapScene | null,
  /** The map has a picture, which may still be on its way. */
  hasPicture: boolean
): HTMLImageElement | HTMLCanvasElement | null {
  return useMemo(() => {
    if (!scene || (hasPicture && !picture)) return picture;
    return sceneFromAbove(scene, picture);
  }, [picture, scene, hasPicture]);
}
