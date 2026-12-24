/**
 * What the attack menu and the turn bar send for the features the server
 * resolves: Metamagic on every kind of spell, two Brutal Strike effects,
 * Tactical Master, and Haste's action.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AttackMenu from '../AttackMenu';
import HasteAction from '../HasteAction';
import TurnFeatures from '../TurnFeatures';
import type socketService from '@/services/socket';
import type { CombatState } from '@/types';

const greataxe = {
  index: 0,
  name: 'Greataxe',
  cost: 'action' as const,
  attack: { kind: 'melee' as const, bonus: 5, reachFeet: 5, damage: '1d12+3 slashing' },
  spell: null,
  save: null,
};
const invisibility = {
  index: 1,
  name: 'Invisibility',
  cost: 'action' as const,
  attack: null,
  save: null,
  spell: { level: 2, slotLevels: [2] },
  cast: {
    kind: 'effect',
    maxTargets: 1,
    perSlotLevel: 1,
    rangeFeet: 5,
    duration: 'Concentration, up to 1 hour',
    text: '',
  },
};
const bless = {
  index: 2,
  name: 'Shield of Faith',
  cost: 'bonusAction' as const,
  attack: null,
  save: null,
  spell: { level: 1, slotLevels: [1] },
  buff: { maxTargets: 1, perSlotLevel: 0, rangeFeet: 60 },
};

function open(extra: Record<string, unknown>) {
  const done = { ok: true, summary: 'done', hit: true };
  const socket = {
    listCombatActions: vi
      .fn()
      .mockResolvedValue({ ok: true, actions: [greataxe, invisibility, bless], ...extra }),
    resolveAttack: vi.fn().mockResolvedValue(done),
    castSpell: vi.fn().mockResolvedValue(done),
    heal: vi.fn().mockResolvedValue(done),
  };
  render(
    <AttackMenu
      socket={socket as unknown as typeof socketService}
      attacker={{ id: 'hero', name: 'Hero' }}
      target={{ id: 'ogre', name: 'Ogre' }}
      situation={null}
      style={{}}
      caughtBy={() => [{ id: 'elf', name: 'Elf' }]}
      onAim={() => {}}
      onResolved={vi.fn()}
      onClose={() => {}}
    />
  );
  return socket;
}
const pick = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });

describe('AttackMenu, the features the server resolves', () => {
  it('Twinned Spell takes one creature more with the same slot, and Subtle goes with it', async () => {
    const socket = open({ metamagic: ['subtle', 'twinned'], metamagicLimit: 2 });
    fireEvent.click(await screen.findByText('Invisibility'));
    expect(screen.queryByRole('checkbox', { name: 'Invisibility: also Elf' })).toBeNull();
    pick('Metamagic', 'twinned');
    pick('Second option', 'subtle');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Invisibility: also Elf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cast Invisibility with a level 2 slot' }));
    await waitFor(() =>
      expect(socket.castSpell).toHaveBeenCalledWith({
        casterId: 'hero',
        action: 1,
        slotLevel: 2,
        targetIds: ['ogre', 'elf'],
        metamagic: { option: 'twinned', also: { option: 'subtle' } },
      })
    );
  });

  it('sends Metamagic with a buff, and offers Twinned Spell only where a higher slot takes more', async () => {
    const socket = open({ metamagic: ['extended', 'twinned'] });
    fireEvent.click(await screen.findByText('Shield of Faith'));
    expect(screen.queryByRole('option', { name: 'Twinned Spell (1)' })).toBeNull();
    pick('Metamagic', 'extended');
    expect(screen.queryByRole('combobox', { name: 'Second option' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cast Shield of Faith with a level 1 slot' })
    );
    await waitFor(() =>
      expect(socket.heal).toHaveBeenCalledWith(
        expect.objectContaining({ metamagic: { option: 'extended' } })
      )
    );
  });

  it('sends two Brutal Strike effects and Tactical Master’s mastery', async () => {
    const socket = open({
      brutalStrike: true,
      brutalEffects: ['forceful', 'hamstring', 'staggering', 'sundering'],
      brutalLimit: 2,
      tacticalMaster: [0],
    });
    fireEvent.click(await screen.findByText('Greataxe'));
    pick('Brutal Strike', 'staggering');
    pick('Brutal Strike: second effect', 'sundering');
    pick('Mastery', 'Push');
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        brutal: ['staggering', 'sundering'],
        mastery: 'Push',
      })
    );
  });

  it('offers none of it to a creature without the features', async () => {
    open({});
    fireEvent.click(await screen.findByText('Greataxe'));
    for (const name of ['Metamagic', 'Mastery', 'Brutal Strike']) {
      expect(screen.queryByRole('combobox', { name })).toBeNull();
    }
  });
});

describe('HasteAction', () => {
  const combat = (hasted?: 'attack' | 'hide' | 'used', on = 'hero') =>
    ({
      currentTokenId: 'hero',
      turn: { movementSpent: 0, dashes: 0, action: 'Magic', bonusAction: true, attacks: 0, hasted },
      marks: [{ kind: 'spell', action: 'Haste', attackerId: 'mage', targetId: on, turnEndsLeft: 1 }],
    }) as unknown as CombatState;
  const socket = {
    useFeature: vi.fn().mockResolvedValue({ ok: true, summary: 'hasted', left: 0 }),
    resolveCheck: vi.fn().mockResolvedValue({ ok: true, summary: 'hidden' }),
  };
  const show = (state: CombatState, onResult = vi.fn()) => {
    const view = render(
      <HasteAction
        socket={socket as unknown as typeof socketService}
        combat={state}
        onResult={onResult}
      />
    );
    return { ...view, onResult };
  };

  it('takes the action chosen, and rolls Hide at once', async () => {
    const { onResult } = show(combat());
    fireEvent.click(screen.getByRole('button', { name: "Take Haste's action: Attack" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('hasted', true));
    expect(socket.useFeature).toHaveBeenCalledWith('hero', 'Haste', undefined, undefined, {
      as: 'Attack',
    });
    pick('Haste', 'Hide');
    fireEvent.click(screen.getByRole('button', { name: "Take Haste's action: Hide" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('hidden', true));
    expect(socket.resolveCheck).toHaveBeenCalledWith({ tokenId: 'hero', hide: true });
  });

  it('says what is left to do, and is not there without the spell', () => {
    const { rerender, container } = show(combat('attack'));
    expect(screen.getByText('Haste: attack to make')).toBeInTheDocument();
    rerender(
      <HasteAction
        socket={socket as unknown as typeof socketService}
        combat={combat(undefined, 'ogre')}
        onResult={vi.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('TurnFeatures', () => {
  it('offers Adrenaline Rush, and Step of the Wind after a Bonus Action with Fleet Step', () => {
    const use = vi.fn().mockResolvedValue({ ok: true, summary: '', left: 1 });
    render(
      <TurnFeatures
        features={["Monk's Focus", 'Fleet Step', 'Adrenaline Rush']}
        bonusActionSpent
        use={use}
        hide={vi.fn()}
        onResult={() => {}}
      />
    );
    expect(screen.getByRole('button', { name: 'Adrenaline Rush' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Flurry of Blows' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Step of the Wind' }));
    expect(use).toHaveBeenCalledWith('Step of the Wind');
  });
});
