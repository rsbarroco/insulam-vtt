// ============================================
// useSpellZones — the spell areas of the fight on one map, with the squares
// each covers now (an Emanation follows its caster's token), ready to draw.
// ============================================

import { useMemo } from 'react';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { DrawnZone } from './layers/drawZones';
import { zoneCells, zoneLabelCell, type Footprint } from './zoneCells';

interface ZoneMap {
  id: string;
  width: number;
  height: number;
  feetPerSquare?: number;
  diagonalRule?: string;
}

const footprintOf = (token: Token | undefined): Footprint | null =>
  token
    ? {
        x: Math.floor(token.position.x),
        y: Math.floor(token.position.y),
        width: token.size?.width ?? 1,
        height: token.size?.height ?? 1,
      }
    : null;

export function useSpellZones(
  map: ZoneMap | null | undefined,
  tokens: readonly Token[]
): DrawnZone[] {
  const zones = useGameStore((s) => s.combat.zones);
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
        return {
          id: zone.id,
          spell: zone.spell,
          cells: zoneCells(zone, caster, board),
          label: zoneLabelCell(zone, caster),
        };
      });
  }, [map, zones, tokens]);
}
