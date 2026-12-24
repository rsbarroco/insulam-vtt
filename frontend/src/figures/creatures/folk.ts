// ============================================
// Creatures that stand like people
//
// The body, clothes, armour and weapons are the characters' own. What a
// monster adds is its flesh (bare hide, bones, bandages, rot), a beast's head,
// wings, more arms, and other things than legs to stand on.
// ============================================

import { ellipse, jitter, Brush, Pen, tube, type Path, type Pt } from '../pen';
import { findPart } from '../catalogue';
import { BACK_ORDER, drawHeadParts, drawHeld, drawLimbs, frameOf, FRONT_ORDER } from '../person';
import { torso, type Arm, type ColourRole, type Frame, type Look } from '../parts/frame';
import { fur, scales } from '../parts/texture';
import type { Build } from '../skeleton';
import { Clay, comb, far, horn, INK, lightOf, lineOf, mix, shadeOf, spot, teeth } from './clay';
import { flames, headStripes } from './headDetail';
import { drawBeastHead, drawHorns, maneShape, type Coat } from './heads';
import { drawSerpent } from './crawl';
import { drawQuadruped } from './quadruped';
import { drawSpiderBody } from './bugs';
import { featherWing, gauzeWing, skinWing } from './wings';

/** Bodies a character cannot choose: a giant's head is small on it, an imp's large. */
export const MONSTER_BUILDS: Readonly<Record<string, Build>> = {
  giant: {
    label: 'Giant',
    height: 330,
    head: 0.78,
    shoulders: 112,
    chest: 96,
    waist: 78,
    hips: 76,
    arm: 30,
    leg: 36,
    legs: 0.5,
    gear: 1.12,
  },
  brute: {
    label: 'Brute',
    height: 300,
    head: 0.86,
    shoulders: 120,
    chest: 108,
    waist: 98,
    hips: 84,
    arm: 33,
    leg: 38,
    legs: 0.42,
    gear: 1.1,
  },
  gaunt: {
    label: 'Gaunt',
    height: 306,
    head: 0.96,
    shoulders: 70,
    chest: 54,
    waist: 36,
    hips: 44,
    arm: 13.5,
    leg: 18,
    legs: 0.55,
    gear: 1,
  },
  imp: {
    label: 'Imp',
    height: 214,
    head: 0.96,
    shoulders: 52,
    chest: 46,
    waist: 38,
    hips: 42,
    arm: 12.5,
    leg: 17,
    legs: 0.46,
    gear: 0.74,
  },
  squat: {
    label: 'Squat',
    height: 230,
    head: 0.98,
    shoulders: 98,
    chest: 96,
    waist: 100,
    hips: 88,
    arm: 26,
    leg: 34,
    legs: 0.36,
    gear: 0.95,
  },
};

const GROUND_Y = 368;
const MIDDLE = 126;

type Get = (name: string, fallback: string) => string;

