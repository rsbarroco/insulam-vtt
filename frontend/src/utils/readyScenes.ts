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
  type SceneProp,
} from './mapScene';

type Piece = readonly [kind: PropKindId, x: number, y: number, turn?: PropTurn, tint?: string];

interface Plan {
  readonly name: string;
  readonly about: string;
  readonly ground: readonly string[];
  /** Height of each square, `.` for 0. */
  readonly heights: readonly string[];
  /** Pieces of one square, by {@link SMALL}. */
  readonly small: readonly string[];
  readonly pieces: readonly Piece[];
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

/** A ready scene and its heights, row-major from the bottom-left square. */
export function buildReadyScene(id: ReadySceneId): { scene: MapScene; heights: number[] } {
  const plan: Plan = PLANS[id];
  const { cols, rows } = readySceneInfo(id);
  const ground: number[] = [];
  const heights: number[] = [];
  const props: SceneProp[] = [];
  const add = ([kind, x, y, turn = 0, tint]: Piece) =>
    props.push({
      id: `${id}-${props.length + 1}`,
      kind,
      x,
      y,
      turn,
      ...(tint ? { tint } : {}),
      ...(PROP_KINDS[kind].blocks ? { blocks: true as const } : {}),
    });
  for (const piece of plan.pieces) add(piece);
  const taken = new Set(props.flatMap((prop) => propSquares(prop, cols)));
  for (let y = 0; y < rows; y++) {
    const row = rows - 1 - y;
    for (let x = 0; x < cols; x++) {
      ground.push(GROUNDS.indexOf(GROUND_OF[plan.ground[row][x]]));
      const height = plan.heights[row][x];
      heights.push(height === '.' ? 0 : Number(height));
      const small = SMALL[plan.small[row][x]];
      if (small && !taken.has(y * cols + x)) add([small[0], x, y, small[1]]);
    }
  }
  return { scene: { cols, rows, ground, props }, heights };
}
