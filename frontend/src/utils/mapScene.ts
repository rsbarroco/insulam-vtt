/**
 * A built scene: the ground of each square of a map, and the scenery (trees,
 * walls, furniture) standing on it. Drawn by the browser, stored by the
 * server on `Map.scene`, checked by the same rules on both sides.
 *
 * Squares use the token convention: x grows to the east and y to the north
 * from the bottom-left square, and `ground` is row-major from that origin
 * (`ground[y * cols + x]`).
 *
 * This file exists twice, as backend/src/utils/mapScene.ts and
 * frontend/src/utils/mapScene.ts, and a test keeps the two copies identical.
 */

/**
 * What a square can be covered with. A square is stored as its number in
 * this list, so a new ground goes at the end and none is ever moved.
 * `none` shows the map's picture, or a bare board on a map without one.
 */
export const GROUNDS = [
  'none',
  'grass',
  'dirt',
  'stone',
  'cobble',
  'sand',
  'water',
  'snow',
  'wood',
  'lava',
  'rock',
] as const;
export type Ground = (typeof GROUNDS)[number];

/**
 * What a drawn wall is made of in the tactical view. `low` is the discreet
 * look: a low, see-through screen, as walls drawn over a picture have.
 */
export const WALL_MATERIALS = [
  'plaster',
  'stone',
  'brick',
  'planks',
  'rock',
  'palisade',
  'low',
] as const;
export type WallMaterial = (typeof WALL_MATERIALS)[number];

export function isWallMaterial(value: unknown): value is WallMaterial {
  return WALL_MATERIALS.includes(value as WallMaterial);
}

/** What lies round the board in the tactical view; `none` leaves the page bare. */
export const BACKDROPS = ['none', 'meadow', 'sand', 'snow', 'sea', 'stone'] as const;
export type Backdrop = (typeof BACKDROPS)[number];

export interface PropKind {
  readonly label: string;
  readonly group: 'Nature' | 'Buildings' | 'Street' | 'Indoors';
  /** Squares it covers when it is not turned: along x, then along y. */
  readonly size: readonly [number, number];
  /** Whether it makes its squares impassable unless the DM says otherwise. */
  readonly blocks: boolean;
  /** Whether its main colour can be changed. */
  readonly tint?: true;
}

const kind = (
  label: string,
  group: PropKind['group'],
  size: readonly [number, number],
  blocks: boolean,
  tint?: true
): PropKind => ({ label, group, size, blocks, ...(tint ? { tint } : {}) });

/** Every piece of scenery the table can draw. */
export const PROP_KINDS = {
  oak: kind('Oak', 'Nature', [1, 1], true, true),
  pine: kind('Pine', 'Nature', [1, 1], true, true),
  birch: kind('Birch', 'Nature', [1, 1], true, true),
  deadTree: kind('Dead tree', 'Nature', [1, 1], true),
  bush: kind('Bush', 'Nature', [1, 1], false, true),
  rocks: kind('Rocks', 'Nature', [1, 1], true, true),
  boulder: kind('Boulder', 'Nature', [2, 2], true, true),
  stump: kind('Stump', 'Nature', [1, 1], false),
  log: kind('Log', 'Nature', [2, 1], false),
  flowers: kind('Flowers', 'Nature', [1, 1], false, true),
  tallGrass: kind('Tall grass', 'Nature', [1, 1], false, true),
  houseSmall: kind('Small house', 'Buildings', [3, 3], true, true),
  houseLarge: kind('Large house', 'Buildings', [5, 3], true, true),
  tower: kind('Tower', 'Buildings', [2, 2], true, true),
  ruin: kind('Ruined wall', 'Buildings', [2, 1], true),
  wall: kind('Stone wall', 'Buildings', [1, 1], true),
  gate: kind('Gate', 'Buildings', [1, 1], false, true),
  stairs: kind('Stairs', 'Buildings', [1, 1], false),
  bridge: kind('Bridge', 'Buildings', [3, 1], false),
  fence: kind('Wooden fence', 'Street', [1, 1], true),
  well: kind('Well', 'Street', [1, 1], true, true),
  cart: kind('Cart', 'Street', [2, 1], true),
  lamp: kind('Lamp post', 'Street', [1, 1], false),
  campfire: kind('Campfire', 'Street', [1, 1], false),
  banner: kind('Banner', 'Street', [1, 1], false, true),
  statue: kind('Statue', 'Street', [1, 1], true),
  barrel: kind('Barrel', 'Indoors', [1, 1], false),
  crate: kind('Crate', 'Indoors', [1, 1], false),
  table: kind('Table', 'Indoors', [2, 1], false),
  bench: kind('Bench', 'Indoors', [1, 1], false),
  bed: kind('Bed', 'Indoors', [1, 2], false, true),
  bookshelf: kind('Bookshelf', 'Indoors', [1, 1], true),
  torch: kind('Standing torch', 'Street', [1, 1], false),
  candle: kind('Candles', 'Indoors', [1, 1], false, true),
} satisfies Record<string, PropKind>;
export type PropKindId = keyof typeof PROP_KINDS;

