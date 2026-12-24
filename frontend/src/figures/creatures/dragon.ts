// ============================================
// Dragons: one build from hatchling to ancient, and beasts on two legs
//
// Age grows the neck, the wings, the horns and the bulk and shrinks the head
// for its body. Kind chooses the horns, the crest and the tail's end.
// ============================================

import { ellipse, tube, type Path, type Pt } from '../pen';
import { scales } from '../parts/texture';
import { Clay, comb, far, horn, lightOf, lineOf, mix, shadeOf, type P3 } from './clay';
import { drawBeastHead, drawHorns, type Coat } from './heads';
import { featherWing, skinWing } from './wings';

export interface Age {
  body: number;
  neck: number;
  head: number;
  wing: number;
  horn: number;
  tail: number;
}

const AGES: Readonly<Record<string, Age>> = {
  wyrmling: { body: 0.78, neck: 0.62, head: 1.0, wing: 0.66, horn: 0.6, tail: 0.8 },
  young: { body: 0.92, neck: 0.86, head: 0.92, wing: 0.92, horn: 0.85, tail: 0.95 },
  adult: { body: 1.04, neck: 1.02, head: 0.88, wing: 1.14, horn: 1.05, tail: 1.05 },
  ancient: { body: 1.14, neck: 1.12, head: 0.86, wing: 1.26, horn: 1.3, tail: 1.12 },
};

function coatOf(c: Clay): Coat & { wing: string } {
  const hide = c.colour('hide', '#b8483f');
  return {
    hide,
    belly: c.colour('belly', lightOf(hide, 0.5)),
    mark: c.colour('mark', shadeOf(hide, 0.45)),
    horn: c.colour('horn', '#e9dcc0'),
    eyes: c.colour('eyes', '#f0c63c'),
    wing: c.colour('wing', mix(hide, '#e08a4a', 0.3)),
  };
}

/** Belly plates down a neck or chest, on the side that faces the viewer. */
function plates(
  c: Clay,
  onto: Path,
  line: readonly P3[],
  widths: readonly number[],
  belly: string,
  step = 9
): void {
  if (!c.front) return;
  const strip = c.limb(line, widths);
  c.pen.within(onto, (b) => {
    b.fill(strip, belly);
    const pts = line.map(c.at);
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [nx, ny] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
      const w = ((widths[i] + widths[i + 1]) / 4) * c.k;
      for (let d = step - (total % step); d < l; d += step) {
        const [x, y] = [p[0] + ((q[0] - p[0]) * d) / l, p[1] + ((q[1] - p[1]) * d) / l];
        b.stroke(
          [
            [x - nx * w, y - ny * w],
            [x + ((q[0] - p[0]) / l) * 3, y + ((q[1] - p[1]) / l) * 3],
            [x + nx * w, y + ny * w],
          ],
          1.8 * c.k,
          lineOf(belly),
          0.5
        );
      }
      total += l;
    }
  });
}

/** Spikes along a line of the back. */
function spikes(c: Clay, line: readonly P3[], size: readonly number[], colour: string): void {
  line.forEach((p, i) => {
    const [x, y] = c.at(p);
    const l = size[i % size.length] * c.k;
    c.pen.solid(
      [
        [x - l * 0.42, y + l * 0.3, 1],
        [x - l * (c.front ? 0.44 : 0.3), y - l * 0.95, 1],
        [x + l * 0.46, y + l * 0.34, 1],
      ],
      colour,
      { shade: l * 0.12 }
    );
  });
}

const curve = (p: P3, q: P3, r: P3, n: number): P3[] =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return [0, 1, 2].map(
      (j) => (1 - t) ** 2 * p[j] + 2 * t * (1 - t) * q[j] + t * t * r[j]
    ) as unknown as P3;
  });

