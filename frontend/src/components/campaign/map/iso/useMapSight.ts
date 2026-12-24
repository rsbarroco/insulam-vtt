// ============================================
// What this viewer may be shown of the map in the tactical view
//
// The walls, lights, fog and explored memory of the map, kept up to date from
// the same events as the top-down view, and from them what is known, seen and
// how well lit (sceneSight.ts). Everything the view draws, picks or measures
// comes out of here already cut to that, so the view has one place to ask.
//
// On a map with neither fog nor dynamic lighting, and in the DM's own view,
// `sight` is null and what goes in comes out untouched.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignMap, Token } from '@/types';
import type { FogState, LightSource, WallSegment } from '@/types/walls';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useGameStore } from '@/stores/gameStore';
import { controlsToken } from '@/utils/tokenOwnership';
import { tokenCentre } from '@/utils/tokenCentre';
import { propSquares, type MapScene } from '@/utils/mapScene';
import { difficultScenery, sceneryFor, wallsOfRoom, withScenery } from '@/utils/sceneRules';
import type { WallEdit } from '@/utils/sceneStamp';
import type { PreviewChoice } from '../../usePreviewChoice';
import { fogCellIndex, gridXToFogCol, gridYToFogRow } from '../coords';
import { doorOffered } from '../doorAccess';
import { diffNew } from '../exploration';
import { revealedSetFromFogState } from '../fogSelection';
import {
  previewControlsFor,
  previewMemoryUser,
  previewOptions,
  previewOwnFor,
  previewPlane,
  previewTokens,
  reconcilePreviewSelection,
} from '../previewSelection';
import { sightRule } from '../sightRule';
import { isTokenVisibleTo } from '../tokenHitTest';
import { useExploredMemory } from '../useExploredMemory';
import { useFogStateRequest } from '../useFogStateRequest';
import { useWallLightRequest } from '../useWallLightRequest';
import { createVisionCache } from '../vision';
import type { ZoneTerrain } from '../zoneTerrain';
import type { IsoToken } from './drawFigures';
import { pickDoor, shownWalls, type WallPieces } from './drawMapWalls';
import type { BuiltScene } from './drawTerrain';
import type { HeightGrid } from './heightGrid';
import type { IsoView, Point } from './projection';
import { editWalls } from './sceneEdits';
import { wallCrossing } from './sceneMoves';
import {
  cellSight,
  dmFogSight,
  guessedHeights,
  knownSquares,
  sceneSight,
  SEEN,
  UNKNOWN,
  shownHeights,
  shownScene,
  showsAll,
  solidInSight,
} from './sceneSight';
import { indoorSquares, wallMaterials, type WallLooks } from './wallLook';
import { exploredCellsFromRaster, rasterSight } from './sightRaster';

const NOTHING: ReadonlySet<number> = new Set();
/** What has been seen is reported at most this often, as in the top-down view. */
const REPORT_MS = 300;
/** Samples along a square's side, and on a map too large for that many. */
const SAMPLES = 4;
const FEWER_SAMPLES = 2;
const LARGE_MAP = 10000;

