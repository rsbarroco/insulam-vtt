/**
 * How the walls stand on the tactical board: which close in a room, which are
 * cut low before one as the camera is turned, where they join, what they are
 * made of, and that nothing behind one is lost.
 */

import { describe, it, expect } from 'vitest';
import type { WallSegment, WallType } from '@/types/walls';
import { blankScene, GROUNDS, type MapScene, type WallMaterial } from '@/utils/mapScene';
import { buildReadyScene, READY_SCENES } from '@/utils/readyScenes';
import { wallToMap } from '@/utils/sceneStamp';
import {
  doorsToShow,
  loweredPieces,
  pickDoor,
  wallPieces,
  type WallPieces,
} from '../iso/drawMapWalls';
import { createHeightGrid, withHeight, type HeightGrid } from '../iso/heightGrid';
import { projectPoint, type IsoView, type QuarterTurn } from '../iso/projection';
import { indoorSquares, wallMaterials, wallStand, type WallLooks } from '../iso/wallLook';

const COLS = 12;
const ROWS = 9;
const G = 50;
const board = { cols: COLS, rows: ROWS, gridSize: G };
const TURNS: QuarterTurn[] = [0, 1, 2, 3];
const view = (rotation: QuarterTurn): IsoView => ({ ...board, rotation });
/** A wall by the corners of squares, y counted up. */
const wall = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  type: WallType = 'wall',
  material?: WallMaterial
): WallSegment => ({
  ...wallToMap({ x1, y1, x2, y2, type }, board, id),
  ...(material ? { material } : {}),
});
/** The room from (3, 2) to (8, 6), with a door to the south. */
const room = [
  wall('south-west', 3, 2, 5, 2),
  wall('door', 5, 2, 6, 2, 'door-closed'),
  wall('south-east', 6, 2, 8, 2),
  wall('east', 8, 2, 8, 6),
  wall('north', 8, 6, 3, 6),
  wall('west', 3, 6, 3, 2),
];
const looksOf = (
  walls: WallSegment[],
  heights: HeightGrid | null = null,
  material: WallMaterial = 'plaster'
): WallLooks => ({
  materials: new Map(walls.map(({ id, material: own }) => [id, own ?? material])),
  indoors: indoorSquares(walls, board, heights),
});
const inside = (indoors: Uint8Array) => indoors.reduce((sum, one) => sum + one, 0);
const items = (pieces: WallPieces) => [...pieces.values()].flat();
const solidOf = (pieces: WallPieces) =>
  items(pieces).flatMap((item) => ('part' in item || !item.solid ? [] : [item]));
const nodesOf = (pieces: WallPieces) => items(pieces).filter((item) => 'part' in item);

describe('the inside of a room', () => {
  it('is what walls and doors close in, open or shut', () => {
    for (const type of ['door-closed', 'door-open', 'door-locked'] as const) {
      const walls = room.map((one) => (one.id === 'door' ? { ...one, type } : one));
      const indoors = indoorSquares(walls, board, null);
      expect(inside(indoors)).toBe(5 * 4);
      expect(indoors[2 * COLS + 3]).toBe(1);
      expect(indoors[2 * COLS + 2]).toBe(0);
    }
  });

  it('stays one with a doorway a square wide left in it, not with a side missing', () => {
    expect(
      inside(
        indoorSquares(
          room.filter(({ id }) => id !== 'door'),
          board,
          null
        )
      )
    ).toBe(20);
    expect(
      inside(
        indoorSquares(
          room.filter(({ id }) => id !== 'north'),
          board,
          null
        )
      )
    ).toBe(0);
  });

  it('is closed in by faces of rock too, and by the board only with walls along it', () => {
    let heights = createHeightGrid(COLS, ROWS);
    for (let y = 2; y <= 6; y++)
      for (let x = 2; x <= 6; x++)
        if (x === 2 || y === 2 || x === 6 || y === 6) heights = withHeight(heights, x, y, 8);
    const pit = indoorSquares([], board, heights);
    expect([pit[4 * COLS + 4], pit[4 * COLS + 9], pit[0]]).toEqual([1, 0, 0]);
    const corner = [wall('a', 0, 4, 4, 4), wall('b', 4, 4, 4, 0)];
    expect(inside(indoorSquares(corner, board, null))).toBe(16);
  });

  it('is told of half a room that is known, and not of light on open ground', () => {
    const west = (x: number, y: number) => x < 6 && x >= 3 && y >= 2 && y < 6;
    expect(inside(indoorSquares(room, board, null, west))).toBe(12);
    expect(inside(indoorSquares([], board, null, (x, y) => Math.hypot(x - 6, y - 4) < 3))).toBe(0);
  });
});

