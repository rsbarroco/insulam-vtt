// ============================================
// Class features with a number of uses, by the D&D rules
//
// The features a character spends and gets back on a rest, read from its
// sheet's classes and level (SRD 5.2.1, the class chapters):
//
//   • Second Wind (Fighter 1): uses from the Fighter table's Second Wind
//     column; a Bonus Action that restores 1d10 + Fighter level Hit Points.
//     One use back on a Short Rest, all on a Long Rest.
//   • Action Surge (Fighter 2): one use, two from level 17, once a turn; one
//     more action, not the Magic action. All back on a Short or Long Rest.
//   • Indomitable (Fighter 9): one use, two from level 13, three from 17; a
//     failed saving throw rerolled with a bonus of the Fighter level. All back
//     on a Long Rest.
//   • Rage (Barbarian 1): uses from the Rages column. One back on a Short
//     Rest, all on a Long Rest. (What a Rage does comes with its own rules.)
//   • Bardic Inspiration (Bard 1): as many uses as the Charisma modifier, at
//     least one; all back on a Long Rest, and from level 5 (Font of
//     Inspiration) on a Short Rest too. Its die is the Bardic Die column.
//   • Channel Divinity (Cleric 2, Paladin 3): uses from the class's column,
//     the larger for a gestalt of both. One back on a Short Rest, all on a
//     Long Rest.
//   • Wild Shape (Druid 2): uses from the Wild Shape column. One back on a
//     Short Rest, all on a Long Rest.
//   • Focus Points (Monk 2): the Focus Points column; all back on a Short or
//     Long Rest.
//   • Sorcery Points (Sorcerer 2): the Sorcery Points column; all back on a
//     Long Rest.
//   • Innate Sorcery (Sorcerer 1): two uses; all back on a Long Rest.
//   • Sorcerous Restoration (Sorcerer 5): once, Sorcery Points regained as a
//     Short Rest ends; back on a Long Rest.
//   • Lay on Hands (Paladin 1): a pool of five times the Paladin level in
//     Hit Points, spent a point at a time; all back on a Long Rest.
//   • Paladin's Smite (Paladin 2): Divine Smite cast once without a spell
//     slot; back on a Long Rest.
//   • Favored Enemy (Ranger 1): Hunter's Mark cast without a spell slot, as
//     many times as the column says; all back on a Long Rest.
//   • Tireless (Ranger 10) and Nature's Veil (Ranger 14): as many uses each
//     as the Wisdom modifier, at least one; all back on a Long Rest.
//   • Arcane Recovery (Wizard 1): once, slots recovered as a Short Rest ends;
//     back on a Long Rest.
//   • Overchannel (Evoker 14): no limit of uses, but each use since the last
//     Long Rest is counted (to 20), as the count sets what the next one costs.
//   • Wholeness of Body (Warrior of the Open Hand 6): as many uses as the
//     Wisdom modifier, at least one, for a Monk whose sheet lists the
//     feature; all back on a Long Rest.
//   • Stroke of Luck (Rogue 20): once, a failed D20 Test's d20 becomes a 20;
//     back on a Short or Long Rest.
//   • Intimidating Presence (Berserker 14) and Persistent Rage's regained
//     Rages (Barbarian 15): once each, for a sheet that lists the feature;
//     back on a Long Rest.
//   • Wild Resurgence (Druid 5): once, a use of Wild Shape turned into a
//     level 1 spell slot; back on a Long Rest.
//   • Natural Recovery (Circle of the Land 6, when the sheet lists it): once,
//     slots recovered as a Short Rest ends; back on a Long Rest.
//   • Magical Cunning (Warlock 2): once, Pact Magic slots regained; back on
//     a Long Rest.
//   • Dark One's Own Luck (Fiend Patron 6): as many uses as the Charisma
//     modifier, at least one, for a Warlock whose sheet lists the feature;
//     all back on a Long Rest.
//   • Hurl Through Hell (Fiend Patron 14): once, for a Warlock whose sheet
//     lists the feature; back on a Long Rest.
//   • A granted spell cast without a slot (Magic Initiate, a species'
//     lineage or legacy, Mystic Arcanum): as many casts as the sheet's
//     `spellcasting.grantedSpells` entry says, by the name "Misty Step
//     (Elven Lineage)"; all back on a Long Rest, and a Signature Spell's on
//     a Short Rest too (grantedSpells.ts).
//
// A sheet keeps what it has spent in `featureUses`: { "Second Wind": 1 }.
// A gestalt character is both of its classes at its full level; a multiclass
// one has the levels its build record counts (classPath.ts).
//
// Pure: a sheet in, what it has and what a rest gives back out.
// ============================================