export function drawFolk(c: Clay): void {
  const { pen, front, k } = c;
  const lower = c.part('lower', 'legs');
  const build = c.part('build', 'average');
  const recipe = c.recipe;
  const flesh = c.part('flesh', 'whole');
  const beast = c.part('beast', 'none');
  const skin = c.colour('skin', '#d9a077');
  const coat: Coat = {
    hide: skin,
    belly: c.colour('belly', lightOf(skin, 0.4)),
    mark: c.colour('mark', shadeOf(skin, 0.5)),
    horn: c.colour('horn', '#e4d6b8'),
    eyes: c.colour('eyes', '#e09a2b'),
  };

  const inner = new Pen();
  const f = dressed(frameOf(recipe, inner, front, MONSTER_BUILDS[build], c.pose), flesh, c.part, skin);
  const { sk } = f;
  // Two heads share the shoulders: each moves aside for the other.
  const twin = c.part('twin', 'none') === 'twin' ? new Pen() : null;
  if (twin) {
    const other = frameOf(
      { ...recipe, parts: { ...recipe.parts, hair: 'cropped', face: 'bold', beard: 'short' } },
      twin,
      front,
      MONSTER_BUILDS[build],
      c.pose
    );
    other.sk.hx -= 34;
    other.sk.hy += 5;
    drawHeadParts(other);
    twin.on('neck').solid(
      tube(
        [
          [other.sk.hx, other.sk.hy + 10],
          [sk.cx - 14, sk.shoulderY + 16],
        ],
        [30, 40]
      ),
      skin,
      { shade: 4 }
    );
    sk.hx += 32;
    thickNeck(f, skin);
  }

  // Where the person's own space lies in the creature's box.
  const lift = lower === 'spider' && !front ? -34 : (LIFT[lower] ?? 0);
  const forward =
    lower === 'equine' || lower === 'feline'
      ? front
        ? 46
        : 38
      : lower === 'spider'
        ? front
          ? 24
          : 18
        : 0;
  const x0 = c.ox + forward * k;
  const y0 = c.oy + (forward ? (front ? 15 : -11) : 0) * k - lift * k;
  /** A point of the person, turned round when seen from behind, in the box. */
  const place = (x: number, y: number): [number, number] => [
    x0 + (x - MIDDLE) * k * (front ? 1 : -1),
    y0 + (y - GROUND_Y) * k,
  ];

  // The person, on a pen of their own.
  const omit = new Set<string>();
  if (lower !== 'legs') for (const layer of ['nearLeg', 'farLeg']) omit.add(layer);
  drawFlesh(f, flesh, c.part, coat);
  if (beast !== 'none') thickNeck(f, skin);
  else {
    drawHeadParts(f);
    drawMonsterFace(f, c.part, coat);
  }
  if (flesh === 'wrapped') drawBandages(f);
  drawHeld(f);
  if (c.part('hands', 'plain') === 'claws') drawClaws(f, coat.horn);
  if (c.part('hands', 'plain') === 'pincers') drawPincers(f, coat);
  if (c.part('spines', 'none') === 'spines') drawSpines(f, coat.horn);
  if (c.part('chains', 'none') === 'chains') drawChains(f);
  const order = (front ? FRONT_ORDER : BACK_ORDER).filter((layer) => !omit.has(layer));
  const person = () =>
    pen.custom((b) => {
      const { ctx } = b;
      ctx.save();
      ctx.translate(x0, y0);
      ctx.scale(front ? k : -k, k);
      ctx.translate(-MIDDLE, -GROUND_Y);
      inner.paint(new Brush(ctx, front ? b.lit : b.lit === 1 ? -1 : 1), order);
      ctx.restore();
    });

  const second = () => {
    if (!twin) return;
    pen.custom((b) => {
      const { ctx } = b;
      ctx.save();
      ctx.translate(x0, y0);
      ctx.scale(front ? k : -k, k);
      ctx.translate(-MIDDLE, -GROUND_Y);
      twin.paint(new Brush(ctx, front ? b.lit : b.lit === 1 ? -1 : 1), [
        'hairBack',
        ...order.filter((l) => l !== 'hairBack'),
      ]);
      ctx.restore();
    });
  };

  const head = () => {
    if (beast === 'none') return;
    const [hx, hy] = place(...f.motion.upper(sk.hx, sk.hy));
    const u = (sk.u * k * 1.22 * Number(c.part('headSize', '100'))) / 100;
    const prongs = c.part('prongs', 'none');
    const mane = c.part('mane', 'none');
    if (mane === 'lion') {
      pen.solid(maneShape(spot(hx, hy, u), 50, 50, 17, 0.16), coat.mark, { shade: 8 * k });
      pen.solid(maneShape(spot(hx, hy, u), 40, 39, 14, 0.18), lightOf(coat.mark, 0.16), {
        shade: 4 * k,
        contour: false,
        line: 1.1,
      });
    }
    if (mane === 'ridge')
      pen.solid(
        comb(
          (front
            ? [
                [8, -30],
                [-6, -33],
                [-20, -27],
                [-31, -14],
                [-36, 4],
                [-34, 22],
              ]
            : [
                [6, -32],
                [-4, -24],
                [-6, -8],
                [-6, 10],
                [-6, 28],
              ]
          ).map(([x, y]) => [hx + x * u, hy + y * u] as [number, number]),
          [18 * u, 12 * u, 21 * u],
          [-0.75, -0.65],
          6
        ),
        coat.mark,
        { shade: 3 }
      );
    if (mane === 'flame') flames(pen, spot(hx, hy, u), front, c.colour('metal', '#ee8436'));
    drawHorns(pen, front, prongs, coat.horn, hx, hy, u, false);
    drawBeastHead(pen, front, beast, coat, hx, hy, u);
    if (c.part('pattern', 'plain') === 'stripes') headStripes(pen, spot(hx, hy, u), front, coat.mark);
    drawHorns(pen, front, prongs, coat.horn, hx, hy, u, true);
  };

  const wings = c.part('wings', 'none');
  const wing = (nearSide: boolean) => c.winged(false, () => wingAt(nearSide));
  const wingAt = (nearSide: boolean) => {
    if (wings === 'none') return;
    const reach = (Number(c.part('span', '100')) / 100) * k;
    const side = nearSide === front ? -1 : 1;
    const [x, y] = [x0 + side * sk.shoulders * 0.16 * k, y0 + (sk.shoulderY + 16 - GROUND_Y) * k];
    const frame = {
      root: [x, y] as const,
      out: [side * (nearSide ? 128 : 116) * reach, -12 * reach] as const,
      up: [side * 10 * reach, -116 * reach] as const,
      far: !nearSide && front,
    };
    const colour = c.colour('wing', shadeOf(skin, 0.2));
    if (wings === 'skin') skinWing(pen, frame, colour, mix(colour, skin, 0.6));
    else if (wings === 'gauze') {
      gauzeWing(pen, { ...frame, up: [frame.up[0], frame.up[1] * 0.5] }, shadeOf(colour, 0.1));
      gauzeWing(pen, frame, colour);
    } else featherWing(pen, frame, colour, c.colour('wingTip', shadeOf(colour, 0.35)));
  };

  // From the front the wings and what bears the body are behind it.
  if (front) {
    wing(false);
    wing(true);
    drawLower(c, lower, f, place, coat, 'behind');
    if (lower === 'goat') goatLegs(c, f, place, coat);
    second();
    person();
    if (lower === 'goat') woolHem(c, f, place, coat);
    drawLower(c, lower, f, place, coat, 'before');
    head();
  } else {
    if (lower === 'goat') goatLegs(c, f, place, coat);
    second();
    person();
    if (lower === 'goat') woolHem(c, f, place, coat);
    drawLower(c, lower, f, place, coat, 'behind');
    head();
    wing(false);
    wing(true);
  }
  if (c.part('aura', 'none') === 'flame' && front) embers(c, place, sk.crownY);
}

/** A beast's head needs a beast's neck. */
function thickNeck(f: Frame, skin: string): void {
  const { sk, pen } = f;
  pen.on('neck').solid(
    tube(
      [
        [sk.hx, sk.hy + 6 * sk.u],
        [(sk.hx + sk.cx) / 2, sk.shoulderY - 2],
        [sk.cx, sk.shoulderY + 16],
      ],
      [42 * sk.u, 42 * sk.u, 56 * sk.u]
    ),
    skin,
    { shade: 4 }
  );
}

/** Shaggy legs bent backwards at the hock, on cloven hooves. */
function goatLegs(
  c: Clay,
  f: Frame,
  place: (x: number, y: number) => [number, number],
  coat: Coat
): void {
  const { pen, k } = c;
  const { sk } = f;
  const wool = c.colour('hide', shadeOf(coat.hide, 0.5));
  for (const [side, leg] of [
    [1, sk.farLeg],
    [-1, sk.nearLeg],
  ] as const) {
    const tone = side > 0 ? far(wool) : wool;
    const [hx, hy] = leg[0];
    const ground = leg[2][1] + 14;
    const [kx, ky] = [leg[1][0] + side * 3 + 5, leg[1][1] - 8];
    const [ax, ay] = [leg[2][0] - 9 + side * 2, ground - 34];
    const [fx, fy] = [leg[2][0] + 3, ground - 10];
    pen.solid(
      [
        [fx - 9, fy - 2, 1],
        [fx + 8, fy - 3, 1],
        [fx + 14, fy + 11, 1],
        [fx + 3, fy + 10],
        [fx - 10, fy + 11, 1],
      ].map(([x, y, q]) => (q ? [...place(x, y), 1] : place(x, y)) as unknown as Pt),
      shadeOf(coat.horn, 0.65),
      { shade: 1.6 }
    );
    const path = tube(
      [place(hx, hy + 6), place(kx, ky), place(ax, ay), place(fx, fy)],
      [sk.leg * 1.5, sk.leg * 1.22, sk.leg * 0.68, sk.leg * 0.62].map((w) => w * k),
      'blunt'
    );
    pen.solid(path, tone, { shade: 5, inside: (b) => fur(b, path, tone, 5) });
  }
}

/** The wool of the legs, grown up over the waist. */
function woolHem(
  c: Clay,
  { sk }: Frame,
  place: (x: number, y: number) => [number, number],
  coat: Coat
): void {
  const { pen, k, front } = c;
  const wool = c.colour('hide', shadeOf(coat.hide, 0.5));
  const [l, r] = [sk.cx - sk.hips * 0.52, sk.cx + sk.hips * 0.52];
  const hem = [l, l + (r - l) * 0.33, l + (r - l) * 0.66, r].map(
    (x) => place(x, sk.hipY + 7) as [number, number]
  );
  // A belt of it over the edge of the bare waist, and tufts below that.
  pen.solid(comb(front ? hem : hem.reverse(), [20 * k, 28 * k, 22 * k], [0, 1], 0.8), wool, {
    shade: 4,
  });
}

