// ============================================
// Changing a built scene: ground, and the scenery on it
//
// Pure: every change gives a new scene, or the same one when nothing
// changed, so a caller can tell. ./useSceneEditor.ts keeps the draft, the
// history and the saves.
// ============================================

import {
  blankScene,
  GROUNDS,
  PROP_KINDS,
  propFits,
  propSize,
  propSquares,
  SCENE_LIMITS,
  type Ground,
  type MapScene,
  type PropKindId,
  type PropTurn,
  type SceneProp,
} from '@/utils/mapScene';
import type { Cell } from './projection';

export const BRUSH_SIZES = [1, 2, 3, 5] as const;
export type BrushSize = (typeof BRUSH_SIZES)[number];

/** Scenery that is laid in a run while the pointer is dragged. */
export const RUN_KINDS: ReadonlySet<PropKindId> = new Set<PropKindId>(['wall', 'fence']);

/** The scene to change: the map's own, or an empty one. */
export function editableScene(stored: MapScene | null, cols: number, rows: number): MapScene {
  if (stored && stored.cols === cols && stored.rows === rows) return stored;
  // A map that had no scene goes on as it was played: its scenery is a picture
  // until the DM says it counts. A map made blank has a scene that counts.
  const { rules: _rules, ...empty } = blankScene(cols, rows);
  return empty;
}

/** The squares a brush of this size covers about a square, on the board. */
export function brushCells(
  cell: Cell,
  size: number,
  board: { cols: number; rows: number }
): Cell[] {
  const from = Math.floor((size - 1) / 2);
  const cells: Cell[] = [];
  for (let y = cell.y - from; y < cell.y - from + size; y++) {
    for (let x = cell.x - from; x < cell.x - from + size; x++) {
      if (x >= 0 && y >= 0 && x < board.cols && y < board.rows) cells.push({ x, y });
    }
  }
  return cells;
}

/** The squares from one to another, so a quick drag leaves no gaps. Both ends are included. */
export function cellsBetween(from: Cell, to: Cell): Cell[] {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: Math.round(from.x + ((to.x - from.x) * i) / (steps || 1)),
    y: Math.round(from.y + ((to.y - from.y) * i) / (steps || 1)),
  }));
}

function withGround(scene: MapScene, squares: readonly number[], ground: Ground): MapScene {
  const index = GROUNDS.indexOf(ground);
  const changed = squares.filter((square) => scene.ground[square] !== index);
  if (changed.length === 0) return scene;
  const next = [...scene.ground];
  for (const square of changed) next[square] = index;
  return { ...scene, ground: next };
}

export function paintGround(scene: MapScene, cells: readonly Cell[], ground: Ground): MapScene {
  return withGround(
    scene,
    cells.map(({ x, y }) => y * scene.cols + x),
    ground
  );
}

/** Change every square of one ground that is joined to this one by its sides. */
export function fillGround(scene: MapScene, cell: Cell, ground: Ground): MapScene {
  const { cols, rows } = scene;
  const start = cell.y * cols + cell.x;
  const old = scene.ground[start];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const square = queue.pop()!;
    const x = square % cols;
    const y = Math.floor(square / cols);
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      const next = ny * cols + nx;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen.has(next)) continue;
      if (scene.ground[next] !== old) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return withGround(scene, [...seen], ground);
}

/** The same piece moved so that this square is at its middle, kept on the board. Null when it cannot fit. */
export function centredOn<T extends Pick<SceneProp, 'kind' | 'turn' | 'x' | 'y'>>(
  prop: T,
  cell: Cell,
  board: { cols: number; rows: number }
): T | null {
  const { width, height } = propSize(prop);
  if (width > board.cols || height > board.rows) return null;
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
  return {
    ...prop,
    x: clamp(cell.x - Math.floor((width - 1) / 2), board.cols - width),
    y: clamp(cell.y - Math.floor((height - 1) / 2), board.rows - height),
  };
}

export type Refusal = 'full' | 'taken' | 'off';

