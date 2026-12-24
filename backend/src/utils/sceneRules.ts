/**
 * What the scenery of a built scene does in the rules: the cover it gives,
 * the sight and light it blocks, the ground it makes difficult and the light
 * its lamps and fires give.
 *
 * Nothing here is a second machinery. Cover is worked out by boardSight.ts,
 * which is handed the pieces and the walls; sight by the raycasts the drawn
 * walls already go through, which are handed a segment or two more for each
 * piece; light by the map's own list of lights, with the scene's added. The
 * extra walls and lights are worked out from the scene every time and never
 * stored, so they move, turn, go and come back with their piece.
 *
 * All of it needs the scene's `rules` switch, except light, which each piece
 * has a switch of its own for.
 *
 * This file exists twice, as backend/src/utils/sceneRules.ts and
 * frontend/src/utils/sceneRules.ts, and a test keeps the two copies identical:
 * the server decides, and the browser's hints must say the same.
 */

import {
  BODY_STEPS_PER_SQUARE,
  standingGround,
  type BoardHeights,
  type CoverPiece,
  type CoverWall,
  type Scenery,
  type Standing,
} from './boardSight';
import {
  propSize,
  propSquares,
  PROP_KINDS,
  type MapScene,
  type PropCover,
  type PropKindId,
  type SceneProp,
} from './mapScene';

/** What a kind of scenery does unless the DM says otherwise for a piece. */
export interface PropRule {
  /** How tall it stands, in height steps (half a square, 2.5 feet, each). */
  readonly tall: number;
  /** The most cover it can give. A piece too low to hide that much gives less. */
  readonly cover: PropCover;
  /** Whether sight and light stop at it, for an eye no higher than its top. */
  readonly sight: boolean;
  /** Whether walking through it costs double: undergrowth, rubble, furniture. */
  readonly difficult: boolean;
}

const rule = (
  tall: number,
  cover: PropCover,
  extra: 'sight' | 'difficult' | '' = ''
): PropRule => ({
  tall,
  cover,
  sight: extra === 'sight',
  difficult: extra === 'difficult',
});

export const PROP_RULES: Readonly<Record<PropKindId, PropRule>> = {
  oak: rule(8, 'three-quarters'),
  pine: rule(8, 'half'),
  birch: rule(7, 'half'),
  deadTree: rule(6, 'half'),
  bush: rule(1.5, 'half', 'difficult'),
  rocks: rule(1.4, 'half', 'difficult'),
  boulder: rule(3.5, 'total', 'sight'),
  stump: rule(0.8, 'none', 'difficult'),
  log: rule(1, 'half', 'difficult'),
  flowers: rule(0.4, 'none'),
  tallGrass: rule(1.2, 'none', 'difficult'),
  houseSmall: rule(6, 'total', 'sight'),
  houseLarge: rule(6, 'total', 'sight'),
  tower: rule(10, 'total', 'sight'),
  ruin: rule(2.6, 'three-quarters'),
  wall: rule(5, 'total', 'sight'),
  gate: rule(5, 'half'),
  stairs: rule(1, 'none'),
  bridge: rule(0, 'none'),
  fence: rule(1.6, 'half'),
  well: rule(1.6, 'half'),
  cart: rule(2, 'half'),
  lamp: rule(5, 'none'),
  campfire: rule(1, 'none'),
  banner: rule(4, 'none'),
  statue: rule(4, 'three-quarters'),
  barrel: rule(1.5, 'half', 'difficult'),
  crate: rule(1.5, 'half', 'difficult'),
  table: rule(1.3, 'half', 'difficult'),
  bench: rule(0.8, 'none', 'difficult'),
  bed: rule(1, 'half', 'difficult'),
  bookshelf: rule(4, 'total', 'sight'),
  torch: rule(3, 'none'),
  candle: rule(1, 'none'),
};

/** How tall a piece must be, at least, to give the cover the DM asked of it. */
const TALL_FOR: Record<PropCover, number> = { none: 0, half: 1.5, 'three-quarters': 2, total: 3 };
/** And to stop sight when the DM asked for that. */
const TALL_FOR_SIGHT = 4;

/** The rule for one piece: its kind's, with what the DM changed on it. */
export function propRule(prop: Pick<SceneProp, 'kind' | 'cover' | 'sight' | 'room'>): PropRule {
  const own = PROP_RULES[prop.kind];
  // The walls round a room are the map's own; the house itself is only its roof.
  if (prop.room) return { ...own, cover: 'none', sight: false, difficult: false };
  if (prop.cover === undefined && prop.sight === undefined) return own;
  return {
    tall: Math.max(
      own.tall,
      prop.cover ? TALL_FOR[prop.cover] : 0,
      prop.sight ? TALL_FOR_SIGHT : 0
    ),
    cover: prop.cover ?? own.cover,
    sight: prop.sight ?? own.sight,
    difficult: own.difficult,
  };
}

