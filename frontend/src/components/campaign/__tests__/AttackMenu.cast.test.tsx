/**
 * The attack menu's spells made with combat.cast: what they ask as they are
 * cast, on a creature, on the caster and on a square, and ending one.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AttackMenu from '../AttackMenu';
import type socketService from '@/services/socket';

const base = { cost: 'action', attack: null, save: null };
const cast = (more: Record<string, unknown>) => ({
  kind: 'effect',
  maxTargets: 1,
  perSlotLevel: 0,
  rangeFeet: 5,
  duration: 'Up to 1 hour',
  text: 'What it says.',
  ...more,
});
const energy = {
  ...base,
  index: 0,
  name: 'Protection from Energy',
  spell: { level: 3, slotLevels: [3, 4] },
  cast: cast({ choice: { label: 'Resistance to', options: ['Acid', 'Fire'] } }),
};
const step = {
  ...base,
  index: 1,
  name: 'Misty Step',
  cost: 'bonusAction',
  spell: { level: 2, slotLevels: [2] },
  cast: cast({ kind: 'teleport', maxTargets: 0, rangeFeet: 30, point: true }),
};
const detect = {
  ...base,
  index: 2,
  name: 'Detect Magic',
  spell: { level: 1, slotLevels: [1], concentration: true },
  cast: cast({ kind: 'text', maxTargets: 0, ritual: true }),
};
const running = [
  { id: 'r1', spell: 'Mage Armor', level: 1, concentration: false, rounds: 4800 },
  { id: 'r2', spell: 'Fly', level: 3, concentration: true, rounds: 7 },
];

let castSpell: ReturnType<typeof vi.fn>;
async function open(props: Partial<React.ComponentProps<typeof AttackMenu>> = {}) {
  const socket = {
    listCombatActions: vi.fn().mockResolvedValue({
      ok: true,
      actions: [energy, step, detect],
      attacksPerAction: 1,
      running,
    }),
    castSpell,
  };
  render(
    <AttackMenu
      socket={socket as unknown as typeof socketService}
      attacker={{ id: 'mage', name: 'Mage' }}
      target={{ id: 'ally', name: 'Ally' }}
      situation={null}
      style={{}}
      caughtBy={() => []}
      onAim={() => undefined}
      onResolved={() => undefined}
      onClose={() => undefined}
      {...props}
    />
  );
  await screen.findByText('Detect Magic');
}
const sent = () =>
  waitFor(() => expect(castSpell).toHaveBeenCalled()).then(() => castSpell.mock.calls[0][0]);

describe('spells cast from the attack menu', () => {
  beforeEach(() => {
    castSpell = vi.fn().mockResolvedValue({ ok: true, summary: 'cast' });
  });

  it('asks for the choice and the slot, and casts on the creature', async () => {
    await open();
    expect(screen.queryByText('Misty Step')).toBeNull();
    fireEvent.click(screen.getByText('Protection from Energy'));
    fireEvent.change(screen.getByLabelText('Protection from Energy: Resistance to'), {
      target: { value: 'Fire' },
    });
    fireEvent.click(screen.getByLabelText('Level 4 slot'));
    fireEvent.click(screen.getByRole('button', { name: /^Cast Protection from Energy/ }));
    expect(await sent()).toEqual({
      casterId: 'mage',
      action: 0,
      slotLevel: 4,
      targetIds: ['ally'],
      choice: 'Fire',
    });
  });

  it('casts it on the caster instead when ticked', async () => {
    await open();
    fireEvent.click(screen.getByText('Protection from Energy'));
    fireEvent.click(screen.getByLabelText('On Mage (yourself), not Ally'));
    fireEvent.click(screen.getByRole('button', { name: /^Cast Protection from Energy/ }));
    expect((await sent()).targetIds).toEqual(['mage']);
  });

  it('starts on the caster when the creature is out of its reach', async () => {
    await open({ distanceFeet: 30 });
    fireEvent.click(screen.getByText('Protection from Energy'));
    expect(screen.getByLabelText('On Mage (yourself), not Ally')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Cast Protection from Energy/ }));
    expect((await sent()).targetIds).toEqual(['mage']);
  });

  it('sends the square of a teleport', async () => {
    await open({ target: { id: '', name: 'the square (3, 4)' }, point: { x: 3, y: 4 } });
    expect(screen.queryByText('Protection from Energy')).toBeNull();
    fireEvent.click(screen.getByText('Misty Step'));
    fireEvent.click(screen.getByRole('button', { name: /^Cast Misty Step/ }));
    expect(await sent()).toEqual({
      casterId: 'mage',
      action: 1,
      slotLevel: 2,
      point: { x: 3, y: 4 },
    });
  });

  it('casts a Ritual without a slot, and shows what the spell says', async () => {
    await open();
    fireEvent.click(screen.getByText('Detect Magic'));
    expect(screen.getByText('What it says.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/As a Ritual/));
    fireEvent.click(screen.getByRole('button', { name: /^Cast Detect Magic/ }));
    expect(await sent()).toEqual({ casterId: 'mage', action: 2, ritual: true });
  });

  it('ends a spell it keeps going, with the time left', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'End Mage Armor, 8 h left' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End Fly, 7 rounds left' }));
    expect(await sent()).toEqual({ casterId: 'mage', end: 'r2' });
  });
});
