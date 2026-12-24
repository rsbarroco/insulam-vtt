// ============================================
// The tokens standing on the tactical board
//
// A token with a figure stands upright with its feet on the tile, always
// turned to the viewer: seen from the front or the back, and mirrored, by
// which way it faces on the map and how the camera is turned. One without
// keeps its round picture, on a small stand.
//
// drawIsoScene calls drawStandingToken straight after the tile a token
// stands on (standAnchor), so nearer and taller ground hides it, and
// drawTokenLabels once the board is done, so names and bars stay readable.
//
// Pure: no React. What a viewer may see of a token (its name, its hit
// points) is decided by the caller, who leaves out what they may not.
// ============================================

import type { Facing, FigureRecipe } from '@/figures/types';
import { FIGURE_BOX, figureBoxOf } from '@/figures/drawFigure';
import { HP_HUES, hpTier, hueColour, TEMP_HP_FILL } from '@/utils/tokenColours';
import type { MapScene } from '@/utils/mapScene';
import { conditionAbbreviation, MAX_CONDITION_BADGES } from '@/utils/conditions';
import { heightAt, type HeightGrid } from './heightGrid';
import { footprintHeight, nearestFootprintCell } from './footprint';
import {
  cellDepth,
  footprintCentre,
  isoMetrics,
  projectPoint,
  type Cell,
  type IsoView,
  type Point,
} from './projection';
import {
  figureFrame,
  figureRaster,
  frameMask,
  madeFigureMask,
  maskHit,
  pictureMask,
  type FigureFrame,
  type FigureMask,
  type FigureSide,
} from './figureRaster';
import { posePicture } from './picturePose';
import { drawPlinth, drawRipples, drawTokenShadow, standsInWater } from './tokenBase';
import type { TokenMotion } from './sceneMotion';
import type { WalkPose } from './figureWalk';
import { placeLabels, type LabelPlacement, type Rect } from './labelPlacement';

/** A loaded picture, or a canvas that says its size as a picture does. */
export type FigurePicture = (HTMLImageElement | HTMLCanvasElement) & {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
};

/** A figure as the scene draws it: the choices of a made one, or loaded pictures. */
export type IsoFigure =
  | { readonly kind: 'made'; readonly recipe: FigureRecipe }
  | {
      readonly kind: 'picture';
      readonly front: FigurePicture;
      /** None is seen from the front from every side. */
      readonly back?: FigurePicture;
      readonly scale: number;
      readonly footX: number;
      readonly footY: number;
    };

/** A token as the scene draws it. */
export interface IsoToken {
  readonly id: string;
  /** Bottom-left cell of the footprint. */
  readonly cell: Cell;
  readonly size: { readonly width: number; readonly height: number };
  /** The round marker's picture. */
  readonly image: HTMLImageElement | undefined;
  /** Fill behind the picture, the whole marker when there is none, and the stand. */
  readonly colour: string;
  /** The letter on a round marker with no picture. */
  readonly initial?: string;
  /** Ring at the feet: whose turn it is, or the token being pointed at. */
  readonly ring?: string;
  /** 1 is solid. A held or downed token is drawn fainter. */
  readonly alpha: number;
  readonly figure?: IsoFigure | null;
  readonly facing?: Facing;
  /** Where it is between squares, while it walks to its cell. */
  readonly walk?: WalkPose;
  readonly name?: string;
  /** Hit points this viewer may see; none draws no bar. */
  readonly hp?: { readonly current: number; readonly max: number; readonly temp: number } | null;
  readonly conditions?: readonly string[];
  /** It lies on the ground: at 0 hit points, or prone. */
  readonly lies?: 'down' | 'prone' | null;
  /** A thing and no creature: it does not breathe, act or fall. */
  readonly stiff?: boolean;
  /** The frame of motion it is in; none stands still. */
  readonly motion?: TokenMotion | null;
}

/** What of the scene a token's drawing depends on. */
interface Ground {
  readonly view: IsoView;
  readonly heights: HeightGrid | null;
  readonly built?: { readonly scene: MapScene } | null;
}

