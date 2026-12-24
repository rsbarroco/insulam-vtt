// ============================================
// Building a map's scene from the tactical view (DM only)
//
// Works as the height brush does (./useHeightBrush.ts): the board answers at
// once from a draft, a finished change is saved, saves go one at a time with
// the newest scene, and what is really stored shows again when one fails.
// The server decides which squares scenery makes impassable, so its answer
// carries the heights too. What belongs with a change goes with it: a stamp's
// heights, and the walls, which are the map's own, the ones the top-down view
// draws. One change is one request, and one step to undo.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import {
  LIGHT_KINDS,
  PROP_KINDS,
  propSize,
  readScene,
  SCENE_LIMITS,
  type Backdrop,
  type Ground,
  type MapScene,
  type PropKindId,
  type PropTurn,
  type SceneProp,
  type WallMaterial,
} from '@/utils/mapScene';
import type { WallSegment } from '@/types/walls';
import {
  cutStamp,
  contentsOf,
  pasteStamp,
  STAMP_LIMITS,
  turnStamp,
  type Rect,
  type SceneStamp,
} from '@/utils/sceneStamp';
import { wallsOfRoom } from '@/utils/sceneRules';
import { randomId } from '@/utils/uuid';
import { pickProp } from './drawProps';
import { placedProps, type BuiltScene } from './drawTerrain';
import { heightAt, isHeightGrid, type HeightGrid } from './heightGrid';
import { unprojectPoint, type Cell, type IsoView, type Point } from './projection';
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
  type BrushSize,
} from './sceneBrush';
import {
  editWalls,
  joinWalls,
  moved,
  placed,
  removed,
  turned,
  undoneWalls,
  withRoom,
  type EditBoard,
  type SceneEdit,
} from './sceneEdits';
import { scatter, type Density, type ScatterTheme } from './sceneScatter';
import {
  addLines,
  draggedLines,
  nearestCorner,
  putInWall,
  wallNear,
  withMaterial,
  type WallChange,
  type WallMode,
} from './sceneWalls';

/** How many changes can be undone. */
const HISTORY_LIMIT = 50;

/** What the pointer does on the board. */
export type SceneTool =
  'ground' | 'fill' | 'place' | 'pick' | 'scatter' | 'wall' | 'select' | 'stamp';

/** The piece the palette places next. */
export interface PropChoice {
  kind: PropKindId;
  turn: PropTurn;
  blocks: boolean;
  tint?: string;
  scale: number;
  light?: boolean;
  room?: boolean;
}

/** What the DM can change on a piece on the board. */
export type PropPatch = Partial<
  Pick<SceneProp, 'scale' | 'tint' | 'blocks' | 'cover' | 'sight' | 'light'>
>;

/** One change, to undo and to make again. */
interface Step {
  before: MapScene;
  after: MapScene;
  walls: WallChange | null;
  heights: { square: number; from: number; to: number }[];
}

const NO_WALLS = (): readonly WallSegment[] => [];

interface SceneEditorOptions {
  campaignId: string | undefined;
  mapId: string | undefined;
  cols: number;
  rows: number;
  /** The scene the map holds, as last heard from the server. */
  stored: MapScene | null;
  heights: HeightGrid | null;
  view: IsoView | null;
  /** The map's walls as they are now, without what this editor has not saved. */
  walls?: () => readonly WallSegment[];
  onError: (message: string) => void;
  /** The server stored this scene, and has these heights now, and these walls when they changed. */
  onSaved: (
    mapId: string,
    scene: MapScene | null,
    heights: HeightGrid | null,
    ...walls: [WallSegment[]?]
  ) => void;
}

