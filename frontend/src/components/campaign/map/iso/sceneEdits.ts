// ============================================
// One edit of a scene: the ground and the scenery, and the walls and heights
// that change with them
//
// A house whose inside is a room has the map's own walls round it. They go
// where the house goes, so every change to such a house comes with one to the
// walls. Edits add up while one is being saved, and turn round for an undo.
//
// Pure: no React.
// ============================================

import type { WallSegment } from '@/types/walls';
import { GROUNDS, propSquares, type MapScene, type SceneProp } from '@/utils/mapScene';
import { wallsOfRoom } from '@/utils/sceneRules';
import { carryWalls, roomWalls, wallToMap } from '@/utils/sceneStamp';
import { addProp, changeProp, removeProp, turnProp, type Refusal } from './sceneBrush';
import type { WallChange } from './sceneWalls';

export interface SceneEdit {
  readonly scene: MapScene;
  readonly walls?: WallChange | null;
  /** The map's heights after it, when it changes them. */
  readonly heights?: readonly number[] | null;
}

/** The walls and the size of a square, which an edit of a room needs to know. */
export interface EditBoard {
  readonly walls: readonly WallSegment[];
  readonly gridSize: number;
  readonly newId: () => string;
}

/** Walls with an edit made to them, whether or not they have it already. */
export function editWalls<W extends { id: string }>(
  walls: readonly W[],
  edit: { add: readonly W[]; remove: readonly W[] }
): W[] {
  const gone = new Set([...edit.remove, ...edit.add].map(({ id }) => id));
  return [...walls.filter(({ id }) => !gone.has(id)), ...edit.add];
}

/** Two changes to the walls as one, the first and then the second. */
export function joinWalls(
  first: WallChange | null | undefined,
  second: WallChange | null | undefined
): WallChange | null {
  if (!first || !second) return first ?? second ?? null;
  const gone = new Set([...second.remove, ...second.add].map(({ id }) => id));
  return {
    add: [...first.add.filter(({ id }) => !gone.has(id)), ...second.add],
    remove: [...first.remove, ...second.remove],
  };
}

/** A change to the walls the other way round. */
export const undoneWalls = (change: WallChange | null | undefined): WallChange | null =>
  change ? { add: change.remove, remove: change.add } : null;

const wallsAbout = (scene: MapScene, prop: SceneProp, board: EditBoard) =>
  wallsOfRoom(prop, scene, board.walls, board.gridSize);

const outline = (prop: SceneProp, rows: number, board: EditBoard): WallSegment[] =>
  roomWalls(prop).map((wall) => wallToMap(wall, { rows, gridSize: board.gridSize }, board.newId()));

/** The floor of a new room: boards in a house, stone in a tower. */
function floored(scene: MapScene, prop: SceneProp): MapScene {
  const ground = [...scene.ground];
  const floor = GROUNDS.indexOf(prop.kind === 'tower' ? 'stone' : 'wood');
  for (const square of propSquares(prop, scene.cols)) ground[square] = floor;
  return { ...scene, ground };
}

/** One more piece, with its walls round it when its inside is a room. */
export function placed(scene: MapScene, prop: SceneProp, board: EditBoard): SceneEdit | Refusal {
  const next = addProp(scene, prop);
  if (typeof next === 'string' || !prop.room)
    return typeof next === 'string' ? next : { scene: next };
  return {
    scene: floored(next, prop),
    walls: { add: outline(prop, scene.rows, board), remove: [] },
  };
}

/** A piece changed, moved or turned by `edit`, its room's walls carried along. */
function carried(
  scene: MapScene,
  id: string,
  board: EditBoard,
  edit: (scene: MapScene) => MapScene
): SceneEdit {
  const next = edit(scene);
  const before = scene.props.find((prop) => prop.id === id);
  const after = next.props.find((prop) => prop.id === id);
  if (next === scene || !before?.room) return { scene: next };
  const own = wallsAbout(scene, before, board);
  if (own.length === 0) return { scene: next };
  if (!after) return { scene: next, walls: { add: [], remove: own } };
  if (after.x === before.x && after.y === before.y && after.turn === before.turn)
    return { scene: next };
  const add = carryWalls(own, before, after, { rows: scene.rows, gridSize: board.gridSize });
  return { scene: next, walls: { add, remove: own } };
}

export const moved = (
  scene: MapScene,
  id: string,
  to: { x: number; y: number },
  board: EditBoard
) => carried(scene, id, board, (from) => changeProp(from, id, { x: to.x, y: to.y }));
export const turned = (scene: MapScene, id: string, board: EditBoard) =>
  carried(scene, id, board, (from) => turnProp(from, id));
export const removed = (scene: MapScene, id: string, board: EditBoard) =>
  carried(scene, id, board, (from) => removeProp(from, id));

/**
 * Make the inside of a house a room, or fill it in again. As a room it has
 * walls and a closed door round it that the DM can change like any others,
 * and a floor; the house itself becomes its roof. Filled in, its walls go and
 * nobody walks through it.
 */
export function withRoom(scene: MapScene, id: string, on: boolean, board: EditBoard): SceneEdit {
  const prop = scene.props.find((entry) => entry.id === id);
  if (!prop || Boolean(prop.room) === on) return { scene };
  if (!on) {
    return {
      scene: changeProp(scene, id, { room: undefined, blocks: true }),
      walls: { add: [], remove: wallsAbout(scene, prop, board) },
    };
  }
  const next = changeProp(scene, id, { room: true, blocks: undefined });
  return {
    scene: floored(next, prop),
    walls: { add: outline(prop, scene.rows, board), remove: [] },
  };
}
