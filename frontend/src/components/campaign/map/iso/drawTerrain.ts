// ============================================
// Drawing a built scene in the tactical view
//
// drawIsoScene asks for a painter at the start of a frame. The painter first
// lays down all the ground at height 0, a block of squares at a time, with
// the grid, the shadows and the small growth on it: nothing at that height
// can hide anything, so its order does not matter, and a flat board costs a
// few dozen pictures instead of thousands. Raised tiles and scenery are then
// drawn cell by cell in the scene's own order, farthest first.
// ============================================

import { GROUNDS, type MapScene, type SceneProp } from '@/utils/mapScene';
import { hash, clear } from './artColour';
import { PictureCache, pictureFor, startFrame, unhurried, type ArtFrame } from './artCache';
import {
  atBeat,
  drawPropShadow,
  drawPropStrip,
  FADED,
  besideFront,
  hidesFigure,
  placeProps,
  propPicture,
  standOf,
  stripsOf,
  type Figure,
  type PlacedProp,
  type PropPicture,
  type PropStrip,
} from './drawProps';
import {
  BLEED,
  BLOCK,
  blockSignature,
  drawGroundBlock,
  GROUND_COLOURS,
  GROUND_LEVELS,
  LIP_HEIGHT,
  lipPicture,
  makeCanvas,
  SIDE,
  SIDE_OF,
  sidePicture,
  TUFT,
  tuftPicture,
  type GroundAt,
} from './groundArt';
import { heightAt, type HeightGrid } from './heightGrid';
import {
  cellDiamond,
  isoMetrics,
  projectPoint,
  toBoard,
  type Cell,
  type Diamond,
  type IsoView,
  type Point,
  type QuarterTurn,
} from './projection';
import type { SightPainter } from './drawSight';

type Ctx = CanvasRenderingContext2D;

/** What the tactical view is given of a built scene. */
export interface BuiltScene {
  readonly scene: MapScene;
  /** A piece being placed or moved, drawn see-through. */
  readonly ghost?: SceneProp | null;
  /** The piece the DM has chosen. */
  readonly chosen?: string | null;
  /** Mark the squares scenery makes impassable, as painted ones are. */
  readonly showHeld?: boolean;
  /** Where in its round what burns and hangs is, in ticks (sceneMotion.ts); absent, it is still. */
  readonly beat?: number;
  /** Pieces that are not drawn: houses whose roof is off, and what stands in a room under one that is on. */
  readonly hidden?: ReadonlySet<string>;
  /** Pieces drawn whole although some of their squares are unknown (solidInSight). */
  readonly whole?: ReadonlySet<string>;
  /** Called when this frame used stand-ins and another should be drawn. */
  readonly onUnfinished?: () => void;
}

/** How deep the edge of the board is drawn, in height steps. */
const RIM = 2;
const GRID = 'rgba(46, 34, 56, 0.17)';

/** Growth low enough to be a part of the ground it stands on. */
const FLAT_KINDS: ReadonlySet<string> = new Set(['flowers', 'tallGrass']);

const blocks = new PictureCache<HTMLCanvasElement>(
  (canvas) => canvas.width * canvas.height,
  36_000_000
);
/** What stands where, kept while the scene, the heights and the camera turn stay the same. */
const placedFor = new WeakMap<
  MapScene,
  { heights: HeightGrid | null; view: IsoView; placed: PlacedProp[] }
>();
const signatures = new WeakMap<MapScene, Map<string, string>>();

let shadeStrip: HTMLCanvasElement | null = null;
/** From clear at the top to dark at the bottom. */
function footOfSide(): HTMLCanvasElement {
  if (shadeStrip) return shadeStrip;
  shadeStrip = makeCanvas(4, 32);
  const ctx = shadeStrip.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 32);
  g.addColorStop(0, 'rgba(34, 22, 54, 0)');
  g.addColorStop(1, 'rgba(34, 22, 54, 0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 32);
  return shadeStrip;
}

