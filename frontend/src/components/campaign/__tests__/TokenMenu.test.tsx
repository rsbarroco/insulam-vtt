/**
 * The token menu, in the top-down and in the tactical view: who is offered
 * what, what the tactical view adds, and how the keyboard gets in and out.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CampaignMap, Token } from '@/types';

const h = vi.hoisted(() => {
  const raw = { on: () => raw, off: () => raw, emit: () => raw };
  return {
    role: 'DM',
    status: 'ACTIVE',
    raw,
    sent: [] as Array<[string, unknown]>,
    updateToken: vi.fn(),
    duplicateToken: vi.fn(),
    toast: vi.fn(),
    firstAid: vi.fn().mockResolvedValue({ ok: true, summary: 'Stable', success: true }),
    map: null as unknown,
  };
});

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: h.toast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/contexts/CampaignContext', () => {
  const noop = () => undefined;
  return {
    useCampaign: () => ({
      currentMap: h.map,
      setCurrentMap: noop,
      userRole: h.role,
      campaign: {
        id: 'c1',
        name: 'Test',
        status: h.status,
        gameSystem: 'DND_5E',
        memberships: [{ userId: 'me', role: h.role }],
        characters: [{ id: 'aldra', userId: 'me', name: 'Aldra' }],
        maps: [],
      },
      updateCampaignSpiritLayer: noop,
      dmViewBothPlanes: false,
      playerSpiritVisible: false,
      setPlayerSpiritVisible: noop,
      activeVibeEffect: null,
      activeAtmosphereEffect: null,
    }),
  };
});
vi.mock('@/contexts/WebSocketContext', () => {
  const client = new Proxy(
    {
      getSocket: () => h.raw,
      firstAid: h.firstAid,
      listCombatActions: () => Promise.resolve({ ok: true, actions: [] }),
    } as Record<string, unknown>,
    {
      get: (target, name: string) =>
        name in target
          ? target[name]
          : (payload: unknown) => {
              if (name.startsWith('emit')) h.sent.push([name, payload]);
            },
    }
  );
  return { useWebSocket: () => ({ socket: client, joinedEpoch: 1 }) };
});
vi.mock('@/services/map.service', () => ({ default: {} }));
vi.mock('@/services/api', () => {
  const client = { updateToken: h.updateToken, addToken: h.duplicateToken };
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import TacticalMapCanvas from '../TacticalMapCanvas';
import { useGameStore } from '@/stores/gameStore';
import { projectPoint } from '../map/iso/projection';

const MAP = {
  id: 'm1',
  name: 'Bridge',
  imageUrl: '',
  width: 10,
  height: 10,
  gridSize: 50,
  feetPerSquare: 5,
  tokens: [],
  wallSegments: [],
  lights: [],
  fogEnabled: false,
  lightingEnabled: false,
  globalIllumination: true,
  explorationEnabled: false,
} as unknown as CampaignMap;

const token = (id: string, name: string, x: number, extra: Partial<Token> = {}): Token =>
  ({
    id,
    name,
    imageUrl: '',
    position: { x, y: 9 },
    size: { width: 1, height: 1 },
    layer: 'token',
    visible: true,
    type: 'npc',
    rotation: 0,
    conditions: [],
    metadata: {},
    ...extra,
  }) as unknown as Token;
const goblin = () =>
  token('goblin', 'Goblin', 0, {
    disposition: 'hostile',
    hp: { current: 5, max: 7, temp: 2 },
  } as Partial<Token>);
const aldra = () =>
  token('hero', 'Aldra', 4, {
    type: 'player',
    characterId: 'aldra',
    controlledBy: 'me',
  } as Partial<Token>);

const stored = (id: string) => useGameStore.getState().tokens[id];
const show = (...tokens: Token[]) =>
  act(() => {
    useGameStore.getState().setTokens(tokens);
    useGameStore.getState().setCharacterHp('aldra', { current: 20, max: 30, temp: 0 });
  });

/** The screen point of a square's middle in the tactical view, before any fit: zoom 1, no pan. */
const square = (x: number, y: number) => {
  const at = projectPoint(x + 0.5, y + 0.5, 0, { cols: 10, rows: 10, gridSize: 50, rotation: 0 });
  return { clientX: at.x, clientY: at.y, pointerId: 1 };
};
const press = (at: object, button = 0) => {
  const board = screen.getByLabelText('Tactical view of Bridge');
  fireEvent.pointerDown(board, { ...at, button });
  fireEvent.pointerUp(board, { ...at, button });
};
const open = (name: string) => {
  const button = screen.getByRole('button', { name: new RegExp(`^${name} at `) });
  act(() => button.focus());
  fireEvent.click(button);
  return button;
};
const menu = (name: string) => within(screen.getByRole('dialog', { name: `${name}: actions` }));
const entries = (inside: { queryAllByRole: typeof screen.queryAllByRole }) =>
  inside.queryAllByRole('button').map((button) => button.textContent);

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => null,
    configurable: true,
  });
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.role = 'DM';
  h.status = 'ACTIVE';
  h.map = MAP;
  h.sent.length = 0;
  h.toast.mockReset();
  h.updateToken.mockReset().mockResolvedValue({});
  h.duplicateToken
    .mockReset()
    .mockImplementation((_c, _m, body) => Promise.resolve({ token: { ...body, id: 'copy' } }));
  useGameStore.getState().setTokens([]);
});

