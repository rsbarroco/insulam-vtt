/**
 * Cutting an area of a scene out, turning it and putting it down again, and
 * the walls of a house going where the house goes.
 */

import { blankScene, GROUNDS, propFits, type MapScene, type SceneProp } from '../mapScene';
import {
  carryWalls, checkStamp, cutStamp, pasteStamp, roomWalls, STAMP_LIMITS, turnStamp, wallToMap, type PlacedWall, type StampWall,
} from '../sceneStamp';

const COLS = 10;
const ROWS = 8;
const G = 40;
const board = { rows: ROWS, gridSize: G };
const ids = () => { let n = 0; return () => `new-${++n}`; };
const house: SceneProp = { id: 'house', kind: 'houseLarge', x: 2, y: 2, turn: 0, room: true };
const lamp: SceneProp = { id: 'lamp', kind: 'lamp', x: 1, y: 1, turn: 0, light: true, cover: 'half' };
const inside = (prop: SceneProp) => roomWalls(prop).map((line, i) => wallToMap(line, board, `h${i}`));
const outline = (walls: readonly StampWall[]) =>
  walls.map(({ x1, y1, x2, y2, type }) => [type, ...[`${x1},${y1}`, `${x2},${y2}`].sort()].join(' ')).sort();

function built(): { scene: MapScene; walls: PlacedWall[]; heights: number[] } {
  const scene = { ...blankScene(COLS, ROWS, 'grass'), props: [house, lamp] };
  scene.ground[COLS + 1] = GROUNDS.indexOf('stone');
  const heights = new Array<number>(COLS * ROWS).fill(0);
  heights[COLS + 1] = 3;
  return { scene, heights, walls: [...inside(house), wallToMap({ x1: 9, y1: 0, x2: 9, y2: 8, type: 'wall' }, board, 'far')] };
}
const area = { x: 1, y: 1, width: 7, height: 6 };
const cut = () => { const { scene, heights, walls } = built(); return cutStamp(scene, heights, walls, G, area); };

it('cuts out the ground, the heights, and what stands wholly in the area', () => {
  const stamp = cut();
  expect([stamp.cols, stamp.rows]).toEqual([7, 6]);
  expect(stamp.ground[0]).toBe(GROUNDS.indexOf('stone'));
  expect(stamp.heights![0]).toBe(3);
  expect(stamp.props).toEqual([{ ...house, x: 1, y: 1 }, { ...lamp, x: 0, y: 0 }]);
  expect(outline(stamp.walls)).toEqual(outline(roomWalls({ ...house, x: 1, y: 1 })));
  const { scene, walls } = built();
  expect(cutStamp(scene, null, walls, G, { x: 0, y: 0, width: 3, height: 3 })).toMatchObject({ props: [{ id: 'lamp' }], walls: [] });
});

it('is itself again after four quarter turns, with its house\'s walls round the house at each', () => {
  const stamp = cut();
  let turned = stamp;
  for (let n = 0; n < 4; n++) {
    turned = turnStamp(turned);
    expect(turned.props.every((prop) => propFits(prop, turned))).toBe(true);
    expect(outline(turned.walls)).toEqual(outline(roomWalls(turned.props[0])));
    expect(checkStamp(turned).ok).toBe(true);
  }
  expect(turned).toEqual(stamp);
});

it('carries a house\'s walls and doors with it, moved and turned, by the same ids', () => {
  const walls = inside(house);
  for (const turn of [0, 1, 2, 3] as const) {
    const to = { ...house, x: 4, y: 1, turn };
    const moved = carryWalls(walls, house, to, board);
    expect(moved.map(({ id }) => id)).toEqual(walls.map(({ id }) => id));
    expect(outline(moved)).toEqual(outline(roomWalls(to).map((line) => wallToMap(line, board, ''))));
  }
});

