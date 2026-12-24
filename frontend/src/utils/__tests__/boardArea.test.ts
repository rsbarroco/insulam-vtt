/**
 * Areas of effect on the board: which squares each shape covers.
 */

import { describe, it, expect } from 'vitest';
import { areaCells, standsIn } from '../boardArea';
import { areaSquares } from '../areaSquares';

const board = { cols: 20, rows: 20, feetPerSquare: 5 };
const at = (x: number, y: number, size = 1) => ({
  cell: { x, y },
  size: { width: size, height: size },
});
const sorted = (cells: Set<string>) => [...cells].sort();

describe('areaCells', () => {
  it('centres a sphere on the creature aimed at, by the grid’s own distance', () => {
    const cells = areaCells({ shape: 'sphere', sizeFeet: 10 }, at(0, 0), at(10, 10), board);
    expect(cells.has('12,10')).toBe(true);
    expect(cells.has('13,10')).toBe(false);
    // With flat diagonals two squares on the diagonal are 10 ft.
    expect(cells.has('12,12')).toBe(true);
    expect(cells.size).toBe(25);
    expect(cells.has('0,0')).toBe(false);
  });

  it('shows the squares the zone it places will take, by the map’s diagonal rule', () => {
    for (const diagonalRule of ['flat', 'alternating'] as const) {
      for (const shape of ['sphere', 'cylinder', 'cube', 'emanation'] as const) {
        const cells = areaCells({ shape, sizeFeet: 20 }, at(5, 5), at(10, 10, 3), {
          ...board,
          diagonalRule,
        });
        const zone = areaSquares(
          { shape, sizeFeet: 20, center: { x: 11, y: 11 } },
          { x: 5, y: 5, width: 1, height: 1 },
          { ...board, diagonalRule }
        );
        expect(sorted(cells)).toEqual(zone.map(({ x, y }) => `${x},${y}`).sort());
      }
    }
  });

  it('leaves the corners out of a sphere where diagonals alternate', () => {
    const cells = areaCells({ shape: 'sphere', sizeFeet: 20 }, at(0, 0), at(10, 10), {
      ...board,
      diagonalRule: 'alternating',
    });
    expect(cells.has('14,14')).toBe(false);
    expect(cells.has('14,10')).toBe(true);
    expect(cells.size).toBeLessThan(81);
  });

  it('runs a line one square wide from the caster towards the target', () => {
    const cells = areaCells({ shape: 'line', sizeFeet: 30 }, at(2, 5), at(9, 5), board);
    expect(sorted(cells)).toEqual(['3,5', '4,5', '5,5', '6,5', '7,5', '8,5']);
  });

  it('opens a cone as wide as it is long, away from the caster', () => {
    const cells = areaCells({ shape: 'cone', sizeFeet: 15 }, at(5, 5), at(5, 9), board);
    expect(sorted(cells)).toEqual(['4,7', '4,8', '5,6', '5,7', '5,8', '6,7', '6,8']);
    expect(cells.has('5,5')).toBe(false);
    expect(cells.has('5,4')).toBe(false);
  });

  it('points a cone along a diagonal', () => {
    const cells = areaCells({ shape: 'cone', sizeFeet: 15 }, at(5, 5), at(8, 8), board);
    expect(cells.has('6,6')).toBe(true);
    expect(cells.has('7,7')).toBe(true);
    expect(cells.has('4,4')).toBe(false);
    expect(cells.has('5,5')).toBe(false);
  });

  it('places a cube around the creature aimed at', () => {
    const cells = areaCells({ shape: 'cube', sizeFeet: 15 }, at(0, 0), at(10, 10), board);
    expect(cells.size).toBe(9);
    expect(cells.has('9,9')).toBe(true);
    expect(cells.has('11,11')).toBe(true);
    expect(cells.has('12,10')).toBe(false);
  });

  it('makes a cube an even number of squares wide that wide, on the squares its zone takes', () => {
    // Web is a 20-foot Cube: 4 by 4, never 5 by 5.
    const cells = areaCells({ shape: 'cube', sizeFeet: 20 }, at(0, 0), at(10, 10), board);
    const zone = areaSquares(
      { shape: 'cube', sizeFeet: 20, center: { x: 10, y: 10 } },
      null,
      { ...board, diagonalRule: 'flat' }
    );
    expect(cells.size).toBe(16);
    expect(sorted(cells)).toEqual(zone.map(({ x, y }) => `${x},${y}`).sort());
  });

  it('lays a cube that starts at the caster against the caster, never over it', () => {
    const thunderwave = { shape: 'cube', sizeFeet: 15, fromCaster: true } as const;
    const beside = areaCells(thunderwave, at(10, 10), at(11, 10), board);
    expect(sorted(beside)).toEqual(
      ['11,10', '11,11', '11,9', '12,10', '12,11', '12,9', '13,10', '13,11', '13,9'].sort()
    );
    for (const target of [at(11, 11), at(9, 10), at(10, 9), at(9, 11), at(13, 12), at(8, 10, 2)]) {
      const cells = areaCells(thunderwave, at(10, 10), target, board);
      expect(cells.size).toBe(9);
      expect(cells.has('10,10')).toBe(false);
      expect(standsIn(target, cells)).toBe(true);
    }
  });

  it('spreads an emanation from the edges of the caster, leaving its own squares out', () => {
    const cells = areaCells({ shape: 'emanation', sizeFeet: 10 }, at(10, 10, 2), at(0, 0), board);
    expect(cells.has('10,10')).toBe(false);
    expect(cells.has('11,11')).toBe(false);
    // Two squares out from each edge.
    expect(cells.has('8,10')).toBe(true);
    expect(cells.has('7,10')).toBe(false);
    expect(cells.has('13,11')).toBe(true);
    expect(cells.has('14,11')).toBe(false);
  });

  it('keeps to the board', () => {
    const cells = areaCells({ shape: 'sphere', sizeFeet: 20 }, at(5, 5), at(0, 0), board);
    expect([...cells].every((key) => key.split(',').every((n) => Number(n) >= 0))).toBe(true);
  });

  it('follows the size of a square', () => {
    const cells = areaCells({ shape: 'line', sizeFeet: 30 }, at(2, 5), at(9, 5), {
      ...board,
      feetPerSquare: 10,
    });
    expect(sorted(cells)).toEqual(['3,5', '4,5', '5,5']);
  });
});

describe('standsIn', () => {
  it('catches a creature with any square in the area', () => {
    const cells = new Set(['4,4']);
    expect(standsIn(at(4, 4), cells)).toBe(true);
    expect(standsIn(at(3, 3, 2), cells)).toBe(true);
    expect(standsIn(at(5, 5, 2), cells)).toBe(false);
  });
});
