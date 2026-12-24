import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAIN_RECIPE } from '@/figures/catalogue';
import { suggestRecipe } from '@/figures/suggestRecipe';
import type { FigureRecipe } from '@/figures/types';
import FigureMaker from '../FigureMaker';

const suggestion = suggestRecipe({ race: 'Elf', class: 'Wizard' });

function open(props: Partial<React.ComponentProps<typeof FigureMaker>> = {}) {
  const onSave = vi.fn<(recipe: FigureRecipe) => void>();
  const onCancel = vi.fn();
  render(<FigureMaker value={null} onSave={onSave} onCancel={onCancel} {...props} />);
  return { onSave, onCancel, user: userEvent.setup() };
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save figure' }));
const tab = (name: string) => screen.getByRole('tab', { name });
const choice = (group: string, name: string) =>
  within(screen.getByRole('group', { name: group })).getByRole('radio', { name });

describe('FigureMaker', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts from the saved figure, else the suggestion, else a plain one', () => {
    const value = { ...PLAIN_RECIPE, parts: { ...PLAIN_RECIPE.parts, hair: 'bun' } };
    const saved = open({ value, suggestion });
    save();
    expect(saved.onSave).toHaveBeenCalledWith(value);
  });
  it('starts from the suggestion without a saved figure', () => {
    const { onSave } = open({ suggestion });
    save();
    expect(onSave).toHaveBeenCalledWith(suggestion);
  });
  it('starts plain with neither, and offers no suggestion then', () => {
    const { onSave } = open();
    expect(screen.queryByRole('button', { name: 'Suggested' })).toBeNull();
    save();
    expect(onSave).toHaveBeenCalledWith(PLAIN_RECIPE);
  });

  it('changes parts across tabs, undoes them one by one, and saves the result', async () => {
    const { user, onSave } = open();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await user.click(choice('Build', 'Broad'));
    await user.click(tab('Gear'));
    await user.click(choice('Weapon hand', 'Greataxe'));
    expect(choice('Weapon hand', 'Greataxe')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(choice('Weapon hand', 'Empty hand')).toBeChecked();
    save();
    expect(onSave.mock.calls[0][0].parts).toMatchObject({ build: 'broad', main: 'none' });
  });

  it('takes a swatch or a colour of your own, and one undo takes back a whole drag', async () => {
    const { user, onSave } = open();
    await user.click(choice('Skin colour', 'Moss green'));
    const custom = screen.getByLabelText('Custom skin colour');
    fireEvent.change(custom, { target: { value: '#112233' } });
    fireEvent.change(custom, { target: { value: '#445566' } });
    fireEvent.blur(custom);
    save();
    expect(onSave.mock.calls[0][0].colours.skin).toBe('#445566');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(choice('Skin colour', 'Moss green')).toBeChecked();
  });

  it('makes a random figure, goes back to the suggestion, and undoes both', async () => {
    const { user, onSave } = open({ suggestion });
    await user.click(screen.getByRole('button', { name: 'Random' }));
    expect(screen.getByRole('status')).toHaveTextContent('random figure');
    await user.click(screen.getByRole('button', { name: 'Suggested' }));
    save();
    expect(onSave).toHaveBeenLastCalledWith(suggestion);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  it('scrolls its choices inside their own box, so choosing one far down does not scroll the dialog away', () => {
    open();
    // The radio buttons are placed absolutely; without a positioned scroller they lengthen the whole dialog.
    expect(screen.getByRole('tabpanel')).toHaveClass('relative', 'overflow-y-auto');
  });

  it('moves between tabs with the arrow keys', async () => {
    const { user } = open();
    tab('Body').focus();
    await user.keyboard('{ArrowLeft}');
    expect(tab('Gear')).toHaveFocus();
    expect(tab('Gear')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Gear' })).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(tab('Species')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(tab('Body')).toHaveFocus();
  });

  it('shows the figure from the back and turned the other way', async () => {
    const { user } = open();
    expect(
      screen.getAllByRole('img', { name: 'Your figure. Front, facing right' })
    ).not.toHaveLength(0);
    await user.click(choice('View', 'Back, facing left'));
    expect(screen.getAllByRole('img', { name: 'Your figure. Back, facing left' })).not.toHaveLength(
      0
    );
  });

  it('leaves out the choices a dragon has no use for', async () => {
    const { user } = open();
    await user.click(tab('Species'));
    expect(screen.getByRole('group', { name: 'Ears' })).toBeInTheDocument();
    await user.click(choice('Head', 'Dragon'));
    expect(screen.queryByRole('group', { name: 'Ears' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Tail' })).toBeInTheDocument();
  });

  it('keeps parts it does not know through a change', async () => {
    const value: FigureRecipe = {
      v: 1,
      parts: { ...PLAIN_RECIPE.parts, cloak: 'later', wings: 'x' },
      colours: {},
    };
    const { user, onSave } = open({ value });
    await user.click(choice('Build', 'Slim'));
    save();
    expect(onSave.mock.calls[0][0].parts).toMatchObject({
      build: 'slim',
      cloak: 'later',
      wings: 'x',
    });
  });

  it('cancels without saving', async () => {
    const { user, onSave, onCancel } = open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });
});
