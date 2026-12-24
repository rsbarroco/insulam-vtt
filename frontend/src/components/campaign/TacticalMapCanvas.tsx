// ============================================
// The tactical (isometric) view of the current map
//
// The same map, tokens and socket events as the top-down MapCanvas, drawn on
// a diamond grid with tile heights and a camera that turns in quarter turns.
// Tokens are picked up with a click and put down with a second click, as in
// the top-down view, and the moves go out as the same events.
//
// The DM's drawing tools (walls, fog, lights, the ruler) stay in the top-down
// view; MapView decides which of the two is on screen.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Eraser,
  Grid3x3,
  Hammer,
  Maximize,
  Mountain,
  RotateCcw,
  RotateCw,
  Shrub,
  Undo2,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import {
  useCharacterHp,
  useCombatState,
  useCurrentTurnTokenId,
  useGameStore,
  useMapPeekTokenId,
  useTokenList,
} from '@/stores/gameStore';
import type { CampaignMap, Token, TokenMovedEvent } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { controlsToken } from '@/utils/tokenOwnership';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import Button from '@/components/ui/Button';
import AttackMenu from './AttackMenu';
import { useSpellZones } from './map/useSpellZones';
import { footprintOf, zoneTerrain } from './map/zoneTerrain';
import { useLongPress } from '@/hooks/useLongPress';
import { areaCells, standsIn, type AreaOfEffect } from '@/utils/boardArea';
import { fightSpeed, formatFeet, movementLeft, steadiedSpeed } from '@/utils/turn';
import { usePictures, useTokenImages } from './map/useTokenImages';
import { cachedTokenImage, placeholderColor, DOWNED_TOKEN_ALPHA } from './map/layers/drawTokens';
import {
  blockingTokensAt,
  isTokenDowned,
  isTokenVisibleTo,
  pickMovableTokenAt,
  pickTokenAt,
  visibleTokenHp,
} from './map/tokenHitTest';
import { releaseHeldToken } from './map/tokenHold';
import { isTypingInto } from './map/typingTarget';
import { heightAt, isHeightGrid, MAX_TILE_HEIGHT } from './map/iso/heightGrid';
import { useHeightBrush } from './map/iso/useHeightBrush';
import { useSceneEditor, type SceneEditor } from './map/iso/useSceneEditor';
import { usePinch } from './map/iso/usePinch';
import SceneTools from './map/iso/SceneTools';
import { readScene } from '@/utils/mapScene';
import { coverBetween, coverLabel, distanceFeet } from './map/iso/sight';
import { cellKey, computeReach, FALL_FEET, fallDamageDice, impassableUnder, pathTo } from './map/iso/reach';
import {
  reachObstacles,
  speedPatch,
  isProne,
  movingSpeed,
  readSpeedOverride,
  walkingSpeedFromLine,
  TACTICAL_LIMITS,
} from './map/iso/tacticalStats';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { BrushMode } from './map/iso/heightBrush';
import {
  isoBoardSize,
  isoMetrics,
  pickCell,
  turnCamera,
  type Cell,
  type IsoView,
  type QuarterTurn,
} from './map/iso/projection';
import {
  drawIsoScene,
  ISO_COLOURS,
  type IsoCamera,
  type IsoToken,
} from './map/iso/drawIsoScene';
import { pickToken, type IsoFigure } from './map/iso/drawFigures';
import { beginWalk, onTheirWalks, type Walk } from './map/iso/figureWalk';
import { facingAfterWalk, straightWalk, walkedPath } from '@/figures/tokenWalk';
import type { Figure } from '@/figures/types';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
/** Moves of a held token are sent at most this often, as in the top-down view. */
const MOVE_THROTTLE_MS = 16;
/** A press that travels less than this is a click, not a pan. */
const CLICK_SLOP_PX = 4;
/** Room the panel of the scene tools takes: its width on a wide view, its height on a narrow one. */
const SCENE_PANEL = { width: 336, height: 240 } as const;
const TURN_RING = '#facc15';
const PEEK_RING = '#60a5fa';

/** Cliff heights the DM can pick, in height steps (half a square each). */
const CLIFF_STEPS = [2, 3, 4, 6, 8, 12] as const;

const BRUSHES: ReadonlyArray<{ mode: BrushMode; icon: typeof ArrowUp; label: string }> = [
  { mode: 'raise', icon: ArrowUp, label: 'Raise squares' },
  { mode: 'lower', icon: ArrowDown, label: 'Lower squares' },
  { mode: 'level', icon: Mountain, label: 'Set squares to a height' },
  { mode: 'difficult', icon: Shrub, label: 'Mark Difficult Terrain (start on a marked square to clear)' },
  { mode: 'blocked', icon: Ban, label: 'Mark impassable squares: trees, rocks, objects (start on a marked square to clear)' },
];

const cellOf = (position: { x: number; y: number }): Cell => ({ x: Math.floor(position.x), y: Math.floor(position.y) });

/** A token's figure with its pictures, or null while the front one is not loaded or has failed. */
function loadedFigure(
  figure: Figure | null | undefined,
  pictures: ReadonlyMap<string, HTMLImageElement>
): IsoFigure | null {
  if (!figure || figure.kind === 'made') return figure ?? null;
  const front = pictures.get(figure.front);
  if (!front || front.naturalWidth === 0) return null;
  const back = figure.back ? pictures.get(figure.back) : undefined;
  return { ...figure, front, back: back && back.naturalWidth > 0 ? back : undefined };
}

/** Where a footprint goes so that the pointed cell is at its middle, kept on the board. */
export function footprintOriginAt(
  cell: Cell,
  size: { width: number; height: number },
  board: { cols: number; rows: number }
): Cell {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
  return {
    x: clamp(cell.x - Math.floor((size.width - 1) / 2), board.cols - size.width),
    y: clamp(cell.y - Math.floor((size.height - 1) / 2), board.rows - size.height),
  };
}

/** The camera that shows the whole board, centred, with a margin. */
export function fitCamera(
  view: IsoView,
  canvas: { width: number; height: number },
  tallest: number
): IsoCamera {
  const board = isoBoardSize(view);
  // The box leaves room above the board for the tallest possible tile; only
  // the part this board's own tallest tile reaches needs to fit.
  const unused = (MAX_TILE_HEIGHT - tallest) * isoMetrics(view.gridSize).stepH;
  const usedH = board.h - unused;
  const margin = 32;
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, (canvas.width - margin * 2) / board.w, (canvas.height - margin * 2) / usedH)
  );
  return {
    zoom,
    pan: {
      x: (canvas.width - board.w * zoom) / 2,
      y: (canvas.height - usedH * zoom) / 2 - unused * zoom,
    },
  };
}

