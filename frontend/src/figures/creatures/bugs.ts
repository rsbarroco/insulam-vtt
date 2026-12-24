// ============================================
// Spiders, scorpions, beetles, wasps, crabs and long many-legged things
// ============================================

import { STILL, TAU } from '../motion';
import { ellipse, jitter, tube, type Path, type Pt } from '../pen';
import { fur } from '../parts/texture';
import { Clay, eye, far, horn, lightOf, lineOf, mix, shadeOf, teeth, type P3 } from './clay';
import { drawBeastHead, drawHorns, type Coat } from './heads';
import { gauzeWing } from './wings';

function coatOf(c: Clay, fallback: string): Coat {
  const hide = c.colour('hide', fallback);
  return {
    hide,
    belly: c.colour('belly', lightOf(hide, 0.35)),
    mark: c.colour('mark', shadeOf(hide, 0.5)),
    horn: c.colour('horn', '#e4d6b8'),
    eyes: c.colour('eyes', '#cc3b36'),
  };
}

/** A jointed leg: hip, raised knee, shin to the ground. */
function jointed(
  c: Clay,
  hip: P3,
  knee: P3,
  foot: P3,
  widths: [number, number, number],
  colour: string,
  turn = legTurn(hip[0], hip[1])
): void {
  // The ends of the legs in front reach out at what is struck; all of them fold up in death.
  const fore = foot[0] > 20 ? 1 : foot[0] < -20 ? -0.5 : 0.2;
  c.leg(turn, foot, knee[2] * 1.05, () => legAt(c, hip, knee, foot, widths, colour), fore, 15);
}

/** Neighbouring legs, and those across from each other, step in turn. */
const legTurn = (a: number, s: number): number =>
  (Math.round((a + 60) / 12) + (s > 0 ? 1 : 0)) % 2 ? 0.5 : 0;

function legAt(
  c: Clay,
  hip: P3,
  knee: P3,
  foot: P3,
  widths: [number, number, number],
  colour: string
): void {
  c.mass(
    [
      c.limb(
        [hip, [(hip[0] + knee[0]) / 2, (hip[1] + knee[1]) / 2, (hip[2] + knee[2]) / 2 + 3], knee],
        [widths[0], widths[0] * 1.1, widths[1]]
      ),
      c.limb(
        [
          knee,
          [knee[0] * 0.45 + foot[0] * 0.55, knee[1] * 0.4 + foot[1] * 0.6, knee[2] * 0.52],
          foot,
        ],
        [widths[1] * 1.15, widths[1] * 0.85, widths[2]]
      ),
    ],
    colour,
    { shade: 2 }
  );
}

const LEGS: ReadonlyArray<readonly [hip: number, knee: number, foot: number]> = [
  [-8, -44, -74],
  [2, -14, -24],
  [12, 22, 30],
  [20, 50, 82],
];

function spiderLegs(
  c: Clay,
  side: 1 | -1,
  coat: Coat,
  thick: number,
  tall: number,
  wide: number
): void {
  const order = c.front === side > 0 ? LEGS : [...LEGS].reverse();
  const colour = side < 0 ? far(coat.hide) : coat.hide;
  for (const [hip, knee, foot] of c.front ? order : [...order].reverse()) {
    jointed(
      c,
      [hip, side * 12, 44],
      [knee, side * wide * 0.56, tall],
      [foot, side * wide, 0],
      [thick, thick * 0.78, 2.4],
      colour
    );
    c.pen.within(
      c.limb(
        [
          [knee, side * wide * 0.56, tall],
          [foot, side * wide, 0],
        ],
        [thick * 1.2, 4]
      ),
      (b) => {
        for (const t of [0.34, 0.68])
          b.fill(
            c.ball(
              [knee + (foot - knee) * t, side * wide * (0.56 + 0.44 * t), tall * (1 - t)],
              thick * 0.62,
              thick * 0.4
            ),
            coat.mark,
            0.6
          );
      }
    );
  }
}