export function drawDragon(c: Clay): void {
  const age = AGES[c.part('age', 'adult')] ?? AGES.adult;
  const coat = coatOf(c);
  const { pen, front } = c;
  const g = c.with({}, {}, age.body);
  const { at, k } = g;
  const hide = coat.hide;
  const hatch = c.part('age', 'adult') === 'wyrmling';
  const crest = c.part('crest', 'spikes');
  const horns = c.part('horns', 'dragon');
  const turtle = c.part('shell', 'none') === 'shell';

  const headAt: P3 = front
    ? [112 * age.neck + 8, 0, 100 + 96 * age.neck]
    : [84 * age.neck, 0, 96 + 82 * age.neck];
  const neckLine: P3[] = front
    ? [
        [40, 0, 78],
        [80, 0, 96 + 12 * age.neck],
        [78 * age.neck + 8, 0, 112 + 52 * age.neck],
        [headAt[0] - 8, 0, headAt[2] - 6],
      ]
    : [
        [36, 0, 84],
        [62, 0, 100 + 10 * age.neck],
        [66 * age.neck, 0, 106 + 48 * age.neck],
        [headAt[0], 0, headAt[2] - 12],
      ];

  const leg = (fore: boolean, side: 1 | -1) => {
    const at0: P3 = [(fore ? 46 : -44) - side * (fore ? 7 : -5), side * 34, 0];
    const turn = fore === side > 0 ? 0 : 0.5;
    const made = g.leg(turn, at0, 62, () => legAt(fore, side), fore ? 1 : -1, 17);
    return { ...made, path: g.legPath(turn, at0, 62, made.path, fore ? 1 : -1, 17) };
  };
  const legAt = (fore: boolean, side: 1 | -1): { path: Path; tone: string } => {
    const tone = side < 0 ? far(hide) : hide;
    const s = side * 27;
    const x = (fore ? 46 : -44) - side * (fore ? 7 : -5);
    const path = fore
      ? g.limb(
          [
            [x - 4, s * 0.8, 74],
            [x - 11, s * 1.25, 46],
            [x + 4, s * 1.25, 24],
            [x + 5, s * 1.25, 6],
          ],
          [36, 27, 19, 17],
          'cut'
        )
      : g.limb(
          [
            [x + 2, s * 0.8, 66],
            [x + 16, s * 1.3, 44],
            [x - 8, s * 1.3, 25],
            [x + 2, s * 1.3, 6],
          ],
          [50, 35, 20, 17],
          'cut'
        );
    if (c.part('legs', 'claws') === 'flippers') {
      const hip = g.spot([x - 4, side * 30, 46], 1);
      const [a, b] = front ? [side > 0 ? -1 : 1, 1] : [side > 0 ? 1 : -1, side > 0 ? 1 : 0.4];
      return {
        path: tube(
          hip.ps([
            [0, -8],
            [a * 30, 22 * b + 4],
            [a * 62, 42 * b + 4],
          ]),
          [34 * k, 32 * k, 9 * k]
        ),
        tone,
      };
    }
    const u = g.spot([x + 6, s * 1.27, 4], 1);
    for (const [dx, dy] of front
      ? [
          [4, 7],
          [15, 4],
          [23, -2],
        ]
      : [
          [10, -8],
          [20, -4],
          [22, 3],
        ])
      horn(
        pen,
        u.ps([
          [dx - 3, dy - 3],
          [dx + 4, dy - 3],
          [dx + 9, dy + 3],
        ]),
        7 * k,
        side < 0 ? far(coat.horn) : coat.horn
      );
    pen.solid(
      u.ps([
        [-13, -8],
        [2, -12],
        [18, -6],
        [22, 1],
        [12, 6],
        [-4, 7],
        [-14, 2],
      ]),
      tone,
      { shade: 2.6 }
    );
    return { path, tone };
  };

  const tail = () => c.wag(0.055, at([-46, 0, 60]), tailAt);
  const tailAt = () => {
    const t = age.tail;
    const line: P3[] = front
      ? [
          [-50, 0, 64],
          [-86 * t, -14, 44],
          [-124 * t, -30, 26],
          [-150 * t, -4, 18],
          [-160 * t, 34, 22],
        ]
      : [
          [-44, 4, 64],
          [-80 * t, 10, 34],
          [-112 * t, 22, 12],
          [-122 * t, 60, 6],
          [-98 * t, 92, 10],
        ];
    const path = g.limb(line, [52, 38, 25, 14, 5]);
    const [x, y] = at(line[4]);
    const [px, py] = at(line[3]);
    const l = Math.hypot(x - px, y - py);
    const [dx, dy] = [(x - px) / l, (y - py) / l];
    const q = (points: Path): Path =>
      points.map(([a, b, corner]) => {
        const p = [x + (dx * a - dy * b) * k, y + (dy * a + dx * b) * k] as const;
        return corner ? [p[0], p[1], corner] : p;
      });
    const end = c.part('tail', 'blade');
    if (end === 'blade')
      pen.solid(
        q([
          [-10, 0],
          [-6, -15, 1],
          [8, -9],
          [28, 0, 1],
          [8, 9],
          [-6, 15, 1],
        ]),
        coat.mark,
        { shade: 3 }
      );
    if (end === 'fan')
      pen.solid(
        q([
          [-14, 0],
          [-8, -14, 1],
          [6, -13],
          [16, -22, 1],
          [16, -7],
          [30, 0, 1],
          [16, 7],
          [16, 22, 1],
          [6, 13],
          [-8, 14, 1],
        ]),
        coat.wing,
        { shade: 3 }
      );
    pen.solid(path, front ? shadeOf(hide, 0.08) : hide, {
      shade: 7 * k,
      inside: (b) =>
        hatch ? undefined : scales(b, path, front ? shadeOf(hide, 0.08) : hide, 15 * k),
    });
    if (end === 'club') pen.solid(ellipse(x, y, 17 * k, 14 * k), coat.horn, { shade: 4 });
    if (crest !== 'none')
      spikes(
        g,
        curve(
          [line[0][0] - 6, 0, 88],
          [line[1][0], line[1][1], line[1][2] + 24],
          [line[2][0], line[2][1], line[2][2] + 13],
          hatch ? 3 : 5
        ),
        [17, 15, 13, 10, 8],
        coat.mark
      );
  };

  const wing = (near: boolean) => {
    if (c.part('wings', 'skin') === 'none') return;
    const root = at([22, near ? 20 : -16, 104]);
    const r = age.wing * k;
    const left = near === front;
    const out: [number, number] = left ? [-134 * r, 26 * r] : [124 * r, -8 * r];
    const frame = {
      root: [root[0], root[1]] as const,
      out: (near ? out : [out[0], out[1] - 26 * r]) as [number, number],
      up: [left ? -20 * r : 22 * r, -138 * r] as const,
      far: !near,
    };
    c.winged(false, () =>
      skinWing(pen, frame, coat.wing, hide, c.part('age', 'adult') === 'ancient')
    );
  };

  const torso = g.limb(
    [
      [-52, 0, 62],
      [-10, 0, 70],
      [42, 0, 72],
    ],
    [66, 72, 78]
  );
  const neck = g.limb(neckLine, [62, 48 + 4 * age.neck, 36, 31]);
  const body = () => {
    const legs = [leg(false, 1), leg(true, 1)];
    const paths = [torso, g.ball([-46, 20, 60], 33, 34), ...legs.map((l) => l.path), neck];
    c.mass(paths, hide, { shade: 9 * k });
    if (!hatch)
      pen.withinAny([torso], (b) => {
        for (const [a, h] of [
          [-52, 82],
          [-38, 92],
          [-26, 80],
          [-12, 96],
          [-8, 82],
          [8, 92],
          [14, 78],
          [-20, 66],
          [0, 66],
        ]) {
          const [x, y] = at([a, 14, h]);
          b.stroke(
            [
              [x - 6 * k, y - 2 * k],
              [x, y + 4 * k],
              [x + 6 * k, y - 2 * k],
            ],
            1.9 * k,
            shadeOf(hide, 0.55),
            0.75
          );
        }
      });
    if (front) {
      const chest: P3[] = [
        [headAt[0] - 4, 4, headAt[2] - 26],
        [84 * age.neck + 12, 4, 108 + 44 * age.neck],
        [86, 4, 92 + 8 * age.neck],
        [66, 6, 62],
        [40, 10, 40],
      ];
      plates(g, neck, chest, [20, 26, 34, 44, 40], coat.belly);
      plates(g, torso, chest.slice(2), [34, 46, 44], coat.belly);
    }
    g.crease([at([-26, 30, 84]), at([-16, 30, 62]), at([-24, 30, 44])], hide, 2.8, 0.7);
    g.crease([at([26, 27, 88]), at([22, 27, 66]), at([28, 27, 46])], hide, 2.6, 0.6);
  };

  const ridge = () => {
    if (crest === 'none' || turtle) return;
    const n = hatch ? 4 : 6;
    const back = curve([-50, 0, 96], [-10, 0, 106], [34, 0, 112], hatch ? 3 : 4);
    const up = front
      ? curve(
          [48, 0, 110],
          [60 * age.neck, 0, 124 + 30 * age.neck],
          [headAt[0] - 38, 0, headAt[2] - 4],
          n
        )
      : curve(
          [44, 0, 112],
          [50 * age.neck, 0, 126 + 24 * age.neck],
          [headAt[0] - 14, 0, headAt[2] - 2],
          n
        );
    if (crest === 'mane') {
      const line = [...back.slice(-1), ...up].map((p) => at(p) as [number, number]);
      pen.solid(comb(line, [26 * k, 18 * k, 30 * k], [-0.8, -0.58], 7), coat.mark, {
        shade: 3,
        light: 0.7,
      });
      spikes(g, back.slice(0, -1), [13], coat.mark);
    } else if (crest === 'sail') {
      const line = [...back.slice(-2), ...up];
      const top = line.map(([a, s, h], i) =>
        at([a - 14, s, h + 16 + 13 * Math.sin((i / (line.length - 1)) * Math.PI)])
      );
      const sail = [...line.map(at), ...top.reverse()] as Path;
      pen.solid(sail, coat.wing, { shade: 3 });
      line.forEach((p, i) =>
        pen.stroke([at(p), top[top.length - 1 - i]], 2 * k, lineOf(coat.wing), 0.7)
      );
    } else spikes(g, [...back, ...up], [18, 15, 18, 16, 14, 13], coat.mark);
  };

  const shell = () => {
    const dome = g.spot([-6, 6, 82], 1);
    const path = dome.ps([
      [-86, 20],
      [-74, -26],
      [-34, -54],
      [14, -54],
      [56, -24],
      [74, 24],
      [40, 40],
      [-10, 42],
      [-60, 34],
    ]);
    pen.solid(path, c.colour('shell', '#6b7a52'), { shade: 11 });
    pen.within(path, (b) => {
      const line = lineOf(c.colour('shell', '#6b7a52'));
      for (const l of [
        [
          [-46, -44],
          [-30, -8],
          [-44, 34],
        ],
        [
          [0, -56],
          [8, -10],
          [0, 42],
        ],
        [
          [42, -34],
          [42, -4],
          [34, 40],
        ],
        [
          [-80, -2],
          [-10, -10],
          [70, 0],
        ],
      ] as Path[])
        b.stroke(dome.ps(l), 3.4 * k, line, 0.65);
      b.fill(
        dome.ps(ellipse(-34, -34, 22, 8, -0.5)),
        lightOf(c.colour('shell', '#6b7a52'), 0.5),
        0.5
      );
    });
    pen.solid(
      dome.ps([
        [-90, 18],
        [-10, 38],
        [78, 22],
        [80, 33],
        [-8, 54],
        [-92, 30],
      ]),
      c.colour('horn', '#e9dcc0'),
      { shade: 3 }
    );
    for (const [x, y] of [
      [-40, -50],
      [-6, -58],
      [30, -46],
    ])
      pen.solid(
        dome.ps([
          [x - 9, y + 6, 1],
          [x - 5, y - 15, 1],
          [x + 9, y + 7, 1],
        ]),
        coat.mark,
        { shade: 2 }
      );
  };

  const heads = c.part('heads', 'one') === 'many';
  const drawHead = (p: P3, u: number) => {
    const [x, y] = at(p);
    const id = c.part('head', hatch ? 'hatchling' : 'dragon');
    const big = u * age.horn;
    drawHorns(pen, front, horns, coat.horn, x, y - (big - u) * 14, big, false);
    drawBeastHead(pen, front, id, coat, x, y, u);
    if (crest === 'mane' && front) {
      const s = g.spot(p, u / k);
      for (const l of [
        [
          [34, 27],
          [30, 44],
          [38, 56],
        ],
        [
          [20, 28],
          [12, 44],
          [14, 58],
        ],
      ] as Path[])
        pen.solid(tube(s.ps(l), [5 * u, 4 * u, 1.4 * u]), coat.mark, { shade: 1 });
    }
    drawHorns(pen, front, horns, coat.horn, x, y - (big - u) * 14, big, true);
  };
  const head = () => drawHead(headAt, (age.head / age.body) * k * 0.98);

  const manyHeads = (which: 'far' | 'near') => {
    const list: Array<[P3, P3]> =
      which === 'far'
        ? [
            [
              [58, -40, 172],
              [104, -62, 214],
            ],
            [
              [52, -14, 186],
              [66, -20, 246],
            ],
          ]
        : [
            [
              [52, 24, 168],
              [62, 62, 212],
            ],
            [
              [72, 44, 116],
              [104, 86, 142],
            ],
          ];
    for (const [mid, end] of front ? list : [...list].reverse()) {
      c.mass(
        [g.limb([[34, end[1] * 0.18, 78], mid, end], [44, 29, 25])],
        which === 'far' ? far(hide) : hide,
        { shade: 6 * k }
      );
      drawHead(end, k * 0.66);
    }
  };

  const farLegs = () => {
    for (const fore of front ? [false, true] : [true, false]) {
      const { path, tone } = leg(fore, -1);
      c.mass([path], tone, { shade: 5 * k });
    }
  };

  wing(false);
  if (front) {
    tail();
    farLegs();
    if (heads) manyHeads('far');
    body();
    if (turtle) shell();
    ridge();
    wing(true);
    if (heads) manyHeads('near');
    head();
  } else {
    if (heads) manyHeads('far');
    farLegs();
    body();
    head();
    if (heads) manyHeads('near');
    if (turtle) shell();
    ridge();
    wing(true);
    tail();
  }
}