function drawPincers(f: Frame, coat: Coat): void {
  for (const [layer, arm, side] of [
    ['nearHand', f.near, -1],
    ['farGrip', f.far, 1],
  ] as const) {
    const [x, y] = arm.hand;
    const s = f.sk.arm / 26;
    const q = (points: Path): Path =>
      points.map(([a, b, n]) =>
        n ? [x + a * s * side, y + b * s, n] : [x + a * s * side, y + b * s]
      );
    const tone = side > 0 ? far(coat.hide) : coat.hide;
    f.pen.on(layer);
    f.pen.solid(
      q([
        [-14, 0],
        [-20, 24],
        [-10, 50],
        [4, 60, 1],
        [0, 40],
        [2, 22],
        [6, 10],
      ]),
      tone,
      { shade: 4 }
    );
    f.pen.solid(
      q([
        [-2, -10],
        [18, -2],
        [26, 22],
        [18, 50],
        [6, 58, 1],
        [10, 36],
        [4, 18],
        [-12, 8],
      ]),
      lightOf(tone, 0.08),
      { shade: 4 }
    );
  }
}

function drawSpines(f: Frame, colour: string): void {
  const { sk, pen } = f;
  const spike = (layer: string, x: number, y: number, dx: number, dy: number, w = 8) =>
    horn(
      pen.on(layer),
      [
        [x, y],
        [x + dx * 0.55, y + dy * 0.45],
        [x + dx, y + dy],
      ],
      w,
      colour
    );
  for (const [layer, arm, s] of [
    ['farArm', f.far, 1],
    ['nearArm', f.near, -1],
  ] as const) {
    const [sx, sy] = arm.shoulder;
    const [ex, ey] = arm.elbow;
    spike(layer, sx + s * 2, sy - 6, s * 14, -25, 11);
    spike(layer, sx + s * 9, sy + 5, s * 23, -13, 9);
    spike(layer, (sx + ex) / 2 + s * 7, (sy + ey) / 2, s * 17, -7);
    spike(layer, ex + s * 5, ey - 2, s * 21, -4);
    spike(layer, (ex + arm.hand[0]) / 2 + s * 4, (ey + arm.hand[1]) / 2, s * 15, -5, 7);
  }
  for (const [layer, leg, s] of [
    ['farLeg', sk.farLeg, 1],
    ['nearLeg', sk.nearLeg, -1],
  ] as const) {
    spike(layer, leg[1][0] + s * 9, leg[1][1] - 14, s * 16, -7);
    spike(layer, leg[1][0] + s * 8, leg[1][1] + 14, s * 14, -4, 7);
  }
  if (!f.front)
    for (let i = 0; i < 5; i++) spike('skirt', sk.cx, sk.shoulderY + 14 + i * 17, 3, -18, 9);
}

function drawChains(f: Frame): void {
  const { sk, pen } = f;
  const metal = f.colour('metal');
  const chain = (layer: string, a: Pt, b: Pt, bow: number) => {
    const n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9));
    const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
    pen.on(layer);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const [x, y] = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * bow,
      ];
      pen.solid(
        ellipse(x, y, 6.4, i % 2 ? 2.8 : 4.4, turn),
        i % 2 ? shadeOf(metal, 0.3) : lightOf(metal, 0.15),
        { shade: 1.2, line: 1.4 }
      );
      if (!(i % 2)) pen.flat(ellipse(x, y, 2.8, 1.5, turn), INK, 0.75);
    }
  };
  const w = sk.chest * 0.44;
  chain('belt', [sk.cx - w, sk.shoulderY + 14], [sk.cx + w * 0.9, sk.waistY + 6], 6);
  chain('belt', [sk.cx + w, sk.shoulderY + 14], [sk.cx - w * 0.9, sk.waistY + 6], 6);
  chain('belt', [sk.cx - w * 0.86, sk.hipY - 14], [sk.cx + w * 0.86, sk.hipY - 14], 9);
  chain(
    'nearHand',
    [f.near.hand[0] - 7, f.near.hand[1] - 12],
    [f.near.hand[0] + 9, f.near.hand[1] - 9],
    2
  );
  chain('farGrip', f.far.hand, [f.far.hand[0] + 9, sk.kneeY + 26], -8);
}

/** How far off the ground the person is held by what they stand on. */
const LIFT: Readonly<Record<string, number>> = {
  equine: 14,
  feline: -34,
  spider: -8,
  snake: 10,
  fish: 6,
};

/** The frame with the monster's own flesh in place of clothes. */
function dressed(f: Frame, flesh: string, get: Get, skin: string): Frame {
  const bare = get('garb', 'clothed');
  if (bare === 'clothed' && flesh !== 'wrapped') return f;
  const linen = f.colour('outfit');
  const colour = (role: ColourRole): string => {
    if (
      flesh === 'wrapped' &&
      (role === 'outfit' ||
        role === 'under' ||
        role === 'skin' ||
        role === 'trim' ||
        role === 'leather')
    )
      return linen;
    if (bare !== 'clothed' && (role === 'outfit' || role === 'under')) return skin;
    return f.colour(role);
  };
  const look: Look = {
    ...f.look,
    sleeve: 'bare',
    leg: 'trousers',
    foot: 'claws',
    hand: 'bare',
    bracers: false,
  };
  const armour = f.part('armour');
  if (armour !== 'none') look.bracers = f.look.bracers;
  return { ...f, colour, look };
}

