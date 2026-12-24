/**
 * Pieces of a built scene as things to carry about: an area cut out as a
 * stamp, turned, and put down again, here or on another map; and the walls of
 * a house whose inside is a room, which move and turn with it.
 *
 * A stamp is counted in squares from its own bottom-left corner, walls
 * included, so it fits a map of any grid size.
 *
 * This file exists twice, as backend/src/utils/sceneStamp.ts and
 * frontend/src/utils/sceneStamp.ts, and a test keeps the two copies identical:
 * the browser cuts and pastes, and the server checks what a campaign keeps.
 */

import {
  checkScene,
  isWallMaterial,
  propFits,
  propSize,
  propSquares,
  type MapScene,
  type PropTurn,
  type SceneProp,
  type WallMaterial,
} from './mapScene';
import { wallsOfRoom } from './sceneRules';

export const WALL_TYPES = ['wall', 'door-closed', 'door-open', 'door-locked', 'window'] as const;
export type StampWallType = (typeof WALL_TYPES)[number];

/** A wall in squares, y counted up from the south edge. */
export interface StampWall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: StampWallType;
  /** What it is made of, when that is said of the wall itself (mapScene.ts). */
  material?: WallMaterial;
}

/** A wall as a map holds it: in map pixels, y counted down from the north edge. */
export interface PlacedWall extends StampWall {
  id: string;
}

export interface SceneStamp {
  cols: number;
  rows: number;
  ground: number[];
  props: SceneProp[];
  /** Left out for level ground. */
  heights?: number[];
  walls: StampWall[];
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const STAMP_LIMITS = {
  /** Squares along a side. */
  maxSide: 60,
  maxProps: 500,
  maxWalls: 1000,
  maxNameLength: 60,
  /** Stamps one campaign keeps. */
  perCampaign: 50,
} as const;

/** To a hundredth of a square, so that a map of any grid size gives the same numbers. */
const near = (value: number) => Math.round(value * 100) / 100;

/** A map's wall in squares, from the bottom-left corner of the map or of an area. */
export function wallToSquares(
  wall: Omit<PlacedWall, 'id'>,
  board: { rows: number; gridSize: number },
  from = { x: 0, y: 0 }
): StampWall {
  const { rows, gridSize: g } = board;
  return {
    x1: near(wall.x1 / g - from.x),
    y1: near(rows - wall.y1 / g - from.y),
    x2: near(wall.x2 / g - from.x),
    y2: near(rows - wall.y2 / g - from.y),
    type: wall.type,
    ...(wall.material ? { material: wall.material } : {}),
  };
}

/** A wall in squares as a map holds it. */
export function wallToMap(
  wall: StampWall,
  board: { rows: number; gridSize: number },
  id: string,
  from = { x: 0, y: 0 }
): PlacedWall {
  const { rows, gridSize: g } = board;
  return {
    id,
    x1: Math.round((wall.x1 + from.x) * g),
    y1: Math.round((rows - wall.y1 - from.y) * g),
    x2: Math.round((wall.x2 + from.x) * g),
    y2: Math.round((rows - wall.y2 - from.y) * g),
    type: wall.type,
    ...(wall.material ? { material: wall.material } : {}),
  };
}

// ── Cutting, turning and pasting ──────────────────────────────────────────

const inRect = (prop: SceneProp, rect: Rect) => {
  const { width, height } = propSize(prop);
  return (
    prop.x >= rect.x &&
    prop.y >= rect.y &&
    prop.x + width <= rect.x + rect.width &&
    prop.y + height <= rect.y + rect.height
  );
};

/** The pieces that stand wholly in an area, and the walls that lie wholly in it. */
export function contentsOf<W extends PlacedWall>(
  scene: MapScene,
  walls: readonly W[],
  gridSize: number,
  rect: Rect
): { props: SceneProp[]; walls: W[] } {
  const board = { rows: scene.rows, gridSize };
  return {
    props: scene.props.filter((prop) => inRect(prop, rect)),
    walls: walls.filter((wall) => {
      const { x1, y1, x2, y2 } = wallToSquares(wall, board, rect);
      const inside = (x: number, y: number) =>
        x >= -0.02 && y >= -0.02 && x <= rect.width + 0.02 && y <= rect.height + 0.02;
      return inside(x1, y1) && inside(x2, y2);
    }),
  };
}

/** An area of a map as a stamp. */
export function cutStamp(
  scene: MapScene,
  heights: readonly number[] | null,
  walls: readonly PlacedWall[],
  gridSize: number,
  rect: Rect
): SceneStamp {
  const ground: number[] = [];
  const levels: number[] = [];
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const square = y * scene.cols + x;
      ground.push(scene.ground[square]);
      levels.push(heights?.[square] ?? 0);
    }
  }
  const inside = contentsOf(scene, walls, gridSize, rect);
  return {
    cols: rect.width,
    rows: rect.height,
    ground,
    props: inside.props.map(({ holds: _holds, ...prop }) => ({
      ...prop,
      x: prop.x - rect.x,
      y: prop.y - rect.y,
    })),
    ...(levels.some((height) => height !== 0) ? { heights: levels } : {}),
    // On another map they stay what they are on this one.
    walls: inside.walls.map((wall) =>
      wallToSquares(
        { ...wall, material: wall.material ?? scene.wallMaterial },
        { rows: scene.rows, gridSize },
        rect
      )
    ),
  };
}

