// ============================================
// Hair
//
// A style is up to three masses: what hangs behind the head, the cap over the
// skull with its fringe, and, from behind, the whole back of the head. A hat
// that sits on the head leaves out what would stand up through it.
// ============================================

import { ellipse, tube, type Path } from '../pen';
import { lightOf, shadeOf, strandOf } from '../colour';
import { castOn, type Frame } from './frame';
import { HEAD_BACK, HEAD_FRONT } from './head';

type Draw = (f: Frame) => void;

interface Style {
  /** Behind the head and shoulders, seen from the front. */
  behind?: Path;
  cap: Path;
  /** Strands on the cap, from the parting outwards. */
  strands: readonly Path[];
  /** The lit band across the cap. */
  shine?: Path;
  /** The mass seen from behind. */
  back: Path;
  backStrands: readonly Path[];
  /** Tails, buns and braids, by side; skipped under a hat when `tall`. */
  extra?: Draw;
  extraIsTall?: boolean;
}

const HATS = new Set(['wizardHat', 'cap', 'openHelm', 'closedHelm', 'hood', 'wideHat']);
export const underHat = (f: Frame): boolean => HATS.has(f.part('headwear'));

const make =
  (style: Style): Draw =>
  (f) => {
    const { pen, hp } = f;
    const u = f.sk.u;
    const hair = f.colour('hair');
    const dark = strandOf(hair, 0.55);
    const comb = (layer: string, path: Path, lines: readonly Path[]) =>
      pen
        .on(layer)
        .within(path, (b) => lines.forEach((line) => b.stroke(hp(line), 2.1 * u, dark, 0.6)));
    const lit = (layer: string, path: Path, line: Path) =>
      pen.on(layer).within(path, (b) => b.stroke(hp(line), 5 * u, lightOf(hair, 0.42), 0.55));

    const hooded = f.part('headwear') === 'hood';
    if (f.front) {
      if (style.behind && !hooded) {
        const behind = hp(style.behind);
        pen.on('hairBack').solid(behind, shadeOf(hair, 0.22), { shade: 6 * u, light: 0.15 });
      }
      const cap = hp(style.cap);
      castOn(f, 'hair', hp(HEAD_FRONT), cap, f.colour('skin'), 1.5, 5 * u, 0.42);
      pen.on('hair').solid(cap, hair, { shade: 5 * u });
      comb('hair', cap, style.strands);
      if (style.shine && !underHat(f)) lit('hair', cap, style.shine);
    } else if (!hooded) {
      const back = hp(style.back);
      castOn(f, 'hair', hp(HEAD_BACK), back, f.colour('skin'), 0, 4, 0.3);
      pen.on('hair').solid(back, hair, { shade: 7 * u });
      comb('hair', back, style.backStrands);
      if (!underHat(f))
        lit('hair', back, [
          [-24, -22],
          [-8, -31],
          [12, -32],
          [28, -20],
        ]);
    }
    if (style.extra && !hooded && !(style.extraIsTall && underHat(f))) style.extra(f);
  };

/** The skull's outline a little out, from the near temple over the top to the far temple. */
const OVER: Path = [
  [-37, 4],
  [-40, -14],
  [-34, -32],
  [-19, -45],
  [2, -50],
  [23, -45],
  [37, -29],
  [41, -10],
  [39, 4],
];
const SHORT_BACK: Path = [
  [-28, -6],
  [-36, -12],
  [-35, -28],
  [-20, -45],
  [2, -50],
  [24, -44],
  [38, -26],
  [41, -4],
  [37, 16],
  [30, 30, 1],
  [24, 30],
  [19, 39, 1],
  [11, 34],
  [4, 42, 1],
  [-4, 34],
  [-13, 37, 1],
  [-18, 26],
  [-22, 16],
  [-24, 4],
];
const BACK_STRANDS: Path[] = [
  [
    [0, -40],
    [-14, -24],
    [-18, 0],
    [-12, 24],
  ],
  [
    [4, -40],
    [4, -14],
    [6, 10],
    [4, 32],
  ],
  [
    [8, -40],
    [24, -22],
    [28, 2],
    [20, 28],
  ],
];

