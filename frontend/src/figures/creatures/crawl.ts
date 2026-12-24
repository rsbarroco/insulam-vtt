// ============================================
// Snakes and worms, frogs, turtles, fish, and things with tentacles
// ============================================

import { STILL, TAU } from '../motion';
import { raised, thrust } from './moves';
import { ellipse, jitter, tube, type Path, type Pt } from '../pen';
import { scales } from '../parts/texture';
import { Clay, comb, eye, far, horn, INK, lightOf, lineOf, mix, shadeOf, teeth } from './clay';
import { drawBeastHead, drawHorns, type Coat } from './heads';
import { featherWing } from './wings';

function coatOf(c: Clay, fallback: string): Coat {
  const hide = c.colour('hide', fallback);
  return {
    hide,
    belly: c.colour('belly', lightOf(hide, 0.5)),
    mark: c.colour('mark', shadeOf(hide, 0.45)),
    horn: c.colour('horn', '#e4d6b8'),
    eyes: c.colour('eyes', '#f0c63c'),
  };
}

/** Points of the plain drawing space, from where the creature stands. */
const flat =
  (c: Clay) =>
  (points: Path): Path =>
    points.map(([x, y, corner]) => {
      const at = [c.ox + (c.front ? x : x) * c.k, c.oy + y * c.k] as const;
      return corner ? [at[0], at[1], corner] : at;
    });

export function drawSerpent(c: Clay): void {
  const coat = coatOf(c, '#6d8045');
  const { pen, front, k } = c;
  const q = flat(c);
  const g = Number(c.part('girth', '100')) / 100;
  const head = c.part('head', 'snake');
  const worm = head === 'maw';
  const tall = Number(c.part('height', '100')) / 100;
  const { hide } = coat;
  const pattern = c.part('pattern', 'none');
  const skin = (path: Path, colour: string, seed: number) => {
    pen.solid(path, colour, {
      shade: 9 * g,
      inside: (b) => {
        if (!worm) scales(b, path, colour, 12 * k);
        if (pattern === 'diamonds')
          for (let i = 0; i < 9; i++) {
            const [x, y] = path[Math.floor(((i + 0.5) / 9) * path.length * 0.46) % path.length];
            b.fill(
              ellipse(x, y + 9 * g * k, 10 * g * k, 8 * g * k, jitter(i + seed)),
              coat.mark,
              0.8
            );
          }
      },
    });
  };
  const w = 44 * g * k;
  const wings = c.part('wings', 'none');
  const neckTop: Pt = front ? [30, -150 * tall] : [26, -148 * tall];

  const tailTip = q([
    [-52, -34],
    [-98, -22],
    [-134, 0],
    [-154, -8],
    [-160, -28],
  ]);
  const under = tube(
    q([
      [-60, -20],
      [-20, -52],
      [44, -52],
      [86, -30],
    ]),
    [w * 0.8, w * 0.9, w * 0.94, w * 0.94]
  );
  const over = tube(
    q([
      [86, -30],
      [62, 4],
      [0, 18],
      [-58, 6],
      [-72, -22],
    ]),
    [w * 0.94, w, w, w * 0.96, w * 0.86]
  );
  const second = tube(
    q([
      [-62, -34],
      [-20, -66],
      [36, -64],
      [64, -44],
    ]),
    [w * 0.8, w * 0.88, w * 0.92, w * 0.92]
  );
  const rise = tube(q([[2, -34], [-32, -62], [-26, -104 * tall], [4, -124 * tall], neckTop]), [
    w * 0.9,
    w,
    w * 0.92,
    w * 0.8,
    w * 0.72,
  ]);

  const wingAt = (near: boolean) => {
    if (wings === 'none') return;
    const [x, y] = q([[near === front ? -24 : 0, -106 * tall]])[0];
    const left = near === front;
    featherWing(
      pen,
      {
        root: [x, y],
        out: [(left ? -128 : 120) * k, (near ? 18 : -14) * k],
        up: [(left ? -16 : 18) * k, -112 * k],
        far: !near,
      },
      c.colour('wing', hide),
      c.colour('wingTip', coat.mark)
    );
  };
  const wing = (near: boolean) => c.winged(false, () => wingAt(near));

  if (front) wing(false);
  pen.solid(tube(tailTip, [w * 0.7, w * 0.56, w * 0.36, w * 0.2, 3]), hide, { shade: 5 * g });
  if (c.part('tail', 'plain') === 'fan')
    pen.solid(
      comb(
        q([
          [-150, 4],
          [-164, -12],
          [-166, -34],
        ]) as Array<[number, number]>,
        [22 * k, 34 * k, 26 * k],
        [-0.7, -0.6],
        5
      ),
      coat.mark,
      { shade: 3 }
    );
  if (c.part('tail', 'plain') === 'sting')
    horn(
      pen,
      q([
        [-160, -22],
        [-166, -46],
        [-148, -62],
      ]),
      15 * k,
      coat.horn
    );
  skin(under, far(hide), 1);
  skin(second, shadeOf(hide, 0.12), 2);
  skin(over, hide, 3);
  if (head === 'coils') return;
  if (!front) wing(false);

  const belly = () => {
    if (!front) return;
    const strip = tube(
      q([
        [-20, -58],
        [-14, -100 * tall],
        [14, -120 * tall],
        [neckTop[0] + 6, neckTop[1]],
      ]),
      [w * 0.5, w * 0.52, w * 0.5, w * 0.5]
    );
    pen.within(rise, (b) => {
      b.fill(strip, coat.belly);
      for (let y = -52; y > -150 * tall; y -= 10 * g)
        b.stroke(
          q([
            [-44, y + 3],
            [-12, y + 6],
            [44, y - 4],
          ]),
          1.8 * k,
          lineOf(coat.belly),
          0.45
        );
    });
  };
  const top = () => {
    const [[x, y]] = q([neckTop]);
    if (worm) return maw(c, x, y, w * 0.98, coat);
    const u = (Number(c.part('headSize', '100')) / 100) * k;
    if (c.part('mane', 'none') === 'feathers')
      pen.solid(
        comb(
          (front
            ? [
                [14, -30],
                [-6, -33],
                [-24, -24],
                [-32, -6],
                [-30, 14],
              ]
            : [
                [6, -32],
                [-8, -24],
                [-12, -4],
                [-12, 16],
                [-10, 34],
              ]
          ).map(([a, b]) => [x + a * u, y + b * u] as [number, number]),
          [30 * u, 20 * u, 34 * u],
          [-0.75, -0.6],
          6
        ),
        c.colour('wing', coat.mark),
        { shade: 3 }
      );
    const horns = c.part('horns', 'none');
    drawHorns(pen, front, horns, coat.horn, x + 8 * u, y - 4 * u, u, false);
    drawBeastHead(pen, front, head, coat, x + 8 * u, y - 4 * u, u);
    drawHorns(pen, front, horns, coat.horn, x + 8 * u, y - 4 * u, u, true);
  };
  skin(rise, hide, 4);
  if (worm)
    pen.within(rise, (b) => {
      for (let y = -40; y > -150 * tall; y -= 17 * g)
        b.stroke(
          q([
            [-74, y + 6],
            [-14, y + 12],
            [66, y - 8],
          ]),
          3.4 * k,
          lineOf(hide),
          0.55
        );
    });
  belly();
  if (front) {
    wing(true);
    top();
  } else {
    top();
    wing(true);
  }
}

