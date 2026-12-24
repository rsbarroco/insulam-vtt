/**
 * How MapCanvas answers the pointer today, pinned before the mobile and
 * drawing work reworks its input handling: the square under the pointer,
 * zooming, panning, picking a token up and putting it down, and the
 * right-click menu. These describe the current behaviour, so a change to any
 * of it shows up here as a decision someone made, not a surprise in play.
 *
 * The campaign, socket and sign-in contexts are small stand-ins, as in
 * MapCanvasEditing.test.tsx: the role and current map live in a store the
 * test changes, and the socket records the token moves the page sends.
 * Canvas drawing is switched off, so jsdom gives the canvas no size and the
 * view starts at 100% with no pan: screen pixel (x, y) is map pixel (x, y),
 * and a square is 50 pixels.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { TokenType, type CampaignMap, type Token } from '@/types';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'DM' as string,
    currentMap: null as unknown,
  };
  const sent: Array<[string, unknown]> = [];
  const raw = {
    on() { return raw; },
    off() { return raw; },
    emit(event: string, payload: unknown) {
      sent.push([event, payload]);
      return raw;
    },
  };
  return {
    state,
    sent,
    raw,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    snapshot: () => version,
    set(patch: Partial<typeof state>) {
      Object.assign(state, patch);
      version += 1;
      listeners.forEach((l) => l());
    },
  };
});

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const noop = () => undefined;
  const campaign = { id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, memberships: [], characters: [] };
  return {
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.currentMap,
        setCurrentMap: noop,
        userRole: h.state.userRole,
        campaign,
        updateCampaignSpiritLayer: noop,
        dmViewBothPlanes: false,
        playerSpiritVisible: false,
        setPlayerSpiritVisible: noop,
        activeVibeEffect: null,
        activeAtmosphereEffect: null,
        characterHpCache: {},
      };
    },
  };
});

vi.mock('@/contexts/WebSocketContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const record = (event: string) => (payload: unknown) => { h.sent.push([event, payload]); };
  const client = new Proxy({
    getSocket: () => h.raw,
    emitTokenMoveStart: record('token.move.start'),
    emitTokenMove: record('token.move'),
    emitTokenMoveEnd: record('token.move.end'),
    restTokens: (payload: unknown) => {
      h.sent.push(['combat.rest', payload]);
      return Promise.resolve({ ok: true, summary: 'Goblin Scout finishes a Long Rest: nothing to regain' });
    },
  } as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => () => undefined;
    },
  });
  return {
    useWebSocket: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return { socket: client, joinedEpoch: 1, status: 'connected', reconnectCount: 0 };
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }),
}));

vi.mock('@/services/map.service', () => ({
  default: { updateMap: vi.fn(), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import { useGameStore } from '@/stores/gameStore';

const MAP = {
  id: 'map-a',
  campaignId: 'campaign-1',
  name: 'Map A',
  imageUrl: '/api/assets/maps/x',
  width: 20,
  height: 20,
  gridSize: 50,
  tokens: [],
  wallSegments: [],
  lights: [],
  fogEnabled: false,
  lightingEnabled: false,
  globalIllumination: true,
  explorationEnabled: false,
} as unknown as CampaignMap;

/** A one-square token; grid y counts up from the bottom row, 0, to the top, 19. */
function token(id: string, name: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 },
    layer: 'material', visible: true, type: 'npc', conditions: [], ...extra,
  } as unknown as Token;
}

const goblin = () => token('tok-goblin', 'Goblin Scout', 0, 19);

/** The centre of square (x, y) on screen, at 100% and no pan. */
const at = (x: number, y: number) => ({ clientX: x * 50 + 10, clientY: (19 - y) * 50 + 10 });

/** The canvas that takes the pointer; the two beneath it ignore it. */
function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

function sentOf(event: string): unknown[] {
  return h.sent.filter(([e]) => e === event).map(([, p]) => p);
}

const lastOf = (event: string): unknown => sentOf(event).slice(-1)[0];

function show(...tokens: Token[]) {
  act(() => { useGameStore.getState().setTokens(tokens); });
}

