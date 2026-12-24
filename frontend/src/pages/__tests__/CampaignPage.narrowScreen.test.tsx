/**
 * The campaign page below 1024 pixels wide.
 *
 * It covered the table with a "Desktop Required" notice, for a screen on
 * which a fight can be played. The table is there at once now, and the DM is
 * told once that preparing a map is easier on a computer. A side panel took
 * its width from the map and left it a strip: it lies over the map instead.
 * On a phone the tools are a row of their own, behind a button.
 */

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

// The page subscribes to many socket events; each method is a harmless stub.
const groupLayouts = vi.hoisted(() => [] as Array<{ defaultLayout: unknown; saved: boolean }>);
const seat = vi.hoisted(() => ({ role: 'DM' }));
const anySocket = vi.hoisted(() => new Proxy({}, { get: () => () => undefined }));

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('react-resizable-panels', () => {
  const Box = ({ children }: { children?: unknown }) => <div>{children as never}</div>;
  return {
    Group: ({ children, defaultLayout, onLayoutChanged }: { children?: unknown; defaultLayout?: unknown; onLayoutChanged?: unknown }) => {
      groupLayouts.push({ defaultLayout, saved: onLayoutChanged !== undefined });
      return <Box>{children as never}</Box>;
    },
    Panel: Box,
    Separator: () => null,
    useDefaultLayout: () => ({ defaultLayout: undefined, onLayoutChanged: () => undefined }),
    usePanelRef: () => ({ current: null }),
  };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', displayName: 'DM' } }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'dm', memberships: [], characters: [] },
    currentMap: { id: 'map-1', name: 'Map', tokens: [] },
    loading: false,
    error: null,
    userRole: seat.role,
    updateCampaignStatus: vi.fn(),
    setActiveSession: vi.fn(),
    refreshCurrentMap: vi.fn(),
    catchUpAfterReconnect: vi.fn(),
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useWebSocket: () => ({ socket: anySocket, joinedEpoch: 1, status: 'connected' }),
}));
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => undefined }));

const nothing = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignInfo', nothing);
vi.mock('@/components/campaign/FirstCharacterOffer', nothing);
vi.mock('@/components/campaign/CampaignRoster', () => ({ default: () => <p>the party</p> }));
vi.mock('@/components/campaign/MapManager', nothing);
vi.mock('@/components/campaign/FirstCharacterOffer', nothing);
vi.mock('@/components/campaign/TokenManager', nothing);
vi.mock('@/components/campaign/SpiritLayerControls', nothing);
vi.mock('@/components/campaign/AtmospherePanel', nothing);
vi.mock('@/components/campaign/AtmospherePlayer', nothing);
vi.mock('@/components/campaign/TableRefusals', nothing);
vi.mock('@/components/campaign/CreatureLibrary', nothing);
vi.mock('@/components/campaign/TokenTemplateLibrary', nothing);
vi.mock('@/components/campaign/CampaignSettingsModal', nothing);
vi.mock('@/components/documents/CampaignDocumentsModal', nothing);
vi.mock('@/components/campaign/SessionSidebar', () => ({ default: () => <input aria-label="Message" /> }));
vi.mock('@/components/campaign/SessionToolbar', () => ({ default: ({ onOpen }: { onOpen: (key: string) => void }) => <button onClick={() => onOpen('tokens')}>Token Manager</button> }));
vi.mock('@/components/ConnectionStatus', nothing);
vi.mock('@/components/campaign/MapCanvas', nothing);

vi.mock('@/components/campaign/TokenRoster', nothing);
vi.mock('@/components/campaign/NpcQuickEditor', nothing);

import CampaignPage from '../CampaignPage';

const KEY = 'cozyvtt.continueOnNarrowScreen';
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')!;

const width = (narrow: boolean) =>
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: narrow && query.includes('max-width'), media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }));

beforeEach(() => {
  window.localStorage.clear();
  seat.role = 'DM';
  width(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'localStorage', realStorage);
});

const note = () => screen.queryByRole('note');

it('shows the table at once, with no notice over it', () => {
  render(<CampaignPage />);
  expect(document.querySelector('main')!.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  expect(screen.queryByText('Desktop Required')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('tells the DM once what a computer is better for', () => {
  const { unmount } = render(<CampaignPage />);
  expect(note()).toHaveTextContent('A fight can be run from this screen');
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(note()).toBeNull();
  expect(window.localStorage.getItem(KEY)).toBe('yes');

  unmount();
  render(<CampaignPage />);
  expect(note()).toBeNull();
});

it('says nothing of it to a player, nor on a wide window', () => {
  seat.role = 'PLAYER';
  const { unmount } = render(<CampaignPage />);
  expect(note()).toBeNull();
  unmount();
  seat.role = 'DM';
  width(false);
  render(<CampaignPage />);
  expect(note()).toBeNull();
});

it('opens, and puts the note away for this page, when the browser refuses storage', () => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
  });
  render(<CampaignPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(note()).toBeNull();
});

it('opens on the map alone when the window is narrow, and leaves the saved layout alone', () => {
  const { unmount } = render(<CampaignPage />);
  expect(groupLayouts[groupLayouts.length - 1]).toEqual({ defaultLayout: { map: 100 }, saved: false });
  expect(screen.queryByRole('region', { name: 'Party panel' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Session panel' })).toBeNull();
  unmount();

  width(false);
  render(<CampaignPage />);
  expect(groupLayouts[groupLayouts.length - 1]).toEqual({ defaultLayout: undefined, saved: true });
});

it('lays one side panel at a time over the map, and keeps what was typed in it', () => {
  render(<CampaignPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Show session panel' }));
  const rail = screen.getByRole('region', { name: 'Session panel' });
  expect(rail.className).toMatch(/(^|\s)absolute(\s|$)/);
  fireEvent.change(within(rail).getByLabelText('Message'), { target: { value: 'I hide' } });

  fireEvent.click(screen.getByRole('button', { name: 'Show party panel' }));
  expect(screen.getByText('the party')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Session panel' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to the map' }));
  expect(screen.queryByRole('region', { name: 'Party panel' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show session panel' }));
  expect(screen.getByLabelText('Message')).toHaveValue('I hide');
  fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Escape' });
  expect(screen.queryByRole('region', { name: 'Session panel' })).toBeNull();
});

it('folds the campaign tools behind a button on a phone, and folds them again once used', () => {
  render(<CampaignPage />);
  const tools = screen.getByRole('button', { name: 'Campaign tools' });
  const row = () => screen.getByText('Token Manager').closest('.max-sm\\:order-last')!;
  expect(tools).toHaveAttribute('aria-expanded', 'false');
  expect(row().className).toContain('max-sm:hidden');
  fireEvent.click(tools);
  expect(row().className).not.toContain('max-sm:hidden');
  fireEvent.click(screen.getByText('Token Manager'));
  expect(tools).toHaveAttribute('aria-expanded', 'false');
});
