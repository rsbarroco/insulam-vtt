/** How much moves on the maps: the person's choice, never above what their system asks. */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const asks = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => asks.reduced }));

import { motionSetting, setMotionSetting, useMotionLevel } from '../motionSetting';

describe('the motion setting', () => {
  beforeEach(() => {
    asks.reduced = false;
  });
  afterEach(() => act(() => setMotionSetting('full')));

  it('is full until something else is chosen, and is kept in this browser', () => {
    expect(motionSetting()).toBe('full');
    const { result } = renderHook(() => useMotionLevel());
    act(() => setMotionSetting('off'));
    expect(result.current).toBe('off');
    expect(localStorage.getItem('insulam.mapMotion')).toBe('off');
  });

  it('is at most reduced when the system asks for less motion', () => {
    asks.reduced = true;
    const { result } = renderHook(() => useMotionLevel());
    expect(result.current).toBe('reduced');
    act(() => setMotionSetting('off'));
    expect(result.current).toBe('off');
  });
});
