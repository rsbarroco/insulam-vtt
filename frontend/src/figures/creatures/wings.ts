// ============================================
// Wings: of skin, of feathers, and of an insect
//
// A wing is set out from its shoulder along two directions, outwards and up,
// so the near wing and the far one are the same wing seen at two slants.
// ============================================

import { tube, type Path, type Pen, type Pt } from '../pen';
import { far, horn, lightOf, lineOf, mix, shadeOf } from './clay';

type V2 = readonly [number, number];

export interface WingFrame {
  root: V2;
  /** Pixels one unit outwards and one unit up are, on the drawing. */
  out: V2;
  up: V2;
  /** The wing on the far side of the body, in shadow. */
  far?: boolean;
  /** Seen from its inner side, where the bones show. */
  inner?: boolean;
}

const onto =
  ({ root, out, up }: WingFrame) =>
  (points: Path): Path =>
    points.map(([u, v, c]) => {
      const at = [root[0] + out[0] * u + up[0] * v, root[1] + out[1] * u + up[1] * v] as const;
      return c ? [at[0], at[1], c] : at;
    });

/** The wing as it is beaten: turned about its shoulder, and shorter to the eye as it comes down. */
function beaten(frame: WingFrame, beat: number): WingFrame {
  if (!beat) return frame;
  const side = frame.out[0] < 0 ? -1 : 1;
  const angle = side * (beat > 0 ? -beat * 0.24 : -beat * 0.8);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turn = ([x, y]: V2, by: number): V2 => [(x * c - y * s) * by, (x * s + y * c) * by];
  return { ...frame, out: turn(frame.out, 1), up: turn(frame.up, beat < 0 ? 1 + beat * 0.42 : 1) };
}

const size = ({ out, up }: WingFrame) => (Math.hypot(...out) + Math.hypot(...up)) / 2;

/** A wing of skin between long fingers. */
export function skinWing(
  pen: Pen,
  frame: WingFrame,
  skin: string,
  arm: string,
  ragged = false
): void {
  const q = onto(beaten(frame, pen.beat));
  const k = size(frame);
  const [membrane, bone] = frame.far ? [far(skin), far(arm)] : [skin, arm];
  const elbow: Pt = [0.2, 0.34];
  const wrist: Pt = [0.42, 0.92];
  const tips: Pt[] = [
    [1.06, 0.62, 1],
    [0.98, 0.14, 1],
    [0.7, -0.2, 1],
    [0.36, -0.32, 1],
  ];
  const hem: Pt[] = [];
  tips.forEach((tip, i) => {
    hem.push(tip);
    const next = tips[i + 1] ?? ([0.02, -0.12] as Pt);
    const mid: Pt = [(tip[0] + next[0]) / 2, (tip[1] + next[1]) / 2];
    hem.push([mid[0] + (wrist[0] - mid[0]) * 0.17, mid[1] + (wrist[1] - mid[1]) * 0.17]);
    if (ragged)
      hem.push(
        [mid[0] - 0.02 + (next[0] - mid[0]) * 0.3, mid[1] - 0.03, 1],
        [mid[0] + (next[0] - mid[0]) * 0.45 + 0.01, mid[1] + 0.07, 1]
      );
  });
  const web = q([
    [0, 0.06, 1],
    elbow,
    [wrist[0], wrist[1], 1],
    [0.78, 0.9],
    ...hem,
    [0.0, -0.14, 1],
  ]);
  pen.solid(web, membrane, { shade: k * 0.06 });
  pen.within(web, (b) => {
    tips.forEach((tip, i) => {
      const next = tips[i + 1] ?? ([0.02, -0.12] as Pt);
      b.fill(
        q([wrist, [tip[0], tip[1]], [(tip[0] * 2 + next[0]) / 3, (tip[1] * 2 + next[1]) / 3]]),
        shadeOf(membrane, 0.5),
        0.42
      );
      b.fill(
        q([
          wrist,
          [(tip[0] + next[0] * 2) / 3, (tip[1] + next[1] * 2) / 3],
          [(tip[0] + next[0] * 5) / 6, (tip[1] + next[1] * 5) / 6],
        ]),
        lightOf(membrane, 0.4),
        0.3
      );
    });
  });
  tips.forEach((tip, i) => {
    const bend: Pt = [
      (wrist[0] + tip[0]) / 2 + 0.05 - i * 0.012,
      (wrist[1] + tip[1]) / 2 + 0.07 - i * 0.02,
    ];
    pen.solid(tube(q([wrist, bend, [tip[0], tip[1]]]), [k * 0.05, k * 0.038, k * 0.012]), bone, {
      shade: k * 0.012,
      line: 1.2,
    });
  });
  pen.solid(tube(q([[0, 0], elbow, wrist]), [k * 0.13, k * 0.085, k * 0.065]), bone, {
    shade: k * 0.02,
  });
  horn(
    pen,
    q([
      [0.41, 0.9],
      [0.4, 1.02],
      [0.47, 1.1],
    ]),
    k * 0.05,
    lightOf(bone, 0.5)
  );
}