export const short = make({
  cap: [
    ...OVER,
    [35, 2, 1],
    [34, -10],
    [28, -21, 1],
    [20, -16],
    [12, -18.5, 1],
    [4, -14.5],
    [-6, -18, 1],
    [-15, -12],
    [-25, -12, 1],
    [-28, -2],
    [-31, 10, 1],
  ],
  strands: [
    [
      [-2, -46],
      [-14, -34],
      [-20, -18],
    ],
    [
      [4, -47],
      [4, -34],
      [2, -20],
    ],
    [
      [10, -46],
      [20, -34],
      [24, -20],
    ],
    [
      [-20, -40],
      [-30, -24],
      [-32, -4],
    ],
  ],
  shine: [
    [-26, -28],
    [-10, -38],
    [10, -39],
    [28, -30],
  ],
  back: SHORT_BACK,
  backStrands: BACK_STRANDS,
});

export const tousled = make({
  cap: [
    [-35, 14, 1],
    [-42, 2],
    [-48, -8, 1],
    [-41, -16],
    [-47, -29, 1],
    [-33, -34],
    [-33, -49, 1],
    [-17, -46],
    [-7, -59, 1],
    [6, -51],
    [20, -57, 1],
    [25, -45],
    [41, -44, 1],
    [38, -30],
    [48, -19, 1],
    [41, -8],
    [42, 5, 1],
    [35, -2],
    [33, -14, 1],
    [26, -11],
    [21, -3, 1],
    [16, -14],
    [10, -17, 1],
    [5, -9],
    [-3, -1, 1],
    [-6, -12],
    [-11, -17, 1],
    [-17, -8],
    [-24, -2, 1],
    [-26, -8],
    [-29, 0],
  ],
  strands: [
    [
      [-4, -52],
      [-16, -36],
      [-20, -14],
    ],
    [
      [4, -50],
      [6, -34],
      [0, -12],
    ],
    [
      [14, -50],
      [24, -34],
      [22, -12],
    ],
    [
      [-26, -42],
      [-34, -26],
      [-34, -4],
    ],
    [
      [30, -40],
      [36, -26],
      [38, -8],
    ],
  ],
  shine: [
    [-28, -26],
    [-12, -36],
    [8, -38],
    [28, -29],
  ],
  back: [
    [-25, 8, 1],
    [-32, 0],
    [-43, -4, 1],
    [-37, -14],
    [-47, -26, 1],
    [-34, -32],
    [-34, -48, 1],
    [-17, -46],
    [-7, -59, 1],
    [6, -51],
    [20, -57, 1],
    [25, -45],
    [42, -42, 1],
    [40, -28],
    [49, -16, 1],
    [42, -4],
    [46, 10, 1],
    [37, 14],
    [38, 28, 1],
    [27, 30],
    [24, 43, 1],
    [12, 38],
    [4, 48, 1],
    [-4, 38],
    [-14, 42, 1],
    [-17, 30],
    [-26, 28, 1],
    [-23, 18],
  ],
  backStrands: BACK_STRANDS,
});

export const sidePart = make({
  cap: [
    ...OVER,
    [35, 6, 1],
    [33, -8],
    [26, -20],
    [10, -27],
    [-9, -31, 1],
    [-16, -20],
    [-24, -10],
    [-27, 0],
    [-31, 12, 1],
  ],
  strands: [
    [
      [-9, -31],
      [8, -40],
      [28, -32],
      [37, -12],
    ],
    [
      [-9, -31],
      [8, -33],
      [24, -26],
      [33, -10],
    ],
    [
      [-10, -32],
      [-24, -28],
      [-33, -12],
    ],
  ],
  shine: [
    [2, -40],
    [16, -40],
    [30, -28],
  ],
  back: SHORT_BACK,
  backStrands: BACK_STRANDS,
});

