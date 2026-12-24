/**
 * The guided D&D builder form: it loads the campaign's rules and offers what
 * they allow.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DndBuildDraft, DndBuildQuestion, DndRulesCatalogue } from '@/types';
import { DEFAULT_CHARACTER_RULES, RULES_AS_WRITTEN } from '@/utils/characterRules';

const api = vi.hoisted(() => ({ getDndRules: vi.fn(), getDndBuildQuestions: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import DndCharacterBuilder from '../DndCharacterBuilder';
import { initialState, type BuilderState } from '../builderState';

const catalogue = (rules = DEFAULT_CHARACTER_RULES): DndRulesCatalogue => ({
  source: 'SRD',
  characterRules: rules,
  species: [{ id: 'dwarf', name: 'Dwarf', creatureType: 'Humanoid', size: 'Medium', speedFeet: 30, traits: [{ name: 'Darkvision', text: '' }] }],
  backgrounds: [{
    id: 'soldier', name: 'Soldier', abilityScores: ['Strength', 'Dexterity', 'Constitution'], feat: 'Savage Attacker',
    skillProficiencies: ['Athletics', 'Intimidation'], toolProficiency: 'Gaming Set', equipment: '',
  }],
  feats: [
    { id: 'alert', name: 'Alert', category: 'Origin', prerequisite: null, description: '', benefits: [], repeatable: null, abilityPoints: null },
    { id: 'savage-attacker', name: 'Savage Attacker', category: 'Origin', prerequisite: null, description: '', benefits: [], repeatable: null, abilityPoints: null },
    { id: 'grappler', name: 'Grappler', category: 'General', prerequisite: 'Level 4+', description: '', benefits: [], repeatable: null, abilityPoints: { total: 1, among: ['str', 'dex'], cap: 22 } },
  ],
  classes: ['Fighter', 'Wizard'].map((name) => ({
    id: name.toLowerCase(), name, coreTraits: {}, hitDie: 10, savingThrows: ['str', 'con'], caster: null,
    skillChoices: { count: 2, among: ['perception', 'history', 'insight'] }, featuresByLevel: [], subclass: '',
    improvements: [{ level: 4, kind: rules.featAndAbilityScores ? 'both' : 'feat', abilityPoints: rules.featAndAbilityScores ? 2 : 0 }],
  })),
});

let latest: BuilderState;
let left: string[] | null;
function Harness() {
  const [state, setState] = useState(initialState);
  latest = state;
  return <DndCharacterBuilder campaignId="campaign-1" state={state} onChange={setState} onCatalogue={() => {}} onLacking={(lacking) => (left = lacking)} />;
}

const question = (patch: Partial<DndBuildQuestion>): DndBuildQuestion => ({
  id: 'q', title: 'Question', min: 1, max: 1, options: [], picked: [], section: 'features', from: 'Fighter 1', ...patch,
});
const options = (...labels: string[]) => labels.map((label) => ({ value: label, label }));
/** The server's side: the questions of a draft, with what was picked for each. */
const asking = (questionsOf: (draft: DndBuildDraft) => DndBuildQuestion[]) =>
  api.getDndBuildQuestions.mockImplementation(async (_campaign: string, draft: DndBuildDraft) => ({
    questions: questionsOf(draft).map((entry) => ({ ...entry, picked: draft.answers[entry.id] ?? [] })),
    errors: [],
    choices: {},
  }));

beforeEach(() => {
  vi.clearAllMocks();
  asking(() => []);
});

it('offers a second class, any score and any origin feat under the house rules', async () => {
  api.getDndRules.mockResolvedValue(catalogue());
  render(<Harness />);
  await userEvent.selectOptions(await screen.findByLabelText('Species'), 'Dwarf');
  expect(screen.getByText(/Speed 30 ft · Darkvision/)).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText('Background'), 'Soldier');
  expect(within(screen.getByLabelText('+2 to')).getAllByRole('option')).toHaveLength(7);
  expect(within(screen.getByLabelText('Origin feat')).getByRole('option', { name: 'Alert' })).toBeInTheDocument();
  expect(screen.getByLabelText('Second class')).toBeInTheDocument();
});

