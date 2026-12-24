/**
 * Placing creatures from the library: beside one another, near what the DM is
 * looking at, and unseen by the players when the DM asks for it.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import CreatureLibrary from '../CreatureLibrary';

vi.mock('@/contexts/CampaignContext', () => {
  const value = {
    campaign: { id: 'campaign-1', gameSystem: null },
    currentMap: { id: 'map-a', width: 20, height: 20, gridSize: 50, tokens: [] },
  };
  return { useCampaign: () => value };
});
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const api = vi.hoisted(() => ({
  listCreatures: vi.fn(),
  getSeedStatus: vi.fn(),
  listCreatureFavorites: vi.fn(),
  addToken: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

beforeEach(() => {
  useGameStore.getState().setTokens([]);
  api.listCreatures.mockResolvedValue({
    creatures: [
      {
        id: 'c1',
        name: 'Goblin',
        source: 'srd',
        challengeRating: '1/4',
        imageUrl: null,
        statBlock: {
          ac: 12,
          hp: { average: 7 },
          speed: '30 ft.',
          abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        },
        size: { width: 1, height: 1 },
        disposition: 'hostile',
        displayMode: 'pog',
      },
    ],
    total: 1,
  });
  api.getSeedStatus.mockResolvedValue({ srdCount: 1 });
  api.listCreatureFavorites.mockResolvedValue({ favoriteIds: [], creatures: [] });
  let next = 0;
  api.addToken.mockImplementation(async (_c: string, _m: string, body: Partial<Token>) => ({
    token: { ...body, id: `t${next++}` },
  }));
});

it('places a creature hidden when asked, and the next one beside it', async () => {
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await userEvent.click(await screen.findByText('Goblin'));
  const place = () => screen.getByRole('button', { name: /Place on Map/ });
  await userEvent.click(place());
  await waitFor(() => expect(api.addToken).toHaveBeenCalledTimes(1));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Place hidden from players' }));
  await waitFor(() => expect(place()).toBeEnabled());
  await userEvent.click(place());
  await waitFor(() => expect(api.addToken).toHaveBeenCalledTimes(2));
  const [first, second] = api.addToken.mock.calls.map((call) => call[2] as Token);
  expect([first.visible, second.visible]).toEqual([true, false]);
  expect(second.position).not.toEqual(first.position);
});