/** One step towards the viewer, to the right and to the left, in map cells. */
export function frontSteps(rotation: QuarterTurn): { right: Cell; left: Cell } {
  return (
    [
      { right: { x: 1, y: 0 }, left: { x: 0, y: -1 } },
      { right: { x: 0, y: 1 }, left: { x: 1, y: 0 } },
      { right: { x: -1, y: 0 }, left: { x: 0, y: 1 } },
      { right: { x: 0, y: -1 }, left: { x: -1, y: 0 } },
    ] as const
  )[rotation];
}

export function placedProps(
  scene: MapScene,
  heights: HeightGrid | null,
  view: IsoView
): PlacedProp[] {
  const kept = placedFor.get(scene);
  if (
    kept &&
    kept.heights === heights &&
    kept.view.rotation === view.rotation &&
    kept.view.gridSize === view.gridSize &&
    kept.view.cols === view.cols &&
    kept.view.rows === view.rows
  )
    return kept.placed;
  const placed = placeProps(scene.props, heights, view);
  placedFor.set(scene, { heights, view, placed });
  return placed;
}

/** The ground at a square, rows counted from the top; past the edge, as at the edge. */
function groundReader(scene: MapScene): GroundAt {
  const { cols, rows, ground } = scene;
  return (x, down) => {
    const cx = Math.max(0, Math.min(cols - 1, x));
    const cd = Math.max(0, Math.min(rows - 1, down));
    return ground[(rows - 1 - cd) * cols + cx];
  };
}

/** One block of a scene's ground, drawn or remembered. */
function groundBlock(
  scene: MapScene,
  at: GroundAt,
  bx: number,
  by: number,
  level: number,
  overPicture: boolean,
  frame: ArtFrame
): { canvas: HTMLCanvasElement; level: number } | null {
  let known = signatures.get(scene);
  if (!known) signatures.set(scene, (known = new Map()));
  const name = `${bx},${by}`;
  let signature = known.get(name);
  if (signature === undefined) known.set(name, (signature = blockSignature(bx, by, at)));
  const key = (l: number) => `${l}:${name}:${overPicture ? 1 : 0}:${signature}`;
  const keys = [level, ...[...GROUND_LEVELS].reverse().filter((l) => l !== level)].map(key);
  const canvas = pictureFor(blocks, keys, frame, () =>
    drawGroundBlock(bx, by, at, level, overPicture)
  );
  if (!canvas) return null;
  return { canvas, level: (canvas.width - BLEED * 2) / BLOCK };
}

/** The picture of a scene seen from above, `level` pixels to a square, without scenery. */
export function drawGroundFromAbove(
  ctx: Ctx,
  scene: MapScene,
  level: number,
  overPicture: boolean
): void {
  const at = groundReader(scene);
  const frame = unhurried();
  for (let by = 0; by * BLOCK < scene.rows; by++) {
    for (let bx = 0; bx * BLOCK < scene.cols; bx++) {
      const block = groundBlock(scene, at, bx, by, level, overPicture, frame);
      if (block)
        ctx.drawImage(block.canvas, bx * BLOCK * level - BLEED, by * BLOCK * level - BLEED);
    }
  }
}

