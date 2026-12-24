// ============================================
// What the hands hold
//
// Each thing is drawn upright round the point where the hand closes on it,
// at (0, 0), then leaned and scaled into place. The fist is painted over it.
// ============================================

import { ellipse, tube, type Path, type Pt, type SolidOptions } from '../pen';
import { INK, lightOf, lineOf, mix, shadeOf } from '../colour';
import type { FarPose, Frame, NearPose } from './frame';

export interface Held {
  label: string;
  near?: NearPose;
  far?: FarPose;
  /** Drawn over the hand that carries it: a shield, or what rests on the palm. */
  over?: true;
  /** Lean from upright, in radians; negative is outwards, away from the head. */
  lean?: number;
  draw?: (g: Grip) => void;
}

/** Drawing in the held thing's own space. */
export class Grip {
  constructor(
    readonly f: Frame,
    private readonly origin: Pt,
    private readonly lean: number,
    readonly scale: number,
    layer: string
  ) {
    f.pen.on(layer);
  }

  readonly at = (points: Path): Path => {
    const c = Math.cos(this.lean) * this.scale;
    const s = Math.sin(this.lean) * this.scale;
    return points.map(([x, y, corner]) => {
      const px = this.origin[0] + x * c - y * s;
      const py = this.origin[1] + x * s + y * c;
      return corner ? [px, py, corner] : [px, py];
    });
  };

  solid(points: Path, colour: string, options?: SolidOptions): void {
    this.f.pen.solid(this.at(points), colour, options);
  }

  rod(
    points: Path,
    widths: readonly number[],
    colour: string,
    options?: SolidOptions,
    ends: 'round' | 'blunt' = 'blunt'
  ): void {
    this.f.pen.solid(
      tube(
        this.at(points),
        widths.map((w) => w * this.scale),
        ends
      ),
      colour,
      options
    );
  }

  line(points: Path, width: number, colour: string, alpha = 1): void {
    this.f.pen.stroke(this.at(points), width * this.scale, colour, alpha);
  }

  disc(x: number, y: number, r: number, colour: string, options?: SolidOptions): void {
    this.solid(ellipse(x, y, r, r), colour, options);
  }

  get metal(): string {
    return this.f.colour('metal');
  }
  get trim(): string {
    return this.f.colour('trim');
  }
  get leather(): string {
    return this.f.colour('leather');
  }
  /** Shaft wood: the leather colour, paler. */
  get wood(): string {
    return mix(this.f.colour('leather'), '#c89a5e', 0.45);
  }
}

// ── Blades ──────────────────────────────────────────────────────────────────

/** Grip, pommel and guard under a straight blade `length` long and `width` across. */
function sword(g: Grip, length: number, width: number, guard: number, grip = 11): void {
  const steel = lightOf(g.metal, 0.32);
  const w = width / 2;
  g.solid(
    [
      [-w, -11, 1],
      [-w * 0.9, -length + w * 2.6, 1],
      [0, -length - w, 1],
      [w * 0.9, -length + w * 2.6, 1],
      [w, -11, 1],
    ],
    steel,
    { shade: 0 }
  );
  // The far bevel is in shadow: the blade has a ridge down the middle.
  g.f.pen.flat(
    g.at([
      [0, -11, 1],
      [0, -length - w + 2, 1],
      [w * 0.8, -length + w * 2.6, 1],
      [w * 0.86, -11, 1],
    ]),
    shadeOf(steel, 0.42),
    0.75
  );
  g.line(
    [
      [-w * 0.5, -16],
      [-w * 0.48, -length * 0.6],
      [-w * 0.3, -length + 6],
    ],
    1.5,
    '#ffffff',
    0.9
  );
  g.rod(
    [
      [0, -8],
      [0, grip],
    ],
    [5.4, 5],
    g.leather,
    { shade: 1.4 }
  );
  g.rod(
    [
      [-guard, -8],
      [0, -10],
      [guard, -8],
    ],
    [5, 6, 5],
    g.trim,
    { shade: 1.6 },
    'round'
  );
  g.disc(0, grip + 3, 4.6, g.trim, { shade: 1.4 });
}

const dagger = (g: Grip): void => sword(g, 40, 7.4, 8.5, 8);
const shortsword = (g: Grip): void => sword(g, 66, 9.4, 11);
const longsword = (g: Grip): void => sword(g, 96, 10, 16, 13);
const greatsword = (g: Grip): void => {
  sword(g, 132, 14, 22, 26);
  g.line(
    [
      [0, -20],
      [0, -60],
      [0, -92],
    ],
    2,
    shadeOf(g.metal, 0.5),
    0.7
  );
};

const rapier = (g: Grip): void => {
  const steel = lightOf(g.metal, 0.36);
  g.solid(
    [
      [-2.2, -10, 1],
      [-1.4, -100],
      [0, -110, 1],
      [1.4, -100],
      [2.2, -10, 1],
    ],
    steel,
    { shade: 0.8, line: 1.3 }
  );
  g.rod(
    [
      [0, -8],
      [0, 10],
    ],
    [4.8, 4.6],
    g.leather,
    { shade: 1.2 }
  );
  g.rod(
    [
      [-12, -9],
      [0, -10],
      [12, -9],
    ],
    [3.4, 4, 3.4],
    g.trim,
    { shade: 1 },
    'round'
  );
  g.solid(
    [
      [-10, -9],
      [-7, -16],
      [0, -18],
      [7, -16],
      [10, -9],
      [0, -6],
    ],
    g.trim,
    { shade: 2 }
  );
  g.rod(
    [
      [9, -8],
      [12, 2],
      [2, 12],
    ],
    [2.6, 2.8, 2.4],
    g.trim,
    { shade: 0.8 },
    'round'
  );
  g.disc(0, 12, 3.8, g.trim, { shade: 1.2 });
};