import { columnAt } from './classes';
import { levelsOf, pathOf } from './classPath';
import type { ClassName } from './advancement';
import { featureName, hasFeature, readFeatures } from './featureEffects';
import { featureCastName, featureCastsOf } from './featureCasts';
import { hasFeat } from './feats';
import { speciesUses } from './speciesActions';
import { hasRelentlessEndurance } from './species';

export type ResourceName =
  | 'Second Wind'
  | 'Action Surge'
  | 'Rage'
  | 'Bardic Inspiration'
  | 'Channel Divinity'
  | 'Wild Shape'
  | 'Focus Points'
  | 'Sorcery Points'
  | 'Favored Enemy'
  | 'Lay on Hands'
  | "Paladin's Smite"
  | 'Relentless Endurance'
  | 'Indomitable'
  | 'Arcane Recovery'
  | 'Overchannel'
  | 'Wholeness of Body'
  | 'Stroke of Luck'
  | 'Intimidating Presence'
  | 'Persistent Rage'
  | 'Wild Resurgence'
  | 'Natural Recovery'
  | 'Tireless'
  | "Nature's Veil"
  | 'Innate Sorcery'
  | 'Sorcerous Restoration'
  | 'Magical Cunning'
  | "Dark One's Own Luck"
  | 'Hurl Through Hell'
  // Species traits (speciesActions.ts), and the features of timedFeatures.ts and epicBoons.ts.
  | 'Breath Weapon'
  | 'Draconic Flight'
  | 'Stonecunning'
  | 'Giant Ancestry'
  | 'Large Form'
  | 'Adrenaline Rush'
  | 'Uncanny Metabolism'
  | 'Dragon Wings'
  | 'Holy Nimbus'
  | 'Nature Magician'
  | 'Divine Intervention'
  | 'Gift of the Protectors'
  | 'Improve Fate'
  // A granted spell's cast without a slot: "Misty Step (Elven Lineage)".
  | `${string} (${string})`;

/** The features spent a point at a time, several at once: the rest are spent one use at a time. */
export const POINT_RESOURCES: readonly ResourceName[] = ['Focus Points', 'Sorcery Points', 'Lay on Hands'];

export interface Resource {
  name: ResourceName;
  max: number;
  used: number;
  /** What a Short Rest gives back: one use, all, or none. */
  shortRest: 'one' | 'all' | 'none';
}

type Sheet = Record<string, unknown>;

/** The classes a sheet's "Fighter / Wizard" names, and its level. */
export function classesOf(sheet: Sheet): { classes: string[]; level: number } {
  const classes =
    typeof sheet.class === 'string'
      ? sheet.class
          .split('/')
          .map((name) => name.trim())
          .filter(Boolean)
      : [];
  const level =
    typeof sheet.level === 'number' && Number.isInteger(sheet.level)
      ? Math.max(1, Math.min(20, sheet.level))
      : 1;
  return { classes, level };
}

/**
 * A sheet's level in one class, 0 for a class it does not have: the levels its
 * build record counts (a multiclass character), or the sheet's own level when
 * there is no record (gestalt: each class at full level).
 */
export function classLevel(sheet: Sheet, name: string): number {
  const path = pathOf(sheet);
  if (path) {
    const own = Object.entries(levelsOf(path)).find(([entry]) => entry.toLowerCase() === name.toLowerCase());
    return own?.[1] ?? 0;
  }
  const { classes, level } = classesOf(sheet);
  return classes.some((entry) => entry.toLowerCase() === name.toLowerCase()) ? level : 0;
}

