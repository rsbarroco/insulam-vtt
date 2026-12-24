// ============================================
// A person in a pose
//
// Takes the standing body of skeleton.ts and moves its joints: legs that step,
// arms that reach where the pose wants the hands, a back that leans. Clothes
// and armour are drawn on the joints as ever and need to know nothing of it.
//
// Hands are placed along two directions, forwards (the way the figure looks,
// so to the right from the front and to the left from behind, before the back
// is flipped) and up, in lengths of the arm. A weapon's lean is an angle from
// upright, forwards.
// ============================================

import type { Pt, Warp } from '../pen';
import { drive, held, STILL, TAU, through, type Pose } from '../motion';
import type { Skeleton } from '../skeleton';
import type { Arm } from './frame';

/** What a weapon is swung, pushed, drawn or thrown as. */
export type Handling = 'blade' | 'point' | 'pole' | 'bow' | 'gun' | 'fist' | 'light' | 'focus';

const HANDLING: Readonly<Record<string, Handling>> = {
  none: 'fist',
  dagger: 'light',
  dart: 'light',
  sling: 'light',
  rapier: 'point',
  spear: 'pole',
  javelin: 'pole',
  pike: 'pole',
  lance: 'pole',
  trident: 'pole',
  wand: 'focus',
  staff: 'focus',
  crook: 'focus',
  shortbow: 'bow',
  longbow: 'bow',
  handCrossbow: 'gun',
  lightCrossbow: 'gun',
  heavyCrossbow: 'gun',
  blowgun: 'gun',
  musket: 'gun',
  pistol: 'gun',
};
export const handlingOf = (main: string): Handling => HANDLING[main] ?? 'blade';

/** Where the other hand closes on a thing held with both, in the thing's own units: below the first hand, or above. */
const SECOND_GRIP: Readonly<Record<string, number>> = {
  greatsword: 17,
  greataxe: 26,
  greatclub: 20,
  maul: 26,
  pike: -30,
  halberd: -30,
  glaive: -30,
  spear: -28,
  trident: -28,
  quarterstaff: -30,
  lightCrossbow: -20,
  heavyCrossbow: -26,
  musket: -30,
};

/** Of those, the ones carried upright beside the body and so held across it with two hands. */
const SHAFTS = new Set(['pike', 'halberd', 'glaive', 'spear', 'trident', 'quarterstaff']);

export interface Posed {
  sk: Skeleton;
  near: Arm;
  far: Arm;
  /** The lean of what each hand holds, added to by the pose. */
  mainLean: number;
  offLean: number;
  /** Both hands are on the main thing. */
  crossed: boolean;
  /** How far a bow's string is drawn back, 0 to 1; null when nothing is on it. */
  pull: number | null;
  /** The bow is aimed, and so held with its string towards the archer. */
  aimed: boolean;
  /** The hand has let go of what it held, thrown. */
  thrown: boolean;
  /** How far below the hand the ground is as it stands, which a pole's length is measured by. */
  poleFoot: number;
  /** Bends a layer of the drawing: the back's lean, cloth that lags behind. */
  bend: (layer: string) => Warp | null;
  /** The bend of the head and shoulders, for what is put on them elsewhere. */
  upper: Warp;
}

interface Given {
  sk: Skeleton;
  near: Arm;
  far: Arm;
  main: string;
  off: string;
  mainLean: number;
  offLean: number;
  gear: number;
  front: boolean;
  pose: Pose | undefined;
}

const LEGS = new Set(['farLeg', 'nearLeg']);
const HEMS = new Set(['skirt', 'coat', 'coatBack', 'armourSkirt', 'tabard', 'sash', 'loin']);
const CLOAKS = new Set(['cloakBack', 'tail']);

const distance = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The elbow of an arm from `shoulder` to `hand`, bent to the side `out` points to. */
function elbowOf(shoulder: Pt, hand: Pt, upper: number, lower: number, out: 1 | -1): Pt {
  const reach = Math.max(1, distance(shoulder, hand));
  const [dx, dy] = [(hand[0] - shoulder[0]) / reach, (hand[1] - shoulder[1]) / reach];
  const along = Math.min(reach, (reach * reach + upper * upper - lower * lower) / (2 * reach));
  const aside = Math.sqrt(Math.max(0, upper * upper - along * along));
  return [shoulder[0] + dx * along - dy * aside * out, shoulder[1] + dy * along + dx * aside * out];
}

