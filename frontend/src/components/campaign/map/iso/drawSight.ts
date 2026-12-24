// ============================================
// Darkness, light and fog on the tactical board
//
// sceneSight.ts says what a viewer may be shown; this draws it. The veil is
// a small picture of the whole board, a few samples to a square. It is laid
// over everything at ground level in one go, once that is drawn, and piece by
// piece over raised tiles as they come. What stands on the board (figures,
// scenery) rises over the squares behind it, so it is darkened by the light
// where it stands instead.
//
// Unknown squares are filled whole on top of the veil, so that its soft edge
// falls on the known side and nothing beyond it shows through.
// ============================================

import { propSquares, type SceneProp } from '@/utils/mapScene';
import { drawStandingToken, figureBox, tokenFoot, tokenRadius, type IsoToken } from './drawFigures';
import type { PlacedProp, PropPicture } from './drawProps';
import { makeCanvas } from './groundArt';
import { heightAt, type HeightGrid } from './heightGrid';
import {
  cellDiamond,
  drawOrder,
  isoMetrics,
  projectPoint,
  type Cell,
  type Diamond,
  type IsoView,
  type Point,
  type QuarterTurn,
} from './projection';
import { RISE } from './propPen';
import { cellSight, DARK, SEEN, UNKNOWN, type SceneSight } from './sceneSight';

type Ctx = CanvasRenderingContext2D;

/** How far below the board its edge is drawn, in height steps (as drawTerrain's rim). */
const RIM = 2;
/** Scenery is kept drawn at this many steps of darkness. */
const SHADES = 6;
/** A square darker than this is drawn as plain darkness. */
const BLACK = 0.92;
/** Nor is scenery: a black shape beside lit ground would only puzzle. */
const DARKEST_SCENERY = 0.8;
/** Figures are never darker than this, so a creature that is seen can be made out. */
const DARKEST_FIGURE = 0.5;

const dark = (alpha: number) => `rgba(${DARK[0]}, ${DARK[1]}, ${DARK[2]}, ${alpha})`;

const veils = new WeakMap<SceneSight, HTMLCanvasElement | null>();
function veilPicture(sight: SceneSight): HTMLCanvasElement | null {
  let canvas = veils.get(sight);
  if (canvas === undefined) {
    const { per, data } = sight.veil;
    canvas = makeCanvas(sight.cols * per, sight.rows * per);
    const ctx = canvas.getContext('2d');
    const image = ctx?.createImageData?.(canvas.width, canvas.height);
    if (ctx && image) {
      image.data.set(data);
      ctx.putImageData(image, 0, 0);
    } else canvas = null;
    veils.set(sight, canvas);
  }
  return canvas;
}

/** For a square whose veil is the same all over, its colour, or '' when there is none; null for a mixed one. */
const evens = new WeakMap<SceneSight, (string | null)[]>();
function evenVeil(sight: SceneSight, cell: Cell): string | null {
  let kept = evens.get(sight);
  if (!kept) evens.set(sight, (kept = []));
  const at = cell.y * sight.cols + cell.x;
  let colour = kept[at];
  if (colour === undefined) {
    const { per, data } = sight.veil;
    const row = (sight.rows - 1 - cell.y) * per;
    const first = (row * sight.cols * per + cell.x * per) * 4;
    let even = true;
    for (let j = 0; j < per && even; j++) {
      for (let i = 0; i < per * 4 && even; i++)
        even = Math.abs(data[first + j * sight.cols * per * 4 + i] - data[first + (i % 4)]) <= 4;
    }
    const alpha = data[first + 3];
    colour = kept[at] = !even
      ? null
      : alpha <= 4
        ? ''
        : `rgba(${data[first]}, ${data[first + 1]}, ${data[first + 2]}, ${alpha / 255})`;
  }
  return colour;
}

// ── Scenery in the dark ───────────────────────────────────────────────────

const shaded = new WeakMap<PropPicture, Map<number, PropPicture>>();

