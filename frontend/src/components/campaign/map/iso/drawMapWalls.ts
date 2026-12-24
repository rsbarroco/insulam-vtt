// ============================================
// The walls and doors of the top-down view, standing on the tactical board
//
// A wall there is a line in map pixels that blocks sight. Here it stands
// along the same line, made of what wallLook.ts says, or as a low,
// see-through screen where it is to be discreet. It is cut where it crosses
// from one square to the next, and each piece is drawn with the nearer of the
// squares it stands between, so what is in front of it hides it. A post
// stands where walls meet.
//
// A wall before a room is cut low (wallStand). One that hides a creature, a
// door or the square pointed at is cut low there as well, for as long as it
// does.
//
// Who may see which wall is shownWalls' to say, and who may open which door
// is doorAccess.ts's.
//
// Pure: no React.
// ============================================

import type { WallSegment } from '@/types/walls';
import { startFrame, unhurried, type ArtFrame } from './artCache';
import { hash } from './artColour';
import { shadedPicture } from './drawSight';
import { heightAt, type HeightGrid } from './heightGrid';
import {
  cellDepth,
  footprintCentre,
  fromBoard,
  projectPoint,
  toBoard,
  type Cell,
  type IsoView,
  type Point,
} from './projection';
import { RISE } from './propPen';
import { isKnown, type SceneSight } from './sceneSight';
import {
  DOOR_TALL,
  nodeSize,
  WALL_TALL,
  WALL_THICK,
  wallPicture,
  type SolidMaterial,
  type WallArtLook,
} from './wallArt';
import { wallStand, type Beside, type WallLooks, type WallStand } from './wallLook';

type Ctx = CanvasRenderingContext2D;

/** What stands on the board is never darker than this: a black shape would only puzzle. */
const DARKEST = 0.74;

const isDoor = (wall: WallSegment) => wall.type.startsWith('door');

/**
 * The walls a viewer is shown: the DM all of them. So is anyone else without
 * dynamic lighting. With it, a player is shown the doors they can see now as
 * they are; another door only as a shut one, so that nothing tells whether it
 * was opened since; and no wall that is to be `discreet`, which darkness
 * marks already. Of all these, only what stands beside a square they know is
 * drawn (wallPieces).
 */
