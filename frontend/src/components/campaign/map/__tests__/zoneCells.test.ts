import { describe, expect, it } from 'vitest';
import { zoneCells, zoneLabelCell } from '../zoneCells';

const board = { feetPerSquare: 5, diagonalRule: 'flat' as const, cols: 30, rows: 30 };
const has = (cells: Array<{ x: number; y: number }>, x: number, y: number) =>
  cells.some((cell) => cell.x === x && cell.y === y);

describe('zoneCells', () => {
  it('covers a Sphere’s radius round the square aimed at, as the server counts it', () => {
    const cells = zoneCells(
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
    const cells = zoneCells({ shape: 'cube', sizeFeet: 20, center: { x: 12, y: 5 } }, null, board);
    expect(cells).toHaveLength(16);
    expect(has(cells, 11, 4)).toBe(true);
    expect(has(cells, 14, 7)).toBe(true);
    expect(has(cells, 10, 5)).toBe(false);
  });

  it('puts an Emanation round its caster, leaving out the caster’s squares', () => {
    const caster = { x: 5, y: 5, width: 1, height: 1 };
    const cells = zoneCells({ shape: 'emanation', sizeFeet: 15, center: null }, caster, board);
    expect(cells).toHaveLength(48);
    expect(has(cells, 5, 5)).toBe(false);
    expect(has(cells, 8, 8)).toBe(true);
    expect(zoneCells({ shape: 'emanation', sizeFeet: 15, center: null }, null, board)).toEqual([]);
  });

  it('leaves out squares off the map', () => {
    expect(
      zoneCells({ shape: 'cylinder', sizeFeet: 5, center: { x: 0, y: 0 } }, null, board)
    ).toHaveLength(4);
  });

  it('writes the name over the centre, or the caster', () => {
    expect(zoneLabelCell({ center: { x: 3, y: 4 } }, null)).toEqual({ x: 3, y: 4 });
    expect(zoneLabelCell({ center: null }, { x: 1, y: 2, width: 1, height: 1 })).toEqual({
      x: 1,
      y: 2,
    });
  });
});
