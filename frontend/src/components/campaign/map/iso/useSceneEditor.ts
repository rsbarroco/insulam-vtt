// ============================================
// Building a map's scene from the tactical view (DM only)
//
// Works as the height brush does (./useHeightBrush.ts): the board answers at
// once from a draft, a finished change is saved, saves go one at a time with
// the newest scene, and what is really stored shows again when one fails.
// The server decides which squares scenery makes impassable, so its answer
// carries the heights too.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import {
  PROP_KINDS,
  propSize,
  readScene,
  SCENE_LIMITS,
  type Ground,
  type MapScene,
  type PropKindId,
  type PropTurn,
  type SceneProp,
} from '@/utils/mapScene';
import { pickProp } from './drawProps';
import { placedProps, type BuiltScene } from './drawTerrain';
import { isHeightGrid, type HeightGrid } from './heightGrid';
import type { Cell, IsoView, Point } from './projection';
import {
  addProp,
  brushCells,
  cellsBetween,
  centredOn,
  changeProp,
  editableScene,
  fillGround,
  newProp,
  paintGround,
  propOn,
  removeProp,
  RUN_KINDS,
  turnProp,
  type BrushSize,
} from './sceneBrush';

/** How many changes can be undone. */
const HISTORY_LIMIT = 50;

/** What the pointer does on the board. */
export type SceneTool = 'ground' | 'fill' | 'place' | 'pick';

/** The piece the palette places next. */
export interface PropChoice {
  kind: PropKindId;
  turn: PropTurn;
  blocks: boolean;
  tint?: string;
  scale: number;
}

interface SceneEditorOptions {
  campaignId: string | undefined;
  mapId: string | undefined;
  cols: number;
  rows: number;
  /** The scene the map holds, as last heard from the server. */
  stored: MapScene | null;
  heights: HeightGrid | null;
  view: IsoView | null;
  onError: (message: string) => void;
  /** The server stored this scene, and has these heights now. */
  onSaved: (mapId: string, scene: MapScene | null, heights: HeightGrid | null) => void;
}

type Drag =
  | { kind: 'paint'; before: MapScene; last: Cell }
  | { kind: 'run'; before: MapScene; last: Cell }
  | { kind: 'aim' }
  | { kind: 'move'; before: MapScene; prop: SceneProp; grab: Cell; moved: boolean };

