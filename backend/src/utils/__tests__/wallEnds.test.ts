/**
 * Sight past the end of a wall on a lit map.
 *
 * Two creatures that touch at a corner see each other when a wall only ends
 * there: the line between their middles runs exactly through the wall's end,
 * so a creature is asked for by several points of its space, not its middle
 * alone. Walls that join there, or cross, or carry a closed door, still let
 * nothing through.
 */

import { creatureSees } from '../spirit-layer';

const ROWS = 8;
const G = 50;
/** A wall by the corners of squares, y counted from the bottom. */
const wall = (x1: number, y1: number, x2: number, y2: number, type = 'wall') => ({
  id: `${x1},${y1},${x2},${y2}`, x1: x1 * G, y1: (ROWS - y1) * G, x2: x2 * G, y2: (ROWS - y2) * G, type,
});
const at = (x: number, y: number, side = 1) => ({ position: { x, y }, size: { width: side, height: side }, sightRadius: 0 });
const sees = (walls: object[], a: ReturnType<typeof at>, b: ReturnType<typeof at>) => {
  const map = { wallSegments: walls, lights: [], width: 8, height: ROWS, gridSize: G, globalIllumination: true };
  const there = creatureSees(a, b, map);
  expect(creatureSees(b, a, map)).toBe(there);
  return there;
};

describe('the end of a wall', () => {
  it.each([
    ['a wall below', [wall(3, 0, 3, 3)]],
    ['a wall above', [wall(3, 3, 3, 8)]],
    ['a wall to the side', [wall(0, 3, 3, 3)]],
    ['a closed door', [wall(3, 2, 3, 3, 'door-closed')]],
  ])('does not hide a neighbour diagonally past it: %s', (_name, walls) => {
    expect(sees(walls, at(2, 2), at(3, 3))).toBe(true);
  });

  it('still hides who stands behind the wall', () => {
    expect(sees([wall(3, 0, 3, 3)], at(2, 2), at(3, 2))).toBe(false);
    expect(sees([wall(3, 0, 3, 3)], at(1, 1), at(4, 1))).toBe(false);
  });
});

describe('walls that join at the corner', () => {
  it.each([
    ['a corner', [wall(0, 3, 3, 3), wall(3, 3, 3, 0)]],
    ['a corner of a wall and a locked door', [wall(0, 3, 3, 3), wall(3, 3, 3, 2, 'door-locked')]],
    ['a wall run straight past it', [wall(3, 0, 3, 8)]],
    ['a wall in two pieces', [wall(3, 0, 3, 3), wall(3, 3, 3, 8)]],
    ['two walls that cross', [wall(0, 3, 8, 3), wall(3, 0, 3, 8)]],
  ])('let no sight through: %s', (_name, walls) => {
    expect(sees(walls, at(2, 2), at(3, 3))).toBe(false);
    expect(sees(walls, at(1, 1), at(3, 3, 2))).toBe(false);
  });
});
