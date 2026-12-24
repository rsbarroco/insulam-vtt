// ============================================
// What a character is, and the sheet that makes
//
// A character's choices put together, whichever way they were made: built in
// one go (buildCharacter.ts) or a level at a time (levelUp.ts). `writeSheet`
// works out everything the sheet says from them: Hit Points, saving throws,
// skills, spell slots, features and spells. Both ways write through it, so a
// character levelled to 5 and one built at 5 are the same sheet.
//
// The sheet keeps as its `build` record what it does not say anywhere else:
// the class taken at each level, the Hit Die of each level, which class each
// spell was chosen for, and the options of features that name nothing on the
// sheet. It is a help for the next level, not the truth: the sheet is
// (levelUp.ts reads the sheet first).
//
// A class taken after the first by multiclassing gives part of its Core
// Traits: no saving throws, and the proficiencies of SRD 5.2.1's "As a
// Multiclass Character".
//
// Pure.
// ============================================

import { armorClassOf, findSrdArmor } from '../../utils/srdArmor';
import { dnd5eSpellAttackBonus, dnd5eSpellSaveDC } from '../../utils/rules/dnd5e';
import type { Ability } from './conditions';
import { CLASSES, hitDiceOf, pactMagic, proficiencyBonus, spellSlotsFor, type ClassName, type Tracks } from './advancement';
import { classesIn, levelsOf, type ClassLevels, type Path } from './classPath';
import { columnAt, featuresOf, findClass, type ClassFeature } from './classes';
import {
  applyChoices, choiceDue, FEATURE_CHOICES, ledgerOf, renameKey, type AppliedChoices, type Chooser, type FeatureChoice, type GrantLedger,
} from './featureChoices';
import { featureParagraphs } from './featureText';
import {
  ABILITY_LABEL, hasSpeciesSpells, MYSTIC_ARCANUM, sheetGrantsOf, type CastingAbility, type GrantedSpell, type MagicInitiatePick, type SheetGrants,
} from './grantedSpells';
import { RULES_AS_WRITTEN, type CharacterRules } from '../../utils/characterRules';
import { featInCampaign, findFeat, findSpecies, type Background, type Feat, type Species } from './origins';
import { CLASS_LANGUAGES, skillKey, SKILLS, SKILL_KEYS, type Skill } from './skills';
import { draconicResilienceHitPoints } from './sorcery';
import { landSpellsAt, sheetSpellsOf, type AllowanceExtra, type SpellPicks } from './spellChoices';
import { findSpell } from './spells';
import { speciesSpeed } from './species';
import { attacksOf, weaponMasteryCount, type InventoryItem, type Wielder } from './startingEquipment';

export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const ABILITY_NAMES = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const;
/** Each casting class's spellcasting ability, as its Spellcasting feature names it. */
export const SPELLCASTING_ABILITY: Partial<Record<ClassName, Ability>> = {
  Bard: 'cha', Cleric: 'wis', Druid: 'wis', Paladin: 'cha', Ranger: 'wis', Sorcerer: 'cha', Warlock: 'cha', Wizard: 'int',
};
export const abilityLabel = (ability: Ability) => ABILITY_NAMES[ability][0].toUpperCase() + ABILITY_NAMES[ability].slice(1);
export const modifierOf = (score: number) => Math.floor((score - 10) / 2);

export type Scores = Record<Ability, number>;