const scimitar = (g: Grip): void => {
  const steel = lightOf(g.metal, 0.32);
  g.solid(
    [
      [3.4, -11, 1],
      [2.6, -40],
      [-6, -66],
      [-24, -88, 1],
      [-19, -66],
      [-12, -42],
      [-4.6, -11, 1],
    ],
    steel,
    { shade: 3 }
  );
  g.line(
    [
      [-1.6, -14],
      [-7, -42],
      [-18, -74],
    ],
    1.6,
    '#ffffff',
    0.85
  );
  g.rod(
    [
      [0, -8],
      [1.4, 3],
      [4.6, 11],
    ],
    [5.4, 5.2, 5],
    g.leather,
    { shade: 1.4 }
  );
  g.rod(
    [
      [-11, -6],
      [0, -10],
      [10, -11],
    ],
    [4.6, 5.6, 4.6],
    g.trim,
    { shade: 1.4 },
    'round'
  );
  g.disc(6, 13, 4, g.trim, { shade: 1.2 });
};

const sickle = (g: Grip): void => {
  const steel = lightOf(g.metal, 0.3);
  g.rod(
    [
      [0, 11],
      [0, -20],
    ],
    [5.4, 5],
    g.wood,
    { shade: 1.4 }
  );
  g.solid(
    [
      [3, -19, 1],
      [3.4, -33],
      [-5, -46],
      [-20, -51],
      [-37, -41, 1],
      [-22, -43],
      [-10, -38],
      [-4, -29],
      [-3, -19, 1],
    ],
    steel,
    { shade: 2 }
  );
  g.rod(
    [
      [0, -22],
      [0, -16],
    ],
    [7, 7],
    g.trim,
    { shade: 1 }
  );
};

// ── Axes, hammers and other heads on a haft ─────────────────────────────────

const haft = (g: Grip, top: number, bottom: number, width = 5.4): void => {
  g.rod(
    [
      [0, bottom],
      [0, top],
    ],
    [width, width],
    g.wood,
    { shade: 1.6 }
  );
};

/** One axe blade to the left (`side` -1) or right of the haft, centred at `y`. */
function axeBlade(g: Grip, y: number, size: number, side: 1 | -1): void {
  const steel = lightOf(g.metal, 0.24);
  const s = size * side;
  const v = size;
  g.solid(
    [
      [s * 0.08, y - v * 0.22, 1],
      [s * 0.46, y - v * 0.34],
      [s * 0.86, y - v * 0.74, 1],
      [s * 1.08, y - v * 0.1],
      [s * 0.82, y + v * 0.66, 1],
      [s * 0.42, y + v * 0.26],
      [s * 0.08, y + v * 0.2, 1],
    ],
    steel,
    { shade: v * 0.1 }
  );
  // The ground edge catches the light.
  g.f.pen.flat(
    g.at([
      [s * 0.86, y - v * 0.7, 1],
      [s * 1.06, y - v * 0.1],
      [s * 0.82, y + v * 0.62, 1],
      [s * 0.9, y - v * 0.06],
    ]),
    '#ffffff',
    0.6
  );
}

const handaxe = (g: Grip): void => {
  haft(g, -48, 16);
  axeBlade(g, -39, 24, -1);
  g.rod(
    [
      [0, -47],
      [0, -31],
    ],
    [8, 8],
    g.metal,
    { shade: 1.6 }
  );
};
const battleaxe = (g: Grip): void => {
  haft(g, -80, 22, 6);
  axeBlade(g, -66, 32, -1);
  g.solid(
    [
      [2, -72, 1],
      [16, -66, 1],
      [2, -60, 1],
    ],
    lightOf(g.metal, 0.2),
    { shade: 1.6 }
  );
  g.rod(
    [
      [0, -76],
      [0, -56],
    ],
    [9, 9],
    g.metal,
    { shade: 1.8 }
  );
};
const greataxe = (g: Grip): void => {
  haft(g, -112, 40, 7);
  axeBlade(g, -92, 34, -1);
  axeBlade(g, -92, 28, 1);
  g.rod(
    [
      [0, -106],
      [0, -78],
    ],
    [11, 11],
    g.trim,
    { shade: 2 }
  );
  g.solid(
    [
      [-4, -106, 1],
      [0, -124, 1],
      [4, -106, 1],
    ],
    lightOf(g.metal, 0.3),
    { shade: 1.4 }
  );
};

const club = (g: Grip): void => {
  g.solid(
    [
      [-3, 14],
      [-4, 0],
      [-6, -26],
      [-11, -50],
      [-8, -66],
      [2, -70],
      [11, -62],
      [11, -46],
      [6, -24],
      [4, 0],
      [3.6, 14],
    ],
    g.wood,
    { shade: 4 }
  );
  for (const [x, y] of [
    [-3, -52],
    [4, -40],
    [0, -28],
  ])
    g.line(
      [
        [x - 2, y],
        [x, y - 4],
        [x + 3, y],
      ],
      1.6,
      shadeOf(g.wood, 0.6),
      0.8
    );
  g.rod(
    [
      [0, 10],
      [0, -7],
    ],
    [9, 9],
    g.leather,
    { shade: 1.6 }
  );
};
const greatclub = (g: Grip): void => {
  g.solid(
    [
      [-4, 26],
      [-5, 0],
      [-8, -44],
      [-16, -82],
      [-13, -108],
      [2, -116],
      [16, -106],
      [16, -80],
      [9, -42],
      [5, 0],
      [4.6, 26],
    ],
    g.wood,
    { shade: 6 }
  );
  for (const [x, y] of [
    [-14, -92],
    [15, -88],
    [-11, -72],
    [13, -70],
  ])
    g.solid(
      [
        [x - 2, y - 3, 1],
        [x + Math.sign(x) * 9, y - 2, 1],
        [x - 1, y + 3.4, 1],
      ],
      g.metal,
      { shade: 1, line: 1.2 }
    );
  g.rod(
    [
      [-13, -60],
      [12, -59],
    ],
    [6, 6],
    g.metal,
    { shade: 1.6 }
  );
};