/** A left click as the canvas sees it: down, then up, at one place. */
function click(point: { clientX: number; clientY: number }) {
  fireEvent.mouseDown(surface(), { ...point, button: 0, buttons: 1 });
  fireEvent.mouseUp(surface(), { ...point, button: 0 });
}

const readout = () => screen.queryByText(/^\(-?\d+, -?\d+\)$/)?.textContent ?? null;
const zoom = () => screen.getByText(/^\d+%$/).textContent;

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.sent.length = 0;
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'DM', currentMap: MAP });
});

describe('the square under the pointer', () => {
  it('is shown in the corner, counting columns from the left and rows up from the bottom', () => {
    render(<MapCanvas />);

    fireEvent.mouseMove(surface(), { clientX: 10, clientY: 10 });
    expect(readout()).toBe('(0, 19)');
    fireEvent.mouseMove(surface(), { clientX: 60, clientY: 10 });
    expect(readout()).toBe('(1, 19)');
    fireEvent.mouseMove(surface(), { clientX: 10, clientY: 960 });
    expect(readout()).toBe('(0, 0)');
  });

  it('is not shown off the edge of the map', () => {
    render(<MapCanvas />);

    fireEvent.mouseMove(surface(), { clientX: 1010, clientY: 10 });

    expect(readout()).toBeNull();
  });
});

describe('zooming', () => {
  it('goes a tenth per wheel notch, keeping the square under the pointer where it was', () => {
    render(<MapCanvas />);
    expect(zoom()).toBe('100%');

    fireEvent.wheel(surface(), { deltaY: -100, clientX: 260, clientY: 260 });
    expect(zoom()).toBe('110%');
    fireEvent.mouseMove(surface(), { clientX: 260, clientY: 260 });
    expect(readout()).toBe('(5, 14)');

    fireEvent.wheel(surface(), { deltaY: 100, clientX: 260, clientY: 260 });
    expect(zoom()).toBe('100%');
  });

  it('goes a quarter per button press, between 10% and 300%', () => {
    render(<MapCanvas />);
    const press = (title: string, times: number) => {
      for (let i = 0; i < times; i++) fireEvent.click(screen.getByTitle(title));
    };

    press('Zoom In', 1);
    expect(zoom()).toBe('125%');
    press('Zoom In', 7);
    expect(zoom()).toBe('300%');
    expect(screen.getByTitle('Zoom In')).toBeDisabled();

    press('Zoom Out', 10);
    expect(zoom()).toBe('50%');
    press('Zoom Out', 2);
    expect(zoom()).toBe('10%');
    expect(screen.getByTitle('Zoom Out')).toBeDisabled();
  });
});

describe('panning', () => {
  it('drags the map with the left button held on an empty square', () => {
    render(<MapCanvas />);

    fireEvent.mouseDown(surface(), { clientX: 500, clientY: 500, button: 0, buttons: 1 });
    fireEvent.mouseMove(surface(), { clientX: 550, clientY: 500, buttons: 1 });
    fireEvent.mouseUp(surface(), { clientX: 550, clientY: 500, button: 0 });

    // The map moved one square right, so the first column is now under x 60.
    fireEvent.mouseMove(surface(), { clientX: 60, clientY: 10 });
    expect(readout()).toBe('(0, 19)');
  });
});

