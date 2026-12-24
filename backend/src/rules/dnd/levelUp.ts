// ============================================
// Gaining a level, by the D&D rules and the campaign's
//
// SRD 5.2.1, "Level Advancement" and "Multiclassing". One level at a time:
//
//   • the class it is taken in, on each of a gestalt character's two tracks;
//     another class of the track needs 13 in its primary abilities and in
//     those of the track's classes;
//   • Hit Points: the Hit Die's average or a roll of it (the player's
//     choice), the larger die once in gestalt, plus the Constitution
//     modifier, which counts for every level when it changes;
//   • a Hit Die, the Proficiency Bonus, the features of the class and of its
//     subclass, spell slots by the multiclass table;
//   • every choice the level brings: a feat and ability scores, the options
//     of features, cantrips, prepared spells, a Wizard's two spells for the
//     book, a Warlock's arcanum, weapon masteries; and what the rules let a
//     character replace when it gains a level.
//
// `planLevel` asks all of it as questions, and once they are answered makes
// the sheet of the next level. The sheet a player has is not written again:
// what the choices make at the level it is at (`writeSheet` of what
// readSheet.ts reads) is compared with what they make a level later, and only
// the difference goes onto the sheet. A bonus from a magic item, a feature
// written by hand, what is spent and what is carried stay as they are. What
// cannot be raised that way (a homebrew weapon's attack) is said in `notes`.
//
// Current Hit Points stay too: the rules raise the maximum only.
//
// Pure: the die is rolled by the caller's `roll`.
// ============================================

import { abilityScoreCap, type CharacterRules } from '../../utils/characterRules';
import { findSrdWeapon, proficientWith } from '../../utils/srdWeapons';
import type { Ability } from './conditions';
import { CLASS_NAMES, hitDiceOf, improvementsOf, MAX_LEVEL, type ClassName } from './advancement';
import { classesIn, levelsOf, type ClassLevels, type Path } from './classPath';
import { findClass } from './classes';
import { featPointsRule, prerequisiteRefusal } from './buildCharacter';
import {
  ABILITIES, abilityLabel, capstone, fromOtherSubclass, masteryCountOf, modifierOf, needsSpeciesAbility, resolve, wielderOf, writeSheet,
  type CharacterState, type Resolved,
} from './characterState';
import { choiceCount, choiceDue, FEATURE_CHOICES, featOpen, openOptions, type ChoiceOption, type FeatureChoice } from './featureChoices';
import { featureParagraphs } from './featureText';
import { ABILITY_LABEL, CASTING_ABILITIES, MAGIC_INITIATE, MAGIC_INITIATE_LISTS, speciesSpellsOf, type CastingAbility, type MagicInitiateList, type MagicInitiatePick } from './grantedSpells';
import { mergeLevel, type Change } from './mergeSheet';
import { allFeats, featInCampaign, findFeat } from './origins';
import { averageDice, bareName, featureNames, plainName, readClasses, readScores, readState, showsSubclass, type Sheet } from './readSheet';
import { featDetail, optionOf, Questions, sameSpell, spellOption, type Answers, type Question, type QuestionOption } from './questions';
import { canLearn, classSpellcasting, classSpellList, spellAllowance, type SpellPicks } from './spellChoices';
import { allSpells, findSpell, type Spell } from './spells';
import { masteryAllows, weaponMasteryCount } from './startingEquipment';

export interface LevelPlan {
  /** The level it goes to. */
  level: number;
  questions: Question[];
  /** What is wrong with the answers given. */
  errors: string[];
  /** The titles of the questions that still need an answer. */
  open: string[];
  changes: Change[];
  /** What the table has to look at itself. */
  notes: string[];
  /** The sheet of the next level, once nothing is wrong or open. */
  sheet: Sheet | null;
  /** The Hit Die result, when it was rolled. */
  rolled?: { die: number; result: number };
}

/** The classes whose cantrips and prepared spells can be replaced, one each, when a level in the class is gained; the others change theirs on a Long Rest. */
const SWAPS_CANTRIP: readonly ClassName[] = ['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock'];
const SWAPS_PREPARED: readonly ClassName[] = ['Bard', 'Sorcerer', 'Warlock'];

