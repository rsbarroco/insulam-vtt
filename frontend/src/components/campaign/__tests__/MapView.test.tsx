/**
 * Which view of the map a viewer gets, and that tile heights sent by the
 * server reach the map whichever view is on screen.
 *
 * The two canvases are replaced by labels; what is checked is which one is
 * mounted, that everyone is offered the switch on every map, and that the
 * DM's preview outlives it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { CampaignMap } from '@/types';
import type { PreviewChoice } from '../usePreviewChoice';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const handlers = new Map<string, Set<(data: never) => void>>();
  const state = { userRole: 'DM' as string, currentMap: null as unknown };
  let version = 0;
  const raw = {
    on(event: string, fn: (data: never) => void) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(fn);
    },
    off(event: string, fn: (data: never) => void) {
      handlers.get(event)?.delete(fn);
    },
  };
  const notify = () => {
    version++;
    listeners.forEach((l) => l());
  };
  return {
    state,
    handlers,
    raw,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    snapshot: () => version,
    set(patch: Partial<typeof state>) {
      Object.assign(state, patch);
      notify();
    },
    setCurrentMap(next: unknown) {
      state.currentMap =
        typeof next === 'function' ? (next as (m: unknown) => unknown)(state.currentMap) : next;
      notify();
    },
    deliver(event: string, data: unknown) {
      handlers.get(event)?.forEach((fn) => fn(data as never));
    },
    socket: { getSocket: () => raw },
  };
});

vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.currentMap,
        setCurrentMap: h.setCurrentMap,
        userRole: h.state.userRole,
      };
    },
  };
});
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: h.socket }) }));
// Each view shows the switch to the other in its own toolbar.
vi.mock('@/components/campaign/MapCanvas', () => ({
  default: ({ viewSwitch, preview }: { viewSwitch?: ReactNode; preview: PreviewChoice }) => (
    <div>
      top-down canvas
      {viewSwitch}
      <button onClick={() => preview.setOn(!preview.on)}>
        {preview.on ? 'previewing' : 'preview'}
      </button>
    </div>
  ),
}));
vi.mock('@/components/campaign/TacticalMapCanvas', () => ({
  default: ({ viewSwitch, preview }: { viewSwitch?: ReactNode; preview: PreviewChoice }) => (
    <div>
      tactical canvas
      {viewSwitch}
      <button onClick={() => preview.setOn(!preview.on)}>
        {preview.on ? 'previewing' : 'preview'}
      </button>
    </div>
  ),
}));
vi.mock('@/components/campaign/TurnBar', () => ({ default: () => null }));
vi.mock('@/components/campaign/ReactionPrompt', () => ({ default: () => null }));

import MapView from '../MapView';

const map = (over: Partial<CampaignMap> = {}): CampaignMap =>
  ({
    id: 'map-1',
    name: 'Keep',
    width: 2,
    height: 2,
    gridSize: 50,
    fogEnabled: false,
    lightingEnabled: false,
    tokens: [],
    ...over,
  }) as CampaignMap;

async function renderView() {
  render(<MapView />);
  await screen.findByText(/canvas$/);
}

const switchTo = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  h.handlers.clear();
  h.set({ userRole: 'DM', currentMap: map() });
});

describe('MapView', () => {
  it('starts in the tactical view and switches both ways', async () => {
    await renderView();
    expect(screen.getByText('tactical canvas')).toBeInTheDocument();
    expect(screen.queryByText('top-down canvas')).not.toBeInTheDocument();

    switchTo('Top-down view');
    expect(await screen.findByText('top-down canvas')).toBeInTheDocument();
    expect(screen.queryByText('tactical canvas')).not.toBeInTheDocument();

    switchTo('Tactical view');
    expect(await screen.findByText('tactical canvas')).toBeInTheDocument();
  });

  it.each([
    ['no fog and no lighting', {}],
    ['fog', { fogEnabled: true }],
    ['dynamic lighting', { lightingEnabled: true }],
    ['nothing said about fog', { fogEnabled: undefined }],
  ])('gives a player both views on a map with %s', async (_, over) => {
    h.set({ userRole: 'PLAYER', currentMap: map(over) });
    await renderView();
    expect(screen.getByText('tactical canvas')).toBeInTheDocument();

    switchTo('Top-down view');
    expect(await screen.findByText('top-down canvas')).toBeInTheDocument();
  });

  it('keeps the view on screen when fog is switched on', async () => {
    h.set({ userRole: 'PLAYER' });
    await renderView();
    await screen.findByText('tactical canvas');

    act(() => h.setCurrentMap(map({ fogEnabled: true })));

    expect(screen.getByText('tactical canvas')).toBeInTheDocument();
  });

  it("keeps the DM's preview when the view is switched", async () => {
    await renderView();
    switchTo('preview');
    switchTo('Top-down view');
    await screen.findByText('top-down canvas');

    expect(screen.getByRole('button', { name: 'previewing' })).toBeInTheDocument();
  });

  it('takes in tile heights the server sends for this map', async () => {
    await renderView();
    const tileHeights = { cols: 2, rows: 2, heights: [0, 1, 2, 3] };

    act(() => h.deliver('heights:replaced', { mapId: 'map-1', tileHeights }));

    expect((h.state.currentMap as CampaignMap).tileHeights).toEqual(tileHeights);
  });

  it('makes the board flat when the server sends no heights', async () => {
    h.set({ currentMap: map({ tileHeights: { cols: 2, rows: 2, heights: [0, 1, 2, 3] } }) });
    await renderView();

    act(() => h.deliver('heights:replaced', { mapId: 'map-1', tileHeights: null }));

    expect((h.state.currentMap as CampaignMap).tileHeights).toBeNull();
  });

  it('ignores heights for another map, and heights it cannot read', async () => {
    await renderView();

    act(() =>
      h.deliver('heights:replaced', {
        mapId: 'other',
        tileHeights: { cols: 2, rows: 2, heights: [9, 9, 9, 9] },
      })
    );
    expect((h.state.currentMap as CampaignMap).tileHeights).toBeUndefined();

    act(() =>
      h.deliver('heights:replaced', {
        mapId: 'map-1',
        tileHeights: { cols: 2, rows: 2, heights: [1] },
      })
    );
    expect((h.state.currentMap as CampaignMap).tileHeights).toBeNull();
  });
});
