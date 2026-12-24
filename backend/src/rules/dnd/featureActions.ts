// ============================================
// The actions a character's features add to its list, beside its attacks and
// spells (SRD 5.2.1): a Dragonborn's Breath Weapon, the features of
// timedFeatures.ts, a Monk's Quivering Palm once its vibrations are set, the
// Cleric spell Divine Intervention brings, and the berries of Goodberry in
// hand.
//
// Pure: the sheet and what its token carries in, actions out.
// ============================================

import type { CombatAction } from './actions';
import { featureCastAction, type SheetSpellcasting } from './spells';
import { bookCasts } from './bookCasts';
import { breathWeaponActions } from './speciesActions';
import { quiveringPalmAction, vibrationsOf } from './quiveringPalm';
import { berriesOf, goodberryAction } from './goodberries';
import { DIVINE_INTERVENTION, interventionOf } from './divineIntervention';
import { resourcesOf } from './resources';
import { timedFeatureActions } from './timedFeatures';

type Sheet = Record<string, unknown>;

export function featureActions(sheet: Sheet, metadata: Record<string, unknown> | null | undefined): CombatAction[] {
  const vibrations = vibrationsOf(metadata);
  const chosen = interventionOf(metadata);
  const left = resourcesOf(sheet).find((entry) => entry.name === DIVINE_INTERVENTION);
  const intervention = chosen && left && left.used < left.max ? featureCastAction(sheet as SheetSpellcasting, { source: DIVINE_INTERVENTION, spell: chosen, asAction: true }) : null;
  return [
    ...breathWeaponActions(sheet),
    ...timedFeatureActions(sheet),
    ...bookCasts(sheet),
    ...(vibrations ? [quiveringPalmAction(sheet, vibrations.name)] : []),
    ...(intervention ? [{ ...intervention, cost: 'action' as const, freeCast: { resource: DIVINE_INTERVENTION } }] : []),
  ];
}

/** What any creature carrying them can do with Goodberry's berries, a character or not. */
export function carriedActions(metadata: Record<string, unknown> | null | undefined, now = Date.now()): CombatAction[] {
  const berries = berriesOf(metadata, now);
  return berries > 0 ? [goodberryAction(berries)] : [];
}
