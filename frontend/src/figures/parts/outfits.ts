// ============================================
// Clothes
// ============================================

import { ellipse, tube, type Path } from '../pen';
import { lightOf, lineOf, mix, shadeOf } from '../colour';
import { GROUND } from '../skeleton';
import { band, castOn, folds, skirt, torso, type Frame, type Look } from './frame';

export interface Wearable {
  label: string;
  look?: Partial<Look>;
  draw?: (f: Frame) => void;
}

/** A belt with a buckle, casting its shadow on what is under it. */
export function belt(
  f: Frame,
  under: Path,
  base: string,
  y = f.sk.waistY + 6,
  height = 8,
  layer = 'sash'
): void {
  const { sk, pen } = f;
  const strap = band(sk, y, height, 2.2);
  const leather = f.colour('leather');
  castOn(f, layer, under, strap, base, 0, 4, 0.45);
  pen.on(layer).solid(strap, leather, { shade: 2 });
  if (f.front) {
    const x = sk.cx + 6;
    pen.solid(
      [
        [x - 5.5, y - 3.6, 1],
        [x + 5.5, y - 4, 1],
        [x + 5.5, y + 8, 1],
        [x - 5.5, y + 8.4, 1],
      ],
      f.colour('metal'),
      { shade: 1.6, line: 1.3 }
    );
    pen.solid(
      [
        [x - 2.4, y - 0.4, 1],
        [x + 2.4, y - 0.6, 1],
        [x + 2.4, y + 4.8, 1],
        [x - 2.4, y + 5, 1],
      ],
      shadeOf(leather, 0.4),
      { shade: 0, light: 0, line: 0.8 }
    );
  }
}

/** A small bag on the belt, on the far hip in front and the near one behind. */
function pouch(f: Frame): void {
  const { sk, pen } = f;
  const s = sk.gear;
  const x = f.front ? sk.cx + sk.waist * 0.32 : sk.cx + sk.waist * 0.22;
  const y = sk.waistY + 10;
  const leather = mix(f.colour('leather'), lightOf(f.colour('leather')), 0.35);
  pen.on('sash').solid(
    [
      [x - 8 * s, y, 1],
      [x + 8 * s, y - 1, 1],
      [x + 10 * s, y + 13 * s],
      [x + 1, y + 18 * s],
      [x - 10 * s, y + 13 * s],
    ],
    leather,
    { shade: 3 }
  );
  pen.solid(
    [
      [x - 9 * s, y - 1, 1],
      [x + 9 * s, y - 2, 1],
      [x + 7 * s, y + 7 * s],
      [x, y + 9.5 * s],
      [x - 8 * s, y + 7 * s],
    ],
    leather,
    { shade: 2 }
  );
  pen.flat(ellipse(x, y + 7 * s, 1.8 * s, 1.8 * s), f.colour('metal'));
}

/** The opening at the neck: a V that shows what is worn beneath. */
function neckline(f: Frame, depth: number, colour: string, trim: string | null, width = 11): void {
  const { sk, pen } = f;
  if (!f.front) return;
  const y = sk.shoulderY - 9;
  const x = sk.cx + 5;
  const opening: Path = [
    [x - width - 1, y, 1],
    [x + width, y, 1],
    [x + 2, y + depth, 1],
  ];
  pen.on('collar').solid(opening, colour, { line: 0, shade: 2, contour: false });
  if (trim) {
    pen.stroke(
      [
        [x - width - 2, y - 1],
        [x - width * 0.4, y + depth * 0.56],
        [x + 2.4, y + depth + 1.5],
      ],
      4.2,
      trim,
      1
    );
    pen.stroke(
      [
        [x + width + 1, y - 1],
        [x + width * 0.62, y + depth * 0.5],
        [x + 1.6, y + depth + 1.5],
      ],
      4.2,
      trim,
      1
    );
  }
  pen.stroke(
    [
      [x - width - 1.6, y],
      [x - width * 0.3, y + depth * 0.6],
      [x + 2, y + depth + 1],
    ],
    1.4,
    lineOf(trim ?? colour),
    0.7
  );
  pen.stroke(
    [
      [x + width, y],
      [x + width * 0.54, y + depth * 0.52],
      [x + 2, y + depth + 1],
    ],
    1.4,
    lineOf(trim ?? colour),
    0.7
  );
}

