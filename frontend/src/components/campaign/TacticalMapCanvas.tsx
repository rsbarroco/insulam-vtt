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
  ZoomIn,
  ZoomOut,
  Mountain,
  RotateCcw,
  RotateCw,
  Shrub,
  Undo2,
} from 'lucide-react';
import { characterTokenRequest, readCharacterTokenDrag } from '@/utils/characterTokenDrag';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import type { WallSegment } from '@/types/walls';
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
import { HELP_FEET } from './attack/menuModel';
import AttackMenu from './AttackMenu';
import TokenMenu from './TokenMenu';
import TacticalTokenControls from './TacticalTokenControls';
import TacticalTokenList, { type ListedToken, type TokenListHandle } from './TacticalTokenList';
import { useTokenMenu } from './map/useTokenMenu';
import PreviewControls from './PreviewControls';
import { usePreviewChoice, type PreviewChoice } from './usePreviewChoice';
import { useSpellZones, useZonesInPlay } from './map/useSpellZones';
import { footprintOf, zoneTerrain } from './map/zoneTerrain';
import { useLongPress } from '@/hooks/useLongPress';
import { areaCells, standsIn, type AreaOfEffect } from '@/utils/boardArea';
import { fightSpeed, formatFeet, movementLeft, steadiedSpeed } from '@/utils/turn';
import { usePictures, useTokenImages } from './map/useTokenImages';
import { cachedTokenImage, placeholderColor, DOWNED_TOKEN_ALPHA } from './map/layers/drawTokens';
import {
  blockingTokensAt,
  isTokenDead,
  isTokenDying,
  isTokenDowned,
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
import { useMapSight } from './map/iso/useMapSight';
import TapChoice, { meantByTap, tokensNear, type Tapped } from './map/iso/TapChoice';
import { cellSight, isKnown, SEEN, zonesInSight } from './map/iso/sceneSight';
import { wallPieces } from './map/iso/drawMapWalls';
import { drawBackdrop, surroundings } from './map/iso/backdrop';
import { topOfBoard } from './map/iso/fitBoard';
import { UNKNOWN } from './map/iso/sceneSight';
import SceneTools from './map/iso/SceneTools';
import { readScene } from '@/utils/mapScene';
import { withRoughGround } from './map/iso/sceneMoves';
import { coverWith, coverLabel, distanceFeet } from './map/iso/sight';
import { cellKey, computeReach, FALL_FEET, fallDamageDice, impassableUnder, pathTo } from './map/iso/reach';
import {
  isHostile,
  reachObstacles,
  isProne,
  lyingOf,
  movingSpeed,
} from './map/iso/tacticalStats';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { useMediaQuery } from '@/hooks/useMediaQuery';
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
import { beginRasterFrame, endRasterFrame } from './map/iso/figureRaster';
import {
  drawIsoScene,
  ISO_COLOURS,
  type IsoCamera,
  type IsoToken,
} from './map/iso/drawIsoScene';
import { pickToken, tokenBodyCentre, type IsoFigure, type LabelMemory } from './map/iso/drawFigures';
import { beginWalk, onTheirWalks, type Walk } from './map/iso/figureWalk';
import { facingAfterWalk, straightWalk, walkedPath } from '@/figures/tokenWalk';
import { isRoundMarker, standInFor } from '@/figures/standIn';
import type { Figure } from '@/figures/types';
import { useMotionLevel } from '@/utils/motionSetting';
import { useViewCentre } from '@/utils/viewCentre';
import { useSceneMotion } from './map/iso/useSceneMotion';
import { MotionControl } from './map/MotionControl';
import NumberField from '@/components/ui/NumberField';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
/** Moves of a held token are sent at most this often, as in the top-down view. */
const MOVE_THROTTLE_MS = 16;
/** A press that travels less than this is a click, not a pan. */
const CLICK_SLOP_PX = 4;
/** Room the panel of the scene tools takes: its width on a wide view, its height on a narrow one. */
const SCENE_PANEL = { width: 336, height: 240 } as const;
/** How dark the ground round the board is on a map lit only by its lights. */
const NIGHT_BACKDROP = 0.74;
const NO_SQUARES: ReadonlySet<number> = new Set();
const TURN_RING = '#facc15';
const PEEK_RING = '#60a5fa';

/** The most of their own tokens a player is offered in a target's menu. */
const MOST_ATTACKERS = 4;

/** Cliff heights the DM can pick, in height steps (half a square each). */
const CLIFF_STEPS = [2, 3, 4, 6, 8, 12] as const;

const BRUSHES: ReadonlyArray<{ mode: BrushMode; icon: typeof ArrowUp; label: string }> = [
  { mode: 'raise', icon: ArrowUp, label: 'Raise squares' },
  { mode: 'lower', icon: ArrowDown, label: 'Lower squares' },
  { mode: 'level', icon: Mountain, label: 'Set squares to a height' },
  { mode: 'difficult', icon: Shrub, label: 'Mark Difficult Terrain (start on a marked square to clear)' },
  { mode: 'blocked', icon: Ban, label: 'Mark impassable squares: trees, rocks, objects (start on a marked square to clear)' },
];

/** A figure on the ground is solid enough to be seen, and fainter than one that stands. */
const DOWNED_FIGURE_ALPHA = 0.85;

const cellOf = (position: { x: number; y: number }): Cell => ({ x: Math.floor(position.x), y: Math.floor(position.y) });

const coversCell = ({ position, size }: Pick<Token, 'position' | 'size'>, cell: Cell) =>
  cell.x >= position.x &&
  cell.x < position.x + size.width &&
  cell.y >= position.y &&
  cell.y < position.y + size.height;

/** A token's figure with its pictures, or null while the front one is not loaded or has failed. */
function loadedFigure(
  figure: Figure | null | undefined,
  pictures: ReadonlyMap<string, HTMLImageElement>
): IsoFigure | null {
  if (isRoundMarker(figure)) return null;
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

/**
 * The camera that shows the whole board, centred, with a margin. `more.top` is
 * the highest point anything on it reaches, in iso pixels, and `more.inset`
 * the pixels the toolbar covers at the top.
 */
export function fitCamera(
  view: IsoView,
  canvas: { width: number; height: number },
  tallest: number,
  more: { top?: number; inset?: number } = {}
): IsoCamera {
  const board = isoBoardSize(view);
  // The box leaves room above the board for the tallest possible tile; only
  // the part this board's own tallest tile reaches needs to fit.
  const above = (MAX_TILE_HEIGHT - tallest) * isoMetrics(view.gridSize).stepH;
  const unused = Math.min(above, more.top ?? above);
  // A toolbar grown over much of a small view would leave the board no room.
  const inset = Math.min(more.inset ?? 0, canvas.height * 0.3);
  const height = canvas.height - inset;
  const usedH = board.h - unused;
  const margin = 32;
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, (canvas.width - margin * 2) / board.w, (height - margin * 2) / usedH)
  );
  return {
    zoom,
    pan: {
      x: (canvas.width - board.w * zoom) / 2,
      y: inset + (height - usedH * zoom) / 2 - unused * zoom,
    },
  };
}

