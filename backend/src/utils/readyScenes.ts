/**
 * Scenes a DM can start a map from instead of an empty board. Each is written
 * as text, one character for each square, from the north row to the south one,
 * so it can be read and changed here.
 *
 * This file exists twice, as backend/src/utils/readyScenes.ts and
 * frontend/src/utils/readyScenes.ts, and a test keeps the two copies identical:
 * the server builds the map, and the browser draws the preview.
 */

import {
  GROUNDS,
  PROP_KINDS,
  propSquares,
  type Ground,
  type MapScene,
  type PropKindId,
  type PropTurn,
  LIGHT_KINDS,
  type SceneProp,
  type WallMaterial,
} from './mapScene';
import { roomWalls, type StampWall, type StampWallType } from './sceneStamp';

type Piece = readonly [
  kind: PropKindId,
  x: number,
  y: number,
  turn?: PropTurn,
  tint?: string,
  /** A house with a room inside: its walls and door are added to the map's. */
  room?: 'room',
];
/** A wall along the corners of squares, x east and y north from the bottom-left corner. */
type Line = readonly [x1: number, y1: number, x2: number, y2: number, type?: StampWallType];

interface Plan {
  readonly name: string;
  readonly about: string;
  readonly ground: readonly string[];
  /** Height of each square, `.` for 0, `a` for 10 and so on. */
  readonly heights: readonly string[];
  /** Pieces of one square, by {@link SMALL}. */
  readonly small: readonly string[];
  readonly pieces: readonly Piece[];
  readonly walls?: readonly Line[];
  /** Walls along every face too tall to see over, so that rock hides what is behind it. */
  readonly rockWalls?: true;
  readonly wallMaterial?: WallMaterial;
}

const GROUND_OF: Record<string, Ground> = {
  g: 'grass',
  d: 'dirt',
  s: 'stone',
  c: 'cobble',
  a: 'sand',
  '~': 'water',
  n: 'snow',
  w: 'wood',
  L: 'lava',
};

const SMALL: Record<string, readonly [PropKindId, PropTurn]> = {
  O: ['oak', 0],
  P: ['pine', 0],
  B: ['birch', 0],
  D: ['deadTree', 0],
  b: ['bush', 0],
  r: ['rocks', 0],
  u: ['stump', 0],
  f: ['flowers', 0],
  t: ['tallGrass', 0],
  '#': ['wall', 0],
  '=': ['fence', 0],
  '|': ['fence', 1],
  l: ['lamp', 0],
  e: ['barrel', 0],
  x: ['crate', 0],
  h: ['bench', 0],
  k: ['bookshelf', 0],
  F: ['campfire', 0],
  S: ['statue', 0],
  i: ['torch', 0],
  j: ['candle', 0],
};

