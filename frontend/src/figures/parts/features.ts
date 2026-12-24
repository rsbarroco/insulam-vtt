// ============================================
// What sets one species apart from another: ears, horns, tusks, tails,
// beards and marks on the skin
// ============================================

import { tube, type Path } from '../pen';
import { INK, lightOf, lineOf, mix, shadeOf } from '../colour';
import { castOn, type Frame } from './frame';
import { HEAD_FRONT } from './head';

type Draw = (f: Frame) => void;

// ── Ears ────────────────────────────────────────────────────────────────────

/** The near ear seen from the front; from behind it is the same ear, turned. */
function nearEar(f: Frame, path: Path, inner: Path): void {
  const skin = f.colour('skin');
  const outer = f.hp(path);
  f.pen.on('ears').solid(outer, skin, { shade: 2.4 });
  if (f.front) f.pen.flat(f.hp(inner), shadeOf(mix(skin, '#c8505a', 0.18), 0.34), 0.75);
  else f.pen.stroke(f.hp(inner.slice(0, 3)), 1.4, lineOf(skin), 0.5);
}

export const roundEars: Draw = (f) => {
  if (!f.front && bare(f))
    farEar(f, [
      [33, 0],
      [38, -5],
      [42, 2],
      [40, 11],
      [34, 15],
    ]);
  nearEar(
    f,
    [
      [-28, 0],
      [-32, -6],
      [-38, -5],
      [-41, 3],
      [-38, 12],
      [-32, 17],
      [-28, 13],
    ],
    [
      [-32, 0],
      [-36, 1],
      [-36, 8],
      [-33, 12],
      [-34, 6],
    ]
  );
};

export const pointedEars: Draw = (f) => {
  if (f.front || bare(f))
    farEar(f, [
      [33, -4],
      [39, -10],
      [46, -18, 1],
      [45, -5],
      [39, 7],
      [34, 10],
    ]);
  nearEar(
    f,
    [
      [-27, -3],
      [-34, -7],
      [-42, -12],
      [-52, -20, 1],
      [-49, -5],
      [-42, 8],
      [-34, 15],
      [-28, 13],
    ],
    [
      [-32, 1],
      [-39, -4],
      [-47, -12],
      [-43, 0],
      [-36, 9],
    ]
  );
};

export const longEars: Draw = (f) => {
  if (f.front || bare(f))
    farEar(f, [
      [33, -4],
      [42, -13],
      [54, -23, 1],
      [49, -7],
      [41, 6],
      [34, 10],
    ]);
  nearEar(
    f,
    [
      [-27, -3],
      [-36, -9],
      [-49, -18],
      [-66, -29, 1],
      [-59, -11],
      [-48, 3],
      [-36, 13],
      [-28, 13],
    ],
    [
      [-32, 0],
      [-43, -8],
      [-58, -21],
      [-51, -6],
      [-38, 7],
    ]
  );
};

export const largeEars: Draw = (f) => {
  if (f.front || bare(f))
    farEar(f, [
      [34, -4],
      [43, -13],
      [53, -14],
      [55, -3],
      [47, 10],
      [36, 14],
    ]);
  nearEar(
    f,
    [
      [-26, -2],
      [-34, -13],
      [-47, -17],
      [-56, -12],
      [-54, 1],
      [-44, 14],
      [-34, 21],
      [-27, 17],
    ],
    [
      [-32, 0],
      [-42, -9],
      [-50, -8],
      [-46, 4],
      [-36, 12],
    ]
  );
};

/** No hair or hat over the far ear, which then shows from behind as well. */
const bare = (f: Frame): boolean =>
  f.part('hair') === 'bald' && ['none', 'circlet', 'headband'].includes(f.part('headwear'));

function farEar(f: Frame, path: Path): void {
  const skin = f.colour('skin');
  f.pen.on('farEar').solid(f.hp(path), mix(skin, shadeOf(skin), 0.35), { shade: 2 });
}

// ── Horns ───────────────────────────────────────────────────────────────────

