// ============================================
// The heads of beasts, dragons and birds
//
// A head is a skull with a muzzle or a beak, and then ears, horns, a nose,
// eyes and teeth from the lists below. It is drawn in units from its middle:
// the skull is about 30 of them from the middle to the edge. The same heads
// sit on four-legged bodies, winged ones and people's shoulders.
// ============================================

import { ellipse, jitter, tube, type Path, type Pen, type Pt } from '../pen';
import { scales } from '../parts/texture';
import { baboonFace, nape } from './headDetail';
import {
  comb,
  eye,
  far,
  horn,
  INK,
  lightOf,
  lineOf,
  mix,
  patch,
  shadeOf,
  spot,
  teeth,
  type EyeOptions,
  type Spot,
} from './clay';

export interface Coat {
  hide: string;
  belly: string;
  /** Stripes, manes, crests and other markings. */
  mark: string;
  horn: string;
  eyes: string;
}

type EarKind = 'none' | 'point' | 'round' | 'leaf' | 'drop' | 'upright' | 'fin' | 'tuft' | 'long';
type NoseKind = 'pad' | 'snout' | 'nostril' | 'none';

export interface HeadSpec {
  skull: [rx: number, ry: number];
  /** Length, width at the root and at the tip, and how steeply it points down, in degrees. */
  muzzle?: [length: number, root: number, tip: number, down: number];
  /** A beak instead: length, depth at the root, how far it hooks down, and how steeply it points. */
  beak?: [length: number, depth: number, hook: number, down: number];
  ears?: [EarKind, number];
  nose?: NoseKind;
  /** Half width and height of the near eye, and its middle. */
  eye: [w: number, h: number, x: number, y: number];
  pupil?: EyeOptions['kind'];
  scowl?: number;
  /** How far the mouth stands open. */
  gape?: number;
  teeth?: 'fangs' | 'sabres' | 'tusks' | 'buck' | 'rows';
  /** Whether the muzzle is lighter underneath. */
  pale?: boolean;
  jowl?: number;
  ruff?: boolean;
  whiskers?: boolean;
  scaled?: boolean;
  brow?: boolean;
  /** A colour of its own for the muzzle: the dark mask of a hyena. */
  mask?: boolean;
  extra?:
    | 'ape'
    | 'baboon'
    | 'elephant'
    | 'rhino'
    | 'frill'
    | 'owl'
    | 'bald'
    | 'beard'
    | 'snake'
    | 'hood'
    | 'skull';
}