export interface CharacterState {
  path: Path;
  /** The final ability scores. */
  scores: Scores;
  /** Null for one the reference document does not have. */
  species: Species | null;
  background: Background | null;
  /** The skills of the classes and the background; those of features are in `options`. */
  skills: readonly Skill[];
  /** The options taken of each choice (featureChoices.ts), by id and label. */
  options: Readonly<Record<string, readonly string[]>>;
  /** The origin feat and those of levels, in order, one entry for each time. Those a feature gives are its options. */
  feats: readonly string[];
  /** The Hit Die of each character level: the whole die at 1, the average or what was rolled after. */
  dice: readonly number[];
  spells: readonly SpellPicks[];
  magicInitiate: readonly MagicInitiatePick[];
  speciesSpellAbility?: CastingAbility;
  masteries: readonly string[];
  inventory: readonly InventoryItem[];
  /** The classes whose subclass is not the reference document's: its features are the table's to write. */
  otherSubclass?: readonly ClassName[];
  /** What a sheet says beside all this, and no choice accounts for: written by hand, or by an earlier version. */
  beside?: { expertise: readonly Skill[]; tools: readonly string[]; languages: readonly string[] };
}

/** What a sheet keeps of how it was built (`build`). */
export interface BuildRecord {
  v: 1;
  path: Path;
  dice: number[];
  skills: Skill[];
  options: Record<string, string[]>;
  feats: string[];
  spells: SpellPicks[];
  magicInitiate: MagicInitiatePick[];
  speciesSpellAbility?: CastingAbility;
  otherSubclass?: ClassName[];
}

/** SRD 5.2.1, each class's "As a Multiclass Character": the training of its Core Traits it gives. Skills and tools to choose are choices. */
const MULTICLASS_TRAINING: Partial<Record<ClassName, { armor?: string; weapons?: string; tools?: string }>> = {
  Barbarian: { armor: 'Shields', weapons: 'Martial weapons' },
  Bard: { armor: 'Light armor' },
  Cleric: { armor: 'Light and Medium armor and Shields' },
  Druid: { armor: 'Light armor and Shields' },
  Fighter: { armor: 'Light and Medium armor and Shields', weapons: 'Martial weapons' },
  Paladin: { armor: 'Light and Medium armor and Shields', weapons: 'Martial weapons' },
  Ranger: { armor: 'Light and Medium armor and Shields', weapons: 'Martial weapons' },
  Rogue: { armor: 'Light armor', tools: 'Thieves’ Tools' },
  Warlock: { armor: 'Light armor' },
};

/** The classes a character began with, one a track; none yet for a form with no class chosen. */
export const firstClasses = (path: Path): ClassName[] => [...new Set(path.flatMap((track) => track.slice(0, 1)))];

/** The proficiencies each class gives of one kind, as its Core Traits word them, in the order the classes were taken. */
function classTraining(path: Path, kind: 'armor' | 'weapons' | 'tools'): string[] {
  const heading = { armor: 'Armor Training', weapons: 'Weapon Proficiencies', tools: 'Tool Proficiencies' }[kind];
  const first = firstClasses(path);
  return classesIn(path)
    .map((name) => (first.includes(name) ? findClass(name)?.coreTraits[heading] : MULTICLASS_TRAINING[name]?.[kind]))
    .filter((text): text is string => !!text && text !== 'None');
}

/** Everything worked out of a state once, for the sheet and for the checks. */
export interface Resolved {
  level: number;
  levels: ClassLevels;
  classes: ClassName[];
  who: Chooser;
  options: AppliedChoices;
  ledger: GrantLedger;
  /** Every feat, the ones features give among them. */
  feats: Feat[];
  features: Array<ClassFeature & { from: ClassName }>;
  training: { armor: string; weapons: string; tools: string[] };
  languages: string[];
  extras: Partial<Record<ClassName, AllowanceExtra & { alwaysCantrips?: string[] }>>;
  grants: SheetGrants;
  errors: string[];
}

const found = <T>(list: ReadonlyArray<T | null | undefined>) => list.filter((entry): entry is T => entry !== null && entry !== undefined);

