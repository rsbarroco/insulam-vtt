// ============================================
// Hats, hoods and helmets
// ============================================

import { ellipse, tube, type Path } from '../pen';
import { INK, lightOf, lineOf, mix, shadeOf } from '../colour';
import { castOn, type Frame } from './frame';
import { HEAD_FRONT } from './head';

type Draw = (f: Frame) => void;

export const wizardHat: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const cloth = f.colour('outfit');
  const trim = f.colour('trim');
  const brim = hp([
    [-62, -8],
    [-48, -20],
    [-20, -28],
    [4, -30],
    [30, -28],
    [54, -18],
    [66, -4],
    [48, -4],
    [28, -9],
    [4, -12],
    [-24, -9],
    [-44, -4],
  ]);
  const cone = hp([
    [-37, -19],
    [-31, -38],
    [-20, -56],
    [-6, -74],
    [12, -84],
    [31, -80],
    [43, -66, 1],
    [29, -67],
    [22, -59],
    [27, -42],
    [38, -20],
    [18, -14],
    [0, -13],
    [-20, -14],
  ]);
  if (f.front) castOn(f, 'hat', hp(HEAD_FRONT), brim, f.colour('skin'), 1, 6 * u, 0.5);
  pen.on('hat').solid(brim, cloth, { shade: 4 * u });
  pen.solid(cone, cloth, { shade: 8 * u });
  pen.within(cone, (b) => {
    b.fill(
      hp([
        [-44, -30],
        [-20, -23],
        [0, -21],
        [20, -23],
        [44, -30],
        [46, -6],
        [0, -6],
        [-46, -6],
      ]),
      trim
    );
    b.stroke(
      hp([
        [-38, -30],
        [-16, -23],
        [4, -21.4],
        [22, -23],
        [36, -29],
      ]),
      1.6 * u,
      lineOf(trim),
      0.8
    );
    b.stroke(
      hp([
        [23, -60],
        [8, -60],
        [-6, -52],
      ]),
      2.6 * u,
      shadeOf(cloth, 0.6),
      0.65,
      'end'
    );
    b.stroke(
      hp([
        [27, -45],
        [14, -46],
        [4, -40],
      ]),
      2.4 * u,
      shadeOf(cloth, 0.6),
      0.55,
      'end'
    );
    b.fill(
      hp([
        [40, -30],
        [42, -10],
        [24, -10],
        [30, -24],
      ]),
      shadeOf(trim),
      0.5
    );
  });
  if (f.front) {
    const [x, y] = f.h(6, -17.5);
    pen.solid(
      [
        [x - 6 * u, y - 5 * u, 1],
        [x + 6 * u, y - 5 * u, 1],
        [x + 6 * u, y + 5 * u, 1],
        [x - 6 * u, y + 5 * u, 1],
      ],
      f.colour('metal'),
      { shade: 1.6, line: 1.3 }
    );
  }
};

export const wideHat: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const felt = f.colour('leather');
  const brim = hp([
    [-64, -20],
    [-46, -20],
    [-18, -26],
    [4, -28],
    [32, -26],
    [52, -14],
    [63, 2],
    [44, 0],
    [26, -7],
    [4, -10],
    [-24, -8],
    [-48, -8],
  ]);
  const crown = hp([
    [-36, -20],
    [-33, -38],
    [-24, -50],
    [-4, -49],
    [16, -53],
    [31, -46],
    [37, -30],
    [37, -18],
    [18, -12],
    [0, -11],
    [-20, -13],
  ]);
  if (f.front) castOn(f, 'hat', hp(HEAD_FRONT), brim, f.colour('skin'), 1, 6 * u, 0.5);
  pen.on('hat').solid(brim, felt, { shade: 4 * u });
  pen.solid(crown, felt, { shade: 6 * u });
  pen.within(crown, (b) =>
    b.fill(
      hp([
        [-44, -29],
        [-18, -22],
        [4, -20],
        [22, -22],
        [44, -29],
        [46, -4],
        [-46, -4],
      ]),
      f.colour('trim')
    )
  );
  plume(f, f.front ? -30 : 26, -26);
};