/** The round toothed mouth of a great worm. */
function maw(c: Clay, x: number, y: number, r: number, coat: Coat): void {
  const { pen, front, k } = c;
  const lip = ellipse(x + (front ? 10 : 6) * k, y - 10 * k, r * 0.74, r * 0.62, front ? 0.3 : -0.2);
  pen.solid(lip, coat.hide, { shade: 8 });
  if (!front) {
    for (const [a, b] of [
      [-0.4, -0.44],
      [0, -0.56],
      [0.4, -0.5],
    ])
      horn(
        pen,
        [
          [x + a * r, y + b * r],
          [x + a * r * 1.1, y + b * r - 14 * k],
          [x + a * r * 1.0 + 6 * k, y + b * r - 26 * k],
        ],
        12 * k,
        coat.horn
      );
    return;
  }
  const [cx, cy] = [x + 16 * k, y - 4 * k];
  pen.solid(ellipse(cx, cy, r * 0.56, r * 0.47, 0.3), '#6b2036', { shade: 0 });
  pen.flat(ellipse(cx + 3 * k, cy + 3 * k, r * 0.34, r * 0.28, 0.3), '#2b0f1e');
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [ox, oy] = [cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.46];
    const [ix, iy] = [cx + Math.cos(a) * r * 0.32, cy + Math.sin(a) * r * 0.26];
    const [nx, ny] = [-Math.sin(a) * r * 0.08, Math.cos(a) * r * 0.08];
    pen.solid(
      [
        [ox - nx, oy - ny, 1],
        [ox + nx, oy + ny, 1],
        [ix, iy, 1],
      ],
      '#fff0d2',
      { shade: 0, line: 1 }
    );
  }
}

