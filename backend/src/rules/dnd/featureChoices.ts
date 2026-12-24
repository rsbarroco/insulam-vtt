// ============================================
// The options a feature makes a character choose, and the name each is
// written under
//
// Several features give one of a few options (Blessed Strikes, Hunter's
// Prey), a list to pick from (Metamagic, Eldritch Invocations, a Fighting
// Style feat) or a type (Elemental Affinity, Fiendish Resilience, a
// Dragonborn's ancestor). The rules modules read which one a character took
// from the sheet: a feature's name, or the species written as `race`. This is
// the one table of those choices: what is offered, at which level, and the
// exact name the sheet gets for each option.
//
// The guided builder asks from it and writes from it (buildCharacter.ts), and
// the sheet editor offers the same names for a feature already on a sheet.
// `__tests__/featureChoices.test.ts` holds every name here against the
// function that reads it, so a reader and this table cannot drift apart.
//
// Every other choice a species, a background, a class or a feat asks is here
// too: a skill, an Expertise, a tool, a language, a spell or an origin feat it
// gives (`grants` on the option). Those name no feature of their own: the
// build writes them where they belong (the skill's proficiency, the spell
// list) and notes them in the text of the feature that gave them.
// `__tests__/everyChoice.test.ts` walks the whole of the document's
// classes, subclasses, species, backgrounds and feats, and holds each sentence
// that asks for a choice against this table or against the reason it is not
// one to make here.
//
// A choice made outside this table: the classes' skills, the spells of a
// Spellcasting feature (spellChoices.ts), Magic Initiate's (grantedSpells.ts),
// the weapons of Weapon Mastery (startingEquipment.ts), feats and ability
// scores (buildCharacter.ts).
//
// Pure.
// ============================================

import { SRD_WEAPONS } from '../../utils/srdWeapons';
import { CLASS_NAMES, MAX_LEVEL, type ClassName } from './advancement';
import type { ClassLevels } from './classPath';
import { columnAt, findClass } from './classes';
import { DAMAGE_TYPES } from './damage';
import { featsOf, findBackground, findFeat, findSpecies } from './origins';
import {
  ALL_TOOLS, ARTISANS_TOOLS, classSkillChoices, GAMING_SETS, MUSICAL_INSTRUMENTS, RARE_LANGUAGES, SKILL_KEYS, skillLabel, STANDARD_LANGUAGES, type Skill,
} from './skills';
import { classSpellcasting } from './spellChoices';
import { allSpells, type Spell } from './spells';
import { wildShapeForms } from './wildShape';

/** What an option gives besides a name: written into the part of the sheet it belongs to. */
export interface Grant {
  skill?: Skill;
  /** Expertise in a skill the character is proficient in. */
  expertise?: Skill;
  tool?: string;
  language?: string;
  /** An origin feat, with whatever that feat chooses. */
  feat?: string;
  /** A spell or cantrip, by name. Where it goes is the choice's `spell`. */
  spell?: string;
}

/** How the spells a choice gives are kept. */
export interface GrantedAs {
  /** The class they count for. */
  class: ClassName;
  /** Beside the class's own numbers as a granted spell of this source; without one, into a Wizard's spellbook. */
  source?: string;
  /** Casts without a slot until a Long Rest, or a Short one with `shortRest`. */
  freeCasts?: number;
  shortRest?: boolean;
  /** Chosen among the spells of the Wizard's spellbook. */
  fromBook?: boolean;
}

export interface ChoiceOption {
  /** What the form shows and sends back: "Divine Strike". One of a kind within its choice. */
  label: string;
  /** What the sheet gets, in full: "Blessed Strikes: Divine Strike (Cleric 7)". */
  name: string;
  /** The rule's own text, for the feature's description. */
  text: string[];
  /** What it is a variant of, when several options are one thing with a detail: "Agonizing Blast". */
  group?: string;
  /** Whether more than one option of the group can be taken. */
  repeatable?: boolean;
  /** The class level it needs. */
  minLevel?: number;
  /** The group of another option of the same choice that must be taken with it. */
  needs?: string;
  /** Cantrips of the class's list it adds to those the class table gives: a Thaumaturge's one. */
  cantrips?: number;
  /** Training it adds to the classes' Core Traits, as they word it: a Protector's "Martial weapons". */
  training?: { armor?: string; weapons?: string };
  grants?: Grant;
}

export interface FeatureChoice {
  id: string;
  /** What the form heads it with. */
  title: string;
  /** What gives it: a class at a level, a feat, or a species. */
  class?: ClassName;
  feat?: string;
  species?: string;
  background?: string;
  /** Every character has it. */
  everyone?: boolean;
  /** Only with this option of another choice taken: the cantrips of a Blessed Warrior. */
  when?: { choice: string; option: string };
  /**
   * What a character that multiclasses into the class gets instead of
   * `counts`: a Bard's one instrument. A choice of the Core Traits, which only
   * a first class gives in full.
   */
  multiclass?: number;
  /** The class level it first comes at; 1 for a feat or a species. */
  level: number;
  /** How many options a character has taken by each level, level 1 first. */
  counts: number[];
  /**
   * Where an option goes: over the name of the feature that gives it
   * (`renames`), beside it as a feature of its own (`adds`), after the
   * species as the sheet's `race`, or into the part of the sheet its `grants`
   * belong to, noted in the feature's text (`grants`).
   */
  writes: 'renames' | 'adds' | 'race' | 'grants';
  /** The feature a `renames` choice renames, or a `grants` choice is noted in, as the class, the species or the feat names it. */
  feature?: string;
  /** How a `spell` it grants is kept. */
  spell?: GrantedAs;
  /** Each option was chosen at the level that gave it and stays: how many can need a level is what the levels since then gave. */
  kept?: boolean;
  /** One option can be replaced whenever the character gains a level in the class. */
  swap?: boolean;
  /** False when the builder works it out from another choice instead of asking. */
  asked: boolean;
  options: ChoiceOption[];
}