const PLANS = {
  forestClearing: {
    name: 'Forest clearing',
    about: 'A stream, a footbridge, a camp and a rocky rise among the trees.',
    ground: [
      'gggggggggggggggg~~gggggg',
      'gggggggggggggggg~~gggggg',
      'ggggggggggggggg~~ggggggg',
      'gggggggggggggg~~~ggggggg',
      'gggggggggggggg~~gggggggg',
      'ggggggggggggga~~aggggggg',
      'ggggggddddggga~~~agggggg',
      'gggggddddddgggga~~aggggg',
      'ggggdddddddddgga~~~agggg',
      'dddddddddddddddd~~~ddddd',
      'dddddddddddddddd~~~ddddd',
      'gggggdddddddgggga~~agggg',
      'gggggddddddgggga~~aggggg',
      'ggggggddddgggga~~agggggg',
      'gggggggddggggg~~gggggggg',
      'ggggggggggggg~~~gggggggg',
      'gggggggggggg~~~ggggggggg',
      'gggggggggggg~~gggggggggg',
    ],
    heights: [
      '3332211.................',
      '333221..................',
      '33221...................',
      '2221....................',
      '221.....................',
      '11......................',
      '........................',
      '......................1.',
      '.....................11.',
      '........................',
      '........................',
      '........................',
      '........................',
      '....................111.',
      '...................1122.',
      '..................112221',
      '..................122222',
      '..................122222',
    ],
    small: [
      'P.P..O..P.OB.t....P.O.PB',
      '..r.P..b...O.......t.P.O',
      'P..b..O...f..t...b..O..P',
      '.P...b.....b......f...b.',
      'r.b.......t......t..P..O',
      '..f...........t......b..',
      'O...f.................P.',
      '.b..........t.......f..O',
      'P...........f...........',
      '........................',
      '........................',
      'O..b........f..........B',
      '.t..........t......b..O.',
      'P.O..........t.........P',
      '...b.f....b......t.O.r..',
      'O..P..t.f.........b...P.',
      '.B..O...b.O......O..P..O',
      'P.O..P.B..P.....P..O.P..',
    ],
    pieces: [
      ['bridge', 16, 8],
      ['campfire', 8, 8],
      ['log', 7, 10],
      ['log', 10, 7, 1],
      ['stump', 6, 7],
      ['boulder', 3, 11],
      ['crate', 5, 5],
      ['barrel', 5, 4],
    ],
  },
  villageSquare: {
    name: 'Village square',
    about: 'Houses, a tower and market goods around a well on a paved square.',
    ground: [
      'ggggggggggggddgggggggggggg',
      'ggggggggggggddgggggggggggg',
      'ggggggggggggddgggggggggggg',
      'ggggggggggggddgggggggggggg',
      'gggggggggggcddcggggggggggg',
      'gggggggccccccccccccggggggg',
      'ggggggccccccccccccccgggggg',
      'ggggggccccccccccccccgggggg',
      'ggggggccccccccccccccgggggg',
      'gggggcccccccccccccccdggggg',
      'dddddcccccccccccccccdddddd',
      'dddddcccccccccccccccdddddd',
      'gggggcccccccccccccccdggggg',
      'ggggggccccccccccccccgggggg',
      'ggggggccccccccccccccgggggg',
      'gggggggccccccccccccggggggg',
      'gggggggggggcddcggggggggggg',
      'ggggggggggggddgggggggggggg',
      'ggggggggggggddgggggggggggg',
      'ggggggggggggddgggggggggggg',
    ],
    heights: [
      '......................1111',
      '.....................11111',
      '.....................11111',
      '......................1111',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
      '..........................',
    ],
    small: [
      'O.b.......b...f....O.P....',
      '..........f...b...........',
      'P...................b.....',
      '.b.........f........f...O.',
      'f...........l.....f.......',
      '.......f..........b...f...',
      '......l............l......',
      '....................b.....',
      '....f.............ex......',
      '..................x.......',
      '..........................',
      '..........................',
      '.....f............h.......',
      '....b.....................',
      '......l............l......',
      '.......b..........f.......',
      'f............l..f.........',
      '..O........b...........b..',
      '.=======...f..=======...O.',
      'O..t..f......b..f..t..b...',
    ],
    pieces: [
      ['houseLarge', 5, 16],
      ['houseSmall', 15, 16, 0, '#7f9150'],
      ['tower', 22, 16],
      ['houseSmall', 2, 11, 3],
      ['houseSmall', 21, 11, 1, '#5f7f9c'],
      ['houseLarge', 5, 2, 2, '#a5633f'],
      ['houseSmall', 16, 2, 2],
      ['well', 12, 10],
      ['statue', 9, 13],
      ['cart', 15, 6],
      ['table', 8, 7],
      ['bench', 8, 6],
      ['bench', 9, 8, 2],
      ['banner', 11, 14],
      ['banner', 14, 14, 0, '#3f6f8f'],
    ],
  },
  dungeonHall: {
    name: 'Dungeon hall',
    about: 'A pillared hall over a river of fire, a study and a raised throne.',
    ground: [
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssswwwwwwwws',
      'ssssssssssssssswwwwwwwws',
      'sLLLLLLLLLLLLLswwwwwwwws',
      'sLLLLLLLLLLLLLswwwwwwwws',
      'ssssssssssssssswwwwwwwws',
      'ssssssssssssssswwwwwwwws',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
    ],
    heights: [
      '555555555555555555555555',
      '5...22222......5.......5',
      '5...22222......5.......5',
      '5...11111......5.......5',
      '5..............5.......5',
      '5..............5.......5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '5......................5',
      '........................',
    ],
    small: [
      '........................',
      '.S.........S....xe..x...',
      '................e.....x.',
      '........................',
      '......................e.',
      '..l.......l......#####..',
      '...............###kkkk#.',
      '..............#.........',
      '..............#.........',
      '........................',
      '........................',
      '..............#.........',
      '..l.......l...#########.',
      '........................',
      '.S.........S............',
      '................r....e..',
      '.r...........e.......xe.',
      '........................',
    ],
    pieces: [
      ['banner', 4, 15],
      ['banner', 8, 15],
      ['statue', 6, 15],
      ['stairs', 6, 13],
      ['bridge', 6, 8, 1],
      ['gate', 14, 8, 1],
      ['gate', 14, 7, 1],
      ['table', 17, 8],
      ['bench', 17, 7],
      ['bench', 18, 9, 2],
      ['bed', 21, 7],
      ['ruin', 17, 3],
      ['campfire', 18, 1],
    ],
    rockWalls: true,
    wallMaterial: 'rock',
  },
  tavernInside: {
    name: 'Tavern inside',
    about: 'A common room with a hearth and a bar, a kitchen and two rooms to let.',
    ground: [
      'gggggggggggggggggggggg',
      'gwwwwwwwwwwwwwwssssssg',
      'gwwwwwwwwwwwwwwssssssg',
      'gwwwwwwwwwwwwwwssssssg',
      'gwwwwwwwwwwwwwwssssssg',
      'gwwwwwwwwwwwwwwssssssg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'gwwwwwwwwwwwwwwwwwwwwg',
      'cccccccccccccccccccccc',
      'cccccccccccccccccccccc',
    ],
    heights: [
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
      '......................',
    ],
    small: [
      '..t......b........t...',
      '........i...kkkxx..ee.',
      '...h..........e.......',
      '.F............e.......',
      '...h......j...e.......',
      '...hh...............i.',
      '......j.hh......k.....',
      '...hh.................',
      '........hh............',
      '...hh...........j.....',
      '......j.........x.....',
      '...hh......hh.........',
      '......................',
      '.i............i.x..j..',
      '..e..l....l......b.b..',
      '..e...................',
    ],
    pieces: [
      ['table', 11, 12, 1],
      ['table', 11, 10, 1],
      ['table', 3, 9],
      ['table', 8, 8],
      ['table', 3, 5],
      ['table', 11, 5],
      ['table', 17, 12],
      ['bed', 20, 8, 0, '#7a4f8a'],
      ['bed', 20, 4],
      ['banner', 6, 14],
    ],
    wallMaterial: 'plaster',
    walls: [
      [1, 15, 21, 15],
      [1, 2, 1, 5],
      [1, 5, 1, 7, 'window'],
      [1, 7, 1, 15],
      [21, 2, 21, 7],
      [21, 7, 21, 8, 'window'],
      [21, 8, 21, 15],
      [1, 2, 3, 2],
      [3, 2, 5, 2, 'window'],
      [5, 2, 7, 2],
      [7, 2, 8, 2, 'door-closed'],
      [8, 2, 9, 2, 'door-closed'],
      [9, 2, 11, 2],
      [11, 2, 13, 2, 'window'],
      [13, 2, 21, 2],
      [15, 2, 15, 3],
      [15, 3, 15, 4, 'door-closed'],
      [15, 4, 15, 7],
      [15, 7, 15, 8, 'door-closed'],
      [15, 8, 15, 11],
      [15, 11, 15, 12, 'door-closed'],
      [15, 12, 15, 15],
      [15, 6, 21, 6],
      [15, 10, 21, 10],
    ],
  },
  cave: {
    name: 'Cave',
    about: 'Two lairs joined by narrow ways round a dark pool, lit by a few torches.',
    ground: [
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssssssssssssssssssss',
      'ssssssdddddsssssssssssss',
      'ssssssdddddddsssssssssss',
      'sssssssddsssssssssssssss',
      'sssssssddsssssssssssssss',
      'sssssssddsssssssssssssss',
      'ssssssdddsssssssssssssss',
      'ssssssdddssssss~~~ssssss',
      'ssssssdddsssss~~~~~sssss',
      'sssssdddddssss~~~~~sssss',
      'sssssdddssssss~~~~~sssss',
      'sssssdddsssssss~~~ssssss',
      'sssssdddssssssssssssssss',
      'sssssdddssssssssssssssss',
    ],
    heights: [
      '666666666666666666666666',
      '66666....66666666...6666',
      '6666......666666.....666',
      '666........6666.......66',
      '666........666...22...66',
      '6666..................66',
      '66666................666',
      '6666666..66666.....66666',
      '666666...666666...666666',
      '66666....666666...666666',
      '666......66666.....66666',
      '66.......6666......66666',
      '66........66........6666',
      '66..................6666',
      '666.......6.........6666',
      '6666.....666.......66666',
      '66666...66666.....666666',
      '44444...4444444444444444',
    ],
    small: [
      '........................',
      '..................k.....',
      '......i.x........j......',
      '....xe..............i...',
      '......F..u.....i.Sj.....',
      '....r...h...........r...',
      '..............r....t....',
      '........................',
      '........i......r........',
      '........................',
      '..............t...r.....',
      '.......r................',
      '...r....................',
      '............r......b....',
      '........i...i...........',
      '....i...................',
      '........................',
      '........................',
    ],
    pieces: [
      ['boulder', 3, 6],
      ['boulder', 11, 11],
      ['bed', 8, 14, 0, '#6b6f4a'],
      ['log', 5, 12],
    ],
    rockWalls: true,
    wallMaterial: 'rock',
  },
  riverBridge: {
    name: 'Bridge over a river',
    about: 'A road crosses the water by a toll house, with woods and high ground on both banks.',
    ground: [
      'ggggggggggg~~~gggggggggg',
      'gggggggggga~~~aggggggggg',
      'ggggggggga~~~ggggggggggg',
      'gggggggggg~~~agggggggggg',
      'gggggggga~~~gggggggggggg',
      'gggggggga~~~aggggggggggg',
      'gggggggggg~~~ggggggggggg',
      'dddddddddd~~~ddddddddddd',
      'dddddddddd~~~ddddddddddd',
      'gggggggggg~~~agggggggggg',
      'ggggggggga~~~ggggggggggg',
      'gggggggggga~~~aggggggggg',
      'ggggggggggg~~~gggggggggg',
      'ggggggggggga~~~agggggggg',
      'ggggggggggga~~~ggggggggg',
      'ggggggggggg~~~aggggggggg',
    ],
    heights: [
      '33221..............11222',
      '33211..............11222',
      '3221................1122',
      '211..................112',
      '11....................11',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '......................11',
      '.....................112',
      '11..................1122',
      '221.................1223',
      '3321...............12233',
    ],
    small: [
      '..P....P.......B....P...',
      '.....O...r.......O......',
      '.P.....t..............P.',
      '....b..f...........b....',
      'O......................O',
      '...r...t................',
      '......l.......i.====....',
      '........................',
      '........................',
      '........i.....l.....r...',
      '..O...f........t.....f..',
      '.....b............b...B.',
      '.P.....t........O.......',
      '....O...............P...',
      '......B.r........P......',
      '.P.............t......O.',
    ],
    pieces: [
      ['bridge', 10, 7],
      ['bridge', 10, 8],
      ['houseSmall', 15, 10, 0, '#5f7f9c', 'room'],
      ['cart', 19, 6],
      ['boulder', 7, 10],
      ['log', 4, 6],
      ['banner', 9, 6, 0, '#3f6f8f'],
    ],
  },
} satisfies Record<string, Plan>;

