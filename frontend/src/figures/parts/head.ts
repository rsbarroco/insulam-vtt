// ============================================
// Heads and faces
// ============================================

import { ellipse, type Brush, type Path } from '../pen';
import { INK, lightOf, lineOf, luminance, mix, shadeOf } from '../colour';
import type { Frame } from './frame';
import { scales } from './texture';

/** The face and skull, chin to the lower right. */
export const HEAD_FRONT: Path = [
  [-2, -42],
  [20, -37],
  [33, -21],
  [35, -6],
  [35.5, 7],
  [32.5, 20],
  [25, 33],
  [16, 41.5],
  [6, 42],
  [-8, 36],
  [-23, 26],
  [-30, 13],
  [-35, -3],
  [-33, -20],
  [-21, -36],
];
export const HEAD_BACK: Path = [
  [0, -42],
  [22, -36],
  [35, -18],
  [36, 2],
  [30, 20],
  [18, 33],
  [2, 38],
  [-14, 39],
  [-27, 31],
  [-35, 16],
  [-36, -4],
  [-32, -22],
  [-19, -37],
];

export interface Face {
  label: string;
  /** Brow ends, inner then outer, as offsets from level; positive is lower. */
  brow: [inner: number, outer: number];
  browWidth: number;
  /** How open the eyes are, 1 for wide. */
  open: number;
  mouth: 'smile' | 'grin' | 'line' | 'smirk' | 'soft' | 'frown';
  lashes?: boolean;
  lines?: boolean;
  blush?: boolean;
}

export const FACES: Readonly<Record<string, Face>> = {
  calm: { label: 'Calm', brow: [0, 0], browWidth: 3, open: 0.8, mouth: 'line' },
  cheerful: {
    label: 'Cheerful',
    brow: [-1.5, 0],
    browWidth: 2.8,
    open: 0.9,
    mouth: 'grin',
    blush: true,
  },
  gentle: {
    label: 'Gentle',
    brow: [-0.5, 0],
    browWidth: 2.2,
    open: 0.9,
    mouth: 'soft',
    lashes: true,
    blush: true,
  },
  confident: {
    label: 'Confident',
    brow: [2, -1.5],
    browWidth: 2.3,
    open: 0.78,
    mouth: 'smirk',
    lashes: true,
  },
  stern: { label: 'Stern', brow: [4, -1], browWidth: 4, open: 0.68, mouth: 'frown' },
  sly: { label: 'Sly', brow: [2.4, -2.5], browWidth: 2.8, open: 0.64, mouth: 'smirk' },
  weathered: {
    label: 'Weathered',
    brow: [1.8, 0.5],
    browWidth: 3.6,
    open: 0.68,
    mouth: 'line',
    lines: true,
  },
  bold: { label: 'Bold', brow: [2.6, -2], browWidth: 3.4, open: 0.82, mouth: 'grin' },
};

/** One eye, `w` its half width: white, iris, pupil and a glint under a heavy upper lid. */
function eye(
  b: Brush,
  f: Frame,
  cx: number,
  cy: number,
  w: number,
  face: Face,
  lineColour: string
): void {
  const { h, hp } = f;
  const high = 8.4 * face.open;
  const white: Path = hp([
    [cx - w, cy + 1.5, 1],
    [cx - w * 0.62, cy - high * 0.66],
    [cx + w * 0.1, cy - high * 0.86],
    [cx + w * 0.76, cy - high * 0.52],
    [cx + w * 1.02, cy + 0.6, 1],
    [cx + w * 0.62, cy + high * 0.56],
    [cx - w * 0.05, cy + high * 0.74],
    [cx - w * 0.66, cy + high * 0.52],
  ]);
  const iris = f.colour('eyes');
  b.fill(white, '#fdf8f0');
  b.clipped(white, () => {
    const [ix, iy] = h(cx + w * 0.1, cy - 0.3);
    const r = 5.9 * f.sk.u;
    b.fill(ellipse(ix, iy, r * (w / 6.6), r * 1.16), shadeOf(iris, 0.55));
    b.fill(ellipse(ix, iy + r * 0.3, r * 0.76 * (w / 6.6), r * 0.88), lightOf(iris, 0.16));
    b.fill(ellipse(ix, iy, r * 0.46 * (w / 6.6), r * 0.6), '#1b1220');
    // The lid's own shadow.
    b.fill(
      hp([
        [cx - w - 2, cy - high],
        [cx + w + 2, cy - high],
        [cx + w + 2, cy - high * 0.42],
        [cx, cy - high * 0.6],
        [cx - w - 2, cy - high * 0.34],
      ]),
      '#4b3358',
      0.35
    );
  });
  b.stroke(
    hp([
      [cx - w - 1.1, cy + 1.8],
      [cx - w * 0.62, cy - high * 0.68],
      [cx + w * 0.1, cy - high * 0.9],
      [cx + w * 0.78, cy - high * 0.54],
      [cx + w * 1.12, cy + 0.8],
    ]),
    (face.lashes ? 3.7 : 3) * f.sk.u,
    INK
  );
  b.stroke(
    hp([
      [cx - w * 0.6, cy + high * 0.62],
      [cx, cy + high * 0.8],
      [cx + w * 0.62, cy + high * 0.62],
    ]),
    1.1,
    lineColour,
    0.7
  );
  const [gx, gy] = h(cx - w * 0.22 * b.lit + w * 0.1, cy - high * 0.24);
  b.fill(ellipse(gx, gy, 1.5 * f.sk.u, 1.8 * f.sk.u), '#ffffff');
}