export const HEADS: Readonly<Record<string, HeadSpec>> = {
  wolf: {
    skull: [31, 28],
    muzzle: [31, 34, 19, 32],
    ears: ['point', 1.15],
    nose: 'pad',
    eye: [6.4, 6, 4, -4],
    scowl: 5,
    teeth: 'fangs',
    pale: true,
    ruff: true,
  },
  dog: {
    skull: [31, 29],
    muzzle: [20, 37, 29, 36],
    ears: ['drop', 1],
    nose: 'pad',
    eye: [6.6, 6.6, 4, -5],
    scowl: 2,
    jowl: 8,
    pale: true,
  },
  fox: {
    skull: [28, 26],
    muzzle: [29, 28, 12, 32],
    ears: ['point', 1.45],
    nose: 'pad',
    eye: [6.2, 6.2, 4, -4],
    scowl: 3,
    pale: true,
    ruff: true,
  },
  hyena: {
    skull: [31, 28],
    muzzle: [27, 36, 24, 34],
    ears: ['round', 1.15],
    nose: 'pad',
    eye: [6.2, 6, 4, -5],
    scowl: 5,
    teeth: 'fangs',
    mask: true,
    gape: 5,
  },
  cat: {
    skull: [32, 28],
    muzzle: [11, 36, 25, 38],
    ears: ['point', 0.92],
    nose: 'pad',
    eye: [8, 7.6, 1, -4],
    pupil: 'slit',
    scowl: 2,
    pale: true,
    whiskers: true,
  },
  bigcat: {
    skull: [33, 30],
    muzzle: [18, 40, 29, 38],
    ears: ['round', 0.82],
    nose: 'pad',
    eye: [7, 6, 2, -6],
    scowl: 5,
    teeth: 'fangs',
    pale: true,
    whiskers: true,
    jowl: 4,
  },
  sabre: {
    skull: [33, 30],
    muzzle: [19, 40, 29, 38],
    ears: ['round', 0.8],
    nose: 'pad',
    eye: [7, 6, 2, -6],
    scowl: 6,
    teeth: 'sabres',
    pale: true,
    whiskers: true,
  },
  bear: {
    skull: [35, 32],
    muzzle: [22, 38, 25, 34],
    ears: ['round', 0.86],
    nose: 'pad',
    eye: [5.4, 5.2, 4, -5],
    scowl: 3,
    pale: true,
  },
  badger: {
    skull: [29, 25],
    muzzle: [25, 32, 13, 34],
    ears: ['round', 0.55],
    nose: 'pad',
    eye: [4.8, 4.8, 6, -3],
    scowl: 3,
    pupil: 'dark',
  },
  weasel: {
    skull: [27, 24],
    muzzle: [17, 30, 15, 32],
    ears: ['round', 0.62],
    nose: 'pad',
    eye: [5.6, 6, 5, -4],
    pupil: 'dark',
    pale: true,
    whiskers: true,
  },
  rat: {
    skull: [28, 25],
    muzzle: [28, 32, 10, 30],
    ears: ['round', 1.2],
    nose: 'pad',
    eye: [5.6, 6, 5, -4],
    pupil: 'dark',
    scowl: 2,
    whiskers: true,
    teeth: 'buck',
  },
  boar: {
    skull: [33, 30],
    muzzle: [30, 40, 25, 38],
    ears: ['leaf', 0.8],
    nose: 'snout',
    eye: [4.8, 4.8, 5, -7],
    scowl: 5,
    teeth: 'tusks',
  },
  horse: {
    skull: [25, 26],
    muzzle: [47, 40, 25, 60],
    ears: ['upright', 1],
    nose: 'nostril',
    eye: [5.6, 6.6, 2, -1],
    pupil: 'dark',
  },
  deer: {
    skull: [25, 25],
    muzzle: [36, 34, 17, 50],
    ears: ['leaf', 1.05],
    nose: 'pad',
    eye: [6, 7, 3, -2],
    pupil: 'dark',
    pale: true,
  },
  goat: {
    skull: [25, 25],
    muzzle: [35, 34, 19, 54],
    ears: ['leaf', 0.95],
    nose: 'nostril',
    eye: [5.8, 5.6, 3, -3],
    pupil: 'goat',
    extra: 'beard',
  },
  camel: {
    skull: [24, 23],
    muzzle: [36, 32, 25, 34],
    ears: ['round', 0.5],
    nose: 'nostril',
    eye: [6.2, 5.4, 4, -4],
    pupil: 'dark',
    jowl: 5,
    pale: true,
  },
  bull: {
    skull: [32, 29],
    muzzle: [30, 44, 33, 50],
    ears: ['leaf', 0.95],
    nose: 'nostril',
    eye: [5.8, 5.4, 3, -4],
    scowl: 5,
    pale: true,
  },
  elephant: {
    skull: [37, 38],
    ears: ['none', 1],
    eye: [4.8, 5, 6, 0],
    pupil: 'dark',
    extra: 'elephant',
  },
  rhino: {
    skull: [30, 28],
    muzzle: [40, 46, 32, 42],
    ears: ['upright', 0.7],
    nose: 'nostril',
    eye: [4.4, 4.4, 4, 0],
    scowl: 3,
    extra: 'rhino',
  },
  hippo: {
    skull: [31, 27],
    muzzle: [36, 46, 50, 32],
    ears: ['round', 0.5],
    nose: 'nostril',
    eye: [5, 5, 4, -11],
    jowl: 6,
    teeth: 'tusks',
    pale: true,
  },
  ape: { skull: [34, 34], ears: ['none', 1], eye: [5, 4.6, 3, 0], scowl: 5, extra: 'ape' },
  baboon: { skull: [31, 30], ears: ['none', 1], eye: [5, 4.6, 3, -4], scowl: 6, extra: 'baboon' },
  /** A hound of the pits: heavy in the jaw, its teeth always bared. */
  pithound: {
    skull: [33, 29],
    muzzle: [31, 42, 29, 36],
    ears: ['leaf', 0.8],
    nose: 'pad',
    eye: [7, 5.6, 3, -6],
    pupil: 'slit',
    scowl: 8,
    gape: 11,
    teeth: 'rows',
    pale: true,
    jowl: 4,
    brow: true,
  },
  /** A great fiend: a short broad snarl under horns and a heavy brow. */
  fiend: {
    skull: [32, 31],
    muzzle: [19, 46, 37, 44],
    ears: ['tuft', 0.8],
    nose: 'nostril',
    eye: [7.6, 5.4, 2, -5],
    pupil: 'slit',
    scowl: 9,
    gape: 12,
    teeth: 'rows',
    jowl: 5,
    brow: true,
  },
  lizard: {
    skull: [30, 24],
    muzzle: [28, 36, 20, 24],
    nose: 'nostril',
    eye: [6.6, 6.4, 3, -8],
    pupil: 'slit',
    scowl: 2,
    scaled: true,
    pale: true,
    brow: true,
  },
  crocodile: {
    skull: [30, 21],
    muzzle: [66, 34, 21, 22],
    nose: 'nostril',
    eye: [5.6, 5.4, 4, -13],
    pupil: 'slit',
    scowl: 3,
    scaled: true,
    pale: true,
    teeth: 'rows',
    brow: true,
  },
  dragon: {
    skull: [31, 27],
    muzzle: [40, 40, 25, 30],
    ears: ['fin', 1],
    nose: 'nostril',
    eye: [7.4, 5.8, 3, -6],
    pupil: 'slit',
    scowl: 6,
    scaled: true,
    pale: true,
    teeth: 'fangs',
    brow: true,
  },
  hatchling: {
    skull: [31, 28],
    muzzle: [27, 36, 22, 30],
    ears: ['fin', 0.8],
    nose: 'nostril',
    eye: [8, 7.8, 3, -5],
    pupil: 'slit',
    scowl: 2,
    scaled: true,
    pale: true,
    brow: true,
  },
  kobold: {
    skull: [29, 26],
    muzzle: [32, 32, 18, 30],
    ears: ['fin', 0.7],
    nose: 'nostril',
    eye: [7.4, 6.8, 3, -5],
    pupil: 'slit',
    scowl: 4,
    scaled: true,
    pale: true,
    teeth: 'fangs',
  },
  tyrant: {
    skull: [33, 31],
    muzzle: [40, 50, 37, 28],
    nose: 'nostril',
    eye: [5.6, 5, 3, -11],
    pupil: 'slit',
    scowl: 6,
    scaled: true,
    pale: true,
    teeth: 'rows',
    gape: 10,
    brow: true,
  },
  longneck: {
    skull: [24, 21],
    muzzle: [28, 28, 17, 26],
    nose: 'nostril',
    eye: [5.4, 5.4, 3, -6],
    pupil: 'slit',
    scowl: 2,
    pale: true,
    teeth: 'rows',
  },
  threehorn: {
    skull: [30, 28],
    beak: [26, 34, 10, 40],
    eye: [5, 4.8, 3, -3],
    scowl: 4,
    scaled: true,
    extra: 'frill',
  },
  armoured: {
    skull: [32, 25],
    muzzle: [18, 36, 26, 34],
    nose: 'nostril',
    eye: [4.8, 4.6, 5, -5],
    scowl: 4,
    scaled: true,
  },
  turtle: {
    skull: [29, 25],
    beak: [18, 32, 9, 30],
    eye: [5.4, 5.4, 4, -5],
    scowl: 3,
    scaled: true,
  },
  snake: {
    skull: [30, 23],
    muzzle: [22, 40, 26, 26],
    nose: 'nostril',
    eye: [6, 5.8, 4, -7],
    pupil: 'slit',
    scowl: 6,
    scaled: true,
    pale: true,
    extra: 'snake',
  },
  cobra: {
    skull: [27, 22],
    muzzle: [20, 36, 24, 26],
    nose: 'nostril',
    eye: [6, 5.8, 4, -7],
    pupil: 'slit',
    scowl: 6,
    scaled: true,
    pale: true,
    extra: 'hood',
  },
  fishman: {
    skull: [31, 30],
    muzzle: [16, 42, 34, 30],
    ears: ['fin', 1.2],
    nose: 'nostril',
    eye: [7.6, 7.6, 1, -7],
    pupil: 'dark',
    scowl: 4,
    scaled: true,
    pale: true,
    teeth: 'rows',
  },
  eagle: {
    skull: [28, 27],
    beak: [27, 23, 14, 24],
    eye: [6.4, 5.8, 4, -4],
    scowl: 7,
    ears: ['none', 1],
  },
  owl: {
    skull: [34, 32],
    beak: [11, 14, 9, 62],
    eye: [9, 9.4, 0, -2],
    ears: ['tuft', 1],
    extra: 'owl',
  },
  vulture: {
    skull: [24, 23],
    beak: [28, 21, 15, 26],
    eye: [5.4, 5.2, 3, -4],
    scowl: 6,
    extra: 'bald',
  },
  raven: {
    skull: [27, 25],
    beak: [31, 20, 4, 24],
    eye: [5.4, 5.6, 4, -4],
    pupil: 'dark',
    scowl: 3,
  },
  axebeak: { skull: [25, 24], beak: [38, 38, 15, 28], eye: [5.6, 5.6, 1, -6], scowl: 5 },
  rooster: { skull: [25, 24], beak: [20, 16, 7, 24], eye: [5.6, 5.6, 4, -4], scowl: 5 },
  pteranodon: { skull: [23, 19], beak: [60, 24, 0, 18], eye: [5, 5, 3, -5], scowl: 4 },
  bat: {
    skull: [29, 26],
    muzzle: [9, 28, 19, 36],
    ears: ['long', 1.25],
    nose: 'snout',
    eye: [5.6, 6, 3, -3],
    pupil: 'dark',
    scowl: 4,
    teeth: 'fangs',
  },
  seahorse: {
    skull: [21, 21],
    muzzle: [31, 19, 11, 34],
    ears: ['fin', 0.8],
    nose: 'none',
    eye: [5.4, 5.8, 3, -3],
    pupil: 'dark',
  },
  skullHorse: {
    skull: [25, 25],
    muzzle: [47, 38, 24, 60],
    nose: 'none',
    eye: [8.4, 9.4, 2, -1],
    extra: 'skull',
  },
  skullBull: {
    skull: [31, 28],
    muzzle: [31, 42, 27, 50],
    nose: 'none',
    eye: [9, 9, 2, -4],
    extra: 'skull',
  },
};

