// ============================================
// A token's speed for the tactical view
//
// A creature's walking speed, in feet. A token made from a creature carries
// a stat block whose speed line gives it. The DM can set a speed on any
// token, which wins over the stat block; a player character's token is given
// its sheet's as it is placed. It is kept in the token's `metadata.tactical`,
// which only the DM can write.
//
// A token with no speed has no reach to show and moves as freely as it
// always did.
// ============================================

import type { Token } from '@/types';
import { TokenDisposition, TokenType } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { isTokenDowned } from '../tokenHitTest';
import type { Cell } from './projection';

export const TACTICAL_LIMITS = { maxSpeed: 600 } as const;

/** The speed the DM set on the token, or null when there is none that can be read. */
export function readSpeedOverride(token: Pick<Token, 'metadata'>): number | null {
  const stored = (token.metadata as Record<string, unknown> | undefined)?.tactical;
  if (typeof stored !== 'object' || stored === null) return null;
  const { speed } = stored as Record<string, unknown>;
  return typeof speed === 'number' &&
    Number.isInteger(speed) &&
    speed >= 0 &&
    speed <= TACTICAL_LIMITS.maxSpeed
    ? speed
    : null;
}

/**
 * The walking speed in a stat block's speed line, such as "30 ft., fly 60
 * ft.": the first number, unless the line opens by naming another way of
 * moving ("fly 60 ft."), which means the creature does not walk.
 */
export function walkingSpeedFromLine(line: string | null | undefined): number | null {
  if (!line) return null;
  const match = /^\s*(?:walk\s+)?(\d{1,3})\s*(?:ft|feet)?\b/i.exec(line);
  if (!match) return null;
  const speed = Number(match[1]);
  return speed <= TACTICAL_LIMITS.maxSpeed ? speed : null;
}

/** The token's walking speed in feet and where it comes from, or null when it has none. */
export function tokenSpeed(
  token: Pick<Token, 'metadata' | 'statBlock'>
): { feet: number; source: 'token' | 'statBlock' } | null {
  const override = readSpeedOverride(token);
  if (override !== null) return { feet: override, source: 'token' };
  const printed = walkingSpeedFromLine(token.statBlock?.speed);
  return printed !== null ? { feet: printed, source: 'statBlock' } : null;
}

/**
 * The feet the token can move in a turn as it is now, conditions counted, or
 * null when it has no speed. `down`: a character at 0 Hit Points, which is
 * Unconscious without its token carrying the condition.
 */
export function movingSpeed(
  token: Pick<Token, 'metadata' | 'statBlock' | 'conditions'>,
  down = false
): number | null {
  const speed = tokenSpeed(token);
  if (speed === null) return null;
  return down ? 0 : speedWithConditions(speed.feet, token);
}

const carries = (token: Pick<Token, 'conditions'>, ...names: string[]) =>
  (token.conditions ?? []).some((carried) => names.includes(carried.trim().toLowerCase()));

/** A Prone creature crawls, or stands up for half its Speed. */
export function isProne(token: Pick<Token, 'conditions'>): boolean {
  return carries(token, 'prone', 'unconscious');
}

/** How a creature lies on the ground: limp at 0 Hit Points or Unconscious, or Prone; null when it stands. */
export function lyingOf(
  token: Token,
  characterHp: Record<string, CharacterHpInfo>
): 'down' | 'prone' | null {
  if (isTokenDowned(token, characterHp) || carries(token, 'unconscious')) return 'down';
  return carries(token, 'prone') ? 'prone' : null;
}

/**
 * A speed as the token's conditions leave it, by the D&D rules: 0 while
 * Grappled, Paralyzed, Petrified, Restrained or Unconscious, and 5 feet less
 * for Exhaustion (a token carries the condition, not its level, so one level).
 */
export function speedWithConditions(feet: number, token: Pick<Token, 'conditions'>): number {
  if (carries(token, 'grappled', 'paralyzed', 'petrified', 'restrained', 'unconscious')) return 0;
  return Math.max(0, feet - (carries(token, 'exhausted', 'exhaustion') ? 5 : 0));
}

/** What standing up from Prone costs a creature of this Speed: half of it, rounded down. */
export function standUpCost(speed: number): number {
  return Math.floor(speed / 2);
}

/** The metadata patch that stores a speed on the token, or clears it. */
export function speedPatch(speed: number | null): { tactical: { speed: number } | null } {
  return { tactical: speed === null ? null : { speed } };
}

/** Hostile tokens are one side; everyone else, the party and its friends, the other. */
export function isHostile(token: Pick<Token, 'disposition'>): boolean {
  return token.disposition === TokenDisposition.HOSTILE;
}

function overlaps(origin: Cell, size: { width: number; height: number }, other: Token): boolean {
  return (
    origin.x < other.position.x + other.size.width &&
    origin.x + size.width > other.position.x &&
    origin.y < other.position.y + other.size.height &&
    origin.y + size.height > other.position.y
  );
}

/** Whether a token is a thing on the map (a cart, a statue, a crate) rather than a creature. */
function isObject(token: Pick<Token, 'type'>): boolean {
  return token.type === TokenType.OBJECT;
}

/**
 * Who stands in a moving token's way: it walks through tokens of its own
 * side and round the others and round objects, and stops on none of them.
 * A downed token holds no square, as in the top-down view. `others` is what
 * this viewer can see: a creature they cannot see does not shape the reach
 * they are shown.
 */
export function reachObstacles(
  moving: Token,
  others: readonly Token[],
  characterHpCache: Record<string, CharacterHpInfo>
): { blocked: (origin: Cell) => boolean; occupied: (origin: Cell) => boolean } {
  const standing = others.filter(
    (token) =>
      token.id !== moving.id &&
      token.layer === moving.layer &&
      !isTokenDowned(token, characterHpCache)
  );
  const opposing = standing.filter((token) => isObject(token) || isHostile(token) !== isHostile(moving));
  return {
    blocked: (origin) => opposing.some((token) => overlaps(origin, moving.size, token)),
    occupied: (origin) => standing.some((token) => overlaps(origin, moving.size, token)),
  };
}
