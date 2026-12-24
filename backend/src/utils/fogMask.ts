// ============================================
// What manual fog of war keeps from a player
//
// The DM's fog hides squares. A player's browser used to be sent everything
// on them and told to draw darkness over it; this is where it is left out
// instead: creatures, ground, scenery, heights, walls, lights and spell areas.
//
// The rule is the one the client draws by. A creature is seen when the square
// its centre is on is revealed (isTokenVisibleTo in the client's
// map/tokenHitTest.ts), and a player's own tokens always are. Terrain is known
// where a square is revealed or one of the player's own tokens has its centre
// (useMapSight.ts), which opens the terrain there, not who else stands on it.
//
// Two numberings meet here. Fog squares count from the top left; heights and
// ground, like tokens, from the bottom left.
//
// Pure: no database, no sockets.
// ============================================

import type { Token } from '../websocket/shared';
import type { SpellZone } from '../websocket/initiativeState';
import type { LightSource, WallSegment } from '../types/walls';
import { MAX_FOG_CELLS } from '../validators/maps';
import { inZone } from '../rules/dnd/spellZones';
import { doorBesideRevealed } from './doorFog';
import { isPropKind, propSquares, type MapScene, type SceneProp } from './mapScene';
import { CELL_MARKS, type TileHeights } from './tileHeights';

/** What of a map says which of its squares the fog hides. */
export interface FoggedMap {
  width: number;
  height: number;
  fogEnabled: boolean;
  fogData: unknown;
}

type Placed = Pick<Token, 'position' | 'size'>;

/** Whether the DM's fog leaves a square clear, asked by column and row from the top left. */
export type RevealedAt = (col: number, row: number) => boolean;

/**
 * Which squares of a map the fog leaves clear, or null on a map without fog.
 * Fog that is missing, of another size than the map, or on a map too large
 * for fog has nothing revealed: players are covered, as their pages are.
 */
export function revealedOn(map: FoggedMap): RevealedAt | null {
  if (!map.fogEnabled) return null;
  const { width, height } = map;
  const stored = map.fogData as { fogCols?: unknown; fogRows?: unknown; revealed?: unknown } | null;
  const revealed = stored?.revealed;
  if (
    width * height > MAX_FOG_CELLS ||
    !stored || stored.fogCols !== width || stored.fogRows !== height ||
    !Array.isArray(revealed) || revealed.length !== width * height
  ) {
    return () => false;
  }
  return (col, row) => col >= 0 && row >= 0 && col < width && row < height && revealed[row * width + col] === true;
}

/** The fog square a token's centre is on, by column and row from the top left. */
export function fogSquareOf(token: Placed, mapHeight: number): { col: number; row: number } {
  const width = token.size?.width ?? 1;
  const height = token.size?.height ?? 1;
  return {
    col: Math.floor(token.position.x + (width - 1) / 2),
    row: mapHeight - 1 - Math.floor(token.position.y + (height - 1) / 2),
  };
}

/** Whether the fog leaves a token clear where it stands. True on a map without fog. */
export function clearOfFog(token: Placed, map: FoggedMap, revealed: RevealedAt | null = revealedOn(map)): boolean {
  if (!revealed) return true;
  const { col, row } = fogSquareOf(token, map.height);
  return revealed(col, row);
}

/**
 * Whether a creature is hidden by fog from the player `viewer`. Their own
 * never is; with nobody given (a spectator) any creature in fog is.
 */
export function fogHides(map: FoggedMap, token: Placed & Pick<Token, 'controlledBy'>, viewer: string | null | undefined): boolean {
  if (viewer && token.controlledBy === viewer) return false;
  return !clearOfFog(token, map);
}

/** The tokens the fog leaves a player: their own, and those clear of it. The same list on a map without fog. */
export function filterTokensByFog(tokens: Token[], viewer: string | undefined, map: FoggedMap): Token[] {
  const revealed = revealedOn(map);
  if (!revealed) return tokens;
  return tokens.filter((token) => (viewer !== undefined && token.controlledBy === viewer) || clearOfFog(token, map, revealed));
}

/**
 * The squares whose terrain a player knows, numbered as heights are (from the
 * bottom left), and `own`, which tells apart players of whom that differs:
 * two with the same `own` know the same squares of the same map. Null on a
 * map without fog.
 */
export interface KnownSquares {
  cols: number;
  rows: number;
  /** One entry a square, 1 for a known one; null on a map too large for fog, where nothing is known. */
  cells: Uint8Array | null;
  own: string;
}

export function knownSquares(map: FoggedMap, tokens: readonly Token[], viewer: string | undefined): KnownSquares | null {
  const revealed = revealedOn(map);
  if (!revealed) return null;
  const { width: cols, height: rows } = map;
  if (cols * rows > MAX_FOG_CELLS) return { cols, rows, cells: null, own: '' };
  const cells = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    const y = rows - 1 - row;
    for (let col = 0; col < cols; col++) if (revealed(col, row)) cells[y * cols + col] = 1;
  }
  const own = ownSquares(map, tokens, viewer, revealed);
  for (const square of own) cells[square] = 1;
  return { cols, rows, cells, own: own.join() };
}