/** The map's walls, lights and fog as this socket is sent them. */
function useMapLayers(map: CampaignMap | null | undefined, fogEnabled: boolean) {
  const { socket, joinedEpoch } = useWebSocket();
  const mapId = map?.id;
  const [walls, setWalls] = useState<readonly WallSegment[]>(map?.wallSegments ?? []);
  const [lights, setLights] = useState<readonly LightSource[]>(map?.lights ?? []);
  const [fogState, setFogState] = useState<FogState | null>(null);
  const [revealed, setRevealed] = useState<ReadonlySet<number> | null>(null);

  useEffect(() => {
    setWalls(map?.wallSegments ?? []);
    setLights(map?.lights ?? []);
    setFogState(null);
    setRevealed(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a map; later changes come by socket
  }, [mapId]);

  useWallLightRequest(socket, mapId, joinedEpoch);
  useFogStateRequest(socket, mapId, fogEnabled, joinedEpoch);

  useEffect(() => {
    const io = socket?.getSocket();
    if (!io || !mapId) return;
    const put = <T extends { id: string }>(list: readonly T[], item: T): readonly T[] =>
      list.some(({ id }) => id === item.id)
        ? list.map((old) => (old.id === item.id ? item : old))
        : [...list, item];
    const without = <T extends { id: string }>(list: readonly T[], id: string): readonly T[] =>
      list.filter((item) => item.id !== id);
    /** A handler that leaves other maps' events alone. */
    const here =
      <T extends { mapId: string }>(run: (data: T) => void) =>
      (data: T) => {
        if (data.mapId === mapId) run(data);
      };
    const onWall = here((data: { mapId: string; segment: WallSegment }) =>
      setWalls((list) => put(list, data.segment))
    );
    const onLight = here((data: { mapId: string; light: LightSource }) =>
      setLights((list) => put(list, data.light))
    );
    const handlers = {
      'wall:added': onWall,
      'wall:updated': onWall,
      'wall:removed': here((data: { mapId: string; segmentId: string }) =>
        setWalls((list) => without(list, data.segmentId))
      ),
      'walls:replaced': here((data: { mapId: string; segments: WallSegment[] }) =>
        setWalls(data.segments)
      ),
      'light:added': onLight,
      'light:updated': onLight,
      'light:removed': here((data: { mapId: string; lightId: string }) =>
        setLights((list) => without(list, data.lightId))
      ),
      'lights:replaced': here((data: { mapId: string; lights: LightSource[] }) =>
        setLights(data.lights)
      ),
      'fog:updated': here((data: { mapId: string; fogState: FogState }) =>
        setFogState(data.fogState)
      ),
      'fog:cells': here((data: { mapId: string; revealedCells: number[] }) =>
        setRevealed(new Set(data.revealedCells))
      ),
      // A creature that comes into this player's sight, or leaves it.
      'token:appeared': here((data: { mapId: string; token: Token }) =>
        useGameStore.getState().revealToken(data.token)
      ),
      'token:disappeared': here((data: { mapId: string; tokenId: string }) =>
        useGameStore.getState().removeToken(data.tokenId)
      ),
    };
    for (const [event, handler] of Object.entries(handlers))
      io.on(event, handler as (data: unknown) => void);
    return () => {
      for (const [event, handler] of Object.entries(handlers))
        io.off(event, handler as (data: unknown) => void);
    };
  }, [socket, mapId, joinedEpoch]);

  return { walls, lights, fogState, revealed, setWalls };
}

export function useMapSight(options: {
  map: CampaignMap | null | undefined;
  tokens: readonly Token[];
  heights: HeightGrid | null;
  built: BuiltScene | null;
  /** The DM's edit of the walls that is not the map's yet. */
  wallEdit?: WallEdit | null;
  /** Leave the roofs on while building; else every room is open then. */
  roofs?: boolean;
  preview: PreviewChoice;
  /** The DM is building or painting heights, which needs the whole board in plain light. */
  editing: boolean;
}) {
  const { map, tokens, heights, preview, editing } = options;
  const { campaign, userRole } = useCampaign();
  const { socket, joinedEpoch } = useWebSocket();
  const { user } = useAuth();
  const isDM = userRole === 'DM';
  const fogEnabled = map ? (map.fogEnabled ?? true) : false;
  const lit = map?.lightingEnabled ?? false;
  const globalIllumination = map?.globalIllumination ?? true;
  const remembers = lit && (map?.explorationEnabled ?? true);
  const {
    walls: storedWalls,
    lights: storedLights,
    fogState,
    revealed,
    setWalls,
  } = useMapLayers(map, fogEnabled);
  const { wallEdit } = options;
  const drawnWalls = useMemo(
    () => (wallEdit ? (editWalls(storedWalls, wallEdit) as readonly WallSegment[]) : storedWalls),
    [storedWalls, wallEdit]
  );

  // ── Whose eyes ─────────────────────────────────────────────────────────
  const memberships = campaign?.memberships;
  const { selection, setSelection } = preview;
  const choices = useMemo(
    () => (isDM ? previewOptions(memberships ?? [], tokens) : []),
    [isDM, memberships, tokens]
  );
  useEffect(() => {
    if (!selection) return;
    const kept = reconcilePreviewSelection(selection, memberships ?? [], tokens);
    if (kept !== selection) setSelection(kept);
  }, [selection, setSelection, memberships, tokens]);
  const previewing = isDM && preview.on && selection !== null && !editing;
  const plane = useMemo(
    () => previewPlane(selection, tokens, campaign?.spiritLayerEnabled ?? false),
    [selection, tokens, campaign?.spiritLayerEnabled]
  );
  const userId = user?.id;
  const isOwn = useMemo(
    () =>
      previewing
        ? previewOwnFor(selection, plane)
        : (token: Token) => controlsToken(token, userId, userRole),
    [previewing, selection, plane, userId, userRole]
  );
  const wholeView = isDM && !previewing;

  // ── What they see ──────────────────────────────────────────────────────
  const cols = map?.width ?? 0;
  const rows = map?.height ?? 0;
  const gridSize = map?.gridSize ?? 1;
  // With what the scenery stands for among them: these say what is seen, and
  // the drawn walls alone are what is drawn.
  const wholeScene = options.built?.scene;
  const { walls, lights } = useMemo(
    () =>
      lit && !wholeView
        ? (withScenery(drawnWalls, storedLights, {
            scene: wholeScene,
            heights,
            rows,
            gridSize,
            feetPerSquare: map?.feetPerSquare ?? 5,
          }) as { walls: readonly WallSegment[]; lights: readonly LightSource[] })
        : { walls: drawnWalls, lights: storedLights },
    [
      lit,
      wholeView,
      drawnWalls,
      storedLights,
      wholeScene,
      heights,
      rows,
      gridSize,
      map?.feetPerSquare,
    ]
  );
  const visionRef = useRef(createVisionCache());
  const rule = useMemo(() => {
    if (!lit || wholeView || cols === 0) return null;
    const viewers = tokens.filter(isOwn);
    const burning = lights.filter((light) => light.enabled);
    const viewport = {
      zoom: 1,
      panOffset: { x: 0, y: 0 },
      gridSize,
      mapWidth: cols,
      mapHeight: rows,
    };
    const vision = visionRef.current.compute(viewers, burning, walls, viewport, {
      globalIllumination,
    });
    return sightRule(viewers, burning, vision, globalIllumination, gridSize);
  }, [lit, wholeView, cols, rows, gridSize, tokens, isOwn, lights, walls, globalIllumination]);
  const raster = useMemo(
    () =>
      rule &&
      rasterSight(
        rule,
        { cols, rows, gridSize },
        cols * rows > LARGE_MAP ? FEWER_SAMPLES : SAMPLES
      ),
    [rule, cols, rows, gridSize]
  );

  // ── What they have seen before ─────────────────────────────────────────
  const exploringAs = previewing
    ? previewMemoryUser(selection, tokens, memberships ?? [])
    : isDM
      ? null
      : (userId ?? null);
  const { exploredCells, addExplored } = useExploredMemory(
    socket,
    map?.id,
    remembers,
    exploringAs,
    joinedEpoch
  );
  const mapId = map?.id;
  const reportedAt = useRef(0);
  useEffect(() => {
    if (!raster || !remembers || !exploredCells || exploringAs === null || !mapId) return;
    const fresh = diffNew(exploredCells, exploredCellsFromRaster(raster));
    if (fresh.length === 0) return;
    const report = () => {
      reportedAt.current = Date.now();
      addExplored(fresh);
      socket?.getSocket()?.emit('exploration:reveal', { mapId, cells: fresh, userId: exploringAs });
    };
    const timer = setTimeout(report, Math.max(0, reportedAt.current + REPORT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [raster, remembers, exploredCells, exploringAs, mapId, addExplored, socket]);

  // ── The board as they know it ──────────────────────────────────────────
  const clear = useMemo<ReadonlySet<number> | null>(() => {
    if (!fogEnabled || wholeView) return null;
    return previewing ? revealedSetFromFogState(fogState) : (revealed ?? NOTHING);
  }, [fogEnabled, wholeView, previewing, fogState, revealed]);
  const ownCells = useMemo(() => {
    const cells = new Set<number>();
    if (!clear) return cells;
    for (const token of tokens) {
      if (!isOwn(token)) continue;
      const row = gridYToFogRow(token.position.y, token.size.height, rows);
      const col = gridXToFogCol(token.position.x, token.size.width);
      cells.add(fogCellIndex(col, row, { fogCols: cols }));
    }
    return cells;
  }, [clear, tokens, isOwn, cols, rows]);
  const sight = useMemo(() => {
    if (cols === 0 || editing) return null;
    if (wholeView) return fogEnabled && fogState ? dmFogSight(cols, rows, fogState.revealed) : null;
    if (!clear && !raster) return null;
    const cut = sceneSight({
      cols,
      rows,
      gridSize,
      revealed: clear,
      own: ownCells,
      raster,
      explored: remembers ? exploredCells : null,
      night: raster !== null && !globalIllumination,
      glows: globalIllumination
        ? []
        : lights
            .filter((light) => light.enabled)
            .map(({ x, y, dimRadius, color }) => ({
              x,
              y,
              reach: dimRadius * gridSize,
              colour: color,
            })),
    });
    return showsAll(cut) ? null : cut;
  }, [
    cols,
    rows,
    gridSize,
    editing,
    wholeView,
    fogEnabled,
    fogState,
    clear,
    ownCells,
    raster,
    remembers,
    exploredCells,
    lights,
    globalIllumination,
  ]);
  const cut = wholeView ? null : sight;
  const known = useMemo(() => cut && knownSquares(cut), [cut]);
  const seenHeights = useMemo(
    () => (heights && known ? shownHeights(heights, known) : heights),
    [heights, known]
  );
  const walkHeights = useMemo(
    () => (heights && known ? guessedHeights(heights, known) : heights),
    [heights, known]
  );
  // The same pieces give back the same scene, whose pictures are kept by it.
  const keptScene = useRef<{ from: MapScene; pieces: string; scene: MapScene } | null>(null);
  const shownBuilt = useMemo(() => {
    if (!options.built || !known) return options.built;
    const from = options.built.scene;
    if (from.cols !== cols || from.rows !== rows) return options.built;
    const whole = solidInSight(from, known, clear);
    let scene = shownScene(from, known, whole);
    const pieces = scene.props.map((prop) => prop.id).join();
    const kept = keptScene.current;
    if (kept && kept.from === from && kept.pieces === pieces) scene = kept.scene;
    else keptScene.current = { from, pieces, scene };
    return { ...options.built, scene, whole };
  }, [options.built, known, clear, cols, rows]);

  // ── Creatures ──────────────────────────────────────────────────────────
  const visibleTokens = useMemo(() => {
    const canSee = rule?.canSee ?? null;
    const among = previewing
      ? previewTokens(
          tokens,
          isOwn,
          previewControlsFor(selection),
          canSee,
          { gridSize, mapHeight: rows },
          plane
        )
      : tokens.filter((token) => {
          // The server withholds what is out of sight; this is the safeguard.
          if (!canSee || isOwn(token)) return true;
          const { x, y } = tokenCentre(token, gridSize, rows);
          return canSee(x, y);
        });
    const view = {
      isDM: wholeView,
      revealedCells: clear as Set<number> | null,
      isOwnToken: isOwn,
      dmShowSpiritTokens: true,
      mapWidth: cols,
      mapHeight: rows,
    };
    return among.filter((token) => isTokenVisibleTo(token, view));
  }, [tokens, rule, previewing, selection, plane, isOwn, wholeView, clear, cols, rows, gridSize]);

  // ── Roofs ──────────────────────────────────────────────────────────────
  // The roof of a house with a room inside is off while somebody the viewer
  // sees stands in it, and, unless the DM asks for the roofs, while building.
  const roofsOff = editing && !options.roofs;
  const open = useMemo<ReadonlySet<string>>(() => {
    const ids = new Set<string>();
    for (const prop of shownBuilt?.scene.props ?? []) {
      if (!prop.room) continue;
      const squares = new Set(propSquares(prop, cols));
      const within = ({ position, size }: Token) => {
        for (let y = 0; y < size.height; y++)
          for (let x = 0; x < size.width; x++)
            if (squares.has((Math.floor(position.y) + y) * cols + Math.floor(position.x) + x))
              return true;
        return false;
      };
      if (roofsOff || visibleTokens.some(within)) ids.add(prop.id);
    }
    return ids;
  }, [shownBuilt, visibleTokens, roofsOff, cols]);
  const openKey = [...open].join();
  const built = useMemo(() => {
    const scene = shownBuilt?.scene;
    const rooms = scene?.props.filter((prop) => prop.room) ?? [];
    if (rooms.length === 0) return shownBuilt;
    const hidden = new Set(openKey ? openKey.split(',') : []);
    const roofed = new Set(
      rooms.filter(({ id }) => !hidden.has(id)).flatMap((prop) => propSquares(prop, cols))
    );
    for (const prop of scene!.props)
      if (!prop.room && propSquares(prop, cols).every((square) => roofed.has(square)))
        hidden.add(prop.id);
    return { ...shownBuilt!, hidden };
  }, [shownBuilt, openKey, cols]);

  /** Leave out a creature whose walk is passing through squares the viewer does not see. */
  const passing = useCallback(
    (drawn: readonly IsoToken[]): readonly IsoToken[] => {
      if (!cut) return drawn;
      const own = new Set(visibleTokens.filter(isOwn).map((token) => token.id));
      return drawn.filter(({ id, walk, size }) => {
        if (!walk || own.has(id)) return true;
        const x = Math.floor(walk.at.x + size.width / 2);
        const y = Math.floor(walk.at.y + size.height / 2);
        return cellSight(cut, { x, y }) === SEEN;
      });
    },
    [cut, visibleTokens, isOwn]
  );

  /**
   * What spell areas do to a move, from the squares of them the viewer sees.
   * `one` answers for a single square.
   */
  const terrainInSight = useCallback(
    (one: ZoneTerrain | null, size: { width: number; height: number }): ZoneTerrain | null => {
      if (!one) return null;
      return (origin) => {
        const step = { extra: 0, halved: false, blocked: false };
        for (let y = origin.y; y < origin.y + size.height; y++) {
          for (let x = origin.x; x < origin.x + size.width; x++) {
            if (cellSight(cut, { x, y }) !== SEEN) continue;
            const here = one({ x, y });
            step.extra = Math.max(step.extra, here.extra);
            step.halved ||= here.halved;
            step.blocked ||= here.blocked;
          }
        }
        return step;
      };
    },
    [cut]
  );

  // ── Walls and doors ────────────────────────────────────────────────────
  const canSee = rule?.canSee;
  const hasPicture = Boolean(map?.imageUrl);
  const wallLooks = useMemo<WallLooks>(() => {
    const board = { cols, rows, gridSize };
    const isKnown = known ? (x: number, y: number) => known[y * cols + x] === 1 : null;
    const scene = shownBuilt?.scene ?? null;
    return {
      materials: wallMaterials(drawnWalls, scene, seenHeights, board, hasPicture, isKnown),
      indoors: indoorSquares(drawnWalls, board, seenHeights, isKnown),
    };
  }, [drawnWalls, shownBuilt, seenHeights, known, hasPicture, cols, rows, gridSize]);
  const wallsShown = useMemo(() => {
    const seen = shownWalls(drawnWalls, {
      isDM: wholeView,
      lightingEnabled: lit,
      canSee: canSee ?? (() => true),
      discreet: (wall) => wallLooks.materials.get(wall.id) === 'low',
    });
    // Under a roof only the doors of a room show: its walls are the house's.
    const scene = shownBuilt?.scene;
    const covered = new Set<WallSegment>();
    for (const prop of scene?.props ?? []) {
      if (prop.room && !openKey.split(',').includes(prop.id))
        for (const wall of wallsOfRoom(prop, scene!, seen, gridSize))
          if (!wall.type.startsWith('door')) covered.add(wall);
    }
    const shown = covered.size > 0 ? seen.filter((wall) => !covered.has(wall)) : seen;
    // A player is told a locked door is closed, so a preview shows it so.
    return previewing
      ? shown.map((wall) =>
          wall.type === 'door-locked' ? { ...wall, type: 'door-closed' as const } : wall
        )
      : shown;
  }, [drawnWalls, wholeView, lit, canSee, previewing, shownBuilt, openKey, gridSize, wallLooks]);
  const doors = useMemo(() => {
    const viewer = {
      role: userRole,
      lightingEnabled: lit,
      canSee: canSee ?? (() => true),
      fog: clear
        ? {
            grid: { fogCols: cols, fogRows: rows, cellPx: gridSize },
            isRevealed: (cell: number) => clear.has(cell),
          }
        : null,
    };
    return wallsShown.filter((wall) => wall.type.startsWith('door') && doorOffered(wall, viewer));
  }, [wallsShown, userRole, lit, canSee, clear, cols, rows, gridSize]);

  /** The door this viewer may work at an iso pixel, as it is stored. */
  const doorUnder = (
    at: Point,
    view: IsoView,
    pieces: WallPieces | null,
    slop: number
  ): WallSegment | null => {
    const door = pieces && pickDoor(at, doors, view, pieces, slop);
    return door && (storedWalls.find((wall) => wall.id === door.id) ?? null);
  };
  /** Open a closed door or close an open one. The server answers with the door as it then is. */
  const toggleDoor = (door: WallSegment) => {
    const type = door.type === 'door-closed' ? 'door-open' : 'door-closed';
    socket?.getSocket()?.emit('wall:update', { mapId, segment: { ...door, type } });
  };

  // ── What the scene does in the rules, as this viewer may know it ────────
  const rules = useMemo(() => {
    const scene = shownBuilt?.scene;
    if (!scene?.rules) return null;
    const isKnownSquare = ({ x, y }: { x: number; y: number }) =>
      cellSight(cut, { x, y }) !== UNKNOWN;
    const known = drawnWalls.filter((wall) => {
      if (!cut) return true;
      const x = (wall.x1 + wall.x2) / 2 / gridSize;
      const y = rows - (wall.y1 + wall.y2) / 2 / gridSize;
      return [-0.1, 0.1].some((dx) =>
        [-0.1, 0.1].some((dy) => isKnownSquare({ x: Math.floor(x + dx), y: Math.floor(y + dy) }))
      );
    });
    return {
      /** What gives cover, for coverWith: only what is known, so that no hint tells of the rest. */
      scenery: sceneryFor(scene, known, walkHeights, gridSize),
      rough: difficultScenery(scene),
      crossing: wallCrossing(known, rows, gridSize),
    };
  }, [shownBuilt, cut, drawnWalls, walkHeights, gridSize, rows]);

  return {
    /** What is hidden and how dark the rest is; null draws the whole board as it is. */
    sight,
    /** The heights as known, and as movement is worked out by. */
    heights: seenHeights,
    walkHeights,
    built,
    rules,
    /** The walls the map holds, without an edit under way. */
    storedWalls,
    /** Take the walls the server answered an edit with, ahead of its event. */
    setWalls,
    visibleTokens,
    passing,
    terrainInSight,
    walls: wallsShown,
    /** What they are made of, and which squares they close in. */
    wallLooks,
    doorUnder,
    toggleDoor,
    previewing,
    /** The preview's picker, offered to the DM where something is hidden from players. */
    choices,
    offersPreview: isDM && (preview.on || lit || fogEnabled),
    memberships: memberships ?? [],
  };
}
