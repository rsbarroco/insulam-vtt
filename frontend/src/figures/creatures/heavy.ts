// ============================================
// The heavy walkers: golems and apes; and swarms, which are many of the small
// ============================================

import { ellipse, jitter, tube, type Path, type Pt } from '../pen';
import { STILL, TAU, type Pose } from '../motion';
import { fur } from '../parts/texture';
import { Clay, comb, eye, far, horn, INK, lightOf, lineOf, mix, shadeOf, type P3 } from './clay';
import { speck } from './bugs';
import { drawBeastHead, drawHorns, type Coat } from './heads';
import { drawFish } from './crawl';
import { drawBird } from './air';
import { drawLimb } from './strange';
import { drawQuadruped } from './quadruped';

const flat =
  (c: Clay) =>
  (points: Path): Path =>
    points.map(([x, y, corner]) => {
      const at = [c.ox + x * c.k, c.oy + y * c.k] as const;
      return corner ? [at[0], at[1], corner] : at;
    });

/** A place on the ground `y` units down the drawing from the middle of the stance. */
const foot = (y: number): P3 => [0, 0, -y];

export function drawGolem(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const make = c.part('make', 'stone');
  const hide = c.colour('hide', '#9a9a98');
  const trim = c.colour('mark', '#6f7682');
  const glow = c.colour('eyes', '#7fd0f0');
  const line = lineOf(hide);
  const hard = make !== 'clay';
  const m = (points: Path): Path => q(hard ? points.map(([x, y]) => [x, y, 1] as Pt) : points);
  const metal = make === 'iron' || make === 'shield';
  const light = metal ? 0.75 : 0.45;
  const plate = (points: Path, tone: string, inside?: (path: Path) => void) => {
    const path = m(points);
    pen.solid(path, tone, { shade: 8, light });
    inside?.(path);
  };
  const joint = (x: number, y: number, r: number, tone: string) =>
    pen.solid(q(ellipse(x, y, r, r)), tone, { shade: 3, light });
  const cracks = (path: Path, lines: Path[]) => {
    if (make === 'stone' || make === 'clay')
      pen.within(path, (b) =>
        lines.forEach((l) => b.stroke(q(l), 3.2 * k, line, make === 'clay' ? 0.35 : 0.6))
      );
    if (metal)
      pen.within(path, (b) =>
        lines.forEach((l) =>
          l.slice(0, 2).forEach(([x, y]) => {
            b.fill(q(ellipse(x, y, 3.6, 3.6)), trim);
            b.fill(q(ellipse(x - 1, y - 1, 1.4, 1.4)), lightOf(trim, 0.7));
          })
        )
      );
  };
  const leg = (side: 1 | -1) =>
    c.leg(side < 0 ? 0 : 0.5, foot(side < 0 ? 8 : -4), 104, () => legAt(side), -side, 24);
  const legAt = (side: 1 | -1) => {
    const tone = side < 0 ? hide : far(hide);
    const [x, y] = side < 0 ? [-36, 8] : [40, -4];
    joint(x, y - 62, 24, side < 0 ? trim : far(trim));
    plate(
      [
        [x - 24, y - 112],
        [x + 24, y - 114],
        [x + 22, y - 66],
        [x - 24, y - 64],
      ],
      tone
    );
    plate(
      [
        [x - 28, y - 60],
        [x + 26, y - 62],
        [x + 30, y - 14],
        [x - 30, y - 12],
      ],
      tone,
      (p) =>
        cracks(p, [
          [
            [x - 14, y - 50],
            [x - 4, y - 36],
            [x - 12, y - 22],
          ],
        ])
    );
    plate(
      front
        ? [
            [x - 32, y - 18],
            [x + 26, y - 20],
            [x + 46, y - 4],
            [x + 42, y + 10],
            [x - 30, y + 12],
          ]
        : [
            [x - 32, y - 18],
            [x + 34, y - 20],
            [x + 38, y + 2],
            [x - 32, y + 8],
          ],
      tone
    );
  };
  const armOf = (side: 1 | -1) =>
    c.arm(side < 0, q([side < 0 ? [-92, -206] : [92, -212]])[0], () => armAt(side), 0.9);
  const armAt = (side: 1 | -1) => {
    const tone = side < 0 ? hide : far(hide);
    const X = side < 0 ? -1 : 1;
    const y = side < 0 ? 0 : -8;
    plate(
      [
        [X * 74, -226 + y],
        [X * 112, -214 + y],
        [X * 116, -160 + y],
        [X * 82, -156 + y],
      ],
      tone
    );
    joint(X * 102, -148 + y, 19, side < 0 ? trim : far(trim));
    plate(
      [
        [X * 82, -146 + y],
        [X * 122, -146 + y],
        [X * 132, -88 + y],
        [X * 88, -84 + y],
      ],
      tone,
      (p) =>
        cracks(p, [
          [
            [X * 100, -132 + y],
            [X * 110, -110 + y],
            [X * 102, -96 + y],
          ],
        ])
    );
    plate(
      [
        [X * 84, -86 + y],
        [X * 130, -90 + y],
        [X * 138, -58 + y],
        [X * 124, -36 + y],
        [X * 92, -38 + y],
        [X * 80, -60 + y],
      ],
      side < 0 ? lightOf(hide, 0.08) : tone
    );
    if (front)
      for (const d of [0, 11, 22])
        pen.stroke(
          q([
            [X * (96 + d), -58 + y],
            [X * (96 + d), -40 + y],
          ]),
          3 * k,
          line,
          0.65
        );
  };
  leg(1);
  armOf(1);
  leg(-1);
  plate(
    [
      [-54, -128],
      [56, -130],
      [48, -94],
      [2, -84],
      [-46, -92],
    ],
    metal ? trim : shadeOf(hide, 0.12)
  );
  plate(
    [
      [-86, -196],
      [-70, -232],
      [-24, -246],
      [32, -248],
      [76, -234],
      [92, -198],
      [72, -138],
      [36, -116],
      [-32, -114],
      [-70, -136],
    ],
    hide,
    (p) =>
      cracks(p, [
        [
          [-60, -210],
          [-44, -184],
          [-56, -160],
          [-40, -140],
        ],
        [
          [60, -214],
          [48, -190],
          [58, -166],
        ],
      ])
  );
  if (metal && front) {
    pen.solid(q(ellipse(6, -178, 26, 25)), trim, { shade: 4, contour: false });
    pen.solid(q(ellipse(6, -178, 16, 15)), glow, { shade: 2, light: 0.9, contour: false });
    pen.flat(q(ellipse(1, -184, 5, 4)), '#ffffff', 0.9);
  } else if (metal)
    for (const y of [-206, -186, -166, -146])
      pen.stroke(
        q([
          [-44, y],
          [2, y + 4],
          [48, y],
        ]),
        4 * k,
        line,
        0.5
      );
  if (make === 'stone' && front) {
    const rune = q([
      [-6, -206],
      [18, -190],
      [-8, -174],
      [18, -158],
      [-4, -144],
    ]);
    pen.stroke(rune, 9 * k, shadeOf(hide, 0.6), 0.8);
    pen.stroke(rune, 5 * k, glow, 0.95);
  }
  if (make === 'clay')
    for (const [x, y] of [
      [-40, -200],
      [36, -206],
      [-20, -150],
      [30, -150],
    ])
      pen.flat(q(ellipse(x, y, 13, 8, 0.3)), lightOf(hide, 0.4), 0.4);
  if (metal)
    for (const X of [-1, 1])
      plate(
        [
          [X * 58, -238],
          [X * 86, -252],
          [X * 124, -232],
          [X * 128, -198],
          [X * 96, -188],
          [X * 66, -202],
        ],
        X < 0 ? trim : far(trim)
      );
  // The head, small and set low between the shoulders.
  const [hx, hy] = [6, -262];
  if (make === 'shield') {
    plate(
      [
        [hx - 34, hy + 14],
        [hx - 36, hy - 18],
        [hx - 18, hy - 38],
        [hx + 20, hy - 40],
        [hx + 38, hy - 20],
        [hx + 36, hy + 12],
        [hx + 4, hy + 26],
      ],
      hide
    );
    pen.solid(
      q([
        [hx + 2, hy - 54, 1],
        [hx + 14, hy - 30, 1],
        [hx + 4, hy + 2, 1],
        [hx - 8, hy - 30, 1],
      ]),
      trim,
      { shade: 2 }
    );
  } else
    plate(
      [
        [hx - 32, hy + 18],
        [hx - 36, hy - 14],
        [hx - 22, hy - 38],
        [hx + 22, hy - 40],
        [hx + 38, hy - 16],
        [hx + 34, hy + 16],
        [hx + 14, hy + 30],
        [hx - 16, hy + 30],
      ],
      lightOf(hide, 0.06)
    );
  if (front) {
    const s = c.with({}, {}, 1, [c.ox + hx * k, c.oy + hy * k]).spot([0, 0, 0], 1);
    pen.flat(
      s.ps([
        [-26, -11],
        [32, -13],
        [32, 5],
        [-24, 7],
      ]),
      mix(INK, hide, 0.16),
      0.92
    );
    eye(pen, s, -9, -3, 7, 4.6, { iris: glow, kind: 'glow', scowl: 4 });
    eye(pen, s, 19, -4, 6, 4.4, { iris: glow, kind: 'glow', scowl: 4, inner: -1 });
    if (metal)
      for (const x of [-6, 3, 12, 21])
        pen.stroke(
          s.ps([
            [x, 12],
            [x, 22],
          ]),
          3 * k,
          line,
          0.85
        );
    else
      pen.stroke(
        s.ps([
          [-10, 18],
          [6, 20],
          [24, 16],
        ]),
        4 * k,
        line,
        0.85
      );
  }
  armOf(-1);
}

