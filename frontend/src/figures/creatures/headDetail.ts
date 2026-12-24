// ============================================
// What makes a head read from behind, and two faces of their own
//
// Seen from behind a head has no face to know it by: it needs the lie of its
// fur or feathers, the fold of the nape and, on a striped beast, its stripes.
// The drawings are laid over a head heads.ts has drawn, in its own units: the
// skull is about 30 of them from the middle to the edge.
// ============================================

import { ellipse, tube, type Path, type Pen } from '../pen';
import { comb, eye, INK, lightOf, lineOf, mix, shadeOf, teeth, type Spot } from './clay';
import type { Coat, HeadSpec } from './heads';

/** The lie of the fur or the feathers down the back of a head. */
export function nape(pen: Pen, onto: readonly Path[], at: Spot, spec: HeadSpec, coat: Coat): void {
  if (spec.scaled || spec.extra === 'elephant' || spec.extra === 'bald' || spec.extra === 'skull')
    return;
  const { u, ps } = at;
  const [rx, ry] = spec.skull;
  const line = lineOf(coat.hide);
  const feathers = Boolean(spec.beak);
  pen.withinAny(onto, (b) => {
    // Lit where the skull is roundest, and a hollow under it.
    b.fill(ps(ellipse(-rx * 0.2, -ry * 0.55, rx * 0.5, ry * 0.32)), lightOf(coat.hide, 0.14), 0.55);
    b.fill(ps(ellipse(1, ry * 0.86, rx * 0.72, ry * 0.3)), shadeOf(coat.hide, 0.3), 0.4);
    for (const [x, y, s] of [
      [-0.42, -0.12, 1],
      [0.02, -0.02, 1.1],
      [0.44, -0.14, 1],
      [-0.22, 0.32, 1.1],
      [0.24, 0.32, 1.1],
      [-0.5, 0.52, 0.9],
      [0.02, 0.64, 1],
      [0.52, 0.5, 0.9],
    ] as const) {
      const [cx, cy, w] = [x * rx, y * ry, 4.6 * s];
      b.stroke(
        ps(
          feathers
            ? [
                [cx - w, cy - 3],
                [cx, cy + 3.4],
                [cx + w, cy - 3],
              ]
            : [
                [cx - w * 0.9, cy - 2.6],
                [cx - w * 0.2, cy + 4],
                [cx + w * 0.3, cy - 1.4],
                [cx + w, cy + 2.6],
              ]
        ),
        1.7 * u,
        line,
        0.5
      );
    }
  });
}

/** Stripes over the crown and in from the cheeks. */
export function headStripes(pen: Pen, at: Spot, front: boolean, colour: string): void {
  const { u, ps } = at;
  const lines: Path[] = front
    ? [
        [
          [1, -32],
          [3, -25],
          [2, -18],
        ],
        [
          [10, -31],
          [11, -26],
          [9, -20],
        ],
        [
          [-9, -29],
          [-6, -24],
          [-6, -18],
        ],
        [
          [-32, 1],
          [-25, 3],
          [-19, 1],
        ],
        [
          [-30, 10],
          [-24, 11],
          [-18, 7],
        ],
        [
          [-24, 19],
          [-19, 18],
          [-14, 13],
        ],
      ]
    : [-23, -11, 1].map((y) => [
        [-15, y],
        [0, y - 5],
        [16, y],
      ]);
  if (!front)
    for (const side of [-1, 1])
      for (const y of [-4, 7])
        lines.push([
          [side * 32, y],
          [side * 26, y + 2],
          [side * 20, y - 1],
        ]);
  for (const line of lines) pen.stroke(ps(line), 4.8 * u, colour, 0.92);
}

