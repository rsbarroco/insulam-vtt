// ============================================
// Armour, worn over the clothes
// ============================================

import { ellipse, tube, type Path } from '../pen';
import { lightOf, lineOf, mix, shadeOf } from '../colour';
import { band, castOn, folds, skirt, torso, type Frame } from './frame';
import { belt, type Wearable } from './outfits';
import { fur, mail, scales } from './texture';

type Material = (path: Path, layer: string) => void;

/** A cap of armour over each shoulder. */
function shoulders(f: Frame, size: number, plates: number, colour: string, trim?: string): void {
  const { sk, pen } = f;
  const w = sk.arm * size;
  for (const near of [false, true]) {
    const [x, y] = near ? sk.nearShoulder : sk.farShoulder;
    const lean = near ? -1 : 1;
    pen.on(near ? 'nearPauldron' : 'farPauldron');
    for (let i = plates - 1; i >= 0; i--) {
      const dy = i * w * 0.32;
      const s = 1 - i * 0.1;
      const cap: Path = [
        [x - lean * w * 0.62 * s, y - w * 0.36 + dy, 1],
        [x - lean * w * 0.1, y - w * 0.64 + dy],
        [x + lean * w * 0.56 * s, y - w * 0.36 + dy],
        [x + lean * w * 0.8 * s, y + w * 0.3 + dy],
        [x + lean * w * 0.6 * s, y + w * 0.54 + dy, 1],
        [x - lean * w * 0.02, y + w * 0.36 + dy],
        [x - lean * w * 0.56 * s, y + w * 0.28 + dy, 1],
      ];
      pen.solid(cap, colour, { shade: w * 0.18 });
      if (trim && i === 0) {
        pen.stroke(
          [
            [x + lean * w * 0.62, y + w * 0.44],
            [x - lean * w * 0.02, y + w * 0.27],
            [x - lean * w * 0.52, y + w * 0.19],
          ],
          3,
          trim
        );
      }
    }
  }
}

/** Hanging strips or plates below the belt. */
function tassets(
  f: Frame,
  count: number,
  length: number,
  colour: string,
  layer: string,
  studs: boolean
): void {
  const { sk, pen } = f;
  const top = sk.waistY + 8;
  const half = sk.hips * 0.54 + 4;
  pen.on(layer);
  for (let i = 0; i < count; i++) {
    const a = -half + (2 * half * i) / count;
    const b = -half + (2 * half * (i + 1)) / count;
    const spread = 1.1;
    const mid = (a + b) / 2;
    const drop = length * (1 - 0.14 * Math.abs(mid / half));
    const x = sk.cx;
    const strip: Path = [
      [x + a * 0.94, top, 1],
      [x + b * 0.94, top, 1],
      [x + b * spread + 0.6, top + drop * 0.8],
      [x + mid * spread, top + drop + 4, 1],
      [x + a * spread - 0.6, top + drop * 0.8],
    ];
    pen.solid(strip, colour, { shade: 3 });
    if (studs)
      pen.solid(ellipse(x + mid * spread, top + drop * 0.72, 1.9, 1.9), f.colour('metal'), {
        shade: 0.7,
        line: 0.9,
      });
  }
}

export const leather: Wearable = {
  label: 'Leather',
  look: { hand: 'bare', bracers: true },
  draw: (f) => {
    const { sk, pen, front } = f;
    const hide = f.colour('leather');
    const chest = torso(sk, 3, sk.waistY + 10, 15);
    tassets(f, 5, (sk.crotchY - sk.waistY) * 0.92, hide, 'armourSkirt', true);
    pen.on('armour').solid(chest, hide, { shade: 8 });
    pen.within(chest, (b) => {
      const dark = shadeOf(hide, 0.65);
      const x = sk.cx + (front ? 6 : -3);
      b.stroke(
        [
          [x - 1, sk.shoulderY - 6],
          [x + 1, sk.chestY + 4],
          [x, sk.waistY + 12],
        ],
        2,
        dark,
        0.8
      );
      b.stroke(
        [
          [sk.cx - sk.shoulders * 0.5, sk.chestY + 5],
          [x - 6, sk.chestY + 11],
          [x, sk.chestY + 7],
        ],
        2.4,
        dark,
        0.7
      );
      b.stroke(
        [
          [sk.cx + sk.shoulders * 0.5, sk.chestY + 3],
          [x + 8, sk.chestY + 10],
          [x, sk.chestY + 7],
        ],
        2.4,
        dark,
        0.7
      );
      if (front) {
        for (let i = 0; i < 4; i++) {
          const y = sk.shoulderY + 6 + i * 8 * sk.k;
          b.stroke(
            [
              [x - 5, y],
              [x + 5, y + 4],
            ],
            1.8,
            lightOf(hide, 0.75),
            1
          );
          b.stroke(
            [
              [x + 5, y],
              [x - 5, y + 4],
            ],
            1.8,
            lightOf(hide, 0.75),
            1
          );
        }
      }
    });
    shoulders(f, 1.3, 1, mix(hide, lightOf(hide), 0.25));
    belt(f, chest, hide, f.sk.waistY + 6, 8, 'belt');
  },
};