export function resolve(state: CharacterState): Resolved {
  const levels = levelsOf(state.path);
  const classes = classesIn(state.path);
  const level = state.path[0].length;
  // A feat a feature gives can ask choices of its own (Versatile's Skilled), so those are counted first.
  const given = FEATURE_CHOICES.flatMap((choice) =>
    choice.options.filter((option) => option.grants?.feat && (state.options[choice.id] ?? []).includes(option.label)).map((option) => option.grants!.feat!)
  );
  const feats = found([...state.feats, ...given].map(findFeat));
  const who: Chooser = {
    classes, level, levels, first: firstClasses(state.path),
    species: state.species?.name ?? '',
    background: state.background?.name,
    feats: feats.map((feat) => feat.name),
  };
  const options = applyChoices(who, state.options);

  const classTools = classTraining(state.path, 'tools').filter((text) => !/^Choose /.test(text));
  const tools = [...classTools, ...(state.background && !/^Choose /.test(state.background.toolProficiency) ? [state.background.toolProficiency] : []), ...(state.beside?.tools ?? [])];
  const languages = ['Common', ...found(classes.map((name) => CLASS_LANGUAGES[name])), ...(state.beside?.languages ?? [])];
  const ledger = ledgerOf(options.taken, { skills: new Set(state.skills), expertise: new Set(state.beside?.expertise ?? []), tools: new Set(tools), languages: new Set(languages) });

  const extra = (key: 'armor' | 'weapons') => found(options.taken.map(({ option }) => option.training?.[key]));
  const joined = (key: 'armor' | 'weapons') => [...new Set([...classTraining(state.path, key), ...extra(key)])].join('; ');

  // ── What features add to a class's spells ──────────────────────────────
  const extras: Resolved['extras'] = {};
  const chosen: GrantedSpell[] = [];
  for (const { choice, option } of options.taken) {
    if (choice.class && option.cantrips) extras[choice.class] = { ...extras[choice.class], cantrips: (extras[choice.class]?.cantrips ?? 0) + option.cantrips };
    if (!option.grants?.spell || !choice.spell) continue;
    const { class: caster, source, freeCasts, shortRest } = choice.spell;
    if (!source) extras[caster] = { ...extras[caster], book: [...(extras[caster]?.book ?? []), option.grants.spell] };
    else {
      chosen.push({
        name: option.grants.spell,
        source,
        ability: abilityLabel(SPELLCASTING_ABILITY[caster]!),
        ...(freeCasts ? { freeCasts } : {}),
        ...(shortRest ? { shortRest } : {}),
      });
    }
  }
  for (const name of state.otherSubclass ?? []) extras[name] = { ...extras[name], otherSubclass: true };
  const land = options.taken.find(({ choice }) => choice.id === 'landType')?.option.label;
  if (land && levels.Druid) {
    const spells = landSpellsAt(land, levels.Druid);
    extras.Druid = {
      ...extras.Druid,
      alwaysPrepared: spells.filter((spell) => spell.level > 0).map((spell) => spell.name),
      alwaysCantrips: spells.filter((spell) => spell.level === 0).map((spell) => spell.name),
    };
  }
  const lineage = options.taken.find(({ choice }) => choice.writes === 'race')?.option.label ?? null;
  const grants = sheetGrantsOf({
    level,
    proficiencyBonus: proficiencyBonus(level),
    species: state.species?.name ?? '',
    lineage,
    speciesAbility: state.speciesSpellAbility,
    magicInitiate: state.magicInitiate,
    mysticArcanum: state.spells.find((pick) => pick.class === 'Warlock')?.mysticArcanum ?? [],
    chosen,
  });
  const elsewhere = grants.granted.filter((entry) => entry.source !== MYSTIC_ARCANUM).map((entry) => entry.name);
  if (elsewhere.length > 0) for (const name of classes) extras[name] = { ...extras[name], elsewhere };
  const errors = [...options.errors, ...ledger.errors, ...grants.errors];
  const book = new Set((extras.Wizard?.book ?? []).concat(state.spells.find((pick) => pick.class === 'Wizard')?.spellbook ?? []).map((name) => findSpell(name)?.id));
  for (const { choice, option } of options.taken) {
    if (choice.spell?.fromBook && state.spells.length > 0 && !book.has(findSpell(option.label)?.id)) errors.push(`${choice.title}: ${option.label} is not in the spellbook`);
  }
  return {
    level, levels, classes, who, options, ledger, feats,
    features: featuresOf(levels, classes, new Set(state.otherSubclass ?? [])),
    training: { armor: joined('armor'), weapons: joined('weapons'), tools: [...new Set([...tools, ...ledger.tools])] },
    languages: [...new Set([...languages, ...ledger.languages])],
    extras, grants, errors,
  };
}