const mace = (g: Grip): void => {
  haft(g, -56, 18, 5.6);
  for (const d of [-1, 1]) {
    g.solid(
      [
        [d * 2, -76, 1],
        [d * 10, -72],
        [d * 14.5, -62, 1],
        [d * 10, -51],
        [d * 2, -47, 1],
      ],
      g.metal,
      { shade: 2 }
    );
  }
  g.solid(
    [
      [-4, -78],
      [0, -84],
      [4, -78],
      [5, -62],
      [4, -46],
      [-4, -46],
      [-5, -62],
    ],
    lightOf(g.metal, 0.2),
    { shade: 2 }
  );
  g.rod(
    [
      [0, -47],
      [0, -41],
    ],
    [10, 10],
    g.trim,
    { shade: 1.2 }
  );
  g.disc(0, 19, 4.4, g.trim, { shade: 1.2 });
};
const morningstar = (g: Grip): void => {
  haft(g, -56, 18, 5.6);
  for (let i = 0; i < 8; i++) {
    const [c, s] = [Math.cos((i / 4) * Math.PI), Math.sin((i / 4) * Math.PI)];
    g.solid(
      [
        [c * 10 - s * 3.4, -66 + s * 10 + c * 3.4, 1],
        [c * 20, -66 + s * 20, 1],
        [c * 10 + s * 3.4, -66 + s * 10 - c * 3.4, 1],
      ],
      lightOf(g.metal, 0.35),
      { shade: 0.8, line: 1.2 }
    );
  }
  g.disc(0, -66, 12.4, g.metal, { shade: 4 });
  for (const [x, y] of [
    [-4, -69],
    [4, -63],
  ])
    g.solid(
      [
        [x - 2.6, y + 1],
        [x, y - 3.4],
        [x + 2.6, y + 1],
      ],
      lightOf(g.metal, 0.5),
      { shade: 0.6, line: 1 }
    );
};
const flail = (g: Grip): void => {
  haft(g, -56, 18, 5.6);
  g.rod(
    [
      [0, -58],
      [0, -48],
    ],
    [8, 8],
    g.trim,
    { shade: 1.2 }
  );
  for (const [x, y] of [
    [-2, -62],
    [-10, -66],
    [-18, -62],
    [-23, -54],
  ])
    g.solid(ellipse(x, y, 4, 3), g.metal, { shade: 0.8, line: 1.3 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    g.solid(
      [
        [-26 + c * 8 - s * 3, -40 + s * 8 + c * 3, 1],
        [-26 + c * 16.4, -40 + s * 16.4, 1],
        [-26 + c * 8 + s * 3, -40 + s * 8 - c * 3, 1],
      ],
      lightOf(g.metal, 0.35),
      { shade: 0.6, line: 1.1 }
    );
  }
  g.disc(-26, -40, 10.4, g.metal, { shade: 3.4 });
};
const hammer = (g: Grip): void => {
  haft(g, -66, 20, 6);
  g.solid(
    [
      [-20, -72, 1],
      [-16, -74],
      [12, -72, 1],
      [22, -64, 1],
      [12, -57, 1],
      [-16, -54],
      [-20, -56, 1],
    ],
    g.metal,
    { shade: 4 }
  );
  g.solid(
    [
      [-23, -75, 1],
      [-15, -75, 1],
      [-15, -53, 1],
      [-23, -53, 1],
    ],
    lightOf(g.metal, 0.22),
    { shade: 1.6 }
  );
  g.rod(
    [
      [0, -76],
      [0, -52],
    ],
    [8.6, 8.6],
    g.trim,
    { shade: 1.6 }
  );
};
const lightHammer = (g: Grip): void => {
  haft(g, -42, 14, 5);
  g.solid(
    [
      [-13, -50, 1],
      [13, -49, 1],
      [13, -36, 1],
      [-13, -35, 1],
    ],
    g.metal,
    { shade: 2.6 }
  );
  g.rod(
    [
      [0, -52],
      [0, -34],
    ],
    [6.6, 6.6],
    g.trim,
    { shade: 1.2 }
  );
};
const maul = (g: Grip): void => {
  haft(g, -98, 38, 7);
  g.solid(
    [
      [-27, -110, 1],
      [27, -110, 1],
      [29, -96],
      [27, -80, 1],
      [-27, -80, 1],
      [-29, -96],
    ],
    g.metal,
    { shade: 6 }
  );
  for (const x of [-19, 19])
    g.rod(
      [
        [x, -112],
        [x, -78],
      ],
      [7, 7],
      g.trim,
      { shade: 1.6 }
    );
  g.line(
    [
      [-10, -104],
      [0, -105],
      [10, -104],
    ],
    2.2,
    '#ffffff',
    0.55
  );
};
const pick = (g: Grip): void => {
  haft(g, -66, 20, 6);
  g.solid(
    [
      [-2, -70, 1],
      [-18, -68],
      [-36, -54, 1],
      [-17, -58],
      [-2, -57, 1],
    ],
    lightOf(g.metal, 0.2),
    { shade: 2.4 }
  );
  g.solid(
    [
      [2, -70, 1],
      [14, -70, 1],
      [15, -56, 1],
      [2, -57, 1],
    ],
    g.metal,
    { shade: 2 }
  );
  g.rod(
    [
      [0, -74],
      [0, -52],
    ],
    [8.6, 8.6],
    g.trim,
    { shade: 1.6 }
  );
};

const whip = (g: Grip): void => {
  const lash = mix(g.leather, INK, 0.3);
  g.rod(
    [
      [0, -13],
      [-6, -34],
      [-26, -44],
      [-38, -22],
      [-31, 8],
      [-14, 24],
      [-20, 52],
      [-36, 60],
    ],
    [5, 4.6, 4.4, 4, 3.6, 3.2, 2.4, 1.2],
    lash,
    { shade: 1.2, line: 1.2 },
    'round'
  );
  g.rod(
    [
      [0, 14],
      [0, -14],
    ],
    [6.4, 6],
    g.leather,
    { shade: 1.6 }
  );
  g.rod(
    [
      [0, -15],
      [0, -10],
    ],
    [7.6, 7.6],
    g.trim,
    { shade: 1 }
  );
  g.disc(0, 15, 4.2, g.trim, { shade: 1.2 });
};

// ── Shafts ──────────────────────────────────────────────────────────────────

/** How far below the hand the ground is, in the grip's units: a shaft stands by the feet. */
const groundOf = (g: Grip): number => g.f.motion.poleFoot / g.scale;

function spearhead(g: Grip, y: number, size: number): void {
  const steel = lightOf(g.metal, 0.3);
  const w = size * 0.3;
  g.solid(
    [
      [0, y - size, 1],
      [w, y - size * 0.34],
      [w * 0.4, y, 1],
      [-w * 0.4, y, 1],
      [-w, y - size * 0.34],
    ],
    steel,
    { shade: 0 }
  );
  g.f.pen.flat(
    g.at([
      [0, y - size + 1, 1],
      [w * 0.9, y - size * 0.34],
      [w * 0.36, y, 1],
      [0, y, 1],
    ]),
    shadeOf(steel, 0.42),
    0.7
  );
  g.rod(
    [
      [0, y + 7],
      [0, y - 1],
    ],
    [6.8, 5.6],
    g.trim,
    { shade: 1 }
  );
}

const spear = (g: Grip): void => {
  haft(g, -92, groundOf(g), 5);
  spearhead(g, -92, 30);
};
const javelin = (g: Grip): void => {
  haft(g, -72, 58, 4);
  spearhead(g, -72, 20);
};
const pike = (g: Grip): void => {
  haft(g, -128, groundOf(g), 5.6);
  spearhead(g, -128, 26);
};
const lance = (g: Grip): void => {
  g.rod(
    [
      [0, groundOf(g)],
      [0, 12],
      [0, -14],
      [0, -128],
    ],
    [6, 8, 12, 4],
    g.wood,
    { shade: 2.4 }
  );
  g.solid(
    [
      [-15, -14, 1],
      [-9, -26],
      [0, -31],
      [9, -26],
      [15, -14, 1],
      [0, -9],
    ],
    g.metal,
    { shade: 4 }
  );
  g.line(
    [
      [-3, -34],
      [2, -58],
      [-2, -82],
      [1, -108],
    ],
    3.4,
    g.trim,
    0.95
  );
  spearhead(g, -126, 18);
};
const trident = (g: Grip): void => {
  haft(g, -88, groundOf(g), 5.4);
  const steel = lightOf(g.metal, 0.24);
  g.rod(
    [
      [-13, -112],
      [-13, -98],
      [0, -90],
      [13, -98],
      [13, -112],
    ],
    [4.4, 5, 5.6, 5, 4.4],
    steel,
    { shade: 1.4 }
  );
  g.rod(
    [
      [0, -90],
      [0, -114],
    ],
    [5, 4.4],
    steel,
    { shade: 1.4 }
  );
  for (const [x, y] of [
    [-13, -110],
    [0, -114],
    [13, -110],
  ])
    g.solid(
      [
        [x - 4.6, y, 1],
        [x, y - 14, 1],
        [x + 4.6, y, 1],
        [x, y - 3],
      ],
      steel,
      { shade: 1 }
    );
  g.rod(
    [
      [0, -84],
      [0, -92],
    ],
    [8, 8],
    g.trim,
    { shade: 1.2 }
  );
};
const glaive = (g: Grip): void => {
  haft(g, -86, groundOf(g), 5.6);
  const steel = lightOf(g.metal, 0.3);
  g.solid(
    [
      [4, -86, 1],
      [5, -108],
      [1, -128],
      [-11, -146, 1],
      [-15, -124],
      [-12, -104],
      [-5, -86, 1],
    ],
    steel,
    { shade: 3 }
  );
  g.line(
    [
      [-6, -92],
      [-11, -112],
      [-11, -134],
    ],
    1.8,
    '#ffffff',
    0.85
  );
  g.rod(
    [
      [0, -78],
      [0, -90],
    ],
    [8.6, 9.6],
    g.trim,
    { shade: 1.4 }
  );
};
const halberd = (g: Grip): void => {
  haft(g, -112, groundOf(g), 5.6);
  axeBlade(g, -98, 27, -1);
  g.solid(
    [
      [2, -104, 1],
      [20, -95, 1],
      [2, -91, 1],
    ],
    lightOf(g.metal, 0.2),
    { shade: 1.6 }
  );
  g.rod(
    [
      [0, -110],
      [0, -86],
    ],
    [9, 9],
    g.metal,
    { shade: 1.6 }
  );
  spearhead(g, -112, 26);
};

const quarterstaff = (g: Grip): void => {
  g.rod(
    [
      [0, groundOf(g)],
      [0, -96],
    ],
    [7, 7],
    g.wood,
    { shade: 2 },
    'round'
  );
  for (const y of [-92, groundOf(g) - 12])
    g.rod(
      [
        [0, y],
        [0, y + 10],
      ],
      [9, 9],
      g.metal,
      { shade: 1.6 }
    );
};

/** A caster's staff: a forked head holding a stone. */
const magicStaff = (g: Grip): void => {
  const gem = g.f.colour('gem');
  const wood = g.wood;
  g.f.pen.flat(g.at(ellipse(-1, -102, 24, 24)), gem, 0.16);
  g.f.pen.flat(g.at(ellipse(-1, -102, 17, 17)), gem, 0.22);
  g.rod(
    [
      [0, groundOf(g)],
      [1, 30],
      [-1, -30],
      [0, -78],
    ],
    [6.4, 7, 6.6, 8],
    wood,
    { shade: 2 }
  );
  g.rod(
    [
      [0, -76],
      [-13, -88],
      [-15, -106],
      [-5, -121],
    ],
    [8, 7, 5.6, 2],
    wood,
    { shade: 1.8 },
    'round'
  );
  g.solid(ellipse(-0.5, -102, 9.6, 11), gem, { shade: 3.4, light: 0.8 });
  g.f.pen.flat(g.at(ellipse(-4, -106.4, 2.6, 3.2)), '#ffffff', 0.9);
  g.rod(
    [
      [0, -76],
      [12, -87],
      [15, -101],
      [10, -112],
    ],
    [8, 6.6, 5, 1.8],
    wood,
    { shade: 1.8 },
    'round'
  );
  g.rod(
    [
      [0, -80],
      [0, -70],
    ],
    [10, 9.4],
    g.trim,
    { shade: 1.4 }
  );
};

/** A druid's staff: a crook with leaves. */
const crookStaff = (g: Grip): void => {
  const leaf = g.f.colour('gem');
  g.rod(
    [
      [0, groundOf(g)],
      [2, 30],
      [-1, -40],
      [0, -88],
      [-10, -110],
      [-28, -110],
      [-32, -95],
      [-22, -88],
    ],
    [6.6, 7.4, 7, 7, 6.6, 6, 5, 2.4],
    g.wood,
    { shade: 2 },
    'round'
  );
  for (const [x, y, dx, dy] of [
    [1, -76, 16, -8],
    [-1, -70, -15, -4],
    [2, -92, 16, -13],
    [-26, -110, -6, -15],
  ]) {
    const [nx, ny] = [-dy * 0.34, dx * 0.34];
    g.solid(
      [
        [x, y, 1],
        [x + dx * 0.5 + nx, y + dy * 0.5 + ny],
        [x + dx, y + dy, 1],
        [x + dx * 0.5 - nx, y + dy * 0.5 - ny],
      ],
      leaf,
      { shade: 1.6, line: 1.2 }
    );
  }
  g.rod(
    [
      [0, -58],
      [0, -48],
    ],
    [8.6, 8.6],
    g.trim,
    { shade: 1.2 }
  );
};

const wand = (g: Grip): void => {
  const gem = g.f.colour('gem');
  g.rod(
    [
      [0, 14],
      [0, -40],
    ],
    [5.6, 3.2],
    g.wood,
    { shade: 1.2 }
  );
  g.rod(
    [
      [0, -7],
      [0, -11],
    ],
    [7, 7],
    g.trim,
    { shade: 0.8 }
  );
  g.f.pen.flat(g.at(ellipse(0, -48, 15, 15)), gem, 0.2);
  g.f.pen.flat(g.at(ellipse(0, -48, 10, 10)), lightOf(gem, 0.4), 0.35);
  const star: Path = Array.from({ length: 8 }, (_, i) => {
    const r = i % 2 ? 2.4 : 9.5;
    const a = (i / 8) * Math.PI * 2;
    return [Math.sin(a) * r, -48 - Math.cos(a) * r, 1];
  });
  g.solid(star, lightOf(gem, 0.62), { shade: 0, line: 1.1, lineColour: gem });
};

// ── Missiles ────────────────────────────────────────────────────────────────

function bow(g: Grip, half: number): void {
  // Aimed, its back is to the target and its string to the archer.
  const curve = half * 0.32 * (g.f.motion.aimed && g.f.front ? -1 : 1);
  // The string runs behind the hand, on the archer's side.
  const { pull } = g.f.motion;
  const nock: Pt[] = pull === null ? [] : [[curve * 0.9 + Math.sign(curve) * pull * 40, 0, 1]];
  g.rod(
    [[curve * 0.9, -half * 0.97], ...nock, [curve * 0.9, half * 0.97]],
    nock.length ? [1.4, 1.4, 1.4] : [1.4, 1.4],
    '#efe6d2',
    { shade: 0, light: 0, line: 0.6 }
  );
  g.rod(
    [
      [curve * 1.15, -half - 4],
      [curve * 0.82, -half * 0.94],
      [-curve * 0.1, -half * 0.6],
      [-curve * 0.1, -half * 0.22],
      [0, 0],
      [-curve * 0.1, half * 0.22],
      [-curve * 0.1, half * 0.6],
      [curve * 0.82, half * 0.94],
      [curve * 1.15, half + 4],
    ],
    [2.6, 4.4, 6.4, 7, 7, 7, 6.4, 4.4, 2.6],
    g.wood,
    { shade: 1.8 },
    'round'
  );
  g.rod(
    [
      [0, -11],
      [0, 11],
    ],
    [8.6, 8.6],
    g.leather,
    { shade: 1.6 }
  );
  for (const y of [-half * 0.66, half * 0.66])
    g.rod(
      [
        [curve * 0.02, y - 3],
        [curve * 0.02, y + 3],
      ],
      [8, 8],
      g.trim,
      { shade: 1 }
    );
}

function crossbow(g: Grip, s: number): void {
  g.rod(
    [
      [-30 * s, -34 * s],
      [0, -12 * s],
      [30 * s, -34 * s],
    ],
    [1.4, 1.4, 1.4],
    '#efe6d2',
    { shade: 0, light: 0, line: 0.6 }
  );
  g.solid(
    [
      [-4.6 * s, -46 * s, 1],
      [4.6 * s, -46 * s, 1],
      [5 * s, 2],
      [6 * s, 20 * s],
      [8 * s, 38 * s, 1],
      [-5 * s, 38 * s, 1],
      [-4 * s, 18 * s],
      [-5 * s, 2],
    ],
    g.wood,
    { shade: 2.6 }
  );
  g.rod(
    [
      [-31 * s, -35 * s],
      [-18 * s, -45 * s],
      [0, -49 * s],
      [18 * s, -45 * s],
      [31 * s, -35 * s],
    ],
    [4, 6 * s, 8 * s, 6 * s, 4],
    g.metal,
    { shade: 2 },
    'round'
  );
  g.rod(
    [
      [0, -10 * s],
      [0, -58 * s],
    ],
    [2.8, 2.8],
    '#d8b880',
    { shade: 0.6, line: 1.1 }
  );
  g.solid(
    [
      [-4 * s, -56 * s, 1],
      [0, -68 * s, 1],
      [4 * s, -56 * s, 1],
    ],
    lightOf(g.metal, 0.4),
    { shade: 0.8, line: 1.2 }
  );
}

const sling = (g: Grip): void => {
  const cord = lightOf(g.leather, 0.2);
  g.rod(
    [
      [1, 2],
      [-9, 26],
      [-7, 50],
    ],
    [2.4, 2.6, 3],
    cord,
    { shade: 0.5, line: 1.1 }
  );
  g.rod(
    [
      [3, 2],
      [8, 26],
      [2, 50],
    ],
    [2.4, 2.6, 3],
    cord,
    { shade: 0.5, line: 1.1 }
  );
  g.disc(-2.4, 53, 7, '#9a9aa0', { shade: 2.4 });
  g.solid(
    [
      [-12, 50],
      [-9, 60],
      [-2, 65],
      [6, 60],
      [8, 50],
      [3, 57],
      [-2, 59],
      [-8, 57],
    ],
    g.leather,
    { shade: 1.6 }
  );
};

const dart = (g: Grip): void => {
  g.rod(
    [
      [0, 20],
      [0, -26],
    ],
    [3, 3],
    g.wood,
    { shade: 0.8 }
  );
  g.solid(
    [
      [-3.4, -24, 1],
      [0, -40, 1],
      [3.4, -24, 1],
    ],
    lightOf(g.metal, 0.3),
    { shade: 1 }
  );
  g.solid(
    [
      [0, 12, 1],
      [6, 18],
      [6, 27, 1],
      [0, 22, 1],
      [-6, 27, 1],
      [-6, 18],
    ],
    g.trim,
    { shade: 1.2, line: 1.2 }
  );
};

const blowgun = (g: Grip): void => {
  g.rod(
    [
      [0, 40],
      [0, -74],
    ],
    [6, 6],
    '#c8a765',
    { shade: 1.6 }
  );
  for (const y of [-60, -30, 22])
    g.rod(
      [
        [0, y],
        [0, y + 4],
      ],
      [7.4, 7.4],
      g.trim,
      { shade: 0.8, line: 1.1 }
    );
};

const musket = (g: Grip): void => {
  g.rod(
    [
      [0, -6],
      [0, -104],
    ],
    [5.4, 5],
    mix(g.metal, INK, 0.3),
    { shade: 1.6 }
  );
  g.solid(
    [
      [-5, -62, 1],
      [4.6, -62, 1],
      [6, -8],
      [8, 12],
      [16, 42],
      [13, 49, 1],
      [-2, 48, 1],
      [-3, 20],
      [-6, -2],
    ],
    g.wood,
    { shade: 3 }
  );
  for (const y of [-56, -34])
    g.rod(
      [
        [0, y],
        [0, y + 5],
      ],
      [10.4, 10.4],
      g.trim,
      { shade: 1 }
    );
  g.solid(
    [
      [4, -14, 1],
      [13, -18],
      [14, -9],
      [8, 0],
      [4, 0, 1],
    ],
    g.metal,
    { shade: 1.4 }
  );
};
const pistol = (g: Grip): void => {
  g.rod(
    [
      [0, -4],
      [0, -44],
    ],
    [5.6, 5.2],
    mix(g.metal, INK, 0.3),
    { shade: 1.6 }
  );
  g.solid(
    [
      [-4.6, -28, 1],
      [4.4, -28, 1],
      [6, -4],
      [13, 9],
      [10, 16],
      [3, 14],
      [-3, 4],
      [-5, -6],
    ],
    g.wood,
    { shade: 2 }
  );
  g.solid(
    [
      [4, -12, 1],
      [11, -15],
      [11, -7],
      [5, -1, 1],
    ],
    g.metal,
    { shade: 1, line: 1.2 }
  );
  g.disc(9, 14, 4.2, g.trim, { shade: 1 });
};

export const MAIN: Readonly<Record<string, Held>> = {
  none: { label: 'Empty hand' },
  dagger: { label: 'Dagger', near: 'wield', lean: -0.5, draw: dagger },
  shortsword: { label: 'Shortsword', near: 'wield', lean: -0.42, draw: shortsword },
  longsword: { label: 'Longsword', near: 'wield', lean: -0.32, draw: longsword },
  greatsword: { label: 'Greatsword', near: 'wield', lean: -0.2, draw: greatsword },
  rapier: { label: 'Rapier', near: 'wield', lean: -0.36, draw: rapier },
  scimitar: { label: 'Scimitar', near: 'wield', lean: -0.16, draw: scimitar },
  sickle: { label: 'Sickle', near: 'wield', lean: -0.1, draw: sickle },
  handaxe: { label: 'Handaxe', near: 'wield', lean: -0.36, draw: handaxe },
  battleaxe: { label: 'Battleaxe', near: 'wield', lean: -0.2, draw: battleaxe },
  greataxe: { label: 'Greataxe', near: 'wield', lean: -0.14, draw: greataxe },
  club: { label: 'Club', near: 'wield', lean: -0.44, draw: club },
  greatclub: { label: 'Greatclub', near: 'wield', lean: -0.24, draw: greatclub },
  mace: { label: 'Mace', near: 'wield', lean: -0.36, draw: mace },
  morningstar: { label: 'Morningstar', near: 'wield', lean: -0.36, draw: morningstar },
  flail: { label: 'Flail', near: 'wield', lean: -0.2, draw: flail },
  lightHammer: { label: 'Light hammer', near: 'wield', lean: -0.44, draw: lightHammer },
  warhammer: { label: 'Warhammer', near: 'wield', lean: -0.32, draw: hammer },
  maul: { label: 'Maul', near: 'wield', lean: -0.17, draw: maul },
  warPick: { label: 'War pick', near: 'wield', lean: -0.2, draw: pick },
  whip: { label: 'Whip', near: 'wield', lean: -0.2, draw: whip },
  spear: { label: 'Spear', near: 'pole', draw: spear },
  javelin: { label: 'Javelin', near: 'pole', lean: -0.16, draw: javelin },
  pike: { label: 'Pike', near: 'pole', draw: pike },
  lance: { label: 'Lance', near: 'pole', draw: lance },
  trident: { label: 'Trident', near: 'pole', draw: trident },
  glaive: { label: 'Glaive', near: 'pole', draw: glaive },
  halberd: { label: 'Halberd', near: 'pole', draw: halberd },
  quarterstaff: { label: 'Quarterstaff', near: 'pole', draw: quarterstaff },
  staff: { label: 'Mage’s staff', near: 'pole', draw: magicStaff },
  crook: { label: 'Leafy staff', near: 'pole', draw: crookStaff },
  wand: { label: 'Wand', near: 'wield', lean: -0.5, draw: wand },
  shortbow: { label: 'Shortbow', near: 'pole', lean: -0.06, draw: (g) => bow(g, 50) },
  longbow: { label: 'Longbow', near: 'pole', lean: -0.06, draw: (g) => bow(g, 82) },
  handCrossbow: {
    label: 'Hand crossbow',
    near: 'wield',
    lean: -0.3,
    draw: (g) => crossbow(g, 0.62),
  },
  lightCrossbow: {
    label: 'Light crossbow',
    near: 'wield',
    lean: -0.24,
    draw: (g) => crossbow(g, 0.92),
  },
  heavyCrossbow: {
    label: 'Heavy crossbow',
    near: 'wield',
    lean: -0.2,
    draw: (g) => crossbow(g, 1.16),
  },
  sling: { label: 'Sling', near: 'wield', draw: sling },
  dart: { label: 'Dart', near: 'wield', lean: -0.5, draw: dart },
  blowgun: { label: 'Blowgun', near: 'wield', lean: -0.26, draw: blowgun },
  musket: { label: 'Musket', near: 'wield', lean: -0.2, draw: musket },
  pistol: { label: 'Pistol', near: 'wield', lean: -0.3, draw: pistol },
};

// ── The other hand ──────────────────────────────────────────────────────────

/** A shield's face from the front, its straps and boards from behind. */
function shield(outline: Path, face: (g: Grip, path: Path) => void) {
  return (g: Grip): void => {
    if (g.f.front) {
      face(g, outline);
      return;
    }
    g.solid(outline, g.wood, { shade: 8 });
    g.f.pen.within(g.at(outline), (b) => {
      for (const x of [-18, -6, 6, 18])
        b.stroke(
          g.at([
            [x, -60],
            [x + 0.5, 0],
            [x, 70],
          ]),
          1.6,
          shadeOf(g.wood, 0.6),
          0.7
        );
    });
    g.rod(
      [
        [-20, -14],
        [0, -10],
        [20, -12],
      ],
      [7, 7, 7],
      g.leather,
      { shade: 1.6 }
    );
  };
}

const heaterShape: Path = [
  [-27, -34, 1],
  [-12, -38],
  [0, -42, 1],
  [12, -38],
  [26, -34, 1],
  [27, -8],
  [20, 18],
  [0, 44, 1],
  [-21, 18],
  [-28, -8],
];
const inset = (path: Path, k: number, dy = 0): Path =>
  path.map(([x, y, c]) => (c ? [x * k, y * k + dy, c] : [x * k, y * k + dy]));

const heater = shield(heaterShape, (g, outline) => {
  const field = g.f.colour('outfit');
  g.solid(outline, g.metal, { shade: 5 });
  const inner = inset(outline, 0.84, -0.4);
  g.solid(inner, field, { shade: 6, line: 1.3 });
  g.f.pen.within(g.at(inner), (b) => {
    b.fill(
      g.at([
        [-40, 2, 1],
        [0, -22, 1],
        [40, 2, 1],
        [40, 16, 1],
        [0, -8, 1],
        [-40, 16, 1],
      ]),
      g.trim
    );
    b.stroke(
      g.at([
        [-40, 2],
        [0, -22],
      ]),
      1.4,
      lineOf(g.trim),
      0.5
    );
  });
  g.disc(0, 17, 5, g.trim, { shade: 1.6, line: 1.2 });
});
const roundShield = shield(ellipse(0, 0, 32, 33), (g, outline) => {
  g.solid(outline, g.metal, { shade: 5 });
  const boards = ellipse(0, 0, 27.5, 28.5);
  g.solid(boards, g.f.colour('outfit'), { shade: 6, line: 1.3 });
  g.f.pen.within(g.at(boards), (b) => {
    b.fill(
      g.at([
        [0, 0, 1],
        [-6, -40, 1],
        [30, -40, 1],
      ]),
      g.trim
    );
    b.fill(
      g.at([
        [0, 0, 1],
        [6, 40, 1],
        [-30, 40, 1],
      ]),
      g.trim
    );
    b.fill(
      g.at([
        [0, 0, 1],
        [40, -8, 1],
        [40, 28, 1],
      ]),
      g.trim
    );
    b.fill(
      g.at([
        [0, 0, 1],
        [-40, 8, 1],
        [-40, -28, 1],
      ]),
      g.trim
    );
  });
  g.disc(0, 0, 9.6, g.metal, { shade: 3.4 });
  g.f.pen.flat(g.at(ellipse(-3, -3.4, 2.6, 2.2)), '#ffffff', 0.7);
});
const woodShield = shield(inset(heaterShape, 0.98), (g, outline) => {
  g.solid(outline, g.wood, { shade: 7 });
  g.f.pen.within(g.at(outline), (b) => {
    for (const x of [-15, 0, 15])
      b.stroke(
        g.at([
          [x, -50],
          [x + 0.6, 0],
          [x, 60],
        ]),
        1.7,
        shadeOf(g.wood, 0.62),
        0.8
      );
  });
  const leaf = g.f.colour('gem');
  g.solid(
    [
      [0, -26, 1],
      [11, -12],
      [9, 6],
      [0, 20, 1],
      [-9, 6],
      [-11, -12],
    ],
    leaf,
    { shade: 3 }
  );
  g.line(
    [
      [0, -20],
      [0, 0],
      [0, 26],
    ],
    2.4,
    lineOf(leaf),
    0.8
  );
  for (const y of [-12, -2, 8]) {
    g.line(
      [
        [0, y + 5],
        [6, y],
      ],
      1.6,
      lineOf(leaf),
      0.7
    );
    g.line(
      [
        [0, y + 5],
        [-6, y],
      ],
      1.6,
      lineOf(leaf),
      0.7
    );
  }
});

const book = (g: Grip): void => {
  const cover = g.f.colour('gem');
  if (!g.f.front) {
    g.solid(
      [
        [-20, -30, 1],
        [18, -28, 1],
        [20, 6, 1],
        [-18, 6, 1],
      ],
      cover,
      { shade: 4 }
    );
    return;
  }
  // Open on the palm.
  g.solid(
    [
      [-25, -21, 1],
      [0, -13, 1],
      [25, -23, 1],
      [27, 3, 1],
      [1, 12, 1],
      [-25, 5, 1],
    ],
    cover,
    { shade: 2 }
  );
  g.solid(
    [
      [-22, -25, 1],
      [-10, -25],
      [0, -15, 1],
      [1, 8, 1],
      [-10, -1],
      [-22, 1, 1],
    ],
    '#f7edd5',
    { shade: 3, line: 1.3 }
  );
  g.solid(
    [
      [0, -15, 1],
      [10, -26],
      [22, -27, 1],
      [23, -1, 1],
      [11, -2],
      [1, 8, 1],
    ],
    '#f7edd5',
    { shade: 3, line: 1.3 }
  );
  for (const i of [0, 1, 2]) {
    g.line(
      [
        [-18, -18 + i * 6],
        [-10, -18.4 + i * 6],
        [-4, -12.6 + i * 6],
      ],
      1.3,
      '#8a7560',
      0.85
    );
    g.line(
      [
        [5, -13 + i * 6],
        [11, -19.4 + i * 6],
        [19, -20.4 + i * 6],
      ],
      1.3,
      '#8a7560',
      0.85
    );
  }
};

const orb = (g: Grip): void => {
  const gem = g.f.colour('gem');
  const ball = ellipse(0, -21, 13, 13);
  g.f.pen.flat(g.at(ellipse(0, -21, 25, 25)), gem, 0.15);
  g.f.pen.flat(g.at(ellipse(0, -21, 19, 19)), lightOf(gem, 0.3), 0.22);
  g.solid(ball, gem, { shade: 4.4, light: 0.8 });
  g.f.pen.within(g.at(ball), (b) => {
    b.stroke(
      g.at([
        [-9, -16],
        [-1, -21],
        [2, -14],
        [9, -19],
      ]),
      2.6 * g.scale,
      lightOf(gem, 0.75),
      0.75
    );
    b.fill(g.at(ellipse(-5, -26, 3, 3.6)), '#ffffff', 0.92);
  });
};

const symbol = (g: Grip): void => {
  g.rod(
    [
      [-4, 2],
      [-13, 18],
      [-6, 34],
    ],
    [2.2, 2.2, 2.2],
    g.trim,
    { shade: 0.4, line: 1 },
    'round'
  );
  g.rod(
    [
      [4, 2],
      [9, 16],
      [-1, 34],
    ],
    [2.2, 2.2, 2.2],
    g.trim,
    { shade: 0.4, line: 1 },
    'round'
  );
  const rays: Path = Array.from({ length: 16 }, (_, i) => {
    const r = i % 2 ? 8.6 : 15;
    const a = (i / 16) * Math.PI * 2;
    return [-3 + Math.sin(a) * r, 44 - Math.cos(a) * r, 1];
  });
  g.solid(rays, g.trim, { shade: 2 });
  g.solid(ellipse(-3, 44, 6.4, 6.4), g.f.colour('gem'), { shade: 1.8, line: 1.2 });
};

const lantern = (g: Grip): void => {
  const glow = '#ffd978';
  g.f.pen.flat(g.at(ellipse(0, 29, 31, 31)), glow, 0.16);
  g.f.pen.flat(g.at(ellipse(0, 29, 22, 22)), glow, 0.2);
  g.rod(
    [
      [-8, 13],
      [-7, 4],
      [0, 0],
      [7, 4],
      [8, 13],
    ],
    [2.6, 2.6, 2.6, 2.6, 2.6],
    g.metal,
    { shade: 0.6, line: 1.1 }
  );
  g.solid(
    [
      [-9, 16, 1],
      [9, 16, 1],
      [10.4, 41, 1],
      [-10.4, 41, 1],
    ],
    glow,
    { shade: 2 }
  );
  g.solid(
    [
      [0, 21, 1],
      [4.4, 32],
      [0, 38],
      [-4.4, 32],
    ],
    '#ff9a3c',
    { shade: 0, line: 0 }
  );
  g.solid(
    [
      [-11, 17, 1],
      [-6, 10],
      [6, 10],
      [11, 17, 1],
    ],
    g.metal,
    { shade: 1.6 }
  );
  g.solid(
    [
      [-12, 40, 1],
      [12, 40, 1],
      [11, 46, 1],
      [-11, 46, 1],
    ],
    g.metal,
    { shade: 1.4 }
  );
  for (const x of [-9.6, 9.6])
    g.rod(
      [
        [x, 16],
        [x * 1.06, 41],
      ],
      [2.4, 2.4],
      g.metal,
      { shade: 0.5, line: 1 }
    );
};

const lute = (g: Grip): void => {
  const body = mix(g.wood, '#d98a3a', 0.35);
  g.rod(
    [
      [2, 24],
      [-1, -48],
    ],
    [6.4, 5.4],
    shadeOf(body, 0.3),
    { shade: 1.4 }
  );
  g.solid(
    [
      [-6, -47, 1],
      [5, -48, 1],
      [3, -66, 1],
      [-10, -62, 1],
    ],
    shadeOf(body, 0.3),
    { shade: 1.6 }
  );
  for (const [x, y] of [
    [-9, -53],
    [-11, -59],
    [7, -54],
    [6, -60],
  ])
    g.disc(x, y, 2.3, '#f2e6cc', { shade: 0.5, line: 1 });
  g.solid(
    [
      [-2, 14],
      [6, 14],
      [18, 29],
      [24, 48],
      [15, 65],
      [1, 70],
      [-13, 64],
      [-20, 47],
      [-13, 28],
    ],
    body,
    { shade: 6 }
  );
  if (!g.f.front) return;
  g.disc(3, 41, 6.6, '#3b2320', { shade: 0, light: 0 });
  g.rod(
    [
      [-6, 57],
      [11, 56],
    ],
    [4, 4],
    shadeOf(body, 0.45),
    { shade: 0.6, line: 1.1 }
  );
  for (const x of [-2, 0.4, 2.8])
    g.rod(
      [
        [x + 2, 56],
        [x - 2, -48],
      ],
      [0.9, 0.9],
      '#fbf3dd',
      { shade: 0, light: 0, line: 0, contour: false }
    );
};

export const OFF: Readonly<Record<string, Held>> = {
  none: { label: 'Empty hand' },
  heater: { label: 'Pointed shield', far: 'shield', over: true, lean: 0.06, draw: heater },
  round: { label: 'Round shield', far: 'shield', over: true, draw: roundShield },
  wooden: { label: 'Wooden shield', far: 'shield', over: true, lean: 0.06, draw: woodShield },
  book: { label: 'Open book', far: 'hold', over: true, lean: 0.05, draw: book },
  orb: { label: 'Orb', far: 'hold', draw: orb },
  symbol: { label: 'Holy symbol', far: 'hold', draw: symbol },
  lute: { label: 'Lute', far: 'hold', lean: 0.24, draw: lute },
  lantern: { label: 'Lantern', far: 'hold', draw: lantern },
  dagger: { label: 'Second dagger', far: 'hold', lean: 0.5, draw: dagger },
  shortsword: { label: 'Second shortsword', far: 'hold', lean: 0.44, draw: shortsword },
  scimitar: { label: 'Second scimitar', far: 'hold', lean: 0.6, draw: scimitar },
};