export function shownWalls(
  walls: readonly WallSegment[],
  viewer: {
    isDM: boolean;
    lightingEnabled: boolean;
    canSee: (x: number, y: number) => boolean;
    discreet?: (wall: WallSegment) => boolean;
  }
): readonly WallSegment[] {
  if (viewer.isDM) return walls;
  if (!viewer.lightingEnabled) return walls;
  return walls.flatMap((wall) => {
    if (isDoor(wall) && viewer.canSee((wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2))
      return [wall];
    if (viewer.discreet?.(wall) ?? true) return [];
    return [isDoor(wall) ? { ...wall, type: 'door-closed' as const } : wall];
  });
}

interface Piece {
  readonly wall: WallSegment;
  /** Its ends, in cell space. */
  readonly a: Point;
  readonly b: Point;
  readonly height: number;
  /** It is nearer the viewer than the middle of its square. */
  readonly inFront: boolean;
  /** The piece with the middle of the wall in it, which carries a door's mark. */
  readonly middle: boolean;
  readonly dark: number;
  /** How far towards the viewer its middle is. */
  readonly depth: number;
  /** How it stands as a building; null for a discreet one. */
  readonly solid: Solid | null;
}

/** A piece of a wall that is drawn as one. */
interface Solid {
  readonly material: SolidMaterial;
  readonly stand: WallStand;
  /** The board's axes from its farther end to its nearer one, in squares, without the posts at its ends. */
  readonly du: number;
  readonly dv: number;
  /** The middle of its foot, in iso pixels. */
  readonly foot: Point;
  readonly variant: number;
  /** The piece that goes on from its nearer end on the same line. */
  readonly next: Piece | null;
  /** A post stands at its nearer end. */
  readonly closed: boolean;
  readonly posts: number;
}

/** A post where walls meet or end, or the leaf of an open door. */
interface Extra {
  readonly part: 'node' | 'leaf';
  readonly of: readonly Piece[];
  readonly foot: Point;
  readonly du: number;
  readonly dv: number;
  readonly dark: number;
  readonly inFront: boolean;
  readonly depth: number;
}

/** The low walls' height, and a door's, in squares. */
const WALL_CELLS = 0.5;
const DOOR_CELLS = 0.85;

/** How near a wall may run to the line between two squares and still count as on it, in squares. */
const ON_LINE = 0.04;

export type WallPieces = ReadonlyMap<string, readonly (Piece | Extra)[]>;

const isExtra = (item: Piece | Extra): item is Extra => 'part' in item;
/** Lengths are rounded so that alike pieces share a picture. */
const round = (value: number) => Math.round(value * 32) / 32 || 0;

/** Cut the walls into pieces, filed under the square each is drawn with. */
export function wallPieces(
  walls: readonly WallSegment[],
  view: IsoView,
  heights: HeightGrid | null,
  sight: SceneSight | null | undefined,
  looks?: WallLooks | null
): WallPieces {
  const filed = new Map<string, (Piece | Extra)[]>();
  const file = (key: string, item: Piece | Extra) => {
    const list = filed.get(key);
    if (list) list.push(item);
    else filed.set(key, [item]);
  };
  const inside = (cell: Cell) =>
    cell.x >= 0 && cell.y >= 0 && cell.x < view.cols && cell.y < view.rows;
  const beside = (cell: Cell): Beside | null =>
    inside(cell)
      ? {
          known: isKnown(sight, cell),
          indoors: looks?.indoors[cell.y * view.cols + cell.x] === 1,
          height: heightAt(heights, cell.x, cell.y),
        }
      : null;
  const shadeOf = (cell: Cell) => (sight ? sight.shade[cell.y * sight.cols + cell.x] : 0);
  const { gridSize, rows } = view;
  /** Solid pieces by the points they end at, and those points. */
  const ends = new Map<string, { at: Point; pieces: Piece[] }>();
  const nameOf = (p: Point) => `${Math.round(p.x * 32)},${Math.round(p.y * 32)}`;
  const solids: {
    piece: Piece;
    material: SolidMaterial;
    stand: WallStand;
    key: string;
    first: boolean;
    last: boolean;
  }[] = [];

  for (const wall of walls) {
    const from = { x: wall.x1 / gridSize, y: rows - wall.y1 / gridSize };
    const to = { x: wall.x2 / gridSize, y: rows - wall.y2 / gridSize };
    const cuts = new Set([0, 1]);
    for (const axis of ['x', 'y'] as const) {
      const span = to[axis] - from[axis];
      if (Math.abs(span) < ON_LINE * 2) continue;
      const low = Math.min(from[axis], to[axis]);
      const high = Math.max(from[axis], to[axis]);
      for (let line = Math.ceil(low); line <= high; line++) {
        const t = (line - from[axis]) / span;
        if (t > 0.001 && t < 0.999) cuts.add(t);
      }
    }
    const order = [...cuts].sort((p, q) => p - q);
    const material = looks?.materials.get(wall.id) ?? 'low';
    for (let i = 0; i + 1 < order.length; i++) {
      const point = (t: number): Point => ({
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
      });
      const a = point(order[i]);
      const b = point(order[i + 1]);
      const mid = point((order[i] + order[i + 1]) / 2);
      // The squares it stands between, or the one it crosses.
      const between: Cell[] = [];
      const on = (axis: 'x' | 'y') =>
        Math.abs(a[axis] - Math.round(mid[axis])) < ON_LINE &&
        Math.abs(b[axis] - Math.round(mid[axis])) < ON_LINE;
      if (on('x')) {
        const x = Math.round(mid.x);
        between.push({ x: x - 1, y: Math.floor(mid.y) }, { x, y: Math.floor(mid.y) });
      } else if (on('y')) {
        const y = Math.round(mid.y);
        between.push({ x: Math.floor(mid.x), y: y - 1 }, { x: Math.floor(mid.x), y });
      } else between.push({ x: Math.floor(mid.x), y: Math.floor(mid.y) });
      const squares = between.filter(inside);
      const known = squares.filter((cell) => isKnown(sight, cell));
      if (known.length === 0) continue;
      const nearest = squares.reduce((p, q) => (cellDepth(q, view) > cellDepth(p, view) ? q : p));
      const depth = cellDepth({ x: mid.x - 0.5, y: mid.y - 0.5 }, view);
      const middle = order[i] <= 0.5 && order[i + 1] > 0.5;
      const key = `${nearest.x},${nearest.y}`;
      const inFront = depth > cellDepth(nearest, view) + 0.01;
      const piece = {
        wall,
        a,
        b,
        height: Math.max(...known.map((cell) => heightAt(heights, cell.x, cell.y))),
        inFront,
        middle,
        dark: sight ? Math.min(...known.map(shadeOf)) : 0,
        depth,
        solid: null as Solid | null,
      };
      file(key, piece);
      if (material === 'low') continue;
      // The squares on either side of it, whatever it crosses.
      const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const n = { x: (-(b.y - a.y) / long) * 0.5, y: ((b.x - a.x) / long) * 0.5 };
      const sides = [
        { x: Math.floor(mid.x + n.x), y: Math.floor(mid.y + n.y) },
        { x: Math.floor(mid.x - n.x), y: Math.floor(mid.y - n.y) },
      ].sort((p, q) => cellDepth(p, view) - cellDepth(q, view));
      const [far, near] = sides.map(beside);
      const stand = wallStand(far, near, material);
      // The side that is seen is the nearer one's: it is as light as what is before it.
      if (sight && near?.known)
        piece.dark = far?.known
          ? shadeOf(sides[1]) * 0.65 + shadeOf(sides[0]) * 0.35
          : shadeOf(sides[1]);
      solids.push({
        piece,
        material,
        stand,
        key,
        first: i === 0,
        last: i + 2 === order.length,
      });
      if (stand === 'crest') continue;
      for (const at of [a, b]) {
        const name = nameOf(at);
        const end = ends.get(name);
        if (end) end.pieces.push(piece);
        else ends.set(name, { at, pieces: [piece] });
      }
    }
  }
  if (solids.length === 0) return filed;

  // ── Where walls meet ─────────────────────────────────────────────────────
  const about = new Map(solids.map((entry) => [entry.piece as Piece, entry]));
  const onBoard = (piece: Piece) => {
    const [p, q] = [toBoard(piece.a.x, piece.a.y, view), toBoard(piece.b.x, piece.b.y, view)];
    // From its farther end to its nearer one, or from left to right.
    const turned =
      q.u + q.v < p.u + p.v - 1e-6 || (Math.abs(q.u + q.v - p.u - p.v) < 1e-6 && q.u < p.u);
    return turned ? { p: q, q: p, turned } : { p, q, turned };
  };
  const goesOn = (one: Piece, other: Piece) => {
    const [d, e] = [onBoard(one), onBoard(other)];
    const cross = (d.q.u - d.p.u) * (e.q.v - e.p.v) - (d.q.v - d.p.v) * (e.q.u - e.p.u);
    return Math.abs(cross) < 0.03;
  };
  const posts = new Map<string, number>();
  for (const [name, { at, pieces }] of ends) {
    const straight = pieces.length === 2 && goesOn(pieces[0], pieces[1]);
    // A door has posts of its own, but where a wall meets it at a corner.
    if (
      straight &&
      (pieces.some(({ wall }) => wall.type !== 'wall') ||
        about.get(pieces[0])!.material === about.get(pieces[1])!.material)
    )
      continue;
    if (pieces.every(({ wall }) => wall.type !== 'wall')) continue;
    const plain = pieces.filter(({ wall }) => wall.type === 'wall');
    const material = about.get(plain[0])!.material;
    posts.set(name, nodeSize(material) / 2);
    const cells = [-0.02, 0.02]
      .flatMap((dx) =>
        [-0.02, 0.02].map((dy) => ({ x: Math.floor(at.x + dx), y: Math.floor(at.y + dy) }))
      )
      .filter(inside);
    if (cells.length === 0) continue;
    const nearest = cells.reduce((p, q) => (cellDepth(q, view) > cellDepth(p, view) ? q : p));
    const depth = cellDepth({ x: at.x - 0.5, y: at.y - 0.5 }, view);
    file(`${nearest.x},${nearest.y}`, {
      part: 'node',
      of: plain,
      foot: projectPoint(at.x, at.y, Math.max(...pieces.map(({ height }) => height)), view),
      du: 0,
      dv: 0,
      dark: Math.min(...pieces.map(({ dark }) => dark)),
      inFront: depth > cellDepth(nearest, view) + 0.01,
      depth,
    });
  }

  for (const { piece, material, stand, first, last } of solids) {
    const { p, q, turned } = onBoard(piece);
    const [farName, nearName] = turned
      ? [nameOf(piece.b), nameOf(piece.a)]
      : [nameOf(piece.a), nameOf(piece.b)];
    const long = Math.hypot(q.u - p.u, q.v - p.v) || 1;
    const [trimFar, trimNear] = [farName, nearName].map((name) =>
      stand === 'crest' ? 0 : Math.min(posts.get(name) ?? 0, long * 0.4)
    );
    const way = { u: (q.u - p.u) / long, v: (q.v - p.v) / long };
    const middle = (long + trimFar - trimNear) / 2;
    let [u, v] = [p.u + way.u * middle, p.v + way.v * middle];
    if (stand === 'crest') {
      // Along the edge of the rock, on the rock.
      const thick = WALL_THICK[material] / 2;
      const up = [1, -1].map((side) => {
        const at = fromBoard(u - way.v * 0.5 * side, v + way.u * 0.5 * side, view);
        return heightAt(heights, Math.floor(at.x), Math.floor(at.y));
      });
      const side = up[0] >= up[1] ? 1 : -1;
      u -= way.v * thick * side;
      v += way.u * thick * side;
    }
    const at = fromBoard(u, v, view);
    const next = ends
      .get(nearName)
      ?.pieces.find((other) => other !== piece && goesOn(piece, other));
    const [firstPost, lastPost] = turned ? [last, first] : [first, last];
    (piece as { solid: Solid | null }).solid = {
      material,
      stand,
      du: round(way.u * (long - trimFar - trimNear)),
      dv: round(way.v * (long - trimFar - trimNear)),
      foot: projectPoint(at.x, at.y, piece.height, view),
      variant: Math.floor(
        hash(Math.floor(piece.a.x + piece.b.x), Math.floor(piece.a.y + piece.b.y), 17) * 3
      ),
      next: next ?? null,
      closed: posts.has(nearName),
      posts: (firstPost ? 1 : 0) | (lastPost ? 2 : 0),
    };
    if (piece.wall.type === 'door-open' && (first || last)) {
      // The leaf swings a quarter turn about its first post, or of two, each about its own.
      const [hinge, other] = first ? [piece.a, piece.b] : [piece.b, piece.a];
      const across = first ? 1 : -1;
      const [dx, dy] = [other.x - hinge.x, other.y - hinge.y];
      const tip = { x: hinge.x + dy * 0.86 * across, y: hinge.y - dx * 0.86 * across };
      // A little inside its own square, off the line of the wall beside it.
      const shift = 0.07 / (Math.hypot(dx, dy) || 1);
      const centre = {
        x: (hinge.x + tip.x) / 2 + dx * shift,
        y: (hinge.y + tip.y) / 2 + dy * shift,
      };
      const cell = { x: Math.floor(centre.x), y: Math.floor(centre.y) };
      if (inside(cell) && isKnown(sight, cell)) {
        const [h, t] = [toBoard(hinge.x, hinge.y, view), toBoard(tip.x, tip.y, view)];
        const way2 = t.u + t.v >= h.u + h.v ? 1 : -1;
        const depth = cellDepth({ x: centre.x - 0.5, y: centre.y - 0.5 }, view);
        file(`${cell.x},${cell.y}`, {
          part: 'leaf',
          of: [piece],
          foot: projectPoint(centre.x, centre.y, heightAt(heights, cell.x, cell.y), view),
          du: round((t.u - h.u) * way2),
          dv: round((t.v - h.v) * way2),
          dark: sight ? shadeOf(cell) : 0,
          inFront: depth > cellDepth(cell, view),
          depth,
        });
      }
    }
  }
  // Farther ones first; at the same corner the post before what goes on from it.
  for (const list of filed.values()) list.sort((p, q) => p.depth - q.depth);
  return filed;
}

type Rgb = readonly [number, number, number];
/** The faces and the top line of each kind, in the hues the top-down view gives them. */
const LOOKS: Record<WallSegment['type'], { face: Rgb; line: Rgb; solid: number }> = {
  wall: { face: [120, 112, 140], line: [226, 220, 240], solid: 0.34 },
  window: { face: [147, 197, 253], line: [205, 230, 255], solid: 0.26 },
  'door-closed': { face: [136, 90, 58], line: [196, 181, 253], solid: 0.9 },
  'door-locked': { face: [136, 90, 58], line: [252, 130, 130], solid: 0.9 },
  'door-open': { face: [136, 90, 58], line: [134, 239, 172], solid: 0.22 },
};

const shade = (colour: Rgb, alpha: number, dark: number) =>
  `rgba(${colour.map((c) => Math.round(c * (1 - dark * 0.75))).join(', ')}, ${alpha})`;

function drawPiece(ctx: Ctx, piece: Piece, view: IsoView, zoom: number, pointed: boolean): void {
  const { wall, a, b, height, dark } = piece;
  const look = LOOKS[wall.type];
  const door = isDoor(wall);
  const up = view.gridSize * (door ? DOOR_CELLS : WALL_CELLS);
  const p = projectPoint(a.x, a.y, height, view);
  const q = projectPoint(b.x, b.y, height, view);
  const lift = (point: Point, by = up): Point => ({ x: point.x, y: point.y - by });
  const shape = (points: readonly Point[]) => {
    ctx.beginPath();
    points.forEach((at, i) => (i ? ctx.lineTo(at.x, at.y) : ctx.moveTo(at.x, at.y)));
    ctx.closePath();
  };
  const line = (from: Point, to: Point, colour: string, width: number) => {
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(width * view.gridSize, 1.2 / zoom);
    ctx.stroke();
  };

  shape([p, q, lift(q), lift(p)]);
  ctx.fillStyle = shade(look.face, look.solid, dark);
  ctx.fill();
  if (door && wall.type !== 'door-open') {
    // Two rails across the planks.
    for (const share of [0.28, 0.72])
      line(lift(p, up * share), lift(q, up * share), shade([84, 54, 38], 0.9, dark), 0.035);
  }
  line(p, q, shade([40, 30, 50], 0.45, dark), 0.02);
  line(
    lift(p),
    lift(q),
    shade(look.line, pointed ? 1 : door ? 0.95 : 0.8, dark),
    pointed ? 0.07 : 0.04
  );
}

/** What belongs to a door as a whole: its two posts, and its leaf or its lock. */
function drawDoorMark(ctx: Ctx, piece: Piece, view: IsoView, zoom: number, pointed: boolean): void {
  const { wall, height, dark } = piece;
  const { gridSize, rows } = view;
  const at = (x: number, y: number, lift = 0): Point => {
    const p = projectPoint(x / gridSize, rows - y / gridSize, height, view);
    return { x: p.x, y: p.y - lift * gridSize };
  };
  const look = LOOKS[wall.type];
  ctx.lineCap = 'round';
  for (const [x, y] of [
    [wall.x1, wall.y1],
    [wall.x2, wall.y2],
  ]) {
    ctx.beginPath();
    const foot = at(x, y);
    const top = at(x, y, DOOR_CELLS + 0.06);
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(top.x, top.y);
    ctx.strokeStyle = shade([72, 46, 34], 0.95, dark);
    ctx.lineWidth = gridSize * 0.075;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  if (wall.type === 'door-open') {
    // The leaf, swung a quarter turn about its first post.
    const ex = wall.x1 + (wall.y2 - wall.y1) * 0.8;
    const ey = wall.y1 - (wall.x2 - wall.x1) * 0.8;
    const corners = [
      at(wall.x1, wall.y1),
      at(ex, ey),
      at(ex, ey, DOOR_CELLS),
      at(wall.x1, wall.y1, DOOR_CELLS),
    ];
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = shade(look.face, 0.8, dark);
    ctx.fill();
    ctx.strokeStyle = shade(look.line, pointed ? 1 : 0.85, dark);
    ctx.lineWidth = Math.max(gridSize * 0.03, 1 / zoom);
    ctx.stroke();
    return;
  }
  const knob = at(
    wall.x1 + (wall.x2 - wall.x1) * (wall.type === 'door-locked' ? 0.5 : 0.8),
    wall.y1 + (wall.y2 - wall.y1) * (wall.type === 'door-locked' ? 0.5 : 0.8),
    DOOR_CELLS * 0.5
  );
  ctx.beginPath();
  ctx.arc(knob.x, knob.y, gridSize * (wall.type === 'door-locked' ? 0.1 : 0.05), 0, Math.PI * 2);
  ctx.fillStyle =
    wall.type === 'door-locked' ? 'rgb(220, 70, 66)' : shade([235, 200, 120], 1, dark);
  ctx.fill();
}

// ── Walls that hide something ─────────────────────────────────────────────

/** Something a wall must not hide: where its foot is, and how far up it is looked for. */
export interface Shown {
  readonly cell: Cell;
  readonly size: { readonly width: number; readonly height: number };
  /** A body as tall as a creature, or only the ground there. */
  readonly body: boolean;
  /** Where it stands in iso pixels, when that is not the middle of its squares. */
  readonly foot?: Point;
}

/** How far before a thing a wall can stand and still hide it, in squares. */
const HIDES_FROM = 5;

/** A wall stands before a foot when the foot is on its farther side. */
function before(piece: Piece, foot: Point, view: IsoView): number {
  const p = projectPoint(piece.a.x, piece.a.y, piece.height, view);
  const q = projectPoint(piece.b.x, piece.b.y, piece.height, view);
  const [l, r] = p.x <= q.x ? [p, q] : [q, p];
  if (foot.x < l.x || foot.x > r.x) return NaN;
  const share = r.x - l.x < 1e-6 ? 1 : (foot.x - l.x) / (r.x - l.x);
  return l.y + (r.y - l.y) * share;
}

/**
 * The pieces to cut low for what they would hide: creatures, doors, and the
 * squares being pointed at.
 */
export function loweredPieces(
  pieces: WallPieces,
  shown: readonly Shown[],
  view: IsoView,
  heights: HeightGrid | null
): Set<Piece> {
  const lowered = new Set<Piece>();
  const tall = (piece: Piece) =>
    piece.solid && (piece.solid.stand === 'full' || piece.solid.stand === 'half')
      ? WALL_TALL[piece.solid.stand] * RISE * view.gridSize
      : 0;
  const origin = toBoard(0.5, 0.5, view);
  const [du, dv] = [toBoard(1.5, 0.5, view), toBoard(0.5, 1.5, view)];
  const [xu, xv, yu, yv] = [du.u - origin.u, du.v - origin.v, dv.u - origin.u, dv.v - origin.v];
  const lower = (item: Piece | Extra, foot: Point, up: readonly number[], wide: number) => {
    if (isExtra(item) || lowered.has(item)) return;
    const h = tall(item);
    if (h === 0) return;
    for (const side of [-wide, wide]) {
      const line = before(item, { x: foot.x + side, y: foot.y }, view);
      if (Number.isNaN(line) || line <= foot.y + 1) continue;
      if (up.some((by) => foot.y - by >= line - h && foot.y - by <= line)) {
        lowered.add(item);
        return;
      }
    }
  };
  for (const { cell, size, body, foot: own } of shown) {
    const foot = own ?? footprintCentre(cell, size, heightAt(heights, cell.x, cell.y), view);
    const scale = view.gridSize * Math.max(size.width, size.height);
    const up = body ? [0.1, 0.6, 1.1].map((share) => share * scale) : [0];
    const wide = own ? 0 : scale * (body ? 0.3 : 0.2);
    const more = Math.max(size.width, size.height) - 1;
    for (let i = -more; i <= HIDES_FROM + more; i++) {
      for (let j = -more; j <= HIDES_FROM + more; j++) {
        // i squares to the right and j to the left, towards the viewer, back in map cells.
        const x = cell.x + i * xu + j * xv;
        const y = cell.y + i * yu + j * yv;
        const list = pieces.get(`${x},${y}`);
        if (list) for (const item of list) lower(item, foot, up, wide);
      }
    }
  }
  return lowered;
}

const doorsOf = new WeakMap<WallPieces, readonly Shown[]>();
/** The doors on the board as things no wall may hide. */
export function doorsToShow(pieces: WallPieces): readonly Shown[] {
  const kept = doorsOf.get(pieces);
  if (kept) return kept;
  const doors: Shown[] = [];
  doorsOf.set(pieces, doors);
  const size = { width: 1, height: 1 };
  for (const [key, list] of pieces) {
    for (const item of list) {
      if (isExtra(item) || !item.solid || !isDoor(item.wall)) continue;
      const [x, y] = key.split(',').map(Number);
      doors.push({ cell: { x, y }, size, body: true, foot: item.solid.foot });
    }
  }
  return doors;
}

export interface WallPainter {
  /** Whether any piece is drawn with a square, on the canvas or off it. */
  holds(key: string): boolean;
  /** Pieces that stand behind what is on a square, or in front of it. */
  draw(key: string, inFront: boolean): void;
  /** Call when all are drawn: some may have been left out for want of time. */
  finish(): void;
}

export function paintWalls(
  ctx: Ctx,
  pieces: WallPieces,
  view: IsoView,
  zoom: number,
  pointedId: string | null | undefined,
  /** What no wall may hide now, and the heights it stands at. */
  shown?: { readonly things: readonly Shown[]; readonly heights: HeightGrid | null } | null,
  /** Called when some were drawn at another size, or not yet; without it, all are drawn however long it takes. */
  onUnfinished?: () => void
): WallPainter {
  const lowered = shown
    ? loweredPieces(pieces, shown.things, view, shown.heights)
    : new Set<Piece>();
  const frame: ArtFrame = onUnfinished ? startFrame() : unhurried();
  const standOf = (piece: Piece): WallStand => (lowered.has(piece) ? 'cut' : piece.solid!.stand);
  const pixels = view.gridSize * zoom;
  const put = (look: WallArtLook, foot: Point, dark: number) => {
    const picture = wallPicture(look, pixels, frame);
    if (!picture) return;
    const { canvas, footX, footY, level } = shadedPicture(picture, Math.min(dark, DARKEST));
    const scale = view.gridSize / level;
    ctx.drawImage(
      canvas,
      foot.x - footX * scale,
      foot.y - footY * scale,
      canvas.width * scale,
      canvas.height * scale
    );
  };
  const drawExtra = ({ part, of, foot, du, dv, dark }: Extra) => {
    // A post is as tall as the tallest wall that comes to it.
    const tallest = of.reduce((p, q) => (WALL_TALL[standOf(q)] > WALL_TALL[standOf(p)] ? q : p));
    const { material } = tallest.solid!;
    put({ part, material, stand: standOf(tallest), du, dv, variant: 0, ends: true }, foot, dark);
  };
  const drawSolid = (piece: Piece, solid: Solid, pointed: boolean) => {
    const stand = standOf(piece);
    const { material, du, dv, foot, variant, next, closed, posts } = solid;
    const { type } = piece.wall;
    const door = isDoor(piece.wall);
    put(
      {
        part: type,
        material,
        stand,
        du,
        dv,
        variant: door ? 0 : variant,
        ends: !closed && !(next?.solid && WALL_TALL[standOf(next)] >= WALL_TALL[stand]),
        ...(door ? { posts } : {}),
      },
      foot,
      piece.dark
    );
    if (!pointed) return;
    const up = (DOOR_TALL[stand] + 0.06) * RISE * view.gridSize;
    const p = projectPoint(piece.a.x, piece.a.y, piece.height, view);
    const q = projectPoint(piece.b.x, piece.b.y, piece.height, view);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.lineTo(q.x, q.y - up);
    ctx.lineTo(p.x, p.y - up);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(30, 20, 40, 0.6)';
    ctx.lineWidth = 5 / zoom;
    ctx.stroke();
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 2.5 / zoom;
    ctx.stroke();
  };
  return {
    holds: (key) => pieces.has(key),
    draw(key, inFront) {
      const list = pieces.get(key);
      if (!list) return;
      for (const item of list) {
        if (item.inFront !== inFront) continue;
        if (isExtra(item)) {
          drawExtra(item);
          continue;
        }
        const pointed = item.wall.id === pointedId;
        if (item.solid) {
          drawSolid(item, item.solid, pointed);
          continue;
        }
        drawPiece(ctx, item, view, zoom, pointed);
        if (item.middle && isDoor(item.wall)) drawDoorMark(ctx, item, view, zoom, pointed);
      }
    },
    finish() {
      if (frame.unfinished) onUnfinished?.();
    },
  };
}

function distanceTo(at: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length));
  return Math.hypot(at.x - (a.x + dx * t), at.y - (a.y + dy * t));
}