function trace(ctx: Ctx, points: readonly Point[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

const between = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export interface ScenePainter {
  /** Draw a cell's tile, unless it was laid down with the flat ground. */
  tile(cell: Cell, height: number, diamond: Diamond): void;
  /** Whether scenery is drawn after this cell, on the canvas or off it. */
  holds(key: string): boolean;
  /** Whether the cell is impassable because of scenery, which shows it by itself. */
  closedByScenery(cell: Cell): boolean;
  /** Draw the scenery that goes with a cell. */
  props(key: string): void;
  finish(): void;
}

export function paintBuiltScene(
  ctx: Ctx,
  built: BuiltScene,
  board: {
    readonly view: IsoView;
    readonly heights: HeightGrid | null;
    readonly hasPicture: boolean;
    readonly showGrid: boolean;
    readonly figures: readonly {
      readonly cell: Cell;
      readonly size: { width: number; height: number };
    }[];
    /** What of it this viewer may see, or null for everything. */
    readonly dim?: SightPainter | null;
  },
  camera: { readonly zoom: number; readonly pan: Point },
  canvas: { width: number; height: number },
  /** Lay the map's picture over the top of a cell. */
  pictureTop: (cell: Cell, height: number) => void
): ScenePainter {
  const { view, heights, hasPicture, showGrid, dim } = board;
  const { scene } = built;
  const { halfW, halfH, stepH } = isoMetrics(view.gridSize);
  const frame = startFrame();
  const at = groundReader(scene);
  const pixels = view.gridSize * camera.zoom;
  const level =
    GROUND_LEVELS.find((l) => l >= pixels * 0.9) ?? GROUND_LEVELS[GROUND_LEVELS.length - 1];
  const front = frontSteps(view.rotation);
  const groundOf = (cell: Cell) => GROUNDS[scene.ground[cell.y * scene.cols + cell.x]] ?? 'none';
  const inside = (cell: Cell) =>
    cell.x >= 0 && cell.y >= 0 && cell.x < view.cols && cell.y < view.rows;
  const step = (cell: Cell, by: Cell, sign: 1 | -1 = 1): Cell => ({
    x: cell.x + by.x * sign,
    y: cell.y + by.y * sign,
  });

  const seen = (left: number, top: number, right: number, bottom: number) =>
    right * camera.zoom + camera.pan.x >= 0 &&
    left * camera.zoom + camera.pan.x <= canvas.width &&
    bottom * camera.zoom + camera.pan.y >= 0 &&
    top * camera.zoom + camera.pan.y <= canvas.height;
  const seenCell = (d: Diamond) =>
    seen(d.left.x, d.top.y - stepH, d.right.x, d.bottom.y + stepH * RIM);

  ctx.imageSmoothingEnabled = true;
  // Pictures come in sizes near the one on screen, so the quick way is enough.
  ctx.imageSmoothingQuality = 'low';

  // Steps of the picture's axes on the board: along x, and down the rows.
  const corner = projectPoint(0, view.rows, 0, view);
  const alongX = projectPoint(1, view.rows, 0, view);
  const alongDown = projectPoint(0, view.rows - 1, 0, view);
  const ex = { x: alongX.x - corner.x, y: alongX.y - corner.y };
  const ed = { x: alongDown.x - corner.x, y: alongDown.y - corner.y };

  // ── The two faces of a tile that look towards the viewer ─────────────────
  const face = (
    cell: Cell,
    a: Point,
    b: Point,
    side: 'left' | 'right',
    top: number,
    bottom: number
  ) => {
    const ground = groundOf(cell);
    // A stream runs off the edge of the board over its bed, not over a cliff.
    const kind = ground === 'water' && top === 0 ? 'earth' : SIDE_OF[ground];
    const deep = SIDE.steps * stepH;
    const pick = Math.floor(hash(cell.x, cell.y, side === 'left' ? 1 : 2) * 4);
    ctx.save();
    ctx.transform(
      (b.x - a.x) / SIDE.width,
      (b.y - a.y) / SIDE.width,
      0,
      deep / SIDE.height,
      a.x,
      a.y
    );
    const perStep = SIDE.height / SIDE.steps;
    // Courses are counted from the ground up, so they line up between tiles.
    let upper = top;
    while (upper > bottom) {
      const lower = Math.max(bottom, Math.ceil(upper / SIDE.steps - 1) * SIDE.steps);
      const band = Math.ceil(upper / SIDE.steps - 1);
      const from = ((band + 1) * SIDE.steps - upper) * perStep;
      const tall = (upper - lower) * perStep;
      ctx.drawImage(
        sidePicture(kind, side, pick + band + 8),
        0,
        from,
        SIDE.width,
        tall,
        -0.6,
        (top - upper) * perStep,
        SIDE.width + 1.2,
        tall + 0.8
      );
      upper = lower;
    }
    const lip = pixels < 14 ? null : lipPicture(ground, side, pick);
    if (lip) {
      const show = Math.min(LIP_HEIGHT, (top - bottom) * perStep);
      ctx.drawImage(lip, 0, 0, SIDE.width, show, -0.6, -0.5, SIDE.width + 1.2, show);
    }
    ctx.restore();
    // Shade where it meets the ground below.
    const drop = (top - bottom) * stepH;
    const shade = Math.min(drop, stepH * 1.6);
    ctx.save();
    ctx.transform(
      1,
      (b.y - a.y) / (b.x - a.x),
      0,
      1,
      0,
      a.y - (a.x * (b.y - a.y)) / (b.x - a.x) - a.y
    );
    ctx.drawImage(footOfSide(), a.x, a.y + drop - shade, b.x - a.x, shade);
    ctx.restore();
  };

  const sides = (cell: Cell, height: number, d: Diamond) => {
    const below = (by: Cell) => {
      const next = step(cell, by);
      return inside(next) ? heightAt(heights, next.x, next.y) : -RIM;
    };
    const left = below(front.left);
    const right = below(front.right);
    if (left < height) face(cell, d.left, d.bottom, 'left', height, left);
    if (right < height) face(cell, d.bottom, d.right, 'right', height, right);
  };

  /** Soft shade on a cell at the foot of a taller one behind it. */
  const footShade = (cell: Cell, height: number, d: Diamond) => {
    for (const [by, a, b, c, e, strong] of [
      [front.right, d.left, d.top, d.bottom, d.right, 0.115],
      [front.left, d.top, d.right, d.left, d.bottom, 0.07],
    ] as const) {
      const behind = step(cell, by, -1);
      if (!inside(behind) || heightAt(heights, behind.x, behind.y) <= height) continue;
      for (const reach of [0.42, 0.26, 0.12]) {
        trace(ctx, [a, b, between(b, e, reach), between(a, c, reach)]);
        ctx.fillStyle = `rgba(34, 22, 54, ${strong})`;
        ctx.fill();
      }
    }
  };

  const tufted = pixels >= 22;
  const covered = new Set<number>();
  if (tufted) {
    for (const prop of placedProps(scene, heights, view)) {
      const { kind } = prop.prop;
      if (kind === 'bridge' || kind.startsWith('house') || kind === 'tower' || kind === 'stairs')
        for (let y = prop.prop.y; y < prop.prop.y + 5; y++)
          for (let x = prop.prop.x; x < prop.prop.x + 5; x++) covered.add(y * scene.cols + x);
    }
  }
  const growth = (cell: Cell, d: Diamond) => {
    if (!tufted || covered.has(cell.y * scene.cols + cell.x)) return;
    const ground = groundOf(cell);
    const often =
      ground === 'grass'
        ? 0.42
        : ground === 'dirt' || ground === 'sand'
          ? 0.16
          : ground === 'snow'
            ? 0.1
            : 0;
    if (often === 0 || hash(cell.x, cell.y, 31) > often) return;
    const picture = tuftPicture(ground, Math.floor(hash(cell.x, cell.y, 32) * 4));
    if (!picture) return;
    const a = 0.2 + hash(cell.x, cell.y, 33) * 0.6;
    const b = 0.2 + hash(cell.x, cell.y, 34) * 0.6;
    const p = between(between(d.left, d.top, a), between(d.bottom, d.right, a), b);
    const k = (view.gridSize / 92) * (0.8 + hash(cell.x, cell.y, 35) * 0.4);
    ctx.drawImage(
      picture,
      p.x - (TUFT.width / 2) * k,
      p.y - TUFT.foot * k,
      TUFT.width * k,
      TUFT.height * k
    );
  };

  const plainTop = (cell: Cell, height: number) => {
    const ground = groundOf(cell);
    if (ground === 'none' && hasPicture) return;
    const d = cellDiamond(cell, height, view);
    trace(ctx, [d.top, d.right, d.bottom, d.left]);
    ctx.fillStyle = GROUND_COLOURS[ground];
    ctx.fill();
  };

  // ── Everything at height 0 ───────────────────────────────────────────────
  const flat = (cell: Cell) => heightAt(heights, cell.x, cell.y) === 0;
  for (let by = 0; by * BLOCK < view.rows; by++) {
    for (let bx = 0; bx * BLOCK < view.cols; bx++) {
      const x1 = Math.min(view.cols, (bx + 1) * BLOCK);
      const d1 = Math.min(view.rows, (by + 1) * BLOCK);
      const corners = [
        [bx * BLOCK, by * BLOCK],
        [x1, by * BLOCK],
        [x1, d1],
        [bx * BLOCK, d1],
      ].map(([x, down]) => projectPoint(x, view.rows - down, 0, view));
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      if (!seen(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) continue;
      if (dim && !dim.knowsAny(bx * BLOCK, view.rows - d1, x1, view.rows - by * BLOCK)) continue;
      if (hasPicture) {
        for (let down = by * BLOCK; down < d1; down++) {
          for (let x = bx * BLOCK; x < x1; x++) {
            const cell = { x, y: view.rows - 1 - down };
            if (groundOf(cell) === 'none' && flat(cell) && (!dim || dim.known(cell)))
              pictureTop(cell, 0);
          }
        }
      }
      const block = groundBlock(scene, at, bx, by, level, hasPicture, frame);
      if (!block) {
        // Plain colours until the block is drawn.
        for (let down = by * BLOCK; down < d1; down++)
          for (let x = bx * BLOCK; x < x1; x++) plainTop({ x, y: view.rows - 1 - down }, 0);
        continue;
      }
      const l = block.level;
      // Without the margin where the block ends at the edge of the board.
      const sx = bx === 0 ? BLEED : 0;
      const sy = by === 0 ? BLEED : 0;
      const sw = x1 === view.cols ? BLEED + (x1 - bx * BLOCK) * l - sx : block.canvas.width - sx;
      const sh = d1 === view.rows ? BLEED + (d1 - by * BLOCK) * l - sy : block.canvas.height - sy;
      const x0 = bx * BLOCK + (sx - BLEED) / l;
      const y0 = by * BLOCK + (sy - BLEED) / l;
      ctx.save();
      ctx.transform(
        ex.x / l,
        ex.y / l,
        ed.x / l,
        ed.y / l,
        corner.x + ex.x * x0 + ed.x * y0,
        corner.y + ex.y * x0 + ed.y * y0
      );
      ctx.drawImage(block.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.restore();
    }
  }

  const line = 1 / camera.zoom;
  if (showGrid) {
    ctx.beginPath();
    // The lines round the board would show past the edge of what is hidden.
    const rim = dim ? 1 : 0;
    for (let x = rim; x <= view.cols - rim; x++) {
      const p = projectPoint(x, 0, 0, view);
      const q = projectPoint(x, view.rows, 0, view);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    for (let y = rim; y <= view.rows - rim; y++) {
      const p = projectPoint(0, y, 0, view);
      const q = projectPoint(view.cols, y, 0, view);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.strokeStyle = GRID;
    ctx.lineWidth = line;
    ctx.stroke();
  }

  const standing = placedProps(scene, heights, view);
  const placed = built.hidden?.size
    ? standing.filter(({ prop }) => !built.hidden!.has(prop.id))
    : standing;
  const shadowOf = (entry: PlacedProp) =>
    drawPropShadow(ctx, entry.look, entry.foot, view.gridSize * (entry.prop.scale ?? 1));

  for (let y = 0; y < view.rows; y++) {
    for (let x = 0; x < view.cols; x++) {
      const cell = { x, y };
      if (!flat(cell) || (dim && !dim.known(cell))) continue;
      const atEdge = !inside(step(cell, front.left)) || !inside(step(cell, front.right));
      if (!heights && !atEdge && !tufted) continue;
      const d = cellDiamond(cell, 0, view);
      if (!seenCell(d)) continue;
      if (atEdge) sides(cell, 0, d);
      if (heights) footShade(cell, 0, d);
    }
  }
  for (const entry of placed) if (entry.height === 0) shadowOf(entry);
  if (tufted) {
    // Farthest first, so nearer tufts stand before farther ones.
    const cells: { cell: Cell; depth: number }[] = [];
    for (let y = 0; y < view.rows; y++) {
      for (let x = 0; x < view.cols; x++) {
        const cell = { x, y };
        if (hash(x, y, 31) > 0.42 || !flat(cell) || (dim && !dim.known(cell))) continue;
        const { u, v } = toBoard(x + 0.5, y + 0.5, view);
        cells.push({ cell, depth: u + v });
      }
    }
    cells.sort((a, b) => a.depth - b.depth);
    for (const { cell } of cells) {
      const d = cellDiamond(cell, 0, view);
      if (seenCell(d)) growth(cell, d);
    }
  }
  // What lies flat where light and dark meet takes the shade of the ground itself.
  const flatly = new Set<PlacedProp>();
  if (dim) {
    for (const entry of placed) {
      const { prop, look, foot, height } = entry;
      if (!FLAT_KINDS.has(prop.kind) || height !== 0 || !dim.mixed(prop) || !dim.known(prop))
        continue;
      const picture = propPicture(look, pixels * (prop.scale ?? 1), frame);
      if (!picture) continue;
      const scale = ((prop.scale ?? 1) * view.gridSize) / picture.level;
      flatly.add(entry);
      ctx.drawImage(
        picture.canvas,
        foot.x - picture.footX * scale,
        foot.y - picture.footY * scale,
        picture.canvas.width * scale,
        picture.canvas.height * scale
      );
    }
  }
  dim?.ground();

  // ── When each piece of scenery is drawn ──────────────────────────────────
  const figures: Figure[] = board.figures.map((figure) => {
    let height = 0;
    for (let y = 0; y < figure.size.height; y++) {
      for (let x = 0; x < figure.size.width; x++)
        height = Math.max(height, heightAt(heights, figure.cell.x + x, figure.cell.y + y));
    }
    return { cell: figure.cell, size: figure.size, height };
  });
  const stands = figures.map((figure) => standOf(figure.cell, figure.size, view));
  const after = new Map<string, PropStrip[]>();
  const alphas = new Map<PlacedProp, number>();
  const pictures = new Map<PlacedProp, PropPicture>();
  const cellAt = (u: number, v: number): string => {
    // The turned square back in map cells.
    const origin = toBoard(0.5, 0.5, view);
    const du = u + 0.5 - origin.u;
    const dv = v + 0.5 - origin.v;
    return `${front.right.x * du + front.left.x * dv},${front.right.y * du + front.left.y * dv}`;
  };
  const ghosts = built.ghost ? placeProps([built.ghost], heights, view) : [];
  for (const entry of [...placed, ...ghosts]) {
    if (flatly.has(entry)) continue;
    const look = atBeat(entry.look, built.beat, entry.prop);
    const picture = propPicture(look, pixels * (entry.prop.scale ?? 1), frame);
    if (!picture) continue;
    const scale = ((entry.prop.scale ?? 1) * view.gridSize) / picture.level;
    const left = entry.foot.x - picture.footX * scale;
    const top = entry.foot.y - picture.footY * scale;
    if (!seen(left, top, left + picture.canvas.width * scale, top + picture.canvas.height * scale))
      continue;
    pictures.set(entry, picture);
    const isGhost = ghosts.includes(entry);
    const faded = !isGhost && figures.some((figure) => hidesFigure(entry, picture, figure, view));
    alphas.set(entry, isGhost ? 0.7 : faded ? FADED : 1);
    const { u0, v0, u1, v1 } = entry.stand;
    const wide = u1 - u0 > 1 || v1 - v0 > 1;
    let cut = wide && stands.some((stand) => besideFront(entry.stand, stand));
    if (wide && !cut)
      cut = placed.some((other) => other !== entry && besideFront(entry.stand, other.stand));
    if (wide && !cut && heights) {
      for (let u = u0; u < u1 && !cut; u++) cut = raised(cellAt(u, v1), entry.height);
      for (let v = v0; v < v1 && !cut; v++) cut = raised(cellAt(u1, v), entry.height);
    }
    const whole = isGhost || !dim || dim.whole(entry) || !!built.whole?.has(entry.prop.id);
    if (!isGhost && dim) pictures.set(entry, dim.scenery(entry, picture));
    for (const strip of stripsOf(entry, cut || (wide && !whole))) {
      const key = cellAt(strip.u, strip.v);
      if (!whole && !dim!.known(cellOfKey(key))) continue;
      const list = after.get(key);
      if (list) list.push(strip);
      else after.set(key, [strip]);
    }
  }
  function cellOfKey(key: string): Cell {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
  }
  function raised(key: string, above: number): boolean {
    const { x, y } = cellOfKey(key);
    return heightAt(heights, x, y) > above;
  }

  const held = new Set<number>();
  if (!built.showHeld)
    for (const prop of scene.props) for (const square of prop.holds ?? []) held.add(square);
  const shadowed = new Set<PlacedProp>();

  return {
    tile(cell, height, d) {
      if (height === 0 || (dim && !dim.known(cell))) return;
      if (dim?.black(cell)) {
        dim.tile(cell, height, d);
        return;
      }
      sides(cell, height, d);
      const ground = groundOf(cell);
      if (ground === 'none' && hasPicture) pictureTop(cell, height);
      const down = view.rows - 1 - cell.y;
      const bx = Math.floor(cell.x / BLOCK);
      const by = Math.floor(down / BLOCK);
      const block = groundBlock(scene, at, bx, by, level, hasPicture, frame);
      if (!block) plainTop(cell, height);
      else {
        const l = block.level;
        const o = projectPoint(cell.x, cell.y + 1, height, view);
        ctx.save();
        ctx.transform(ex.x / l, ex.y / l, ed.x / l, ed.y / l, o.x, o.y);
        ctx.drawImage(
          block.canvas,
          BLEED + (cell.x - bx * BLOCK) * l - 0.5,
          BLEED + (down - by * BLOCK) * l - 0.5,
          l + 1,
          l + 1,
          -0.5,
          -0.5,
          l + 1,
          l + 1
        );
        ctx.restore();
      }
      footShade(cell, height, d);
      if (dim) {
        // The darkness covers the top alone: no line may reach past it.
        ctx.save();
        trace(ctx, [d.top, d.right, d.bottom, d.left]);
        ctx.clip();
      }
      if (showGrid) {
        trace(ctx, [d.top, d.right, d.bottom, d.left]);
        ctx.strokeStyle = GRID;
        ctx.lineWidth = line;
        ctx.stroke();
      }
      // A light edge towards the viewer, a dark one against what is behind.
      const lower = (by2: Cell, sign: 1 | -1) => {
        const next = step(cell, by2, sign);
        return !inside(next) || heightAt(heights, next.x, next.y) < height;
      };
      ctx.lineCap = 'round';
      const edge = (a: Point, b: Point, colour: string, width: number) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      };
      const thin = view.gridSize * 0.024;
      if (lower(front.left, 1)) edge(d.left, d.bottom, clear('#fff6d8', 0.42), thin);
      if (lower(front.right, 1)) edge(d.bottom, d.right, clear('#fff6d8', 0.26), thin);
      if (lower(front.right, -1)) edge(d.left, d.top, clear('#2d2338', 0.4), thin);
      if (lower(front.left, -1)) edge(d.top, d.right, clear('#2d2338', 0.4), thin);
      if (dim) ctx.restore();
      growth(cell, d);
      dim?.tile(cell, height, d);
    },
    holds: (key) => after.has(key),
    closedByScenery: (cell) => held.has(cell.y * scene.cols + cell.x),
    props(key) {
      const strips = after.get(key);
      if (!strips) return;
      for (const strip of strips) {
        const { placed: entry } = strip;
        if (entry.height > 0 && !shadowed.has(entry)) {
          shadowed.add(entry);
          shadowOf(entry);
        }
        drawPropStrip(ctx, strip, pictures.get(entry)!, alphas.get(entry) ?? 1, view);
        dim?.flame(entry);
      }
    },
    finish() {
      const chosen = built.ghost ?? scene.props.find((prop) => prop.id === built.chosen);
      if (chosen) {
        const entry = placeProps([chosen], heights, view)[0];
        const { u0, v0, u1, v1 } = entry.stand;
        // The outline of the squares it covers.
        const rx = entry.foot.x;
        const ry = entry.foot.y;
        const w = (u1 - u0) / 2;
        const h = (v1 - v0) / 2;
        const at2 = (u: number, v: number): Point => ({
          x: rx + (u - v) * halfW,
          y: ry + (u + v) * halfH,
        });
        trace(ctx, [at2(-w, -h), at2(w, -h), at2(w, h), at2(-w, h)]);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(30, 20, 40, 0.65)';
        ctx.lineWidth = 5 * line;
        ctx.stroke();
        ctx.strokeStyle = '#ffd95e';
        ctx.lineWidth = 2.5 * line;
        ctx.stroke();
      }
      if (frame.unfinished) built.onUnfinished?.();
    },
  };
}
