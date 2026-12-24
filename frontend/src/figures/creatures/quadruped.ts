// ============================================
// Four-legged creatures
//
// The frame sets the build: how long and how deep the body is, what the legs
// and feet are like and how the neck is carried. The head, tail, coat, mane,
// horns and wings are parts of their own, so a griffon is a lion's frame with
// an eagle's head and wings.
// ============================================

import { ellipse, jitter, tube, type Path, type Pt } from '../pen';
import { fur } from '../parts/texture';
import { Clay, comb, far, horn, INK, lightOf, lineOf, mix, shadeOf, type P3 } from './clay';
import { crest, drawBeastHead, drawHorns, maneShape, type Coat } from './heads';
import { featherWing, skinWing } from './wings';

interface Frame4 {
  /** From rump to chest, and to the top of the shoulder. */
  length: number;
  height: number;
  /** Depth of the body at the rump, the waist and the chest. */
  body: [number, number, number];
  /** Width of the leg at the thigh, below the knee and at the ankle. */
  leg: [number, number, number];
  foot: 'paw' | 'hoof' | 'claw' | 'pillar' | 'talon';
  /** Where the head is from the front of the back, forwards and up, and the neck's widths. */
  neck: [ahead: number, up: number, root: number, top: number];
  head: number;
  stance: number;
  sprawl?: number;
  hump?: number;
}

const FRAMES: Readonly<Record<string, Frame4>> = {
  canine: {
    length: 128,
    height: 104,
    body: [40, 36, 54],
    leg: [36, 15, 12],
    foot: 'paw',
    neck: [22, 26, 46, 36],
    head: 0.98,
    stance: 17,
  },
  feline: {
    length: 144,
    height: 98,
    body: [46, 40, 54],
    leg: [40, 18, 16],
    foot: 'paw',
    neck: [20, 24, 46, 38],
    head: 1,
    stance: 18,
  },
  bear: {
    length: 134,
    height: 104,
    body: [66, 66, 74],
    leg: [46, 29, 26],
    foot: 'claw',
    neck: [26, 16, 60, 50],
    head: 1.05,
    stance: 22,
    hump: 10,
  },
  low: {
    length: 112,
    height: 56,
    body: [42, 40, 40],
    leg: [26, 14, 13],
    foot: 'claw',
    neck: [24, 18, 36, 32],
    head: 0.94,
    stance: 16,
  },
  boar: {
    length: 126,
    height: 92,
    body: [54, 58, 72],
    leg: [36, 15, 12],
    foot: 'hoof',
    neck: [24, 0, 64, 54],
    head: 1.06,
    stance: 18,
    hump: 12,
  },
  equine: {
    length: 134,
    height: 140,
    body: [54, 48, 58],
    leg: [42, 17, 14],
    foot: 'hoof',
    neck: [34, 52, 50, 32],
    head: 0.92,
    stance: 19,
  },
  deer: {
    length: 112,
    height: 124,
    body: [42, 36, 46],
    leg: [32, 12, 10],
    foot: 'hoof',
    neck: [26, 50, 38, 24],
    head: 0.86,
    stance: 14,
  },
  goat: {
    length: 110,
    height: 104,
    body: [48, 48, 54],
    leg: [34, 14, 12],
    foot: 'hoof',
    neck: [24, 34, 42, 30],
    head: 0.94,
    stance: 16,
  },
  camel: {
    length: 126,
    height: 140,
    body: [46, 54, 58],
    leg: [36, 16, 14],
    foot: 'hoof',
    neck: [48, 40, 40, 26],
    head: 0.86,
    stance: 16,
  },
  bull: {
    length: 138,
    height: 112,
    body: [58, 62, 80],
    leg: [42, 22, 18],
    foot: 'hoof',
    neck: [24, 14, 66, 56],
    head: 1.08,
    stance: 22,
    hump: 12,
  },
  pillar: {
    length: 134,
    height: 138,
    body: [94, 98, 98],
    leg: [50, 42, 42],
    foot: 'pillar',
    neck: [32, 12, 72, 64],
    head: 1.12,
    stance: 26,
  },
  heavy: {
    length: 146,
    height: 98,
    body: [82, 88, 84],
    leg: [46, 32, 30],
    foot: 'pillar',
    neck: [30, 4, 68, 56],
    head: 1.04,
    stance: 25,
  },
  reptile: {
    length: 134,
    height: 48,
    body: [38, 42, 40],
    leg: [26, 15, 13],
    foot: 'claw',
    neck: [26, 18, 34, 32],
    head: 0.92,
    stance: 24,
    sprawl: 14,
  },
  crocodile: {
    length: 158,
    height: 46,
    body: [44, 54, 48],
    leg: [28, 18, 15],
    foot: 'claw',
    neck: [24, 10, 42, 36],
    head: 0.98,
    stance: 26,
    sprawl: 14,
  },
  plated: {
    length: 146,
    height: 74,
    body: [70, 90, 72],
    leg: [36, 26, 24],
    foot: 'claw',
    neck: [30, -4, 44, 40],
    head: 0.88,
    stance: 26,
    sprawl: 5,
  },
};

