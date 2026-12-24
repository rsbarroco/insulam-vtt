// ============================================
// Building a character from its choices, by the D&D rules and the campaign's
//
// A player chooses a species, a background, one class or two, ability
// scores, feats and skills. This checks the choices against the rules as the
// campaign has them (utils/characterRules.ts) and works out the sheet they
// make: scores, Hit Points, saving throws, skills, spell slots, and the
// features of the species, the feats and the classes, written out.
// Where a feature offers options, the one chosen is written into the
// feature's name, the name the rules modules read it from (featureChoices.ts).
//
// Pure: the caller stores what comes back. What is not worked out is said in
// docs/TACTICAL_MODE.md: most numbers a species trait or a feature changes.
// The starting equipment chosen is written into the inventory, with the
// armor worn, and its weapons into the attacks (startingEquipment.ts); the
// Armor Class is the armor's. The cantrips and spells chosen are checked
// against each casting class's table and list and written with the spells
// its features always prepare (spellChoices.ts), a Land Druid's of its land,
// and those of Magic Initiate and of the species (grantedSpells.ts). A
// Divine Order or Primal Order adds its cantrip or its training. Some more are worked out: Alert adds the Proficiency Bonus to Initiative, a
// Dwarf's Dwarven Toughness adds 1 Hit Point a level, and a Barbarian's or
// Monk's Unarmored Defense sets the Armor Class, as a Draconic Sorcerer's
// Draconic Resilience does, which also adds a Hit Point a Sorcerer level.
// A caster's spellcasting ability, spell save DC and spell attack bonus are
// written as the sheet editor works them out (utils/rules/dnd5e.ts).
// ============================================

import { abilityScoreCap, type CharacterRules } from '../../utils/characterRules';
import { armorClassOf, findSrdArmor } from '../../utils/srdArmor';
import { dnd5eSpellAttackBonus, dnd5eSpellSaveDC } from '../../utils/rules/dnd5e';
import { draconicResilienceHitPoints } from './sorcery';
import type { Ability } from './conditions';
import {
  casterLevel, CLASSES, fixedHitPoints, hitDie, improvements, MAX_LEVEL, pactMagic, proficiencyBonus, savingThrowProficiencies,
  spellSlots, tracksRefusal, type ClassName, type Improvement, type Tracks,
} from './advancement';
import { buildFeatures, columnAt, featuresUpTo, findClass } from './classes';
import { speciesSpeed } from './species';
import { applyChoices, FEATURE_CHOICES, renameKey } from './featureChoices';
import { backgroundIncreaseRefusal, findBackground, findFeat, findSpecies, originFeatChoices, type Feat } from './origins';
import {
  attacksOf, backgroundEquipment, classEquipment, inventoryOf, masteryAllows, weaponMasteryCount, type EquipmentPackage, type InventoryItem,
} from './startingEquipment';
import { landSpellsAt, sheetSpellsOf, spellPicksRefusals, type AllowanceExtra, type SpellPicks } from './spellChoices';
import {
  ABILITY_LABEL, hasSpeciesSpells, MAGIC_INITIATE, magicInitiateListOf, magicInitiateRefusals, sheetGrantsOf, type CastingAbility,
  type MagicInitiateList, type MagicInitiatePick,
} from './grantedSpells';
import { findSpell } from './spells';
import { findSrdWeapon, proficientWith } from '../../utils/srdWeapons';

export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABILITY_NAMES = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const;
/** Each casting class's spellcasting ability, as its Spellcasting feature names it. */
const SPELLCASTING_ABILITY: Partial<Record<ClassName, Ability>> = {
  Bard: 'cha', Cleric: 'wis', Druid: 'wis', Paladin: 'cha', Ranger: 'wis', Sorcerer: 'cha', Warlock: 'cha', Wizard: 'int',
};
const label = (ability: Ability) => ABILITY_NAMES[ability][0].toUpperCase() + ABILITY_NAMES[ability].slice(1);

/** The eighteen skills as the sheet keys them, with the ability each uses. */
export const SKILLS = {
  acrobatics: 'dex', animalHandling: 'wis', arcana: 'int', athletics: 'str', deception: 'cha', history: 'int',
  insight: 'wis', intimidation: 'cha', investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleightOfHand: 'dex', stealth: 'dex', survival: 'wis',
} as const satisfies Record<string, Ability>;
export type Skill = keyof typeof SKILLS;