function drawFlesh(f: Frame, flesh: string, get: Get, coat: Coat): void {
  const { sk, pen, front } = f;
  const garb = get('garb', 'clothed');
  const skin = f.colour('skin');
  const cloth = coat.mark;
  if (flesh === 'bone') {
    drawBones(f);
    if (garb === 'clothed') findPart('outfit', f.part('outfit'))?.draw?.(f);
  } else {
    drawLimbs(f);
    if (get('arms', 'two') !== 'two') extraArms(f, get('arms', 'two') === 'six' ? 2 : 1);
    if (garb === 'clothed') {
      findPart('outfit', f.part('outfit'))?.draw?.(f);
    } else {
      const chest = torso(sk, 1, sk.crotchY + 2, 15);
      pen.on('torso').solid(chest, skin, { shade: 8 });
      const line = lineOf(skin);
      const { cx } = sk;
      const w = sk.chest * 0.26;
      pen.within(chest, (b) => {
        if (front && garb !== 'plain')
          b.fill(
            [
              [cx - w * 1.2, sk.chestY + 16],
              [cx + 2, sk.chestY + 6],
              [cx + w * 1.6, sk.chestY + 16],
              [cx + w * 1.4, sk.crotchY + 4],
              [cx - w, sk.crotchY + 4],
            ],
            coat.belly,
            0.4
          );
        if (garb === 'scaled') scales(b, chest, skin, 13);
        if (garb === 'furred') fur(b, chest, skin, 5);
        if (get('pattern', 'plain') === 'stripes')
          for (const [i, y] of [0.12, 0.36, 0.6, 0.84].entries())
            for (const side of [-1, 1]) {
              const top = sk.shoulderY + (sk.crotchY - sk.shoulderY) * y;
              b.stroke(
                [
                  [cx + side * sk.chest * 0.62, top],
                  [cx + side * sk.chest * 0.38, top + 5],
                  [cx + side * sk.chest * (i % 2 ? 0.12 : 0.2), top - 1],
                ],
                6,
                shadeOf(skin, 0.68),
                0.85
              );
            }
        if (front && garb !== 'scaled') {
          b.stroke(
            [
              [cx - w * 1.6, sk.chestY + 9],
              [cx - w * 0.5, sk.chestY + 16],
              [cx + 3, sk.chestY + 10],
            ],
            2.6,
            line,
            0.6
          );
          b.stroke(
            [
              [cx + 5, sk.chestY + 10],
              [cx + w, sk.chestY + 16],
              [cx + w * 1.8, sk.chestY + 8],
            ],
            2.6,
            line,
            0.6
          );
          b.stroke(
            [
              [cx + 4, sk.chestY + 12],
              [cx + 3, sk.waistY],
              [cx + 3, sk.hipY],
            ],
            2,
            line,
            0.4
          );
          for (const t of [0.35, 0.7])
            b.stroke(
              [
                [cx - w * 0.8, sk.chestY + (sk.hipY - sk.chestY) * t + 8],
                [cx + 2, sk.chestY + (sk.hipY - sk.chestY) * t + 11],
                [cx + w * 0.9, sk.chestY + (sk.hipY - sk.chestY) * t + 7],
              ],
              1.8,
              line,
              0.35
            );
        }
        if (!front) {
          b.stroke(
            [
              [cx, sk.shoulderY + 6],
              [cx - 1, sk.waistY],
              [cx, sk.hipY + 6],
            ],
            2.6,
            line,
            0.5
          );
          b.stroke(
            [
              [cx - w * 1.5, sk.shoulderY + 22],
              [cx - w * 0.7, sk.chestY + 10],
              [cx - w * 1.4, sk.chestY + 24],
            ],
            2.2,
            line,
            0.45
          );
          b.stroke(
            [
              [cx + w * 1.5, sk.shoulderY + 22],
              [cx + w * 0.7, sk.chestY + 10],
              [cx + w * 1.4, sk.chestY + 24],
            ],
            2.2,
            line,
            0.45
          );
        }
      });
      if (get('loin', 'cloth') === 'cloth') loincloth(f, cloth);
    }
    if (flesh === 'rot' || flesh === 'stitched') drawWounds(f, flesh === 'stitched');
  }
  for (const group of ['armour', 'cloak', 'tail'] as const)
    findPart(group, f.part(group))?.draw?.(f);
}

function loincloth(f: Frame, cloth: string): void {
  const { sk, pen, front } = f;
  const { cx } = sk;
  const w = sk.hips * 0.5;
  const drop = sk.crotchY + (sk.kneeY - sk.crotchY) * 0.62;
  pen.on('skirt').solid(
    [
      [cx - w * 1.04, sk.hipY - 9, 1],
      [cx, sk.hipY - 4],
      [cx + w * 1.04, sk.hipY - 10, 1],
      [cx + w * 0.98, sk.crotchY + 6, 1],
      [cx + w * 0.4, sk.crotchY + 8],
      [cx + w * 0.44, drop - 5, 1],
      [cx + w * 0.12, drop - 14, 1],
      [cx - w * 0.04, drop + 3, 1],
      [cx - w * 0.36, drop - 7, 1],
      [cx - w * 0.4, sk.crotchY + 9],
      [cx - w * 1.02, sk.crotchY + 7, 1],
    ],
    cloth,
    { shade: 5 }
  );
  pen.solid(
    tube(
      [
        [cx - w * 1.06, sk.hipY - 7],
        [cx, sk.hipY - 1],
        [cx + w * 1.06, sk.hipY - 8],
      ],
      [9, 9, 9],
      'blunt'
    ),
    f.colour('leather'),
    { shade: 2 }
  );
  if (front) pen.solid(ellipse(cx + 2, sk.hipY - 1, 6.5, 6), f.colour('metal'), { shade: 1.5 });
}

// ── Bones ───────────────────────────────────────────────────────────────────

function bone(a: Pt, b: Pt, w: number): Path[] {
  const mid: Pt = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.03, (a[1] + b[1]) / 2];
  return [
    tube([a, mid, b], [w * 1.05, w * 0.72, w * 1.05]),
    ellipse(a[0], a[1], w * 0.82, w * 0.72),
    ellipse(b[0], b[1], w * 0.82, w * 0.72),
  ];
}

