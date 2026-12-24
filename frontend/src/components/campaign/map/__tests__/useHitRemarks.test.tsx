/** Damage in the top-down view: said once, over tokens the viewer is drawn, and never for others. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiceRolledEvent, Token } from '@/types';
import { useHitRemarks } from '../useHitRemarks';

const handlers = new Map<string, (event: unknown) => void>();
const socket = {
  on: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
  off: (name: string) => handlers.delete(name),
};
const map = { id: 'm', width: 10, height: 10, feetPerSquare: 5 };
const orc = {
  id: 'orc',
  name: 'Orc',
  position: { x: 2, y: 2 },
  size: { width: 1, height: 1 },
  conditions: [],
} as unknown as Token;

const written: string[] = [];
const ctx = new Proxy({} as CanvasRenderingContext2D, {
  get: (_, name) => (name === 'fillText' ? (text: string) => written.push(text) : () => undefined),
  set: () => true,
});
const roll = (outcome: string, amount?: number) =>
  ({
    play: { mapId: 'm', types: ['fire'], targets: [{ id: 'orc', outcome, amount }] },
  }) as unknown as DiceRolledEvent;

describe('useHitRemarks', () => {
  beforeEach(() => {
    written.length = 0;
    vi.useFakeTimers();
  });
  const start = () => {
    const onTick = vi.fn();
    const { result } = renderHook(() =>
      useHitRemarks({
        socket: socket as never,
        map,
        tokens: [orc],
        characterHp: {},
        isDM: false,
        onTick,
      })
    );
    const paint = (shown: boolean) => {
      vi.advanceTimersByTime(60);
      result.current(ctx, { zoom: 1, gridSize: 50, mapHeight: 10, shown: () => shown });
    };
    return { onTick, paint };
  };

  it('writes what came of a roll and paints until it is over', () => {
    const { onTick, paint } = start();
    act(() => handlers.get('dice.rolled')!(roll('hit', 9)));
    onTick.mockClear();
    paint(true);
    expect(written).toEqual(['9']);
    vi.advanceTimersByTime(40);
    expect(onTick).toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    written.length = 0;
    onTick.mockClear();
    paint(true);
    vi.advanceTimersByTime(200);
    expect(written).toEqual([]);
    expect(onTick).not.toHaveBeenCalled();
  });

  it('writes nothing over a token this viewer is not drawn', () => {
    const { paint } = start();
    act(() => handlers.get('dice.rolled')!(roll('hit', 9)));
    paint(false);
    expect(written).toEqual([]);
  });

  it('drops what is said when the action is undone', () => {
    const { paint } = start();
    act(() => handlers.get('dice.rolled')!(roll('miss')));
    act(() => handlers.get('map.changed')!({ undone: true }));
    paint(true);
    expect(written).toEqual([]);
  });
});
