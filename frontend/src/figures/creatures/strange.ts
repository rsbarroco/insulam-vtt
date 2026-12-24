// ============================================
// Bodies with no bones: oozes, elementals, spirits, plants, and things that
// were never alive
// ============================================

import { drive, held, STILL } from '../motion';
import { ellipse, jitter, tube, turning, type Brush, type Path } from '../pen';
import { armTurn } from './moves';
import {
  Clay,
  comb,
  eye,
  far,
  horn,
  INK,
  lightOf,
  lineOf,
  mix,
  shadeOf,
  spot,
  type Spot,
} from './clay';

const flat =
  (c: Clay) =>
  (points: Path): Path =>
    points.map(([x, y, corner]) => {
      const at = [c.ox + x * c.k, c.oy + y * c.k] as const;
      return corner ? [at[0], at[1], corner] : at;
    });
const spotOf = (c: Clay, x: number, y: number, u = 1): Spot =>
  spot(c.ox + x * c.k, c.oy + y * c.k, u * c.k);

/** A glow round a shape's middle, fading outwards. */
function halo(c: Clay, x: number, y: number, r: number, colour: string, strength = 0.5): void {
  const [cx, cy] = [c.ox + x * c.k, c.oy + y * c.k];
  c.pen.custom((b: Brush) => {
    for (let i = 5; i > 0; i--)
      b.fill(
        ellipse(cx, cy, (r * c.k * i) / 5, (r * c.k * i) / 5),
        colour,
        (strength * (6 - i)) / 14
      );
  });
}

export function drawOoze(c: Clay): void {
  const { pen, front, k } = c;
  const kind = c.part('kind', 'pudding');
  // A cube is drawn from its near corner, which is half its base before the middle.
  const q = flat(kind === 'cube' ? c.with({}, {}, 1, [c.ox, c.oy + 56 * k]) : c);
  const hide = c.colour('hide', '#7a8f3e');
  const mark = c.colour('mark', shadeOf(hide, 0.4));
  const pale = lightOf(hide, 0.65);
  if (kind === 'cube') {
    const T = 178;
    const left: Path = q([
      [-116, -58, 1],
      [0, 0, 1],
      [0, -T, 1],
      [-116, -58 - T, 1],
    ]);
    const right: Path = q([
      [0, 0, 1],
      [116, -58, 1],
      [116, -58 - T, 1],
      [0, -T, 1],
    ]);
    const top: Path = q([
      [0, -T, 1],
      [116, -58 - T, 1],
      [0, -116 - T, 1],
      [-116, -58 - T, 1],
    ]);
    const whole: Path = q([
      [-116, -58, 1],
      [0, 0, 1],
      [116, -58, 1],
      [116, -58 - T, 1],
      [0, -116 - T, 1],
      [-116, -58 - T, 1],
    ]);
    pen.solid(whole, hide, { alpha: 0.42, shade: 0 });
    // What it has not finished with yet.
    const bone = '#e9e0c8';
    const skull = q([
      [-34, -128],
      [-50, -140],
      [-48, -164],
      [-28, -174],
      [-8, -164],
      [-8, -144],
      [-20, -128],
    ]);
    pen.solid(skull, bone, { contour: false, alpha: 0.85 });
    for (const [x, r] of [
      [-37, 5],
      [-20, 5],
    ])
      pen.flat(q(ellipse(x, -150, r, r * 1.1)), '#4a4048', 0.85);
    pen.solid(
      tube(
        q([
          [20, -92],
          [44, -112],
          [62, -106],
        ]),
        [9 * k, 7 * k, 9 * k]
      ),
      bone,
      { contour: false, alpha: 0.8 }
    );
    pen.solid(
      q([
        [34, -202, 1],
        [42, -210],
        [62, -160, 1],
        [54, -156, 1],
      ]),
      '#c9d3dc',
      { contour: false, alpha: 0.75 }
    );
    pen.solid(
      tube(
        q([
          [-64, -86],
          [-46, -70],
        ]),
        [8 * k, 8 * k]
      ),
      bone,
      { contour: false, alpha: 0.75 }
    );
    pen.flat(left, hide, 0.3);
    pen.flat(right, shadeOf(hide, 0.4), 0.42);
    pen.flat(top, pale, 0.42);
    for (const [x, y, r] of [
      [-80, -120, 6],
      [-70, -190, 4],
      [30, -60, 5],
      [80, -150, 7],
      [90, -100, 4],
      [-20, -60, 4],
      [10, -230, 6],
    ])
      pen.flat(q(ellipse(x, y, r, r)), '#f4fff4', 0.55);
    for (const line of [
      [
        [-116, -58 - T],
        [-58, -29 - T],
        [0, -T],
      ],
      [
        [0, -T],
        [58, -29 - T],
        [116, -58 - T],
      ],
      [
        [0, -T],
        [0, -90],
        [0, 0],
      ],
    ] as Path[])
      pen.stroke(q(line), 6 * k, '#f4fff4', 0.75);
    pen.stroke(
      q([
        [-104, -84],
        [-104, -150],
        [-103, -216],
      ]),
      9 * k,
      '#ffffff',
      0.5
    );
    pen.stroke(
      q([
        [-90, -100],
        [-90, -130],
        [-90, -152],
      ]),
      5 * k,
      '#ffffff',
      0.45
    );
    return;
  }
  const tall = kind === 'jelly' ? 0.92 : kind === 'puddle' ? 0.55 : 1.12;
  const Y = (y: number) => (y < 0 ? y * tall : y);
  const body = q(
    (
      [
        [-118, 14],
        [-136, -8],
        [-112, -30],
        [-92, -40],
        [-84, -78],
        [-56, -112],
        [-14, -124],
        [20, -112],
        [44, -122],
        [70, -96],
        [78, -56],
        [108, -40],
        [136, -14],
        [122, 14],
        [82, 22],
        [50, 38],
        [8, 32],
        [-30, 42],
        [-72, 26],
      ] as Path
    ).map(([x, y]) => [x, Y(y)] as const)
  );
  pen.solid(body, hide, { shade: 14, light: 0.75, alpha: kind === 'jelly' ? 0.93 : 1 });
  // Arms that come out of it.
  if (kind !== 'puddle')
    for (const [pts, w] of [
      [
        [
          [-66, -84],
          [-104, -118],
          [-116, -156],
          [-98, -172],
        ],
        34,
      ],
      [
        [
          [64, -84],
          [100, -112],
          [118, -102],
          [134, -122],
        ],
        28,
      ],
    ] as Array<[Path, number]>) {
      const path = tube(q(pts.map(([x, y]) => [x, Y(y)] as const)), [
        w * k,
        w * 0.74 * k,
        w * 0.56 * k,
        w * 0.5 * k,
      ]);
      const [x, y] = [pts[0][0], Y(pts[0][1])];
      c.arm(x < 0, q([[x, y]])[0], () => pen.solid(path, hide, { shade: 6, light: 0.75 }), 0.6);
      pen.flat(q(ellipse(x * 0.86, y + 6, 18, 18)), hide);
    }
  pen.within(body, (b) => {
    b.fill(
      q([
        [-130, 20],
        [-60, 6],
        [0, 18],
        [70, 2],
        [130, 16],
        [120, 50],
        [-120, 50],
      ]),
      mark,
      0.4
    );
    for (const [x, y, r] of [
      [-46, -46, 13],
      [18, -62, 9],
      [52, -30, 14],
      [-8, -16, 8],
      [-86, -8, 9],
      [88, -8, 7],
      [-26, -86, 7],
    ]) {
      b.fill(q(ellipse(x, Y(y), r, r * 0.88)), mark, 0.55);
      b.fill(q(ellipse(x - r * 0.25, Y(y) - r * 0.25, r * 0.5, r * 0.4)), pale, 0.55);
    }
    b.fill(q(ellipse(-46, Y(-88), 24, 9, -0.55)), '#ffffff', 0.62);
    b.fill(q(ellipse(-68, Y(-60), 7, 5)), '#ffffff', 0.5);
  });
  if (kind === 'flesh' && front) {
    // What is left of a face, sliding down.
    const s = spotOf(c, 0, Y(-84), 1.1);
    for (const [x, y, w] of [
      [-18, 0, 12],
      [21, 5, 9],
    ] as const) {
      pen.flat(
        s.ps([
          [x - w, y - 6],
          [x, y - 12],
          [x + w, y - 5],
          [x + w * 0.8, y + 10],
          [x - w * 0.7, y + 13],
        ]),
        shadeOf(hide, 0.75),
        0.9
      );
      pen.flat(s.ps(ellipse(x, y + 1, w * 0.34, w * 0.34)), c.colour('eyes', '#f0d48a'));
    }
    pen.flat(
      s.ps([
        [-14, 28],
        [2, 21],
        [20, 29],
        [16, 56],
        [4, 64],
        [-9, 54],
      ]),
      shadeOf(hide, 0.8),
      0.95
    );
  }
  if (front && kind !== 'puddle' && kind !== 'flesh')
    pen.stroke(
      q([
        [-30, Y(-36)],
        [8, Y(-26)],
        [46, Y(-44)],
      ]),
      5 * k,
      shadeOf(hide, 0.6),
      0.45
    );
  for (const [x, y, r] of [
    [-150, 14, 6],
    [146, 12, 5],
    [-94, 38, 5],
    [104, 34, 6],
  ])
    pen.solid(q(ellipse(x, y, r * 1.4, r)), hide, { shade: 1.4 });
}

