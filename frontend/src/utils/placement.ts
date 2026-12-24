// ============================================
// Where a token added from a list goes, and what it is called
//
// The libraries put a token at the middle of the map. A second creature
// landed on the first, and four goblins looked like one; each now goes to
// the free square nearest the middle of what is on screen (viewCentre.ts). Creatures of one name are numbered, so
// the turn order and the dice log say which one acted.
// ============================================

import type { Token } from '@/types';
import { viewCentre } from './viewCentre';

type Placed = Pick<Token, 'position' | 'size'>;

/** The part of a map that says where a token can stand. */
interface Ground {
  id?: string;
  width: number;
  height: number;
  /** A square nobody stands on (a wall block, a pillar) is marked 1 in `blocked`, row by row. */
  tileHeights?: { blocked?: readonly number[] } | null;
}

/**
 * The square where nothing stands nearest the middle of what is on screen, or
 * of the map when it is not shown; that middle when the map is full.
 */
export function freeSpotNearMiddle(
  map: Ground,
  size: { width: number; height: number },
  tokens: readonly Placed[]
): { x: number; y: number } {
  const middle = (map.id && viewCentre(map.id)) || {
    x: Math.floor(map.width / 2),
    y: Math.floor(map.height / 2),
  };
  const blocked = map.tileHeights?.blocked;
  const open = (x: number, y: number) => {
    for (let row = y; row < y + size.height; row++) {
      for (let col = x; col < x + size.width; col++) {
        if (blocked?.[row * map.width + col]) return false;
      }
    }
    return true;
  };
  const free = (x: number, y: number) =>
    open(x, y) &&
    tokens.every(
      ({ position, size: other }) =>
        x >= position.x + other.width ||
        position.x >= x + size.width ||
        y >= position.y + other.height ||
        position.y >= y + size.height
    );
  let best: { x: number; y: number; away: number } | null = null;
  for (let y = 0; y + size.height <= map.height; y++) {
    for (let x = 0; x + size.width <= map.width; x++) {
      const away = Math.hypot(x - middle.x, y - middle.y);
      if ((!best || away < best.away) && free(x, y)) best = { x, y, away };
    }
  }
  return best ? { x: best.x, y: best.y } : middle;
}

/** "Goblin Warrior", then "Goblin Warrior 2", "Goblin Warrior 3": the first number not on the map. */
export function numberedName(name: string, tokens: readonly Pick<Token, 'name'>[]): string {
  const taken = new Set(tokens.map((token) => token.name));
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}