export function drawFrog(c: Clay): void {
  const coat = coatOf(c, '#5f8a3e');
  const { pen, front, at, k } = c;
  const { hide } = coat;
  const warty = c.part('skin', 'smooth') === 'warty';
  // It hops: both hind legs together, and the fore legs after them.
  const hind = (side: 1 | -1) =>
    c.leg(0, [-6, side * 55, 0], 44, () => hindAt(side), -1, 15);
  const hindAt = (side: 1 | -1) => {
    const s = side * 44;
    const tone = side < 0 ? far(hide) : hide;
    const u = c.spot([-6, s * 1.25, 2], 1);
    pen.solid(
      u.ps(
        front
          ? [
              [-30, -8],
              [0, -10],
              [26, -6],
              [36, 2, 1],
              [24, 2],
              [26, 11, 1],
              [10, 5],
              [2, 11, 1],
              [-10, 3],
              [-30, 2],
            ]
          : [
              [-26, 0],
              [0, -12],
              [26, -16],
              [36, -12, 1],
              [28, -6],
              [36, 2, 1],
              [18, 2],
              [-8, 8],
            ]
      ),
      tone,
      { shade: 3 }
    );
    c.mass(
      [
        c.limb(
          [
            [-38, s * 0.7, 30],
            [-16, s * 1.2, 50],
            [-2, s * 1.22, 34],
          ],
          [46, 40, 24]
        ),
        c.limb(
          [
            [-2, s * 1.22, 34],
            [-32, s * 1.3, 14],
            [-10, s * 1.25, 4],
          ],
          [20, 17, 13]
        ),
      ],
      tone,
      { shade: 5 }
    );
  };
  const fore = (side: 1 | -1) =>
    c.leg(0.4, [42, side * 35, 0], 40, () => foreAt(side), 1, 12);
  const foreAt = (side: 1 | -1) => {
    const s = side * 32;
    const tone = side < 0 ? far(hide) : hide;
    c.mass(
      [
        c.limb(
          [
            [34, s * 0.8, 44],
            [42, s * 1.24, 24],
            [38, s * 1.1, 5],
          ],
          [24, 17, 13]
        ),
      ],
      tone,
      { shade: 4 }
    );
    const u = c.spot([42, s * 1.1, 2], 1);
    pen.solid(
      u.ps(
        front
          ? [
              [-12, -5],
              [6, -7],
              [22, -1, 1],
              [12, 2],
              [12, 10, 1],
              [0, 4],
              [-9, 9, 1],
              [-13, 1],
            ]
          : [
              [-10, 2],
              [2, -10],
              [20, -14, 1],
              [14, -4],
              [22, 2, 1],
              [4, 5],
            ]
      ),
      tone,
      { shade: 2 }
    );
  };
  const body = () => {
    const trunk = c.limb(
      [
        [-46, 0, 34],
        [-4, 0, 48],
        [36, 0, 58],
      ],
      [56, 84, 82]
    );
    const face = c.spot([46, 0, 66], 1);
    const skull = face.ps([
      [-50, 0],
      [-38, -26],
      [-4, -36],
      [32, -26],
      [47, -2],
      [40, 16],
      [6, 27],
      [-34, 18],
    ]);
    c.mass([trunk, skull], hide, { shade: 9 });
    pen.withinAny([trunk, skull], (b) => {
      if (front)
        b.fill(
          face.ps([
            [-52, 8],
            [-20, 16],
            [12, 20],
            [50, 8],
            [46, 60],
            [10, 74],
            [-40, 54],
          ]),
          coat.belly,
          0.95
        );
      for (let i = 0; i < 12; i++) {
        const [x, y] = at([
          -50 + jitter(i) * 74,
          -6 + jitter(i + 20) * 26,
          62 + jitter(i + 9) * 24,
        ]);
        b.fill(
          ellipse(x, y, (3 + jitter(i + 3) * 5) * k, (2.4 + jitter(i + 3) * 3.4) * k),
          coat.mark,
          0.65
        );
        if (warty) b.fill(ellipse(x - 1.4, y - 1.4, 2 * k, 1.6 * k), lightOf(coat.mark, 0.6), 0.7);
      }
    });
    for (const [x, y, r] of front
      ? [
          [30, -28, 12.5],
          [-12, -30, 15],
        ]
      : [
          [22, -30, 13],
          [-14, -28, 13],
        ]) {
      pen.solid(face.ps(ellipse(x, y, r, r * 0.94)), hide, { shade: 3 });
      if (!front) continue;
      pen.solid(face.ps(ellipse(x + 2, y + 0.6, r * 0.7, r * 0.68)), coat.eyes, {
        shade: 1.4,
        light: 0.8,
      });
      pen.flat(face.ps(ellipse(x + 3, y + 1, r * 0.5, r * 0.26)), '#180f1c');
      pen.flat(face.ps(ellipse(x, y - 3, 1.8, 1.8)), '#ffffff');
    }
    if (front) {
      pen.stroke(
        face.ps([
          [-46, 4],
          [-18, 13],
          [12, 16],
          [45, 4],
        ]),
        3 * k,
        lineOf(hide),
        0.95
      );
      for (const x of [8, 18]) pen.flat(face.ps(ellipse(x, -8, 1.9, 1.5)), INK, 0.8);
    }
  };
  if (front) {
    hind(-1);
    fore(-1);
    hind(1);
    body();
    fore(1);
  } else {
    fore(-1);
    fore(1);
    hind(-1);
    body();
    hind(1);
  }
}

// ── In the water ────────────────────────────────────────────────────────────

/** Rings and spray where a swimming thing breaks the surface: it is seen on any tile. */
export function water(c: Clay, rx: number, ry: number, dy = 0): void {
  // It lies still on the board, whatever leaps from it.
  c.pen.unbent(() => rings(c, rx, ry, dy));
}

function rings(c: Clay, rx: number, ry: number, dy: number): void {
  const { pen, k, ox, oy } = c;
  const tone = c.colour('water', '#7fb8cf');
  pen.solid(ellipse(ox, oy + dy * k, rx * k, ry * k), tone, {
    alpha: 0.7,
    shade: 3,
    contour: false,
    line: 0,
  });
  for (const s of [0.98, 0.72]) {
    const ring = ellipse(ox, oy + dy * k, rx * s * k, ry * s * k);
    pen.custom((b) => {
      b.ctx.save();
      b.ctx.globalAlpha = 0.8;
      b.outline(ring, '#e6f5fa', 2.2 * k);
      b.ctx.restore();
    });
  }
}

