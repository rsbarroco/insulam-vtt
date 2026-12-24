import { describe, expect, it } from 'vitest';
import { areaSquares, middleSquare } from '../areaSquares';

const board = { feetPerSquare: 5, diagonalRule: 'flat' as const, cols: 30, rows: 30 };
const has = (cells: Array<{ x: number; y: number }>, x: number, y: number) =>
  cells.some((cell) => cell.x === x && cell.y === y);

describe('areaSquares', () => {
  it('covers a Sphere’s radius round the square aimed at, as the server counts it', () => {
    const cells = areaSquares(
      { shape: 'sphere', sizeFeet: 20, center: { x: 12, y: 5 } },
      null,
      board
    );
    expect(cells).toHaveLength(81);
    expect(has(cells, 8, 5)).toBe(true);
    expect(has(cells, 16, 9)).toBe(true);
    expect(has(cells, 7, 5)).toBe(false);
  });

  it('lays a Cube’s side round the square aimed at', () => {
    const cells = areaSquares({ shape: 'cube', sizeFeet: 20, center: { x: 12, y: 5 } }, null, board);
    expect(cells).toHaveLength(16);
    expect(has(cells, 11, 4)).toBe(true);
    expect(has(cells, 14, 7)).toBe(true);
    expect(has(cells, 10, 5)).toBe(false);
  });

  it('puts an Emanation round its caster, leaving out the caster’s squares', () => {
    const caster = { x: 5, y: 5, width: 1, height: 1 };
    const cells = areaSquares({ shape: 'emanation', sizeFeet: 15, center: null }, caster, board);
    expect(cells).toHaveLength(48);
    expect(has(cells, 5, 5)).toBe(false);
    expect(has(cells, 8, 8)).toBe(true);
    expect(areaSquares({ shape: 'emanation', sizeFeet: 15, center: null }, null, board)).toEqual([]);
  });

  it('takes the squares it is given over the shape, for an area partly under fog', () => {
    const cells = [
      { x: 3, y: 4 },
      { x: 3, y: 5 },
    ];
    const zone = { shape: 'sphere' as const, sizeFeet: 20, center: { x: 3, y: 4 }, cells };
    expect(areaSquares(zone, null, board)).toEqual(cells);
  });

  it('leaves out squares off the map', () => {
    expect(
      areaSquares({ shape: 'cylinder', sizeFeet: 5, center: { x: 0, y: 0 } }, null, board)
    ).toHaveLength(4);
  });

  it('cuts the corners of a Sphere where the map counts every second diagonal twice', () => {
    const cells = areaSquares({ shape: 'sphere', sizeFeet: 20, center: { x: 12, y: 12 } }, null, {
      ...board,
      diagonalRule: 'alternating',
    });
    expect(has(cells, 16, 12)).toBe(true);
    expect(has(cells, 15, 14)).toBe(true);
    expect(has(cells, 15, 15)).toBe(true);
    expect(has(cells, 16, 14)).toBe(false);
    expect(has(cells, 16, 16)).toBe(false);
  });

  it('centres an area on the middle square of a creature, the nearer one of an even space', () => {
    expect(middleSquare({ x: 4, y: 6, width: 1, height: 1 })).toEqual({ x: 4, y: 6 });
    expect(middleSquare({ x: 4, y: 6, width: 2, height: 2 })).toEqual({ x: 4, y: 6 });
    expect(middleSquare({ x: 4, y: 6, width: 3, height: 3 })).toEqual({ x: 5, y: 7 });
  });
});