export const bob = make({
  behind: [
    [-38, -20],
    [-45, 8],
    [-46, 30],
    [-38, 44],
    [0, 46],
    [36, 42],
    [45, 28],
    [43, 4],
    [38, -20],
    [0, -44],
  ],
  cap: [
    ...OVER.slice(0, -1),
    [44, 10],
    [43, 32],
    [36, 38, 1],
    [36, 22],
    [36, 4],
    [33, -9, 1],
    [24, -12],
    [12, -12.5],
    [0, -11],
    [-14, -9],
    [-22, -6, 1],
    [-24, 10],
    [-22, 28],
    [-24, 44, 1],
    [-33, 38],
    [-43, 45, 1],
    [-47, 24],
    [-42, 6],
  ],
  strands: [
    [
      [2, -48],
      [-10, -34],
      [-12, -14],
    ],
    [
      [4, -48],
      [8, -32],
      [8, -16],
    ],
    [
      [8, -47],
      [24, -34],
      [26, -16],
    ],
    [
      [-22, -42],
      [-34, -16],
      [-34, 34],
    ],
    [
      [-14, -44],
      [-27, -20],
      [-29, 30],
    ],
    [
      [30, -40],
      [39, -14],
      [40, 28],
    ],
  ],
  shine: [
    [-30, -22],
    [-12, -33],
    [10, -34],
    [32, -24],
  ],
  back: [
    [-31, -4],
    [-38, -16],
    [-34, -32],
    [-19, -45],
    [2, -50],
    [23, -45],
    [38, -29],
    [43, -6],
    [46, 20],
    [45, 42, 1],
    [34, 40],
    [25, 50, 1],
    [14, 43],
    [2, 51, 1],
    [-9, 43],
    [-19, 49, 1],
    [-26, 40],
    [-36, 42, 1],
    [-33, 18],
  ],
  backStrands: [
    [
      [0, -40],
      [-18, -14],
      [-22, 14],
      [-22, 42],
    ],
    [
      [4, -40],
      [2, -8],
      [2, 20],
      [0, 45],
    ],
    [
      [8, -40],
      [26, -14],
      [30, 14],
      [27, 43],
    ],
  ],
});

const LONG_CAP: Path = [
  ...OVER.slice(0, -1),
  [44, 10],
  [46, 34],
  [48, 60, 1],
  [40, 44],
  [37, 20],
  [36, 2],
  [30, -14],
  [18, -25],
  [5, -32, 1],
  [-7, -22],
  [-20, -8],
  [-26, 10],
  [-28, 34],
  [-33, 64, 1],
  [-46, 52],
  [-48, 26],
  [-42, 6],
];

export const long = make({
  behind: [
    [-38, -22],
    [-46, 10],
    [-50, 46],
    [-48, 82],
    [-42, 98, 1],
    [-32, 90],
    [-20, 100, 1],
    [0, 94],
    [24, 98, 1],
    [34, 88],
    [43, 94, 1],
    [48, 70],
    [47, 40],
    [43, 4],
    [36, -26],
    [0, -44],
  ],
  cap: LONG_CAP,
  strands: [
    [
      [4, -36],
      [-18, -26],
      [-33, 2],
      [-36, 46],
    ],
    [
      [4, -40],
      [-22, -36],
      [-38, -4],
      [-42, 34],
    ],
    [
      [7, -38],
      [26, -28],
      [39, -2],
      [42, 36],
    ],
  ],
  shine: [
    [-34, -18],
    [-22, -33],
    [-6, -40],
  ],
  back: [
    [-33, -2],
    [-39, -16],
    [-34, -33],
    [-19, -45],
    [2, -50],
    [23, -45],
    [38, -29],
    [44, -4],
    [47, 30],
    [47, 64],
    [43, 90, 1],
    [36, 84],
    [28, 104, 1],
    [18, 97],
    [5, 113, 1],
    [-6, 100],
    [-18, 107, 1],
    [-24, 94],
    [-37, 95, 1],
    [-42, 66],
    [-37, 30],
  ],
  backStrands: [
    [
      [-2, -40],
      [-22, -8],
      [-30, 40],
      [-26, 94],
    ],
    [
      [0, -40],
      [-8, 0],
      [-10, 50],
      [-6, 104],
    ],
    [
      [6, -40],
      [12, 0],
      [16, 50],
      [14, 104],
    ],
    [
      [10, -40],
      [30, -8],
      [36, 40],
      [32, 94],
    ],
  ],
});

