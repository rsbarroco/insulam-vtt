// ============================================
// Reading a sheet back into the choices it was made of
//
// To gain a level, a character's choices have to be known: which class each
// spell was chosen for, which options its features took. A sheet built here
// keeps them in its `build` record (characterState.ts), but the sheet is what
// counts, and players change it: they swap a prepared spell after a Long
// Rest, or write a new Fighting Style over the old one. So the sheet is read
// first, and the record only says what the sheet cannot.
//
// A sheet written by hand has no record. What it says is worked out: its
// classes and level, its feats and the options named among its features, its
// skills, its spells on the lists of its classes. What it cannot say is left
// for the level-up to ask (levelUp.ts): how the levels of two classes are
// divided, or whether its subclass is the reference document's.
//
// Pure.
// ============================================

import { findSrdWeapon } from '../../utils/srdWeapons';
import { CLASS_NAMES, hitDiceOf, type ClassName } from './advancement';
import { levelsOf, pathOf, straightPath, type Path } from './classPath';
import { findClass } from './classes';
import {
  ABILITIES, ABILITY_NAMES, backgroundSkills, resolve, speciesNamed, type BuildRecord, type CharacterState, type Scores,
} from './characterState';
import { choiceCount, FEATURE_CHOICES, type Chooser } from './featureChoices';
import {
  ABILITY_LABEL, CASTING_ABILITIES, MAGIC_INITIATE, MAGIC_INITIATE_LISTS, MYSTIC_ARCANUM, type CastingAbility, type MagicInitiatePick,
} from './grantedSpells';
import { findBackground, findFeat } from './origins';
import { SKILL_KEYS, type Skill } from './skills';
import { canLearn, classSpellcasting, spellAllowance, type SpellPicks } from './spellChoices';
import { findSpell, grantedSpellsOf, type SheetSpellcasting } from './spells';
import type { InventoryItem } from './startingEquipment';

export type Sheet = Record<string, unknown>;

export const plainName = (name: string) => name.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
/** A feature's name without where it came from: "Blessed Strikes: Divine Strike (Cleric 7)" and "Alert (Origin feat)". */
export const bareName = (name: string) =>
  plainName(name).replace(new RegExp(`\\s*\\((?:(?:${CLASS_NAMES.join('|')}) \\d+|(?:origin|general|fighting style|epic boon) feat)\\)$`, 'i'), '');
const fromClass = (name: string) => new RegExp(`\\((?:${CLASS_NAMES.join('|')}) \\d+\\)$`, 'i').test(name.trim());

/** The names of a sheet's features, however each is kept. */
export function featureNames(sheet: Sheet): string[] {
  const list = Array.isArray(sheet.featuresAndTraits) ? sheet.featuresAndTraits : [];
  return list.map((entry) => (typeof entry === 'string' ? entry : String((entry as { name?: unknown })?.name ?? ''))).filter((name) => name.trim() !== '');
}

/** The items of a proficiency box as a person writes them: "Light armor; Shields", "Common, Elvish". */
export const boxItems = (text: unknown): string[] =>
  typeof text === 'string' ? text.split(/[;,\n]/).map((part) => part.trim()).filter(Boolean) : [];

const recordIn = (sheet: Sheet): Partial<BuildRecord> => (sheet.build && typeof sheet.build === 'object' ? (sheet.build as Partial<BuildRecord>) : {});
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

export interface ClassesRead {
  /** The path, when the sheet settles it. */
  path: Path | null;
  /** The classes named, in order. */
  classes: ClassName[];
  /** The ways the levels can be divided, when the sheet does not say: the player picks one. */
  ways: Array<{ value: string; label: string; hint?: string; path: Path }>;
  /** Why the sheet's classes cannot be levelled here. */
  refusal: string | null;
}

