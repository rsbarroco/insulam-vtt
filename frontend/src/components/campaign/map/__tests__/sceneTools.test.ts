/**
 * The hands of the scene editor: drawing walls and doors by the squares, what
 * a change to a house does to its walls, scattering, and what the scenery and
 * the walls do to a step.
 */

import { describe, expect, it } from 'vitest';
import type { WallSegment } from '@/types/walls';
import { blankScene, GROUNDS, PROP_KINDS, type MapScene, type SceneProp } from '@/utils/mapScene';
import { wallsOfRoom } from '@/utils/sceneRules';
import { roomWalls, wallToMap, wallToSquares, type StampWall } from '@/utils/sceneStamp';
import {
  editWalls,
  joinWalls,
  moved,
  placed,
  removed,
  turned,
  undoneWalls,
  withRoom,
} from '../iso/sceneEdits';
import { wallCrossing, withRoughGround } from '../iso/sceneMoves';
import { DENSITIES, scatter, SCATTERS } from '../iso/sceneScatter';
import { addLines, draggedLines, nearestCorner, putInWall, wallNear } from '../iso/sceneWalls';

const board = { cols: 12, rows: 8, gridSize: 50 };
const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};
const wall = (x1: number, y1: number, x2: number, y2: number, type: StampWall['type'] = 'wall') =>
  wallToMap({ x1, y1, x2, y2, type }, board, `${type}:${x1},${y1}`) as WallSegment;
const lines = (walls: readonly WallSegment[]) =>
  walls
    .map((entry) => {
      const { x1, y1, x2, y2, type } = wallToSquares(entry, board);
      return `${type} ${[`${x1},${y1}`, `${x2},${y2}`].sort().join(' ')}`;
    })
    .sort();

describe('drawing walls', () => {
  it('starts and ends at the corners of the squares, on the board', () => {
    expect(nearestCorner({ x: 2.4, y: 2.6 }, board)).toEqual({ x: 2, y: 3 });
    expect(nearestCorner({ x: -3, y: 99 }, board)).toEqual({ x: 0, y: 8 });
  });

  it('draws a line, or four round a room, and none for a click', () => {
    expect(draggedLines({ x: 1, y: 1 }, { x: 5, y: 1 }, 'room')).toHaveLength(1);
    expect(draggedLines({ x: 1, y: 1 }, { x: 5, y: 4 }, 'line')).toHaveLength(1);
    expect(draggedLines({ x: 1, y: 1 }, { x: 5, y: 4 }, 'room')).toHaveLength(4);
    expect(draggedLines({ x: 1, y: 1 }, { x: 1, y: 1 }, 'room')).toEqual([]);
  });

  it('does not draw a wall twice in one place', () => {
    const room = draggedLines({ x: 1, y: 1 }, { x: 5, y: 4 }, 'room');
    const first = addLines(room, [], board, ids())!;
    expect(first.add).toHaveLength(4);
    expect(addLines(room, first.add, board, ids())).toBeNull();
    const shared = draggedLines({ x: 5, y: 1 }, { x: 8, y: 4 }, 'room');
    expect(addLines(shared, first.add, board, ids())!.add).toHaveLength(3);
  });

  it('finds the wall under the pointer, not one a square away', () => {
    const walls = [wall(2, 0, 2, 6), wall(5, 0, 5, 6)];
    expect(wallNear({ x: 2.3, y: 3 }, walls, board)).toBe(walls[0]);
    expect(wallNear({ x: 3.5, y: 3 }, walls, board)).toBeNull();
  });
});