export function useSceneEditor(options: SceneEditorOptions) {
  const { mapId, cols, rows, stored, heights, view } = options;
  const [open, setOpen] = useState(false);
  const [tool, setTool] = useState<SceneTool>('ground');
  const [ground, setGround] = useState<Ground>('grass');
  const [size, setSize] = useState<BrushSize>(1);
  const [choice, setChoice] = useState<PropChoice>({
    kind: 'oak',
    turn: 0,
    blocks: true,
    scale: 1,
  });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<SceneProp | null>(null);
  /** The scene ahead of the server: being changed, or saved and not yet heard back. */
  const [draft, setDraft] = useState<MapScene | null>(null);
  const [past, setPast] = useState<MapScene[]>([]);
  const [future, setFuture] = useState<MapScene[]>([]);

  const draftRef = useRef<MapScene | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const savingRef = useRef(false);
  const queuedRef = useRef<MapScene | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const showDraft = useCallback((next: MapScene | null) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  // Another map, or the same one resized: nothing drafted applies to it.
  useEffect(() => {
    dragRef.current = null;
    queuedRef.current = null;
    showDraft(null);
    setPast([]);
    setFuture([]);
    setChosenId(null);
    setGhost(null);
  }, [mapId, cols, rows, showDraft]);

  const save = useCallback(
    async (scene: MapScene) => {
      if (savingRef.current) {
        queuedRef.current = scene;
        return;
      }
      const { campaignId, mapId: target } = optionsRef.current;
      if (!campaignId || !target) return;
      savingRef.current = true;
      let saved: { scene: MapScene | null; heights: HeightGrid | null } | null = null;
      try {
        const answer = await api.setMapScene(campaignId, target, scene.ground, scene.props);
        saved = {
          scene: readScene(answer.scene),
          heights: isHeightGrid(answer.tileHeights) ? answer.tileHeights : null,
        };
      } catch (error) {
        optionsRef.current.onError(apiErrorMessage(error) ?? 'The scene could not be saved');
      }
      savingRef.current = false;
      const next = queuedRef.current;
      queuedRef.current = null;
      if (optionsRef.current.mapId !== target) return;
      if (next && saved) {
        void save(next);
        return;
      }
      // Saved with nothing newer waiting, or failed: the map's own scene shows.
      if (saved) optionsRef.current.onSaved(target, saved.scene, saved.heights);
      if (!dragRef.current || dragRef.current.kind === 'aim') showDraft(null);
    },
    [showDraft]
  );

  const current = useCallback(
    () => draftRef.current ?? editableScene(stored, cols, rows),
    [stored, cols, rows]
  );

  /** A finished change: kept for undo, shown and saved. */
  const commit = useCallback(
    (before: MapScene, next: MapScene) => {
      if (next === before) return;
      setPast((list) => [...list.slice(-(HISTORY_LIMIT - 1)), before]);
      setFuture([]);
      showDraft(next);
      void save(next);
    },
    [showDraft, save]
  );
  const change = useCallback(
    (edit: (scene: MapScene) => MapScene) => {
      const before = current();
      commit(before, edit(before));
    },
    [current, commit]
  );

  const step = useCallback(
    (from: MapScene[], setFrom: typeof setPast, setTo: typeof setPast) => {
      if (dragRef.current || from.length === 0) return;
      const now = current();
      const next = from[from.length - 1];
      setFrom(from.slice(0, -1));
      setTo((list) => [...list, now]);
      showDraft(next);
      void save(next);
    },
    [current, showDraft, save]
  );
  const undo = useCallback(() => step(past, setPast, setFuture), [step, past]);
  const redo = useCallback(() => step(future, setFuture, setPast), [step, future]);

  const add = useCallback((scene: MapScene, prop: SceneProp | null): MapScene => {
    const next = prop ? addProp(scene, prop) : 'off';
    if (next === 'full')
      optionsRef.current.onError(`A map can hold ${SCENE_LIMITS.maxProps} pieces of scenery`);
    else if (next === 'off') optionsRef.current.onError('That does not fit on this map');
    return typeof next === 'string' ? scene : next;
  }, []);

  /**
   * The pointer went down on the board. False when the tool has no use for
   * it, so the view can move the map instead.
   */
  const pointerDown = useCallback(
    (cell: Cell | null, iso: Point): boolean => {
      const scene = current();
      if (tool === 'pick') {
        const found =
          (view && pickProp(iso.x, iso.y, placedProps(scene, heights, view), view)) ??
          (cell ? propOn(scene, cell) : null);
        setChosenId(found?.id ?? null);
        if (!found || !cell) return false;
        dragRef.current = { kind: 'move', before: scene, prop: found, grab: cell, moved: false };
        return true;
      }
      if (!cell) return false;
      if (tool === 'fill') {
        change((before) => fillGround(before, cell, ground));
        return true;
      }
      if (tool === 'ground') {
        dragRef.current = { kind: 'paint', before: scene, last: cell };
        const next = paintGround(scene, brushCells(cell, size, scene), ground);
        if (next !== scene) showDraft(next);
        return true;
      }
      if (RUN_KINDS.has(choice.kind)) {
        dragRef.current = { kind: 'run', before: scene, last: cell };
        setGhost(null);
        const next = add(scene, newProp(choice, cell, scene));
        if (next !== scene) showDraft(next);
        return true;
      }
      dragRef.current = { kind: 'aim' };
      setGhost(newProp(choice, cell, scene));
      return true;
    },
    [tool, view, heights, ground, size, choice, current, change, add, showDraft]
  );

  /** The pointer moved, held down or not. */
  const pointerMove = useCallback(
    (cell: Cell | null) => {
      const drag = dragRef.current;
      if (!drag || drag.kind === 'aim') {
        if (tool !== 'place') return;
        setGhost((shown) => {
          const next = cell ? newProp(choice, cell, { cols, rows }) : null;
          return shown &&
            next &&
            shown.kind === next.kind &&
            shown.x === next.x &&
            shown.y === next.y &&
            shown.turn === next.turn
            ? shown
            : next;
        });
        return;
      }
      if (!cell) return;
      if (drag.kind === 'move') {
        const to = {
          x: drag.prop.x + cell.x - drag.grab.x,
          y: drag.prop.y + cell.y - drag.grab.y,
        };
        if (!drag.moved && to.x === drag.prop.x && to.y === drag.prop.y) return;
        drag.moved = true;
        const { width, height } = propSize(drag.prop);
        const x = Math.max(0, Math.min(to.x, cols - width));
        const y = Math.max(0, Math.min(to.y, rows - height));
        setGhost((shown) => (shown?.x === x && shown.y === y ? shown : { ...drag.prop, x, y }));
        return;
      }
      if (cell.x === drag.last.x && cell.y === drag.last.y) return;
      const cells = cellsBetween(drag.last, cell);
      drag.last = cell;
      const scene = current();
      let next = scene;
      if (drag.kind === 'paint') {
        next = paintGround(
          scene,
          cells.flatMap((at) => brushCells(at, size, scene)),
          ground
        );
      } else {
        for (const at of cells) {
          const prop = newProp(choice, at, scene);
          const added = prop ? addProp(next, prop) : 'off';
          if (typeof added !== 'string') next = added;
        }
      }
      if (next !== scene) showDraft(next);
    },
    [tool, choice, cols, rows, size, ground, current, showDraft]
  );

  /** The pointer was let go: the change is finished. `gone` when it left the board or two fingers took over. */
  const pointerUp = useCallback(
    (gone = false) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      if (drag.kind === 'aim') {
        const placed = ghost;
        setGhost(null);
        if (!gone && placed) change((scene) => add(scene, placed));
        return;
      }
      if (drag.kind === 'move') {
        const to = ghost;
        setGhost(null);
        if (!gone && drag.moved && to)
          change((scene) => changeProp(scene, to.id, { x: to.x, y: to.y }));
        return;
      }
      const next = draftRef.current;
      if (gone) {
        showDraft(savingRef.current ? drag.before : null);
        return;
      }
      if (next) commit(drag.before, next);
    },
    [ghost, change, add, commit, showDraft]
  );

  const pointerLeave = useCallback(() => {
    if (!dragRef.current) setGhost(null);
  }, []);

  const own = useMemo(
    () => (stored && stored.cols === cols && stored.rows === rows ? stored : null),
    [stored, cols, rows]
  );
  const shown = draft ?? own;
  const chosen =
    open && tool === 'pick' ? (shown?.props.find((prop) => prop.id === chosenId) ?? null) : null;

  const turnChosen = useCallback(() => {
    if (chosenId) change((scene) => turnProp(scene, chosenId));
  }, [chosenId, change]);
  const deleteChosen = useCallback(() => {
    if (chosenId) change((scene) => removeProp(scene, chosenId));
    setChosenId(null);
  }, [chosenId, change]);
  const changeChosen = useCallback(
    (patch: Partial<Pick<SceneProp, 'scale' | 'tint' | 'blocks'>>) => {
      if (chosenId) change((scene) => changeProp(scene, chosenId, patch));
    },
    [chosenId, change]
  );

  const pickKind = useCallback((kind: PropKindId) => {
    setTool('place');
    setChoice((before) => ({
      kind,
      turn: before.turn,
      scale: 1,
      blocks: PROP_KINDS[kind].blocks,
    }));
  }, []);
  /** Turn what is in hand: the chosen piece, or the one about to be placed. */
  const turn = useCallback(() => {
    if (tool === 'pick') turnChosen();
    else if (tool === 'place') {
      const next = ((choice.turn + 1) % 4) as PropTurn;
      setChoice((before) => ({ ...before, turn: next }));
      setGhost((at) => at && centredOn({ ...at, turn: next }, at, { cols, rows }));
    }
  }, [tool, turnChosen, choice.turn, cols, rows]);

  const show = useCallback((next: boolean) => {
    setOpen(next);
    if (!next) {
      setGhost(null);
      setChosenId(null);
    }
  }, []);

  // What the view draws: a piece being moved shows where it would go.
  const moving = ghost !== null && Boolean(shown?.props.some((prop) => prop.id === ghost.id));
  const movingId = moving ? ghost!.id : null;
  const drawn = useMemo(
    () => (shown && movingId ? removeProp(shown, movingId) : shown),
    [shown, movingId]
  );
  const built = useMemo<BuiltScene | null>(() => {
    const scene = drawn ?? (open ? editableScene(null, cols, rows) : null);
    if (!scene || scene.cols === 0) return null;
    return { scene, ghost: open ? ghost : null, chosen: chosen?.id ?? null, showHeld: open };
  }, [drawn, open, cols, rows, ghost, chosen?.id]);

  return {
    open,
    setOpen: show,
    tool,
    setTool: useCallback((next: SceneTool) => {
      setTool(next);
      setGhost(null);
    }, []),
    ground,
    setGround,
    size,
    setSize,
    choice,
    setChoice,
    pickKind,
    chosen,
    turn,
    turnChosen,
    deleteChosen,
    changeChosen,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    count: shown?.props.length ?? 0,
    built,
    pointerDown,
    pointerMove,
    pointerUp,
    pointerLeave,
  };
}

export type SceneEditor = ReturnType<typeof useSceneEditor>;