function drawBones(f: Frame): void {
  const { sk, pen, front } = f;
  const tone = f.colour('skin');
  const line = lineOf(tone);
  const w = Math.max(8, sk.leg * 0.4);
  const { cx } = sk;
  const limb = (layer: string, points: readonly Pt[], width: number, colour: string) => {
    pen.on(layer);
    for (let i = points.length - 2; i >= 0; i--)
      pen.mass(bone(points[i], points[i + 1], width), colour, { shade: 2.4 });
  };
  const hand = (layer: string, [x, y]: Pt, fist: boolean) => {
    pen.on(layer);
    if (fist) {
      pen.solid(ellipse(x, y, 8, 7), tone, { shade: 2.4 });
      for (const d of [-3, 0.6, 4])
        pen.stroke(
          [
            [x - 1, y + d],
            [x + 4, y + d],
            [x + 8, y + d - 0.5],
          ],
          1.3,
          line,
          0.8
        );
      return;
    }
    pen.mass(
      [
        ellipse(x, y, 5.5, 5),
        ...[-4.5, -1, 2.6, 5.4].map((d, i) =>
          tube(
            [
              [x + d * 0.6, y + 2],
              [x + d * 1.1, y + 10 - (i === 3 ? 4 : 0)],
              [x + d * 1.05, y + 17 - (i === 3 ? 6 : 0)],
            ],
            [3.6, 3.2, 2.2]
          )
        ),
      ],
      tone,
      { shade: 1 }
    );
  };
  const near = f.part('main') !== 'none';
  const farFist = f.part('off') !== 'none';
  limb('farLeg', [...sk.farLeg], w, far(tone));
  limb('nearLeg', [...sk.nearLeg], w, tone);
  for (const [layer, ankle, colour] of [
    ['farLeg', sk.farLeg[2], far(tone)],
    ['nearLeg', sk.nearLeg[2], tone],
  ] as const) {
    const [x, y] = ankle;
    pen.on(layer).solid(
      [
        [x - 8, y + 3],
        [x + 4, y + 2],
        [x + (front ? 21 : 9), y + 11],
        [x + (front ? 21 : 8), y + 16],
        [x - 9, y + 16],
      ],
      colour,
      { shade: 2 }
    );
    if (front)
      for (const d of [8, 14])
        pen.stroke(
          [
            [x + d - 5, y + 7],
            [x + d, y + 15],
          ],
          1.4,
          line,
          0.7
        );
  }
  limb('farArm', [f.far.shoulder, f.far.elbow, f.far.hand], w * 0.86, far(tone));
  limb('nearArm', [f.near.shoulder, f.near.elbow, f.near.hand], w * 0.86, tone);
  hand(farFist && front ? 'farHand' : 'farGrip', f.far.hand, farFist);
  hand('nearHand', f.near.hand, near);

  // Spine, pelvis, ribs.
  pen.on('neck').solid(
    tube(
      [
        [sk.hx - 2, sk.chinY - 12],
        [cx + 1, sk.shoulderY + 10],
      ],
      [10, 11],
      'blunt'
    ),
    tone,
    { shade: 2 }
  );
  pen.on('torso');
  pen.solid(
    tube(
      [
        [cx, sk.shoulderY + 4],
        [cx - 1, sk.waistY],
        [cx, sk.hipY],
      ],
      [11, 10, 12],
      'blunt'
    ),
    far(tone),
    { shade: 2 }
  );
  for (let y = sk.waistY - 6; y < sk.hipY; y += 7)
    pen.stroke(
      [
        [cx - 6, y],
        [cx, y + 2],
        [cx + 6, y],
      ],
      1.6,
      line,
      0.8
    );
  const cage: Path = [
    [cx - sk.chest * 0.36, sk.shoulderY + 4],
    [cx + sk.chest * 0.36, sk.shoulderY + 4],
    [cx + sk.chest * 0.47, sk.chestY + 8],
    [cx + sk.chest * 0.4, sk.waistY - 3],
    [cx + 3, sk.waistY - 11, 1],
    [cx - sk.chest * 0.42, sk.waistY - 2],
    [cx - sk.chest * 0.49, sk.chestY + 8],
  ];
  pen.solid(cage, mix(INK, tone, 0.16), { shade: 0 });
  pen.within(cage, (b) => {
    for (let i = 0; i < 5; i++) {
      const y = sk.shoulderY + 8 + i * ((sk.waistY - sk.shoulderY - 4) / 5);
      for (const side of [-1, 1]) {
        const rib = tube(
          [
            [cx + side * 3, y - 2],
            [cx + side * sk.chest * 0.3, y + 1],
            [cx + side * sk.chest * 0.5, y + 8],
          ],
          [6.4, 6.8, 6]
        );
        b.solid(rib, tone, { shade: 1.6, line: 1.2 });
      }
    }
    b.solid(
      tube(
        [
          [cx + 1, sk.shoulderY + 2],
          [cx + 1, sk.waistY - 14],
        ],
        [8, 6]
      ),
      tone,
      { shade: 1.6, line: 1.2 }
    );
  });
  pen.solid(
    tube(
      [
        [cx - sk.shoulders * 0.46, sk.shoulderY + 6],
        [cx, sk.shoulderY + 3],
        [cx + sk.shoulders * 0.42, sk.shoulderY + 5],
      ],
      [7, 6, 7]
    ),
    tone,
    { shade: 1.6 }
  );
  pen.solid(
    [
      [cx - sk.hips * 0.46, sk.hipY - 8],
      [cx - 8, sk.hipY - 3],
      [cx, sk.hipY - 6],
      [cx + 8, sk.hipY - 3],
      [cx + sk.hips * 0.44, sk.hipY - 9],
      [cx + sk.hips * 0.4, sk.crotchY - 1],
      [cx + 8, sk.crotchY + 5],
      [cx, sk.crotchY],
      [cx - 8, sk.crotchY + 5],
      [cx - sk.hips * 0.42, sk.crotchY],
    ],
    tone,
    { shade: 3 }
  );
  for (const side of [-1, 1])
    pen.flat(ellipse(cx + side * sk.hips * 0.22, sk.hipY + 5, 5, 4), mix(INK, tone, 0.2), 0.9);
}

/** A bare skull in place of a face. */
function skull(f: Frame, coat: Coat): void {
  const { pen, hp, h, sk, front } = f;
  const { u } = sk;
  const tone = f.colour('skin');
  const line = lineOf(tone);
  pen.on('head');
  if (!front) {
    pen.solid(
      hp([
        [0, -42],
        [22, -36],
        [35, -18],
        [35, 2],
        [27, 18],
        [12, 28],
        [-8, 28],
        [-26, 22],
        [-35, 8],
        [-36, -10],
        [-30, -28],
        [-17, -39],
      ]),
      tone,
      { shade: 6 * u }
    );
    pen.solid(
      hp([
        [-14, 24],
        [12, 24],
        [10, 37],
        [-10, 37],
      ]),
      tone,
      { shade: 3 * u }
    );
    pen.on('face').stroke(
      hp([
        [8, -34],
        [4, -22],
        [9, -14],
        [5, -5],
      ]),
      1.8 * u,
      line,
      0.7
    );
    return;
  }
  const jaw = hp([
    [-16, 18],
    [-12, 34],
    [2, 42],
    [20, 42],
    [29, 34],
    [31, 20],
    [10, 24],
  ]);
  pen.solid(jaw, shadeOf(tone, 0.1), { shade: 3 * u });
  const crown = hp([
    [-2, -42],
    [18, -38],
    [32, -23],
    [35, -5],
    [33, 9],
    [28, 14],
    [27, 26],
    [12, 29],
    [-4, 27],
    [-9, 18],
    [-24, 14],
    [-33, 2],
    [-34, -16],
    [-22, -35],
  ]);
  pen.solid(crown, tone, { shade: 6 * u });
  pen.on('face');
  const dark = mix(INK, tone, 0.08);
  for (const [x, y, w, hh] of [
    [-3, 2, 10, 10.6],
    [24, 1, 7.6, 9.8],
  ] as const) {
    pen.flat(
      hp([
        [x - w, y - 2],
        [x - w * 0.3, y - hh],
        [x + w * 0.8, y - hh * 0.74],
        [x + w, y + 2],
        [x + w * 0.3, y + hh],
        [x - w * 0.7, y + hh * 0.7],
      ]),
      dark
    );
    const [ex, ey] = h(x + 1, y + 1);
    pen.flat(ellipse(ex, ey, w * 0.66 * u, w * 0.62 * u), coat.eyes, 0.3);
    pen.flat(ellipse(ex, ey, w * 0.32 * u, w * 0.32 * u), coat.eyes);
    pen.flat(ellipse(ex, ey, w * 0.14 * u, w * 0.14 * u), '#fffbe8');
  }
  pen.flat(
    hp([
      [13, 9, 1],
      [18, 18],
      [14.6, 17],
      [10, 18.6],
    ]),
    dark
  );
  pen.stroke(
    hp([
      [-4, 27.4],
      [12, 29.6],
      [27, 26],
    ]),
    2.4 * u,
    line,
    0.95
  );
  for (const x of [0, 5.4, 11, 16.6, 22])
    pen.stroke(
      hp([
        [x, 23],
        [x + 0.4, 34],
      ]),
      1.7 * u,
      line,
      0.75
    );
  pen.stroke(
    hp([
      [-22, -26],
      [-15, -18],
      [-18, -11],
    ]),
    1.6 * u,
    line,
    0.6
  );
}