/** A standing collar round the back of the neck. */
function backCollar(f: Frame, colour: string): void {
  if (f.front) return;
  const { sk } = f;
  const y = sk.shoulderY - 7;
  f.pen.on('collar').solid(
    [
      [sk.cx - 14, y - 2, 1],
      [sk.cx + 2, y + 1],
      [sk.cx + 18, y - 2, 1],
      [sk.cx + 18, y + 5, 1],
      [sk.cx + 2, y + 8],
      [sk.cx - 14, y + 5, 1],
    ],
    colour,
    { shade: 1.6 }
  );
}

function cloth(f: Frame, grow = 1.5, bottom?: number): Path {
  const base = f.colour('outfit');
  const path = torso(f.sk, grow, bottom);
  f.pen.on('torso').solid(path, base, { shade: 8 });
  const { sk } = f;
  const dark = shadeOf(base, 0.55);
  f.pen.within(path, (b) => {
    // Folds gathering at the waist, and the crease under the near arm.
    b.stroke(
      [
        [sk.cx - sk.waist * 0.3, sk.waistY + 4],
        [sk.cx - sk.waist * 0.38, sk.waistY - 10],
        [sk.cx - sk.waist * 0.28, sk.waistY - 22],
      ],
      2.6,
      dark,
      0.5,
      'end'
    );
    b.stroke(
      [
        [sk.cx + sk.waist * 0.3, sk.waistY + 4],
        [sk.cx + sk.waist * 0.4, sk.waistY - 9],
        [sk.cx + sk.waist * 0.36, sk.waistY - 19],
      ],
      2.6,
      dark,
      0.5,
      'end'
    );
    if (!f.front)
      b.stroke(
        [
          [sk.cx - 3, sk.shoulderY + 6],
          [sk.cx - 5, sk.chestY + 6],
          [sk.cx - 2, sk.waistY],
        ],
        2,
        dark,
        0.45
      );
  });
  return path;
}

export const tunic: Wearable = {
  label: 'Tunic',
  look: { sleeve: 'long', leg: 'trousers', foot: 'boots' },
  draw: (f) => {
    const { sk, pen } = f;
    const base = f.colour('outfit');
    const hem = sk.crotchY + (sk.kneeY - sk.crotchY) * 0.42;
    const lower = skirt(sk, sk.waistY + 4, hem, 7);
    const upper = cloth(f);
    pen.on('skirt').solid(lower, base, { shade: 7 });
    folds(f, 'skirt', lower, base, sk.waistY + 4, hem, [-20, 4, 24]);
    const edge: Path = lower.slice(2, -2).map(([x, y]) => [x, y - 3]);
    pen.on('skirt').within(lower, (b) =>
      b.fill(
        tube(
          edge,
          edge.map(() => 5.4),
          'blunt'
        ),
        f.colour('trim')
      )
    );
    pen.on('skirt').within(lower, (b) =>
      b.stroke(
        edge.map(([x, y]) => [x, y - 3]),
        1.4,
        lineOf(f.colour('trim')),
        0.6
      )
    );
    neckline(f, 20, f.colour('under'), f.colour('trim'));
    backCollar(f, f.colour('trim'));
    belt(f, upper, base);
    pouch(f);
  },
};