/** How much of a cell's width a round marker takes. */
const TOKEN_DISC_SHARE = 0.5;
/** The stand under a round marker, as a share of its radius. */
const STAND_SHARE = 0.22;
/** Height of a one-cell figure at scale 1, in cells: a picture's, and a character's from its feet to the top of its box. */
const PICTURE_CELLS = 1.6;
const MADE_CELLS = 1.7;
/** Every made figure is drawn to a character's scale, however wide its own box is. */
const MADE_UNITS = FIGURE_BOX.footY;
/** The way a token faces that never moved: towards the viewer in the first view. */
export const FIRST_FACING: Facing = 2;

const COLOURS = {
  shadow: 'rgba(0, 0, 0, 0.35)',
  edge: 'rgba(0, 0, 0, 0.75)',
  ringCasing: 'rgba(0, 0, 0, 0.8)',
  track: 'rgba(15, 15, 15, 0.8)',
  nameBack: 'rgba(15, 15, 15, 0.62)',
  pointedNameBack: 'rgba(15, 15, 15, 0.92)',
  nameText: '#ffffff',
  condition: 'rgba(245, 158, 11, 0.96)',
  conditionInk: '#2b2115',
  more: 'rgba(120, 113, 108, 0.95)',
  moreInk: '#f5f5f4',
} as const;

const STEP: Record<Facing, Point> = {
  0: { x: 0, y: 1 },
  1: { x: 1, y: 0 },
  2: { x: 0, y: -1 },
  3: { x: -1, y: 0 },
};

/**
 * How a figure facing one way on the map is seen: from the front when that
 * way comes towards the viewer, and mirrored when it goes to the left of the
 * screen (figures are drawn looking right).
 */
export function figureSide(facing: Facing, view: IsoView): { side: FigureSide; mirrored: boolean } {
  const from = projectPoint(0, 0, 0, view);
  const to = projectPoint(STEP[facing].x, STEP[facing].y, 0, view);
  return { side: to.y > from.y ? 'front' : 'back', mirrored: to.x < from.x };
}

const reachOf = (size: { width: number; height: number }) => Math.max(size.width, size.height);

/** Radius of a round marker in iso pixels. */
export function tokenRadius(size: { width: number; height: number }, view: IsoView): number {
  return isoMetrics(view.gridSize).halfW * TOKEN_DISC_SHARE * reachOf(size);
}

/** Where a token's feet are, in iso pixels. */
export function tokenFoot(
  token: Pick<IsoToken, 'cell' | 'size' | 'walk'>,
  { view, heights }: Ground
): Point {
  if (token.walk) return footprintCentre(token.walk.at, token.size, token.walk.height, view);
  return footprintCentre(
    token.cell,
    token.size,
    footprintHeight(token.cell, token.size, heights),
    view
  );
}

function discCentre(foot: Point, size: { width: number; height: number }, view: IsoView): Point {
  return { x: foot.x, y: foot.y - tokenRadius(size, view) * (1 + STAND_SHARE) };
}

/** Centre of a round marker in iso pixels. */
export function tokenDiscCentre(
  cell: Cell,
  size: { width: number; height: number },
  heights: HeightGrid | null,
  view: IsoView
): Point {
  return discCentre(tokenFoot({ cell, size }, { view, heights }), size, view);
}

/**
 * The cell a token is drawn straight after. Standing, the nearest cell of its
 * footprint. Walking, the nearest of the cells it is over that are no taller
 * than its feet: a taller one in front goes on hiding it until it has climbed.
 */
export function standAnchor(
  token: Pick<IsoToken, 'cell' | 'size' | 'walk'>,
  { view, heights }: Ground
): Cell {
  const { walk, size } = token;
  if (!walk) return nearestFootprintCell(token.cell, size, view);
  const edge = 0.02;
  const lowest = { x: Math.floor(walk.at.x + edge), y: Math.floor(walk.at.y + edge) };
  const highest = {
    x: Math.floor(walk.at.x + size.width - edge),
    y: Math.floor(walk.at.y + size.height - edge),
  };
  let anchor = lowest;
  let depth = -Infinity;
  for (let y = lowest.y; y <= highest.y; y++) {
    for (let x = lowest.x; x <= highest.x; x++) {
      const cell = { x, y };
      if (heightAt(heights, x, y) > walk.height + 0.25 || cellDepth(cell, view) <= depth) continue;
      anchor = cell;
      depth = cellDepth(cell, view);
    }
  }
  return anchor;
}