export const furs: Wearable = {
  label: 'Hide and fur',
  look: { sleeve: 'bare', bracers: true, foot: 'boots' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const hide = f.colour('leather');
    const pelt = mix(hide, '#e8d3b0', 0.42);
    const vest = torso(sk, 2.4, sk.waistY + 8, 15);
    const kilt = skirt(sk, sk.waistY + 6, sk.crotchY + (sk.kneeY - sk.crotchY) * 0.5, 8, 2);
    pen.on('armourSkirt').solid(kilt, pelt, { shade: 7, inside: (b) => fur(b, kilt, pelt, 7) });
    pen.on('armour').solid(vest, hide, { shade: 8 });
    pen.within(vest, (b) => {
      const dark = shadeOf(hide, 0.65);
      const x = sk.cx + (front ? 6 : -3);
      b.stroke(
        [
          [x, sk.shoulderY],
          [x + 1, sk.chestY + 8],
          [x, sk.waistY + 8],
        ],
        2,
        dark,
        0.8
      );
      for (let i = 0; i < 4; i++)
        b.stroke(
          [
            [x - 5, sk.chestY + i * 8 * sk.k],
            [x + 5, sk.chestY + 2 + i * 8 * sk.k],
          ],
          2,
          lightOf(hide, 0.7),
          1
        );
    });
    // A pelt across the shoulders.
    const s = sk.shoulders;
    const y = sk.shoulderY;
    const collar: Path = front
      ? [
          [sk.cx - 13, y - 8],
          [sk.cx - s * 0.46, y - 9],
          [sk.cx - s * 0.68, y + 6],
          [sk.cx - s * 0.6, y + 22 * sk.k],
          [sk.cx - s * 0.36, y + 18 * sk.k],
          [sk.cx - s * 0.12, y + 27 * sk.k],
          [sk.cx + 7, y + 17 * sk.k],
          [sk.cx + s * 0.28, y + 24 * sk.k],
          [sk.cx + s * 0.54, y + 17 * sk.k],
          [sk.cx + s * 0.6, y + 4],
          [sk.cx + s * 0.4, y - 8],
          [sk.cx + 18, y - 9],
          [sk.cx + 6, y + 5],
        ]
      : [
          [sk.cx - 13, y - 10],
          [sk.cx - s * 0.46, y - 9],
          [sk.cx - s * 0.68, y + 6],
          [sk.cx - s * 0.6, y + 24 * sk.k],
          [sk.cx - s * 0.32, y + 30 * sk.k],
          [sk.cx, y + 40 * sk.k],
          [sk.cx + s * 0.32, y + 28 * sk.k],
          [sk.cx + s * 0.56, y + 20 * sk.k],
          [sk.cx + s * 0.6, y + 4],
          [sk.cx + s * 0.4, y - 8],
          [sk.cx + 18, y - 10],
        ];
    castOn(f, 'nearPauldron', vest, collar, hide, 1, 5, 0.5);
    pen
      .on('nearPauldron')
      .solid(collar, pelt, { shade: 7, inside: (b) => fur(b, collar, pelt, 3) });
    if (front) pen.solid(ellipse(sk.cx + 6, y + 10, 5.6, 5.6), f.colour('metal'), { shade: 1.8 });
    belt(f, vest, hide, f.sk.waistY + 6, 8, 'belt');
  },
};

/** Mail or scale: a knee-length shirt of `material`, under a cloth tabard. */
function shirt(f: Frame, material: Material, hem: number): Path {
  const { sk } = f;
  const lower = skirt(sk, sk.waistY + 2, hem, 6, 2.4);
  material(lower, 'armourSkirt');
  const chest = torso(sk, 3, sk.waistY + 8, 15);
  material(chest, 'armour');
  return chest;
}