export const SCENE_LIMITS = {
  /** Pieces of scenery on one map, as many as tokens. */
  maxProps: 1000,
  minScale: 0.5,
  maxScale: 1.5,
  /** Characters in a piece's id. */
  maxIdLength: 64,
} as const;

/** How much a piece hides of what is behind it. */
export const COVERS = ['none', 'half', 'three-quarters', 'total'] as const;
export type PropCover = (typeof COVERS)[number];

/** Kinds that can give light on a map with dynamic lighting. */
export const LIGHT_KINDS: readonly PropKindId[] = ['lamp', 'campfire', 'torch', 'candle'];
/** Kinds whose inside can be a room: real walls and a door in place of a solid block. */
export const ROOM_KINDS: readonly PropKindId[] = ['houseSmall', 'houseLarge', 'tower'];

/** Quarter turns clockwise, seen from above. */
export type PropTurn = 0 | 1 | 2 | 3;

export interface SceneProp {
  id: string;
  kind: PropKindId;
  /** Bottom-left square of what it covers. */
  x: number;
  y: number;
  turn: PropTurn;
  /** Drawn size, 1 when absent. The squares covered stay the same. */
  scale?: number;
  /** Main colour, `#rrggbb`. */
  tint?: string;
  /** The DM asked for its squares to be impassable. */
  blocks?: true;
  /** The cover it gives where the scene counts in the rules, when not its kind's (sceneRules.ts). */
  cover?: PropCover;
  /** Whether it blocks sight and light there, when not as its kind does. */
  sight?: boolean;
  /** Gives light on a map with dynamic lighting. Only for {@link LIGHT_KINDS}. */
  light?: true;
  /**
   * Its inside is a room: the map's own walls and door stand round it, and it
   * hides and blocks nothing itself. Only for {@link ROOM_KINDS}.
   */
  room?: true;
  /**
   * The squares (as numbers into the map's lists) that were open and that it
   * made impassable, so that taking it away opens these and no others. Kept
   * by the server; what a request says here is ignored.
   */
  holds?: number[];
}

export interface MapScene {
  cols: number;
  rows: number;
  /** A number into {@link GROUNDS} for each square. */
  ground: number[];
  props: SceneProp[];
  /**
   * Whether the scenery counts in the rules: cover, sight and difficult
   * terrain. Absent on scenes from before it could, which stay a picture until
   * the DM turns it on.
   */
  rules?: true;
  /** What the map's walls are made of, but for those that say otherwise; absent, by the ground beside each. */
  wallMaterial?: WallMaterial;
  /** What lies round the board; absent, what the ground at its edge suggests. */
  backdrop?: Backdrop;
}

export function isPropKind(value: unknown): value is PropKindId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROP_KINDS, value);
}

/** The squares a piece covers along x and y, turned as it stands. */
export function propSize(prop: Pick<SceneProp, 'kind' | 'turn'>): {
  width: number;
  height: number;
} {
  const [w, h] = PROP_KINDS[prop.kind].size;
  return prop.turn % 2 === 0 ? { width: w, height: h } : { width: h, height: w };
}

/** The squares a piece covers, as numbers into the lists of a board `cols` wide. */
export function propSquares(
  prop: Pick<SceneProp, 'kind' | 'turn' | 'x' | 'y'>,
  cols: number
): number[] {
  const { width, height } = propSize(prop);
  const squares: number[] = [];
  for (let y = prop.y; y < prop.y + height; y++) {
    for (let x = prop.x; x < prop.x + width; x++) squares.push(y * cols + x);
  }
  return squares;
}

/** Whether every square a piece covers is on the board. */
export function propFits(
  prop: Pick<SceneProp, 'kind' | 'turn' | 'x' | 'y'>,
  board: { cols: number; rows: number }
): boolean {
  const { width, height } = propSize(prop);
  return (
    prop.x >= 0 && prop.y >= 0 && prop.x + width <= board.cols && prop.y + height <= board.rows
  );
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const refuse = (message: string) => ({ ok: false, message }) as const;
const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value);