/** The body of a spider without its head end, for a rider that grows from it. */
export function drawSpiderBody(c: Clay, k: number): void {
  const coat = coatOf(c, '#4d4458');
  const s = c.with({}, {}, k);
  const abdomen = () => bulb(s, coat);
  if (s.front) {
    spiderLegs(s, -1, coat, 14, 82, 92);
    abdomen();
    s.mass([s.ball([14, 0, 48], 31, 26)], coat.hide, { shade: 6 });
    spiderLegs(s, 1, coat, 14, 82, 92);
  } else {
    spiderLegs(s, -1, coat, 14, 82, 92);
    s.mass([s.ball([14, 0, 48], 31, 26)], coat.hide, { shade: 6 });
    spiderLegs(s, 1, coat, 14, 82, 92);
    abdomen();
  }
}

function bulb(c: Clay, coat: Coat): void {
  const path = c.ball([-42, 0, 60], 46, 40, 0.16);
  c.solid(path, coat.hide, { shade: 9, inside: (b) => fur(b, path, coat.hide, 4) });
  c.pen.within(path, (b) => {
    for (const [a, h, r] of [
      [-26, 82, 9],
      [-42, 78, 12],
      [-60, 70, 9],
    ] as const) {
      const [x, y] = c.at([a, 4, h]);
      b.fill(
        [
          [x - r * c.k, y],
          [x, y - r * 0.8 * c.k],
          [x + r * c.k, y],
          [x, y + r * 1.1 * c.k],
        ],
        coat.mark,
        0.85
      );
    }
  });
}

function spider(c: Clay): void {
  const coat = coatOf(c, '#5b4a4a');
  const { front, pen } = c;
  const u = c.spot([44, 0, 44], 1);
  const headEnd = () => {
    const chest = c.ball([12, 0, 46], 29, 24);
    const head = c.ball([36, 0, 44], 22, 19);
    c.mass([chest, head], coat.hide, { shade: 6 });
    pen.withinAny([chest, head], (b) => fur(b, chest, coat.hide, 9));
    if (!front) return;
    horn(
      pen,
      u.ps([
        [2, 10],
        [4, 20],
        [11, 27],
      ]),
      11 * c.k,
      coat.horn
    );
    horn(
      pen,
      u.ps([
        [14, 9],
        [18, 18],
        [24, 24],
      ]),
      10 * c.k,
      coat.horn
    );
    const look = { iris: coat.eyes, kind: 'glow' as const };
    eye(pen, u, -3, -3, 5.4, 5.4, look);
    eye(pen, u, 11, -3, 4.6, 5, look);
    for (const [x, y, r] of [
      [-11, -9, 2.6],
      [-2, -12, 2.8],
      [8, -12, 2.6],
      [15, -9, 2],
    ] as const) {
      const [cx, cy] = u.p(x, y);
      pen.flat(ellipse(cx, cy, r * c.k, r * c.k), coat.eyes);
      pen.flat(ellipse(cx - 0.8, cy - 0.8, r * 0.35 * c.k, r * 0.35 * c.k), '#ffffff');
    }
  };
  spiderLegs(c, -1, coat, 12, 86, 94);
  if (front) {
    bulb(c, coat);
    headEnd();
    spiderLegs(c, 1, coat, 12, 86, 94);
  } else {
    headEnd();
    spiderLegs(c, 1, coat, 12, 86, 94);
    bulb(c, coat);
  }
}

/** A claw of two fingers on an arm. */
function pincer(
  c: Clay,
  arm: readonly P3[],
  size: number,
  coat: Coat,
  side: 1 | -1,
  open = 0.5
): void {
  c.arm(side > 0, c.at(arm[0]), () => pincerAt(c, arm, size, coat, side, open), 0.42);
}

function pincerAt(
  c: Clay,
  arm: readonly P3[],
  size: number,
  coat: Coat,
  side: 1 | -1,
  open: number
): void {
  const colour = side < 0 ? far(coat.hide) : coat.hide;
  c.mass(
    [
      c.limb(
        arm,
        arm.map((_, i) => size * (0.42 - i * 0.05))
      ),
    ],
    colour,
    { shade: 3 }
  );
  const [x, y] = c.at(arm[arm.length - 1]);
  const k = c.k * size;
  const dir = c.front ? 1 : 1;
  const tilt = c.front ? 0.25 : -0.45;
  const [cs, sn] = [Math.cos(tilt), Math.sin(tilt)];
  const q = (points: Path): Path =>
    points.map(([px, py, corner]) => {
      const at = [x + (px * cs - py * sn) * k * dir, y + (px * sn + py * cs) * k] as const;
      return corner ? [at[0], at[1], corner] : at;
    });
  c.solid(
    q([
      [0.1, 0.14],
      [0.55, 0.3],
      [1, 0.22 + open * 0.2],
      [1.36, -0.02 + open * 0.25, 1],
      [0.9, 0.02 + open * 0.2],
      [0.5, -0.02],
    ]),
    shadeOf(colour, 0.12),
    { shade: 2.4 }
  );
  c.solid(
    q([
      [-0.2, 0.06],
      [-0.1, -0.32],
      [0.35, -0.5],
      [0.9, -0.42],
      [1.42, -0.06, 1],
      [0.95, -0.12],
      [0.55, -0.06],
      [0.2, 0.26],
    ]),
    colour,
    { shade: 4 }
  );
}