interface FigureBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly side: FigureSide;
  readonly mirrored: boolean;
}

/** Where a figure's whole box is, in iso pixels, with its feet on `foot`. */
export function figureBox(
  token: Pick<IsoToken, 'size' | 'facing' | 'walk'> & { figure: IsoFigure },
  foot: Point,
  view: IsoView
): FigureBox {
  const { figure } = token;
  const { side, mirrored } = figureSide(token.walk?.facing ?? token.facing ?? FIRST_FACING, view);
  const cells = view.gridSize * reachOf(token.size);
  if (figure.kind === 'made') {
    const box = figureBoxOf(figure.recipe);
    const unit = (MADE_CELLS * cells) / MADE_UNITS;
    return {
      x: foot.x - box.footX * unit,
      y: foot.y - box.footY * unit,
      width: box.width * unit,
      height: box.height * unit,
      side,
      mirrored,
    };
  }
  const image = pictureFor(figure, side);
  const height = PICTURE_CELLS * cells * figure.scale;
  const width = (height * image.naturalWidth) / image.naturalHeight;
  const footX = mirrored ? 1 - figure.footX : figure.footX;
  return {
    x: foot.x - width * footX,
    y: foot.y - height * figure.footY,
    width,
    height,
    side,
    mirrored,
  };
}

function pictureFor(
  figure: Extract<IsoFigure, { kind: 'picture' }>,
  side: FigureSide
): FigurePicture {
  return side === 'back' ? (figure.back ?? figure.front) : figure.front;
}

function maskFor(figure: IsoFigure, box: FigureBox): FigureMask | null {
  return figure.kind === 'made'
    ? madeFigureMask(figure.recipe, box.side, box.mirrored)
    : pictureMask(pictureFor(figure, box.side));
}

/** How high a body on the ground reaches, in cells. */
const LYING_CELLS = 0.7;
const isLying = ({ motion }: IsoToken) => motion?.name === 'down' || motion?.name === 'prone';

/** The top of a token's body, in iso pixels. */
function bodyTop(token: IsoToken, foot: Point, view: IsoView): number {
  if (isLying(token)) return foot.y - view.gridSize * reachOf(token.size) * LYING_CELLS;
  if (!token.figure) return discCentre(foot, token.size, view).y - tokenRadius(token.size, view);
  const box = figureBox({ ...token, figure: token.figure }, foot, view);
  return box.y + box.height * (maskFor(token.figure, box)?.top ?? 0);
}

/** The middle of a token's body, where a line of sight is drawn to. */
export function tokenBodyCentre(token: IsoToken, ground: Ground): Point {
  const foot = tokenFoot(token, ground);
  return { x: foot.x, y: (foot.y + bodyTop(token, foot, ground.view)) / 2 };
}

function groundEllipse(ctx: CanvasRenderingContext2D, foot: Point, across: number): void {
  ctx.beginPath();
  ctx.ellipse(foot.x, foot.y, across, across / 2, 0, 0, Math.PI * 2);
}

/** Draw a token where it stands: its shadow and ring on the ground, then itself. */
export function drawStandingToken(
  ctx: CanvasRenderingContext2D,
  token: IsoToken,
  ground: Ground,
  zoom: number
): void {
  const { view } = ground;
  const foot = tokenFoot(token, ground);
  const base = isoMetrics(view.gridSize).halfW * 0.44 * reachOf(token.size);

  ctx.save();
  ctx.globalAlpha = token.alpha;

  const made = token.figure?.kind === 'made';
  const standing = {
    at: token.walk?.at ?? token.cell,
    size: token.size,
    height: token.walk?.height ?? footprintHeight(token.cell, token.size, ground.heights),
  };
  // A made swimmer brings water of its own.
  const wet = !made && standsInWater(standing, ground);
  if (wet) drawRipples(ctx, foot, base);
  else drawTokenShadow(ctx, standing, ground, made ? base : base * 1.12, COLOURS.shadow);
  if (made) {
    groundEllipse(ctx, foot, base);
    // Whose side it is on, as the round marker's fill says.
    ctx.lineWidth = Math.max(1.5 / zoom, base * 0.07);
    ctx.strokeStyle = token.colour;
    ctx.stroke();
  }
  if (token.ring) {
    groundEllipse(ctx, foot, base * 1.3);
    ctx.lineWidth = Math.max(4 / zoom, base * 0.2);
    ctx.strokeStyle = COLOURS.ringCasing;
    ctx.stroke();
    ctx.lineWidth = Math.max(2 / zoom, base * 0.11);
    ctx.strokeStyle = token.ring;
    ctx.stroke();
  }

  if (token.figure && !made && !isLying(token) && !wet)
    drawPlinth(ctx, foot, base * 0.92, token.colour, COLOURS.edge);
  if (token.figure) drawFigureAt(ctx, { ...token, figure: token.figure }, foot, view, zoom);
  else drawRoundMarker(ctx, token, foot, view);
  ctx.restore();
}