/** The primary ability a class asks 13 of to multiclass into it or out of it: any one of a group, and every group. */
const PRIMARY: Readonly<Record<ClassName, ReadonlyArray<readonly Ability[]>>> = {
  Barbarian: [['str']], Bard: [['cha']], Cleric: [['wis']], Druid: [['wis']], Fighter: [['str', 'dex']], Monk: [['dex'], ['wis']],
  Paladin: [['str'], ['cha']], Ranger: [['dex'], ['wis']], Rogue: [['dex']], Sorcerer: [['cha']], Warlock: [['cha']], Wizard: [['int']],
};

/** Why a character cannot take a first level in a class, or null when it can. */
export function multiclassRefusal(into: ClassName, track: readonly ClassName[], scores: Readonly<Record<Ability, number>>): string | null {
  for (const name of [into, ...new Set(track)]) {
    for (const group of PRIMARY[name]) {
      if (!group.some((ability) => scores[ability] >= 13)) return `Needs ${group.map(abilityLabel).join(' or ')} 13 for ${name}`;
    }
  }
  return null;
}

const plus = (value: number) => (value < 0 ? `−${-value}` : `+${value}`);

/** Replace one entry of a list: which, and by what. Returns the list as it then is. */
function swap(
  level: Questions,
  id: string,
  title: string,
  held: readonly string[],
  replacements: (out: string) => QuestionOption[],
  blocked: (value: string) => string | undefined = () => undefined
): string[] {
  const instead = new Map(held.map((value) => [value, replacements(value).filter((option) => option.value !== value)]));
  const reason = (value: string) => blocked(value) ?? (instead.get(value)!.length === 0 ? 'Nothing else to take' : undefined);
  if (held.every((value) => reason(value))) return [...held];
  const [out] = level.ask({
    id: `swapOut:${id}`,
    title: `Replace one: ${title}`,
    text: 'You can replace one of these now, or keep them all.',
    min: 0,
    max: 1,
    options: held.map((value) => ({ value, label: value, ...(reason(value) ? { disabled: reason(value) } : {}) })),
  });
  if (!out) return [...held];
  const [into] = level.ask({ id: `swapIn:${id}`, title: `In place of ${out}`, min: 1, max: 1, options: instead.get(out)! });
  return held.map((value) => (value === out ? (into ?? value) : value));
}

/** The options of choices the character no longer gets: the cantrips of a Pact of the Tome given up. */
function pruned(options: Record<string, string[]>, at: Resolved): Record<string, string[]> {
  return Object.fromEntries(Object.entries(options).filter(([id]) => choiceCount(FEATURE_CHOICES.find((choice) => choice.id === id)!, at.who, options) > 0));
}

/**
 * A sheet built before its texts told the campaign's limit on ability scores
 * told the printed one: a feature nobody has rewritten since is put in the
 * campaign's words.
 */
function inItsWords(sheet: Record<string, unknown>, printed: Record<string, unknown>, told: Record<string, unknown>): Record<string, unknown> {
  const texts = (from: Record<string, unknown>) => (Array.isArray(from.featuresAndTraits) ? from.featuresAndTraits : []) as Array<{ description?: string }>;
  const by = new Map(texts(printed).map((entry, index) => [entry.description, texts(told)[index].description]));
  return {
    ...sheet,
    ...(Array.isArray(sheet.featuresAndTraits)
      ? { featuresAndTraits: texts(sheet).map((entry) => (entry?.description && by.has(entry.description) ? { ...entry, description: by.get(entry.description) } : entry)) }
      : {}),
  };
}