/** Apes, and beasts that rise on their hind legs like them. */
export function drawApe(c: Clay): void {
  const { pen, front, k } = c;
  const q = flat(c);
  const hide = c.colour('hide', '#4f4752');
  const coat: Coat = {
    hide,
    belly: c.colour('belly', '#a48a80'),
    mark: c.colour('mark', shadeOf(hide, 0.4)),
    horn: c.colour('horn', '#e4d6b8'),
    eyes: c.colour('eyes', '#c9822b'),
  };
  const claws = c.part('hands', 'plain') === 'claws';
  const upright = c.part('pose', 'knuckles') === 'upright';
  const lift = upright ? 34 : 0;
  const limbOf = (l: Path, w: number[]) =>
    tube(
      q(l),
      w.map((v) => v * k)
    );
  const leg = (side: 1 | -1) =>
    c.leg(side < 0 ? 0 : 0.5, foot(side < 0 ? 6 : -6), 84 + lift, () => legAt(side), -side, 22);
  const legAt = (side: 1 | -1) => {
    const tone = side < 0 ? hide : far(hide);
    const [x, y] = side < 0 ? [-42, 6] : [48, -6];
    pen.solid(
      q(
        front
          ? [
              [x - 26, y - 12],
              [x + 10, y - 16],
              [x + 38, y - 4],
              [x + 38, y + 8],
              [x, y + 12],
              [x - 28, y + 6],
            ]
          : [
              [x - 24, y - 12],
              [x + 20, y - 18],
              [x + 32, y - 8],
              [x + 22, y + 4],
              [x - 24, y + 8],
            ]
      ),
      claws ? tone : side < 0 ? coat.belly : far(coat.belly),
      { shade: 3 }
    );
    if (claws && front)
      for (const d of [10, 24, 38])
        horn(
          pen,
          q([
            [x + d - 6, y + 2],
            [x + d + 4, y + 6],
            [x + d + 9, y + 14],
          ]),
          8 * k,
          coat.horn
        );
    const path = limbOf(
      [
        [x * 0.7, y - 90 - lift],
        [x * 1.18, y - 46 - lift * 0.4],
        [x * 0.98, y - 8],
      ],
      [66, 52, 36]
    );
    pen.solid(path, tone, { shade: 8, inside: (b) => fur(b, path, tone, 3) });
  };
  // On its knuckles it walks on its arms as well.
  const arms = (side: 1 | -1) => {
    const root = q([side < 0 ? [-64, upright ? -204 : -168] : [70, upright ? -206 : -172]])[0];
    if (upright || c.pose.step === null) return c.arm(side < 0, root, () => armAt(side), 0.95);
    c.leg(side < 0 ? 0.5 : 0, foot(side < 0 ? 0 : -16), 150, () => armAt(side), 1, 20);
  };
  const armAt = (side: 1 | -1) => {
    const tone = side < 0 ? hide : far(hide);
    const l: Path = upright
      ? side < 0
        ? [
            [-66, -204],
            [-116, -166],
            [-124, -110],
          ]
        : [
            [70, -208],
            [118, -176],
            [132, -126],
          ]
      : side < 0
        ? [
            [-62, -170],
            [-110, -104],
            [-104, -18],
          ]
        : [
            [70, -172],
            [118, -112],
            [118, -34],
          ];
    const [x, y] = l[2];
    const path = limbOf(l, [68, 54, 42]);
    pen.solid(
      q(ellipse(x + 2, y + 10, 23, 18)),
      claws ? tone : side < 0 ? coat.belly : far(coat.belly),
      { shade: 4 }
    );
    if (claws)
      for (const d of [-14, 0, 14])
        horn(
          pen,
          q([
            [x + d, y + 18],
            [x + d + 2, y + 32],
            [x + d + 7, y + 43],
          ]),
          9 * k,
          coat.horn
        );
    else if (front)
      for (const d of [-7, 3, 12])
        pen.stroke(
          q([
            [x + d, y + 6],
            [x + d + 1, y + 22],
          ]),
          2.6 * k,
          lineOf(coat.belly),
          0.6
        );
    pen.solid(path, tone, { shade: 8, inside: (b) => fur(b, path, tone, 7) });
  };
  const tail = () => {
    if (c.part('tail', 'none') === 'none') return;
    const line: Path = front
      ? [
          [-52, -90],
          [-128, -152],
          [-166, -140],
          [-168, -84],
        ]
      : [
          [-20, -66],
          [-4, -112],
          [-26, -98],
          [-30, -34],
        ];
    pen.solid(limbOf(line, [15, 14, 12, 9]), hide, { shade: 3 });
    const [x, y] = line[3];
    pen.solid(q(ellipse(x, y + 4, 9, 14)), coat.mark, { shade: 3 });
  };
  if (front) tail();
  leg(1);
  arms(1);
  leg(-1);
  if (!front) arms(-1);
  const Y = -lift;
  const trunk = q([
    [-60, -60 + Y],
    [-78, -120 + Y],
    [-80, -176 + Y],
    [-48, -212 + Y],
    [10, -222 + Y],
    [66, -208 + Y],
    [90, -172 + Y],
    [80, -112 + Y],
    [64, -58 + Y],
    [4, -44 + Y],
  ]);
  pen.solid(trunk, hide, { shade: 13, inside: (b) => fur(b, trunk, hide, 11) });
  if (front && c.part('chest', 'bare') === 'bare') {
    const chest = q([
      [-36, -168 + Y],
      [-4, -180 + Y],
      [44, -178 + Y],
      [66, -150 + Y],
      [48, -104 + Y],
      [10, -78 + Y],
      [-26, -100 + Y],
    ]);
    pen.solid(chest, coat.belly, { shade: 6, contour: false });
    pen.stroke(
      q([
        [-24, -136 + Y],
        [2, -124 + Y],
        [16, -138 + Y],
        [36, -124 + Y],
        [58, -140 + Y],
      ]),
      3.4 * k,
      lineOf(coat.belly),
      0.6
    );
    pen.stroke(
      q([
        [14, -170 + Y],
        [16, -138 + Y],
        [12, -86 + Y],
      ]),
      2.8 * k,
      lineOf(coat.belly),
      0.45
    );
  }
  if (c.part('collar', 'none') === 'feathers') {
    const line = (
      front
        ? [
            [-56, -194],
            [-30, -176],
            [0, -166],
            [32, -168],
            [64, -186],
          ]
        : [
            [-60, -200],
            [-28, -184],
            [4, -178],
            [36, -186],
            [66, -204],
          ]
    ).map(([x, y]) => q([[x, y + Y]])[0] as unknown as [number, number]);
    pen.solid(comb(line, [38 * k, 30 * k], [0, 1], 0.8), coat.mark, { shade: 4 });
  }
  if (front) arms(-1);
  else tail();
  const at = q([[front ? 14 : 8, (front ? -222 : -232) + Y]])[0];
  const u = (Number(c.part('headSize', '125')) / 100) * k;
  const horns = c.part('horns', 'none');
  drawHorns(pen, front, horns, coat.horn, at[0], at[1], u, false);
  drawBeastHead(
    pen,
    front,
    c.part('head', 'ape'),
    { ...coat, belly: c.colour('face', coat.belly) },
    at[0],
    at[1],
    u
  );
  drawHorns(pen, front, horns, coat.horn, at[0], at[1], u, true);
}