/** "Sleight of Hand" as the sheet's key, or null for a name that is not a skill. */
export function skillKey(name: string): Skill | null {
  const key = name.trim().toLowerCase().replace(/\s+(\w)/g, (_, letter: string) => letter.toUpperCase());
  return key in SKILLS ? (key as Skill) : null;
}

export type Scores = Record<Ability, number>;
export type Points = Partial<Record<Ability, number>>;

export interface ImprovementChoice {
  /** The level the improvement comes at. */
  level: number;
  /** The feat taken. */
  feat: string;
  /** The ability score points the feat itself gives, where it gives any. */
  featPoints?: Points;
  /** The 2 points the house rule adds beside the feat: 2 to one score or 1 to two. */
  abilityPoints?: Points;
}

export interface CharacterChoices {
  name: string;
  species: string;
  background: string;
  classes: readonly ClassName[];
  level: number;
  /** The six scores before anything is added, each 3 to 18: how they were generated is the table's. */
  abilityScores: Scores;
  /** The background's increases: 2 and 1, or 1 three times. */
  backgroundIncreases: Points;
  originFeat: string;
  /** Skill proficiencies chosen from the classes' lists, as the sheet keys them. */
  skills: readonly Skill[];
  /** One for each level that gives a feat or ability score points, in any order. */
  improvements: readonly ImprovementChoice[];
  /**
   * The options taken where a feature or the species gives a choice, by the
   * choice's id and the options' labels (featureChoices.ts). One left out is
   * not written: the feature keeps its own name until the sheet says.
   */
  featureChoices?: Readonly<Record<string, readonly string[]>>;
  /**
   * The starting equipment taken: the option letter of the first class's
   * package ("A", "B", "C") and of the background's. Left out, the sheet
   * starts with no equipment.
   */
  equipment?: { class: string; background: string };
  /** The kinds of weapons carried whose mastery property the character uses, as many as its Weapon Mastery gives. */
  masteries?: readonly string[];
  /** The cantrips and spells of each casting class (spellChoices.ts). Left out, the sheet lists none. */
  spells?: readonly SpellPicks[];
  /** For each Magic Initiate taken, in the order taken: its list, ability, two cantrips and level 1 spell. Left out, not written. */
  magicInitiate?: readonly MagicInitiatePick[];
  /** The ability the species' spells are cast with (an Elf's lineage, a Tiefling's legacy). Left out, they are not written. */
  speciesSpellAbility?: CastingAbility;
}

export type BuildResult = { ok: true; sheet: Record<string, unknown>; summary: BuildSummary } | { ok: false; errors: string[] };

export interface BuildSummary {
  scores: Scores;
  hitPoints: number;
  proficiencyBonus: number;
  feats: string[];
}

const entries = (points: Points | undefined) =>
  (Object.entries(points ?? {}) as Array<[Ability, number]>).filter(([, amount]) => amount !== 0 && amount !== undefined);
const total = (points: Points | undefined) => entries(points).reduce((sum, [, amount]) => sum + amount, 0);
const modifier = (score: number) => Math.floor((score - 10) / 2);