function plume(f: Frame, x: number, y: number): void {
  const u = f.sk.u;
  const gem = f.colour('gem');
  const d = x < 0 ? -1 : 1;
  const feather = f.hp([
    [x, y, 1],
    [x + d * 5, y - 16],
    [x + d * 16, y - 33],
    [x + d * 36, y - 42, 1],
    [x + d * 35, y - 24],
    [x + d * 24, y - 9],
  ]);
  f.pen.on('hat').solid(feather, gem, { shade: 3 });
  f.pen.stroke(
    f.hp([
      [x, y],
      [x + d * 14, y - 18],
      [x + d * 32, y - 38],
    ]),
    1.7 * u,
    lightOf(gem, 0.7),
    0.9
  );
  f.pen.stroke(
    f.hp([
      [x + d * 13, y - 17],
      [x + d * 24, y - 16],
    ]),
    1.4 * u,
    shadeOf(gem, 0.6),
    0.7
  );
  f.pen.stroke(
    f.hp([
      [x + d * 20, y - 26],
      [x + d * 32, y - 27],
    ]),
    1.4 * u,
    shadeOf(gem, 0.6),
    0.7
  );
}

export const cap: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const cloth = f.colour('outfit');
  const puff = hp(
    f.front
      ? [
          [-38, -18],
          [-47, -30],
          [-40, -46],
          [-20, -56],
          [8, -58],
          [32, -50],
          [43, -36],
          [40, -21],
          [20, -20],
          [0, -19],
        ]
      : [
          [-34, -18],
          [-42, -30],
          [-36, -46],
          [-16, -56],
          [10, -58],
          [34, -50],
          [47, -34],
          [44, -16],
          [22, -13],
          [-4, -13],
        ]
  );
  const rim = f.front
    ? hp([
        [-41, -9],
        [-41, -20],
        [-18, -26],
        [4, -28],
        [26, -26],
        [41, -19],
        [41, -9],
        [24, -16],
        [4, -18],
        [-18, -15],
      ])
    : hp([
        [-37, -8],
        [-37, -19],
        [-16, -18],
        [4, -17],
        [24, -18],
        [43, -20],
        [43, -8],
        [24, -6],
        [4, -5],
        [-18, -6],
      ]);
  if (f.front) castOn(f, 'hat', hp(HEAD_FRONT), rim, f.colour('skin'), 1, 4 * u, 0.4);
  pen.on('hat').solid(puff, cloth, { shade: 7 * u });
  pen.stroke(
    hp([
      [-26, -28],
      [-16, -42],
      [-2, -48],
    ]),
    2.2 * u,
    shadeOf(cloth, 0.6),
    0.5
  );
  pen.stroke(
    hp([
      [24, -28],
      [24, -40],
      [14, -48],
    ]),
    2.2 * u,
    shadeOf(cloth, 0.6),
    0.5
  );
  plume(f, f.front ? -30 : 28, -24);
  pen.on('hat').solid(rim, f.colour('trim'), { shade: 2.4 * u });
};

