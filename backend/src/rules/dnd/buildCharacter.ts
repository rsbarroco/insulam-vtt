// ============================================
// Building a character from its choices, by the D&D rules and the campaign's
//
// A player chooses a species, a background, one class or two, ability
// scores, feats, skills, spells, starting equipment and whatever else the
// species, the feats and the classes ask (featureChoices.ts). This checks the
// choices against the rules as the campaign has them
// (utils/characterRules.ts); the sheet they make is written by
// characterState.ts, the way a level gained later is (levelUp.ts).
//
// Pure: the caller stores what comes back. A choice left out is no error
// here: it is named in `open`, and the route that builds for a player refuses
// while there is one (routes/rules.ts).
//
// What is not worked out is said in docs/TACTICAL_MODE.md: most numbers a
// species trait or a feature changes in play.
// ============================================

import { abilityScoreCap, type CharacterRules } from '../../utils/characterRules';
import type { Ability } from './conditions';
import {
  CLASSES, hitDie, improvements, MAX_LEVEL, proficiencyBonus, tracksRefusal, type ClassName, type Improvement, type Tracks,
} from './advancement';
import { levelsOf, straightPath, type ClassLevels } from './classPath';
import { FEATURE_CHOICES } from './featureChoices';
import { backgroundIncreaseRefusal, findBackground, findFeat, findSpecies, originFeatChoices, type Feat } from './origins';
import { backgroundEquipment, classEquipment, inventoryOf, masteryAllows, weaponMasteryCount, type EquipmentPackage, type InventoryItem } from './startingEquipment';
import { classSpellcasting, spellPicksRefusals, type SpellPicks } from './spellChoices';
import { hasSpeciesSpells, MAGIC_INITIATE, magicInitiateListOf, magicInitiateRefusals, type CastingAbility, type MagicInitiateList, type MagicInitiatePick } from './grantedSpells';
import { findSpell } from './spells';
import { findSrdWeapon, proficientWith } from '../../utils/srdWeapons';
import {
  ABILITIES, abilityLabel as label, backgroundSkills, capstone, masteryCountOf, needsSpeciesAbility, openChoices, resolve, writeSheet,
  type CharacterState, type Scores,
} from './characterState';
import { classSkillChoices, SKILLS, type Skill } from './skills';

export { ABILITIES, type Scores } from './characterState';
export { classSkillChoices, skillKey, SKILLS, type Skill } from './skills';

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
   * The options taken where a feature, the species, the background or a feat
   * gives a choice, by the choice's id and the options' labels
   * (featureChoices.ts). One left out is not written, and is still open.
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

export type BuildResult = { ok: true; sheet: Record<string, unknown>; summary: BuildSummary; open: OpenChoice[] } | { ok: false; errors: string[] };

/** Something the rules ask of the character and its choices do not say. */
export interface OpenChoice {
  /** The choice's id (featureChoices.ts), or which part of the form it is. */
  id: string;
  title: string;
  /** How many options are still to take. */
  missing: number;
}

export interface BuildSummary {
  scores: Scores;
  hitPoints: number;
  proficiencyBonus: number;
  feats: string[];
}

const entries = (points: Points | undefined) =>
  (Object.entries(points ?? {}) as Array<[Ability, number]>).filter(([, amount]) => amount !== 0 && amount !== undefined);
const total = (points: Points | undefined) => entries(points).reduce((sum, [, amount]) => sum + amount, 0);

/** How many points ability scores can still take before a cap: none are given past it. */
const roomIn = (scores: Scores, among: readonly Ability[], cap: number) => among.reduce((sum, ability) => sum + Math.max(0, cap - scores[ability]), 0);

/** The ability score points a feat gives of itself: how many, among which scores, and up to what score. */
export function featPointsRule(feat: Feat, rules: CharacterRules): { total: number; among: Ability[]; cap: number } | null {
  const cap = feat.category === 'Epic Boon' ? 30 : abilityScoreCap(rules);
  if (feat.name === 'Ability Score Improvement') return { total: 2, among: [...ABILITIES], cap };
  const benefit = feat.benefits.find((entry) => entry.name === 'Ability Score Increase');
  if (!benefit) return null;
  const named = ABILITIES.filter((ability) => new RegExp(`\\b${label(ability)}\\b`).test(benefit.text));
  return { total: 1, among: named.length > 0 ? named : [...ABILITIES], cap };
}

