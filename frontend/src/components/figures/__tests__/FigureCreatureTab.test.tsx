/** The DM chooses one of the drawn creatures for a token. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PLAIN_RECIPE } from '@/figures/catalogue';
import { DRAWN_CREATURES, suggestMonster } from '@/figures/suggestMonster';
import type { Figure } from '@/figures/types';
import FigureEditor from '../FigureEditor';

const owlbear = suggestMonster({ name: 'Owlbear' })!.figure;
const open = (value: Figure | null = null, name = 'Hooded Stranger') => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<FigureEditor value={value} name={name} creatures onSave={onSave} onCancel={vi.fn()} />);
  return onSave;
};

it('has a drawing for each creature, under its own name', () => {
  expect(DRAWN_CREATURES).toHaveLength(330);
  expect(new Set(DRAWN_CREATURES.map((entry) => entry.name)).size).toBe(330);
  expect(DRAWN_CREATURES.every((entry) => entry.figure)).toBe(true);
});

it('finds a creature by a word and saves its drawing, without its name', async () => {
  const onSave = open();
  expect(screen.getByRole('button', { name: 'Save figure' })).toBeDisabled();
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search creatures' }), 'owlb');
  await userEvent.click(await screen.findByRole('radio', { name: 'Owlbear' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save figure' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(owlbear));
  expect(JSON.stringify(onSave.mock.calls[0][0])).not.toMatch(/owlbear/i);
});

it('starts with what the token has, or what its name suggests', () => {
  open(owlbear);
  expect(screen.getByRole('tab', { name: 'Choose a creature' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('radio')[0]).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Owlbear' })).toBeChecked();
});

it('shows more of them on request', async () => {
  open(null, 'Goblin Cook');
  expect(screen.getByRole('radio', { name: 'Goblin Warrior' })).toBeChecked();
  expect(screen.getAllByRole('radio')).toHaveLength(24);
  await userEvent.click(screen.getByRole('button', { name: 'Show more (306 left)' }));
  expect(screen.getAllByRole('radio')).toHaveLength(48);
});

it('is not offered for a character', () => {
  render(
    <FigureEditor
      value={null}
      name="Mira"
      suggestion={PLAIN_RECIPE}
      onSave={vi.fn()}
      onCancel={vi.fn()}
    />
  );
  expect(screen.queryByRole('tab', { name: 'Choose a creature' })).toBeNull();
});