const RAD = Math.PI / 180;

function earShape(kind: EarKind, size: number, side: 1 | -1): { path: Path; inner: Path } {
  const s = size;
  const m = (points: Path): Path =>
    points.map(([x, y, c]) => (c ? [x * s * side, y * s, c] : [x * s * side, y * s]) as Pt);
  switch (kind) {
    case 'point':
      return {
        path: m([
          [-12, 8],
          [-12, -10],
          [-9, -31, 1],
          [5, -14],
          [12, 4],
        ]),
        inner: m([
          [-7, 3],
          [-8, -10],
          [-7.6, -23, 1],
          [2, -10],
          [6, 1],
        ]),
      };
    case 'round':
      return {
        path: m([
          [-9, 8],
          [-15, -4],
          [-11, -16],
          [0, -19],
          [10, -12],
          [11, 2],
        ]),
        inner: m([
          [-6, 4],
          [-10, -4],
          [-7, -12],
          [0, -13.5],
          [6, -8],
          [6, 1],
        ]),
      };
    case 'leaf':
      return {
        path: m([
          [2, 7],
          [-13, 4],
          [-29, -3],
          [-38, -12, 1],
          [-24, -14],
          [-8, -10],
          [5, -5],
        ]),
        inner: m([
          [-6, 1],
          [-18, -2],
          [-30, -9, 1],
          [-18, -9],
          [-6, -5],
        ]),
      };
    case 'drop':
      return {
        path: m([
          [8, -8],
          [-6, -12],
          [-17, -3],
          [-21, 14],
          [-15, 27],
          [-7, 20],
          [-3, 6],
        ]),
        inner: [],
      };
    case 'upright':
      return {
        path: m([
          [-7, 6],
          [-9, -10],
          [-3, -28, 1],
          [6, -12],
          [7, 4],
        ]),
        inner: m([
          [-3, 2],
          [-5, -9],
          [-2.4, -21, 1],
          [2, -10],
          [3, 0],
        ]),
      };
    case 'long':
      return {
        path: m([
          [-12, 9],
          [-21, -10],
          [-20, -34],
          [-12, -43, 1],
          [1, -26],
          [9, -8],
          [10, 5],
        ]),
        inner: m([
          [-8, 4],
          [-14, -10],
          [-14, -28],
          [-11, -34, 1],
          [-2, -20],
          [4, -4],
        ]),
      };
    case 'fin':
      return {
        path: m([
          [4, 10],
          [-14, 17, 1],
          [-14, 6],
          [-28, 5, 1],
          [-22, -5],
          [-32, -14, 1],
          [-14, -13],
          [4, -8],
        ]),
        inner: [],
      };
    default:
      return {
        path: m([
          [-8, 6],
          [-15, -8],
          [-22, -25, 1],
          [-8, -17],
          [7, -5],
        ]),
        inner: [],
      };
  }
}

function drawEar(
  pen: Pen,
  at: Spot,
  x: number,
  y: number,
  spec: HeadSpec,
  coat: Coat,
  side: 1 | -1,
  open: boolean,
  dim: boolean
): void {
  const [kind, size] = spec.ears ?? ['none', 1];
  if (kind === 'none') return;
  const { path, inner } = earShape(kind, size, side);
  const place = (points: Path) =>
    at.ps(points.map(([px, py, c]) => (c ? [px + x, py + y, c] : [px + x, py + y])));
  const base =
    kind === 'fin'
      ? mix(coat.hide, coat.mark, 0.55)
      : spec.mask
        ? shadeOf(coat.hide, 0.3)
        : coat.hide;
  pen.solid(place(path), dim ? far(base) : base, { shade: 3 * at.u });
  if (kind === 'fin')
    for (const [tx, ty] of [
      [-14, 15],
      [-27, 5],
      [-31, -13],
    ] as const)
      pen.stroke(
        place([
          [2 * side, 0],
          [tx * 0.6 * size * side, ty * 0.6 * size],
          [tx * size * side, ty * size],
        ]),
        1.7 * at.u,
        lineOf(base),
        0.6
      );
  else if (inner.length)
    // The hollow of it, or the darker fur down its back.
    pen.flat(
      place(inner),
      open ? mix(shadeOf(coat.hide, 0.35), '#b8606a', 0.35) : shadeOf(coat.hide, 0.24),
      open ? 0.9 : 0.6
    );
}

/** Head, seen from the front looking to the lower right or from behind looking to the upper right. */
export function drawBeastHead(
  pen: Pen,
  front: boolean,
  id: string,
  coat: Coat,
  x: number,
  y: number,
  u: number,
  turn = 0
): void {
  const spec = HEADS[id] ?? HEADS.wolf;
  const at = spot(x, y, u, turn);
  if (front) frontHead(pen, spec, coat, at);
  else backHead(pen, spec, coat, at);
}

const ANCHOR: Partial<Record<EarKind, [nx: number, ny: number, fx: number, fy: number]>> = {
  leaf: [-0.72, -0.35, 0.72, -0.62],
  drop: [-0.66, -0.52, 0.8, -0.62],
  fin: [-0.82, -0.1, 0.7, -0.7],
};

function muzzlePath(
  at: Spot,
  [length, root, tip, down]: [number, number, number, number],
  x = 7,
  y = 3
): Path {
  const [dx, dy] = [Math.cos(down * RAD), Math.sin(down * RAD)];
  return tube(
    at.ps([
      [x, y],
      [x + dx * length * 0.5, y + dy * length * 0.5],
      [x + dx * length, y + dy * length],
    ]),
    [root * at.u, (root * 0.42 + tip * 0.58) * at.u, tip * at.u]
  );
}