/** A picture of scenery as it looks in a given darkness. */
export function shadedPicture(picture: PropPicture, shade: number): PropPicture {
  const step = Math.round(Math.min(1, shade) * SHADES);
  if (step === 0) return picture;
  let kept = shaded.get(picture);
  if (!kept) shaded.set(picture, (kept = new Map()));
  let darker = kept.get(step);
  if (!darker) {
    const canvas = makeCanvas(picture.canvas.width, picture.canvas.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return picture;
    ctx.drawImage(picture.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = dark(step / SHADES);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    darker = { ...picture, canvas };
    kept.set(step, darker);
  }
  return darker;
}

/** Where the flame of a kind of scenery is above the ground, in squares, and how far it shines. */
const FLAMES: Partial<Record<SceneProp['kind'], { up: number; reach: number }>> = {
  lamp: { up: 2.2, reach: 1.5 },
  campfire: { up: 0.35, reach: 1.7 },
  torch: { up: 1.45, reach: 1.5 },
  candle: { up: 0.45, reach: 0.8 },
};

let halo: HTMLCanvasElement | null = null;
function haloPicture(): HTMLCanvasElement {
  if (halo) return halo;
  halo = makeCanvas(128, 128);
  const ctx = halo.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255, 216, 140, 0.62)');
  g.addColorStop(0.18, 'rgba(255, 190, 100, 0.36)');
  g.addColorStop(0.5, 'rgba(255, 160, 70, 0.12)');
  g.addColorStop(1, 'rgba(255, 140, 50, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return halo;
}

// ── The board ─────────────────────────────────────────────────────────────

/** One step towards the viewer, to the right and to the left (frontSteps of drawTerrain.ts). */
export type FrontSteps = (rotation: QuarterTurn) => { right: Cell; left: Cell };

export interface SightPainter {
  known(cell: Cell): boolean;
  /** Whether anything in a block of squares is known; rows counted from the bottom. */
  knowsAny(x0: number, y0: number, x1: number, y1: number): boolean;
  /** Whether a square is lit in part, so that what lies flat on it is best darkened with the ground. */
  mixed(cell: Cell): boolean;
  /** Whether a square is as good as black, so that no line may tell of its height. */
  black(cell: Cell): boolean;
  /** Darken everything at ground level. Called once it is all drawn. */
  ground(): void;
  /** Darken a raised tile that has just been drawn. */
  tile(cell: Cell, height: number, diamond: Diamond): void;
  /** Whether every square a piece stands on is known; if not it is drawn in parts. */
  whole(placed: PlacedProp): boolean;
  /** A piece's picture as it looks where it stands. */
  scenery(placed: PlacedProp, picture: PropPicture): PropPicture;
  /** The glow of a lamp or a fire at night, over the piece just drawn. */
  flame(placed: PlacedProp): void;
  token(token: IsoToken): void;
}

/** The squares along the four edges of a board, each once. */
function rimCells(cols: number, rows: number): Cell[] {
  const cells: Cell[] = [];
  for (let y = 0; y < rows; y++) {
    const whole = y === 0 || y === rows - 1;
    for (let x = 0; x < cols; x += whole ? 1 : Math.max(1, cols - 1)) cells.push({ x, y });
  }
  return cells;
}

export function paintSight(
  ctx: Ctx,
  sight: SceneSight,
  board: { readonly view: IsoView; readonly heights: HeightGrid | null },
  camera: { readonly zoom: number; readonly pan: Point },
  frontSteps: FrontSteps
): SightPainter {
  const { view, heights } = board;
  const { stepH } = isoMetrics(view.gridSize);
  const { per } = sight.veil;
  const veil = veilPicture(sight);
  const front = frontSteps(view.rotation);
  const corner = projectPoint(0, view.rows, 0, view);
  const alongX = projectPoint(1, view.rows, 0, view);
  const alongDown = projectPoint(0, view.rows - 1, 0, view);
  const ex = { x: alongX.x - corner.x, y: alongX.y - corner.y };
  const ed = { x: alongDown.x - corner.x, y: alongDown.y - corner.y };

  const at = (cell: Cell) => cellSight(sight, cell);
  const shadeAt = (cell: Cell) => sight.shade[cell.y * sight.cols + cell.x] ?? 0;
  const inside = (cell: Cell) =>
    cell.x >= 0 && cell.y >= 0 && cell.x < view.cols && cell.y < view.rows;

  const quad = (points: readonly Point[]) => {
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  /** Trace the parts of a tile's two near faces that show over the tiles before it. */
  const faces = (cell: Cell, height: number, d: Diamond, only?: 'left' | 'right') => {
    for (const [side, a, b] of [
      ['left', d.left, d.bottom],
      ['right', d.bottom, d.right],
    ] as const) {
      if (only && only !== side) continue;
      const step = front[side];
      const next = { x: cell.x + step.x, y: cell.y + step.y };
      const drop = (height - (inside(next) ? heightAt(heights, next.x, next.y) : -RIM)) * stepH;
      // A little wider than the face, whose soft edges would show as lines.
      const pad = 0.7 / camera.zoom;
      const [l, r] = [a.x - pad, b.x + pad];
      if (drop > 0)
        quad([
          { x: l, y: a.y - pad },
          { x: r, y: b.y - pad },
          { x: r, y: b.y + drop + pad },
          { x: l, y: a.y + drop + pad },
        ]);
    }
  };
  /** How dark a square is along the edge it has towards a neighbour. */
  const edgeShade = (cell: Cell, step: Cell): number => {
    const { data } = sight.veil;
    const row = (sight.rows - 1 - cell.y) * per;
    let total = 0;
    for (let i = 0; i < per; i++) {
      const x = step.x === 0 ? i : step.x > 0 ? per - 1 : 0;
      const y = step.y === 0 ? i : step.y > 0 ? 0 : per - 1;
      total += data[((row + y) * sight.cols * per + cell.x * per + x) * 4 + 3];
    }
    return total / per / 255;
  };
  /** Darken the two near faces of a tile, each as its edge of the top is. */
  const sides = (cell: Cell, height: number, d: Diamond) => {
    for (const side of ['left', 'right'] as const) {
      const shade = edgeShade(cell, front[side]);
      if (shade <= 0.01) continue;
      ctx.beginPath();
      faces(cell, height, d, side);
      ctx.fillStyle = dark(shade);
      ctx.fill();
    }
  };

  /** The darkness a piece stands in: the mean over the squares of it that are known. */
  const shadeUnder = (prop: SceneProp, width: number, height: number) => {
    let total = 0;
    let count = 0;
    let best = UNKNOWN;
    for (let y = prop.y; y < prop.y + height; y++) {
      for (let x = prop.x; x < prop.x + width; x++) {
        const state = at({ x, y });
        best = Math.max(best, state);
        if (state === UNKNOWN) continue;
        total += shadeAt({ x, y });
        count++;
      }
    }
    return { shade: count ? total / count : 1, best, count };
  };
  const under = (placed: PlacedProp) => {
    const { u0, u1, v0, v1 } = placed.stand;
    const turned = view.rotation % 2 === 1;
    const [width, height] = turned ? [v1 - v0, u1 - u0] : [u1 - u0, v1 - v0];
    const own = shadeUnder(placed.prop, width, height);
    if (own.count > 0) return own;
    // A house with walls round it, seen from outside: as light as the ground before it.
    const { x, y } = placed.prop;
    return shadeUnder({ ...placed.prop, x: x - 1, y: y - 1 }, width + 2, height + 2);
  };

  /**
   * How dark a piece looks that stands beside lighter ground: what blocks the
   * light has none on its own squares, but the side of it that is seen has.
   */
  const besideLight = ({ prop }: PlacedProp, own: number): number => {
    let lightest = own;
    for (const square of propSquares(prop, sight.cols)) {
      const x = square % sight.cols;
      const y = Math.floor(square / sight.cols);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const next = { x: x + dx, y: y + dy };
        if (inside(next) && at(next) === SEEN) lightest = Math.min(lightest, shadeAt(next));
      }
    }
    return lightest + (own - lightest) * 0.6;
  };

  return {
    known: (cell) => at(cell) !== UNKNOWN,
    mixed: (cell) => evenVeil(sight, cell) === null,
    black: (cell) => shadeAt(cell) > BLACK,
    knowsAny(x0, y0, x1, y1) {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) if (at({ x, y }) !== UNKNOWN) return true;
      return false;
    },
    ground() {
      const past = 1.5 / (view.gridSize * camera.zoom);
      const hiddenAt = (cell: Cell) => at(cell) === UNKNOWN || shadeAt(cell) > 0.97;
      ctx.save();
      ctx.transform(ex.x, ex.y, ed.x, ed.y, corner.x, corner.y);
      if (veil) {
        ctx.imageSmoothingEnabled = per > 1;
        ctx.drawImage(veil, -past, -past, view.cols + past * 2, view.rows + past * 2);
        ctx.imageSmoothingEnabled = true;
      }
      ctx.beginPath();
      let hidden = false;
      for (let y = 0; y < view.rows; y++) {
        for (let x = 0; x < view.cols; x++) {
          if (!hiddenAt({ x, y })) continue;
          const from = x;
          while (x + 1 < view.cols && hiddenAt({ x: x + 1, y })) x++;
          // Past the edge of the board, so that no line shows along it.
          const [l, r] = [from === 0 ? past : 0, x + 1 === view.cols ? past : 0];
          const [up, low] = [y === view.rows - 1 ? past : 0, y === 0 ? past : 0];
          ctx.rect(from - l, view.rows - 1 - y - up, x + 1 - from + l + r, 1 + up + low);
          hidden = true;
        }
      }
      if (hidden) {
        ctx.fillStyle = dark(1);
        ctx.fill();
      }
      ctx.restore();
      // The rim round the board, by the square it belongs to; all of the
      // unknown part in one piece, so no line shows where its squares meet.
      const unknown: Cell[] = [];
      for (const cell of rimCells(view.cols, view.rows)) {
        if (heightAt(heights, cell.x, cell.y) !== 0) continue;
        if (at(cell) === UNKNOWN) unknown.push(cell);
        else sides(cell, 0, cellDiamond(cell, 0, view));
      }
      if (unknown.length === 0) return;
      ctx.beginPath();
      for (const cell of unknown) faces(cell, 0, cellDiamond(cell, 0, view));
      ctx.fillStyle = ctx.strokeStyle = dark(1);
      ctx.lineWidth = 1 / camera.zoom;
      ctx.fill();
      ctx.stroke();
    },
    tile(cell, height, d) {
      if (shadeAt(cell) > BLACK) {
        // Only its shape, which hides what is behind it.
        ctx.beginPath();
        quad([d.top, d.right, d.bottom, d.left]);
        faces(cell, height, d);
        ctx.fillStyle = ctx.strokeStyle = dark(1);
        ctx.lineWidth = 1 / camera.zoom;
        ctx.fill();
        ctx.stroke();
        return;
      }
      sides(cell, height, d);
      const even = evenVeil(sight, cell);
      if (even !== null) {
        if (even === '') return;
        ctx.beginPath();
        quad([d.top, d.right, d.bottom, d.left]);
        ctx.fillStyle = even;
        ctx.fill();
        return;
      }
      if (!veil) return;
      const o = projectPoint(cell.x, cell.y + 1, height, view);
      const pad = 2.5 / (view.gridSize * camera.zoom);
      ctx.save();
      ctx.transform(ex.x, ex.y, ed.x, ed.y, o.x, o.y);
      ctx.imageSmoothingEnabled = per > 1;
      ctx.drawImage(veil, cell.x * per, (view.rows - 1 - cell.y) * per, per, per, -pad, -pad, 1 + pad * 2, 1 + pad * 2);
      ctx.imageSmoothingEnabled = true;
      ctx.restore();
    },
    whole({ stand, prop }) {
      const turned = view.rotation % 2 === 1;
      const width = turned ? stand.v1 - stand.v0 : stand.u1 - stand.u0;
      const height = turned ? stand.u1 - stand.u0 : stand.v1 - stand.v0;
      for (let y = prop.y; y < prop.y + height; y++)
        for (let x = prop.x; x < prop.x + width; x++) if (at({ x, y }) === UNKNOWN) return false;
      return true;
    },
    scenery(placed, picture) {
      const { shade: own, best } = under(placed);
      const shade = Math.min(own, besideLight(placed, own));
      const lit = sight.night && best === SEEN && FLAMES[placed.prop.kind];
      return shadedPicture(picture, lit ? shade * 0.35 : Math.min(shade, DARKEST_SCENERY));
    },
    flame(placed) {
      const flame = FLAMES[placed.prop.kind];
      if (!flame || !sight.night || under(placed).best !== SEEN) return;
      const size = view.gridSize * (placed.prop.scale ?? 1);
      const reach = flame.reach * size;
      const y = placed.foot.y - flame.up * size * RISE;
      const before = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(haloPicture(), placed.foot.x - reach, y - reach, reach * 2, reach * 2);
      ctx.globalCompositeOperation = before;
    },
    token(token) {
      const middle = token.walk?.at ?? token.cell;
      const cell = {
        x: Math.min(view.cols - 1, Math.floor(middle.x + token.size.width / 2)),
        y: Math.min(view.rows - 1, Math.floor(middle.y + token.size.height / 2)),
      };
      const state = at(cell);
      const shade = state === SEEN ? Math.min(DARKEST_FIGURE, shadeAt(cell)) : 0;
      drawTokenInShade(ctx, token, board, camera, shade);
    },
  };
}

let scratch: HTMLCanvasElement | null = null;

/** Draw a token darkened by where it stands, nothing round it touched. */
export function drawTokenInShade(
  ctx: Ctx,
  token: IsoToken,
  board: { readonly view: IsoView; readonly heights: HeightGrid | null },
  camera: { readonly zoom: number },
  shade: number
): void {
  const { zoom } = camera;
  if (shade < 0.02) return drawStandingToken(ctx, token, board, zoom);
  const foot = tokenFoot(token, board);
  const reach = tokenRadius(token.size, board.view) * 1.4 + 6 / zoom;
  let [left, top, right, bottom] = [
    foot.x - reach,
    foot.y - reach * 2,
    foot.x + reach,
    foot.y + reach,
  ];
  if (token.figure) {
    const box = figureBox({ ...token, figure: token.figure }, foot, board.view);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
    if (token.motion && token.motion.name !== 'idle' && token.motion.name !== 'walk') {
      // An arm drawn back or a body on the ground reaches past the box.
      left -= box.width * 0.75;
      right += box.width * 0.75;
      bottom += box.height * 0.2;
    }
  }
  const width = Math.ceil((right - left) * zoom);
  const height = Math.ceil((bottom - top) * zoom);
  scratch ??= makeCanvas(1, 1);
  if (scratch.width < width) scratch.width = width;
  if (scratch.height < height) scratch.height = height;
  const own = scratch.getContext('2d');
  if (!own) return drawStandingToken(ctx, token, board, zoom);
  own.setTransform(1, 0, 0, 1, 0, 0);
  own.clearRect(0, 0, width, height);
  own.setTransform(zoom, 0, 0, zoom, -left * zoom, -top * zoom);
  drawStandingToken(own, token, board, zoom);
  own.setTransform(1, 0, 0, 1, 0, 0);
  own.globalCompositeOperation = 'source-atop';
  own.fillStyle = dark(shade);
  own.fillRect(0, 0, width, height);
  own.globalCompositeOperation = 'source-over';
  ctx.drawImage(scratch, 0, 0, width, height, left, top, width / zoom, height / zoom);
}

// ── A board with no built scene ───────────────────────────────────────────

/**
 * The painter of a dark board with nothing built on it: the same order of
 * work as a built scene's, with the view's own plain tiles.
 */
export function paintPlainBoard(
  view: IsoView,
  heights: HeightGrid | null,
  dim: SightPainter,
  draw: {
    /** Draw a cell's faces and its top. */
    tile: (cell: Cell, height: number, diamond: Diamond) => void;
    /** Draw the line round a cell, or nothing. */
    grid: (diamond: Diamond) => void;
    onCanvas: (diamond: Diamond) => boolean;
  }
) {
  for (const cell of drawOrder(view)) {
    if (!dim.known(cell) || heightAt(heights, cell.x, cell.y) > 0) continue;
    const diamond = cellDiamond(cell, 0, view);
    if (!draw.onCanvas(diamond)) continue;
    draw.tile(cell, 0, diamond);
    draw.grid(diamond);
  }
  dim.ground();
  return {
    tile(cell: Cell, height: number, diamond: Diamond) {
      if (height === 0 || !dim.known(cell)) return;
      draw.tile(cell, height, diamond);
      draw.grid(diamond);
      dim.tile(cell, height, diamond);
    },
    holds: () => false,
    closedByScenery: () => false,
    props: () => {},
    finish: () => {},
  };
}
