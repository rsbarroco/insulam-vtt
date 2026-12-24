/**
 * The level-up dialog: it shows what the server asks and changes, sends the
 * answers, and saves on the version previewed.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DndAnswers, DndLevelPreview } from '@/types';

const api = vi.hoisted(() => ({ previewLevelUp: vi.fn(), levelUp: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import LevelUpDialog from '../LevelUpDialog';

const plan = (answers: DndAnswers, patch: Partial<DndLevelPreview> = {}): DndLevelPreview => {
  const picked = answers.hitPoints ?? [];
  return {
    level: 4,
    questions: [
      { id: 'hitPoints', title: 'Hit points', min: 1, max: 1, picked, options: [{ value: 'average', label: 'Average', hint: '6 on a d10' }, { value: 'roll', label: 'Roll', hint: '1d10' }] },
      { id: 'points', title: 'Ability scores', min: 2, max: 2, repeat: 2, picked: answers.points ?? [], options: [{ value: 'str', label: 'Strength' }, { value: 'con', label: 'Constitution' }] },
    ],
    errors: [], open: [], notes: ['Look at your homebrew sword'],
    changes: [{ kind: 'number', label: 'Hit Point maximum', from: '28', to: '36' }, { kind: 'feature', label: 'Extra Attack', text: 'You attack twice.' }],
    ready: picked.length === 1 && (answers.points ?? []).length === 2,
    updatedAt: 'v1', inFight: false, mayDuringFight: false, ...patch,
  };
};
const onSaved = vi.fn();
const show = () => render(<LevelUpDialog character={{ id: 'c1', name: 'Brann' }} onClose={vi.fn()} onSaved={onSaved} />);

beforeEach(() => {
  vi.clearAllMocks();
  api.previewLevelUp.mockImplementation(async (_id: string, answers: DndAnswers) => plan(answers));
});

it('shows what changes, and saves once everything is answered', async () => {
  api.levelUp.mockResolvedValue({ character: { id: 'c1', name: 'Brann' }, level: 4, changes: [], notes: [], rolled: { die: 10, result: 7 } });
  show();
  expect(await screen.findByText('28 →', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('Look at your homebrew sword')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Gain level 4' })).toBeDisabled();
  expect(screen.getByText('Still to choose: Hit points, Ability scores')).toBeInTheDocument();

  await userEvent.click(screen.getByLabelText('Roll'));
  await userEvent.click(screen.getByRole('button', { name: 'More Constitution' }));
  await userEvent.click(screen.getByRole('button', { name: 'More Constitution' }));
  expect(screen.getByRole('button', { name: 'More Strength' })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gain level 4' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Gain level 4' }));
  expect(api.levelUp).toHaveBeenCalledWith('c1', { answers: { hitPoints: ['roll'], points: ['con', 'con'] }, updatedAt: 'v1' });
  expect(await screen.findByText(/The Hit Die rolled/)).toHaveTextContent('The Hit Die rolled 7 (d10).');
  expect(onSaved).toHaveBeenCalledWith({ id: 'c1', name: 'Brann' });

  // The next level starts from no answers.
  await userEvent.click(screen.getByRole('button', { name: 'Gain level 5' }));
  await waitFor(() => expect(api.previewLevelUp).toHaveBeenLastCalledWith('c1', {}));
});

it('works the level out again when the character changed meanwhile', async () => {
  api.previewLevelUp.mockImplementation(async (_id: string, answers: DndAnswers) => ({ ...plan(answers), questions: [], ready: true }));
  api.levelUp.mockRejectedValue(Object.assign(new Error('409'), { response: { status: 409, data: { code: 'CHARACTER_CHANGED', message: 'changed' } } }));
  show();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gain level 4' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Gain level 4' }));
  expect(await screen.findByText(/was changed while this was open, and nothing was saved/)).toBeInTheDocument();
  expect(api.previewLevelUp).toHaveBeenCalledTimes(2);
  expect(onSaved).not.toHaveBeenCalled();
});

it('in a running fight, saves for the DM who says so and for nobody else', async () => {
  api.previewLevelUp.mockResolvedValue(plan({}, { questions: [], ready: true, inFight: true, mayDuringFight: true }));
  api.levelUp.mockResolvedValue({ character: { id: 'c1' }, level: 4, changes: [], notes: [] });
  const { unmount } = show();
  const allow = await screen.findByRole('checkbox', { name: /running fight/ });
  expect(screen.getByRole('button', { name: 'Gain level 4' })).toBeDisabled();
  await userEvent.click(allow);
  await userEvent.click(screen.getByRole('button', { name: 'Gain level 4' }));
  expect(api.levelUp).toHaveBeenCalledWith('c1', { answers: {}, updatedAt: 'v1', duringFight: true });
  unmount();

  api.previewLevelUp.mockResolvedValue(plan({}, { questions: [], ready: true, inFight: true }));
  show();
  expect(await screen.findByText(/gained when the fight is over, or by the DM/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Gain level 4' })).toBeDisabled();
});

it('says why a character cannot gain a level', async () => {
  api.previewLevelUp.mockRejectedValue(Object.assign(new Error('422'), { response: { status: 422, data: { code: 'CANNOT_LEVEL', message: 'Level 20 is the highest level' } } }));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Level 20 is the highest level');
});
