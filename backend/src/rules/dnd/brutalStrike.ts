// ============================================
// Brutal Strike (Barbarian 9), by the D&D rules (SRD 5.2.1)
//
// On a turn it attacks recklessly, the Barbarian can forgo any Advantage on
// one Strength-based attack roll that has no Disadvantage. If that roll hits,
// the target takes an extra 1d10 damage of the weapon's type (2d10 from level
// 17) and one Brutal Strike effect:
//
//   • Forceful Blow: the target is pushed 15 feet straight away.
//   • Hamstring Blow: the target's Speed is 15 feet lower until the start of
//     the Barbarian's next turn (only the most recent one counts).
//
// Improved Brutal Strike adds two effects at level 13, and at level 17 two
// different effects on one hit:
//
//   • Staggering Blow: the target has Disadvantage on its next saving throw
//     and makes no Opportunity Attacks until the Barbarian's next turn.
//   • Sundering Blow: before then, the next attack roll another creature makes
//     against the target has +5.
// ============================================

import type { DamageComponent } from './actions';
import type { DamageType } from './damage';
import { classLevel } from './resources';

type Sheet = Record<string, unknown>;

export const BRUTAL_EFFECTS = ['forceful', 'hamstring', 'staggering', 'sundering'] as const;
export type BrutalEffect = (typeof BRUTAL_EFFECTS)[number];

/** Why a sheet cannot use these effects on one hit, or null. */
export function brutalRefusal(sheet: Sheet, effects: readonly BrutalEffect[]): string | null {
  const level = classLevel(sheet, 'Barbarian');
  if (level < 13 && effects.some((effect) => effect === 'staggering' || effect === 'sundering')) return 'Staggering Blow and Sundering Blow come with Improved Brutal Strike, at Barbarian level 13';
  if (new Set(effects).size > (level >= 17 ? 2 : 1)) return 'Two Brutal Strike effects on one hit come at Barbarian level 17';
  return null;
}

/** The effects a sheet can use, and how many on one hit. */
export const brutalChoices = (sheet: Sheet): { brutalEffects: BrutalEffect[]; brutalLimit: 1 | 2 } => ({
  brutalEffects: BRUTAL_EFFECTS.filter((effect) => brutalRefusal(sheet, [effect]) === null),
  brutalLimit: classLevel(sheet, 'Barbarian') >= 17 ? 2 : 1,
});

/** How far Forceful Blow pushes, and what Hamstring Blow takes off a Speed. */
export const FORCEFUL_FEET = 15;
export const HAMSTRING_FEET = 15;

/** The extra damage of a Brutal Strike: 1d10 of the weapon's type, 2d10 from Barbarian 17. */
export function brutalStrikeDamage(sheet: Sheet, type: DamageType | null): DamageComponent {
  return { roll: { count: classLevel(sheet, 'Barbarian') >= 17 ? 2 : 1, sides: 10 }, type: type ?? 'bludgeoning' };
}

export const BRUTAL_LABELS: Readonly<Record<BrutalEffect, string>> = {
  forceful: 'Forceful Blow',
  hamstring: 'Hamstring Blow',
  staggering: 'Staggering Blow',
  sundering: 'Sundering Blow',
};