type Drag =
  | { kind: 'paint'; before: MapScene; last: Cell }
  | { kind: 'run'; before: MapScene; last: Cell }
  | { kind: 'aim' }
  | { kind: 'scatter'; before: MapScene; last: Cell; done: Set<number> }
  | { kind: 'lines'; from: Point }
  | { kind: 'erase' }
  | { kind: 'area'; from: Cell }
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
  const [past, setPast] = useState<Step[]>([]);
  const [future, setFuture] = useState<Step[]>([]);
  const [wallMode, setWallMode] = useState<WallMode>('room');
  /** What new and painted walls are made of; null, as the map says. */
  const [material, setMaterial] = useState<WallMaterial | null>(null);
  const [theme, setTheme] = useState<ScatterTheme>('trees');
  const [density, setDensity] = useState<Density>('medium');
  const [roofs, setRoofs] = useState(false);
  const [area, setArea] = useState<Rect | null>(null);
  /** The stamp in hand, and the square its middle is over. */
  const [hand, setHand] = useState<SceneStamp | null>(null);
  const [handAt, setHandAt] = useState<Cell | null>(null);
  /** Walls and heights ahead of the server, as the draft is, and walls only being drawn. */
  const [pending, setPending] = useState<Pick<SceneEdit, 'walls' | 'heights'>>({});
  const [drawing, setDrawing] = useState<WallChange | null>(null);

  const draftRef = useRef<MapScene | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const savingRef = useRef(false);
  const queuedRef = useRef<SceneEdit | null>(null);
  const pendingRef = useRef(pending);
  const drawingRef = useRef(drawing);
  /** The walls the server answered with since the last draft went. */
  const answeredRef = useRef<WallSegment[] | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const showDraft = useCallback((next: MapScene | null) => {
    draftRef.current = next;
    setDraft(next);
  }, []);
  const showPending = useCallback((next: Pick<SceneEdit, 'walls' | 'heights'>) => {
    pendingRef.current = next;
    setPending(next);
  }, []);
  const showDrawing = useCallback((next: WallChange | null) => {
    drawingRef.current = next;
    setDrawing(next);
  }, []);

  // Another map, or the same one resized: nothing drafted applies to it.
  useEffect(() => {
    dragRef.current = null;
    queuedRef.current = null;
    answeredRef.current = null;
    showDraft(null);
    showPending({});
    showDrawing(null);
    setPast([]);
    setFuture([]);
    setChosenId(null);
    setGhost(null);
    setArea(null);
    setHandAt(null);
  }, [mapId, cols, rows, showDraft, showPending, showDrawing]);

  const save = useCallback(
    async (edit: SceneEdit) => {
      if (savingRef.current) {
        const waiting = queuedRef.current;
        queuedRef.current = {
          scene: edit.scene,
          walls: joinWalls(waiting?.walls, edit.walls),
          heights: edit.heights ?? waiting?.heights,
        };
        return;
      }
      const { scene, walls, heights: levels } = edit;
      const { campaignId, mapId: target } = optionsRef.current;
      if (!campaignId || !target) return;
      savingRef.current = true;
      let saved: { scene: MapScene | null; heights: HeightGrid | null } | null = null;
      try {
        const answer = await api.setMapScene(campaignId, target, scene.ground, scene.props, {
          rules: Boolean(scene.rules),
          wallMaterial: scene.wallMaterial ?? null,
          backdrop: scene.backdrop ?? null,
          ...(walls ? { walls: { add: walls.add, remove: walls.remove.map(({ id }) => id) } } : {}),
          ...(levels ? { heights: [...levels] } : {}),
        });
        if (answer.walls) answeredRef.current = answer.walls;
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
      const answered = answeredRef.current;
      answeredRef.current = null;
      if (saved)
        optionsRef.current.onSaved(
          target,
          saved.scene,
          saved.heights,
          ...((answered ? [answered] : []) as [WallSegment[]?])
        );
      showPending({});
      if (!dragRef.current || dragRef.current.kind === 'aim') showDraft(null);
    },
    [showDraft, showPending]
  );

  const current = useCallback(
    () => draftRef.current ?? editableScene(stored, cols, rows),
    [stored, cols, rows]
  );

  /** The map's walls with what is not saved yet. */
  const currentWalls = useCallback((): readonly WallSegment[] => {
    const walls = (optionsRef.current.walls ?? NO_WALLS)();
    const edit = pendingRef.current.walls;
    return edit ? editWalls(walls, edit) : walls;
  }, []);
  const currentHeights = useCallback(
    () => pendingRef.current.heights ?? optionsRef.current.heights?.heights ?? null,
    []
  );
  const gridSize = view?.gridSize ?? 1;
  const board = useCallback(
    (): EditBoard => ({ walls: currentWalls(), gridSize, newId: randomId }),
    [currentWalls, gridSize]
  );

  /** Show a change and save it. */
  const make = useCallback(
    (edit: SceneEdit) => {
      showDraft(edit.scene);
      showPending({
        walls: joinWalls(pendingRef.current.walls, edit.walls),
        heights: edit.heights ?? pendingRef.current.heights,
      });
      void save(edit);
    },
    [showDraft, showPending, save]
  );
  /** A finished change: kept for undo, shown and saved. */
  const commit = useCallback(
    (before: MapScene, edit: SceneEdit) => {
      if (edit.scene === before && !edit.walls && !edit.heights) return;
      const old = currentHeights();
      const step: Step = {
        before,
        after: edit.scene,
        walls: edit.walls ?? null,
        heights: (edit.heights ?? []).flatMap((to, square) =>
          to === (old?.[square] ?? 0) ? [] : [{ square, from: old?.[square] ?? 0, to }]
        ),
      };
      setPast((list) => [...list.slice(-(HISTORY_LIMIT - 1)), step]);
      setFuture([]);
      make(edit);
    },
    [make, currentHeights]
  );
  const change = useCallback(
    (edit: (scene: MapScene) => SceneEdit) => {
      const before = current();
      commit(before, edit(before));
    },
    [current, commit]
  );

  const step = useCallback(
    (from: Step[], back: boolean, setFrom: typeof setPast, setTo: typeof setPast) => {
      if (dragRef.current || from.length === 0) return;
      const last = from[from.length - 1];
      setFrom(from.slice(0, -1));
      setTo((list) => [...list, last]);
      let heights: number[] | null = null;
      if (last.heights.length > 0) {
        heights = [...(currentHeights() ?? new Array<number>(cols * rows).fill(0))];
        for (const { square, from: was, to } of last.heights) heights[square] = back ? was : to;
      }
      make({
        scene: back ? last.before : last.after,
        walls: back ? undoneWalls(last.walls) : last.walls,
        heights,
      });
    },
    [make, currentHeights, cols, rows]
  );
  const undo = useCallback(() => step(past, true, setPast, setFuture), [step, past]);
  const redo = useCallback(() => step(future, false, setFuture, setPast), [step, future]);

  const refused = useCallback((why: string) => {
    if (why === 'full')
      optionsRef.current.onError(`A map can hold ${SCENE_LIMITS.maxProps} pieces of scenery`);
    else if (why === 'off') optionsRef.current.onError('That does not fit on this map');
  }, []);
  const add = useCallback(
    (scene: MapScene, prop: SceneProp | null): MapScene => {
      const next = prop ? addProp(scene, prop) : 'off';
      if (typeof next === 'string') refused(next);
      return typeof next === 'string' ? scene : next;
    },
    [refused]
  );

  /** Where on the board an iso pixel is, on the ground of the square it shows. */
  const pointAt = useCallback(
    (cell: Cell | null, iso: Point | undefined): Point | null => {
      if (!view || !iso) return cell && { x: cell.x + 0.5, y: cell.y + 0.5 };
      const at = unprojectPoint(iso.x, iso.y, cell ? heightAt(heights, cell.x, cell.y) : 0, view);
      const near = at.x > -1 && at.y > -1 && at.x < cols + 1 && at.y < rows + 1;
      return near ? at : null;
    },
    [view, heights, cols, rows]
  );
  const wallBoard = useMemo(() => ({ cols, rows, gridSize }), [cols, rows, gridSize]);
  /** Take the wall under the pointer away, in the drag under way. */
  const eraseAt = useCallback(
    (at: Point) => {
      const already = drawingRef.current;
      const gone = new Set(already?.remove.map(({ id }) => id));
      const wall = wallNear(
        at,
        currentWalls().filter(({ id }) => !gone.has(id)),
        wallBoard
      );
      if (wall) showDrawing({ add: [], remove: [...(already?.remove ?? []), wall] });
    },
    [currentWalls, wallBoard, showDrawing]
  );
  /** Give the wall under the pointer the chosen material, in the drag under way. */
  const paintAt = useCallback(
    (at: Point) => {
      const already = drawingRef.current;
      const walls = already ? editWalls(currentWalls(), already) : currentWalls();
      const wall = wallNear(at, walls, wallBoard);
      const painted = wall && withMaterial(wall, material ?? undefined, randomId);
      if (painted) showDrawing(joinWalls(already, painted));
    },
    [currentWalls, wallBoard, showDrawing, material]
  );
  const scattered = useCallback(
    (scene: MapScene, cells: Cell[], done: Set<number>) => {
      const fresh = cells.filter(({ x, y }) => {
        const square = y * cols + x;
        return !done.has(square) && done.add(square);
      });
      return fresh.length > 0 ? scatter(scene, fresh, theme, density) : scene;
    },
    [cols, theme, density]
  );

  /**
   * The pointer went down on the board. False when the tool has no use for
   * it, so the view can move the map instead.
   */
  const pointerDown = useCallback(
    (cell: Cell | null, iso: Point): boolean => {
      const scene = current();
      if (tool === 'pick') {
        const found =
          (view &&
            pickProp(
              iso.x,
              iso.y,
              // A house with its roof off is chosen by its floor.
              placedProps(scene, heights, view).filter(({ prop }) => roofs || !prop.room),
              view
            )) ??
          (cell ? propOn(scene, cell) : null);
        setChosenId(found?.id ?? null);
        if (!found || !cell) return false;
        dragRef.current = { kind: 'move', before: scene, prop: found, grab: cell, moved: false };
        return true;
      }
      if (tool === 'wall') {
        const at = pointAt(cell, iso);
        if (!at) return false;
        if (wallMode === 'line' || wallMode === 'room')
          dragRef.current = { kind: 'lines', from: nearestCorner(at, wallBoard) };
        else if (wallMode === 'erase') {
          dragRef.current = { kind: 'erase' };
          eraseAt(at);
        } else if (wallMode === 'paint') {
          dragRef.current = { kind: 'erase' };
          paintAt(at);
        } else {
          const type =
            wallMode === 'window'
              ? 'window'
              : wallMode === 'locked'
                ? 'door-locked'
                : 'door-closed';
          const walls = putInWall(at, type, currentWalls(), wallBoard, randomId, material ?? undefined);
          if (walls) commit(scene, { scene, walls });
        }
        return true;
      }
      if (!cell) return false;
      if (tool === 'select') {
        dragRef.current = { kind: 'area', from: cell };
        setArea({ ...cell, width: 1, height: 1 });
        return true;
      }
      if (tool === 'stamp') {
        if (!hand) return false;
        dragRef.current = { kind: 'aim' };
        setHandAt(cell);
        return true;
      }
      if (tool === 'scatter') {
        const done = new Set<number>();
        dragRef.current = { kind: 'scatter', before: scene, last: cell, done };
        const next = scattered(scene, brushCells(cell, size, scene), done);
        if (next !== scene) showDraft(next);
        return true;
      }
      if (tool === 'fill') {
        change((before) => ({ scene: fillGround(before, cell, ground) }));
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
    [
      tool,
      view,
      heights,
      ground,
      size,
      choice,
      current,
      change,
      add,
      showDraft,
      wallMode,
      wallBoard,
      pointAt,
      eraseAt,
      paintAt,
      material,
      currentWalls,
      commit,
      hand,
      scattered,
      roofs,
    ]
  );

  /** The pointer moved, held down or not. */
  const pointerMove = useCallback(
    (cell: Cell | null, iso?: Point) => {
      const drag = dragRef.current;
      if (drag?.kind === 'lines') {
        const at = pointAt(cell, iso);
        if (!at) return;
        const lines = draggedLines(
          drag.from,
          nearestCorner(at, wallBoard),
          wallMode === 'line' ? 'line' : 'room'
        );
        showDrawing(addLines(lines, currentWalls(), wallBoard, randomId, material ?? undefined));
        return;
      }
      if (drag?.kind === 'erase') {
        const at = pointAt(cell, iso);
        if (at) (wallMode === 'paint' ? paintAt : eraseAt)(at);
        return;
      }
      if (drag?.kind === 'area') {
        if (!cell) return;
        const span = (a: number, b: number) => {
          const long = Math.min(Math.abs(a - b), STAMP_LIMITS.maxSide - 1);
          return [b < a ? a - long : a, long + 1];
        };
        const [x, width] = span(drag.from.x, cell.x);
        const [y, height] = span(drag.from.y, cell.y);
        setArea({ x, y, width, height });
        return;
      }
      if (!drag || drag.kind === 'aim') {
        if (tool === 'stamp') {
          setHandAt((was) => (was?.x === cell?.x && was?.y === cell?.y ? was : cell));
          return;
        }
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
      } else if (drag.kind === 'scatter') {
        next = scattered(
          scene,
          cells.flatMap((at) => brushCells(at, size, scene)),
          drag.done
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
    [
      tool,
      choice,
      cols,
      rows,
      size,
      ground,
      current,
      showDraft,
      wallMode,
      wallBoard,
      pointAt,
      eraseAt,
      paintAt,
      material,
      currentWalls,
      showDrawing,
      scattered,
    ]
  );

  /** The pointer was let go: the change is finished. `gone` when it left the board or two fingers took over. */
  const pointerUp = useCallback(
    (gone = false) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      if (drag.kind === 'area') {
        if (gone) setArea(null);
        return;
      }
      if (drag.kind === 'lines' || drag.kind === 'erase') {
        const walls = drawingRef.current;
        showDrawing(null);
        if (!gone && walls) change((scene) => ({ scene, walls }));
        return;
      }
      if (drag.kind === 'aim' && tool === 'stamp') {
        const at = handAt;
        setHandAt(null);
        if (gone || !at || !hand) return;
        const before = current();
        const next = stamped(before, currentHeights(), currentWalls(), gridSize, at, hand);
        if (next.scene.props.length > SCENE_LIMITS.maxProps) refused('full');
        else commit(before, next);
        return;
      }
      if (drag.kind === 'aim') {
        const piece = ghost;
        setGhost(null);
        if (gone || !piece) return;
        const before = current();
        const next = placed(before, piece, board());
        if (typeof next === 'string') refused(next);
        else commit(before, next);
        return;
      }
      if (drag.kind === 'move') {
        const to = ghost;
        setGhost(null);
        if (!gone && drag.moved && to) change((scene) => moved(scene, to.id, to, board()));
        return;
      }
      const next = draftRef.current;
      if (gone) {
        showDraft(savingRef.current ? drag.before : null);
        return;
      }
      if (next) commit(drag.before, { scene: next });
    },
    [
      ghost,
      change,
      commit,
      showDraft,
      tool,
      hand,
      handAt,
      gridSize,
      board,
      current,
      currentHeights,
      currentWalls,
      refused,
      showDrawing,
    ]
  );

  const pointerLeave = useCallback(() => {
    if (dragRef.current) return;
    setGhost(null);
    setHandAt(null);
  }, []);

  const own = useMemo(
    () => (stored && stored.cols === cols && stored.rows === rows ? stored : null),
    [stored, cols, rows]
  );
  const shown = draft ?? own;
  const chosen =
    open && tool === 'pick' ? (shown?.props.find((prop) => prop.id === chosenId) ?? null) : null;

  const turnChosen = useCallback(() => {
    if (chosenId) change((scene) => turned(scene, chosenId, board()));
  }, [chosenId, change, board]);
  const deleteChosen = useCallback(() => {
    if (chosenId) change((scene) => removed(scene, chosenId, board()));
    setChosenId(null);
  }, [chosenId, change, board]);
  const changeChosen = useCallback(
    (patch: PropPatch) => {
      if (chosenId) change((scene) => ({ scene: changeProp(scene, chosenId, patch) }));
    },
    [chosenId, change]
  );
  /** Make the inside of the chosen house a room, or fill it in again. */
  const setRoom = useCallback(
    (on: boolean) => {
      if (chosenId) change((scene) => withRoom(scene, chosenId, on, board()));
    },
    [chosenId, change, board]
  );
  /** What the map's walls are made of, or what lies round the board; null for neither. */
  const setLook = useCallback(
    (patch: { wallMaterial?: WallMaterial | null; backdrop?: Backdrop | null }) =>
      change((scene) => {
        const { wallMaterial, backdrop, ...rest } = { ...scene, ...patch };
        return {
          scene: {
            ...rest,
            ...(wallMaterial ? { wallMaterial } : {}),
            ...(backdrop ? { backdrop } : {}),
          },
        };
      }),
    [change]
  );
  /** Whether the scene counts in the rules on this map. */
  const setRules = useCallback(
    (on: boolean) =>
      change(({ rules: _rules, ...scene }) => ({
        scene: on ? { ...scene, rules: true as const } : scene,
      })),
    [change]
  );

  // ── Areas and stamps ───────────────────────────────────────────────────
  /** What is in the chosen area, as a stamp; null when no area is chosen. */
  const cut = useCallback(
    (): SceneStamp | null =>
      area && cutStamp(current(), currentHeights(), currentWalls(), gridSize, area),
    [area, current, currentHeights, currentWalls, gridSize]
  );
  const takeStamp = useCallback((stamp: SceneStamp) => {
    setHand(stamp);
    setHandAt(null);
    setTool('stamp');
  }, []);
  const copyArea = useCallback(() => {
    const stamp = cut();
    if (stamp) takeStamp(stamp);
  }, [cut, takeStamp]);
  /** Take the scenery and the walls in the chosen area away. The ground stays. */
  const clearArea = useCallback(() => {
    if (!area) return;
    change((scene) => {
      const walls = currentWalls();
      const inside = contentsOf(scene, walls, gridSize, area);
      const ids = new Set(inside.props.map(({ id }) => id));
      const gone = new Set([
        ...inside.walls,
        ...inside.props.flatMap((prop) => wallsOfRoom(prop, scene, walls, gridSize)),
      ]);
      return {
        scene:
          ids.size > 0 ? { ...scene, props: scene.props.filter(({ id }) => !ids.has(id)) } : scene,
        walls: gone.size > 0 ? { add: [], remove: [...gone] } : null,
      };
    });
  }, [area, change, currentWalls, gridSize]);

  const pickKind = useCallback((kind: PropKindId) => {
    setTool('place');
    setChoice((before) => ({
      kind,
      turn: before.turn,
      scale: 1,
      blocks: PROP_KINDS[kind].blocks,
      // A lamp put down is a lamp that burns.
      light: LIGHT_KINDS.includes(kind),
    }));
  }, []);
  /** Turn what is in hand: the chosen piece, or the one about to be placed. */
  const turn = useCallback(() => {
    if (tool === 'pick') turnChosen();
    else if (tool === 'stamp') setHand((stamp) => stamp && turnStamp(stamp));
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
      setArea(null);
      setHandAt(null);
    }
  }, []);

  // What the view draws: a piece being moved shows where it would go.
  const moving = ghost !== null && Boolean(shown?.props.some((prop) => prop.id === ghost.id));
  const movingId = moving ? ghost!.id : null;
  // A stamp in hand shows as it would lie, ground and walls and all.
  const laid = useMemo(() => {
    if (!open || tool !== 'stamp' || !hand || !handAt) return null;
    const scene = shown ?? editableScene(null, cols, rows);
    return stamped(scene, null, currentWalls(), gridSize, handAt, hand);
  }, [open, tool, hand, handAt, shown, cols, rows, currentWalls, gridSize]);
  const drawn = useMemo(
    () => laid?.scene ?? (shown && movingId ? removeProp(shown, movingId) : shown),
    [laid, shown, movingId]
  );
  const wallEdit = useMemo(
    () => joinWalls(joinWalls(pending.walls, drawing), laid?.walls),
    [pending.walls, drawing, laid]
  );
  const marked = useMemo(() => {
    if (!open || tool !== 'select' || !area) return null;
    const cells = new Set<string>();
    for (let y = area.y; y < area.y + area.height; y++)
      for (let x = area.x; x < area.x + area.width; x++) cells.add(`${x},${y}`);
    return cells;
  }, [open, tool, area]);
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
      setHandAt(null);
    }, []),
    campaignId: options.campaignId,
    wallMode,
    setWallMode,
    material,
    setMaterial,
    /** The look of the whole map: its walls and what lies round it. */
    wallMaterial: shown?.wallMaterial ?? null,
    backdrop: shown?.backdrop ?? null,
    setLook,
    theme,
    setTheme,
    density,
    setDensity,
    /** Whether roofs stay on while building. */
    roofs,
    setRoofs,
    rules: Boolean(shown?.rules),
    setRules,
    setRoom,
    area,
    /** The squares of the chosen area, to tint. */
    marked,
    cut,
    copyArea,
    clearArea,
    hand,
    takeStamp,
    /** Walls and heights the board shows ahead of the server. */
    wallEdit,
    heights: pending.heights ?? null,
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

/** A stamp put down with its middle on a square. */
function stamped(
  scene: MapScene,
  heights: readonly number[] | null,
  walls: readonly WallSegment[],
  gridSize: number,
  middle: Cell,
  stamp: SceneStamp
): SceneEdit {
  const at = {
    x: middle.x - Math.floor((stamp.cols - 1) / 2),
    y: middle.y - Math.floor((stamp.rows - 1) / 2),
  };
  const next = pasteStamp(scene, heights, walls, gridSize, at, stamp, randomId);
  const edited = next.walls.add.length > 0 || next.walls.remove.length > 0;
  return { ...next, walls: edited ? next.walls : null };
}

export type SceneEditor = ReturnType<typeof useSceneEditor>;
