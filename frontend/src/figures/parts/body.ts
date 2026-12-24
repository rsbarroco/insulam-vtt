// ============================================
// The body: neck, arms, hands, legs and feet, in the clothes they are given
// ============================================

import { ellipse, moved, tube, type Path, type Pt } from '../pen';
import { lightOf, lineOf, luminance, mix, shadeOf } from '../colour';
import type { Skeleton } from '../skeleton';
import { castOn, type Arm, type FarPose, type Frame, type NearPose } from './frame';
import { mail } from './texture';

export function nearArm(sk: Skeleton, pose: NearPose): Arm {
  const [x, y] = sk.nearShoulder;
  const k = sk.k;
  const out = sk.arm * 0.32;
  if (pose === 'pole')
    return {
      shoulder: [x, y],
      elbow: [x - 10 - out, y + 34 * k],
      hand: [x - 27 - out, y + 41 * k],
    };
  if (pose === 'wield')
    return { shoulder: [x, y], elbow: [x - 7 - out, y + 37 * k], hand: [x - 20 - out, y + 60 * k] };
  return { shoulder: [x, y], elbow: [x - 6 - out, y + 35 * k], hand: [x - 5 - out, y + 71 * k] };
}

export function farArm(sk: Skeleton, pose: FarPose): Arm {
  const [x, y] = sk.farShoulder;
  const k = sk.k;
  const out = sk.arm * 0.3;
  if (pose === 'shield')
    return { shoulder: [x, y], elbow: [x + 9 + out, y + 33 * k], hand: [x + 14 + out, y + 54 * k] };
  if (pose === 'hold')
    return { shoulder: [x, y], elbow: [x + 8 + out, y + 38 * k], hand: [x + 23 + out, y + 45 * k] };
  return { shoulder: [x, y], elbow: [x + 5 + out, y + 35 * k], hand: [x + 10 + out, y + 68 * k] };
}

const between = (a: Pt, b: Pt, t: number): Pt => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

/** A closed hand, or an open one hanging down. */
function hand(f: Frame, arm: Arm, layer: string, fist: boolean, near: boolean): void {
  const { sk, look, pen } = f;
  const [x, y] = arm.hand;
  const colour =
    look.hand === 'gauntlet'
      ? f.colour('metal')
      : look.hand === 'glove'
        ? f.colour('leather')
        : f.colour('skin');
  const r = Math.max(7.2, sk.arm * 0.42);
  const s = r / 8;
  const line = lineOf(colour);
  pen.on(layer);
  if (fist) {
    pen.solid(
      [
        [x - 8.5 * s, y - 5 * s],
        [x - 1 * s, y - 8.5 * s],
        [x + 7.5 * s, y - 6 * s],
        [x + 9 * s, y + 1 * s],
        [x + 6 * s, y + 7.5 * s],
        [x - 3 * s, y + 8 * s],
        [x - 9 * s, y + 3 * s],
      ],
      colour,
      { shade: 3 }
    );
    // Fingers closed round what it holds, seen from the front; knuckles from behind.
    const side = f.front ? 1 : -1;
    for (const d of [-2.6, 1.2, 4.6]) {
      pen.stroke(
        [
          [x + side * 1 * s, y + d * s],
          [x + side * 5 * s, y + (d + 0.5) * s],
          [x + side * 8 * s, y + (d - 0.4) * s],
        ],
        1.1,
        line,
        0.75
      );
    }
    return;
  }
  const d = near ? 1 : -1;
  pen.solid(
    [
      [x - 6.5 * s, y - 7 * s],
      [x + 6.5 * s, y - 7 * s],
      [x + (7.5 + d) * s, y + 1 * s],
      [x + (5 + d) * s, y + 11 * s],
      [x + (0 + d) * s, y + 14 * s],
      [x + (-5 + d) * s, y + 10 * s],
      [x - 7.5 * s, y + 1 * s],
    ],
    colour,
    { shade: 3 }
  );
  pen.stroke(
    [
      [x + (3.4 + d) * s, y + 3 * s],
      [x + (2.6 + d) * s, y + 11 * s],
    ],
    1.1,
    line,
    0.7
  );
  pen.stroke(
    [
      [x + (-0.6 + d) * s, y + 4 * s],
      [x + (-0.8 + d) * s, y + 12 * s],
    ],
    1.1,
    line,
    0.7
  );
  if (near === f.front)
    pen.stroke(
      [
        [x + 6 * s, y - 2 * s],
        [x + 8.5 * s, y + 4 * s],
        [x + 6 * s, y + 6 * s],
      ],
      1.3,
      line,
      0.7
    );
}

