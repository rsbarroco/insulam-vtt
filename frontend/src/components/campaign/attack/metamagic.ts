// ============================================
// Metamagic in the attack menu: which options change a spell, and what is
// sent of the ones chosen. The server checks and prices them.
// ============================================

import type {
  CastingMetamagic,
  CombatActionSummary,
  MetamagicChoice,
  MetamagicOption,
} from '@/types';
import type { Choices } from './choices';

export const METAMAGIC: Record<CastingMetamagic, string> = {
  careful: 'Careful Spell (1)',
  distant: 'Distant Spell (1)',
  extended: 'Extended Spell (1)',
  heightened: 'Heightened Spell (2)',
  quickened: 'Quickened Spell (2)',
  subtle: 'Subtle Spell (1)',
  transmuted: 'Transmuted Spell (1)',
  twinned: 'Twinned Spell (1)',
};

export const METAMAGIC_TITLE =
  'Metamagic, with Sorcery Points, for the spell you cast: Careful protects the other creatures the area catches, Heightened gives this creature Disadvantage on its save, Distant doubles the range, Extended doubles how long it lasts, Quickened casts it as a Bonus Action, Subtle needs no words and cannot be countered, Transmuted changes its Acid, Cold, Fire, Lightning, Poison or Thunder damage to another of those types, Twinned takes one creature more.';

/** Whether a higher slot aims the spell at one more creature, which is what Twinned Spell changes. */
const takesMore = (action: CombatActionSummary) =>
  (action.buff?.perSlotLevel ?? 0) > 0 ||
  (action.cast?.perSlotLevel ?? 0) > 0 ||
  action.save?.targetsPerSlot === true;

/** The caster's options that can change this spell. */
export const optionsFor = (
  action: CombatActionSummary,
  known: readonly CastingMetamagic[]
): CastingMetamagic[] =>
  action.spell ? known.filter((option) => option !== 'twinned' || takesMore(action)) : [];

/** One effective level more for a Twinned Spell: a creature more, with the same slot. */
export const twinned = (choices: Pick<Choices, 'meta' | 'metaSecond'>) =>
  choices.meta === 'twinned' || choices.metaSecond === 'twinned' ? 1 : 0;

/** The field to send, or nothing. Heightened picks the creature the menu is on, Careful the others of the area. */
export function metamagicOf(
  action: CombatActionSummary,
  choices: Choices,
  targetId: string,
  targetIds: readonly string[] = []
): { metamagic?: MetamagicChoice } {
  if (!action.spell || !choices.meta) return {};
  const made = (option: CastingMetamagic): MetamagicOption => {
    const picks =
      option === 'heightened'
        ? targetIds.filter((id) => id === targetId)
        : option === 'careful'
          ? targetIds.filter((id) => id !== targetId)
          : null;
    return {
      option,
      ...(picks?.length ? { targetIds: picks } : {}),
      ...(option === 'transmuted' ? { damageType: choices.transmuteTo } : {}),
    };
  };
  const { meta, metaSecond } = choices;
  return {
    metamagic: { ...made(meta), ...(metaSecond ? { also: made(metaSecond) } : {}) },
  };
}