describe('which walls are cut', () => {
  it.each(TURNS)('those before the room, and none behind it, from turn %i', (rotation) => {
    const v = view(rotation);
    const centre = projectPoint(5.5, 4, 0, v);
    const solids = solidOf(wallPieces(room, v, null, null, looksOf(room)));
    expect(new Set(solids.map(({ solid }) => solid!.stand))).toEqual(new Set(['full', 'cut']));
    for (const { wall: own, a, b, solid } of solids) {
      // The whole line of it, so that a long wall's near end does not count for it all.
      const [p, q] =
        own.x1 === own.x2
          ? [
              { x: a.x, y: 4 },
              { x: b.x, y: 4 },
            ]
          : [
              { x: 5.5, y: a.y },
              { x: 5.5, y: b.y },
            ];
      const middle = projectPoint((p.x + q.x) / 2, (p.y + q.y) / 2, 0, v);
      expect([own.id, solid!.stand]).toEqual([own.id, middle.y < centre.y ? 'full' : 'cut']);
    }
  });

  it('is the other way round after two turns', () => {
    const stands = (rotation: QuarterTurn) =>
      new Map(
        solidOf(wallPieces(room, view(rotation), null, null, looksOf(room))).map((piece) => [
          piece.wall.id,
          piece.solid!.stand,
        ])
      );
    for (const rotation of [0, 1] as const) {
      const [one, other] = [stands(rotation), stands((rotation + 2) as QuarterTurn)];
      for (const [id, stand] of one) expect(other.get(id)).toBe(stand === 'full' ? 'cut' : 'full');
    }
  });

  it('cuts a wall between two rooms, leaves one in the open half as high, and rock its edge', () => {
    const side = (indoors: boolean, height = 0, known = true) => ({ indoors, height, known });
    expect(wallStand(side(true), side(true), 'stone')).toBe('cut');
    expect(wallStand(side(true), side(false), 'stone')).toBe('cut');
    expect(wallStand(side(false), side(true), 'stone')).toBe('full');
    expect(wallStand(side(false), side(false), 'stone')).toBe('half');
    expect(wallStand(side(false, 8), side(true), 'rock')).toBe('crest');
    // Of a square the viewer does not know, nothing is told.
    expect(wallStand(side(true, 8, false), side(false), 'rock')).toBe('half');
  });
});

describe('where walls meet', () => {
  it.each(TURNS)('one post joins them, at the corners alone, from turn %i', (rotation) => {
    const pieces = wallPieces(room, view(rotation), null, null, looksOf(room));
    const corners = [
      [3, 2],
      [8, 2],
      [8, 6],
      [3, 6],
    ].map(([x, y]) => projectPoint(x, y, 0, view(rotation)));
    const feet = nodesOf(pieces).flatMap((item) => ('part' in item ? [item.foot] : []));
    expect(feet).toHaveLength(4);
    for (const corner of corners)
      expect(
        feet.some(({ x, y }) => Math.hypot(x - corner.x, y - corner.y) < 1),
        `${corner.x},${corner.y}`
      ).toBe(true);
  });

  it('stands no post where one wall goes on in a line, but where its material changes', () => {
    const line = (material?: WallMaterial) => [
      wall('a', 2, 3, 4, 3),
      wall('b', 4, 3, 7, 3, 'wall', material),
    ];
    const count = (walls: WallSegment[]) =>
      nodesOf(wallPieces(walls, view(0), null, null, looksOf(walls))).length;
    expect(count(line('brick'))).toBe(count(line()) + 1);
  });

  it('gives a discreet wall neither post nor height, whatever is beside it', () => {
    const pieces = wallPieces(room, view(0), null, null, looksOf(room, null, 'low'));
    expect(solidOf(pieces)).toEqual([]);
    expect(nodesOf(pieces)).toEqual([]);
    expect(items(pieces).length).toBeGreaterThan(5);
  });
});