/** The choices of features, species, background and feats that still want an answer: how many of each. */
export function openChoices(state: CharacterState, at: Resolved): Array<{ choice: FeatureChoice; missing: number }> {
  return FEATURE_CHOICES.filter((choice) => choice.asked && !fromOtherSubclass(state, choice)).flatMap((choice) => {
    const missing = choiceDue(choice, at.who, state.options, at.ledger) - (state.options[choice.id] ?? []).length;
    return missing > 0 ? [{ choice, missing }] : [];
  });
}

/** Whether a choice belongs to the document's subclass of a class that took another. */
export function fromOtherSubclass(state: Pick<CharacterState, 'otherSubclass'>, choice: FeatureChoice): boolean {
  if (!choice.class || !(state.otherSubclass ?? []).includes(choice.class)) return false;
  const names = findClass(choice.class)?.subclass.features.map((feature) => feature.name) ?? [];
  return names.includes(choice.feature ?? choice.title);
}

/** Whether the species' spells still need the ability they are cast with. */
export const needsSpeciesAbility = (state: CharacterState): boolean => !!state.species && hasSpeciesSpells(state.species.name) && !state.speciesSpellAbility;

/** How many kinds of weapons a character's Weapon Mastery covers: each class of a track adds its own, and two tracks give the larger. */
export function masteryCountOf(path: Path): number {
  return Math.max(
    0,
    ...path.map((track) => {
      const levels = levelsOf([track]);
      return classesIn([track]).reduce((sum, name) => sum + weaponMasteryCount(name, levels[name]!), 0);
    })
  );
}

/**
 * Two features of level 20 raise ability scores past the usual maximum:
 * Primal Champion Strength and Constitution, Body and Mind Dexterity and
 * Wisdom, by 4 to at most 25.
 */
export function capstone(scores: Scores, classLevels: ClassLevels): Scores {
  const next = { ...scores };
  const raise = (abilities: readonly Ability[]) => {
    for (const ability of abilities) next[ability] = Math.max(next[ability], Math.min(25, next[ability] + 4));
  };
  if (classLevels.Barbarian === 20) raise(['str', 'con']);
  if (classLevels.Monk === 20) raise(['dex', 'wis']);
  return next;
}

/** Saving throw proficiencies: the first classes' two each, and those a Monk of 14 and a Rogue of 15 gain. */
export function savesOf(path: Path): Ability[] {
  const levels = levelsOf(path);
  if ((levels.Monk ?? 0) >= 14) return [...ABILITIES];
  return [...new Set([...firstClasses(path).flatMap((name) => CLASSES[name].saves), ...((levels.Rogue ?? 0) >= 15 ? (['wis', 'cha'] as const) : [])])];
}

/** The most Hit Points: each level's Hit Die with the Constitution modifier, at least 1 a level, and what the species and Draconic Resilience add. */
export function hitPointsOf(state: CharacterState, at: Resolved): number {
  const con = modifierOf(state.scores.con);
  const toughness = state.species?.traits.some((trait) => trait.name === 'Dwarven Toughness') ? at.level : 0;
  // Draconic Resilience: 3 more Hit Points at Sorcerer level 3, and 1 more each level after.
  const draconic = at.features.some((feature) => feature.name === 'Draconic Resilience') ? draconicResilienceHitPoints(at.levels.Sorcerer ?? 0) : 0;
  return state.dice.reduce((sum, die) => sum + Math.max(1, die + con), 0) + toughness + draconic;
}

