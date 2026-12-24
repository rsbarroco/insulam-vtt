// ============================================
// Quivering Palm (Warrior of the Open Hand 17), SRD 5.2.1
//
// A hit with an Unarmed Strike can start vibrations for 4 Focus Points, on
// one creature at a time, for as many days as the Monk's level. An action, or
// one attack of the Attack action, ends them: a Constitution save against
// 10d12 Force damage, half on a success. They can be ended harmlessly.
//
// The vibrations are kept on the Monk's own token, which only its player and
// the DM are sent: nobody else sees them.
// ============================================

import type { CombatAction } from './actions';
import { hasFeature, readFeatures } from './featureEffects';
import { monkSaveDC } from './stunningStrike';
import { classLevel } from './resources';

type Sheet = Record<string, unknown>;

export const QUIVERING_PALM = 'Quivering Palm';
export const QUIVERING_PALM_FOCUS = 4;
/** The token metadata the Monk's vibrations are kept under. */
export const VIBRATIONS = 'vibrations';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Vibrations {
  targetId: string;
  name: string;
  until: number;
}

export const hasQuiveringPalm = (sheet: Sheet | null): boolean => sheet !== null && classLevel(sheet, 'Monk') >= 17 && hasFeature(readFeatures(sheet), QUIVERING_PALM);

export const newVibrations = (sheet: Sheet, target: { id: string; name: string }, now = Date.now()): Vibrations => ({ targetId: target.id, name: target.name, until: now + classLevel(sheet, 'Monk') * DAY_MS });

export function vibrationsOf(metadata: Record<string, unknown> | null | undefined, now = Date.now()): Vibrations | null {
  const kept = metadata?.[VIBRATIONS] as Partial<Vibrations> | undefined;
  return kept && typeof kept.targetId === 'string' && typeof kept.name === 'string' && typeof kept.until === 'number' && kept.until > now ? (kept as Vibrations) : null;
}

/** Ending the vibrations: the save, wherever on the plane the creature is. */
export function quiveringPalmAction(sheet: Sheet, name: string): CombatAction {
  return {
    name: `${QUIVERING_PALM}: end the vibrations`,
    cost: 'action',
    source: 'sheet',
    asAttack: true,
    vibrations: true,
    maxTargets: 1,
    text: `${name} makes a Constitution save, taking 10d12 Force damage on a failure and half as much on a success. An action, or one attack of the Attack action.`,
    save: { ability: 'con', dc: monkSaveDC(sheet), halfOnSuccess: true, damage: [{ roll: { count: 10, sides: 12 }, type: 'force' }] },
  };
}