/** The squares only a player's own tokens open, in order. */
function ownSquares(map: FoggedMap, tokens: readonly Token[], viewer: string | undefined, revealed: RevealedAt): number[] {
  if (viewer === undefined) return [];
  const squares = new Set<number>();
  for (const token of tokens) {
    if (token.controlledBy !== viewer) continue;
    const { col, row } = fogSquareOf(token, map.height);
    if (col < 0 || row < 0 || col >= map.width || row >= map.height || revealed(col, row)) continue;
    squares.add((map.height - 1 - row) * map.width + col);
  }
  return [...squares].sort((a, b) => a - b);
}

const knows = (known: KnownSquares, x: number, y: number): boolean =>
  known.cells !== null && x >= 0 && y >= 0 && x < known.cols && y < known.rows && known.cells[y * known.cols + x] === 1;

/** A map's heights with every square a player does not know level and unmarked, or null when that leaves none. */
export function heightsKnown(stored: unknown, known: KnownSquares): TileHeights | null {
  const from = stored as TileHeights | null;
  const { cells, cols, rows } = known;
  if (!cells || !from || from.cols !== cols || from.rows !== rows || !Array.isArray(from.heights)) return null;
  const keep = (list: readonly number[]) => list.map((value, square) => (cells[square] ? value : 0));
  const heights: TileHeights = { cols, rows, heights: keep(from.heights) };
  let any = heights.heights.some((height) => height !== 0);
  for (const name of CELL_MARKS) {
    const marks = from[name];
    if (!Array.isArray(marks)) continue;
    const kept = keep(marks);
    if (kept.includes(1)) {
      heights[name] = kept;
      any = true;
    }
  }
  if (from.cliff) heights.cliff = from.cliff;
  return any || from.cliff ? heights : null;
}

/**
 * A map's built scene with no ground on the squares a player does not know,
 * and only the scenery that stands on one they do. The scene itself stays,
 * empty if need be: a map made of nothing else is drawn by it.
 */
export function sceneKnown(stored: unknown, known: KnownSquares): MapScene | null {
  const from = stored as MapScene | null;
  const { cells, cols, rows } = known;
  if (!cells || !from || from.cols !== cols || from.rows !== rows || !Array.isArray(from.ground)) return null;
  const props = (Array.isArray(from.props) ? from.props : [])
    .filter((prop) => isPropKind(prop.kind) && propSquares(prop, cols).some((square) => cells[square] === 1))
    // Which squares it made impassable is the server's to keep, and some may be unknown.
    .map((prop): SceneProp => {
      const { holds: _holds, ...sent } = prop;
      return sent;
    });
  return {
    cols,
    rows,
    ground: from.ground.map((ground, square) => (cells[square] ? ground : 0)),
    props,
    // Whether the scenery counts in the rules, which a player's hints go by.
    ...(from.rules ? { rules: true as const } : {}),
    // The look the DM gave the map's walls and surroundings, which says nothing of any square.
    ...(from.wallMaterial ? { wallMaterial: from.wallMaterial } : {}),
    ...(from.backdrop ? { backdrop: from.backdrop } : {}),
  };
}

/** How near a wall may run to the line between two squares and still count as on it, in squares (the client's). */
const ON_LINE = 0.04;

/**
 * A map's walls as far as a player knows them: the lengths beside a square
 * they know, by the pieces the tactical view draws (map/iso/drawMapWalls.ts).
 * A door is sent whole when they know a square beside any of it.
 */
export function wallsKnown(walls: readonly WallSegment[], known: KnownSquares, gridSize: number): WallSegment[] {
  if (!known.cells) return [];
  const sent: WallSegment[] = [];
  for (const wall of walls) {
    const runs = knownRuns(wall, known, gridSize);
    if (runs.length === 0) {
      // The client offers a door by the squares beside its middle, however it is turned.
      const grid = { fogCols: known.cols, fogRows: known.rows, cellPx: gridSize };
      const beside = (cell: number) => knows(known, cell % known.cols, known.rows - 1 - Math.floor(cell / known.cols));
      if (wall.type.startsWith('door') && doorBesideRevealed(wall, grid, beside)) sent.push(wall);
      continue;
    }
    if (wall.type.startsWith('door') || (runs[0].from === 0 && runs[0].to === 1)) {
      sent.push(wall);
      continue;
    }
    const at = (t: number, a: number, b: number) => (t === 0 ? a : t === 1 ? b : Math.round((a + (b - a) * t) * 100) / 100);
    runs.forEach(({ from, to }, index) => {
      sent.push({
        ...wall,
        id: index === 0 ? wall.id : `${wall.id}~${index}`,
        x1: at(from, wall.x1, wall.x2), y1: at(from, wall.y1, wall.y2),
        x2: at(to, wall.x1, wall.x2), y2: at(to, wall.y1, wall.y2),
      });
    });
  }
  return sent;
}

