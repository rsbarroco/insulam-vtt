/** The DM's panel: going to a scene, ordering, calling rolls, resting. */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, type Token } from '@/types';
import type { Adventure, AdventureScene } from '@/types/adventure';
import { useGameStore } from '@/stores/gameStore';

const api = vi.hoisted(() => ({
  listAdventures: vi.fn(),
  goToScene: vi.fn(),
  startSceneFight: vi.fn(),
  updateAdventure: vi.fn(),
  updateScene: vi.fn(),
  addSampleAdventure: vi.fn(),
  createAdventure: vi.fn(),
  importAdventure: vi.fn(),
}));
const socket = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  rest: vi.fn(),
  resolveCheck: vi.fn(),
}));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/services/map.service', () => ({ default: { getMaps: vi.fn().mockResolvedValue([]) } }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket, joinedEpoch: 0 }),
}));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'camp', gameSystem: GameSystem.DND_5E },
    currentMap: { id: 'map-1' },
  }),
}));

import AdventurePanel from '../AdventurePanel';

const scene = (n: number, extra: Partial<AdventureScene> = {}): AdventureScene => ({
  id: `scene-${n}`,
  name: `Scene ${n}`,
  mapId: `map-${n}`,
  map: { id: `map-${n}`, name: `Map ${n}`, width: 10, height: 10 },
  readAloud: `Text ${n}`,
  notes: `Notes ${n}`,
  entry: [],
  objectives: [],
  challenges: [],
  monsters: [],
  ...extra,
});
const adventure = (extra: Partial<Adventure> = {}): Adventure => ({
  id: 'adv',
  name: 'The test',
  description: '',
  currentSceneId: 'scene-1',
  textShown: true,
  scenes: [
    scene(1, {
      challenges: [
        { id: 'c', name: 'Climb', kind: 'check', skill: 'athletics', dc: 13, note: 'Or fall.' },
      ],
    }),
    scene(2),
  ],
  party: [
    { characterId: 'ch-1', name: 'Hedda', ownerName: 'Ann', travels: true },
    { characterId: 'ch-2', name: 'Pip', ownerName: 'Dora', travels: true },
  ],
  characters: [],
  ...extra,
});
const token = (id: string, name: string, characterId: string, controlledBy: string) =>
  ({
    id,
    name,
    characterId,
    controlledBy,
    type: 'CHARACTER',
    position: { x: 0, y: 0 },
    conditions: [],
  }) as unknown as Token;

const show = (adventures = [adventure()]) => {
  api.listAdventures.mockResolvedValue(adventures);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdventurePanel isOpen onClose={onClose} />
    </QueryClientProvider>
  );
};
const onClose = vi.fn();
const refusal = { isAxiosError: true, response: { data: { code: 'FIGHT_RUNNING' } } };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useGameStore.getState().clearGameState();
  useGameStore
    .getState()
    .setTokens([token('t-1', 'Hedda', 'ch-1', 'ann'), token('t-2', 'Pip', 'ch-2', 'dm')]);
});

it('goes to a scene with one press, with or without the text', async () => {
  show();
  api.goToScene.mockResolvedValue(adventure({ currentSceneId: 'scene-2' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Go' }));
  expect(api.goToScene).toHaveBeenCalledWith('camp', 'adv', 'scene-2', {
    showText: true,
    endFight: false,
  });
  await userEvent.click(screen.getByRole('checkbox', { name: /Show the players the text/ }));
  await userEvent.click(screen.getAllByRole('button', { name: 'Go' })[0]);
  expect(api.goToScene).toHaveBeenLastCalledWith(
    'camp',
    'adv',
    expect.any(String),
    expect.objectContaining({ showText: false })
  );
});

it('asks before it ends a running fight', async () => {
  show();
  api.goToScene.mockRejectedValueOnce(refusal).mockResolvedValue(adventure());
  await userEvent.click(await screen.findByRole('button', { name: 'Go' }));
  expect(await screen.findByText('A fight is under way')).toBeInTheDocument();
  expect(showToast).not.toHaveBeenCalled();
  expect(api.goToScene).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'End the fight and go' }));
  expect(api.goToScene).toHaveBeenLastCalledWith(
    'camp',
    'adv',
    'scene-2',
    expect.objectContaining({ endFight: true })
  );
});

it('moves a scene down the list', async () => {
  show();
  api.updateAdventure.mockResolvedValue(adventure());
  await userEvent.click(await screen.findByRole('button', { name: 'Move Scene 1 down' }));
  expect(api.updateAdventure).toHaveBeenCalledWith('camp', 'adv', {
    order: ['scene-2', 'scene-1'],
  });
  expect(screen.getByRole('button', { name: 'Move Scene 1 up' })).toBeDisabled();
});

it("asks a player's screen for a challenge and rolls the DM's own at once", async () => {
  show();
  socket.resolveCheck
    .mockResolvedValueOnce({ ok: true, success: true, summary: 'Hedda climbs' })
    .mockResolvedValueOnce({ ok: false, error: 'Pip rolls no more' });
  const group = await screen.findByRole('group', { name: 'Ask for: Climb' });
  await userEvent.click(within(group).getByRole('button', { name: 'Everyone' }));
  expect(socket.resolveCheck.mock.calls.map(([check]) => check)).toEqual([
    { tokenId: 't-1', skill: 'athletics', dc: 13, ask: true },
    { tokenId: 't-2', skill: 'athletics', dc: 13 },
  ]);
  expect(await screen.findByText('Hedda climbs')).toBeInTheDocument();
  expect(screen.getByText('Pip rolls no more')).toBeInTheDocument();
});

it('gives the party a Long Rest, but not the dead', async () => {
  useGameStore.getState().setCharacterHp('ch-1', { current: 0, max: 30, temp: 0, down: 'dead' });
  socket.rest.mockResolvedValue({ ok: true, summary: 'Pip finishes a Long Rest' });
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Long Rest for the party' }));
  await waitFor(() => expect(showToast).toHaveBeenCalled());
  expect(socket.rest.mock.calls).toEqual([['ch-2', 'long']]);
  expect(showToast).toHaveBeenCalledWith('Hedda is dead. Pip finishes a Long Rest', 'success');
});

it('names who is at 0 Hit Points and gets no rest', async () => {
  socket.rest
    .mockResolvedValueOnce({ ok: false, error: 'Hedda is at 0 Hit Points', atZero: true })
    .mockResolvedValueOnce({ ok: true, summary: 'Pip finishes a Long Rest' });
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Long Rest for the party' }));
  await waitFor(() => expect(showToast).toHaveBeenCalled());
  expect(showToast).toHaveBeenCalledWith(
    'Hedda is at 0 Hit Points. Pip finishes a Long Rest. To give one all the same, use its menu in the roster',
    'success'
  );
});

it('leads back to the list, and to a second adventure, from the only one', async () => {
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'All adventures' }));
  api.createAdventure.mockResolvedValue(adventure({ id: 'new', name: 'Another', scenes: [] }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Name of a new adventure' }), 'Another');
  await userEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(api.createAdventure).toHaveBeenCalledWith('camp', 'Another');
  expect(await screen.findByRole('heading', { name: 'Another' })).toBeInTheDocument();
});

it('starts the fight and closes, or says why not', async () => {
  show();
  api.startSceneFight.mockResolvedValue({ added: 5 });
  await userEvent.click(await screen.findByRole('button', { name: 'Start the fight here' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('5 in the tracker'), 'success');
});