function scorpion(c: Clay): void {
  const coat = coatOf(c, '#8a5a34');
  const { front, pen } = c;
  const legs = (side: 1 | -1) => {
    for (const [hip, foot] of front
      ? [
          [-22, -44],
          [-8, -16],
          [6, 14],
          [18, 42],
        ]
      : [
          [18, 42],
          [6, 14],
          [-8, -16],
          [-22, -44],
        ])
      jointed(
        c,
        [hip, side * 14, 24],
        [(hip + foot) / 2, side * 38, 42],
        [foot, side * 62, 0],
        [9, 7, 2.4],
        side < 0 ? far(coat.hide) : coat.hide
      );
  };
  const claw = (side: 1 | -1) =>
    pincer(
      c,
      [
        [26, side * 14, 24],
        [48, side * 46, 34],
        [66, side * 40, 30],
      ],
      36,
      coat,
      side
    );
  const body = () => {
    const shell = c.limb(
      [
        [-52, 0, 26],
        [-10, 0, 32],
        [34, 0, 26],
      ],
      [30, 50, 36]
    );
    c.solid(shell, coat.hide, { shade: 7 });
    pen.within(shell, (b) => {
      for (const a of [-40, -26, -12, 2, 16])
        b.stroke(
          [c.at([a, -22, 48]), c.at([a - 4, 0, 50]), c.at([a, 26, 26])],
          2.2 * c.k,
          lineOf(coat.hide),
          0.6
        );
    });
    if (front) {
      const u = c.spot([42, 0, 28], 1);
      eye(pen, u, -4, -6, 4, 4, { iris: coat.eyes, kind: 'glow' });
      eye(pen, u, 8, -6, 3.6, 4, { iris: coat.eyes, kind: 'glow' });
    }
  };
  const tail = () => {
    const spine: P3[] = [
      [-48, 0, 30],
      [-82, 0, 48],
      [-92, 0, 88],
      [-70, 0, 122],
      [-38, 0, 126],
    ];
    for (let i = 0; i < spine.length - 1; i++)
      c.solid(c.limb([spine[i], spine[i + 1]], [21 - i * 2.4, 19 - i * 2.4]), coat.hide, {
        shade: 3.4,
      });
    c.solid(c.ball([-32, 0, 124], 14, 12), coat.mark, { shade: 3 });
    const [x, y] = c.at([-24, 0, 122]);
    horn(
      pen,
      [
        [x, y],
        [x + 16 * c.k, y + 4 * c.k],
        [x + 22 * c.k, y + 20 * c.k],
      ],
      11 * c.k,
      coat.horn
    );
  };
  legs(-1);
  if (front) {
    claw(-1);
    tail();
    body();
    legs(1);
    claw(1);
  } else {
    claw(-1);
    claw(1);
    body();
    legs(1);
    tail();
  }
}

