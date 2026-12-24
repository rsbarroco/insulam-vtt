/**
 * The drawings of walls: each part of each material is drawn whichever way it
 * runs, on whole numbers only, and is told apart from the others.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WALL_MATERIALS } from '@/utils/mapScene';
import { drawn, recordingContext, type Recording } from '@/figures/__tests__/recordingContext';
import { unhurried } from '../iso/artCache';
import {
  drawWallSwatch,
  WALL_TALL,
  wallPicture,
  type SolidMaterial,
  type WallPart,
} from '../iso/wallArt';
import type { WallStand } from '../iso/wallLook';

const SOLID = WALL_MATERIALS.filter((material): material is SolidMaterial => material !== 'low');
const PARTS: WallPart[] = ['wall', 'window', 'door-closed', 'door-locked', 'door-open'];
const STANDS: WallStand[] = ['full', 'half', 'cut'];
let last: Recording;

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    last = recordingContext();
    return last.ctx;
  }) as never);
});
afterEach(() => vi.restoreAllMocks());

let variant = 0;
const draw = (
  part: WallPart,
  material: SolidMaterial,
  stand: WallStand,
  du: number,
  dv: number
) => {
  // A picture is kept; another variant is drawn anew.
  const look = { part, material, stand, du, dv, variant, ends: true, posts: 3 };
  const picture = wallPicture(look, 48, unhurried())!;
  expect(last.depth()).toBe(0);
  expect(picture.footY).toBeGreaterThan(0);
  return drawn(last);
};

it.each(SOLID)(
  'draws every part of a %s wall, along both ways of the board and aslant',
  (material) => {
    for (const stand of STANDS)
      for (const [du, dv] of [
        [1, 0],
        [0, 1],
        [0.5, 0.5],
        [0.5, -0.5],
        [0.75, -0.25],
        [0.25, 0],
      ]) {
        const all = PARTS.map((part) => draw(part, material, stand, du, dv));
        const same = PARTS.filter((_, i) => all.indexOf(all[i]) !== i);
        // Straight towards the viewer only its end is seen, which has no lock on it.
        expect([stand, du, dv, same]).toEqual([stand, du, dv, du === dv ? ['door-locked'] : []]);
      }
  }
);

it('draws no two materials alike, on the board and in the picker', () => {
  variant = 5;
  expect(new Set(SOLID.map((one) => draw('wall', one, 'full', 1, 0))).size).toBe(SOLID.length);
  const swatches = WALL_MATERIALS.map((material) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    drawWallSwatch(canvas, material);
    return drawn(last);
  });
  expect(new Set(swatches).size).toBe(WALL_MATERIALS.length);
});

it('cuts a wall to well under half of a creature', () => {
  expect(WALL_TALL.cut).toBeLessThan(0.5);
  expect(WALL_TALL.full).toBeGreaterThan(WALL_TALL.half);
});
