/**
 * The attack menu's spells made with combat.attack and combat.save that ask
 * something as they are cast: a choice, several rays, beams or darts shared
 * out among creatures, and what a running spell lets its caster do now.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AttackMenu from '../AttackMenu';
import type socketService from '@/services/socket';

const ranged = { kind: 'ranged', bonus: 7, rangeFeet: { normal: 120 }, damage: '2d6 fire' };
const base = { cost: 'action', attack: null, save: null, spell: null };
const actions = [
  {
    ...base,
    index: 0,
    name: 'Command',
    spell: { level: 1, slotLevels: [1, 2] },
    save: {
      ability: 'wis',
      dc: 15,
      halfOnSuccess: false,
      damage: '',
      rangeFeet: 60,
      maxTargets: 1,
      targetsPerSlot: true,
    },
    choice: { label: 'Command', options: ['Approach', 'Grovel'] },
  },
  {
    ...base,
    index: 1,
    name: 'Scorching Ray',
    spell: { level: 2, slotLevels: [2, 3] },
    attack: ranged,
    beams: 3,
  },
  {
    ...base,
    index: 2,
    name: 'Magic Missile',
    spell: { level: 1, slotLevels: [1] },
    darts: { count: 3, damage: '1d4+1 force', rangeFeet: 120 },
  },
  {
    ...base,
    index: 3,
    name: 'Spiritual Weapon: attack again',
    cost: 'bonusAction',
    attack: { kind: 'melee', bonus: 7, reachFeet: 60, damage: '1d8+4 force' },
    followUp: true,
  },
  {
    ...base,
    index: 4,
    name: 'Delayed Blast Fireball: explode',
    save: { ability: 'dex', dc: 15, halfOnSuccess: true, damage: '12d6 fire', rangeFeet: 150 },
    followUp: true,
    free: true,
  },
];

let resolveAttack: ReturnType<typeof vi.fn>;
let resolveSave: ReturnType<typeof vi.fn>;
async function open() {
  const socket = {
    listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions, attacksPerAction: 1 }),
    resolveAttack,
    resolveSave,
  };
  render(
    <AttackMenu
      socket={socket as unknown as typeof socketService}
      attacker={{ id: 'mage', name: 'Mage' }}
      target={{ id: 'ogre', name: 'Ogre' }}
      style={{}}
      situation={null}
      caughtBy={() => [{ id: 'wolf', name: 'Wolf' }]}
      onAim={() => undefined}
      onResolved={() => undefined}
      onClose={() => undefined}
    />
  );
  await screen.findByText('Command');
}
const saveSent = () =>
  waitFor(() => expect(resolveSave).toHaveBeenCalled()).then(() => resolveSave.mock.calls[0][0]);

describe('what a spell asks as it is cast', () => {
  beforeEach(() => {
    resolveAttack = vi.fn().mockResolvedValue({ ok: true, summary: 'hit', hit: true });
    resolveSave = vi.fn().mockResolvedValue({ ok: true, summary: 'saved', targets: [] });
  });

  it('sends the command chosen, at one more creature with a higher slot', async () => {
    await open();
    fireEvent.click(screen.getByText('Command'));
    fireEvent.change(screen.getByLabelText('Command: Command'), { target: { value: 'Grovel' } });
    expect(screen.queryByLabelText('Command: also Wolf')).toBeNull();
    fireEvent.click(screen.getByLabelText('Level 2 slot'));
    fireEvent.click(screen.getByLabelText('Command: also Wolf'));
    fireEvent.click(screen.getByRole('button', { name: 'Cast Command with a level 2 slot' }));
    expect(await saveSent()).toMatchObject({
      targetIds: ['ogre', 'wolf'],
      slotLevel: 2,
      choice: 'Grovel',
    });
  });

  it('shares the rays out, and spends the slot with the first alone', async () => {
    await open();
    fireEvent.click(screen.getByText('Scorching Ray'));
    fireEvent.click(screen.getByLabelText('Level 3 slot'));
    fireEvent.click(screen.getByLabelText('Scorching Ray: also Wolf'));
    fireEvent.click(screen.getByRole('button', { name: 'All 4 rays' }));
    await waitFor(() => expect(resolveAttack).toHaveBeenCalledTimes(4));
    expect(resolveAttack.mock.calls.map(([ray]) => [ray.targetId, ray.slotLevel, ray.ray])).toEqual(
      [
        ['ogre', 3, undefined],
        ['wolf', undefined, true],
        ['ogre', undefined, true],
        ['wolf', undefined, true],
      ]
    );
  });

  it('splits the darts of Magic Missile', async () => {
    await open();
    fireEvent.click(screen.getByText('Magic Missile'));
    fireEvent.click(screen.getByLabelText('Magic Missile: also Wolf'));
    expect(screen.getByText(/2 at Ogre, 1 at Wolf/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cast Magic Missile with a level 1 slot' }));
    expect(await saveSent()).toMatchObject({ targetIds: ['ogre', 'wolf'], darts: [2, 1] });
  });

  it('puts what a running spell can do in a group of its own, with what it costs', async () => {
    await open();
    expect(screen.getByText('Spells you keep going')).toBeInTheDocument();
    expect(screen.getByText('No action')).toBeInTheDocument();
  });
});
