// ============================================
// Whether an effect has a clear way to a creature
//
// By the SRD 5.2.1 a spell or a touch needs a clear path to its target, so it
// cannot be behind Total Cover, and an area does not take in what total cover
// hides from its point of origin. Attacks and saves against one creature ask
// boardSight.ts themselves (resolveAttack, resolveSave); this asks it for the
// rest. Only where the scene counts in the rules: without scenery nothing here
// ever stands in the way.
// ============================================

import type { Token } from '../websocket/shared';
import { behindTotalCover } from '../rules/dnd/resolveAttack';
import type { CombatAction } from '../rules/dnd/actions';
import { coverWith, type Scenery, type Standing } from './boardSight';
import { sceneryBefore } from './coverOnMap';
import { readTileHeights } from './tileHeights';

export type PathMap = Parameters<typeof sceneryBefore>[1];

const standing = (token: Pick<Token, 'position' | 'size'>): Standing => ({
  cell: token.position,
  size: { width: token.size?.width ?? 1, height: token.size?.height ?? 1 },
});

/** What hides `to` whole from `from`: its name, null for one not to be named, undefined for nothing. */
function hiding(from: Standing, to: Standing, scenery: Scenery | undefined, heights: PathMap['tileHeights']): string | null | undefined {
  if (!scenery) return undefined;
  const found = coverWith(from, to, { heights: readTileHeights(heights), others: [], scenery });
  return found.cover === 'total' ? found.by : undefined;
}

/** Why a touch or a spell from one creature cannot reach another, or null when the way is clear. */
export function noClearPath(from: Token, to: Token, map: PathMap): string | null {
  if (from.id === to.id) return null;
  const by = hiding(standing(from), standing(to), sceneryBefore(from, map), map.tileHeights);
  return by === undefined ? null : behindTotalCover(to.name, by);
}

/** Areas put down at a point; the others spread from their creature. */
const PLACED = ['sphere', 'cylinder', 'cube'];

/** Where an area starts: at the square it is put on, or at the creature it spreads from. */
export function areaOrigin(action: CombatAction, source: Token, aimedAt: Token | undefined, point: { x: number; y: number } | undefined): Standing {
  const placed = PLACED.includes(action.area?.shape ?? '') && (action.rangeFeet ?? 0) > 0;
  const size = { width: 1, height: 1 };
  if (placed && point) return { cell: point, size };
  if (!placed || !aimedAt) return standing(source);
  const at = standing(aimedAt);
  return { cell: { x: at.cell.x + Math.floor((at.size.width - 1) / 2), y: at.cell.y + Math.floor((at.size.height - 1) / 2) }, size };
}

/** What an area takes in, once what stands in its way is counted. */
export interface AreaReach {
  /** The creatures total cover keeps out of it, each with what the log says of it. */
  spared: Map<string, string>;
  /** Why it cannot be put there at all: something stands between its caster and the point. */
  refusal: string | null;
}

/** Which of these creatures an area from `origin` reaches; `seer` is whose eyes name what is in the way. */
export function areaReach(origin: Standing, seer: Token, targets: readonly Token[], map: PathMap): AreaReach {
  const scenery = sceneryBefore(seer, map);
  const spared = new Map<string, string>();
  if (!scenery) return { spared, refusal: null };
  const own = standing(seer);
  const fromSeer = origin.cell.x === own.cell.x && origin.cell.y === own.cell.y;
  const before = fromSeer ? undefined : hiding(own, origin, scenery, map.tileHeights);
  for (const target of targets) {
    const by = hiding(origin, standing(target), scenery, map.tileHeights);
    if (by !== undefined) spared.set(target.id, `${target.name} is out of the area: total cover${by ? ` (${by})` : ''}`);
  }
  return { spared, refusal: before === undefined ? null : behindTotalCover('That spot', before) };
}