export interface HitDicePool {
  class: string;
  die: string;
  maximum: number;
  remaining: number;
}

/** One pool of Hit Dice for each size of die, named after the classes that gave it. */
export function hitDicePools(path: Path): HitDicePool[] {
  const pools = new Map<number, { classes: Set<ClassName>; count: number }>();
  hitDiceOf(path).forEach((die, index) => {
    const pool = pools.get(die) ?? { classes: new Set<ClassName>(), count: 0 };
    for (const track of path) pool.classes.add(track[index]);
    pool.count += 1;
    pools.set(die, pool);
  });
  return [...pools].map(([die, pool]) => ({ class: [...pool.classes].join(' / '), die: `d${die}`, maximum: pool.count, remaining: pool.count }));
}

/** Spell slots by level, the Pact Magic slots of a Warlock among them, as the sheet keeps one row a level. */
export function slotsOf(levels: ClassLevels, level: number): number[] {
  const slots = spellSlotsFor(levels, level);
  const pact = levels.Warlock ? pactMagic(['Warlock'] as Tracks, levels.Warlock) : null;
  if (pact) slots[pact.slotLevel - 1] += pact.slots;
  return slots;
}

/** What the character attacks with. */
export const wielderOf = (state: CharacterState, at: Resolved): Wielder => ({
  str: modifierOf(state.scores.str),
  dex: modifierOf(state.scores.dex),
  proficiencyBonus: proficiencyBonus(at.level),
  proficiencies: at.training.weapons,
  monkLevel: at.levels.Monk ?? 0,
  masteries: state.masteries,
});

/**
 * The Speed on a sheet: the species', a Barbarian's Fast Movement and a
 * Ranger's Roving (10 feet each, not in Heavy armor), a Monk's Unarmored
 * Movement (its table's column, in no armor and with no Shield), and 10 feet
 * less in Heavy armor the character is not strong enough for.
 */
function speedOf(race: string, at: Resolved, inventory: readonly InventoryItem[], strength: number): number {
  const worn = found(inventory.filter((item) => item.equipped).map((item) => findSrdArmor(item.name)));
  const heavy = worn.find((armor) => armor.category === 'heavy');
  let speed = speciesSpeed({ race });
  if (!heavy) speed += 10 * at.features.filter((feature) => feature.name === 'Fast Movement' || feature.name === 'Roving').length;
  if (worn.length === 0 && at.levels.Monk) speed += Number(/\d+/.exec(columnAt('Monk', 'Unarmored Movement', at.levels.Monk) ?? '')?.[0] ?? 0);
  return speed - (heavy?.strength && strength < heavy.strength ? 10 : 0);
}

/** The sheet's features: the species' traits, the feats, the classes' features and the options taken, in that order. */
function featuresAndTraits(state: CharacterState, at: Resolved, rules: CharacterRules): Array<{ name: string; description: string }> {
  const { options } = at;
  // What a choice gave, said in the feature that gave it.
  const noted = (source: string, name: string, text: string[]) => {
    const picks = options.noted.get(renameKey(source, name));
    return [...text, ...(picks ? [`Chosen: ${picks.join(', ')}.`] : [])].filter(Boolean).join('\n\n');
  };
  const species = state.species;
  return [
    ...(species?.traits ?? []).map((trait) => {
      const renamed = options.renamed.get(renameKey(species!.name, trait.name));
      const taken = options.taken.find(({ option }) => option.name === renamed)?.option.text;
      return {
        name: renamed ?? `${trait.name} (${species!.name})`,
        description: noted(species!.name, trait.name, taken ?? [trait.text, ...(trait.options ?? []).map((option) => `${option.name}. ${option.text}`)]),
      };
    }),
    ...at.feats.map((feat) => featInCampaign(feat, rules)).map((feat) => ({
      name: options.renamed.get(renameKey('feat', feat.name)) ?? `${feat.name} (${feat.category} feat)`,
      description: noted('feat', feat.name, [
        feat.description,
        ...feat.benefits.map((benefit) => `${benefit.name}. ${benefit.text}`),
        feat.repeatable ? `Repeatable. ${feat.repeatable}` : '',
      ]),
    })),
    ...at.features.map((feature) => ({
      name: options.renamed.get(renameKey(feature.from, feature.name)) ?? `${feature.name} (${feature.from} ${feature.level})`,
      description: noted(feature.from, feature.name, featureParagraphs(feature.from, feature)),
    })),
    ...options.added,
  ];
}

