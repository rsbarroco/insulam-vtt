/**
 * What the tactical view is given of the map for each viewer: from the events
 * the server sends, the squares, heights, scenery, creatures, walls and doors
 * a player may know, everything for the DM, and in a preview what the player
 * looked through would have.
 */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignMap, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import type { WallSegment } from '@/types/walls';
import type { PreviewSelection } from '../previewSelection';

const h = vi.hoisted(() => {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const emit = vi.fn();
  const io = {
    emit,
    on: (event: string, fn: (data: unknown) => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(fn);
    },
    off: (event: string, fn: (data: unknown) => void) => handlers.get(event)?.delete(fn),
  };
  return {
    handlers,
    emit,
    role: 'PLAYER',
    socket: { getSocket: () => io },
    campaign: {
      spiritLayerEnabled: false,
      memberships: [{ userId: 'pim', role: 'PLAYER', user: { displayName: 'Pim' } }],
    },
    user: { id: 'pim' },
  };
});
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: h.campaign, userRole: h.role }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: h.socket, joinedEpoch: 1 }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));

import { wallPieces } from '../iso/drawMapWalls';
import { cellSight, SEEN, UNKNOWN } from '../iso/sceneSight';
import { blankScene, type SceneProp } from '@/utils/mapScene';
import { useMapSight } from '../iso/useMapSight';

const COLS = 8;
const ROWS = 4;
const G = 50;
const token = (id: string, x: number, y: number, over: Partial<Token> = {}): Token =>
  ({
    id,
    name: id,
    position: { x, y },
    size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN,
    type: TokenType.NPC,
    visible: true,
    controlledBy: null,
    characterId: null,
    sightRadius: 0,
    ...over,
  }) as Token;
const hero = token('hero', 1, 1, { controlledBy: 'pim', type: TokenType.PLAYER });
const near = token('near', 2, 2);
const far = token('far', 6, 1);
const hidden = token('hidden', 1, 2, { visible: false });
const tokens = [hero, near, far, hidden];

/** A wall down the middle with a door beside row 2 from the top (cell y 1). */
const door: WallSegment = {
  id: 'door',
  x1: 4 * G,
  y1: 2 * G,
  x2: 4 * G,
  y2: 3 * G,
  type: 'door-closed',
};
const walls: WallSegment[] = [
  { id: 'up', x1: 4 * G, y1: 0, x2: 4 * G, y2: 2 * G, type: 'wall' },
  door,
  { id: 'down', x1: 4 * G, y1: 3 * G, x2: 4 * G, y2: 4 * G, type: 'wall' },
];
const map = (over: Partial<CampaignMap>): CampaignMap =>
  ({
    id: 'map-1',
    width: COLS,
    height: ROWS,
    gridSize: G,
    fogEnabled: false,
    lightingEnabled: false,
    globalIllumination: true,
    explorationEnabled: true,
    wallSegments: walls,
    lights: [],
    ...over,
  }) as CampaignMap;
const heights = { cols: COLS, rows: ROWS, heights: new Array(COLS * ROWS).fill(3) };

const quiet = { on: false, setOn: () => {}, selection: null, setSelection: () => {} };
const show = (over: Partial<CampaignMap>, selection: PreviewSelection | null = null) =>
  renderHook(
    (props: { map: CampaignMap }) =>
      useMapSight({
        map: props.map,
        tokens,
        heights: heights as never,
        built: null,
        preview: selection ? { ...quiet, on: true, selection } : quiet,
        editing: false,
      }),
    { initialProps: { map: map(over) } }
  );
const deliver = (event: string, data: object) =>
  act(() => h.handlers.get(event)?.forEach((fn) => fn({ mapId: 'map-1', ...data })));
const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id);

beforeEach(() => {
  h.handlers.clear();
  h.emit.mockClear();
  h.role = 'PLAYER';
});