export const wavy = make({
  behind: [
    [-38, -24],
    [-53, -4],
    [-50, 16],
    [-61, 36],
    [-53, 56],
    [-60, 76],
    [-44, 92],
    [-22, 86],
    [0, 94],
    [24, 86],
    [46, 92],
    [60, 74],
    [52, 54],
    [60, 34],
    [48, 14],
    [50, -6],
    [36, -28],
    [0, -46],
  ],
  cap: [
    [-44, 10],
    [-49, -8],
    [-39, -25],
    [-34, -41],
    [-17, -48],
    [2, -53],
    [23, -49],
    [38, -36],
    [44, -18],
    [50, -2],
    [45, 16],
    [52, 34],
    [45, 52, 1],
    [41, 34],
    [36, 18],
    [38, 0],
    [30, -14],
    [20, -20],
    [10, -34, 1],
    [-2, -20],
    [-16, -16],
    [-22, -4],
    [-30, 6],
    [-26, 22],
    [-35, 38],
    [-32, 58, 1],
    [-49, 46],
    [-54, 28],
  ],
  strands: [
    [
      [8, -38],
      [-12, -30],
      [-32, -10],
      [-36, 12],
      [-44, 34],
    ],
    [
      [6, -44],
      [-20, -38],
      [-42, -8],
      [-44, 20],
    ],
    [
      [12, -38],
      [30, -28],
      [42, -4],
      [42, 24],
    ],
  ],
  shine: [
    [-36, -20],
    [-20, -35],
    [-2, -42],
  ],
  back: [
    [-33, 0],
    [-44, -8],
    [-39, -27],
    [-32, -41],
    [-16, -48],
    [2, -53],
    [23, -49],
    [38, -36],
    [48, -16],
    [46, 6],
    [58, 28],
    [51, 50],
    [59, 72],
    [42, 90],
    [20, 84],
    [0, 94],
    [-20, 84],
    [-42, 88],
    [-52, 70],
    [-44, 50],
    [-50, 30],
    [-38, 16],
  ],
  backStrands: [
    [
      [-2, -42],
      [-26, -14],
      [-22, 14],
      [-34, 44],
      [-28, 82],
    ],
    [
      [2, -42],
      [-4, -6],
      [6, 24],
      [-6, 54],
      [0, 90],
    ],
    [
      [8, -42],
      [32, -12],
      [28, 16],
      [40, 46],
      [32, 82],
    ],
  ],
});

const PULLED: Path = [
  ...OVER,
  [35, 4, 1],
  [32, -12],
  [20, -23],
  [4, -26],
  [-13, -20],
  [-24, -8],
  [-28, 4],
  [-31, 14, 1],
];
const PULLED_STRANDS: Path[] = [
  [
    [-12, -20],
    [-26, -28],
    [-35, -20],
  ],
  [
    [2, -25],
    [-12, -38],
    [-28, -36],
  ],
  [
    [18, -23],
    [10, -40],
    [-6, -46],
  ],
  [
    [31, -12],
    [32, -30],
    [16, -44],
  ],
];

export const ponytail = make({
  cap: PULLED,
  strands: PULLED_STRANDS,
  shine: [
    [-22, -32],
    [-4, -41],
    [16, -40],
  ],
  back: SHORT_BACK,
  backStrands: [
    [
      [-26, -8],
      [-12, -12],
      [2, -18],
    ],
    [
      [-20, 22],
      [-8, 4],
      [4, -14],
    ],
    [
      [8, 34],
      [10, 10],
      [8, -12],
    ],
    [
      [34, 14],
      [24, -4],
      [12, -16],
    ],
    [
      [30, -32],
      [20, -26],
      [10, -20],
    ],
  ],
  extra: (f) => {
    const { pen, hp, sk } = f;
    const hair = f.colour('hair');
    const u = sk.u;
    if (f.front) {
      const tail = tube(
        hp([
          [-24, -34],
          [-46, -34],
          [-59, -8],
          [-56, 26],
          [-64, 48],
        ]),
        [14 * u, 20 * u, 22 * u, 17 * u, 2]
      );
      pen.on('hairBack').solid(tail, hair);
      pen.stroke(
        hp([
          [-32, -34],
          [-50, -22],
          [-55, 6],
          [-56, 34],
        ]),
        2 * u,
        strandOf(hair, 0.55),
        0.6
      );
      return;
    }
    const tail = tube(
      hp([
        [6, -18],
        [12, 2],
        [4, 32],
        [8, 60],
        [-2, 82],
      ]),
      [14 * u, 24 * u, 28 * u, 20 * u, 2]
    );
    pen.on('hairOver').solid(tail, hair);
    pen.stroke(
      hp([
        [6, -8],
        [8, 18],
        [0, 44],
        [2, 70],
      ]),
      2 * u,
      strandOf(hair, 0.55),
      0.6
    );
    pen.stroke(
      hp([
        [12, -4],
        [16, 20],
        [11, 44],
        [10, 62],
      ]),
      2 * u,
      strandOf(hair, 0.55),
      0.6
    );
    const [x, y] = f.h(6, -18);
    pen.solid(ellipse(x, y, 9.5 * u, 6 * u), f.colour('trim'), { shade: 2 });
  },
});