/** Changes to a person's face: glowing eyes, fangs, a skull, sunken sockets. */
function drawMonsterFace(f: Frame, get: Get, coat: Coat): void {
  const { pen, hp, h, sk, front } = f;
  const { u } = sk;
  const visage = get('visage', 'plain');
  if (visage === 'skull') return skull(f, coat);
  if (!front && visage === 'snakes') snakeHair(f, coat);
  if (!front || f.part('headwear') === 'closedHelm') return;
  pen.on('marks');
  const skin = f.colour('skin');
  if (visage === 'sunken' || visage === 'hollow')
    for (const [x, w] of [
      [-2, 12],
      [25, 9],
    ] as const)
      pen.flat(hp(ellipse(x, 6, w, 11)), shadeOf(skin, 0.62), 0.6);
  pen.on('beard');
  if (visage === 'hollow' || visage === 'glow')
    for (const [x, w] of [
      [-2, 6.4],
      [25, 5],
    ] as const) {
      const [cx, cy] = h(x, 5);
      pen.flat(ellipse(cx, cy, w * 1.9 * u, 9 * u), coat.eyes, 0.25);
      pen.flat(
        hp([
          [x - w, 6],
          [x, 1],
          [x + w, 5],
          [x, 9],
        ]),
        coat.eyes
      );
      pen.flat(ellipse(cx, cy, w * 0.4 * u, 2 * u), '#fffbe8');
    }
  if (visage === 'fanged' || visage === 'sunken')
    teeth(
      pen,
      spot(sk.hx, sk.hy, u),
      visage === 'fanged'
        ? [
            [9, 30, 6],
            [19.6, 29.6, 6],
          ]
        : [
            [7, 30, 5],
            [12, 31, 4],
            [16.6, 31, 4],
            [21, 30, 5],
          ]
    );
  if (visage === 'many') {
    pen.flat(
      hp([
        [-20, -14],
        [28, -16],
        [29, 15],
        [-19, 16],
      ]),
      skin
    );
    for (const [x, y, r] of [
      [-3, 6, 7.5],
      [19, 5, 6.4],
      [-13, -7, 4.4],
      [4, -11, 4.8],
      [18, -11, 4],
      [28, -8, 3],
    ]) {
      const [cx, cy] = h(x, y);
      pen.solid(ellipse(cx, cy, r * u, r * u), coat.eyes, { shade: 1.4, light: 0.8 });
      pen.flat(ellipse(cx - r * 0.3 * u, cy - r * 0.35 * u, r * 0.26 * u, r * 0.26 * u), '#ffffff');
    }
  }
  if (visage === 'snakes') snakeHair(f, coat);
}

function snakeHair(f: Frame, coat: Coat): void {
  const { pen, hp, sk, front } = f;
  pen.on('hat');
  if (!front)
    pen.solid(
      hp([
        [0, -43],
        [23, -36],
        [36, -18],
        [35, 4],
        [24, 18],
        [2, 22],
        [-22, 18],
        [-36, 4],
        [-33, -22],
        [-19, -38],
      ]),
      shadeOf(coat.mark, 0.25),
      { shade: 5 * sk.u, inside: (b) => scales(b, hp(ellipse(0, -8, 40, 40)), coat.mark, 9) }
    );
  for (const [i, line] of (
    [
      [
        [-24, -26],
        [-46, -34],
        [-54, -14],
        [-66, -20],
      ],
      [
        [-16, -36],
        [-34, -58],
        [-24, -70],
        [-38, -80],
      ],
      [
        [2, -40],
        [-2, -62],
        [12, -72],
        [6, -88],
      ],
      [
        [18, -36],
        [32, -54],
        [26, -68],
        [42, -76],
      ],
      [
        [30, -24],
        [50, -30],
        [50, -46],
        [62, -44],
      ],
      [
        [-32, -8],
        [-50, 0],
        [-46, 18],
        [-58, 26],
      ],
      // From behind the whole scalp is seen, and more of them hang from it.
      ...(front
        ? []
        : ([
            [
              [-14, -22],
              [-24, -6],
              [-14, 12],
              [-24, 30],
            ],
            [
              [16, -22],
              [26, -4],
              [16, 14],
              [24, 34],
            ],
            [
              [0, -28],
              [8, -8],
              [-4, 12],
              [4, 36],
            ],
          ] as Path[])),
    ] as Path[]
  ).entries()) {
    pen.solid(
      tube(
        hp(line),
        [13, 11, 10, 10].map((w) => w * sk.u)
      ),
      i % 2 ? coat.mark : lightOf(coat.mark, 0.14),
      { shade: 2.4 }
    );
    const [x, y] = hp(line)[3];
    pen.solid(ellipse(x, y, 7 * sk.u, 5.4 * sk.u), lightOf(coat.mark, 0.1), { shade: 1.6 });
    pen.flat(ellipse(x + 1.6, y - 1.4, 1.6, 1.6), '#f0c63c');
  }
}