describe('moving a token: click to pick it up, click again to put it down', () => {
  it('tells the table when it is picked up, as it follows the pointer, and where it is put down', () => {
    render(<MapCanvas />);
    show(goblin());

    click(at(0, 19));
    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a' }]);

    fireEvent.mouseMove(surface(), at(3, 19));
    expect(sentOf('token.move')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 19 }]);

    click(at(3, 19));
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 19 }]);
    expect(useGameStore.getState().tokens['tok-goblin'].position).toEqual({ x: 3, y: 19 });
  });

  it('puts a held token back where it was when the pointer leaves the map', () => {
    render(<MapCanvas />);
    show(goblin());
    click(at(0, 19));
    fireEvent.mouseMove(surface(), at(3, 19));

    fireEvent.mouseLeave(surface());

    expect(lastOf('token.move')).toEqual({ tokenId: 'tok-goblin', mapId: 'map-a', x: 0, y: 19 });
    expect(sentOf('token.move.end')).toEqual([]);
    expect(useGameStore.getState().tokens['tok-goblin'].position).toEqual({ x: 0, y: 19 });
  });

  it('puts a held token back on a right-click', () => {
    render(<MapCanvas />);
    show(goblin());
    click(at(0, 19));
    fireEvent.mouseMove(surface(), at(3, 19));

    fireEvent.contextMenu(surface(), at(3, 19));

    expect(lastOf('token.move')).toEqual({ tokenId: 'tok-goblin', mapId: 'map-a', x: 0, y: 19 });
    expect(sentOf('token.move.end')).toEqual([]);
  });

  it('lets the DM put a token down on another one', () => {
    render(<MapCanvas />);
    show(goblin(), token('tok-wolf', 'Wolf', 3, 19));

    click(at(0, 19));
    click(at(3, 19));

    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 19 }]);
  });

  it('does not let a player pick up a token they do not control', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(goblin());

    click(at(0, 19));

    expect(sentOf('token.move.start')).toEqual([]);
  });

  it('lets a player move a token they control', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(token('tok-mine', 'Aldra', 0, 19, { type: TokenType.PLAYER, controlledBy: 'me' }));

    click(at(0, 19));
    click(at(2, 18));

    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'tok-mine', mapId: 'map-a' }]);
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-mine', mapId: 'map-a', x: 2, y: 18 }]);
  });

  it("refuses to put a player's token down where another creature stands, saying who is there", async () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(token('tok-mine', 'Aldra', 0, 19, { type: TokenType.PLAYER, controlledBy: 'me' }), token('tok-wolf', 'Wolf', 3, 19));

    click(at(0, 19));
    click(at(3, 19));

    expect(await screen.findByText('Wolf is already standing there.')).toBeInTheDocument();
    expect(sentOf('token.move.end')).toEqual([]);
    expect(lastOf('token.move')).toEqual({ tokenId: 'tok-mine', mapId: 'map-a', x: 0, y: 19 });
  });
});

describe('a right-click', () => {
  it('opens the token menu on a token, and closes it on an empty square', () => {
    render(<MapCanvas />);
    show(goblin());

    fireEvent.contextMenu(surface(), at(0, 19));
    expect(screen.getByText('Remove from Map')).toBeInTheDocument();

    fireEvent.contextMenu(surface(), at(10, 10));
    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });

  // The menu once offered Hide from Players only for objects, while every
  // other place a DM can hide a token offered it for every kind.
  it.each([TokenType.NPC, TokenType.PLAYER, TokenType.OBJECT])(
    'offers the DM Hide from Players and Obscure Identity for a token of type %s',
    (type) => {
      render(<MapCanvas />);
      show(token('tok-any', 'Anything', 0, 19, { type }));

      fireEvent.contextMenu(surface(), at(0, 19));

      expect(screen.getByText('Hide from Players')).toBeInTheDocument();
      expect(screen.getByText('Obscure Identity')).toBeInTheDocument();
    },
  );
});

