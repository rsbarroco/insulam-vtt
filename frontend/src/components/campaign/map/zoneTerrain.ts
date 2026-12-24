/**
 * zoneTerrain.ts
 * What the spell areas of the fight do to a creature's movement, for the
 * reach the tactical view shows (movement is counted and shown, not
 * enforced, as for the rest of the turn):
 *
 *   • Difficult Terrain (Spike Growth, Web, Grease, Entangle, Blade
 *     Barrier…): each foot into a square of the area costs a foot more, or
 *     three for Wall of Thorns. It does not stack with itself or with the
 *     DM's marked Difficult Terrain: the dearest counts.
 *   • Spirit Guardians halves the Speed of a creature it affects in the
 *     Emanation (not its caster, nor those spared): every foot there costs
 *     double, on top of the terrain.
 *   • A wall that blocks (Wall of Force, Stone, Ice): nobody moves into its
 *     squares.
 *
 * A square counts when any square under the creature's footprint is in the
 * area. The server keeps what each zone does (`difficult`, `halvesSpeed`,
 * `blocks`); the squares are utils/areaSquares.ts's.
 */

import type { SpellZone, Token } from '@/types';
import { areaSquares, type Cell, type Footprint, type ZoneBoard } from '@/utils/areaSquares';

/** What moving into a footprint at a cell costs or forbids, from the spell areas. */
export interface ZoneStep {
  /** Feet more for each foot (Difficult Terrain: 1; Wall of Thorns: 3). */
  extra: number;
  /** The creature's Speed is halved there: every foot costs double. */
  halved: boolean;
  /** A wall stands there. */
  blocked: boolean;
}

export type ZoneTerrain = (origin: Cell) => ZoneStep;

/** A token's footprint on the board, or null for none. */
export const footprintOf = (token: Token | undefined): Footprint | null =>
  token
    ? {
        x: Math.floor(token.position.x),
        y: Math.floor(token.position.y),
        width: token.size?.width ?? 1,
        height: token.size?.height ?? 1,
      }
    : null;

const NONE: ZoneStep = { extra: 0, halved: false, blocked: false };

/**
 * The terrain the zones on a map make for one creature, or null when none of
 * them changes its movement. `casterOf` finds a zone's caster's footprint, for
 * an Emanation.
 */
export function zoneTerrain(
  zones: readonly SpellZone[],
  mover: { id: string; size: { width: number; height: number } },
  casterOf: (zone: SpellZone) => Footprint | null,
  board: ZoneBoard
): ZoneTerrain | null {
  const extra = new Map<string, number>();
  const halved = new Set<string>();
  const blocked = new Set<string>();
  for (const zone of zones) {
    if (!zone.difficult && !zone.halvesSpeed && !zone.blocks) continue;
    const affected = !zone.spared.includes(mover.id) && zone.casterId !== mover.id;
    for (const cell of areaSquares(zone, casterOf(zone), board)) {
      const key = `${cell.x},${cell.y}`;
      if (zone.blocks) blocked.add(key);
      if (zone.difficult) extra.set(key, Math.max(extra.get(key) ?? 0, zone.difficult));
      if (zone.halvesSpeed && affected) halved.add(key);
    }
  }
  if (extra.size === 0 && halved.size === 0 && blocked.size === 0) return null;
  return (origin) => {
    let step = NONE;
    for (let dy = 0; dy < mover.size.height; dy++) {
      for (let dx = 0; dx < mover.size.width; dx++) {
        const key = `${origin.x + dx},${origin.y + dy}`;
        const more = extra.get(key) ?? 0;
        const half = halved.has(key);
        const wall = blocked.has(key);
        if (more > step.extra || (half && !step.halved) || (wall && !step.blocked)) {
          step = {
            extra: Math.max(step.extra, more),
            halved: step.halved || half,
            blocked: step.blocked || wall,
          };
        }
      }
    }
    return step;
  };
}