function crab(c: Clay): void {
  const coat = coatOf(c, '#b8573a');
  const { front, pen } = c;
  const legs = (side: 1 | -1) => {
    for (const [hip, foot] of [
      [-24, -50],
      [-8, -18],
      [8, 16],
    ])
      jointed(
        c,
        [hip, side * 34, 30],
        [(hip + foot) / 2, side * 72, 46],
        [foot, side * 94, 0],
        [12, 9, 3],
        side < 0 ? far(coat.hide) : coat.hide
      );
  };
  const shell = c.spot([0, 0, 42], 1);
  const top: Path = shell.ps([
    [-70, 2],
    [-52, -26],
    [-8, -38],
    [40, -30],
    [68, -4],
    [58, 18],
    [20, 28],
    [-28, 26],
    [-60, 16],
  ]);
  const claw = (side: 1 | -1) =>
    pincer(
      c,
      [
        [26, side * 34, 30],
        [48, side * 70, 40],
        [70, side * 52, 40],
      ],
      46,
      coat,
      side
    );
  legs(-1);
  if (!front) {
    claw(-1);
    claw(1);
  }
  c.solid(
    shell.ps([
      [-60, 6],
      [-20, 26],
      [34, 28],
      [60, 8],
      [40, 38],
      [-24, 38],
    ]),
    coat.belly,
    { shade: 4 }
  );
  c.solid(top, coat.hide, { shade: 9 });
  pen.within(top, (b) => {
    for (const [x, y, r] of [
      [-34, -12, 7],
      [-10, -22, 8],
      [18, -18, 6],
      [38, -6, 5],
      [0, -4, 5],
      [-46, 4, 4],
    ])
      b.fill(shell.ps(ellipse(x, y, r, r * 0.7)), coat.mark, 0.6);
    b.stroke(
      shell.ps([
        [-54, 10],
        [0, 17],
        [56, 6],
      ]),
      2.4 * c.k,
      lineOf(coat.hide),
      0.5
    );
  });
  if (front) {
    for (const [x, y] of [
      [8, -34],
      [34, -28],
    ]) {
      pen.solid(
        tube(
          shell.ps([
            [x, y + 16],
            [x + 2, y - 8],
          ]),
          [7 * c.k, 6 * c.k]
        ),
        coat.hide,
        { shade: 1.4 }
      );
      pen.solid(shell.ps(ellipse(x + 3, y - 12, 7.6, 8)), '#fbf4e6', { shade: 1 });
      pen.flat(shell.ps(ellipse(x + 5, y - 11, 4, 5)), '#1b1220');
      pen.flat(shell.ps(ellipse(x + 3.6, y - 13, 1.4, 1.6)), '#ffffff');
    }
    for (const x of [16, 24, 32])
      pen.stroke(
        shell.ps([
          [x, 18],
          [x + 2, 27],
        ]),
        2.4 * c.k,
        lineOf(coat.hide),
        0.7
      );
    legs(1);
    claw(-1);
    claw(1);
  } else legs(1);
}