/** Each of a swarm moves in its own time. */
const late = (pose: Pose, i: number): Pose => {
  if (pose === STILL) return pose;
  const by = (i * 0.37) % 1;
  const own = { ...pose, phase: (pose.phase + by) % 1 };
  return pose.step === null ? own : { ...own, step: (pose.step + by) % 1 };
};

// ── Swarms ──────────────────────────────────────────────────────────────────

const HANDS: ReadonlyArray<P3> = [
  [-62, -44, 0],
  [44, -52, 0],
  [-6, 0, 0],
  [-66, 52, 0],
  [70, 36, 0],
  [10, 74, 0],
];
const PLACES: ReadonlyArray<P3> = [
  [-70, -40, 0],
  [0, -66, 0],
  [66, -34, 0],
  [-44, 18, 0],
  [32, 6, 0],
  [-78, 62, 0],
  [84, 34, 0],
  [2, 62, 0],
  [58, 76, 0],
];

export function drawSwarm(c: Clay): void {
  const kind = c.part('kind', 'rats');
  const { pen, front, k, ox, oy } = c;
  const at = (x: number, y: number): [number, number] => [ox + x * k, oy + y * k];
  if (kind === 'insects') {
    const hide = c.colour('hide', '#5b4a3c');
    const spots = Array.from({ length: 74 }, (_, i) => {
      const [a, r] = [jitter(i) * Math.PI * 2, Math.sqrt(jitter(i + 100))];
      return [Math.cos(a) * r * 112, -112 + Math.sin(a) * r * 104, jitter(i + 200)] as const;
    }).sort((p, q) => p[1] - q[1]);
    const { phase, lie } = c.pose;
    const live = c.pose === STILL || lie > 0 ? 0 : 7;
    spots.forEach(([x0, y0, s], i) => {
      const turn = (phase + jitter(i + 300)) * TAU;
      const [x, y] = [x0 + Math.cos(turn) * live, y0 + Math.sin(turn * (i % 2 ? 1 : 2)) * live];
      speck(c, at(x, y), (5.4 + s * 4.4) * k, i % 5 ? hide : c.colour('mark', '#c9822b'), i);
    });
    return;
  }
  if (kind === 'claws') {
    const skin = c.colour('hide', '#9aa383');
    HANDS.map(([a, s]) => c.at([a, s, 0]))
      .sort((p, q) => p[1] - q[1])
      .forEach(([x, y], i) =>
        drawLimb(
          c.with(
            { stub: 'stub' },
            { hide: i % 3 ? skin : shadeOf(skin, 0.2) },
            0.62,
            [x - 12 * k, y],
            late(c.pose, i)
          )
        )
      );
    return;
  }
  if (kind === 'snakes') {
    const hides = [
      c.colour('hide', '#6d8045'),
      c.colour('mark', '#8a6a3a'),
      shadeOf(c.colour('hide', '#6d8045'), 0.25),
    ];
    PLACES.map(([a, s]) => c.at([a, s, 0]))
      .sort((p, q) => p[1] - q[1])
      .forEach(([x, y], i) => {
        const flip = i % 2 ? -1 : 1;
        const p = (dx: number, dy: number): Pt => [x + dx * flip * k, y + dy * k];
        const tone = hides[i % 3];
        pen.solid(
          tube(
            [p(-56, 4), p(-34, -12), p(-10, 6), p(14, -6), p(24, -24), p(16, -44), p(30, -54)],
            [3, 10, 14, 15, 14, 13, 12].map((w) => w * k)
          ),
          tone,
          { shade: 2.6 }
        );
        const s = c.with({}, {}, 1, [p(32, -57)[0], p(32, -57)[1]]).spot([0, 0, 0], 1);
        pen.solid(s.ps(ellipse(2, 0, 13, 9, 0.2)), tone, { shade: 2.4 });
        if (front) {
          for (const e of [-2, 7]) {
            pen.flat(s.ps(ellipse(e, -3, 2.6, 2.6)), c.colour('eyes', '#f0c63c'));
            pen.flat(s.ps(ellipse(e + 0.4, -3, 1, 2)), '#180f1c');
          }
          pen.stroke(
            s.ps([
              [13, 3],
              [19, 6],
              [24, 4],
            ]),
            2 * k,
            '#c0344a',
            1
          );
        }
      });
    return;
  }
  // Rats, bats, ravens and piranhas are the creatures themselves, small.
  const flying = kind === 'bats' || kind === 'ravens';
  const spots = flying
    ? ([
        [-92, -70, 0.42],
        [66, -40, 0.46],
        [-24, -146, 0.46],
        [94, -150, 0.42],
        [-104, -190, 0.38],
        [30, -222, 0.42],
        [-22, -44, 0.5],
      ] as const)
    : PLACES.map(([a, s]) => {
        const [x, y] = c.at([a * 1.02, s, 0]);
        return [(x - ox) / k, (y - oy) / k, kind === 'fish' ? 0.36 : 0.44] as const;
      });
  [...spots]
    .sort((p, q) => p[1] - q[1])
    .forEach(([x, y, s], i) => {
      const own = c.with(
        { span: '86' },
        i % 3 === 2 ? { hide: shadeOf(c.colour('hide', '#7a6a62'), 0.2) } : {},
        s,
        at(x, y + (flying ? 20 : 0)),
        late(c.pose, i)
      );
      if (flying) drawBird(own);
      else if (kind === 'fish') drawFish(own);
      else drawQuadruped(own);
    });
}