/** A number from a class table's column, 0 where it has a dash. */
const count = (name: Parameters<typeof columnAt>[0], column: string, level: number) =>
  Number(columnAt(name, column, level) ?? 0) || 0;

/** An ability modifier from a sheet's stats: the modifier it writes, or one from the score. */
export function abilityModifier(sheet: Sheet, ability: string): number {
  const stat = (sheet.stats as Record<string, { score?: unknown; modifier?: unknown } | undefined> | undefined)?.[ability];
  if (typeof stat?.modifier === 'number') return stat.modifier;
  if (typeof stat?.score === 'number') return Math.floor((stat.score - 10) / 2);
  return 0;
}

const has = (classes: string[], name: string) =>
  classes.some((entry) => entry.toLowerCase() === name.toLowerCase());

function spent(sheet: Sheet, name: ResourceName): number {
  const uses = (sheet.featureUses ?? {}) as Record<string, unknown>;
  const used = uses[name];
  return typeof used === 'number' && Number.isInteger(used) && used > 0 ? used : 0;
}

/** The features with uses a sheet's classes give at its level, with what is spent. */
export function resourcesOf(sheet: Sheet): Resource[] {
  const { classes } = classesOf(sheet);
  /** The levels in the class whose features are being read. */
  const of = (name: ClassName) => classLevel(sheet, name);
  const out: Resource[] = [];
  const add = (name: ResourceName, max: number, shortRest: Resource['shortRest']) => {
    if (max > 0) out.push({ name, max, used: Math.min(max, spent(sheet, name)), shortRest });
  };
  if (has(classes, 'Fighter')) {
    add('Second Wind', Number(columnAt('Fighter', 'Second Wind', of('Fighter')) ?? 0), 'one');
    add('Action Surge', of('Fighter') >= 17 ? 2 : of('Fighter') >= 2 ? 1 : 0, 'all');
    add('Indomitable', of('Fighter') >= 17 ? 3 : of('Fighter') >= 13 ? 2 : of('Fighter') >= 9 ? 1 : 0, 'none');
  }
  if (has(classes, 'Barbarian'))
    add('Rage', Number(columnAt('Barbarian', 'Rages', of('Barbarian')) ?? 0), 'one');
  if (has(classes, 'Bard'))
    add('Bardic Inspiration', Math.max(1, abilityModifier(sheet, 'charisma')), of('Bard') >= 5 ? 'all' : 'none');
  const divinity = Math.max(
    has(classes, 'Cleric') ? count('Cleric', 'Channel Divinity', of('Cleric')) : 0,
    has(classes, 'Paladin') ? count('Paladin', 'Channel Divinity', of('Paladin')) : 0
  );
  add('Channel Divinity', divinity, 'one');
  if (has(classes, 'Paladin')) add('Lay on Hands', 5 * of('Paladin'), 'none');
  if (has(classes, 'Paladin')) add("Paladin's Smite", of('Paladin') >= 2 ? 1 : 0, 'none');
  if (has(classes, 'Druid')) add('Wild Shape', count('Druid', 'Wild Shape', of('Druid')), 'one');
  if (has(classes, 'Monk')) add('Focus Points', count('Monk', 'Focus Points', of('Monk')), 'all');
  if (has(classes, 'Sorcerer')) add('Sorcery Points', count('Sorcerer', 'Sorcery Points', of('Sorcerer')), 'none');
  // A species trait used once until a Long Rest.
  if (hasRelentlessEndurance(sheet)) add('Relentless Endurance', 1, 'none');
  for (const trait of speciesUses(sheet)) add(trait.name, trait.max, trait.shortRest);
  // Once until a Long Rest each, for a sheet that lists the feature.
  const written = readFeatures(sheet);
  const once = (name: ResourceName, feature: string = name) => {
    if (hasFeature(written, feature)) add(name, 1, 'none');
  };
  once('Uncanny Metabolism');
  once('Dragon Wings');
  once('Holy Nimbus');
  if (of('Druid') >= 20) once('Nature Magician', 'Archdruid');
  once('Divine Intervention');
  once('Gift of the Protectors');
  // Boon of Fate: once until Initiative is rolled or a rest.
  if (hasFeat(written, 'Boon of Fate')) add('Improve Fate', 1, 'all');
  if (has(classes, 'Ranger')) add('Favored Enemy', count('Ranger', 'Favored Enemy', of('Ranger')), 'none');
  if (has(classes, 'Ranger')) {
    const uses = Math.max(1, abilityModifier(sheet, 'wisdom'));
    add('Tireless', of('Ranger') >= 10 ? uses : 0, 'none');
    add("Nature's Veil", of('Ranger') >= 14 ? uses : 0, 'none');
  }
  // Once, until a Long Rest: slots recovered as a Short Rest ends.
  if (has(classes, 'Wizard')) add('Arcane Recovery', 1, 'none');
  // An Evoker's Overchannel has no number of uses: what is counted is how often it was used, which sets its cost.
  if (has(classes, 'Wizard') && hasFeature(readFeatures(sheet), 'Overchannel')) add('Overchannel', 20, 'none');
  // A subclass feature: read from the sheet's features, as the sheet does not say the subclass another way.
  if (has(classes, 'Monk') && of('Monk') >= 6 && hasFeature(readFeatures(sheet), 'Wholeness of Body')) {
    add('Wholeness of Body', Math.max(1, abilityModifier(sheet, 'wisdom')), 'none');
  }
  // Once, until a Short or Long Rest: a failed D20 Test's roll becomes a 20.
  if (has(classes, 'Rogue')) add('Stroke of Luck', of('Rogue') >= 20 ? 1 : 0, 'all');
  // A Barbarian's once-until-a-Long-Rest features, read off the sheet's features.
  if (has(classes, 'Barbarian')) {
    const features = readFeatures(sheet);
    if (hasFeature(features, 'Intimidating Presence')) add('Intimidating Presence', 1, 'none');
    if (hasFeature(features, 'Persistent Rage')) add('Persistent Rage', 1, 'none');
  }
  if (has(classes, 'Druid')) {
    // Once, until a Long Rest: a use of Wild Shape turned into a level 1 spell slot.
    add('Wild Resurgence', of('Druid') >= 5 ? 1 : 0, 'none');
    // A Circle of the Land feature, so only for a sheet that lists it.
    const land = readFeatures(sheet).some((feature) => /\bnatural recovery\b/i.test(feature.name));
    add('Natural Recovery', of('Druid') >= 6 && land ? 1 : 0, 'none');
    // Its other half: one Circle spell cast without a slot (bookCasts.ts).
    add('Circle spell (Natural Recovery)', of('Druid') >= 6 && land ? 1 : 0, 'none');
  }
  if (has(classes, 'Sorcerer')) {
    add('Innate Sorcery', 2, 'none');
    // Once, until a Long Rest: Sorcery Points regained as a Short Rest ends.
    add('Sorcerous Restoration', of('Sorcerer') >= 5 ? 1 : 0, 'none');
  }
  if (has(classes, 'Warlock')) {
    // The Fiend Patron's features are read from the sheet's features, whichever apostrophe they are written with.
    const listed = (name: string) =>
      readFeatures(sheet).some((feature) => featureName(feature.name).toLowerCase().replace(/’/g, "'") === name);
    if (of('Warlock') >= 2) add('Magical Cunning', 1, 'none');
    if (of('Warlock') >= 6 && listed("dark one's own luck")) add("Dark One's Own Luck", Math.max(1, abilityModifier(sheet, 'charisma')), 'none');
    if (of('Warlock') >= 14 && listed('hurl through hell')) add('Hurl Through Hell', 1, 'none');
  }
  for (const cast of featureCastsOf(sheet)) if (!cast.atWill) add(featureCastName(cast), 1, 'none');
  // A granted spell's casts without a slot, back on a Long Rest.
  const granted = (sheet.spellcasting as { grantedSpells?: unknown } | undefined)?.grantedSpells;
  for (const grant of Array.isArray(granted) ? granted : []) {
    const { name, source, freeCasts, shortRest } = (grant ?? {}) as { name?: unknown; source?: unknown; freeCasts?: unknown; shortRest?: unknown };
    if (typeof name !== 'string' || typeof source !== 'string' || typeof freeCasts !== 'number') continue;
    if (!out.some((entry) => entry.name === `${name} (${source})`)) add(`${name} (${source})`, Math.floor(freeCasts), shortRest === true ? 'all' : 'none');
  }
  return out;
}