export const chain: Wearable = {
  label: 'Chain mail',
  look: { sleeve: 'mail', hand: 'glove', foot: 'boots' },
  draw: (f) => {
    const { sk, pen, front } = f;
    const metal = f.colour('metal');
    const cloth = f.colour('outfit');
    const trim = f.colour('trim');
    const rings: Material = (path, layer) =>
      pen.on(layer).solid(path, metal, { inside: (b) => mail(b, path, metal) });
    const hem = sk.crotchY + (sk.kneeY - sk.crotchY) * 0.55;
    const chest = shirt(f, rings, hem);
    // The mail collar.
    const y = sk.shoulderY;
    rings(
      [
        [sk.cx - 15, y - 12, 1],
        [sk.cx + 4, y - 6],
        [sk.cx + 20, y - 12, 1],
        [sk.cx + 25, y + 2],
        [sk.cx + 5, y + 10],
        [sk.cx - 21, y + 2],
      ],
      'gorget'
    );
    const x = sk.cx + (front ? 5 : -2);
    const w = sk.chest * 0.33;
    const tabard: Path = [
      [x - w * 0.9, y + 1, 1],
      [x + w * 0.9, y, 1],
      [x + w * 0.94, sk.chestY],
      [x + w * 0.8, sk.waistY],
      [x + w * 1.02, hem - 2],
      [x + w * 1.1, hem + 9, 1],
      [x, hem + 14],
      [x - w * 1.12, hem + 10, 1],
      [x - w * 1.04, hem - 2],
      [x - w * 0.86, sk.waistY],
      [x - w * 0.98, sk.chestY],
    ];
    castOn(f, 'armour', chest, tabard, metal, 2, 2, 0.4);
    pen.on('tabard').solid(tabard, cloth, { shade: 6 });
    folds(f, 'tabard', tabard, cloth, sk.waistY, hem + 10, [-6, 12]);
    const hemline: Path = [
      [x - w * 1.12, hem + 6],
      [x, hem + 10],
      [x + w * 1.1, hem + 5],
    ];
    pen.on('tabard').within(tabard, (b) => b.fill(tube(hemline, [5, 5, 5], 'blunt'), trim));
    if (front) emblem(f, x, sk.chestY + 1, Math.min(1, w / 20));
    belt(f, tabard, cloth, f.sk.waistY + 6, 8, 'belt');
  },
};

/** An eight-pointed star, on a tabard or breastplate. */
function emblem(f: Frame, x: number, y: number, s: number): void {
  const star: Path = Array.from({ length: 16 }, (_, i) => {
    const r = (i % 2 ? 3.6 : i % 4 ? 6.6 : 10.5) * s;
    const a = (i / 16) * Math.PI * 2;
    return [x + Math.sin(a) * r * 0.92, y - Math.cos(a) * r, 1] as const;
  });
  f.pen.solid(star, f.colour('trim'), { shade: 1.4, line: 1.2 });
}

export const scale: Wearable = {
  label: 'Scale mail',
  look: { sleeve: 'short', hand: 'glove', foot: 'boots', bracers: true },
  draw: (f) => {
    const { sk, pen } = f;
    const metal = f.colour('metal');
    const plated: Material = (path, layer) =>
      pen.on(layer).solid(path, metal, {
        inside: (b) => scales(b, path, metal, 10),
      });
    const chest = shirt(f, plated, sk.crotchY + (sk.kneeY - sk.crotchY) * 0.3);
    const y = sk.shoulderY;
    pen.on('gorget').solid(
      [
        [sk.cx - 14, y - 11, 1],
        [sk.cx + 4, y - 5],
        [sk.cx + 19, y - 11, 1],
        [sk.cx + 22, y],
        [sk.cx + 5, y + 7],
        [sk.cx - 18, y],
      ],
      f.colour('leather'),
      { shade: 2.4 }
    );
    shoulders(f, 1.36, 2, f.colour('leather'), f.colour('metal'));
    belt(f, chest, metal, f.sk.waistY + 6, 8, 'belt');
  },
};

