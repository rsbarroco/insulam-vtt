/**
 * Every choice the reference document gives a character is asked.
 *
 * Walks the text of every class, subclass, species, background and feat for
 * words that give a choice, and holds each to one of three answers: a choice
 * of featureChoices.ts, a part of the builder's form with its own rule, or a
 * choice made in play, with what it is. A text not listed here fails, so a
 * change of the data cannot leave a choice out without a word.
 */
import { allClasses } from '../classes';
import { FEATURE_CHOICES } from '../featureChoices';
import { allBackgrounds, allFeats, allSpecies } from '../origins';

const CHOICE = /\b(choose|choice|choosing|select)\b/i;

/** Asked by these choices. */
const ASKED: Record<string, string[]> = {
  'Barbarian: Primal Knowledge': ['primalKnowledge'],
  'Bard: Tool Proficiencies': ['bardInstruments'],
  'Bard: Expertise': ['bardExpertise'],
  'Bard: Bonus Proficiencies': ['bonusProficiencies'],
  'Bard: Magical Discoveries': ['magicalDiscoveries'],
  'Cleric: Divine Order': ['divineOrder'],
  'Cleric: Blessed Strikes': ['blessedStrikes'],
  'Druid: Primal Order': ['primalOrder'],
  'Druid: Wild Shape': ['wildShapeForms'],
  'Druid: Circle of the Land Spells': ['landType'],
  'Druid: Elemental Fury': ['elementalFury'],
  'Fighter: Fighting Style': ['fightingStyleFighter'],
  'Fighter: Additional Fighting Style': ['additionalFightingStyle'],
  'Monk: Tool Proficiencies': ['monkTool'],
  'Paladin: Fighting Style': ['fightingStylePaladin', 'blessedWarrior'],
  'Ranger: Fighting Style': ['fightingStyleRanger', 'druidicWarrior'],
  'Ranger: Deft Explorer': ['deftExplorerExpertise', 'deftExplorerLanguages'],
  'Ranger: Expertise': ['rangerExpertise'],
  'Ranger: Hunter’s Prey': ['huntersPrey'],
  'Ranger: Defensive Tactics': ['defensiveTactics'],
  'Rogue: Expertise': ['rogueExpertise'],
  'Rogue: Thieves’ Cant': ['thievesCant'],
  'Sorcerer: Metamagic': ['metamagic'],
  'Sorcerer: Elemental Affinity': ['elementalAffinity'],
  'Warlock: Eldritch Invocations': ['eldritchInvocations'],
  'Warlock: Fiendish Resilience': ['fiendishResilience'],
  'Warlock: Pact of the Tome': ['tomeCantrips', 'tomeRituals'],
  'Wizard: Scholar': ['scholar'],
  'Wizard: Evocation Savant': ['evocationSavant'],
  'Wizard: Spell Mastery': ['spellMastery1', 'spellMastery2'],
  'Wizard: Signature Spells': ['signatureSpells'],
  'Dragonborn: Draconic Ancestry': ['draconicAncestry'],
  'Elf: Elven Lineage': ['elvenLineage'],
  'Elf: Keen Senses': ['keenSenses'],
  'Gnome: Gnomish Lineage': ['gnomishLineage'],
  'Goliath: Giant Ancestry': ['giantAncestry'],
  'Human: Skillful': ['skillful'],
  'Human: Versatile': ['versatile'],
  'Tiefling: Fiendish Legacy': ['fiendishLegacy'],
  'Soldier: toolProficiency': ['gamingSet'],
  'Skilled: text': ['skilled'],
};

/** Asked by a part of the builder's form of its own, and checked by buildCharacter.ts. */
const FORM: ReadonlyArray<[RegExp, string]> = [
  [/: Skill Proficiencies$/, 'skills'],
  [/: Starting Equipment$/, 'equipment'],
  [/^(Acolyte|Criminal|Sage|Soldier): equipment$/, 'equipment'],
  [/: Weapon Mastery$/, 'masteries'],
  [/: (Spellcasting|Pact Magic|Magical Secrets|Mystic Arcanum)$/, 'spells'],
  [/ Subclass$/, 'the subclass of the reference document; another is chosen on gaining the level'],
  [/: (Ability Score Improvement|Epic Boon)$/, 'improvements'],
  [/^Magic Initiate: /, 'magicInitiate'],
  [/^(Ability Score Improvement|Boon of .*|Grappler): /, 'the points of a feat'],
  // Each eligible cantrip and each Origin feat is an invocation of its own in `eldritchInvocations`.
  [/^Warlock: (Agonizing Blast|Eldritch Spear|Repelling Blast|Lessons of the First Ones)$/, 'eldritchInvocations'],
];