// ── Elementals ──────────────────────────────────────────────────────────────

/** A two-part face of light, for things without heads. */
function glare(
  c: Clay,
  x: number,
  y: number,
  u: number,
  colour: string,
  mouth: string | null
): void {
  if (!c.front) return;
  const s = spotOf(c, x, y, u);
  eye(c.pen, s, -14, 0, 9, 7, { iris: colour, kind: 'glow', scowl: 9 });
  eye(c.pen, s, 17, -1, 7.4, 6.6, { iris: colour, kind: 'glow', scowl: 9, inner: -1 });
  if (mouth)
    c.pen.flat(
      s.ps([
        [-14, 20],
        [0, 16],
        [16, 18],
        [22, 15, 1],
        [16, 30],
        [2, 34],
        [-10, 30],
      ]),
      mouth,
      0.95
    );
}

export function drawElemental(c: Clay): void {
  const kind = c.part('kind', 'fire');
  const { pen, front, k } = c;
  const q = flat(c);
  if (kind === 'fire') {
    const tones = [
      c.colour('mark', '#c8361e'),
      c.colour('hide', '#ef7a26'),
      c.colour('belly', '#fbc04a'),
      '#fff0b0',
    ];
    halo(c, 0, -130, 190, tones[1], 0.35);
    const flame = (s: number, dy: number): Path =>
      q(
        (
          [
            [-46, 16],
            [-70, -10],
            [-62, -48],
            [-84, -76],
            [-104, -122, 1],
            [-76, -112],
            [-66, -140],
            [-88, -186, 1],
            [-50, -166],
            [-42, -210],
            [-52, -256, 1],
            [-16, -222],
            [4, -286, 1],
            [22, -226],
            [56, -250, 1],
            [48, -196],
            [82, -190, 1],
            [66, -146],
            [104, -134, 1],
            [78, -88],
            [92, -56, 1],
            [68, -40],
            [72, -8],
            [44, 18],
            [0, 26],
          ] as Path
        ).map(([x, y, corner]) => (corner ? [x * s, y * s + dy, corner] : [x * s, y * s + dy]))
      );
    for (const side of [-1, 1]) {
      const armP: Path =
        side < 0
          ? [
              [-50, -150],
              [-94, -128],
              [-124, -146],
              [-142, -190, 1],
              [-116, -172],
              [-108, -204, 1],
              [-96, -164],
              [-58, -180],
            ]
          : [
              [54, -146],
              [96, -116],
              [132, -130],
              [152, -172, 1],
              [126, -156],
              [120, -188, 1],
              [104, -148],
              [62, -172],
            ];
      c.arm(
        side < 0,
        q([[side * 52, -164]])[0],
        () => pen.solid(q(armP), side < 0 ? tones[1] : tones[0], { shade: 6, light: 0.8 }),
        0.7
      );
    }
    pen.solid(flame(1, 0), tones[0], { shade: 0, light: 0 });
    pen.solid(flame(0.82, 6), tones[1], { shade: 0, contour: false, line: 0 });
    pen.solid(flame(0.6, 10), tones[2], { shade: 0, contour: false, line: 0 });
    pen.flat(flame(0.34, 12), tones[3], 0.9);
    if (front) {
      const s = spotOf(c, 6, -150, 1.25);
      for (const [x, w, inner] of [
        [-15, 11, 1],
        [18, 9, -1],
      ] as const)
        pen.flat(
          s.ps([
            [x - w, inner > 0 ? -7 : 2],
            [x, -4],
            [x + w, inner > 0 ? 2 : -8],
            [x + w * 0.4, 8],
            [x - w * 0.5, 7],
          ]),
          '#4a1410'
        );
      pen.flat(
        s.ps([
          [-14, 20],
          [0, 17],
          [18, 18],
          [13, 33],
          [2, 38],
          [-8, 32],
        ]),
        '#4a1410'
      );
    }
    for (const [x, y, r] of [
      [-120, -230, 5],
      [116, -222, 4],
      [-134, -92, 4],
      [130, -70, 5],
      [36, -300, 4],
      [-70, -286, 3.4],
    ])
      pen.solid(
        q([
          [x, y - r * 2, 1],
          [x + r, y],
          [x, y + r],
          [x - r, y],
        ]),
        tones[2],
        { shade: 0 }
      );
    return;
  }
  if (kind === 'water') {
    const hide = c.colour('hide', '#4a97bd');
    const foam = '#e8f6fb';
    pen.solid(q(ellipse(0, 6, 128, 44)), hide, { shade: 8, alpha: 0.92 });
    for (const s of [0.96, 0.7])
      pen.stroke(
        q([
          [-120 * s, 8],
          [-50 * s, 6 + 34 * s],
          [40 * s, 8 + 36 * s],
          [122 * s, 6],
        ]),
        5 * k,
        foam,
        0.8
      );
    const wave = q([
      [-74, 8],
      [-96, -40],
      [-92, -110],
      [-64, -176],
      [-14, -222],
      [46, -230],
      [92, -200],
      [106, -160],
      [84, -168],
      [66, -160],
      [82, -132],
      [66, -100],
      [72, -48],
      [86, 4],
      [30, 24],
      [-30, 24],
    ]);
    pen.solid(
      tube(
        q([
          [60, -140],
          [108, -126],
          [132, -150],
          [152, -134],
        ]),
        [38 * k, 30 * k, 26 * k, 14 * k]
      ),
      far(hide),
      { shade: 6 }
    );
    pen.solid(wave, hide, { shade: 14, light: 0.85, alpha: 0.96 });
    pen.within(wave, (b) => {
      for (const l of [
        [
          [-60, 0],
          [-70, -80],
          [-40, -160],
          [30, -206],
        ],
        [
          [-30, 6],
          [-40, -70],
          [-10, -140],
          [50, -186],
        ],
        [
          [4, 10],
          [0, -50],
          [20, -104],
          [60, -140],
        ],
        [
          [40, 8],
          [34, -30],
          [46, -70],
        ],
      ] as Path[])
        b.stroke(q(l), 7 * k, lightOf(hide, 0.6), 0.6);
      b.stroke(
        q([
          [-90, -30],
          [-86, -110],
          [-54, -172],
        ]),
        13 * k,
        shadeOf(hide, 0.4),
        0.35
      );
    });
    pen.solid(
      q([
        [92, -200],
        [108, -190],
        [122, -164],
        [112, -150],
        [104, -162],
        [94, -150],
        [88, -166],
        [74, -156],
        [70, -174],
        [52, -172],
        [58, -192],
        [38, -200],
        [56, -214],
      ]),
      foam,
      { shade: 3 }
    );
    pen.solid(
      tube(
        q([
          [-70, -118],
          [-112, -96],
          [-126, -122],
          [-154, -118],
        ]),
        [42 * k, 32 * k, 28 * k, 12 * k]
      ),
      hide,
      { shade: 6, light: 0.85 }
    );
    glare(c, 14, -132, 1.25, '#f2fdff', '#1f4f6e');
    for (const [x, y, r] of [
      [-126, -164, 6],
      [140, -178, 5],
      [-108, -200, 4],
      [118, -220, 5],
      [-142, -70, 4],
    ])
      pen.solid(
        q([
          [x, y - r * 1.8],
          [x + r, y + 1],
          [x, y + r],
          [x - r, y + 1],
        ]),
        hide,
        { shade: 1.2, light: 0.9 }
      );
    return;
  }
  if (kind === 'air') {
    const hide = c.colour('hide', '#c9d6dd');
    const pale = '#f7fbfc';
    const alpha = c.part('veil', 'thick') === 'faint' ? 0.4 : 0.72;
    const rings: Array<[number, number, number]> = [
      [8, 30, 12],
      [-14, 44, 16],
      [-42, 58, 20],
      [-76, 74, 25],
      [-116, 92, 30],
      [-160, 110, 34],
      [-206, 122, 34],
    ];
    for (const [y, rx, ry] of rings)
      pen.solid(q(ellipse(Math.sin(y / 26) * 12, y, rx, ry)), mix(hide, '#8fa3b5', 0.1), {
        shade: 9,
        alpha,
        light: 0.9,
      });
    rings.forEach(([y, rx, ry], i) => {
      const x = Math.sin(y / 26) * 12;
      pen.stroke(
        q([
          [x - rx * 0.92, y - ry * 0.1],
          [x - rx * 0.3, y + ry * 0.84],
          [x + rx * 0.5, y + ry * 0.74],
          [x + rx * 0.98, y - ry * 0.1],
        ]),
        7 * k,
        i % 2 ? pale : lineOf(hide),
        i % 2 ? 0.95 : 0.35
      );
    });
    pen.solid(
      tube(
        q([
          [-100, -190],
          [-140, -156],
          [-134, -118],
          [-112, -124],
        ]),
        [26 * k, 22 * k, 13 * k, 3]
      ),
      hide,
      { shade: 5, light: 0.9 }
    );
    pen.solid(
      tube(
        q([
          [106, -192],
          [146, -170],
          [148, -128],
          [124, -126],
        ]),
        [24 * k, 20 * k, 12 * k, 3]
      ),
      hide,
      { shade: 5, light: 0.9 }
    );
    pen.solid(
      q([
        [-70, -226],
        [-44, -262],
        [-10, -254],
        [16, -288, 1],
        [30, -256],
        [62, -262],
        [84, -226],
        [40, -212],
        [-30, -212],
      ]),
      hide,
      { shade: 6, light: 0.9 }
    );
    glare(c, 8, -180, 1.3, c.colour('eyes', '#4f8fc0'), '#5b7184');
    return;
  }
  // Earth: boulders held together, with crystals.
  const stone = c.colour('hide', '#8b7a66');
  const gem = c.colour('mark', '#5fae7d');
  const rock = (points: Path, tone = stone, cracks: Path[] = []) => {
    const path = q(points);
    pen.solid(path, tone, { shade: 9 });
    pen.within(path, (b) => cracks.forEach((l) => b.stroke(q(l), 3.6 * k, lineOf(tone), 0.6)));
  };
  rock(
    [
      [28, -66, 1],
      [70, -70, 1],
      [84, -20, 1],
      [98, -4, 1],
      [72, 6, 1],
      [26, 0, 1],
    ],
    far(stone)
  );
  c.arm(false, q([[86, -190]])[0], () => {
  rock(
    [
      [70, -200, 1],
      [104, -206, 1],
      [130, -168, 1],
      [122, -124, 1],
      [92, -120, 1],
      [72, -152, 1],
    ],
    far(stone)
  );
  rock(
    [
      [98, -122, 1],
      [126, -126, 1],
      [148, -84, 1],
      [138, -50, 1],
      [104, -52, 1],
      [92, -86, 1],
    ],
    far(stone)
  );
  }, 0.8);
  rock(
    [
      [-74, -64, 1],
      [-26, -70, 1],
      [-14, -18, 1],
      [-6, 6, 1],
      [-42, 18, 1],
      [-88, 8, 1],
      [-84, -26, 1],
    ],
    stone,
    [
      [
        [-60, -50],
        [-50, -20],
        [-62, 0],
      ],
    ]
  );
  rock(
    [
      [-92, -188, 1],
      [-56, -232, 1],
      [16, -240, 1],
      [78, -222, 1],
      [98, -170, 1],
      [70, -98, 1],
      [30, -52, 1],
      [-44, -52, 1],
      [-80, -104, 1],
    ],
    stone,
    [
      [
        [-60, -200],
        [-36, -160],
        [-50, -120],
        [-30, -80],
      ],
      [
        [60, -200],
        [44, -170],
        [56, -140],
      ],
      [
        [-30, -160],
        [0, -150],
        [12, -110],
      ],
    ]
  );
  rock(
    [
      [-24, -282, 1],
      [20, -292, 1],
      [52, -268, 1],
      [54, -228, 1],
      [24, -204, 1],
      [-16, -210, 1],
      [-32, -244, 1],
    ],
    lightOf(stone, 0.08),
    [
      [
        [20, -290],
        [14, -270],
        [24, -258],
      ],
    ]
  );
  c.arm(true, q([[-88, -180]])[0], () => {
  rock(
    [
      [-88, -196, 1],
      [-124, -190, 1],
      [-146, -146, 1],
      [-130, -108, 1],
      [-98, -110, 1],
      [-78, -146, 1],
    ],
    stone,
    [
      [
        [-120, -170],
        [-108, -146],
        [-116, -124],
      ],
    ]
  );
  rock(
    [
      [-104, -112, 1],
      [-138, -106, 1],
      [-158, -62, 1],
      [-150, -22, 1],
      [-108, -20, 1],
      [-90, -60, 1],
    ],
    stone,
    [
      [
        [-134, -80],
        [-124, -60],
        [-132, -36],
      ],
    ]
  );
  }, 0.8);
  for (const [x, y, l] of [
    [-70, -226, 34],
    [-50, -236, 24],
    [66, -224, 30],
    [-112, -190, 22],
  ]) {
    const s = spotOf(c, x, y);
    pen.solid(
      s.ps([
        [-9, 6, 1],
        [-11, -l * 0.6, 1],
        [-3, -l, 1],
        [7, -l * 0.55, 1],
        [8, 6, 1],
      ]),
      gem,
      { shade: 3, light: 0.9 }
    );
  }
  if (front) {
    const s = spotOf(c, 14, -246, 1);
    pen.flat(
      s.ps([
        [-26, -10],
        [30, -14],
        [30, 6],
        [-24, 10],
      ]),
      mix(INK, stone, 0.25),
      0.85
    );
    eye(pen, s, -10, -2, 7, 5, { iris: lightOf(gem, 0.3), kind: 'glow', scowl: 6 });
    eye(pen, s, 17, -4, 6, 5, { iris: lightOf(gem, 0.3), kind: 'glow', scowl: 6, inner: -1 });
    pen.stroke(
      s.ps([
        [-14, 22],
        [6, 25],
        [28, 18],
      ]),
      5 * k,
      lineOf(stone),
      0.9
    );
  }
}

