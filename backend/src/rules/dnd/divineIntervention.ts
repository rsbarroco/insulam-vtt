// ============================================
// Divine Intervention (Cleric 10) and Greater Divine Intervention (Cleric
// 20), SRD 5.2.1
//
// "As a Magic action, choose any Cleric spell of level 5 or lower that
// doesn't require a Reaction to cast. As part of the same action, you cast
// that spell without expending a spell slot or needing Material components."
// Once until a Long Rest. Greater: Wish can be chosen, and the feature is
// then back after 2d4 Long Rests.
//
// The player chooses the spell, which its list then has, cast without a slot
// and as an action; nothing is spent until it is cast.
// ============================================

import { hasFeature, readFeatures } from './featureEffects';
import { resourcesOf } from './resources';
import { findSpell, spellsOfClass } from './spells';

type Sheet = Record<string, unknown>;

export const DIVINE_INTERVENTION = 'Divine Intervention';
/** The token metadata the spell chosen is kept under. */
export const INTERVENTION = 'divineIntervention';

/** The spells a Cleric can choose: its list to level 5, less those cast with a Reaction, and Wish. */
export function interventionSpells(sheet: Sheet): string[] {
  const own = resourcesOf(sheet).find((entry) => entry.name === DIVINE_INTERVENTION);
  if (!own || own.used >= own.max) return [];
  const spells = spellsOfClass('Cleric').filter((spell) => spell.level <= 5 && !/^Reaction/i.test(spell.castingTime));
  return [...(hasFeature(readFeatures(sheet), 'Greater Divine Intervention') ? ['Wish'] : []), ...spells.map((spell) => spell.name)];
}

export function interventionOf(metadata: Record<string, unknown> | null | undefined): string | null {
  const name = metadata?.[INTERVENTION];
  return typeof name === 'string' && findSpell(name) ? name : null;
}