function arm(
  f: Frame,
  limb: Arm,
  layer: string,
  handLayer: string,
  fist: boolean,
  near: boolean
): void {
  const { sk, look, pen } = f;
  const { shoulder, elbow, hand: end } = limb;
  const w = sk.arm;
  const skin = f.colour('skin');
  const wrist = between(elbow, end, 0.86);
  const bare = tube([shoulder, elbow, wrist], [w * 1.12, w * 0.98, w * 0.74], 'cut');
  hand(f, limb, handLayer, fist, near);
  pen.on(layer);
  if (look.sleeve === 'bare' || look.sleeve === 'short') pen.solid(bare, skin);

  const cloth = look.sleeve === 'shirt' ? f.colour('under') : f.colour('outfit');
  if (look.sleeve === 'bare') {
    // A cap over the shoulder, so the arm grows out of the garment.
    const cap = tube(
      [[shoulder[0] + (near ? 4 : -4), shoulder[1] - 2], between(shoulder, elbow, 0.22)],
      [w * 1.2, w * 1.16]
    );
    pen.solid(cap, cloth);
  } else if (look.sleeve === 'short') {
    const tip = between(shoulder, elbow, 0.72);
    castOn(f, layer, bare, tube([shoulder, tip], [w * 1.3, w * 1.4], 'cut'), skin, 1, 3);
    pen
      .on(layer)
      .solid(
        tube([shoulder, between(shoulder, elbow, 0.4), tip], [w * 1.24, w * 1.32, w * 1.4], 'cut'),
        cloth
      );
  } else if (look.sleeve === 'puffed') {
    const mid = between(shoulder, elbow, 0.26);
    pen.solid(
      tube([shoulder, elbow, wrist], [w * 1.1, w * 1.0, w * 0.84], 'cut'),
      f.colour('under')
    );
    pen.solid(ellipse(mid[0], mid[1], w * 0.86, w * 1.02, near ? 0.25 : -0.25), cloth);
    for (const t of [-0.25, 0.15, 0.5]) {
      pen.stroke(
        [
          [mid[0] + w * t, mid[1] + w * 0.84],
          [mid[0] + w * t * 0.8, mid[1] + w * 0.2],
        ],
        1.6,
        shadeOf(cloth, 0.6),
        0.6,
        'end'
      );
    }
  } else if (look.sleeve === 'wide') {
    // A robe's sleeve: narrow at the shoulder, open like a bell at the wrist.
    const cuff = between(elbow, end, 0.8);
    const lean = near ? -1 : 1;
    const drop = near || !fist ? 12 : 16;
    const bell: Path = [
      [shoulder[0] + lean * w * 0.55, shoulder[1] - w * 0.42],
      [elbow[0] + lean * w * 0.66, elbow[1] - 2],
      [cuff[0] + lean * w * 0.62, cuff[1] - 4, 1],
      [cuff[0] + lean * w * 0.1, cuff[1] + 6],
      [cuff[0] - lean * w * 0.7, cuff[1] + drop, 1],
      [elbow[0] - lean * w * 0.72, elbow[1] + 9],
      [shoulder[0] - lean * w * 0.55, shoulder[1] + w * 0.5],
    ];
    pen.solid(bell, cloth);
    pen.stroke(
      [
        [cuff[0] + lean * w * 0.62, cuff[1] - 4],
        [cuff[0] + lean * w * 0.08, cuff[1] + 5],
        [cuff[0] - lean * w * 0.7, cuff[1] + drop],
      ],
      4.4,
      f.colour('trim'),
      1
    );
    pen.stroke(
      [
        [elbow[0] - lean * 1, elbow[1] + 8],
        [elbow[0] + lean * w * 0.3, elbow[1] - 4],
      ],
      2.4,
      shadeOf(cloth, 0.6),
      0.55,
      'end'
    );
  } else if (look.sleeve === 'long' || look.sleeve === 'shirt') {
    const loose = look.sleeve === 'shirt' ? 1.22 : 1.12;
    pen.solid(tube([shoulder, elbow, wrist], [w * 1.16, w * loose * 0.97, w * 0.86], 'cut'), cloth);
    pen.stroke(
      [
        [elbow[0] + w * 0.46, elbow[1] - 1],
        [elbow[0] - w * 0.1, elbow[1] + 3],
      ],
      2,
      shadeOf(cloth, 0.6),
      0.6,
      'end'
    );
    pen.stroke(
      [
        [elbow[0] + w * 0.4, elbow[1] + 5],
        [elbow[0], elbow[1] + 7],
      ],
      1.6,
      shadeOf(cloth, 0.6),
      0.5,
      'end'
    );
    const cuff = tube(
      [between(elbow, end, 0.62), between(elbow, end, 0.9)],
      [w * 0.98, w * 0.94],
      'blunt'
    );
    if (!look.bracers)
      pen.solid(cuff, look.sleeve === 'shirt' ? mix(cloth, '#ffffff', 0.25) : f.colour('trim'), {
        shade: 1.5,
      });
  } else if (look.sleeve === 'mail') {
    const metal = f.colour('metal');
    const path = tube([shoulder, elbow, wrist], [w * 1.22, w * 1.14, w * 0.96], 'cut');
    pen.solid(path, metal, { inside: (b) => mail(b, path, metal) });
  } else {
    plateArm(f, limb, w, layer);
  }
  if (look.bracers) {
    const leather = f.colour('leather');
    const guard = tube(
      [between(elbow, end, 0.22), between(elbow, end, 0.86)],
      [w * 1.12, w * 0.96],
      'blunt'
    );
    pen.on(layer).solid(guard, leather);
    for (const t of [0.4, 0.66]) {
      const p = between(elbow, end, t);
      pen.stroke(
        [
          [p[0] - w * 0.5, p[1] - 1],
          [p[0], p[1] + 1.5],
          [p[0] + w * 0.5, p[1]],
        ],
        1.6,
        shadeOf(leather, 0.65),
        0.8
      );
    }
  }
}

