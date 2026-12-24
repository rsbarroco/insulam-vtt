// ============================================
// How much moves on the maps, as this person set it
//
//   full     figures breathe, walk and act; spells and water move
//   reduced  still poses, plain numbers; an area shows as a still tint
//   off      still poses and plain numbers, nothing else
//
// Kept in this browser. A system that asks for reduced motion is never given
// more than "reduced", whatever is set here.
// ============================================

import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { optionalStorage } from './optionalStorage';

export const MOTION_LEVELS = ['full', 'reduced', 'off'] as const;
export type MotionLevel = (typeof MOTION_LEVELS)[number];

export const MOTION_LABELS: Readonly<Record<MotionLevel, string>> = {
  full: 'Full',
  reduced: 'Reduced',
  off: 'Off',
};

const KEY = 'insulam.mapMotion';
const listeners = new Set<() => void>();
let chosen: MotionLevel | null = null;

export function motionSetting(): MotionLevel {
  if (chosen === null) {
    const stored = optionalStorage.getItem(KEY);
    chosen = MOTION_LEVELS.find((level) => level === stored) ?? 'full';
  }
  return chosen;
}

export function setMotionSetting(level: MotionLevel): void {
  chosen = level;
  optionalStorage.setItem(KEY, level);
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  // Set in another tab.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    chosen = null;
    tell();
  };
  listeners.add(tell);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(tell);
    window.removeEventListener('storage', onStorage);
  };
};

export const useMotionSetting = (): MotionLevel => useSyncExternalStore(subscribe, motionSetting);

/** What the maps should do: the setting, and no more than the system allows. */
export function useMotionLevel(): MotionLevel {
  const setting = useMotionSetting();
  const systemAsks = useReducedMotion();
  return systemAsks && setting === 'full' ? 'reduced' : setting;
}