function drawBandages(f: Frame): void {
  const { sk, pen, front } = f;
  const linen = f.colour('skin');
  const line = shadeOf(linen, 0.6);
  const wind = (layer: string, x: number, from: number, to: number, w: number, seed: number) => {
    pen.on(layer);
    for (let y = from, i = seed; y < to; y += 8.5, i++) {
      const lean = (jitter(i) - 0.5) * 9;
      pen.stroke(
        [
          [x - w, y - lean],
          [x, y + 2.4],
          [x + w, y + lean],
        ],
        2,
        line,
        0.75
      );
    }
  };
  const along = (layer: string, a: Pt, b: Pt, w: number, seed: number) => {
    pen.on(layer);
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8.5));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const lean = (jitter(i + seed) - 0.5) * 6;
      pen.stroke(
        [
          [x - w, y - lean - 1],
          [x, y + 2],
          [x + w, y + lean - 1],
        ],
        1.9,
        line,
        0.75
      );
    }
  };
  wind('torso', sk.cx, sk.shoulderY + 14, sk.crotchY - 2, sk.waist * 0.5, 3);
  for (const [layer, limb, w] of [
    ['nearArm', f.near, sk.arm * 0.46],
    ['farArm', f.far, sk.arm * 0.46],
  ] as Array<[string, Arm, number]>) {
    along(layer, limb.shoulder, limb.elbow, w, 5);
    along(layer, limb.elbow, limb.hand, w * 0.8, 9);
  }
  for (const [layer, leg] of [
    ['nearLeg', sk.nearLeg],
    ['farLeg', sk.farLeg],
  ] as const) {
    along(layer, leg[0], leg[1], sk.leg * 0.5, 2);
    along(layer, leg[1], leg[2], sk.leg * 0.4, 7);
  }
  // Loose ends.
  pen
    .on('nearArm')
    .solid(
      tube(
        [
          f.near.elbow,
          [f.near.elbow[0] - 14, f.near.elbow[1] + 18],
          [f.near.elbow[0] - 9, f.near.elbow[1] + 40],
        ],
        [8, 7, 4],
        'blunt'
      ),
      linen,
      { shade: 1.4 }
    );
  pen.on('belt').solid(
    tube(
      [
        [sk.cx + 14, sk.hipY],
        [sk.cx + 24, sk.crotchY + 24],
        [sk.cx + 18, sk.crotchY + 52],
      ],
      [10, 8, 5],
      'blunt'
    ),
    linen,
    { shade: 1.6 }
  );
  // The head: bands over the face, leaving one eye's light.
  pen.on('hair');
  const { hp, u } = { hp: f.hp, u: sk.u };
  if (front) {
    pen.flat(
      hp([
        [-34, -8],
        [34, -10],
        [36, 14],
        [-28, 16],
      ]),
      linen
    );
    pen.flat(
      hp([
        [-14, -2],
        [32, -4],
        [33, 9],
        [-12, 11],
      ]),
      mix(INK, linen, 0.18)
    );
    for (const [x, w] of [
      [-1, 5.6],
      [24, 4.6],
    ] as const) {
      const [cx, cy] = f.h(x, 4);
      pen.flat(ellipse(cx, cy, w * 2 * u, 8 * u), f.colour('eyes'), 0.3);
      pen.flat(ellipse(cx, cy, w * u, 4 * u), f.colour('eyes'));
      pen.flat(ellipse(cx, cy, w * 0.45 * u, 1.8 * u), '#fffbe8');
    }
    pen.flat(
      hp([
        [-26, 17],
        [30, 16],
        [27, 34],
        [8, 43],
        [-14, 34],
      ]),
      linen
    );
  }
  pen.within(
    hp([
      [-2, -42],
      [20, -37],
      [33, -21],
      [35, 7],
      [25, 33],
      [6, 42],
      [-23, 28],
      [-35, -3],
      [-21, -36],
    ]),
    (b) => {
      for (const [a, z] of [
        [-34, -26],
        [-26, -30],
        [-17, -14],
        [-9, -20],
        [18, 14],
        [25, 28],
        [34, 30],
      ])
        b.stroke(
          hp([
            [-38, a],
            [0, (a + z) / 2 + 4],
            [38, z],
          ]),
          2.2 * u,
          line,
          0.8
        );
    }
  );
}

/** Missing flesh on the dead, stitches on the assembled. */
function drawWounds(f: Frame, stitched: boolean): void {
  const { sk, pen } = f;
  const skin = f.colour('skin');
  const raw = stitched ? lineOf(skin) : mix(skin, '#6b2534', 0.62);
  const spots: Array<[string, number, number, number]> = [
    [
      'nearArm',
      (f.near.shoulder[0] + f.near.elbow[0]) / 2,
      (f.near.shoulder[1] + f.near.elbow[1]) / 2 + 8,
      5,
    ],
    ['farArm', f.far.elbow[0], f.far.elbow[1] + 8, 4.5],
    ['marks', sk.hx - 20 * sk.u, sk.hy - 14 * sk.u, 7],
    ['marks', sk.hx + 27 * sk.u, sk.hy + 20 * sk.u, 5],
    ['skirt', sk.cx - sk.chest * 0.2, sk.chestY + 12, 8],
  ];
  for (const [layer, x, y, r] of spots) {
    pen.on(layer);
    if (stitched) {
      pen.stroke(
        [
          [x - r * 1.7, y - 5],
          [x, y + 1],
          [x + r * 1.7, y - 3],
        ],
        2.4,
        raw,
        0.95
      );
      for (const d of [-1, 0, 1])
        pen.stroke(
          [
            [x + d * r, y - 6],
            [x + d * r + 1, y + 5],
          ],
          1.7,
          raw,
          0.9
        );
    } else {
      pen.flat(ellipse(x, y, r, r * 0.74, 0.5), raw, 0.95);
      pen.flat(ellipse(x + 1, y + 1, r * 0.55, r * 0.36, 0.5), shadeOf(raw, 0.5), 0.9);
    }
  }
}

function drawClaws(f: Frame, colour: string): void {
  const { pen, sk } = f;
  const reach = Math.max(10, sk.arm * 0.7);
  if (f.part('main') === 'none')
    for (const d of [-5, 0, 5])
      horn(
        pen.on('nearHand'),
        [
          [f.near.hand[0] + d, f.near.hand[1] + 10],
          [f.near.hand[0] + d * 1.3, f.near.hand[1] + 12 + reach * 0.5],
          [f.near.hand[0] + d * 1.2 + 3, f.near.hand[1] + 12 + reach],
        ],
        5,
        colour
      );
  if (f.part('off') === 'none')
    for (const d of [-5, 0, 5])
      horn(
        pen.on('farGrip'),
        [
          [f.far.hand[0] + d, f.far.hand[1] + 10],
          [f.far.hand[0] + d * 1.3, f.far.hand[1] + 12 + reach * 0.5],
          [f.far.hand[0] + d * 1.2 + 3, f.far.hand[1] + 12 + reach],
        ],
        5,
        colour
      );
}