/** A stamp a quarter turn clockwise, seen from above. */
export function turnStamp(stamp: SceneStamp): SceneStamp {
  const { cols, rows } = stamp;
  // A square at (x, y) goes to (y, cols - 1 - x), and a corner to (y, cols - x).
  const turned = (list: readonly number[]) => {
    const next = new Array<number>(list.length);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) next[(cols - 1 - x) * rows + y] = list[y * cols + x];
    }
    return next;
  };
  return {
    cols: rows,
    rows: cols,
    ground: turned(stamp.ground),
    ...(stamp.heights ? { heights: turned(stamp.heights) } : {}),
    props: stamp.props.map((prop) => ({
      ...prop,
      x: prop.y,
      y: cols - prop.x - propSize(prop).width,
      turn: ((prop.turn + 1) % 4) as PropTurn,
    })),
    walls: stamp.walls.map((wall) => ({
      ...wall,
      x1: wall.y1,
      y1: near(cols - wall.x1),
      x2: wall.y2,
      y2: near(cols - wall.x2),
    })),
  };
}

/** What a map's walls gain and lose in one edit. */
export interface WallEdit<W extends PlacedWall = PlacedWall> {
  add: W[];
  remove: W[];
}

const sameSpan = (a: PlacedWall, b: PlacedWall) =>
  (a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2) ||
  (a.x1 === b.x2 && a.y1 === b.y2 && a.x2 === b.x1 && a.y2 === b.y1);

/**
 * A stamp put down with its bottom-left square at `at`. Its ground covers what
 * was there, bare squares aside; its pieces take the place of the ones on
 * their squares, and its walls of the ones they lie on; its heights are used
 * when it has any. What would stand off the map is left out.
 */
export function pasteStamp<W extends PlacedWall>(
  scene: MapScene,
  heights: readonly number[] | null,
  walls: readonly W[],
  gridSize: number,
  at: { x: number; y: number },
  stamp: SceneStamp,
  newId: () => string
): { scene: MapScene; heights: number[] | null; walls: { add: PlacedWall[]; remove: W[] } } {
  const { cols, rows } = scene;
  const ground = [...scene.ground];
  const levels = stamp.heights
    ? heights
      ? [...heights]
      : new Array<number>(cols * rows).fill(0)
    : null;
  for (let y = 0; y < stamp.rows; y++) {
    for (let x = 0; x < stamp.cols; x++) {
      const [mx, my] = [x + at.x, y + at.y];
      if (mx < 0 || my < 0 || mx >= cols || my >= rows) continue;
      const from = y * stamp.cols + x;
      if (stamp.ground[from] !== 0) ground[my * cols + mx] = stamp.ground[from];
      if (levels) levels[my * cols + mx] = stamp.heights![from];
    }
  }
  const added = stamp.props
    .map((prop): SceneProp => ({ ...prop, id: newId(), x: prop.x + at.x, y: prop.y + at.y }))
    .filter((prop) => propFits(prop, scene));
  const taken = new Set(added.flatMap((prop) => propSquares(prop, cols)));
  const covered = (prop: SceneProp) => propSquares(prop, cols).some((square) => taken.has(square));
  const kept = scene.props.filter((prop) => !covered(prop));
  // A house that goes takes the walls of its room with it.
  const goes = new Set(
    scene.props.filter(covered).flatMap((prop) => wallsOfRoom(prop, scene, walls, gridSize))
  );
  const add = stamp.walls
    .map((wall) => wallToMap(wall, { rows, gridSize }, newId(), at))
    .filter(({ x1, y1, x2, y2 }) => {
      const on = (x: number, y: number) =>
        x >= 0 && y >= 0 && x <= cols * gridSize && y <= rows * gridSize;
      return on(x1, y1) && on(x2, y2);
    });
  return {
    scene: { ...scene, ground, props: [...kept, ...added] },
    heights: levels,
    walls: {
      add,
      remove: walls.filter((wall) => goes.has(wall) || add.some((other) => sameSpan(wall, other))),
    },
  };
}

type Checked = { ok: true; value: SceneStamp } | { ok: false; message: string };
const refuse = (message: string) => ({ ok: false, message }) as const;

