// The `play` of a combat roll: what the server says of it for the board to
// show (backend/src/websocket/combatPlay.ts). Already cut to what this viewer
// may see.

import type { AreaOfEffect } from '@/utils/boardArea';

export interface PlayTarget {
  id: string;
  outcome: 'hit' | 'crit' | 'miss' | 'saved' | 'failed' | 'healed' | 'touched';
  /** Hit points lost, or regained when healed. */
  amount?: number;
}

export interface CombatPlay {
  mapId: string;
  /** The token that acted; absent when nobody did or this viewer does not see it. */
  by?: string;
  move?: 'melee' | 'thrown' | 'shot' | 'bolt' | 'touch' | 'cast';
  /** Damage types, the first line of damage first. */
  types: string[];
  area?: AreaOfEffect & { at?: { x: number; y: number }; on?: string };
  targets: PlayTarget[];
}