/** Why a character cannot take a feat now, or null when it can. */
export function prerequisiteRefusal(feat: Feat, at: { level: number; levels: ClassLevels; scores: Scores }): string | null {
  for (const part of (feat.prerequisite ?? '').split(',').map((text) => text.trim()).filter(Boolean)) {
    const level = /^Level (\d+)\+$/.exec(part);
    const score = /^(.*) (\d+)\+$/.exec(part);
    if (level) {
      if (at.level < Number(level[1])) return `${feat.name} needs level ${level[1]}`;
    } else if (part === 'Fighting Style Feature') {
      const has = (at.levels.Fighter ?? 0) >= 1 || (at.levels.Paladin ?? 0) >= 2 || (at.levels.Ranger ?? 0) >= 2;
      if (!has) return `${feat.name} needs the Fighting Style feature`;
    } else if (part === 'Spellcasting Feature') {
      if (!(Object.keys(at.levels) as ClassName[]).some((name) => CLASSES[name].caster)) return `${feat.name} needs the Spellcasting feature`;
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
      prerequisiteRefusal(feat, { level: gain.level, levels: levelsOf(straightPath(tracks, gain.level)), scores }) ??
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
        total(pick.featPoints) !== Math.min(rule.total, roomIn(scores, rule.among, rule.cap)) ||
        featPoints.some(([ability, amount]) => amount < 1 || !rule.among.includes(ability)) ||
        featPoints.some(([ability, amount]) => scores[ability] + amount > rule.cap);
      if (wrong) errors.push(`${feat.name} at level ${gain.level} gives ${rule.total} to ${rule.among.length === 6 ? 'ability scores' : rule.among.map(label).join(' or ')}, to at most ${rule.cap}`);
      else add(pick.featPoints);
    }

    const extra = entries(pick.abilityPoints);
    if (gain.abilityPoints === 0 && extra.length > 0) errors.push(`Level ${gain.level} gives a feat, and no other ability score points`);
    if (gain.abilityPoints > 0) {
      const cap = abilityScoreCap(rules);
      const wrong = total(pick.abilityPoints) !== Math.min(gain.abilityPoints, roomIn(scores, ABILITIES, cap)) || extra.some(([ability, amount]) => amount < 1 || scores[ability] + amount > cap);
      if (wrong) errors.push(`Level ${gain.level} gives ${gain.abilityPoints} ability score points, to at most ${cap}: 2 to one score or 1 to two`);
      else add(pick.abilityPoints);
    }
  }

  // ── Skills ─────────────────────────────────────────────────────────────
  const fromBackground = backgroundSkills(background);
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
  // ── Starting equipment and weapon masteries ───────────────────────────
  const packages: EquipmentPackage[] = [];
  if (choices.equipment) {
    const fromClass = classEquipment(tracks[0]).find((entry) => entry.option === choices.equipment!.class);
    const fromBackground = backgroundEquipment(background).find((entry) => entry.option === choices.equipment!.background);
    // A gestalt character's starting equipment is its first class's, as a multiclass character's is.
    if (!fromClass) errors.push(`${tracks[0]} offers starting equipment ${classEquipment(tracks[0]).map((entry) => entry.option).join(', ')}`);
    if (!fromBackground) errors.push(`${background.name} offers starting equipment ${backgroundEquipment(background).map((entry) => entry.option).join(', ')}`);
    packages.push(...[fromClass, fromBackground].filter((entry): entry is EquipmentPackage => entry !== undefined));
  }
  const masteries = [...new Set((choices.masteries ?? []).map((name) => findSrdWeapon(name)?.name ?? name))];
  const path = straightPath(tracks, level);
  const state: CharacterState = {
    path,
    scores: capstone(scores, levelsOf(path)),
    species,
    background,
    skills: [...fromBackground, ...picks],
    options: optionPicks,
    feats: taken.map((feat) => feat.name),
    // The whole die at level 1, then half the die plus one: the fixed value.
    dice: path[0].map((_, index) => (index === 0 ? hitDie(tracks) : hitDie(tracks) / 2 + 1)),
    spells: choices.spells ?? [],
    magicInitiate: choices.magicInitiate ?? [],
    speciesSpellAbility: choices.speciesSpellAbility,
    masteries,
    inventory: [],
  };
  const at = resolve(state);
  errors.push(...at.errors);
  // A Fighting Style feat a level gave is not chosen again as the class's Fighting Style, nor a feat a feature gives.
  const again = at.feats.find(
    (feat, index) => !feat.repeatable && (at.feats.findIndex((other) => other.id === feat.id) !== index || at.options.added.some((entry) => findFeat(entry.name)?.id === feat.id && entry.name.endsWith(' feat)')))
  );
  if (again) errors.push(`${again.name} can be taken once`);

  const inventory: InventoryItem[] = inventoryOf(packages, at.training.armor);
  const masteryCount = masteryCountOf(path);
  if (masteries.length > masteryCount) errors.push(masteryCount === 0 ? 'This character has no Weapon Mastery' : `Weapon Mastery gives ${masteryCount} kinds of weapons at level ${level}`);
  for (const name of masteryCount > 0 ? masteries : []) {
    const weapon = findSrdWeapon(name);
    if (!weapon) errors.push(`"${name}" is not a weapon of the reference document`);
    else if (!inventory.some((item) => item.name === weapon.name)) errors.push(`Weapon Mastery is chosen among the weapons carried, and ${weapon.name} is not one`);
    else if (!proficientWith(weapon, at.training.weapons)) errors.push(`Weapon Mastery needs proficiency with the ${weapon.name}`);
    else if (!tracks.some((track) => weaponMasteryCount(track, level) > 0 && masteryAllows(track, weapon))) errors.push(`A Barbarian's Weapon Mastery takes melee weapons, and the ${weapon.name} is not one`);
  }

  // ── Spells ─────────────────────────────────────────────────────────────
  if (choices.spells) errors.push(...spellPicksRefusals(tracks, level, choices.spells, at.extras));
  // Magic Initiate: one pick for each time it is taken; a background's names its list, unless the campaign frees the origin feat.
  const initiates: Array<MagicInitiateList | null> = at.feats
    .filter((feat) => feat.name === MAGIC_INITIATE)
    .map((_, index) => (index === 0 && origin?.name === MAGIC_INITIATE && !rules.freeOriginFeat ? magicInitiateListOf(background.feat) : null));
  errors.push(...magicInitiateRefusals(choices.magicInitiate ?? [], initiates));
  if (choices.speciesSpellAbility && !hasSpeciesSpells(species.name)) errors.push(`${species.name} has no spells to choose an ability for`);
  // A spell a feat or a species grants is not chosen again by a class: it is known once, with one ability.
  for (const pick of choices.spells ?? []) {
    for (const written of [...(pick.cantrips ?? []), ...(pick.prepared ?? [])]) {
      const spell = findSpell(written);
      const grant = at.grants.granted.find((entry) => entry.source !== 'Mystic Arcanum' && findSpell(entry.name)?.id === spell?.id);
      if (spell && grant) errors.push(`${spell.name} is already granted by ${grant.source}: choose another for ${pick.class}`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  // ── What is still to choose ────────────────────────────────────────────
  const unanswered = openChoices(state, at).map(({ choice, missing }): OpenChoice => ({ id: choice.id, title: choice.title, missing }));
  if (!choices.equipment) unanswered.push({ id: 'equipment', title: 'Starting equipment', missing: 1 });
  if (!choices.spells && tracks.some((name) => classSpellcasting(name))) unanswered.push({ id: 'spells', title: 'Spells', missing: 1 });
  const initiatesOpen = initiates.length - (choices.magicInitiate ?? []).length;
  if (initiatesOpen > 0) unanswered.push({ id: 'magicInitiate', title: MAGIC_INITIATE, missing: initiatesOpen });
  if (needsSpeciesAbility(state)) unanswered.push({ id: 'speciesSpellAbility', title: 'The ability your species’ spells are cast with', missing: 1 });
  const canMaster = inventory.filter((item) => {
    const weapon = findSrdWeapon(item.name);
    return weapon && proficientWith(weapon, at.training.weapons) && tracks.some((track) => weaponMasteryCount(track, level) > 0 && masteryAllows(track, weapon));
  });
  const masteriesOpen = Math.min(masteryCount, canMaster.length) - masteries.length;
  if (choices.equipment && masteriesOpen > 0) unanswered.push({ id: 'masteries', title: 'Weapon Mastery', missing: masteriesOpen });

  // ── The sheet ──────────────────────────────────────────────────────────
  const { attacks, ...written } = writeSheet({ ...state, inventory }, undefined, rules);
  const sheet: Record<string, unknown> = {
    characterName: choices.name.trim(),
    ...written,
    experiencePoints: 0,
    inspiration: false,
    conditions: [],
    exhaustionLevel: 0,
    deathSaves: { successes: 0, failures: 0 },
    attacks,
    ...(choices.equipment ? { inventory, currency: { cp: 0, sp: 0, ep: 0, gp: packages.reduce((sum, entry) => sum + entry.gold, 0), pp: 0 } } : {}),
  };
  const hitPoints = (written.hp as { maximum: number }).maximum;
  return { ok: true, sheet, summary: { scores: state.scores, hitPoints, proficiencyBonus: proficiencyBonus(level), feats: at.feats.map((feat) => feat.name) }, open: unanswered };
}