/** The ground a piece stands on: the tallest square under it. */
function groundOf(prop: SceneProp, heights: BoardHeights | null | undefined): number {
  return standingGround({ cell: { x: prop.x, y: prop.y }, size: propSize(prop) }, heights);
}

// ── Cover ─────────────────────────────────────────────────────────────────

/** A drawn wall, door or window of the map. */
interface DrawnWall {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly type: string;
}

type Secret = (squares: readonly { x: number; y: number }[]) => boolean;

/** The squares on either side of a wall's middle. */
function besideWall({ x1, y1, x2, y2 }: Omit<CoverWall, 'most' | 'label'>) {
  const long = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [nx, ny] = [-(y2 - y1) / long / 2, (x2 - x1) / long / 2];
  return [1, -1].map((side) => ({
    x: Math.floor((x1 + x2) / 2 + side * nx),
    y: Math.floor((y1 + y2) / 2 + side * ny),
  }));
}

function coverWalls(
  walls: readonly DrawnWall[],
  rows: number,
  gridSize: number,
  secret?: Secret
): CoverWall[] {
  return walls
    .filter((wall) => wall.type !== 'door-open')
    .map((wall) => ({
      x1: wall.x1 / gridSize,
      y1: rows - wall.y1 / gridSize,
      x2: wall.x2 / gridSize,
      y2: rows - wall.y2 / gridSize,
      get label() {
        if (secret?.(besideWall(this))) return null;
        return wall.type === 'window' ? 'window' : wall.type === 'wall' ? 'wall' : 'door';
      },
      // An arrow can go through a window, never past all of its frame.
      most: wall.type === 'window' ? 'three-quarters' : 'total',
    }));
}

/**
 * What gives cover on a map besides its ground and its creatures: the pieces
 * of its scene, and its drawn walls, windows and closed doors. Undefined where
 * the scene does not count in the rules, and cover is then worked out as if
 * none of it stood there.
 *
 * `secret` says whether what stands on these squares must not be named to the
 * player asking.
 */
export function sceneryFor(
  scene: MapScene | null | undefined,
  walls: readonly DrawnWall[],
  heights: BoardHeights | null | undefined,
  gridSize: number,
  secret?: Secret
): Scenery | undefined {
  if (!scene?.rules) return undefined;
  const pieces: CoverPiece[] = [];
  for (const prop of scene.props) {
    const { tall, cover } = propRule(prop);
    if (cover === 'none') continue;
    const { width, height } = propSize(prop);
    pieces.push({
      x: prop.x,
      y: prop.y,
      width,
      height,
      top: groundOf(prop, heights) + tall,
      most: cover,
      // Asked only of a piece that does give cover.
      get label() {
        const squares = propSquares(prop, scene.cols).map((square) => ({
          x: square % scene.cols,
          y: Math.floor(square / scene.cols),
        }));
        return secret?.(squares) ? null : PROP_KINDS[prop.kind].label.toLowerCase();
      },
    });
  }
  return { pieces, walls: coverWalls(walls, scene.rows, gridSize, secret) };
}

// ── Difficult terrain ─────────────────────────────────────────────────────

/** The squares the scenery makes Difficult Terrain, as numbers into the map's lists. */
export function difficultScenery(scene: MapScene | null | undefined): Set<number> {
  const squares = new Set<number>();
  if (!scene?.rules) return squares;
  for (const prop of scene.props) {
    if (!propRule(prop).difficult) continue;
    for (const square of propSquares(prop, scene.cols)) squares.add(square);
  }
  return squares;
}

// ── Sight ─────────────────────────────────────────────────────────────────

/**
 * A segment that stops sight on behalf of a piece of scenery. It goes among
 * the map's walls, with the height it stops at and the square it stands on
 * (in map pixels, origin top left).
 */
export interface SightWall extends DrawnWall {
  id: string;
  type: 'wall';
  readonly top: number;
  readonly box: readonly [left: number, top: number, right: number, bottom: number];
}

/** A light on behalf of a piece of scenery, in the shape of the map's own lights. */
export interface SceneLight {
  id: string;
  x: number;
  y: number;
  brightRadius: number;
  dimRadius: number;
  color: string;
  enabled: boolean;
}

/**
 * The light each kind gives, by the SRD's equipment: a Torch, a Lamp, a
 * Candle; a campfire as a torch. Feet of bright light, and feet to where the
 * dim light ends; `up` is how high the flame burns, in height steps.
 */