function horn(
  f: Frame,
  layer: string,
  points: Path,
  widths: readonly number[],
  rings: number
): void {
  const colour = f.part('head') === 'dragon' ? '#e9dcc0' : mix('#5a4a4e', f.colour('hair'), 0.25);
  const path = f.hp(points);
  const u = f.sk.u;
  const outline = tube(
    path,
    widths.map((w) => w * u)
  );
  f.pen.on(layer).solid(outline, colour, {
    inside: (b) => {
      const spine = path;
      for (let i = 0; i < rings; i++) {
        const t = (i + 0.7) / (rings + 0.6);
        const at = t * (spine.length - 1);
        const n = Math.min(spine.length - 2, Math.floor(at));
        const [ax, ay] = spine[n];
        const [bx, by] = spine[n + 1];
        const [x, y] = [ax + (bx - ax) * (at - n), ay + (by - ay) * (at - n)];
        const length = Math.hypot(bx - ax, by - ay) || 1;
        const w = widths[n] * u * 0.7;
        const [nx, ny] = [(-(by - ay) / length) * w, ((bx - ax) / length) * w];
        b.stroke(
          [
            [x - nx, y - ny],
            [x + (bx - ax) * 0.05, y + (by - ay) * 0.05],
            [x + nx, y + ny],
          ],
          1.5,
          shadeOf(colour, 0.6),
          0.8
        );
      }
    },
  });
}

export const curvedHorns: Draw = (f) => {
  horn(
    f,
    f.front ? 'horns' : 'horns',
    [
      [24, -29],
      [34, -44],
      [42, -58],
      [38, -70],
    ],
    [11, 9, 6, 1.6],
    4
  );
  horn(
    f,
    'horns',
    [
      [-18, -31],
      [-33, -44],
      [-44, -58],
      [-42, -72],
    ],
    [13, 11, 7, 1.8],
    5
  );
};

export const ramHorns: Draw = (f) => {
  horn(
    f,
    'farEar',
    [
      [24, -26],
      [41, -30],
      [52, -16],
      [48, 2],
      [40, 4],
    ],
    [12, 12, 10, 6, 2],
    5
  );
  horn(
    f,
    'horns',
    [
      [-18, -29],
      [-37, -38],
      [-54, -26],
      [-55, -6],
      [-42, 2],
      [-36, -8],
    ],
    [14, 15, 13, 10, 6, 2],
    8
  );
};

export const sweptHorns: Draw = (f) => {
  horn(
    f,
    'farEar',
    [
      [16, -28],
      [28, -46],
      [28, -66],
    ],
    [12, 8, 1.6],
    4
  );
  horn(
    f,
    'horns',
    [
      [-16, -28],
      [-36, -40],
      [-55, -52],
      [-70, -52],
    ],
    [14, 11, 7, 1.8],
    5
  );
};

export const smallHorns: Draw = (f) => {
  horn(
    f,
    'horns',
    [
      [21, -31],
      [27, -42],
      [26, -52],
    ],
    [9.5, 7, 1.6],
    2
  );
  horn(
    f,
    'horns',
    [
      [-15, -34],
      [-22, -46],
      [-21, -57],
    ],
    [11, 8, 1.8],
    3
  );
};

// ── Tusks ───────────────────────────────────────────────────────────────────

export const tusks: Draw = (f) => {
  if (!f.front || f.part('head') === 'dragon') return;
  const ivory = '#fbf1dc';
  f.pen.on('teeth');
  f.pen.solid(
    f.hp([
      [4.4, 32],
      [4, 27],
      [5.2, 22, 1],
      [8.6, 27],
      [9.4, 32],
    ]),
    ivory,
    { shade: 1.2, line: 1.2 }
  );
  f.pen.solid(
    f.hp([
      [20, 31.4],
      [20.4, 26.6],
      [23.4, 21.6, 1],
      [24.6, 26.6],
      [24.4, 31],
    ]),
    ivory,
    { shade: 1.2, line: 1.2 }
  );
  f.pen.stroke(
    f.hp([
      [2.6, 32.4],
      [14, 33.6],
      [26, 31.4],
    ]),
    2.4 * f.sk.u,
    lineOf(f.colour('skin')),
    0.9
  );
};

// ── Tails ───────────────────────────────────────────────────────────────────

/** Where a tail starts: from behind, just under the belt that hides its root. */
const tailRoot = (f: Frame, behind: number, before: number): number =>
  f.front
    ? f.sk.hipY + before
    : f.part('outfit') === 'vest'
      ? f.sk.hipY + behind + 1
      : f.sk.waistY + behind;