/** Chosen each time it is used, in play. */
const IN_PLAY = [
  'Barbarian: Brutal Strike', 'Barbarian: Intimidating Presence', 'Cleric: Channel Divinity', 'Cleric: Divine Intervention', 'Cleric: Greater Divine Intervention',
  'Cleric: Preserve Life', 'Druid: Archdruid', 'Druid: Land’s Aid', 'Druid: Natural Recovery', 'Druid: Nature’s Ward', 'Monk: Deflect Attacks', 'Monk: Empowered Strikes',
  'Monk: Heightened Focus', 'Dragonborn: Breath Weapon', 'Paladin: Channel Divinity', 'Sorcerer: Careful Spell', 'Warlock: Investment of the Chain Master', 'Warlock: Lifedrinker',
  'Warlock: Pact of the Blade', 'Warlock: Pact of the Chain', 'Wizard: Arcane Recovery', 'Wizard: Sculpt Spells',
];

const text = (value: unknown) => JSON.stringify(value);
const TEXTS: Array<[string, string]> = [
  ...allClasses().flatMap((entry): Array<[string, string]> => [
    ...Object.entries(entry.coreTraits).map(([key, value]): [string, string] => [`${entry.name}: ${key}`, text(value)]),
    ...[...entry.features, ...entry.subclass.features].map((feature): [string, string] => [`${entry.name}: ${feature.name}`, text(feature.text)]),
    ...entry.optionLists.flatMap((list) => list.options.map((option): [string, string] => [`${entry.name}: ${option.name}`, text(option.text)])),
  ]),
  ...allSpecies().flatMap((entry) => entry.traits.map((trait): [string, string] => [`${entry.name}: ${trait.name}`, text(trait)])),
  ...allBackgrounds().flatMap((entry) => Object.entries(entry).map(([key, value]): [string, string] => [`${entry.name}: ${key}`, text(value)])),
  ...allFeats().flatMap((feat): Array<[string, string]> => [
    [`${feat.name}: text`, text(feat.description)],
    ...feat.benefits.map((benefit): [string, string] => [`${feat.name}: ${benefit.name}`, text(benefit.text)]),
  ]),
];
const GIVING = [...new Set(TEXTS.filter(([, words]) => CHOICE.test(words)).map(([where]) => where))];

it.each(GIVING)('%s', (where) => {
  const answers = [where in ASKED, FORM.some(([pattern]) => pattern.test(where)), IN_PLAY.includes(where)];
  expect(answers.filter(Boolean)).toHaveLength(1);
});

it('lists nothing the document does not have, and no choice that is not asked', () => {
  const all = new Set(TEXTS.map(([where]) => where));
  expect([...Object.keys(ASKED), ...IN_PLAY].filter((where) => !all.has(where))).toEqual([]);
  const ids = FEATURE_CHOICES.filter((choice) => choice.asked).map((choice) => choice.id);
  expect(Object.values(ASKED).flat().filter((id) => !ids.includes(id))).toEqual([]);
});

it('has a choice for the ones the text gives in other words', () => {
  // Languages come with the character ("Character Creation", step 2), a size with "Medium or Small", a multiclass's skill with "Multiclassing".
  const listed = new Set(Object.values(ASKED).flat());
  const rest = FEATURE_CHOICES.filter((choice) => choice.asked && !listed.has(choice.id)).map((choice) => choice.id);
  expect(rest.sort()).toEqual(['humanSize', 'languages', 'multiclassSkillBard', 'multiclassSkillRanger', 'multiclassSkillRogue', 'tieflingSize']);
  for (const species of allSpecies()) {
    expect(FEATURE_CHOICES.some((choice) => choice.species === species.name && choice.id.endsWith('Size'))).toBe(/ or /.test(species.size));
  }
});