/** A sheet with `amount` uses (or points) of a feature spent, or why not. */
export function spendResource(
  sheet: Sheet,
  name: ResourceName,
  amount = 1
): { ok: true; sheet: Sheet; left: number } | { ok: false; reason: string } {
  const resource = resourcesOf(sheet).find((entry) => entry.name === name);
  if (!resource) return { ok: false, reason: `The sheet has no ${name}` };
  if (resource.used >= resource.max)
    return { ok: false, reason: `No uses of ${name} left until a rest` };
  if (resource.used + amount > resource.max)
    return { ok: false, reason: `Only ${resource.max - resource.used} ${name} left` };
  const uses = {
    ...((sheet.featureUses ?? {}) as Record<string, unknown>),
    [name]: resource.used + amount,
  };
  return {
    ok: true,
    sheet: { ...sheet, featureUses: uses },
    left: resource.max - resource.used - amount,
  };
}

/** The die a Bard's Bardic Inspiration gives at its level: "d6". */
export function bardicDie(sheet: Sheet): string | null {
  const level = classLevel(sheet, 'Bard');
  if (level === 0) return null;
  return (columnAt('Bard', 'Bardic Die', level) ?? 'D6').toLowerCase();
}

/** The Long Rests still to finish before Divine Intervention is back after a Wish, kept beside its use. */
export const WISH_RESTS = 'Long Rests until Divine Intervention';