/** The stretches of a wall, as parts of its length from 0 to 1, beside a square a player knows. */
function knownRuns(wall: WallSegment, known: KnownSquares, gridSize: number): Array<{ from: number; to: number }> {
  const a = { x: wall.x1 / gridSize, y: known.rows - wall.y1 / gridSize };
  const b = { x: wall.x2 / gridSize, y: known.rows - wall.y2 / gridSize };
  const cuts = new Set([0, 1]);
  // Ends a thousandth of a square past a line are on it.
  const slack = 0.001 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  for (const axis of ['x', 'y'] as const) {
    const span = b[axis] - a[axis];
    if (Math.abs(span) < ON_LINE * 2) continue;
    // Only the lines on the board: a wall stored before positions were bounded may run far past it.
    const low = Math.max(0, Math.ceil(Math.min(a[axis], b[axis])));
    const high = Math.min(axis === 'x' ? known.cols : known.rows, Math.max(a[axis], b[axis]));
    for (let line = low; line <= high; line++) {
      const t = (line - a[axis]) / span;
      if (t > slack && t < 1 - slack) cuts.add(t);
    }
  }
  const order = [...cuts].sort((p, q) => p - q);
  const runs: Array<{ from: number; to: number }> = [];
  for (let i = 0; i + 1 < order.length; i++) {
    const [from, to] = [order[i], order[i + 1]];
    const point = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const [start, end, mid] = [point(from), point(to), point((from + to) / 2)];
    const on = (axis: 'x' | 'y') => {
      const line = Math.round(mid[axis]);
      return Math.abs(start[axis] - line) < ON_LINE && Math.abs(end[axis] - line) < ON_LINE;
    };
    const [x, y] = [Math.floor(mid.x), Math.floor(mid.y)];
    const [lineX, lineY] = [Math.round(mid.x), Math.round(mid.y)];
    const shown = on('x')
      ? knows(known, lineX - 1, y) || knows(known, lineX, y)
      : on('y')
        ? knows(known, x, lineY - 1) || knows(known, x, lineY)
        : knows(known, x, y);
    if (!shown) continue;
    const last = runs[runs.length - 1];
    if (last && last.to === from) last.to = to;
    else runs.push({ from, to });
  }
  return runs;
}

/** The lights that stand on a square a player knows. */
export function lightsKnown(lights: readonly LightSource[], known: KnownSquares, gridSize: number): LightSource[] {
  return lights.filter((light) => knows(known, Math.floor(light.x / gridSize), known.rows - 1 - Math.floor(light.y / gridSize)));
}

/** The distance rule an area is counted by. */
type Board = { feetPerSquare: number; diagonalRule: 'flat' | 'alternating' };

/**
 * A fight's spell areas on a fogged map, as a player is told of them. Whoever
 * controls the caster is told of the whole area; they placed it. Anyone else
 * is told of an Emanation while they can see its caster, whom it surrounds,
 * and of any other area by the squares of it they know: whole when that is
 * all of them, else as a list of squares (`cells`) in place of its centre,
 * and not at all when they know none.
 */
export function zonesKnown(
  zones: readonly SpellZone[],
  known: KnownSquares,
  tokens: readonly Token[],
  viewer: string | undefined,
  map: FoggedMap,
  board: Board
): SpellZone[] {
  return zones.flatMap((zone) => {
    const caster = tokens.find((token) => token.id === zone.casterId);
    if (caster && viewer !== undefined && caster.controlledBy === viewer) return [zone];
    if (zone.shape === 'emanation') return caster && clearOfFog(caster, map) ? [zone] : [];
    const covered = squaresOf(zone, known, board);
    const clear = covered.filter(({ x, y }) => knows(known, x, y));
    if (clear.length === 0) return [];
    const hot = zone.hot?.filter(({ x, y }) => knows(known, x, y));
    if (clear.length === covered.length && hot?.length === zone.hot?.length) return [zone];
    return [{ ...zone, center: clear[Math.floor(clear.length / 2)], cells: clear, ...(hot ? { hot } : {}) }];
  });
}

/** The squares on the board a Sphere, Cylinder, Cube or wall covers. */
function squaresOf(zone: SpellZone, known: KnownSquares, board: Board): Array<{ x: number; y: number }> {
  const onBoard = ({ x, y }: { x: number; y: number }) => x >= 0 && y >= 0 && x < known.cols && y < known.rows;
  if (zone.shape === 'wall') return (zone.cells ?? []).filter(onBoard);
  if (!zone.center) return [];
  const reach = Math.ceil(zone.sizeFeet / Math.max(1, board.feetPerSquare)) + 1;
  const squares: Array<{ x: number; y: number }> = [];
  for (let y = zone.center.y - reach; y <= zone.center.y + reach; y++) {
    for (let x = zone.center.x - reach; x <= zone.center.x + reach; x++) {
      if (onBoard({ x, y }) && inZone(zone, { id: '', cell: { x, y }, size: { width: 1, height: 1 } }, null, board)) squares.push({ x, y });
    }
  }
  return squares;
}