export function drawFish(c: Clay): void {
  const coat = coatOf(c, '#7d8fa3');
  const { pen, front, k } = c;
  const { hide } = coat;
  const shape = c.part('shape', 'shark');
  const deep = shape === 'piranha' ? 1.36 : shape === 'whale' ? 1.16 : 1;
  water(c, 126, 46, 4);
  // Leaping from the water, nose to the lower right or, from behind, the upper right.
  const dir = front ? 1 : -1;
  const m = (points: Path): Path =>
    points.map(([x, y, corner]) => {
      const tilt = 0.2 * dir;
      const at = [
        c.ox + (x * Math.cos(tilt) - y * Math.sin(tilt)) * k,
        c.oy - 72 * k + (x * Math.sin(tilt) + y * Math.cos(tilt)) * k,
      ] as const;
      return corner ? [at[0], at[1], corner] : at;
    });
  const D = deep;
  const flukes = shape === 'whale';
  pen.solid(
    m(
      flukes
        ? [
            [-104, 2],
            [-128, -14],
            [-158, -20, 1],
            [-142, 4],
            [-150, 28, 1],
            [-122, 18],
          ]
        : [
            [-102, 0],
            [-128, -26],
            [-152, -52, 1],
            [-140, -8],
            [-146, 30, 1],
            [-122, 16],
          ]
    ),
    coat.mark,
    { shade: 4 }
  );
  const fin = (points: Path, colour = hide) => pen.solid(m(points), colour, { shade: 4 });
  fin(
    [
      [52, 22 * D],
      [66, 40 * D],
      [62, 66 * D, 1],
      [38, 46 * D],
      [28, 26 * D],
    ],
    far(hide)
  );
  const body = m([
    [-112, -3],
    [-72, -20 * D],
    [-14, -40 * D],
    [48, -39 * D],
    [96, -20 * D],
    [118, 3],
    [108, 18],
    [74, 32 * D],
    [12, 38 * D],
    [-56, 22 * D],
    [-110, 8],
  ]);
  const dorsal: Path =
    shape === 'whale'
      ? [
          [-14, -36 * D],
          [-12, -66 * D],
          [-24, -92 * D, 1],
          [14, -72 * D],
          [32, -38 * D],
        ]
      : [
          [-20, -34 * D],
          [-22, -58 * D],
          [-32, -80 * D, 1],
          [4, -64 * D],
          [28, -38 * D],
        ];
  fin(dorsal, coat.mark);
  if (shape !== 'whale')
    fin(
      [
        [-78, -17 * D],
        [-88, -34, 1],
        [-64, -22 * D],
      ],
      coat.mark
    );
  pen.solid(body, hide, { shade: 9 });
  pen.within(body, (b) => {
    b.fill(
      m([
        [-116, 8],
        [-54, 12 * D],
        [22, 12 * D],
        [80, 10],
        [122, 6],
        [108, 40 * D],
        [0, 60 * D],
        [-90, 40],
      ]),
      coat.belly,
      0.95
    );
    if (shape === 'whale') {
      b.fill(
        m([
          [58, -26 * D],
          [78, -28 * D],
          [90, -17 * D],
          [74, -12 * D],
          [58, -16 * D],
        ]),
        coat.belly
      );
      b.fill(
        m([
          [-34, -34 * D],
          [-4, -26 * D],
          [-20, -14 * D],
          [-50, -18 * D],
        ]),
        mix(hide, coat.belly, 0.4),
        0.7
      );
    }
    if (shape === 'piranha') {
      scales(b, body, hide, 11 * k);
      b.fill(
        m([
          [-60, 14 * D],
          [20, 8 * D],
          [118, 8],
          [90, 50 * D],
          [-20, 60 * D],
        ]),
        coat.belly,
        0.85
      );
    }
    if (c.part('pattern', 'none') === 'stripes')
      for (const x of [-60, -36, -12, 12, 36])
        b.stroke(
          m([
            [x, -46 * D],
            [x + 5, -20 * D],
            [x - 2, 4],
          ]),
          8 * k,
          coat.mark,
          0.6,
          'end'
        );
  });
  if (shape === 'shark')
    for (const x of [40, 49, 58])
      pen.stroke(
        m([
          [x + 4, -12],
          [x, 0],
          [x + 3, 12],
        ]),
        2.6 * k,
        lineOf(hide),
        0.8
      );
  fin([
    [14, 14 * D],
    [24, 40 * D],
    [2, 74 * D, 1],
    [-12, 40 * D],
    [-8, 18 * D],
  ]);
  if (front) {
    const mouth = m([
      [70, 21 * D],
      [92, 15],
      [112, 8, 1],
      [103, 25],
      [84, 31 * D],
    ]);
    pen.solid(mouth, '#7a2a3a', { shade: 0, contour: false });
    for (const [x, y, d] of [
      [78, 19 * D, 8],
      [86, 17, 9],
      [94, 14.6, 9],
      [102, 12, 8],
    ])
      pen.solid(
        m([
          [x - 3.4, y, 1],
          [x + 3.4, y - 1.4, 1],
          [x + 1, y + d, 1],
        ]),
        '#fff6e2',
        { shade: 0, line: 0.9 }
      );
    const [ex, ey] = m([[78, -8 * D]])[0];
    eye(
      pen,
      {
        x: ex,
        y: ey,
        u: k,
        p: (x, y) => [ex + x * k, ey + y * k],
        ps: (ps) => ps.map(([x, y]) => [ex + x * k, ey + y * k]),
      },
      0,
      0,
      6,
      shape === 'piranha' ? 7 : 5,
      { iris: coat.eyes, kind: shape === 'piranha' ? 'round' : 'dark', scowl: 5 }
    );
  }
  for (const [x, y, r] of [
    [-92, -12, 5],
    [-70, -24, 3.4],
    [84, 26, 4.6],
    [102, 12, 3],
    [-104, 6, 3.4],
  ])
    pen.solid(ellipse(c.ox + x * k, c.oy + y * k, r * k, r * 1.2 * k), '#dff1f8', {
      shade: 0.8,
      line: 0.8,
      contour: false,
    });
}

export function drawSeahorse(c: Clay): void {
  const coat = coatOf(c, '#d9a24a');
  const { pen, front, k } = c;
  water(c, 74, 30, 2);
  const q = flat(c);
  const w = 1 * k;
  pen.solid(
    q([
      [-26, -112],
      [-62, -130, 1],
      [-56, -108],
      [-68, -90, 1],
      [-48, -84],
      [-24, -86],
    ]),
    coat.mark,
    { shade: 3 }
  );
  const trunk = tube(
    q([
      [14, -168],
      [-6, -146],
      [2, -108],
      [10, -72],
      [-6, -38],
      [-28, -26],
      [-34, -44],
      [-20, -48],
    ]),
    [38, 44, 56, 42, 24, 16, 12, 6].map((v) => v * w)
  );
  pen.solid(trunk, coat.hide, { shade: 8 });
  pen.within(trunk, (b) => {
    if (front)
      b.fill(
        tube(
          q([
            [22, -146],
            [18, -110],
            [22, -74],
            [6, -36],
          ]),
          [18 * w, 30 * w, 20 * w, 8 * w]
        ),
        coat.belly,
        0.9
      );
    for (let y = -142; y < -26; y += 13)
      b.stroke(
        q([
          [-38, y + 2],
          [0, y + 7],
          [42, y - 2],
        ]),
        2.6 * k,
        lineOf(coat.hide),
        0.5
      );
  });
  const [[x, y]] = q([[front ? 16 : 10, -184]]);
  pen.solid(
    comb(
      [
        [8, -26],
        [-6, -25],
        [-20, -16],
        [-24, 2],
      ].map(([a, b]) => [x + a * k, y + b * k] as [number, number]),
      [20 * k, 14 * k],
      [-0.6, -0.8],
      5
    ),
    coat.mark,
    { shade: 2 }
  );
  drawBeastHead(pen, front, 'seahorse', coat, x, y, 1.05 * k);
}