/** One plaited rope of hair. */
function plait(f: Frame, layer: string, points: Path, width: number): void {
  const hair = f.colour('hair');
  const u = f.sk.u;
  const line = f.hp(points);
  const n = 7;
  f.pen.on(layer);
  const at = (t: number): [number, number] => {
    const p = t * (line.length - 1);
    const i = Math.min(line.length - 2, Math.floor(p));
    return [
      line[i][0] + (line[i + 1][0] - line[i][0]) * (p - i),
      line[i][1] + (line[i + 1][1] - line[i][1]) * (p - i),
    ];
  };
  const [ex, ey] = at(1);
  f.pen.solid(
    tube(
      [
        [ex, ey - 4],
        [ex - 1, ey + 5],
        [ex + 1, ey + 14 * u],
      ],
      [8 * u, 9 * u, 1.6]
    ),
    hair,
    { shade: 2 }
  );
  for (let i = n; i >= 0; i--) {
    const [x, y] = at(i / n);
    const w = width * u * (1 - 0.3 * (i / n));
    f.pen.solid(ellipse(x + (i % 2 ? 1.6 : -1.6), y, w * 0.62, w * 0.5, i % 2 ? 0.5 : -0.5), hair, {
      shade: 2.4,
      line: 1.2,
    });
  }
  f.pen.solid(ellipse(ex, ey + 3, width * 0.4 * u, 3.4 * u), f.colour('trim'), { shade: 1 });
}

export const braid = make({
  cap: PULLED,
  strands: PULLED_STRANDS,
  shine: [
    [-22, -32],
    [-4, -41],
    [16, -40],
  ],
  back: SHORT_BACK,
  backStrands: [
    [
      [-26, -8],
      [-10, 10],
      [4, 28],
    ],
    [
      [-10, -36],
      [-4, -4],
      [6, 26],
    ],
    [
      [14, -40],
      [16, -6],
      [10, 26],
    ],
    [
      [34, -10],
      [26, 10],
      [14, 28],
    ],
  ],
  extra: (f) =>
    f.front
      ? plait(
          f,
          'hairOver',
          [
            [-31, 14],
            [-37, 34],
            [-30, 56],
            [-26, 82],
          ],
          17
        )
      : plait(
          f,
          'hairOver',
          [
            [6, 32],
            [3, 54],
            [7, 78],
            [4, 100],
          ],
          20
        ),
});

export const twinBraids = make({
  cap: [
    ...OVER,
    [36, 14, 1],
    [34, -4],
    [22, -20],
    [8, -31, 1],
    [-8, -20],
    [-22, -6],
    [-27, 6],
    [-31, 20, 1],
  ],
  strands: [
    [
      [8, -34],
      [-12, -30],
      [-30, -10],
      [-33, 8],
    ],
    [
      [4, -44],
      [-20, -38],
      [-36, -12],
    ],
    [
      [10, -36],
      [28, -26],
      [37, -4],
    ],
  ],
  shine: [
    [-28, -28],
    [-14, -38],
    [0, -42],
  ],
  back: SHORT_BACK,
  backStrands: [
    [
      [4, -46],
      [6, -10],
      [4, 34],
    ],
    [
      [0, -40],
      [-16, -16],
      [-20, 14],
    ],
    [
      [8, -40],
      [28, -14],
      [30, 14],
    ],
  ],
  extra: (f) => {
    if (f.front) {
      plait(
        f,
        'hairOver',
        [
          [-34, 20],
          [-39, 40],
          [-34, 60],
          [-33, 78],
        ],
        15
      );
      plait(
        f,
        'hairOver',
        [
          [38, 18],
          [43, 38],
          [39, 58],
          [39, 74],
        ],
        13
      );
    } else {
      plait(
        f,
        'hairOver',
        [
          [-24, 24],
          [-28, 44],
          [-25, 66],
          [-27, 84],
        ],
        15
      );
      plait(
        f,
        'hairOver',
        [
          [30, 26],
          [35, 46],
          [32, 68],
          [34, 86],
        ],
        15
      );
    }
  },
});

