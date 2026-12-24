/**
 * The attack menu's two steps: the grouped list, what it keeps apart, and the
 * way from it to an action's options and back.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AttackMenu from '../AttackMenu';
import type socketService from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';

const staff = {
  index: 0,
  name: 'Quarterstaff',
  cost: 'action',
  attack: { kind: 'melee', bonus: 3, reachFeet: 5, damage: '1d6' },
  spell: null,
  save: null,
};
const bolt = {
  index: 1,
  name: 'Fire Bolt',
  cost: 'action',
  attack: { kind: 'ranged', bonus: 9, rangeFeet: { normal: 120, long: null }, damage: '3d10 fire' },
  spell: { level: 0, slotLevels: [], verbal: true },
  save: null,
};
const save = { ability: 'dex', dc: 17, halfOnSuccess: true, damage: '8d6 fire', rangeFeet: 150 };
const fireball = {
  index: 2,
  name: 'Fireball',
  cost: 'action',
  attack: null,
  spell: { level: 3, slotLevels: [3, 5], verbal: true },
  save: { ...save, area: { shape: 'sphere', sizeFeet: 20 } },
};
const counterspell = {
  index: 3,
  name: 'Counterspell',
  cost: 'reaction',
  attack: null,
  spell: { level: 3, slotLevels: [3, 5] },
  save: { ability: 'con', dc: 17, halfOnSuccess: false, damage: '', rangeFeet: 60 },
};
const wish = {
  index: 4,
  name: 'Meteor Swarm',
  cost: 'action',
  attack: null,
  spell: { level: 9, slotLevels: [] },
  save,
};
const extra = [5, 6, 7, 8, 9].map((index) => ({ ...staff, index, name: `Weapon ${index}` }));
const all = [staff, bolt, fireball, counterspell, wish, ...extra];

const socketOf = (actions: unknown[]) => ({
  listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions, attacksPerAction: 1 }),
  resolveAttack: vi.fn().mockResolvedValue({ ok: true, summary: 'hit', hit: true }),
  resolveSave: vi.fn().mockResolvedValue({ ok: true, summary: 'burnt', targets: [] }),
  help: vi.fn(),
});

function renderMenu(
  props: Partial<React.ComponentProps<typeof AttackMenu>> = {},
  actions: unknown[] = all
) {
  const socket = socketOf(actions);
  const onClose = vi.fn();
  const onAim = vi.fn();
  const view = render(
    <AttackMenu
      socket={socket as unknown as typeof socketService}
      attacker={{ id: 'mage', name: 'Mage' }}
      target={{ id: 'ogre', name: 'Ogre' }}
      situation="30 ft away, no cover"
      style={{}}
      caughtBy={() => [
        { id: 'ogre', name: 'Ogre' },
        { id: 'corpse', name: 'Goblin', dead: true },
      ]}
      onAim={onAim}
      onResolved={vi.fn()}
      onClose={onClose}
      {...props}
    />
  );
  return { socket, onClose, onAim, view };
}

const combat = useGameStore.getState().combat;
beforeEach(() => localStorage.clear());
afterEach(() => useGameStore.setState({ combat }));

describe('the list', () => {
  it('groups the actions, with their costs, and leaves reaction spells to their trigger', async () => {
    renderMenu();
    const spells = await screen.findByRole('region', { name: 'Level 3 spells' });
    expect(within(spells).getByText('Fireball')).toBeInTheDocument();
    expect(within(spells).getByText('Slot 3+')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Weapons' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Cantrips' })).toBeInTheDocument();
    expect(screen.queryByText('Counterspell')).toBeNull();
  });

  it('keeps what cannot be used apart, folded, with the reason', async () => {
    const { socket } = renderMenu();
    await screen.findByText('Fireball');
    expect(screen.queryByText('Meteor Swarm')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Not usable now \(1\)/ }));
    expect(screen.getByText('No spell slot left')).toBeInTheDocument();
    const row = screen.getByRole('button', { name: /Meteor Swarm/ });
    expect(row).toBeDisabled();
    expect(socket.resolveSave).not.toHaveBeenCalled();
  });

  it('greys what is out of range and what the turn has no action for, the second still to be opened', async () => {
    useGameStore.setState({
      combat: {
        ...combat,
        active: true,
        currentTokenId: 'mage',
        turn: { movementSpent: 0, dashes: 0, action: 'Dash', bonusAction: false, attacks: 0 },
      },
    });
    renderMenu({ distanceFeet: 30 });
    // Nothing is left to do with the turn, so what is spent is shown at once.
    expect(await screen.findAllByText('Out of range: 30 ft away, reaches 5 ft')).toHaveLength(7);
    expect(screen.getByRole('button', { name: /Quarterstaff/ })).toBeDisabled();
    const spell = screen.getByRole('button', { name: /^Fireball/ });
    expect(spell).toBeEnabled();
    fireEvent.click(spell);
    expect(
      screen.getByText(/Action already used: Dash. Make it if the DM allows it/)
    ).toBeVisible();
  });

  it('searches a long list, and has no box for a short one', async () => {
    const { view } = renderMenu();
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search actions' }), {
      target: { value: 'fire' },
    });
    expect(screen.getByText('Fire Bolt')).toBeInTheDocument();
    expect(screen.getByText('Fireball')).toBeInTheDocument();
    expect(screen.queryByText('Quarterstaff')).toBeNull();
    view.unmount();
    renderMenu({}, [staff, bolt]);
    await screen.findByText('Quarterstaff');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('puts what was used last at the top the next time it opens', async () => {
    const first = renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: 'Cast Fire Bolt' }));
    await waitFor(() => expect(first.socket.resolveAttack).toHaveBeenCalled());
    first.view.unmount();
    renderMenu();
    const lately = await screen.findByRole('region', { name: 'Used lately' });
    expect(within(lately).getByText('Fire Bolt')).toBeInTheDocument();
    expect(screen.getAllByText('Fire Bolt')).toHaveLength(1);
  });

  it('moves through the rows with the arrow keys', async () => {
    renderMenu();
    const search = await screen.findByRole('searchbox');
    search.focus();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveTextContent('Quarterstaff');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveTextContent('Weapon 5');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toHaveTextContent('Quarterstaff');
  });
});

describe('the options', () => {
  it('leaves the dead out of an area until they are asked for', async () => {
    const { socket } = renderMenu();
    fireEvent.click(await screen.findByText('Fireball'));
    expect(screen.getByText('Catches Ogre')).toBeInTheDocument();
    const cast = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball with a level 3 slot' }));
    cast();
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith(
        expect.objectContaining({ targetIds: ['ogre'], slotLevel: 3 })
      )
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Count the dead too (1)' }));
    cast();
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenLastCalledWith(
        expect.objectContaining({ targetIds: ['ogre', 'corpse'] })
      )
    );
  });

  it('shows the area on the board, and goes back to the list with Escape before it closes', async () => {
    const { onClose, onAim } = renderMenu();
    fireEvent.click(await screen.findByText('Fireball'));
    expect(onAim).toHaveBeenLastCalledWith({ shape: 'sphere', sizeFeet: 20 });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onAim).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('puts the cursor on the button that makes it', async () => {
    renderMenu();
    fireEvent.click(await screen.findByText('Quarterstaff'));
    expect(screen.getByRole('button', { name: 'Attack with Quarterstaff' })).toHaveFocus();
  });

  it('offers nothing of a spell to a weapon, nor of a weapon to a spell', async () => {
    renderMenu();
    fireEvent.click(await screen.findByText('Fireball'));
    expect(screen.queryByLabelText('Roll with')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ready…' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }));
    fireEvent.click(screen.getByText('Quarterstaff'));
    expect(screen.getByLabelText('Roll with')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('on a narrow screen', () => {
  it('is a sheet at the bottom of the board, not a panel at the point', async () => {
    renderMenu({ sheet: true, style: { left: 40, top: 50 } });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('data-sheet');
    expect(dialog).toHaveClass('bottom-0', 'inset-x-0');
    expect(dialog.style.left).toBe('');
  });
});
