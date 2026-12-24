// ============================================
// Spells a class feature or an invocation lets a character cast without a
// slot, by the D&D rules (SRD 5.2.1)
//
//   • At will: Armor of Shadows (Mage Armor on itself), Ascendant Step
//     (Levitate on itself), Mask of Many Faces (Disguise Self), Master of
//     Myriad Forms (Alter Self), Misty Visions (Silent Image), One with
//     Shadows (Invisibility on itself, in Dim Light or Darkness), Otherworldly
//     Leap (Jump on itself), Visions of Distant Realms (Arcane Eye), Whispers
//     of the Grave (Speak with Dead), Pact of the Chain (Find Familiar, as a
//     Magic action).
//   • Once until a Long Rest: Contact Patron (Contact Other Plane, its save
//     succeeding), Faithful Steed (Find Steed), Dragon Companion (Summon
//     Dragon), Gift of the Depths (Water Breathing).
//   • Divine Intervention: a Cleric spell of level 5 or lower chosen as the
//     feature is used, or Wish with Greater Divine Intervention. The one
//     chosen is kept on the token until it is cast.
//
// They are listed beside the sheet's own spells and need no entry among them.
// The spells a feat, a species or a Wizard's Spell Mastery and Signature
// Spells grant are written on the sheet instead (grantedSpells.ts).
//
// Pure.
// ============================================

import { hasFeature, readFeatures } from './featureEffects';

type Sheet = Record<string, unknown>;

export interface FeatureCast {
  /** The feature, which names the cast: "Mage Armor (Armor of Shadows)". */
  source: string;
  spell: string;
  /** Any number of times; otherwise once until a Long Rest. */
  atWill?: true;
  /** On its caster alone. */
  self?: true;
  /** Only in Dim Light or Darkness. */
  dim?: true;
  /** As a Magic action, whatever the spell's own casting time. */
  asAction?: true;
}

export const FEATURE_CASTS: readonly FeatureCast[] = [
  { source: 'Armor of Shadows', spell: 'Mage Armor', atWill: true, self: true },
  { source: 'Ascendant Step', spell: 'Levitate', atWill: true, self: true },
  { source: 'Mask of Many Faces', spell: 'Disguise Self', atWill: true },
  { source: 'Master of Myriad Forms', spell: 'Alter Self', atWill: true },
  { source: 'Misty Visions', spell: 'Silent Image', atWill: true },
  { source: 'One with Shadows', spell: 'Invisibility', atWill: true, self: true, dim: true },
  { source: 'Otherworldly Leap', spell: 'Jump', atWill: true, self: true },
  { source: 'Visions of Distant Realms', spell: 'Arcane Eye', atWill: true },
  { source: 'Whispers of the Grave', spell: 'Speak with Dead', atWill: true },
  { source: 'Pact of the Chain', spell: 'Find Familiar', atWill: true, asAction: true },
  { source: 'Contact Patron', spell: 'Contact Other Plane', asAction: true },
  { source: 'Faithful Steed', spell: 'Find Steed' },
  { source: 'Dragon Companion', spell: 'Summon Dragon' },
  { source: 'Gift of the Depths', spell: 'Water Breathing' },
];

/** The casts without a slot a sheet's features give. */
export function featureCastsOf(sheet: Sheet | null | undefined): FeatureCast[] {
  const features = readFeatures(sheet);
  return features.length === 0 ? [] : FEATURE_CASTS.filter((cast) => hasFeature(features, cast.source));
}

/** The name a cast is listed and its use counted under. */
export const featureCastName = (cast: Pick<FeatureCast, 'spell' | 'source'>): `${string} (${string})` => `${cast.spell} (${cast.source})`;