const LIGHTS: Partial<
  Record<PropKindId, { bright: number; dim: number; up: number; color: string }>
> = {
  lamp: { bright: 15, dim: 45, up: 4.4, color: '#ffd27a' },
  torch: { bright: 20, dim: 40, up: 3, color: '#ffb35c' },
  campfire: { bright: 20, dim: 40, up: 1, color: '#ff9c4a' },
  candle: { bright: 5, dim: 10, up: 1, color: '#ffd9a0' },
};

/** An eye's height above the ground, in height steps, where a light has no other. */
const DRAWN_LIGHT_UP = BODY_STEPS_PER_SQUARE;

interface SightBoard {
  readonly heights: BoardHeights | null | undefined;
  readonly rows: number;
  readonly gridSize: number;
  /** How high each of the scene's lights burns, by its id. */
  readonly flames: ReadonlyMap<string, number>;
  /** The walls left for an eye at a height, kept so that equal eyes are given the same list. */
  readonly byEye: Map<number, readonly DrawnWall[]>;
}
/** The board a list of walls was made for, so that whoever looks past them can be given a height. */
const boards = new WeakMap<object, SightBoard>();

/** Every sight-blocking piece as the two diagonals of what it covers. */
function sightWalls(scene: MapScene, board: SightBoard): SightWall[] {
  const { gridSize: g, rows, heights } = board;
  const walls: SightWall[] = [];
  if (!scene.rules) return walls;
  for (const prop of scene.props) {
    const { sight, tall } = propRule(prop);
    if (!sight) continue;
    const { width, height } = propSize(prop);
    const left = prop.x * g;
    const right = (prop.x + width) * g;
    const bottom = (rows - prop.y) * g;
    const top = (rows - prop.y - height) * g;
    const shared = {
      type: 'wall' as const,
      top: groundOf(prop, heights) + tall,
      box: [left, top, right, bottom] as const,
    };
    // Corner to corner: neighbours meet at their corners and let nothing
    // through, and the near side of a piece is still seen.
    walls.push(
      { ...shared, id: `scene:${prop.id}:a`, x1: left, y1: top, x2: right, y2: bottom },
      { ...shared, id: `scene:${prop.id}:b`, x1: left, y1: bottom, x2: right, y2: top }
    );
  }
  return walls;
}

/** The lights of a scene whose switch is on. */
export function sceneLights(
  scene: MapScene | null | undefined,
  gridSize: number,
  feetPerSquare: number
): SceneLight[] {
  const lights: SceneLight[] = [];
  for (const prop of scene?.props ?? []) {
    const flame = prop.light ? LIGHTS[prop.kind] : undefined;
    if (!flame) continue;
    const { width, height } = propSize(prop);
    lights.push({
      id: `scene:${prop.id}`,
      x: (prop.x + width / 2) * gridSize,
      y: (scene!.rows - prop.y - height / 2) * gridSize,
      brightRadius: flame.bright / feetPerSquare,
      dimRadius: flame.dim / feetPerSquare,
      color: flame.color,
      enabled: true,
    });
  }
  return lights;
}

/** What {@link withScenery} needs to know of a map besides its lists. */
export interface SceneBoard {
  readonly scene: MapScene | null | undefined;
  readonly heights: BoardHeights | null | undefined;
  /** Squares from the south edge to the north one. */
  readonly rows: number;
  readonly gridSize: number;
  readonly feetPerSquare: number;
}

/** Whether a scene changes what is seen on a map with dynamic lighting. */
export function sceneCountsInSight(scene: MapScene | null | undefined): boolean {
  if (!scene) return false;
  return scene.props.some((prop) => prop.light || (scene.rules && propRule(prop).sight));
}

/**
 * A map's walls and lights with the ones its scenery stands for among them.
 * The lists come back as they are when the scenery adds nothing. The caller
 * keeps the result while the lists it gave are the same ones: what is worked
 * out from them is kept by the list.
 */
export function withScenery<W extends DrawnWall, L extends { enabled: boolean }>(
  walls: readonly W[],
  lights: readonly L[],
  { scene, heights, rows, gridSize, feetPerSquare }: SceneBoard
): { walls: readonly (W | SightWall)[]; lights: readonly (L | SceneLight)[] } {
  if (!scene || !sceneCountsInSight(scene)) return { walls, lights };
  const lit = sceneLights(scene, gridSize, feetPerSquare);
  const flames = new Map(
    scene.props
      .filter((prop) => prop.light && LIGHTS[prop.kind])
      .map((prop) => [`scene:${prop.id}`, groundOf(prop, heights) + LIGHTS[prop.kind]!.up])
  );
  const board: SightBoard = { heights, rows, gridSize, flames, byEye: new Map() };
  const blocking = sightWalls(scene, board);
  const all = blocking.length > 0 ? [...walls, ...blocking] : walls;
  if (blocking.length > 0) boards.set(all, board);
  return { walls: all, lights: lit.length > 0 ? [...lights, ...lit] : lights };
}