function beetle(c: Clay): void {
  const coat = coatOf(c, '#7a3b2c');
  const { front, pen } = c;
  const glow = c.colour('glow', '');
  const legs = (side: 1 | -1) => {
    for (const [hip, foot] of front
      ? [
          [-26, -46],
          [-2, -4],
          [20, 40],
        ]
      : [
          [20, 40],
          [-2, -4],
          [-26, -46],
        ])
      jointed(
        c,
        [hip, side * 20, 26],
        [(hip + foot) / 2, side * 48, 40],
        [foot, side * 64, 0],
        [11, 8, 3],
        side < 0 ? far(coat.mark) : coat.mark
      );
  };
  const back = () => {
    const shell = c.limb(
      [
        [-58, 0, 40],
        [-14, 0, 46],
        [26, 0, 38],
      ],
      [44, 76, 52]
    );
    c.solid(shell, coat.hide, { shade: 9, light: 0.8 });
    pen.within(shell, (b) => {
      b.stroke(
        [c.at([30, 2, 62]), c.at([-14, 4, 84]), c.at([-70, 4, 58])],
        3 * c.k,
        lineOf(coat.hide),
        0.9
      );
      for (let i = 0; i < 7; i++) {
        const [x, y] = c.at([-46 + i * 11, 20 + jitter(i) * 10, 48 + jitter(i + 4) * 14]);
        b.fill(ellipse(x, y, 4 * c.k, 3 * c.k), coat.mark, 0.5);
      }
      const [lx, ly] = c.at([-20, 0, 74]);
      b.fill(
        ellipse(lx - 12 * b.lit, ly + 2, 15 * c.k, 4.6 * c.k, 0.2),
        lightOf(coat.hide, 0.75),
        0.6
      );
    });
  };
  const headEnd = () => {
    const neck = c.ball([36, 0, 36], 27, 23);
    const head = c.ball([58, 0, 30], 20, 17);
    c.mass([neck, head], coat.mark, { shade: 5 });
    if (!front) return;
    const u = c.spot([64, 0, 30], 1);
    if (glow)
      for (const [x, y] of [
        [-20, -14],
        [2, -19],
      ]) {
        pen.flat(u.ps(ellipse(x, y, 13, 11)), glow, 0.3);
        pen.solid(u.ps(ellipse(x, y, 7, 6)), glow, { shade: 1 });
      }
    eye(pen, u, -8, -4, 4.6, 4.8, { iris: coat.eyes, kind: 'glow' });
    eye(pen, u, 8, -5, 4, 4.6, { iris: coat.eyes, kind: 'glow' });
    horn(
      pen,
      u.ps([
        [-6, 10],
        [2, 24],
        [16, 22],
      ]),
      9 * c.k,
      coat.horn
    );
    horn(
      pen,
      u.ps([
        [12, 6],
        [26, 12],
        [28, 22],
      ]),
      8 * c.k,
      coat.horn
    );
  };
  const feelers = () => {
    const [x, y] = c.at([64, 0, 44]);
    const sway = c.part('feelers', 'short') === 'long' ? 2 : 1;
    for (const [dx, dy] of [
      [-4, -30],
      [24, -28],
    ])
      pen.solid(
        tube(
          [
            [x, y],
            [x + dx * 0.5 * sway * c.k, y + dy * 0.8 * sway * c.k],
            [x + (dx + 16) * sway * c.k, y + dy * sway * c.k],
          ],
          [4 * c.k, 3 * c.k, 2.4 * c.k]
        ),
        coat.mark,
        { shade: 0 }
      );
  };
  legs(-1);
  if (front) {
    back();
    legs(1);
    feelers();
    headEnd();
  } else {
    feelers();
    headEnd();
    legs(1);
    back();
  }
  if (c.part('tail', 'none') === 'paddle') {
    c.solid(
      c.limb(
        [
          [-56, 0, 40],
          [-86, 0, 34],
          [-106, 0, 42],
        ],
        [16, 11, 9]
      ),
      coat.hide,
      { shade: 3 }
    );
    const [x, y] = c.at([-112, 0, 42]);
    c.solid(
      [
        [x + 6 * c.k, y - 3 * c.k],
        [x - 8 * c.k, y - 22 * c.k, 1],
        [x - 20 * c.k, y, 1],
        [x - 8 * c.k, y + 18 * c.k, 1],
      ],
      coat.mark,
      { shade: 3 }
    );
  }
}

function wasp(c: Clay): void {
  const coat = coatOf(c, '#e0a92e');
  const { front, pen } = c;
  const up = 92;
  const at = (a: number, s: number, h: number): P3 => [a, s, h + up];
  const wings = (near: boolean) => c.winged(true, () => wingAt(near));
  const wingAt = (near: boolean) => {
    const root = c.at(at(0, near ? 8 : -8, 22));
    const side = near === front ? -1 : 0.7;
    gauzeWing(
      pen,
      {
        root: [root[0], root[1]],
        out: [side * 86 * c.k, -26 * c.k],
        up: [side * -8 * c.k, -88 * c.k],
        far: !near,
      },
      c.colour('wing', '#dce8ee')
    );
    gauzeWing(
      pen,
      {
        root: [root[0], root[1]],
        out: [side * 84 * c.k, 14 * c.k],
        up: [side * -10 * c.k, -50 * c.k],
        far: !near,
      },
      c.colour('wing', '#dce8ee')
    );
  };
  const legs = (side: 1 | -1) => {
    for (const [hip, foot] of [
      [-6, -26],
      [4, -6],
      [14, 16],
    ])
      c.mass(
        [
          c.limb(
            [
              at(hip, side * 8, 0),
              at((hip + foot) / 2, side * 22, -14),
              at(foot - 4, side * 22, -46),
            ],
            [7, 5, 2]
          ),
        ],
        side < 0 ? far(coat.mark) : coat.mark,
        { shade: 1 }
      );
  };
  const tail = () => {
    const [x, y] = c.at(at(-84, 0, -34));
    horn(
      pen,
      [
        [x, y],
        [x - 6 * c.k, y + 12 * c.k],
        [x - 4 * c.k, y + 26 * c.k],
      ],
      7 * c.k,
      coat.horn
    );
    const path = c.limb([at(-20, 0, 8), at(-52, 0, 0), at(-86, 0, -34)], [18, 40, 9]);
    c.solid(path, coat.hide, { shade: 6 });
    pen.within(path, (b) => {
      for (const [a, h] of [
        [-36, 4],
        [-52, -2],
        [-66, -14],
        [-78, -26],
      ])
        b.stroke(
          [c.at(at(a + 12, 0, h + 22)), c.at(at(a, 6, h)), c.at(at(a - 12, 0, h - 22))],
          7 * c.k,
          coat.mark,
          0.95
        );
    });
  };
  const chest = () => {
    const body = c.ball(at(4, 0, 12), 26, 23);
    c.solid(body, coat.mark, { shade: 5, inside: (b) => fur(b, body, coat.mark, 2) });
    const head = c.ball(at(36, 0, 14), 20, 19);
    c.solid(head, coat.hide, { shade: 4 });
    const u = c.spot(at(40, 0, 14), 1);
    for (const [dx, dy] of [
      [-2, -30],
      [16, -28],
    ])
      pen.solid(
        tube(
          u.ps([
            [4, -14],
            [dx + 8, dy],
            [dx + 22, dy + 2],
          ]),
          [4 * c.k, 3 * c.k, 3 * c.k]
        ),
        coat.mark,
        { shade: 0 }
      );
    if (!front) return;
    pen.solid(
      u.ps([
        [-10, -8],
        [-3, -11],
        [0, 0],
        [-4, 7],
        [-11, 3],
      ]),
      coat.eyes,
      { shade: 1.6, light: 0.8 }
    );
    pen.solid(
      u.ps([
        [13, -9],
        [18, -6],
        [18, 3],
        [13, 5],
        [11, -2],
      ]),
      coat.eyes,
      { shade: 1.4, light: 0.8 }
    );
    horn(
      pen,
      u.ps([
        [-1, 13],
        [3, 20],
        [9, 19],
      ]),
      6 * c.k,
      coat.horn
    );
  };
  wings(false);
  legs(-1);
  if (front) {
    tail();
    chest();
    legs(1);
    wings(true);
  } else {
    chest();
    legs(1);
    tail();
    wings(true);
  }
}

