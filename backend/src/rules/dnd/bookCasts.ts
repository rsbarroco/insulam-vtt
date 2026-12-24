// ============================================
// Casts made from the spells a class keeps, without a slot (SRD 5.2.1)
//
//   • Ritual Adept (Wizard 1): "You can cast any spell as a Ritual if that
//     spell has the Ritual tag and the spell is in your spellbook. You
//     needn't have the spell prepared". The spellbook is the sheet's list.
//   • Natural Recovery (Circle of the Land 6): "You can cast one of the level
//     1+ spells that you have prepared from your Circle Spells feature
//     without expending a spell slot, and you must finish a Long Rest before
//     you do so again." The land is the one the sheet's feature names.
//
// Pure: a sheet in, actions out.
// ============================================

import type { CombatAction } from './actions';
import { landType } from './druid';
import { hasFeature, readFeatures } from './featureEffects';
import { classLevel } from './resources';
import { castsAsRitual } from './spellCasts';
import { landSpellsAt } from './spellChoices';
import { featureCastAction, findSpell, type SheetSpellcasting } from './spells';

type Sheet = Record<string, unknown>;

export const RITUAL_ADEPT = 'Ritual Adept';

function bookRituals(sheet: Sheet): CombatAction[] {
  if (classLevel(sheet, 'Wizard') < 1 || !hasFeature(readFeatures(sheet), RITUAL_ADEPT)) return [];
  const written = (sheet as SheetSpellcasting).spellcasting?.spells ?? [];
  return written.flatMap((entry) => {
    const spell = entry.prepared === false ? findSpell(entry.name) : null;
    if (!spell || spell.level === 0 || !castsAsRitual(spell) || !spell.classes.includes('Wizard')) return [];
    const action = featureCastAction(sheet as SheetSpellcasting, { source: RITUAL_ADEPT, spell: spell.name, atWill: true });
    return action?.cast ? [{ ...action, cast: { ...action.cast, ritual: true as const, longer: action.cast.longer ?? '10 minutes' } }] : [];
  });
}

function circleCasts(sheet: Sheet): CombatAction[] {
  const land = classLevel(sheet, 'Druid') >= 6 && hasFeature(readFeatures(sheet), 'Natural Recovery') ? landType(sheet) : null;
  if (!land) return [];
  return landSpellsAt(land, classLevel(sheet, 'Druid')).flatMap((spell) => {
    const action = spell.level > 0 ? featureCastAction(sheet as SheetSpellcasting, { source: 'Natural Recovery', spell: spell.name }) : null;
    // One use for whichever spell it is.
    return action ? [{ ...action, freeCast: { resource: CIRCLE_CAST } }] : [];
  });
}

/** What the casts of Natural Recovery are counted under. */
export const CIRCLE_CAST = 'Circle spell (Natural Recovery)';

export const bookCasts = (sheet: Sheet): CombatAction[] => [...bookRituals(sheet), ...circleCasts(sheet)];