// ── Spirits ─────────────────────────────────────────────────────────────────

export function drawSpirit(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const kind = c.part('kind', 'ghost');
  const hide = c.colour('hide', '#b9d3dc');
  const glow = c.colour('eyes', '#7fe0f0');
  if (kind === 'light') {
    halo(c, 0, -150, 150, hide, 0.8);
    for (const [r, tone] of [
      [34, hide],
      [23, lightOf(hide, 0.5)],
      [12, '#ffffff'],
    ] as const)
      pen.solid(q(ellipse(0, -150, r, r)), tone, {
        shade: 0,
        line: r === 34 ? 1.5 : 0,
        contour: r === 34,
      });
    for (const [a, l] of [
      [-2.2, 66],
      [-1.2, 58],
      [-0.2, 60],
      [0.9, 54],
      [2.1, 62],
      [3.1, 54],
    ] as const) {
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      pen.solid(
        tube(
          q([
            [dx * 36, -150 + dy * 36],
            [dx * l * 0.9 - dy * 9, -150 + dy * l * 0.9 + dx * 9],
            [dx * l * 1.2, -150 + dy * l * 1.2],
          ]),
          [12 * k, 8 * k, 2]
        ),
        lightOf(hide, 0.3),
        { shade: 0, alpha: 0.9 }
      );
    }
    for (const [x, y, r] of [
      [-52, -84, 6],
      [44, -76, 5],
      [14, -54, 4],
      [70, -206, 4],
      [-70, -200, 5],
    ])
      pen.solid(q(ellipse(x, y, r, r)), lightOf(hide, 0.5), { shade: 0 });
    return;
  }
  const alpha = kind === 'shadow' ? 0.94 : 0.9;
  const cloak = c.colour('cloak', kind === 'ghost' ? hide : shadeOf(hide, 0.4));
  const dark = mix(INK, cloak, kind === 'ghost' ? 0.35 : 0.14);
  const s = spotOf(c, front ? 8 : 0, -236, 1.02);
  if (kind === 'wraith' || kind === 'specter') halo(c, 0, -150, 140, glow, 0.16);
  // Trailing robe, torn at the hem and never touching the ground.
  const robe = q([
    [-34, -214],
    [-62, -190],
    [-78, -130],
    [-90, -80],
    [-104, -28, 1],
    [-76, -52],
    [-62, 0, 1],
    [-42, -40],
    [-16, 14, 1],
    [2, -34],
    [28, 2, 1],
    [40, -44],
    [72, -14, 1],
    [70, -66],
    [100, -44, 1],
    [82, -100],
    [74, -150],
    [60, -192],
    [32, -214],
  ]);
  const sleeve = (side: 1 | -1): Path =>
    side < 0
      ? q([
          [-54, -196],
          [-86, -170],
          [-118, -150],
          [-142, -158, 1],
          [-134, -128],
          [-140, -98, 1],
          [-116, -106],
          [-104, -78, 1],
          [-84, -120],
          [-52, -146],
        ])
      : q([
          [52, -194],
          [84, -164],
          [112, -156],
          [140, -172, 1],
          [134, -138],
          [146, -112, 1],
          [120, -116],
          [114, -88, 1],
          [88, -124],
          [54, -144],
        ]);
  const limb = (side: 1 | -1, draw: () => void) =>
    c.arm(side < 0, q([[side * 54, -152]])[0], draw, 0.7);
  const hands = (side: 1 | -1) => {
    const [x, y] = side < 0 ? [-138, -138] : [138, -148];
    const bone = kind === 'shadow' ? cloak : lightOf(hide, 0.25);
    for (const [dx, dy] of [
      [14, 12],
      [18, 2],
      [16, -8],
    ])
      pen.solid(
        tube(
          q([
            [x, y],
            [x + side * dx * 0.8, y + dy * 0.7],
            [x + side * dx * 1.6, y + dy * 1.5 + 4],
          ]),
          [7 * k, 5.4 * k, 2]
        ),
        bone,
        { shade: 1, alpha }
      );
  };
  limb(1, () => {
    hands(1);
    pen.solid(sleeve(1), far(cloak), { shade: 7, alpha });
  });
  pen.solid(robe, cloak, { shade: 12, alpha, light: 0.7 });
  pen.within(robe, (b) => {
    for (const l of [
      [
        [-60, -180],
        [-70, -110],
        [-84, -40],
      ],
      [
        [-30, -180],
        [-30, -90],
        [-20, 0],
      ],
      [
        [20, -170],
        [26, -90],
        [30, -10],
      ],
      [
        [50, -170],
        [62, -110],
        [76, -50],
      ],
    ] as Path[])
      b.stroke(q(l), 6 * k, shadeOf(cloak, 0.6), 0.5);
    b.fill(
      q([
        [-110, -40],
        [0, -70],
        [104, -50],
        [90, 30],
        [-100, 30],
      ]),
      lightOf(hide, 0.4),
      kind === 'shadow' ? 0 : 0.34
    );
  });
  limb(-1, () => {
    hands(-1);
    pen.solid(sleeve(-1), cloak, { shade: 7, alpha, light: 0.7 });
  });
  if (kind === 'ghost' || kind === 'specter') {
    // A face still its own, with hair adrift.
    const hair = kind === 'ghost' ? lightOf(hide, 0.35) : shadeOf(hide, 0.35);
    pen.solid(
      s.ps([
        [-10, -44],
        [-40, -36],
        [-50, -4],
        [-66, 22, 1],
        [-46, 18],
        [-48, 44, 1],
        [-28, 24],
        [-14, 40],
        [20, 40],
        [38, 22],
        [58, 30, 1],
        [46, 4],
        [44, -22],
        [22, -44],
      ]),
      hair,
      { shade: 6, alpha }
    );
    if (!front) {
      for (const l of [
        [
          [4, -42],
          [-14, -10],
          [-34, 24],
        ],
        [
          [6, -42],
          [4, 0],
          [0, 34],
        ],
        [
          [8, -42],
          [26, -8],
          [36, 18],
        ],
      ] as Path[])
        pen.stroke(s.ps(l), 2.6 * k, lineOf(hair), 0.5);
      return;
    }
    pen.solid(
      s.ps(
        front
          ? [
              [-4, -38],
              [20, -34],
              [33, -14],
              [33, 12],
              [22, 34],
              [8, 40],
              [-12, 32],
              [-27, 14],
              [-31, -10],
              [-20, -32],
            ]
          : [
              [0, -40],
              [24, -34],
              [34, -10],
              [28, 20],
              [4, 34],
              [-22, 26],
              [-34, 0],
              [-24, -30],
            ]
      ),
      front ? hide : hair,
      { shade: 6, alpha: 0.96 }
    );
    if (front) {
      pen.solid(
        s.ps([
          [-31, -8],
          [-26, -34],
          [4, -44],
          [30, -32],
          [35, -10],
          [20, -24],
          [-6, -26],
          [-24, -10],
        ]),
        hair,
        { shade: 3 }
      );
      for (const [x, w] of [
        [-3, 9],
        [23, 7],
      ] as const) {
        pen.flat(s.ps(ellipse(x, 2, w, 11)), dark, 0.9);
        pen.flat(s.ps(ellipse(x + 1, 3, w * 0.4, 4)), glow);
      }
      pen.flat(
        s.ps(
          kind === 'ghost'
            ? ellipse(13, 24, 6, 9)
            : [
                [0, 18],
                [12, 16],
                [26, 18],
                [22, 34],
                [12, 40],
                [3, 34],
              ]
        ),
        dark,
        0.9
      );
    }
    return;
  }
  // A hood with nothing in it but two lights.
  const hood = s.ps(
    front
      ? [
          [-2, -54, 1],
          [26, -44],
          [42, -14],
          [42, 20],
          [30, 44],
          [0, 52],
          [-32, 42],
          [-44, 14],
          [-42, -18],
          [-26, -44],
        ]
      : [
          [2, -56, 1],
          [28, -42],
          [42, -8],
          [38, 28],
          [18, 48],
          [-16, 48],
          [-38, 26],
          [-42, -10],
          [-26, -44],
        ]
  );
  pen.solid(hood, cloak, { shade: 9, alpha: 0.98, light: 0.7 });
  if (front) {
    pen.solid(
      s.ps([
        [8, -36],
        [30, -22],
        [35, 6],
        [28, 32],
        [10, 42],
        [-14, 34],
        [-24, 8],
        [-18, -20],
      ]),
      mix(INK, cloak, 0.1),
      { shade: 0, contour: false }
    );
    eye(pen, s, -4, 2, 7, 5.6, { iris: glow, kind: 'glow', scowl: 7 });
    eye(pen, s, 21, 1, 5.8, 5.2, { iris: glow, kind: 'glow', scowl: 7, inner: -1 });
    if (kind === 'wraith')
      pen.flat(
        s.ps([
          [0, 20],
          [10, 18],
          [20, 20],
          [16, 34],
          [6, 35],
        ]),
        glow,
        0.4
      );
  } else
    pen.stroke(
      s.ps([
        [2, -52],
        [4, -10],
        [0, 40],
      ]),
      4 * k,
      lineOf(cloak),
      0.55
    );
  if (c.part('crown', 'none') === 'crown')
    pen.solid(
      s.ps([
        [-34, -26, 1],
        [-38, -56, 1],
        [-20, -42, 1],
        [-6, -66, 1],
        [10, -44, 1],
        [30, -58, 1],
        [32, -28, 1],
        [0, -20],
      ]),
      '#c9a24a',
      { shade: 3 }
    );
}