export const hood: Draw = (f) => {
  const { pen } = f;
  // A dragon's snout needs a deeper hood.
  const reach = f.part('head') === 'dragon' ? 1.32 : 1;
  const hp = (path: Path): Path =>
    f.hp(path.map(([x, y, corner]): Path[number] => [x > 0 ? x * reach : x, y, corner]));
  const u = f.sk.u;
  const cloth =
    f.part('cloak') === 'cloak' || f.part('cloak') === 'cape'
      ? f.colour('cloak')
      : f.colour('outfit');
  if (f.front) {
    // The lining behind the face, then the rim round it with the opening cut
    // out as a single shape that folds back on itself.
    pen.on('hoodBack').solid(
      hp([
        [-46, 6],
        [-50, -18],
        [-38, -44],
        [-14, -59],
        [12, -60],
        [36, -45],
        [46, -20],
        [46, 10],
        [44, 34],
        [30, 52],
        [-22, 54],
        [-42, 36],
      ]),
      shadeOf(cloth, 0.62),
      { shade: 0, light: 0 }
    );
    const rim = hp([
      [-36, 50, 1],
      [-45, 30],
      [-52, 6],
      [-50, -22],
      [-38, -46],
      [-15, -62],
      [10, -65],
      [35, -52],
      [48, -26],
      [51, 4],
      [47, 30],
      [36, 52, 1],
      [38, 34],
      [41, 10],
      [38, -14],
      [28, -30],
      [10, -38],
      [-10, -35],
      [-25, -22],
      [-31, -2],
      [-30, 22],
      [-20, 46, 1],
    ]);
    castOn(f, 'hat', hp(HEAD_FRONT), rim, f.colour('skin'), 2, 7 * u, 0.5);
    pen.on('hat').solid(rim, cloth, { shade: 5 * u });
    pen.stroke(
      hp([
        [-44, 28],
        [-43, 2],
        [-36, -22],
        [-22, -42],
      ]),
      2.2 * u,
      shadeOf(cloth, 0.6),
      0.5
    );
    const mantle = hp([
      [-28, 38],
      [-44, 48],
      [-50, 62],
      [-26, 70],
      [4, 73],
      [34, 69],
      [52, 60],
      [46, 48],
      [36, 40],
      [24, 46],
      [8, 50],
      [-12, 46],
    ]);
    pen.on('collar').solid(mantle, cloth, { shade: 5 * u });
    return;
  }
  const back = hp([
    [-35, 18],
    [-42, -4],
    [-40, -28],
    [-26, -48],
    [-6, -59],
    [14, -68, 1],
    [31, -50],
    [44, -28],
    [47, -2],
    [41, 24],
    [37, 38],
    [50, 54],
    [36, 65],
    [6, 71],
    [-26, 66],
    [-41, 54],
    [-29, 38],
  ]);
  pen.on('hat').solid(back, cloth, { shade: 9 * u });
  pen.stroke(
    hp([
      [13, -64],
      [18, -34],
      [14, 0],
      [5, 32],
    ]),
    2.8 * u,
    shadeOf(cloth, 0.6),
    0.6
  );
  pen.stroke(
    hp([
      [-30, 37],
      [-8, 44],
      [18, 44],
      [38, 37],
    ]),
    3 * u,
    shadeOf(cloth, 0.6),
    0.55
  );
  pen.stroke(
    hp([
      [32, -20],
      [34, 2],
      [26, 24],
    ]),
    2.4 * u,
    shadeOf(cloth, 0.6),
    0.45
  );
};

const SHELL_FRONT: Path = [
  [-40, -6],
  [-41, -22],
  [-33, -40],
  [-16, -52],
  [4, -55],
  [26, -50],
  [39, -34],
  [42, -14],
  [41, -4, 1],
  [26, -15],
  [6, -19],
  [-18, -14],
  [-28, -7],
];

export const openHelm: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const metal = f.colour('metal');
  if (f.front) {
    const cheek = hp([
      [-41, -10, 1],
      [-43, 12],
      [-37, 30],
      [-22, 36, 1],
      [-22, 22],
      [-26, 8],
      [-26, -8, 1],
    ]);
    const far = hp([
      [42, -10, 1],
      [43, 10],
      [39, 25],
      [32, 29, 1],
      [33, 16],
      [36, 4],
      [34, -8, 1],
    ]);
    castOn(f, 'hat', hp(HEAD_FRONT), hp(SHELL_FRONT), f.colour('skin'), 1, 6 * u, 0.5);
    castOn(f, 'hat', hp(HEAD_FRONT), cheek, f.colour('skin'), 5, 1, 0.35);
    pen.on('hat').solid(far, metal, { shade: 2 });
    pen.solid(cheek, metal, { shade: 3 });
    pen.solid(hp(SHELL_FRONT), metal, { shade: 8 * u });
    pen.solid(
      tube(
        hp([
          [-41, -9],
          [-20, -18],
          [5, -22],
          [27, -18],
          [42, -8],
        ]),
        [7 * u, 7 * u, 7 * u, 7 * u, 6 * u],
        'blunt'
      ),
      f.colour('trim'),
      { shade: 1.6 }
    );
    pen.solid(
      hp([
        [8, -20, 1],
        [16, -20, 1],
        [17, -2],
        [15.4, 10, 1],
        [11.6, 10, 1],
        [9, -2],
      ]),
      metal,
      { shade: 2 }
    );
    pen.stroke(
      hp([
        [2, -53],
        [9, -42],
        [11, -26],
      ]),
      2.4 * u,
      lightOf(metal, 0.7),
      0.8
    );
    return;
  }
  const shell = hp([
    [-36, -4],
    [-42, -20],
    [-34, -39],
    [-17, -52],
    [4, -55],
    [26, -50],
    [40, -34],
    [44, -10],
    [42, 12],
    [41, 28],
    [22, 37],
    [-6, 37],
    [-26, 30],
    [-32, 12],
  ]);
  pen.on('hat').solid(shell, metal, { shade: 9 * u });
  pen.solid(
    tube(
      hp([
        [-33, 8],
        [-12, 15],
        [16, 16],
        [43, 7],
      ]),
      [7 * u, 7 * u, 7 * u, 7 * u],
      'blunt'
    ),
    f.colour('trim'),
    { shade: 1.6 }
  );
  pen.stroke(
    hp([
      [3, -52],
      [8, -30],
      [6, 12],
    ]),
    2.4 * u,
    lightOf(metal, 0.7),
    0.8
  );
};

