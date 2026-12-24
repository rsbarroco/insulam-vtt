/**
 * What combat reads of a creature's actions, under each as the DM types it,
 * and the templates written in wording it reads.
 */

import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { NpcStatBlock } from '@/types';

const api = vi.hoisted(() => ({ readDndActions: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import { STAT_BLOCK_LIMITS } from '@/constants/statBlockLimits';
import { ACTION_TEMPLATES } from '../actionTemplates';
import StatBlockEditor from '../StatBlockEditor';

const block: NpcStatBlock = {
  ac: 13,
  speed: '30 ft.',
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  actions: [{ name: 'Glare', description: 'It glares.' }],
};

type Lists = Record<string, Array<{ name: string; description: string }>>;

/** A server that resolves an entry with a number in it, and says which. */
const answer = async (_campaign: string, lists: Lists) =>
  Object.fromEntries(
    Object.entries(lists).map(([list, entries]) => [
      list,
      entries.map(({ name, description }) =>
        /\d/.test(description)
          ? { resolved: true, summary: `${name} as read`, left: ['The rest is left to the table'] }
          : { resolved: false, summary: 'Read as text only: the table resolves it', left: [] }
      ),
    ])
  );

beforeEach(() => {
  api.readDndActions.mockReset().mockImplementation(answer);
});

function Editor({
  gameSystem = 'DND_5E',
  start = block,
}: {
  gameSystem?: string | null;
  start?: NpcStatBlock;
}) {
  const [statBlock, setStatBlock] = useState(start);
  return (
    <StatBlockEditor
      statBlock={statBlock}
      onChange={setStatBlock}
      gameSystem={gameSystem}
      campaignId="c1"
    />
  );
}
const open = (section: string) => userEvent.click(screen.getByRole('button', { name: section }));

describe('the readings under a creature’s actions', () => {
  it('are asked of the server once the actions are open, and again once the typing rests', async () => {
    render(<Editor />);
    expect(api.readDndActions).not.toHaveBeenCalled();
    await open('Actions');
    expect(await screen.findByText('Read as text only: the table resolves it')).toBeInTheDocument();
    expect(api.readDndActions).toHaveBeenCalledTimes(1);

    const text = screen.getByPlaceholderText('Description...');
    for (const typed of ['Melee', 'Melee Attack', 'Melee Attack Roll: +5'])
      fireEvent.change(text, { target: { value: typed } });
    // What was read before is not shown beside new words.
    expect(screen.queryByText('Read as text only: the table resolves it')).not.toBeInTheDocument();
    expect(await screen.findByText('Glare as read')).toBeInTheDocument();
    expect(screen.getByText('The rest is left to the table.')).toBeInTheDocument();
    expect(text).toHaveAccessibleDescription(/The server resolves: ?Glare as read/);
    expect(api.readDndActions).toHaveBeenCalledTimes(2);
    expect(api.readDndActions).toHaveBeenLastCalledWith('c1', {
      actions: [{ name: 'Glare', description: 'Melee Attack Roll: +5' }],
      bonusActions: [],
      reactions: [],
      legendaryActions: [],
    });
  });

  it('leave out an answer to words changed since', async () => {
    let first: (value: unknown) => void = () => undefined;
    api.readDndActions.mockImplementationOnce(() => new Promise((resolve) => (first = resolve)));
    render(<Editor />);
    await open('Actions');
    await waitFor(() => expect(api.readDndActions).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByPlaceholderText('Ability name'), { target: { value: 'Stare' } });
    first(await answer('c1', { actions: [{ name: 'Old', description: '1' }] }));
    await waitFor(() => expect(api.readDndActions).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Read as text only: the table resolves it')).toBeInTheDocument();
    expect(screen.queryByText('Old as read')).not.toBeInTheDocument();
  });

  it('say so when the server cannot be asked', async () => {
    api.readDndActions.mockRejectedValue(new Error('offline'));
    render(<Editor />);
    await open('Actions');
    expect(
      await screen.findByText('The server could not be asked what it reads here.')
    ).toBeInTheDocument();
  });

  it('stand under reactions and legendary actions, and not under traits', async () => {
    const entry = [{ name: 'Lash', description: 'DC 10' }];
    render(<Editor start={{ ...block, actions: [], traits: entry, legendaryActions: entry }} />);
    await open('Traits');
    expect(screen.queryByRole('group', { name: 'Add from a template' })).not.toBeInTheDocument();
    await open('Traits');
    await open('Legendary Actions');
    expect(await screen.findByText('Lash as read')).toBeInTheDocument();
  });

  it.each(['PATHFINDER_2E', 'CALL_OF_CTHULHU_7E'])(
    'are not asked in a %s campaign',
    async (system) => {
      render(<Editor gameSystem={system} />);
      await open('Actions');
      expect(screen.queryByText(/Combat rolls what it can read/)).not.toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Add from a template' })).not.toBeInTheDocument();
      expect(screen.queryByText('Reading…')).not.toBeInTheDocument();
      expect(api.readDndActions).not.toHaveBeenCalled();
    }
  );
});

describe('the templates', () => {
  it('add an action written in wording combat reads', async () => {
    render(<Editor />);
    await open('Actions');
    for (const { label } of ACTION_TEMPLATES)
      await userEvent.click(screen.getByRole('button', { name: label }));
    expect(
      screen
        .getAllByPlaceholderText('Description...')
        .map((box) => (box as HTMLTextAreaElement).value)
    ).toEqual(['It glares.', ...ACTION_TEMPLATES.map(({ entry }) => entry.description)]);
    expect(await screen.findByText('Claw as read')).toBeInTheDocument();
  });

  it('stop at the most a list may hold', async () => {
    const actions = Array.from(
      { length: STAT_BLOCK_LIMITS.maxListEntries },
      () => block.actions![0]
    );
    render(<Editor start={{ ...block, actions }} />);
    await open('Actions');
    expect(screen.getByRole('button', { name: 'Melee attack' })).toBeDisabled();
  });
});
