// ============================================
// Goodberry (SRD 5.2.1): ten berries in the caster's hand, for 24 hours. A
// creature can take a Bonus Action to eat one, which restores 1 Hit Point;
// eaten or not, they are gone when the spell ends.
//
// The berries are kept on the token of the creature that carries them, and
// can be handed to another beside it.
// ============================================

import type { CombatAction } from './actions';

/** The token metadata the berries are kept under. */
export const BERRIES = 'goodberries';
export const BERRIES_MADE = 10;
export const BERRIES_MS = 24 * 60 * 60 * 1000;

interface Berries {
  count: number;
  until: number;
}

const kept = (metadata: Record<string, unknown> | null | undefined, now: number): Berries | null => {
  const own = metadata?.[BERRIES] as Partial<Berries> | undefined;
  return own && Number.isInteger(own.count) && own.count! > 0 && typeof own.until === 'number' && own.until > now ? (own as Berries) : null;
};

/** How many berries a token's creature carries that are still good. */
export const berriesOf = (metadata: Record<string, unknown> | null | undefined, now = Date.now()): number => kept(metadata, now)?.count ?? 0;

/** The berries after some are eaten, given (negative) or received; those received last no longer than they had left. Null for none. */
export function berriesAfter(metadata: Record<string, unknown> | null | undefined, change: number, until: number, now = Date.now()): Berries | null {
  const own = kept(metadata, now);
  const count = (own?.count ?? 0) + change;
  return count > 0 ? { count, until: own ? Math.min(own.until, until) : until } : null;
}

export const berriesUntil = (metadata: Record<string, unknown> | null | undefined, now = Date.now()): number => kept(metadata, now)?.until ?? now + BERRIES_MS;

export const EAT_BERRY = 'Eat one';
export const HAND_BERRIES: Readonly<Record<string, number>> = { 'Hand over 1': 1, 'Hand over 5': 5 };

export function goodberryAction(count: number): CombatAction {
  return {
    name: `Goodberry (${count} left)`,
    cost: 'bonusAction',
    source: 'sheet',
    feature: { id: 'goodberry' },
    rangeFeet: 5,
    text: 'A creature eats one of the berries as a Bonus Action and regains 1 Hit Point, or some are handed to a creature within 5 feet.',
    cast: { kind: 'feature', maxTargets: 1, choice: { label: 'Berries', options: [EAT_BERRY, ...Object.keys(HAND_BERRIES).filter((option) => HAND_BERRIES[option] <= count)] } },
  };
}