const plainRecord = (picks: Readonly<Record<string, readonly string[]>>) =>
  Object.fromEntries(Object.entries(picks).filter(([, labels]) => labels.length > 0).map(([id, labels]) => [id, [...labels]]));

/** The record the sheet keeps for the next level. */
export function recordOf(state: CharacterState): BuildRecord {
  return {
    v: 1,
    path: state.path.map((track) => [...track]),
    dice: [...state.dice],
    skills: [...state.skills],
    options: plainRecord(state.options),
    feats: [...state.feats],
    spells: state.spells.map((pick) => ({
      class: pick.class,
      ...(pick.cantrips ? { cantrips: [...pick.cantrips] } : {}),
      ...(pick.prepared ? { prepared: [...pick.prepared] } : {}),
      ...(pick.spellbook ? { spellbook: [...pick.spellbook] } : {}),
      ...(pick.mysticArcanum ? { mysticArcanum: [...pick.mysticArcanum] } : {}),
    })),
    magicInitiate: state.magicInitiate.map((pick) => ({ ...pick, cantrips: [...pick.cantrips] })),
    ...(state.speciesSpellAbility ? { speciesSpellAbility: state.speciesSpellAbility } : {}),
    ...(state.otherSubclass?.length ? { otherSubclass: [...state.otherSubclass] } : {}),
  };
}

/**
 * The numbers, features and spells a state makes. What a character is called, carries and owns is added by whoever has it.
 * `rules` are the campaign's, for the texts that name its limit on ability scores.
 */