export type ReadySceneId = keyof typeof PLANS;
export const READY_SCENES = Object.keys(PLANS) as ReadySceneId[];

export function isReadyScene(value: unknown): value is ReadySceneId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLANS, value);
}

export function readySceneInfo(id: ReadySceneId): {
  name: string;
  about: string;
  cols: number;
  rows: number;
} {
  const plan: Plan = PLANS[id];
  return {
    name: plan.name,
    about: plan.about,
    cols: plan.ground[0].length,
    rows: plan.ground.length,
  };
}

/** The rise, in height steps, from which a face of rock is a wall. */
const FACE = 4;

/** A wall along each face at least that tall, one for each straight run of it. */
function rockWalls(heights: readonly number[], cols: number, rows: number): StampWall[] {
  const walls: StampWall[] = [];
  const level = (x: number, y: number) => heights[y * cols + x];
  const runs = (long: number, isFace: (at: number) => boolean, add: (a: number, b: number) => void) => {
    let from: number | null = null;
    for (let at = 0; at <= long; at++) {
      if (at < long && isFace(at)) from ??= at;
      else if (from !== null) {
        add(from, at);
        from = null;
      }
    }
  };
  for (let y = 1; y < rows; y++) {
    runs(
      cols,
      (x) => Math.abs(level(x, y) - level(x, y - 1)) >= FACE,
      (a, b) => walls.push({ x1: a, y1: y, x2: b, y2: y, type: 'wall' })
    );
  }
  for (let x = 1; x < cols; x++) {
    runs(
      rows,
      (y) => Math.abs(level(x, y) - level(x - 1, y)) >= FACE,
      (a, b) => walls.push({ x1: x, y1: a, x2: x, y2: b, type: 'wall' })
    );
  }
  return walls;
}