/** Whether nothing of the box would be seen, so its picture need not be made or kept. */
function offCanvas(ctx: CanvasRenderingContext2D, box: FigureBox): boolean {
  const at = ctx.getTransform?.();
  if (!at) return false;
  const left = box.x * at.a + at.e;
  const top = box.y * at.d + at.f;
  return (
    // A pose reaches past the box: an arm drawn back, a body on the ground.
    left - box.width * at.a > ctx.canvas.width ||
    top > ctx.canvas.height ||
    left + box.width * 2 * at.a < 0 ||
    top + box.height * 1.2 * at.d < 0
  );
}

type MadeFigure = Extract<IsoFigure, { kind: 'made' }>;

/** The kept picture of a made figure in the motion it is in, or null when it stands or has none yet. */
function frameOf(
  { figure, motion }: IsoToken,
  box: FigureBox,
  pixels: number
): FigureFrame | null {
  if (!motion || figure?.kind !== 'made') return null;
  return figureFrame(figure.recipe, box.side, box.mirrored, pixels, motion.name, motion.index);
}

function placeFrame(frame: FigureFrame, recipe: MadeFigure['recipe'], box: FigureBox) {
  const unit = box.width / figureBoxOf(recipe).width;
  return {
    x: box.x + frame.x * unit,
    y: box.y + frame.y * unit,
    width: frame.width * unit,
    height: frame.height * unit,
  };
}

function drawFigureAt(
  ctx: CanvasRenderingContext2D,
  token: IsoToken & { figure: IsoFigure },
  foot: Point,
  view: IsoView,
  zoom: number
): void {
  const { figure } = token;
  const box = figureBox(token, foot, view);
  if (offCanvas(ctx, box)) return;
  ctx.imageSmoothingQuality = 'high';
  if (figure.kind === 'made') {
    const frame = frameOf(token, box, box.height * zoom);
    if (frame) {
      const at = placeFrame(frame, figure.recipe, box);
      ctx.drawImage(frame.canvas, at.x, at.y, at.width, at.height);
      return;
    }
    // Not a moment on its feet while the picture of it lying is drawn.
    if (isLying(token)) return;
    const raster = figureRaster(figure.recipe, box.side, box.mirrored, box.height * zoom);
    if (raster) ctx.drawImage(raster, box.x, box.y, box.width, box.height);
    return;
  }
  const image = pictureFor(figure, box.side);
  if (!box.mirrored && !token.motion) {
    ctx.drawImage(image, box.x, box.y, box.width, box.height);
    return;
  }
  ctx.save();
  if (token.motion) posePicture(ctx, token.motion, box.side, box.mirrored, foot, box.height);
  if (!box.mirrored) {
    ctx.drawImage(image, box.x, box.y, box.width, box.height);
    ctx.restore();
    return;
  }
  ctx.translate(box.x + box.width, box.y);
  ctx.scale(-1, 1);
  ctx.drawImage(image, 0, 0, box.width, box.height);
  ctx.restore();
}