/** Long bodies on many legs: centipedes and the giants built like them. */
function centipede(c: Clay): void {
  const coat = coatOf(c, '#a8562f');
  const { front, pen } = c;
  const beast = c.part('head', 'mandibles');
  const thick = Number(c.part('girth', '40'));
  const reared = c.part('pose', 'low') === 'reared';
  const spine: P3[] = reared
    ? [
        [-112, -28, 12],
        [-84, 14, 16],
        [-42, 18, 20],
        [-8, -4, 26],
        [10, -4, 66],
        [18, 0, 112],
        [40, 0, 148],
      ]
    : [
        [-108, -20, 10],
        [-78, 12, 13],
        [-40, 14, 16],
        [0, -8, 18],
        [36, -4, 24],
        [66, 0, 38],
      ];
  const count = 12;
  const point = (t: number): P3 => {
    const x = Math.min(spine.length - 1.001, t * (spine.length - 1));
    const i = Math.floor(x);
    const e = (x - i) * (x - i) * (3 - 2 * (x - i));
    const f = x - i;
    const w = f * 0.6 + e * 0.4;
    return [0, 1, 2].map((n) => spine[i][n] + (spine[i + 1][n] - spine[i][n]) * w) as unknown as P3;
  };
  const list = Array.from({ length: count }, (_, i) => i / (count - 1));
  const width = (t: number) =>
    thick * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(0.94, t * 0.62 + 0.28)));
  const legAt = (t: number, side: 1 | -1) => {
    const [a, s] = point(t);
    // A ripple runs down the legs.
    c.leg(t * 2.5 + (side > 0 ? 0.5 : 0), [a, s, 0], 46, () => legOf(t, side), 0, 9);
  };
  const legOf = (t: number, side: 1 | -1) => {
    const [a, s, h] = point(t);
    const raised = reared && h > 50;
    const reach = thick * 0.5 + 20;
    const colour = side < 0 ? far(coat.belly) : coat.belly;
    if (raised)
      c.mass(
        [
          c.limb(
            [
              [a, s + side * thick * 0.3, h],
              [a + 12, s + side * reach * 0.9, h + 4],
              [a + 24, s + side * reach * 0.8, h - 14],
            ],
            [7, 5.4, 2]
          ),
        ],
        colour,
        { shade: 1 }
      );
    else
      c.mass(
        [
          c.limb(
            [
              [a, s + side * thick * 0.3, h],
              [a, s + side * reach, h + 9],
              [a - 6, s + side * reach * 1.3, 0],
            ],
            [thick * 0.2 + 2, thick * 0.14 + 2, 2]
          ),
        ],
        colour,
        { shade: 1 }
      );
  };
  const ordered = front ? list : [...list].reverse();
  for (const t of ordered) if (t < 0.93) legAt(t, -1);
  const headTop = () => {
    const at = point(1);
    if (beast !== 'mandibles') {
      const [x, y] = c.at([at[0] + 12, at[1], at[2] + 8]);
      const u = (c.k * Number(c.part('headSize', '100'))) / 100;
      const prongs = c.part('horns', 'none');
      drawHorns(pen, front, prongs, coat.horn, x, y, u, false);
      drawBeastHead(pen, front, beast, coat, x, y, u);
      drawHorns(pen, front, prongs, coat.horn, x, y, u, true);
      return;
    }
    const u = c.spot([at[0] + 8, at[1], at[2]], thick / 40);
    pen.solid(
      u.ps([
        [-19, -8],
        [-6, -19],
        [12, -18],
        [22, -4],
        [18, 12],
        [2, 18],
        [-14, 12],
      ]),
      coat.hide,
      { shade: 5 }
    );
    for (const [dx, dy] of [
      [-4, -46],
      [30, -40],
    ])
      pen.solid(
        tube(
          u.ps([
            [6, -14],
            [dx * 0.6 + 6, dy * 0.7],
            [dx + 18, dy],
          ]),
          [5 * u.u, 4 * u.u, 2 * u.u]
        ),
        coat.mark,
        { shade: 0 }
      );
    if (!front) return;
    eye(pen, u, -4, -4, 5, 5, { iris: coat.eyes, kind: 'glow' });
    eye(pen, u, 12, -5, 4.4, 5, { iris: coat.eyes, kind: 'glow' });
    horn(
      pen,
      u.ps([
        [-6, 12],
        [-2, 27],
        [12, 26],
      ]),
      10 * u.u,
      coat.horn
    );
    horn(
      pen,
      u.ps([
        [16, 9],
        [29, 15],
        [26, 27],
      ]),
      9 * u.u,
      coat.horn
    );
  };
  if (!front) headTop();
  for (const t of ordered) {
    const [a, s, h] = point(t);
    const w = width(t);
    if (t < 0.93 && !front) legAt(t, 1);
    const seg = c.ball([a, s, h + w * 0.16], w * 0.58, w * 0.5, 0.2);
    c.solid(seg, coat.hide, { shade: 4 });
    if (front && reared && h > 40)
      pen.within(seg, (b) =>
        b.fill(c.ball([a + 12, s, h - 2], w * 0.36, w * 0.4), coat.belly, 0.85)
      );
    else
      pen.within(seg, (b) =>
        b.fill(c.ball([a - 2, s, h + w * 0.46], w * 0.26, w * 0.12), coat.mark, 0.7)
      );
    if (c.part('ridge', 'none') === 'spines') {
      const [x, y] = c.at([a, s, h + w * 0.6]);
      const l = w * 0.44 * c.k;
      pen.solid(
        [
          [x - 5 * c.k, y + 3, 1],
          [x - 5 * c.k, y - l, 1],
          [x + 5 * c.k, y + 3, 1],
        ],
        coat.mark,
        { shade: 1.4, light: 0.8 }
      );
    }
    if (t < 0.93 && front) legAt(t, 1);
  }
  if (front) headTop();
}