/** The scene with one more piece, or why it cannot have it. */
export function addProp(scene: MapScene, prop: SceneProp): MapScene | Refusal {
  if (!propFits(prop, scene)) return 'off';
  if (scene.props.length >= SCENE_LIMITS.maxProps) return 'full';
  // Two of the same on the same squares is a second click, not a second piece.
  const same = scene.props.some(
    (other) =>
      other.kind === prop.kind &&
      other.x === prop.x &&
      other.y === prop.y &&
      other.turn % 2 === prop.turn % 2
  );
  return same ? 'taken' : { ...scene, props: [...scene.props, prop] };
}

/** The scene with a piece changed. A change that would take it off the board is not made. */
export function changeProp(
  scene: MapScene,
  id: string,
  patch: Partial<Omit<SceneProp, 'id' | 'kind' | 'holds'>>
): MapScene {
  const index = scene.props.findIndex((prop) => prop.id === id);
  if (index < 0) return scene;
  const before = scene.props[index];
  const { scale, tint, blocks, cover, sight, light, room, ...rest } = { ...before, ...patch };
  const after: SceneProp = {
    ...rest,
    ...(scale !== undefined && scale !== 1 ? { scale } : {}),
    ...(tint ? { tint } : {}),
    ...(blocks ? { blocks } : {}),
    ...(cover !== undefined ? { cover } : {}),
    ...(sight !== undefined ? { sight } : {}),
    ...(light ? { light } : {}),
    ...(room ? { room } : {}),
  };
  if (!propFits(after, scene) || JSON.stringify(after) === JSON.stringify(before)) return scene;
  const props = [...scene.props];
  props[index] = after;
  return { ...scene, props };
}

export function removeProp(scene: MapScene, id: string): MapScene {
  const props = scene.props.filter((prop) => prop.id !== id);
  return props.length === scene.props.length ? scene : { ...scene, props };
}

/** A piece turned a quarter about its middle, kept on the board. */
export function turnProp(scene: MapScene, id: string): MapScene {
  const prop = scene.props.find((entry) => entry.id === id);
  if (!prop) return scene;
  const before = propSize(prop);
  const turned = { ...prop, turn: ((prop.turn + 1) % 4) as PropTurn };
  const middle = {
    x: prop.x + Math.floor((before.width - 1) / 2),
    y: prop.y + Math.floor((before.height - 1) / 2),
  };
  const placed = centredOn(turned, middle, scene);
  return placed ? changeProp(scene, id, { x: placed.x, y: placed.y, turn: placed.turn }) : scene;
}

/** The last piece placed that covers a square. */
export function propOn(scene: MapScene, cell: Cell): SceneProp | null {
  const square = cell.y * scene.cols + cell.x;
  const here = scene.props.filter((prop) => propSquares(prop, scene.cols).includes(square));
  // What stands in a room before the house round it.
  return here.filter((prop) => !prop.room).pop() ?? here.pop() ?? null;
}

let count = 0;
/** A new piece's id: unlike any other on the map, also when two people build. */
export function newPropId(): string {
  count += 1;
  return `${Date.now().toString(36)}-${count.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new piece as the palette describes it, on a square. */
export function newProp(
  choice: {
    kind: PropKindId;
    turn: PropTurn;
    blocks: boolean;
    tint?: string;
    scale: number;
    light?: boolean;
    room?: boolean;
  },
  cell: Cell,
  board: { cols: number; rows: number }
): SceneProp | null {
  return centredOn(
    {
      id: newPropId(),
      kind: choice.kind,
      x: 0,
      y: 0,
      turn: choice.turn,
      ...(choice.scale !== 1 ? { scale: choice.scale } : {}),
      ...(choice.tint && PROP_KINDS[choice.kind].tint ? { tint: choice.tint } : {}),
      ...(choice.blocks && !choice.room ? { blocks: true as const } : {}),
      ...(choice.light ? { light: true as const } : {}),
      ...(choice.room ? { room: true as const } : {}),
    },
    cell,
    board
  );
}