const titled = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const plain = (name: string) => name.trim().toLowerCase().replace(/[’']/g, "'");
const from = (level: number, count = 1) => Array.from({ length: MAX_LEVEL }, (_, index) => (index + 1 >= level ? count : 0));

/** A class feature's paragraphs, its subclass's among them. */
export function featureText(name: ClassName, feature: string): string[] {
  const found = findClass(name);
  const all = found ? [...found.features, ...found.subclass.features] : [];
  return all.find((entry) => plain(entry.name) === plain(feature))?.text ?? [];
}

/** The paragraph of a feature that starts with an option's name: "Divine Strike. Once on each of your turns…". */
const optionText = (text: readonly string[], option: string) => text.filter((paragraph) => plain(paragraph).startsWith(`${plain(option)}.`));

/**
 * One of a class feature's options, written over the feature's name:
 * "Blessed Strikes: Divine Strike (Cleric 7)". With `bare`, the option goes
 * in brackets and nothing follows it, "Fiendish Resilience (Fire)": the
 * Warlock's reader takes what the brackets hold, and only at the name's end.
 */
function oneOf(id: string, name: ClassName, level: number, feature: string, options: readonly string[], bare = false): FeatureChoice {
  const text = featureText(name, feature);
  return {
    id,
    title: feature,
    class: name,
    level,
    counts: from(level),
    writes: 'renames',
    feature,
    asked: true,
    options: options.map((option) => {
      const own = optionText(text, option);
      return {
        label: option,
        name: bare ? `${feature} (${option})` : `${feature}: ${option} (${name} ${level})`,
        text: own.length > 0 ? own : text,
      };
    }),
  };
}

const featText = (name: string): string[] => {
  const feat = findFeat(name);
  return feat ? [feat.description, ...feat.benefits.map((benefit) => `${benefit.name}. ${benefit.text}`)].filter(Boolean) : [];
};

/** A Fighting Style feat, listed as the builder lists any feat; or the option a Paladin or a Ranger can take instead. */
function fightingStyle(id: string, name: ClassName, level: number, feature: string, instead?: string): FeatureChoice {
  const text = featureText(name, 'Fighting Style');
  return {
    id,
    title: feature,
    class: name,
    level,
    counts: from(level),
    writes: 'adds',
    asked: true,
    options: [
      ...featsOf('Fighting Style').map((feat) => ({ label: feat.name, name: `${feat.name} (Fighting Style feat)`, text: featText(feat.name) })),
      ...(instead ? [{ label: instead, name: `Fighting Style: ${instead} (${name} ${level})`, text: optionText(text, instead) }] : []),
    ],
  };
}

/** The Warlock cantrips of the reference document an invocation can be taken for. */
const BLAST_CANTRIPS: Readonly<Record<string, readonly string[]>> = {
  // A Warlock cantrip that deals damage.
  'Agonizing Blast': ['Eldritch Blast', 'Chill Touch', 'Poison Spray'],
  // The same, through an attack roll.
  'Repelling Blast': ['Eldritch Blast', 'Chill Touch', 'Poison Spray'],
  // One that deals damage and has a range of 10 feet or more.
  'Eldritch Spear': ['Eldritch Blast', 'Poison Spray'],
};

/**
 * The Eldritch Invocations, each under its own name with nothing after it,
 * as the Warlock's readers take them. Agonizing Blast and Repelling Blast
 * name their cantrip in brackets; Pact of the Blade can name the weapon.
 */
function invocations(): FeatureChoice {
  const list = findClass('Warlock')?.optionLists.find((entry) => /invocation/i.test(entry.name))?.options ?? [];
  const options: ChoiceOption[] = [];
  for (const entry of list) {
    const level = /Level (\d+)\+ Warlock/.exec(entry.prerequisite ?? '');
    const other = /,\s*(.+?) Invocation$/.exec(entry.prerequisite ?? '');
    const shared = {
      text: entry.text,
      ...(level ? { minLevel: Number(level[1]) } : {}),
      ...(other ? { needs: other[1] } : {}),
    };
    if (entry.name === 'Lessons of the First Ones') {
      for (const feat of featsOf('Origin')) {
        const name = `${entry.name} (${feat.name})`;
        options.push({ label: name, name, group: entry.name, repeatable: true, grants: { feat: feat.name }, ...shared });
      }
      continue;
    }
    const cantrips = BLAST_CANTRIPS[entry.name];
    if (cantrips) {
      for (const cantrip of cantrips) {
        const name = `${entry.name} (${cantrip})`;
        options.push({ label: name, name, group: entry.name, repeatable: true, ...shared });
      }
    } else if (entry.name === 'Pact of the Blade') {
      // Without a weapon, the pact weapon is the attack with "pact" in its own name.
      options.push({ label: entry.name, name: entry.name, group: entry.name, ...shared });
      for (const weapon of SRD_WEAPONS.filter((candidate) => candidate.kind === 'melee')) {
        const name = `${entry.name} (${weapon.name})`;
        options.push({ label: name, name, group: entry.name, ...shared });
      }
    } else {
      options.push({ label: entry.name, name: entry.name, group: entry.name, ...shared });
    }
  }
  return {
    id: 'eldritchInvocations',
    title: 'Eldritch Invocations',
    class: 'Warlock',
    level: 1,
    counts: Array.from({ length: MAX_LEVEL }, (_, index) => Number(columnAt('Warlock', 'Eldritch Invocations', index + 1)) || 0),
    writes: 'adds',
    asked: true,
    swap: true,
    options,
  };
}

/** Metamagic: two options at Sorcerer level 2, two more at 10 and at 17, each listed as "Metamagic: Careful Spell". */
function metamagic(): FeatureChoice {
  const list = findClass('Sorcerer')?.optionLists.find((entry) => /metamagic/i.test(entry.name))?.options ?? [];
  return {
    id: 'metamagic',
    title: 'Metamagic',
    class: 'Sorcerer',
    level: 2,
    counts: Array.from({ length: MAX_LEVEL }, (_, index) => (index + 1 >= 17 ? 6 : index + 1 >= 10 ? 4 : index + 1 >= 2 ? 2 : 0)),
    writes: 'adds',
    asked: true,
    swap: true,
    options: list.map((entry) => ({
      label: entry.name,
      name: `Metamagic: ${entry.name}`,
      text: [...(entry.cost ? [`Cost: ${entry.cost}`] : []), ...entry.text],
    })),
  };
}

/** What a species trait's own options choose, written after the species as the sheet's `race`: "Gnome (Forest Gnome)". */
function speciesTraitChoice(id: string, species: string, trait: string): FeatureChoice {
  const options = findSpecies(species)?.traits.find((entry) => entry.name === trait)?.options ?? [];
  return {
    id,
    title: trait,
    species,
    level: 1,
    counts: from(1),
    writes: 'race',
    asked: true,
    options: options.map((option) => ({ label: option.name, name: `${species} (${option.name})`, text: [option.text] })),
  };
}

/** A Divine Order or a Primal Order: what each option adds, besides its name. */
function order(id: string, name: ClassName, feature: string, extras: Record<string, Pick<ChoiceOption, 'cantrips' | 'training'>>): FeatureChoice {
  const choice = oneOf(id, name, 1, feature, Object.keys(extras));
  return { ...choice, options: choice.options.map((option) => ({ ...option, ...extras[option.label] })) };
}

/** What a species chooses, written after it as the sheet's `race`: "Dragonborn (Red)". */
function speciesChoice(id: string, species: string, title: string, table: string, key: 'dragon' | 'name'): FeatureChoice {
  const rows = (findSpecies(species)?.tables?.[table] ?? []) as Array<Record<string, string | undefined>>;
  return {
    id,
    title,
    species,
    level: 1,
    counts: from(1),
    writes: 'race',
    asked: true,
    options: rows.flatMap((row) => {
      const value = row[key];
      if (!value) return [];
      const text = row.damageType ? `${row.damageType} damage.` : (row.level1 ?? '');
      return [{ label: value, name: `${species} (${value})`, text: text ? [text] : [] }];
    }),
  };
}

/** Options that grant something and name no feature: a skill, a tool, a language, a spell. */
const granting = (key: keyof Grant, values: readonly string[], label: (value: string) => string = (value) => value): ChoiceOption[] =>
  values.map((value) => ({ label: label(value), name: label(value), text: [], grants: { [key]: value } }));
const skillsOf = (skills: readonly Skill[] | 'any') => granting('skill', skills === 'any' ? SKILL_KEYS : skills, (skill) => skillLabel(skill as Skill));
const expertiseIn = (skills: readonly Skill[] = SKILL_KEYS) => granting('expertise', skills, (skill) => skillLabel(skill as Skill));

type Source = Pick<FeatureChoice, 'class' | 'feat' | 'species' | 'background' | 'everyone'>;
/** A choice whose options grant something. `counts` is one number from its level on, or [level, count] steps. */
function grant(
  id: string,
  title: string,
  source: Source,
  level: number,
  counts: number | ReadonlyArray<readonly [number, number]>,
  options: ChoiceOption[],
  more: Partial<FeatureChoice> = {}
): FeatureChoice {
  const steps = typeof counts === 'number' ? [[level, counts] as const] : counts;
  return {
    id,
    title,
    ...source,
    level,
    counts: Array.from({ length: MAX_LEVEL }, (_, index) => steps.reduce((sum, [at, count]) => (index + 1 >= at ? count : sum), 0)),
    writes: 'grants',
    asked: true,
    options,
    ...more,
  };
}

/** Spells as options, each from the class level that has slots for it. */
function spellOptions(caster: ClassName, spells: readonly Spell[]): ChoiceOption[] {
  const highest = classSpellcasting(caster)?.maxSpellLevel ?? [];
  return spells.map((spell) => {
    const level = spell.level === 0 ? 1 : highest.findIndex((max) => max >= spell.level) + 1;
    return { label: spell.name, name: spell.name, text: [], grants: { spell: spell.name }, ...(level > 1 ? { minLevel: level } : {}) };
  });
}
const spellsOf = (lists: readonly ClassName[], levels: readonly number[], also: (spell: Spell) => boolean = () => true) =>
  allSpells().filter((spell) => levels.includes(spell.level) && spell.classes.some((name) => (lists as readonly string[]).includes(name)) && also(spell));
const castWithAnAction = (spell: Spell) => /^Action/.test(spell.castingTime);
const ANY_LEVEL = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The size a species lets its player choose: "Medium (about 4–7 feet tall) or Small (about 2–4 feet tall)". */
function sizeChoice(id: string, species: string): FeatureChoice {
  const found = findSpecies(species);
  return {
    id,
    title: 'Size',
    species,
    level: 1,
    counts: from(1),
    writes: 'adds',
    asked: true,
    options: [...(found?.size ?? '').matchAll(/(Medium|Small) \(([^)]+)\)/g)].map(([, size, height]) => ({
      label: size,
      name: `Size: ${size} (${species})`,
      text: [`You are ${size}, ${height}.`],
    })),
  };
}

/** The Beast forms a Druid knows, each from the Druid level its Challenge Rating or its Fly Speed comes at. */
function beastForms(): ChoiceOption[] {
  const first = new Map<string, number>();
  for (const level of [2, 4, 8]) {
    for (const name of wildShapeForms({ class: 'Druid', level })) if (!first.has(name)) first.set(name, level);
  }
  return [...first].map(([name, minLevel]) => ({ label: name, name, text: [], minLevel }));
}

/** A Goliath's boon, written over the trait's name: "Giant Ancestry: Fire’s Burn (Goliath)". */
function giantAncestry(): FeatureChoice {
  const trait = findSpecies('Goliath')?.traits.find((entry) => entry.name === 'Giant Ancestry');
  return {
    id: 'giantAncestry',
    title: 'Giant Ancestry',
    species: 'Goliath',
    level: 1,
    counts: from(1),
    writes: 'renames',
    feature: 'Giant Ancestry',
    asked: true,
    options: (trait?.options ?? []).map((option) => ({
      label: option.name,
      name: `Giant Ancestry: ${option.name.replace(/\s*\(.*\)$/, '')} (Goliath)`,
      text: [
        'You can use it a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.',
        option.text,
      ],
    })),
  };
}

/** Spell Mastery is cast at will. The sheet counts casts, so it is given more than a day of fighting takes. */
export const AT_WILL = 20;

const LANGUAGES = [...STANDARD_LANGUAGES, ...RARE_LANGUAGES];

const IRRESISTIBLE_OFFENSE = 'Boon of Irresistible Offense';

/** Every choice, in the order the form asks them. */
export const FEATURE_CHOICES: readonly FeatureChoice[] = [
  grant('languages', 'Languages, besides Common', { everyone: true }, 1, 2, granting('language', STANDARD_LANGUAGES)),
  grant('gamingSet', 'Gaming Set', { background: 'Soldier' }, 1, 1, granting('tool', GAMING_SETS, (set) => `Gaming Set (${set})`)),
  speciesChoice('draconicAncestry', 'Dragonborn', 'Draconic Ancestry', 'Draconic Ancestors', 'dragon'),
  speciesChoice('fiendishLegacy', 'Tiefling', 'Fiendish Legacy', 'Fiendish Legacies', 'name'),
  speciesChoice('elvenLineage', 'Elf', 'Elven Lineage', 'Elven Lineages', 'name'),
  speciesTraitChoice('gnomishLineage', 'Gnome', 'Gnomish Lineage'),
  grant('keenSenses', 'Keen Senses', { species: 'Elf' }, 1, 1, skillsOf(['insight', 'perception', 'survival']), { feature: 'Keen Senses' }),
  giantAncestry(),
  sizeChoice('humanSize', 'Human'),
  sizeChoice('tieflingSize', 'Tiefling'),
  grant('skillful', 'Skillful', { species: 'Human' }, 1, 1, skillsOf('any'), { feature: 'Skillful' }),
  grant('versatile', 'Versatile: an origin feat', { species: 'Human' }, 1, 1, granting('feat', featsOf('Origin').map((feat) => feat.name)), { feature: 'Versatile' }),
  grant('primalKnowledge', 'Primal Knowledge', { class: 'Barbarian' }, 3, 1, skillsOf(classSkillChoices('Barbarian').among), { feature: 'Primal Knowledge' }),
  grant('bardInstruments', 'Musical Instruments', { class: 'Bard' }, 1, 3, granting('tool', MUSICAL_INSTRUMENTS), { multiclass: 1 }),
  grant('multiclassSkillBard', 'Skill of a new Bard', { class: 'Bard' }, 1, 0, skillsOf('any'), { multiclass: 1 }),
  grant('bardExpertise', 'Expertise', { class: 'Bard' }, 2, [[2, 2], [9, 4]], expertiseIn(), { feature: 'Expertise' }),
  grant('bonusProficiencies', 'Bonus Proficiencies', { class: 'Bard' }, 3, 3, skillsOf('any'), { feature: 'Bonus Proficiencies' }),
  grant('magicalDiscoveries', 'Magical Discoveries', { class: 'Bard' }, 6, 2, spellOptions('Bard', spellsOf(['Cleric', 'Druid', 'Wizard'], [0, ...ANY_LEVEL])), {
    feature: 'Magical Discoveries',
    spell: { class: 'Bard', source: 'Magical Discoveries' },
    swap: true,
  }),
  order('divineOrder', 'Cleric', 'Divine Order', {
    Protector: { training: { armor: 'Heavy armor', weapons: 'Martial weapons' } },
    Thaumaturge: { cantrips: 1 },
  }),
  oneOf('blessedStrikes', 'Cleric', 7, 'Blessed Strikes', ['Divine Strike', 'Potent Spellcasting']),
  order('primalOrder', 'Druid', 'Primal Order', {
    Magician: { cantrips: 1 },
    Warden: { training: { armor: 'Medium armor', weapons: 'Martial weapons' } },
  }),
  { ...oneOf('landType', 'Druid', 3, 'Circle of the Land Spells', ['Arid', 'Polar', 'Temperate', 'Tropical']), title: 'Circle of the Land: land' },
  grant('wildShapeForms', 'Wild Shape: known forms', { class: 'Druid' }, 2, [[2, 4], [4, 6], [8, 8]], beastForms(), { feature: 'Wild Shape' }),
  oneOf('elementalFury', 'Druid', 7, 'Elemental Fury', ['Potent Spellcasting', 'Primal Strike']),
  { ...fightingStyle('fightingStyleFighter', 'Fighter', 1, 'Fighting Style'), swap: true },
  fightingStyle('additionalFightingStyle', 'Fighter', 7, 'Additional Fighting Style'),
  fightingStyle('fightingStylePaladin', 'Paladin', 2, 'Fighting Style', 'Blessed Warrior'),
  grant('blessedWarrior', 'Blessed Warrior: Cleric cantrips', { class: 'Paladin' }, 2, 2, spellOptions('Paladin', spellsOf(['Cleric'], [0])), {
    when: { choice: 'fightingStylePaladin', option: 'Blessed Warrior' },
    spell: { class: 'Paladin', source: 'Blessed Warrior' },
    swap: true,
  }),
  grant('monkTool', 'Artisan’s Tools or Musical Instrument', { class: 'Monk' }, 1, 1, granting('tool', [...ARTISANS_TOOLS, ...MUSICAL_INSTRUMENTS]), { multiclass: 0 }),
  fightingStyle('fightingStyleRanger', 'Ranger', 2, 'Fighting Style', 'Druidic Warrior'),
  grant('druidicWarrior', 'Druidic Warrior: Druid cantrips', { class: 'Ranger' }, 2, 2, spellOptions('Ranger', spellsOf(['Druid'], [0])), {
    when: { choice: 'fightingStyleRanger', option: 'Druidic Warrior' },
    spell: { class: 'Ranger', source: 'Druidic Warrior' },
    swap: true,
  }),
  grant('multiclassSkillRanger', 'Skill of a new Ranger', { class: 'Ranger' }, 1, 0, skillsOf(classSkillChoices('Ranger').among), { multiclass: 1 }),
  grant('deftExplorerExpertise', 'Deft Explorer: Expertise', { class: 'Ranger' }, 2, 1, expertiseIn(), { feature: 'Deft Explorer' }),
  grant('deftExplorerLanguages', 'Deft Explorer: languages', { class: 'Ranger' }, 2, 2, granting('language', LANGUAGES), { feature: 'Deft Explorer' }),
  grant('rangerExpertise', 'Expertise', { class: 'Ranger' }, 9, 2, expertiseIn(), { feature: 'Expertise' }),
  oneOf('huntersPrey', 'Ranger', 3, 'Hunter’s Prey', ['Colossus Slayer', 'Horde Breaker']),
  oneOf('defensiveTactics', 'Ranger', 7, 'Defensive Tactics', ['Escape the Horde', 'Multiattack Defense']),
  grant('multiclassSkillRogue', 'Skill of a new Rogue', { class: 'Rogue' }, 1, 0, skillsOf(classSkillChoices('Rogue').among), { multiclass: 1 }),
  grant('rogueExpertise', 'Expertise', { class: 'Rogue' }, 1, [[1, 2], [6, 4]], expertiseIn(), { feature: 'Expertise' }),
  grant('thievesCant', 'Thieves’ Cant: another language', { class: 'Rogue' }, 1, 1, granting('language', LANGUAGES), { feature: 'Thieves’ Cant' }),
  metamagic(),
  oneOf('elementalAffinity', 'Sorcerer', 6, 'Elemental Affinity', ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison']),
  invocations(),
  oneOf('fiendishResilience', 'Warlock', 10, 'Fiendish Resilience', DAMAGE_TYPES.filter((type) => type !== 'force').map(titled), true),
  grant('tomeCantrips', 'Pact of the Tome: cantrips', { class: 'Warlock' }, 1, 3, spellOptions('Warlock', spellsOf(CLASS_NAMES, [0])), {
    when: { choice: 'eldritchInvocations', option: 'Pact of the Tome' },
    spell: { class: 'Warlock', source: 'Pact of the Tome' },
  }),
  grant('tomeRituals', 'Pact of the Tome: level 1 rituals', { class: 'Warlock' }, 1, 2, spellOptions('Warlock', spellsOf(CLASS_NAMES, [1], (spell) => spell.ritual)), {
    when: { choice: 'eldritchInvocations', option: 'Pact of the Tome' },
    spell: { class: 'Warlock', source: 'Pact of the Tome' },
  }),
  grant('scholar', 'Scholar', { class: 'Wizard' }, 2, 1, expertiseIn(['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion']), { feature: 'Scholar' }),
  grant(
    'evocationSavant',
    'Evocation Savant: spells for the spellbook',
    { class: 'Wizard' },
    3,
    [3, 5, 7, 9, 11, 13, 15, 17].map((level, index) => [level, 2 + index] as const),
    spellOptions('Wizard', spellsOf(['Wizard'], ANY_LEVEL, (spell) => spell.school === 'Evocation')),
    { feature: 'Evocation Savant', spell: { class: 'Wizard' }, kept: true }
  ),
  ...([1, 2] as const).map((level) =>
    grant(`spellMastery${level}`, `Spell Mastery: a level ${level} spell`, { class: 'Wizard' }, 18, 1, spellOptions('Wizard', spellsOf(['Wizard'], [level], castWithAnAction)), {
      feature: 'Spell Mastery',
      spell: { class: 'Wizard', source: 'Spell Mastery', freeCasts: AT_WILL, shortRest: true, fromBook: true },
    })
  ),
  grant('signatureSpells', 'Signature Spells', { class: 'Wizard' }, 20, 2, spellOptions('Wizard', spellsOf(['Wizard'], [3])), {
    feature: 'Signature Spells',
    spell: { class: 'Wizard', source: 'Signature Spells', freeCasts: 1, shortRest: true, fromBook: true },
  }),
  grant('skilled', 'Skilled: skills or tools', { feat: 'Skilled' }, 1, 3, [...skillsOf('any'), ...granting('tool', ALL_TOOLS)], { feature: 'Skilled' }),
  {
    id: 'irresistibleOffense',
    title: IRRESISTIBLE_OFFENSE,
    feat: IRRESISTIBLE_OFFENSE,
    level: 1,
    counts: from(1),
    writes: 'renames',
    feature: IRRESISTIBLE_OFFENSE,
    // The score the boon increased, which the builder already asks for.
    asked: false,
    options: ['Strength', 'Dexterity'].map((ability) => ({
      label: ability,
      name: `${IRRESISTIBLE_OFFENSE} (${ability}) (Epic Boon feat)`,
      text: featText(IRRESISTIBLE_OFFENSE),
    })),
  },
];

export const findChoice = (id: string): FeatureChoice | null => FEATURE_CHOICES.find((choice) => choice.id === id) ?? null;

/** The table as a client reads it: everything but the rules' text, which the server writes onto the sheet itself. */
export function choiceCatalogue(): Array<Omit<FeatureChoice, 'options'> & { options: Array<Omit<ChoiceOption, 'text' | 'name'> & { name?: string }> }> {
  return FEATURE_CHOICES.map((choice) => ({
    ...choice,
    options: choice.options.map((option) => ({
      label: option.label,
      ...(choice.writes === 'grants' ? {} : { name: option.name }),
      ...(option.grants ? { grants: option.grants } : {}),
      ...(option.group ? { group: option.group } : {}),
      ...(option.repeatable ? { repeatable: true } : {}),
      ...(option.minLevel ? { minLevel: option.minLevel } : {}),
      ...(option.needs ? { needs: option.needs } : {}),
      ...(option.cantrips ? { cantrips: option.cantrips } : {}),
      ...(option.training ? { training: option.training } : {}),
    })),
  }));
}

export interface Chooser {
  classes: readonly ClassName[];
  level: number;
  species: string;
  background?: string;
  /** The feats taken, by name, one entry for each time. */
  feats: readonly string[];
  /** The levels in each class, for a multiclass character; without it each class is at `level`. */
  levels?: ClassLevels;
  /** The classes the character began with; without it, all. The others were multiclassed into. */
  first?: readonly ClassName[];
}

/** The level a choice of a class is counted at. */
const levelIn = (who: Chooser, name: ClassName) => (who.classes.includes(name) ? (who.levels?.[name] ?? who.level) : 0);
const isFirst = (who: Chooser, name: ClassName) => (who.first ?? who.classes).includes(name);

/**
 * How many options of a choice a character has, 0 for one it does not get.
 * `picks` are the options of the other choices, for a choice that comes with one of them.
 */
export function choiceCount(choice: FeatureChoice, who: Chooser, picks: Readonly<Record<string, readonly string[]>> = {}): number {
  if (choice.when && !(picks[choice.when.choice] ?? []).some((label) => plain(label) === plain(choice.when!.option))) return 0;
  if (choice.everyone) return choice.counts[0];
  if (choice.class) {
    const level = levelIn(who, choice.class);
    if (level === 0) return 0;
    if (choice.multiclass !== undefined && !isFirst(who, choice.class)) return choice.multiclass;
    return choice.counts[Math.min(MAX_LEVEL, level) - 1] ?? 0;
  }
  if (choice.species) return plain(who.species) === plain(choice.species) ? choice.counts[0] : 0;
  if (choice.background) return findBackground(who.background)?.name === choice.background ? choice.counts[0] : 0;
  return choice.feat ? choice.counts[0] * who.feats.filter((feat) => plain(feat) === plain(choice.feat!)).length : 0;
}

export interface AppliedChoices {
  errors: string[];
  /** The options taken, with the choice each is of. */
  taken: Array<{ choice: FeatureChoice; option: ChoiceOption }>;
  /** The sheet's `race`, when the species made a choice. */
  race: string | null;
  /** The new name of a class feature, by `class:feature` in lower case; of a feat, by `feat:name`. */
  renamed: Map<string, string>;
  /** Features to list after the classes' own. */
  added: Array<{ name: string; description: string }>;
  /** What a `grants` choice gave, noted in the feature that gave it, by its rename key: "Arcana, History". */
  noted: Map<string, string[]>;
}

/** The key a renamed feature is looked up by. */
export const renameKey = (source: string, feature: string) => `${plain(source)}:${plain(feature)}`;

/** What a choice's options are looked up and noted under: the class, the species, the background or the feat that gives it. */
export const choiceSource = (choice: FeatureChoice): string => choice.class ?? choice.species ?? choice.background ?? (choice.feat ? 'feat' : 'everyone');

/**
 * How many options a character can have of those that need a class level, for
 * a choice whose options stay: one that needs level 5 was given at 5 or later.
 */
export function keptRefusal(choice: FeatureChoice, options: readonly ChoiceOption[], level: number): string | null {
  if (!choice.kept) return null;
  for (const at of [...new Set(options.map((option) => option.minLevel ?? 1))].filter((min) => min > choice.level)) {
    const since = choice.counts[level - 1] - choice.counts[at - 2];
    if (options.filter((option) => (option.minLevel ?? 1) >= at).length > since) {
      return `${choice.title}: only ${since} of them can be ones that need ${choice.class} level ${at}`;
    }
  }
  return null;
}

/**
 * What a character's picks write onto its sheet, by choice id and option
 * label. A choice left unanswered writes nothing: the feature keeps the name
 * its class gives it, and the option stays the table's to apply until the
 * sheet names it. A pick the character cannot make is an error.
 */
export function applyChoices(who: Chooser, picks: Readonly<Record<string, readonly string[]>>): AppliedChoices {
  const out: AppliedChoices = { errors: [], taken: [], race: null, renamed: new Map(), added: [], noted: new Map() };
  const written = new Set<string>();
  for (const id of Object.keys(picks)) {
    const choice = findChoice(id);
    const labels = picks[id];
    if (labels.length === 0) continue;
    const count = choice ? choiceCount(choice, who, picks) : 0;
    if (!choice || count === 0) {
      out.errors.push(choice ? `This character has no ${choice.title} to choose` : `"${id}" is not a choice a feature gives`);
      continue;
    }
    if (labels.length > count) {
      out.errors.push(`${choice.title} gives ${count} ${count === 1 ? 'option' : 'options'} at level ${choice.class ? levelIn(who, choice.class) : who.level}`);
      continue;
    }
    const level = choice.class ? levelIn(who, choice.class) : who.level;
    const taken: ChoiceOption[] = [];
    for (const label of labels) {
      const option = choice.options.find((entry) => plain(entry.label) === plain(label));
      if (!option) out.errors.push(`"${label}" is not an option of ${choice.title}`);
      else if (taken.includes(option)) out.errors.push(`${option.label} is chosen twice`);
      else if (option.group && !option.repeatable && taken.some((other) => other.group === option.group)) out.errors.push(`${option.group} can be taken once`);
      else taken.push(option);
    }
    const kept = keptRefusal(choice, taken, level);
    if (kept) out.errors.push(kept);
    for (const option of taken) {
      if (option.minLevel && level < option.minLevel) out.errors.push(`${option.label} needs level ${option.minLevel}`);
      if (option.needs && !taken.some((other) => other.group === option.needs)) out.errors.push(`${option.label} needs ${option.needs}`);
      out.taken.push({ choice, option });
      if (choice.writes === 'grants') {
        if (!choice.feature) continue;
        const key = renameKey(choiceSource(choice), choice.feature);
        out.noted.set(key, [...(out.noted.get(key) ?? []), option.label]);
        continue;
      }
      if (written.has(plain(option.name))) out.errors.push(`${option.label} is chosen twice`);
      written.add(plain(option.name));
      if (choice.writes === 'race') out.race = option.name;
      else if (choice.writes === 'renames') out.renamed.set(renameKey(choiceSource(choice), choice.feature ?? choice.title), option.name);
      else out.added.push({ name: option.name, description: option.text.join('\n\n') });
    }
  }
  return out;
}

/** The skills, Expertise, tools and languages a character has from everything but its picks here. */
export interface Held {
  skills: ReadonlySet<Skill>;
  expertise?: ReadonlySet<Skill>;
  tools: ReadonlySet<string>;
  languages: ReadonlySet<string>;
}

const heldKey = (option: ChoiceOption) =>
  option.grants?.skill ? `skill:${option.grants.skill}`
    : option.grants?.expertise ? `expertise:${option.grants.expertise}`
    : option.grants?.tool ? `tool:${plain(option.grants.tool)}`
    : option.grants?.language ? `language:${plain(option.grants.language)}`
    : null;

export interface GrantLedger {
  /** Every skill the character is proficient in, and those it has Expertise in. */
  skills: Set<Skill>;
  expertise: Set<Skill>;
  tools: string[];
  languages: string[];
  feats: string[];
  /** Everything held, by what kind it is: "skill:arcana", "tool:lute". */
  has: Set<string>;
  errors: string[];
}

/** The skills, tools, languages and feats the options taken give, beside what the character has without them; and those given twice. */
export function ledgerOf(taken: AppliedChoices['taken'], held: Held): GrantLedger {
  const out: GrantLedger = { skills: new Set(held.skills), expertise: new Set(held.expertise ?? []), tools: [], languages: [], feats: [], has: new Set(), errors: [] };
  const seen = out.has;
  for (const key of [
    ...[...held.skills].map((skill) => `skill:${skill}`),
    ...[...(held.expertise ?? [])].map((skill) => `expertise:${skill}`),
    ...[...held.tools].map((tool) => `tool:${plain(tool)}`),
    ...[...held.languages].map((language) => `language:${plain(language)}`),
  ])
    seen.add(key);
  for (const { choice, option } of taken) {
    if (option.grants?.feat) out.feats.push(option.grants.feat);
    const key = heldKey(option);
    if (!key) continue;
    if (seen.has(key)) {
      out.errors.push(`${choice.title}: this character already has ${option.grants?.expertise ? 'Expertise in ' : ''}${option.label}`);
      continue;
    }
    seen.add(key);
    const { skill, expertise, tool, language } = option.grants!;
    if (skill) out.skills.add(skill);
    if (expertise) out.expertise.add(expertise);
    if (tool) out.tools.push(option.name);
    if (language) out.languages.push(language);
  }
  for (const { choice, option } of taken) {
    const skill = option.grants?.expertise;
    if (skill && !out.skills.has(skill)) out.errors.push(`${choice.title}: Expertise needs proficiency, and this character has none in ${option.label}`);
  }
  return out;
}

/** Whether a feat can be taken beside those a character has: once, or again when it says so, a Magic Initiate for each of its three lists. */
export function featOpen(name: string, taken: readonly string[]): boolean {
  const times = taken.filter((feat) => plain(feat) === plain(name)).length;
  return times === 0 || (!!findFeat(name)?.repeatable && (name !== 'Magic Initiate' || times < 3));
}

/**
 * The options of a choice the character can still take beside those it has of
 * it: not one it has another way, nor one above its level. How many a choice
 * asks for is never more than these.
 */
export function openOptions(
  choice: FeatureChoice,
  who: Chooser,
  picks: Readonly<Record<string, readonly string[]>>,
  ledger: GrantLedger
): ChoiceOption[] {
  const level = choice.class ? levelIn(who, choice.class) : who.level;
  const own = (picks[choice.id] ?? []).map(plain);
  const taken = choice.options.filter((option) => own.includes(plain(option.label)));
  const elsewhere = new Set(
    FEATURE_CHOICES.filter((other) => other.id !== choice.id && other.writes === 'adds').flatMap((other) =>
      other.options.filter((option) => (picks[other.id] ?? []).some((label) => plain(label) === plain(option.label))).map((option) => plain(option.name))
    )
  );
  return choice.options.filter((option) => {
    if (taken.includes(option)) return false;
    if (option.minLevel && level < option.minLevel) return false;
    if (option.group && !option.repeatable && taken.some((other) => other.group === option.group)) return false;
    if (option.needs && !taken.some((other) => other.group === option.needs)) return false;
    if (choice.writes === 'adds' && elsewhere.has(plain(option.name))) return false;
    // A Fighting Style feat taken at a level is not taken again.
    if (option.name.endsWith('(Fighting Style feat)') && who.feats.some((feat) => plain(feat) === plain(option.label))) return false;
    if (choice.kept && keptRefusal(choice, [...taken, option], level)) return false;
    const key = heldKey(option);
    if (key && ledger.has.has(key)) return false;
    if (option.grants?.feat && !featOpen(option.grants.feat, who.feats)) return false;
    if (option.grants?.expertise && !ledger.skills.has(option.grants.expertise)) return false;
    return true;
  });
}

/** How many options of a choice a character must have: what it gives, or as many as are left to take. */
export function choiceDue(choice: FeatureChoice, who: Chooser, picks: Readonly<Record<string, readonly string[]>>, ledger: GrantLedger): number {
  const count = choiceCount(choice, who, picks);
  const own = (picks[choice.id] ?? []).length;
  return own >= count ? count : Math.min(count, own + openOptions(choice, who, picks, ledger).length);
}