export const bun = make({
  cap: PULLED,
  strands: PULLED_STRANDS,
  shine: [
    [-22, -32],
    [-4, -41],
    [16, -40],
  ],
  back: SHORT_BACK,
  backStrands: [
    [
      [-26, -8],
      [-14, -20],
      [0, -34],
    ],
    [
      [-20, 20],
      [-8, -4],
      [2, -30],
    ],
    [
      [8, 34],
      [8, 4],
      [6, -28],
    ],
    [
      [34, 14],
      [26, -10],
      [12, -32],
    ],
  ],
  extraIsTall: true,
  extra: (f) => {
    const { pen, sk } = f;
    const hair = f.colour('hair');
    const [x, y] = f.front ? f.h(-9, -55) : f.h(5, -52);
    const u = sk.u;
    pen.on(f.front ? 'hairBack' : 'hairOver').solid(ellipse(x, y, 17 * u, 15 * u), hair);
    pen.stroke(
      [
        [x - 11 * u, y + 4 * u],
        [x - 2 * u, y - 9 * u],
        [x + 10 * u, y - 3 * u],
      ],
      2 * u,
      strandOf(hair, 0.55),
      0.7
    );
    pen.stroke(
      [
        [x - 5 * u, y + 9 * u],
        [x + 5 * u, y - 1 * u],
        [x + 12 * u, y + 4 * u],
      ],
      2 * u,
      strandOf(hair, 0.55),
      0.7
    );
    if (!f.front)
      pen.stroke(
        [
          [x - 14 * u, y + 11 * u],
          [x, y + 16 * u],
          [x + 14 * u, y + 11 * u],
        ],
        4 * u,
        f.colour('trim')
      );
  },
});

/** A ring of round curls along an outline. */
const curls = (points: Path): Path =>
  points.flatMap(([x, y], i) => {
    const [px, py] = points[(i + points.length - 1) % points.length];
    const mx = (x + px) / 2;
    const my = (y + py) / 2;
    const length = Math.hypot(mx, my + 8) || 1;
    return [[mx + (mx / length) * 5, my + ((my + 8) / length) * 5] as const, [x, y, 1] as const];
  });

export const curly = make({
  behind: curls([
    [-44, 26],
    [-54, 10],
    [-56, -10],
    [-48, -30],
    [-32, -46],
    [-12, -56],
    [10, -58],
    [32, -50],
    [48, -34],
    [55, -14],
    [54, 8],
    [46, 24],
    [0, 20],
  ]),
  cap: [
    ...curls([
      [-36, 22],
      [-50, 12],
      [-54, -6],
      [-48, -26],
      [-34, -42],
      [-14, -52],
      [8, -54],
      [30, -47],
      [46, -32],
      [52, -12],
      [47, 6],
      [37, 14],
    ]).slice(1),
    [36, -2, 1],
    [30, -8],
    [27, -16, 1],
    [19, -14],
    [14, -20, 1],
    [5, -15],
    [-2, -20, 1],
    [-10, -13],
    [-18, -14, 1],
    [-22, -4],
    [-28, 0, 1],
    [-28, 10],
  ],
  strands: [
    [
      [-40, -10],
      [-34, -18],
      [-28, -10],
    ],
    [
      [-28, -30],
      [-20, -38],
      [-12, -30],
    ],
    [
      [-6, -40],
      [3, -47],
      [11, -38],
    ],
    [
      [18, -34],
      [27, -40],
      [34, -30],
    ],
    [
      [34, -16],
      [41, -20],
      [45, -10],
    ],
    [
      [-18, -20],
      [-12, -27],
      [-4, -21],
    ],
    [
      [8, -25],
      [16, -31],
      [23, -23],
    ],
  ],
  shine: [
    [-38, -24],
    [-22, -40],
    [0, -47],
  ],
  back: curls([
    [-30, 12],
    [-36, 0],
    [-50, -2],
    [-52, -18],
    [-44, -34],
    [-30, -47],
    [-10, -56],
    [12, -57],
    [33, -48],
    [48, -32],
    [55, -12],
    [52, 10],
    [42, 27],
    [26, 38],
    [6, 42],
    [-14, 38],
    [-26, 28],
  ]),
  backStrands: [
    [
      [-34, -18],
      [-28, -26],
      [-20, -18],
    ],
    [
      [-14, -34],
      [-6, -42],
      [4, -34],
    ],
    [
      [14, -32],
      [23, -38],
      [31, -29],
    ],
    [
      [-22, 4],
      [-14, -4],
      [-6, 4],
    ],
    [
      [4, -8],
      [13, -16],
      [22, -7],
    ],
    [
      [26, 0],
      [34, -8],
      [42, 1],
    ],
    [
      [-8, 24],
      [2, 16],
      [11, 24],
    ],
    [
      [16, 20],
      [25, 13],
      [33, 21],
    ],
  ],
});

