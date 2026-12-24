// ============================================
// Distance, line of sight and cover on a board with heights
//
// The same file in the browser (frontend/src/utils/boardSight.ts), which
// shows them while a token is carried over another, and on the server
// (backend/src/utils/boardSight.ts), which uses them to resolve an attack.
//
// The conventions are the ones written down in docs/TACTICAL_MODE.md
// ("Where the rules meet the board"):
//
//   • Cells use the token convention: x east, y north, from the bottom-left
//     cell. Heights are row-major from there: `heights[y * cols + x]`.
//   • A height step is half a square.
//   • Distance between two creatures is the squares between their nearest
//     edges, by the map's diagonal rule, or the difference in the height of
//     the ground they stand on if that is greater.
//   • A creature stands two height steps tall for each square of its size.
//     Four lines run from the top of the attacker to four heights on the
//     target. Ground that rises above a line blocks it.
//   • None blocked is no cover, one or two half cover, three three-quarters
//     cover, four total cover. Another creature in the way gives at least
//     half cover.
//   • Where a built scene counts in the rules (sceneRules.ts), its pieces and
//     the drawn walls give cover too, never more than their own kind can. What
//     could hide a creature whole (a house, a wall, a closed door) is asked of
//     the target's four corners, from the best spot the attacker's space has.
//   • Only the best of all that counts; cover never adds up.
//
// Pure: no imports.
// ============================================

/** One whole-number height per cell. Null, or a cell outside it, is height 0. */
export interface BoardHeights {
  readonly cols: number;
  readonly rows: number;
  readonly heights: readonly number[];
}

/** A creature on the board: where its footprint starts and how large it is. */
export interface Standing {
  readonly cell: { readonly x: number; readonly y: number };
  readonly size: { readonly width: number; readonly height: number };
}

export type Cover = 'none' | 'half' | 'three-quarters' | 'total';

/** Height steps a creature stands tall, for each square of its size. */
export const BODY_STEPS_PER_SQUARE = 2;

/** Fractions of the target's height that the four sight lines aim at. */
const TARGET_HEIGHTS = [0.125, 0.375, 0.625, 0.875] as const;

/** How far apart samples along a sight line are, in squares. */
const SAMPLE_STEP = 0.1;

function cellHeight(heights: BoardHeights | null | undefined, x: number, y: number): number {
  if (!heights || x < 0 || y < 0 || x >= heights.cols || y >= heights.rows) return 0;
  return heights.heights[y * heights.cols + x] ?? 0;
}

/** The ground a footprint stands on: the tallest cell under it. */
export function standingGround(creature: Standing, heights: BoardHeights | null | undefined): number {
  let tallest = 0;
  for (let dy = 0; dy < creature.size.height; dy++) {
    for (let dx = 0; dx < creature.size.width; dx++) {
      tallest = Math.max(tallest, cellHeight(heights, creature.cell.x + dx, creature.cell.y + dy));
    }
  }
  return tallest;
}

function bodySteps(creature: Standing): number {
  return BODY_STEPS_PER_SQUARE * Math.max(creature.size.width, creature.size.height);
}

function centre(creature: Standing): { x: number; y: number } {
  return { x: creature.cell.x + creature.size.width / 2, y: creature.cell.y + creature.size.height / 2 };
}

function covers(creature: Standing, x: number, y: number): boolean {
  return (
    x >= creature.cell.x &&
    x < creature.cell.x + creature.size.width &&
    y >= creature.cell.y &&
    y < creature.cell.y + creature.size.height
  );
}

/** Squares between the nearest edges of two footprints along one axis. 0 when they overlap or touch. */
function gap(aStart: number, aLength: number, bStart: number, bLength: number): number {
  return Math.max(0, bStart - (aStart + aLength - 1), aStart - (bStart + bLength - 1));
}

/**
 * Feet between two creatures. Neighbours are one square apart; creatures
 * sharing a square are 0 apart.
 */
export function distanceFeet(
  a: Standing,
  b: Standing,
  board: {
    heights: BoardHeights | null | undefined;
    feetPerSquare: number;
    diagonalRule: 'flat' | 'alternating';
  }
): number {
  const dx = gap(a.cell.x, a.size.width, b.cell.x, b.size.width);
  const dy = gap(a.cell.y, a.size.height, b.cell.y, b.size.height);
  const diagonals = Math.min(dx, dy);
  const squares =
    Math.max(dx, dy) + (board.diagonalRule === 'alternating' ? Math.floor(diagonals / 2) : 0);
  const rise = Math.abs(standingGround(a, board.heights) - standingGround(b, board.heights));
  return Math.max(squares * board.feetPerSquare, (rise * board.feetPerSquare) / 2);
}