export const thinTail: Draw = (f) => {
  const { sk } = f;
  const skin = f.colour('skin');
  const y = tailRoot(f, 8, 0);
  const x = sk.cx + (f.front ? 14 : 2);
  const drop = 368 - y;
  const spine: Path = [
    [x, y],
    [x + 22, y + drop * 0.34],
    [x + 48, y + drop * 0.52],
    [x + 64, y + drop * 0.34],
    [x + 60, y + drop * 0.08],
    [x + 72, y - drop * 0.08],
  ];
  const [tx, ty] = spine[spine.length - 1];
  f.pen.on('tail').solid(tube(spine, [12, 9.5, 8, 6.5, 5, 3.4]), skin, { shade: 2.6 });
  f.pen.solid(
    [
      [tx - 3, ty + 5, 1],
      [tx - 9, ty - 3],
      [tx - 1, ty - 7],
      [tx + 13, ty - 17, 1],
      [tx + 12, ty - 2],
      [tx + 7, ty + 8],
    ],
    skin,
    { shade: 2.4 }
  );
};

export const dragonTail: Draw = (f) => {
  const { sk } = f;
  const skin = f.colour('skin');
  const y = tailRoot(f, 20, 2);
  const x = sk.cx + (f.front ? 10 : 0);
  const ground = 360;
  const drop = ground - y;
  const spine: Path = [
    [x, y],
    [x + 16, y + drop * 0.42],
    [x + 34, y + drop * 0.8],
    [x + 62, y + drop * 0.94],
    [x + 84, y + drop * 0.78],
    [x + 92, y + drop * 0.56],
  ];
  const w = [30, 27, 21, 15, 9, 1.8];
  const path = tube(spine, w);
  f.pen.on('tail');
  for (const [i, size] of [
    [2, 11],
    [3, 10],
    [4, 8],
  ] as const) {
    const [px, py] = spine[i];
    const [qx, qy] = spine[i + 1];
    const [mx, my] = [(px + qx) / 2, (py + qy) / 2 - w[i] * 0.34];
    f.pen.solid(
      [
        [mx - size * 0.7, my + 2],
        [mx + size * 0.1, my - size, 1],
        [mx + size * 0.8, my + 1],
      ],
      mix(skin, f.colour('hair'), 0.55),
      { shade: 2 }
    );
  }
  f.pen.solid(path, skin, {
    shade: 6,
    inside: (b) => {
      for (let i = 1; i < 11; i++) {
        const at = i * 0.45;
        const n = Math.min(4, Math.floor(at));
        const t = at - n;
        const [ax, ay] = spine[n];
        const [bx, by] = spine[n + 1];
        const [cx, cy] = [ax + (bx - ax) * t, ay + (by - ay) * t];
        const half = (w[n] + (w[n + 1] - w[n]) * t) * 0.5;
        b.stroke(
          [
            [cx - half * 0.7, cy - half * 0.1],
            [cx, cy + half * 0.4],
            [cx + half * 0.5, cy + half * 0.1],
          ],
          1.6,
          shadeOf(skin, 0.55),
          0.7
        );
      }
    },
  });
};

// ── Beards ──────────────────────────────────────────────────────────────────

function strands(f: Frame, layer: string, onto: Path, hair: string, lines: readonly Path[]): void {
  f.pen.on(layer).within(onto, (b) => {
    for (const points of lines) b.stroke(f.hp(points), 1.9 * f.sk.u, shadeOf(hair, 0.62), 0.6);
  });
}

function moustache(f: Frame, hair: string, spread = 1): void {
  f.pen.on('beard').solid(
    f.hp([
      [14.6, 24.6, 1],
      [8, 24.8],
      [1 - 3 * spread, 29.5],
      [-3 * spread, 35, 1],
      [7, 32.4],
      [14.6, 30, 1],
      [20.4, 31.4],
      [28 + spread, 33, 1],
      [26.4, 27.4],
      [20.4, 24.2],
    ]),
    hair,
    { shade: 1.6, line: 1.2 }
  );
}

const beard =
  (outline: Path, lines: readonly Path[], extra?: (f: Frame, hair: string) => void): Draw =>
  (f) => {
    const hair =
      f.part('hair') === 'bald'
        ? f.colour('hair')
        : mix(f.colour('hair'), shadeOf(f.colour('hair')), 0.12);
    if (!f.front || f.part('head') === 'dragon') return;
    const path = f.hp(outline);
    castOn(f, 'beard', f.hp(HEAD_FRONT), path, f.colour('skin'), 0, -3, 0.25);
    f.pen.on('beard').solid(path, hair);
    strands(f, 'beard', path, hair, lines);
    const mouth = f.hp([
      [9, 31],
      [14.4, 32.6],
      [20.4, 30.6],
      [17.6, 34.4],
      [12, 34.8],
    ]);
    f.pen.on('beard').flat(mouth, '#7a3440');
    moustache(f, hair);
    extra?.(f, hair);
  };