describe('a door', () => {
  it('takes the length of the square it is clicked at out of a wall', () => {
    const change = putInWall({ x: 3.5, y: 1.1 }, 'door-closed', [wall(1, 1, 6, 1)], board, ids())!;
    expect(change.remove).toHaveLength(1);
    expect(lines(change.add)).toEqual(['door-closed 3,1 4,1', 'wall 1,1 3,1', 'wall 4,1 6,1']);
  });

  it('does so whichever way the wall was drawn, and at its ends', () => {
    const back = putInWall({ x: 1.2, y: 1 }, 'window', [wall(6, 1, 1, 1)], board, ids())!;
    expect(lines(back.add)).toEqual(['wall 2,1 6,1', 'window 1,1 2,1']);
  });

  it('changes an opening that is there, stands alone without a wall, and is not put twice', () => {
    const door = wall(3, 1, 4, 1, 'door-closed');
    const locked = putInWall({ x: 3.5, y: 1 }, 'door-locked', [door], board, ids())!;
    expect(lines(locked.add)).toEqual(['door-locked 3,1 4,1']);
    expect(locked.remove).toEqual([door]);
    expect(putInWall({ x: 3.5, y: 1 }, 'door-closed', [door], board, ids())).toBeNull();
    const alone = putInWall({ x: 8.9, y: 5.5 }, 'door-closed', [door], board, ids())!;
    expect(lines(alone.add)).toEqual(['door-closed 9,5 9,6']);
    expect(alone.remove).toEqual([]);
  });
});

describe('a house whose inside is a room', () => {
  const house: SceneProp = { id: 'h', kind: 'houseLarge', x: 1, y: 1, turn: 0, blocks: true };
  const loose = wall(10, 0, 10, 8);
  const start = () => {
    const scene: MapScene = { ...blankScene(board.cols, board.rows, 'grass'), props: [house] };
    const edit = withRoom(scene, 'h', true, { walls: [loose], gridSize: 50, newId: ids() });
    return { scene, edit, walls: editWalls([loose], edit.walls!) };
  };
  const about = (scene: MapScene, walls: readonly WallSegment[]) =>
    wallsOfRoom(scene.props[0], scene, walls, 50);

  it('gets walls, a door and a floor, and loses them again', () => {
    const { edit, walls } = start();
    expect(edit.scene.props[0]).toMatchObject({ room: true });
    expect(edit.scene.props[0].blocks).toBeFalsy();
    expect(lines(edit.walls!.add)).toEqual(
      lines(roomWalls(house).map((line) => wallToMap(line, board, '') as WallSegment))
    );
    expect(edit.scene.ground[1 * board.cols + 1]).toBe(GROUNDS.indexOf('wood'));
    const off = withRoom(edit.scene, 'h', false, { walls, gridSize: 50, newId: ids() });
    expect(editWalls(walls, off.walls!)).toEqual([loose]);
    expect(off.scene.props[0].blocks).toBe(true);
  });

  it('takes them along when it moves, turns or goes, and leaves the others', () => {
    const { edit, walls } = start();
    const hand = { walls, gridSize: 50, newId: ids() };
    for (const change of [
      moved(edit.scene, 'h', { x: 5, y: 3 }, hand),
      turned(edit.scene, 'h', hand),
    ]) {
      if (typeof change === 'string') throw new Error(change);
      const after = editWalls(walls, change.walls!);
      expect(after).toHaveLength(walls.length);
      expect(after).toContain(loose);
      expect(lines(about(change.scene, after))).toEqual(
        lines(roomWalls(change.scene.props[0]).map((l) => wallToMap(l, board, '') as WallSegment))
      );
      // Undone, the walls are where they were.
      expect(lines(editWalls(after, undoneWalls(change.walls)!))).toEqual(lines(walls));
    }
    const gone = removed(edit.scene, 'h', hand);
    if (typeof gone === 'string') throw new Error(gone);
    expect(gone.scene.props).toEqual([]);
    expect(editWalls(walls, gone.walls!)).toEqual([loose]);
  });

  it('comes with them when it is put down as one', () => {
    const scene = blankScene(board.cols, board.rows, 'grass');
    const edit = placed(scene, { ...house, room: true }, { walls: [], gridSize: 50, newId: ids() });
    if (typeof edit === 'string') throw new Error(edit);
    expect(edit.walls!.add).toHaveLength(roomWalls(house).length);
  });

  it('joins two changes to the walls into one with the same end', () => {
    const { edit, walls } = start();
    const back = undoneWalls(edit.walls);
    const both = joinWalls(edit.walls, back)!;
    expect(editWalls([loose], both)).toEqual([loose]);
    expect(joinWalls(null, edit.walls)).toBe(edit.walls);
    expect(walls.length).toBeGreaterThan(1);
  });
});

