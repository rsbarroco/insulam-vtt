/** The campaign page offers the builder to a player with no character there. */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem } from '@/types';

const getCharacters = vi.hoisted(() => vi.fn());
vi.mock('@/services/character.service', () => ({ default: { getCharacters } }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/character/NewCharacterModal', () => ({
  default: (props: { campaign: { id: string }; startGuided?: boolean }) => <div>Making one in {props.campaign.id}{props.startGuided ? ', guided' : ''}</div>,
}));

import FirstCharacterOffer from '../FirstCharacterOffer';

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FirstCharacterOffer campaign={{ id: 'camp-1', gameSystem: GameSystem.DND_5E }} />
    </QueryClientProvider>
  );
beforeEach(() => vi.clearAllMocks());

it('opens the guided builder for this campaign', async () => {
  getCharacters.mockResolvedValue([{ id: 'x', campaignId: 'another' }]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Make a character' }));
  expect(screen.getByText('Making one in camp-1, guided')).toBeInTheDocument();
});

it('is not shown to a player with a character there, and can be put away', async () => {
  getCharacters.mockResolvedValue([]);
  const { unmount } = show();
  await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(screen.queryByText(/no character in this campaign/)).not.toBeInTheDocument();
  unmount();
  getCharacters.mockResolvedValue([{ id: 'x', campaignId: 'camp-1' }]);
  show();
  await vi.waitFor(() => expect(getCharacters).toHaveBeenCalledTimes(2));
  await Promise.resolve();
  expect(screen.queryByText(/no character in this campaign/)).not.toBeInTheDocument();
});
