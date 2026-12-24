/**
 * Building and levelling characters in tests: every question answered with the first options that can be taken.
 */
import { DEFAULT_CHARACTER_RULES, type CharacterRules } from '../../../../utils/characterRules';
import type { ClassName } from '../../advancement';
import { buildCharacter, type CharacterChoices, type ImprovementChoice } from '../../buildCharacter';
import { buildQuestions, type BuildQuestion } from '../../buildQuestions';
import { planLevel, type LevelPlan } from '../../levelUp';
import type { BuildRecord } from '../../characterState';
import { classSkillChoices, SKILL_KEYS, type Skill } from '../../skills';
import { findSpell } from '../../spells';

export type Sheet = Record<string, unknown>;

/** What the form still asks for these choices, answered with the options there are, `turn` of them on; and the choices with the answers in. */
export function answerForm(
  choices: Omit<CharacterChoices, 'featureChoices' | 'spells' | 'magicInitiate' | 'masteries'>,
  rules: CharacterRules = DEFAULT_CHARACTER_RULES,
  { given = {}, turn = 0 }: { given?: Record<string, string[]>; turn?: number } = {}
): { choices: CharacterChoices; asked: BuildQuestion[]; answers: Record<string, string[]> } {
  const answers: Record<string, string[]> = { ...given };
  const read = () =>
    buildQuestions(
      {
        species: choices.species, background: choices.background, classes: choices.classes, level: choices.level, originFeat: choices.originFeat,
        skills: choices.skills, feats: choices.improvements.map((entry) => entry.feat), equipment: choices.equipment ?? { class: '', background: '' }, answers,
      },
      rules
    );
  const tried: Record<string, Set<string>> = {};
  for (let round = 0; round < 400; round++) {
    const form = read();
    if (form.errors.length > 0) throw new Error(form.errors.join('; '));
    const next = form.questions.find((question) => question.picked.length < question.min);
    if (!next) return { choices: { ...choices, ...form.choices }, asked: form.questions, answers };
    const from = turn % Math.max(1, next.options.length);
    // Those refused beside others are dropped, and the ones after them tried; none twice.
    const was = (tried[next.id] ??= new Set(next.picked));
    const order = [...next.options.slice(from), ...next.options.slice(0, from)].filter((entry) => !entry.disabled && !was.has(entry.value)).slice(0, next.min - next.picked.length);
    if (order.length === 0) throw new Error(`${next.title} asks for ${next.min} and has ${next.picked.join(', ')} of ${next.options.length} offered`);
    for (const option of order) was.add(option.value);
    answers[next.id] = [...next.picked, ...order.map((option) => option.value)];
  }
  throw new Error('The form never closed');
}

/** Choices given in part, with the rest of what the form asks answered from its options. */
export function completed(choices: CharacterChoices, rules: CharacterRules = DEFAULT_CHARACTER_RULES): CharacterChoices {
  const { featureChoices, spells, magicInitiate, masteries, speciesSpellAbility, ...rest } = choices;
  const given: Record<string, string[]> = Object.fromEntries(Object.entries(featureChoices ?? {}).map(([id, labels]) => [`choice:${id}`, [...labels]]));
  if (masteries) given.masteries = [...masteries];
  if (speciesSpellAbility) given.speciesAbility = [speciesSpellAbility];
  for (const pick of spells ?? []) {
    given[`cantrips:${pick.class}`] = [...(pick.cantrips ?? [])];
    given[`prepared:${pick.class}`] = [...(pick.prepared ?? [])];
    if (pick.spellbook) given[`spellbook:${pick.class}`] = [...pick.spellbook];
    for (const name of pick.mysticArcanum ?? []) given[`arcanum:${findSpell(name)!.level}`] = [name];
  }
  (magicInitiate ?? []).forEach((pick, index) => {
    Object.assign(given, { [`initiateList:${index}`]: [pick.list], [`initiateAbility:${index}`]: [pick.ability], [`initiateCantrips:${index}`]: [...pick.cantrips], [`initiateSpell:${index}`]: [pick.spell] });
  });
  return answerForm({ ...rest, equipment: rest.equipment ?? { class: 'A', background: 'A' } }, rules, { given }).choices;
}

/** The complete choices of a level 1 character of these classes, each open choice filled from its options in order. */
export function firstLevel(classes: ClassName[], rules: CharacterRules = DEFAULT_CHARACTER_RULES, more: Partial<CharacterChoices> = {}): { choices: CharacterChoices; sheet: Sheet } {
  const lists = classes.map((name) => classSkillChoices(name));
  const among = lists.flatMap((entry) => (entry.among === 'any' ? SKILL_KEYS : entry.among));
  const skills = [...new Set(among)].filter((skill) => !['insight', 'religion'].includes(skill)).slice(0, lists[0].count) as Skill[];
  const { choices } = answerForm({
    name: 'Test', species: 'Human', background: 'Acolyte', classes, level: 1,
    abilityScores: { str: 15, dex: 15, con: 13, int: 15, wis: 15, cha: 15 },
    backgroundIncreases: { int: 2, wis: 1 },
    originFeat: rules.freeOriginFeat ? 'Alert' : 'Magic Initiate',
    skills, improvements: [], equipment: { class: 'A', background: 'A' },
    ...more,
  }, rules);
  const built = buildCharacter(choices, rules);
  if (!built.ok) throw new Error(built.errors.join('; '));
  if (built.open.length > 0) throw new Error(`Still open: ${built.open.map((entry) => entry.title).join(', ')}`);
  return { choices, sheet: built.sheet };
}