export function posed(given: Given): Posed {
  const { front, main, off, gear } = given;
  const pose = given.pose ?? STILL;
  const way = front ? 1 : -1;
  const { k } = given.sk;
  const L = 71 * k;
  const handling = handlingOf(main);
  const both = off === 'none' && main in SECOND_GRIP;
  /** Forwards on the drawing, for one unit forwards. */
  const ahead: Pt = [0.95 * way, front ? 0.24 : -0.3];
  const { act, t, lie, prop, flinch, breath, step } = pose;
  const cycle = step === null ? 0 : step * TAU;
  const walking = step !== null;
  const limp = Math.min(1, lie) * (1 - prop);
  const blow = act === 'strike' ? drive(t) : 0;
  const lunge = Math.max(0, blow);
  const windup = Math.max(0, -blow);
  const casting = act === 'cast' ? held(t, 0.4, 0.66) : 0;
  const release =
    act === 'cast'
      ? through(
          [
            [0.36, 0],
            [0.5, 1],
            [0.68, 1],
            [1, 0],
          ],
          t
        )
      : 0;
  const aim = act === 'shoot' ? held(t, 0.3, 0.74) : 0;

  // ── The body ──────────────────────────────────────────────────────────────
  const buckle = lie > 0 && lie < 1 ? Math.sin(Math.min(1, lie) * Math.PI) * 16 * k : 0;
  const sink =
    (walking ? Math.abs(Math.sin(cycle)) * 3.4 : 0) +
    lunge * 7 * k +
    windup * 3 * k +
    flinch * 6 * k +
    buckle -
    breath * 0.5;
  const swell = breath * (1.7 + prop);
  const shift = (lunge * 13 - windup * 6 - flinch * 9) * k;
  const [mx, my] = [shift * ahead[0], sink + shift * ahead[1]];
  const lower = <T extends Pt>([x, y]: T): Pt => [x + mx, y + my];
  const raised = <T extends Pt>([x, y]: T): Pt => [x + mx, y + my - swell];
  const was = given.sk;

  const hipSwing = walking ? Math.sin(cycle) * 4.5 : 0;
  const leg = (bones: Skeleton['nearLeg'], near: boolean): Skeleton['nearLeg'] => {
    const [hip, knee, ankle] = bones;
    let along = 0;
    let lift = 0;
    let bent = sink * 0.8;
    let spread = 0;
    if (walking) {
      const at = cycle + (near ? 0 : Math.PI);
      along = Math.sin(at) * 25 * k;
      lift = Math.max(0, Math.cos(at)) * 15 * k;
      bent += 5 + Math.max(0, Math.cos(at + 0.5)) * 15 * k;
    }
    // The foot in front steps into a blow, the other holds the ground.
    const fore = near !== front;
    if (act) {
      const wide = lunge * 24 + windup * 7 + aim * 12 + casting * 9;
      along += (fore ? wide : -wide * 0.42) * k;
      lift += fore ? Math.max(0, blow) * (1 - Math.max(0, blow)) * 18 * k : 0;
    }
    if (flinch) along += (fore ? -4 : -12) * flinch * k;
    if (lie > 0) {
      spread = (near ? -7 : 8) * limp * k;
      // On its back with a knee up, when it is only prone.
      bent += (near ? 7 * limp + 34 * prop * lie : 3 * lie) * k;
      lift += near ? 26 * prop * lie * k : 0;
    }
    const foot: Pt = [
      ankle[0] + along * ahead[0] + spread,
      ankle[1] + along * ahead[1] * 0.8 - lift,
    ];
    const top = lower(hip);
    const middle: Pt = [
      (top[0] + foot[0]) / 2 + (knee[0] - (hip[0] + ankle[0]) / 2) + bent * 0.62 * way,
      top[1] + (foot[1] - top[1]) * ((knee[1] - hip[1]) / (ankle[1] - hip[1])) + bent * 0.12,
    ];
    return [top, middle, foot];
  };

  const sk: Skeleton = {
    ...was,
    cx: was.cx + mx,
    hx: was.hx + mx,
    hy: was.hy + my - swell * 1.15,
    crownY: was.crownY + my - swell * 1.15,
    chinY: was.chinY + my - swell * 1.15,
    shoulderY: was.shoulderY + my - swell,
    chestY: was.chestY + my - swell * 0.8,
    waistY: was.waistY + my,
    hipY: was.hipY + my,
    crotchY: was.crotchY + my,
    chest: was.chest * (1 + breath * 0.012),
    nearShoulder: raised(was.nearShoulder),
    farShoulder: raised(was.farShoulder),
    nearLeg: leg(was.nearLeg, true),
    farLeg: leg(was.farLeg, false),
  };

  // ── The arms ──────────────────────────────────────────────────────────────
  /** A point `f` arm's lengths forwards and `u` up from a shoulder. */
  const from = (shoulder: Pt, f: number, u: number): Pt => [
    shoulder[0] + ahead[0] * f * L,
    shoulder[1] + ahead[1] * f * L - u * L,
  ];
  const middle: Pt = [
    (sk.nearShoulder[0] + sk.farShoulder[0]) / 2,
    (sk.nearShoulder[1] + sk.farShoulder[1]) / 2,
  ];
  let nearHand = raised(given.near.hand);
  let farHand = raised(given.far.hand);
  let mainLean = given.mainLean;
  let offLean = given.offLean;
  const poleFoot = 366 - given.near.hand[1];

  // Both hands on it: held before the body, where the other hand can reach.
  if (both) {
    const shaft = SHAFTS.has(main);
    nearHand = [sk.cx - (shaft ? 33 : 21) * k, sk.shoulderY + (shaft ? 60 : 57) * k];
    mainLean = shaft ? -0.16 : handling === 'gun' ? -0.62 : -0.5;
  }
  const rest = { near: nearHand, far: farHand, lean: mainLean };

  /** Leads the main hand and what it holds through a movement of [when, forwards, up, lean]. */
  const lead = (
    keys: ReadonlyArray<readonly [at: number, f: number, u: number, lean: number]>,
    home: Pt = both ? middle : sk.nearShoulder
  ): void => {
    const at = (n: 1 | 2 | 3, first: number) =>
      through([[0, first], ...keys.map((key) => [key[0], key[n]] as const), [1, first]], t);
    const f0 = (rest.near[0] - home[0]) / (ahead[0] * L);
    const u0 = (home[1] + ahead[1] * f0 * L - rest.near[1]) / L;
    nearHand = from(home, at(1, f0), at(2, u0));
    mainLean = at(3, rest.lean * way) * way;
  };

  let pull: number | null = null;
  let thrown = false;
  let farSet = false;
  const reachFar = (f: number, u: number, share: number, home: Pt = sk.farShoulder): void => {
    const to = from(home, f, u);
    farHand = [
      rest.far[0] + (to[0] - rest.far[0]) * share,
      rest.far[1] + (to[1] - rest.far[1]) * share,
    ];
    farSet = true;
  };

  if (act === 'strike') {
    if (handling === 'pole' || handling === 'point')
      lead([
        [0.28, -0.5, both ? -0.45 : -0.12, 1.72],
        [0.42, 0.1, both ? -0.36 : 0, 1.76],
        [0.5, both ? 0.62 : 1.02, both ? -0.3 : 0.1, 1.76],
        [0.66, both ? 0.55 : 0.96, both ? -0.32 : 0.06, 1.8],
      ]);
    else if (handling === 'fist')
      lead([
        [0.28, -0.42, -0.2, 0],
        [0.5, 1.04, 0.06, 0],
        [0.62, 0.98, 0.02, 0],
      ]);
    else if (both)
      lead([
        [0.28, -0.42, 0.42, -0.95],
        [0.42, 0.3, 0.62, 0.45],
        [0.5, 0.86, 0.02, 1.62],
        [0.64, 0.72, -0.42, 2.3],
        [0.76, 0.5, -0.5, 2.1],
      ]);
    else
      lead([
        [0.28, -0.5, 0.72, -0.85],
        [0.42, 0.3, 0.92, 0.35],
        [0.5, 0.98, 0.2, 1.62],
        [0.64, 0.84, -0.42, 2.42],
        [0.76, 0.5, -0.6, 1.9],
      ]);
    if (!both) reachFar(-0.2, -0.72, Math.max(windup, lunge) * 0.6);
  }
  if (act === 'shoot') {
    if (handling === 'bow') {
      lead([
        [0.3, front ? 1.12 : 0.95, 0.16, 0.24],
        [0.76, front ? 1.12 : 0.95, 0.14, 0.24],
      ]);
      pull =
        t < 0.6
          ? through(
              [
                [0.24, 0],
                [0.5, 1],
              ],
              t
            )
          : null;
    } else if (handling === 'gun') {
      const kick = through(
        [
          [0.58, 0],
          [0.63, 1],
          [0.8, 0],
        ],
        t
      );
      lead([
        [0.3, both ? 0.3 : 0.86, both ? -0.16 : 0.16, 1.66],
        [0.58, both ? 0.3 : 0.86, both ? -0.16 : 0.16, 1.66],
        [0.76, both ? 0.3 : 0.86, both ? -0.16 : 0.16, 1.62],
      ]);
      mainLean -= kick * 0.22 * way;
      nearHand = [nearHand[0] - ahead[0] * kick * 7, nearHand[1] - kick * 3];
    } else {
      // Anything else that is sent through the air is thrown.
      const tip = handling === 'pole' ? 1.5 : 0.5;
      lead([
        [0.32, -0.55, 0.66, tip - 0.3],
        [0.46, -0.3, 0.84, tip],
        [0.6, 0.88, 0.5, tip + 0.7],
        [0.74, 0.7, -0.32, tip + 1],
      ]);
      thrown = t >= 0.6 && t < 0.88 && handling !== 'fist' && main !== 'sling';
      reachFar(0.72, 0.12, t < 0.5 ? aim : aim * 0.3);
    }
  }
  if (act === 'cast') {
    if (handling === 'focus')
      lead([
        [0.4, 0.05, 0.38, -0.06],
        [0.54, 0.5, 0.3, 0.42],
        [0.68, 0.48, 0.28, 0.4],
      ]);
    else if (handling === 'fist')
      lead([
        [0.4, 0.12, 0.62, 0],
        [0.52, 0.9, 0.22, 0],
        [0.68, 0.86, 0.2, 0],
      ]);
    else if (!both) nearHand = [rest.near[0] - ahead[0] * casting * 8, rest.near[1] - casting * 6];
    if (!both || handling !== 'pole') {
      const up = from(sk.farShoulder, 0.34, 0.72);
      const out = from(sk.farShoulder, 0.86, 0.3);
      const to: Pt = [up[0] + (out[0] - up[0]) * release, up[1] + (out[1] - up[1]) * release];
      farHand = [
        rest.far[0] + (to[0] - rest.far[0]) * casting,
        rest.far[1] + (to[1] - rest.far[1]) * casting,
      ];
      farSet = true;
    }
  }
  if (walking) {
    const loose = handling === 'pole' || handling === 'bow' || handling === 'focus' ? 5 : 13;
    const swing = Math.sin(cycle) * k;
    nearHand = [
      nearHand[0] - ahead[0] * swing * loose,
      nearHand[1] - Math.abs(swing) * loose * 0.25,
    ];
    const other = off === 'none' ? 14 : 5;
    farHand = [farHand[0] + ahead[0] * swing * other, farHand[1] - Math.abs(swing) * other * 0.25];
    mainLean += Math.sin(cycle) * (loose > 5 ? 0.05 : 0.02) * way;
  }
  if (flinch) {
    nearHand = [nearHand[0] - 9 * flinch * k, nearHand[1] - 13 * flinch * k];
    farHand = [farHand[0] + 9 * flinch * k, farHand[1] - 15 * flinch * k];
    mainLean -= 0.16 * flinch;
  }
  if (lie > 0) {
    const down = Math.min(1, lie);
    const lay = (shoulder: Pt, hand: Pt, x: number, y: number): Pt => [
      hand[0] + (shoulder[0] + x * L - hand[0]) * down,
      hand[1] + (shoulder[1] + y * L - hand[1]) * down,
    ];
    nearHand = lay(sk.nearShoulder, nearHand, -0.62 + prop * 0.2, 0.62 - prop * 0.05);
    farHand = lay(sk.farShoulder, farHand, 0.56 - prop * 0.26, 0.66 - prop * 0.2);
    farSet = true;
    mainLean += (-1.05 - mainLean) * down;
    offLean += (0.9 - offLean) * down;
  }

  const crossed = both && lie === 0 && !(act === 'cast' && handling === 'pole' && farSet);
  if (crossed && !thrown && !(act === 'shoot' && handling !== 'gun') && act !== 'cast') {
    const grip = SECOND_GRIP[main] * gear;
    farHand = [nearHand[0] - Math.sin(mainLean) * grip, nearHand[1] + Math.cos(mainLean) * grip];
  }
  const drawing = pull !== null;
  if (drawing) {
    // On the string, at the cheek when it is full drawn.
    const back = ((main === 'longbow' ? 24 : 16) + (pull ?? 0) * 40) * gear;
    farHand = [nearHand[0] - ahead[0] * back, nearHand[1] - ahead[1] * back];
  }

  const limbs = (arm: Arm, shoulder: Pt, hand: Pt, out: 1 | -1): Arm => {
    const upper = distance(arm.shoulder, arm.elbow);
    const lower2 = distance(arm.elbow, arm.hand);
    return { shoulder, elbow: elbowOf(shoulder, hand, upper, lower2, out), hand };
  };
  const moving = both || act !== null || lie > 0 || farSet;
  const keep = (arm: Arm, shoulder: Pt, hand: Pt): Arm => ({
    shoulder,
    elbow: [
      arm.elbow[0] + (shoulder[0] - arm.shoulder[0] + hand[0] - arm.hand[0]) / 2,
      arm.elbow[1] + (shoulder[1] - arm.shoulder[1] + hand[1] - arm.hand[1]) / 2,
    ],
    hand,
  });
  const near = moving
    ? limbs(given.near, sk.nearShoulder, nearHand, 1)
    : keep(given.near, sk.nearShoulder, nearHand);
  const far = moving
    ? limbs(given.far, sk.farShoulder, farHand, -1)
    : keep(given.far, sk.farShoulder, farHand);

  // ── The back ──────────────────────────────────────────────────────────────
  const lean =
    way *
      (lunge * 0.24 -
        windup * 0.13 -
        flinch * 0.24 +
        (walking ? 0.05 : 0) -
        aim * 0.05 +
        release * 0.12 -
        (casting - release) * 0.09) +
    (lie > 0 ? 0.42 * prop * Math.min(1, lie) : 0);
  const pivot: Pt = [sk.cx, sk.hipY];
  const spine = Math.max(1, sk.hipY - sk.shoulderY);
  const twist = (share: number, x: number, y: number): readonly [number, number] => {
    const a = lean * share;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [dx, dy] = [x - pivot[0], y - pivot[1]];
    return [pivot[0] + dx * c - dy * s, pivot[1] + dx * s + dy * c];
  };
  const upper: Warp = (x, y) => (lean === 0 ? [x, y] : twist(1, x, y));
  const back: Warp = (x, y) =>
    lean === 0 ? [x, y] : twist(Math.max(0, Math.min(1, (pivot[1] - y) / spine)), x, y);
  const swayed = Math.sin(pose.phase * TAU);
  const lag =
    (walking ? -11 - swayed * 3 : swayed * 1.4) -
    lunge * 15 +
    windup * 8 +
    flinch * 10 +
    release * -8;
  const length = Math.max(1, 368 - sk.shoulderY);
  const cloth =
    (depth: number, under: Warp): Warp =>
    (x, y) => {
      const [bx, by] = under(x, y);
      const low = Math.max(0, (y - sk.shoulderY) / length);
      return [
        bx + ahead[0] * lag * low * low * depth * k,
        by + ahead[1] * lag * low * low * depth * k,
      ];
    };
  const hems = cloth(0.6, (x, y) => {
    const [bx, by] = back(x, y);
    const low = Math.max(0, (y - sk.hipY) / Math.max(1, 368 - sk.hipY));
    return [bx + hipSwing * low, by];
  });
  const cloak = cloth(1, back);
  const quiet = lean === 0 && lag === 0 && hipSwing === 0;
  const ARMS =
    /^(near|far|cross|behind)(Arm|Hand|Grip|Main|Pauldron)$|^(main|off|head|hair|face|ears|farEar|hat|hatCrest|beard|marks|horns|hairOver|teeth|hairBack|hoodBack)$/;
  const bend = (layer: string): Warp | null => {
    if (quiet || LEGS.has(layer)) return null;
    if (CLOAKS.has(layer)) return cloak;
    if (HEMS.has(layer)) return hems;
    return lean === 0 ? null : ARMS.test(layer) ? upper : back;
  };

  return {
    sk,
    near,
    far,
    mainLean,
    offLean,
    crossed: crossed || drawing,
    pull,
    aimed: act === 'shoot' && handling === 'bow' && aim > 0.4,
    thrown,
    poleFoot,
    bend,
    upper,
  };
}

/**
 * How the whole drawing is turned to lie on the ground: along the board's own
 * diagonal, on its back with the head away to the upper left (from behind, where
 * the drawing is flipped, on its face and to the upper right), with the middle of the body over
 * the square it stood on. In the drawing's own space, about its feet.
 */
export function toppled(
  lie: number,
  tall: number
): { angle: number; dx: number; dy: number; squash: number } | null {
  if (lie <= 0) return null;
  const angle = -1.12 * lie;
  const squash = 1 - 0.14 * Math.min(1, lie);
  const half = tall * 0.43 * Math.min(1, lie) * squash;
  return { angle, dx: Math.sin(-angle) * half, dy: Math.cos(angle) * half * 0.86, squash };
}
