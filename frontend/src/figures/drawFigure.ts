// ============================================
// Drawing a made figure from its recipe
//
// The box is 256 by 384 and the feet stand at (128, 368). Unmirrored, the
// front view looks towards the lower right and the back view towards the
// upper right; `mirrored` turns either to the left. The light stays at the
// upper left whichever way the figure is turned. No shadow is drawn on the
// ground: that belongs to the scene the figure stands in.
//
// A recipe is data from storage, possibly from another version: a part or
// colour it names that is not known is left out or replaced, never an error.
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
import { Brush, Pen, type Pt } from './pen';
import { BUILDS, skeleton } from './skeleton';
import type { FigureRecipe } from './types';

/** The box a figure is drawn in, and where in it the feet stand. */
export const FIGURE_BOX = { width: 256, height: 384, footX: 128, footY: 368 } as const;

const FRONT_ORDER =
  'cloakBack hoodBack pack tail hairBack coatBack farArm neck farLeg nearLeg torso skirt coat collar sash armourSkirt armour tabard gorget belt strap farPauldron nearArm nearPauldron mantle farHand off farGrip farEar hatCrest head marks face hair beard teeth ears hat horns hairOver main nearHand'.split(
    ' '
  );

// From behind, what the far hand holds is beyond the body, and what hangs on
// the back is nearest.
const BACK_ORDER =
  'off farHand farGrip farArm farLeg nearLeg neck torso skirt tail collar sash armourSkirt armour tabard gorget belt strap farPauldron nearArm main nearHand nearPauldron cloakBack pack farEar head marks face hair ears hat horns hairOver'.split(
    ' '
  );

const BASE_LOOK: Look = { sleeve: 'long', hand: 'bare', leg: 'trousers', foot: 'boots' };

function frameOf(recipe: FigureRecipe, pen: Pen, front: boolean): Frame {
  const part = (group: GroupId): string => {
    const id = own(recipe?.parts, group);
    return id !== undefined && findPart(group, id) ? id : GROUPS[group].fallback;
  };
  const colour = (role: ColourRole): string => {
    const value = own(recipe?.colours, role);
    return isHexColour(value) ? value : COLOURS[role].fallback;
  };
  const sk = skeleton(BUILDS[part('build')]);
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
    near: nearArm(sk, MAIN[part('main')].near ?? 'rest'),
    far: farArm(sk, OFF[part('off')].far ?? 'rest'),
    h,
    hp: (points) => points.map(([x, y, corner]) => h(x, y, corner)),
  };
}

function drawParts(f: Frame): void {
  const { sk, part } = f;
  const draw = (group: GroupId): void => findPart(group, part(group))?.draw?.(f);
  const main = MAIN[part('main')];
  const off = OFF[part('off')];
  drawBody(f, !!main.draw, !!off.draw, !!off.over && f.front);
  draw('outfit');
  draw('armour');
  draw('cloak');
  draw('tail');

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

  main.draw?.(new Grip(f, f.near.hand, main.lean ?? 0, sk.gear, 'main'));
  off.draw?.(new Grip(f, f.far.hand, off.lean ?? 0, sk.gear, 'off'));
}

/**
 * Draws the figure into the 256 by 384 box at the context's origin. Scale and
 * place it with the context's transform; nothing outside the figure is painted.
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  recipe: FigureRecipe,
  side: 'front' | 'back',
  opts: { mirrored?: boolean } = {}
): void {
  const front = side === 'front';
  // Both sides are drawn with the weapon arm at the left; the back is flipped.
  const flipped = front === Boolean(opts.mirrored);
  const pen = new Pen();
  drawParts(frameOf(recipe, pen, front));
  ctx.save();
  if (flipped) {
    ctx.translate(FIGURE_BOX.width, 0);
    ctx.scale(-1, 1);
  }
  pen.paint(new Brush(ctx, flipped ? -1 : 1), front ? FRONT_ORDER : BACK_ORDER);
  ctx.restore();
}
