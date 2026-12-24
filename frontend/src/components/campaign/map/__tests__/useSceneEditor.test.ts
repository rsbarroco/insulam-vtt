/**
 * Building a scene from the tactical view: a drag is one change, saved when it
 * ends, undone and redone as one; saves never overtake each other; and what a
 * drag did is dropped when a second finger lands.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({ setMapScene: vi.fn() }));
vi.mock('@/services/api', () => ({ default: { setMapScene: h.setMapScene } }));

import { blankScene, type MapScene, type SceneProp } from '@/utils/mapScene';
import type { WallSegment } from '@/types/walls';
import { editWalls } from '../iso/sceneEdits';
import { projectPoint, type IsoView } from '../iso/projection';
import { useSceneEditor } from '../iso/useSceneEditor';

const COLS = 6;
const ROWS = 4;
const VIEW: IsoView = { cols: COLS, rows: ROWS, gridSize: 50, rotation: 0 };
const IRRELEVANT = { x: -999, y: -999 };
const crate: SceneProp = { id: 'a', kind: 'crate', x: 1, y: 1, turn: 0 };

function setup(
  stored: MapScene | null = blankScene(COLS, ROWS, 'grass'),
  walls?: () => WallSegment[],
  seen: IsoView | null = null
) {
  const onError = vi.fn();
  const onSaved = vi.fn();
  const view = renderHook(
    (props: { stored: MapScene | null; mapId: string }) =>
      useSceneEditor({
        campaignId: 'camp',
        mapId: props.mapId,
        cols: COLS,
        rows: ROWS,
        stored: props.stored,
        heights: null,
        view: seen,
        walls,
        onError,
        onSaved,
      }),
    { initialProps: { stored, mapId: 'map' } }
  );
  onSaved.mockImplementation((_map: string, scene: MapScene | null) =>
    view.rerender({ stored: scene, mapId: 'map' })
  );
  act(() => view.result.current.setOpen(true));
  const press = (x: number, y: number) =>
    act(() => void view.result.current.pointerDown({ x, y }, IRRELEVANT));
  const move = (x: number, y: number) => act(() => view.result.current.pointerMove({ x, y }));
  const lift = (gone = false) => act(async () => view.result.current.pointerUp(gone));
  const now = () => view.result.current.built!.scene;
  return { ...view, onError, onSaved, press, move, lift, now };
}

const grounds = (scene: MapScene) => scene.ground.filter((ground) => ground !== 1).length;

beforeEach(() => {
  h.setMapScene.mockReset();
  h.setMapScene.mockImplementation(
    async (_c: string, _m: string, ground: number[], props: SceneProp[]) => ({
      scene: { cols: COLS, rows: ROWS, ground, props },
      tileHeights: null,
    })
  );
});

describe('painting ground', () => {
  it('shows at once, saves once when the drag ends, and is undone and redone whole', async () => {
    const t = setup();
    act(() => t.result.current.setGround('water'));
    t.press(0, 0);
    t.move(4, 0);
    expect(grounds(t.now())).toBe(5);
    expect(h.setMapScene).not.toHaveBeenCalled();
    await t.lift();
    expect(h.setMapScene).toHaveBeenCalledTimes(1);
    expect(t.onSaved).toHaveBeenCalledWith('map', expect.objectContaining({ cols: COLS }), null);

    await act(async () => t.result.current.undo());
    expect(grounds(t.now())).toBe(0);
    expect(t.result.current.canUndo).toBe(false);
    await act(async () => t.result.current.redo());
    expect(grounds(t.now())).toBe(5);
    expect(h.setMapScene).toHaveBeenCalledTimes(3);
  });

  it('forgets what could be redone after a new change', async () => {
    const t = setup();
    act(() => t.result.current.setGround('water'));
    t.press(0, 0);
    await t.lift();
    await act(async () => t.result.current.undo());
    expect(t.result.current.canRedo).toBe(true);
    t.press(3, 3);
    await t.lift();
    expect(t.result.current.canRedo).toBe(false);
  });

  it('drops the drag when a second finger lands', async () => {
    const t = setup();
    act(() => t.result.current.setGround('water'));
    t.press(0, 0);
    t.move(3, 0);
    await t.lift(true);
    expect(grounds(t.now())).toBe(0);
    expect(h.setMapScene).not.toHaveBeenCalled();
    expect(t.result.current.canUndo).toBe(false);
  });

  it('starts a scene on a map that has none', async () => {
    const t = setup(null);
    t.press(2, 2);
    await t.lift();
    expect(h.setMapScene.mock.calls[0][2]).toHaveLength(COLS * ROWS);
    expect(t.now().ground.filter((ground) => ground === 1)).toHaveLength(1);
  });

  it('sends one save at a time and only the newest after it', async () => {
    const t = setup();
    let finish!: () => void;
    h.setMapScene.mockImplementationOnce(
      (_c: string, _m: string, ground: number[], props: SceneProp[]) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ scene: { cols: COLS, rows: ROWS, ground, props }, tileHeights: null });
        })
    );
    act(() => t.result.current.setGround('water'));
    for (const x of [0, 1, 2]) {
      t.press(x, 0);
      await t.lift();
    }
    expect(h.setMapScene).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(h.setMapScene).toHaveBeenCalledTimes(2);
    expect(h.setMapScene.mock.calls[1][2].filter((ground: number) => ground !== 1)).toHaveLength(3);
    expect(t.onSaved).toHaveBeenCalledTimes(1);
  });

  it('shows what is stored again when a save fails', async () => {
    const t = setup();
    h.setMapScene.mockRejectedValueOnce(new Error('no'));
    act(() => t.result.current.setGround('lava'));
    t.press(0, 0);
    await t.lift();
    expect(t.onError).toHaveBeenCalled();
    expect(grounds(t.now())).toBe(0);
  });
});

describe('scenery', () => {
  it('is aimed while pressed and placed when let go', async () => {
    const t = setup();
    act(() => t.result.current.pickKind('oak'));
    t.press(0, 0);
    t.move(3, 2);
    expect(t.result.current.built?.ghost).toMatchObject({ kind: 'oak', x: 3, y: 2 });
    expect(t.now().props).toHaveLength(0);
    await t.lift();
    expect(t.now().props).toMatchObject([{ kind: 'oak', x: 3, y: 2, blocks: true }]);
  });

  it('lays a wall along the drag, as one change', async () => {
    const t = setup();
    act(() => t.result.current.pickKind('wall'));
    t.press(0, 1);
    t.move(3, 1);
    await t.lift();
    expect(t.now().props.map((prop) => prop.x)).toEqual([0, 1, 2, 3]);
    await act(async () => t.result.current.undo());
    expect(t.now().props).toHaveLength(0);
  });

  it('is chosen, moved, turned and removed, each undone by itself', async () => {
    const t = setup({ ...blankScene(COLS, ROWS, 'grass'), props: [crate] });
    act(() => t.result.current.setTool('pick'));
    t.press(1, 1);
    expect(t.result.current.chosen?.id).toBe('a');
    t.move(4, 2);
    // While it is moved, only the piece in hand shows.
    expect(t.now().props).toHaveLength(0);
    expect(t.result.current.built?.ghost).toMatchObject({ x: 4, y: 2 });
    await t.lift();
    expect(t.now().props).toMatchObject([{ id: 'a', x: 4, y: 2 }]);
    await act(async () => t.result.current.turn());
    expect(t.now().props[0].turn).toBe(1);
    await act(async () => t.result.current.deleteChosen());
    expect(t.now().props).toHaveLength(0);

    await act(async () => t.result.current.undo());
    await act(async () => t.result.current.undo());
    await act(async () => t.result.current.undo());
    expect(t.now().props).toEqual([crate]);
  });

  it('leaves the map to be moved when nothing is under the hand', () => {
    const t = setup();
    act(() => t.result.current.setTool('pick'));
    let used = true;
    act(() => {
      used = t.result.current.pointerDown({ x: 5, y: 3 }, IRRELEVANT);
    });
    expect(used).toBe(false);
  });

  it('clears everything for another map', async () => {
    const t = setup();
    t.press(0, 0);
    act(() => t.result.current.setGround('water'));
    t.move(3, 0);
    await t.lift();
    t.rerender({ stored: null, mapId: 'other' });
    expect(t.result.current.canUndo).toBe(false);
  });
});

describe('walls, areas and the rules', () => {
  /** A server that keeps the walls, and a page that has them from it. */
  function withServer(stored = blankScene(COLS, ROWS, 'grass'), seen: IsoView | null = null) {
    const kept = { walls: [] as WallSegment[], heights: null as number[] | null };
    h.setMapScene.mockImplementation(async (_c, _m, ground, props, more) => {
      if (more?.walls) {
        const remove = kept.walls.filter(({ id }) => more.walls.remove.includes(id));
        kept.walls = editWalls(kept.walls, { add: more.walls.add, remove });
      }
      return {
        scene: {
          cols: COLS,
          rows: ROWS,
          ground,
          props,
          ...(more?.rules ? { rules: true } : {}),
          ...(more?.wallMaterial ? { wallMaterial: more.wallMaterial } : {}),
          ...(more?.backdrop ? { backdrop: more.backdrop } : {}),
        },
        tileHeights: null,
        ...(more?.walls ? { walls: kept.walls } : {}),
      };
    });
    return { kept, t: setup(stored, () => kept.walls, seen) };
  }
  const house: SceneProp = { id: 'h', kind: 'houseSmall', x: 0, y: 0, turn: 0, blocks: true };

  it('makes a room of a house with its walls in one step, undone and redone with it', async () => {
    const { kept, t } = withServer({ ...blankScene(COLS, ROWS, 'grass'), props: [house] });
    act(() => t.result.current.setTool('pick'));
    t.press(0, 0);
    await t.lift();
    await act(async () => t.result.current.setRoom(true));
    expect(t.now().props[0].room).toBe(true);
    const around = kept.walls.length;
    expect(around).toBeGreaterThan(3);
    // Once saved, nothing is held ahead of the map's own walls.
    expect(t.result.current.wallEdit).toBeNull();

    await act(async () => t.result.current.undo());
    expect(kept.walls).toEqual([]);
    expect(t.now().props[0].room).toBeUndefined();
    await act(async () => t.result.current.redo());
    expect(kept.walls).toHaveLength(around);

    await act(async () => t.result.current.deleteChosen());
    expect(kept.walls).toEqual([]);
  });

  it('copies an area, turns it and puts it down, and clears it', async () => {
    const { t } = withServer({ ...blankScene(COLS, ROWS, 'grass'), props: [crate] });
    act(() => t.result.current.setTool('select'));
    t.press(1, 1);
    t.move(2, 1);
    await t.lift();
    expect(t.result.current.area).toEqual({ x: 1, y: 1, width: 2, height: 1 });
    expect(t.result.current.cut()?.props).toHaveLength(1);
    act(() => t.result.current.copyArea());
    expect(t.result.current.tool).toBe('stamp');
    act(() => t.result.current.turn());
    expect(t.result.current.hand).toMatchObject({ cols: 1, rows: 2 });
    t.press(4, 1);
    await t.lift();
    expect(t.now().props).toHaveLength(2);
    expect(t.now().props[1]).toMatchObject({ kind: 'crate', x: 4, turn: 1 });

    act(() => t.result.current.setTool('select'));
    t.press(0, 0);
    t.move(2, 2);
    await t.lift();
    await act(async () => t.result.current.clearArea());
    expect(t.now().props).toHaveLength(1);
    await act(async () => t.result.current.undo());
    await act(async () => t.result.current.undo());
    expect(t.now().props).toEqual([crate]);
  });

  it('gives new walls, and those painted, the chosen material, each undone and redone', async () => {
    const { kept, t } = withServer(undefined, VIEW);
    const made = () => kept.walls.map(({ material }) => material ?? null);
    act(() => t.result.current.setTool('wall'));
    act(() => t.result.current.setWallMode('room'));
    act(() => t.result.current.setMaterial('brick'));
    const drag = async (from: [number, number], to: [number, number]) => {
      const iso = ([x, y]: [number, number]) => projectPoint(x, y, 0, VIEW);
      act(() => void t.result.current.pointerDown({ x: 0, y: 0 }, iso(from)));
      act(() => t.result.current.pointerMove({ x: 0, y: 0 }, iso(to)));
      await t.lift();
    };
    await drag([1, 1], [4, 3]);
    expect(made()).toEqual(['brick', 'brick', 'brick', 'brick']);

    act(() => t.result.current.setWallMode('paint'));
    act(() => t.result.current.setMaterial('stone'));
    await drag([2.5, 1], [2.6, 1]);
    expect(made().filter((material) => material === 'stone')).toHaveLength(1);
    expect(kept.walls).toHaveLength(4);
    await act(async () => t.result.current.undo());
    expect(made()).toEqual(['brick', 'brick', 'brick', 'brick']);
    await act(async () => t.result.current.redo());
    expect(made().filter((material) => material === 'stone')).toHaveLength(1);
    // Back to what the map says.
    act(() => t.result.current.setMaterial(null));
    await drag([2.5, 1], [2.6, 1]);
    expect(made().filter((material) => material === null)).toHaveLength(1);
  });

  it('gives the map a look, kept by later edits, undone and cleared', async () => {
    const { t } = withServer();
    await act(async () => t.result.current.setLook({ wallMaterial: 'palisade' }));
    await act(async () => t.result.current.setLook({ backdrop: 'sea' }));
    expect(t.now()).toMatchObject({ wallMaterial: 'palisade', backdrop: 'sea' });
    act(() => t.result.current.setGround('water'));
    t.press(3, 3);
    await t.lift();
    expect(h.setMapScene.mock.lastCall![4]).toMatchObject({
      wallMaterial: 'palisade',
      backdrop: 'sea',
    });
    await act(async () => t.result.current.undo());
    await act(async () => t.result.current.undo());
    expect(t.now()).not.toHaveProperty('backdrop');
    await act(async () => t.result.current.setLook({ wallMaterial: null }));
    expect(t.now()).not.toHaveProperty('wallMaterial');
    expect(h.setMapScene.mock.lastCall![4]).toMatchObject({ wallMaterial: null, backdrop: null });
  });

  it('switches the rules for the map, and says so to the server with every save', async () => {
    const { rules: _on, ...old } = { ...blankScene(COLS, ROWS, 'grass'), props: [crate] };
    const { t } = withServer(old);
    expect(t.result.current.rules).toBe(false);
    act(() => t.result.current.setGround('water'));
    t.press(3, 3);
    await t.lift();
    expect(h.setMapScene.mock.lastCall![4]).toMatchObject({ rules: false });
    await act(async () => t.result.current.setRules(true));
    expect(t.result.current.rules).toBe(true);
    expect(h.setMapScene.mock.lastCall![4]).toMatchObject({ rules: true });
    await act(async () => t.result.current.undo());
    expect(t.result.current.rules).toBe(false);
  });

  it('scatters in one step a drag, whichever pieces come of it', async () => {
    const dice = vi.spyOn(Math, 'random').mockReturnValue(0.01);
    const { t } = withServer();
    act(() => t.result.current.setTool('scatter'));
    t.press(0, 0);
    t.move(5, 0);
    await t.lift();
    dice.mockRestore();
    expect(t.now().props.length).toBeGreaterThan(1);
    expect(h.setMapScene).toHaveBeenCalledTimes(1);
    await act(async () => t.result.current.undo());
    expect(t.now().props).toEqual([]);
  });
});
