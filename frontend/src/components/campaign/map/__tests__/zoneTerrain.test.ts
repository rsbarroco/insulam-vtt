import { describe, expect, it } from 'vitest';
import type { SpellZone } from '@/types';
import { zoneTerrain } from '../zoneTerrain';
import { areaSquares } from '@/utils/areaSquares';

const board = { feetPerSquare: 5, diagonalRule: 'flat' as const, cols: 30, rows: 30 };
const zone = (over: Partial<SpellZone>): SpellZone => ({
  id: 'z',
  spell: 'Spike Growth',
  casterId: 'caster',
  mapId: 'm',
  shape: 'sphere',
  sizeFeet: 20,
  center: { x: 10, y: 10 },
  save: null,
  slotLevel: 2,
  spared: [],
  concentration: true,
  ...over,
});
const mover = { id: 'mover', size: { width: 1, height: 1 } };
const noCaster = () => null;

describe('zoneTerrain', () => {
  it('makes Difficult Terrain of Spike Growth’s squares, and of Web’s, the dearest counting', () => {
    const terrain = zoneTerrain(
      [
        zone({ difficult: 1 }),
        zone({
          id: 'w',
          spell: 'Wall of Thorns',
          shape: 'wall',
          center: { x: 10, y: 10 },
          cells: [{ x: 10, y: 10 }],
          difficult: 3,
        }),
      ],
      mover,
      noCaster,
      board
    )!;
    expect(terrain({ x: 12, y: 10 })).toEqual({ extra: 1, halved: false, blocked: false });
    expect(terrain({ x: 10, y: 10 })).toEqual({ extra: 3, halved: false, blocked: false });
    expect(terrain({ x: 20, y: 10 })).toEqual({ extra: 0, halved: false, blocked: false });
    // A Large creature is slowed when any square under it is in the area.
    const large = zoneTerrain(
      [zone({ difficult: 1 })],
      { id: 'big', size: { width: 2, height: 2 } },
      noCaster,
      board
    )!;
    expect(large({ x: 14, y: 14 }).extra).toBe(1);
    expect(large({ x: 15, y: 15 }).extra).toBe(0);
  });

  it('halves the Speed in Spirit Guardians for the creatures it affects, not its caster nor those spared', () => {
    const guardians = zone({
      spell: 'Spirit Guardians',
      shape: 'emanation',
      sizeFeet: 15,
      center: null,
      halvesSpeed: true,
      spared: ['ally'],
    });
    const caster = () => ({ x: 5, y: 5, width: 1, height: 1 });
    expect(zoneTerrain([guardians], mover, caster, board)!({ x: 7, y: 5 }).halved).toBe(true);
    expect(zoneTerrain([guardians], mover, caster, board)!({ x: 9, y: 5 }).halved).toBe(false);
    expect(zoneTerrain([guardians], { ...mover, id: 'ally' }, caster, board)).toBeNull();
    expect(zoneTerrain([guardians], { ...mover, id: 'caster' }, caster, board)).toBeNull();
  });

  it('blocks the squares of Wall of Force, and leaves movement alone where no zone changes it', () => {
    const wall = zone({
      spell: 'Wall of Force',
      shape: 'wall',
      cells: [
        { x: 3, y: 3 },
        { x: 3, y: 4 },
      ],
      blocks: true,
    });
    expect(zoneTerrain([wall], mover, noCaster, board)!({ x: 3, y: 4 }).blocked).toBe(true);
    expect(areaSquares(wall, null, board)).toEqual([
      { x: 3, y: 3 },
      { x: 3, y: 4 },
    ]);
    expect(zoneTerrain([zone({ spell: 'Moonbeam' })], mover, noCaster, board)).toBeNull();
  });
});