export const robe: Wearable = {
  label: 'Robe',
  look: { sleeve: 'wide', leg: 'hidden', foot: 'shoes' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const base = f.colour('outfit');
    const trim = f.colour('trim');
    const hem = GROUND - 9;
    const lower = skirt(sk, sk.waistY + 2, hem, 17, 2, 4);
    const upper = cloth(f, 2.5);
    pen.on('skirt').solid(lower, base, { shade: 10 });
    folds(f, 'skirt', lower, base, sk.waistY, hem, front ? [-30, -14, 26, 40] : [-32, -12, 8, 30]);
    const edge: Path = lower.slice(2, -2).map(([x, y]) => [x, y - 4]);
    pen.on('skirt').within(lower, (b) => {
      if (front) {
        // The two sides meet over a lighter inner robe.
        const under = f.colour('under');
        const gap: Path = [
          [sk.cx + 4, sk.waistY, 1],
          [sk.cx + 10, sk.waistY, 1],
          [sk.cx + 13, (sk.waistY + hem) / 2],
          [sk.cx + 20, hem + 12, 1],
          [sk.cx - 4, hem + 12, 1],
          [sk.cx + 1, (sk.waistY + hem) / 2],
        ];
        b.solid(gap, under, { line: 0, shade: 5 });
        b.stroke(
          [
            [sk.cx + 4, sk.waistY],
            [sk.cx + 1, (sk.waistY + hem) / 2],
            [sk.cx - 4.4, hem + 8],
          ],
          5.4,
          trim,
          1,
          'end'
        );
        b.stroke(
          [
            [sk.cx + 4, sk.waistY],
            [sk.cx - 1, (sk.waistY + hem) / 2],
            [sk.cx - 8.4, hem + 10],
          ],
          5.4,
          trim
        );
        b.stroke(
          [
            [sk.cx + 10, sk.waistY],
            [sk.cx + 15, (sk.waistY + hem) / 2],
            [sk.cx + 23, hem + 10],
          ],
          5.4,
          trim
        );
      }
      b.fill(
        tube(
          edge,
          edge.map(() => 7),
          'blunt'
        ),
        trim
      );
      b.stroke(
        edge.map(([x, y]) => [x, y - 4]),
        1.6,
        lineOf(trim),
        0.6
      );
    });
    if (front) {
      pen.on('collar');
      neckline(f, 28, f.colour('under'), trim, 12);
      const x = sk.cx + 7;
      pen.within(upper, (b) =>
        b.stroke(
          [
            [x, sk.shoulderY + 18],
            [x + 1, sk.chestY + 8],
            [x, sk.waistY + 4],
          ],
          1.6,
          lineOf(base),
          0.7
        )
      );
    } else backCollar(f, trim);
    // A sash, knotted at the front with its ends hanging.
    const sash = band(sk, sk.waistY + 3, 11, 3);
    castOn(f, 'sash', lower, sash, base, 0, 5, 0.45);
    pen.on('sash').solid(sash, trim, { shade: 2.4 });
    if (front) {
      const x = sk.cx - sk.waist * 0.2;
      const y = sk.waistY + 6;
      pen.solid(
        tube(
          [
            [x, y],
            [x - 4, y + 18 * sk.k],
            [x - 2, y + 36 * sk.k],
          ],
          [6, 9, 10],
          'blunt'
        ),
        trim,
        { shade: 2 }
      );
      pen.solid(
        tube(
          [
            [x + 2, y],
            [x + 7, y + 14 * sk.k],
            [x + 8, y + 26 * sk.k],
          ],
          [6, 8, 9],
          'blunt'
        ),
        trim,
        { shade: 2 }
      );
      pen.solid(ellipse(x + 1, y + 1, 5.4, 5.4), trim, { shade: 2 });
    }
  },
};