// ── Plants ──────────────────────────────────────────────────────────────────

const LEAF: Path = [
  [-1, 0, 1],
  [-0.4, -0.5],
  [0.4, -0.46],
  [1, 0, 1],
  [0.4, 0.4],
  [-0.4, 0.42],
];

function foliage(
  c: Clay,
  clumps: ReadonlyArray<readonly [number, number, number]>,
  colour: string,
  seed: number
): void {
  const { pen, k } = c;
  const q = flat(c);
  const shapes = clumps.map(([x, y, r], n) =>
    q(
      Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2;
        const d = r * (i % 2 ? 0.88 : 1.07 + jitter(i + n * 9 + seed) * 0.1);
        return [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.88] as const;
      })
    )
  );
  pen.mass(shapes, colour, { shade: 9 });
  pen.withinAny(shapes, (b) => {
    clumps.forEach(([x, y, r], n) => {
      for (let i = 0; i < Math.round(r / 5); i++) {
        const [dx, dy, a, l] = [
          (jitter(i + n * 13 + seed) - 0.5) * 1.6 * r,
          (jitter(i + n * 17 + seed + 5) - 0.5) * 1.4 * r,
          jitter(i + n) * 6,
          7 + jitter(i + 3) * 5,
        ];
        const [cs, sn] = [Math.cos(a) * l * k, Math.sin(a) * l * k];
        const [px, py] = q([[x + dx, y + dy]])[0];
        const lit = dx + dy < 0;
        b.fill(
          LEAF.map(([lx, ly, corner]) =>
            corner
              ? [px + lx * cs - ly * sn, py + lx * sn + ly * cs, corner]
              : [px + lx * cs - ly * sn, py + lx * sn + ly * cs]
          ),
          lit ? lightOf(colour, 0.4) : shadeOf(colour, 0.5),
          0.6
        );
      }
    });
  });
}