describe('a long press', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const press = (point: { clientX: number; clientY: number }) =>
    fireEvent.touchStart(surface(), { touches: [point] });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('opens the token menu after half a second, and its lift makes no click', () => {
    render(<MapCanvas />);
    show(goblin());

    press(at(0, 19));
    wait(499);
    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
    wait(1);
    expect(screen.getByText('Remove from Map')).toBeInTheDocument();
    // The lift is cancelled, so the browser makes no mouse events of it.
    expect(fireEvent.touchEnd(surface(), { touches: [], changedTouches: [at(0, 19)] })).toBe(false);
    expect(sentOf('token.move.start')).toEqual([]);
  });

  it('is no long press when the finger lifts first, moves, or a second finger comes', () => {
    render(<MapCanvas />);
    show(goblin());

    press(at(0, 19));
    wait(300);
    expect(fireEvent.touchEnd(surface(), { touches: [], changedTouches: [at(0, 19)] })).toBe(true);
    wait(500);

    press(at(0, 19));
    fireEvent.touchMove(surface(), { touches: [{ clientX: at(0, 19).clientX + 30, clientY: at(0, 19).clientY }] });
    wait(600);

    press(at(0, 19));
    fireEvent.touchStart(surface(), { touches: [at(0, 19), at(3, 19)] });
    wait(600);

    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });

  it('leaves the mouse alone: a left-button drag still pans', () => {
    render(<MapCanvas />);
    fireEvent.mouseDown(surface(), { clientX: 500, clientY: 500, button: 0, buttons: 1 });
    wait(600);
    fireEvent.mouseMove(surface(), { clientX: 550, clientY: 500, buttons: 1 });
    fireEvent.mouseUp(surface(), { clientX: 550, clientY: 500, button: 0 });
    fireEvent.mouseMove(surface(), { clientX: 60, clientY: 10 });
    expect(readout()).toBe('(0, 19)');
    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });
});

describe('a Long Rest from the token menu', () => {
  it('is offered the DM for a creature with no character sheet, and asks the server', async () => {
    render(<MapCanvas />);
    show(goblin());
    fireEvent.contextMenu(surface(), at(0, 19));
    await act(async () => { fireEvent.click(screen.getByText('Long Rest')); });
    expect(sentOf('combat.rest')).toEqual([{ tokenId: 'tok-goblin' }]);
    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });

  it('is not offered for a token with a character sheet', () => {
    render(<MapCanvas />);
    show(token('tok-hero', 'Hero', 0, 19, { characterId: 'hero', type: TokenType.PLAYER }));
    fireEvent.contextMenu(surface(), at(0, 19));
    expect(screen.getByText('Remove from Map')).toBeInTheDocument();
    expect(screen.queryByText('Long Rest')).not.toBeInTheDocument();
  });
});

describe('a tap that could mean several creatures', () => {
  // At 100% two neighbours are two fingers apart; a small grid stands in for a phone showing the whole board.
  const small = { ...MAP, gridSize: 14 } as CampaignMap;
  const on = (x: number, y: number) => ({ clientX: x * 14 + 7, clientY: (19 - y) * 14 + 7 });
  const tap = (point: { clientX: number; clientY: number }) => {
    fireEvent.touchStart(surface(), { touches: [point] });
    return fireEvent.touchEnd(surface(), { touches: [], changedTouches: [point] });
  };
  const several = () => {
    h.set({ currentMap: small });
    render(<MapCanvas />);
    show(token('a', 'Skeleton 1', 5, 10), token('b', 'Skeleton 2', 6, 10), token('c', 'Skeleton 3', 12, 10));
  };

  it('offers their names on touch, and picks up the one chosen', () => {
    several();
    // The browser's own mouse events of the tap are called off.
    expect(tap(on(5, 10))).toBe(false);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Skeleton 1', 'Skeleton 2', 'None of these']);
    expect(sentOf('token.move.start')).toEqual([]);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Skeleton 2' }));
    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'b', mapId: 'map-a' }]);
    expect(screen.queryByRole('menu', { name: 'Which one?' })).toBeNull();
  });

  it('offers a player their own among them', () => {
    several();
    h.set({ userRole: 'PLAYER' });
    show(token('a', 'Mira', 5, 10, { type: TokenType.PLAYER, controlledBy: 'me' }), token('b', 'Skeleton 2', 6, 10));
    tap(on(5, 10));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mira' }));
    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'a', mapId: 'map-a' }]);
  });

  it('leaves a tap on one creature, and every click of a mouse, as they were', () => {
    several();
    expect(tap(on(12, 10))).toBe(true);
    click(on(5, 10));
    expect(screen.queryByRole('menu', { name: 'Which one?' })).toBeNull();
    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'a', mapId: 'map-a' }]);
  });

  it('closes at a tap elsewhere', () => {
    several();
    tap(on(5, 10));
    expect(tap(on(1, 1))).toBe(false);
    expect(screen.queryByRole('menu', { name: 'Which one?' })).toBeNull();
  });
});