export function drawHumanHead(f: Frame): void {
  const { pen, h, hp } = f;
  const u = f.sk.u;
  const skin = f.colour('skin');
  const line = lineOf(skin);
  const dark = shadeOf(skin, 0.42);
  const path = hp(f.front ? HEAD_FRONT : HEAD_BACK);
  pen.on('head').solid(path, skin, { shade: 6 * u, light: 0.3 });
  if (!f.front) {
    pen.within(path, (b) => {
      // The round of the skull, the hollow of the nape and the folds under it.
      b.fill(hp(ellipse(-9, -21, 15, 11, -0.4)), lightOf(skin, 0.2), 0.55);
      b.fill(hp(ellipse(0, 33, 25, 13)), shadeOf(skin, 0.3), 0.55);
      for (const [y, w, alpha] of [
        [19, 15, 0.7],
        [26, 11, 0.5],
      ])
        b.stroke(
          hp([
            [-w, y - 2],
            [0, y + 1.6],
            [w, y - 2],
          ]),
          2 * u,
          line,
          alpha
        );
      for (const side of [-1, 1])
        b.stroke(
          hp([
            [side * 7, 28],
            [side * 8, 34],
            [side * 11, 40],
          ]),
          1.7 * u,
          line,
          0.4
        );
    });
    return;
  }

  const face = FACES[f.part('face')] ?? FACES.calm;
  const lips = mix(skin, '#a03a4c', luminance(skin) < 0.35 ? 0.42 : 0.5);
  pen.on('face').within(path, (b) => {
    if (face.blush) {
      const warm = mix(skin, '#e0605e', 0.42);
      for (const [x, y, rx] of [
        [-10, 18, 7],
        [30, 17, 5],
      ]) {
        const [cx, cy] = h(x, y);
        b.fill(ellipse(cx, cy, rx * u, 3.8 * u), warm, 0.4);
        b.fill(ellipse(cx, cy, rx * 0.65 * u, 2.4 * u), warm, 0.35);
      }
    }
    eye(b, f, -2, 5, 7.2, face, line);
    eye(b, f, 25, 4.4, 6, face, line);
    if (face.lashes) {
      b.stroke(
        hp([
          [-8.6, 3.6],
          [-12.6, 0.6],
        ]),
        2.2 * u,
        INK,
        1,
        'end'
      );
      b.stroke(
        hp([
          [-9.2, 6],
          [-12.4, 5],
        ]),
        1.7 * u,
        INK,
        1,
        'end'
      );
      b.stroke(
        hp([
          [30.6, 3],
          [33.4, 0.6],
        ]),
        1.8 * u,
        INK,
        1,
        'end'
      );
    }
    const brow = f.part('hair') === 'bald' ? shadeOf(skin, 0.62) : mix(f.colour('hair'), INK, 0.34);
    const [inner, outer] = face.brow;
    b.stroke(
      hp([
        [7.5, -7.6 + inner],
        [-2, -11.4 + (inner + outer) * 0.4],
        [-12.5, -7.4 + outer],
      ]),
      face.browWidth * 1.15 * u,
      brow,
      1
    );
    b.stroke(
      hp([
        [18.5, -8 + inner],
        [25.5, -11.6 + (inner + outer) * 0.4],
        [33, -8 + outer],
      ]),
      face.browWidth * u,
      brow,
      1
    );

    // The nose: its shadow side and its tip.
    b.fill(
      hp([
        [13.6, 0],
        [20, 15.6],
        [18, 19.4],
        [12, 19.2],
        [14, 13],
      ]),
      dark,
      0.34
    );
    b.stroke(
      hp([
        [11.6, 18.2],
        [15.6, 20.2],
        [20, 17.6],
        [19.4, 14],
      ]),
      2.3 * u,
      line,
      0.85
    );

    if (face.mouth === 'grin') {
      const mouth = hp([
        [5, 28.6, 1],
        [14, 30.2],
        [23.5, 28, 1],
        [20, 34],
        [13.4, 35.6],
        [8, 33.4],
      ]);
      b.fill(mouth, '#6b2534');
      b.clipped(mouth, () =>
        b.fill(
          hp([
            [4, 27],
            [24, 27],
            [23, 31],
            [14, 32.6],
            [5, 31],
          ]),
          '#fff8ee'
        )
      );
      b.outline(mouth, line, 1.4 * u);
    } else {
      const shapes: Record<string, Path> = {
        smile: [
          [6, 29.4],
          [14, 32],
          [22, 29],
        ],
        soft: [
          [8, 29.6],
          [14, 31.6],
          [20.6, 29.2],
        ],
        line: [
          [7, 30.4],
          [14, 31],
          [21.6, 30],
        ],
        smirk: [
          [7.4, 31.4],
          [14, 31.8],
          [20, 29.8],
          [23.4, 27],
        ],
        frown: [
          [7, 32],
          [14, 30],
          [21.6, 31.6],
        ],
      };
      if (face.mouth === 'soft' || face.lashes)
        b.fill(
          hp([
            [8.4, 30],
            [14, 30.6],
            [20.4, 29.6],
            [17.6, 34],
            [12, 34.4],
          ]),
          lips,
          0.75
        );
      b.stroke(hp(shapes[face.mouth]), 2.2 * u, line, 1);
      b.stroke(
        hp([
          [11.5, 36.2],
          [14.4, 37],
          [17.6, 36],
        ]),
        1.4 * u,
        dark,
        0.6
      );
    }
    if (face.lines) {
      b.stroke(
        hp([
          [-9, 13.6],
          [-3, 15.4],
          [3, 14.4],
        ]),
        1.3 * u,
        line,
        0.5
      );
      b.stroke(
        hp([
          [5.4, 20],
          [2.4, 25],
          [3, 31],
        ]),
        1.4 * u,
        line,
        0.5
      );
      b.stroke(
        hp([
          [25, 20],
          [27.4, 25],
          [26, 30],
        ]),
        1.2 * u,
        line,
        0.45
      );
      b.stroke(
        hp([
          [-2, -18],
          [10, -20],
          [24, -18.4],
        ]),
        1.3 * u,
        line,
        0.4
      );
    }
  });
}