export function drawPlant(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const kind = c.part('kind', 'tree');
  const hide = c.colour('hide', kind === 'mushroom' ? '#8a5f9c' : '#6b4f38');
  const leaf = c.colour('leaf', '#5b8a3c');
  const eyes = c.colour('eyes', '#f0c63c');
  if (kind === 'mushroom') {
    const stem = c.colour('belly', '#e4d8bf');
    for (const [x, y, s] of [
      [-66, 6, 0.42],
      [70, -2, 0.5],
    ]) {
      const m = (points: Path) => q(points.map(([px, py]) => [x + px * s, y + py * s] as const));
      pen.solid(
        m([
          [-26, 0],
          [-20, -70],
          [20, -70],
          [28, 0],
          [0, 8],
        ]),
        stem,
        { shade: 4 }
      );
      pen.solid(
        m([
          [-74, -62],
          [-56, -112],
          [0, -138],
          [56, -112],
          [74, -62],
          [30, -50],
          [-30, -50],
        ]),
        hide,
        { shade: 5 }
      );
    }
    if (c.part('arms', 'none') === 'feelers')
      for (const [l, near] of [
        [
          [
            [30, -90],
            [84, -96],
            [106, -140],
            [92, -164],
          ],
          false,
        ],
        [
          [
            [-30, -80],
            [-84, -84],
            [-112, -126],
            [-98, -152],
          ],
          true,
        ],
        [
          [
            [26, -60],
            [76, -50],
            [118, -66],
            [128, -96],
          ],
          false,
        ],
        [
          [
            [-28, -44],
            [-70, -30],
            [-116, -42],
            [-126, -74],
          ],
          true,
        ],
      ] as Array<[Path, boolean]>)
        pen.solid(
          tube(q(l), [17 * k, 14 * k, 10 * k, 5 * k]),
          near ? mix(stem, hide, 0.35) : far(mix(stem, hide, 0.35)),
          { shade: 3 }
        );
    const trunk = q([
      [-42, 14],
      [-34, -40],
      [-30, -110],
      [30, -112],
      [36, -40],
      [46, 12],
      [20, 24],
      [-22, 26],
    ]);
    pen.solid(trunk, stem, { shade: 9 });
    pen.within(trunk, (b) => {
      for (const x of [-24, -8, 10, 26])
        b.stroke(
          q([
            [x, -112],
            [x * 1.1, -50],
            [x * 1.3, 14],
          ]),
          3 * k,
          shadeOf(stem, 0.45),
          0.5
        );
    });
    pen.solid(
      q([
        [-92, -108],
        [0, -84],
        [94, -110],
        [70, -92],
        [0, -72],
        [-70, -90],
      ]),
      shadeOf(stem, 0.35),
      { shade: 0 }
    );
    const cap = q([
      [-98, -106],
      [-92, -150],
      [-58, -196],
      [0, -216],
      [58, -198],
      [94, -152],
      [100, -108],
      [52, -92],
      [0, -86],
      [-50, -90],
    ]);
    pen.solid(cap, hide, { shade: 13 });
    pen.within(cap, (b) => {
      for (const [x, y, r] of [
        [-52, -146, 15],
        [-6, -180, 17],
        [44, -158, 13],
        [10, -124, 12],
        [-24, -112, 8],
        [72, -122, 10],
        [-78, -114, 9],
      ])
        b.fill(q(ellipse(x, y, r, r * 0.74)), c.colour('mark', '#e9c3d8'), 0.92);
    });
    if (c.part('mouth', 'none') === 'open' && front) {
      pen.solid(
        q([
          [-16, -62],
          [4, -74],
          [24, -62],
          [22, -26],
          [4, -14],
          [-12, -28],
        ]),
        '#4a1f36',
        { shade: 0, contour: false }
      );
      pen.stroke(
        q([
          [-14, -66],
          [4, -80],
          [26, -64],
        ]),
        4 * k,
        lineOf(stem),
        0.8
      );
    }
    return;
  }
  if (kind === 'mound') {
    const armP = (side: 1 | -1) =>
      tube(
        q(
          side < 0
            ? [
                [-54, -156],
                [-108, -120],
                [-124, -64],
                [-116, -18],
              ]
            : [
                [56, -156],
                [108, -126],
                [126, -74],
                [120, -32],
              ]
        ),
        [58 * k, 54 * k, 48 * k, 38 * k]
      );
    const legs = [
      tube(
        q([
          [-34, -70],
          [-46, -30],
          [-48, 6],
        ]),
        [62 * k, 56 * k, 62 * k]
      ),
      tube(
        q([
          [36, -72],
          [48, -36],
          [52, -4],
        ]),
        [62 * k, 56 * k, 60 * k]
      ),
    ];
    const step = (side: 1 | -1, path: Path) =>
      c.legPath(side < 0 ? 0 : 0.5, [0, 0, side < 0 ? -6 : 4], 70, path, -side, 20);
    const swung = (side: 1 | -1): Path => {
      const [x, y] = q([[side * 55, -156]])[0];
      const angle = c.pose === STILL ? 0 : armTurn(c.pose, side < 0) * 0.8;
      const turn = turning(angle, x, y);
      return armP(side).map(([px, py]) => turn(px, py));
    };
    c.mass([step(1, legs[1]), swung(1)], far(leaf), { shade: 8 });
    const heap = q([
      [-92, -120],
      [-88, -178],
      [-48, -226],
      [4, -250],
      [54, -228],
      [92, -182],
      [90, -118],
      [62, -56],
      [0, -40],
      [-62, -54],
    ]);
    const shapes = [heap, step(-1, legs[0]), swung(-1)];
    pen.mass(shapes, leaf, { shade: 12 });
    pen.withinAny(shapes, (b) => {
      for (let i = 0; i < 46; i++) {
        const [x, y] = [-120 + jitter(i) * 216, -236 + jitter(i + 50) * 240];
        b.stroke(
          q([
            [x, y],
            [x + 4 - jitter(i + 8) * 9, y + 14],
            [x + 9 - jitter(i + 4) * 18, y + 30],
          ]),
          5.4 * k,
          jitter(i + 3) > 0.55 ? lightOf(leaf, 0.36) : shadeOf(leaf, 0.55),
          0.7,
          'end'
        );
      }
    });
    for (const l of [
      [
        [-80, -190],
        [-20, -160],
        [40, -176],
        [84, -150],
      ],
      [
        [-74, -110],
        [-10, -92],
        [66, -110],
      ],
    ] as Path[])
      pen.solid(
        tube(
          q(l),
          l.map(() => 9 * k)
        ),
        hide,
        { shade: 2, contour: false }
      );
    for (const [x, y] of [
      [-120, -16],
      [-106, -8],
      [118, -30],
      [106, -22],
    ])
      c.arm(
        x < 0,
        q([[x < 0 ? -55 : 55, -156]])[0],
        () =>
          pen.solid(
            tube(
              q([
                [x, y - 8],
                [x - 5, y + 10],
                [x + 2, y + 24],
              ]),
              [11 * k, 8 * k, 2]
            ),
            hide,
            { shade: 1.4 }
          ),
        0.8
      );
    if (front) {
      pen.flat(
        q([
          [-34, -206],
          [8, -214],
          [52, -204],
          [46, -178],
          [8, -170],
          [-28, -180],
        ]),
        mix(INK, leaf, 0.2),
        0.92
      );
      const s = spotOf(c, 6, -192, 1.1);
      eye(pen, s, -14, 0, 8, 6, { iris: eyes, kind: 'glow', scowl: 5 });
      eye(pen, s, 18, -1, 7, 6, { iris: eyes, kind: 'glow', scowl: 5, inner: -1 });
    }
    return;
  }
  if (kind === 'shrub') {
    for (const [l, w, near] of [
      [
        [
          [10, -20],
          [26, -6],
          [48, 6],
        ],
        13,
        false,
      ],
      [
        [
          [-10, -22],
          [-26, -2],
          [-50, 8],
        ],
        14,
        true,
      ],
      [
        [
          [2, -20],
          [8, 6],
          [-4, 20],
        ],
        13,
        true,
      ],
    ] as Array<[Path, number, boolean]>)
      pen.solid(tube(q(l), [w * k, w * 0.8 * k, 3]), near ? hide : far(hide), { shade: 2 });
    for (const l of [
      [
        [-40, -80],
        [-90, -104],
        [-114, -140],
      ],
      [
        [46, -84],
        [92, -112],
        [112, -152],
      ],
    ] as Path[]) {
      pen.solid(tube(q(l), [13 * k, 9 * k, 4 * k]), hide, { shade: 2 });
      foliage(c, [[l[2][0], l[2][1], 20]], leaf, 6);
    }
    foliage(
      c,
      [
        [-46, -62, 44],
        [48, -66, 42],
        [0, -108, 54],
        [0, -52, 52],
      ],
      leaf,
      2
    );
    if (front) {
      pen.flat(
        q([
          [-32, -96],
          [6, -104],
          [44, -96],
          [38, -56],
          [6, -44],
          [-24, -56],
        ]),
        mix(INK, leaf, 0.22),
        0.88
      );
      const s = spotOf(c, 6, -80, 1.05);
      eye(pen, s, -14, 0, 8, 7, { iris: eyes, kind: 'glow' });
      eye(pen, s, 18, -1, 7, 6.6, { iris: eyes, kind: 'glow' });
      pen.stroke(
        s.ps([
          [-10, 18],
          [4, 23],
          [20, 16],
        ]),
        3 * k,
        eyes,
        0.8
      );
    }
    return;
  }
  // Trees that walk: a trunk for a body, boughs for arms, roots for feet.
  const old = kind === 'treant';
  const legs: Array<[Path, number[], boolean]> = [
    [
      [
        [22, -90],
        [38, -46],
        [34, -8],
      ],
      [46, 38, 44],
      false,
    ],
    [
      [
        [-22, -92],
        [-40, -44],
        [-36, 6],
      ],
      [50, 42, 48],
      true,
    ],
  ];
  foliage(
    c,
    old
      ? [
          [-66, -262, 50],
          [64, -266, 48],
          [0, -292, 58],
        ]
      : [
          [-58, -258, 54],
          [60, -260, 54],
          [0, -292, 58],
          [0, -246, 50],
        ],
    shadeOf(leaf, 0.25),
    11
  );
  const root = ([l, w, near]: (typeof legs)[number]) => {
    const tone = near ? hide : far(hide);
    const [x, y] = l[2];
    for (const [dx, dy] of front
      ? [
          [-30, 6],
          [4, 16],
          [34, 6],
        ]
      : [
          [-30, 4],
          [0, 10],
          [32, -4],
        ])
      pen.solid(
        tube(
          q([
            [x, y - 10],
            [x + dx * 0.6, y + dy * 0.7],
            [x + dx, y + dy],
          ]),
          [22 * k, 14 * k, 5 * k]
        ),
        tone,
        { shade: 2 }
      );
    pen.solid(
      tube(
        q(l),
        w.map((v) => v * k)
      ),
      tone,
      { shade: 7 }
    );
  };
  for (const one of legs)
    c.leg(one[2] ? 0 : 0.5, [0, 0, -one[0][2][1]], 80, () => root(one), one[2] ? 1 : -1, 22);
  const bough = (side: 1 | -1) =>
    c.arm(side < 0, q([[side * 45, -187]])[0], () => boughAt(side), 0.85);
  const boughAt = (side: 1 | -1) => {
    const tone = side < 0 ? hide : far(hide);
    const l: Path =
      side < 0
        ? [
            [-44, -186],
            [-94, -170],
            [-116, -112],
            [-104, -62],
          ]
        : [
            [46, -188],
            [96, -178],
            [122, -126],
            [116, -78],
          ];
    const [x, y] = l[3];
    for (const [dx, dy] of [
      [-18, 26],
      [-2, 32],
      [15, 25],
    ])
      pen.solid(
        tube(
          q([
            [x, y - 4],
            [x + dx * 0.6, y + dy * 0.6],
            [x + dx, y + dy],
          ]),
          [13 * k, 9 * k, 3]
        ),
        tone,
        { shade: 1.6 }
      );
    pen.solid(tube(q(l), [38 * k, 32 * k, 25 * k, 25 * k]), tone, { shade: 5 });
    pen.solid(
      tube(
        q(
          side < 0
            ? [
                [-84, -176],
                [-116, -204],
                [-134, -232],
              ]
            : [
                [88, -182],
                [120, -214],
                [132, -240],
              ]
        ),
        [15 * k, 11 * k, 4 * k]
      ),
      tone,
      { shade: 2 }
    );
    foliage(c, [[side * 134, -240, 25]], leaf, 7 + side);
  };
  bough(1);
  const trunk = q([
    [-50, -78],
    [-58, -140],
    [-54, -206],
    [-66, -252],
    [-40, -236],
    [-20, -268],
    [0, -240],
    [28, -268],
    [40, -236],
    [70, -256],
    [58, -206],
    [60, -140],
    [54, -78],
    [20, -62],
    [-20, -62],
  ]);
  pen.solid(trunk, hide, { shade: 12 });
  pen.within(trunk, (b) => {
    for (const x of [-42, -28, -10, 10, 28, 44])
      b.stroke(
        q([
          [x, -240],
          [x * 1.12 + jitter(x + 50) * 7, -160],
          [x, -70],
        ]),
        4 * k,
        shadeOf(hide, 0.6),
        0.55
      );
    b.stroke(
      q([
        [-46, -230],
        [-48, -160],
        [-44, -100],
      ]),
      8 * k,
      lightOf(hide, 0.4),
      0.5
    );
    b.fill(q(ellipse(-20, -98, 10, 6)), shadeOf(hide, 0.55), 0.7);
  });
  bough(-1);
  foliage(
    c,
    old
      ? [
          [-50, -262, 32],
          [52, -268, 30],
        ]
      : [
          [-56, -266, 40],
          [58, -270, 38],
          [0, -300, 46],
        ],
    leaf,
    3
  );
  if (front) {
    const s = spotOf(c, 6, -182, 1.15);
    for (const [x, w, inner] of [
      [-15, 11, 1],
      [19, 9, -1],
    ] as const) {
      pen.flat(s.ps(ellipse(x, 0, w * 1.15, 10)), mix(INK, hide, 0.18));
      eye(pen, s, x, 1, w * 0.62, 5.4, { iris: eyes, kind: 'glow', scowl: old ? 2 : 6, inner });
    }
    pen.solid(
      s.ps([
        [-30, -13],
        [-16, -19],
        [0, -10],
        [14, -12],
        [22, -19],
        [34, -12],
        [22, -10],
        [2, -3],
        [-14, -10],
      ]),
      lightOf(hide, 0.1),
      { shade: 2, contour: false }
    );
    pen.solid(
      s.ps([
        [-2, 4],
        [6, 2],
        [16, 18],
        [8, 23],
        [-2, 18],
      ]),
      lightOf(hide, 0.12),
      { shade: 2.4, contour: false }
    );
    pen.flat(
      s.ps([
        [-18, 32],
        [4, 29],
        [28, 30],
        [20, 42],
        [4, 46],
        [-10, 42],
      ]),
      mix(INK, hide, 0.18)
    );
    if (old) {
      const beard = s.ps(
        comb(
          [
            [-28, 34],
            [-18, 46],
            [-6, 50],
            [8, 51],
            [22, 47],
            [34, 34],
          ],
          [27, 40, 33, 46],
          [0.03, 1],
          0.2
        )
      );
      pen.solid(beard, shadeOf(leaf, 0.12), { shade: 4 });
    }
  }
}