it('puts a stamp down in the place of what was there, room walls included', () => {
  const { scene, heights, walls } = built();
  const stamp = { cols: 1, rows: 1, ground: [0], props: [{ ...lamp, x: 0, y: 0 }], walls: [] };
  const pasted = pasteStamp(scene, heights, walls, G, { x: 3, y: 3 }, stamp, ids());
  expect(pasted.scene.props).toEqual([lamp, { ...lamp, id: 'new-1', x: 3, y: 3 }]);
  expect(pasted.walls.remove.map(({ id }) => id)).toEqual(inside(house).map(({ id }) => id));
  // A bare square leaves the ground, and a level stamp the heights.
  expect(pasted.scene.ground).toEqual(scene.ground);
  expect(pasted.heights).toBeNull();
});

it('puts one down twice in a place without doubling its walls', () => {
  const { scene, heights, walls } = built();
  const again = pasteStamp(scene, heights, walls, G, area, cut(), ids());
  expect(again.scene.props).toHaveLength(2);
  expect(again.walls.add).toHaveLength(inside(house).length);
  expect(again.walls.remove).toHaveLength(inside(house).length);
  expect(again.heights).toEqual(heights);
});

it('leaves out what would stand off the map', () => {
  const { scene, heights, walls } = built();
  const pasted = pasteStamp(scene, heights, walls, G, { x: 6, y: 5 }, cut(), ids());
  expect(pasted.scene.props.map(({ kind, x, y }) => [kind, x, y])).toContainEqual(['lamp', 6, 5]);
  expect(pasted.scene.props.filter(({ kind }) => kind === 'houseLarge')).toHaveLength(1);
  for (const { x1, y1, x2, y2 } of pasted.walls.add) {
    expect(Math.max(x1, x2)).toBeLessThanOrEqual(COLS * G);
    expect(Math.min(y1, y2)).toBeGreaterThanOrEqual(0);
  }
});

it.each<[string, (stamp: Record<string, unknown>) => unknown]>([
  ['nothing', () => null],
  ['a side too long', (stamp) => ({ ...stamp, cols: STAMP_LIMITS.maxSide + 1 })],
  ['ground of the wrong length', (stamp) => ({ ...stamp, ground: [1] })],
  ['a height out of range', (stamp) => ({ ...stamp, heights: new Array(42).fill(33) })],
  ['no walls', (stamp) => ({ ...stamp, walls: undefined })],
  ['a wall outside', (stamp) => ({ ...stamp, walls: [{ x1: 0, y1: 0, x2: 8, y2: 0, type: 'wall' }] })],
  ['a wall of an unknown type', (stamp) => ({ ...stamp, walls: [{ x1: 0, y1: 0, x2: 1, y2: 0, type: 'curtain' }] })],
  ['a wall with no place', (stamp) => ({ ...stamp, walls: [{ x1: 'a', y1: 0, x2: 1, y2: 0, type: 'wall' }] })],
  ['an unknown piece', (stamp) => ({ ...stamp, props: [{ ...lamp, kind: 'dragon' }] })],
])('refuses a stamp with %s', (_what, spoil) => {
  expect(checkStamp(spoil({ ...cut() })).ok).toBe(false);
});

it('keeps what a wall is made of, taking the map\'s own along to another map', () => {
  const { scene, walls } = built();
  const brick = { ...walls[0], material: 'brick' as const };
  const stamp = cutStamp({ ...scene, wallMaterial: 'plaster' }, null, [brick, ...walls.slice(1)], G, area);
  expect(stamp.walls.map(({ material }) => material)).toEqual(['brick', ...walls.slice(1, -1).map(() => 'plaster')]);
  expect(turnStamp(stamp).walls.map(({ material }) => material)).toEqual(stamp.walls.map(({ material }) => material));
  expect(checkStamp(stamp)).toMatchObject({ ok: true, value: { walls: stamp.walls } });
  expect(checkStamp({ ...stamp, walls: [{ ...stamp.walls[0], material: 'jelly' }] }).ok).toBe(false);
  const pasted = pasteStamp(blankScene(COLS, ROWS, 'grass'), null, [], G, { x: 0, y: 0 }, stamp, ids());
  expect(new Set(pasted.walls.add.map(({ material }) => material))).toEqual(new Set(['brick', 'plaster']));
});
