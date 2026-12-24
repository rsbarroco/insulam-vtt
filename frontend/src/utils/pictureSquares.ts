// ============================================
// A map's squares against its picture's shape
//
// The picture is drawn over the whole grid, so a grid of another shape
// stretches it.
// ============================================

import { MAP_LIMITS } from '@/constants/mapLimits';

interface Size {
  width: number;
  height: number;
}

/** How far off the picture's shape a grid may be before anybody would see it. */
const TOLERANCE = 0.05;

const side = (squares: number) =>
  Math.min(MAP_LIMITS.maxSide, Math.max(MAP_LIMITS.minSide, Math.round(squares)));

/**
 * The grid of the picture's shape nearest the one chosen, keeping its longer
 * side; null when the one chosen does not stretch the picture, or none does better.
 */
export function unstretched(picture: Size, grid: Size): Size | null {
  if (!(picture.width > 0 && picture.height > 0 && grid.width > 0 && grid.height > 0)) return null;
  const shape = picture.width / picture.height;
  const off = (size: Size) => Math.abs(size.width / size.height / shape - 1);
  if (off(grid) <= TOLERANCE) return null;
  const longest = Math.max(grid.width, grid.height);
  const fitted =
    shape >= 1
      ? { width: side(longest), height: side(longest / shape) }
      : { width: side(longest * shape), height: side(longest) };
  return off(fitted) < off(grid) ? fitted : null;
}