// ── Things ──────────────────────────────────────────────────────────────────

export function drawThing(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const kind = c.part('kind', 'sword');
  if (kind === 'sword') {
    const steel = c.colour('hide', '#b9c4cf');
    const gold = c.colour('mark', '#d19a3a');
    halo(c, 0, -150, 120, c.colour('eyes', '#7fd0f0'), 0.3);
    // It fences by itself: what an arm would do, the blade does.
    const { lie, act, t } = c.pose;
    const cut = act === 'strike' ? drive(t) * (t < 0.42 ? 1 : 1.5) : act ? held(t, 0.4, 0.6) * 3 : 0;
    const lean = (0.42 - cut * 0.9 + 1.2 * lie) * (front ? 1 : -1);
    const s = spot(c.ox, c.oy - (150 - 118 * Math.min(1, lie)) * k, k, lean);
    pen.solid(
      s.ps([
        [-13, -40, 1],
        [-12, 74, 1],
        [0, 104, 1],
        [12, 74, 1],
        [13, -40, 1],
      ]),
      lightOf(steel, 0.25),
      { shade: 4 }
    );
    pen.flat(
      s.ps([
        [1, -38, 1],
        [1, 100, 1],
        [11, 73, 1],
        [12, -38, 1],
      ]),
      shadeOf(steel, 0.35),
      0.7
    );
    pen.stroke(
      s.ps([
        [0, -34],
        [0, 30],
        [0, 78],
      ]),
      4 * k,
      shadeOf(steel, 0.55),
      0.6
    );
    pen.solid(
      s.ps([
        [-7, -44, 1],
        [-6, -86, 1],
        [6, -86, 1],
        [7, -44, 1],
      ]),
      '#6b3a30',
      { shade: 3 }
    );
    for (const y of [-54, -64, -74])
      pen.stroke(
        s.ps([
          [-7, y - 3],
          [7, y + 3],
        ]),
        3 * k,
        '#3c2430',
        0.8
      );
    pen.solid(
      s.ps([
        [-42, -46],
        [-46, -36],
        [-20, -36],
        [0, -32],
        [20, -36],
        [46, -36],
        [42, -46],
        [16, -46],
        [-16, -46],
      ]),
      gold,
      { shade: 3 }
    );
    pen.solid(s.ps(ellipse(0, -93, 11, 11)), gold, { shade: 3 });
    pen.flat(s.ps(ellipse(0, -93, 5, 5)), c.colour('eyes', '#7fd0f0'));
    for (const l of [
      [
        [-62, 40],
        [-54, 74],
        [-34, 100],
      ],
      [
        [56, 10],
        [60, 48],
        [46, 80],
      ],
    ] as Path[])
      pen.stroke(s.ps(l), 5 * k, '#ffffff', 0.75);
    return;
  }
  if (kind === 'rug') {
    const hide = c.colour('hide', '#9c3440');
    const gold = c.colour('mark', '#e0b050');
    // Rearing up like a wave, its fringe for fingers.
    const under = q([
      [-136, -8],
      [-60, 34],
      [40, -6],
      [70, -70],
      [58, -150],
      [70, -196],
      [110, -214],
      [126, -190],
      [112, -110],
      [96, -40],
      [48, 26],
      [-50, 60],
      [-132, 14],
    ]);
    pen.solid(under, shadeOf(hide, 0.45), { shade: 8 });
    const face = q([
      [-150, -30],
      [-84, -58],
      [-40, -100],
      [-34, -160],
      [-6, -222],
      [54, -244],
      [116, -222],
      [84, -204],
      [64, -170],
      [68, -96],
      [44, -24],
      [-34, 26],
      [-90, 18],
    ]);
    pen.solid(face, hide, { shade: 12 });
    pen.within(face, (b) => {
      b.stroke(
        q([
          [-132, -26],
          [-70, -48],
          [-22, -96],
          [-16, -160],
          [10, -206],
          [54, -226],
          [100, -220],
        ]),
        8 * k,
        gold,
        1
      );
      b.stroke(
        q([
          [-88, 6],
          [-34, 12],
          [30, -34],
          [50, -98],
          [46, -168],
          [70, -204],
        ]),
        8 * k,
        gold,
        1
      );
      for (const [x, y] of [
        [-62, -20],
        [0, -70],
        [16, -140],
        [38, -196],
      ]) {
        b.fill(
          q([
            [x - 17, y, 1],
            [x, y - 20, 1],
            [x + 17, y, 1],
            [x, y + 20, 1],
          ]),
          gold,
          0.9
        );
        b.fill(
          q([
            [x - 9, y, 1],
            [x, y - 11, 1],
            [x + 9, y, 1],
            [x, y + 11, 1],
          ]),
          '#2f5a72',
          1
        );
      }
    });
    for (let i = 0; i < 9; i++)
      pen.solid(
        tube(
          q([
            [-2 + i * 14, -226 - Math.sin(i / 2.6) * 18],
            [4 + i * 15, -244 - Math.sin(i / 2.6) * 22],
            [10 + i * 15.4, -254 - Math.sin(i / 2.6) * 20],
          ]),
          [6 * k, 5 * k, 3 * k]
        ),
        gold,
        { shade: 1 }
      );
    for (let i = 0; i < 6; i++)
      pen.solid(
        tube(
          q([
            [-146 + i * 11, -20 + i * 8],
            [-158 + i * 10, -8 + i * 9],
            [-166 + i * 10, 2 + i * 9],
          ]),
          [6 * k, 5 * k, 3 * k]
        ),
        gold,
        { shade: 1 }
      );
    return;
  }
  if (kind === 'limb') return drawLimb(c);
  if (kind === 'xorn') return drawXorn(c);
  // A chest that is not a chest.
  const wood = c.colour('hide', '#8a5a34');
  const iron = c.colour('metal', '#7d838c');
  const goo = c.colour('mark', '#a8567a');
  const box = (path: Path, tone: string) => pen.solid(q(path), tone, { shade: 6 });
  for (const [l, near] of [
    [
      [
        [56, -30],
        [100, -10],
        [120, -34],
        [110, -58],
      ],
      false,
    ],
    [
      [
        [-60, -24],
        [-104, 2],
        [-132, -20],
        [-124, -48],
      ],
      true,
    ],
  ] as Array<[Path, boolean]>)
    c.arm(near, q([l[0]])[0], () =>
      pen.solid(tube(q(l), [28 * k, 22 * k, 16 * k, 5 * k]), near ? goo : far(goo), { shade: 4 })
    );
  if (front) {
    // The lid, thrown back.
    box(
      [
        [-88, -106, 1],
        [16, -54, 1],
        [4, -118],
        [-22, -168],
        [-66, -186],
        [-94, -170],
        [-100, -138],
      ],
      shadeOf(wood, 0.15)
    );
    box(
      [
        [16, -54, 1],
        [92, -92, 1],
        [82, -158],
        [50, -204],
        [0, -222],
        [-66, -186],
        [-22, -168],
        [4, -118],
      ],
      wood
    );
    pen.solid(
      q([
        [-80, -102, 1],
        [14, -58, 1],
        [84, -94, 1],
        [30, -118],
        [-20, -130],
      ]),
      '#4a1428',
      { shade: 0 }
    );
    for (const [x, y, d] of [
      [-70, -114, 20],
      [-46, -108, 23],
      [-22, -98, 25],
      [2, -88, 24],
      [28, -92, 24],
      [52, -106, 22],
      [72, -118, 18],
    ])
      pen.solid(
        q([
          [x - 9, y - 4, 1],
          [x + 9, y - 3, 1],
          [x + 2, y + d, 1],
        ]),
        '#fff0d2',
        { shade: 2 }
      );
    box(
      [
        [-92, -84, 1],
        [14, -32, 1],
        [14, 30, 1],
        [-88, -22, 1],
      ],
      shadeOf(wood, 0.12)
    );
    box(
      [
        [14, -32, 1],
        [94, -72, 1],
        [90, -12, 1],
        [14, 30, 1],
      ],
      wood
    );
    for (const [x, y, d] of [
      [-78, -78, 18],
      [-56, -68, 22],
      [-32, -56, 23],
      [-8, -45, 24],
      [16, -34, 20],
      [40, -46, 23],
      [62, -57, 21],
      [82, -67, 17],
    ])
      pen.solid(
        q([
          [x - 8, y + 5, 1],
          [x + 8, y + 7, 1],
          [x, y - d, 1],
        ]),
        '#fff0d2',
        { shade: 2 }
      );
    pen.solid(
      tube(
        q([
          [-6, -58],
          [38, -24],
          [54, 26],
          [92, 40],
          [112, 22],
        ]),
        [32 * k, 32 * k, 28 * k, 20 * k, 7 * k]
      ),
      goo,
      { shade: 5 }
    );
    pen.stroke(
      q([
        [2, -50],
        [40, -18],
        [56, 26],
        [90, 38],
      ]),
      4 * k,
      shadeOf(goo, 0.5),
      0.6
    );
    for (const [x, y] of [
      [36, -168],
      [66, -150],
    ]) {
      const s = spotOf(c, x, y);
      eye(pen, s, 0, 0, 10, 8, { iris: c.colour('eyes', '#f0c63c'), kind: 'slit', scowl: 6 });
    }
    for (const [a, b2] of [
      [
        [-60, -68],
        [-58, -8],
      ],
      [
        [-20, -48],
        [-18, 14],
      ],
    ] as Array<[[number, number], [number, number]]>)
      pen.solid(tube(q([a, b2]), [10 * k, 10 * k], 'blunt'), iron, { shade: 2, contour: false });
    return;
  }
  box(
    [
      [-92, -46, 1],
      [-14, -8, 1],
      [-14, -70, 1],
      [-88, -108, 1],
    ],
    wood
  );
  box(
    [
      [-14, -8, 1],
      [92, -58, 1],
      [90, -120, 1],
      [-14, -70, 1],
    ],
    shadeOf(wood, 0.18)
  );
  box(
    [
      [-88, -108, 1],
      [-14, -70, 1],
      [-4, -130],
      [-26, -180],
      [-58, -186],
      [-84, -152],
    ],
    wood
  );
  box(
    [
      [-14, -70, 1],
      [90, -120, 1],
      [84, -176],
      [52, -218],
      [-26, -180],
      [-4, -130],
    ],
    shadeOf(wood, 0.08)
  );
  for (const [x, y] of [
    [14, -84],
    [64, -108],
  ])
    pen.solid(
      tube(
        q([
          [x, y],
          [x + 1, y + 62],
        ]),
        [10 * k, 10 * k],
        'blunt'
      ),
      iron,
      { shade: 2, contour: false }
    );
}
/** A cut-off arm that walks on its own hand. */
export function drawLimb(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const hide = c.colour('hide', '#6f8f5a');
  const nail = c.colour('horn', '#e4dcc0');
  const f = front ? 1 : -1;
  const m = (points: Path) => q(points.map(([x, y]) => [x * f, y] as const));
  const finger = (points: Path, tone: string) => {
    pen.solid(tube(m(points), [22 * k, 19 * k, 14 * k]), tone, { shade: 3 });
    const [x, y] = points[2];
    horn(
      pen,
      m([
        [x, y - 3],
        [x + 7, y + 7],
        [x + 7, y + 19],
      ]),
      10 * k,
      nail
    );
  };
  finger(
    [
      [10, -52],
      [18, -74],
      [30, -16],
    ],
    far(hide)
  );
  finger(
    [
      [26, -46],
      [54, -74],
      [70, -14],
    ],
    far(hide)
  );
  const stub = c.part('stub', 'none') === 'stub';
  const arm = stub
    ? tube(
        m([
          [24, -36],
          [0, -48],
          [-22, -62],
        ]),
        [50 * k, 42 * k, 38 * k],
        'blunt'
      )
    : tube(
        m([
          [24, -36],
          [-20, -66],
          [-34, -122],
          [-6, -176],
        ]),
        [54 * k, 46 * k, 56 * k, 62 * k],
        'blunt'
      );
  pen.solid(arm, hide, { shade: 9 });
  if (!stub)
    pen.within(arm, (b) => {
      b.stroke(
        m([
          [-46, -146],
          [-30, -116],
          [-34, -82],
        ]),
        3 * k,
        lineOf(hide),
        0.55
      );
      for (const [x, y, r] of [
        [-20, -140, 6],
        [-34, -104, 5],
        [-12, -84, 6],
        [6, -152, 5],
      ])
        b.fill(m(ellipse(x, y, r, r * 0.7)), shadeOf(hide, 0.45), 0.6);
    });
  // The cut end.
  const [ex, ey, er] = stub ? [-24, -63, 19] : [-3, -182, 31];
  pen.solid(m(ellipse(ex, ey, er * (stub ? 0.55 : 1), er * (stub ? 1 : 0.48), 0.42)), '#a8404a', {
    shade: 3,
  });
  pen.solid(m(ellipse(ex, ey - 1, er * 0.3, er * 0.22, 0.42)), '#f0e4cc', {
    shade: 1,
    contour: false,
  });
  finger(
    [
      [34, -36],
      [74, -54],
      [96, 2],
    ],
    hide
  );
  finger(
    [
      [24, -28],
      [52, -40],
      [60, 14],
    ],
    hide
  );
  finger(
    [
      [8, -26],
      [-6, -30],
      [-18, 14],
    ],
    hide
  );
  pen.solid(m(ellipse(24, -38, 30, 23, 0.2)), hide, { shade: 6 });
  for (const x of [22, 36])
    pen.stroke(
      m([
        [x - 6, -52],
        [x, -40],
        [x + 1, -28],
      ]),
      2.6 * k,
      lineOf(hide),
      0.5
    );
}