/** A baboon's: a long bare snout under a heavy brow, in a ruff of cheek fur. */
export function baboonFace(pen: Pen, spec: HeadSpec, coat: Coat, at: Spot, skull: Path): void {
  const { u, p, ps } = at;
  const cape = mix(coat.hide, lightOf(coat.hide, 0.4), 0.5);
  const ruff = comb(
    (
      [
        [18, -30],
        [4, -34],
        [-12, -32],
        [-25, -22],
        [-32, -8],
        [-32, 8],
        [-26, 22],
        [-14, 31],
      ] as const
    ).map(([x, y]) => [...p(x, y)] as unknown as [number, number]),
    [13 * u, 10 * u, 15 * u],
    [-0.72, 0.42],
    3
  );
  pen.solid(ruff, cape, { shade: 4 * u });
  pen.mass([skull], coat.hide, { shade: 6 * u });
  pen.withinAny([skull], (b) => {
    for (const [x, y] of [
      [-22, -14],
      [-12, -24],
      [2, -28],
      [-25, 0],
      [-20, 12],
    ])
      b.stroke(
        ps([
          [x + 5, y - 3],
          [x, y],
          [x - 6, y + 5],
        ]),
        1.8 * u,
        lineOf(coat.hide),
        0.45,
        'end'
      );
  });
  // The snout: a long box, blunt at the end, coming towards the lower right.
  const snout = tube(
    ps([
      [6, 2],
      [20, 13],
      [36, 25],
    ]),
    [36 * u, 31 * u, 27 * u]
  );
  pen.solid(snout, coat.belly, { shade: 5 * u });
  pen.within(snout, (b) => {
    // Paler ridges along it.
    for (const [dx, dy] of [
      [0, 0],
      [-5, 6],
    ])
      b.stroke(
        ps([
          [12 + dx, 0 + dy],
          [22 + dx, 8 + dy],
          [33 + dx, 17 + dy],
        ]),
        3.4 * u,
        lightOf(coat.belly, 0.3),
        0.75
      );
    b.stroke(
      ps([
        [6, 8],
        [16, 17],
        [25, 25],
      ]),
      1.6 * u,
      lineOf(coat.belly),
      0.45
    );
  });
  const [nx, ny] = p(43, 23);
  pen.solid(ellipse(nx, ny, 8 * u, 6.4 * u, 0.5), mix(INK, coat.belly, 0.24), {
    shade: 1.6 * u,
    light: 0.5,
  });
  for (const [x, y] of [
    [41, 24.4],
    [46.4, 22.6],
  ])
    pen.flat(ps(ellipse(x, y, 1.7, 1.3)), INK, 0.95);
  pen.stroke(
    ps([
      [44, 32],
      [34, 35],
      [22, 29],
      [10, 20],
    ]),
    2.4 * u,
    lineOf(coat.belly),
    0.95
  );
  teeth(pen, at, [[33, 34, 8]], -0.15, 1);

  const [w, h, x, y] = spec.eye;
  eye(pen, at, 21, y - 3, w * 0.8, h, { iris: coat.eyes, scowl: spec.scowl, inner: -1 });
  eye(pen, at, x, y, w, h, { iris: coat.eyes, scowl: spec.scowl });
  pen.solid(
    ps([
      [-12, -7],
      [0, -14],
      [12, -10],
      [22, -15],
      [31, -9],
      [22, -8.6],
      [12, -3.4],
      [1, -7.6],
    ]),
    shadeOf(coat.hide, 0.22),
    { shade: 2 * u }
  );
  pen.solid(ps(ellipse(-23, 2, 6, 7.6)), mix(coat.belly, coat.hide, 0.3), { shade: 2 * u });
}

/** Tongues of flame up from the crown and down the neck, for a head that burns. */
export function flames(pen: Pen, at: Spot, front: boolean, colour: string): void {
  const { u, p } = at;
  const root = (
    front
      ? [
          [20, -26],
          [8, -31],
          [-6, -31],
          [-19, -25],
          [-29, -12],
          [-33, 4],
          [-31, 20],
        ]
      : [
          [24, -24],
          [12, -31],
          [-2, -33],
          [-16, -28],
          [-26, -16],
          [-30, 0],
          [-28, 16],
        ]
  ).map(([x, y]) => [...p(x, y)] as unknown as [number, number]);
  for (const [length, tone, contour] of [
    [31, colour, true],
    [17, lightOf(mix(colour, '#ffd35a', 0.6), 0.1), false],
  ] as const)
    pen.solid(
      comb(root, [length * u, length * 0.62 * u, length * 1.25 * u], [-0.42, -0.9], 5),
      tone,
      {
        shade: 2 * u,
        contour,
        line: contour ? undefined : 0,
        light: 0.8,
      }
    );
}