/** The line where a beard leaves the cheeks, shared by all of them. */
const JAW_TOP: Path = [
  [-31, 6],
  [-26, 14],
  [-14, 22],
  [0, 24],
  [14, 25],
  [26, 22],
  [33, 12],
  [37, 8],
];

export const shortBeard = beard(
  [...JAW_TOP, [38, 22], [28, 40], [13, 48], [-3, 46], [-20, 36], [-31, 20]],
  [
    [
      [-20, 26],
      [-12, 36],
      [-4, 42],
    ],
    [
      [2, 34],
      [6, 42],
      [10, 47],
    ],
    [
      [26, 28],
      [24, 36],
      [18, 44],
    ],
  ]
);

export const fullBeard = beard(
  [...JAW_TOP, [41, 26], [37, 48], [26, 66], [13, 78, 1], [6, 70], [-6, 64], [-22, 48], [-33, 26]],
  [
    [
      [-22, 26],
      [-15, 44],
      [-3, 60],
    ],
    [
      [-8, 34],
      [-2, 52],
      [8, 70],
    ],
    [
      [8, 38],
      [12, 54],
      [14, 72],
    ],
    [
      [27, 30],
      [28, 46],
      [20, 64],
    ],
  ]
);

export const braidedBeard = beard(
  [...JAW_TOP, [42, 24], [40, 44], [30, 60], [13, 66], [-6, 60], [-24, 46], [-34, 24]],
  [
    [
      [-22, 26],
      [-15, 42],
      [-3, 54],
    ],
    [
      [-6, 36],
      [0, 50],
      [8, 60],
    ],
    [
      [27, 30],
      [28, 44],
      [20, 56],
    ],
  ],
  (f, hair) => {
    for (const [x, length] of [
      [-3, 92],
      [27, 90],
    ] as const) {
      const braid: Path = [
        [x, 54],
        [x + (x < 0 ? -1 : 1), 72],
        [x, length],
      ];
      const path = tube(f.hp(braid), [13 * f.sk.u, 11 * f.sk.u, 7 * f.sk.u]);
      f.pen.solid(path, hair, { shade: 2.4 });
      for (const t of [62, 71])
        f.pen.stroke(
          f.hp([
            [x - 6, t - 3],
            [x, t + 3],
            [x + 6, t - 3],
          ]),
          1.7,
          shadeOf(hair, 0.65),
          0.85
        );
      f.pen.solid(
        f.hp([
          [x - 5, 79, 1],
          [x + 5, 79, 1],
          [x + 4.6, 86, 1],
          [x - 4.6, 86, 1],
        ]),
        f.colour('metal'),
        { shade: 1.4, line: 1.2 }
      );
    }
  }
);

export const goatee: Draw = (f) => {
  if (!f.front || f.part('head') === 'dragon') return;
  const hair = f.colour('hair');
  f.pen.on('beard').solid(
    f.hp([
      [5, 36],
      [14, 37.6],
      [23, 35],
      [22, 44],
      [15.4, 55, 1],
      [8, 45],
    ]),
    hair,
    { shade: 1.8 }
  );
  moustache(f, hair, 0.2);
};

export const longMoustache: Draw = (f) => {
  if (!f.front || f.part('head') === 'dragon') return;
  const hair = f.colour('hair');
  f.pen.on('beard');
  f.pen.solid(
    tube(
      f.hp([
        [12, 27],
        [2, 31],
        [-5, 42],
        [-3, 55],
      ]),
      [7, 7, 5, 1.6]
    ),
    hair,
    { shade: 1.6, line: 1.2 }
  );
  f.pen.solid(
    tube(
      f.hp([
        [17, 27],
        [27, 30],
        [32, 41],
        [30, 54],
      ]),
      [7, 6.4, 4.6, 1.6]
    ),
    hair,
    { shade: 1.6, line: 1.2 }
  );
};

// ── Marks ───────────────────────────────────────────────────────────────────