function hideMarks(
  pen: Pen,
  onto: readonly Path[],
  at: Spot,
  spec: HeadSpec,
  coat: Coat,
  spots: ReadonlyArray<readonly [number, number]>
): void {
  if (!spec.scaled) return;
  pen.withinAny(onto, (b) => {
    for (const [x, y] of spots)
      b.stroke(
        at.ps([
          [x - 4, y - 1.5],
          [x, y + 2.4],
          [x + 4, y - 1.5],
        ]),
        1.5 * at.u,
        shadeOf(coat.hide, 0.5),
        0.75
      );
  });
}

function frontHead(pen: Pen, spec: HeadSpec, coat: Coat, at: Spot): void {
  const { u, p, ps } = at;
  const [rx, ry] = spec.skull;
  const [kind] = spec.ears ?? ['none', 1];
  const [nx, ny, fx, fy] = ANCHOR[kind] ?? [-0.55, -0.72, 0.52, -0.84];
  const line = lineOf(coat.hide);

  if (spec.extra === 'hood') cobraHood(pen, at, coat, true);
  if (spec.extra === 'frill') frill(pen, at, coat, true);
  if (spec.extra === 'elephant') bigEar(pen, at, coat, 1, true);
  drawEar(pen, at, fx * rx, fy * ry, spec, coat, -1, true, true);
  if (spec.ruff)
    pen.solid(
      ps([
        [-rx * 0.7, -10],
        [-rx - 5, 2, 1],
        [-rx + 1, 6],
        [-rx - 4, 17, 1],
        [-rx + 8, 17],
        [-rx + 5, 29, 1],
        [-6, 26],
        [4, 36, 1],
        [10, 20],
        [10, 0],
      ]),
      mix(coat.hide, coat.belly, 0.35),
      { shade: 4 * u }
    );

  const [bx, by] = [7, 3];
  const skull = at.ps(ellipse(0, -3, rx, ry));
  if (spec.muzzle) {
    const [length, root, tip, down] = spec.muzzle;
    const [dx, dy] = [Math.cos(down * RAD), Math.sin(down * RAD)];
    /** Along the muzzle by `t` of its length and across it by `c`, positive towards the mouth. */
    const m = (t: number, c: number): [number, number] => [
      bx + dx * length * t - dy * c,
      by + dy * length * t + dx * c,
    ];
    const width = (t: number) => root + (tip - root) * Math.min(1, t * 1.15);
    const gape = spec.gape ?? 0;

    // The lower jaw, mostly hidden.
    const jaw = tube(
      ps([
        m(0, root * 0.22),
        m(0.5, width(0.5) * 0.3 + gape * 0.7),
        m(0.9, tip * 0.3 + gape * 1.3),
      ]),
      [root * 0.62 * u, width(0.5) * 0.6 * u, tip * 0.55 * u]
    );
    if (gape)
      pen.solid(
        tube(ps([m(0.1, root * 0.25), m(0.85, tip * 0.25 + gape * 0.5)]), [
          root * 0.5 * u,
          tip * 0.55 * u,
        ]),
        '#7a2a3a',
        { shade: 0 }
      );
    pen.solid(jaw, mix(coat.hide, coat.belly, 0.7), { shade: 3 * u });
    if (gape && spec.teeth === 'rows')
      teeth(
        pen,
        at,
        [0.45, 0.65, 0.85].map((t) => [...m(t, width(t) * 0.12 + gape * 0.95), 6] as const),
        0.1,
        -1
      );

    const parts = [skull, muzzlePath(at, spec.muzzle, bx, by)];
    if (spec.jowl)
      parts.push(
        at.ps(
          ellipse(...m(0.55, tip * 0.3), tip * 0.5 + spec.jowl * 0.4, tip * 0.34 + spec.jowl * 0.5)
        )
      );
    pen.mass(parts, coat.hide, { shade: 6 * u });
    if (spec.mask)
      pen.withinAny(parts, (b) =>
        b.fill(
          ps([m(0.3, -tip), m(1.4, -tip), m(1.4, tip), m(0.35, tip)]),
          shadeOf(coat.hide, 0.62),
          0.85
        )
      );
    if (spec.pale)
      pen.withinAny(parts, (b) =>
        b.fill(
          ps([
            m(0.05, root * 0.12),
            m(0.5, tip * 0.05),
            m(1.3, -tip * 0.02),
            m(1.4, tip),
            m(0.4, root * 0.8),
            m(-0.3, root * 0.7),
          ]),
          coat.belly,
          0.85
        )
      );
    hideMarks(pen, parts, at, spec, coat, [
      [-20, -8],
      [-23, 2],
      [-14, -1],
      [-18, 10],
      [-9, 9],
      [-9, -22],
      [0, -26],
      [9, -24],
      [-14, -16],
      [m(0.4, -tip * 0.3)[0], m(0.4, -tip * 0.3)[1]],
    ]);

    // The mouth.
    const lip = 0.24;
    if (spec.teeth === 'fangs')
      teeth(
        pen,
        at,
        [
          [...m(0.82, tip * 0.34), 9],
          [...m(0.5, width(0.5) * 0.36), 7],
        ] as const,
        -dy * 0.35,
        1
      );
    if (spec.teeth === 'sabres')
      teeth(
        pen,
        at,
        [
          [...m(0.95, tip * 0.1), 27],
          [...m(0.55, width(0.5) * 0.3), 27],
        ] as const,
        -0.12,
        1
      );
    if (spec.teeth === 'buck')
      teeth(
        pen,
        at,
        [
          [...m(0.9, tip * 0.4), 8],
          [...m(1.0, tip * 0.3), 8],
        ] as const,
        0,
        1
      );
    if (spec.teeth === 'rows')
      teeth(
        pen,
        at,
        [0.3, 0.47, 0.63, 0.79, 0.93].map(
          (t, i) => [...m(t, width(t) * 0.36), i % 2 ? 6 : 8] as const
        ),
        -0.2,
        1
      );
    pen.stroke(
      ps([m(1.02, tip * lip), m(0.8, tip * 0.38), m(0.4, width(0.4) * 0.4), m(0.06, root * 0.3)]),
      2.5 * u,
      line,
      0.95
    );

    const end = m(1, -tip * 0.16);
    if (spec.nose === 'pad') {
      const w = Math.max(5.4, tip * 0.33);
      const [cx, cy] = p(end[0] + dx * tip * 0.3, end[1] + dy * tip * 0.24);
      pen.solid(ellipse(cx, cy, w * u, w * 0.72 * u, 0.2), mix(INK, coat.hide, 0.12), {
        shade: 1.5 * u,
        light: 0.5,
      });
      pen.stroke(
        ps([[end[0] + dx * tip * 0.3, end[1] + dy * tip * 0.24 + w * 0.6], m(1.02, tip * lip)]),
        1.8 * u,
        line,
        0.8
      );
    } else if (spec.nose === 'snout') {
      const [cx, cy] = p(...m(1.05, -tip * 0.04));
      const disc = ellipse(cx, cy, tip * 0.42 * u, tip * 0.33 * u, 0.3);
      pen.solid(disc, mix(coat.belly, '#b8606a', 0.3), { shade: 2 * u });
      for (const d of [-0.16, 0.17])
        pen.flat(ellipse(cx + tip * d * u, cy + 1 * u, tip * 0.07 * u, tip * 0.1 * u), INK, 0.85);
    } else if (spec.nose === 'nostril') {
      for (const [t, c] of [
        [0.96, -0.2],
        [1.1, -0.42],
      ] as const) {
        const [cx, cy] = p(...m(t, tip * c * 0.9));
        pen.flat(ellipse(cx, cy, 2.7 * u, 1.7 * u, 0.5), INK, 0.85);
        pen.stroke(
          [
            [cx - 3.6 * u, cy - 1.5 * u],
            [cx, cy - 3 * u],
            [cx + 3.4 * u, cy - 0.6 * u],
          ],
          1.5 * u,
          line,
          0.7
        );
      }
    }
    if (spec.whiskers)
      for (const [t, c, ex, ey] of [
        [0.75, 0.2, -26, 3],
        [0.75, 0.3, -23, 11],
        [0.95, -0.1, 24, -2],
        [0.98, 0, 22, 7],
      ] as const) {
        const [wx, wy] = m(t, tip * c);
        pen.stroke(
          ps([
            [wx, wy],
            [wx + ex * 0.5, wy + ey * 0.4],
            [wx + ex, wy + ey],
          ]),
          1.2 * u,
          '#fbf4e6',
          0.85,
          'end'
        );
      }
    if (spec.extra === 'beard')
      pen.solid(
        at.ps([
          m(0.6, tip * 0.4),
          m(0.75, tip * 0.4 + 16),
          [m(0.9, 0)[0] - tip * 0.5, m(0.9, 0)[1] + 34, 1],
          m(1, tip * 0.4 + 12),
          m(0.98, tip * 0.3),
        ] as Path),
        coat.mark,
        { shade: 3 * u }
      );
    if (spec.extra === 'skull') {
      const dark = mix(INK, coat.hide, 0.12);
      pen.flat(
        ps([
          m(0.7, -tip * 0.38),
          m(0.86, -tip * 0.42),
          m(1.1, -tip * 0.16),
          m(0.98, tip * 0.04),
          m(0.78, -tip * 0.1),
        ]),
        dark,
        0.92
      );
      for (const t of [0.4, 0.54, 0.68, 0.82, 0.96])
        pen.stroke(ps([m(t, width(t) * 0.3), m(t, width(t) * 0.48)]), 1.9 * u, line, 0.85);
      pen.stroke(
        ps([m(-0.1, -root * 0.34), m(0.25, -root * 0.1), m(0.5, -root * 0.2)]),
        2 * u,
        line,
        0.5
      );
    }
    if (spec.extra === 'rhino') {
      horn(
        pen,
        ps([m(0.98, -tip * 0.36), m(1.3, -tip * 0.8), [m(1.3, 0)[0] + 16, m(1, 0)[1] - 46]]),
        17 * u,
        coat.horn,
        3
      );
      horn(
        pen,
        ps([m(0.6, -tip * 0.52), m(0.72, -tip * 0.86), [m(0.72, 0)[0] + 20, m(0.6, 0)[1] - 40]]),
        10 * u,
        coat.horn,
        1
      );
    }
    if (spec.extra === 'snake' || spec.extra === 'hood') {
      const [tx, ty] = m(1.02, tip * lip);
      for (const [ex, ey] of [
        [17, 13],
        [21, 5],
      ] as const)
        pen.stroke(
          ps([
            [tx, ty],
            [tx + 9, ty + 6],
            [tx + ex, ty + ey],
          ]),
          2.4 * u,
          '#c0344a',
          1,
          'end'
        );
    }
  } else if (spec.beak) {
    beak(pen, spec, coat, at, skull);
  } else if (spec.extra === 'baboon') {
    baboonFace(pen, spec, coat, at, skull);
  } else if (spec.extra === 'ape') {
    apeFace(pen, spec, coat, at, skull);
  } else {
    pen.mass(
      [
        skull,
        ps([
          [-12, -34],
          [8, -40],
          [24, -30],
          [26, -8],
          [-10, -8],
        ]),
      ],
      coat.hide,
      { shade: 7 * u }
    );
  }

  // Eyes, the far one narrower.
  const [w, h, ex, ey] = spec.eye;
  if (spec.extra === 'owl') owlFace(pen, at, coat);
  const face = { iris: coat.eyes, kind: spec.pupil, scowl: spec.scowl };
  const farX = Math.min(rx - w * 0.75, ex + w + 15);
  if (spec.extra === 'skull') {
    for (const [sx, sy, sw] of [
      [farX, ey - 2, w * 0.72],
      [ex, ey, w],
    ] as const) {
      const [cx, cy] = p(sx, sy);
      pen.flat(ellipse(cx, cy, sw * u, h * u, 0.2), mix(INK, coat.hide, 0.08));
      pen.flat(ellipse(cx, cy, sw * 0.55 * u, h * 0.5 * u), coat.eyes, 0.3);
      pen.flat(ellipse(cx, cy, sw * 0.3 * u, h * 0.28 * u), coat.eyes);
    }
  } else if (spec.extra !== 'ape' && spec.extra !== 'baboon') {
    eye(pen, at, farX, ey - 2.4, w * 0.74, h * 0.95, { ...face, inner: -1 });
    eye(pen, at, ex, ey, w, h, face);
  }
  if (spec.brow)
    for (const ridge of [
      [
        [ex - w - 4, ey - 1],
        [ex - w * 0.4, ey - h - 5],
        [ex + w, ey - h * 0.6 - 1],
        [ex + w + 6, ey + 3, 1],
        [ex + w * 0.4, ey - h * 0.5],
        [ex - w, ey - h * 0.35],
      ],
      [
        [farX - w * 0.9, ey - h * 0.1, 1],
        [farX, ey - h - 5],
        [farX + w * 0.8, ey - h - 3, 1],
        [farX, ey - h - 0.6],
      ],
    ] as Path[])
      pen.solid(ps(ridge), lightOf(coat.hide, 0.12), { shade: 1.6 * u });
  if (spec.extra === 'elephant') trunk(pen, at, coat);
  if (spec.teeth === 'tusks') {
    const long = spec.nose === 'snout' ? 17 : 9;
    horn(
      pen,
      ps([
        [16, 25],
        [13, 25 - long * 0.5],
        [15, 24 - long],
      ]),
      7 * u,
      '#f3e6c8'
    );
    horn(
      pen,
      ps([
        [33, 26],
        [37, 25 - long * 0.5],
        [37, 24 - long],
      ]),
      6 * u,
      '#f3e6c8'
    );
  }
  if (spec.extra === 'elephant') bigEar(pen, at, coat, -1, true);
  else drawEar(pen, at, nx * rx, ny * ry, spec, coat, 1, true, false);
}

