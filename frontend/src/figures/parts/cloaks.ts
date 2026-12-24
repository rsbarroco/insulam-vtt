// ============================================
// Cloaks and what is carried on the back
// ============================================

import { ellipse, tube, type Path } from '../pen';
import { lightOf, lineOf, mix, shadeOf } from '../colour';
import { GROUND } from '../skeleton';
import { castOn, torso, type Frame } from './frame';
import { fur } from './texture';

type Draw = (f: Frame) => void;

function drape(f: Frame, hem: number, flare: number): Path {
  const { sk } = f;
  const s = sk.shoulders;
  const y = sk.shoulderY;
  const { cx } = sk;
  const grow = sk.arm * 0.34;
  const left = cx - s * 0.52 - grow;
  const right = cx + s * 0.48 + grow;
  const w0 = left - flare;
  const w1 = right + flare * 0.9;
  const waves = 4;
  const hemline = Array.from({ length: waves * 2 - 1 }, (_, i) => {
    const t = (i + 1) / (waves * 2);
    return [w0 + (w1 - w0) * t, hem + Math.sin(Math.PI * t) * 5 + (i % 2 ? -3 : 3.4)] as const;
  });
  return [
    [cx - 13, y - 9],
    [cx - s * 0.36, y - 6],
    [left, y + 8],
    [left - flare * 0.32, (y + hem) / 2],
    [w0, hem - 3, 1],
    ...hemline,
    [w1, hem - 6, 1],
    [right + flare * 0.3, (y + hem) / 2],
    [right, y + 7],
    [cx + s * 0.34, y - 6],
    [cx + 17, y - 9],
  ];
}

function hung(f: Frame, hem: number, flare: number): void {
  const { sk, pen, front } = f;
  const cloth = f.colour('cloak');
  const path = drape(f, hem, flare);
  const y = sk.shoulderY;
  if (front) {
    // The inside is seen behind the body, darker than the outside.
    pen.on('cloakBack').solid(path, shadeOf(cloth, 0.34), { shade: 10, light: 0.12 });
    pen.within(path, (b) => {
      for (const x of [-0.46, -0.3, 0.32, 0.48]) {
        b.stroke(
          [
            [sk.cx + (sk.shoulders + flare * 2.4) * x, hem + 6],
            [sk.cx + (sk.shoulders + flare) * x, (y + hem) / 2 + 20],
            [sk.cx + sk.shoulders * x, y + 40],
          ],
          4,
          shadeOf(cloth, 0.62),
          0.6,
          'end'
        );
      }
    });
    // It closes over the collarbones with a clasp.
    const s = sk.shoulders;
    const collar: Path = [
      [sk.cx - 12, y - 11],
      [sk.cx - s * 0.36, y - 7],
      [sk.cx - s * 0.5 - 2, y + 5],
      [sk.cx - s * 0.46, y + 15 * sk.k],
      [sk.cx - s * 0.24, y + 11],
      [sk.cx + 7, y + 14, 1],
      [sk.cx + s * 0.26, y + 9],
      [sk.cx + s * 0.44, y + 13 * sk.k],
      [sk.cx + s * 0.46, y + 4],
      [sk.cx + s * 0.34, y - 7],
      [sk.cx + 17, y - 11],
      [sk.cx + 6, y - 1],
    ];
    castOn(f, 'mantle', torso(sk, 3), collar, f.colour('outfit'), 1, 5, 0.45);
    pen.on('mantle').solid(collar, cloth, { shade: 4 });
    pen.solid(ellipse(sk.cx + 7, y + 9, 5.6, 5.6), f.colour('metal'), { shade: 1.8 });
    pen.solid(ellipse(sk.cx + 7, y + 9, 2.6, 2.6), f.colour('gem'), { shade: 1, line: 0.9 });
    return;
  }
  pen.on('cloakBack').solid(path, cloth, { shade: 12 });
  pen.within(path, (b) => {
    const dark = shadeOf(cloth, 0.55);
    const wide = sk.shoulders + flare * 2;
    for (const [x, lean] of [
      [-0.34, 0.5],
      [-0.14, 0.45],
      [0.08, 0.3],
      [0.3, 0.5],
    ] as const) {
      b.stroke(
        [
          [sk.cx + wide * x, hem + 8],
          [sk.cx + wide * x * 0.86, (y + hem) / 2 + 10],
          [sk.cx + sk.shoulders * x * lean, y + 16],
        ],
        5.4,
        dark,
        0.6,
        'end'
      );
      b.stroke(
        [
          [sk.cx + wide * x - 6 * b.lit, hem + 8],
          [sk.cx + wide * x * 0.86 - 5 * b.lit, (y + hem) / 2 + 20],
          [sk.cx + sk.shoulders * x * lean - 3, y + 50],
        ],
        3,
        lightOf(cloth, 0.4),
        0.4,
        'end'
      );
    }
  });
}