/** One level gained: every question it asks answered with the first options there are, `given` answers first. */
export function gainLevel(
  sheet: Sheet,
  rules: CharacterRules = DEFAULT_CHARACTER_RULES,
  { given = {}, roll = null, turn = 0, swaps = false }: {
    given?: Record<string, string[]>;
    roll?: ((sides: number) => number) | null;
    /** Start from another of the options, so that not every character takes the first. */
    turn?: number;
    /** Replace whatever a level lets a character replace. */
    swaps?: boolean;
  } = {}
): { sheet: Sheet; answers: Record<string, string[]>; plan: LevelPlan } {
  const answers: Record<string, string[]> = { hitPoints: ['average'], ...given };
  for (let round = 0; round < 120; round++) {
    const planned = planLevel(sheet, rules, answers, roll);
    if (!planned.ok) throw new Error(planned.reason);
    const { plan } = planned;
    const next = plan.questions.find((question) => question.picked.length < question.min);
    const swap = !next && swaps ? plan.questions.find((question) => question.id.startsWith('swapOut:') && !answers[question.id]) : undefined;
    if (swap) {
      const free = swap.options.filter((option) => !option.disabled);
      answers[swap.id] = free.length > 0 ? [free[turn % free.length].value] : [];
      continue;
    }
    if (!next) {
      if (!plan.sheet) throw new Error(plan.errors.join('; '));
      return { sheet: plan.sheet, answers, plan };
    }
    const from = next.options.length > 0 && !next.id.startsWith('subclass:') ? turn % next.options.length : 0;
    const order = [...next.options.slice(from), ...next.options.slice(0, from)].filter((option) => !option.disabled).flatMap((option) => Array.from({ length: next.repeat ?? 1 }, () => option.value));
    const fits = (picks: string[]) => {
      const tried = planLevel(sheet, rules, { ...answers, [next.id]: picks }, roll);
      return tried.ok && tried.plan.errors.length <= plan.errors.length;
    };
    // The first that make up the number; one at a time where some of them shut another out.
    let picked = [...next.picked, ...order.slice(0, next.min - next.picked.length)];
    if (next.min > 1 && !fits(picked)) {
      picked = [...next.picked];
      for (const value of order) if (picked.length < next.min && fits([...picked, value])) picked.push(value);
    }
    if (picked.length < next.min) throw new Error(`Level ${plan.level}: ${next.title} has only ${picked.length} of ${next.min}: ${plan.errors.join('; ')}`);
    answers[next.id] = picked;
  }
  throw new Error('The level never closed');
}

/** The choices that build in one go what a sheet's record says it became, with the feats and points of each level. */
export function choicesFor(first: CharacterChoices, sheet: Sheet, improvements: ImprovementChoice[]): CharacterChoices {
  const record = sheet.build as BuildRecord;
  const attacks = sheet.attacks as Array<{ name: string; useMastery?: boolean }>;
  return {
    ...first,
    level: sheet.level as number,
    improvements,
    featureChoices: record.options,
    spells: record.spells,
    magicInitiate: record.magicInitiate,
    ...(record.speciesSpellAbility ? { speciesSpellAbility: record.speciesSpellAbility } : {}),
    masteries: attacks.filter((attack) => attack.useMastery).map((attack) => attack.name),
  };
}

const points = (picked: string[] | undefined) =>
  (picked ?? []).reduce<Record<string, number>>((sum, ability) => ({ ...sum, [ability]: (sum[ability] ?? 0) + 1 }), {});

/** The feats and points the answers of a level gave, as a build in one go takes them. */
export const improvementsIn = (level: number, answers: Record<string, string[]>): ImprovementChoice[] =>
  ['', ':0', ':1'].flatMap((key) =>
    answers[`feat${key}`]
      ? [{ level, feat: answers[`feat${key}`][0], featPoints: points(answers[`featPoints${key}`]), abilityPoints: points(answers[`points${key}`]) }]
      : []
  );

/** A sheet with its lists in one order and what a character spends or keeps count of left out, to compare two ways to the same level. */
export function comparable(sheet: Sheet): Sheet {
  const byName = <T>(entries: T[]) => [...entries].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const items = (text: unknown) => String(text ?? '').split(/[;,]/).map((part) => part.trim()).filter(Boolean).sort();
  const casting = sheet.spellcasting as Record<string, unknown> | undefined;
  const boxes = sheet.proficiencies as Record<string, unknown>;
  const { current: _current, ...hp } = sheet.hp as Record<string, unknown>;
  const { v: _v, ...record } = sheet.build as BuildRecord;
  return {
    ...sheet,
    hp,
    featuresAndTraits: byName(sheet.featuresAndTraits as unknown[]),
    proficiencies: Object.fromEntries(Object.entries(boxes).map(([key, text]) => [key, items(text)])),
    ...(casting ? { spellcasting: { ...casting, cantrips: byName(casting.cantrips as string[]), grantedSpells: byName((casting.grantedSpells as unknown[]) ?? []) } } : {}),
    build: { ...record, options: Object.fromEntries(Object.entries(record.options).sort().map(([id, labels]) => [id, [...labels].sort()])), skills: [...record.skills].sort() },
  };
}