function backHead(pen: Pen, spec: HeadSpec, coat: Coat, at: Spot): void {
  const { u, ps } = at;
  const [rx, ry] = spec.skull;
  const [kind] = spec.ears ?? ['none', 1];
  if (spec.extra === 'elephant') {
    bigEar(pen, at, coat, 1, false);
    pen.solid(
      tube(
        ps([
          [24, 4],
          [38, 14],
          [42, 30],
        ]),
        [20 * u, 16 * u, 12 * u]
      ),
      far(coat.hide)
    );
  }
  if (spec.beak) {
    const [length, depth, hook] = spec.beak;
    // Pointing away and to the right, past the cheek.
    pen.solid(
      ps([
        [rx * 0.6, -depth * 0.62 - 4],
        [rx + length * 0.45, -depth * 0.5 - 4],
        [rx + length * 0.8, depth * 0.1],
        [rx + length * 0.78, depth * 0.1 + hook * 0.7, 1],
        [rx + length * 0.4, depth * 0.4],
        [rx * 0.6, depth * 0.5],
      ]),
      coat.horn,
      { shade: 3 * u }
    );
  }
  const parts = [ps(ellipse(0, -3, rx, ry))];
  if (spec.muzzle) {
    const [length, root, tip, down] = spec.muzzle;
    // Even a short one shows past the cheek.
    const reach = Math.max(length * 0.72, rx + 9 - tip * 0.43);
    parts.push(muzzlePath(at, [reach, root * 0.86, tip * 0.86, down * 0.42 - 14], 9, -1));
  }
  if (spec.ruff)
    parts.push(
      ps([
        [-rx * 0.6, -4],
        [-rx - 4, 12, 1],
        [-rx + 6, 14],
        [-rx + 2, 27, 1],
        [-6, 24],
        [2, 35, 1],
        [10, 24],
        [22, 28, 1],
        [22, 8],
      ])
    );
  if (spec.extra === 'elephant')
    parts.push(
      ps([
        [-20, -30],
        [0, -41],
        [18, -34],
        [20, -8],
        [-20, -8],
      ])
    );
  if (spec.extra === 'ape')
    parts.push(
      ps([
        [-22, -26],
        [-4, -46],
        [14, -34],
        [18, -10],
        [-22, -10],
      ])
    );
  if (spec.extra === 'baboon') {
    pen.solid(
      tube(ps([[8, -2], [30, 0], [46, 8]]), [32 * u, 27 * u, 22 * u]),
      coat.belly,
      { shade: 4 * u }
    );
    parts.push(ps([[-18, -26], [-34, -8, 1], [-28, 0], [-37, 14, 1], [-26, 17], [-28, 31, 1], [-8, 27], [2, 36, 1], [12, 26], [22, 24, 1], [22, 0]]));
  }
  pen.mass(parts, spec.extra === 'bald' ? coat.belly : coat.hide, { shade: 6 * u });
  nape(pen, parts, at, spec, coat);
  hideMarks(pen, parts, at, spec, coat, [
    [-16, -16],
    [-20, -4],
    [-10, -4],
    [10, -18],
    [14, -4],
    [6, 8],
    [-12, 9],
    [-2, -14],
    [0, 18],
  ]);
  if (spec.extra === 'frill') frill(pen, at, coat, false);
  if (spec.extra === 'hood') cobraHood(pen, at, coat, false);
  if (spec.extra === 'elephant') bigEar(pen, at, coat, -1, false);
  if (spec.extra === 'rhino')
    horn(
      pen,
      ps([
        [37, -14],
        [47, -26],
        [48, -46],
      ]),
      14 * u,
      coat.horn,
      2
    );
  const [nx, ny] = ANCHOR[kind] ?? [-0.5, -0.8];
  // Tall ears lean away from the viewer here.
  const low: HeadSpec =
    spec.ears && (kind === 'point' || kind === 'long')
      ? { ...spec, ears: [kind, spec.ears[1] * 0.8] }
      : spec;
  drawEar(pen, at, nx * rx, ny * ry, low, coat, 1, false, false);
  drawEar(pen, at, -nx * rx * 0.95, ny * ry * 0.94, low, coat, -1, false, false);
}