// ── The dragon's head ───────────────────────────────────────────────────────

export function drawDragonHead(f: Frame): void {
  const { pen, hp, h } = f;
  const u = f.sk.u;
  const skin = f.colour('skin');
  const belly = lightOf(skin, 0.42);
  const line = lineOf(skin);
  const bone = '#e9dcc0';

  if (!f.front) {
    const skull = hp([
      [-2, -38],
      [18, -32],
      [29, -14],
      [28, 8],
      [18, 28],
      [6, 42],
      [-14, 42],
      [-28, 30],
      [-41, 24],
      [-46, 14],
      [-40, 2],
      [-31, -12],
      [-20, -32],
    ]);
    pen
      .on('head')
      .solid(skull, skin, { shade: 7 * u, inside: (b) => scalePatches(b, f, skin, true) });
    // The crest runs down the back of the head and neck.
    for (const [x, y, size] of [
      [-1, 34, 7],
      [2, 20, 9],
      [3, 4, 10],
      [1, -12, 10],
      [-3, -27, 9],
    ]) {
      pen.solid(
        hp([
          [x - size * 0.62, y + size * 0.4, 1],
          [x + size * 0.1, y - size * 0.9, 1],
          [x + size * 0.62, y + size * 0.4, 1],
          [x, y + size * 0.7],
        ]),
        mix(skin, f.colour('hair'), 0.55),
        { shade: 2 }
      );
    }
    return;
  }

  // Lower jaw first, then the skull and muzzle over it.
  const jaw = hp([
    [-18, 14],
    [2, 22],
    [22, 27],
    [40, 28],
    [45, 32],
    [40, 39],
    [22, 43],
    [2, 40],
    [-14, 32],
  ]);
  pen.on('head').solid(jaw, mix(skin, belly, 0.6), { shade: 4 * u });
  const skull = hp([
    [-6, -36],
    [12, -33],
    [24, -22],
    [31, -9],
    [42, 2],
    [53, 11],
    [56, 20],
    [51, 28],
    [38, 30],
    [20, 28],
    [4, 26],
    [-12, 28],
    [-26, 20],
    [-33, 4],
    [-30, -16],
    [-20, -31],
  ]);
  pen.solid(skull, skin, {
    shade: 7 * u,
    light: 0.45,
    inside: (b) => scalePatches(b, f, skin, false),
  });
  // A lighter muzzle, the mouth's corner and two teeth.
  pen.on('face').within(skull, (b) => {
    b.fill(
      hp([
        [22, 10],
        [38, 10],
        [52, 15],
        [58, 24],
        [44, 32],
        [24, 30],
        [16, 22],
      ]),
      belly,
      0.4
    );
  });
  pen.stroke(
    hp([
      [-6, 21],
      [6, 27.5],
      [22, 28],
      [38, 30],
      [52, 27],
    ]),
    2.6 * u,
    line
  );
  pen.solid(
    hp([
      [42, 28, 1],
      [47, 28, 1],
      [45.4, 34.5, 1],
    ]),
    '#fff8ea',
    { shade: 0, line: 1 }
  );
  pen.solid(
    hp([
      [29, 28.5, 1],
      [33.6, 28.8, 1],
      [31.6, 34, 1],
    ]),
    '#fff8ea',
    { shade: 0, line: 1 }
  );
  pen.flat(
    hp([
      [46, 11],
      [49.6, 11.6],
      [50, 14.2],
      [46.6, 14],
    ]),
    INK,
    0.9
  );
  pen.stroke(
    hp([
      [43, 10],
      [47, 8],
      [51, 10.4],
    ]),
    1.8 * u,
    line,
    0.8
  );

  // Eyes: amber or whatever the recipe says, with an upright slit.
  const iris = f.colour('eyes');
  const eyes: Array<[number, number, number]> = [
    [5, -3, 8],
    [31, -4.4, 4.6],
  ];
  for (const [x, y, w] of eyes) {
    const lids = hp([
      [x - w, y + 1, 1],
      [x - w * 0.2, y - 6],
      [x + w, y + 0.6, 1],
      [x + w * 0.2, y + 5.4],
    ]);
    pen.flat(lids, lightOf(iris, 0.3));
    pen.within(lids, (b) => {
      const [cx, cy] = h(x + w * 0.2, y);
      b.fill(ellipse(cx, cy, w * 0.52 * u, 6 * u), iris);
      b.fill(ellipse(cx, cy, w * 0.19 * u, 5.2 * u), '#180f1c');
      b.fill(ellipse(cx - 2 * u, cy - 2.4 * u, 1.4 * u, 1.6 * u), '#ffffff');
    });
    pen.stroke(
      hp([
        [x - w - 1, y + 1.4],
        [x - w * 0.2, y - 6.4],
        [x + w + 1, y + 1],
      ]),
      3 * u,
      INK
    );
    pen.stroke(
      hp([
        [x - w * 0.6, y + 4.6],
        [x + w * 0.2, y + 6],
        [x + w * 0.9, y + 2.6],
      ]),
      1.3 * u,
      line,
      0.8
    );
  }
  // The brow ridge gives it a look of attention rather than surprise.
  pen.solid(
    hp([
      [-8, -9],
      [2, -15],
      [13, -11],
      [20, -5, 1],
      [10, -7.4],
      [-1, -8.4],
    ]),
    lightOf(skin, 0.1),
    { shade: 2 }
  );
  pen.solid(
    hp([
      [25, -12, 1],
      [32, -12],
      [37, -6, 1],
      [31, -8],
    ]),
    lightOf(skin, 0.1),
    { shade: 1.4 }
  );
  // Spines along the jaw.
  for (const [x, y, dx, dy] of [
    [-24, 18, -13, 7],
    [-17, 26, -11, 11],
    [-28, 7, -14, 1],
  ]) {
    pen.solid(
      hp([
        [x - 3, y - 4],
        [x + dx, y + dy, 1],
        [x + 4, y + 4],
      ]),
      bone,
      { shade: 1.6, line: 1.2 }
    );
  }
}

function scalePatches(b: Brush, f: Frame, skin: string, back: boolean): void {
  const dark = shadeOf(skin, 0.5);
  const spots = back
    ? [
        [-16, -20],
        [-22, -8],
        [-12, -6],
        [14, -18],
        [18, -2],
        [12, 12],
        [-14, 8],
        [-20, 20],
        [-10, 26],
      ]
    : [
        [-22, -8],
        [-26, 2],
        [-17, 0],
        [-21, 10],
        [-13, 9],
        [-10, -26],
        [-1, -28],
        [8, -26],
        [-15, -18],
      ];
  for (const [x, y] of spots)
    b.stroke(
      f.hp([
        [x - 4, y - 1.5],
        [x, y + 2.4],
        [x + 4, y - 1.5],
      ]),
      1.6 * f.sk.u,
      dark,
      0.8
    );
}

/** Broad scales on a tail, kept here with the rest of the hide. */
export const hide = (b: Brush, path: Path, skin: string): void => scales(b, path, skin, 9);
