// ============================================
// Creatures: the bodies that are not a person's
//
// A recipe's `body` names the plan. Its other parts mean what the plan makes
// of them, and one it does not know is left out, as with the characters.
// ============================================

import type { Pen } from '../pen';
import type { FigureRecipe } from '../types';
import { drawBird, drawManta, drawStirge } from './air';
import { drawBug } from './bugs';
import { Clay, own } from './clay';
import { drawFish, drawFrog, drawSeahorse, drawSerpent, drawTentacled } from './crawl';
import { drawBiped, drawDragon } from './dragon';
import { drawFolk } from './folk';
import { drawApe, drawGolem, drawSwarm } from './heavy';
import { drawQuadruped } from './quadruped';
import { drawElemental, drawOoze, drawPlant, drawSpirit, drawThing } from './strange';

export interface Plan {
  draw: (c: Clay) => void;
  /** The box the plan is drawn in, where the middle of its stance is in it, and the size of a unit. */
  box: { width: number; height: number; footX: number; footY: number };
  unit: number;
}

const WIDE = { width: 496, height: 424, footX: 248, footY: 336 } as const;
/** For wings raised over a body that is itself large. */
const GRAND = { width: 608, height: 528, footX: 304, footY: 444 } as const;
const FOLK = { width: 456, height: 472, footX: 228, footY: 420 } as const;

export const PLANS: Readonly<Record<string, Plan>> = {
  folk: { draw: drawFolk, box: FOLK, unit: 1 },
  quadruped: { draw: (c) => drawQuadruped(c), box: GRAND, unit: 1.12 },
  dragon: { draw: drawDragon, box: GRAND, unit: 1 },
  biped: { draw: drawBiped, box: GRAND, unit: 1 },
  bird: { draw: drawBird, box: WIDE, unit: 1 },
  stirge: { draw: drawStirge, box: WIDE, unit: 1 },
  manta: { draw: drawManta, box: WIDE, unit: 1 },
  bug: { draw: drawBug, box: WIDE, unit: 1 },
  serpent: { draw: drawSerpent, box: WIDE, unit: 1 },
  frog: { draw: drawFrog, box: WIDE, unit: 1 },
  fish: { draw: drawFish, box: WIDE, unit: 1 },
  seahorse: { draw: drawSeahorse, box: WIDE, unit: 1 },
  tentacled: { draw: drawTentacled, box: WIDE, unit: 1 },
  ooze: { draw: drawOoze, box: WIDE, unit: 1 },
  elemental: { draw: drawElemental, box: WIDE, unit: 1 },
  spirit: { draw: drawSpirit, box: WIDE, unit: 1 },
  plant: { draw: drawPlant, box: WIDE, unit: 1 },
  golem: { draw: drawGolem, box: WIDE, unit: 1 },
  ape: { draw: drawApe, box: WIDE, unit: 1 },
  thing: { draw: drawThing, box: WIDE, unit: 1 },
  swarm: { draw: drawSwarm, box: WIDE, unit: 1 },
};

export function planOf(recipe: FigureRecipe | null | undefined): Plan | null {
  const id = own(recipe?.parts, 'body');
  return typeof id === 'string' ? ((own(PLANS, id) as Plan | undefined) ?? null) : null;
}

/** How large it is drawn for its place: `size` is a share in hundredths, 100 when absent. */
function sizeOf(recipe: FigureRecipe): number {
  const size = Number(own(recipe.parts, 'size'));
  return size >= 20 && size <= 150 ? size / 100 : 1;
}

export function drawCreature(pen: Pen, plan: Plan, recipe: FigureRecipe, front: boolean): void {
  plan.draw(
    new Clay(pen, front, plan.box.footX, plan.box.footY, plan.unit * sizeOf(recipe), recipe)
  );
}