function beak(pen: Pen, spec: HeadSpec, coat: Coat, at: Spot, skull: Path): void {
  const { u, ps } = at;
  const [length, depth, hook, down] = spec.beak ?? [20, 20, 5, 30];
  const [dx, dy] = [Math.cos(down * RAD), Math.sin(down * RAD)];
  const m = (t: number, c: number, corner?: 1): Pt => {
    const at0 = [13 + dx * length * t - dy * c, 2 + dy * length * t + dx * c] as const;
    return corner ? [at0[0], at0[1], corner] : at0;
  };
  const skin = spec.extra === 'bald' ? coat.belly : coat.hide;
  pen.solid(
    ps([
      m(0, 0),
      m(0.5, depth * 0.24),
      m(0.86, depth * 0.24),
      m(0.72, depth * 0.5),
      m(0, depth * 0.56),
    ]),
    shadeOf(coat.horn, 0.25),
    { shade: 2 * u }
  );
  pen.mass([skull], skin, { shade: 6 * u });
  hideMarks(pen, [skull], at, spec, coat, [
    [-20, -8],
    [-22, 3],
    [-14, -1],
    [-9, -20],
    [2, -24],
    [-12, 10],
  ]);
  const upper = ps([
    m(-0.12, -depth * 0.5),
    m(0.45, -depth * 0.52),
    m(0.95, -depth * 0.2),
    m(1.06, depth * 0.1),
    ...(hook ? [m(1.02, hook, 1)] : [m(1.15, depth * 0.12, 1)]),
    m(0.84, depth * 0.2),
    m(0.4, depth * 0.24),
    m(-0.08, depth * 0.36),
  ]);
  pen.solid(upper, coat.horn, { shade: 3 * u, light: 0.6 });
  if (spec.extra !== 'owl')
    pen.flat(
      ps(ellipse(...(m(0.26, -depth * 0.2) as unknown as [number, number]), 2.4, 1.5)),
      INK,
      0.8
    );
}