/** The hard shell over the chest that breastplate and plate share. */
function cuirass(f: Frame): Path {
  const { sk, pen, front } = f;
  const metal = f.colour('metal');
  const trim = f.colour('trim');
  const shell = torso(sk, 4, sk.waistY + 5, 15);
  pen.on('armour').solid(shell, metal, { shade: 10, light: 0.6 });
  pen.within(shell, (b) => {
    const x = sk.cx + (front ? 7 : -3);
    if (front) {
      // The ridge down the middle turns the light.
      b.fill(
        [
          [x, sk.shoulderY - 10, 1],
          [x + 60, sk.shoulderY - 10, 1],
          [x + 60, sk.waistY + 12, 1],
          [x, sk.waistY + 12, 1],
          [x + 3, sk.chestY + 4],
        ],
        shadeOf(metal),
        0.34
      );
      b.stroke(
        [
          [x, sk.shoulderY - 2],
          [x + 3, sk.chestY + 4],
          [x, sk.waistY + 8],
        ],
        3,
        lightOf(metal, 0.8),
        0.95
      );
      b.stroke(
        [
          [sk.cx - sk.chest * 0.5, sk.waistY - 7],
          [x, sk.waistY - 1],
          [sk.cx + sk.chest * 0.5, sk.waistY - 8],
        ],
        1.8,
        lineOf(metal),
        0.7
      );
      b.stroke(
        [
          [sk.cx - sk.chest * 0.3, sk.shoulderY + 8],
          [sk.cx - sk.chest * 0.38, sk.chestY + 2],
          [sk.cx - sk.chest * 0.28, sk.chestY + 14],
        ],
        4,
        '#ffffff',
        0.5
      );
    } else {
      b.stroke(
        [
          [x, sk.shoulderY - 4],
          [x - 2, sk.chestY + 6],
          [x + 1, sk.waistY + 8],
        ],
        2.2,
        lineOf(metal),
        0.65
      );
      b.stroke(
        [
          [x - 6, sk.chestY + 14],
          [x - 18, sk.chestY + 2],
          [x - 20, sk.shoulderY + 10],
        ],
        2.2,
        shadeOf(metal, 0.6),
        0.6
      );
      b.stroke(
        [
          [x + 8, sk.chestY + 14],
          [x + 20, sk.chestY + 2],
          [x + 21, sk.shoulderY + 10],
        ],
        2.2,
        shadeOf(metal, 0.6),
        0.6
      );
    }
  });
  const y = sk.shoulderY;
  pen.on('gorget').solid(
    [
      [sk.cx - 14, y - 13, 1],
      [sk.cx + 3, y - 7],
      [sk.cx + 19, y - 13, 1],
      [sk.cx + 22, y - 2],
      [sk.cx + 4, y + 5],
      [sk.cx - 17, y - 1],
    ],
    metal,
    { shade: 3 }
  );
  pen.stroke(
    [
      [sk.cx - 17, y - 2],
      [sk.cx + 4, y + 3.6],
      [sk.cx + 22, y - 3],
    ],
    3,
    trim
  );
  return shell;
}

export const breastplate: Wearable = {
  label: 'Breastplate',
  look: { bracers: true },
  draw: (f) => {
    const hide = f.colour('leather');
    tassets(f, 5, (f.sk.crotchY - f.sk.waistY) * 0.85, hide, 'armourSkirt', true);
    const shell = cuirass(f);
    shoulders(f, 1.3, 1, f.colour('metal'), f.colour('trim'));
    belt(f, shell, f.colour('metal'), f.sk.waistY + 7, 7, 'belt');
  },
};

export const plate: Wearable = {
  label: 'Plate',
  look: { sleeve: 'plate', hand: 'gauntlet', leg: 'plate', foot: 'plate' },
  draw: (f) => {
    const { sk, pen } = f;
    const metal = f.colour('metal');
    const cloth = f.colour('outfit');
    // Cloth shows between the plates.
    const under = skirt(sk, sk.waistY + 2, sk.crotchY + (sk.kneeY - sk.crotchY) * 0.42, 6, 1);
    pen.on('armourSkirt').solid(under, cloth, { shade: 6 });
    folds(f, 'armourSkirt', under, cloth, sk.waistY, sk.kneeY, [-14, 8]);
    tassets(f, 3, (sk.crotchY - sk.waistY) * 0.82, metal, 'armourSkirt', false);
    cuirass(f);
    const fauld = band(sk, sk.waistY + 8, 9, 4.4);
    pen.on('belt').solid(fauld, metal, { shade: 2.4 });
    pen.stroke(
      [
        [sk.cx - sk.waist * 0.52 - 4, sk.waistY + 11.4],
        [sk.cx, sk.waistY + 15],
        [sk.cx + sk.waist * 0.49 + 4, sk.waistY + 10],
      ],
      2.6,
      f.colour('trim')
    );
    shoulders(f, 1.62, 3, metal, f.colour('trim'));
  },
};

export const ARMOUR: Readonly<Record<string, Wearable>> = {
  none: { label: 'None' },
  leather,
  furs,
  scale,
  chain,
  breastplate,
  plate,
};