/** The frame with only its bones: thin in the limb and the neck. */
const bared = (f: Frame4): Frame4 => ({
  ...f,
  leg: [f.leg[0] * 0.5, f.leg[1] * 0.72, f.leg[2] * 0.72],
  neck: [f.neck[0], f.neck[1], f.neck[2] * 0.5, f.neck[3] * 0.6],
});

export const FRAME_IDS = Object.keys(FRAMES);

export function drawQuadruped(c: Clay, headless = false): void {
  const full = FRAMES[c.part('frame', 'canine')] ?? FRAMES.canine;
  const f: Frame4 = c.part('flesh', 'full') === 'bone' ? bared(full) : full;
  const bones = f !== full;
  const { pen, front, at, k } = c;
  const hide = c.colour('hide', '#8a7f78');
  const coat: Coat = {
    hide,
    belly: c.colour('belly', lightOf(hide, 0.5)),
    mark: c.colour('mark', shadeOf(hide, 0.5)),
    horn: c.colour('horn', '#e4d6b8'),
    eyes: c.colour('eyes', '#d99a2b'),
  };
  const headHide = c.colour('head', hide);
  const { length: L, height: H, stance, neck } = f;
  const [rump, waist, chest] = f.body;
  const sprawl = f.sprawl ?? 0;
  const lowSlung = f.foot === 'pillar';
  const back = L / 2;
  const mane = c.part('mane', 'none');
  const pattern = c.part('pattern', 'plain');
  const wings = c.part('wings', 'none');

  /** Legs a step apart: the far fore leg and the near hind one are ahead. */
  const stride = lowSlung ? 5 : 9;
  const foreX = (side: 1 | -1) => back * 0.66 - side * stride * 0.5;
  const hindX = (side: 1 | -1) => -back * 0.72 + side * stride * 0.5;
  const middle = c.part('legs', 'four') === 'six' ? -back * 0.7 : 0;
  // Legs across from each other step together.
  const turnOf = (fore: boolean, side: 1 | -1, shift: number) =>
    (fore === side > 0 ? 0 : 0.5) + (shift ? 0.5 : 0);
  const reach = Math.min(32, H * 0.3);
  const leg = (fore: boolean, side: 1 | -1, shift = 0): Path =>
    c.legPath(
      turnOf(fore, side, shift),
      [fore ? foreX(side) + shift : hindX(side), side * (stance + sprawl), 0],
      H * 0.66,
      standing(fore, side, shift),
      fore ? 1 : -1,
      reach
    );
  const standing = (fore: boolean, side: 1 | -1, shift: number): Path => {
    const [foreAt, hindAt] = [foreX(side) + shift, hindX(side)];
    const s = side * stance;
    const out = side * (stance + sprawl);
    const [thigh, shin, ankle] = f.leg;
    if (fore)
      return c.limb(
        [
          [foreAt, s * 0.9, H * 0.72],
          [foreAt - (lowSlung ? 0 : 5), out, H * 0.44],
          [foreAt + 3, out, H * 0.2],
          [foreAt + 3, out, 5],
        ],
        [thigh * 0.94, shin * 1.24, shin * 0.98, ankle],
        'cut'
      );
    return c.limb(
      lowSlung
        ? [
            [hindAt, s * 0.9, H * 0.66],
            [hindAt + 3, out, H * 0.4],
            [hindAt, out, H * 0.2],
            [hindAt, out, 5],
          ]
        : [
            [hindAt + 2, s * 0.9, H * 0.7],
            [hindAt + 9, out, H * 0.46],
            [hindAt - 8, out, H * 0.26],
            [hindAt - 2, out, 5],
          ],
      [thigh * 1.2, shin * 1.6, shin, ankle],
      'cut'
    );
  };

  const foot = (fore: boolean, side: 1 | -1, shift = 0): void =>
    c.leg(
      turnOf(fore, side, shift),
      [fore ? foreX(side) + shift : hindX(side), side * (stance + sprawl), 0],
      H * 0.66,
      () => footAt(fore, side, shift),
      fore ? 1 : -1,
      reach
    );
  const footAt = (fore: boolean, side: 1 | -1, shift: number): void => {
    const out = side * (stance + sprawl);
    const a = fore ? foreX(side) + 3 + shift : hindX(side) - 2;
    const w = f.leg[2];
    const tone = side < 0 ? far : (x: string) => x;
    const u = c.spot([a, out, 0], 1);
    const socks = pattern === 'socks' || pattern === 'saddle';
    if (f.foot === 'hoof') {
      pen.solid(
        u.ps([
          [-w * 0.52, -10, 1],
          [w * 0.5, -11, 1],
          [w * 0.86, 2.4, 1],
          [-w * 0.6, 3, 1],
        ]),
        tone(shadeOf(coat.horn, 0.62)),
        { shade: 1.6 }
      );
      return;
    }
    const colour = tone(socks ? mix(hide, coat.mark, 0.8) : f.foot === 'talon' ? coat.horn : hide);
    if (f.foot === 'pillar') {
      pen.solid(
        u.ps([
          [-w * 0.52, -10],
          [w * 0.5, -11],
          [w * 0.62, 0],
          [w * 0.3, 5],
          [-w * 0.42, 4],
          [-w * 0.6, -1],
        ]),
        colour,
        { shade: 3 }
      );
      if (front)
        for (const t of [-0.2, 0.12, 0.42])
          pen.flat(u.ps(ellipse(w * t, 1.6, w * 0.13, 2.8)), lightOf(coat.horn, 0.2), 0.95);
      return;
    }
    const wide = f.foot === 'claw' ? 0.98 : 0.86;
    const dir = front ? 1 : 0.6;
    if (f.foot === 'claw')
      for (const [x, y] of front
        ? [
            [0.35, 0.42],
            [0.95, 0.24],
            [1.4, -0.1],
          ]
        : [
            [0.5, -0.5],
            [1.05, -0.3],
            [1.3, 0],
          ])
        horn(
          pen,
          u.ps([
            [w * x * 0.9, w * y - 1],
            [w * x * 1.05 + 4, w * y],
            [w * x * 1.1 + 7, w * y + 4],
          ]),
          5,
          tone(coat.horn)
        );
    pen.solid(
      u.ps(ellipse(w * 0.32 * dir, -w * 0.26, w * wide, w * 0.56, front ? 0.18 : -0.18)),
      colour,
      { shade: 2.4 }
    );
    if (front)
      for (const t of [0.12, 0.62])
        pen.stroke(
          u.ps([
            [w * (t + 0.18), -w * 0.42],
            [w * (t + 0.26), w * 0.02],
            [w * (t + 0.14), w * 0.26],
          ]),
          1.4,
          lineOf(colour),
          0.7
        );
  };

  // From behind the neck goes away from the viewer, and shows shorter.
  const two = c.part('heads', 'one') === 'two';
  const headAt: P3 = front
    ? [back + neck[0], two ? -30 : 0, H + neck[1]]
    : [back + neck[0] * 0.66, two ? -30 : 0, H + neck[1] * 0.64 - 8];
  const [foreAt, hindAt] = [foreX(1), hindX(1)];
  const hump = f.hump ?? 0;
  const spine: P3[] = [
    [-back + rump * 0.22, 0, H * 0.99 - rump / 2],
    [-back * 0.05, 0, H - waist / 2 + 2],
    [back * 0.62, 0, H + hump - chest / 2],
  ];

  const farLegs = () => {
    for (const fore of front ? [false, true] : [true, false]) {
      foot(fore, -1);
      if (middle && fore) {
        foot(true, -1, middle);
        c.mass([leg(true, -1, middle)], far(hide), { shade: 4 });
      }
      c.mass([leg(fore, -1)], far(pattern === 'socks' ? mix(hide, coat.mark, 0.25) : hide), {
        shade: 4,
      });
    }
  };

  const body = (): Path[] => {
    const torso = c.limb(spine, [rump, waist, chest]);
    const haunch = c.ball([hindAt + 5, stance * 0.8, H * 0.72], f.leg[0] * 0.62, f.leg[0] * 0.7);
    const shoulder = c.ball([foreAt, stance * 0.75, H * 0.7], f.leg[0] * 0.5, f.leg[0] * 0.66);
    return [
      torso,
      haunch,
      shoulder,
      leg(false, 1),
      leg(true, 1),
      ...(middle ? [leg(true, 1, middle)] : []),
    ];
  };

  const neckPath = c.limb(
    [
      [back * 0.55, 0, H + hump * 0.4 - chest * 0.36],
      [back * 0.8 + neck[0] * 0.3, 0, H + neck[1] * 0.42 - chest * 0.12],
      headAt,
    ],
    [neck[2] * 1.06, (neck[2] + neck[3]) / 2, neck[3]]
  );

  const drawBody = (withNeck: boolean) => {
    foot(false, 1);
    foot(true, 1);
    if (middle) foot(true, 1, middle);
    const paths = [...body(), ...(withNeck && !headless ? [neckPath] : [])];
    c.mass(paths, hide, { shade: 8 });
    pen.withinAny(paths, (b) => {
      // The belly is lighter between the legs.
      b.clipped(paths[0], () => {
        const [from, to] = [hindAt + f.leg[0] * 0.5, foreAt - f.leg[0] * 0.38];
        const low = (a: number, up: number) => at([a, stance * 0.9, H - waist * up]);
        b.fill(
          [
            low(from, 0.86),
            low((from + to) / 2, 0.68),
            low(to, 0.84),
            low(to, 1.3),
            low(from, 1.3),
          ],
          coat.belly,
          0.62
        );
      });
      if (front && withNeck && !headless) {
        const [nx, ny] = at([back + 4, 0, H - chest * 0.42]);
        b.fill(ellipse(nx + 7 * k, ny, chest * 0.3 * k, chest * 0.5 * k, 0.25), coat.belly, 0.55);
      }
      if (pattern === 'stripes')
        for (let i = 0; i < 8; i++) {
          const a = -back * 1.05 + (i / 7) * L * 1.02;
          const wave = (jitter(i + 3) - 0.5) * 8;
          b.stroke(
            [
              at([a, -4, H + 10]),
              at([a + 5 + wave, stance * 0.6, H - 20]),
              at([a - 3, stance, H - 30 - jitter(i) * 16]),
            ],
            8.5 * k,
            coat.mark,
            0.92,
            'end'
          );
          if (i === 0 || i === 1 || i === 6)
            b.stroke(
              [at([a + 4, stance + 12, H * 0.55]), at([a + 6, stance - 6, H * 0.5])],
              5 * k,
              coat.mark,
              0.85
            );
        }
      if (pattern === 'spots')
        for (let i = 0; i < 26; i++) {
          const [x, y] = at([
            -back + jitter(i) * L,
            stance * 0.6,
            H * 0.42 + jitter(i + 40) * H * 0.6,
          ]);
          b.fill(
            ellipse(x, y, (2.4 + jitter(i + 9) * 2.6) * k, (2 + jitter(i + 5) * 2) * k, jitter(i)),
            coat.mark,
            0.75
          );
        }
      if (pattern === 'saddle' || pattern === 'dapple') {
        const top = [-back * 1.2, -back * 0.5, 0, back * 0.6, back * 1.2].map((a, i) =>
          at([a, 0, H - (i % 2 ? 17 : 24)])
        );
        b.fill(
          [at([-back * 1.3, 0, H + 40]), at([back * 1.3, 0, H + 40]), ...top.reverse()],
          coat.mark,
          0.75
        );
      }
      if (pattern === 'feathers')
        for (let i = 0; i < 34; i++) {
          const [x, y] = at([
            -back * 1.05 + ((i * 0.381966) % 1) * L * 1.15,
            stance * 0.7,
            H * 0.46 + (i / 34) * H * 0.62,
          ]);
          b.stroke(
            [
              [x - 7 * k, y - 4 * k],
              [x - 1 * k, y + 5 * k],
              [x + 7 * k, y - 3 * k],
            ],
            2.6 * k,
            i % 3 ? shadeOf(hide, 0.5) : lightOf(hide, 0.4),
            0.7
          );
        }
      if (pattern === 'fleece' || pattern === 'shaggy') fur(b, paths[0], hide, 3);
      if (pattern === 'scales' || pattern === 'plates')
        for (let i = 0; i < 20; i++) {
          const [x, y] = at([
            -back * 0.95 + jitter(i + 2) * L * 0.95,
            stance * 0.7,
            H * 0.5 + jitter(i + 60) * H * 0.42,
          ]);
          b.stroke(
            [
              [x - 5 * k, y - 2 * k],
              [x, y + 3 * k],
              [x + 5 * k, y - 2 * k],
            ],
            1.8 * k,
            shadeOf(hide, 0.55),
            0.75
          );
        }
      if (bones) {
        // Nothing between the ribs, and only the spine over the loins.
        const at2 = (a: number, h: number) => at([a, stance * 0.9, h]);
        const [from, to] = [-back * 0.52, back * 0.62];
        b.fill(
          [
            at2(from, H - 12),
            at2(0, H - 13),
            at2(to, H - 12),
            at2(to + 5, H - chest),
            at2(0, H - waist * 1.1),
            at2(from, H - waist * 1.1),
          ],
          mix(INK, hide, 0.14)
        );
        for (let i = 0; i < 6; i++) {
          const a = -back * 0.24 + i * (L * 0.088);
          b.stroke(
            [at2(a, H - 9), at2(a + 6, H - waist * 0.52), at2(a - 3, H - waist * 0.98)],
            6 * k,
            hide,
            1
          );
        }
      }
    });
    // Where the thigh and the shoulder lie over the body.
    const h1 = f.leg[0];
    c.crease(
      [
        at([hindAt + h1 * 0.56, stance, H * 0.86]),
        at([hindAt + h1 * 0.68, stance, H * 0.66]),
        at([hindAt + h1 * 0.42, stance, H * 0.44]),
      ],
      hide,
      2.6,
      0.7
    );
    c.crease(
      [
        at([foreAt - h1 * 0.44, stance, H * 0.8]),
        at([foreAt - h1 * 0.5, stance, H * 0.62]),
        at([foreAt - h1 * 0.28, stance, H * 0.44]),
      ],
      hide,
      2.4,
      0.6
    );
    if (f.foot === 'pillar')
      for (const [a, h] of [
        [hindAt, 0.2],
        [foreAt + 2, 0.24],
        [hindAt + 2, 0.32],
      ] as const)
        c.crease(
          [
            at([a - 12, stance + 4, H * h]),
            at([a, stance + 6, H * h - 4]),
            at([a + 14, stance + 4, H * h]),
          ],
          hide,
          1.6,
          0.4
        );
    if (pattern === 'shaggy') {
      const line = [-0.72, -0.5, -0.28, -0.06, 0.16, 0.38].map(
        (t) => at([t * L * 0.7, stance * 0.9, H - waist * 0.86]) as [number, number]
      );
      pen.solid(comb(line, [13 * k, 19 * k, 12 * k], [-0.1, 1], 9), shadeOf(hide, 0.12), {
        shade: 2,
        contour: false,
        line: 0,
      });
    }
    if (pattern === 'plates')
      for (let i = 0; i < 9; i++) {
        const a = -back * 1.02 + (i / 8) * L * 0.9;
        const u = c.spot([a, 0, H + 1 - Math.abs(i - 4) * 0.8], k * 0 + 1);
        pen.solid(
          u.ps([
            [-7, 4, 1],
            [front ? -4 : -7, -11, 1],
            [7, 4, 1],
          ]),
          coat.horn,
          { shade: 1.6 }
        );
      }
  };

  const ridge = () => {
    if (mane === 'ridge' || mane === 'bristle' || mane === 'flame') {
      const n = 9;
      const line = Array.from({ length: n }, (_, i) => {
        const t = i / (n - 1);
        const [x, y] =
          t < 0.3
            ? at([headAt[0] - 14 - t * 40, 0, headAt[2] + neck[3] * 0.42 - t * 20])
            : at([
                back * 0.9 - ((t - 0.3) / 0.7) * L * (mane === 'ridge' ? 0.5 : 0.95),
                0,
                H + hump * 0.8 - 2,
              ]);
        return [x, y] as [number, number];
      });
      const long = mane === 'flame' ? [26, 18, 32, 22] : [15, 11, 17];
      pen.solid(
        comb(
          line,
          long.map((l) => l * k),
          [-0.42, -0.9],
          6
        ),
        coat.mark,
        { shade: 3, light: mane === 'flame' ? 0.9 : 0.4 }
      );
    }
  };

  const fin = () => {
    if (c.part('fin', 'none') === 'none') return;
    const u = c.spot([back * 0.2, 0, H + 2], 1);
    pen.solid(
      u.ps([
        [-34, 10],
        [-36, -26],
        [-46, -62, 1],
        [-6, -46],
        [24, -14],
        [34, 10],
      ]),
      coat.mark,
      { shade: 6 }
    );
    for (const x of [-22, -8, 8])
      pen.stroke(
        u.ps([
          [x, 6],
          [x - 8, -18],
          [x - 16, -40],
        ]),
        2.4 * k,
        lineOf(coat.mark),
        0.55
      );
  };

  const horseMane = () => {
    if (mane !== 'long' && mane !== 'flowing') return;
    const top = c.spot(headAt, f.head);
    const edge: Path = [
      top.p(front ? 6 : -2, -25),
      top.p(-13, -29),
      top.p(-27, -15),
      at([back * 0.95, 4, H + neck[1] * 0.4]),
      at([back * 0.62, 5, H + 6]),
      at([back * 0.42, 7, H - 14]),
      at([back * 0.62, 9, H - 9]),
      at([back * 0.68, 8, H - 26]),
      at([back * 0.86, 8, H - 2]),
      at([back * 0.95, 6, H - 14]),
      at([back * 1.05, 4, H + neck[1] * 0.42]),
      top.p(-13, -4),
      top.p(-8, -14),
    ];
    pen.solid(edge, coat.mark, { shade: 5 });
    for (const t of [0.3, 0.55, 0.8])
      pen.stroke(
        [
          at([back * (1.12 - t * 0.55), 4, H + neck[1] * (1 - t) * 0.86]),
          at([back * (0.96 - t * 0.4), 7, H + neck[1] * (0.7 - t) * 0.7]),
          at([back * (0.94 - t * 0.44), 9, H - 24 * t]),
        ],
        2 * k,
        lineOf(coat.mark),
        0.5
      );
  };

  const head = () => {
    if (headless) return;
    const [x, y] = at(headAt);
    const u = f.head * k;
    const horns = c.part('horns', 'none');
    const id = c.part('head', 'wolf');
    const spotAt = c.spot(headAt, f.head);
    if (mane === 'lion') {
      const big = maneShape(c.spot([headAt[0] - 5, 0, headAt[2] - 7], f.head), 53, 54, 17, 0.16);
      pen.solid(big, coat.mark, { shade: 8 * k });
      const inner = maneShape(c.spot([headAt[0] - 2, 0, headAt[2] - 3], f.head), 41, 41, 14, 0.18);
      pen.solid(inner, lightOf(coat.mark, 0.16), { shade: 4 * k, contour: false, line: 1.1 });
    }
    drawHorns(pen, front, horns, coat.horn, x, y, u, false);
    drawBeastHead(pen, front, id, { ...coat, hide: headHide }, x, y, u);
    if (mane === 'bristle' || mane === 'flame')
      pen.solid(crest(spotAt, mane === 'flame' ? [27, 18, 33] : [14, 10, 16], front), coat.mark, {
        shade: 2,
        light: mane === 'flame' ? 0.9 : 0.4,
      });
    if (mane === 'long' && front)
      pen.solid(
        spotAt.ps([
          [-9, -27],
          [4, -28],
          [13, -20],
          [11, -7, 1],
          [6, -14],
          [3, -6, 1],
          [-3, -16],
        ]),
        coat.mark,
        { shade: 2 }
      );
    if (pattern === 'stripes' && front)
      for (const [x0, y0, x1, y1] of [
        [1, -30, 2, -19],
        [10, -30, 9, -20],
        [-9, -28, -6, -19],
        [-31, 2, -20, 2],
        [-29, 11, -19, 8],
      ])
        pen.stroke(
          spotAt.ps([
            [x0, y0],
            [(x0 + x1) / 2 + 1, (y0 + y1) / 2],
            [x1, y1],
          ]),
          4.6 * u,
          coat.mark,
          0.92
        );
    if (pattern === 'stripes' && !front)
      for (const y0 of [-22, -10, 2])
        pen.stroke(
          spotAt.ps([
            [-14, y0],
            [0, y0 - 5],
            [15, y0],
          ]),
          5 * u,
          coat.mark,
          0.92
        );
    if (id === 'badger') {
      const lines: Path[] = front
        ? [
            [
              [8, -26],
              [17, -10],
              [33, 14],
            ],
            [
              [-10, -24],
              [-4, -6],
              [16, 16],
            ],
            [
              [21, -22],
              [28, -10],
              [38, 8],
            ],
          ]
        : [
            [
              [-14, 16],
              [-6, -10],
              [4, -26],
            ],
            [
              [4, 18],
              [12, -6],
              [18, -20],
            ],
          ];
      lines.forEach((l, i) =>
        pen.stroke(spotAt.ps(l), (i ? 8 : 6) * u, i ? '#2b2730' : '#f2ede2', 0.95)
      );
    }
    drawHorns(pen, front, horns, coat.horn, x, y, u, true);
  };

  const tail = () => {
    const root: P3 = [-back + 3, 0, H * 0.99 - rump * 0.28];
    c.wag(0.12, at(root), () => drawTail(c, c.part('tail', 'bushy'), coat, root, H));
  };

  const wing = (near: boolean) => c.winged(false, () => wingAt(near));
  const wingAt = (near: boolean) => {
    if (wings === 'none') return;
    const root = at([back * 0.42, near ? stance * 0.75 : -stance * 0.6, H - 8]);
    const reach = Number(c.part('span', '100')) / 100;
    const out: [number, number] =
      near === front ? [-118 * k * reach, 34 * k * reach] : [112 * k * reach, 14 * k * reach];
    const frame = {
      root: [root[0], root[1]] as const,
      out: (near ? out : [out[0] * 0.92, out[1] - 30 * k]) as [number, number],
      up: [near === front ? -24 * k : 26 * k, -128 * k * reach] as const,
      far: !near,
    };
    const colour = c.colour('wing', hide);
    if (wings === 'skin') skinWing(pen, frame, colour, hide);
    else featherWing(pen, frame, colour, c.colour('wingTip', shadeOf(colour, 0.4)));
  };

  const others = c.part('heads', 'one');
  const extraHeads = (nearSide: boolean) => {
    if (others === 'one') return;
    // A second and a third head, each on its own neck, to either side.
    const list =
      others === 'two'
        ? ([[1, 'same']] as const)
        : ([
            [-1, 'dragon'],
            [1, 'goat'],
          ] as const);
    for (const [side, kind] of list) {
      if (side > 0 !== nearSide) continue;
      const spotP: P3 = [
        headAt[0] - 8,
        side * (others === 'two' ? 38 : 50),
        headAt[2] + (others === 'two' ? 4 : 18),
      ];
      const tone =
        kind === 'dragon' ? c.colour('wing', '#a8443a') : kind === 'goat' ? '#b9b0a4' : hide;
      const nk = c.limb(
        [[back * 0.5, side * 12, H - chest * 0.3], [back * 0.9, side * 26, H + 6], spotP],
        [neck[2] * 0.8, neck[3] * 0.85, neck[3] * 0.74]
      );
      c.mass([nk], tone, { shade: 5 });
      const [x, y] = at(spotP);
      const own = {
        ...coat,
        hide: tone,
        belly: lightOf(tone, 0.45),
        mark: kind === 'goat' ? '#8b8072' : shadeOf(tone, 0.4),
      };
      const id = kind === 'same' ? c.part('head', 'wolf') : kind;
      if (kind !== 'same') drawHorns(pen, front, kind, coat.horn, x, y, f.head * k * 0.8, false);
      drawBeastHead(pen, front, id, own, x, y, f.head * k * 0.84);
      if (kind !== 'same') drawHorns(pen, front, kind, coat.horn, x, y, f.head * k * 0.8, true);
    }
  };

  const extras = () => {
    if (c.part('hump', 'none') === 'one')
      c.mass([c.ball([-6, 0, H + 8], 31, 27)], hide, { shade: 7 });
    if (c.part('barding', 'none') !== 'none') barding(c, L, H, stance, chest, front);
  };

  if (front) {
    wing(false);
    tail();
    farLegs();
    if (c.part('hump', 'none') === 'one') extras();
    extraHeads(false);
    drawBody(true);
    if (c.part('hump', 'none') !== 'one') extras();
    fin();
    ridge();
    wing(true);
    horseMane();
    head();
    extraHeads(true);
  } else {
    wing(false);
    extraHeads(false);
    farLegs();
    if (c.part('hump', 'none') === 'one') extras();
    drawBody(true);
    if (c.part('hump', 'none') !== 'one') extras();
    head();
    extraHeads(true);
    fin();
    ridge();
    horseMane();
    wing(true);
    tail();
  }
}

