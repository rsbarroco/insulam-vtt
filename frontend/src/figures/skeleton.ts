// ============================================
// The bodies parts are fitted to
//
// Everything is drawn in one space, 256 by 384 with the soles near y 368. The
// figure stands turned a little: from the front it looks towards the lower
// right, so its right arm, the one that holds the weapon, is the near one, at
// the left of the drawing. The back view uses the same space and is flipped
// as a whole when painted: it looks towards the upper right.
// ============================================

import type { Pt } from './pen';

export interface Build {
  label: string;
  /** From the soles to the crown. */
  height: number;
  /** The head's size: 1 is 82 pixels from chin to crown. */
  head: number;
  shoulders: number;
  chest: number;
  waist: number;
  hips: number;
  arm: number;
  leg: number;
  /** The share of the height below the chin that is legs. */
  legs: number;
  /** The size of what it holds. */
  gear: number;
}

export const BUILDS: Readonly<Record<string, Build>> = {
  slim: {
    label: 'Slim',
    height: 298,
    head: 0.98,
    shoulders: 62,
    chest: 52,
    waist: 40,
    hips: 50,
    arm: 15,
    leg: 21,
    legs: 0.55,
    gear: 1,
  },
  average: {
    label: 'Average',
    height: 302,
    head: 1,
    shoulders: 75,
    chest: 63,
    waist: 49,
    hips: 56,
    arm: 18,
    leg: 24,
    legs: 0.54,
    gear: 1,
  },
  curvy: {
    label: 'Curvy',
    height: 298,
    head: 1,
    shoulders: 67,
    chest: 61,
    waist: 47,
    hips: 66,
    arm: 17.5,
    leg: 26,
    legs: 0.54,
    gear: 1,
  },
  broad: {
    label: 'Broad',
    height: 310,
    head: 0.98,
    shoulders: 92,
    chest: 78,
    waist: 62,
    hips: 64,
    arm: 23.5,
    leg: 28.5,
    legs: 0.52,
    gear: 1,
  },
  towering: {
    label: 'Towering',
    height: 326,
    head: 0.96,
    shoulders: 98,
    chest: 84,
    waist: 66,
    hips: 68,
    arm: 26,
    leg: 31,
    legs: 0.53,
    gear: 1,
  },
  short: {
    label: 'Short and stocky',
    height: 232,
    head: 0.98,
    shoulders: 80,
    chest: 74,
    waist: 71,
    hips: 70,
    arm: 21.5,
    leg: 28,
    legs: 0.44,
    gear: 0.9,
  },
  small: {
    label: 'Small',
    height: 212,
    head: 0.92,
    shoulders: 58,
    chest: 50,
    waist: 46,
    hips: 52,
    arm: 15.5,
    leg: 22,
    legs: 0.48,
    gear: 0.76,
  },
};

export interface Skeleton extends Build {
  cx: number;
  /** The head's centre, and the size of one of its units. */
  hx: number;
  hy: number;
  u: number;
  crownY: number;
  chinY: number;
  shoulderY: number;
  chestY: number;
  waistY: number;
  hipY: number;
  crotchY: number;
  kneeY: number;
  /** Torso lengths as a share of the average body's. */
  k: number;
  nearShoulder: Pt;
  farShoulder: Pt;
  /** Hip, knee and ankle. */
  nearLeg: readonly [Pt, Pt, Pt];
  farLeg: readonly [Pt, Pt, Pt];
}

export const GROUND = 368;

export function skeleton(build: Build): Skeleton {
  const cx = 126;
  const headHeight = 82 * build.head;
  const crownY = GROUND - build.height;
  const chinY = crownY + headHeight;
  const below = GROUND - chinY;
  const crotchY = chinY + below * (1 - build.legs);
  const k = (crotchY - chinY) / 100;
  const shoulderY = chinY + 9 * Math.min(1, k * 1.1);
  const span = crotchY - shoulderY;
  const kneeY = crotchY + (GROUND - crotchY) * 0.43;
  const ankle = GROUND - 16;
  const stance = build.hips * 0.27;
  return {
    ...build,
    cx,
    hx: cx + 3,
    hy: crownY + headHeight / 2,
    u: headHeight / 84,
    crownY,
    chinY,
    shoulderY,
    chestY: shoulderY + span * 0.3,
    waistY: shoulderY + span * 0.6,
    hipY: shoulderY + span * 0.86,
    crotchY,
    kneeY,
    k,
    nearShoulder: [cx - build.shoulders * 0.45, shoulderY + 7],
    farShoulder: [cx + build.shoulders * 0.4, shoulderY + 5],
    nearLeg: [
      [cx - stance + 1, crotchY - 8],
      [cx - stance - 4, kneeY + 2],
      [cx - stance - 9, ankle],
    ],
    farLeg: [
      [cx + stance, crotchY - 8],
      [cx + stance + 8, kneeY - 3],
      [cx + stance + 9, ankle - 8],
    ],
  };
}
