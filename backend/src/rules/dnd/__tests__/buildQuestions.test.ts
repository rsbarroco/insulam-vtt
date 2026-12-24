/**
 * The builder's questions: answered, they build the character with nothing
 * left open, whatever the classes, the species, the background and the feats.
 */
import { DEFAULT_CHARACTER_RULES, RULES_AS_WRITTEN } from '../../../utils/characterRules';
import { CLASS_NAMES, improvements, type ClassName, type Tracks } from '../advancement';
import { buildCharacter, type CharacterChoices } from '../buildCharacter';
import { buildQuestions, type BuildDraft } from '../buildQuestions';
import { allBackgrounds, allSpecies, findBackground, findFeat, originFeatChoices } from '../origins';
import { backgroundSkills } from '../characterState';
import { classSkillChoices, SKILL_KEYS, type Skill } from '../skills';
import { answerForm } from './helpers/levelling';

function base(classes: ClassName[], level: number, species: string, background: string, originFeat: string, rules = RULES_AS_WRITTEN) {
  const held = backgroundSkills(findBackground(background)!);
  const lists = classes.map((name) => classSkillChoices(name));
  const among = lists.flatMap((entry) => (entry.among === 'any' ? SKILL_KEYS : entry.among));
  const skills = [...new Set(among)].filter((skill) => !held.includes(skill as Skill)).slice(0, lists[0].count) as Skill[];
  const scores = findBackground(background)!.abilityScores.map((name) => name.slice(0, 3).toLowerCase());
  // Scores low enough for every level's points to fit; each goes to a score of its own.
  const spend = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
  let turn = 0;
  return {
    name: 'Test', species, background, classes, level,
    abilityScores: { str: 13, dex: 13, con: 10, int: 10, wis: 13, cha: 13 },
    backgroundIncreases: { [scores[0]]: 2, [scores[1]]: 1 },
    originFeat, skills, equipment: { class: 'A', background: 'A' },
    improvements: improvements(classes as unknown as Tracks, level, rules).map((gain) => ({
      level: gain.level, feat: 'Ability Score Improvement', featPoints: { [spend[turn++ % 6]]: 2 },
      ...(gain.abilityPoints ? { abilityPoints: { [spend[turn++ % 6]]: 2 } } : {}),
    })),
  } as Omit<CharacterChoices, 'featureChoices' | 'spells' | 'magicInitiate' | 'masteries'>;
}
const given = (background: string) => findFeat(findBackground(background)!.feat)!.name;

function closes(choices: ReturnType<typeof base>, rules = RULES_AS_WRITTEN, turn = 0) {
  const answered = answerForm(choices, rules, { turn });
  const built = buildCharacter(answered.choices, rules);
  if (!built.ok) throw new Error(built.errors.join('; '));
  expect(built.open).toEqual([]);
  return { ...answered, sheet: built.sheet };
}

describe('every character can be finished', () => {
  it.each(CLASS_NAMES.flatMap((name) => [1, 3, 9, 20].map((level) => [name, level] as const)))('%s of level %i', (name, level) => {
    closes(base([name], level, 'Orc', 'Criminal', 'Alert'), RULES_AS_WRITTEN, level);
  });

  it.each(allSpecies().flatMap((species) => allBackgrounds().map((background) => [species.name, background.name])))('%s with the background %s', (species, background) => {
    closes(base(['Rogue'], 1, species, background, given(background)));
  });

  it.each([['Fighter', 'Wizard'], ['Bard', 'Rogue'], ['Paladin', 'Warlock'], ['Druid', 'Ranger']] as ClassName[][])('%s and %s, gestalt, with each origin feat', (...classes) => {
    for (const feat of originFeatChoices(findBackground('Sage')!, DEFAULT_CHARACTER_RULES)) {
      closes(base(classes as ClassName[], 6, 'Human', 'Sage', feat.name, DEFAULT_CHARACTER_RULES), DEFAULT_CHARACTER_RULES, 2);
    }
  });
});

describe('what is asked', () => {
  const asked = (choices: ReturnType<typeof base>, rules = RULES_AS_WRITTEN) => answerForm(choices, rules).asked;
  const titles = (choices: ReturnType<typeof base>) => asked(choices).map((question) => question.title);

  it('has the choices the play-test missed', () => {
    expect(titles(base(['Rogue'], 1, 'Human', 'Criminal', 'Alert'))).toEqual(expect.arrayContaining(['Skillful', 'Versatile: an origin feat', 'Expertise', 'Languages, besides Common', 'Weapon Mastery']));
    expect(titles(base(['Rogue'], 1, 'Elf', 'Criminal', 'Alert'))).toContain('Keen Senses');
    expect(titles(base(['Wizard'], 3, 'Orc', 'Criminal', 'Alert')).join()).toMatch(/Evocation Savant/);
    const skilled = base(['Rogue'], 1, 'Orc', 'Criminal', 'Skilled', DEFAULT_CHARACTER_RULES);
    expect(answerForm(skilled, DEFAULT_CHARACTER_RULES).asked.map((question) => question.title)).toContain('Skilled: skills or tools');
  });

  it('offers no skill the character has, and Expertise only in those it has', () => {
    const { questions } = buildQuestions(draft({ answers: { 'choice:skillful': ['Arcana'] } }), RULES_AS_WRITTEN);
    const skillful = questions.find((question) => question.id === 'choice:skillful')!;
    expect(skillful.picked).toEqual(['Arcana']);
    expect(skillful.options.map((option) => option.value)).not.toContain('Stealth');
    const expertise = questions.find((question) => question.id === 'choice:rogueExpertise')!;
    expect(expertise.options.map((option) => option.value).sort()).toEqual(['Acrobatics', 'Arcana', 'Sleight of Hand', 'Stealth']);
  });

  it('drops an answer the character can no longer give, and asks again', () => {
    const { questions, choices } = buildQuestions(draft({ species: 'Orc', answers: { 'choice:skillful': ['Arcana'], 'choice:rogueExpertise': ['Arcana', 'Stealth'] } }), RULES_AS_WRITTEN);
    expect(questions.some((question) => question.id === 'choice:skillful')).toBe(false);
    expect(questions.find((question) => question.id === 'choice:rogueExpertise')).toMatchObject({ min: 2, picked: ['Stealth'] });
    expect(choices.featureChoices).toEqual({ rogueExpertise: ['Stealth'] });
  });

  it('asks what a species and a background give before a class is chosen', () => {
    const { questions } = buildQuestions(draft({ classes: [], species: 'Dragonborn' }), RULES_AS_WRITTEN);
    expect(questions.map((question) => question.section)).toEqual(expect.arrayContaining(['species', 'background']));
    expect(buildQuestions(draft({ classes: [], species: '', background: '', originFeat: '' }), RULES_AS_WRITTEN).questions.map((question) => question.title)).toEqual(['Languages, besides Common']);
  });

  function draft(more: Partial<BuildDraft>): BuildDraft {
    return { species: 'Human', background: 'Criminal', classes: ['Rogue'], level: 1, originFeat: 'Alert', skills: ['acrobatics'], feats: [], equipment: { class: 'A', background: 'A' }, answers: {}, ...more };
  }
});