/** The attack menu's width (Tailwind w-80) and the least height it is given before it moves up. */
const ATTACK_MENU_WIDTH = 320;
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
    else if (key === 'c' && build.marked) build.copyArea();
    else return false;
    return true;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (key === 'r') build.turn();
  else if ((key === 'delete' || key === 'backspace') && build.chosen) build.deleteChosen();
  else if ((key === 'delete' || key === 'backspace') && build.marked) build.clearArea();
  else if (key === 'escape') build.setOpen(false);
  else return false;
  return true;
}

interface TacticalMapCanvasProps {
  onEditToken?: (token: Token) => void;
  /** The switch to the other view, shown as the toolbar's last control. */
  viewSwitch?: ReactNode;
  /** The DM's choice to see the map as a player, kept by MapView for both views. */
  preview?: PreviewChoice;
}

export default function TacticalMapCanvas({ onEditToken, viewSwitch, preview }: TacticalMapCanvasProps = {}) {
  const { currentMap, setCurrentMap, userRole, campaign, updateCampaignSpiritLayer } = useCampaign();
  const { socket } = useWebSocket();
  const { user } = useAuth();
  const { showToast } = useToast();
  const tokens = useTokenList();
  const touch = useMediaQuery('(pointer: coarse)');
  // A phone held upright: the attack menu is a sheet, and the height tools are folded.
  const narrow = useMediaQuery('(max-width: 639px)');
  const [heightsOpen, setHeightsOpen] = useState(false);
  const tokenImages = useTokenImages(tokens);
  const characterHpCache = useCharacterHp();
  const currentTurnTokenId = useCurrentTurnTokenId();
  const peekTokenId = useMapPeekTokenId();
  const combat = useCombatState();
  const isDM = userRole === 'DM';

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ownPreview = usePreviewChoice();
  const [pointedDoorId, setPointedDoorId] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [camera, setCamera] = useState<IsoCamera>({ zoom: 1, pan: { x: 0, y: 0 } });
  /** The creatures a tap may have meant, while the list of them is open. */
  const [tapped, setTapped] = useState<Tapped | null>(null);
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
  // The menu of a token, opened on it by a right click, a touch held on it,
  // the keyboard, or a click when it is not one to pick up.
  const tokenMenu = useTokenMenu({ showToast, onEditToken });
  const tokenListRef = useRef<TokenListHandle>(null);
  /** The token the keyboard is on in the token list. */
  const [focusedId, setFocusedId] = useState<string | null>(null);
  // What is about to be attacked and by whom, the held token or one chosen in
  // the token menu: another token, or an empty square to aim an area at
  // (targetId empty, `cell` the square). `putDown` is the square a click on a
  // creature was over, when the held token may be put down there.
  const [attacking, setAttacking] = useState<{
    attackerId: string;
    targetId: string;
    cell?: { x: number; y: number };
    putDown?: Cell;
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
  // The walls live with the sight below, which needs the editor's scene first.
  const wallsRef = useRef<readonly WallSegment[]>([]);
  const takeWallsRef = useRef<(walls: WallSegment[]) => void>(() => {});
  const editor = useSceneEditor({
    campaignId: campaign?.id,
    mapId: currentMap?.id,
    cols: currentMap?.width ?? 0,
    rows: currentMap?.height ?? 0,
    stored: storedScene,
    heights: brush.heights,
    view,
    walls: () => wallsRef.current,
    onError: (message) => showToast(message, 'error'),
    onSaved: (savedMapId, scene, tileHeights, walls) => {
      if (walls) takeWallsRef.current(walls);
      brush.carryBlocked(storedHeightsRef.current, tileHeights);
      setCurrentMap((latest) =>
        latest && latest.id === savedMapId ? { ...latest, scene, tileHeights } : latest
      );
    },
  });
  const building = isDM && editor.open;
  // Pictures of the scene are made over a few frames; each asks for the next.
  const [sceneFrame, setSceneFrame] = useState(0);
  // A stamp's heights show before the server has them.
  const editedHeights = useMemo(
    () =>
      editor.heights && currentMap
        ? {
            ...(brush.heights ?? { cols: currentMap.width, rows: currentMap.height }),
            heights: editor.heights,
          }
        : brush.heights,
    [editor.heights, brush.heights, currentMap]
  );
  // Heights, scenery, tokens, walls: all from here on as this viewer may know them.
  const look = useMapSight({
    map: currentMap,
    tokens,
    heights: editedHeights,
    built: editor.built,
    wallEdit: editor.wallEdit,
    roofs: editor.roofs && building,
    preview: preview ?? ownPreview,
    editing: building || brushMode !== null,
  });
  wallsRef.current = look.storedWalls;
  takeWallsRef.current = look.setWalls;
  const { sight: known, visibleTokens, heights: boardHeights, walkHeights } = look;
  const built = useMemo(
    () => look.built && { ...look.built, onUnfinished: () => setSceneFrame((n) => n + 1) },
    [look.built]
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
  /** The camera the last fit gave: while it stands, nobody has moved the view. */
  const fittedCameraRef = useRef<IsoCamera | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  /** How far up what is on the board reaches, as it is when the view is fitted. */
  const topRef = useRef<() => number | undefined>(() => undefined);
  const fit = useCallback(() => {
    if (!view || canvasSize.width === 0 || canvasSize.height === 0) return;
    const room = {
      width: canvasSize.width - panelLeft,
      height: canvasSize.height - panelBottom,
    };
    const { zoom, pan } = fitCamera(view, room, tallest, {
      top: topRef.current(),
      inset: toolbarRef.current ? toolbarRef.current.offsetHeight + 8 : 0,
    });
    fittedCameraRef.current = { zoom, pan: { x: pan.x + panelLeft, y: pan.y } };
    setCamera(fittedCameraRef.current);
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

  // A side panel shown or hidden changes the room for the board. A view
  // nobody has moved is fitted again; one they have keeps what was in its
  // middle in the middle. Without this the board stayed where it was, half
  // of it off a phone's screen.
  const sizedForRef = useRef(canvasSize);
  useEffect(() => {
    const before = sizedForRef.current;
    if (canvasSize.width === 0 || canvasSize.height === 0 || before === canvasSize) return;
    sizedForRef.current = canvasSize;
    if (before.width === 0) return;
    if (camera === fittedCameraRef.current) fit();
    else
      setCamera((current) => ({
        zoom: current.zoom,
        pan: {
          x: current.pan.x + (canvasSize.width - before.width) / 2,
          y: current.pan.y + (canvasSize.height - before.height) / 2,
        },
      }));
  }, [canvasSize, camera, fit]);

  /** Zooms about a point of the canvas, which stays where it is. */
  const zoomAbout = useCallback((at: { x: number; y: number }, factor: number) => {
    setCamera((current) => {
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.zoom * factor));
      const scale = zoom / current.zoom;
      return {
        zoom,
        pan: {
          x: at.x - (at.x - current.pan.x) * scale,
          y: at.y - (at.y - current.pan.y) * scale,
        },
      };
    });
  }, []);
  const zoomBy = (factor: number) =>
    zoomAbout({ x: canvasSize.width / 2, y: canvasSize.height / 2 }, factor);

  // ── Live map changes this view depends on ──────────────────────────────
  // MapCanvas applies these while it is on screen; this view must too, so
  // that fog or lighting switched on hides at once what it should.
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

  // The DM opened or closed the spirit realm, or changed its look. The top-down
  // view hears it for itself, with its fade; without this the DM's own switch,
  // which waits for the answer, stayed as it was on this view.
  const spiritOpen = campaign?.spiritLayerEnabled ?? false;
  useEffect(() => {
    if (!socket) return;
    const onToggled = ({ visible }: { visible: boolean }) => updateCampaignSpiritLayer(visible);
    const onStyle = ({ style }: { style: string }) => updateCampaignSpiritLayer(spiritOpen, style);
    socket.on('spirit_layer.toggled', onToggled);
    socket.on('spirit_layer.style_changed', onStyle);
    return () => {
      socket.off('spirit_layer.toggled', onToggled);
      socket.off('spirit_layer.style_changed', onStyle);
    };
  }, [socket, updateCampaignSpiritLayer, spiritOpen]);

  // On a lit map, tokens coming into and leaving sight. Moves are taken
  // below, where the token is also set walking.
  const shownMapId = currentMap?.id;
  useEffect(() => {
    if (!socket || !shownMapId) return;
    const onAppeared = (event: { token: Token; mapId: string }) => {
      if (event.mapId === shownMapId) useGameStore.getState().revealToken(event.token);
    };
    const onDisappeared = (event: { tokenId: string; mapId: string }) => {
      if (event.mapId === shownMapId) useGameStore.getState().removeToken(event.tokenId);
    };
    socket.on('token:appeared', onAppeared);
    socket.on('token:disappeared', onDisappeared);
    return () => {
      socket.off('token:appeared', onAppeared);
      socket.off('token:disappeared', onDisappeared);
    };
  }, [socket, shownMapId]);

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
      // Asked only of visibleTokens, which fog and lighting have been through.
      revealedCells: null,
      isOwnToken: (token: Token) => controlsToken(token, user?.id, userRole),
      dmShowSpiritTokens: true,
      mapWidth: currentMap?.width ?? 0,
      mapHeight: currentMap?.height ?? 0,
    }),
    [isDM, user?.id, userRole, currentMap?.width, currentMap?.height]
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
  const motionLevel = useMotionLevel();
  const reducedMotion = motionLevel !== 'full';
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
        const figure = loadedFigure(token.figure ?? standInFor(token, isDM && !look.previewing), figurePictures);
        const stiff = token.type === TokenType.OBJECT;
        const lies = lyingOf(token, characterHpCache);
        // A figure lies there to be seen; a round marker says it by fading.
        if (isTokenDowned(token, characterHpCache)) alpha = figure && !stiff ? DOWNED_FIGURE_ALPHA : DOWNED_TOKEN_ALPHA;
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
          figure,
          stiff,
          lies,
          facing: token.facing,
          name: tokenDisplayName(token),
          hp: visibleTokenHp(token, characterHpCache, isDM && !look.previewing),
          conditions: token.conditions ?? [],
          ring:
            token.id === currentTurnTokenId
              ? TURN_RING
              : token.id === peekTokenId || token.id === focusedId
                ? PEEK_RING
                : undefined,
          alpha,
        };
      }),
    [visibleTokens, characterHpCache, held?.id, tokenImages, figurePictures, currentTurnTokenId, peekTokenId, focusedId, isDM, look.previewing]
  );

  const hoverToken = useMemo(() => {
    const onBody = hoverBodyId ? visibleTokens.find((token) => token.id === hoverBodyId) : undefined;
    if (onBody) return onBody;
    if (!hoverCell) return null;
    for (let i = visibleTokens.length - 1; i >= 0; i--) {
      const token = visibleTokens[i];
      if (coversCell(token, hoverCell)) return token;
    }
    return null;
  }, [hoverCell, hoverBodyId, visibleTokens]);

  // The square the panel names: a creature's own, when the pointer is on its
  // body and the square behind it is another's.
  const namedCell =
    hoverCell && hoverToken && !coversCell(hoverToken, hoverCell) ? cellOf(hoverToken.position) : hoverCell;

  // ── Reach ──────────────────────────────────────────────────────────────
  // Shown for the held token, or the one pointed at, when it has a speed:
  // from its stat block, or set on it by the DM. What is in the way is what
  // this viewer can see.
  const reachToken = held ?? (brushMode ? null : hoverToken);
  const ownSpeed = reachToken
    ? movingSpeed(
        reachToken,
        Boolean(reachToken.characterId) && isTokenDowned(reachToken, characterHpCache)
      )
    : null;
  // A Slow mastery on the creature takes 10 feet off; Haste doubles it, Slow halves it.
  const fullSpeed = ownSpeed === null || !reachToken ? ownSpeed : fightSpeed(ownSpeed, combat.marks, reachToken.id, reachToken.metadata);
  // On its own turn in combat a token has what is left of its movement.
  const actingTurn =
    reachToken && combat.active && combat.currentTokenId === reachToken.id ? combat.turn : null;
  const reachSpeed =
    fullSpeed !== null && actingTurn
      ? movementLeft(steadiedSpeed(fullSpeed, actingTurn), actingTurn)
      : fullSpeed;
  // What the spell areas on this map do to its movement: Difficult Terrain, halved Speed, walls.
  const { terrainInSight, rules } = look;
  const zonesInPlay = useZonesInPlay(tokens);
  const terrain = useMemo(() => {
    if (!reachToken || !currentMap) return null;
    const oneSquare = zoneTerrain(
      zonesInPlay.filter((zone) => zone.mapId === currentMap.id),
      { id: reachToken.id, size: { width: 1, height: 1 } },
      (zone) => footprintOf(tokens.find((token) => token.id === zone.casterId)),
      {
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule === 'alternating' ? 'alternating' : 'flat',
        cols: currentMap.width,
        rows: currentMap.height,
      }
    );
    return withRoughGround(
      terrainInSight(oneSquare, reachToken.size),
      rules?.rough ?? NO_SQUARES,
      reachToken.size,
      currentMap.width
    );
  }, [reachToken, currentMap, zonesInPlay, tokens, terrainInSight, rules]);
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
        heights: walkHeights,
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule,
        ...obstacles,
        terrain,
        crossing: rules?.crossing,
      }
    );
  }, [reachToken, reachSpeed, currentMap, visibleTokens, characterHpCache, walkHeights, terrain, rules]);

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
  const attacker = attacking ? (tokens.find((token) => token.id === attacking.attackerId) ?? null) : null;
  const aimTarget = attacking
    ? (visibleTokens.find((token) => token.id === attacking.targetId) ?? null)
    : null;
  // Where an area is aimed: the token right-clicked, or the empty square.
  const aimStanding = aimTarget
    ? standingOf(aimTarget)
    : attacking?.cell
      ? { cell: attacking.cell, size: { width: 1, height: 1 } }
      : null;
  const cellsOfArea = (area: AreaOfEffect): Set<string> =>
    attacker && aimStanding && currentMap
      ? areaCells(area, standingOf(attacker), aimStanding, {
          cols: currentMap.width,
          rows: currentMap.height,
          feetPerSquare: currentMap.feetPerSquare,
          diagonalRule: currentMap.diagonalRule,
        })
      : new Set();
  const aimedCells = useMemo(
    () => (aimedArea ? cellsOfArea(aimedArea) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cellsOfArea reads only what is listed here
    [aimedArea, attacker, aimTarget, attacking?.cell?.x, attacking?.cell?.y, currentMap]
  );
  const caughtBy = (area: AreaOfEffect) => {
    const cells = cellsOfArea(area);
    return visibleTokens
      .filter(
        (token) =>
          token.layer === attacker?.layer &&
          token.type !== TokenType.OBJECT &&
          standsIn(standingOf(token), cells)
      )
      .map((token) => ({
        id: token.id,
        name: tokenDisplayName(token),
        ...(isTokenDead(token, characterHpCache) ? { dead: true } : {}),
        ...(attacker && isHostile(token) !== isHostile(attacker) ? { foe: true } : {}),
      }));
  };

  const sceneReach = useMemo(
    () =>
      reach && reachToken
        ? { stops: new Set(reach.stops.keys()), size: reachToken.size, path: dropPath ?? [] }
        : null,
    [reach, reachToken, dropPath]
  );

  // ── Sight ──────────────────────────────────────────────────────────────
  // While a token is carried over another, or is about to attack it, how far
  // that one is from where the first stands, and the cover it has from there.
  const sightFrom = attacker ?? held;
  const pointedAt = attacking ? aimTarget : hoverToken;
  const sightTarget = sightFrom && pointedAt && pointedAt.id !== sightFrom.id ? pointedAt : null;
  const sight = useMemo(() => {
    if (!sightFrom || !sightTarget || !currentMap) return null;
    const standing = (token: Token) => ({
      cell: { x: Math.floor(token.position.x), y: Math.floor(token.position.y) },
      size: token.size,
    });
    const attacker = standing(sightFrom);
    const target = standing(sightTarget);
    const others = visibleTokens
      .filter(
        (token) =>
          token.id !== sightFrom.id &&
          token.id !== sightTarget.id &&
          token.layer === sightFrom.layer &&
          !isTokenDowned(token, characterHpCache)
      )
      .map(standing);
    return {
      feet: distanceFeet(attacker, target, {
        heights: walkHeights,
        feetPerSquare: currentMap.feetPerSquare,
        diagonalRule: currentMap.diagonalRule,
      }),
      ...coverWith(attacker, target, { heights: walkHeights, others, scenery: rules?.scenery }),
    };
  }, [sightFrom, sightTarget, currentMap, visibleTokens, characterHpCache, walkHeights, rules]);
  const sightLine = useMemo(() => {
    if (!sight || !sightFrom || !sightTarget) return null;
    const from = sceneTokens.find((token) => token.id === sightFrom.id);
    const to = sceneTokens.find((token) => token.id === sightTarget.id);
    if (!from || !to) return null;
    const colour =
      sight.cover === 'none'
        ? ISO_COLOURS.sightClear
        : sight.cover === 'total'
          ? ISO_COLOURS.sightBlocked
          : ISO_COLOURS.sightCover;
    return { from, to, colour };
  }, [sight, sightFrom, sightTarget, sceneTokens]);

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
        blockingTokensAt(visibleTokens, held, dropCell, characterHpCache).length > 0);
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
  }, [held, dropCell, isDM, visibleTokens, characterHpCache, sceneTokens, reach, dropPath, boardHeights, terrain]);

  // The areas spells left on this map, drawn for everyone.
  const spellZones = useSpellZones(currentMap, tokens);
  const zoneScene = useMemo(
    () =>
      zonesInSight(spellZones, known).map((zone) => ({
        id: zone.id,
        spell: zone.spell,
        cells: new Set(zone.cells.map((cell) => `${cell.x},${cell.y}`)),
        look: zone.look,
        ...(zone.hot ? { hot: new Set(zone.hot.map((cell) => `${cell.x},${cell.y}`)) } : {}),
        ...(zone.blocks ? { blocks: true } : {}),
      })),
    [spellZones, known]
  );
  const walls = useMemo(
    () => (view ? wallPieces(look.walls, view, boardHeights, known, look.wallLooks) : null),
    [look.walls, look.wallLooks, view, boardHeights, known]
  );

  topRef.current = () =>
    view
      ? topOfBoard(view, boardHeights, {
          scene: built?.scene ?? null,
          hidden: built?.hidden,
          walls: look.walls,
          figures: visibleTokens.map(({ position, size }) => ({ cell: cellOf(position), size })),
        })
      : undefined;

  // ── Round the board ────────────────────────────────────────────────────
  const backdropRef = useRef<HTMLCanvasElement>(null);
  const around = surroundings(
    built?.scene ?? null,
    known !== null && known.cells.includes(UNKNOWN)
  );
  const night = known?.night ? NIGHT_BACKDROP : 0;
  useEffect(() => {
    const canvas = backdropRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !view || canvasSize.width === 0) return;
    const frame = requestAnimationFrame(() => {
      // Soft all over, so one pixel for each of the page is enough.
      if (canvas.width !== canvasSize.width || canvas.height !== canvasSize.height) {
        canvas.width = canvasSize.width;
        canvas.height = canvasSize.height;
      }
      drawBackdrop(ctx, view, camera, canvasSize, around, night);
    });
    return () => cancelAnimationFrame(frame);
  }, [view, camera, canvasSize, around, night]);

  const attackerCell = attacker ? cellOf(attacker.position) : null;
  const silenced =
    attackerCell !== null &&
    zoneScene.some(
      (zone) =>
        zone.spell === 'Silence' && zone.cells.has(`${attackerCell.x},${attackerCell.y}`)
    );

  // The attack menu of a narrow screen covers the lower half of the board: a
  // target down there moves up while the menu is open.
  const sheetFor = narrow ? attacking : null;
  useEffect(() => {
    const lift = sheetFor ? sheetFor.y - canvasSize.height * 0.3 : 0;
    if (lift <= 0) return;
    const before = camera;
    const lifted = { zoom: before.zoom, pan: { x: before.pan.x, y: before.pan.y - lift } };
    setCamera(lifted);
    return () => setCamera((current) => (current === lifted ? before : current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- moved once, as the menu opens
  }, [sheetFor]);

  const labelMemoryRef = useRef<LabelMemory>({ placement: null });

  const { passing } = look;
  const life = useSceneMotion({
    socket,
    map: currentMap,
    level: motionLevel,
    tokens: sceneTokens,
    zones: zoneScene,
    built: look.built,
  });
  // ── Drawing ────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !view || canvasSize.width === 0) return;
    let frame = 0;
    const draw = () => {
      const now = performance.now();
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(canvasSize.width * ratio);
      const height = Math.round(canvasSize.height * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const moving = life.step(passing(onTheirWalks(sceneTokens, walksRef.current, now, boardHeights)), now);
      beginRasterFrame(moving.length);
      drawIsoScene(
        ctx,
        {
          view,
          heights: boardHeights,
          built: built && { ...built, beat: life.beat(now) },
          mapImage,
          showGrid,
          tokens: moving,
          motion: life.painter(now, { view, heights: boardHeights, tokens: moving, sight: known, built, zones: zoneScene }),
          sight: known,
          walls,
          pointedDoorId,
          pixelRatio: ratio,
          pointedId: hoverToken?.id ?? focusedId,
          labelMemory: labelMemoryRef.current,
          hoverCell: held ? null : hoverCell,
          drop,
          reach: sceneReach,
          sightLine,
          area: editor.marked ?? aimedCells,
          zones: zoneScene,
        },
        { zoom: camera.zoom * ratio, pan: { x: camera.pan.x * ratio, y: camera.pan.y * ratio } },
        { width, height }
      );
      // One frame more after a walk ends draws the token standing.
      if (endRasterFrame() || walksRef.current.size > 0 || life.running(now)) again();
      else life.whenNext(now, again);
    };
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    again();
    const forget = life.onWake(again);
    return () => {
      forget();
      cancelAnimationFrame(frame);
    };
  }, [
    view,
    boardHeights,
    built,
    sceneFrame,
    mapImage,
    showGrid,
    sceneTokens,
    hoverToken,
    focusedId,
    hoverCell,
    held,
    drop,
    sceneReach,
    sightLine,
    aimedCells,
    editor.marked,
    zoneScene,
    known,
    walls,
    pointedDoorId,
    passing,
    camera,
    canvasSize,
    life,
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

  /**
   * The token whose body is under an iso point, wherever it is on its walk.
   * One lying dead in front never takes the place of a living one behind it:
   * the living body is asked first, then whoever lives on the square.
   */
  const bodyUnder = (at: { x: number; y: number }, among: readonly IsoToken[]): IsoToken | null => {
    if (!view) return null;
    const standing = passing(
      onTheirWalks(among, walksRef.current, performance.now(), boardHeights)
    );
    const bodyOf = (tokens: readonly IsoToken[]) =>
      pickToken(at.x, at.y, tokens, boardHeights, view);
    const isDead = (body: IsoToken) => {
      const token = visibleTokens.find(({ id }) => id === body.id);
      return token !== undefined && isTokenDead(token, characterHpCache);
    };
    const living = standing.filter((body) => !isDead(body));
    const body = bodyOf(living);
    if (body || living.length === standing.length) return body;
    const cell = pickCell(at.x, at.y, view, boardHeights);
    const onSquare =
      cell &&
      living.find(
        ({ cell: { x, y }, size }) =>
          cell.x >= x && cell.x < x + size.width && cell.y >= y && cell.y < y + size.height
      );
    return onSquare || bodyOf(standing);
  };

  useViewCentre(currentMap?.id, () =>
    view && canvasSize.width > 0
      ? pickCell(
          (canvasSize.width / 2 - camera.pan.x) / camera.zoom,
          (canvasSize.height / 2 - camera.pan.y) / camera.zoom,
          view,
          boardHeights
        )
      : null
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

  /** Put the held token down with its footprint's corner on a square. */
  const putDown = (target: Cell) => {
    if (!held || !currentMap) return;
    const from = cellOf(held.position);
    const known = reach ? walkedPath(pathTo(reach, target), from, target) : null;
    const stop = reach?.stops.get(cellKey(target));
    // On its own turn, a move inside its reach is counted against its
    // movement. One outside it is the table's to settle, and counts nothing.
    const spent = actingTurn && stop && stop.feet > 0 ? actingTurn.movementSpent + stop.feet : null;
    // A drop of 10 feet or more on the way is a fall: the server rolls its
    // damage and lands the creature Prone.
    const fell = stop?.fallFeet ?? 0;
    // Neither counts for a move the server refuses.
    const arrived = (answer: { ok: true } | { ok: false; error: string }) => {
      if (!answer.ok) return void showToast(answer.error, 'error');
      if (spent !== null) socket!.emitTurnUpdate({ movementSpent: spent });
      if (fell >= FALL_FEET)
        void socket!.resolveFall(held.id, fell).then((fall) =>
          showToast(fall.ok ? fall.summary : fall.error, fall.ok ? 'info' : 'error')
        );
    };
    if (canEmit())
      socket!.emitTokenMoveEnd(
        {
          tokenId: held.id,
          mapId: currentMap.id,
          x: target.x,
          y: target.y,
          ...(known && { path: known }),
        },
        arrived
      );
    const squares = known ?? straightWalk(from, target);
    startWalk(held, squares);
    useGameStore.getState().applyTokenMove(held.id, target, facingAfterWalk(from, squares, held.facing));
    setHeld(null);
    setAttacking(null);
  };

  /** Where in this view a point of the page is. */
  const inView = (at: { clientX: number; clientY: number }) => {
    const rect = containerRef.current?.getBoundingClientRect();
    return { x: at.clientX - (rect?.left ?? 0), y: at.clientY - (rect?.top ?? 0) };
  };

  // The board itself cannot hold the keyboard's focus, so a menu opened on it
  // gives focus back to the token's button in the token list.
  const readyFocus = (tokenId: string) => {
    if (!document.activeElement || document.activeElement === document.body)
      tokenListRef.current?.focus(tokenId);
  };

  const attack = (
    attackerId: string,
    target: Token,
    at: { clientX: number; clientY: number },
    putDownAt?: Cell
  ) => {
    readyFocus(target.id);
    tokenMenu.dismiss();
    setAttacking({ attackerId, targetId: target.id, putDown: putDownAt, ...inView(at) });
  };

  /**
   * The tokens a viewer may attack one with straight from its menu: the one
   * whose turn it is, when it is theirs to act with, or else those a player
   * controls. The DM, who controls them all, picks up any other attacker.
   */
  const attackersOf = (target: Token): Token[] => {
    const able = visibleTokens.filter(
      (token) =>
        token.id !== target.id &&
        token.type !== TokenType.OBJECT &&
        token.layer === target.layer &&
        canMoveToken(token) &&
        !isTokenDowned(token, characterHpCache)
    );
    const acting = able.filter((token) => token.id === currentTurnTokenId);
    return acting.length > 0 || isDM ? acting : able.slice(0, MOST_ATTACKERS);
  };

  /** Those of them who may give a dying creature first aid: beside it, with the action for it left. */
  const helpersOf = (target: Token): Token[] => {
    if (!isTokenDying(target, characterHpCache) || !currentMap) return [];
    const { active, turn } = useGameStore.getState().combat;
    if (active && !isDM && turn?.action) return [];
    const standing = ({ position, size }: Token) => ({
      cell: { x: Math.floor(position.x), y: Math.floor(position.y) },
      size,
    });
    const board = {
      heights: walkHeights,
      feetPerSquare: currentMap.feetPerSquare,
      diagonalRule: currentMap.diagonalRule,
    };
    return attackersOf(target).filter(
      (helper) => distanceFeet(standing(helper), standing(target), board) <= HELP_FEET
    );
  };

  /** Open a token's menu, or the attack menu when that is all there is in it. */
  const openTokenMenu = (token: Token, at: { clientX: number; clientY: number }) => {
    const attackers = attackersOf(token);
    if (!tokenMenu.hasItems(token) && attackers.length < 2) {
      tokenMenu.dismiss();
      if (attackers.length === 1) attack(attackers[0].id, token, at);
      return;
    }
    setAttacking(null);
    readyFocus(token.id);
    tokenMenu.openAt(token, at.clientX, at.clientY);
  };

  /**
   * The creatures a finger may have meant: the one it is on first, then those
   * whose bodies are as near on the screen. A mouse means the one it is on,
   * and one lying dead is offered only when nobody living is there.
   */
  const meantBy = (at: { clientX: number; clientY: number }, on: Token | null | undefined): Token[] => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return on ? [on] : [];
    const near = tokensNear(
      { x: at.clientX - rect.left, y: at.clientY - rect.top },
      visibleTokens
        .filter((token) => token.id !== held?.id && token.id !== on?.id && token.type !== TokenType.OBJECT)
        .flatMap((token) => {
          const centre = tokenOnScreen(token.id);
          return centre ? [{ token, centre }] : [];
        })
    );
    return meantByTap(on, near, (token) => isTokenDead(token, characterHpCache));
  };

  /** Pick a token up, to carry it to a square or to a creature it attacks. */
  const pickUp = (token: Token) => {
    if (!currentMap) return;
    heldOnMapRef.current = currentMap.id;
    setHeld(token);
    if (canEmit()) socket!.emitTokenMoveStart({ tokenId: token.id, mapId: currentMap.id });
  };

  const click = (event: React.PointerEvent) => {
    const iso = toIso(event);
    if (!iso || !view || !currentMap) return;
    if (attacking || tokenMenu.open || tapped) {
      setAttacking(null);
      setTapped(null);
      tokenMenu.dismiss();
      return;
    }
    if (held) {
      const cell = pickCell(iso.x, iso.y, view, boardHeights);
      const target =
        cell &&
        footprintOriginAt(cell, held.size, { cols: currentMap.width, rows: currentMap.height });
      // Back on its own square, a token is only put back.
      const inTheWay =
        target && cellKey(target) !== cellKey(cellOf(held.position))
          ? blockingTokensAt(visibleTokens, held, target, characterHpCache)
          : [];
      const refusal =
        isDM || !target
          ? null
          : impassableUnder(target, held.size, boardHeights)
            ? 'Nobody can stand there: the square is impassable.'
            : terrain?.(target).blocked
              ? 'Nobody can stand there: a wall stands in the square.'
              : inTheWay.length > 0
                ? `${tokenDisplayName(inTheWay[0])} is already standing there.`
                : null;
      // A click on a creature is about the creature, so it opens the attack
      // menu, as a right click does. The square clicked may be one behind it
      // that its body covers, so the menu can also put the token down there.
      const body = bodyUnder(
        iso,
        sceneTokens.filter((token) => token.id !== held.id)
      );
      const creature = [visibleTokens.find((token) => token.id === body?.id), ...inTheWay].find(
        (token) => token && token.type !== TokenType.OBJECT
      );
      if (creature) {
        const aim = (at: Token) => attack(held.id, at, event, target && !refusal ? target : undefined);
        const meant = event.pointerType === 'touch' ? meantBy(event, creature) : [];
        if (meant.length > 1) setTapped({ ...inView(event), tokens: meant, choose: aim });
        else aim(creature);
        return;
      }
      if (!target) return;
      if (refusal) {
        showToast(refusal, 'info');
        cancelHold();
        return;
      }
      putDown(target);
      return;
    }

    // A body stands above its cell and can cover the cells behind it, so the
    // body under the pointer is asked first, then the cell.
    const body = bodyUnder(iso, sceneTokens);
    const onBody = body ? visibleTokens.find((token) => token.id === body.id) : undefined;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    if (event.pointerType === 'touch') {
      const meant = meantBy(event, tokenUnder(event));
      if (meant.length > 1) {
        const choose = (token: Token) => (canMoveToken(token) ? pickUp(token) : openTokenMenu(token, event));
        setTapped({ ...inView(event), tokens: meant, choose });
        return;
      }
    }
    const token =
      onBody && canMoveToken(onBody)
        ? onBody
        : cell
          ? pickMovableTokenAt(visibleTokens, cell.x, cell.y, canMoveToken, tokenView)
          : null;
    if (!token) {
      // Not one to pick up: a click on it opens its menu, and one on a door
      // with nobody before it opens or closes the door.
      const pointed = tokenUnder(event);
      if (pointed) {
        openTokenMenu(pointed, event);
        return;
      }
      const door = look.doorUnder(iso, view, walls, 12 / camera.zoom);
      if (door?.type === 'door-locked')
        showToast(
          isDM
            ? 'This door is locked. Unlock it with a right click in the top-down view.'
            : 'This door is locked.',
          'info'
        );
      else if (door) look.toggleDoor(door);
      return;
    }
    pickUp(token);
  };

  /** The token under the pointer: its body first, then the cell. */
  const tokenUnder = (event: { clientX: number; clientY: number }): Token | null => {
    const iso = toIso(event);
    if (!iso || !view) return null;
    const body = bodyUnder(iso, sceneTokens);
    if (body) return visibleTokens.find((token) => token.id === body.id) ?? null;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    return cell ? pickTokenAt(visibleTokens, cell.x, cell.y, tokenView) : null;
  };

  /**
   * A right click, or a touch held still. While a token is held it is aimed:
   * at a creature to attack it, at an empty square to put an area there.
   * Otherwise, and on the held token itself, it opens the token's menu.
   */
  const secondary = (event: { clientX: number; clientY: number }, target = tokenUnder(event)) => {
    if (!held || target?.id === held.id) {
      if (held) cancelHold();
      setAttacking(null);
      if (target) openTokenMenu(target, event);
      else tokenMenu.dismiss();
      return;
    }
    if (target) {
      attack(held.id, target, event);
      return;
    }
    const iso = toIso(event);
    const cell = iso && view ? pickCell(iso.x, iso.y, view, boardHeights) : null;
    setAttacking(cell ? { attackerId: held.id, targetId: '', cell, ...inView(event) } : null);
  };

  /** Open a token's menu from the keyboard, beside the token. */
  const openFromKeyboard = (tokenId: string) => {
    const token = visibleTokens.find((candidate) => candidate.id === tokenId);
    const at = tokenOnScreen(tokenId);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!token || !at || !rect) return;
    if (held) cancelHold();
    openTokenMenu(token, { clientX: rect.left + at.x, clientY: rect.top + at.y });
  };

  /** The middle of a token's body, in the canvas's CSS pixels. */
  const tokenOnScreen = (tokenId: string): { x: number; y: number } | null => {
    const token = sceneTokens.find((candidate) => candidate.id === tokenId);
    if (!token || !view) return null;
    const at = tokenBodyCentre(token, { view, heights: boardHeights });
    return { x: at.x * camera.zoom + camera.pan.x, y: at.y * camera.zoom + camera.pan.y };
  };

  /** The keyboard is on a token in the list: ring it, and bring it into view. */
  const focusToken = (tokenId: string | null) => {
    setFocusedId(tokenId);
    const at = tokenId ? tokenOnScreen(tokenId) : null;
    if (!at) return;
    const { width, height } = canvasSize;
    if (at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height) return;
    setCamera((current) => ({
      zoom: current.zoom,
      pan: { x: current.pan.x + width / 2 - at.x, y: current.pan.y + height / 2 - at.y },
    }));
  };

  // The menu goes with its token: removed, hidden from this viewer or left
  // behind on another map.
  const menuTokenId = tokenMenu.open?.token.id;
  const menuTokenGone =
    menuTokenId !== undefined && !visibleTokens.some((token) => token.id === menuTokenId);
  const dismissMenu = tokenMenu.dismiss;
  useEffect(() => {
    if (menuTokenGone) dismissMenu();
  }, [menuTokenGone, dismissMenu]);

  // A character dragged in from the campaign roster goes on the square it is
  // dropped on, as in the top-down view.
  const placeCharacter = async (event: React.DragEvent) => {
    event.preventDefault();
    const dragged = readCharacterTokenDrag(event.dataTransfer.getData('text/plain'));
    const iso = toIso(event);
    if (!dragged || !iso || !view || !isDM || !campaign?.id || !currentMap) return;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    if (!cell) return;
    try {
      const result = await api.addToken(
        campaign.id,
        currentMap.id,
        characterTokenRequest(dragged, { x: cell.x, y: cell.y }, TokenLayer.TOKEN)
      );
      useGameStore.getState().addToken(result.token);
    } catch (error) {
      showToast(apiErrorMessage(error) ?? `Could not place ${dragged.name} on the map`, 'error');
    }
  };

  const paintAt = (event: { clientX: number; clientY: number }) => {
    const iso = toIso(event);
    if (!iso || !view) return;
    const cell = pickCell(iso.x, iso.y, view, boardHeights);
    if (cell) brush.paint(cell);
  };

  // A touch screen has no right click: a long press does what one does.
  const longPress = useLongPress((at) => {
    const on = tokenUnder(at);
    const meant = on && on.id !== held?.id ? meantBy(at, on) : [];
    if (meant.length > 1) {
      tokenMenu.dismiss();
      setAttacking(null);
      setTapped({ ...inView(at), tokens: meant, choose: (token) => secondary(at, token) });
    } else secondary(at);
  });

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
    // A right click that does not travel opens a token's menu.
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
        setTapped(null);
        longPress.cancel();
        tokenMenu.dismiss();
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
      editor.pointerMove(cell, iso);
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

    setPointedDoorId(
      body || held || brushMode ? null : (look.doorUnder(iso, view, walls, 12 / camera.zoom)?.id ?? null)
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
    if (press.button === 2) secondary(event);
    else click(event);
  };

  // The wheel zooms about the pointer. React's wheel listener is passive, so
  // this one is attached by hand to be allowed to stop the page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      dismissMenu();
      const rect = canvas.getBoundingClientRect();
      zoomAbout(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        event.deltaY < 0 ? 1.1 : 1 / 1.1
      );
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [dismissMenu, zoomAbout]);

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

  const attackTarget = aimTarget;
  const aimedSquare = attacking && !attackTarget ? (attacking.cell ?? null) : null;

  const listedTokens: ListedToken[] = visibleTokens
    .filter((token) => tokenMenu.hasItems(token) || attackersOf(token).length > 0)
    .map((token) => {
      const hp = visibleTokenHp(token, characterHpCache, isDM && !look.previewing);
      return {
        id: token.id,
        name: tokenDisplayName(token),
        detail: [
          `at (${token.position.x}, ${token.position.y})`,
          hp && `${hp.current} of ${hp.max} hit points`,
          ...(token.conditions ?? []),
        ]
          .filter(Boolean)
          .join(', '),
      };
    });

  if (!currentMap) return null;

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 overflow-hidden bg-surface"
      data-testid="tactical-map"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(event) => void placeCharacter(event)}
    >
      <canvas
        ref={backdropRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full touch-none ${held ? 'cursor-grabbing' : pointedDoorId ? 'cursor-pointer' : 'cursor-default'}`}
        data-token-board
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
          setPointedDoorId(null);
          editor.pointerLeave();
        }}
        onContextMenu={(event) => event.preventDefault()}
        // The mouse events a browser makes of a tap would land on the menu the
        // tap has just opened under the finger.
        onTouchEnd={(event) => {
          if (event.cancelable) event.preventDefault();
        }}
      />

      <TacticalTokenList
        ref={tokenListRef}
        tokens={listedTokens}
        onFocusToken={focusToken}
        onOpen={openFromKeyboard}
      />

      {/* The toolbar and the DM's height tools, one under the other: either
          wraps on a narrow screen and pushes the next one down. */}
      <div
        className={`absolute top-4 left-4 right-4 flex flex-col items-start gap-2 pointer-events-none ${
          building ? (combat.active ? 'bottom-28' : 'bottom-4') : ''
        }`}
      >
        <div
          ref={toolbarRef}
          className="glass-panel p-2 max-sm:p-1 flex flex-wrap items-center gap-1 max-sm:gap-0 bg-parchment/90 backdrop-blur-xs pointer-events-auto"
        >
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
          {/* A touch screen has no wheel. A phone, short of room, zooms with two fingers. */}
          <Button
            variant="ghost"
            size="sm"
            icon={ZoomOut}
            iconOnly
            aria-label="Zoom out"
            className="max-sm:hidden"
            title="Zoom out"
            onClick={() => zoomBy(1 / 1.25)}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={ZoomIn}
            iconOnly
            aria-label="Zoom in"
            className="max-sm:hidden"
            title="Zoom in"
            onClick={() => zoomBy(1.25)}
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
                tokenMenu.dismiss();
                brush.setMode(null);
                editor.setOpen(!editor.open);
              }}
            >
              <span className="max-sm:hidden">Build</span>
            </Button>
          )}
          {isDM && (
            <Button
              variant={heightsOpen || brushMode ? 'secondary' : 'ghost'}
              size="sm"
              icon={Mountain}
              iconOnly
              className="sm:hidden"
              aria-label="Tile height tools"
              aria-expanded={heightsOpen || Boolean(brushMode)}
              title="Tile height tools"
              onClick={() => {
                editor.setOpen(false);
                brush.setMode(null);
                setHeightsOpen(!(heightsOpen || brushMode));
              }}
            />
          )}
          <MotionControl />
          {viewSwitch && (
            <>
              <div className="w-px h-6 bg-moss-green/20" aria-hidden="true" />
              {viewSwitch}
            </>
          )}
        </div>

        {isDM && (
          <div
            className={`glass-panel p-2 max-sm:p-1 flex flex-wrap items-center gap-1 bg-parchment/90 backdrop-blur-xs pointer-events-auto ${
              building || (!heightsOpen && !brushMode) ? 'max-sm:hidden' : ''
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
              <NumberField
                min={0}
                max={MAX_TILE_HEIGHT}
                value={brush.level}
                onChange={(value) => {
                  if (value >= 0 && value <= MAX_TILE_HEIGHT) brush.setLevel(value);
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

        {/* What a click does and what is under the pointer. Up here because
            the turn bar takes the bottom of the view during a fight. */}
        {held && (
          <div className="bg-black/75 text-white text-xs px-3 py-1.5 rounded-xl">
            {`${touch ? 'Tap' : 'Click'} a square to put ${tokenDisplayName(held)} down, or a creature to attack it. ${touch ? 'Press and hold' : 'Right-click'} an empty square for a spell with an area${touch ? '' : ', or press Esc to cancel'}`}
            {sight && sightTarget
              ? ` · ${formatFeet(sight.feet)} ft to ${tokenDisplayName(sightTarget)}, ${coverLabel(sight.cover, sight.by)}`
              : reachSpeed !== null && drop && ` · ${moveSummary}`}
          </div>
        )}
        {namedCell && !building && (
          <div className="glass-panel px-3 py-1.5 bg-parchment/90 backdrop-blur-xs text-sm text-ink">
            {hoverToken && <span className="font-medium">{tokenDisplayName(hoverToken)} · </span>}
            <span>
              ({namedCell.x}, {namedCell.y})
            </span>
            {isKnown(known, namedCell) ? (
              <span> · height {heightAt(boardHeights, namedCell.x, namedCell.y)}</span>
            ) : (
              <span> · not seen yet</span>
            )}
            {cellSight(known, namedCell) !== SEEN && isKnown(known, namedCell) && (
              <span> · out of sight</span>
            )}
          </div>
        )}

        {look.offersPreview && !building && !brushMode && (
          <PreviewControls
            preview={preview ?? ownPreview}
            choices={look.choices}
            memberships={look.memberships}
            tokens={tokens}
          />
        )}
      </div>

      {tapped && (
        <TapChoice
          tapped={tapped}
          tokens={visibleTokens}
          view={canvasSize}
          onClose={() => setTapped(null)}
        />
      )}

      <TokenMenu
        menu={tokenMenu}
        board={
          tokenMenu.open && view ? (
            <TacticalTokenControls
              key={tokenMenu.open.token.id}
              menu={tokenMenu}
              view={view}
              attackers={attackersOf(tokenMenu.open.token)}
              helpers={helpersOf(tokenMenu.open.token)}
              onAttackWith={(attacker) =>
                attack(attacker.id, tokenMenu.open!.token, {
                  clientX: tokenMenu.open!.x,
                  clientY: tokenMenu.open!.y,
                })
              }
            />
          ) : null
        }
      />

      {attacking && (attackTarget || aimedSquare) && attacker && socket && (
        <AttackMenu
          key={`${attacker.id}:${attackTarget?.id ?? `${aimedSquare!.x},${aimedSquare!.y}`}`}
          socket={socket}
          attacker={{
            id: attacker.id,
            name: tokenDisplayName(attacker),
            usesKey: attacker.characterId ?? attacker.id,
            silenced,
          }}
          target={
            attackTarget
              ? {
                  id: attackTarget.id,
                  name: tokenDisplayName(attackTarget),
                  dying: isTokenDying(attackTarget, characterHpCache),
                }
              : { id: '', name: `the square (${aimedSquare!.x}, ${aimedSquare!.y})` }
          }
          point={aimedSquare ?? undefined}
          situation={
            attackTarget && sight && sightTarget?.id === attackTarget.id
              ? `${formatFeet(sight.feet)} ft away, ${coverLabel(sight.cover, sight.by)}`
              : null
          }
          distanceFeet={
            attackTarget && sight && sightTarget?.id === attackTarget.id ? sight.feet : null
          }
          sheet={narrow}
          // Beside the target, not over it.
          style={attackMenuPlacement({ x: attacking.x + 28, y: attacking.y + 12 }, canvasSize)}
          onResolved={(answer) => {
            if (answer.ok) showToast(answer.summary, answer.landed ? 'success' : 'info');
            else showToast(answer.error, 'error');
            // The attacker stays where it stood: it was held to choose a target.
            setAimedArea(null);
            cancelHold();
          }}
          caughtBy={caughtBy}
          onAim={setAimedArea}
          onHint={(text) => showToast(text, 'info')}
          onClose={() => {
            setAimedArea(null);
            setAttacking(null);
          }}
          onOther={
            attackTarget && tokenMenu.hasItems(attackTarget)
              ? () => {
                  const rect = containerRef.current?.getBoundingClientRect();
                  setAimedArea(null);
                  cancelHold();
                  openTokenMenu(attackTarget, {
                    clientX: attacking.x + (rect?.left ?? 0),
                    clientY: attacking.y + (rect?.top ?? 0),
                  });
                }
              : undefined
          }
          onPutDown={held && attacking.putDown ? () => putDown(attacking.putDown!) : undefined}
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