function owlFace(pen: Pen, at: Spot, coat: Coat): void {
  const { u, ps } = at;
  for (const [x, y, rx] of [
    [23, -3, 11],
    [0, 0, 16],
  ] as const) {
    const disc = ps(ellipse(x, y, rx, 17));
    pen.solid(disc, coat.belly, { shade: 2 * u, contour: false, line: 1.2 });
    pen.within(disc, (b) => {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        b.stroke(
          ps([
            [x + Math.cos(a) * rx, y + Math.sin(a) * 17],
            [x + Math.cos(a) * rx * 0.6, y + Math.sin(a) * 11],
          ]),
          1.6 * u,
          coat.mark,
          0.5,
          'end'
        );
      }
    });
  }
  const [length, depth, hook, down] = [13, 13, 9, 62];
  const [dx, dy] = [Math.cos(down * RAD), Math.sin(down * RAD)];
  pen.solid(
    ps([
      [10, 1],
      [17, 0],
      [14 + dx * length, 2 + dy * length + hook * 0.3, 1],
      [9, 6 + depth * 0.2],
    ]),
    coat.horn,
    { shade: 2 * u }
  );
}

function apeFace(pen: Pen, spec: HeadSpec, coat: Coat, at: Spot, skull: Path): void {
  const { u, ps } = at;
  pen.mass(
    [
      skull,
      ps([
        [-24, -24],
        [-6, -46],
        [14, -40],
        [27, -18],
        [20, 0],
        [-22, 0],
      ]),
    ],
    coat.hide,
    { shade: 7 * u }
  );
  const face = ps([
    [-12, -12],
    [2, -14],
    [13, -11],
    [24, -14],
    [34, -8],
    [33, 6],
    [37, 18],
    [30, 31],
    [12, 34],
    [-4, 26],
    [-6, 12],
    [-13, 2],
  ]);
  pen.solid(face, coat.belly, { shade: 4 * u });
  for (const x of [15, 24]) pen.flat(ps(ellipse(x, 9, 2.6, 2)), INK, 0.8);
  pen.stroke(
    ps([
      [2, 22],
      [16, 25],
      [32, 20],
    ]),
    2.4 * u,
    lineOf(coat.belly),
    0.95
  );
  pen.stroke(
    ps([
      [9, 3],
      [12, 12],
      [7, 17],
    ]),
    1.6 * u,
    lineOf(coat.belly),
    0.6
  );
  const [w, h, x, y] = spec.eye;
  const look = { iris: coat.eyes, scowl: spec.scowl };
  eye(pen, at, 26, y - 1, w * 0.85, h, { ...look, inner: -1 });
  eye(pen, at, x + 1, y, w, h, look);
  pen.solid(
    ps([
      [-11, -8],
      [2, -14],
      [13, -9],
      [26, -14],
      [35, -7],
      [27, -8],
      [14, -3],
      [3, -8],
    ]),
    shadeOf(coat.belly, 0.14),
    { shade: 2 * u }
  );
  pen.solid(ps(ellipse(-26, 3, 6, 9)), coat.belly, { shade: 2 * u });
}

function trunk(pen: Pen, at: Spot, coat: Coat): void {
  const { u, ps } = at;
  horn(
    pen,
    ps([
      [31, 20],
      [47, 34],
      [62, 26],
    ]),
    9 * u,
    '#f3e6c8'
  );
  const path = tube(
    ps([
      [16, 6],
      [26, 26],
      [27, 50],
      [30, 70],
      [42, 76],
    ]),
    [32 * u, 25 * u, 18 * u, 13 * u, 10 * u]
  );
  pen.solid(path, coat.hide, { shade: 5 * u });
  pen.within(path, (b) => {
    for (const [x, y, w] of [
      [21, 18, 14],
      [25, 28, 13],
      [27, 38, 11],
      [27, 48, 10],
      [28, 58, 8],
    ] as const)
      b.stroke(
        ps([
          [x - w, y - 2],
          [x, y + 3],
          [x + w, y - 1],
        ]),
        1.7 * u,
        lineOf(coat.hide),
        0.45
      );
  });
  horn(
    pen,
    ps([
      [7, 25],
      [16, 46],
      [35, 45],
    ]),
    11 * u,
    '#f3e6c8'
  );
}

function bigEar(pen: Pen, at: Spot, coat: Coat, side: 1 | -1, front: boolean): void {
  const near = side < 0;
  const path: Path = near
    ? [
        [-10, -26],
        [-34, -34],
        [-56, -20],
        [-58, 6],
        [-46, 30],
        [-36, 42],
        [-26, 26],
        [-14, 10],
      ]
    : [
        [20, -28],
        [38, -36],
        [50, -22],
        [48, 2],
        [40, 18],
        [28, 10],
      ];
  const placed = at.ps(path);
  pen.solid(placed, near ? coat.hide : far(coat.hide), { shade: 6 * at.u });
  if (near && front)
    patch(
      pen,
      [placed],
      at.ps([
        [-18, -20],
        [-36, -26],
        [-49, -14],
        [-50, 6],
        [-37, 28],
        [-26, 10],
      ]),
      mix(coat.belly, '#b8787a', 0.35),
      0.5
    );
}

function frill(pen: Pen, at: Spot, coat: Coat, front: boolean): void {
  const { u, ps } = at;
  const shield = ps(
    front
      ? [
          [-20, 18],
          [-42, 10],
          [-50, -14],
          [-42, -40],
          [-20, -56],
          [8, -56],
          [30, -44],
          [38, -22],
          [30, 0],
        ]
      : [
          [-22, 26],
          [-42, 12],
          [-46, -14],
          [-34, -40],
          [-10, -52],
          [18, -48],
          [36, -30],
          [38, -4],
          [24, 20],
          [2, 30],
        ]
  );
  pen.solid(shield, mix(coat.hide, coat.mark, front ? 0.4 : 0.1), { shade: 6 * u });
  pen.within(shield, (b) => {
    for (const [x, y] of front
      ? ([
          [-34, -14],
          [-26, -34],
          [-6, -46],
          [16, -42],
        ] as const)
      : ([
          [-24, -16],
          [-10, -32],
          [12, -30],
          [22, -10],
          [0, 0],
        ] as const))
      b.fill(ps(ellipse(x, y, 7, 6)), coat.mark, 0.7);
  });
  if (front) {
    horn(
      pen,
      ps([
        [20, -20],
        [36, -36],
        [56, -42],
      ]),
      11 * u,
      coat.horn,
      2
    );
    horn(
      pen,
      ps([
        [-10, -20],
        [6, -44],
        [30, -56],
      ]),
      13 * u,
      coat.horn,
      2
    );
  }
}