/** Two-legged: hunting dinosaurs, wyverns, great running birds, and the largest of all. */
export function drawBiped(c: Clay): void {
  const coat = coatOf(c);
  const { pen, front, at, k } = c;
  const hide = coat.hide;
  const feathered = c.part('cover', 'scales') === 'feathers';
  const wings = c.part('wings', 'none');
  const bulk = Number(c.part('bulk', '100')) / 100;
  const spiny = c.part('crest', 'none');
  const headU = Number(c.part('headSize', '110')) / 100;
  const long = c.part('neck', 'short') === 'long';
  const headAt: P3 = long
    ? front
      ? [72, 0, 226]
      : [48, 0, 206]
    : front
      ? [98, 0, 176]
      : [72, 0, 166];
  const hipH = 112;

  const leg = (side: 1 | -1) =>
    c.leg(
      side > 0 ? 0 : 0.5,
      [side * -9, side * 28 * bulk, 0],
      hipH * 0.9,
      () => legAt(side),
      side > 0 ? 1 : -0.4,
      27
    );
  const legAt = (side: 1 | -1) => {
    const s = side * 26 * bulk;
    const x = side * -9 - 8;
    const tone = side < 0 ? far(feathered ? coat.horn : hide) : feathered ? coat.horn : hide;
    const thigh = side < 0 ? far(hide) : hide;
    const w = bulk;
    const u = c.spot([x + 10, s * 1.1, 3], 1);
    for (const [dx, dy] of front
      ? [
          [2, 9],
          [18, 7],
          [32, -1],
        ]
      : [
          [14, -11],
          [30, -7],
          [32, 3],
        ])
      horn(
        pen,
        u.ps([
          [dx - 8, dy - 5],
          [dx + 3, dy - 4],
          [dx + 11, dy + 4],
        ]),
        11 * k,
        side < 0 ? far(coat.horn) : coat.horn
      );
    pen.solid(
      u.ps([
        [-14, -9],
        [2, -13],
        [24, -7],
        [31, 1],
        [16, 8],
        [-4, 9],
        [-15, 2],
      ]),
      tone,
      { shade: 3 }
    );
    const shin = c.limb(
      [
        [x + 14, s, 62],
        [x - 13, s * 1.1, 34],
        [x + 4, s * 1.1, 6],
      ],
      feathered ? [20, 12, 12] : [36 * w, 22 * w, 19 * w],
      'cut'
    );
    const upper = c.limb(
      [
        [x - 2, s * 0.8, hipH - 8],
        [x + 12, s, 62],
      ],
      [62 * w, 34 * w]
    );
    if (feathered) {
      c.mass([shin], tone, { shade: 2 });
      c.mass([upper], thigh, { shade: 7 });
    } else c.mass([upper, shin], thigh, { shade: 7 });
  };
  const tail = () => c.wag(0.05, at([-40, 0, 118]), tailAt);
  const tailAt = () => {
    const end = c.part('tail', 'long');
    if (end === 'fan') {
      const [x, y] = at([-62, 0, 122]);
      for (const d of [-0.5, -0.2, 0.1, 0.4]) {
        const a = Math.PI + (front ? 0.25 : -0.25) + d;
        const [cx, cy] = [Math.cos(a), Math.sin(a)];
        pen.solid(
          tube(
            [
              [x, y],
              [x + cx * 34 * k, y + cy * 34 * k],
              [x + cx * 72 * k, y + cy * 72 * k],
            ],
            [12 * k, 21 * k, 9 * k]
          ),
          d > 0.2 ? coat.mark : coat.wing,
          { shade: 3 }
        );
      }
      return;
    }
    const line: P3[] = front
      ? [
          [-34, 0, 116],
          [-84, -6, 98],
          [-128, -18, 66],
          [-160, 0, 48],
          [-184, 20, 52],
        ]
      : [
          [-30, 0, 118],
          [-74, 6, 92],
          [-108, 14, 50],
          [-132, 40, 26],
          [-116, 74, 18],
        ];
    const path = c.limb(line, [62 * bulk, 44 * bulk, 27 * bulk, 15, 4]);
    pen.solid(path, front ? shadeOf(hide, 0.08) : hide, {
      shade: 8,
      inside: (b) => scales(b, path, front ? shadeOf(hide, 0.08) : hide, 16 * k),
    });
    if (spiny !== 'none')
      spikes(
        c,
        front
          ? curve([-46, 0, 144], [-90, -8, 124], [-130, -18, 78], 5)
          : curve([-40, 0, 150], [-88, 8, 104], [-118, 20, 62], 5),
        [26, 23, 19, 15, 11],
        coat.horn
      );
    if (end === 'sting') {
      const [x, y] = at(line[4]);
      pen.solid(ellipse(x, y, 12 * k, 10 * k), coat.mark, { shade: 3 });
      horn(
        pen,
        [
          [x - 4 * k, y],
          [x - 20 * k, y - 8 * k],
          [x - 30 * k, y - 24 * k],
        ],
        11 * k,
        coat.horn
      );
    }
  };
  const torso = c.limb(
    [
      [-38, 0, 116],
      [4, 0, 124],
      [44, 0, 138],
    ],
    [70 * bulk, 80 * bulk, 66 * bulk]
  );
  const neck = c.limb(
    long
      ? [[34, 0, 142], [62, 0, 160], [58, 0, 192], headAt]
      : [[34, 0, 140], [66, 0, 150], headAt],
    long ? [54, 34, 26, 26] : [66 * bulk, 58 * bulk, 50]
  );
  const body = () => {
    c.mass([torso, neck], hide, { shade: 9 });
    if (front)
      plates(
        c,
        torso,
        [
          [78, 4, 142],
          [60, 8, 112],
          [20, 12, 88],
        ],
        [46, 56, 46],
        coat.belly,
        feathered ? 400 : 10
      );
    if (front && !feathered)
      plates(
        c,
        neck,
        [
          [headAt[0], 4, headAt[2] - 34],
          [86, 4, 146],
          [66, 6, 118],
        ],
        [34, 44, 50],
        coat.belly,
        10
      );
    const pattern = c.part('pattern', 'none');
    pen.withinAny([torso, neck], (b) => {
      for (let i = 0; i < 9; i++) {
        const a = -56 + i * 14;
        if (pattern === 'stripes')
          b.stroke(
            [at([a, 0, 172 + i * 2]), at([a + 4, 16, 140 + i * 2]), at([a - 2, 20, 122])],
            8 * k,
            coat.mark,
            0.75,
            'end'
          );
        else if (!feathered) {
          const [x, y] = at([a, 16, 132 + ((i * 7) % 20)]);
          b.stroke(
            [
              [x - 6 * k, y - 2],
              [x, y + 4 * k],
              [x + 6 * k, y - 2],
            ],
            1.9 * k,
            shadeOf(hide, 0.55),
            0.7
          );
        } else {
          for (const h of [150, 132, 114])
            b.stroke(
              [at([a, 14, h]), at([a - 6, 16, h - 7]), at([a - 14, 14, h - 4])],
              2.6 * k,
              lineOf(hide),
              0.4
            );
        }
      }
    });
    if (spiny !== 'none')
      spikes(
        c,
        [
          ...curve([-40, 0, 154], [0, 0, 172], [36, 0, 172], 4),
          ...curve([44, 0, 174], [60, 0, 192], [headAt[0] - 34, 0, headAt[2] + 18], 3),
        ],
        [28, 30, 27, 23, 18],
        coat.horn
      );
  };
  const arms = (side: 1 | -1) => c.arm(side > 0, at([50, side * 26, 126]), () => armAt(side), 0.7);
  const armAt = (side: 1 | -1) => {
    if (c.part('arms', 'small') === 'none') return;
    const big = c.part('arms', 'small') === 'large' ? 1.7 : 1;
    const tone = side < 0 ? far(hide) : hide;
    c.mass(
      [
        c.limb(
          [
            [50, side * 26, 126],
            [60 + 4 * big, side * 34, 126 - 20 * big],
            [76 + 6 * big, side * 30, 122 - 22 * big],
          ],
          [17 * big, 13 * big, 10 * big]
        ),
      ],
      tone,
      { shade: 3 }
    );
    const [x, y] = at([78 + 6 * big, side * 30, 121 - 22 * big]);
    for (const [dx, dy] of [
      [4, 8],
      [10, 5],
    ])
      horn(
        pen,
        [
          [x, y],
          [x + dx * 0.7 * big * k, y + dy * 0.6 * big * k],
          [x + dx * big * k, y + dy * 1.5 * big * k],
        ],
        5.4 * big * k,
        coat.horn
      );
  };
  const wing = (near: boolean) => c.winged(false, () => wingAt(near));
  const wingAt = (near: boolean) => {
    if (wings === 'none') return;
    const root = at([14, near ? 24 : -20, 150]);
    const left = near === front;
    const r = (wings === 'stub' ? 0.5 : 1.08) * k;
    const out: [number, number] = left ? [-134 * r, 30 * r] : [124 * r, -14 * r];
    const frame = {
      root: [root[0], root[1]] as const,
      out: (near ? out : [out[0], out[1] - 24 * r]) as [number, number],
      up: [left ? -20 * r : 22 * r, -128 * r] as const,
      far: !near,
    };
    if (feathered)
      featherWing(
        pen,
        wings === 'stub' ? { ...frame, up: [left ? -30 * r : 30 * r, -40 * r] } : frame,
        coat.wing,
        coat.mark
      );
    else skinWing(pen, frame, coat.wing, hide);
  };
  const head = () => {
    const [x, y] = at(headAt);
    const horns = c.part('horns', 'none');
    drawHorns(pen, front, horns, coat.horn, x, y, headU * k, false);
    drawBeastHead(pen, front, c.part('head', 'tyrant'), coat, x, y, headU * k);
    drawHorns(pen, front, horns, coat.horn, x, y, headU * k, true);
  };
  wing(false);
  if (front) {
    tail();
    leg(-1);
    arms(-1);
    body();
    leg(1);
    arms(1);
    wing(true);
    head();
  } else {
    arms(-1);
    leg(-1);
    body();
    head();
    leg(1);
    wing(true);
    tail();
  }
}

export type { Pt };
