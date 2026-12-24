/**
 * The tactical view during play, as the first round of play-testing left it.
 *
 * It only ever drew the tokens where they stood when it opened: another
 * person's move, or a creature coming into sight, reached the top-down view
 * alone. A character dragged in from the roster was not taken, a touch screen
 * had no way to zoom, and the board stayed where it was when a side panel
 * changed the room for it.
 *
 * The contexts are small stand-ins, as in MapCanvasInput.test.tsx; what is
 * drawn is read from the scene handed to `drawIsoScene`.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import type { IsoCamera, IsoToken } from '../map/iso/drawIsoScene';

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown) => void>(),
  scene: null as unknown,
  camera: null as unknown,
  size: { width: 800, height: 600 },
  measure: [] as Array<() => void>,
  addToken: vi.fn(),
  map: null as unknown,
  spiritLayer: vi.fn(),
  sent: null as null | Array<[string, unknown, unknown]>,
}));

vi.mock('../map/iso/backdrop', async (original) => ({
  ...(await original<typeof import('../map/iso/backdrop')>()),
  drawBackdrop: vi.fn(),
}));
vi.mock('../map/iso/drawIsoScene', async (original) => ({
  ...(await original<typeof import('../map/iso/drawIsoScene')>()),
  drawIsoScene: (_ctx: unknown, scene: unknown, camera: unknown) => {
    h.scene = scene;
    h.camera = camera;
  },
}));
vi.mock('@/contexts/ToastContext', () => {
  const toast = { showToast: () => undefined };
  return { useToast: () => toast };
});
vi.mock('@/contexts/CampaignContext', () => {
  const campaign = { id: 'campaign-1', memberships: [], characters: [] };
  const setCurrentMap = () => undefined;
  return {
    useCampaign: () => ({
      campaign,
      currentMap: h.map,
      setCurrentMap,
      userRole: 'DM',
      updateCampaignSpiritLayer: h.spiritLayer,
    }),
  };
});
vi.mock('@/contexts/WebSocketContext', () => {
  const client = new Proxy({} as Record<string, unknown>, {
    get: (_target, prop: string) => {
      if (prop === 'on')
        return (event: string, handler: (e: unknown) => void) => h.handlers.set(event, handler);
      if (prop === 'onTokenMoved')
        return (handler: (e: unknown) => void) => h.handlers.set('token.moved', handler);
      if (prop === 'getSocket') return () => h.sent && {};
      return (payload: unknown, done: unknown) => {
        if (/^(emit|resolve)/.test(prop)) h.sent?.push([prop, payload, done]);
        return () => undefined;
      };
    },
  });
  const value = { socket: client, joinedEpoch: 1, status: 'connected' };
  return { useWebSocket: () => value };
});
vi.mock('@/contexts/AuthContext', () => {
  const value = { user: { id: 'me', displayName: 'Me' } };
  return { useAuth: () => value };
});
vi.mock('@/services/api', () => {
  const client = { addToken: h.addToken };
  return { api: client, default: client };
});

import TacticalMapCanvas from '../TacticalMapCanvas';
import { useGameStore } from '@/stores/gameStore';
import { footprintCentre } from '../map/iso/projection';
import { characterTokenDrag } from '@/utils/characterTokenDrag';

const MAP = {
  id: 'map-a',
  campaignId: 'campaign-1',
  name: 'Ash road',
  width: 10,
  height: 8,
  gridSize: 50,
  feetPerSquare: 5,
  tokens: [],
} as unknown as CampaignMap;

const goblin = {
  id: 'goblin',
  name: 'Goblin',
  type: TokenType.NPC,
  position: { x: 2, y: 2 },
  size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN,
  visible: true,
  conditions: [],
  metadata: {},
} as unknown as Token;

const drawn = () =>
  Object.fromEntries((h.scene as { tokens: IsoToken[] }).tokens.map((t) => [t.id, t.cell]));
const camera = () => h.camera as IsoCamera;
/** One frame, so that what changed is drawn. */
const frame = () =>
  act(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0))));
