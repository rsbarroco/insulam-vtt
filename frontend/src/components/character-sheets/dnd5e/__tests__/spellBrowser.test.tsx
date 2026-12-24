/**
 * Adding a spell of the reference document from the sheet editor: found by
 * name, level and class, read, and written as the guided builder writes it.
 */

import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '../../../../types';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
const api = vi.hoisted(() => ({ getDndRules: vi.fn(), getDndSpell: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import { DnD5eCharacterEditor } from '../DnD5eCharacterEditor';

const ability = { score: 10, modifier: 0 };
const character = (data: object = {}, campaignId: string | null = 'campaign-1') =>
  ({
    id: 'char-1',
    userId: 'user-1',
    name: 'Ysolde',
    gameSystem: 'DND_5E',
    campaignId,
    tokenImageUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    data: {
      characterName: 'Ysolde',
      class: 'Fighter / Wizard',
      level: 5,
      race: 'Human',
      proficiencyBonus: 3,
      stats: {
        strength: ability,
        dexterity: ability,
        constitution: ability,
        intelligence: ability,
        wisdom: ability,
        charisma: ability,
      },
      spellcasting: {
        class: 'Wizard',
        ability: 'Intelligence',
        cantrips: ['Light'],
        spells: [],
        slots: {},
      },
      ...data,
    },
  }) as unknown as Character;

const spell = (name: string, level: number, classes: string[], extra: object = {}) => ({
  id: name.toLowerCase().replace(/[’']/g, '').replace(/ /g, '-'),
  name,
  level,
  classes,
  school: 'Evocation',
  castingTime: 'Action',
  ritual: false,
  concentration: false,
  ...extra,
});
const SPELLS = [
  spell('Fire Bolt', 0, ['Sorcerer', 'Wizard']),
  spell('Light', 0, ['Cleric', 'Wizard']),
  spell('Fireball', 3, ['Sorcerer', 'Wizard']),
  spell('Hunter’s Mark', 1, ['Ranger'], { castingTime: 'Bonus Action', concentration: true }),
  spell('Detect Magic', 1, ['Cleric', 'Wizard'], {
    school: 'Divination',
    castingTime: 'Action or Ritual',
    ritual: true,
    concentration: true,
  }),
];

beforeEach(() => {
  api.getDndRules.mockReset().mockResolvedValue({ featureChoices: [], spells: SPELLS });
  api.getDndSpell.mockReset().mockResolvedValue({
    attribution: 'SRD',
    spell: {
      ...SPELLS[4],
      range: 'Self',
      components: ['V', 'S'],
      material: null,
      duration: 'Concentration, up to 10 minutes',
      description: ['You sense magic.'],
      higherLevels: null,
    },
  });
});

const onSave = vi.fn().mockResolvedValue(undefined);
async function openTab(shown = character()) {
  onSave.mockClear();
  render(<DnD5eCharacterEditor character={shown} onSave={onSave} onCancel={vi.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Spells' }));
}
async function browse(button = 'Browse Spells') {
  await userEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('dialog', { name: 'Add spells' });
}
const listed = (dialog: HTMLElement) =>
  within(within(dialog).getByRole('list', { name: 'Spells' }))
    .queryAllByRole('button', { expanded: false })
    .map((row) => row.querySelector('span span')!.textContent);

it('lists the spells of the character’s classes by level, and finds others by name, level and class', async () => {
  await openTab();
  const dialog = await browse();
  expect(listed(dialog)).toEqual(['Fire Bolt', 'Light', 'Detect Magic', 'Fireball']);
  expect(
    within(dialog).getByText('Level 1 Divination · Action · Ritual · Concentration')
  ).toBeInTheDocument();
  expect(within(dialog).getByText('Level 3 Evocation · Action')).toBeInTheDocument();

  await userEvent.selectOptions(within(dialog).getByLabelText('Spell level'), 'Level 1');
  expect(listed(dialog)).toEqual(['Detect Magic']);
  await userEvent.selectOptions(within(dialog).getByLabelText('Spell list'), 'Every class');
  expect(listed(dialog)).toEqual(['Detect Magic', 'Hunter’s Mark']);
  // Typed with no apostrophe, or a straight one.
  await userEvent.type(within(dialog).getByLabelText('Search spells by name'), "hunter's m");
  expect(listed(dialog)).toEqual(['Hunter’s Mark']);
  await userEvent.selectOptions(within(dialog).getByLabelText('Spell list'), 'Cleric');
  expect(within(dialog).getByRole('status')).toHaveTextContent('No spell matches.');
});

it('writes the row the guided builder writes, a cantrip among the cantrips, and marks both as had', async () => {
  await openTab();
  const dialog = await browse();
  expect(within(dialog).getByRole('button', { name: 'Light is on the sheet' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add Detect Magic' }));
  expect(within(dialog).getByRole('status')).toHaveTextContent(
    'Detect Magic added to your spells.'
  );
  // The button keeps the focus, and does not add it twice.
  const added = within(dialog).getByRole('button', { name: 'Detect Magic is on the sheet' });
  expect(added).toHaveFocus();
  await userEvent.click(added);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add Fire Bolt' }));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  expect(screen.getByLabelText('Cantrips')).toHaveValue('Light, Fire Bolt');
  await userEvent.click(screen.getByRole('button', { name: /Save/ }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  const { cantrips, spells } = onSave.mock.calls[0][0].spellcasting;
  expect(cantrips).toEqual(['Light', 'Fire Bolt']);
  expect(spells).toEqual([
    { name: 'Detect Magic', level: 1, prepared: true, ritual: true, concentration: true },
  ]);
});

it('fills a row left without a name before it adds one, and leaves a homebrew one be', async () => {
  await openTab();
  await userEvent.click(screen.getByRole('button', { name: '+ Add Spell' }));
  await userEvent.type(screen.getByLabelText('Name of spell 1'), 'Ysolde’s Kettle');
  await userEvent.click(screen.getByRole('button', { name: '+ Add Spell' }));
  const dialog = await browse();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add Fireball' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
  expect(screen.getByLabelText('Name of spell 1')).toHaveValue('Ysolde’s Kettle');
  expect(screen.getByLabelText('Name of spell 2')).toHaveValue('Fireball');
  expect(screen.getByLabelText('Level of spell 2')).toHaveValue(3);
  expect(screen.queryByLabelText('Name of spell 3')).not.toBeInTheDocument();
});

it('shows a spell’s text when asked, once, and says when it cannot', async () => {
  await openTab();
  const dialog = await browse();
  const row = within(dialog).getByRole('button', { name: /^Detect Magic/ });
  api.getDndSpell.mockRejectedValueOnce(new Error('offline'));
  await userEvent.click(row);
  expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  await userEvent.click(row);
  await userEvent.click(row);
  expect(await within(dialog).findByText('You sense magic.')).toBeInTheDocument();
  expect(within(dialog).getByText('Concentration, up to 10 minutes')).toBeInTheDocument();
  await userEvent.click(row);
  await userEvent.click(row);
  expect(within(dialog).getByText('You sense magic.')).toBeInTheDocument();
  expect(api.getDndSpell).toHaveBeenCalledTimes(2);
  expect(api.getDndSpell).toHaveBeenCalledWith('campaign-1', 'detect-magic');
});

it('opens on the cantrips from their own button', async () => {
  await openTab(character({ class: 'Homebrewer', spellcasting: undefined }));
  const dialog = await browse('Browse Cantrips');
  // No class of its own with a list: every class's.
  expect(within(dialog).getByLabelText('Spell list')).toHaveValue('all');
  expect(listed(dialog)).toEqual(['Fire Bolt', 'Light']);
});

it('is not offered where the campaign has no such spells', async () => {
  api.getDndRules.mockRejectedValue(new Error('404'));
  await openTab();
  await waitFor(() => expect(api.getDndRules).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Browse Spells' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '+ Add Spell' })).toBeInTheDocument();
});
