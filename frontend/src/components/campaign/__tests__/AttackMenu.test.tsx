import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AttackMenu from '../AttackMenu';
import type socketService from '@/services/socket';

const greataxe = {
  index: 0,
  name: 'Greataxe',
  cost: 'action' as const,
  attack: { kind: 'melee' as const, bonus: 5, reachFeet: 5, damage: '1d12+3 slashing' },
  spell: null,
  save: null,
  extras: ['cleave' as const],
};

/** Open an action's options from the list. */
const openAction = async (name: string) => fireEvent.click(await screen.findByText(name));
/** Choose the slot in a spell's options and cast it. */
const castWith = (name: string, level: number) => {
  fireEvent.click(screen.getByRole('radio', { name: `Level ${level} slot` }));
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name} with a level ${level} slot` }));
};

function renderMenu(
  listed: Record<string, unknown> = {},
  caughtBy: () => Array<{ id: string; name: string }> = () => []
) {
  const socket = {
    listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions: [greataxe], ...listed }),
    resolveAttack: vi.fn().mockResolvedValue({ ok: true, summary: 'hit; Cleave', hit: true }),
    resolveSave: vi.fn(),
    help: vi.fn().mockResolvedValue({ ok: true, summary: 'Hero helps against Ogre' }),
    ready: vi.fn().mockResolvedValue({ ok: true, summary: 'Hero readies Greataxe' }),
  };
  const onResolved = vi.fn();
  render(
    <AttackMenu
      socket={socket as unknown as typeof socketService}
      attacker={{ id: 'hero', name: 'Hero' }}
      target={{ id: 'ogre', name: 'Ogre' }}
      situation={null}
      style={{}}
      caughtBy={caughtBy}
      onAim={() => {}}
      onResolved={onResolved}
      onClose={() => {}}
    />
  );
  return { socket, onResolved };
}

describe('AttackMenu extra attacks', () => {
  it('offers Cleave under a weapon that has it, and sends it as the extra attack', async () => {
    const { socket, onResolved } = renderMenu();
    await openAction('Greataxe');
    fireEvent.click(screen.getByRole('button', { name: 'Greataxe: Cleave' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        extra: 'cleave',
      })
    );
    expect(onResolved).toHaveBeenCalledWith({ ok: true, summary: 'hit; Cleave', landed: true });
  });

  it('makes the plain attack without one', async () => {
    const { socket } = renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
      })
    );
  });

  it('takes the Help action against the creature', async () => {
    const { socket, onResolved } = renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: /Help against it/ }));
    await waitFor(() => expect(socket.help).toHaveBeenCalledWith('hero', 'ogre'));
    expect(onResolved).toHaveBeenCalledWith({
      ok: true,
      summary: 'Hero helps against Ogre',
      landed: true,
    });
  });

  it('gives a dying creature first aid, before anything else in the list', async () => {
    const onResolved = vi.fn();
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions: [greataxe] }),
      firstAid: vi.fn().mockResolvedValue({ ok: true, summary: 'Mira is Stable', success: true }),
    } as unknown as typeof socketService;
    const menuFor = (dying: boolean) => (
      <AttackMenu
        key={String(dying)}
        socket={socket}
        attacker={{ id: 'hero', name: 'Hero' }}
        target={{ id: 'mira', name: 'Mira', dying }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={onResolved}
        onClose={() => {}}
      />
    );
    const { rerender } = render(menuFor(false));
    await screen.findByRole('button', { name: 'Attack with Greataxe' });
    expect(screen.queryByRole('button', { name: /Give first aid/ })).toBeNull();
    rerender(menuFor(true));
    const row = await screen.findByRole('button', { name: /Give first aid/ });
    const attack = screen.getByRole('button', { name: 'Attack with Greataxe' });
    expect(row.compareDocumentPosition(attack) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(row);
    await waitFor(() =>
      expect(onResolved).toHaveBeenCalledWith({ ok: true, summary: 'Mira is Stable', landed: true })
    );
    expect(socket.firstAid).toHaveBeenCalledWith('hero', 'mira');
  });

  it('readies an attack for the trigger written', async () => {
    const { socket } = renderMenu();
    await openAction('Greataxe');
    fireEvent.click(screen.getByRole('button', { name: 'Ready…' }));
    fireEvent.change(screen.getByPlaceholderText('when it comes into reach'), {
      target: { value: 'when it opens the door' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ready Greataxe' }));
    await waitFor(() =>
      expect(socket.ready).toHaveBeenCalledWith('hero', 'ogre', 0, 'when it opens the door')
    );
  });

  it('shows a spent Recharge and does not make it', async () => {
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [
          {
            index: 0,
            name: 'Fire Breath (Recharge 5–6)',
            cost: 'action',
            attack: null,
            spell: null,
            save: { ability: 'dex', dc: 13, halfOnSuccess: true, damage: '6d6 fire' },
            recharge: { min: 5, ready: false },
          },
        ],
      }),
      resolveAttack: vi.fn(),
      resolveSave: vi.fn(),
      help: vi.fn(),
      ready: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'drake', name: 'Drake' }}
        target={{ id: 'hero', name: 'Hero' }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText('Not recharged')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fire Breath/ })).toBeDisabled();
  });

  it('makes a Multiattack one attack after another against the target', async () => {
    const claw = {
      index: 1,
      name: 'Claw',
      cost: 'action' as const,
      attack: { kind: 'melee' as const, bonus: 5, damage: '1d6+3' },
      spell: null,
      save: null,
    };
    const bite = {
      index: 2,
      name: 'Bite',
      cost: 'action' as const,
      attack: { kind: 'melee' as const, bonus: 5, damage: '1d8+3' },
      spell: null,
      save: null,
    };
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [
          {
            index: 0,
            name: 'Multiattack',
            cost: 'action',
            attack: null,
            spell: null,
            save: null,
            multiattack: [
              { count: 2, choices: [1] },
              { count: 1, choices: [2] },
            ],
          },
          claw,
          bite,
        ],
      }),
      resolveAttack: vi.fn().mockResolvedValue({ ok: true, summary: 'hit', hit: true }),
      resolveSave: vi.fn(),
      help: vi.fn(),
      ready: vi.fn(),
    };
    const onResolved = vi.fn();
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'wolf', name: 'Wolf' }}
        target={{ id: 'hero', name: 'Hero' }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={onResolved}
        onClose={() => {}}
      />
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Attack with Multiattack' }));
    await waitFor(() =>
      expect(onResolved).toHaveBeenCalledWith({
        ok: true,
        summary: 'hit · hit · hit',
        landed: true,
      })
    );
    expect(socket.resolveAttack.mock.calls.map(([call]) => call.action)).toEqual([1, 1, 2]);
  });

  it('makes a Legendary Action’s attack as that action, and shows its uses', async () => {
    const tentacle = {
      index: 0,
      name: 'Tentacle',
      cost: 'action' as const,
      attack: { kind: 'melee' as const, bonus: 9, damage: '2d6+5' },
      spell: null,
      save: null,
    };
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [
          tentacle,
          {
            index: 1,
            name: 'Lash',
            cost: 'legendary',
            attack: null,
            spell: null,
            save: null,
            multiattack: [{ count: 1, choices: [0] }],
            legendary: { max: 3, used: 1 },
          },
        ],
      }),
      resolveAttack: vi.fn().mockResolvedValue({ ok: true, summary: 'hit', hit: true }),
      resolveSave: vi.fn(),
      help: vi.fn(),
      ready: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'aboleth', name: 'Aboleth' }}
        target={{ id: 'hero', name: 'Hero' }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText(/Legendary, 2\/3 left/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Lash' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'aboleth',
        targetId: 'hero',
        action: 0,
        legendary: 1,
      })
    );
  });

  it('casts a stat block’s spell with no slot, and shows its uses a day', async () => {
    const { socket } = renderMenu({
      actions: [
        {
          index: 0,
          name: 'Fireball',
          cost: 'action',
          attack: null,
          spell: { level: 3, slotLevels: [], noSlot: true },
          save: { ability: 'dex', dc: 14, halfOnSuccess: true, damage: '9d6 fire', rangeFeet: 150 },
          perDay: { max: 2, left: 1 },
        },
      ],
    });
    socket.resolveSave.mockResolvedValue({ ok: true, summary: 'Fireball', targets: [] });
    expect(await screen.findByText(/1\/2 a day left/)).toBeInTheDocument();
    expect(screen.queryByText('No spell slot left')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await waitFor(() => expect(socket.resolveSave).toHaveBeenCalled());
    expect(socket.resolveSave.mock.calls[0][0]).not.toHaveProperty('slotLevel');
  });

  it('casts a healing spell on the creature with the slot chosen', async () => {
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [
          {
            index: 0,
            name: 'Cure Wounds',
            cost: 'action',
            attack: null,
            save: null,
            spell: { level: 1, slotLevels: [1, 2] },
            heal: { dice: '2d8+3', rangeFeet: 5 },
          },
        ],
      }),
      resolveAttack: vi.fn(),
      resolveSave: vi.fn(),
      heal: vi.fn().mockResolvedValue({
        ok: true,
        summary: 'Cure Wounds (level 2): Ally regains 14 Hit Points',
        healed: 14,
      }),
      help: vi.fn(),
      ready: vi.fn(),
    };
    const onResolved = vi.fn();
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'cleric', name: 'Cleric' }}
        target={{ id: 'ally', name: 'Ally' }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={onResolved}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText(/heals 2d8\+3 · touch/)).toBeInTheDocument();
    await openAction('Cure Wounds');
    castWith('Cure Wounds', 2);
    await waitFor(() =>
      expect(socket.heal).toHaveBeenCalledWith({
        casterId: 'cleric',
        targetId: 'ally',
        action: 0,
        slotLevel: 2,
      })
    );
    expect(onResolved).toHaveBeenCalledWith({
      ok: true,
      summary: 'Cure Wounds (level 2): Ally regains 14 Hit Points',
      landed: true,
    });
  });

  it('casts Bless on the creature and the others ticked within range', async () => {
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [
          {
            index: 0,
            name: 'Bless',
            cost: 'action',
            attack: null,
            save: null,
            spell: { level: 1, slotLevels: [1, 2] },
            buff: { maxTargets: 3, perSlotLevel: 1, rangeFeet: 30 },
          },
        ],
      }),
      resolveAttack: vi.fn(),
      resolveSave: vi.fn(),
      heal: vi.fn().mockResolvedValue({ ok: true, summary: 'Cleric casts Bless (level 1): Ally, Cleric: under Bless' }),
      help: vi.fn(),
      ready: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'cleric', name: 'Cleric' }}
        target={{ id: 'ally', name: 'Ally' }}
        situation={null}
        style={{}}
        // As the board answers: an Emanation leaves its caster out.
        caughtBy={() => [
          { id: 'ally', name: 'Ally' },
          { id: 'ogre', name: 'Ogre' },
        ]}
        onAim={() => {}}
        onResolved={vi.fn()}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText(/on up to 3 creatures, 1 more a slot level above · range 30 ft/)).toBeInTheDocument();
    await openAction('Bless');
    // As many as the slot chosen allows.
    expect(screen.getByText(/Also, up to 2 more/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Level 2 slot' }));
    expect(screen.getByText(/Also, up to 3 more/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bless: also Cleric' }));
    castWith('Bless', 1);
    await waitFor(() =>
      expect(socket.heal).toHaveBeenCalledWith({
        casterId: 'cleric',
        action: 0,
        targetIds: ['ally', 'cleric'],
        slotLevel: 1,
      })
    );
  });

  it('aims an area at an empty square, on the creatures it catches', async () => {
    const fireball = {
      index: 0,
      name: 'Fireball',
      cost: 'action',
      attack: null,
      spell: { level: 3, slotLevels: [3] },
      save: {
        ability: 'dex',
        dc: 14,
        halfOnSuccess: true,
        damage: '8d6 fire',
        rangeFeet: 150,
        area: { shape: 'sphere', sizeFeet: 20 },
      },
    };
    const bolt = {
      index: 1,
      name: 'Fire Bolt',
      cost: 'action',
      attack: { kind: 'ranged', bonus: 6, damage: '1d10 fire' },
      spell: { level: 0, slotLevels: [] },
      save: null,
    };
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions: [fireball, bolt] }),
      resolveAttack: vi.fn(),
      resolveSave: vi
        .fn()
        .mockResolvedValue({ ok: true, summary: 'Fireball', targets: [{ saved: false }] }),
      help: vi.fn(),
      ready: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'mage', name: 'Mage' }}
        target={{ id: '', name: 'the square 6, 2' }}
        point={{ x: 5, y: 1 }}
        situation={null}
        style={{}}
        caughtBy={() => [{ id: 'ogre', name: 'Ogre' }]}
        onAim={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />
    );
    await openAction('Fireball');
    castWith('Fireball', 3);
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'mage',
        targetIds: ['ogre'],
        action: 0,
        slotLevel: 3,
        point: { x: 5, y: 1 },
      })
    );
    expect(screen.queryByText('Fire Bolt')).toBeNull();
    expect(screen.queryByRole('button', { name: /Help against it/ })).toBeNull();
  });
});

describe('AttackMenu Cunning Strike', () => {
  const renderRogue = (cunningStrikeLimit: 1 | 2) => {
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({
        ok: true,
        actions: [greataxe],
        cunningStrike: ['trip', 'withdraw', 'daze', 'obscure'],
        cunningStrikeLimit,
      }),
      resolveAttack: vi.fn().mockResolvedValue({ ok: true, summary: 'hit', hit: true }),
      resolveSave: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'hero', name: 'Hero' }}
        target={{ id: 'ogre', name: 'Ogre' }}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />
    );
    return socket;
  };

  it('sends two effects with Improved Cunning Strike', async () => {
    const socket = renderRogue(2);
    await openAction('Greataxe');
    fireEvent.change(screen.getByLabelText('Cunning Strike'), { target: { value: 'obscure' } });
    fireEvent.change(screen.getByLabelText('Second effect'), { target: { value: 'trip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        cunning: ['obscure', 'trip'],
      })
    );
  });

  it('offers one effect without it', async () => {
    const socket = renderRogue(1);
    await openAction('Greataxe');
    fireEvent.change(screen.getByLabelText('Cunning Strike'), { target: { value: 'daze' } });
    expect(screen.queryByLabelText('Second effect')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        cunning: 'daze',
      })
    );
  });
});

describe('AttackMenu for a Paladin', () => {
  it('imbues the weapon with Sacred Weapon and asks for Radiant damage', async () => {
    const { socket } = renderMenu({ sacredWeapon: { imbued: null } });
    await openAction('Greataxe');
    fireEvent.click(screen.getByLabelText('Sacred Weapon'));
    fireEvent.click(screen.getByLabelText('Radiant damage'));
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        sacredWeapon: true,
        radiant: true,
      })
    );
  });

  it('offers Radiant damage for the weapon already imbued', async () => {
    const { socket } = renderMenu({ sacredWeapon: { imbued: 'Greataxe' } });
    await openAction('Greataxe');
    fireEvent.click(screen.getByLabelText('Radiant damage'));
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Greataxe' }));
    await waitFor(() =>
      expect(socket.resolveAttack).toHaveBeenCalledWith({
        attackerId: 'hero',
        targetId: 'ogre',
        action: 0,
        radiant: true,
      })
    );
  });

  it('aims Abjure Foes at the creature and the others ticked, up to its count', async () => {
    const abjure = {
      index: 1,
      name: 'Abjure Foes',
      cost: 'action' as const,
      attack: null,
      spell: null,
      save: { ability: 'wis' as const, dc: 14, halfOnSuccess: false, damage: '', rangeFeet: 60, maxTargets: 2 },
    };
    const { socket } = renderMenu({ actions: [greataxe, abjure] }, () => [
      { id: 'ogre', name: 'Ogre' },
      { id: 'goblin', name: 'Goblin' },
      { id: 'wolf', name: 'Wolf' },
    ]);
    socket.resolveSave.mockResolvedValue({ ok: true, summary: 'abjured', targets: [] });
    await openAction('Abjure Foes');
    fireEvent.click(screen.getByLabelText('Abjure Foes: also Goblin'));
    expect(screen.getByLabelText('Abjure Foes: also Wolf')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Use Abjure Foes' }));
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'hero',
        targetIds: ['ogre', 'goblin'],
        action: 1,
      })
    );
  });
});

describe('AttackMenu spell conditions', () => {
  it('sends the condition chosen for Blindness/Deafness', async () => {
    const { socket } = renderMenu({
      actions: [
        {
          index: 0,
          name: 'Blindness/Deafness',
          cost: 'action',
          attack: null,
          spell: { level: 2, slotLevels: [], noSlot: true },
          save: { ability: 'con', dc: 14, halfOnSuccess: false, damage: '', rangeFeet: 120, chooseCondition: ['Blinded', 'Deafened'] },
        },
      ],
    });
    socket.resolveSave.mockResolvedValue({ ok: true, summary: 'Ogre has the Deafened condition', targets: [] });
    await openAction('Blindness/Deafness');
    fireEvent.change(screen.getByLabelText('Blindness/Deafness: condition'), { target: { value: 'Deafened' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Blindness/Deafness' }));
    await waitFor(() => expect(socket.resolveSave).toHaveBeenCalled());
    expect(socket.resolveSave.mock.calls[0][0]).toMatchObject({ targetIds: ['ogre'], condition: 'Deafened' });
  });

  it('lets Hold Person choose one more creature for each slot level above its own', async () => {
    renderMenu(
      {
        actions: [
          {
            index: 0,
            name: 'Hold Person',
            cost: 'action',
            attack: null,
            spell: { level: 2, slotLevels: [2, 3, 4] },
            save: { ability: 'wis', dc: 14, halfOnSuccess: false, damage: '', rangeFeet: 60, maxTargets: 1, conditions: ['Paralyzed'], targetsPerSlot: true },
          },
        ],
      },
      () => [
        { id: 'bandit', name: 'Bandit' },
        { id: 'guard', name: 'Guard' },
      ]
    );
    await openAction('Hold Person');
    expect(screen.queryByText(/Also, up to/)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Level 4 slot' }));
    expect(screen.getByText(/Also, up to 2 more/)).toBeInTheDocument();
  });
});

describe('AttackMenu spell areas', () => {
  const renderZones = (point?: { x: number; y: number }) => {
    const spikes = {
      index: 0,
      name: 'Spike Growth',
      cost: 'action',
      attack: null,
      spell: { level: 2, slotLevels: [2] },
      save: null,
      zone: { shape: 'sphere', sizeFeet: 20, castSave: false, rangeFeet: 150 },
    };
    const guardians = {
      index: 1,
      name: 'Spirit Guardians',
      cost: 'action',
      attack: null,
      spell: { level: 3, slotLevels: [3] },
      save: { ability: 'wis', dc: 15, halfOnSuccess: true, damage: '3d8 radiant', rangeFeet: 0, area: { shape: 'emanation', sizeFeet: 15 } },
      zone: { shape: 'emanation', sizeFeet: 15, castSave: false, rangeFeet: 0, spares: true, follows: true },
    };
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions: [spikes, guardians] }),
      resolveAttack: vi.fn(),
      resolveSave: vi.fn().mockResolvedValue({ ok: true, summary: 'cast', targets: [] }),
      help: vi.fn(),
      ready: vi.fn(),
    };
    render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'hero', name: 'Hero' }}
        target={{ id: 'ogre', name: 'Ogre' }}
        {...(point ? { point } : {})}
        situation={null}
        style={{}}
        caughtBy={() => [{ id: 'ally', name: 'Ally' }]}
        onAim={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />
    );
    return socket;
  };

  it('casts a spell that leaves an area at the square, with nobody to save', async () => {
    const socket = renderZones({ x: 12, y: 5 });
    await openAction('Spike Growth');
    castWith('Spike Growth', 2);
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'hero',
        targetIds: [],
        action: 0,
        slotLevel: 2,
        point: { x: 12, y: 5 },
      })
    );
    // Spirit Guardians is round its caster, not aimed at a square.
    expect(screen.queryByText('Spirit Guardians')).toBeNull();
  });

  it('casts Spirit Guardians round its caster, sparing the creatures ticked', async () => {
    const socket = renderZones();
    await openAction('Spirit Guardians');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Spirit Guardians: spare Ally' }));
    castWith('Spirit Guardians', 3);
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'hero',
        targetIds: [],
        action: 1,
        slotLevel: 3,
        zone: { spared: ['ally'] },
      })
    );
  });
});

describe('AttackMenu walls', () => {
  const fire = {
    index: 0,
    name: 'Wall of Fire',
    cost: 'action',
    attack: null,
    spell: { level: 4, slotLevels: [4] },
    save: { ability: 'dex', dc: 15, halfOnSuccess: true, damage: '5d8 fire', rangeFeet: 120 },
    zone: { shape: 'wall', sizeFeet: 60, castSave: true, rangeFeet: 120, wall: { lineFeet: 60, ringFeet: 20, hotSide: true } },
  };
  const renderWall = (point: { x: number; y: number }) => {
    const socket = {
      listCombatActions: vi.fn().mockResolvedValue({ ok: true, actions: [fire] }),
      resolveAttack: vi.fn(),
      resolveSave: vi.fn().mockResolvedValue({ ok: true, summary: 'cast', targets: [] }),
      help: vi.fn(),
      ready: vi.fn(),
    };
    const onResolved = vi.fn();
    const onClose = vi.fn();
    const view = render(
      <AttackMenu
        socket={socket as unknown as typeof socketService}
        attacker={{ id: 'wizard', name: 'Wizard' }}
        target={{ id: '', name: 'the square' }}
        point={point}
        situation={null}
        style={{}}
        caughtBy={() => []}
        onAim={() => {}}
        onResolved={onResolved}
        onClose={onClose}
      />
    );
    return { socket, onResolved, onClose, view };
  };

  it('starts a line on one square and casts it from the square where it ends, with its burning side', async () => {
    const first = renderWall({ x: 10, y: 3 });
    await openAction('Wall of Fire');
    fireEvent.click(screen.getByRole('button', { name: 'Start here' }));
    // The menu lies over the board, so it gets out of the way of the far end.
    expect(first.onClose).toHaveBeenCalled();
    first.view.unmount();

    const { socket } = renderWall({ x: 10, y: 8 });
    await openAction('Wall of Fire');
    expect(screen.getByText('From square (10, 3) to here (30 ft)')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Wall of Fire: burning side' }), { target: { value: 'west' } });
    castWith('Wall of Fire', 4);
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'wizard',
        targetIds: [],
        action: 0,
        slotLevel: 4,
        point: { x: 10, y: 3 },
        zone: { wall: { to: { x: 10, y: 8 }, side: 'west' } },
      })
    );
  });

  it('rings the square the menu is open on', async () => {
    const { socket } = renderWall({ x: 5, y: 5 });
    await openAction('Wall of Fire');
    fireEvent.change(screen.getByRole('combobox', { name: 'Wall of Fire: shape' }), { target: { value: 'ring' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Wall of Fire: radius' }), { target: { value: '10' } });
    castWith('Wall of Fire', 4);
    await waitFor(() =>
      expect(socket.resolveSave).toHaveBeenCalledWith({
        sourceId: 'wizard',
        targetIds: [],
        action: 0,
        slotLevel: 4,
        point: { x: 5, y: 5 },
        zone: { wall: { radiusFeet: 10, side: 'inside' } },
      })
    );
  });
});