/** One rope of hair, bound near its end. */
function loc(f: Frame, layer: string, points: Path, width: number, tone: number): void {
  const u = f.sk.u;
  const hair = shadeOf(f.colour('hair'), tone);
  const line = f.hp(points);
  f.pen.on(layer).solid(
    tube(
      line,
      points.map((_, i) => (width - i * 0.7) * u)
    ),
    hair,
    { shade: 2, line: 1.2 }
  );
  const [x, y] = line[line.length - 1];
  const [px, py] = line[line.length - 2];
  f.pen.solid(
    tube(
      [
        [x + (px - x) * 0.3, y + (py - y) * 0.3],
        [x + (px - x) * 0.12, y + (py - y) * 0.12],
      ],
      [width * u, width * u],
      'blunt'
    ),
    f.colour('trim'),
    { shade: 0.8, line: 1 }
  );
}

export const locs = make({
  cap: [
    ...OVER,
    [36, 8, 1],
    [34, -6],
    [25, -19],
    [10, -26],
    [-6, -24],
    [-19, -13],
    [-25, 0],
    [-31, 14, 1],
  ],
  strands: [
    [
      [8, -46],
      [-12, -36],
      [-29, -8],
    ],
    [
      [6, -48],
      [-22, -40],
      [-37, -8],
    ],
    [
      [12, -46],
      [30, -32],
      [37, -4],
    ],
    [
      [10, -46],
      [4, -36],
      [-8, -25],
    ],
    [
      [13, -46],
      [22, -34],
      [24, -20],
    ],
  ],
  back: SHORT_BACK,
  backStrands: [
    [
      [0, -46],
      [-24, -14],
      [-24, 14],
    ],
    [
      [2, -46],
      [-10, -8],
      [-12, 30],
    ],
    [
      [5, -46],
      [6, -4],
      [4, 34],
    ],
    [
      [8, -46],
      [22, -8],
      [20, 30],
    ],
    [
      [10, -44],
      [33, -14],
      [34, 12],
    ],
  ],
  extra: (f) => {
    if (f.front) {
      for (const [x, y, end] of [
        [-38, -4, 52],
        [38, -4, 50],
        [-28, 18, 62],
        [32, 14, 58],
      ])
        loc(
          f,
          'hairBack',
          [
            [x, y],
            [x * 1.16, (y + end) / 2],
            [x * 1.1, end],
          ],
          13,
          0.24
        );
      loc(
        f,
        'hairOver',
        [
          [-33, -4],
          [-39, 18],
          [-34, 42],
        ],
        11,
        0
      );
      loc(
        f,
        'hairOver',
        [
          [-39, -6],
          [-46, 20],
          [-43, 54],
        ],
        11,
        0
      );
      loc(
        f,
        'hairOver',
        [
          [38, -2],
          [42, 16],
          [39, 38],
        ],
        10,
        0
      );
      return;
    }
    for (const [x, end] of [
      [-25, 56],
      [35, 58],
      [-14, 68],
      [25, 70],
      [-3, 76],
      [14, 78],
    ]) {
      const sway = (x - 5) * 0.2;
      loc(
        f,
        'hairOver',
        [
          [x, 6],
          [x + sway, 34],
          [x + sway * 0.7, end],
        ],
        13,
        x === -25 || x === 35 ? 0.14 : 0
      );
    }
  },
});

