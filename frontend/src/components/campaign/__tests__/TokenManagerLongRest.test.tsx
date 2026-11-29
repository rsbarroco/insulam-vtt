/**
 * The Token Manager gives every creature on the map without a character
 * sheet a Long Rest, through `combat.rest` with `allTokens`, and shows what
 * the server says came back.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TokenManager from '../TokenManager';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const restTokens = vi.fn();
const campaign = vi.hoisted(() => ({ gameSystem: 'DND_5E' as string | null }));

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(
      Object.entries(rest).filter(
        ([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)
      )
    );
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useReducedMotionConfig: () => false,
    useIsPresent: () => true,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: {
      id: 'campaign-1',
      memberships: [],
      maps: [{ id: 'map-1', name: 'Cave' }],
      gameSystem: campaign.gameSystem,
    },
    currentMap: { id: 'map-1', width: 20, height: 20 },
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { restTokens } }),
}));
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

const api = vi.hoisted(() => ({ listAssets: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const goblin: Token = {
  id: 'goblin',
  name: 'Goblin Boss',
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
  hp: { current: 3, max: 21, temp: 0 },
  showHpBar: false,
  notes: '',
  initiative: null,
  obscured: false,
};
const LABEL = 'Long Rest for all creatures on this map';

beforeEach(() => {
  vi.clearAllMocks();
  campaign.gameSystem = 'DND_5E';
  api.listAssets.mockResolvedValue({ assets: [], pagination: {} });
  useGameStore.getState().setTokens([goblin]);
});

describe('a Long Rest from the Token Manager', () => {
  it('asks the server for every creature on the map and shows what came back', async () => {
    restTokens.mockResolvedValue({
      ok: true,
      summary: 'The creatures on the map finish a Long Rest: Goblin Boss (18 Hit Points)',
    });
    render(<TokenManager isOpen onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: LABEL }));
    expect(restTokens).toHaveBeenCalledWith({ allTokens: true });
    expect(await screen.findByRole('status')).toHaveTextContent('Goblin Boss (18 Hit Points)');
  });

  it('shows a refusal', async () => {
    restTokens.mockResolvedValue({ ok: false, error: 'A Long Rest is the DM’s to give' });
    render(<TokenManager isOpen onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: LABEL }));
    expect(await screen.findByText('A Long Rest is the DM’s to give')).toBeInTheDocument();
  });

  it('is not offered when every token has a character, or outside D&D', () => {
    useGameStore.getState().setTokens([{ ...goblin, characterId: 'hero' }]);
    const { unmount } = render(<TokenManager isOpen onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: LABEL })).toBeNull();
    unmount();
    useGameStore.getState().setTokens([goblin]);
    campaign.gameSystem = 'PATHFINDER_2E';
    render(<TokenManager isOpen onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: LABEL })).toBeNull();
  });
});