describe('a player', () => {
  it('is given the map untouched where there is no fog and no lighting', () => {
    const { result } = show({});
    expect(result.current.sight).toBeNull();
    expect(result.current.heights).toBe(heights);
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near', 'far']);
    expect(ids(result.current.walls)).toEqual(['up', 'door', 'down']);
  });

  it('knows nothing of a fogged map but its own square until the fog arrives', () => {
    const { result } = show({ fogEnabled: true });
    expect(h.emit).toHaveBeenCalledWith('fog:request_state', { mapId: 'map-1' });
    expect([...result.current.sight!.cells].filter((cell) => cell !== UNKNOWN)).toHaveLength(1);
    expect(cellSight(result.current.sight, { x: 1, y: 1 })).toBe(SEEN);
    expect(ids(result.current.visibleTokens)).toEqual(['hero']);
    expect(result.current.heights!.heights.filter((height) => height > 0)).toHaveLength(1);

    // The square creature `near` stands on, then one the DM covers again.
    deliver('fog:cells', { revealedCells: [COLS + 2] });
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near']);
    deliver('fog:cells', { mapId: 'other', revealedCells: [] });
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near']);
    deliver('fog:cells', { revealedCells: [] });
    expect(ids(result.current.visibleTokens)).toEqual(['hero']);
  });

  it('is hidden from at once when fog or lighting is switched on', () => {
    const { result, rerender } = show({});
    rerender({ map: map({ fogEnabled: true }) });
    expect(cellSight(result.current.sight, { x: 6, y: 1 })).toBe(UNKNOWN);
    rerender({ map: map({ lightingEnabled: true }) });
    expect(cellSight(result.current.sight, { x: 6, y: 1 })).toBe(UNKNOWN);
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near']);
  });

  it('sees through a door once the server says it is open', () => {
    const { result } = show({ lightingEnabled: true });
    // Under lighting only the door it can see is shown, not the walls.
    expect(ids(result.current.walls)).toEqual(['door']);

    act(() => result.current.toggleDoor(door));
    expect(h.emit).toHaveBeenCalledWith('wall:update', {
      mapId: 'map-1',
      segment: { ...door, type: 'door-open' },
    });
    expect(cellSight(result.current.sight, { x: 6, y: 1 })).toBe(UNKNOWN);

    deliver('wall:updated', { segment: { ...door, type: 'door-open' } });
    expect(cellSight(result.current.sight, { x: 6, y: 1 })).toBe(SEEN);
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near', 'far']);
  });

  it('reports what it has seen once, after its memory has arrived', () => {
    vi.useFakeTimers();
    try {
      show({ lightingEnabled: true });
      const reports = () =>
        h.emit.mock.calls
          .filter(([event]) => event === 'exploration:reveal')
          .map(([, data]) => data);
      act(() => void vi.advanceTimersByTime(1000));
      expect(reports()).toEqual([]);

      deliver('exploration:state', { userId: 'pim', cells: [0, 1] });
      act(() => void vi.advanceTimersByTime(1000));
      expect(reports()).toHaveLength(1);
      const { cells, userId } = reports()[0];
      expect(userId).toBe('pim');
      // The rest of the near half: 4 columns by 4 rows, but for the two it knew.
      expect([...cells].sort((a: number, b: number) => a - b)).toEqual([
        2, 3, 8, 9, 10, 11, 16, 17, 18, 19, 24, 25, 26, 27,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a spectator', () => {
  it('is offered no door', () => {
    h.role = 'SPECTATOR';
    const { result } = show({});
    const view = { cols: COLS, rows: ROWS, gridSize: G, rotation: 0 as const };
    const pieces = wallPieces(result.current.walls, view, null, null);
    expect(pieces.size).toBeGreaterThan(0);
    for (let x = -300; x < 600; x += 10)
      for (let y = 0; y < 800; y += 10)
        expect(result.current.doorUnder({ x, y }, view, pieces, 12)).toBeNull();
  });
});

describe('the DM', () => {
  beforeEach(() => {
    h.role = 'DM';
  });

  it('sees all of a lit and fogged map, hidden creatures too', () => {
    const { result } = show({ fogEnabled: true, lightingEnabled: true });
    expect(result.current.sight).toBeNull();
    expect(result.current.heights).toBe(heights);
    expect(ids(result.current.visibleTokens)).toEqual(ids(tokens));
    expect(result.current.offersPreview).toBe(true);

    deliver('fog:updated', {
      fogState: { fogCols: COLS, fogRows: ROWS, cellPx: G, revealed: new Array(32).fill(false) },
    });
    // The fog is marked, and hides nothing.
    expect([...result.current.sight!.cells].every((cell) => cell === SEEN)).toBe(true);
    expect(result.current.heights).toBe(heights);
    expect(ids(result.current.visibleTokens)).toEqual(ids(tokens));
  });

  it('sees in a preview what that player would, a locked door as a closed one', () => {
    const locked = walls.map((wall) =>
      wall.id === 'door' ? { ...wall, type: 'door-locked' as const } : wall
    );
    const { result } = show(
      { lightingEnabled: true, wallSegments: locked },
      {
        kind: 'player',
        userId: 'pim',
      }
    );
    expect(ids(result.current.visibleTokens)).toEqual(['hero', 'near']);
    expect(cellSight(result.current.sight, { x: 6, y: 1 })).toBe(UNKNOWN);
    expect(result.current.walls).toEqual([door]);
    expect(h.emit).toHaveBeenCalledWith('exploration:request', { mapId: 'map-1', userId: 'pim' });
  });
});

describe('the scenery of a built map', () => {
  const house: SceneProp = { id: 'house', kind: 'houseSmall', x: 3, y: 0, turn: 0 };
  const lamp: SceneProp = { id: 'lamp', kind: 'lamp', x: 5, y: 0, turn: 0, light: true };
  const chair: SceneProp = { id: 'bench', kind: 'bench', x: 4, y: 0, turn: 0 };
  type Shown = { tokens: Token[]; editing: boolean; roofs?: boolean };
  const see = (props: SceneProp[], over: Partial<CampaignMap> = {}, more = {}) => {
    const built = {
      scene: { ...blankScene(COLS, ROWS, 'grass'), props, ...(more as { rules?: true }) },
      ghost: null,
      chosen: null,
      showHeld: false,
    };
    const on = map({ wallSegments: [], ...over });
    return renderHook(
      (props: Shown) => useMapSight({ map: on, heights: null, built, preview: quiet, ...props }),
      { initialProps: { tokens: [hero, far], editing: false } as Shown }
    );
  };

  it('hides what stands behind a house on a lit map, and shows the house itself whole', () => {
    const { result } = see([house], { lightingEnabled: true });
    expect(ids(result.current.visibleTokens)).toEqual(['hero']);
    expect(result.current.built!.scene.props).toEqual([house]);
    const off = see([house], { lightingEnabled: true }, { rules: undefined });
    expect(ids(off.result.current.visibleTokens)).toEqual(['hero', 'far']);
  });

  it('lights the dark with a lamp whose switch is on', () => {
    const dark = { lightingEnabled: true, globalIllumination: false };
    expect(ids(see([lamp], dark).result.current.visibleTokens)).toEqual(['hero', 'far']);
    const out = { ...lamp, light: undefined };
    expect(ids(see([out], dark).result.current.visibleTokens)).toEqual(['hero']);
  });

  it('takes the roof off a room while someone stands in it, and for the DM who builds', () => {
    const room = { ...house, room: true as const };
    const { result, rerender } = see([room, chair]);
    // Under its roof, what stands inside is not drawn through it.
    expect([...result.current.built!.hidden!]).toEqual(['bench']);
    rerender({ tokens: [hero, token('guest', 4, 0)], editing: false });
    expect([...result.current.built!.hidden!]).toEqual(['house']);

    h.role = 'DM';
    const dm = see([room, chair]);
    dm.rerender({ tokens: [hero], editing: true });
    expect([...dm.result.current.built!.hidden!]).toEqual(['house']);
    dm.rerender({ tokens: [hero], editing: true, roofs: true });
    expect([...dm.result.current.built!.hidden!]).toEqual(['bench']);
  });

  it('gives no hint of a piece the player has not found', () => {
    const { result } = see([house, { ...chair, kind: 'barrel', id: 'barrel', x: 7 }], {
      fogEnabled: true,
    });
    expect(result.current.rules!.scenery?.pieces ?? []).toEqual([]);
    expect(result.current.rules!.rough.size).toBe(0);
    deliver('fog:cells', { revealedCells: [(ROWS - 1) * COLS + 7] });
    expect(result.current.rules!.scenery!.pieces.map(({ label }) => label)).toEqual(['barrel']);
    expect([...result.current.rules!.rough]).toEqual([7]);
  });
});
