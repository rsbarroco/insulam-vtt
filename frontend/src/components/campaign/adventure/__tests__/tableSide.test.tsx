/** What the players see of a scene, the offers of the sample and its characters, and the wording of a challenge. */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReadyCharacter } from '@/types/adventure';

const api = vi.hoisted(() => ({
  getAdventureTable: vi.fn(),
  listAdventures: vi.fn(),
  addSampleAdventure: vi.fn(),
  takeReadyCharacter: vi.fn(),
}));
const getMaps = vi.hoisted(() => vi.fn());
const campaignMaps = vi.hoisted(() => ({ list: [] as { id: string }[] }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/services/map.service', () => ({ default: { getMaps } }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: null, joinedEpoch: 0 }),
}));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'camp', maps: campaignMaps.list } }),
}));

import { challengeRoll, challengeText, rollChoice, rollOf } from '../challengeText';
import ReadyCharacters from '../ReadyCharacters';
import SampleAdventureOffer from '../SampleAdventureOffer';
import SceneBanner from '../SceneBanner';

const show = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

const table = (text: string | null) => ({
  text,
  objectives: [
    { id: 'a', text: 'Cross the bridge', done: true },
    { id: 'b', text: 'Find the bell', done: false },
  ],
  characters: [],
});

it('opens with the text, folds to a count, and stays folded over a reload', async () => {
  api.getAdventureTable.mockResolvedValue(table('A bell rings.'));
  const first = show(<SceneBanner />);
  expect(await screen.findByText('A bell rings.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Fold the scene away' }));
  expect(screen.getByRole('button', { name: 'Objectives 1/2' })).toBeInTheDocument();
  first.unmount();

  const second = show(<SceneBanner />);
  await userEvent.click(await screen.findByRole('button', { name: 'Objectives 1/2' }));
  expect(screen.getByText('A bell rings.')).toBeInTheDocument();
  second.unmount();

  api.getAdventureTable.mockResolvedValue(table('The bell falls silent.'));
  show(<SceneBanner />);
  expect(await screen.findByText('The bell falls silent.')).toBeInTheDocument();
});

it('offers the sample to a campaign with no map and no adventure only', async () => {
  api.listAdventures.mockResolvedValue([]);
  getMaps.mockResolvedValue([]);
  api.addSampleAdventure.mockResolvedValue({ id: 'adv' });
  const onAdded = vi.fn();
  const first = show(<SampleAdventureOffer campaignId="camp" onAdded={onAdded} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Add the sample adventure' }));
  expect(api.addSampleAdventure).toHaveBeenCalledWith('camp');
  await vi.waitFor(() => expect(onAdded).toHaveBeenCalled());
  first.unmount();

  getMaps.mockResolvedValue([{ id: 'map' }]);
  show(<SampleAdventureOffer campaignId="camp" onAdded={onAdded} />);
  await vi.waitFor(() => expect(getMaps).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: 'Add the sample adventure' })).toBeNull();
});

it('takes the offer back once a map is made on the page', async () => {
  api.listAdventures.mockResolvedValue([]);
  getMaps.mockResolvedValue([]);
  const client = new QueryClient();
  const page = () => (
    <QueryClientProvider client={client}>
      <SampleAdventureOffer campaignId="camp" onAdded={vi.fn()} />
    </QueryClientProvider>
  );
  const view = render(page());
  await screen.findByRole('button', { name: 'Add the sample adventure' });
  campaignMaps.list = [{ id: 'map' }];
  view.rerender(page());
  campaignMaps.list = [];
  expect(screen.queryByRole('button', { name: 'Add the sample adventure' })).toBeNull();
});

it('lets a player take a ready character, and says when another was faster', async () => {
  const ready: ReadyCharacter = {
    adventureId: 'adv',
    index: 2,
    name: 'Ione Vale',
    about: 'Heals.',
    species: 'Human',
    background: 'Acolyte',
    classes: ['Cleric'],
    level: 3,
    figure: null,
  };
  const onTaken = vi.fn();
  show(
    <ReadyCharacters campaignId="camp" characters={[ready]} onClose={vi.fn()} onTaken={onTaken} />
  );
  api.takeReadyCharacter.mockRejectedValueOnce(new Error('taken'));
  await userEvent.click(screen.getByRole('button', { name: 'Play Ione' }));
  expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  api.takeReadyCharacter.mockResolvedValue({ character: { name: 'Ione Vale' } });
  await userEvent.click(screen.getByRole('button', { name: 'Play Ione' }));
  expect(api.takeReadyCharacter).toHaveBeenCalledWith('camp', 'adv', 2);
  expect(onTaken).toHaveBeenCalledWith('Ione Vale');
});

it('names a roll, sends it, and reads it back from the list', () => {
  const save = { kind: 'save', ability: 'dex' } as const;
  const skill = { kind: 'check', skill: 'perception' } as const;
  const plain = { kind: 'check', ability: 'str' } as const;
  expect(challengeText({ ...save, dc: 14 })).toBe('Dexterity saving throw, DC 14');
  expect(challengeText({ ...skill, dc: 12 })).toBe('Wisdom (Perception) check, DC 12');
  expect(challengeText({ ...plain, dc: 10 })).toBe('Strength check, DC 10');
  expect(challengeRoll({ ...save, dc: 14 })).toEqual({ save: 'dex', dc: 14 });
  expect(challengeRoll({ ...skill, dc: 12 })).toEqual({ skill: 'perception', dc: 12 });
  for (const roll of [save, skill, plain]) expect(rollOf(rollChoice(roll))).toEqual(roll);
  expect(rollOf('save:luck')).toBeNull();
});
