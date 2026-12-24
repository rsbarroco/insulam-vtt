// ============================================
// What the builder asks, for the choices made so far
//
// The form holds a species, a background, classes, a level, ability scores,
// skills and feats. Everything those give to choose is worked out here: the
// options of species traits, features and feats, languages and tools, the
// spells of each class, Magic Initiate's, the weapons of Weapon Mastery. Each
// is a question with the options the character can take now, and the answers
// come back as the parts of `CharacterChoices` they make.
//
// A question not answered in full is open, and buildCharacter.ts says so too:
// a character with one is not built.
//
// Pure.
// ============================================

import type { CharacterRules } from '../../utils/characterRules';
import { findSrdWeapon, proficientWith } from '../../utils/srdWeapons';
import { tracksRefusal, type ClassName } from './advancement';
import { backgroundSkills, masteryCountOf, needsSpeciesAbility, resolve, type CharacterState, type Resolved } from './characterState';
import type { CharacterChoices } from './buildCharacter';
import { classesIn, straightPath, type Path } from './classPath';
import { choiceDue, FEATURE_CHOICES, openOptions, type FeatureChoice } from './featureChoices';
import { ABILITY_LABEL, CASTING_ABILITIES, MAGIC_INITIATE, MAGIC_INITIATE_LISTS, MYSTIC_ARCANUM, magicInitiateListOf, speciesSpellsOf, type CastingAbility, type MagicInitiateList, type MagicInitiatePick } from './grantedSpells';
import { findBackground, findFeat, findSpecies } from './origins';
import { optionOf, Questions, sameSpell, spellOption, type Answers, type Question } from './questions';
import type { Skill } from './skills';
import { canLearn, classSpellcasting, classSpellList, secretsFull, spellAllowance, spellbookFull, type SpellPicks } from './spellChoices';
import { allSpells, findSpell, type Spell } from './spells';
import { backgroundEquipment, classEquipment, inventoryOf, masteryAllows, weaponMasteryCount } from './startingEquipment';

export interface BuildDraft {
  species: string;
  background: string;
  classes: readonly ClassName[];
  level: number;
  originFeat: string;
  skills: readonly Skill[];
  /** The feats taken at levels, in order. */
  feats: readonly string[];
  /** The option letters of the starting equipment; '' for one not chosen yet. */
  equipment: { class: string; background: string };
  answers: Answers;
}

export type BuildSection = 'species' | 'background' | 'features' | 'feats' | 'equipment' | 'spells';
export interface BuildQuestion extends Question {
  /** The part of the form it belongs to. */
  section: BuildSection;
  /** What gives it: "Rogue 1", "Elf". */
  from: string;
}

/** The parts of the choices the answers make. */
export type AnsweredChoices = Required<Pick<CharacterChoices, 'featureChoices' | 'masteries' | 'spells' | 'magicInitiate'>> & Pick<CharacterChoices, 'speciesSpellAbility'>;

const sectionOf = (choice: FeatureChoice): BuildSection =>
  choice.spell?.fromBook || choice.id === 'evocationSavant' ? 'spells'
    : choice.species ? 'species'
    : choice.background || choice.everyone ? 'background'
    : choice.feat ? 'feats'
    : 'features';

const givenBy = (choice: FeatureChoice): string =>
  choice.class ? `${choice.class} ${choice.level}` : (choice.species ?? choice.background ?? (choice.feat ? 'Feat' : 'Every character'));

