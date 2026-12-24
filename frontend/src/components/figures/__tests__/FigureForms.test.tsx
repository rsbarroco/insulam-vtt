/** The DM's forms: a figure given in the token editor is saved on that token, in a template with the form. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ROUND_MARKER } from '@/figures/standIn';
import { suggestMonster } from '@/figures/suggestMonster';
import type { Figure } from '@/figures/types';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type Token, type TokenTemplate } from '@/types';

const picture: Figure = {
  kind: 'picture',
  front: '/api/assets/tokens/a',
  scale: 1,
  footX: 0.5,
  footY: 1,
};
const api = vi.hoisted(() => ({
  updateToken: vi.fn(),
  listAssets: vi.fn(),
  listTokenTemplates: vi.fn(),
  listCampaigns: vi.fn(),
  createTokenTemplate: vi.fn(),
  updateTokenTemplate: vi.fn(),
  storedAssetSrc: (address: string) => address,
}));
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', gameSystem: 'DND_5E', memberships: [] },
    currentMap: { id: 'm1', feetPerSquare: 5 },
  }),
}));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../FigureDialog', () => ({
  default: (props: { note?: string; onSave(figure: Figure): Promise<void>; onClose(): void }) => (
    <div role="dialog" aria-label="Figure">
      <p>{props.note}</p>
      <button onClick={() => void props.onSave(picture).then(props.onClose)}>Save it</button>
    </div>
  ),
}));

import NpcQuickEditor from '@/components/campaign/NpcQuickEditor';
import TokenTemplateLibrary from '@/components/campaign/TokenTemplateLibrary';

const goblin = {
  id: 'goblin',
  name: 'Goblin',
  characterId: null,
  imageUrl: '',
  position: { x: 0, y: 0 },
  size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN,
  visible: true,
  controlledBy: null,
  rotation: 0,
  conditions: [],
  metadata: {},
  type: TokenType.NPC,
  disposition: null,
  hp: null,
  showHpBar: false,
  notes: '',
  initiative: null,
  obscured: false,
} as unknown as Token;

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.getState().clearGameState();
  api.listAssets.mockResolvedValue({ assets: [], pagination: {} });
  api.listCampaigns.mockResolvedValue({ campaigns: [] });
  api.updateToken.mockImplementation(
    async (_c: string, _m: string, _t: string, change: Partial<Token>) => ({
      token: { ...goblin, ...change },
    })
  );
});

const edit = (token: Token) => {
  useGameStore.getState().setTokens([token]);
  render(
    <NpcQuickEditor
      token={token}
      campaignId="c1"
      mapId="m1"
      onClose={vi.fn()}
      onTokenUpdate={vi.fn()}
    />
  );
};

it('saves a figure on the token from its editor', async () => {
  edit(goblin);
  fireEvent.click(screen.getByRole('button', { name: 'Give it a figure' }));
  fireEvent.click(await screen.findByText('Save it'));
  await waitFor(() =>
    expect(api.updateToken).toHaveBeenCalledWith('c1', 'm1', 'goblin', { figure: picture })
  );
  expect(screen.queryByText(/This changes this token only/)).toBeNull();
});

it('says that a character token’s own figure is the character’s', async () => {
  edit({ ...goblin, characterId: 'ch1', type: TokenType.PLAYER });
  fireEvent.click(screen.getByRole('button', { name: 'Give it a figure' }));
  expect(await screen.findByText(/This changes this token only/)).toBeInTheDocument();
});

it('keeps a figure with a new template, and sends it on an edit only when changed', async () => {
  const stored = {
    id: 't1',
    name: 'Chest',
    imageUrl: null,
    figure: picture,
    type: TokenType.OBJECT,
    disposition: null,
    displayMode: 'pog',
    size: { width: 1, height: 1 },
    notes: null,
    hp: null,
    showHpBar: false,
    statBlock: null,
    campaignId: 'c1',
  } as unknown as TokenTemplate;
  api.listTokenTemplates.mockResolvedValue({
    templates: [stored],
    total: 1,
    limit: 100,
    offset: 0,
  });
  api.createTokenTemplate.mockResolvedValue({ ...stored, id: 't2' });
  api.updateTokenTemplate.mockResolvedValue(stored);
  render(<TokenTemplateLibrary isOpen onClose={vi.fn()} />);

  fireEvent.click(await screen.findByRole('button', { name: 'New Template' }));
  const name = () => screen.getByPlaceholderText('e.g. Treasure Chest');
  fireEvent.change(name(), { target: { value: 'Statue' } });
  fireEvent.click(screen.getByRole('button', { name: 'Give it a figure' }));
  fireEvent.click(await screen.findByText('Save it'));
  await screen.findByRole('button', { name: 'Change the figure' });
  fireEvent.click(screen.getByRole('button', { name: 'Create Template' }));
  await waitFor(() =>
    expect(api.createTokenTemplate.mock.calls[0]?.[1]).toMatchObject({
      name: 'Statue',
      figure: picture,
    })
  );

  await waitFor(() => expect(screen.queryByPlaceholderText('e.g. Treasure Chest')).toBeNull());
  fireEvent.click(screen.getAllByText('Chest')[0]);
  fireEvent.click(await screen.findByTitle('Edit template'));
  fireEvent.change(name(), { target: { value: 'Old chest' } });
  fireEvent.click(screen.getByRole('button', { name: /Save/ }));
  await waitFor(() => expect(api.updateTokenTemplate).toHaveBeenCalled());
  expect(api.updateTokenTemplate.mock.calls[0][2]).toEqual({ name: 'Old chest' });
});

it('lets the DM keep a round marker for a monster drawn by its name', async () => {
  edit(goblin);
  fireEvent.click(screen.getByRole('button', { name: 'Use a round marker' }));
  await waitFor(() =>
    expect(api.updateToken).toHaveBeenCalledWith('c1', 'm1', 'goblin', { figure: ROUND_MARKER })
  );
});

it('goes back to the drawing by name, and says so when that is refused', async () => {
  edit({ ...goblin, figure: ROUND_MARKER });
  const back = screen.getByRole('button', { name: 'Draw it as what it is called' });
  api.updateToken.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(back);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  fireEvent.click(back);
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(api.updateToken).toHaveBeenLastCalledWith('c1', 'm1', 'goblin', { figure: null });
});

it('says when a creature is drawn for the DM alone, by the type in its stat block', () => {
  edit({
    ...goblin,
    name: 'Ash Warden',
    statBlock: {
      system: 'dnd5e',
      creatureType: 'Medium Fey (Goblinoid)',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    } as unknown as Token['statBlock'],
  });
  expect(screen.getByText(/Players see a round marker until you give it a figure/)).toBeInTheDocument();
});

it('shows players the figure the DM sees by its type, once the DM says so', async () => {
  edit({
    ...goblin,
    name: 'Hooded Stranger',
    statBlock: {
      system: 'dnd5e',
      creatureType: 'Medium Undead',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    } as unknown as Token['statBlock'],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Show players this one' }));
  await waitFor(() =>
    expect(api.updateToken).toHaveBeenCalledWith('c1', 'm1', 'goblin', {
      figure: suggestMonster({ name: 'Zombie' })!.figure,
    })
  );
});
