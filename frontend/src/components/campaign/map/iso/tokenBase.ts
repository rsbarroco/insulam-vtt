// ============================================
// What a token stands on, on the tactical board
//
// Its shadow, laid on every square it falls on at that square's own height,
// so that beside a step it does not hang in the air; rings of water where it
// stands in it; and the turned foot under a picture or a round marker.
//
// Pure: no React.
// ============================================

import { mix } from '@/figures/colour';
import { GROUNDS, propSquares, type MapScene } from '@/utils/mapScene';
import { heightAt, type HeightGrid } from './heightGrid';
import { cellDiamond, footprintCentre, type Cell, type IsoView, type Point } from './projection';

interface Standing {
  /** Bottom-left corner of what it covers, between squares while it walks. */
  readonly at: Point;
  readonly size: { readonly width: number; readonly height: number };
  /** The height its feet are at. */
  readonly height: number;
}

interface Under {
  readonly view: IsoView;
  readonly heights: HeightGrid | null;
  readonly built?: { readonly scene: MapScene } | null;
}

const WATER = GROUNDS.indexOf('water');
/** Kinds that carry a token over the water. */
const DRY: ReadonlySet<string> = new Set(['bridge']);

const ellipse = (ctx: CanvasRenderingContext2D, { x, y }: Point, across: number) => {
  ctx.beginPath();
  ctx.ellipse(x, y, across, across / 2, 0, 0, Math.PI * 2);
};

/** The squares a token's body is over, whole or in part. */
export function squaresUnder({ at, size }: Pick<Standing, 'at' | 'size'>): Cell[] {
  const edge = 0.02;
  const cells: Cell[] = [];
  for (let y = Math.floor(at.y + edge); y <= Math.floor(at.y + size.height - edge); y++)
    for (let x = Math.floor(at.x + edge); x <= Math.floor(at.x + size.width - edge); x++)
      cells.push({ x, y });
  return cells;
}

/** Whether most of what a token stands on is open water. */
export function standsInWater(standing: Pick<Standing, 'at' | 'size'>, { built }: Under): boolean {
  if (!built) return false;
  const { cols, rows, ground, props } = built.scene;
  const cells = squaresUnder(standing);
  const wet = cells.filter(
    ({ x, y }) => x >= 0 && y >= 0 && x < cols && y < rows && ground[y * cols + x] === WATER
  );
  if (wet.length * 2 <= cells.length) return false;
  return !props.some(
    (prop) =>
      DRY.has(prop.kind) &&
      propSquares(prop, cols).some((on) => wet.some(({ x, y }) => y * cols + x === on))
  );
}

/** The shadow under a token, `across` half as wide as it is. */
export function drawTokenShadow(
  ctx: CanvasRenderingContext2D,
  standing: Standing,
  under: Under,
  across: number,
  colour: string
): void {
  const { view, heights } = under;
  const tops = squaresUnder(standing).map((cell) => ({
    cell,
    height: heightAt(heights, cell.x, cell.y),
  }));
  ctx.fillStyle = colour;
  if (tops.every(({ height }) => height === standing.height)) {
    ellipse(ctx, footprintCentre(standing.at, standing.size, standing.height, view), across);
    ctx.fill();
    return;
  }
  for (const { cell, height } of tops) {
    // A step it has yet to climb is in front of it, not under it.
    if (height > standing.height + 0.25) continue;
    const d = cellDiamond(cell, height, view);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d.top.x, d.top.y);
    ctx.lineTo(d.right.x, d.right.y);
    ctx.lineTo(d.bottom.x, d.bottom.y);
    ctx.lineTo(d.left.x, d.left.y);
    ctx.closePath();
    ctx.clip();
    ellipse(ctx, footprintCentre(standing.at, standing.size, height, view), across);
    ctx.fill();
    ctx.restore();
  }
}

/** The rings a token makes in the water, in place of a shadow. */
export function drawRipples(ctx: CanvasRenderingContext2D, foot: Point, across: number): void {
  ellipse(ctx, foot, across * 1.05);
  ctx.fillStyle = 'rgba(18, 58, 92, 0.38)';
  ctx.fill();
  for (const [share, alpha] of [
    [1.05, 0.75],
    [1.34, 0.4],
  ]) {
    ellipse(ctx, foot, across * share);
    ctx.lineWidth = across * 0.06;
    ctx.strokeStyle = `rgba(226, 244, 252, ${alpha})`;
    ctx.stroke();
  }
}

/** A low turned foot with its top at `foot`, in the colour of the token's side. */
export function drawPlinth(
  ctx: CanvasRenderingContext2D,
  foot: Point,
  across: number,
  colour: string,
  edge: string
): void {
  const deep = across * 0.17;
  ctx.beginPath();
  ctx.ellipse(foot.x, foot.y + deep, across, across / 2, 0, 0, Math.PI);
  ctx.ellipse(foot.x, foot.y, across, across / 2, 0, Math.PI, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = mix(colour, '#1b1424', 0.42);
  ctx.fill();
  ctx.lineWidth = across * 0.07;
  ctx.strokeStyle = edge;
  ctx.stroke();
  ellipse(ctx, foot, across * 0.97);
  ctx.fillStyle = colour;
  ctx.fill();
  ellipse(ctx, foot, across * 0.8);
  ctx.fillStyle = mix(colour, '#2d2338', 0.66);
  ctx.fill();
}