export function buildQuestions(draft: BuildDraft, rules: CharacterRules): { questions: BuildQuestion[]; errors: string[]; choices: AnsweredChoices } {
  const species = findSpecies(draft.species);
  const background = findBackground(draft.background);
  const classes = tracksRefusal(draft.classes, rules) ? [] : draft.classes;
  const path: Path = classes.length > 0 ? straightPath(classes, draft.level) : [[]];
  const asking = new Questions(draft.answers);
  const placed: Array<Pick<BuildQuestion, 'section' | 'from'>> = [];
  const ask = (section: BuildSection, from: string, question: Parameters<Questions['ask']>[0]) => {
    const before = asking.asked.length;
    const picked = asking.ask(question);
    if (asking.asked.length > before) placed.push({ section, from });
    return picked;
  };

  const state: CharacterState & { options: Record<string, string[]>; spells: SpellPicks[]; magicInitiate: MagicInitiatePick[] } = {
    path,
    scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    species,
    background,
    skills: [...new Set([...(background ? backgroundSkills(background) : []), ...draft.skills])],
    options: {},
    feats: [draft.originFeat, ...draft.feats].flatMap((name) => findFeat(name)?.name ?? []),
    dice: [],
    spells: [],
    magicInitiate: [],
    masteries: [],
    inventory: [],
  };
  let at: Resolved = resolve(state);

  // ── The options of features, species, background and feats ─────────────
  const asked = FEATURE_CHOICES.filter((choice) => choice.asked && !choice.spell?.fromBook);
  /** The Wizard's spellbook, once it is asked. */
  let inBook: string[] = [];
  /** The options a choice offers beside the rest, those picked for it that can be, and how many it takes. */
  const offer = (choice: FeatureChoice) => {
    const others = { ...state.options, [choice.id]: [] as string[] };
    const beside = resolve({ ...state, options: others });
    const wanted = (draft.answers[`choice:${choice.id}`] ?? []).filter((label) => choice.options.some((option) => option.label === label));
    const free = (options: readonly FeatureChoice['options'][number][]) =>
      options.filter((option) => {
        const spell = choice.spell && option.grants?.spell;
        if (!spell) return true;
        return !beside.grants.granted.some((entry) => sameSpell(entry.name, spell)) && (!choice.spell!.fromBook || inBook.some((entry) => sameSpell(entry, spell)));
      });
    const can = new Set(
      [
        ...openOptions(choice, beside.who, others, beside.ledger),
        // One can need another picked with it: Thirsting Blade and Pact of the Blade.
        ...openOptions(choice, beside.who, { ...others, [choice.id]: wanted }, beside.ledger),
      ].map((option) => option.label)
    );
    for (const label of wanted) {
      const rest = { ...others, [choice.id]: wanted.filter((other) => other !== label) };
      if (openOptions(choice, beside.who, rest, beside.ledger).some((option) => option.label === label)) can.add(label);
      else can.delete(label);
    }
    return { due: choiceDue(choice, beside.who, others, beside.ledger), options: free(choice.options.filter((option) => can.has(option.label))), wanted };
  };
  // A choice can turn on one asked after it (Expertise in a skill the feat Skilled gives), so the answers are read once before the questions are put.
  for (const choice of asked) {
    const { due, options, wanted } = offer(choice);
    const picked = wanted.filter((label) => options.some((option) => option.label === label)).slice(0, due);
    if (picked.length > 0) state.options[choice.id] = picked;
  }
  const put = (choice: FeatureChoice) => {
    const { due, options } = offer(choice);
    const picked = ask(sectionOf(choice), givenBy(choice), { id: `choice:${choice.id}`, title: choice.title, min: due, max: due, options: options.map(optionOf) });
    if (picked.length > 0) state.options[choice.id] = picked;
    else delete state.options[choice.id];
  };
  for (const choice of asked) put(choice);
  at = resolve(state);

  // ── Weapon Mastery ─────────────────────────────────────────────────────
  const packages = [
    ...(classes.length > 0 ? classEquipment(classes[0]).filter((entry) => entry.option === draft.equipment.class) : []),
    ...(background ? backgroundEquipment(background).filter((entry) => entry.option === draft.equipment.background) : []),
  ];
  const masteryCount = masteryCountOf(path);
  let masteries: string[] = [];
  if (masteryCount > 0 && packages.length === 2) {
    const weapons = [...new Set(inventoryOf(packages, at.training.armor).flatMap((item) => findSrdWeapon(item.name) ?? []))].filter(
      (weapon) => proficientWith(weapon, at.training.weapons) && classes.some((name) => weaponMasteryCount(name, draft.level) > 0 && masteryAllows(name, weapon))
    );
    const count = Math.min(masteryCount, weapons.length);
    masteries = ask('equipment', 'Weapon Mastery', {
      id: 'masteries', title: 'Weapon Mastery', min: count, max: count,
      text: `The kinds of weapons you carry whose mastery property you use${count < masteryCount ? `: the class gives ${masteryCount}, and you carry ${count} it can take` : ''}.`,
      options: weapons.map((weapon) => ({ value: weapon.name, label: weapon.name, hint: weapon.mastery })),
    });
  }

  // ── Spells of the species and of Magic Initiate ────────────────────────
  if (needsSpeciesAbility(state)) {
    const lineage = asked.find((choice) => choice.species === species!.name && choice.writes === 'race');
    const given = speciesSpellsOf(species!.name, (lineage && state.options[lineage.id]?.[0]) ?? null).map((entry) => (entry.level > 1 ? `${entry.spell} (from level ${entry.level})` : entry.spell));
    const [ability] = ask('species', species!.name, {
      text: given.length > 0 ? `${given.join(', ')}.` : undefined,
      id: 'speciesAbility', title: `Spellcasting ability of your ${species!.name} spells`, min: 1, max: 1,
      options: CASTING_ABILITIES.map((value) => ({ value, label: ABILITY_LABEL[value] })),
    }) as CastingAbility[];
    if (ability) state.speciesSpellAbility = ability;
    at = resolve(state);
  }
  const initiates = at.feats.filter((feat) => feat.name === MAGIC_INITIATE).length;
  const fixed = findFeat(draft.originFeat)?.name === MAGIC_INITIATE && !rules.freeOriginFeat && background ? magicInitiateListOf(background.feat) : null;
  const granted = (spell: Spell) => at.grants.granted.some((entry) => sameSpell(entry.name, spell.name));
  for (let index = 0; index < initiates; index++) {
    const key = `:${index}`;
    const name = initiates > 1 ? `Magic Initiate ${index + 1}` : MAGIC_INITIATE;
    const taken = state.magicInitiate.map((pick) => pick.list);
    let list: MagicInitiateList | null | undefined = index === 0 ? fixed : null;
    if (!list) {
      [list] = ask('spells', 'Feat', {
        id: `initiateList${key}`, title: `${name}: spell list`, min: 1, max: 1,
        options: MAGIC_INITIATE_LISTS.map((value) => ({ value, label: value, ...(taken.includes(value) ? { disabled: 'Taken' } : {}) })),
      }) as MagicInitiateList[];
    }
    if (!list) continue;
    const [ability] = ask('spells', 'Feat', {
      id: `initiateAbility${key}`, title: `${name}: spellcasting ability`, min: 1, max: 1,
      options: CASTING_ABILITIES.map((value) => ({ value, label: ABILITY_LABEL[value] })),
    }) as CastingAbility[];
    const options = (kind: 'cantrip' | 'spell') => classSpellList(list!, kind, 1).filter((spell) => !granted(spell)).map(spellOption);
    const cantrips = ask('spells', 'Feat', { id: `initiateCantrips${key}`, title: `${name}: ${list} cantrips`, min: 2, max: 2, options: options('cantrip') });
    const [spell] = ask('spells', 'Feat', {
      id: `initiateSpell${key}`, title: `${name}: a level 1 ${list} spell`, min: 1, max: 1, options: options('spell'),
      text: 'Always prepared, and cast once a Long Rest without a slot.',
    });
    // What is picked so far is the character's, so that the classes below do not offer it again.
    state.magicInitiate.push({ list, ability: ability ?? 'int', cantrips, spell: spell ?? '' });
    at = resolve(state);
  }
  const complete = state.magicInitiate.filter((pick, index) => (draft.answers[`initiateAbility:${index}`] ?? []).length > 0 && pick.cantrips.length === 2 && pick.spell);

  // ── The spells of each class ───────────────────────────────────────────
  for (const name of classesIn(path)) {
    if (!classSpellcasting(name)) continue;
    const allowance = spellAllowance(name, draft.level, at.extras[name])!;
    const always = [...(at.extras[name]?.alwaysCantrips ?? []), ...allowance.alwaysPrepared];
    const given = new Set([...always, ...at.grants.granted.filter((entry) => entry.source !== MYSTIC_ARCANUM).map((entry) => entry.name)].map((entry) => findSpell(entry)?.id));
    const mine = (spell: Spell) => !given.has(spell.id);
    const from = `${name} ${draft.level}`;
    const cantrips = ask('spells', from, {
      id: `cantrips:${name}`, title: `${name} cantrips`, min: allowance.cantrips, max: allowance.cantrips, options: classSpellList(name, 'cantrip').filter(mine).map(spellOption),
    });
    const learnable = allSpells().filter((spell) => spell.level >= 1 && spell.level <= allowance.maxSpellLevel && canLearn(name, draft.level, spell));
    let pool = learnable;
    let spellbook: string[] | undefined;
    if (allowance.spellbook !== null) {
      const book = at.extras[name]?.book ?? [];
      spellbook = ask('spells', from, {
        id: `spellbook:${name}`, title: 'Spellbook', min: allowance.spellbook, max: allowance.spellbook,
        text: draft.level > 1 ? 'Six spells of level 1, and two for each level after the first, each of a level it had slots for when it learned it.' : undefined,
        options: learnable.filter((spell) => !book.some((entry) => sameSpell(entry, spell.name))).map(spellOption),
        refuse: (picked, spell) => spellbookFull(draft.level, picked, spell),
      });
      const written = [...spellbook, ...book];
      pool = learnable.filter((spell) => written.some((entry) => sameSpell(entry, spell.name)));
      // Those a feature chooses among the book (Spell Mastery, Signature Spells) are prepared by it, and not counted below.
      inBook = written;
      for (const choice of FEATURE_CHOICES.filter((entry) => entry.asked && entry.spell?.fromBook)) put(choice);
      at = resolve(state);
      for (const grant of at.grants.granted) if (written.some((entry) => sameSpell(entry, grant.name))) given.add(findSpell(grant.name)?.id);
    }
    const prepared = ask('spells', from, {
      id: `prepared:${name}`, title: `${name}: prepared spells`, min: allowance.prepared, max: allowance.prepared,
      text: [always.length > 0 ? `Always prepared, and not counted: ${always.join(', ')}.` : '', spellbook ? 'From the spellbook.' : ''].filter(Boolean).join(' ') || undefined,
      options: pool.filter(mine).map(spellOption),
      refuse: (picked, spell) => secretsFull(name, draft.level, picked, spell),
    });
    const mysticArcanum = allowance.mysticArcanum.flatMap((level) =>
      ask('spells', from, {
        id: `arcanum:${level}`, title: `Mystic Arcanum: a level ${level} spell`, min: 1, max: 1, options: classSpellList(name, 'spell').filter((spell) => spell.level === level).map(spellOption),
      })
    );
    state.spells.push({ class: name, cantrips, prepared, ...(spellbook ? { spellbook } : {}), ...(name === 'Warlock' && allowance.mysticArcanum.length > 0 ? { mysticArcanum } : {}) });
  }

  return {
    questions: asking.asked.map((question, index) => ({ ...question, ...placed[index] })),
    errors: asking.errors,
    choices: {
      featureChoices: state.options,
      masteries,
      spells: state.spells,
      magicInitiate: complete,
      ...(state.speciesSpellAbility ? { speciesSpellAbility: state.speciesSpellAbility } : {}),
    },
  };
}