/** Shaved sides: a shadow of hair on the skull under what stands on top. */
function shaved(f: Frame): void {
  const { pen, hp } = f;
  const head = hp(f.front ? HEAD_FRONT : HEAD_BACK);
  pen.on('marks').within(head, (b) =>
    b.fill(
      hp(
        f.front
          ? [
              [-40, 6],
              [-44, -30],
              [0, -56],
              [46, -30],
              [40, 0],
              [32, -8],
              [20, -22],
              [0, -26],
              [-20, -18],
              [-28, 2],
            ]
          : [
              [-28, 2],
              [-44, -20],
              [0, -56],
              [46, -30],
              [44, 20],
              [16, 32],
              [-10, 32],
              [-22, 20],
            ]
      ),
      f.colour('hair'),
      0.42
    )
  );
}

export const crest: Draw = (f) => {
  shaved(f);
  if (underHat(f)) return;
  const { pen, hp } = f;
  const u = f.sk.u;
  const hair = f.colour('hair');
  const mane = f.front
    ? hp([
        [4, -14, 1],
        [-5, -26],
        [-13, -40],
        [-26, -34],
        [-32, -50, 1],
        [-20, -54],
        [-20, -68, 1],
        [-5, -62],
        [2, -75, 1],
        [10, -62],
        [23, -68, 1],
        [21, -52],
        [28, -44, 1],
        [21, -32],
        [16, -20],
      ])
    : hp([
        [-6, 34, 1],
        [-13, 20],
        [-17, 0],
        [-19, -22],
        [-17, -44],
        [-20, -62, 1],
        [-6, -60],
        [2, -75, 1],
        [10, -60],
        [23, -64, 1],
        [22, -44],
        [22, -22],
        [20, 2],
        [15, 22],
        [9, 40, 1],
      ]);
  pen.on('hair').solid(mane, hair, { shade: 4 * u });
  const lines: Path[] = f.front
    ? [
        [
          [5, -18],
          [2, -40],
          [3, -66],
        ],
        [
          [1, -24],
          [-10, -44],
          [-18, -60],
        ],
        [
          [10, -24],
          [14, -42],
          [20, -60],
        ],
      ]
    : [
        [
          [2, 32],
          [2, -10],
          [2, -66],
        ],
        [
          [-6, 20],
          [-9, -20],
          [-13, -54],
        ],
        [
          [10, 22],
          [13, -20],
          [17, -54],
        ],
      ];
  pen
    .on('hair')
    .within(mane, (b) =>
      lines.forEach((l) => b.stroke(hp(l), 2.2 * u, strandOf(hair, 0.55), 0.65))
    );
};

export const cropped: Draw = (f) => {
  const { pen, hp } = f;
  const hair = f.colour('hair');
  const u = f.sk.u;
  const cap = hp(
    f.front
      ? [
          [-35, 8, 1],
          [-37, -8],
          [-33, -28],
          [-19, -41],
          [2, -45],
          [22, -40],
          [35, -25],
          [38, -8],
          [37, 2, 1],
          [32, -12],
          [26, -20, 1],
          [10, -24],
          [-10, -22, 1],
          [-22, -14],
          [-26, -4, 1],
          [-30, 2],
        ]
      : [
          [-29, -4],
          [-35, -12],
          [-33, -28],
          [-19, -41],
          [2, -46],
          [23, -40],
          [36, -24],
          [38, -2],
          [34, 16],
          [24, 28],
          [8, 33],
          [-8, 32],
          [-18, 24],
          [-24, 8],
        ]
  );
  pen.on('hair').solid(cap, hair, { shade: 5 * u, light: 0.3 });
};

export const HAIR: Readonly<Record<string, { label: string; draw?: Draw }>> = {
  bald: { label: 'None' },
  cropped: { label: 'Cropped', draw: cropped },
  short: { label: 'Short', draw: short },
  sidePart: { label: 'Swept aside', draw: sidePart },
  tousled: { label: 'Tousled', draw: tousled },
  bob: { label: 'Bob', draw: bob },
  long: { label: 'Long', draw: long },
  wavy: { label: 'Long and wavy', draw: wavy },
  curly: { label: 'Curls', draw: curly },
  locs: { label: 'Locs', draw: locs },
  ponytail: { label: 'Ponytail', draw: ponytail },
  braid: { label: 'Braid', draw: braid },
  twinBraids: { label: 'Two braids', draw: twinBraids },
  bun: { label: 'High bun', draw: bun },
  crest: { label: 'Crest', draw: crest },
};

/** Styles that hang over a round ear. */
export const COVERS_EARS: ReadonlySet<string> = new Set(['bob', 'long', 'wavy', 'curly', 'locs']);