export const closedHelm: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const metal = f.colour('metal');
  const dark = '#20151f';
  if (f.front) {
    const shell = hp([
      [-41, -6],
      [-41, -26],
      [-31, -44],
      [-14, -54],
      [6, -56],
      [27, -51],
      [40, -34],
      [43, -12],
      [44, 10],
      [40, 30],
      [28, 42],
      [13, 48],
      [-6, 47],
      [-26, 40],
      [-38, 24],
      [-42, 8],
    ]);
    pen.on('hat').solid(shell, metal, { shade: 9 * u });
    const visor = hp([
      [-24, -8, 1],
      [-4, -13],
      [14, -15, 1],
      [28, -13],
      [41, -9, 1],
      [42, 14],
      [34, 32],
      [18, 45, 1],
      [0, 38],
      [-17, 26],
      [-25, 8],
    ]);
    pen.solid(visor, lightOf(metal, 0.14), { shade: 6 * u });
    pen.solid(
      hp([
        [-18, -2, 1],
        [6, -5],
        [11, -4, 1],
        [10, 2.4, 1],
        [-4, 2],
        [-17, 4.6, 1],
      ]),
      dark,
      { shade: 0, light: 0, line: 1.2 }
    );
    pen.solid(
      hp([
        [19, -4, 1],
        [28, -4.4],
        [38, -2, 1],
        [37.4, 4, 1],
        [28, 2],
        [19.6, 2.4, 1],
      ]),
      dark,
      { shade: 0, light: 0, line: 1.2 }
    );
    pen.stroke(
      hp([
        [15, -14],
        [16, 12],
        [18, 42],
      ]),
      3.2 * u,
      lightOf(metal, 0.75),
      0.85
    );
    for (const [x, y] of [
      [-8, 14],
      [-4, 21],
      [2, 28],
      [1, 14],
      [6, 21],
      [25, 13],
      [30, 13],
      [26, 20],
      [31, 20],
    ]) {
      const [cx, cy] = f.h(x, y);
      pen.flat(ellipse(cx, cy, 1.5 * u, 1.9 * u), dark);
    }
  } else {
    const shell = hp([
      [-40, 4],
      [-42, -20],
      [-33, -42],
      [-16, -54],
      [4, -57],
      [27, -51],
      [41, -34],
      [44, -8],
      [42, 18],
      [32, 38],
      [8, 46],
      [-16, 43],
      [-34, 32],
    ]);
    pen.on('hat').solid(shell, metal, { shade: 9 * u });
    pen.stroke(
      hp([
        [3, -54],
        [9, -26],
        [7, 14],
        [2, 42],
      ]),
      3 * u,
      lightOf(metal, 0.7),
      0.8
    );
    pen.stroke(
      hp([
        [-38, 16],
        [-10, 24],
        [18, 24],
        [42, 14],
      ]),
      2 * u,
      lineOf(metal),
      0.7
    );
  }
  // A crest of horsehair in the accent colour.
  const gem = f.colour('gem');
  const crest = f.front
    ? hp([
        [10, -52],
        [2, -66],
        [-14, -74],
        [-36, -70],
        [-52, -52],
        [-55, -28, 1],
        [-46, -40],
        [-34, -46],
        [-18, -50],
        [0, -50],
      ])
    : hp([
        [-6, -52],
        [-4, -68],
        [6, -76],
        [17, -68],
        [20, -44],
        [18, -14],
        [14, 12],
        [5, 26, 1],
        [1, 8],
        [-2, -20],
      ]);
  pen.on(f.front ? 'hatCrest' : 'hat').solid(crest, gem, { shade: 4 });
};