/** A tentacle in motion: a wave runs down it, and it is drawn in and flung out to strike. */
function writhed(c: Clay, points: Path): Path {
  const { pose, k } = c;
  if (pose === STILL) return points;
  const { phase, step, act, lie, prop, flinch, t } = pose;
  const alive = lie > 0 ? prop * 0.6 : 1;
  const wide = (step === null ? 3.2 : 6) * k * alive;
  const go = thrust(pose) + (act === 'cast' ? raised(pose) * 0.5 : 0);
  const [x0, y0] = points[0];
  const own = x0 * 0.013 + points[points.length - 1][0] * 0.021;
  return points.map(([x, y, corner], i): Pt => {
    const far = i / (points.length - 1);
    const angle = (phase + own - far * 0.45) * TAU;
    const reach = 1 + (go * 0.34 - flinch * 0.2) * far;
    const curl = act ? Math.sin(t * TAU + own * 5) * 9 * k * far : 0;
    const to: Pt = [
      x0 + (x - x0) * reach + Math.cos(angle) * wide * far * 0.8 + curl,
      y0 + (y - y0) * reach + Math.sin(angle) * wide * far - Math.max(0, go) * 26 * k * far,
    ];
    return corner ? [to[0], to[1], corner] : to;
  });
}

/** A tentacle with suckers down one side. */
function arm(c: Clay, still: Path, width: number, colour: string, sucker?: string): void {
  const points = writhed(c, still);
  const path = tube(
    points,
    points.map((_, i) => width * (1 - 0.86 * (i / (points.length - 1)) ** 1.2))
  );
  c.pen.solid(path, colour, { shade: width * 0.16 });
  if (!sucker) return;
  c.pen.within(path, (b) => {
    for (let i = 0; i < points.length - 1; i++)
      for (const t of [0.1, 0.4, 0.7]) {
        const [p, q] = [points[i], points[i + 1]];
        const r = width * (1 - 0.86 * ((i + t) / (points.length - 1)) ** 1.2);
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const [x, y] = [
          p[0] + (q[0] - p[0]) * t - ((q[1] - p[1]) / l) * r * 0.26,
          p[1] + (q[1] - p[1]) * t + ((q[0] - p[0]) / l) * r * 0.26,
        ];
        b.fill(ellipse(x, y, r * 0.19, r * 0.16), sucker, 0.95);
        b.fill(ellipse(x, y, r * 0.08, r * 0.07), lineOf(colour), 0.7);
      }
  });
}