describe('scattering', () => {
  const cells = Array.from({ length: board.cols * board.rows }, (_, i) => ({
    x: i % board.cols,
    y: Math.floor(i / board.cols),
  }));
  const seeded = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  it('puts pieces of its theme on free, dry squares, one to a square', () => {
    const scene = blankScene(board.cols, board.rows, 'grass');
    scene.ground.fill(GROUNDS.indexOf('water'), 0, board.cols);
    scene.props = [{ id: 'well', kind: 'well', x: 4, y: 4, turn: 0 }];
    for (const theme of ['trees', 'rocks', 'grass'] as const) {
      const next = scatter(scene, cells, theme, 'dense', seeded(7));
      const added = next.props.slice(1);
      expect(added.length).toBeGreaterThan(3);
      const taken = new Set<string>();
      for (const { kind, x, y } of added) {
        expect(Object.keys(SCATTERS[theme].kinds)).toContain(kind);
        const [width, height] = PROP_KINDS[kind].size;
        if (width === 1 && height === 1) {
          expect(y).toBeGreaterThan(0);
          expect(taken.has(`${x},${y}`)).toBe(false);
          taken.add(`${x},${y}`);
        }
      }
      expect(taken.has('4,4')).toBe(false);
    }
  });

  it('is thicker the denser it is asked for', () => {
    const scene = blankScene(board.cols, board.rows, 'grass');
    const counts = (Object.keys(DENSITIES) as (keyof typeof DENSITIES)[]).map(
      (density) => scatter(scene, cells, 'grass', density, seeded(3)).props.length
    );
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[2]).toBeGreaterThan(counts[0]);
  });
});

describe('a step', () => {
  it('is stopped by a wall or a shut door, not by an open one, and cuts no corner', () => {
    const crossing = wallCrossing(
      [wall(3, 0, 3, 4), wall(3, 4, 3, 5, 'door-open'), wall(3, 5, 3, 6, 'door-closed')],
      board.rows,
      50
    )!;
    expect(crossing({ x: 2, y: 2 }, { x: 3, y: 2 })).toBe(true);
    expect(crossing({ x: 3, y: 2 }, { x: 2, y: 3 })).toBe(true);
    expect(crossing({ x: 2, y: 4 }, { x: 3, y: 4 })).toBe(false);
    expect(crossing({ x: 2, y: 5 }, { x: 3, y: 5 })).toBe(true);
    expect(crossing({ x: 2, y: 2 }, { x: 2, y: 3 })).toBe(false);
    expect(wallCrossing([wall(3, 4, 3, 5, 'door-open')], board.rows, 50)).toBeNull();
  });

  it('costs more on rough ground under any of the creature, once', () => {
    const rough = new Set([2 * board.cols + 4]);
    const terrain = withRoughGround(null, rough, { width: 2, height: 2 }, board.cols)!;
    expect(terrain({ x: 3, y: 1 })).toMatchObject({ extra: 1 });
    expect(terrain({ x: 6, y: 1 })).toMatchObject({ extra: 0 });
    const zone = () => ({ extra: 1, halved: true, blocked: false });
    expect(
      withRoughGround(zone, rough, { width: 1, height: 1 }, board.cols)!({ x: 4, y: 2 })
    ).toEqual(zone());
    expect(withRoughGround(null, new Set(), { width: 1, height: 1 }, board.cols)).toBeNull();
  });
});
