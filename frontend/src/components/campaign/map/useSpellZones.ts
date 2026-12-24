// ============================================
// useSpellZones — the spell areas on one map, with the squares
// each covers now (an Emanation follows its caster's token), ready to draw.
// ============================================

import { useMemo } from 'react';
import { useGameStore } from '@/stores/gameStore';
import type { SpellZone, Token } from '@/types';
import type { DrawnZone } from './layers/drawZones';
import { areaSquares } from '@/utils/areaSquares';
import { zoneLook } from './zoneLook';
import { footprintOf } from './zoneTerrain';

interface ZoneMap {
  id: string;
  width: number;
  height: number;
  feetPerSquare?: number;
  diagonalRule?: string;
}

const NONE: SpellZone[] = [];

/** The areas on the map: the fight's own, or outside one those kept with the spells their casters keep going. */
export function useZonesInPlay(tokens: readonly Token[]): SpellZone[] {
  const active = useGameStore((s) => s.combat.active);
  const zones = useGameStore((s) => s.combat.zones);
  return useMemo(() => {
    if (active) return zones;
    const kept = tokens.flatMap((token) => {
      const running = token.metadata?.running;
      return Array.isArray(running)
        ? (running as Array<{ zone?: SpellZone }>).flatMap((entry) => entry.zone ?? [])
        : [];
    });
    return kept.length > 0 ? kept : NONE;
  }, [active, zones, tokens]);
}

export function useSpellZones(
  map: ZoneMap | null | undefined,
  tokens: readonly Token[]
): DrawnZone[] {
  const zones = useZonesInPlay(tokens);
  return useMemo(() => {
    if (!map || zones.length === 0) return [];
    const board = {
      feetPerSquare: map.feetPerSquare ?? 5,
      diagonalRule:
        map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
      cols: map.width,
      rows: map.height,
    };
    return zones
      .filter((zone) => zone.mapId === map.id)
      .map((zone) => {
        const caster = footprintOf(tokens.find((token) => token.id === zone.casterId));
        const inside = (cell: { x: number; y: number }) =>
          cell.x >= 0 && cell.y >= 0 && cell.x < board.cols && cell.y < board.rows;
        return {
          id: zone.id,
          spell: zone.spell,
          cells: areaSquares(zone, caster, board),
          look: zoneLook(zone),
          // A wall's burning side, and a wall nobody moves through, are drawn apart.
          ...(zone.hot ? { hot: zone.hot.filter(inside) } : {}),
          ...(zone.blocks ? { blocks: true } : {}),
        };
      });
  }, [map, zones, tokens]);
}