describe('what is behind a wall', () => {
  // A yard wall, half as high, with a creature on each side of it.
  const yard = [wall('yard', 2, 4, 10, 4)];
  const size = { width: 1, height: 1 };

  it.each(TURNS)(
    'is not hidden: it is cut before a creature and stands behind one, turn %i',
    (rotation) => {
      const v = view(rotation);
      const pieces = wallPieces(yard, v, null, null, looksOf(yard));
      const lowered = (y: number) =>
        loweredPieces(pieces, [{ cell: { x: 5, y }, size, body: true }], v, null);
      const [north, south] = [lowered(4), lowered(3)];
      const northIsFar = projectPoint(5.5, 4.5, 0, v).y < projectPoint(5.5, 3.5, 0, v).y;
      expect((northIsFar ? north : south).size).toBeGreaterThan(0);
      expect((northIsFar ? south : north).size).toBe(0);
      // Only near it.
      expect((northIsFar ? north : south).size).toBeLessThan(5);
    }
  );

  it.each(TURNS)('a door in it is shown and can be clicked, turn %i', (rotation) => {
    const v = view(rotation);
    const before = [...room, wall('y1', 1, 1, 10, 1), wall('y2', 1, 7, 10, 7)];
    const pieces = wallPieces(before, v, null, null, looksOf(before));
    const doors = doorsToShow(pieces);
    expect(doors).toHaveLength(1);
    const foot = projectPoint(5.5, 2, 0, v);
    expect(doors[0].foot!.x).toBeCloseTo(foot.x, 0);
    const door = before.filter(({ id }) => id === 'door');
    expect(pickDoor({ x: foot.x, y: foot.y - G * 0.15 }, door, v, pieces, 4)?.id).toBe('door');
    expect(pickDoor({ x: foot.x, y: foot.y - G * 3 }, door, v, pieces, 4)).toBeNull();
  });
});

describe('what a wall is made of', () => {
  const walls = [wall('own', 2, 3, 4, 3, 'wall', 'brick'), wall('rest', 5, 3, 8, 3)];
  const made = (scene: MapScene | null, hasPicture = false, heights: HeightGrid | null = null) =>
    wallMaterials(walls, scene, heights, board, hasPicture).get('rest');
  const ledge = Array.from({ length: COLS }, (_, x) => x).reduce(
    (grid, x) => withHeight(grid, x, 3, 8),
    createHeightGrid(COLS, ROWS)
  );
  const ground = (name: (typeof GROUNDS)[number]) => blankScene(COLS, ROWS, name);

  it("is its own, then the map's, then what the ground beside it suggests", () => {
    expect(
      wallMaterials(walls, { ...ground('grass'), wallMaterial: 'palisade' }, null, board, false)
    ).toEqual(
      new Map([
        ['own', 'brick'],
        ['rest', 'palisade'],
      ])
    );
    expect(made(ground('wood'))).toBe('plaster');
    expect(made(ground('stone'))).toBe('stone');
    expect(made(ground('grass'))).toBe('planks');
    expect(made(ground('grass'), false, ledge)).toBe('rock');
  });

  it('is the discreet look over a picture nothing is built on, and with no scene', () => {
    expect(made(null, true)).toBe('low');
    expect(made(ground('none'), true)).toBe('low');
    expect(made(ground('none'))).toBe('stone');
  });

  it('does not tell of ground the viewer does not know', () => {
    const scene = ground('wood');
    const known = wallMaterials(walls, scene, null, board, false, () => false);
    expect(known.get('rest')).toBe('stone');
  });

  it('fits the ready scenes', () => {
    const of = (id: (typeof READY_SCENES)[number]) => {
      const { scene, heights, walls: lines } = buildReadyScene(id);
      const size = { cols: scene.cols, rows: scene.rows, gridSize: G };
      const placed = lines.map((line, i) => wallToMap(line, size, `w${i}`));
      const grid = { cols: scene.cols, rows: scene.rows, heights } as HeightGrid;
      return new Set(wallMaterials(placed, scene, grid, size, false).values());
    };
    expect(of('tavernInside')).toEqual(new Set(['plaster']));
    expect(of('dungeonHall')).toEqual(new Set(['rock']));
    expect(of('cave')).toEqual(new Set(['rock']));
  });
});