function checkProp(value: unknown, board: { cols: number; rows: number }): Checked<SceneProp> {
  if (typeof value !== 'object' || value === null)
    return refuse('A piece of scenery must be an object');
  const {
    id,
    kind: name,
    x,
    y,
    turn,
    scale,
    tint,
    blocks,
    holds,
    cover,
    sight,
    light,
    room,
  } = value as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    !/^[A-Za-z0-9_-]+$/.test(id) ||
    id.length > SCENE_LIMITS.maxIdLength
  )
    return refuse(
      `A piece of scenery needs an id of 1 to ${SCENE_LIMITS.maxIdLength} letters, digits, dashes and underscores`
    );
  if (!isPropKind(name))
    return refuse('A piece of scenery is of a kind this version does not have');
  if (!whole(x) || !whole(y)) return refuse('A piece of scenery must stand on a whole square');
  if (turn !== 0 && turn !== 1 && turn !== 2 && turn !== 3)
    return refuse('turn must be 0, 1, 2 or 3');
  const prop: SceneProp = { id, kind: name, x, y, turn };
  if (!propFits(prop, board)) return refuse('A piece of scenery reaches outside the map');
  if (scale !== undefined) {
    if (
      typeof scale !== 'number' ||
      !(scale >= SCENE_LIMITS.minScale && scale <= SCENE_LIMITS.maxScale)
    )
      return refuse(`scale must be from ${SCENE_LIMITS.minScale} to ${SCENE_LIMITS.maxScale}`);
    if (scale !== 1) prop.scale = Math.round(scale * 100) / 100;
  }
  if (tint !== undefined) {
    if (typeof tint !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(tint))
      return refuse('tint must be a colour such as #a1b2c3');
    prop.tint = tint.toLowerCase();
  }
  if (blocks !== undefined && typeof blocks !== 'boolean')
    return refuse('blocks must be true or false');
  if (blocks) prop.blocks = true;
  if (cover !== undefined) {
    if (!COVERS.includes(cover as PropCover)) return refuse(`cover must be one of ${COVERS.join(', ')}`);
    prop.cover = cover as PropCover;
  }
  for (const [field, set] of Object.entries({ sight, light, room })) {
    if (set !== undefined && typeof set !== 'boolean') return refuse(`${field} must be true or false`);
  }
  if (sight !== undefined) prop.sight = sight as boolean;
  if (light && LIGHT_KINDS.includes(name)) prop.light = true;
  if (room && ROOM_KINDS.includes(name)) prop.room = true;
  // Only squares it covers can be its own, whatever a file says.
  if (blocks && Array.isArray(holds)) {
    const own = propSquares(prop, board.cols).filter((square) => holds.includes(square));
    if (own.length > 0) prop.holds = own;
  }
  return { ok: true, value: prop };
}

/** A scene for a board of the given size, from a request or a file, or what is wrong with it. */
export function checkScene(
  value: unknown,
  board: { cols: number; rows: number }
): Checked<MapScene> {
  if (typeof value !== 'object' || value === null)
    return refuse('A scene must have ground and props');
  const { ground, props, rules, wallMaterial, backdrop } = value as Record<string, unknown>;
  const squares = board.cols * board.rows;
  if (!Array.isArray(ground) || ground.length !== squares)
    return refuse(`ground must have one number for each of the map's ${squares} squares`);
  if (!ground.every((g) => whole(g) && g >= 0 && g < GROUNDS.length))
    return refuse(`Each square's ground must be a whole number from 0 to ${GROUNDS.length - 1}`);
  if (!Array.isArray(props)) return refuse('props must be a list');
  if (rules !== undefined && typeof rules !== 'boolean') return refuse('rules must be true or false');
  // Null clears either, as leaving it out does.
  if (wallMaterial != null && !isWallMaterial(wallMaterial))
    return refuse(`wallMaterial must be one of ${WALL_MATERIALS.join(', ')}`);
  if (backdrop != null && !BACKDROPS.includes(backdrop as Backdrop))
    return refuse(`backdrop must be one of ${BACKDROPS.join(', ')}`);
  if (props.length > SCENE_LIMITS.maxProps)
    return refuse(`A map can hold ${SCENE_LIMITS.maxProps} pieces of scenery at most`);
  const checked: SceneProp[] = [];
  const ids = new Set<string>();
  for (const entry of props) {
    const prop = checkProp(entry, board);
    if (!prop.ok) return prop;
    if (ids.has(prop.value.id)) return refuse('Two pieces of scenery have the same id');
    ids.add(prop.value.id);
    checked.push(prop.value);
  }
  return {
    ok: true,
    value: {
      cols: board.cols,
      rows: board.rows,
      ground: ground as number[],
      props: checked,
      ...(rules ? { rules: true as const } : {}),
      ...(wallMaterial ? { wallMaterial: wallMaterial as WallMaterial } : {}),
      ...(backdrop ? { backdrop: backdrop as Backdrop } : {}),
    },
  };
}

/** A stored scene as read back, or null when there is none or it cannot be read. */
export function readScene(stored: unknown): MapScene | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const { cols, rows } = stored as Record<string, unknown>;
  if (!whole(cols) || !whole(rows) || cols < 1 || rows < 1) return null;
  const checked = checkScene(stored, { cols, rows });
  return checked.ok ? checked.value : null;
}

/** A board covered in one ground, with nothing on it. A new scene counts in the rules. */
export function blankScene(cols: number, rows: number, ground: Ground = 'none'): MapScene {
  return {
    cols,
    rows,
    ground: new Array<number>(cols * rows).fill(GROUNDS.indexOf(ground)),
    props: [],
    rules: true,
  };
}

/** Whether a scene has neither ground nor scenery, nor a look of its own for the walls or the surroundings. */
export function isEmptyScene(scene: MapScene): boolean {
  return (
    scene.props.length === 0 &&
    !scene.wallMaterial &&
    !scene.backdrop &&
    scene.ground.every((g) => g === 0)
  );
}