export function writeSheet(state: CharacterState, at: Resolved = resolve(state), rules: CharacterRules = RULES_AS_WRITTEN): Record<string, unknown> {
  const { level, levels, classes, options, ledger, grants } = at;
  const bonus = proficiencyBonus(level);
  const mods = Object.fromEntries(ABILITIES.map((ability) => [ability, modifierOf(state.scores[ability])])) as Scores;
  const saves = savesOf(state.path);
  const skillBonus = (skill: Skill) => mods[SKILLS[skill]] + (ledger.skills.has(skill) ? bonus * (ledger.expertise.has(skill) ? 2 : 1) : 0);
  const hitPoints = hitPointsOf(state, at);
  const alert = at.feats.some((feat) => feat.name === 'Alert') ? bonus : 0;
  const slots = slotsOf(levels, level);
  const race = options.race ?? state.species?.name ?? '';

  // The class spells and the granted ones, each once.
  const classSpells = sheetSpellsOf(classes, levels, state.spells, at.extras);
  const cantrips = [...new Set([...classSpells.cantrips, ...grants.cantrips])];
  const listed = [...classSpells.spells];
  for (const name of grants.spells) {
    const spell = findSpell(name)!;
    const known = listed.findIndex((entry) => entry.name === spell.name);
    const entry = { name: spell.name, level: spell.level, prepared: true, ritual: spell.ritual, concentration: spell.concentration };
    if (known >= 0) listed[known] = entry;
    else listed.push(entry);
  }
  listed.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const casts = slots.some((count) => count > 0) || cantrips.length > 0 || listed.length > 0;

  const features = featuresAndTraits(state, at, rules);
  const sheet: Record<string, unknown> = {
    class: classes.join(' / '),
    level,
    race,
    background: state.background?.name ?? '',
    proficiencyBonus: bonus,
    stats: Object.fromEntries(ABILITIES.map((ability) => [ABILITY_NAMES[ability], { score: state.scores[ability], modifier: mods[ability] }])),
    savingThrows: Object.fromEntries(
      ABILITIES.map((ability) => [ABILITY_NAMES[ability], { proficient: saves.includes(ability), bonus: mods[ability] + (saves.includes(ability) ? bonus : 0) }])
    ),
    skills: Object.fromEntries(
      SKILL_KEYS.map((skill) => [skill, { proficient: ledger.skills.has(skill), expertise: ledger.expertise.has(skill), bonus: skillBonus(skill) }])
    ),
    passivePerception: 10 + skillBonus('perception'),
    // The Armor Class of what is worn and of the features (Unarmored Defense, Draconic Resilience, the Defense
    // fighting style) as the sheet names them, the way the sheet editor works it out.
    armorClass: Math.max(
      1,
      armorClassOf({
        dex: mods.dex, con: mods.con, wis: mods.wis, cha: mods.cha, classes,
        features: features.map((feature) => feature.name),
        equipped: state.inventory.filter((item) => item.equipped).map((item) => item.name),
      }).armorClass
    ),
    initiative: mods.dex + alert,
    initiativeBonus: alert,
    speed: speedOf(race, at, state.inventory, state.scores.str),
    hp: { maximum: hitPoints, current: hitPoints, temporary: 0 },
    hitDice: hitDicePools(state.path),
    attacks: attacksOf(state.inventory, wielderOf(state, at)),
    proficiencies: {
      armor: at.training.armor,
      weapons: at.training.weapons,
      tools: at.training.tools.join('; '),
      languages: at.languages.join(', '),
    },
    featuresAndTraits: features,
    ...(casts
      ? {
          spellcasting: {
            class: classes.filter((name) => CLASSES[name].caster).join(' / '),
            cantrips,
            spells: listed,
            ...(grants.granted.length > 0 ? { grantedSpells: grants.granted } : {}),
            slots: Object.fromEntries(slots.map((count, index) => [String(index + 1), { total: count, expended: 0 }])),
          },
        }
      : {}),
    build: recordOf(state),
  };
  // The save DC and attack bonus, worked out as the sheet editor does (utils/rules/dnd5e.ts), so the spells
  // a player adds are offered in combat without first saving the sheet in the editor. Two casting classes:
  // the first one's ability, which the player can change in the editor.
  // A character with no casting class casts what a feat or its species grants with the ability chosen for it.
  const granted = grants.granted.find((entry) => entry.ability)?.ability;
  const castingAbility =
    classes.map((name) => SPELLCASTING_ABILITY[name]).find((ability) => ability !== undefined) ??
    (Object.keys(ABILITY_LABEL) as CastingAbility[]).find((ability) => ABILITY_LABEL[ability] === granted);
  if (casts && castingAbility) {
    const spellcasting = { ...(sheet.spellcasting as Record<string, unknown>), ability: abilityLabel(castingAbility) };
    const withAbility = { ...sheet, spellcasting };
    sheet.spellcasting = { ...spellcasting, spellSaveDC: dnd5eSpellSaveDC(withAbility), spellAttackBonus: dnd5eSpellAttackBonus(withAbility) };
  }
  return sheet;
}

/** A background's two skills. */
export const backgroundSkills = (background: Background | null): Skill[] => found((background?.skillProficiencies ?? []).map(skillKey));
/** What a sheet's `race` names, for the state: the species before the brackets. */
export const speciesNamed = (race: string): Species | null => findSpecies(race.replace(/\s*\(.*$/, ''));