export const cloak: Draw = (f) => {
  hung(f, GROUND - 14, 15);
  if (f.front || f.part('headwear') === 'hood') return;
  // The collar, or the hood lying on the shoulders.
  const { sk, pen } = f;
  const cloth = f.colour('cloak');
  const y = sk.shoulderY;
  const lying: Path = [
    [sk.cx - 24, y - 6],
    [sk.cx - 27, y + 10],
    [sk.cx - 10, y + 27],
    [sk.cx + 4, y + 32],
    [sk.cx + 20, y + 25],
    [sk.cx + 30, y + 8],
    [sk.cx + 26, y - 7],
    [sk.cx + 2, y + 1],
  ];
  pen.on('cloakBack').solid(lying, mix(cloth, lightOf(cloth), 0.3), { shade: 5 });
  pen.stroke(
    [
      [sk.cx - 15, y + 4],
      [sk.cx + 3, y + 17],
      [sk.cx + 19, y + 3],
    ],
    2.4,
    shadeOf(cloth, 0.6),
    0.6
  );
};

export const cape: Draw = (f) => {
  const { sk } = f;
  hung(f, sk.kneeY - 8, 10);
};

export const furCloak: Draw = (f) => {
  const { sk, pen, front } = f;
  hung(f, GROUND - 16, 14);
  const pelt = mix('#d9c6a3', f.colour('cloak'), 0.16);
  const s = sk.shoulders;
  const y = sk.shoulderY;
  const ruff: Path = front
    ? [
        [sk.cx - 12, y - 13],
        [sk.cx - s * 0.4, y - 13],
        [sk.cx - s * 0.62, y + 2],
        [sk.cx - s * 0.56, y + 17],
        [sk.cx - s * 0.3, y + 15],
        [sk.cx - 2, y + 24],
        [sk.cx + 7, y + 16, 1],
        [sk.cx + 15, y + 22],
        [sk.cx + s * 0.34, y + 13],
        [sk.cx + s * 0.54, y + 14],
        [sk.cx + s * 0.57, y + 1],
        [sk.cx + s * 0.38, y - 13],
        [sk.cx + 18, y - 13],
        [sk.cx + 6, y + 2],
      ]
    : [
        [sk.cx - 14, y - 14],
        [sk.cx - s * 0.42, y - 12],
        [sk.cx - s * 0.64, y + 3],
        [sk.cx - s * 0.56, y + 20],
        [sk.cx - s * 0.2, y + 26],
        [sk.cx + 6, y + 30],
        [sk.cx + s * 0.34, y + 22],
        [sk.cx + s * 0.57, y + 15],
        [sk.cx + s * 0.58, y + 1],
        [sk.cx + s * 0.38, y - 12],
        [sk.cx + 18, y - 14],
      ];
  pen
    .on(front ? 'mantle' : 'cloakBack')
    .solid(ruff, pelt, { shade: 6, inside: (b) => fur(b, ruff, pelt, 11) });
  if (front) pen.solid(ellipse(sk.cx + 7, y + 14, 5, 5), f.colour('metal'), { shade: 1.6 });
};

/** A strap across the chest, for what is worn on the back. */
function strap(f: Frame): void {
  const { sk, pen } = f;
  const leather = f.colour('leather');
  const line: Path = [
    [sk.cx + sk.shoulders * 0.32, sk.shoulderY - 4],
    [sk.cx + 6, sk.chestY + 8],
    [sk.cx - sk.waist * 0.5, sk.waistY + 4],
  ];
  const body = torso(sk, 4);
  pen
    .on('strap')
    .within(body, (b) =>
      b.solid(tube(line, [6.4, 6.4, 6.4], 'blunt'), leather, { shade: 1.6, line: 1.3 })
    );
}