/** How many skills each class lets its character choose: the "Choose 2:" of its Core Traits. */
export function classSkillChoices(name: ClassName): { count: number; among: Skill[] | 'any' } {
  const text = findClass(name)?.coreTraits['Skill Proficiencies'] ?? '';
  const count = Number(/Choose (?:any )?(\d)/.exec(text)?.[1] ?? 0);
  const list = /Choose \d: (.*)$/.exec(text);
  if (!list) return { count, among: 'any' };
  const among = list[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(skillKey).filter((skill): skill is Skill => skill !== null);
  return { count, among };
}

/** The ability score points a feat gives of itself: how many, among which scores, and up to what score. */
export function featPointsRule(feat: Feat, rules: CharacterRules): { total: number; among: Ability[]; cap: number } | null {
  const cap = feat.category === 'Epic Boon' ? 30 : abilityScoreCap(rules);
  if (feat.name === 'Ability Score Improvement') return { total: 2, among: [...ABILITIES], cap };
  const benefit = feat.benefits.find((entry) => entry.name === 'Ability Score Increase');
  if (!benefit) return null;
  const named = ABILITIES.filter((ability) => new RegExp(`\\b${label(ability)}\\b`).test(benefit.text));
  return { total: 1, among: named.length > 0 ? named : [...ABILITIES], cap };
}

/**
 * The Speed on a new sheet: the species', a Barbarian's Fast Movement and a
 * Ranger's Roving (10 feet each, not in Heavy armor), a Monk's Unarmored
 * Movement (its table's column, in no armor and with no Shield), and 10 feet
 * less in Heavy armor the character is not strong enough for.
 */
function speedOf(race: string, tracks: Tracks, level: number, inventory: InventoryItem[], strength: number): number {
  const worn = inventory.filter((item) => item.equipped).map((item) => findSrdArmor(item.name)).filter((armor) => armor !== null);
  const heavy = worn.find((armor) => armor.category === 'heavy');
  let speed = speciesSpeed({ race });
  for (const name of tracks) {
    const has = (feature: string) => featuresUpTo(name, level).some((entry) => entry.name === feature);
    if (!heavy && (has('Fast Movement') || has('Roving'))) speed += 10;
    if (worn.length === 0) speed += Number(/\d+/.exec(columnAt(name, 'Unarmored Movement', level) ?? '')?.[0] ?? 0);
  }
  return speed - (heavy?.strength && strength < heavy.strength ? 10 : 0);
}

/** Why a character cannot take a feat now, or null when it can. */
function prerequisiteRefusal(feat: Feat, at: { level: number; tracks: Tracks; scores: Scores }): string | null {
  for (const part of (feat.prerequisite ?? '').split(',').map((text) => text.trim()).filter(Boolean)) {
    const level = /^Level (\d+)\+$/.exec(part);
    const score = /^(.*) (\d+)\+$/.exec(part);
    if (level) {
      if (at.level < Number(level[1])) return `${feat.name} needs level ${level[1]}`;
    } else if (part === 'Fighting Style Feature') {
      const has = at.tracks.some((name) => (name === 'Fighter' && at.level >= 1) || ((name === 'Paladin' || name === 'Ranger') && at.level >= 2));
      if (!has) return `${feat.name} needs the Fighting Style feature`;
    } else if (part === 'Spellcasting Feature') {
      if (casterLevel(at.tracks, at.level) === 0 && !pactMagic(at.tracks, at.level)) return `${feat.name} needs the Spellcasting feature`;
    } else if (score) {
      const among = ABILITIES.filter((ability) => score[1].includes(label(ability)));
      if (!among.some((ability) => at.scores[ability] >= Number(score[2]))) return `${feat.name} needs ${part}`;
    }
  }
  return null;
}

export function buildCharacter(choices: CharacterChoices, rules: CharacterRules): BuildResult {
  const errors: string[] = [];
  const species = findSpecies(choices.species);
  const background = findBackground(choices.background);
  if (!species) errors.push('Choose a species of the reference document');
  if (!background) errors.push('Choose a background of the reference document');
  const classRefusal = tracksRefusal(choices.classes, rules);
  if (classRefusal) errors.push(classRefusal);
  if (!Number.isInteger(choices.level) || choices.level < 1 || choices.level > MAX_LEVEL) errors.push('A character is level 1 to 20');
  if (!choices.name.trim()) errors.push('A character needs a name');
  for (const ability of ABILITIES) {
    const score = choices.abilityScores[ability];
    if (!Number.isInteger(score) || score < 3 || score > 18) errors.push(`${label(ability)} starts between 3 and 18`);
  }
  if (errors.length > 0 || !species || !background) return { ok: false, errors };

  const tracks = choices.classes as unknown as Tracks;
  const level = choices.level;
  const scores: Scores = { ...choices.abilityScores };
  const add = (points: Points | undefined) => {
    for (const [ability, amount] of entries(points)) scores[ability] += amount;
  };

  // ── Origin ─────────────────────────────────────────────────────────────
  const increase = backgroundIncreaseRefusal(choices.backgroundIncreases, scores, background, rules);
  if (increase) errors.push(increase);
  else add(choices.backgroundIncreases);

  const taken: Feat[] = [];
  const origin = originFeatChoices(background, rules).find((feat) => feat.id === findFeat(choices.originFeat)?.id);
  if (!origin) {
    errors.push(rules.freeOriginFeat ? 'Choose an origin feat' : `${background.name} gives the ${background.feat} feat`);
  } else {
    taken.push(origin);
  }

  // ── Feats and ability scores, level by level ───────────────────────────
  const due: Improvement[] = improvements(tracks, level, rules);
  const chosen = [...choices.improvements].sort((a, b) => a.level - b.level);
  const unexpected = chosen.filter((choice) => !due.some((gain) => gain.level === choice.level));
  if (unexpected.length > 0) errors.push(`Level ${unexpected[0].level} gives no feat or ability score points`);
  for (const gain of due) {
    const picks = chosen.filter((choice) => choice.level === gain.level);
    // Level 19 gives an Epic Boon, and with the house rule nothing else; a level never gives two of the same kind.
    const pick = picks[due.filter((other) => other.level === gain.level).indexOf(gain)];
    if (!pick) {
      errors.push(`Level ${gain.level} gives a feat${gain.abilityPoints ? ` and ${gain.abilityPoints} ability score points` : ''}: choose them`);
      continue;
    }
    const feat = findFeat(pick.feat);
    if (!feat) {
      errors.push(`"${pick.feat}" is not a feat of the reference document`);
      continue;
    }
    const refusal =
      prerequisiteRefusal(feat, { level: gain.level, tracks, scores }) ??
      (feat.category === 'Origin' || feat.category === 'General' || feat.category === 'Fighting Style' || gain.level >= 19
        ? null
        : `${feat.name} is an Epic Boon, which level ${gain.level} does not give`) ??
      (!feat.repeatable && taken.some((other) => other.id === feat.id) ? `${feat.name} can be taken once` : null);
    if (refusal) {
      errors.push(refusal);
      continue;
    }
    taken.push(feat);

    const rule = featPointsRule(feat, rules);
    const featPoints = entries(pick.featPoints);
    if (!rule && featPoints.length > 0) errors.push(`${feat.name} gives no ability score points`);
    if (rule) {
      const wrong =
        total(pick.featPoints) !== rule.total ||
        featPoints.some(([ability, amount]) => amount < 1 || !rule.among.includes(ability)) ||
        featPoints.some(([ability, amount]) => scores[ability] + amount > rule.cap);
      if (wrong) errors.push(`${feat.name} at level ${gain.level} gives ${rule.total} to ${rule.among.length === 6 ? 'ability scores' : rule.among.map(label).join(' or ')}, to at most ${rule.cap}`);
      else add(pick.featPoints);
    }

    const extra = entries(pick.abilityPoints);
    if (gain.abilityPoints === 0 && extra.length > 0) errors.push(`Level ${gain.level} gives a feat, and no other ability score points`);
    if (gain.abilityPoints > 0) {
      const cap = abilityScoreCap(rules);
      const wrong = total(pick.abilityPoints) !== gain.abilityPoints || extra.some(([ability, amount]) => amount < 1 || scores[ability] + amount > cap);
      if (wrong) errors.push(`Level ${gain.level} gives ${gain.abilityPoints} ability score points, to at most ${cap}: 2 to one score or 1 to two`);
      else add(pick.abilityPoints);
    }
  }

  // ── Skills ─────────────────────────────────────────────────────────────
  const fromBackground = background.skillProficiencies.map(skillKey).filter((skill): skill is Skill => skill !== null);
  const picks = [...new Set(choices.skills)];
  if (picks.length !== choices.skills.length || picks.some((skill) => !(skill in SKILLS))) errors.push('Each skill is chosen once, from the eighteen');
  // The first class gives its full choice of skills. A second class adds none: gestalt widens the list, not the count.
  const allowance = classSkillChoices(tracks[0]).count;
  const lists = tracks.map((name) => classSkillChoices(name).among);
  const open = lists.some((among) => among === 'any');
  const offered = new Set(lists.flatMap((among) => (among === 'any' ? [] : among)));
  if (picks.length !== allowance) errors.push(`${tracks[0]} chooses ${allowance} skills`);
  if (!open && picks.some((skill) => !offered.has(skill))) errors.push(`Choose skills from the list of ${tracks.join(' or ')}`);
  if (picks.some((skill) => fromBackground.includes(skill))) errors.push(`${background.name} already gives ${background.skillProficiencies.join(' and ')}`);

  // ── The options of features and of the species ────────────────────────
  const optionPicks: Record<string, readonly string[]> = { ...(choices.featureChoices ?? {}) };
  for (const choice of FEATURE_CHOICES) {
    if (choice.asked) continue;
    // A feat's option that is the score it increased: the one its points went to.
    const pick = chosen.find((entry) => findFeat(entry.feat)?.name === choice.feat);
    const option = choice.options.find((entry) => entries(pick?.featPoints).some(([ability]) => label(ability) === entry.label));
    delete optionPicks[choice.id];
    if (option) optionPicks[choice.id] = [option.label];
  }
  const options = applyChoices({ classes: tracks, level, species: species.name, feats: taken.map((feat) => feat.name) }, optionPicks);
  errors.push(...options.errors);
  // A Fighting Style feat a level gave is not chosen again as the class's Fighting Style.
  const twice = taken.find((feat) => options.added.some((entry) => findFeat(entry.name)?.id === feat.id && entry.name.endsWith(' feat)')));
  if (twice && !twice.repeatable) errors.push(`${twice.name} can be taken once`);

  // A Divine Order's or Primal Order's training, added to the classes' own.
  const training = (key: string) =>
    options.taken.flatMap(({ option }) => (key === 'Armor Training' ? option.training?.armor : key === 'Weapon Proficiencies' ? option.training?.weapons : undefined) ?? []);

  // ── Starting equipment and weapon masteries ───────────────────────────
  const classTraits = (key: string) =>
    [
      ...new Set([...tracks.map((name) => findClass(name)?.coreTraits[key]), ...training(key)].filter((text): text is string => !!text && text !== 'None')),
    ].join('; ');
  const packages: EquipmentPackage[] = [];
  if (choices.equipment) {
    const fromClass = classEquipment(tracks[0]).find((entry) => entry.option === choices.equipment!.class);
    const fromBackground = backgroundEquipment(background).find((entry) => entry.option === choices.equipment!.background);
    // A gestalt character's starting equipment is its first class's, as a multiclass character's is.
    if (!fromClass) errors.push(`${tracks[0]} offers starting equipment ${classEquipment(tracks[0]).map((entry) => entry.option).join(', ')}`);
    if (!fromBackground) errors.push(`${background.name} offers starting equipment ${backgroundEquipment(background).map((entry) => entry.option).join(', ')}`);
    packages.push(...[fromClass, fromBackground].filter((entry): entry is EquipmentPackage => entry !== undefined));
  }
  const inventory: InventoryItem[] = inventoryOf(packages, classTraits('Armor Training'));
  const masteries = [...new Set((choices.masteries ?? []).map((name) => findSrdWeapon(name)?.name ?? name))];
  const masteryCount = Math.max(0, ...tracks.map((name) => weaponMasteryCount(name, level)));
  if (masteries.length > masteryCount) errors.push(masteryCount === 0 ? 'This character has no Weapon Mastery' : `Weapon Mastery gives ${masteryCount} kinds of weapons at level ${level}`);
  for (const name of masteryCount > 0 ? masteries : []) {
    const weapon = findSrdWeapon(name);
    if (!weapon) errors.push(`"${name}" is not a weapon of the reference document`);
    else if (!inventory.some((item) => item.name === weapon.name)) errors.push(`Weapon Mastery is chosen among the weapons carried, and ${weapon.name} is not one`);
    else if (!proficientWith(weapon, classTraits('Weapon Proficiencies'))) errors.push(`Weapon Mastery needs proficiency with the ${weapon.name}`);
    else if (!tracks.some((track) => weaponMasteryCount(track, level) > 0 && masteryAllows(track, weapon))) errors.push(`A Barbarian's Weapon Mastery takes melee weapons, and the ${weapon.name} is not one`);
  }

  // ── Spells ─────────────────────────────────────────────────────────────
  // What other features add to a class's choice: a Thaumaturge's cantrip, a Land Druid's spells of its land.
  const extras: Partial<Record<ClassName, AllowanceExtra & { alwaysCantrips?: string[] }>> = {};
  for (const { choice, option } of options.taken) {
    if (choice.class && option.cantrips) extras[choice.class] = { ...extras[choice.class], cantrips: (extras[choice.class]?.cantrips ?? 0) + option.cantrips };
  }
  const land = options.taken.find(({ choice }) => choice.id === 'landType')?.option.label;
  if (land && tracks.includes('Druid')) {
    const spells = landSpellsAt(land, level);
    extras.Druid = {
      ...extras.Druid,
      alwaysPrepared: spells.filter((spell) => spell.level > 0).map((spell) => spell.name),
      alwaysCantrips: spells.filter((spell) => spell.level === 0).map((spell) => spell.name),
    };
  }
  if (choices.spells) errors.push(...spellPicksRefusals(tracks, level, choices.spells, extras));
  // Magic Initiate: one pick for each time it is taken; a background's names its list, unless the campaign frees the origin feat.
  const initiates: Array<MagicInitiateList | null> = taken
    .filter((feat) => feat.name === MAGIC_INITIATE)
    .map((_, index) => (index === 0 && origin?.name === MAGIC_INITIATE && !rules.freeOriginFeat ? magicInitiateListOf(background.feat) : null));
  errors.push(...magicInitiateRefusals(choices.magicInitiate ?? [], initiates));
  if (choices.speciesSpellAbility && !hasSpeciesSpells(species.name)) errors.push(`${species.name} has no spells to choose an ability for`);
  const lineage = options.taken.find(({ choice }) => choice.species === species.name)?.option.label ?? null;
  const grants = sheetGrantsOf({
    level,
    proficiencyBonus: proficiencyBonus(level),
    species: species.name,
    lineage,
    speciesAbility: choices.speciesSpellAbility,
    magicInitiate: errors.length === 0 ? (choices.magicInitiate ?? []) : [],
    mysticArcanum: choices.spells?.find((pick) => pick.class === 'Warlock')?.mysticArcanum ?? [],
  });
  errors.push(...grants.errors);
  const classSpells = sheetSpellsOf(tracks, level, choices.spells ?? [], extras);
  // A spell a feat or a species grants is not chosen again by a class: it is known once, with one ability.
  for (const pick of choices.spells ?? []) {
    for (const written of [...(pick.cantrips ?? []), ...(pick.prepared ?? [])]) {
      const spell = findSpell(written);
      const grant = grants.granted.find((entry) => entry.source !== 'Mystic Arcanum' && findSpell(entry.name)?.id === spell?.id);
      if (spell && grant) errors.push(`${spell.name} is already granted by ${grant.source}: choose another for ${pick.class}`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  // ── The sheet ──────────────────────────────────────────────────────────
  const bonus = proficiencyBonus(level);
  const mods = Object.fromEntries(ABILITIES.map((ability) => [ability, modifier(scores[ability])])) as Scores;
  const saves = savingThrowProficiencies(tracks);
  const proficient = new Set<Skill>([...fromBackground, ...picks]);
  const toughness = species.traits.some((trait) => trait.name === 'Dwarven Toughness') ? level : 0;
  const built = buildFeatures(tracks, level);
  // Draconic Resilience: 3 more Hit Points at Sorcerer level 3, and 1 more each level after.
  const draconic = built.some((feature) => feature.name === 'Draconic Resilience') ? draconicResilienceHitPoints(level) : 0;
  const hitPoints = fixedHitPoints(tracks, level, mods.con) + toughness + draconic;
  const alert = taken.some((feat) => feat.name === 'Alert') ? bonus : 0;
  const slots = spellSlots(tracks, level);
  const pact = pactMagic(tracks, level);
  if (pact) slots[pact.slotLevel - 1] += pact.slots;
  const core = classTraits;
  // The class spells and the granted ones, each once.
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

  const sheet: Record<string, unknown> = {
    characterName: choices.name.trim(),
    class: tracks.join(' / '),
    level,
    race: options.race ?? species.name,
    background: background.name,
    experiencePoints: 0,
    inspiration: false,
    proficiencyBonus: bonus,
    stats: Object.fromEntries(ABILITIES.map((ability) => [ABILITY_NAMES[ability], { score: scores[ability], modifier: mods[ability] }])),
    savingThrows: Object.fromEntries(
      ABILITIES.map((ability) => [ABILITY_NAMES[ability], { proficient: saves.includes(ability), bonus: mods[ability] + (saves.includes(ability) ? bonus : 0) }])
    ),
    skills: Object.fromEntries(
      (Object.keys(SKILLS) as Skill[]).map((skill) => [
        skill,
        { proficient: proficient.has(skill), expertise: false, bonus: mods[SKILLS[skill]] + (proficient.has(skill) ? bonus : 0) },
      ])
    ),
    passivePerception: 10 + mods.wis + (proficient.has('perception') ? bonus : 0),
    // The armor worn and the Shield, or 10 + Dexterity, or Unarmored Defense; set below.
    armorClass: 10,
    initiative: mods.dex + alert,
    initiativeBonus: alert,
    speed: speedOf(options.race ?? species.name, tracks, level, inventory, scores.str),
    hp: { maximum: hitPoints, current: hitPoints, temporary: 0 },
    conditions: [],
    exhaustionLevel: 0,
    hitDice: [{ class: tracks.join(' / '), die: `d${hitDie(tracks)}`, maximum: level, remaining: level }],
    deathSaves: { successes: 0, failures: 0 },
    attacks: attacksOf(inventory, {
      str: mods.str,
      dex: mods.dex,
      proficiencyBonus: bonus,
      proficiencies: core('Weapon Proficiencies'),
      monkLevel: tracks.includes('Monk') ? level : 0,
      masteries,
    }),
    ...(choices.equipment ? { inventory, currency: { cp: 0, sp: 0, ep: 0, gp: packages.reduce((sum, entry) => sum + entry.gold, 0), pp: 0 } } : {}),
    proficiencies: {
      armor: core('Armor Training'),
      weapons: core('Weapon Proficiencies'),
      tools: [core('Tool Proficiencies'), background.toolProficiency].filter(Boolean).join('; '),
      languages: '',
    },
    featuresAndTraits: [
      ...species.traits.map((trait) => ({
        name: `${trait.name} (${species.name})`,
        description: [trait.text, ...(trait.options ?? []).map((option) => `${option.name}. ${option.text}`)].join('\n\n'),
      })),
      ...taken.map((feat) => ({
        name: options.renamed.get(renameKey('feat', feat.name)) ?? `${feat.name} (${feat.category} feat)`,
        description: [feat.description, ...feat.benefits.map((benefit) => `${benefit.name}. ${benefit.text}`), feat.repeatable ? `Repeatable. ${feat.repeatable}` : '']
          .filter(Boolean)
          .join('\n\n'),
      })),
      ...built.map((feature) => ({
        name: options.renamed.get(renameKey(feature.from, feature.name)) ?? `${feature.name} (${feature.from} ${feature.level})`,
        description: feature.text.join('\n\n'),
      })),
      ...options.added,
    ],
    ...(casts
      ? {
          spellcasting: {
            class: tracks.filter((name) => CLASSES[name].caster).join(' / '),
            cantrips,
            spells: listed,
            ...(grants.granted.length > 0 ? { grantedSpells: grants.granted } : {}),
            slots: Object.fromEntries(slots.map((count, index) => [String(index + 1), { total: count, expended: 0 }])),
          },
        }
      : {}),
  };
  // The Armor Class of what is worn, its features (Unarmored Defense, Draconic Resilience, the Defense fighting style)
  // as the sheet names them, the way the sheet editor works it out.
  const featureNames = (sheet.featuresAndTraits as Array<{ name: string }>).map((feature) => feature.name);
  sheet.armorClass = Math.max(
    1,
    armorClassOf({
      dex: mods.dex, con: mods.con, wis: mods.wis, cha: mods.cha, classes: tracks,
      features: featureNames,
      equipped: inventory.filter((item) => item.equipped).map((item) => item.name),
    }).armorClass
  );
  // The save DC and attack bonus, worked out as the sheet editor does (utils/rules/dnd5e.ts), so the spells
  // a player adds are offered in combat without first saving the sheet in the editor. Two casting classes
  // under gestalt: the first one's ability, which the player can change in the editor.
  // A character with no casting class casts what a feat or its species grants with the ability chosen for it.
  const granted = grants.granted.find((entry) => entry.ability)?.ability;
  const castingAbility =
    tracks.map((name) => SPELLCASTING_ABILITY[name]).find((ability) => ability !== undefined) ??
    (Object.keys(ABILITY_LABEL) as CastingAbility[]).find((ability) => ABILITY_LABEL[ability] === granted);
  if (casts && castingAbility) {
    const spellcasting = sheet.spellcasting as Record<string, unknown>;
    spellcasting.ability = label(castingAbility);
    spellcasting.spellSaveDC = dnd5eSpellSaveDC(sheet);
    spellcasting.spellAttackBonus = dnd5eSpellAttackBonus(sheet);
  }

  return { ok: true, sheet, summary: { scores, hitPoints, proficiencyBonus: bonus, feats: taken.map((feat) => feat.name) } };
}