const SHARED_DM = [
  'Edit Token',
  'Add to Initiative',
  'Long Rest',
  'Duplicate Token',
  'Save as Template',
  'Hide from Players',
  'Obscure Identity',
  'Send to Spirit Realm',
  'Remove from Map',
];

describe('in the top-down view', () => {
  const rightClick = (x: number) => {
    const canvas = document.querySelector('canvas[class*="cursor-"]')!;
    fireEvent.contextMenu(canvas, { clientX: x * 50 + 10, clientY: 10 });
  };

  it('offers the DM the shared entries and turning by steps, and none of the board’s own', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0);
    for (const name of ['Rotate Left', 'Rotate Right', ...SHARED_DM])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Face north' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('in the tactical view', () => {
  it('leaves out Add to Initiative for a creature already in the order', () => {
    render(<TacticalMapCanvas onEditToken={() => {}} />);
    show(goblin());
    const { combat } = useGameStore.getState();
    act(() =>
      useGameStore.setState({
        combat: { ...combat, combatants: [{ tokenId: goblin().id } as (typeof combat.combatants)[number]] },
      })
    );
    open('Goblin');
    expect(menu('Goblin').getByRole('button', { name: 'Edit Token' })).toBeInTheDocument();
    expect(menu('Goblin').queryByRole('button', { name: 'Add to Initiative' })).toBeNull();
    act(() => useGameStore.setState({ combat }));
  });

  it('offers the DM the same entries, with the board’s own in place of turning by steps', () => {
    const onEditToken = vi.fn();
    render(<TacticalMapCanvas onEditToken={onEditToken} />);
    show(goblin());
    open('Goblin');
    for (const name of SHARED_DM)
      expect(menu('Goblin').getByRole('button', { name })).toBeInTheDocument();
    expect(menu('Goblin').queryByRole('button', { name: 'Rotate Left' })).toBeNull();
    fireEvent.click(menu('Goblin').getByRole('button', { name: 'Edit Token' }));
    expect(onEditToken).toHaveBeenCalledWith(expect.objectContaining({ id: 'goblin' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('changes a creature’s hit points, temporary ones first, adding quick presses up', async () => {
    render(<TacticalMapCanvas />);
    show(goblin());
    open('Goblin');
    const hurt = menu('Goblin').getByRole('button', { name: 'Take 1 damage' });
    fireEvent.click(hurt);
    fireEvent.click(hurt);
    fireEvent.click(hurt);
    expect(stored('goblin').hp).toEqual({ current: 4, max: 7, temp: 0 });
    expect(h.updateToken).toHaveBeenLastCalledWith('c1', 'm1', 'goblin', {
      hp: { current: 4, max: 7, temp: 0 },
    });
    expect(menu('Goblin').getByRole('status')).toHaveTextContent('4 / 7 hit points');
  });

  it('turns it to face a way, and back when the server refuses', async () => {
    render(<TacticalMapCanvas />);
    show(goblin());
    open('Goblin');
    const west = () => menu('Goblin').getByRole('button', { name: 'Face west' });
    fireEvent.click(west());
    expect(h.updateToken).toHaveBeenLastCalledWith('c1', 'm1', 'goblin', { facing: 3 });
    expect(west()).toHaveAttribute('aria-pressed', 'true');

    h.updateToken.mockRejectedValueOnce(new Error('no'));
    fireEvent.click(menu('Goblin').getByRole('button', { name: 'Face north' }));
    await waitFor(() => expect(stored('goblin').facing).toBe(3));
    expect(h.toast).toHaveBeenCalledWith('Could not turn the token', 'error');
  });

  it('marks conditions and sets the speed', async () => {
    render(<TacticalMapCanvas />);
    show(goblin());
    open('Goblin');
    fireEvent.click(menu('Goblin').getByRole('button', { name: /^Conditions/ }));
    fireEvent.click(menu('Goblin').getByRole('button', { name: 'Prone' }));
    expect(stored('goblin').conditions).toEqual(['Prone']);

    fireEvent.click(menu('Goblin').getByRole('button', { name: /^Speed/ }));
    fireEvent.change(menu('Goblin').getByLabelText('Speed (feet)'), { target: { value: '25' } });
    fireEvent.click(menu('Goblin').getByRole('button', { name: 'Save' }));
    expect(h.updateToken).toHaveBeenLastCalledWith('c1', 'm1', 'goblin', {
      metadata: { tactical: { speed: 25 } },
    });
    // The form is gone; its entry has the focus.
    expect(menu('Goblin').getByRole('button', { name: /^Speed: ?25 ft/ })).toHaveFocus();
  });

  it('offers a player their own token’s part, and nothing that is the DM’s', () => {
    h.role = 'PLAYER';
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    open('Aldra');
    const names = entries(menu('Aldra'));
    expect(names).toEqual(expect.arrayContaining(['View Character Sheet', 'Roll...', 'North']));
    for (const name of [...SHARED_DM, 'Speed'])
      expect(names.some((entry) => entry?.startsWith(name))).toBe(false);
    // Its hit points are on the sheet, which the player owns.
    fireEvent.click(menu('Aldra').getByRole('button', { name: 'Regain 5 hit points' }));
    expect(h.sent).toContainEqual(['emitCharacterHpUpdate', { characterId: 'aldra', delta: 5 }]);
    expect(h.updateToken).not.toHaveBeenCalled();
  });

  it('lists no token a spectator can do nothing with', () => {
    h.role = 'SPECTATOR';
    render(<TacticalMapCanvas />);
    show(goblin());
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('opens the attack menu for a player at once on a creature they can only attack', () => {
    h.role = 'PLAYER';
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    press(square(0, 9));
    expect(screen.getByRole('dialog', { name: 'Aldra attacks Goblin' })).toBeInTheDocument();
    // Aldra was not picked up for it.
    expect(h.sent).toEqual([]);
  });

  it('offers first aid from a dying character’s menu, to one beside it', () => {
    const ally = (x: number) => token('ally', 'Brina', x, { type: 'player', controlledBy: 'me' } as Partial<Token>);
    const fallen = (down: 'dying' | 'stable', x: number) => {
      show(aldra(), ally(x));
      act(() => useGameStore.getState().setCharacterHp('aldra', { current: 0, max: 30, temp: 0, down }));
      open('Aldra');
      return menu('Aldra').queryByRole('button', { name: 'Give first aid with Brina' });
    };
    h.role = 'PLAYER';
    render(<TacticalMapCanvas />);
    expect(fallen('stable', 5)).toBeNull();
    act(() => void fireEvent.keyDown(document.activeElement!, { key: 'Escape' }));
    expect(fallen('dying', 7)).toBeNull();
    act(() => void fireEvent.keyDown(document.activeElement!, { key: 'Escape' }));
    fireEvent.click(fallen('dying', 5)!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.firstAid).toHaveBeenCalledWith('ally', 'hero');
  });

  it('attacks the creature a carried token is clicked on, and can still move there as the DM', () => {
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    press(square(4, 9));
    press(square(0, 9));
    const attack = within(screen.getByRole('dialog', { name: 'Aldra attacks Goblin' }));
    expect(h.sent.map(([event]) => event)).toEqual(['emitTokenMoveStart']);
    fireEvent.click(attack.getByRole('button', { name: 'Move here instead' }));
    expect(h.sent[h.sent.length - 1]).toEqual([
      'emitTokenMoveEnd',
      expect.objectContaining({ tokenId: 'hero', x: 0, y: 9 }),
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('goes from the attack menu to the target’s own, letting go of the attacker', () => {
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    press(square(4, 9));
    press(square(0, 9), 2);
    fireEvent.click(screen.getByRole('button', { name: 'Other actions…' }));
    expect(menu('Goblin').getByRole('button', { name: 'Edit Token' })).toBeInTheDocument();
    expect(h.sent[h.sent.length - 1]?.[0]).toBe('emitTokenMove');
    expect(screen.queryByText(/^Click a square/)).toBeNull();
  });

  it('takes the keyboard in, moves by arrows, and gives focus back on Escape', async () => {
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    const button = open('Goblin');
    await waitFor(() => expect(screen.getByText('Goblin', { selector: 'p' })).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(menu('Goblin').getByRole('button', { name: 'Take 10 damage' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(menu('Goblin').getByRole('button', { name: 'Remove from Map' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();

    fireEvent.keyDown(button, { key: 'ArrowRight' });
    expect(document.activeElement).toHaveTextContent(/^Aldra/);
  });

  it('closes when the DM starts building the scene', () => {
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    open('Goblin');
    fireEvent.click(screen.getByRole('button', { name: 'Build the scene' }));
    expect(screen.queryByRole('dialog', { name: /Goblin/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove from Map' })).toBeNull();
  });

  it('closes when its token goes', () => {
    render(<TacticalMapCanvas />);
    show(goblin(), aldra());
    open('Goblin');
    act(() => useGameStore.getState().removeToken('goblin'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