/** A stamp from a request or a file, or what is wrong with it. */
export function checkStamp(value: unknown): Checked {
  if (typeof value !== 'object' || value === null) return refuse('A stamp must be an object');
  const { cols, rows, heights, walls } = value as Record<string, unknown>;
  const side = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= STAMP_LIMITS.maxSide;
  if (!side(cols) || !side(rows))
    return refuse(`A stamp is from 1 to ${STAMP_LIMITS.maxSide} squares along each side`);
  const scene = checkScene(value, { cols, rows });
  if (!scene.ok) return scene;
  if (scene.value.props.length > STAMP_LIMITS.maxProps)
    return refuse(`A stamp holds ${STAMP_LIMITS.maxProps} pieces of scenery at most`);
  if (
    heights !== undefined &&
    !(
      Array.isArray(heights) &&
      heights.length === cols * rows &&
      heights.every((h) => Number.isInteger(h) && h >= 0 && h <= 32)
    )
  )
    return refuse("A stamp's heights must be a whole number from 0 to 32 for each square");
  if (!Array.isArray(walls) || walls.length > STAMP_LIMITS.maxWalls)
    return refuse(`A stamp's walls must be a list of ${STAMP_LIMITS.maxWalls} at most`);
  const checked: StampWall[] = [];
  for (const wall of walls as unknown[]) {
    if (typeof wall !== 'object' || wall === null) return refuse('A wall must be an object');
    const { x1, y1, x2, y2, type, material } = wall as Record<string, unknown>;
    const within = (n: unknown, most: number): n is number =>
      typeof n === 'number' && n >= -0.05 && n <= most + 0.05;
    if (!within(x1, cols) || !within(x2, cols) || !within(y1, rows) || !within(y2, rows))
      return refuse('A wall reaches outside its stamp');
    if (!WALL_TYPES.includes(type as StampWallType)) return refuse('A wall is of an unknown type');
    if (material !== undefined && !isWallMaterial(material))
      return refuse('A wall is of an unknown material');
    checked.push({
      x1,
      y1,
      x2,
      y2,
      type: type as StampWallType,
      ...(material ? { material } : {}),
    });
  }
  return {
    ok: true,
    value: {
      cols,
      rows,
      ground: scene.value.ground,
      props: scene.value.props.map(({ holds: _holds, ...prop }) => prop),
      ...(heights && (heights as number[]).some((h) => h !== 0)
        ? { heights: heights as number[] }
        : {}),
      walls: checked,
    },
  };
}

// ── Houses whose inside is a room ─────────────────────────────────────────

/** A point within a piece's own squares, taken where the piece's place and turn go. */
function carried(
  point: { x: number; y: number },
  from: SceneProp,
  to: SceneProp
): { x: number; y: number } {
  let { width } = propSize(from);
  let { height } = propSize(from);
  let [x, y] = [point.x - from.x, point.y - from.y];
  for (let n = (to.turn - from.turn + 4) % 4; n > 0; n--) {
    [x, y] = [y, width - x];
    [width, height] = [height, width];
  }
  return { x: x + to.x, y: y + to.y };
}

/** Walls taken along when the house they belong to moves or turns. They keep their ids. */
export function carryWalls<W extends PlacedWall>(
  walls: readonly W[],
  from: SceneProp,
  to: SceneProp,
  board: { rows: number; gridSize: number }
): W[] {
  return walls.map((wall) => {
    const { x1, y1, x2, y2, type } = wallToSquares(wall, board);
    const [a, b] = [carried({ x: x1, y: y1 }, from, to), carried({ x: x2, y: y2 }, from, to)];
    return {
      ...wall,
      ...wallToMap({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, type }, board, wall.id),
    };
  });
}

/** The walls round a piece's squares, with a closed door in the middle of its front, in squares. */
export function roomWalls(prop: SceneProp): StampWall[] {
  // As it stands unturned: its front is the south side.
  const plain = { ...prop, x: 0, y: 0, turn: 0 as PropTurn };
  const { width, height } = propSize(plain);
  const door = Math.floor((width - 1) / 2);
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    type: StampWallType = 'wall'
  ): StampWall => ({ x1, y1, x2, y2, type });
  const outline = [
    line(0, height, width, height),
    line(0, 0, 0, height),
    line(width, 0, width, height),
    ...(door > 0 ? [line(0, 0, door, 0)] : []),
    line(door, 0, door + 1, 0, 'door-closed'),
    line(door + 1, 0, width, 0),
  ];
  return outline.map((wall) => {
    const a = carried({ x: wall.x1, y: wall.y1 }, plain, prop);
    const b = carried({ x: wall.x2, y: wall.y2 }, plain, prop);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, type: wall.type };
  });
}