/** A piece of scenery that can give cover: the squares it stands on and the height it reaches. */
export interface CoverPiece {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Its top, in height steps from height 0. */
  readonly top: number;
  /** The most cover it gives, however much it hides. */
  readonly most: Cover;
  /** What to call it. Null for one the asker must not hear of. */
  readonly label: string | null;
}

/** A drawn wall, window or closed door, in squares from the bottom-left corner of the board. */
export interface CoverWall {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly most: Cover;
  readonly label: string | null;
}

export interface Scenery {
  readonly pieces: readonly CoverPiece[];
  readonly walls: readonly CoverWall[];
}

/** A creature that can stand in the way. */
export interface Bystander extends Standing {
  /** The table must not hear that it is there. */
  readonly secret?: boolean;
}

export interface CoverBoard {
  readonly heights: BoardHeights | null | undefined;
  /**
   * The creatures that can give cover; the attacker and the target are
   * ignored if they are among them.
   */
  readonly others: readonly Bystander[];
  /** What else can, where the scene counts in the rules. */
  readonly scenery?: Scenery;
}

const DEGREE: Record<Cover, number> = { none: 0, half: 1, 'three-quarters': 2, total: 3 };
const least = (a: Cover, b: Cover): Cover => (DEGREE[a] <= DEGREE[b] ? a : b);
/** The cover of a target with this many of its four lines, or corners, blocked. */
const forBlocked = (blocked: number): Cover =>
  blocked >= 4 ? 'total' : blocked === 3 ? 'three-quarters' : blocked >= 1 ? 'half' : 'none';

type Spot = { readonly x: number; readonly y: number };