/** The sheet's next level as questions, and the sheet once they are answered; or why the sheet cannot gain one here. */
export function planLevel(
  sheet: Sheet,
  rules: CharacterRules,
  answers: Answers,
  roll: ((sides: number) => number) | null = null
): { ok: true; plan: LevelPlan } | { ok: false; reason: string } {
  const read = readClasses(sheet, rules.gestalt);
  if (read.refusal) return { ok: false, reason: read.refusal };
  const from = sheet.level as number;
  if (from >= MAX_LEVEL) return { ok: false, reason: 'This character is level 20, the highest there is' };
  const to = from + 1;
  const level = new Questions(answers);
  const notes: string[] = [];
  const plan = (rest: Partial<LevelPlan> = {}): { ok: true; plan: LevelPlan } => ({
    ok: true,
    plan: { level: to, questions: level.asked, errors: level.errors, open: level.open(), changes: [], notes, sheet: null, ...rest },
  });

  // ── What the sheet does not say ────────────────────────────────────────
  let path: Path | null = read.path;
  if (!path) {
    const [way] = level.ask({
      id: 'ways', title: `How are the levels of ${read.classes.join(' and ')} divided?`, min: 1, max: 1,
      text: 'The sheet names two classes and one level. It is asked once, and kept.',
      options: read.ways.map(({ value, label, hint }) => ({ value, label, ...(hint ? { hint } : {}) })),
    });
    path = read.ways.find((entry) => entry.value === way)?.path ?? null;
    if (!path) return plan();
  }
  const recorded = !!sheet.build && read.path !== null;
  const before: CharacterState = readState(sheet, path);
  const oldLevels = levelsOf(path);
  const subclassQuestion = (name: ClassName, text: string) => {
    const own = findClass(name)!.subclass;
    const [pick] = level.ask({
      id: `subclass:${name}`, title: `${name} subclass`, text, min: 1, max: 1,
      options: [
        { value: own.name, label: own.name, detail: own.description },
        { value: 'other', label: 'Another one, not in the reference document', hint: 'Its features and spells are yours to write on the sheet' },
      ],
    });
    return pick;
  };
  const other = new Set(before.otherSubclass ?? []);
  for (const name of classesIn(path)) {
    if (recorded || oldLevels[name]! < 3 || showsSubclass(sheet, name)) continue;
    if (subclassQuestion(name, 'The sheet lists none of the subclass’s features: which one is it?') === 'other') other.add(name);
  }
  before.otherSubclass = [...other];

  // ── The class of the level ─────────────────────────────────────────────
  const scores = readScores(sheet);
  const advanced: ClassName[] = [];
  const nextPath: Path = path.map((track, index) => {
    const own = [...new Set(track)];
    const taken = new Set(path!.filter((_, other) => other !== index).flat());
    const last = track[track.length - 1];
    const [pick] = level.ask({
      id: `class:${index}`,
      title: path!.length > 1 ? `Class of level ${to}, ${index === 0 ? 'first' : 'second'} track` : `Class of level ${to}`,
      text: 'Going on in the same class is the usual way. Another class starts at its level 1.',
      min: 1, max: 1, fallback: [last],
      options: CLASS_NAMES.filter((name) => !taken.has(name))
        .map((name) => {
          const refusal = own.includes(name) ? null : multiclassRefusal(name, track, scores);
          return { value: name, label: `${name} ${(oldLevels[name] ?? 0) + 1}`, ...(own.includes(name) ? {} : { hint: 'Multiclass' }), ...(refusal ? { disabled: refusal } : {}) };
        })
        .sort((a, b) => Number(own.includes(b.value as ClassName)) - Number(own.includes(a.value as ClassName))),
    });
    advanced.push((pick as ClassName) ?? last);
    return [...track, (pick as ClassName) ?? last];
  });
  if (new Set(nextPath.map((track) => track[to - 1])).size !== nextPath.length) {
    level.errors.push('A gestalt character advances in two different classes');
    return plan();
  }
  const levels: ClassLevels = levelsOf(nextPath);

  // ── Hit Points ─────────────────────────────────────────────────────────
  const die = hitDiceOf(nextPath)[to - 1];
  const average = die / 2 + 1;
  const [method] = level.ask({
    id: 'hitPoints', title: 'Hit Points', text: `Your Constitution modifier is added to either one.`, min: 1, max: 1,
    options: [
      { value: 'average', label: `Take the average: ${average}` },
      { value: 'roll', label: `Roll a d${die}`, hint: 'The server rolls when you save the level' },
    ],
  });
  const rolled = method === 'roll' && roll ? { die, result: roll(die) } : undefined;

  // ── Subclass ───────────────────────────────────────────────────────────
  for (const name of advanced) {
    if (levels[name] === 3 && subclassQuestion(name, 'You choose it at this level, and it gives features at later ones.') === 'other') other.add(name);
  }

  // ── Feats and ability scores ───────────────────────────────────────────
  const state: CharacterState & { options: Record<string, string[]>; spells: SpellPicks[]; magicInitiate: MagicInitiatePick[] } = {
    ...before,
    path: nextPath,
    dice: [...(before.dice.length === from ? before.dice : averageDice(path)), rolled?.result ?? average],
    options: Object.fromEntries(Object.entries(before.options).map(([id, labels]) => [id, [...labels]])),
    spells: before.spells.map((pick) => ({ ...pick })),
    magicInitiate: [...before.magicInitiate],
    otherSubclass: [...other],
  };
  const atBefore = resolve(before);
  const newFeats: string[] = [];
  const gains = improvementsOf(nextPath, rules).filter((gain) => gain.level === to);
  gains.forEach((gain, index) => {
    const key = gains.length > 1 ? `:${index}` : '';
    const taken = [
      ...atBefore.feats.map((feat) => feat.name),
      ...newFeats,
      ...atBefore.options.added.filter((entry) => entry.name.endsWith('(Fighting Style feat)')).map((entry) => findFeat(entry.name)?.name ?? ''),
    ];
    const points = (id: string, title: string, total: number, among: readonly Ability[], cap: number) => {
      const room = among.map((ability) => ({ ability, room: Math.max(0, Math.min(total, cap - state.scores[ability])) }));
      const due = Math.min(total, room.reduce((sum, entry) => sum + entry.room, 0));
      const picked = level.ask({
        id, title, min: due, max: due, repeat: total,
        text: total === 2 ? `2 to one score or 1 to two, to at most ${cap}.` : `To at most ${cap}.`,
        options: room.map(({ ability, room: left }) => ({
          value: ability, label: abilityLabel(ability), hint: `now ${state.scores[ability]}`, ...(left === 0 ? { disabled: `At most ${cap}` } : {}),
        })),
      }) as Ability[];
      const raised = { ...state.scores };
      for (const ability of picked) raised[ability] += 1;
      if (picked.some((ability) => raised[ability] > cap)) level.errors.push(`${title}: an ability score goes to at most ${cap}`);
      else state.scores = raised;
      return picked;
    };
    const [name] = level.ask({
      id: `feat${key}`, title: gain.kind === 'epicBoon' ? 'Epic Boon' : 'Feat', min: 1, max: 1,
      text: gain.kind === 'both' ? 'This level gives a feat, and 2 ability score points beside it.' : undefined,
      options: allFeats()
        .filter((feat) => (feat.category !== 'Epic Boon' || to >= 19) && featOpen(feat.name, taken))
        .map((feat) => {
          const refusal = prerequisiteRefusal(feat, { level: to, levels, scores: state.scores });
          return { value: feat.name, label: feat.name, hint: feat.category, detail: featDetail(featInCampaign(feat, rules)), ...(refusal ? { disabled: refusal } : {}) };
        })
        .sort((a, b) => Number(b.hint === 'Epic Boon') - Number(a.hint === 'Epic Boon')),
    });
    const feat = findFeat(name);
    if (feat) {
      newFeats.push(feat.name);
      const rule = featPointsRule(feat, rules);
      if (rule) {
        const picked = points(`featPoints${key}`, `Ability scores of ${feat.name}`, rule.total, rule.among, rule.cap);
        const follows = FEATURE_CHOICES.find((choice) => !choice.asked && choice.feat === feat.name);
        const option = follows?.options.find((entry) => picked.some((ability) => abilityLabel(ability) === entry.label));
        if (follows && option) state.options[follows.id] = [option.label];
      }
    }
    if (gain.abilityPoints > 0) points(`points${key}`, 'Ability score points', gain.abilityPoints, ABILITIES, abilityScoreCap(rules));
  });
  state.feats = [...before.feats, ...newFeats];
  if (to === MAX_LEVEL) state.scores = capstone(state.scores, levels);

  // ── The options of features ────────────────────────────────────────────
  let at = resolve(state);
  const now = () => (at = resolve(state));
  // A spell a feature gives is one the character does not have, or one of its spellbook where the feature says so.
  const spellsHeld = () => state.spells.flatMap((pick) => [...(pick.cantrips ?? []), ...(pick.prepared ?? []), ...(pick.spellbook ?? []), ...(pick.mysticArcanum ?? [])]);
  const bookNow = () => [...(state.spells.find((pick) => pick.class === 'Wizard')?.spellbook ?? []), ...(at.extras.Wizard?.book ?? []), ...(answers['spellbook:Wizard'] ?? [])];
  const canTake = (choice: FeatureChoice) => (option: ChoiceOption) => {
    const spell = option.grants?.spell;
    if (!spell || !choice.spell) return true;
    if (at.grants.granted.some((entry) => sameSpell(entry.name, spell))) return false;
    return choice.spell.fromBook ? bookNow().some((entry) => sameSpell(entry, spell)) : ![...spellsHeld(), ...bookNow()].some((entry) => sameSpell(entry, spell));
  };
  const progressed = (choice: FeatureChoice) => (choice.class ? advanced.includes(choice.class) : true);
  for (const choice of FEATURE_CHOICES) {
    if (!choice.asked || fromOtherSubclass(state, choice)) continue;
    const held = state.options[choice.id] ?? [];
    const olds = choiceCount(choice, atBefore.who, before.options);
    if (choice.swap && olds > 0 && held.length > 0 && progressed(choice)) {
      const needed = (label: string) => {
        const group = choice.options.find((option) => option.label === label)?.group;
        const by = group && held.find((entry) => choice.options.find((option) => option.label === entry)?.needs === group);
        return by ? `${by} needs it` : undefined;
      };
      state.options[choice.id] = swap(
        level, choice.id, choice.title, held,
        (out) => openOptions(choice, at.who, { ...state.options, [choice.id]: held.filter((label) => label !== out) }, at.ledger).filter(canTake(choice)).map(optionOf),
        needed
      );
      now();
      state.options = pruned(state.options, at);
      now();
    }
    const own = state.options[choice.id] ?? [];
    const need = choiceDue(choice, at.who, state.options, at.ledger) - own.length;
    if (need <= 0) continue;
    // Some may be missing from before this level: a sheet written by hand need not name them all.
    const missing = Math.max(0, Math.min(olds, choiceCount(choice, at.who, state.options)) - held.length);
    const unknowable = missing > 0 && choice.writes === 'grants' && !recorded;
    const max = unknowable ? Math.max(0, need - missing) : need;
    const min = Math.max(0, need - missing);
    const id = `choice:${choice.id}`;
    const wanted = [...(answers[id] ?? [])];
    // An option can need another picked beside it (Thirsting Blade and Pact of the Blade), or shut one out.
    const withPicks = { ...state.options, [choice.id]: [...own, ...wanted.filter((label) => choice.options.some((option) => option.label === label))] };
    const offered = new Set([...openOptions(choice, at.who, state.options, at.ledger), ...openOptions(choice, at.who, withPicks, at.ledger)].filter(canTake(choice)).map((option) => option.label));
    for (const label of wanted) {
      const others = { ...state.options, [choice.id]: withPicks[choice.id].filter((entry) => entry !== label) };
      if (openOptions(choice, at.who, others, at.ledger).some((option) => option.label === label && canTake(choice)(option))) offered.add(label);
    }
    const picked = level.ask({
      id, title: choice.title, min, max,
      text: [
        choice.kept && own.length > 0 ? `You have ${own.join(', ')}.` : '',
        missing > 0 && !unknowable ? `${missing} of these are from an earlier level and not on the sheet: you can leave them out.` : '',
      ].filter(Boolean).join(' ') || undefined,
      options: choice.options.filter((option) => offered.has(option.label) && !own.includes(option.label)).map(optionOf),
    });
    if (picked.length > 0) state.options[choice.id] = [...own, ...picked];
    now();
  }

  // ── Magic Initiate, and the species' spells ────────────────────────────
  const initiateSpells = (list: MagicInitiateList, kind: 'cantrip' | 'spell') => classSpellList(list, kind, 1);
  const grantedElsewhere = (name: string) => at.grants.granted.some((entry) => sameSpell(entry.name, name));
  const swappable = before.magicInitiate.flatMap((pick) => [...pick.cantrips, pick.spell]);
  if (swappable.length > 0) {
    const swapped = swap(level, 'magicInitiate', 'Magic Initiate', swappable, (out) => {
      const pick = before.magicInitiate.find((entry) => [...entry.cantrips, entry.spell].includes(out))!;
      return initiateSpells(pick.list, sameSpell(pick.spell, out) ? 'spell' : 'cantrip').filter((spell) => !grantedElsewhere(spell.name)).map(spellOption);
    });
    state.magicInitiate = before.magicInitiate.map((pick, index) => ({ ...pick, cantrips: swapped.slice(index * 3, index * 3 + 2), spell: swapped[index * 3 + 2] }));
    now();
  }
  const initiates = at.feats.filter((feat) => feat.name === MAGIC_INITIATE).length - atBefore.feats.filter((feat) => feat.name === MAGIC_INITIATE).length;
  for (let index = 0; index < initiates; index++) {
    const key = initiates > 1 ? `:${index}` : '';
    const lists = state.magicInitiate.map((pick) => pick.list);
    const [list] = level.ask({
      id: `initiateList${key}`, title: 'Magic Initiate: spell list', min: 1, max: 1,
      options: MAGIC_INITIATE_LISTS.map((name) => ({ value: name, label: name, ...(lists.includes(name) ? { disabled: 'Taken before' } : {}) })),
    }) as MagicInitiateList[];
    if (!list) continue;
    const [ability] = level.ask({
      id: `initiateAbility${key}`, title: 'Magic Initiate: spellcasting ability', min: 1, max: 1,
      options: CASTING_ABILITIES.map((entry) => ({ value: entry, label: ABILITY_LABEL[entry], hint: plus(modifierOf(state.scores[entry])) })),
    }) as CastingAbility[];
    const free = (spell: Spell) => !grantedElsewhere(spell.name);
    const cantrips = level.ask({ id: `initiateCantrips${key}`, title: `Magic Initiate: ${list} cantrips`, min: 2, max: 2, options: initiateSpells(list, 'cantrip').filter(free).map(spellOption) });
    const [spell] = level.ask({ id: `initiateSpell${key}`, title: `Magic Initiate: a level 1 ${list} spell`, min: 1, max: 1, options: initiateSpells(list, 'spell').filter(free).map(spellOption) });
    if (ability && cantrips.length === 2 && spell) state.magicInitiate.push({ list, ability, cantrips, spell });
    now();
  }
  if (needsSpeciesAbility(state)) {
    const lineage = at.options.taken.find(({ choice }) => choice.writes === 'race')?.option.label ?? null;
    const due = speciesSpellsOf(state.species!.name, lineage).some((entry) => entry.level === to);
    if (due) {
      const [ability] = level.ask({
        id: 'speciesAbility', title: `The ability of your ${state.species!.name} spells`, min: 1, max: 1,
        text: 'Your species gives a spell at this level.',
        options: CASTING_ABILITIES.map((entry) => ({ value: entry, label: ABILITY_LABEL[entry], hint: plus(modifierOf(state.scores[entry])) })),
      }) as CastingAbility[];
      if (ability) state.speciesSpellAbility = ability;
      now();
    }
  }

  // ── The spells of each class ───────────────────────────────────────────
  for (const name of classesIn(nextPath)) {
    if (!classSpellcasting(name)) continue;
    const own = levels[name]!;
    const was = oldLevels[name] ?? 0;
    const gained = own > was;
    const allowance = spellAllowance(name, own, at.extras[name])!;
    const old = was > 0 ? spellAllowance(name, was, atBefore.extras[name]) : null;
    const pick = state.spells.find((entry) => entry.class === name) ?? { class: name };
    // What a feature now always prepares, or another source now grants, is no longer one of the class's choices.
    const given = new Set([...allowance.alwaysPrepared, ...(at.extras[name]?.alwaysCantrips ?? []), ...at.grants.granted.filter((entry) => entry.source !== 'Mystic Arcanum').map((entry) => entry.name)].map((entry) => findSpell(entry)?.id));
    const mine = (list: readonly string[] | undefined) => (list ?? []).filter((entry) => !given.has(findSpell(entry)?.id));
    const without = (list: readonly string[]) => (spell: Spell) => !given.has(spell.id) && !list.some((entry) => sameSpell(entry, spell.name));
    const learnable = allSpells().filter((spell) => spell.level >= 1 && spell.level <= allowance.maxSpellLevel && canLearn(name, own, spell));
    /** How many of `want` are still to choose, and how many of those were already missing before this level. */
    const due = (want: number, held: readonly string[], wanted: number, had: number) => {
      const need = Math.max(0, want - held.length);
      return { max: need, min: Math.max(0, need - Math.max(0, wanted - had)) };
    };

    /** The options of a class's list without the one just given up, unless too few are left. */
    const fresh = (spells: Spell[], kind: 'cantrip' | 'prepared', need: number) => {
      const rest = spells.filter((spell) => !answers[`swapOut:${kind}:${name}`]?.includes(spell.name));
      return (rest.length >= need ? rest : spells).map(spellOption);
    };

    let cantrips = mine(pick.cantrips);
    const cantripList = classSpellList(name, 'cantrip');
    if (gained && was > 0 && SWAPS_CANTRIP.includes(name)) {
      cantrips = swap(level, `cantrip:${name}`, `${name} cantrips`, cantrips, () => cantripList.filter(without(cantrips)).map(spellOption));
    }
    cantrips = [...cantrips, ...level.ask({
      id: `cantrips:${name}`, title: `${name} cantrips`, ...due(allowance.cantrips, cantrips, old?.cantrips ?? 0, pick.cantrips?.length ?? 0),
      options: fresh(cantripList.filter(without(cantrips)), 'cantrip', allowance.cantrips - cantrips.length),
    })];

    let spellbook = pick.spellbook ? [...pick.spellbook] : undefined;
    let prepared = mine(pick.prepared);
    let pool = learnable;
    if (allowance.spellbook !== null) {
      const added = at.extras[name]?.book ?? [];
      spellbook = (spellbook ?? []).filter((entry) => !added.some((other) => sameSpell(other, entry)));
      const wanted = gained ? (was > 0 ? 2 : allowance.spellbook) : 0;
      spellbook = [...spellbook, ...level.ask({
        id: `spellbook:${name}`, title: was > 0 ? 'Two spells for your spellbook' : 'Spells for your spellbook', min: wanted, max: wanted,
        text: was > 0 ? 'They are free: two of any level you have slots for, each time you gain a Wizard level.' : undefined,
        options: learnable.filter((spell) => ![...spellbook!, ...added].some((entry) => sameSpell(entry, spell.name))).map(spellOption),
      })];
      const book = [...spellbook, ...added];
      pool = learnable.filter((spell) => book.some((entry) => sameSpell(entry, spell.name)));
    }
    if (gained && was > 0 && SWAPS_PREPARED.includes(name)) {
      prepared = swap(level, `prepared:${name}`, `${name} spells`, prepared, () => pool.filter(without(prepared)).map(spellOption));
    }
    prepared = [...prepared, ...level.ask({
      id: `prepared:${name}`, title: `${name}: prepared spells`, ...due(allowance.prepared, prepared, old?.prepared ?? 0, pick.prepared?.length ?? 0),
      text: SWAPS_PREPARED.includes(name) ? undefined : 'The spells you have prepared can be changed when you finish a Long Rest, on the sheet.',
      options: fresh(pool.filter(without(prepared)), 'prepared', allowance.prepared - prepared.length),
    })];

    let arcana = [...(pick.mysticArcanum ?? [])];
    if (gained && was >= 11) {
      arcana = swap(level, 'arcanum', 'Mystic Arcanum', arcana, (out) => classSpellList(name, 'spell').filter((spell) => spell.level === findSpell(out)?.level).map(spellOption));
    }
    for (const spellLevel of allowance.mysticArcanum.filter((entry) => !arcana.some((held) => findSpell(held)?.level === entry))) {
      const late = old?.mysticArcanum.includes(spellLevel);
      arcana.push(...level.ask({
        id: `arcanum:${spellLevel}`, title: `Mystic Arcanum: a level ${spellLevel} spell`, min: late ? 0 : 1, max: 1,
        options: classSpellList(name, 'spell').filter((spell) => spell.level === spellLevel).map(spellOption),
      }));
    }
    const next: SpellPicks = { class: name, cantrips, prepared, ...(spellbook ? { spellbook } : {}), ...(name === 'Warlock' ? { mysticArcanum: arcana } : {}) };
    state.spells = state.spells.some((entry) => entry.class === name) ? state.spells.map((entry) => (entry.class === name ? next : entry)) : [...state.spells, next];
    now();
  }

  // ── Weapon Mastery ─────────────────────────────────────────────────────
  const masteryCount = masteryCountOf(nextPath);
  if (masteryCount > 0) {
    const names = [...(Array.isArray(sheet.attacks) ? sheet.attacks : []), ...(Array.isArray(sheet.inventory) ? sheet.inventory : [])].map((entry) => (entry as { name?: string })?.name);
    const carried = [...new Set(names.flatMap((name) => findSrdWeapon(name) ?? []))].filter(
      (weapon) =>
        proficientWith(weapon, at.training.weapons) &&
        !state.masteries.includes(weapon.name) &&
        (Object.keys(levels) as ClassName[]).some((name) => weaponMasteryCount(name, levels[name]!) > 0 && masteryAllows(name, weapon))
    );
    const need = Math.max(0, Math.min(masteryCount - state.masteries.length, carried.length));
    const late = Math.max(0, masteryCountOf(path) - state.masteries.length);
    state.masteries = [...state.masteries, ...level.ask({
      id: 'masteries', title: 'Weapon Mastery', min: Math.max(0, need - late), max: need,
      text: 'The kinds of weapons you carry whose mastery property you use.',
      options: carried.map((weapon) => ({ value: weapon.name, label: weapon.name, hint: weapon.mastery })),
    })];
  }

  // ── What a sheet written by hand leaves out ────────────────────────────
  now();
  const listed = new Set(featureNames(sheet).map(bareName));
  if (!recorded) {
    const lacking = atBefore.features.filter((feature) => {
      const names = [bareName(feature.name), bareName(atBefore.options.renamed.get(`${plainName(feature.from)}:${plainName(feature.name)}`) ?? feature.name)];
      return ![...listed].some((name) => names.some((own) => name === own || name.startsWith(own)));
    });
    const add = level.ask({
      id: 'missingFeatures', title: 'Features of earlier levels', min: 0, max: lacking.length,
      text: 'The sheet does not name these. Tick the ones to add; the rest is left as it is.',
      options: lacking.map((feature) => ({ value: `${feature.name} (${feature.from} ${feature.level})`, label: feature.name, hint: `${feature.from} ${feature.level}` })),
    });
    if (add.length > 0) {
      const extra = lacking.filter((feature) => add.includes(`${feature.name} (${feature.from} ${feature.level})`));
      sheet = {
        ...sheet,
        featuresAndTraits: [
          ...(Array.isArray(sheet.featuresAndTraits) ? sheet.featuresAndTraits : []),
          ...extra.map((feature) => ({ name: `${feature.name} (${feature.from} ${feature.level})`, description: featureParagraphs(feature.from, feature).join('\n\n') })),
        ],
      };
    }
  }
  if (!state.species) notes.push(`"${String(sheet.race ?? '')}" is not a species of the reference document: what it gives at a level is yours to write.`);
  for (const name of other) notes.push(`The features and spells your ${name} subclass gives at level ${to} are yours to write on the sheet.`);

  level.errors.push(...at.errors);
  const base = writeSheet(before, atBefore, rules);
  const merged = mergeLevel(inItsWords(sheet, writeSheet(before, atBefore), base), { state: before, at: atBefore, sheet: base }, { state, at, sheet: writeSheet(state, at, rules), wielder: wielderOf(state, at) }, {
    path: nextPath,
    pendingRoll: method === 'roll' && !rolled ? { die, average } : undefined,
  });
  const done = level.errors.length === 0 && level.open().length === 0;
  return plan({ changes: merged.changes, notes: [...notes, ...merged.notes], sheet: done ? merged.sheet : null, ...(rolled ? { rolled } : {}) });
}