it('keeps to the background and one class as written', async () => {
  api.getDndRules.mockResolvedValue(catalogue(RULES_AS_WRITTEN));
  render(<Harness />);
  await userEvent.selectOptions(await screen.findByLabelText('Background'), 'Soldier');
  expect(within(screen.getByLabelText('+2 to')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose…', 'Strength', 'Dexterity', 'Constitution']);
  // The one feat the background gives is chosen for the player.
  expect(latest.originFeat).toBe('Savage Attacker');
  expect(screen.getByLabelText('Origin feat')).toBeDisabled();
  expect(screen.queryByLabelText('Second class')).not.toBeInTheDocument();
});

it('asks for a feat and the level’s points when the level gives them, and stops at the skills allowed', async () => {
  api.getDndRules.mockResolvedValue(catalogue());
  render(<Harness />);
  await userEvent.selectOptions(await screen.findByLabelText('Class'), 'Fighter');
  await userEvent.click(screen.getByLabelText('Perception'));
  await userEvent.click(screen.getByLabelText('History'));
  expect(screen.getByLabelText('Insight')).toBeDisabled();
  expect(screen.queryByText('Feats by level')).not.toBeInTheDocument();

  await userEvent.clear(screen.getByLabelText('Level'));
  await userEvent.type(screen.getByLabelText('Level'), '4');
  await userEvent.selectOptions(screen.getByLabelText(/Level 4: a feat and \+2/), 'Grappler');
  await userEvent.selectOptions(screen.getByLabelText('Grappler: +1 to'), 'str');
  for (const select of screen.getAllByLabelText('Level: +1 to')) await userEvent.selectOptions(select, 'con');
  expect(latest.improvements['4:both']).toEqual({ feat: 'Grappler', featPicks: ['str'], extraPicks: ['con', 'con'] });
  expect(screen.getByLabelText('Strength with everything added')).toHaveTextContent('= 16');
  expect(screen.getByLabelText('Constitution with everything added')).toHaveTextContent('= 15');
});

it('says so when the rules cannot be loaded', async () => {
  api.getDndRules.mockRejectedValue(Object.assign(new Error('nope'), { response: { status: 404, data: { message: 'This campaign is not set to D&D 5e' } } }));
  render(<Harness />);
  expect(await screen.findByText('This campaign is not set to D&D 5e')).toBeInTheDocument();
});

it('puts each question the server asks in its part of the form, flags it while open, and keeps the answer', async () => {
  const base = catalogue();
  api.getDndRules.mockResolvedValue({
    ...base,
    classes: base.classes.map((entry) => ({ ...entry, startingEquipment: [{ option: 'A', gold: 4, text: 'Greatsword and 4 GP', items: [] }] })),
  });
  asking((draft) => [
    ...(draft.species ? [question({ id: 'choice:skillful', title: 'Skillful', section: 'species', from: 'Human', options: options('Arcana', 'History', 'Insight', 'Medicine', 'Nature', 'Religion') })] : []),
    ...(draft.classes.includes('Fighter')
      ? [
          question({ id: 'choice:style', title: 'Fighting Style', options: [{ value: 'Archery', label: 'Archery', detail: 'You gain a +2 bonus.' }, { value: 'Defense', label: 'Defense' }] }),
          question({ id: 'masteries', title: 'Weapon Mastery', min: 2, max: 2, section: 'equipment', from: 'Weapon Mastery', options: options('Greatsword', 'Javelin', 'Spear') }),
        ]
      : []),
  ]);
  render(<Harness />);
  await userEvent.selectOptions(await screen.findByLabelText('Species'), 'Dwarf');
  await userEvent.selectOptions(await screen.findByLabelText('Skillful'), 'Arcana');
  expect(latest.answers).toEqual({ 'choice:skillful': ['Arcana'] });

  await userEvent.selectOptions(screen.getByLabelText('Class'), 'Fighter');
  const style = await screen.findByRole('group', { name: /Fighting Style · Fighter 1/ });
  expect(style).toHaveTextContent('Still to choose');
  expect(style).toHaveTextContent('You gain a +2 bonus.');
  await userEvent.click(within(style).getByLabelText('Archery'));
  await waitFor(() => expect(screen.getByRole('group', { name: /Fighting Style/ })).not.toHaveTextContent('Still to choose'));

  // An unticked Weapon Mastery is flagged, as anything else.
  expect(screen.getByRole('group', { name: 'Weapon Mastery (0 of 2)Still to choose' })).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText('Greatsword'));
  await userEvent.click(screen.getByLabelText('Spear'));
  expect(screen.getByLabelText('Javelin')).toBeDisabled();
  expect(latest.answers.masteries).toEqual(['Greatsword', 'Spear']);
  await waitFor(() => expect(screen.getByRole('group', { name: 'Weapon Mastery (2 of 2)' })).toBeInTheDocument());
});

it('lays spells out by level, searches a long list, and says why one cannot be taken', async () => {
  api.getDndRules.mockResolvedValue(catalogue());
  const spells = Array.from({ length: 30 }, (_, at) => ({ value: `Spell ${at}`, label: `Spell ${at}`, hint: `Level ${at > 0 && at < 15 ? 1 : 2}, Evocation`, ...(at === 29 ? { disabled: 'Too many of that level' } : {}) }));
  asking(() => [question({ id: 'spellbook:Wizard', title: 'Spellbook', min: 2, max: 2, section: 'spells', from: 'Wizard 3', options: spells })]);
  render(<Harness />);
  const book = await screen.findByRole('group', { name: /Spellbook/ });
  // The list is alphabetical, so a level 2 spell can come first in it: the groups go by level all the same.
  expect(within(book).getAllByText(/^Level \d$/).map((heading) => heading.textContent)).toEqual(['Level 1', 'Level 2']);
  expect(within(book).getByLabelText('Spell 29')).toBeDisabled();
  expect(book).toHaveTextContent('Too many of that level');
  await userEvent.click(within(book).getByLabelText('Spell 3'));
  await userEvent.type(within(book).getByLabelText('Search Spellbook'), 'spell 2');
  expect(within(book).queryByLabelText('Spell 3')).not.toBeInTheDocument();
  expect(within(book).getByLabelText('Spell 20')).toBeInTheDocument();
  expect(book).toHaveTextContent('Chosen: Spell 3');
});

it('says what is still to choose as the form is filled in, the equipment among it', async () => {
  const base = catalogue();
  api.getDndRules.mockResolvedValue({
    ...base,
    classes: base.classes.map((entry) => ({ ...entry, startingEquipment: [{ option: 'A', gold: 4, text: 'Greatsword and 4 GP', items: [] }] })),
  });
  asking((draft) => (draft.classes.includes('Fighter') ? [question({ title: 'Fighting Style', options: options('Archery') })] : []));
  render(<Harness />);
  await screen.findByLabelText('Species');
  expect(left).toEqual(['a species', 'a background', 'a class', 'the background’s ability scores', 'an origin feat']);
  await userEvent.selectOptions(screen.getByLabelText('Class'), 'Fighter');
  await waitFor(() => expect(left).toContain('Fighting Style'));
  expect(left).toContain("the Fighter's starting equipment");
  const equipment = screen.getByRole('group', { name: /Fighter starting equipment/ });
  expect(equipment).toHaveTextContent('Still to choose');
  await userEvent.click(within(equipment).getByRole('radio'));
  expect(equipment).not.toHaveTextContent('Still to choose');
  expect(left).not.toContain("the Fighter's starting equipment");
});

it('takes a level and a score typed a digit at a time, and puts one out of range right on leaving the box', async () => {
  api.getDndRules.mockResolvedValue(catalogue());
  render(<Harness />);
  await screen.findByLabelText('Species');
  const strength = screen.getByLabelText(/^Strength/, { selector: 'input[type=number]' });
  await userEvent.clear(strength);
  await userEvent.type(strength, '14');
  expect(latest.scores.str).toBe(14);
  const level = screen.getByLabelText('Level');
  await userEvent.clear(level);
  await userEvent.type(level, '5');
  expect(latest.level).toBe(5);
  await userEvent.clear(level);
  await userEvent.type(level, '25');
  await userEvent.tab();
  expect(latest.level).toBe(20);
});