/** A burrower between a beetle and a mantis, held half upright. */
function mantid(c: Clay): void {
  const coat = coatOf(c, '#8a7a4a');
  const { front, pen } = c;
  const legs = (side: 1 | -1) => {
    for (const [hip, foot] of front
      ? [
          [-34, -70],
          [-10, -20],
          [14, 34],
        ]
      : [
          [14, 34],
          [-10, -20],
          [-34, -70],
        ])
      jointed(
        c,
        [hip, side * 16, 42],
        [(hip + foot) / 2, side * 48, 74],
        [foot, side * 66, 0],
        [14, 10, 3],
        side < 0 ? far(coat.hide) : coat.hide
      );
  };
  const body = () => {
    const list: Array<[number, number, number]> = [
      [-84, 26, 30],
      [-62, 34, 40],
      [-38, 42, 46],
      [-12, 48, 48],
      [12, 60, 46],
      [28, 84, 42],
    ];
    for (const [a, h, w] of front ? list : [...list].reverse()) {
      const seg = c.ball([a, 0, h], w * 0.62, w * 0.54, 0.24);
      c.solid(seg, coat.hide, { shade: 6 });
      pen.within(seg, (b) =>
        b.stroke(
          [
            c.at([a - 10, -10, h + w * 0.44]),
            c.at([a - 14, 8, h]),
            c.at([a - 12, 20, h - w * 0.4]),
          ],
          2.2 * c.k,
          lineOf(coat.hide),
          0.5
        )
      );
    }
  };
  const headEnd = () => {
    const u = c.spot([48, 0, 104], 1.1);
    for (const [dx, dy] of [
      [-22, -52],
      [28, -56],
    ])
      pen.solid(
        tube(
          u.ps([
            [2, -16],
            [dx * 0.5, dy * 0.7],
            [dx, dy],
          ]),
          [5, 4, 2.4]
        ),
        coat.mark,
        { shade: 0 }
      );
    pen.solid(
      u.ps([
        [-24, -8],
        [-12, -23],
        [10, -23],
        [26, -10],
        [24, 8],
        [6, 18],
        [-14, 12],
      ]),
      coat.hide,
      { shade: 5 }
    );
    if (!front) return;
    eye(pen, u, -3, -6, 7, 7, { iris: coat.eyes, kind: 'slit', scowl: 4 });
    eye(pen, u, 17, -8, 5.4, 6.6, { iris: coat.eyes, kind: 'slit', scowl: 4, inner: -1 });
    horn(
      pen,
      u.ps([
        [-4, 10],
        [-3, 32],
        [16, 36],
      ]),
      14 * c.k,
      coat.horn
    );
    horn(
      pen,
      u.ps([
        [17, 8],
        [34, 18],
        [30, 36],
      ]),
      12 * c.k,
      coat.horn
    );
    teeth(pen, u, [
      [4, 14, 7],
      [11, 14, 7],
    ]);
  };
  legs(-1);
  if (front) {
    body();
    legs(1);
    if (c.part('claws', 'none') === 'pincers')
      for (const s of [-1, 1] as const)
        pincer(
          c,
          [
            [20, s * 22, 76],
            [46, s * 52, 74],
            [72, s * 44, 66],
          ],
          46,
          coat,
          s
        );
    headEnd();
  } else {
    headEnd();
    if (c.part('claws', 'none') === 'pincers')
      for (const s of [-1, 1] as const)
        pincer(
          c,
          [
            [20, s * 22, 76],
            [46, s * 52, 74],
            [72, s * 44, 66],
          ],
          46,
          coat,
          s
        );
    body();
    legs(1);
  }
}

