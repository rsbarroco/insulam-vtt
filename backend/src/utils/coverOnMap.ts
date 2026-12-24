// ============================================
// The scenery between an attacker and its target, for combat's boards
// ============================================

import type { Token } from '../websocket/shared';
import type { Scenery } from './boardSight';
import { coverScenery, type CoverMap } from './sceneOnMap';
import { creatureSees } from './spirit-layer';
import { tokenCentre } from './tokenCentre';

/**
 * `board.scenery` for an attack or an effect from this creature, on this map:
 * undefined where the scene does not count in the rules. What the creature
 * cannot make out on a lit map gives its cover unnamed.
 */
export function sceneryBefore(
  attacker: Pick<Token, 'position' | 'size' | 'sightRadius'>,
  map: CoverMap & Parameters<typeof creatureSees>[2] & { lightingEnabled: boolean }
): Scenery | undefined {
  if (!map.lightingEnabled) return coverScenery(map);
  const from = tokenCentre(attacker, map.gridSize, map.height);
  return coverScenery(map, (x, y) => {
    // A little towards the viewer: a piece that blocks sight lies on the edge of it, as a closed door does.
    const away = Math.hypot(from.x - x, from.y - y) || 1;
    const at = { x: x + ((from.x - x) / away) * 2, y: y + ((from.y - y) / away) * 2 };
    const point = { position: { x: at.x / map.gridSize, y: map.height - at.y / map.gridSize }, size: { width: 0, height: 0 } };
    return creatureSees(attacker, point, map);
  });
}
