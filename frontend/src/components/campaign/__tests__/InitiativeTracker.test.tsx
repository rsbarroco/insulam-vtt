/**
 * What the initiative tracker calls a combatant a player was sent nameless.
 *
 * A player receives an obscured token, and its combatant entry, with the name
 * blanked. The rows already call such an entry an unknown creature; the
 * active-turn banner printed the blank name raw, so it read "'s turn".
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ role: 'PLAYER' }));
const emitInitiativeReorder = vi.hoisted(() => vi.fn());
const rollFor = vi.hoisted(() => vi.fn());

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' } }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }),
}));

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeReorder, emitInitiativeRoll: rollFor }, isConnected: true }),
}));

const token = (id: string, name: string): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: name === '',
});

const entry = (tokenId: string, name: string, initiative: number): CombatantEntry => ({
  tokenId, mapId: 'map-1', name, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null,
});

beforeEach(() => {
  seat.role = 'PLAYER';
  emitInitiativeReorder.mockReset();
  useGameStore.getState().setTokens([token('v', ''), token('h', 'Hero')]);
});

describe('the active-turn banner', () => {
  it('calls a nameless current combatant an unknown creature, as the rows do', () => {
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'v',
      combatants: [entry('v', '', 18), entry('h', 'Hero', 12)],
    });

    render(<InitiativeTracker />);

    expect(screen.getByText("Unknown creature's turn")).toBeInTheDocument();
  });

  it('names a known current combatant', () => {
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'h',
      combatants: [entry('v', '', 18), entry('h', 'Hero', 12)],
    });

    render(<InitiativeTracker />);

    expect(screen.getByText("Hero's turn")).toBeInTheDocument();
  });
});

describe('a combatant at 0 hit points', () => {
  const track = (combatant: Partial<CombatantEntry>) => {
    seat.role = 'DM';
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'g',
      combatants: [{ ...entry('h', 'Hero', 18), ...combatant }, { ...entry('g', 'Goblin', 12), hp: { current: 7, max: 7, temp: 0 } }],
    });
    render(<InitiativeTracker />);
  };

  it('is dead when it has no sheet', () => {
    track({ hp: { current: 0, max: 7, temp: 0 } });
    expect(screen.getAllByText('Dead')).toHaveLength(1);
  });

  it.each([['dying', 'Dying'], ['stable', 'Stable'], ['dead', 'Dead']] as const)('is %s by its sheet’s death saves', (down, label) => {
    useGameStore.getState().setTokens([{ ...token('h', 'Hero'), characterId: 'c1' }, token('g', 'Goblin')]);
    useGameStore.getState().setCharacterHp('c1', { current: 0, max: 30, temp: 0, down });
    track({ hp: { current: 0, max: 30, temp: 0 } });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText('HP 0/30')).toBeInTheDocument();
  });

  it('is not marked once it is back up', () => {
    useGameStore.getState().setTokens([{ ...token('h', 'Hero'), characterId: 'c1' }]);
    useGameStore.getState().setCharacterHp('c1', { current: 1, max: 30, temp: 0 });
    track({ hp: { current: 0, max: 30, temp: 0 } });
    expect(screen.queryByText(/Dying|Stable|Dead/)).not.toBeInTheDocument();
    expect(screen.getByText('HP 1/30')).toBeInTheDocument();
  });
});

describe('a combatant that took the Dodge action', () => {
  it('is marked as dodging, and the others are not', () => {
    seat.role = 'DM';
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'g', dodging: ['h'],
      combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12)],
    });
    render(<InitiativeTracker />);
    expect(screen.getAllByText('Dodging')).toHaveLength(1);
  });
});

describe('a combatant a weapon mastery marked', () => {
  it('says what it carries', () => {
    seat.role = 'DM';
    useGameStore.getState().setCombatState({
      active: true, round: 1, currentTokenId: 'g',
      marks: [
        { kind: 'sap', attackerId: 'h', targetId: 'g', turnEndsLeft: 1 },
        { kind: 'slow', attackerId: 'h', targetId: 'g', turnEndsLeft: 1 },
      ],
      combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12)],
    });
    render(<InitiativeTracker />);
    expect(screen.getByText('Sapped · Slowed')).toBeInTheDocument();
  });
});

describe('a player before the fight', () => {
  it('is offered the roll of their own creature until it has its number', () => {
    useGameStore.getState().setTokens([{ ...token('h', 'Hero'), controlledBy: 'alice' }, token('g', 'Goblin')]);
    const order = (initiative: number | null) => ({
      active: false, round: 0, currentTokenId: null,
      combatants: [{ ...entry('h', 'Hero', 0), initiative }, { ...entry('g', 'Goblin', 0), initiative: null }],
    });
    useGameStore.getState().setCombatState(order(null));
    render(<InitiativeTracker />);
    expect(screen.getAllByTitle('Roll your initiative')).toHaveLength(1);
    act(() => useGameStore.getState().setCombatState(order(14)));
    expect(screen.queryByTitle('Roll your initiative')).toBeNull();
  });
});

describe('rolling for many at once', () => {
  it('rolls for every combatant without a roll that no other member plays', () => {
    seat.role = 'DM';
    rollFor.mockReset();
    useGameStore.getState().setTokens([
      token('g', 'Goblin'), token('o', 'Ogre'), token('r', 'Rolled'),
      { ...token('m', 'Mine'), controlledBy: 'alice' }, { ...token('p', 'Bobs'), controlledBy: 'bob' },
    ]);
    const unrolled = (id: string, name: string) => ({ ...entry(id, name, 0), initiative: null });
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [entry('r', 'Rolled', 9), unrolled('g', 'Goblin'), unrolled('o', 'Ogre'), unrolled('m', 'Mine'), unrolled('p', 'Bobs')],
    });
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative for 3 creatures' }));
    expect(rollFor.mock.calls.map(([sent]) => sent.tokenId)).toEqual(['g', 'o', 'm']);
  });
});

describe('the tracker from the keyboard', () => {
  const threeReady = () => useGameStore.getState().setCombatState({
    active: false, round: 0, currentTokenId: null,
    combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12), entry('o', 'Ogre', 6)],
  });

  it('opens Add Combatant as a dialog named for it', () => {
    seat.role = 'DM';
    threeReady();
    render(<InitiativeTracker />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Combatant' }));

    expect(screen.getByRole('dialog', { name: 'Add Combatant' })).toBeInTheDocument();
  });

  // Each choice held a picture whose alt text repeated the name beside it,
  // so it was read as "Orc Orc npc".
  it('names each token in Add Combatant once', () => {
    seat.role = 'DM';
    threeReady();
    useGameStore.getState().setTokens([{ ...token('orc', 'Orc'), imageUrl: '/api/assets/tokens/orc' }]);
    render(<InitiativeTracker />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Combatant' }));

    expect(within(screen.getByRole('dialog', { name: 'Add Combatant' })).getByRole('button', { name: 'Orc npc' })).toBeInTheDocument();
  });

  it('lets the DM edit a value from a button that says what it holds', () => {
    seat.role = 'DM';
    threeReady();
    render(<InitiativeTracker />);

    fireEvent.click(screen.getByRole('button', { name: 'Initiative for Goblin: 12. Edit' }));

    expect(screen.getByRole('spinbutton', { name: 'Initiative for Goblin' })).toHaveValue(12);
  });

  it('moves a combatant one place down with the arrow key, and says where it went', () => {
    seat.role = 'DM';
    threeReady();
    render(<InitiativeTracker />);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Hero' }), { key: 'ArrowDown' });

    expect(emitInitiativeReorder).toHaveBeenCalledWith({ orderedTokenIds: ['g', 'h', 'o'] });
    expect(screen.getByRole('status')).toHaveTextContent('Hero moved to 2 of 3');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Hero' }));
    expect(useGameStore.getState().combat.combatants.map((c) => c.tokenId)).toEqual(['g', 'h', 'o']);
  });

  // The map listens for the arrow keys on the window to nudge selected walls,
  // so a move from the grip moved them too.
  it('keeps the arrow key from reaching the map', () => {
    seat.role = 'DM';
    threeReady();
    render(<InitiativeTracker />);
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Move Hero' }), { key: 'ArrowDown' });
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it('moves a combatant up, and goes no further than the top', () => {
    seat.role = 'DM';
    threeReady();
    render(<InitiativeTracker />);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Hero' }), { key: 'ArrowUp' });
    expect(emitInitiativeReorder).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Ogre' }), { key: 'ArrowUp' });
    expect(emitInitiativeReorder).toHaveBeenCalledWith({ orderedTokenIds: ['h', 'o', 'g'] });
  });

  it('gives a player no way to reorder, and no button on the values', () => {
    threeReady();
    render(<InitiativeTracker />);

    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Initiative for / })).toBeNull();
    expect(within(document.body).getByText('18')).toBeInTheDocument();
  });
});