const KINDS: Readonly<Record<string, (c: Clay) => void>> = {
  spider,
  scorpion,
  crab,
  beetle,
  wasp,
  centipede,
  mantid,
};

export function drawBug(c: Clay): void {
  const kind = c.part('kind', 'spider');
  // A wasp hangs in the air until it is dead.
  if (kind === 'wasp' && c.pose !== STILL) {
    const { phase, lie, prop } = c.pose;
    const down = lie > 0 ? 62 * Math.min(1, lie) * (1 - prop * 0.3) : Math.sin(phase * TAU) * 5;
    return wasp(c.with({}, {}, 1, [c.ox, c.oy + down * c.k]));
  }
  (KINDS[kind] ?? spider)(c);
}

/** One small insect for a swarm. */
export function speck(c: Clay, [x, y]: Pt, size: number, colour: string, seed: number): void {
  const { pen } = c;
  const a = jitter(seed) * 2 - 1;
  pen.solid(ellipse(x - size * 0.7, y - size * 0.6, size * 0.8, size * 0.4, 0.6 + a), '#dce8ee', {
    shade: 0,
    line: 0.8,
    alpha: 0.75,
  });
  pen.solid(ellipse(x + size * 0.5, y - size * 0.8, size * 0.8, size * 0.4, -0.7 + a), '#dce8ee', {
    shade: 0,
    line: 0.8,
    alpha: 0.75,
  });
  pen.solid(
    ellipse(x, y, size, size * 0.66, a),
    mix(colour, shadeOf(colour), jitter(seed + 3) * 0.6),
    { shade: size * 0.2 }
  );
}