export function drawTentacled(c: Clay): void {
  const coat = coatOf(c, '#a8563f');
  const { pen, front, k } = c;
  const { hide } = coat;
  const q = flat(c);
  const kind = c.part('kind', 'octopus');
  const suck = lightOf(coat.belly, 0.2);
  const spotAt = (x: number, y: number, u = 1) =>
    c.with({}, {}, 1, [c.ox + x * k, c.oy + y * k]).spot([0, 0, 0], u);

  if (kind === 'octopus' || kind === 'kraken') {
    const great = kind === 'kraken';
    if (great) water(c, 158, 62, 2);
    const W = (great ? 36 : 28) * k;
    arm(
      c,
      q([
        [-20, -60],
        [-66, -70],
        [-104, -100],
        [-100, -138],
        [-78, -136],
      ]),
      W,
      far(hide),
      far(suck)
    );
    arm(
      c,
      q([
        [26, -58],
        [74, -64],
        [112, -92],
        [118, -132],
        [96, -140],
      ]),
      W,
      far(hide),
      far(suck)
    );
    if (great) {
      arm(
        c,
        q([
          [-8, -80],
          [-60, -130],
          [-84, -190],
          [-56, -222],
          [-36, -200],
        ]),
        W,
        far(hide),
        far(suck)
      );
      arm(
        c,
        q([
          [20, -80],
          [74, -130],
          [92, -184],
          [70, -218],
          [50, -204],
        ]),
        W,
        far(hide),
        far(suck)
      );
    }
    const bag = q(
      great
        ? [
            [-6, -46],
            [-52, -78],
            [-60, -140],
            [-42, -190],
            [-2, -228, 1],
            [40, -192],
            [56, -140],
            [50, -78],
          ]
        : [
            [-8, -44],
            [-44, -66],
            [-52, -108],
            [-32, -142],
            [6, -150],
            [40, -132],
            [50, -98],
            [40, -62],
          ]
    );
    pen.solid(bag, hide, { shade: 11 });
    pen.within(bag, (b) => {
      for (const [x, y, r] of [
        [-26, -118, 8],
        [-8, -134, 6],
        [20, -122, 8],
        [30, -100, 5],
        [-36, -96, 5],
        [4, -106, 5],
      ])
        b.fill(q(ellipse(x, great ? y - 30 : y, r, r * 0.8)), coat.mark, 0.55);
    });
    if (front) {
      const s = spotAt(2, great ? -98 : -76);
      if (great) {
        eye(pen, s, -20, -2, 11, 9, { iris: coat.eyes, kind: 'slit', scowl: 8 });
        eye(pen, s, 28, -3, 9, 8.6, { iris: coat.eyes, kind: 'slit', scowl: 8, inner: -1 });
      } else {
        for (const [x, r] of [
          [-20, 13],
          [27, 11],
        ])
          pen.solid(s.ps(ellipse(x, -5, r, r)), hide, { shade: 3 });
        eye(pen, s, -18, -4, 8, 6.6, { iris: coat.eyes, kind: 'goat' });
        eye(pen, s, 28, -5, 6.6, 6.4, { iris: coat.eyes, kind: 'goat' });
      }
    }
    arm(
      c,
      q([
        [-28, -52],
        [-72, -40],
        [-116, -26],
        [-134, -46],
        [-118, -62],
      ]),
      W,
      hide,
      suck
    );
    arm(
      c,
      q([
        [34, -50],
        [84, -34],
        [126, -26],
        [142, -48],
        [126, -62],
      ]),
      W,
      hide,
      suck
    );
    arm(
      c,
      q([
        [-14, -46],
        [-44, -14],
        [-88, 8],
        [-116, -4],
      ]),
      W * 1.04,
      hide,
      suck
    );
    arm(
      c,
      q([
        [24, -46],
        [58, -10],
        [98, 10],
        [126, -4],
      ]),
      W * 1.04,
      hide,
      suck
    );
    arm(
      c,
      q([
        [4, -48],
        [8, -8],
        [-14, 24],
        [-46, 22],
      ]),
      W * 1.1,
      hide,
      suck
    );
    return;
  }

  if (kind === 'aboleth') {
    water(c, 142, 50, 2);
    const body = c.limb(
      [
        [-96, 0, 40],
        [-40, 0, 62],
        [30, 0, 66],
        [74, 0, 58],
      ],
      [30, 76, 92, 74]
    );
    const tail: Path = [
      ...q(
        front
          ? [
              [-84, -76],
              [-120, -122],
            ]
          : [
              [-76, -12],
              [-118, -30],
            ]
      ),
      ...q(front ? [[-156, -124]] : [[-154, -14]]).map(([x, y]) => [x, y, 1] as Pt),
      ...q(
        front
          ? [
              [-134, -90],
              [-150, -58],
            ]
          : [
              [-128, 10],
              [-120, 36],
            ]
      ).map(([x, y], i) => (i ? [x, y, 1] : [x, y]) as Pt),
      ...q(front ? [[-90, -50]] : [[-74, 14]]),
    ];
    pen.solid(tail, coat.mark, { shade: 5 });
    if (front)
      for (const [s, h] of [
        [-26, 40],
        [-40, 60],
      ])
        arm(
          c,
          [
            c.at([44, s, h]),
            c.at([84, s * 2, h + 30]),
            c.at([112, s * 1.6, h + 66]),
            c.at([90, s * 1.2, h + 84]),
          ],
          21 * k,
          far(hide)
        );
    pen.solid(
      comb(
        [
          [-60, 100],
          [-40, 108],
          [-16, 113],
          [8, 113],
          [30, 108],
        ].map(([a, h]) => c.at([a, 0, h]) as [number, number]),
        [28 * k, 20 * k],
        [-0.5, -0.8],
        6
      ),
      coat.mark,
      { shade: 3 }
    );
    pen.solid(body, hide, { shade: 11 });
    pen.within(body, (b) => {
      if (front)
        b.fill(
          c.limb(
            [
              [-60, 14, 26],
              [20, 22, 24],
              [96, 8, 20],
            ],
            [26, 40, 36]
          ),
          coat.belly,
          0.9
        );
      for (const [a, h, r] of [
        [-50, 74, 7],
        [-24, 88, 9],
        [2, 78, 6],
        [-6, 98, 6],
        [26, 92, 7],
      ])
        b.fill(c.ball([a, 12, h], r, r * 0.7), coat.mark, 0.6);
    });
    if (front) {
      const s = c.spot([72, 0, 66], 1);
      for (const [x, y, w] of [
        [2, -36, 8],
        [4, -17, 9],
        [6, 3, 8],
      ]) {
        pen.solid(s.ps(ellipse(x, y, w * 1.35, w * 1.05)), shadeOf(hide, 0.15), { shade: 2 });
        eye(pen, s, x, y, w, w * 0.7, { iris: coat.eyes, kind: 'slit' });
      }
      pen.stroke(
        s.ps([
          [-34, 22],
          [4, 30],
          [32, 14],
        ]),
        3.4 * k,
        lineOf(hide),
        0.95
      );
      teeth(pen, s, [
        [-18, 25, 7],
        [-6, 28, 7],
        [6, 28, 7],
        [18, 23, 7],
      ]);
    }
    for (const [s, h] of [
      [30, 34],
      [44, 20],
    ])
      arm(
        c,
        [
          c.at([34, s, h]),
          c.at([62, s * 1.9, h + 16]),
          c.at([98, s * 1.7, h + 30]),
          c.at([104, s * 1.2, h + 58]),
        ],
        23 * k,
        hide,
        front ? suck : undefined
      );
    return;
  }

  if (kind === 'roper') {
    const rock = q([
      [-62, 14],
      [-66, -30],
      [-48, -74],
      [-40, -128],
      [-22, -180],
      [-4, -222, 1],
      [14, -186],
      [36, -140],
      [46, -84],
      [64, -36],
      [66, 10],
      [10, 26],
    ]);
    for (const [s, pts] of [
      [
        -1,
        [
          [-30, -120],
          [-82, -150],
          [-112, -128],
          [-138, -150],
        ],
      ],
      [
        1,
        [
          [28, -140],
          [74, -170],
          [104, -150],
          [130, -172],
        ],
      ],
      [
        1,
        [
          [30, -70],
          [84, -86],
          [112, -60],
          [144, -72],
        ],
      ],
    ] as Array<[number, Path]>)
      arm(c, q(pts), 17 * k, s < 0 ? hide : far(hide));
    pen.solid(rock, hide, { shade: 12 });
    pen.within(rock, (b) => {
      for (const l of [
        [
          [-40, -150],
          [-28, -100],
          [-46, -50],
        ],
        [
          [20, -170],
          [16, -120],
          [34, -70],
        ],
        [
          [-50, -20],
          [-20, -34],
          [0, -4],
        ],
        [
          [24, -30],
          [40, -14],
          [30, 14],
        ],
      ] as Path[])
        b.stroke(q(l), 3.4 * k, lineOf(hide), 0.55);
      b.fill(
        q([
          [-30, -160],
          [-14, -196],
          [-10, -150],
          [-24, -120],
        ]),
        lightOf(hide, 0.35),
        0.45
      );
    });
    if (front) {
      const s = spotAt(4, -116, 1.1);
      eye(pen, s, 2, 0, 17, 13, { iris: coat.eyes, kind: 'slit', scowl: 6 });
      pen.solid(
        q([
          [-34, -74],
          [0, -66],
          [40, -78],
          [34, -44],
          [2, -32],
          [-26, -44],
        ]),
        '#5a1f2e',
        { shade: 0 }
      );
      teeth(pen, spotAt(0, 0), [
        [-24, -72, 14],
        [-10, -68, 16],
        [6, -67, 17],
        [22, -71, 15],
        [34, -75, 11],
      ]);
      teeth(
        pen,
        spotAt(0, 0),
        [
          [-14, -40, 11],
          [2, -34, 13],
          [18, -38, 12],
        ],
        0,
        -1
      );
    }
    arm(
      c,
      q([
        [-34, -60],
        [-82, -72],
        [-104, -34],
        [-142, -30],
      ]),
      19 * k,
      hide
    );
    return;
  }

  if (kind === 'otyugh') {
    const leg = (x: number, y: number, tone: string) =>
      pen.solid(
        tube(
          q([
            [x * 0.6, y - 50],
            [x, y - 24],
            [x * 1.08, y],
          ]),
          [40 * k, 34 * k, 38 * k]
        ),
        tone,
        { shade: 6 }
      );
    leg(-14, -14, far(hide));
    arm(
      c,
      q([
        [-40, -96],
        [-96, -142],
        [-130, -122],
        [-134, -90],
      ]),
      25 * k,
      front ? hide : far(hide)
    );
    pen.solid(
      q([
        [-134, -112],
        [-150, -92],
        [-146, -66, 1],
        [-130, -74],
        [-116, -64, 1],
        [-118, -94],
      ]),
      coat.mark,
      { shade: 3 }
    );
    arm(
      c,
      q([
        [44, -104],
        [96, -150],
        [128, -138],
        [136, -108],
      ]),
      25 * k,
      far(hide)
    );
    pen.solid(
      q([
        [122, -120],
        [120, -88],
        [130, -78, 1],
        [138, -92],
        [150, -80, 1],
        [152, -112],
      ]),
      far(coat.mark),
      { shade: 3 }
    );
    // The stalk with its three eyes.
    pen.solid(
      tube(
        q([
          [-4, -108],
          [4, -150],
          [18, -186],
        ]),
        [26 * k, 20 * k, 26 * k]
      ),
      hide,
      { shade: 4 }
    );
    pen.solid(q(ellipse(20, -190, 25, 16)), hide, { shade: 4 });
    if (front)
      for (const [x, y] of [
        [6, -190],
        [22, -193],
        [37, -188],
      ])
        eye(pen, spotAt(x, y), 0, 0, 6.6, 6.4, { iris: coat.eyes, kind: 'round' });
    const body = q([
      [-70, -34],
      [-66, -84],
      [-28, -116],
      [24, -118],
      [64, -88],
      [72, -40],
      [40, -10],
      [-34, -8],
    ]);
    pen.solid(body, hide, { shade: 12 });
    pen.within(body, (b) => {
      for (let i = 0; i < 12; i++)
        b.fill(
          q(ellipse(-56 + jitter(i) * 112, -108 + jitter(i + 7) * 40, 4 + jitter(i + 2) * 5, 4)),
          coat.mark,
          0.5
        );
    });
    leg(-50, 8, hide);
    leg(52, 6, hide);
    if (front) {
      pen.solid(
        q([
          [-48, -72],
          [2, -62],
          [56, -76],
          [50, -36],
          [4, -20],
          [-38, -34],
        ]),
        '#5a1f2e',
        { shade: 0 }
      );
      pen.flat(
        q([
          [-26, -34],
          [4, -44],
          [36, -36],
          [30, -26],
          [4, -20],
          [-24, -28],
        ]),
        '#c0607a'
      );
      teeth(pen, spotAt(0, 0), [
        [-38, -70, 14],
        [-22, -67, 17],
        [-4, -64, 14],
        [14, -65, 17],
        [32, -69, 15],
        [46, -73, 11],
      ]);
      teeth(
        pen,
        spotAt(0, 0),
        [
          [-28, -31, 11],
          [-10, -25, 12],
          [10, -23, 12],
          [30, -29, 11],
        ],
        0,
        -1
      );
    }
    return;
  }

  if (kind === 'mouther') {
    const heap = q([
      [-86, 14],
      [-92, -18],
      [-72, -50],
      [-64, -96],
      [-30, -132],
      [16, -138],
      [50, -112],
      [62, -70],
      [84, -40],
      [94, 0],
      [60, 22],
      [-30, 24],
    ]);
    pen.solid(heap, hide, { shade: 13 });
    pen.within(heap, (b) => {
      for (const l of [
        [
          [-60, -40],
          [-30, -28],
          [-6, -44],
        ],
        [
          [10, -104],
          [30, -94],
          [46, -104],
        ],
        [
          [30, -30],
          [56, -20],
          [78, -26],
        ],
        [
          [-48, -90],
          [-30, -80],
          [-18, -92],
        ],
      ] as Path[])
        b.stroke(q(l), 4 * k, shadeOf(hide, 0.5), 0.6);
      b.fill(q(ellipse(-34, -104, 18, 8, -0.7)), lightOf(hide, 0.5), 0.55);
    });
    const mouths: Array<[number, number, number]> = front
      ? [
          [-8, -74, 30],
          [-52, -14, 22],
          [42, -10, 25],
          [30, -112, 13],
        ]
      : [
          [-34, -56, 22],
          [40, -30, 20],
        ];
    for (const [x, y, r] of mouths) {
      pen.solid(
        q([
          [x - r, y - 2],
          [x, y - r * 0.5],
          [x + r, y - 3],
          [x + r * 0.5, y + r * 0.5],
          [x - r * 0.5, y + r * 0.5],
        ]),
        '#6b2036',
        { shade: 0, contour: false, line: 2 }
      );
      teeth(
        pen,
        spotAt(x, y),
        [-0.6, -0.2, 0.2, 0.6].map(
          (t) => [t * r, -r * 0.38 + Math.abs(t) * r * 0.2, r * 0.4] as const
        )
      );
      teeth(
        pen,
        spotAt(x, y),
        [-0.4, 0, 0.4].map((t) => [t * r, r * 0.46, r * 0.32] as const),
        0,
        -1
      );
    }
    for (const [x, y, r] of front
      ? [
          [-34, -112, 9],
          [-2, -116, 10],
          [44, -78, 9],
          [-54, -62, 10],
          [24, -46, 11],
          [-16, -36, 9],
          [68, -34, 7],
          [0, 6, 9],
          [-70, 2, 6],
        ]
      : [
          [-10, -112, 9],
          [30, -84, 10],
          [-52, -22, 8],
          [2, -12, 10],
          [66, -8, 7],
        ]) {
      pen.solid(q(ellipse(x, y, r, r * 0.92)), '#fbf4e6', {
        shade: 1.4,
        contour: false,
        line: 1.8,
      });
      pen.flat(q(ellipse(x + r * 0.2, y + 0.5, r * 0.52, r * 0.56)), coat.eyes);
      pen.flat(q(ellipse(x + r * 0.2, y + 0.5, r * 0.26, r * 0.3)), '#180f1c');
      pen.flat(q(ellipse(x - r * 0.2, y - r * 0.34, r * 0.18, r * 0.18)), '#ffffff');
    }
    return;
  }

  if (kind === 'grick') {
    const w = 46 * k;
    pen.solid(
      tube(
        q([
          [-14, -36],
          [-64, -22],
          [-110, 0],
          [-140, -14],
          [-134, -36],
        ]),
        [w, w * 0.8, w * 0.5, w * 0.28, 3]
      ),
      far(hide),
      { shade: 6 }
    );
    const body = tube(
      q([
        [-60, 0],
        [10, 14],
        [46, -14],
        [14, -52],
        [4, -104],
        [26, -146],
      ]),
      [w * 0.8, w * 1.04, w * 1.06, w, w * 0.92, w * 0.86]
    );
    pen.solid(body, hide, { shade: 9 });
    pen.within(body, (b) => {
      for (let i = 0; i < 9; i++)
        b.stroke(
          q([
            [-30, -140 + i * 17],
            [14, -132 + i * 17],
            [60, -142 + i * 17],
          ]),
          2.4 * k,
          lineOf(hide),
          0.45
        );
    });
    const [cx, cy] = [28, -156];
    if (!front)
      pen.solid(
        q([
          [cx, cy],
          [cx + 28, cy - 14],
          [cx + 44, cy - 2, 1],
          [cx + 24, cy + 14],
        ]),
        coat.horn,
        { shade: 3 }
      );
    for (const [a, r] of [
      [-2.7, 66],
      [-0.6, 62],
      [2.6, 66],
      [0.8, 64],
    ])
      arm(
        c,
        q([
          [cx, cy],
          [cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.36],
          [cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.64 + 6],
          [cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r * 0.8 - 6],
        ]),
        25 * k,
        coat.mark,
        front ? suck : undefined
      );
    pen.solid(q(ellipse(cx, cy, 28, 25)), hide, { shade: 6 });
    if (front) {
      pen.solid(
        q([
          [cx - 14, cy - 4],
          [cx + 4, cy - 15],
          [cx + 24, cy - 2],
          [cx + 18, cy + 26, 1],
          [cx + 4, cy + 12],
          [cx - 10, cy + 12],
        ]),
        coat.horn,
        { shade: 3 }
      );
      pen.stroke(
        q([
          [cx - 10, cy + 6],
          [cx + 6, cy + 6],
          [cx + 20, cy + 14],
        ]),
        2.6 * k,
        lineOf(coat.horn),
        0.9
      );
      const s = spotAt(cx, cy);
      eye(pen, s, -13, -9, 6, 5, { iris: coat.eyes, kind: 'glow' });
      eye(pen, s, 19, -11, 5, 4.6, { iris: coat.eyes, kind: 'glow' });
    }
    return;
  }

  // Hanging from its own membrane: a bell with arms.
  for (const [x, y, r] of [
    [-70, -34, 1],
    [-36, -12, 1],
    [2, -4, 1],
    [40, -12, 1],
    [74, -36, 1],
  ])
    arm(
      c,
      q([
        [x * 0.4, -112],
        [x * 0.8, -76],
        [x, y - 26],
        [x * 1.2 + r * 8, y],
      ]),
      24 * k,
      x < 0 ? hide : far(hide)
    );
  const bell = q([
    [-82, -100],
    [-70, -150],
    [-30, -192],
    [2, -222, 1],
    [34, -190],
    [74, -148],
    [86, -98],
    [58, -112, 1],
    [32, -92],
    [4, -108, 1],
    [-26, -90],
    [-52, -110, 1],
  ]);
  pen.solid(bell, hide, { shade: 11 });
  pen.within(bell, (b) => {
    for (const x of [-52, -24, 6, 36, 60])
      b.stroke(
        q([
          [x * 0.2, -206],
          [x * 0.8, -160],
          [x, -104],
        ]),
        3.4 * k,
        lineOf(hide),
        0.45
      );
    b.fill(q(ellipse(-26, -166, 12, 22, 0.6)), lightOf(hide, 0.4), 0.45);
  });
  if (front) {
    const s = spotAt(8, -140);
    eye(pen, s, -14, 0, 8, 6.4, { iris: coat.eyes, kind: 'glow' });
    eye(pen, s, 18, -1, 6.6, 6, { iris: coat.eyes, kind: 'glow' });
  }
}
