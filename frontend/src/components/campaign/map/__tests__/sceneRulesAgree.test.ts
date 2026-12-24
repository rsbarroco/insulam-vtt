/**
 * The hints and the server say the same. The server's answers on random built
 * maps are in backend/src/__tests__/fixtures/sceneRules.json, written and
 * checked by the backend's test of this name: here the browser works the
 * cover hint, and what a player's screen shows of a lit map, out from the
 * same maps.
 */

import { describe, expect, it } from 'vitest';
import type { Token } from '@/types';
import type { LightSource, WallSegment } from '@/types/walls';
import { coverWith } from '@/utils/boardSight';
import { readScene } from '@/utils/mapScene';
import { sceneryFor, withScenery } from '@/utils/sceneRules';
import { isPointVisible } from '@/utils/raycasting';
import { spacePoints } from '@/utils/tokenCentre';
import { isSeen, type InsideFn } from '@/utils/visibilityRule';
import { sightRule } from '../sightRule';
import { createVisionCache } from '../vision';
import cases from '../../../../../../backend/src/__tests__/fixtures/sceneRules.json';

const standing = ({ position, size }: Pick<Token, 'position' | 'size'>) => ({
  cell: position,
  size,
});

describe.each(cases.map((one) => [one.seed, one] as const))('random map %i', (_seed, map) => {
  const scene = readScene(map.scene);
  const walls = map.walls as WallSegment[];
  const tokens = map.tokens as unknown as Token[];
  const [hero, ...rest] = tokens;

  it('hints at the cover the server gives, for the same reason', () => {
    const hints = rest.map((target) => {
      const { cover, by } = coverWith(standing(hero), standing(target), {
        heights: map,
        others: rest.filter((token) => token !== target).map(standing),
        scenery: sceneryFor(scene, walls, map, map.gridSize),
      });
      return `${cover}: ${by}`;
    });
    expect(hints).toEqual(map.cover);
  });

  it('shows on a lit map the creatures the server sends', () => {
    const { cols, rows, gridSize } = map;
    const board = withScenery(walls, map.lights as LightSource[], {
      scene,
      heights: map,
      rows,
      gridSize,
      feetPerSquare: 5,
    });
    const burning = board.lights.filter((light) => light.enabled) as LightSource[];
    const vision = createVisionCache().compute(
      [hero],
      burning,
      board.walls as readonly WallSegment[],
      { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize, mapWidth: cols, mapHeight: rows }
    );
    const { viewers, lits } = sightRule([hero], burning, vision, false, gridSize);
    const inside: InsideFn = (point, polygon) => isPointVisible(point, polygon);
    const seen = tokens.filter((token) => {
      // At the points themselves: the view's own two pixels of grace are for doors.
      const points = spacePoints(token, gridSize, rows);
      return token === hero || points.some((at) => isSeen(at, viewers, lits, false, inside));
    });
    expect(seen.map(({ id }) => id)).toEqual(map.seen);
  });
});
