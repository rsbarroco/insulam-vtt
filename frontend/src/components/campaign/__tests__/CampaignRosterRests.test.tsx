/**
 * Rests from the roster's character menu: a Short Rest for whoever may roll
 * as the character, a Long Rest for the DM, and neither for a character of
 * another system.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CampaignRole, type RosterMember } from '@/types';
import { GameSystem } from '@/types/gameSystem';
import { useGameStore } from '@/stores/gameStore';

const getCampaignCharacters = vi.fn();
const assignCharacterToCampaign = vi.fn();
const rest = vi.fn();
const raiseWithLongRest = vi.fn();
const seat = { role: 'DM', userId: 'dm' };
const socket = { on: vi.fn(), off: vi.fn(), onPresenceState: vi.fn(), requestPresence: vi.fn(), rest: (...a: unknown[]) => rest(...a), raiseWithLongRest: (...a: unknown[]) => raiseWithLongRest(...a) };

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', memberships: [{ userId: 'dm', role: 'DM' }, { userId: 'p1', role: 'PLAYER' }] },
    currentMap: null,
    userRole: seat.role,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: seat.userId } }) }));
vi.mock('@/services/api', () => {
  const client = {
    getCampaignCharacters: (...a: unknown[]) => getCampaignCharacters(...a),
    assignCharacterToCampaign: (...a: unknown[]) => assignCharacterToCampaign(...a),
  };
  return { api: client, default: client };
});

vi.mock('@/components/character/dnd/LevelUpDialog', () => ({
  default: ({ character }: { character: { id: string } }) => <p>Levelling {character.id}</p>,
}));

import CampaignRoster from '../CampaignRoster';

const roster = (): RosterMember[] => [
  { userId: 'dm', userName: 'Mara', userAvatar: null, role: CampaignRole.DM, joinedAt: '2026-10-01T00:00:00.000Z', characters: [] },
  {
    userId: 'p1', userName: 'Ash', userAvatar: null, role: CampaignRole.PLAYER, joinedAt: '2026-10-01T00:00:00.000Z',
    characters: [
      { id: 'ash-other', name: 'Ash in another game', tokenImageUrl: null, gameSystem: null, userId: 'p1', hp: null },
      { id: 'ash-hero', name: "Ash's hero", tokenImageUrl: null, gameSystem: GameSystem.DND_5E, userId: 'p1', hp: { current: 7, max: 10, temp: 0 } },
    ],
  },
];

beforeEach(() => {
  getCampaignCharacters.mockReset().mockResolvedValue({ roster: roster() });
  assignCharacterToCampaign.mockReset().mockResolvedValue({});
  rest.mockReset().mockResolvedValue({ ok: true, summary: 'rested' });
  seat.role = 'DM';
  seat.userId = 'dm';
  useGameStore.getState().clearGameState();
});

const openMenu = async (name: string) => {
  render(<CampaignRoster />);
  fireEvent.contextMenu(await screen.findByText(name), { clientX: 40, clientY: 40 });
};

it('gives the DM a Long Rest to grant, and a Short Rest to spend for the player', async () => {
  await openMenu("Ash's hero");
  await userEvent.click(await screen.findByRole('button', { name: 'Long rest' }));
  await waitFor(() => expect(rest).toHaveBeenCalledWith('ash-hero', 'long'));

  fireEvent.contextMenu(screen.getByText("Ash's hero"), { clientX: 40, clientY: 40 });
  await userEvent.click(await screen.findByRole('button', { name: 'Short rest: spend a Hit Die' }));
  await waitFor(() => expect(rest).toHaveBeenCalledWith('ash-hero', 'short'));
});

it('gives a player the Short Rest of their own character, and no Long Rest', async () => {
  seat.role = 'PLAYER';
  seat.userId = 'p1';
  await openMenu("Ash's hero");
  expect(await screen.findByRole('button', { name: 'Short rest: spend a Hit Die' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Long rest' })).not.toBeInTheDocument();
});

it('opens the menu from a button, for a screen with no right click', async () => {
  seat.role = 'PLAYER';
  seat.userId = 'p1';
  render(<CampaignRoster />);
  await userEvent.click(await screen.findByRole('button', { name: "More for Ash's hero" }));
  await userEvent.click(await screen.findByRole('button', { name: 'Short rest: spend a Hit Die' }));
  await waitFor(() => expect(rest).toHaveBeenCalledWith('ash-hero', 'short'));
});

it('offers no rest to a character that is not a D&D 5e one', async () => {
  await openMenu('Ash in another game');
  expect(await screen.findByRole('button', { name: 'View Character Sheet' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /rest/i })).not.toBeInTheDocument();
});

it('offers the features used at a rest only to a sheet that has them', async () => {
  await openMenu("Ash's hero");
  await screen.findByRole('button', { name: 'Finish short rest' });
  const names = [/Sorcerous Restoration/, /Magical Cunning/, /Arcane or Natural Recovery/];
  for (const name of names) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
});

it('offers Magical Cunning to the Warlock whose sheet lists it', async () => {
  const members = roster();
  members[1].characters[1].restFeatures = ['Magical Cunning'];
  getCampaignCharacters.mockResolvedValue({ roster: members });
  await openMenu("Ash's hero");
  await userEvent.click(await screen.findByRole('button', { name: /Magical Cunning/ }));
  await waitFor(() => expect(rest).toHaveBeenCalledWith('ash-hero', 'magicalCunning'));
  fireEvent.contextMenu(screen.getByText("Ash's hero"), { clientX: 40, clientY: 40 });
  expect(screen.queryByRole('button', { name: /Sorcerous Restoration/ })).not.toBeInTheDocument();
});

it('asks the DM before a rest in the middle of a fight', async () => {
  useGameStore.setState((state) => ({ combat: { ...state.combat, active: true } }));
  await openMenu("Ash's hero");
  await userEvent.click(await screen.findByRole('button', { name: 'Long rest' }));
  expect(rest).not.toHaveBeenCalled();
  await userEvent.click(await screen.findByRole('button', { name: 'Give the rest' }));
  await waitFor(() => expect(rest).toHaveBeenCalledWith('ash-hero', 'long'));
});

it('marks a character at 0 hit points: dying, stable or dead', async () => {
  const members = roster();
  members[1].characters[1].hp = { current: 0, max: 10, temp: 0, down: 'stable' };
  getCampaignCharacters.mockResolvedValue({ roster: members });
  render(<CampaignRoster />);
  expect(await screen.findByText('Stable')).toBeInTheDocument();
});

it('offers Level up to the DM and the owner of a D&D 5e character, and to no other player', async () => {
  const { unmount } = render(<CampaignRoster />);
  await userEvent.click(await screen.findByRole('button', { name: "Level up Ash's hero" }));
  expect(await screen.findByText('Levelling ash-hero')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Level up Ash in another game' })).not.toBeInTheDocument();
  unmount();
  seat.role = 'PLAYER';
  seat.userId = 'p2';
  render(<CampaignRoster />);
  await screen.findByText("Ash's hero");
  expect(screen.queryByRole('button', { name: "Level up Ash's hero" })).not.toBeInTheDocument();
});

it('leaves the dead out of a Long Rest until the DM confirms', async () => {
  rest.mockResolvedValue({ ok: false, error: "Ash's hero is dead, and a Long Rest does not raise the dead", dead: true });
  raiseWithLongRest.mockReset().mockResolvedValue({ ok: true, summary: 'raised' });
  await openMenu("Ash's hero");
  await userEvent.click(await screen.findByRole('button', { name: 'Long rest' }));
  expect(await screen.findByText('Raise the dead?')).toBeInTheDocument();
  expect(raiseWithLongRest).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Raise from the dead' }));
  await waitFor(() => expect(raiseWithLongRest).toHaveBeenCalledWith('ash-hero'));
});

it('asks the DM before a rest at 0 Hit Points, and gives the same one on Yes', async () => {
  rest.mockResolvedValueOnce({ ok: false, error: "Ash's hero is at 0 Hit Points", atZero: true });
  await openMenu("Ash's hero");
  await userEvent.click(await screen.findByRole('button', { name: 'Long rest' }));
  expect(await screen.findByText('Rest at 0 Hit Points?')).toBeInTheDocument();
  expect(rest).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Give the rest' }));
  await waitFor(() =>
    expect(rest).toHaveBeenLastCalledWith('ash-hero', 'long', undefined, undefined, true)
  );
});