const tell = async (event: string, payload: unknown) => {
  act(() => h.handlers.get(event)!(payload));
  await frame();
};

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
});

beforeEach(async () => {
  h.handlers.clear();
  h.measure.length = 0;
  h.size = { width: 800, height: 600 };
  h.map = MAP;
  h.sent = null;
  h.addToken.mockReset();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(measure: () => void) {
        h.measure.push(measure);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => h.size.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => h.size.height);
  useGameStore.getState().setTokens([goblin]);
  render(<TacticalMapCanvas viewSwitch={null} />);
  await frame();
});

afterEach(() => vi.unstubAllGlobals());

describe('tokens other people move', () => {
  it('stand where they were while carried, and go where they are put down', async () => {
    expect(drawn()).toEqual({ goblin: { x: 2, y: 2 } });

    await tell('token.moved', { tokenId: 'goblin', x: 4, y: 3, dragging: true });
    expect(drawn()).toEqual({ goblin: { x: 2, y: 2 } });

    await tell('token.moved', { tokenId: 'goblin', x: 5, y: 3 });
    expect(drawn()).toEqual({ goblin: { x: 5, y: 3 } });
    expect(useGameStore.getState().heldAt).toEqual({});
  });

  it('come into sight and leave it, on this map only', async () => {
    const ogre = { ...goblin, id: 'ogre', name: 'Ogre', position: { x: 7, y: 1 } };
    await tell('token:appeared', { mapId: 'map-b', token: ogre });
    expect(Object.keys(drawn())).toEqual(['goblin']);

    await tell('token:appeared', { mapId: 'map-a', token: ogre });
    expect(drawn().ogre).toEqual({ x: 7, y: 1 });

    await tell('token:disappeared', { mapId: 'map-a', tokenId: 'ogre' });
    expect(Object.keys(drawn())).toEqual(['goblin']);
  });
});

it('takes the spirit realm opened or closed, which the DM’s own switch waits for', async () => {
  await tell('spirit_layer.toggled', { visible: true });
  expect(h.spiritLayer).toHaveBeenLastCalledWith(true);
});

describe('the camera', () => {
  it('zooms with the buttons about the middle of the view', async () => {
    const before = camera();
    const middle = (c: IsoCamera) => (400 - c.pan.x) / c.zoom;

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await frame();
    expect(camera().zoom).toBeCloseTo(before.zoom * 1.25);
    expect(middle(camera())).toBeCloseTo(middle(before));

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await frame();
    expect(camera().zoom).toBeCloseTo(before.zoom);
  });

  it('fits the board again when the room for it changes, unless the view was moved', async () => {
    const resize = async (width: number, height: number) => {
      h.size = { width, height };
      act(() => h.measure.forEach((measure) => measure()));
      await frame();
    };
    const wide = camera().zoom;
    await resize(300, 600);
    const narrow = camera().zoom;
    expect(narrow).toBeLessThan(wide);

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await frame();
    const { zoom, pan } = camera();
    await resize(500, 600);
    expect(camera().zoom).toBeCloseTo(zoom);
    expect(camera().pan.x).toBeCloseTo(pan.x + 100);
  });
});

