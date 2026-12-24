import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import type { SpellZone, Token } from '@/types';
import { useZonesInPlay } from '../useSpellZones';

const zone = (spell: string): SpellZone => ({
  id: spell,
  spell,
  casterId: 'hero',
  mapId: 'm1',
  shape: 'sphere',
  sizeFeet: 20,
  center: { x: 4, y: 4 },
  save: null,
  slotLevel: 1,
  spared: [],
  concentration: true,
});
const hero = {
  id: 'hero',
  metadata: { running: [{ spell: 'Bless' }, { spell: 'Fog Cloud', zone: zone('Fog Cloud') }] },
} as unknown as Token;
const before = useGameStore.getState().combat;

afterEach(() => useGameStore.setState({ combat: before }));

describe('the spell areas in play', () => {
  it('outside a fight are the ones kept with their casters’ spells', () => {
    useGameStore.setState({ combat: { ...before, active: false, zones: [] } });
    const { result } = renderHook(() => useZonesInPlay([hero]));
    expect(result.current.map((entry) => entry.spell)).toEqual(['Fog Cloud']);
  });

  it('in a fight are the fight’s own', () => {
    useGameStore.setState({ combat: { ...before, active: true, zones: [zone('Web')] } });
    const { result } = renderHook(() => useZonesInPlay([hero]));
    expect(result.current.map((entry) => entry.spell)).toEqual(['Web']);
  });
});