/** The part of a line inside a rectangle, as two fractions of it, or null when it passes by. */
function within(from: Spot, to: Spot, piece: CoverPiece): [number, number] | null {
  let enter = 0;
  let leave = 1;
  for (const [start, delta, low, high] of [
    [from.x, to.x - from.x, piece.x, piece.x + piece.width],
    [from.y, to.y - from.y, piece.y, piece.y + piece.height],
  ]) {
    if (Math.abs(delta) < 1e-9) {
      if (start <= low || start >= high) return null;
      continue;
    }
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  // A line that only grazes a corner is not stopped by it.
  return leave - enter > 1e-6 ? [enter, leave] : null;
}

/** Whether a piece rises above a line somewhere over its squares. */
function rises(piece: CoverPiece, from: Spot, eye: number, to: Spot, aim: number): boolean {
  const span = within(from, to, piece);
  return !!span && piece.top > Math.min(eye + (aim - eye) * span[0], eye + (aim - eye) * span[1]);
}

/** Whether a line meets a wall, its ends included. */
function meets(from: Spot, to: Spot, wall: CoverWall): boolean {
  const side = (a: Spot, b: Spot, p: Spot) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const a = { x: wall.x1, y: wall.y1 };
  const b = { x: wall.x2, y: wall.y2 };
  const hair = 1e-9;
  return (
    side(from, to, a) * side(from, to, b) <= hair && side(a, b, from) * side(a, b, to) < -hair
  );
}

const overlap = (creature: Standing, piece: CoverPiece) =>
  creature.cell.x < piece.x + piece.width &&
  piece.x < creature.cell.x + creature.size.width &&
  creature.cell.y < piece.y + piece.height &&
  piece.y < creature.cell.y + creature.size.height;

/** How far inside its space a creature's corners are taken. */
const INSET = 0.1;
function corners({ cell, size }: Standing): Spot[] {
  const [left, right] = [cell.x + INSET, cell.x + size.width - INSET];
  const [low, high] = [cell.y + INSET, cell.y + size.height - INSET];
  return [
    { x: left, y: low },
    { x: right, y: low },
    { x: left, y: high },
    { x: right, y: high },
  ];
}

/** How many of the target's corners are hidden from the best spot, and what hides the first. */
function hiddenCorners(
  spots: readonly Spot[],
  eye: number,
  target: readonly Spot[],
  aim: number,
  pieces: readonly CoverPiece[],
  walls: readonly CoverWall[]
): { count: number; by: { label: string | null } | null } {
  let best: { count: number; by: { label: string | null } | null } = { count: 5, by: null };
  if (pieces.length === 0 && walls.length === 0) return { count: 0, by: null };
  for (const from of spots) {
    let count = 0;
    let by: { label: string | null } | null = null;
    for (const to of target) {
      const blocker =
        walls.find((wall) => meets(from, to, wall)) ??
        pieces.find((piece) => rises(piece, from, eye, to, aim));
      if (!blocker) continue;
      count++;
      by ??= blocker;
    }
    if (count < best.count) best = { count, by };
    if (count === 0) break;
  }
  return best;
}

/** The cover a target has, and what gives it: null for none, and for what must not be named. */
export interface CoverFound {
  readonly cover: Cover;
  readonly by: string | null;
}

/**
 * The cover a target has from an attacker: what the ground between them
 * hides of it, whether another creature stands in the way, and what the
 * scenery and the walls hide where the scene counts in the rules.
 */
export function coverWith(attacker: Standing, target: Standing, board: CoverBoard): CoverFound {
  const from = centre(attacker);
  const to = centre(target);
  const eye = standingGround(attacker, board.heights) + bodySteps(attacker);
  const targetGround = standingGround(target, board.heights);
  const targetBody = bodySteps(target);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const samples = Math.max(1, Math.ceil(length / SAMPLE_STEP));
  const others = board.others.filter((other) => other !== attacker && other !== target);

  let blocked = 0;
  const inTheWay = new Set<Bystander>();
  for (const fraction of TARGET_HEIGHTS) {
    const aim = targetGround + targetBody * fraction;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const cellX = Math.floor(x);
      const cellY = Math.floor(y);
      // The ground the two stand on is theirs, not an obstacle between them.
      if (covers(attacker, cellX, cellY) || covers(target, cellX, cellY)) continue;
      for (const other of others) if (covers(other, cellX, cellY)) inTheWay.add(other);
      if (cellHeight(board.heights, cellX, cellY) > eye + (aim - eye) * t) {
        blocked++;
        break;
      }
    }
  }

  let found: CoverFound = { cover: 'none', by: null };
  const offer = (cover: Cover, by: string | null) => {
    if (DEGREE[cover] > DEGREE[found.cover]) found = { cover, by };
  };
  offer(forBlocked(blocked), 'raised ground');
  if (inTheWay.size > 0)
    offer('half', [...inTheWay].every((other) => other.secret) ? null : 'another creature');
  if (!board.scenery) return found;

  const pieces = board.scenery.pieces.filter(
    (piece) => piece.most !== 'none' && !overlap(attacker, piece) && !overlap(target, piece)
  );
  for (const piece of pieces) {
    const span = within(from, to, piece);
    if (!span) continue;
    const hidden = TARGET_HEIGHTS.filter((fraction) =>
      rises(piece, from, eye, to, targetGround + targetBody * fraction)
    ).length;
    // Whether something that could hide it whole does is for its corners to say.
    if (piece.most === 'total' && hidden === 4) continue;
    offer(least(forBlocked(hidden), piece.most), piece.label);
  }

  const spots = [from, ...corners(attacker)];
  const seen = corners(target);
  const top = targetGround + targetBody * TARGET_HEIGHTS[3];
  const solid = pieces.filter((piece) => piece.most === 'total');
  const walls = board.scenery.walls;
  const whole = hiddenCorners(spots, eye, seen, top, solid, walls.filter((w) => w.most === 'total'));
  offer(forBlocked(whole.count), whole.by?.label ?? null);
  if (walls.some((wall) => wall.most !== 'total')) {
    const pane = hiddenCorners(spots, eye, seen, top, solid, walls);
    offer(least(forBlocked(pane.count), 'three-quarters'), pane.by?.label ?? null);
  }
  return found;
}

/** The cover alone. */
export function coverBetween(attacker: Standing, target: Standing, board: CoverBoard): Cover {
  return coverWith(attacker, target, board).cover;
}

/** Cover as a hint words it, with what gives it and the bonus the rules give to Armor Class. */
export function coverLabel(cover: Cover, by: string | null = null): string {
  const why = by ? `: ${by}` : '';
  switch (cover) {
    case 'none':
      return 'no cover';
    case 'half':
      return `half cover${why} (+2 AC)`;
    case 'three-quarters':
      return `three-quarters cover${why} (+5 AC)`;
    case 'total':
      return `total cover${why}, cannot be targeted`;
  }
}