/** The attack menu's width (Tailwind w-72) and the least height it is given before it moves up. */
const ATTACK_MENU_WIDTH = 288;
const ATTACK_MENU_ROOM = 360;

/**
 * Where the attack menu opens: at the point clicked, moved left and up as far
 * as it must to stay inside the view, and no taller than the room below it,
 * so that it scrolls rather than running off the view's edge.
 */
export function attackMenuPlacement(
  at: { x: number; y: number },
  view: { width: number; height: number }
): { left: number; top: number; maxHeight: number } {
  const margin = 8;
  const left = Math.max(margin, Math.min(at.x, view.width - ATTACK_MENU_WIDTH - margin));
  const room = Math.min(ATTACK_MENU_ROOM, view.height - margin * 2);
  const top = Math.max(margin, Math.min(at.y, view.height - margin - room));
  return { left, top, maxHeight: Math.max(0, view.height - margin - top) };
}

/** The keys of the scene tools. True when one was used. */
function sceneKey(event: KeyboardEvent, build: SceneEditor): boolean {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    if (key === 'y' || (key === 'z' && event.shiftKey)) build.redo();
    else if (key === 'z') build.undo();
    else return false;
    return true;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (key === 'r') build.turn();
  else if ((key === 'delete' || key === 'backspace') && build.chosen) build.deleteChosen();
  else if (key === 'escape') build.setOpen(false);
  else return false;
  return true;
}

interface TacticalMapCanvasProps {
  /** The switch to the other view, shown as the toolbar's last control. */
  viewSwitch?: ReactNode;
}