/** What a sheet's class line and level say of the class taken at each level. */
export function readClasses(sheet: Sheet, gestalt: boolean): ClassesRead {
  const none = { path: null, classes: [], ways: [] };
  const level = typeof sheet.level === 'number' && Number.isInteger(sheet.level) ? sheet.level : 0;
  if (level < 1) return { ...none, refusal: 'The sheet has no level' };
  const kept = pathOf(sheet);
  if (kept) return { path: kept, classes: [...new Set(kept.flat())], ways: [], refusal: null };

  const parts = (typeof sheet.class === 'string' ? sheet.class : '').split('/').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return { ...none, refusal: 'The sheet names no class' };
  const read = parts.map((part) => ({
    part,
    name: CLASS_NAMES.find((name) => new RegExp(`^${name}\\b`, 'i').test(part)) ?? null,
    // "Fighter 3 / Rogue 2" says how its levels are divided.
    levels: Number(/\b(\d{1,2})\b/.exec(part)?.[1] ?? 0),
  }));
  const unknown = read.find((entry) => !entry.name);
  if (unknown) return { ...none, refusal: `"${unknown.part}" is not a class of the reference document. Raise its level in the sheet editor` };
  const classes = [...new Set(read.map((entry) => entry.name!))];
  if (classes.length !== read.length) return { ...none, refusal: 'The sheet names a class twice' };
  if (classes.length === 1) return { path: straightPath(classes, level), classes, ways: [], refusal: null };

  const divided = read.reduce((sum, entry) => sum + entry.levels, 0) === level && read.every((entry) => entry.levels > 0);
  if (divided) return { path: [read.flatMap((entry) => Array.from({ length: entry.levels }, () => entry.name!))], classes, ways: [], refusal: null };
  if (classes.length > 2) {
    const example = classes.map((name, index) => `${name} ${index === 0 ? Math.max(1, level - classes.length + 1) : 1}`).join(' / ');
    return { ...none, refusal: `Write how many levels each class has into the sheet's class, for example "${example}"` };
  }
  const [a, b] = classes;
  const both = { value: 'both', label: `Both at level ${level}`, hint: 'Gestalt', path: straightPath(classes, level) };
  const split = Array.from({ length: level - 1 }, (_, index) => {
    const second = index + 1;
    const first = level - second;
    return {
      value: `${first}+${second}`,
      label: `${a} ${first}, ${b} ${second}`,
      hint: 'Multiclass',
      path: [[...Array.from({ length: first }, () => a), ...Array.from({ length: second }, () => b)]],
    };
  });
  return { path: null, classes, ways: gestalt ? [both, ...split] : [...split, both], refusal: null };
}

/** The ability scores a sheet has; 10 for one it does not say. */
export function readScores(sheet: Sheet): Scores {
  const stats = (sheet.stats ?? {}) as Record<string, { score?: unknown } | undefined>;
  return Object.fromEntries(
    ABILITIES.map((ability) => {
      const score = stats[ABILITY_NAMES[ability]]?.score;
      return [ability, typeof score === 'number' ? score : 10];
    })
  ) as Scores;
}

const spellId = (name: string) => findSpell(name)?.id ?? null;

/** The Magic Initiate picks a sheet's granted spells make up, two cantrips and a spell at a time. */
function initiatesIn(sheet: Sheet, taken: number): MagicInitiatePick[] {
  const granted = grantedSpellsOf(sheet as SheetSpellcasting).filter((entry) => entry.source === MAGIC_INITIATE);
  const cantrips = granted.filter((entry) => findSpell(entry.name)?.level === 0);
  const spells = granted.filter((entry) => findSpell(entry.name)?.level === 1);
  return spells.slice(0, taken).flatMap((spell, index) => {
    const own = cantrips.slice(index * 2, index * 2 + 2);
    const ability = CASTING_ABILITIES.find((entry) => ABILITY_LABEL[entry] === spell.ability);
    const list = MAGIC_INITIATE_LISTS.find((name) => [spell, ...own].every((entry) => findSpell(entry.name)?.classes.includes(name)));
    return own.length === 2 && ability && list ? [{ list, ability, cantrips: own.map((entry) => entry.name), spell: spell.name }] : [];
  });
}