const onFace = (
  f: Frame,
  paint: (stroke: (points: Path, width: number, colour: string, alpha?: number) => void) => void
): void => {
  f.pen.on('marks').within(
    f.hp(
      f.front
        ? HEAD_FRONT
        : [
            [-60, -60],
            [60, -60],
            [60, 60],
            [-60, 60],
          ]
    ),
    (b) =>
      paint((points, width, colour, alpha = 0.8) =>
        b.stroke(f.hp(points), width * f.sk.u, colour, alpha)
      )
  );
};

export const freckles: Draw = (f) => {
  if (!f.front) return;
  const dark = mix(f.colour('skin'), '#8a3f1e', 0.6);
  for (const [x, y] of [
    [-10, 20],
    [-5, 22.4],
    [0, 20.4],
    [4.4, 23],
    [-7.6, 24.4],
    [24, 21],
    [28.4, 19.6],
    [26, 24],
    [31, 23],
  ]) {
    f.pen.on('marks').flat(
      f.hp([
        [x - 1, y],
        [x, y - 1],
        [x + 1, y],
        [x, y + 1],
      ]),
      dark,
      0.75
    );
  }
};

export const scar: Draw = (f) => {
  if (!f.front) return;
  const pale = mix(f.colour('skin'), '#ffe3da', 0.6);
  onFace(f, (stroke) => {
    stroke(
      [
        [-10, -16],
        [-5, 4],
        [-9, 25],
      ],
      5.4,
      mix(shadeOf(f.colour('skin'), 0.5), '#9c2f3a', 0.35),
      0.8
    );
    stroke(
      [
        [-10, -16],
        [-5, 4],
        [-9, 25],
      ],
      2.4,
      pale,
      1
    );
  });
};

export const warPaint: Draw = (f) => {
  if (!f.front) return;
  const paint = f.colour('gem');
  onFace(f, (stroke) => {
    stroke(
      [
        [-24, 14],
        [-10, 20],
        [4, 19],
      ],
      5,
      paint,
      0.85
    );
    stroke(
      [
        [-21, 21],
        [-9, 26],
        [2, 25],
      ],
      4,
      paint,
      0.85
    );
    stroke(
      [
        [24, 19],
        [31, 19],
        [38, 14],
      ],
      4.6,
      paint,
      0.85
    );
    stroke(
      [
        [25, 25],
        [31, 25],
        [37, 20],
      ],
      3.6,
      paint,
      0.85
    );
  });
};

/** Dark lines over the skull and brow, like veins in stone. */
export const stoneLines: Draw = (f) => {
  const dark = mix(f.colour('skin'), INK, 0.5);
  onFace(f, (stroke) => {
    if (f.front) {
      stroke(
        [
          [12, -42],
          [15, -28],
          [10, -18],
          [14, -10],
        ],
        3.4,
        dark
      );
      stroke(
        [
          [-12, -40],
          [-10, -26],
          [-19, -14],
          [-17, 0],
        ],
        3.6,
        dark
      );
      stroke(
        [
          [30, -30],
          [27, -20],
          [33, -10],
        ],
        3,
        dark
      );
      stroke(
        [
          [-28, 6],
          [-18, 14],
          [-19, 26],
        ],
        3.2,
        dark
      );
      stroke(
        [
          [37, 12],
          [31, 18],
          [32, 26],
        ],
        2.8,
        dark
      );
    } else {
      stroke(
        [
          [4, -40],
          [-2, -20],
          [6, 0],
          [0, 24],
        ],
        3.6,
        dark
      );
      stroke(
        [
          [24, -30],
          [16, -12],
          [22, 8],
        ],
        3.2,
        dark
      );
      stroke(
        [
          [-22, -28],
          [-16, -10],
          [-22, 6],
        ],
        3.2,
        dark
      );
    }
  });
};

export const cheekScales: Draw = (f) => {
  if (!f.front) return;
  const tone = lightOf(f.colour('gem'), 0.2);
  f.pen.on('marks');
  for (const [x, y] of [
    [-22, 14],
    [-16, 18],
    [-23, 21],
    [-17, 25],
    [-10, 28],
    [33, 16],
    [31, 23],
  ]) {
    f.pen.flat(
      f.hp([
        [x - 3, y - 1],
        [x, y - 3],
        [x + 3, y - 1],
        [x, y + 3.4],
      ]),
      tone,
      0.75
    );
  }
};