/** What a rest gives back: on a Short Rest one use or all, as each feature says; on a Long Rest, all. */
export function restoreResources(
  sheet: Sheet,
  rest: 'short' | 'long'
): { sheet: Sheet; regained: string[] } {
  const regained: string[] = [];
  const uses: Record<string, number> = {};
  // Divine Intervention that granted Wish takes 2d4 Long Rests to come back.
  const rests = Number((sheet.featureUses as Record<string, unknown> | undefined)?.[WISH_RESTS]) || 0;
  const waits = rest === 'short' ? rests : rests - 1;
  for (const resource of resourcesOf(sheet)) {
    if (resource.used === 0) continue;
    if (resource.name === 'Divine Intervention' && waits > 0) {
      uses[resource.name] = resource.used;
      uses[WISH_RESTS] = waits;
      continue;
    }
    if (rest === 'short' && resource.shortRest === 'none') {
      uses[resource.name] = resource.used;
      continue;
    }
    const back = rest === 'long' || resource.shortRest === 'all' ? resource.used : 1;
    if (resource.used - back > 0) uses[resource.name] = resource.used - back;
    regained.push(`${back} ${resource.name}`);
  }
  return { sheet: { ...sheet, featureUses: uses }, regained };
}

/** The damage a Rage adds to a Strength attack, from the Barbarian table's Rage Damage column; 0 without the class. */
export function rageDamage(sheet: Sheet): number {
  const level = classLevel(sheet, 'Barbarian');
  if (level === 0) return 0;
  return Number((columnAt('Barbarian', 'Rage Damage', level) ?? '0').replace('+', '')) || 0;
}

/** The Hit Points Second Wind restores, before the die: the character's Fighter level. */
export function secondWindBonus(sheet: Sheet): number {
  return classLevel(sheet, 'Fighter') || classesOf(sheet).level;
}