export const dress: Wearable = {
  label: 'Dress',
  look: { sleeve: 'puffed', leg: 'hidden', foot: 'shoes' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const base = f.colour('outfit');
    const trim = f.colour('trim');
    const hem = GROUND - 16;
    const petticoat = skirt(sk, sk.waistY + 20, hem + 7, 24, 0, 5);
    pen.on('skirt').solid(petticoat, f.colour('under'), { shade: 8 });
    const lower = skirt(sk, sk.waistY + 1, hem, 25, 1, 5);
    pen.solid(lower, base, { shade: 10 });
    folds(f, 'skirt', lower, base, sk.waistY, hem, [-38, -20, -4, 16, 34]);
    const edge: Path = lower.slice(2, -2).map(([x, y]) => [x, y - 9]);
    pen.on('skirt').within(lower, (b) => b.stroke(edge, 5, trim, 1));
    const upper = torso(sk, 1, sk.waistY + 6);
    pen.on('torso').solid(upper, base, { shade: 7 });
    if (front) {
      // A bodice laced over a white blouse.
      const x = sk.cx + 6;
      const top = sk.shoulderY - 6;
      const panel: Path = [
        [x - 13, top, 1],
        [x + 12, top, 1],
        [x + 9, sk.chestY + 4],
        [x + 5, sk.waistY + 2, 1],
        [x - 4, sk.waistY + 2, 1],
        [x - 9, sk.chestY + 4],
      ];
      pen
        .on('collar')
        .within(upper, (b) => b.solid(panel, f.colour('under'), { shade: 3, line: 1.4 }));
      for (let i = 0; i < 3; i++) {
        const y = sk.chestY - 2 + (i * (sk.waistY - sk.chestY)) / 3;
        const w = 9 - i * 1.6;
        pen.stroke(
          [
            [x - w, y],
            [x + w, y + 6],
          ],
          1.8,
          trim
        );
        pen.stroke(
          [
            [x + w, y],
            [x - w, y + 6],
          ],
          1.8,
          trim
        );
      }
      pen.stroke(
        [
          [x - 13, top + 1],
          [x, top + 7],
          [x + 12, top + 1],
        ],
        3.6,
        trim
      );
    } else {
      pen.on('collar').within(upper, (b) => {
        b.stroke(
          [
            [sk.cx - 2, sk.shoulderY - 2],
            [sk.cx - 4, sk.chestY + 6],
            [sk.cx - 1, sk.waistY + 4],
          ],
          2,
          shadeOf(base, 0.6),
          0.6
        );
      });
      backCollar(f, trim);
    }
    const sash = band(sk, sk.waistY + 2, 7, 1.6);
    castOn(f, 'sash', lower, sash, base, 0, 4, 0.4);
    pen.on('sash').solid(sash, trim, { shade: 1.8 });
    if (!front) {
      const [x, y] = [sk.cx - 2, sk.waistY + 4];
      pen.solid(
        tube(
          [
            [x, y],
            [x - 6, y + 20],
            [x - 5, y + 40],
          ],
          [5, 8, 9],
          'blunt'
        ),
        trim,
        { shade: 2 }
      );
      pen.solid(
        tube(
          [
            [x, y],
            [x + 7, y + 18],
            [x + 9, y + 36],
          ],
          [5, 8, 9],
          'blunt'
        ),
        trim,
        { shade: 2 }
      );
      pen.solid(
        [
          [x, y],
          [x - 9, y - 7],
          [x - 14, y],
          [x - 8, y + 6],
        ],
        trim,
        { shade: 2 }
      );
      pen.solid(
        [
          [x, y],
          [x + 9, y - 7],
          [x + 14, y],
          [x + 8, y + 6],
        ],
        trim,
        { shade: 2 }
      );
    }
  },
};

