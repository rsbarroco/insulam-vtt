/**
 * Painting ground and moving scenery about: pure changes to a built scene,
 * which give the same scene back when nothing changed.
 */

import { describe, it, expect } from 'vitest';
import { blankScene, GROUNDS, SCENE_LIMITS, type MapScene, type SceneProp } from '@/utils/mapScene';
import {
  addProp,
  brushCells,
  cellsBetween,
  centredOn,
  changeProp,
  fillGround,
  newProp,
  paintGround,
  propOn,
  removeProp,
  turnProp,
} from '../iso/sceneBrush';

const COLS = 6;
const ROWS = 4;
const scene = (...props: SceneProp[]): MapScene => ({ ...blankScene(COLS, ROWS, 'grass'), props });
const groundAt = (from: MapScene, x: number, y: number) => GROUNDS[from.ground[y * from.cols + x]];
const crate = (id: string, x: number, y: number): SceneProp => ({
  id,
  kind: 'crate',
  x,
  y,
  turn: 0,
});

describe('the ground brush', () => {
  it('covers a square of its size about the pointer and stays on the board', () => {
    expect(brushCells({ x: 2, y: 2 }, 1, scene())).toEqual([{ x: 2, y: 2 }]);
    expect(brushCells({ x: 2, y: 2 }, 3, scene())).toHaveLength(9);
    expect(brushCells({ x: 0, y: 0 }, 3, scene())).toHaveLength(4);
    expect(brushCells({ x: 5, y: 3 }, 2, scene())).toEqual([{ x: 5, y: 3 }]);
  });

  it('leaves no gap on a quick drag', () => {
    const line = cellsBetween({ x: 0, y: 0 }, { x: 5, y: 2 });
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line[line.length - 1]).toEqual({ x: 5, y: 2 });
    line.slice(1).forEach((cell, i) => {
      expect(Math.max(Math.abs(cell.x - line[i].x), Math.abs(cell.y - line[i].y))).toBe(1);
    });
    expect(cellsBetween({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual([{ x: 1, y: 1 }]);
  });

  it('paints only what differs', () => {
    const before = scene();
    const after = paintGround(before, [{ x: 1, y: 2 }], 'water');
    expect(groundAt(after, 1, 2)).toBe('water');
    expect(groundAt(before, 1, 2)).toBe('grass');
    expect(paintGround(after, [{ x: 1, y: 2 }], 'water')).toBe(after);
  });

  it('fills the joined squares of one ground and stops at others, corners included', () => {
    // A river on x = 2, with a diagonal step that corners must not leak through.
    const river = paintGround(
      scene(),
      [
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 3, y: 2 },
        { x: 3, y: 3 },
      ],
      'water'
    );
    const filled = fillGround(river, { x: 0, y: 0 }, 'sand');
    expect(groundAt(filled, 2, 3)).toBe('sand');
    expect(groundAt(filled, 2, 0)).toBe('water');
    expect(groundAt(filled, 3, 1)).toBe('grass');
    expect(groundAt(filled, 5, 3)).toBe('grass');
    expect(fillGround(filled, { x: 0, y: 0 }, 'sand')).toBe(filled);
  });
});

describe('scenery', () => {
  it('is placed about the pointed square and kept on the board', () => {
    expect(
      centredOn({ kind: 'houseSmall', turn: 0, x: 0, y: 0 }, { x: 5, y: 3 }, scene())
    ).toMatchObject({
      x: 3,
      y: 1,
    });
    expect(
      centredOn({ kind: 'houseLarge', turn: 0, x: 0, y: 0 }, { x: 0, y: 0 }, { cols: 2, rows: 2 })
    ).toBeNull();
  });

  it('is a new piece each time, with only what was chosen', () => {
    const choice = { kind: 'crate', turn: 1, blocks: true, scale: 1 } as const;
    const a = newProp(choice, { x: 1, y: 1 }, scene())!;
    const b = newProp({ ...choice, blocks: false, scale: 1.2 }, { x: 1, y: 1 }, scene())!;
    expect(a.id).not.toBe(b.id);
    expect(a).toEqual({ id: a.id, kind: 'crate', x: 1, y: 1, turn: 1, blocks: true });
    expect(b).toEqual({ id: b.id, kind: 'crate', x: 1, y: 1, turn: 1, scale: 1.2 });
  });

  it('is refused off the board, twice on one square, and past the limit', () => {
    expect(addProp(scene(), crate('a', 9, 0))).toBe('off');
    expect(addProp(scene(crate('a', 1, 1)), crate('b', 1, 1))).toBe('taken');
    expect(addProp(scene(crate('a', 1, 1)), { ...crate('b', 1, 1), kind: 'barrel' })).toMatchObject(
      {
        props: [{ id: 'a' }, { id: 'b' }],
      }
    );
    const full = scene(
      ...Array.from({ length: SCENE_LIMITS.maxProps }, (_, i) => crate(`p${i}`, i % COLS, 0))
    );
    expect(addProp(full, crate('more', 1, 3))).toBe('full');
  });

  it('turns about its middle and stays on the board', () => {
    const before: MapScene = {
      ...blankScene(8, 8, 'grass'),
      props: [{ id: 'h', kind: 'houseLarge', x: 1, y: 3, turn: 0 }],
    };
    const after = turnProp(before, 'h');
    expect(after.props[0].turn).toBe(1);
    let turned = before;
    for (let i = 0; i < 4; i++) turned = turnProp(turned, 'h');
    expect(turned.props[0].turn).toBe(0);
    // Too long for this board the other way round: it does not turn.
    const strip = {
      ...blankScene(6, 2, 'grass'),
      props: [{ id: 'l', kind: 'houseLarge', x: 0, y: 0, turn: 0 }] as SceneProp[],
    };
    expect(turnProp(strip, 'l')).toBe(strip);
  });

  it('is changed, found and removed by id', () => {
    const before = scene(crate('a', 1, 1), crate('b', 3, 1));
    expect(changeProp(before, 'a', { x: 2 }).props[0]).toMatchObject({ x: 2, y: 1 });
    expect(changeProp(before, 'a', { x: 1 })).toBe(before);
    expect(changeProp(before, 'a', { x: 99 })).toBe(before);
    const blocking = changeProp(before, 'a', { blocks: true });
    expect(blocking.props[0].blocks).toBe(true);
    expect('blocks' in changeProp(blocking, 'a', { blocks: undefined }).props[0]).toBe(false);
    expect(propOn(before, { x: 3, y: 1 })?.id).toBe('b');
    expect(propOn(before, { x: 0, y: 0 })).toBeNull();
    expect(removeProp(before, 'a').props.map((prop) => prop.id)).toEqual(['b']);
    expect(removeProp(before, 'nobody')).toBe(before);
  });
});