/** The state a sheet is in, on a path that is settled. */
export function readState(sheet: Sheet, path: Path): CharacterState {
  const record = recordIn(sheet);
  const level = path[0].length;
  const levels = levelsOf(path);
  const race = typeof sheet.race === 'string' ? sheet.race : '';
  const species = speciesNamed(race);
  const background = findBackground(typeof sheet.background === 'string' ? sheet.background : '');
  const names = featureNames(sheet);
  const casting = (sheet.spellcasting ?? {}) as NonNullable<SheetSpellcasting['spellcasting']>;
  const written = new Map(
    [...strings(casting.cantrips).map((name) => ({ name, prepared: true })), ...(casting.spells ?? []).map((spell) => ({ name: spell.name, prepared: spell.prepared !== false }))]
      .flatMap(({ name, prepared }) => (findSpell(name) ? [[findSpell(name)!.id, prepared] as const] : []))
  );
  const stillKnown = (list: unknown) => strings(list).filter((name) => written.has(spellId(name) ?? ''));

  // ── The options of features ────────────────────────────────────────────
  const who: Chooser = {
    classes: Object.keys(levels) as ClassName[], level, levels, first: [...new Set(path.map((track) => track[0]))],
    species: species?.name ?? '', background: background?.name, feats: names.map((name) => findFeat(bareName(name))?.name ?? ''),
  };
  const recorded = (record.options && typeof record.options === 'object' ? record.options : {}) as Record<string, unknown>;
  const options: Record<string, string[]> = {};
  const claimed = new Set<string>();
  const onSheet = new Set(names.map(bareName));
  for (const choice of FEATURE_CHOICES) {
    const before = strings(recorded[choice.id]);
    if (choice.writes === 'grants') {
      const kept = before.filter((label) => choice.options.some((option) => option.label === label));
      const labels = choice.spell ? kept.filter((label) => written.has(spellId(label) ?? '')) : kept;
      if (labels.length > 0) options[choice.id] = labels;
      continue;
    }
    const count = choiceCount(choice, who, options);
    if (count === 0) continue;
    const present = choice.options.filter((option) =>
      choice.writes === 'race' ? plainName(option.name) === plainName(race) : onSheet.has(bareName(option.name)) && !claimed.has(bareName(option.name))
    );
    // The ones the record gives this choice first: a Fighter's two Fighting Styles are named alike.
    const ordered = [...present.filter((option) => before.includes(option.label)), ...present.filter((option) => !before.includes(option.label))].slice(0, count);
    for (const option of ordered) claimed.add(bareName(option.name));
    if (ordered.length > 0) options[choice.id] = choice.options.filter((option) => ordered.includes(option)).map((option) => option.label);
    // Keep the order they were taken in, where it is known.
    const known = options[choice.id];
    if (known) options[choice.id] = [...before.filter((label) => known.includes(label)), ...known.filter((label) => !before.includes(label))];
  }

  // ── Feats: those the features name, less the ones an option already gave ─
  const fromOptions = FEATURE_CHOICES.flatMap((choice) =>
    choice.options.filter((option) => (options[choice.id] ?? []).includes(option.label)).flatMap((option) => option.grants?.feat ?? (option.name.endsWith('(Fighting Style feat)') ? option.label : []))
  );
  const feats: string[] = [];
  for (const name of names) {
    const feat = fromClass(name) ? null : findFeat(bareName(name));
    // "Defense (AC)" is a note, not the feat: the whole of the bare name has to be the feat's, but for a detail in brackets.
    if (!feat || plainName(feat.name) !== bareName(name).replace(/\s*\(.*\)$/, '')) continue;
    const at = fromOptions.findIndex((other) => findFeat(other)?.id === feat.id);
    if (at >= 0) fromOptions.splice(at, 1);
    else feats.push(feat.name);
  }
  // The record keeps the order they were taken in.
  for (const name of strings(record.feats).reverse()) {
    const at = feats.lastIndexOf(name);
    if (at >= 0) feats.unshift(...feats.splice(at, 1));
  }

  // ── Skills, Expertise, and what the boxes say beside the classes' own ──
  const skillsWritten = (sheet.skills ?? {}) as Record<string, { proficient?: unknown; expertise?: unknown } | undefined>;
  const optionSkills = new Set<Skill>();
  const optionExpertise = new Set<Skill>();
  for (const choice of FEATURE_CHOICES) {
    for (const option of choice.options) {
      if (!(options[choice.id] ?? []).includes(option.label)) continue;
      if (option.grants?.skill) optionSkills.add(option.grants.skill);
      if (option.grants?.expertise) optionExpertise.add(option.grants.expertise);
    }
  }
  const proficient = SKILL_KEYS.filter((skill) => skillsWritten[skill]?.proficient === true || skillsWritten[skill]?.expertise === true);
  const own = proficient.filter((skill) => !optionSkills.has(skill));
  const kept = (strings(record.skills) as Skill[]).filter((skill) => own.includes(skill));
  const skills = [...kept, ...own.filter((skill) => !kept.includes(skill))];
  // A sheet with no skills at all still has its background's.
  if (!sheet.skills) skills.push(...backgroundSkills(background));

  const inventory = (Array.isArray(sheet.inventory) ? sheet.inventory : []) as InventoryItem[];
  const attacks = (Array.isArray(sheet.attacks) ? sheet.attacks : []) as Array<{ name?: string; useMastery?: boolean }>;

  // ── Spells the class has not chosen: granted, or Magic Initiate's ──────
  const granted = grantedSpellsOf(sheet as SheetSpellcasting);
  const taken = feats.concat((options.versatile ?? []), (options.eldritchInvocations ?? []).map((label) => /\((.+)\)$/.exec(label)?.[1] ?? '')).filter((name) => findFeat(name)?.name === MAGIC_INITIATE).length;
  const recordInitiates = (Array.isArray(record.magicInitiate) ? record.magicInitiate : []).filter(
    (pick) => pick && stillKnown([...strings(pick.cantrips), pick.spell]).length === strings(pick.cantrips).length + 1
  );
  const magicInitiate = recordInitiates.length > 0 ? recordInitiates : initiatesIn(sheet, taken);
  const lineage = granted.find((entry) => /^(Elven Lineage|Fiendish Legacy|Gnomish Lineage)$/.test(entry.source))?.ability;
  const speciesSpellAbility = record.speciesSpellAbility ?? CASTING_ABILITIES.find((ability: CastingAbility) => ABILITY_LABEL[ability] === lineage);

  const state: CharacterState = {
    path, scores: readScores(sheet), species, background, skills, options, feats,
    dice: Array.isArray(record.dice) && record.dice.length === level && record.dice.every((die) => typeof die === 'number') ? record.dice : averageDice(path),
    spells: [],
    magicInitiate,
    ...(speciesSpellAbility ? { speciesSpellAbility } : {}),
    masteries: [...new Set(attacks.filter((attack) => attack?.useMastery).flatMap((attack) => findSrdWeapon(attack.name)?.name ?? []))],
    inventory,
    otherSubclass: (strings(record.otherSubclass) as ClassName[]).filter((name) => levels[name]),
  };
  const at = resolve(state);
  const boxes = (sheet.proficiencies && !Array.isArray(sheet.proficiencies) ? sheet.proficiencies : {}) as Record<string, unknown>;
  const beyond = (items: string[], known: readonly string[]) => items.filter((item) => !known.some((other) => plainName(other) === plainName(item)));
  state.beside = {
    expertise: SKILL_KEYS.filter((skill) => skillsWritten[skill]?.expertise === true && !optionExpertise.has(skill)),
    tools: beyond(boxItems(boxes.tools), at.training.tools),
    languages: beyond(boxItems(boxes.languages), at.languages),
  };

  // ── The spells of each class ───────────────────────────────────────────
  const elsewhere = new Set([...granted.map((entry) => spellId(entry.name)), ...at.grants.granted.map((entry) => spellId(entry.name))]);
  const recordSpells = (Array.isArray(record.spells) ? record.spells : []) as SpellPicks[];
  const casters = (Object.keys(levels) as ClassName[]).filter((name) => classSpellcasting(name));
  const picks: SpellPicks[] = casters.map((name) => {
    const pick = recordSpells.find((entry) => entry?.class === name);
    const always = new Set((spellAllowance(name, levels[name]!, at.extras[name])?.alwaysPrepared ?? []).map(spellId));
    const mine = (list: unknown) => stillKnown(list).filter((entry) => !always.has(spellId(entry)));
    const book = mine(pick?.spellbook);
    return {
      class: name,
      cantrips: mine(pick?.cantrips),
      prepared: mine(pick?.prepared).filter((entry) => written.get(spellId(entry)!)),
      ...(name === 'Wizard' ? { spellbook: book } : {}),
      ...(name === 'Warlock' ? { mysticArcanum: pick ? stillKnown(pick.mysticArcanum) : granted.filter((entry) => entry.source === MYSTIC_ARCANUM).map((entry) => entry.name) } : {}),
    };
  });
  // What is on the sheet and no pick accounts for goes to the first class that could have chosen it and has room.
  const accounted = new Set([
    ...picks.flatMap((pick) => [...(pick.cantrips ?? []), ...(pick.prepared ?? []), ...(pick.spellbook ?? []), ...(pick.mysticArcanum ?? [])]).map(spellId),
    ...casters.flatMap((name) => [...(at.extras[name]?.book ?? []), ...(at.extras[name]?.alwaysCantrips ?? []), ...(spellAllowance(name, levels[name]!, at.extras[name])?.alwaysPrepared ?? [])]).map(spellId),
    ...elsewhere,
  ]);
  const book = picks.find((pick) => pick.class === 'Wizard');
  for (const [id, prepared] of written) {
    const spell = findSpell(id)!;
    if (accounted.has(id)) {
      // A Wizard's prepared spells change on a Long Rest: any of the book marked as prepared is.
      const inBook = book && [...(book.spellbook ?? []), ...(at.extras.Wizard?.book ?? [])].some((entry) => spellId(entry) === id);
      if (inBook && prepared && !elsewhere.has(id) && !book.prepared!.some((entry) => spellId(entry) === id)) (book.prepared as string[]).push(spell.name);
      continue;
    }
    for (const pick of picks) {
      const allowance = spellAllowance(pick.class, levels[pick.class]!, at.extras[pick.class])!;
      const list = spell.level === 0 ? pick.cantrips! : pick.spellbook ?? pick.prepared!;
      const room = pick.spellbook && spell.level > 0 ? true : list.length < (spell.level === 0 ? allowance.cantrips : allowance.prepared);
      if (!room || spell.level > allowance.maxSpellLevel || !canLearn(pick.class, levels[pick.class]!, spell)) continue;
      (list as string[]).push(spell.name);
      if (pick.spellbook && spell.level > 0 && prepared) (pick.prepared as string[]).push(spell.name);
      break;
    }
  }
  state.spells = picks;
  return state;
}

/** The whole die at level 1 and the average after, for a sheet that does not say what was rolled. */
export const averageDice = (path: Path): number[] => hitDiceOf(path).map((die, index) => (index === 0 ? die : die / 2 + 1));

/** Whether a sheet that is past level 3 in a class shows the reference document's subclass for it. */
export function showsSubclass(sheet: Sheet, name: ClassName): boolean {
  const subclass = findClass(name)?.subclass;
  if (!subclass) return false;
  const known = featureNames(sheet).map(plainName);
  return known.some((entry) => entry.includes(plainName(subclass.name)) || subclass.features.some((feature) => entry.startsWith(plainName(feature.name))));
}