const isSightWall = (wall: DrawnWall): wall is SightWall => 'top' in wall;

function seenPast<W extends DrawnWall>(
  walls: readonly W[],
  board: SightBoard,
  eye: number,
  at: { x: number; y: number }
): readonly W[] {
  let above = board.byEye.get(eye) as readonly W[] | undefined;
  if (!above) {
    above = walls.filter((wall) => !isSightWall(wall) || wall.top > eye);
    board.byEye.set(eye, above);
  }
  const inside = (wall: W) => {
    if (!isSightWall(wall)) return false;
    const [left, top, right, bottom] = wall.box;
    return at.x > left && at.x < right && at.y > top && at.y < bottom;
  };
  return above.some(inside) ? above.filter((wall) => !inside(wall)) : above;
}

/**
 * The walls that stop a creature's sight from where it stands: all the drawn
 * ones, and the scenery that rises above its eyes. What it stands on or in
 * itself does not count.
 */
export function wallsBefore<W extends DrawnWall>(
  walls: readonly W[],
  viewer: { position: { x: number; y: number }; size?: { width: number; height: number } }
): readonly W[] {
  const board = boards.get(walls);
  if (!board) return walls;
  const size = { width: viewer.size?.width ?? 1, height: viewer.size?.height ?? 1 };
  const cell = { x: Math.floor(viewer.position.x), y: Math.floor(viewer.position.y) };
  const who: Standing = { cell, size };
  const eye =
    standingGround(who, board.heights) + BODY_STEPS_PER_SQUARE * Math.max(size.width, size.height);
  return seenPast(walls, board, eye, {
    x: (viewer.position.x + size.width / 2) * board.gridSize,
    y: (board.rows - viewer.position.y - size.height / 2) * board.gridSize,
  });
}

/** The walls that stop a light, the same way: scenery that rises above its flame. */
export function wallsRound<W extends DrawnWall>(
  walls: readonly W[],
  light: { id: string; x: number; y: number }
): readonly W[] {
  const board = boards.get(walls);
  if (!board) return walls;
  const cell = {
    x: Math.floor(light.x / board.gridSize),
    y: board.rows - 1 - Math.floor(light.y / board.gridSize),
  };
  const up =
    board.flames.get(light.id) ??
    standingGround({ cell, size: { width: 1, height: 1 } }, board.heights) + DRAWN_LIGHT_UP;
  return seenPast(walls, board, up, light);
}

// ── Rooms ─────────────────────────────────────────────────────────────────

/** A house whose inside is a room stands within these map pixels. */
function footprintPx(prop: SceneProp, rows: number, gridSize: number) {
  const { width, height } = propSize(prop);
  return {
    left: prop.x * gridSize,
    right: (prop.x + width) * gridSize,
    top: (rows - prop.y - height) * gridSize,
    bottom: (rows - prop.y) * gridSize,
  };
}

function liesIn(wall: DrawnWall, prop: SceneProp, rows: number, gridSize: number): boolean {
  const { left, right, top, bottom } = footprintPx(prop, rows, gridSize);
  // A pixel of play: a map of another grid size has its walls rounded.
  return (
    Math.min(wall.x1, wall.x2) >= left - 1 &&
    Math.max(wall.x1, wall.x2) <= right + 1 &&
    Math.min(wall.y1, wall.y2) >= top - 1 &&
    Math.max(wall.y1, wall.y2) <= bottom + 1
  );
}

/**
 * The walls and doors that belong to a house whose inside is a room: those on
 * its outline and within it. Two such houses side by side each have a wall of
 * their own where they meet, one over the other, and each keeps one.
 */
export function wallsOfRoom<W extends DrawnWall>(
  prop: SceneProp,
  scene: MapScene,
  walls: readonly W[],
  gridSize: number
): W[] {
  if (!prop.room) return [];
  const rooms = scene.props.filter((other) => other.room);
  const place = (wall: W) => [`${wall.x1},${wall.y1}`, `${wall.x2},${wall.y2}`].sort().join(' ');
  return walls.filter((wall, at) => {
    if (!liesIn(wall, prop, scene.rows, gridSize)) return false;
    const claim = rooms.filter((other) => liesIn(wall, other, scene.rows, gridSize));
    if (claim.length < 2) return true;
    const before = walls.slice(0, at).filter((other) => place(other) === place(wall)).length;
    return claim[before % claim.length]?.id === prop.id;
  });
}