/**
 * The door shown at an iso pixel, nearest the viewer first: on its panel, or
 * within `slop` pixels of its foot. Only among the doors given, as they stand
 * in `pieces`.
 */
export function pickDoor(
  at: Point,
  doors: readonly WallSegment[],
  view: IsoView,
  pieces: WallPieces,
  slop: number
): WallSegment | null {
  const offered = new Map(doors.map((door) => [door.id, door]));
  let found: WallSegment | null = null;
  let foundDepth = -Infinity;
  if (offered.size === 0) return null;
  for (const list of pieces.values()) {
    for (const item of list) {
      if (isExtra(item) || !isDoor(item.wall) || item.depth <= foundDepth) continue;
      const door = offered.get(item.wall.id);
      if (!door) continue;
      const up = view.gridSize * (item.solid ? DOOR_TALL[item.solid.stand] * RISE : DOOR_CELLS);
      const p = projectPoint(item.a.x, item.a.y, item.height, view);
      const q = projectPoint(item.b.x, item.b.y, item.height, view);
      const [l, r] = p.x <= q.x ? [p, q] : [q, p];
      const share = r.x === l.x ? 0 : (at.x - l.x) / (r.x - l.x);
      const foot = l.y + (r.y - l.y) * share;
      const onPanel = share >= 0 && share <= 1 && at.y <= foot && at.y >= foot - up;
      if (!onPanel && distanceTo(at, p, q) > slop) continue;
      found = door;
      foundDepth = item.depth;
    }
  }
  return found;
}