export const vest: Wearable = {
  label: 'Vest and trousers',
  look: { sleeve: 'shirt', leg: 'trousers', foot: 'tall' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const shirt = f.colour('under');
    const base = f.colour('outfit');
    const trim = f.colour('trim');
    const under = torso(sk, 1);
    pen.on('torso').solid(under, shirt, { shade: 7 });
    if (front) {
      const x = sk.cx + 6;
      const y = sk.shoulderY - 5;
      const bottom = sk.hipY + 4;
      const near: Path = [
        [x - 16, y, 1],
        [sk.cx - sk.shoulders * 0.36, y + 3],
        [sk.cx - sk.shoulders * 0.46, sk.shoulderY + 14 * sk.k],
        [sk.cx - sk.chest * 0.55 - 1, sk.chestY + 4],
        [sk.cx - sk.waist * 0.54 - 2, sk.waistY],
        [sk.cx - sk.hips * 0.55 - 2, bottom, 1],
        [x - 12, bottom + 5],
        [x - 2, bottom - 3, 1],
        [x - 1, sk.waistY],
        [x - 6, sk.chestY + 5],
      ];
      const far: Path = [
        [x + 13, y, 1],
        [sk.cx + sk.shoulders * 0.35, y + 3],
        [sk.cx + sk.shoulders * 0.42, sk.shoulderY + 14 * sk.k],
        [sk.cx + sk.chest * 0.53, sk.chestY + 4],
        [sk.cx + sk.waist * 0.5 + 2, sk.waistY],
        [sk.cx + sk.hips * 0.52 + 2, bottom - 2, 1],
        [x + 12, bottom + 3],
        [x + 2, bottom - 3, 1],
        [x + 1, sk.waistY],
        [x + 6, sk.chestY + 5],
      ];
      for (const side of [near, far]) {
        castOn(f, 'collar', under, side, shirt, 2, 2, 0.4);
        pen.on('collar').solid(side, base, { shade: 6 });
      }
      pen.stroke(
        [
          [x - 16, y],
          [x - 6, sk.chestY + 5],
          [x - 1.4, sk.waistY],
          [x - 2.4, bottom - 2],
        ],
        3.4,
        trim
      );
      pen.stroke(
        [
          [x + 13, y],
          [x + 6, sk.chestY + 5],
          [x + 1.4, sk.waistY],
          [x + 2.4, bottom - 2],
        ],
        3.4,
        trim
      );
      for (const t of [0.15, 0.5, 0.85])
        pen.solid(ellipse(x - 6, sk.waistY - 9 + t * 26 * sk.k, 1.9, 1.9), f.colour('metal'), {
          shade: 0.8,
          line: 1,
        });
      // A knotted scarf.
      const scarf: Path = [
        [x - 13, y - 5],
        [x, y + 2],
        [x + 12, y - 5],
        [x + 13, y + 1],
        [x + 3, y + 9],
        [x - 12, y + 3],
      ];
      pen.solid(scarf, trim, { shade: 2 });
      pen.solid(
        [
          [x - 1, y + 5, 1],
          [x + 6, y + 6, 1],
          [x + 9, y + 19, 1],
          [x + 1, y + 17, 1],
        ],
        trim,
        { shade: 2 }
      );
    } else {
      const back = torso(sk, 2.4, sk.hipY + 6);
      pen.on('torso').solid(back, base, { shade: 8 });
      pen.within(back, (b) => {
        b.stroke(
          [
            [sk.cx - 2, sk.shoulderY],
            [sk.cx - 5, sk.chestY + 6],
            [sk.cx - 1, sk.hipY + 6],
          ],
          2,
          shadeOf(base, 0.6),
          0.6
        );
        b.solid(
          tube(
            [
              [sk.cx - sk.waist * 0.34, sk.waistY],
              [sk.cx, sk.waistY + 3],
              [sk.cx + sk.waist * 0.3, sk.waistY],
            ],
            [5, 5, 5],
            'blunt'
          ),
          trim,
          { shade: 1.2, line: 1.2 }
        );
      });
      backCollar(f, trim);
    }
    belt(f, under, base, sk.hipY + 3, 8);
  },
};