/** Second and third pairs of arms, below the first. */
function extraArms(f: Frame, pairs: number): void {
  const { sk, pen, front } = f;
  const skin = f.colour('skin');
  const w = sk.arm;
  for (let i = 0; i < pairs; i++) {
    const y = sk.chestY + 4 + i * 20;
    for (const side of [-1, 1] as const) {
      const near = side < 0;
      const shoulder: Pt = [sk.cx + side * sk.chest * 0.44, y];
      const elbow: Pt = [shoulder[0] + side * (26 + i * 5), y + (i ? 34 : 16)];
      const wrist: Pt = [elbow[0] + side * (i ? 14 : 24), elbow[1] + (i ? 30 : -18)];
      pen
        .on(near ? 'farArm' : 'farArm')
        .solid(tube([shoulder, elbow, wrist], [w, w * 0.9, w * 0.66]), near ? skin : far(skin), {
          shade: 4,
        });
      if (i === 0 && front && f.part('main') !== 'none') {
        const [x, yy] = wrist;
        pen.solid(
          [
            [x - 3, yy, 1],
            [x - 4 + side * 8, yy - 56],
            [x + side * 17, yy - 74, 1],
            [x + 3 + side * 9, yy - 50],
            [x + 3, yy, 1],
          ],
          lightOf(f.colour('metal'), 0.25),
          { shade: 2 }
        );
        pen.solid(
          tube(
            [
              [x - 9, yy - 5],
              [x + 9, yy - 5],
            ],
            [6, 6]
          ),
          f.colour('trim'),
          { shade: 1 }
        );
      }
      pen.solid(ellipse(wrist[0], wrist[1], w * 0.46, w * 0.42), near ? skin : far(skin), {
        shade: 2,
      });
    }
  }
}

// ── What a body stands on instead of legs ───────────────────────────────────

function drawLower(
  c: Clay,
  kind: string,
  f: Frame,
  place: (x: number, y: number) => [number, number],
  coat: Coat,
  when: 'behind' | 'before'
): void {
  const { pen, k, front } = c;
  const { sk } = f;
  const hide = c.colour('hide', coat.hide);
  if (kind === 'equine' || kind === 'feline') {
    if (when === 'behind') {
      const body = c.with(
        { frame: kind, head: 'none', tail: kind === 'equine' ? 'horse' : 'tuft' },
        { belly: c.colour('belly', lightOf(hide, 0.35)) },
        kind === 'equine' ? 0.98 : 1
      );
      drawQuadruped(body, true);
    }
    return;
  }
  if (kind === 'spider') {
    if (when === 'behind') drawSpiderBody(c, 0.98);
    return;
  }
  // Smoke is drawn over the waist it rises to, whichever side is seen.
  if ((when === 'before') !== (kind === 'wisp' && front)) return;
  const hip = place(sk.cx, sk.hipY + 2);
  const at = (x: number, y: number): Pt => [hip[0] + x * k, c.oy + y * k];
  const w = sk.hips * 1.12 * k;
  if (kind === 'snake') {
    // One coil on the ground and the tip coming round it.
    drawSerpent(
      c.with(
        { head: 'coils', girth: '92', pattern: 'none', wings: 'none', tail: 'plain' },
        { hide },
        1
      )
    );
    const rise = tube(
      [[hip[0], hip[1] - 8 * k], [hip[0] - 6 * k, (hip[1] + c.oy) / 2 - 20 * k], at(-24, -34)],
      [w * 0.98, w * 1.02, w * 1.02]
    );
    pen.solid(rise, hide, { shade: 8, inside: (b) => scales(b, rise, hide, 13 * k) });
    if (front) {
      const plate = tube(
        [
          [hip[0] + 5 * k, hip[1] - 10 * k],
          [hip[0] + 2 * k, (hip[1] + c.oy) / 2 - 12 * k],
          at(-18, -30),
        ],
        [w * 0.46, w * 0.46, w * 0.3]
      );
      pen.within(rise, (b) => {
        b.fill(plate, coat.belly);
        for (let y = hip[1]; y < c.oy - 24 * k; y += 9 * k)
          b.stroke(
            [
              [hip[0] - 26 * k, y],
              [hip[0], y + 4 * k],
              [hip[0] + 28 * k, y - 2 * k],
            ],
            1.6 * k,
            lineOf(coat.belly),
            0.5
          );
      });
    }
    return;
  }
  if (kind === 'fish') {
    const path = tube(
      [
        [hip[0], hip[1] - 8 * k],
        [hip[0] - 8 * k, c.oy - 58 * k],
        at(-6, -16),
        at(40, -6),
        at(74, -26),
      ],
      [w * 0.98, w * 0.92, w * 0.72, w * 0.42, w * 0.18]
    );
    const fin: Path = [
      at(70, -20),
      [...at(88, 2), 1] as unknown as Pt,
      at(98, -20),
      [...at(124, -36), 1] as unknown as Pt,
      at(100, -46),
      [...at(92, -76), 1] as unknown as Pt,
      at(76, -46),
    ];
    pen.solid(fin, coat.mark, { shade: 4 });
    pen.solid(path, hide, { shade: 8, inside: (b) => scales(b, path, hide, 12 * k) });
    return;
  }
  if (kind === 'wisp') {
    const path: Path = [
      [hip[0] - w * 0.62, hip[1] - 6 * k],
      [hip[0] + w * 0.6, hip[1] - 7 * k],
      [hip[0] + w * 0.75, hip[1] + 40 * k],
      [hip[0] + w * 0.2, c.oy - 26 * k],
      [hip[0] + w * 0.5, c.oy - 6 * k],
      [hip[0] - w * 0.2, c.oy + 2 * k, 1],
      [hip[0] - w * 0.4, c.oy - 34 * k],
      [hip[0] - w * 0.85, hip[1] + 42 * k],
    ];
    pen.solid(path, hide, { shade: 9, alpha: 0.95 });
    pen.within(path, (b) => {
      for (const [y, s] of [
        [20, 1],
        [42, 0.9],
        [66, 0.6],
      ] as const)
        b.stroke(
          [
            [hip[0] - w * 0.8 * s, hip[1] + y * k],
            [hip[0], hip[1] + (y + 12) * k],
            [hip[0] + w * 0.8 * s, hip[1] + (y - 6) * k],
          ],
          5 * k,
          lightOf(hide, 0.55),
          0.7
        );
    });
  }
}

function embers(c: Clay, place: (x: number, y: number) => [number, number], crown: number): void {
  const [x, y] = place(MIDDLE, crown);
  for (const [dx, dy, r] of [
    [-62, 40, 3.4],
    [58, 18, 3],
    [74, 80, 2.6],
    [-78, 96, 2.8],
    [40, -22, 2.4],
    [-34, -20, 2.8],
  ])
    c.pen.flat(ellipse(x + dx * c.k, y + dy * c.k, r * c.k, r * 1.3 * c.k), '#ffb13d', 0.95);
}