export const quiver: Draw = (f) => {
  const { sk, pen, front } = f;
  strap(f);
  const s = sk.gear;
  const leather = f.colour('leather');
  // Slung so the arrows rise over the near shoulder.
  const top: readonly [number, number] = [
    sk.cx - sk.shoulders * (front ? 0.5 : 0.3),
    sk.shoulderY - 6,
  ];
  const end: readonly [number, number] = [sk.cx + sk.shoulders * 0.2, sk.waistY + 12];
  const layer = front ? 'pack' : 'pack';
  const dx = (end[0] - top[0]) / Math.hypot(end[0] - top[0], end[1] - top[1]);
  const dy = (end[1] - top[1]) / Math.hypot(end[0] - top[0], end[1] - top[1]);
  pen.on(layer);
  for (const [off, long] of [
    [-6, 24],
    [0, 29],
    [6, 22],
  ]) {
    const x = top[0] - dy * off * s;
    const y = top[1] + dx * off * s;
    pen.solid(
      tube(
        [
          [x, y],
          [x - dx * long * s, y - dy * long * s],
        ],
        [2.6, 2.6],
        'blunt'
      ),
      '#c9a572',
      { shade: 0.6, line: 1 }
    );
    const [ex, ey] = [x - dx * long * s, y - dy * long * s];
    const [bx, by] = [x - dx * (long - 13) * s, y - dy * (long - 13) * s];
    pen.solid(
      [
        [ex, ey, 1],
        [ex - dy * 5 * s + dx * 3, ey + dx * 5 * s + dy * 3],
        [bx - dy * 4 * s, by + dx * 4 * s, 1],
        [bx, by, 1],
        [bx + dy * 4 * s, by - dx * 4 * s, 1],
        [ex + dy * 5 * s + dx * 3, ey - dx * 5 * s + dy * 3],
      ],
      f.colour('trim'),
      { shade: 1.4, line: 1.1 }
    );
  }
  pen.solid(tube([top, end], [20 * s, 16 * s]), leather, { shade: 5 });
  const lip: readonly [number, number] = [top[0] + dx * 9 * s, top[1] + dy * 9 * s];
  pen.solid(tube([top, lip], [22 * s, 21.4 * s], 'blunt'), f.colour('trim'), { shade: 2 });
};

export const pack: Draw = (f) => {
  const { sk, pen, front } = f;
  const s = Math.max(0.8, sk.gear) * Math.min(1.15, sk.shoulders / 70);
  const leather = f.colour('leather');
  const canvas = mix(leather, '#d9c08e', 0.45);
  const { cx } = sk;
  const top = sk.shoulderY + 2;
  if (front) {
    pen.on('pack').solid(
      tube(
        [
          [cx - 34 * s, top - 6],
          [cx + 34 * s, top - 8],
        ],
        [17 * s, 17 * s]
      ),
      f.colour('cloak'),
      { shade: 4 }
    );
    for (const x of [-sk.shoulders * 0.27, sk.shoulders * 0.32]) {
      pen.on('strap').solid(
        tube(
          [
            [cx + x, sk.shoulderY - 5],
            [cx + x * 1.1, sk.chestY + 4],
            [cx + x * 1.32, sk.waistY - 6],
          ],
          [6, 6.4, 6],
          'blunt'
        ),
        leather,
        { shade: 1.6, line: 1.3 }
      );
    }
    return;
  }
  const bag: Path = [
    [cx - 27 * s, top + 12],
    [cx - 22 * s, top + 1],
    [cx, top - 3],
    [cx + 24 * s, top + 1],
    [cx + 28 * s, top + 12],
    [cx + 30 * s, top + 52 * s],
    [cx + 22 * s, top + 64 * s],
    [cx, top + 67 * s],
    [cx - 24 * s, top + 64 * s],
    [cx - 30 * s, top + 52 * s],
  ];
  pen.on('pack').solid(bag, canvas, { shade: 8 });
  const flap: Path = [
    [cx - 28 * s, top + 9, 1],
    [cx, top - 4],
    [cx + 28 * s, top + 8, 1],
    [cx + 28 * s, top + 28 * s],
    [cx, top + 37 * s],
    [cx - 28 * s, top + 29 * s],
  ];
  pen.solid(flap, canvas, { shade: 5 });
  for (const x of [-13, 13]) {
    pen.solid(
      tube(
        [
          [cx + x * s, top + 4],
          [cx + x * s, top + 44 * s],
        ],
        [5 * s, 5 * s],
        'blunt'
      ),
      leather,
      { shade: 1.4, line: 1.3 }
    );
    pen.solid(
      [
        [cx + (x - 4) * s, top + 34 * s, 1],
        [cx + (x + 4) * s, top + 34 * s, 1],
        [cx + (x + 4) * s, top + 41 * s, 1],
        [cx + (x - 4) * s, top + 41 * s, 1],
      ],
      f.colour('metal'),
      { shade: 1, line: 1.1 }
    );
  }
  const roll = tube(
    [
      [cx - 36 * s, top - 5],
      [cx + 36 * s, top - 7],
    ],
    [18 * s, 18 * s]
  );
  pen.solid(roll, f.colour('cloak'), { shade: 4 });
  for (const x of [-14, 14])
    pen.stroke(
      [
        [cx + x * s, top - 15 * s],
        [cx + (x + 2) * s, top - 6],
        [cx + x * s, top + 4 * s],
      ],
      3,
      lineOf(leather)
    );
};