export default function TacticalMapCanvas({ viewSwitch }: TacticalMapCanvasProps = {}) {
  const { currentMap, setCurrentMap, userRole, campaign } = useCampaign();
  const { socket } = useWebSocket();
  const { user } = useAuth();
  const { showToast } = useToast();
  const tokens = useTokenList();
  const tokenImages = useTokenImages(tokens);
  const characterHpCache = useCharacterHp();
  const currentTurnTokenId = useCurrentTurnTokenId();
  const peekTokenId = useMapPeekTokenId();
  const combat = useCombatState();
  const isDM = userRole === 'DM';

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [camera, setCamera] = useState<IsoCamera>({ zoom: 1, pan: { x: 0, y: 0 } });
  const [showGrid, setShowGrid] = useState(true);
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [hoverCell, setHoverCell] = useState<Cell | null>(null);
  /** The token whose body is under the pointer, whichever cell that is over. */
  const [hoverBodyId, setHoverBodyId] = useState<string | null>(null);
  const [held, setHeld] = useState<Token | null>(null);
  /** The map the held token was picked up on, which is where it goes back to. */
  const heldOnMapRef = useRef<string | null>(null);
  const lastMoveEmitRef = useRef(0);
  const pressRef = useRef<{
    x: number;
    y: number;
    pan: { x: number; y: number };
    moved: boolean;
    button: number;
  } | null>(null);
  /** The token whose movement numbers the DM is editing, and where the editor sits. */
  const [editing, setEditing] = useState<{ tokenId: string; x: number; y: number } | null>(null);
  /** The target the held token is about to attack, and where its menu opens. */
  // What a held token was right-clicked on: another token, or an empty square
  // to aim an area at (targetId empty, `cell` the square).
  const [attacking, setAttacking] = useState<{
    targetId: string;
    cell?: { x: number; y: number };
    x: number;
    y: number;
  } | null>(null);

  const heights = isHeightGrid(currentMap?.tileHeights) ? currentMap.tileHeights : null;
  // Heights for another size of board would put tiles in the wrong place;
  // a resize sends new ones, and until they arrive the board is flat.
  const storedHeights =
    heights && currentMap && heights.cols === currentMap.width && heights.rows === currentMap.height
      ? heights
      : null;

  // The DM's height brush. Its draft is what is drawn while a stroke is
  // being painted or saved.
  const brush = useHeightBrush({
    campaignId: campaign?.id,
    mapId: currentMap?.id,
    cols: currentMap?.width ?? 0,
    rows: currentMap?.height ?? 0,
    stored: storedHeights,
    onError: (message) => showToast(message, 'error'),
    onSaved: (savedMapId, tileHeights) =>
      setCurrentMap((latest) =>
        latest && latest.id === savedMapId ? { ...latest, tileHeights } : latest
      ),
  });
  const boardHeights = brush.heights;
  const brushMode = isDM ? brush.mode : null;
  const paintingRef = useRef(false);

  const view = useMemo<IsoView | null>(
    () =>
      currentMap
        ? {
            cols: currentMap.width,
            rows: currentMap.height,
            gridSize: currentMap.gridSize,
            rotation,
          }
        : null,
    [currentMap, rotation]
  );

  // The ground and scenery the DM built, and the DM's tools for them.
  const storedScene = useMemo(() => readScene(currentMap?.scene), [currentMap?.scene]);
  const storedHeightsRef = useRef(storedHeights);
  storedHeightsRef.current = storedHeights;
  const editor = useSceneEditor({
    campaignId: campaign?.id,
    mapId: currentMap?.id,
    cols: currentMap?.width ?? 0,
    rows: currentMap?.height ?? 0,
    stored: storedScene,
    heights: boardHeights,
    view,
    onError: (message) => showToast(message, 'error'),
    onSaved: (savedMapId, scene, tileHeights) => {
      brush.carryBlocked(storedHeightsRef.current, tileHeights);
      setCurrentMap((latest) =>
        latest && latest.id === savedMapId ? { ...latest, scene, tileHeights } : latest
      );
    },
  });
  const building = isDM && editor.open;
  // Pictures of the scene are made over a few frames; each asks for the next.
  const [sceneFrame, setSceneFrame] = useState(0);
  const built = useMemo(
    () => editor.built && { ...editor.built, onUnfinished: () => setSceneFrame((n) => n + 1) },
    [editor.built]
  );

  // ── Map picture ────────────────────────────────────────────────────────
  const imageUrl = currentMap?.imageUrl;
  useEffect(() => {
    if (!imageUrl) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setMapImage(img);
    img.onerror = () => setMapImage(null);
    img.src = imageUrl;
    return () => {
      img.onload = null;
      img.onerror = null;
      setMapImage(null);
    };
  }, [imageUrl]);

  // ── Canvas size ────────────────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () =>
      setCanvasSize({ width: container.clientWidth, height: container.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // ── Camera ─────────────────────────────────────────────────────────────
  const tallest = useMemo(
    () => (boardHeights ? Math.max(0, ...boardHeights.heights) : 0),
    [boardHeights]
  );
  // The panel of the scene tools covers the left of a wide view and the bottom
  // of a narrow one. The board is fitted beside it, and moves over for it.
  const wide = canvasSize.width >= SCENE_PANEL.width * 2;
  const panelLeft = building && wide ? SCENE_PANEL.width : 0;
  const panelBottom = building && !wide ? SCENE_PANEL.height : 0;
  const fit = useCallback(() => {
    if (!view || canvasSize.width === 0 || canvasSize.height === 0) return;
    const room = {
      width: canvasSize.width - panelLeft,
      height: canvasSize.height - panelBottom,
    };
    const { zoom, pan } = fitCamera(view, room, tallest);
    setCamera({ zoom, pan: { x: pan.x + panelLeft, y: pan.y } });
  }, [view, canvasSize, tallest, panelLeft, panelBottom]);
  const panelRef = useRef({ left: 0, bottom: 0 });
  useEffect(() => {
    const dx = (panelLeft - panelRef.current.left) / 2;
    const dy = (panelRef.current.bottom - panelBottom) / 2;
    panelRef.current = { left: panelLeft, bottom: panelBottom };
    if (dx !== 0 || dy !== 0)
      setCamera(({ zoom, pan }) => ({ zoom, pan: { x: pan.x + dx, y: pan.y + dy } }));
  }, [panelLeft, panelBottom]);

  // Fit when the board, its turn or the room for it changes; not when a
  // height is edited, which would move the board under the DM's pointer.
  const fitKey = view
    ? `${currentMap?.id}:${view.cols}x${view.rows}:${view.rotation}:${canvasSize.width > 0}`
    : '';
  const fittedKeyRef = useRef('');
  useEffect(() => {
    if (!fitKey || canvasSize.width === 0 || fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    fit();
  }, [fitKey, canvasSize.width, fit]);

  // ── Live map changes this view depends on ──────────────────────────────
  // MapCanvas applies these while it is on screen; this view must too, above
  // all so that fog or lighting switched on sends a player back to the
  // top-down view, which is the one that hides what they may not see.
  useEffect(() => {
    const io = socket?.getSocket();
    if (!io) return;
    const onSettings = (data: {
      mapId: string;
      lightingEnabled: boolean;
      fogEnabled: boolean;
      globalIllumination: boolean;
      explorationEnabled: boolean;
    }) => {
      setCurrentMap((latest) =>
        latest && latest.id === data.mapId
          ? {
              ...latest,
              lightingEnabled: data.lightingEnabled,
              fogEnabled: data.fogEnabled,
              globalIllumination: data.globalIllumination,
              explorationEnabled: data.explorationEnabled,
            }
          : latest
      );
    };
    io.on('map:settings:updated', onSettings);
    return () => {
      io.off('map:settings:updated', onSettings);
    };
  }, [socket, setCurrentMap]);

  // A map sent whole: the DM hid or changed a token, or the server resolved
  // damage, a fall or a condition on one. Without this the view kept the
  // tokens it opened with until the top-down view was shown again.
  useEffect(() => {
    if (!socket) return;
    const onMapChanged = ({ mapData }: { mapId: string; mapData: CampaignMap }) => {
      setCurrentMap(mapData);
      useGameStore.getState().setTokens(mapData.tokens || []);
    };
    socket.onMapChanged(onMapChanged);
    return () => {
      socket.off('map.changed', onMapChanged);
    };
  }, [socket, setCurrentMap]);

  // ── Tokens ─────────────────────────────────────────────────────────────
  const canMoveToken = useCallback(
    (token: Token): boolean => {
      if (!campaign) return false;
      if (isDM) return true;
      if (campaign.status === 'PAUSED' || campaign.status === 'INACTIVE') return false;
      return controlsToken(token, user?.id, userRole);
    },
    [campaign, isDM, user?.id, userRole]
  );

  const tokenView = useMemo(
    () => ({
      isDM,
      // This view is shown to players only on a map with no fog and no
      // dynamic lighting (see MapView), so nothing here is hidden by either.
      revealedCells: null,
      isOwnToken: (token: Token) => controlsToken(token, user?.id, userRole),
      dmShowSpiritTokens: true,
      mapWidth: currentMap?.width ?? 0,
      mapHeight: currentMap?.height ?? 0,
    }),
    [isDM, user?.id, userRole, currentMap?.width, currentMap?.height]
  );

  const visibleTokens = useMemo(
    () => tokens.filter((token) => isTokenVisibleTo(token, tokenView)),
    [tokens, tokenView]
  );

  const figureAddresses = useMemo(
    () =>
      visibleTokens.flatMap(({ figure }) => (figure?.kind === 'picture' ? [figure.front, figure.back] : [])),
    [visibleTokens]
  );
  const figurePictures = usePictures(figureAddresses);

  // ── Walking ────────────────────────────────────────────────────────────
  // A token moved, by anyone, is at its new square at once; only its drawing
  // walks there. With reduced motion there are no walks, so it jumps.
  const reducedMotion = useReducedMotion();
  const walksRef = useRef(new Map<string, Walk>());
  const startWalk = useCallback(
    (token: Token, squares: readonly Cell[]) => {
      if (reducedMotion || squares.length === 0) return;
      const running = walksRef.current.get(token.id);
      walksRef.current.set(
        token.id,
        beginWalk(cellOf(token.position), squares, token.facing, performance.now(), running)
      );
    },
    [reducedMotion]
  );
  useEffect(() => {
    if (reducedMotion) walksRef.current.clear();
  }, [reducedMotion, currentMap?.id]);

  // Moves made by others, and the server putting a token back.
  useEffect(() => {
    if (!socket) return;
    const onTokenMoved = (event: TokenMovedEvent) => {
      // While someone carries a token it stands where it was here: a figure
      // walks once it is put down.
      if (event.dragging) return;
      const store = useGameStore.getState();
      const token = store.tokens[event.tokenId];
      if (!token) return;
      const from = cellOf(token.position);
      const to = cellOf(event);
      startWalk(token, walkedPath(event.path, from, to) ?? straightWalk(from, to));
      store.receiveTokenMove(event.tokenId, { x: event.x, y: event.y }, false, event.facing);
    };
    socket.onTokenMoved(onTokenMoved);
    return () => {
      socket.off('token.moved', onTokenMoved);
    };
  }, [socket, startWalk]);

  const sceneTokens = useMemo<IsoToken[]>(
    () =>
      visibleTokens.map((token) => {
        let alpha = 1;
        if (isTokenDowned(token, characterHpCache)) alpha = DOWNED_TOKEN_ALPHA;
        if (token.layer === TokenLayer.SPIRIT) alpha = Math.min(alpha, 0.6);
        // Only the DM is sent a hidden token.
        if (!token.visible) alpha = Math.min(alpha, 0.5);
        if (held?.id === token.id) alpha = 0.35;
        return {
          id: token.id,
          cell: cellOf(token.position),
          size: token.size,
          image: cachedTokenImage(token, tokenImages),
          colour: placeholderColor(token),
          initial: (token.name || '?').charAt(0).toUpperCase(),
          figure: loadedFigure(token.figure, figurePictures),
          facing: token.facing,
          name: tokenDisplayName(token),
          hp: visibleTokenHp(token, characterHpCache, isDM),
          conditions: token.conditions ?? [],
          ring:
            token.id === currentTurnTokenId
              ? TURN_RING
              : token.id === peekTokenId
                ? PEEK_RING
                : undefined,
          alpha,
        };
      }),
    [visibleTokens, characterHpCache, held?.id, tokenImages, figurePictures, currentTurnTokenId, peekTokenId, isDM]
  );

  const hoverToken = useMemo(() => {
    const onBody = hoverBodyId ? visibleTokens.find((token) => token.id === hoverBodyId) : undefined;
    if (onBody) return onBody;
    if (!hoverCell) return null;
    for (let i = visibleTokens.length - 1; i >= 0; i--) {
      const token = visibleTokens[i];
      const { x, y } = token.position;
      if (
        hoverCell.x >= x &&
        hoverCell.x < x + token.size.width &&
        hoverCell.y >= y &&
        hoverCell.y < y + token.size.height
      ) {
        return token;
      }
    }
    return null;
  }, [hoverCell, hoverBodyId, visibleTokens]);

  // ── Reach ──────────────────────────────────────────────────────────────
  // Shown for the held token, or the one pointed at, when it has a speed:
  // from its stat block, or set on it by the DM. What is in the way is what
  // this viewer can see.
  const reachToken = held ?? (brushMode ? null : hoverToken);
  const ownSpeed = reachToken ? movingSpeed(reachToken) : null;
  // A Slow mastery on the creature takes 10 feet off; Haste doubles it, Slow halves it.
  const fullSpeed = ownSpeed === null || !reachToken ? ownSpeed : fightSpeed(ownSpeed, combat.marks, reachToken.id);
  // On its own turn in combat a token has what is left of its movement.
  const actingTurn =
    reachToken && combat.active && combat.currentTokenId === reachToken.id ? combat.turn : null;
  const reachSpeed =
    fullSpeed !== null && actingTurn
      ? movementLeft(steadiedSpeed(fullSpeed, actingTurn), actingTurn)
      : fullSpeed;
  // What the spell areas on this map do to its movement: Difficult Terrain, halved Speed, walls.
  const terrain = useMemo(() => {
    if (!reachToken || !currentMap) return null;
    return zoneTerrain(
      combat.zones.filter((zone) => zone.mapId === currentMap.id),
      reachToken,
      (zone) => footprintOf(tokens.find((token) => token.id === zone.casterId)),
      {
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule === 'alternating' ? 'alternating' : 'flat',
        cols: currentMap.width,
        rows: currentMap.height,
      }
    );
  }, [reachToken, currentMap, combat.zones, tokens]);
  const reach = useMemo(() => {
    if (!reachToken || reachSpeed === null || !currentMap) return null;
    const obstacles = reachObstacles(reachToken, visibleTokens, characterHpCache);
    return computeReach(
      {
        cell: { x: Math.floor(reachToken.position.x), y: Math.floor(reachToken.position.y) },
        size: reachToken.size,
        speed: reachSpeed,
        crawling: isProne(reachToken),
      },
      {
        cols: currentMap.width,
        rows: currentMap.height,
        heights: boardHeights,
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule,
        ...obstacles,
        terrain,
      }
    );
  }, [reachToken, reachSpeed, currentMap, visibleTokens, characterHpCache, boardHeights, terrain]);

  const dropCell = useMemo(
    () =>
      held && hoverCell && currentMap
        ? footprintOriginAt(hoverCell, held.size, {
            cols: currentMap.width,
            rows: currentMap.height,
          })
        : null,
    [held, hoverCell, currentMap]
  );
  const dropPath = useMemo(
    () => (reach && dropCell ? pathTo(reach, dropCell) : null),
    [reach, dropCell]
  );
  // The area of the effect being aimed from the menu, the squares it covers
  // and the creatures standing in them.
  const [aimedArea, setAimedArea] = useState<AreaOfEffect | null>(null);
  const standingOf = (token: Token) => ({
    cell: { x: Math.floor(token.position.x), y: Math.floor(token.position.y) },
    size: token.size,
  });
  const aimTarget = attacking
    ? (tokens.find((token) => token.id === attacking.targetId) ?? null)
    : null;
  // Where an area is aimed: the token right-clicked, or the empty square.
  const aimStanding = aimTarget
    ? standingOf(aimTarget)
    : attacking?.cell
      ? { cell: attacking.cell, size: { width: 1, height: 1 } }
      : null;
  const cellsOfArea = (area: AreaOfEffect): Set<string> =>
    held && aimStanding && currentMap
      ? areaCells(area, standingOf(held), aimStanding, {
          cols: currentMap.width,
          rows: currentMap.height,
          feetPerSquare: currentMap.feetPerSquare,
        })
      : new Set();
  const aimedCells = useMemo(
    () => (aimedArea ? cellsOfArea(aimedArea) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cellsOfArea reads only what is listed here
    [aimedArea, held, aimTarget, attacking?.cell?.x, attacking?.cell?.y, currentMap]
  );
  const caughtBy = (area: AreaOfEffect) => {
    const cells = cellsOfArea(area);
    return visibleTokens
      .filter(
        (token) =>
          token.layer === held?.layer &&
          token.type !== TokenType.OBJECT &&
          standsIn(standingOf(token), cells)
      )
      .map((token) => ({ id: token.id, name: tokenDisplayName(token) }));
  };

  const sceneReach = useMemo(
    () =>
      reach && reachToken
        ? { stops: new Set(reach.stops.keys()), size: reachToken.size, path: dropPath ?? [] }
        : null,
    [reach, reachToken, dropPath]
  );

  // ── Sight ──────────────────────────────────────────────────────────────
  // While a token is carried over another, how far that one is from where
  // the carried token stands, and the cover it has from there.
  const sightTarget = held && hoverToken && hoverToken.id !== held.id ? hoverToken : null;
  const sight = useMemo(() => {
    if (!held || !sightTarget || !currentMap) return null;
    const standing = (token: Token) => ({
      cell: { x: Math.floor(token.position.x), y: Math.floor(token.position.y) },
      size: token.size,
    });
    const attacker = standing(held);
    const target = standing(sightTarget);
    const others = visibleTokens
      .filter(
        (token) =>
          token.id !== held.id &&
          token.id !== sightTarget.id &&
          token.layer === held.layer &&
          !isTokenDowned(token, characterHpCache)
      )
      .map(standing);
    return {
      feet: distanceFeet(attacker, target, {
        heights: boardHeights,
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule,
      }),
      cover: coverBetween(attacker, target, { heights: boardHeights, others }),
    };
  }, [held, sightTarget, currentMap, visibleTokens, characterHpCache, boardHeights]);
  const sightLine = useMemo(() => {
    if (!sight || !held || !sightTarget) return null;
    const from = sceneTokens.find((token) => token.id === held.id);
    const to = sceneTokens.find((token) => token.id === sightTarget.id);
    if (!from || !to) return null;
    const colour =
      sight.cover === 'none'
        ? ISO_COLOURS.sightClear
        : sight.cover === 'total'
          ? ISO_COLOURS.sightBlocked
          : ISO_COLOURS.sightCover;
    return { from, to, colour };
  }, [sight, held, sightTarget, sceneTokens]);

  // What putting the token down here costs, for the hint.
  const dropStop = reach && dropCell ? (reach.stops.get(cellKey(dropCell)) ?? null) : null;
  const moveSummary =
    reachSpeed === null
      ? ''
      : !dropStop
        ? 'out of reach'
        : `${dropStop.feet} of ${reachSpeed} ft` +
          (dropStop.fallFeet > 0
            ? ` · falls ${dropStop.fallFeet} ft (${fallDamageDice(dropStop.fallFeet)}d6)`
            : '');

  const drop = useMemo(() => {
    if (!held || !dropCell) return null;
    const blocked =
      !isDM &&
      (impassableUnder(dropCell, held.size, boardHeights) ||
        terrain?.(dropCell).blocked === true ||
        blockingTokensAt(tokens, held, dropCell, characterHpCache).length > 0);
    const token = sceneTokens.find((candidate) => candidate.id === held.id);
    const from = cellOf(held.position);
    return token
      ? {
          token,
          cell: dropCell,
          facing: facingAfterWalk(from, dropPath ?? straightWalk(from, dropCell), held.facing),
          blocked,
          outOfReach: reach !== null && dropPath === null,
        }
      : null;
  }, [held, dropCell, isDM, tokens, characterHpCache, sceneTokens, reach, dropPath, boardHeights, terrain]);

  // The areas spells left on this map, drawn for everyone.
  const spellZones = useSpellZones(currentMap, tokens);
  const zoneScene = useMemo(
    () =>
      spellZones.map((zone) => ({
        spell: zone.spell,
        cells: new Set(zone.cells.map((cell) => `${cell.x},${cell.y}`)),
        label: zone.label,
        ...(zone.hot ? { hot: new Set(zone.hot.map((cell) => `${cell.x},${cell.y}`)) } : {}),
        ...(zone.blocks ? { blocks: true } : {}),
      })),
    [spellZones]
  );

  // ── Drawing ────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !view || canvasSize.width === 0) return;
    let frame = 0;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(canvasSize.width * ratio);
      const height = Math.round(canvasSize.height * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      drawIsoScene(
        ctx,
        {
          view,
          heights: boardHeights,
          built,
          mapImage,
          showGrid,
          tokens: onTheirWalks(sceneTokens, walksRef.current, performance.now(), boardHeights),
          pixelRatio: ratio,
          pointedId: hoverToken?.id,
          hoverCell: held ? null : hoverCell,
          drop,
          reach: sceneReach,
          sightLine,
          area: aimedCells,
          zones: zoneScene,
        },
        { zoom: camera.zoom * ratio, pan: { x: camera.pan.x * ratio, y: camera.pan.y * ratio } },
        { width, height }
      );
      // One frame more after a walk ends draws the token standing.
      if (walksRef.current.size > 0) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [
    view,
    boardHeights,
    built,
    sceneFrame,
    mapImage,
    showGrid,
    sceneTokens,
    hoverToken,
    hoverCell,
    held,
    drop,
    sceneReach,
    sightLine,
    aimedCells,
    zoneScene,
    camera,
    canvasSize,
  ]);

  // ── Pointer ────────────────────────────────────────────────────────────
  const toIso = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return {
        x: (event.clientX - rect.left - camera.pan.x) / camera.zoom,
        y: (event.clientY - rect.top - camera.pan.y) / camera.zoom,
      };
    },
    [camera]
  );

  /** The token whose body is under an iso point, wherever it is on its walk. */
  const bodyUnder = (at: { x: number; y: number }, among: readonly IsoToken[]): IsoToken | null =>
    view &&
    pickToken(
      at.x,
      at.y,
      onTheirWalks(among, walksRef.current, performance.now(), boardHeights),
      boardHeights,
      view
    );

  const canEmit = useCallback(() => Boolean(socket?.getSocket()), [socket]);

  const cancelHold = useCallback(() => {
    if (held && currentMap && canEmit()) {
      socket!.emitTokenMove(releaseHeldToken(held, heldOnMapRef.current ?? currentMap.id));
    }
    setHeld(null);
    setAttacking(null);
  }, [held, currentMap, canEmit, socket]);

  // A held token goes back if the map changes under it or this view closes.
  const cancelHoldRef = useRef(cancelHold);
  cancelHoldRef.current = cancelHold;
  const mapId = currentMap?.id;
  useEffect(() => () => cancelHoldRef.current(), [mapId]);

  const click = (event: React.PointerEvent) => {
    const iso = toIso(event);
    if (!iso || !view || !currentMap) return;
    if (attacking) {
      setAttacking(null);
      return;
    }
    if (held) {
      const cell = pickCell(iso.x, iso.y, view, boardHeights);
      if (!cell) return;
      const target = footprintOriginAt(cell, held.size, {
        cols: currentMap.width,
        rows: currentMap.height,
      });
      if (!isDM) {
        if (impassableUnder(target, held.size, boardHeights)) {
          showToast('Nobody can stand there: the square is impassable.', 'info');
          cancelHold();
          return;
        }
        if (terrain?.(target).blocked) {
          showToast('Nobody can stand there: a wall stands in the square.', 'info');
          cancelHold();
          return;
        }
        const blockedBy = blockingTokensAt(tokens, held, target, characterHpCache);
        if (blockedBy.length > 0) {
          showToast(`${tokenDisplayName(blockedBy[0])} is already standing there.`, 'info');
          cancelHold();
          return;
        }
      }
      const from = cellOf(held.position);
      const known = reach ? walkedPath(pathTo(reach, target), from, target) : null;
      if (canEmit())
        socket!.emitTokenMoveEnd({
          tokenId: held.id,
          mapId: currentMap.id,
          x: target.x,
          y: target.y,
          ...(known && { path: known }),
        });
      const squares = known ?? straightWalk(from, target);
      startWalk(held, squares);
      useGameStore.getState().applyTokenMove(held.id, target, facingAfterWalk(from, squares, held.facing));
      // On its own turn, a move inside its reach is counted against its
      // movement. One outside it is the table's to settle, and counts nothing.
      const walked = actingTurn && reach ? reach.stops.get(cellKey(target)) : undefined;
      if (walked && walked.feet > 0 && canEmit()) {
        socket!.emitTurnUpdate({ movementSpent: actingTurn!.movementSpent + walked.feet });
      }
      // A drop of 10 feet or more on the way is a fall: the server rolls its
      // damage and lands the creature Prone.
      const fell = reach?.stops.get(cellKey(target))?.fallFeet ?? 0;
      if (fell >= FALL_FEET && canEmit()) {
        void socket!.resolveFall(held.id, fell).then((answer) =>
          showToast(answer.ok ? answer.summary : answer.error, answer.ok ? 'info' : 'error')
        );
      }
      setHeld(null);
      return;
    }

    // A body stands above its cell and can cover the cells behind it, so the
    // body under the pointer is asked first, then the cell.
    const body = bodyUnder(iso, sceneTokens);
    const onBody = body ? visibleTokens.find((token) => token.id === body.id) : undefined;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    const token =
      onBody && canMoveToken(onBody)
        ? onBody
        : cell
          ? pickMovableTokenAt(tokens, cell.x, cell.y, canMoveToken, tokenView)
          : null;
    if (!token) return;
    heldOnMapRef.current = currentMap.id;
    setHeld(token);
    if (canEmit()) socket!.emitTokenMoveStart({ tokenId: token.id, mapId: currentMap.id });
  };

  /** The token under the pointer: its body first, then the cell. */
  const tokenUnder = (event: { clientX: number; clientY: number }): Token | null => {
    const iso = toIso(event);
    if (!iso || !view) return null;
    const body = bodyUnder(iso, sceneTokens);
    if (body) return visibleTokens.find((token) => token.id === body.id) ?? null;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    return cell ? pickTokenAt(tokens, cell.x, cell.y, tokenView) : null;
  };

  /**
   * Right-click on another token while one is held: the held one attacks it.
   * On an empty square, it can aim an area effect there.
   */
  const openAttackMenu = (event: { clientX: number; clientY: number }) => {
    const target = tokenUnder(event);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!held || !rect || target?.id === held.id) {
      setAttacking(null);
      return;
    }
    if (!target) {
      const iso = toIso(event);
      const cell = iso && view ? pickCell(iso.x, iso.y, view, boardHeights) : null;
      setAttacking(
        cell ? { targetId: '', cell: { x: cell.x, y: cell.y }, x: event.clientX - rect.left, y: event.clientY - rect.top } : null
      );
      return;
    }
    setAttacking({
      targetId: target.id,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  const openStatsEditor = (event: { clientX: number; clientY: number }) => {
    if (held) {
      openAttackMenu(event);
      return;
    }
    if (!isDM) return;
    const token = tokenUnder(event);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!token || !rect) {
      setEditing(null);
      return;
    }
    setEditing({ tokenId: token.id, x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const saveSpeed = async (tokenId: string, speed: number | null) => {
    if (!campaign?.id || !currentMap?.id) return;
    const token = useGameStore.getState().tokens[tokenId];
    if (!token) return;
    const before = token.metadata;
    const metadata = { ...(before ?? {}), ...speedPatch(speed) };
    useGameStore.getState().patchToken(tokenId, { metadata });
    setEditing(null);
    try {
      await api.updateToken(campaign.id, currentMap.id, tokenId, {
        metadata: speedPatch(speed),
      });
    } catch (error) {
      useGameStore.getState().patchToken(tokenId, { metadata: before });
      showToast(apiErrorMessage(error) ?? 'The speed could not be saved', 'error');
    }
  };

  const paintAt = (event: { clientX: number; clientY: number }) => {
    const iso = toIso(event);
    if (!iso || !view) return;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    if (cell) brush.paint(cell);
  };

  // A touch screen has no right click: a long press does what one does.
  const longPress = useLongPress((at) => openStatsEditor(at));

  // Two fingers zoom and move the map, whatever one finger was doing.
  const pinch = usePinch({
    setCamera,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    onStart: () => {
      longPress.cancel();
      pressRef.current = null;
      editor.pointerUp(true);
      if (paintingRef.current) {
        paintingRef.current = false;
        brush.endStroke();
      }
    },
  });

  const onPointerDown = (event: React.PointerEvent) => {
    if (pinch.down(event)) return;
    // The right button always pans, so the map can be moved with a brush up.
    // A right click that does not travel opens a token's movement numbers.
    if (event.button === 2) {
      event.currentTarget.setPointerCapture(event.pointerId);
      pressRef.current = {
        x: event.clientX,
        y: event.clientY,
        pan: camera.pan,
        moved: false,
        button: 2,
      };
      return;
    }
    if (event.button !== 0) return;
    if (building) {
      event.currentTarget.setPointerCapture(event.pointerId);
      const iso = toIso(event);
      const cell = iso && view ? pickCell(iso.x, iso.y, view, boardHeights) : null;
      if (iso && editor.pointerDown(cell, iso)) return;
    }
    if (brushMode && !held) {
      event.currentTarget.setPointerCapture(event.pointerId);
      paintingRef.current = true;
      paintAt(event);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pressRef.current = {
      x: event.clientX,
      y: event.clientY,
      pan: camera.pan,
      moved: false,
      button: 0,
    };
    if (event.pointerType === 'touch' && !building) {
      const press = pressRef.current;
      longPress.start(event, () => {
        // Used: the lift that follows is no click.
        if (pressRef.current === press) pressRef.current = null;
      });
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (pinch.move(event)) return;
    if (paintingRef.current) paintAt(event);
    const press = pressRef.current;
    if (press) {
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (!press.moved && Math.hypot(dx, dy) > CLICK_SLOP_PX) {
        press.moved = true;
        longPress.cancel();
      }
      if (press.moved) {
        setCamera((current) => ({
          zoom: current.zoom,
          pan: { x: press.pan.x + dx, y: press.pan.y + dy },
        }));
        return;
      }
    }
    const iso = toIso(event);
    if (!iso || !view || !currentMap) return;
    if (building) {
      const cell = pickCell(iso.x, iso.y, view, boardHeights);
      editor.pointerMove(cell);
      setHoverCell((previous) =>
        previous?.x === cell?.x && previous?.y === cell?.y ? previous : cell
      );
      return;
    }
    // A body stands above its square and covers the ones behind it, so the
    // pointer on a token points at that token's square. While one is carried
    // the square is the ground's, seen through any body in front of it, so
    // that it can be put down behind a creature; the body pointed at is still
    // the one measured to and attacked.
    const body = bodyUnder(
      iso,
      sceneTokens.filter((token) => token.id !== held?.id)
    );
    setHoverBodyId(body?.id ?? null);
    const cell = body && !held ? body.cell : pickCell(iso.x, iso.y, view, boardHeights);
    setHoverCell((previous) =>
      previous?.x === cell?.x && previous?.y === cell?.y ? previous : cell
    );

    if (held && cell && canEmit()) {
      const now = Date.now();
      if (now - lastMoveEmitRef.current >= MOVE_THROTTLE_MS) {
        const target = footprintOriginAt(cell, held.size, {
          cols: currentMap.width,
          rows: currentMap.height,
        });
        socket!.emitTokenMove({ tokenId: held.id, mapId: currentMap.id, x: target.x, y: target.y });
        lastMoveEmitRef.current = now;
      }
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    longPress.cancel();
    if (pinch.up(event)) return;
    if (building) {
      pressRef.current = null;
      editor.pointerUp();
      return;
    }
    if (paintingRef.current) {
      paintingRef.current = false;
      brush.endStroke();
      return;
    }
    const press = pressRef.current;
    pressRef.current = null;
    if (!press || press.moved) return;
    if (press.button === 2) openStatsEditor(event);
    else click(event);
  };

  // The wheel zooms about the pointer. React's wheel listener is passive, so
  // this one is attached by hand to be allowed to stop the page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setCamera((current) => {
        const zoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, current.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1))
        );
        const scale = zoom / current.zoom;
        return {
          zoom,
          pan: {
            x: at.x - (at.x - current.pan.x) * scale,
            y: at.y - (at.y - current.pan.y) * scale,
          },
        };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // ── Keyboard ───────────────────────────────────────────────────────────
  const brushActiveRef = useRef(false);
  brushActiveRef.current = brushMode !== null;
  const undoRef = useRef(brush.undo);
  undoRef.current = brush.undo;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTypingInto(event.target)) return;
      const build = editorRef.current;
      if (build.open && sceneKey(event, build)) {
        event.preventDefault();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'z'
      ) {
        if (brushActiveRef.current) {
          event.preventDefault();
          undoRef.current();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'q' || event.key === 'Q') setRotation((current) => turnCamera(current, -1));
      else if (event.key === 'e' || event.key === 'E')
        setRotation((current) => turnCamera(current, 1));
      else if (event.key === 'Escape') cancelHoldRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const attackTarget =
    attacking && held ? (tokens.find((token) => token.id === attacking.targetId) ?? null) : null;
  const aimedSquare = attacking && held && !attackTarget ? (attacking.cell ?? null) : null;

  const editingToken = editing
    ? (tokens.find((token) => token.id === editing.tokenId) ?? null)
    : null;

  if (!currentMap) return null;

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 overflow-hidden bg-surface"
      data-testid="tactical-map"
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full touch-none ${held ? 'cursor-grabbing' : 'cursor-default'}`}
        aria-label={`Tactical view of ${currentMap.name}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(event) => {
          longPress.cancel();
          pressRef.current = null;
          editor.pointerUp(true);
          if (!pinch.up(event) && paintingRef.current) {
            paintingRef.current = false;
            brush.endStroke();
          }
        }}
        onPointerLeave={() => {
          setHoverCell(null);
          setHoverBodyId(null);
          editor.pointerLeave();
        }}
        onContextMenu={(event) => event.preventDefault()}
      />

      {/* The toolbar and the DM's height tools, one under the other: either
          wraps on a narrow screen and pushes the next one down. */}
      <div
        className={`absolute top-4 left-4 right-4 flex flex-col items-start gap-2 pointer-events-none ${
          building ? (combat.active ? 'bottom-28' : 'bottom-4') : ''
        }`}
      >
        <div className="glass-panel p-2 flex flex-wrap items-center gap-1 bg-parchment/90 backdrop-blur-xs pointer-events-auto">
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCcw}
            iconOnly
            aria-label="Turn the view left"
            title="Turn the view left (Q)"
            onClick={() => setRotation((current) => turnCamera(current, -1))}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCw}
            iconOnly
            aria-label="Turn the view right"
            title="Turn the view right (E)"
            onClick={() => setRotation((current) => turnCamera(current, 1))}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={Maximize}
            iconOnly
            aria-label="Fit the map to the screen"
            title="Fit the map to the screen"
            onClick={fit}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={Grid3x3}
            iconOnly
            aria-label={showGrid ? 'Hide the grid' : 'Show the grid'}
            aria-pressed={showGrid}
            title={showGrid ? 'Hide the grid' : 'Show the grid'}
            onClick={() => setShowGrid((current) => !current)}
          />
          {isDM && (
            <Button
              variant={building ? 'secondary' : 'ghost'}
              size="sm"
              icon={Hammer}
              aria-label="Build the scene"
              aria-pressed={building}
              title="Build the scene: ground and scenery"
              onClick={() => {
                cancelHold();
                setEditing(null);
                brush.setMode(null);
                editor.setOpen(!editor.open);
              }}
            >
              <span className="max-sm:hidden">Build</span>
            </Button>
          )}
          {viewSwitch && (
            <>
              <div className="w-px h-6 bg-moss-green/20" aria-hidden="true" />
              {viewSwitch}
            </>
          )}
        </div>

        {isDM && (
          <div
            className={`glass-panel p-2 flex flex-wrap items-center gap-1 bg-parchment/90 backdrop-blur-xs pointer-events-auto ${
              building ? 'max-sm:hidden' : ''
            }`}
            role="group"
            aria-label="Tile heights"
          >
            {BRUSHES.map(({ mode, icon, label }) => (
              <Button
                key={mode}
                variant={brush.mode === mode ? 'secondary' : 'ghost'}
                size="sm"
                icon={icon}
                iconOnly
                aria-label={label}
                aria-pressed={brush.mode === mode}
                title={label}
                onClick={() => {
                  editor.setOpen(false);
                  brush.setMode(brush.mode === mode ? null : mode);
                }}
              />
            ))}
            <label className="flex items-center gap-1 text-sm text-ink">
              <span className="sr-only">Height the level brush sets</span>
              <input
                type="number"
                min={0}
                max={MAX_TILE_HEIGHT}
                value={brush.level}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value))
                    brush.setLevel(Math.max(0, Math.min(MAX_TILE_HEIGHT, Math.round(value))));
                }}
                className="input-cozy w-16 text-sm py-1"
                title="Height the level brush sets"
              />
            </label>
            <Button
              variant="ghost"
              size="sm"
              icon={Undo2}
              iconOnly
              aria-label="Undo height edit"
              title="Undo height edit (Ctrl+Z)"
              disabled={!brush.canUndo}
              onClick={brush.undo}
            />
            <Button
              variant="ghost"
              size="sm"
              icon={Eraser}
              iconOnly
              aria-label="Flatten the whole map"
              title="Flatten the whole map"
              disabled={tallest === 0}
              onClick={brush.flattenAll}
            />
            <label
              className="flex items-center gap-1 text-sm text-ink"
              title="A rise this tall or taller between neighbouring squares is a wall nobody can climb"
            >
              <span>Cliff</span>
              <select
                aria-label="Cliff height: a rise nobody can climb"
                value={brush.cliff}
                onChange={(event) => brush.setCliff(Number(event.target.value))}
                className="input-cozy text-sm py-1"
              >
                <option value={0}>Off</option>
                {CLIFF_STEPS.map((steps) => (
                  <option key={steps} value={steps}>
                    {(steps * (currentMap?.feetPerSquare ?? 5)) / 2} ft
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {building && <SceneTools editor={editor} />}
      </div>

      {hoverCell && !building && (
        <div className="absolute bottom-4 left-4 glass-panel px-3 py-1.5 bg-parchment/90 backdrop-blur-xs text-sm text-ink">
          {hoverToken && <span className="font-medium">{tokenDisplayName(hoverToken)} · </span>}
          <span>
            ({hoverCell.x}, {hoverCell.y})
          </span>
          <span> · height {heightAt(boardHeights, hoverCell.x, hoverCell.y)}</span>
        </div>
      )}

      {held && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 bg-black/60 text-white text-xs px-3 py-1.5 rounded-full pointer-events-none">
          Click a square to put {tokenDisplayName(held)} down, right-click a creature to attack it,
          or press Esc to cancel
          {sight && sightTarget
            ? ` · ${formatFeet(sight.feet)} ft to ${tokenDisplayName(sightTarget)}, ${coverLabel(sight.cover)}`
            : reachSpeed !== null && drop && ` · ${moveSummary}`}
        </div>
      )}

      {editing && editingToken && (
        <TacticalStatsEditor
          key={editing.tokenId}
          name={tokenDisplayName(editingToken)}
          override={readSpeedOverride(editingToken)}
          printed={walkingSpeedFromLine(editingToken.statBlock?.speed)}
          style={{ left: Math.max(8, editing.x), top: Math.max(8, editing.y) }}
          onSave={(speed) => void saveSpeed(editing.tokenId, speed)}
          onClose={() => setEditing(null)}
        />
      )}

      {attacking && (attackTarget || aimedSquare) && held && socket && (
        <AttackMenu
          key={`${held.id}:${attackTarget?.id ?? `${aimedSquare!.x},${aimedSquare!.y}`}`}
          socket={socket}
          attacker={{ id: held.id, name: tokenDisplayName(held) }}
          target={
            attackTarget
              ? { id: attackTarget.id, name: tokenDisplayName(attackTarget) }
              : { id: '', name: `the square ${aimedSquare!.x + 1}, ${aimedSquare!.y + 1}` }
          }
          point={aimedSquare ?? undefined}
          situation={
            attackTarget && sight && sightTarget?.id === attackTarget.id
              ? `${formatFeet(sight.feet)} ft away, ${coverLabel(sight.cover)}`
              : null
          }
          style={attackMenuPlacement(attacking, canvasSize)}
          onResolved={(answer) => {
            if (answer.ok) showToast(answer.summary, answer.landed ? 'success' : 'info');
            else showToast(answer.error, 'error');
            // The attacker stays where it stood: it was held to choose a target.
            setAimedArea(null);
            cancelHold();
          }}
          caughtBy={caughtBy}
          onAim={setAimedArea}
          onClose={() => {
            setAimedArea(null);
            setAttacking(null);
          }}
        />
      )}

      {brushMode && !held && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 bg-black/60 text-white text-xs px-3 py-1.5 rounded-full pointer-events-none">
          Click or drag over squares to change their height. Drag with the right button to move the
          map.
        </div>
      )}
    </div>
  );
}

interface TacticalStatsEditorProps {
  name: string;
  /** The speed the DM set on this token, if any. */
  override: number | null;
  /** The walking speed its stat block gives, if it has one. */
  printed: number | null;
  style: React.CSSProperties;
  onSave: (speed: number | null) => void;
  onClose: () => void;
}

/** The DM's small form for a token's walking speed. */
function TacticalStatsEditor({
  name,
  override,
  printed,
  style,
  onSave,
  onClose,
}: TacticalStatsEditorProps) {
  const [text, setText] = useState(String(override ?? printed ?? 30));
  const value = Number(text);
  const valid =
    text.trim() !== '' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= TACTICAL_LIMITS.maxSpeed;

  return (
    <form
      className="absolute z-30 glass-panel p-3 space-y-2 w-60 bg-parchment/95 backdrop-blur-xs shadow-lg"
      style={style}
      aria-label={`Speed of ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave(value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <p className="text-sm font-medium text-ink truncate">{name}</p>
      <label className="flex items-center justify-between gap-2 text-sm text-ink">
        Speed (feet)
        <input
          type="number"
          min={0}
          max={TACTICAL_LIMITS.maxSpeed}
          step={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="input-cozy w-20 text-sm py-1"
          autoFocus
        />
      </label>
      <p className="text-xs text-ink-muted">
        {printed !== null
          ? `Its stat block says ${printed} ft.`
          : 'This token has no stat block speed; set one to see how far it can move.'}
      </p>
      <div className="flex items-center justify-end gap-1 pt-1">
        {override !== null && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onSave(null)}>
            {printed !== null ? 'Use stat block' : 'Clear'}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={!valid}>
          Save
        </Button>
      </div>
    </form>
  );
}