/** A ready scene, its heights, row-major from the bottom-left square, and its walls in squares. */
export function buildReadyScene(id: ReadySceneId): {
  scene: MapScene;
  heights: number[];
  walls: StampWall[];
} {
  const plan: Plan = PLANS[id];
  const { cols, rows } = readySceneInfo(id);
  const ground: number[] = [];
  const heights: number[] = [];
  const props: SceneProp[] = [];
  const walls = (plan.walls ?? []).map(
    ([x1, y1, x2, y2, type = 'wall']): StampWall => ({ x1, y1, x2, y2, type })
  );
  const add = ([kind, x, y, turn = 0, tint, room]: Piece) => {
    const prop: SceneProp = {
      id: `${id}-${props.length + 1}`,
      kind,
      x,
      y,
      turn,
      ...(tint ? { tint } : {}),
      ...(PROP_KINDS[kind].blocks && !room ? { blocks: true as const } : {}),
      ...(LIGHT_KINDS.includes(kind) ? { light: true as const } : {}),
      ...(room ? { room: true as const } : {}),
    };
    props.push(prop);
    if (room) walls.push(...roomWalls(prop));
  };
  for (const piece of plan.pieces) add(piece);
  const taken = new Set(props.flatMap((prop) => (prop.room ? [] : propSquares(prop, cols))));
  for (let y = 0; y < rows; y++) {
    const row = rows - 1 - y;
    for (let x = 0; x < cols; x++) {
      ground.push(GROUNDS.indexOf(GROUND_OF[plan.ground[row][x]]));
      const height = plan.heights[row][x];
      heights.push(height === '.' ? 0 : parseInt(height, 36));
      const small = SMALL[plan.small[row][x]];
      if (small && !taken.has(y * cols + x)) add([small[0], x, y, small[1]]);
    }
  }
  if (plan.rockWalls) walls.push(...rockWalls(heights, cols, rows));
  const { wallMaterial } = plan;
  return {
    scene: { cols, rows, ground, props, rules: true, ...(wallMaterial ? { wallMaterial } : {}) },
    heights,
    walls,
  };
}