function cobraHood(pen: Pen, at: Spot, coat: Coat, front: boolean): void {
  const { u, ps } = at;
  const hood = ps([
    [-4, -26],
    [-26, -20],
    [-42, 6],
    [-38, 36],
    [-20, 66],
    [10, 70],
    [28, 44],
    [34, 10],
    [24, -18],
  ]);
  if (front) {
    pen.solid(hood, coat.hide, { shade: 7 * u });
    pen.within(hood, (b) => {
      b.fill(
        ps([
          [-4, 0],
          [-22, 20],
          [-14, 60],
          [6, 66],
          [20, 44],
          [20, 10],
        ]),
        coat.belly
      );
      for (let y = 22; y < 70; y += 9)
        b.stroke(
          ps([
            [-22, y],
            [0, y + 4],
            [22, y - 2],
          ]),
          1.6 * u,
          lineOf(coat.belly),
          0.45
        );
    });
    return;
  }
  pen.solid(hood, coat.hide, { shade: 7 * u, inside: (b) => scales(b, hood, coat.hide, 11 * u) });
  pen.flat(
    ps([
      [-4, 24],
      [-16, 10],
      [-8, 2],
      [-2, 14],
      [6, 2],
      [14, 10],
      [4, 24],
      [0, 40],
    ]),
    coat.mark,
    0.85
  );
}

/** A crown of pointed tufts behind or round a head: a lion's mane, a wolf-man's ruff. */
export function maneShape(at: Spot, rx: number, ry: number, points = 15, depth = 0.24): Path {
  const out: Pt[] = [];
  for (let i = 0; i < points; i++) {
    const a = ((i + 0.25) / points) * Math.PI * 2;
    const b = ((i + 0.7) / points) * Math.PI * 2;
    // Longer below, and no two locks quite the same.
    const long = 1 + 0.16 * Math.max(0, Math.sin(a)) + 0.12 * jitter(i + points);
    const [x, y] = [Math.cos(a) * rx * long, Math.sin(a) * ry * long];
    out.push(
      at.p(x - 3, y + 5, 1),
      at.p(Math.cos(b) * rx * (1 - depth), Math.sin(b) * ry * (1 - depth))
    );
  }
  return out;
}

// ── Horns ───────────────────────────────────────────────────────────────────

type HornDraw = (pen: Pen, at: Spot, colour: string, front: boolean, near: boolean) => void;

/** Horn curves for the near side; the far side is the same curve, turned over and smaller. */
const pair =
  (nearPath: Path, width: number, rings: number, farShift: [number, number] = [2, -3]): HornDraw =>
  (pen, at, colour, front, near) => {
    const side = near === front ? 1 : -1;
    const k = near || !front ? 1 : 0.88;
    const path = nearPath.map(
      ([x, y]) => [side * x * k + (near ? 0 : farShift[0]), y * k + (near ? 0 : farShift[1])] as Pt
    );
    horn(pen, at.ps(path), width * at.u * k, near ? colour : far(colour), rings);
  };

const antler: HornDraw = (pen, at, colour, front, near) => {
  const side = near === front ? 1 : -1;
  const tone = near ? colour : far(colour);
  const q = (points: Path) => at.ps(points.map(([x, y]) => [side * x, y] as Pt));
  const beam = q([
    [-10, -24],
    [-24, -46],
    [-32, -70],
    [-26, -94],
  ]);
  pen.mass(
    [
      tube(beam, [9 * at.u, 7.5 * at.u, 6 * at.u, 2 * at.u]),
      tube(
        q([
          [-17, -36],
          [-10, -50],
          [2, -56],
        ]),
        [6 * at.u, 5 * at.u, 1.6 * at.u]
      ),
      tube(
        q([
          [-28, -58],
          [-44, -66],
          [-54, -80],
        ]),
        [6 * at.u, 5 * at.u, 1.6 * at.u]
      ),
      tube(
        q([
          [-31, -72],
          [-16, -82],
          [-10, -96],
        ]),
        [5 * at.u, 4.5 * at.u, 1.6 * at.u]
      ),
      tube(
        q([
          [-24, -46],
          [-38, -48],
          [-48, -58],
        ]),
        [6 * at.u, 5 * at.u, 1.6 * at.u]
      ),
    ],
    tone,
    { shade: 1.6 * at.u }
  );
};

export const HORNS: Readonly<Record<string, HornDraw>> = {
  short: pair(
    [
      [-11, -25],
      [-15, -36],
      [-13, -45],
    ],
    8,
    1
  ),
  goat: pair(
    [
      [-9, -25],
      [-16, -48],
      [-34, -62],
      [-50, -58],
    ],
    12,
    5
  ),
  ram: pair(
    [
      [-10, -24],
      [-30, -40],
      [-48, -26],
      [-46, -4],
      [-32, 2],
    ],
    15,
    6
  ),
  bull: pair(
    [
      [-17, -20],
      [-37, -25],
      [-47, -42],
      [-42, -57],
    ],
    14,
    3
  ),
  dragon: pair(
    [
      [-13, -23],
      [-26, -38],
      [-43, -47],
      [-62, -49],
    ],
    12,
    4
  ),
  crown: pair(
    [
      [-10, -26],
      [-16, -46],
      [-30, -62],
      [-50, -70],
    ],
    11,
    4
  ),
  swept: pair(
    [
      [-14, -21],
      [-31, -28],
      [-50, -26],
      [-64, -14],
    ],
    11,
    4
  ),
  forward: pair(
    [
      [-15, -22],
      [-30, -38],
      [-24, -58],
      [-6, -66],
    ],
    12,
    4
  ),
  /** Heavy ones that sweep out and then up. */
  great: pair(
    [
      [-15, -20],
      [-36, -24],
      [-56, -36],
      [-64, -58],
      [-54, -80],
    ],
    17,
    6
  ),
  antler,
  unicorn: (pen, at, colour, front, near) => {
    if (near)
      horn(
        pen,
        at.ps(
          front
            ? [
                [12, -24],
                [26, -52],
                [40, -82],
              ]
            : [
                [6, -26],
                [14, -52],
                [22, -80],
              ]
        ),
        9 * at.u,
        colour,
        6
      );
  },
};

export function drawHorns(
  pen: Pen,
  front: boolean,
  id: string,
  colour: string,
  x: number,
  y: number,
  u: number,
  near: boolean,
  turn = 0
): void {
  if (Object.prototype.hasOwnProperty.call(HORNS, id))
    HORNS[id](pen, spot(x, y, u, turn), colour, front, near);
}

/** Spikes, tufts or bristles along the top of a skull and down the neck. */
export const crest = (at: Spot, lengths: readonly number[], front: boolean): Path =>
  at.ps(
    comb(
      front
        ? [
            [14, -28],
            [2, -31],
            [-12, -29],
            [-24, -20],
            [-31, -7],
          ]
        : [
            [4, -30],
            [-6, -24],
            [-12, -10],
            [-14, 6],
            [-14, 20],
          ],
      lengths,
      front ? [-0.55, -0.83] : [-0.8, -0.5]
    )
  );