/** A cloth and a breast strap: the gear of a horse ridden to war. */
function barding(
  c: Clay,
  L: number,
  H: number,
  stance: number,
  chest: number,
  front: boolean
): void {
  const cloth = c.colour('cloth', '#a8323a');
  const { at, pen, k } = c;
  const drape: Path = [
    [...at([-L * 0.42, -6, H + 1]), 1] as unknown as Pt,
    at([-L * 0.1, -4, H - 1]),
    at([L * 0.2, -4, H + 1]),
    [...at([L * 0.23, stance, H - chest * 0.78]), 1] as unknown as Pt,
    at([-L * 0.08, stance + 3, H - chest * 0.96]),
    [...at([-L * 0.4, stance, H - chest * 0.74]), 1] as unknown as Pt,
  ];
  pen.solid(drape, cloth, { shade: 6 });
  pen.within(drape, (b) =>
    b.stroke(
      [
        at([-L * 0.4, stance, H - chest * 0.68]),
        at([-L * 0.08, stance + 3, H - chest * 0.88]),
        at([L * 0.23, stance, H - chest * 0.72]),
      ],
      5 * k,
      '#d9a441',
      1
    )
  );
  const seat = c.spot([-L * 0.02, 2, H + 1], 1);
  pen.solid(
    seat.ps([
      [-22, -9],
      [-18, 1],
      [6, 4],
      [21, 4],
      [25, -7],
      [18, -4],
      [2, 0],
      [-14, -3],
    ]),
    '#6a4228',
    { shade: 3 }
  );
  if (front)
    pen.solid(
      c.limb(
        [
          [L * 0.2, stance, H - chest * 0.5],
          [L * 0.42, 12, H - chest * 0.62],
          [L * 0.52, 0, H - chest * 0.5],
        ],
        [7, 7, 7],
        'blunt'
      ),
      '#6a4228',
      { shade: 1.5 }
    );
}