export const wraps: Wearable = {
  label: 'Wrapped jacket',
  look: { sleeve: 'short', leg: 'loose', foot: 'wraps', bracers: true },
  draw: (f) => {
    const { sk, pen, front } = f;
    const base = f.colour('outfit');
    const trim = f.colour('trim');
    const hem = sk.crotchY + (sk.kneeY - sk.crotchY) * 0.1;
    const lower = skirt(sk, sk.waistY + 4, hem, 5);
    pen.on('skirt').solid(lower, base, { shade: 6 });
    folds(f, 'skirt', lower, base, sk.waistY, hem, [-20, 22]);
    const upper = cloth(f, 2);
    if (front) {
      neckline(f, 24, f.colour('under'), null, 12);
      const x = sk.cx + 6;
      pen.on('collar').within(upper, (b) => {
        b.stroke(
          [
            [x + 15, sk.shoulderY - 12],
            [x + 3, sk.chestY + 2],
            [sk.cx - sk.waist * 0.42, sk.waistY + 4],
          ],
          9,
          trim,
          1
        );
        b.stroke(
          [
            [x - 15, sk.shoulderY - 12],
            [x - 7, sk.shoulderY + 8],
            [x + 1, sk.chestY + 1],
          ],
          8,
          trim,
          1
        );
        b.stroke(
          [
            [x + 10, sk.shoulderY - 4],
            [x - 1, sk.chestY + 5],
            [sk.cx - sk.waist * 0.42, sk.waistY + 7],
          ],
          1.5,
          lineOf(trim),
          0.8
        );
      });
    } else backCollar(f, trim);
    const sash = band(sk, sk.waistY + 5, 13, 2.6);
    castOn(f, 'sash', lower, sash, base, 0, 4, 0.45);
    pen.on('sash').solid(sash, f.colour('leather'), { shade: 2.6 });
    pen.stroke(
      [
        [sk.cx - sk.waist * 0.5, sk.waistY + 6],
        [sk.cx, sk.waistY + 10],
        [sk.cx + sk.waist * 0.5, sk.waistY + 5],
      ],
      1.5,
      shadeOf(f.colour('leather'), 0.6),
      0.7
    );
    const x = front ? sk.cx - sk.waist * 0.24 : sk.cx + sk.waist * 0.12;
    const y = sk.waistY + 8;
    pen.solid(
      tube(
        [
          [x, y],
          [x - 6, y + 20 * sk.k],
          [x - 5, y + 40 * sk.k],
        ],
        [6, 8, 9],
        'blunt'
      ),
      f.colour('leather'),
      { shade: 2 }
    );
    pen.solid(
      tube(
        [
          [x + 3, y],
          [x + 7, y + 16 * sk.k],
          [x + 6, y + 32 * sk.k],
        ],
        [6, 8, 9],
        'blunt'
      ),
      f.colour('leather'),
      { shade: 2 }
    );
    pen.solid(ellipse(x + 1, y, 6, 6), f.colour('leather'), { shade: 2 });
  },
};