it('folds the tile height tools behind a button on a phone', () => {
  const toggle = screen.getByRole('button', { name: 'Tile height tools' });
  expect(toggle).toHaveClass('sm:hidden');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

it('puts a character dragged in from the roster on the square it is dropped on', async () => {
  h.addToken.mockResolvedValue({
    token: { ...goblin, id: 'kael', name: 'Kael', position: { x: 6, y: 4 } },
  });
  const view = { cols: 10, rows: 8, gridSize: 50, rotation: 0 as const };
  const at = footprintCentre({ x: 6, y: 4 }, { width: 1, height: 1 }, 0, view);
  const { zoom, pan } = camera();
  const dragged = characterTokenDrag({ id: 'char-1', name: 'Kael', userId: 'ana' } as never);

  const drop = new Event('drop', { bubbles: true, cancelable: true });
  Object.assign(drop, {
    clientX: at.x * zoom + pan.x,
    clientY: at.y * zoom + pan.y,
    dataTransfer: { getData: () => JSON.stringify(dragged) },
  });
  act(() => void screen.getByTestId('tactical-map').dispatchEvent(drop));

  await waitFor(() => expect(h.addToken).toHaveBeenCalled());
  expect(h.addToken.mock.calls[0]).toEqual([
    'campaign-1',
    'map-a',
    expect.objectContaining({ characterId: 'char-1', position: { x: 6, y: 4 } }),
  ]);
  await frame();
  expect(drawn().kael).toEqual({ x: 6, y: 4 });
});

it('takes up a living creature behind one lying dead in front of it', async () => {
  const view = { cols: 10, rows: 8, gridSize: 50, rotation: 0 as const };
  const at = footprintCentre({ x: 2, y: 2 }, { width: 1, height: 1 }, 0, view);
  const clickOn = async (ogreHp: number) => {
    const ogre = { ...goblin, id: 'ogre', name: 'Ogre', position: { x: 3, y: 1 } };
    act(() =>
      useGameStore
        .getState()
        .setTokens([goblin, { ...ogre, hp: { current: ogreHp, max: 7, temp: 0 } }])
    );
    await frame();
    const { zoom, pan } = camera();
    const point = { button: 0, clientX: at.x * zoom + pan.x, clientY: at.y * zoom + pan.y };
    const board = screen.getByTestId('tactical-map').querySelector('canvas[data-token-board]')!;
    board.setPointerCapture = () => undefined;
    // With no canvas to draw a figure's outline on, its box stands for its body.
    const context = vi.mocked(HTMLCanvasElement.prototype.getContext);
    context.mockReturnValue(null);
    fireEvent.pointerDown(board, point);
    fireEvent.pointerUp(board, point);
    context.mockReturnValue({} as never);
    await frame();
    const held = screen.getByText(/to put (Goblin|Ogre) down/).textContent;
    fireEvent.keyDown(window, { key: 'Escape' });
    await frame();
    return held;
  };
  expect(await clickOn(7)).toContain('Ogre');
  expect(await clickOn(0)).toContain('Goblin');
});

it('counts a step against the movement only once the server lets the token stand there', async () => {
  const mover = { ...goblin, statBlock: { speed: '30 ft.' } } as unknown as Token;
  act(() => {
    const { combat, setTokens } = useGameStore.getState();
    setTokens([mover]);
    useGameStore.setState({
      combat: {
        ...combat,
        active: true,
        currentTokenId: 'goblin',
        turn: { movementSpent: 5, dashes: 0, action: null, bonusAction: false, attacks: 0 },
      } as never,
    });
  });
  h.sent = [];
  await frame();
  // With no canvas to draw a figure's outline on, its box stands for its body.
  const context = vi.mocked(HTMLCanvasElement.prototype.getContext);
  context.mockReturnValue(null);
  const view = { cols: 10, rows: 8, gridSize: 50, rotation: 0 as const };
  const board = screen.getByTestId('tactical-map').querySelector('canvas[data-token-board]')!;
  board.setPointerCapture = () => undefined;
  const click = async (x: number, y: number) => {
    const at = footprintCentre({ x, y }, { width: 1, height: 1 }, 0, view);
    const { zoom, pan } = camera();
    const point = { button: 0, clientX: at.x * zoom + pan.x, clientY: at.y * zoom + pan.y };
    fireEvent.pointerDown(board, point);
    fireEvent.pointerUp(board, point);
    await frame();
  };
  const sent = (name: string) => h.sent!.filter(([event]) => event === name);
  await click(2, 2);
  await click(4, 2);
  context.mockReturnValue({} as never);
  const [[, drop, done]] = sent('emitTokenMoveEnd') as [
    [string, unknown, (answer: object) => void],
  ];
  expect(drop).toMatchObject({ tokenId: 'goblin', x: 4, y: 2 });
  expect(sent('emitTurnUpdate')).toEqual([]);

  act(() => done({ ok: false, error: 'The way is blocked' }));
  expect(sent('emitTurnUpdate')).toEqual([]);

  act(() => done({ ok: true }));
  expect(sent('emitTurnUpdate').map(([, payload]) => payload)).toEqual([{ movementSpent: 15 }]);
});

describe('a finger on a board seen whole', () => {
  const second = { ...goblin, id: 'second', name: 'Goblin 2', position: { x: 3, y: 2 } };
  const view = { cols: 10, rows: 8, gridSize: 50, rotation: 0 as const };

  /** The board far out, so that two creatures side by side are closer than a finger is wide. */
  const farOut = async () => {
    act(() => useGameStore.getState().setTokens([goblin, second]));
    h.size = { width: 200, height: 150 };
    act(() => h.measure.forEach((measure) => measure()));
    await frame();
  };
  const press = async (pointerType: string) => {
    const at = footprintCentre({ x: 2, y: 2 }, { width: 1, height: 1 }, 0, view);
    const { zoom, pan } = camera();
    const board = screen.getByTestId('tactical-map').querySelector('canvas[data-token-board]')!;
    board.setPointerCapture = () => undefined;
    const context = vi.mocked(HTMLCanvasElement.prototype.getContext);
    context.mockReturnValue(null);
    const point = { button: 0, clientX: at.x * zoom + pan.x, clientY: at.y * zoom + pan.y };
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new MouseEvent(type, { bubbles: true, ...point });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      fireEvent(board, event);
    }
    context.mockReturnValue({} as never);
    await frame();
  };

  it('is asked which creature it meant, and takes up the one chosen', async () => {
    await farOut();
    await press('touch');
    const list = screen.getByRole('menu', { name: 'Which one?' });
    expect(list).toHaveTextContent('Goblin');
    expect(screen.queryByText(/to put/)).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Goblin 2' }));
    await frame();
    expect(screen.getByText(/to put Goblin 2 down/)).toBeInTheDocument();
    expect(screen.queryByRole('menu', { name: 'Which one?' })).toBeNull();
  });

  it('is not asked with a mouse, which points at one', async () => {
    await farOut();
    await press('mouse');
    expect(screen.queryByRole('menu', { name: 'Which one?' })).toBeNull();
    expect(screen.getByText(/to put Goblin/)).toBeInTheDocument();
  });
});

it('names a creature’s own square when the pointer is on its body, not the one behind it', async () => {
  act(() => useGameStore.getState().setTokens([goblin, { ...goblin, id: 'ogre', name: 'Ogre', position: { x: 5, y: 5 } }]));
  await frame();
  const view = { cols: 10, rows: 8, gridSize: 50, rotation: 0 as const };
  const board = screen.getByTestId('tactical-map').querySelector('canvas[data-token-board]')!;
  board.setPointerCapture = () => undefined;
  const context = vi.mocked(HTMLCanvasElement.prototype.getContext);
  context.mockReturnValue(null);
  const { zoom, pan } = camera();
  const pointAt = (x: number, y: number, up = 0) => {
    const at = footprintCentre({ x, y }, { width: 1, height: 1 }, 0, view);
    return { button: 0, clientX: at.x * zoom + pan.x, clientY: (at.y - up) * zoom + pan.y };
  };
  // Carrying the goblin, the pointer on the Ogre's head is over a square behind it.
  fireEvent.pointerDown(board, pointAt(2, 2));
  fireEvent.pointerUp(board, pointAt(2, 2));
  await frame();
  fireEvent.pointerMove(board, pointAt(5, 5, 45));
  context.mockReturnValue({} as never);
  await frame();
  expect(screen.getByText('Ogre ·').parentElement).toHaveTextContent('(5, 5)');
});