/** A token with no figure: its round picture, or its letter, held up by a small stand. */
function drawRoundMarker(
  ctx: CanvasRenderingContext2D,
  token: IsoToken,
  foot: Point,
  view: IsoView
): void {
  const radius = tokenRadius(token.size, view);
  const centre = discCentre(foot, token.size, view);
  const line = Math.max(1.5, radius * 0.08);
  const { side, mirrored } = figureSide(token.walk?.facing ?? token.facing ?? FIRST_FACING, view);

  // The stand: a low foot, and the stem the marker is slotted into.
  const across = radius * 0.68;
  drawPlinth(ctx, foot, across, token.colour, COLOURS.edge);
  ctx.beginPath();
  ctx.moveTo(foot.x - radius * 0.24, foot.y - radius * 0.4);
  ctx.lineTo(foot.x + radius * 0.24, foot.y - radius * 0.4);
  ctx.lineTo(foot.x + radius * 0.38, foot.y);
  ctx.quadraticCurveTo(foot.x, foot.y + radius * 0.16, foot.x - radius * 0.38, foot.y);
  ctx.closePath();
  ctx.fillStyle = token.colour;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = COLOURS.edge;
  ctx.stroke();

  if (token.motion) posePicture(ctx, token.motion, side, mirrored, foot, radius * 2.4, true);
  ctx.beginPath();
  ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = token.colour;
  ctx.fill();
  if (token.image && token.image.naturalWidth > 0) {
    ctx.save();
    ctx.clip();
    ctx.drawImage(token.image, centre.x - radius, centre.y - radius, radius * 2, radius * 2);
    ctx.restore();
  }
  ctx.lineWidth = line;
  ctx.strokeStyle = COLOURS.edge;
  ctx.stroke();
  if (!token.image && token.initial) {
    ctx.font = `bold ${radius}px 'Inter', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLOURS.nameText;
    ctx.fillText(token.initial, centre.x, centre.y + radius * 0.04);
  }
}

/** Widths of a tile on screen, in CSS pixels, from which every token shows its bar, its conditions and its name. */
const SHOW_FROM = { bar: 20, conditions: 36, name: 60 } as const;
const LONGEST_NAME = 20;

function pill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string
): void {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, h / 2);
  else ctx.rect(x, y, w, h);
  ctx.fillStyle = colour;
  ctx.fill();
}

/** The placement of the names in the last frame, kept by whoever draws the board. */
export interface LabelMemory {
  placement: LabelPlacement | null;
}

/** What is said over one token's head, measured, in CSS pixels at the board's zoom. */
interface Head {
  readonly token: IsoToken;
  readonly x: number;
  /** Where its name's foot goes: over its bar. */
  readonly bottom: number;
  readonly bar: Rect | null;
  readonly name: { readonly text: string; readonly width: number } | null;
  readonly marks: readonly string[];
  readonly hidesAtRest: boolean;
}

const BAR_HEIGHT = 5;
const NAME_SIZE = 11;
const NAME_HEIGHT = NAME_SIZE + 5;
const MARK = { width: 19, height: 13, gap: 2.5 } as const;

const marksWidth = (count: number) => count * MARK.width + (count - 1) * MARK.gap;

/**
 * Over each token's head: its hit point bar, its name and its conditions, in
 * that order upwards. They keep their size on screen at any zoom. On a board
 * too small for them all, a name is shown only for the token whose turn it
 * is or that is pointed at.
 *
 * Names keep off each other (labelPlacement.ts): the token whose turn it is
 * goes first, then the nearest the viewer. The token pointed at has its name
 * drawn last, over the others, which stay where they are.
 */
export function drawTokenLabels(
  ctx: CanvasRenderingContext2D,
  tokens: readonly IsoToken[],
  ground: Ground,
  options: {
    zoom: number;
    pixelRatio?: number;
    pointedId?: string | null;
    memory?: LabelMemory;
  }
): void {
  const { view } = ground;
  /** One CSS pixel, in iso pixels. */
  const px = (options.pixelRatio ?? 1) / options.zoom;
  const { halfW } = isoMetrics(view.gridSize);
  const tile = (halfW * 2) / px;
  const nearestLast = [...tokens].sort(
    (a, b) => cellDepth(standAnchor(a, ground), view) - cellDepth(standAnchor(b, ground), view)
  );

  ctx.save();
  ctx.font = `600 ${NAME_SIZE}px 'Inter', system-ui, sans-serif`;
  const heads: Head[] = [];
  for (const token of nearestLast) {
    const singled = Boolean(token.ring) || token.id === options.pointedId;
    const showBar = token.hp && token.hp.max > 0 && (singled || tile >= SHOW_FROM.bar);
    const showName = token.name && (singled || tile >= SHOW_FROM.name);
    const showConditions = token.conditions?.length && (singled || tile >= SHOW_FROM.conditions);
    if (!showBar && !showName && !showConditions) continue;

    const foot = tokenFoot(token, ground);
    const x = foot.x / px;
    let bottom = bodyTop(token, foot, view) / px - 4;
    let bar: Rect | null = null;
    if (showBar) {
      const width = Math.max(Math.min((halfW * 1.1 * reachOf(token.size)) / px, 120), 18);
      bar = { left: x - width / 2, right: x + width / 2, top: bottom - BAR_HEIGHT, bottom };
      bottom = bar.top - 4;
    }
    let name: Head['name'] = null;
    if (showName && token.name) {
      const text =
        token.name.length > LONGEST_NAME ? `${token.name.slice(0, LONGEST_NAME - 1)}…` : token.name;
      name = { text, width: ctx.measureText(text).width + 10 };
    }
    const marks = showConditions
      ? (token.conditions ?? []).slice(0, MAX_CONDITION_BADGES).map(conditionAbbreviation)
      : [];
    const more = (token.conditions?.length ?? 0) - MAX_CONDITION_BADGES;
    if (marks.length > 0 && more > 0) marks.push(`+${more}`);
    const hidesAtRest = tile < SHOW_FROM.name && !token.ring;
    heads.push({ token, x, bottom, bar, name, marks, hidesAtRest });
  }
  if (heads.length === 0) {
    ctx.restore();
    return;
  }

  // A name only pointing shows is no part of the placement, so that pointing
  // about moves nothing.
  const wishes = heads
    .filter((head) => head.name && !head.hidesAtRest)
    .reverse()
    .sort((a, b) => Number(Boolean(b.token.ring)) - Number(Boolean(a.token.ring)))
    .map(({ token, x, bottom, name, marks }) => ({
      id: token.id,
      x,
      bottom,
      width: Math.max(name!.width, marks.length > 0 ? marksWidth(marks.length) : 0),
      height: NAME_HEIGHT + (marks.length > 0 ? 3 + MARK.height : 0),
    }));
  const bars = heads.flatMap(({ bar }) => (bar ? [bar] : []));
  const placement = placeLabels(wishes, bars, options.memory?.placement);
  if (options.memory) options.memory.placement = placement;

  ctx.scale(px, px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const isPointed = ({ token }: Head) => token.id === options.pointedId;
  for (const head of [...heads.filter((h) => !isPointed(h)), ...heads.filter(isPointed)])
    drawHead(ctx, head, placement.get(head.token.id) ?? null, isPointed(head));
  ctx.restore();
}

/** `lift` is how far the name is raised off the bar, or null when there was no room for it. */
function drawHead(
  ctx: CanvasRenderingContext2D,
  { token, x, bottom, bar, name, marks }: Head,
  lift: number | null,
  pointed: boolean
): void {
  ctx.globalAlpha = Math.max(0.6, token.alpha);

  if (bar && token.hp) {
    const { current, max, temp } = token.hp;
    const share = Math.max(0, Math.min(1, current / max));
    const width = bar.right - bar.left;
    pill(ctx, bar.left - 1, bar.top - 1, width + 2, BAR_HEIGHT + 2, COLOURS.track);
    if (share > 0) {
      const colour = hueColour(HP_HUES[hpTier(share)]);
      pill(ctx, bar.left, bar.top, Math.max(BAR_HEIGHT, width * share), BAR_HEIGHT, colour);
    }
    if (temp > 0) {
      const extra = Math.max(BAR_HEIGHT, width * Math.min(1, temp / max));
      pill(ctx, bar.right - extra, bar.top, extra, BAR_HEIGHT, TEMP_HP_FILL);
    }
  }

  const showsName = name && (lift !== null || pointed);
  let foot = bottom - (showsName ? (lift ?? 0) : 0);
  if (showsName) {
    if (foot < bottom - 4) {
      // Raised: a line down to its own token.
      ctx.beginPath();
      ctx.moveTo(x, foot);
      ctx.lineTo(x, bottom);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = COLOURS.nameBack;
      ctx.stroke();
    }
    const colour = pointed ? COLOURS.pointedNameBack : COLOURS.nameBack;
    pill(ctx, x - name.width / 2, foot - NAME_HEIGHT, name.width, NAME_HEIGHT, colour);
    ctx.font = `600 ${NAME_SIZE}px 'Inter', system-ui, sans-serif`;
    ctx.fillStyle = COLOURS.nameText;
    ctx.fillText(name.text, x, foot - NAME_HEIGHT / 2 + NAME_SIZE * 0.05);
    foot -= NAME_HEIGHT + 3;
  }

  if (marks.length > 0) {
    let left = x - marksWidth(marks.length) / 2;
    ctx.font = `bold ${MARK.height * 0.62}px 'Inter', system-ui, sans-serif`;
    marks.forEach((mark, index) => {
      const isCount = index === MAX_CONDITION_BADGES;
      const colour = isCount ? COLOURS.more : COLOURS.condition;
      pill(ctx, left, foot - MARK.height, MARK.width, MARK.height, colour);
      ctx.fillStyle = isCount ? COLOURS.moreInk : COLOURS.conditionInk;
      ctx.fillText(mark, left + MARK.width / 2, foot - MARK.height / 2 + MARK.height * 0.03);
      left += MARK.width + MARK.gap;
    });
  }
}

/** Whether a point is on a body on the ground: its picture where that can be read, or the ground it covers. */
function onLyingBody(at: Point, token: IsoToken, foot: Point, view: IsoView): boolean {
  if (token.figure?.kind === 'made') {
    const box = figureBox({ ...token, figure: token.figure }, foot, view);
    const frame = frameOf(token, box, 1);
    const mask = frame && frameMask(frame);
    if (mask) {
      const place = placeFrame(frame, token.figure.recipe, box);
      const x = (at.x - place.x) / place.width;
      const y = (at.y - place.y) / place.height;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 && maskHit(mask, x, y);
    }
  }
  const cells = view.gridSize * reachOf(token.size);
  return Math.abs(at.x - foot.x) < cells * 0.65 && at.y < foot.y + cells * 0.25 && at.y > foot.y - cells * 0.5;
}

/** The token as it is drawn once it lies still: only the painter gives `motion`, and the pointer asks without it. */
const asItLies = (token: IsoToken): IsoToken =>
  token.lies && !token.motion && !token.stiff
    ? { ...token, motion: { name: token.lies, index: 0, share: 0 } }
    : token;

/** Whether a point, in iso pixels, is on a token's body. */
function onBody(at: Point, token: IsoToken, ground: Ground): boolean {
  const foot = tokenFoot(token, ground);
  if (isLying(token)) return onLyingBody(at, token, foot, ground.view);
  if (!token.figure) {
    const centre = discCentre(foot, token.size, ground.view);
    return Math.hypot(at.x - centre.x, at.y - centre.y) <= tokenRadius(token.size, ground.view);
  }
  const box = figureBox({ ...token, figure: token.figure }, foot, ground.view);
  const x = (at.x - box.x) / box.width;
  const y = (at.y - box.y) / box.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return false;
  const mask = maskFor(token.figure, box);
  // A picture drawn from the right-looking one is flipped as it is drawn.
  if (mask) return maskHit(mask, token.figure.kind === 'picture' && box.mirrored ? 1 - x : x, y);
  return x > 0.25 && x < 0.75;
}

/**
 * The token whose body is under an iso pixel, nearest the viewer first, or
 * null. A body stands above its cell, so it can cover cells behind it; this
 * is asked before the cell under the pointer.
 */
export function pickToken(
  isoX: number,
  isoY: number,
  tokens: readonly IsoToken[],
  heights: HeightGrid | null,
  view: IsoView
): IsoToken | null {
  const ground = { view, heights };
  let found: IsoToken | null = null;
  let foundDepth = -Infinity;
  for (const token of tokens) {
    const depth = cellDepth(standAnchor(token, ground), view);
    if (depth < foundDepth || !onBody({ x: isoX, y: isoY }, asItLies(token), ground)) continue;
    found = token;
    foundDepth = depth;
  }
  return found;
}