export const coat: Wearable = {
  label: 'Long coat',
  look: { sleeve: 'long', leg: 'trousers', foot: 'tall' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const base = f.colour('outfit');
    const trim = f.colour('trim');
    const waistcoat = f.colour('under');
    const hem = sk.kneeY + (GROUND - sk.kneeY) * 0.32;
    if (!front) {
      const lower = skirt(sk, sk.waistY + 2, hem, 16, 2, 4);
      pen.on('skirt').solid(lower, base, { shade: 9 });
      folds(f, 'skirt', lower, base, sk.waistY, hem, [-28, -10, 14, 30]);
      pen.on('skirt').stroke(
        [
          [sk.cx - 1, hem + 5],
          [sk.cx - 3, sk.crotchY + 4],
          [sk.cx - 1, sk.hipY],
        ],
        3.4,
        lineOf(base),
        0.9,
        'end'
      );
      const upper = cloth(f, 2.4);
      backCollar(f, trim);
      const strap = band(sk, sk.waistY + 4, 7, 2.4);
      castOn(f, 'sash', upper, strap, base, 0, 3, 0.4);
      pen.on('sash').solid(strap, trim, { shade: 1.6 });
      return;
    }
    const inner = torso(sk, 0.5);
    pen.on('torso').solid(inner, waistcoat, { shade: 6 });
    const x = sk.cx + 6;
    const y = sk.shoulderY - 6;
    const flare = 17;
    const wide = sk.waist * 0.52 + flare + (sk.hips - sk.waist) * 0.3;
    const tail: Path = [
      [sk.cx - sk.waist * 0.4, sk.waistY, 1],
      [sk.cx + sk.waist * 0.4, sk.waistY, 1],
      [sk.cx + wide * 0.8, hem - 8, 1],
      [sk.cx - wide * 0.8, hem - 6, 1],
    ];
    pen.on('coatBack').solid(tail, shadeOf(base, 0.5), { shade: 0, light: 0 });
    const near: Path = [
      [x - 15, y, 1],
      [sk.cx - sk.shoulders * 0.36, sk.shoulderY - 4],
      [sk.cx - sk.shoulders * 0.52, sk.shoulderY + 9 * sk.k],
      [sk.cx - sk.chest * 0.55 - 1, sk.chestY + 2],
      [sk.cx - sk.waist * 0.54 - 2, sk.waistY],
      [sk.cx - sk.hips * 0.56 - 5, sk.hipY + 6],
      [sk.cx - wide, hem - 2, 1],
      [sk.cx - wide * 0.7, hem + 5],
      [sk.cx - wide * 0.36, hem + 4, 1],
      [sk.cx - 8, sk.crotchY],
      [x - 5, sk.waistY + 4],
      [x - 8, sk.chestY + 6],
    ];
    const far: Path = [
      [x + 12, y, 1],
      [sk.cx + sk.shoulders * 0.35, sk.shoulderY - 4],
      [sk.cx + sk.shoulders * 0.46, sk.shoulderY + 9 * sk.k],
      [sk.cx + sk.chest * 0.53, sk.chestY + 2],
      [sk.cx + sk.waist * 0.5 + 2, sk.waistY],
      [sk.cx + sk.hips * 0.53 + 5, sk.hipY + 4],
      [sk.cx + wide * 0.96, hem - 6, 1],
      [sk.cx + wide * 0.8, hem],
      [sk.cx + wide * 0.6, hem - 2, 1],
      [x + 16, sk.crotchY],
      [x + 7, sk.waistY + 4],
      [x + 8, sk.chestY + 6],
    ];
    for (const side of [far, near]) {
      castOn(f, 'coat', inner, side, waistcoat, 2, 2, 0.4);
      pen.on('coat').solid(side, base, { shade: 7 });
    }
    pen.within(near, (b) =>
      b.stroke(
        [
          [sk.cx - wide * 0.66, hem + 6],
          [sk.cx - wide * 0.56, sk.crotchY + 8],
          [sk.cx - sk.waist * 0.34, sk.waistY + 6],
        ],
        3.2,
        shadeOf(base, 0.55),
        0.55,
        'end'
      )
    );
    pen.stroke(
      [
        [x - 8, sk.chestY + 6],
        [x - 5, sk.waistY + 4],
        [sk.cx - 8, sk.crotchY],
        [sk.cx - wide * 0.36, hem + 3],
      ],
      3.6,
      trim
    );
    pen.stroke(
      [
        [x + 8, sk.chestY + 6],
        [x + 7, sk.waistY + 4],
        [x + 16, sk.crotchY],
        [sk.cx + wide * 0.6, hem - 3],
      ],
      3.6,
      trim
    );
    // Turned-back lapels and the waistcoat's buttons.
    pen.on('collar').solid(
      [
        [x - 15, y - 3, 1],
        [x - 24, sk.shoulderY + 6, 1],
        [x - 17, sk.shoulderY + 11, 1],
        [x - 7, sk.chestY + 8, 1],
        [x - 7, sk.shoulderY + 10],
      ],
      trim,
      { shade: 2 }
    );
    pen.solid(
      [
        [x + 12, y - 3, 1],
        [x + 21, sk.shoulderY + 5, 1],
        [x + 15, sk.shoulderY + 10, 1],
        [x + 7, sk.chestY + 8, 1],
        [x + 7, sk.shoulderY + 10],
      ],
      trim,
      { shade: 2 }
    );
    for (const t of [0.05, 0.4, 0.75])
      pen.solid(
        ellipse(x + 0.5, sk.chestY + 6 + t * (sk.waistY - sk.chestY), 1.8, 1.8),
        f.colour('metal'),
        { shade: 0.7, line: 0.9 }
      );
    pen.solid(
      [
        [x - 9, y - 1, 1],
        [x + 8, y - 1, 1],
        [x + 5, y + 12],
        [x, y + 19],
        [x - 5, y + 12],
      ],
      '#f4ead6',
      { shade: 2.4 }
    );
    belt(f, inner, waistcoat, sk.hipY - 2, 6);
  },
};

export const OUTFITS: Readonly<Record<string, Wearable>> = {
  tunic,
  vest,
  coat,
  robe,
  dress,
  wraps,
};