function plateArm(f: Frame, limb: Arm, w: number, layer: string): void {
  const { pen } = f;
  const metal = f.colour('metal');
  const { shoulder, elbow, hand: end } = limb;
  pen.on(layer);
  pen.solid(tube([shoulder, between(shoulder, elbow, 0.9)], [w * 1.2, w * 1.08]), metal);
  pen.solid(
    tube([between(elbow, end, 0.1), between(elbow, end, 0.88)], [w * 1.04, w * 1.0], 'blunt'),
    metal
  );
  pen.solid(ellipse(elbow[0], elbow[1], w * 0.6, w * 0.54), lightOf(metal, 0.12), { shade: 3 });
}

// ── Legs ────────────────────────────────────────────────────────────────────

function leg(f: Frame, bones: readonly [Pt, Pt, Pt], layer: string): void {
  const { sk, look, pen, front } = f;
  const [hip, knee, ankle] = bones;
  const w = sk.leg;
  const s = Math.max(0.82, w / 24);
  const cloth = f.colour('under');
  const leather = f.colour('leather');
  const metal = f.colour('metal');
  pen.on(layer);

  const foot = (toe: number, height: number): Path => {
    const [x, y] = ankle;
    const sole = y + 16;
    if (!front) {
      // From behind: the heel, with the toe turned away.
      return [
        [x - 9.5 * s, y - 8],
        [x + 8.5 * s, y - 8],
        [x + 10 * s, sole - 5],
        [x + 8 * s, sole],
        [x - 10 * s, sole - 0.5],
        [x - 13.5 * s, sole - 5],
      ];
    }
    return [
      [x - 9 * s, y - height],
      [x + 8.5 * s, y - height],
      [x + 12 * s, y + 1],
      [x + (19 + toe) * s, sole - 7],
      [x + (21 + toe) * s, sole - 1.5],
      [x + 14 * s, sole + 1.5],
      [x - 6 * s, sole],
      [x - 10.5 * s, sole - 3],
    ];
  };

  if (look.leg !== 'hidden') {
    const loose = look.leg === 'loose';
    const widths = loose ? [w * 1.3, w * 1.36, w * 0.95] : [w * 1.26, w * 0.98, w * 0.74];
    const trouser = tube([hip, knee, ankle], widths);
    pen.solid(trouser, cloth);
    pen.stroke(
      [
        [knee[0] + w * 0.42, knee[1] - 4],
        [knee[0] - w * 0.1, knee[1]],
      ],
      2.2,
      shadeOf(cloth, 0.6),
      0.55,
      'end'
    );
    pen.stroke(
      [
        [knee[0] - w * 0.42, knee[1] + 5],
        [knee[0] + w * 0.05, knee[1] + 7],
      ],
      2,
      shadeOf(cloth, 0.6),
      0.45,
      'end'
    );
  }

  if (look.foot === 'claws') {
    const skin = f.colour('skin');
    pen.solid(foot(1, 8), skin);
    if (front) {
      const sole = ankle[1] + 16;
      for (const [dx, dy] of [
        [21, -3],
        [15, 0],
        [7, 1],
      ]) {
        const [cx, cy] = [ankle[0] + dx * s, sole + dy];
        pen.solid(
          [
            [cx - 3, cy - 5],
            [cx + 3, cy - 4],
            [cx + 5, cy + 2, 1],
            [cx - 1, cy + 1],
          ],
          '#efe4cc',
          { shade: 1, line: 1.1 }
        );
      }
    }
    return;
  }
  if (look.foot === 'shoes') {
    const shoe = foot(0, 3);
    pen.solid(shoe, leather);
    return;
  }
  if (look.foot === 'wraps') {
    const bone = '#e6d9bd';
    pen.solid(tube([between(knee, ankle, 0.5), ankle], [w * 0.98, w * 0.8], 'open'), bone);
    for (const t of [0.6, 0.76, 0.92]) {
      const p = between(knee, ankle, t);
      pen.stroke(
        [
          [p[0] - w * 0.4, p[1] - 2],
          [p[0], p[1] + 1],
          [p[0] + w * 0.4, p[1]],
        ],
        1.5,
        shadeOf(bone, 0.5),
        0.7
      );
    }
    pen.solid(foot(0, 4), leather);
    return;
  }

  if (look.foot === 'plate') {
    pen.solid(foot(0, 8), metal);
    pen.stroke(
      [
        [ankle[0] + 3 * s, ankle[1] + 4],
        [ankle[0] + 8 * s, ankle[1] + 8],
        [ankle[0] + 8 * s, ankle[1] + 14],
      ],
      1.4,
      lineOf(metal),
      0.7
    );
    pen.solid(
      tube([between(hip, knee, 0.3), between(hip, knee, 0.92)], [w * 1.2, w * 1.02], 'blunt'),
      metal
    );
    const greave = tube(
      [between(knee, ankle, 0.08), between(knee, ankle, 0.5), between(knee, ankle, 0.98)],
      [w * 1.0, w * 1.04, w * 0.8],
      'blunt'
    );
    pen.solid(greave, metal);
    if (front)
      pen.stroke(
        [
          between(knee, ankle, 0.22),
          [between(knee, ankle, 0.6)[0] + 2, between(knee, ankle, 0.6)[1]],
          between(knee, ankle, 0.95),
        ],
        2.2,
        lightOf(metal, 0.65),
        0.8
      );
    pen.solid(
      ellipse(knee[0] + (front ? 1 : 0), knee[1], w * 0.5, w * 0.46),
      lightOf(metal, 0.12),
      { shade: 3 }
    );
    return;
  }

  // Boots, with a turned-over top.
  const top = look.foot === 'tall' ? 0.12 : 0.42;
  pen.solid(foot(0, 8), leather);
  pen.solid(
    tube(
      [between(knee, ankle, top), between(knee, ankle, 0.7), [ankle[0], ankle[1] + 2]],
      [w * 1.0, w * 0.92, w * 0.78],
      'open'
    ),
    leather
  );
  // Hide the seam between shaft and foot.
  pen.flat(ellipse(ankle[0] + 1, ankle[1] + 1, w * 0.3, 5), leather);
  if (front)
    pen.stroke(
      [
        [ankle[0] - 2, ankle[1] + 1],
        [ankle[0] + 5 * s, ankle[1] + 4],
        [ankle[0] + 11 * s, ankle[1] + 3],
      ],
      1.4,
      lineOf(leather),
      0.6
    );
  const cuffAt = between(knee, ankle, top + 0.02);
  const cuffEnd = between(knee, ankle, top + Math.max(0.16, 7 / (ankle[1] - knee[1])));
  pen.solid(
    tube([cuffAt, cuffEnd], [w * 1.14, w * 1.08], 'blunt'),
    mix(leather, lightOf(leather), 0.5),
    { shade: 2 }
  );
  pen.stroke(
    [
      [ankle[0] - 9 * s, ankle[1] + 14.4],
      [ankle[0] + (front ? 6 : 0) * s, ankle[1] + 15.6],
      [ankle[0] + (front ? 20 : 8) * s, ankle[1] + 14],
    ],
    2,
    lineOf(leather),
    0.8
  );
}

export function drawBody(f: Frame, nearFist: boolean, farFist: boolean, farOver: boolean): void {
  const { sk, pen } = f;
  const skin = f.colour('skin');
  // The neck, broad enough to carry the head and always under its shadow.
  const w = Math.max(15, sk.arm * 1.05) * (f.part('head') === 'dragon' ? 1.35 : 1);
  const neck = tube(
    [
      [sk.hx - 1, sk.chinY - 14],
      [sk.cx + 2, sk.shoulderY + 8],
    ],
    [w, w * 1.3],
    'blunt'
  );
  pen.on('neck').solid(neck, skin, { shade: 3 });
  pen.within(neck, (b) =>
    b.fill(
      moved(ellipse(sk.hx + 4, sk.chinY - 6, 26 * sk.u, 13), 2 * b.lit, 0),
      shadeOf(skin, luminance(skin) < 0.35 ? 0.6 : 0.48),
      0.75
    )
  );
  leg(f, sk.farLeg, 'farLeg');
  leg(f, sk.nearLeg, 'nearLeg');
  arm(f, f.far, 'farArm', farOver ? 'farHand' : 'farGrip', farFist, false);
  arm(f, f.near, 'nearArm', 'nearHand', nearFist, true);
}