/** A barrel of stone on three legs, with three arms, an eye to each side and its mouth on top. */
function drawXorn(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const hide = c.colour('hide', '#8a7a6a');
  const mark = c.colour('mark', '#5b4a40');
  const claw = c.colour('horn', '#d8ccb0');
  const leg = (x: number, y: number, tone: string) =>
    c.leg(x < 0 ? 0 : 0.5, [0, 0, -y], 60, () => legAt(x, y, tone), x < 0 ? 1 : -1, 16);
  const legAt = (x: number, y: number, tone: string) => {
    pen.solid(
      tube(
        q([
          [x * 0.5, y - 62],
          [x * 0.95, y - 38],
          [x, y - 6],
        ]),
        [50 * k, 42 * k, 40 * k]
      ),
      tone,
      { shade: 6 }
    );
    if (front)
      for (const d of [-14, 0, 14])
        horn(
          pen,
          q([
            [x + d, y + 4],
            [x + d + 4, y + 10],
            [x + d + 5, y + 18],
          ]),
          11 * k,
          claw
        );
  };
  const arm = (points: Path, tone: string) =>
    c.arm(points[0][0] < 0, q([points[0]])[0], () => armAt(points, tone), 0.7);
  const armAt = (points: Path, tone: string) => {
    pen.solid(tube(q(points), [36 * k, 30 * k, 27 * k, 24 * k]), tone, { shade: 6 });
    const [x, y] = points[3];
    const s = Math.sign(x) || 1;
    for (const [dx, dy] of [
      [-10, 24],
      [5, 28],
      [18, 20],
    ])
      horn(
        pen,
        q([
          [x + dx * 0.4 * s, y + 3],
          [x + dx * s, y + dy * 0.6],
          [x + dx * 0.9 * s, y + dy],
        ]),
        11 * k,
        claw
      );
  };
  leg(4, -22, far(hide));
  arm(
    [
      [36, -120],
      [88, -138],
      [120, -106],
      [112, -66],
    ],
    far(hide)
  );
  arm(
    [
      [-20, -150],
      [-70, -196],
      [-112, -198],
      [-126, -172],
    ],
    far(hide)
  );
  const body = q([
    [-58, -30],
    [-72, -86],
    [-64, -146],
    [-36, -186],
    [4, -194],
    [44, -186],
    [68, -146],
    [74, -86],
    [58, -30],
    [2, -14],
  ]);
  pen.solid(body, hide, { shade: 13 });
  pen.within(body, (b) => {
    for (const [x, y, r] of [
      [-44, -120, 11],
      [-24, -62, 13],
      [40, -58, 12],
      [54, -112, 9],
      [-52, -76, 8],
      [16, -40, 9],
    ])
      b.fill(
        q([
          [x - r, y],
          [x - r * 0.3, y - r * 0.8],
          [x + r, y - r * 0.3],
          [x + r * 0.6, y + r * 0.7],
          [x - r * 0.5, y + r * 0.7],
        ]),
        mark,
        0.55
      );
    for (const l of [
      [
        [-60, -100],
        [-34, -92],
        [-40, -60],
      ],
      [
        [62, -90],
        [40, -84],
        [46, -50],
      ],
    ] as Path[])
      b.stroke(q(l), 3 * k, lineOf(hide), 0.5);
  });
  // The mouth, a ring of teeth facing up.
  pen.solid(q(ellipse(4, -184, 45, 19)), mark, { shade: 3 });
  pen.solid(q(ellipse(4, -184, 34, 12.5)), '#4a1428', { shade: 0, contour: false });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const [x, y] = [4 + Math.cos(a) * 36, -184 + Math.sin(a) * 14];
    pen.solid(
      q([
        [x - 5, y + 3, 1],
        [x + 5, y + 3, 1],
        [x - Math.cos(a) * 5, y - 13, 1],
      ]),
      '#fff0d2',
      { shade: 0, line: 1.1 }
    );
  }
  leg(-46, 2, hide);
  leg(50, -2, hide);
  if (front) {
    const s = spotOf(c, 6, -132, 1.15);
    pen.solid(s.ps(ellipse(0, 0, 25, 19)), shadeOf(hide, 0.14), { shade: 3 });
    eye(pen, s, 1, 1, 15, 11, { iris: c.colour('eyes', '#f0a03c'), kind: 'slit', scowl: 4 });
  }
  arm(
    [
      [-46, -122],
      [-98, -130],
      [-124, -92],
      [-110, -54],
    ],
    hide
  );
}