function drawTail(c: Clay, kind: string, coat: Coat, [a, s, h]: P3, H: number): void {
  const { pen, k, front } = c;
  const hide = front ? shadeOf(coat.hide, 0.1) : coat.hide;
  // Seen from behind the tail hangs towards the viewer.
  const p = (da: number, dh: number, ds = 0): P3 => [a + da, s + ds, h + dh];
  switch (kind) {
    case 'none':
      return;
    case 'bushy':
      pen.solid(
        c.limb([p(2, 0), p(-20, -8), p(-34, -30), p(-34, -58), p(-28, -70)], [13, 22, 29, 20, 3]),
        hide,
        { shade: 5 }
      );
      pen.withinAny([c.limb([p(-20, -40), p(-34, -54), p(-28, -70)], [25, 24, 3])], (b) =>
        b.fill(c.limb([p(-33, -50), p(-32, -58), p(-28, -72)], [30, 24, 3]), coat.mark, 0.55)
      );
      return;
    case 'short':
      pen.solid(c.limb([p(2, 0), p(-12, 6), p(-17, 15)], [13, 12, 3]), hide, { shade: 2.4 });
      return;
    case 'stub':
      pen.solid(c.limb([p(5, -2), p(-8, -3), p(-15, -9)], [15, 13, 5]), hide, { shade: 2 });
      return;
    case 'tuft': {
      const line = [p(2, -2), p(-22, -16), p(-32, -46), p(-50, -52), p(-60, -34)];
      pen.solid(c.limb(line, [11, 9, 8, 7, 6]), hide, { shade: 2 });
      pen.solid(c.limb([p(-56, -42), p(-62, -28), p(-58, -12)], [8, 19, 2]), coat.mark, {
        shade: 3,
      });
      return;
    }
    case 'cat': {
      const path = c.limb(
        [p(2, -2), p(-26, -20), p(-40, -48), p(-62, -44), p(-68, -20)],
        [15, 13, 13, 12, 9]
      );
      pen.solid(path, hide, { shade: 3 });
      if (c.part('pattern', 'plain') === 'stripes')
        pen.within(path, (b) => {
          for (const [x, y] of [
            [-24, -18],
            [-36, -38],
            [-50, -48],
            [-62, -40],
          ])
            b.stroke([c.at(p(x - 8, y + 6)), c.at(p(x + 8, y - 6))], 5 * k, coat.mark, 0.9);
          b.fill(c.ball(p(-68, -20), 10, 12), coat.mark, 0.9);
        });
      return;
    }
    case 'horse':
      pen.solid(
        c.limb([p(4, 0), p(-14, 2), p(-26, -26), p(-24, -62), p(-32, -88)], [12, 19, 24, 24, 3]),
        coat.mark,
        { shade: 5 }
      );
      for (const d of [-4, 4])
        pen.stroke(
          [c.at(p(-15 + d, -4)), c.at(p(-25 + d, -36)), c.at(p(-26 + d, -74))],
          1.8 * k,
          lineOf(coat.mark),
          0.5
        );
      return;
    case 'flame':
      pen.solid(
        comb(
          [p(2, 2), p(-13, 6), p(-24, -8), p(-29, -26), p(-28, -46), p(-24, -62)].map(
            (q) => c.at(q) as [number, number]
          ),
          [26 * k, 38 * k, 30 * k],
          [-0.8, -0.6],
          6
        ),
        coat.mark,
        { shade: 3, light: 0.9 }
      );
      return;
    case 'rat':
      pen.solid(
        c.limb(
          [p(2, -6), p(-26, -h + 10), p(-52, -h + 4, 8), p(-74, -h + 10, 2), p(-88, -h + 5, 10)],
          [10, 8, 6.5, 5, 2]
        ),
        mix(coat.belly, '#c07a78', 0.5),
        { shade: 1.6 }
      );
      return;
    case 'reptile':
    case 'club':
    case 'sting': {
      const thick = Math.min(H * 0.5, 34);
      if (kind === 'sting') {
        // Held up over the back.
        pen.solid(
          c.limb([p(4, -8), p(-34, 0), p(-52, 40), p(-34, 78)], [thick * 0.8, thick * 0.6, 13, 10]),
          hide,
          { shade: 4 }
        );
        for (const [x, y] of [
          [-20, -13],
          [-24, 5],
          [-9, -24],
          [8, -25],
          [21, -13],
          [23, 5],
          [-13, 19],
        ]) {
          const [bx, by] = c.at(p(-33, 80));
          horn(
            pen,
            [
              [bx, by],
              [bx + x * 0.6 * k, by + y * 0.6 * k],
              [bx + x * 1.1 * k, by + y * 1.1 * k],
            ],
            8 * k,
            coat.horn
          );
        }
        pen.solid(c.ball(p(-34, 80), 12, 11), hide, { shade: 2 });
        return;
      }
      const path = c.limb(
        [p(6, -8), p(-34, -h + 24), p(-68, -h + 12, 8), p(-96, -h + 8, 0), p(-112, -h + 9, -6)],
        [thick * 1.15, thick * 0.85, thick * 0.55, thick * 0.3, 3]
      );
      pen.solid(path, hide, { shade: 4 });
      for (let i = 0; i < 5; i++)
        c.crease(
          [c.at(p(-22 - i * 17, -h + 40 - i * 7)), c.at(p(-26 - i * 17, -h + 24 - i * 4))],
          hide,
          1.7,
          0.45
        );
      if (kind === 'club') pen.solid(c.ball(p(-106, -h + 12), 21, 17), coat.horn, { shade: 5 });
      return;
    }
    case 'curl':
      pen.solid(
        tube(
          [p(0, 0), p(-12, 6), p(-18, -2), p(-12, -8), p(-7, -2)].map(c.at),
          [6, 5, 5, 4, 2].map((w) => w * k)
        ),
        hide,
        { shade: 1 }
      );
      return;
    default:
      pen.solid(c.limb([p(2, 0), p(-14, -10), p(-18, -30)], [9, 7, 3]), hide, { shade: 2 });
  }
}