export const circlet: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const metal = f.colour('metal');
  const line: Path = f.front
    ? [
        [-38, -14],
        [-18, -17],
        [6, -20],
        [26, -19],
        [40, -14],
      ]
    : [
        [-38, -14],
        [-18, -10],
        [6, -8],
        [26, -9],
        [42, -14],
      ];
  pen.on('hat').solid(
    tube(
      hp(line),
      line.map(() => 5.6 * u),
      'blunt'
    ),
    metal,
    { shade: 1.4 }
  );
  if (!f.front) return;
  const [x, y] = f.h(11, -20);
  pen.solid(
    [
      [x, y - 9 * u],
      [x + 5.6 * u, y],
      [x, y + 8 * u],
      [x - 5.6 * u, y],
    ],
    f.colour('gem'),
    { shade: 2 }
  );
  pen.flat(ellipse(x - 1.4 * u, y - 2.6 * u, 1.4 * u, 1.8 * u), '#ffffff', 0.85);
};

export const headband: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const cloth = f.colour('trim');
  const line: Path = f.front
    ? [
        [-40, -12],
        [-20, -17],
        [4, -20],
        [24, -19.4],
        [41, -13],
      ]
    : [
        [-40, -13],
        [-18, -9],
        [4, -7],
        [24, -8],
        [43, -14],
      ];
  if (!f.front) {
    pen.on('hat').solid(
      tube(
        hp([
          [10, -7],
          [18, 6],
          [14, 20],
          [24, 34],
        ]),
        [6, 8, 9, 8],
        'blunt'
      ),
      cloth,
      { shade: 2 }
    );
    pen.solid(
      tube(
        hp([
          [8, -7],
          [4, 8],
          [8, 24],
        ]),
        [6, 8, 8],
        'blunt'
      ),
      cloth,
      { shade: 2 }
    );
  }
  pen.on('hat').solid(
    tube(
      hp(line),
      line.map(() => 8.6 * u),
      'blunt'
    ),
    cloth,
    { shade: 2 }
  );
  if (!f.front) {
    const [x, y] = f.h(9, -7);
    pen.solid(ellipse(x, y, 5.6 * u, 6 * u), cloth, { shade: 2 });
  }
};

export const leafCrown: Draw = (f) => {
  const { pen, hp } = f;
  const u = f.sk.u;
  const twig = mix(f.colour('leather'), INK, 0.12);
  const leaf = f.colour('gem');
  const line: Path = f.front
    ? [
        [-39, -13],
        [-19, -18],
        [5, -21],
        [25, -20],
        [41, -13],
      ]
    : [
        [-39, -14],
        [-18, -10],
        [5, -8],
        [25, -9],
        [43, -14],
      ];
  pen.on('hat').solid(
    tube(
      hp(line),
      line.map(() => 4.6 * u)
    ),
    twig,
    { shade: 1.4 }
  );
  const leaves: ReadonlyArray<readonly [number, number, number]> = f.front
    ? [
        [-36, -15, -2.3],
        [-27, -17, -1.2],
        [-15, -19, -2.2],
        [-5, -21, -1.1],
        [7, -22, -1.9],
        [18, -21, -0.9],
        [28, -20, -1.7],
        [38, -15, -0.6],
      ]
    : [
        [-36, -14, -2.4],
        [-24, -11, -1.2],
        [-12, -9, -2.1],
        [0, -8, -1.2],
        [12, -8, -1.9],
        [23, -9, -0.9],
        [33, -11, -1.8],
        [41, -14, -0.7],
      ];
  leaves.forEach(([x, y, angle], i) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const size = i % 2 ? 15 : 18;
    const at = (a: number, b: number): readonly [number, number] => [
      x + c * a - s * b,
      y + s * a + c * b,
    ];
    const outline: Path = [
      [...at(0, 0), 1],
      at(size * 0.4, size * 0.3),
      [...at(size, 0), 1],
      at(size * 0.4, -size * 0.3),
    ];
    pen.solid(hp(outline), i % 3 === 0 ? lightOf(leaf, 0.2) : leaf, { shade: 2, line: 1.2 });
    pen.stroke(hp([[x, y], at(size * 0.8, 0)]), 1.1 * u, lineOf(leaf), 0.6);
  });
};