/** A wing of feathers in three rows. */
export function featherWing(
  pen: Pen,
  frame: WingFrame,
  feather: string,
  tip: string,
  spread = 1
): void {
  const q = onto(beaten(frame, pen.beat));
  const k = size(frame);
  const [base, dark] = frame.far ? [far(feather), far(tip)] : [feather, tip];
  const wrist: V2 = [0.4, 0.78];
  // Along the arm from the outermost feather in to the body.
  const row = (
    count: number,
    reach: (t: number) => number,
    from: (t: number) => V2,
    angle: (t: number) => number,
    width: number,
    colour: (t: number) => string
  ) => {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const [u, v] = from(t);
      const a = angle(t);
      const l = reach(t);
      const [cx, cy] = [Math.cos(a), Math.sin(a)];
      const w = width;
      pen.solid(
        q([
          [u - cy * w * 0.4, v + cx * w * 0.4],
          [u + cx * l * 0.55 - cy * w * 0.62, v + cy * l * 0.55 + cx * w * 0.62],
          [u + cx * l * 0.93 - cy * w * 0.34, v + cy * l * 0.93 + cx * w * 0.34],
          [u + cx * l, v + cy * l],
          [u + cx * l * 0.9 + cy * w * 0.5, v + cy * l * 0.9 - cx * w * 0.5],
          [u + cx * l * 0.5 + cy * w * 0.6, v + cy * l * 0.5 - cx * w * 0.6],
          [u + cy * w * 0.4, v - cx * w * 0.4],
        ]),
        colour(t),
        { shade: k * 0.018, line: 1.2, light: 0.5 }
      );
      pen.stroke(
        q([
          [u + cx * l * 0.3, v + cy * l * 0.3],
          [u + cx * l * 0.9, v + cy * l * 0.9],
        ]),
        Math.max(0.8, k * 0.01),
        lineOf(colour(t)),
        0.45
      );
    }
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const arm = (t: number): V2 =>
    t < 0.5
      ? [lerp(0.56, wrist[0], t * 2), lerp(0.8, wrist[1], t * 2)]
      : [lerp(wrist[0], 0.04, t * 2 - 1), lerp(wrist[1], 0.0, t * 2 - 1)];
  row(
    9,
    (t) => (t < 0.55 ? lerp(0.86, 0.78, t) : lerp(0.72, 0.42, (t - 0.55) / 0.45)) * spread,
    arm,
    (t) => lerp(0.32, -1.62, t),
    0.13,
    (t) => (t < 0.62 ? dark : mix(dark, base, 0.4))
  );
  row(
    8,
    (t) => lerp(0.5, 0.3, t),
    arm,
    (t) => lerp(0.18, -1.66, t),
    0.125,
    () => mix(dark, base, 0.62)
  );
  row(
    7,
    (t) => lerp(0.26, 0.19, t),
    arm,
    (t) => lerp(0.1, -1.7, t),
    0.12,
    () => base
  );
  pen.solid(
    tube(q([[0, 0], [0.24, 0.36], wrist, [0.6, 0.8]]), [k * 0.09, k * 0.14, k * 0.13, k * 0.07]),
    lightOf(base, 0.1),
    { shade: k * 0.025 }
  );
}

/** A clear wing with veins: wasps, flies, sprites. */
export function gauzeWing(pen: Pen, frame: WingFrame, colour: string): void {
  const q = onto(beaten(frame, pen.beat));
  const web = q([
    [0, 0],
    [0.18, 0.34],
    [0.56, 0.66],
    [0.92, 0.72],
    [1.02, 0.52],
    [0.8, 0.24],
    [0.4, 0.02],
  ]);
  pen.solid(web, colour, { alpha: 0.72, shade: 1.5, light: 0.8, line: 1.6 });
  for (const end of [
    [0.94, 0.62],
    [0.9, 0.42],
    [0.62, 0.16],
  ] as const)
    pen.stroke(q([[0.04, 0.03], [end[0] * 0.5, end[1] * 0.62], end]), 1.5, lineOf(colour), 0.5);
}
