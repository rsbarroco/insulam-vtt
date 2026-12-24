// ============================================
// A person: the character maker's choices, put on a body
//
// Used for the characters themselves, and for the creatures that stand like
// people, which add to it or leave parts of it out (creatures/folk.ts).
// ============================================

import { COLOURS, findPart, GROUPS, own, type GroupId } from './catalogue';
import { isHexColour } from './colour';
import { ARMOUR } from './parts/armour';
import { drawBody, farArm, nearArm } from './parts/body';
import type { ColourRole, Frame, Look } from './parts/frame';
import { COVERS_EARS } from './parts/hair';
import { drawDragonHead, drawHumanHead } from './parts/head';
import { Grip, MAIN, OFF } from './parts/held';
import { OUTFITS } from './parts/outfits';
import { posed } from './parts/posing';
import type { Pose } from './motion';
import type { Pen, Pt } from './pen';
import { BUILDS, skeleton, type Build } from './skeleton';
import type { FigureRecipe } from './types';

export const FRONT_ORDER =
  'cloakBack hoodBack pack tail hairBack coatBack farArm neck farLeg nearLeg torso skirt coat collar sash armourSkirt armour tabard gorget belt strap crossArm farPauldron nearArm nearPauldron mantle farHand off farGrip farEar hatCrest head marks face hair beard teeth ears hat horns hairOver main crossHand nearHand'.split(
    ' '
  );

// From behind, what the far hand holds is beyond the body, and what hangs on
// the back is nearest. What is held with both hands is before the body, and so
// behind it here, arms and all.
export const BACK_ORDER =
  'behindMain behindHand behindArm off farHand farGrip farArm farLeg nearLeg neck torso skirt tail collar sash armourSkirt armour tabard gorget belt strap farPauldron nearArm main nearHand nearPauldron cloakBack pack farEar head marks face hair ears hat horns hairOver'.split(
    ' '
  );

/** Where arms are drawn when both hands are on one thing. */
const CROSSED = { farArm: 'crossArm', farHand: 'crossHand', farGrip: 'crossHand' };
const BEHIND = {
  farArm: 'behindArm',
  nearArm: 'behindArm',
  farHand: 'behindHand',
  farGrip: 'behindHand',
  nearHand: 'behindHand',
  main: 'behindMain',
};

const BASE_LOOK: Look = { sleeve: 'long', hand: 'bare', leg: 'trousers', foot: 'boots' };

export function frameOf(recipe: FigureRecipe, pen: Pen, front: boolean, build?: Build, pose?: Pose): Frame {
  const part = (group: GroupId): string => {
    const id = own(recipe?.parts, group);
    return id !== undefined && findPart(group, id) ? id : GROUPS[group].fallback;
  };
  const colour = (role: ColourRole): string => {
    const value = own(recipe?.colours, role);
    return isHexColour(value) ? value : COLOURS[role].fallback;
  };
  const body = skeleton(build ?? BUILDS[part('build')]);
  const [main, off] = [MAIN[part('main')], OFF[part('off')]];
  const motion = posed({
    sk: body,
    near: nearArm(body, main.near ?? 'rest'),
    far: farArm(body, off.far ?? 'rest'),
    main: part('main'),
    off: part('off'),
    mainLean: main.lean ?? 0,
    offLean: off.lean ?? 0,
    gear: body.gear,
    front,
    pose,
  });
  const { sk } = motion;
  pen.bend = motion.bend;
  if (motion.crossed) pen.rename = front ? CROSSED : BEHIND;
  const look: Look = {
    ...BASE_LOOK,
    ...OUTFITS[part('outfit')].look,
    ...ARMOUR[part('armour')].look,
  };
  if (part('head') === 'dragon' && look.foot !== 'plate') look.foot = 'claws';
  const h = (x: number, y: number, corner?: 1): Pt =>
    corner ? [sk.hx + x * sk.u, sk.hy + y * sk.u, corner] : [sk.hx + x * sk.u, sk.hy + y * sk.u];
  return {
    pen,
    sk,
    front,
    colour,
    part,
    look,
    near: motion.near,
    far: motion.far,
    motion,
    h,
    hp: (points) => points.map(([x, y, corner]) => h(x, y, corner)),
  };
}

/** What is in the hands, in front of or behind the rest by the layers it is drawn on. */
export function drawHeld(f: Frame): void {
  const main = MAIN[f.part('main')];
  const off = OFF[f.part('off')];
  const { mainLean, offLean, thrown } = f.motion;
  if (!thrown) main.draw?.(new Grip(f, f.near.hand, mainLean, f.sk.gear, 'main'));
  off.draw?.(new Grip(f, f.far.hand, offLean, f.sk.gear, 'off'));
}

/** Neck, arms and legs, with the hands closed on what they hold. */
export function drawLimbs(f: Frame): void {
  const off = OFF[f.part('off')];
  const main = !!MAIN[f.part('main')].draw && !f.motion.thrown;
  drawBody(f, main, !!off.draw || f.motion.crossed, !!off.over && f.front);
}

/** The head and all that is on it. */
export function drawHeadParts(f: Frame): void {
  const { part } = f;
  const draw = (group: GroupId): void => findPart(group, part(group))?.draw?.(f);
  const hat = part('headwear');
  if (part('head') === 'dragon') {
    drawDragonHead(f);
  } else {
    drawHumanHead(f);
    draw('marks');
    if (hat !== 'closedHelm') {
      draw('hair');
      draw('tusks');
    }
    const round = part('ears') === 'round';
    const covered =
      hat === 'closedHelm' ||
      hat === 'hood' ||
      (round && (hat === 'openHelm' || COVERS_EARS.has(part('hair'))));
    if (!covered) draw('ears');
  }
  draw('beard');
  draw('headwear');
  draw('horns');
}

export function drawParts(f: Frame): void {
  drawLimbs(f);
  for (const group of ['outfit', 'armour', 'cloak', 'tail'] as const)
    findPart(group, f.part(group))?.draw?.(f);
  drawHeadParts(f);
  drawHeld(f);
}
