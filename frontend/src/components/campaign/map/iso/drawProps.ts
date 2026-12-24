// ============================================
// Scenery on the board: where each piece stands, when it is drawn, and how
//
// A piece is drawn once for each way it can be seen and kept as a picture.
// The scene draws cells from the farthest to the nearest; a piece goes with
// the nearest cell it covers. A piece wider than a square is cut into upright
// strips where something stands beside it, each strip going with the cell in
// front of it, so a figure at the corner of a house is neither swallowed by
// it nor drawn through it.
// ============================================

import {
  PROP_KINDS,
  propSize,
  type MapScene,
  type PropKindId,
  type SceneProp,
} from '@/utils/mapScene';
import { hash } from './artColour';
import { PictureCache, pictureFor, unhurried, type ArtFrame } from './artCache';
import { makeCanvas } from './groundArt';
import { heightAt, type HeightGrid } from './heightGrid';
import { footprintCentre, toBoard, type Cell, type IsoView, type Point } from './projection';
import { JOIN, PROP_ART } from './propArt';
import { PropPen, RISE, type Look } from './propPen';

/** Pixels for one square that scenery is drawn at. */
const LEVELS = [16, 24, 36, 54, 80, 120, 176] as const;
/** Different drawings of the same kind, for things that grow. */
const VARIANTS = 4;
/** How solid a piece is while a figure stands behind it. */
export const FADED = 0.36;
const OUTLINE = '#2d2338';

export interface PropPicture {
  readonly canvas: HTMLCanvasElement;
  /** Pixels for one square. */
  readonly level: number;
  /** Where the middle of what it stands on is, in the picture. */
  readonly footX: number;
  readonly footY: number;
  /** A small copy of what is solid in it, or null where pixels cannot be read. */
  readonly solid: {
    readonly width: number;
    readonly height: number;
    readonly on: Uint8Array;
  } | null;
}

/** Everything that decides what a piece looks like, apart from its size. */
export interface PropLook {
  readonly kind: PropKindId;
  readonly turn: number;
  readonly look: Look;
  readonly tint: string | undefined;
  readonly variant: number;
  /** For walls and fences: the sides they carry on to. */
  readonly joins: number;
  /** Where in its round a piece that moves is, of BEATS; absent and 0 are how it stands still. */
  readonly beat?: number;
}

/** Pictures in the round of a flame, a lamp and a hanging cloth. */
const BEATS = 8;
/** Kinds that move, and the ticks each picture stays: fire is quicker than cloth. */
const MOVES: Partial<Record<PropKindId, number>> = { campfire: 1, lamp: 2, banner: 2 };

/** A piece as it looks at a tick of the scene; no two of a kind move together. */
export function atBeat(look: PropLook, tick: number | undefined, prop: SceneProp): PropLook {
  const stays = MOVES[look.kind];
  // Tick 0 is stillness: a scene at rest shows every piece as it was built.
  if (!tick || !stays) return look;
  const beat = Math.floor((tick + ((prop.x * 5 + prop.y * 3) % BEATS) * stays) / stays) % BEATS;
  return beat === 0 ? look : { ...look, beat };
}

const pictures = new PictureCache<PropPicture>(
  (picture) => picture.canvas.width * picture.canvas.height
);

const lookKey = (look: PropLook) =>
  `${look.kind}:${look.look}:${look.turn}:${look.tint ?? ''}:${look.variant}:${look.joins}${look.beat ? `:b${look.beat}` : ''}`;

const SOLID_STEP = 6;

function solidParts(canvas: HTMLCanvasElement): PropPicture['solid'] {
  const width = Math.ceil(canvas.width / SOLID_STEP);
  const height = Math.ceil(canvas.height / SOLID_STEP);
  const small = makeCanvas(width, height);
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(canvas, 0, 0, width, height);
  const data = ctx.getImageData?.(0, 0, width, height)?.data;
  if (!data) return null;
  const on = new Uint8Array(width * height);
  for (let i = 0; i < on.length; i++) on[i] = data[i * 4 + 3] > 150 ? 1 : 0;
  return { width, height, on };
}

/** Draw a piece on a canvas of its own, with a line round it. */
function drawPicture(look: PropLook, level: number): PropPicture {
  const art = PROP_ART[look.kind];
  const [w, h] = PROP_KINDS[look.kind].size;
  const across = (w + h) / 2;
  const over = (art.over ?? 0) + 0.12;
  const top = look.look === 'top';
  const reachX = (top ? Math.max(w, h) / 2 : across * Math.SQRT1_2) + over;
  const up = top ? Math.max(w, h) / 2 + over : across * Math.SQRT1_2 * 0.5 + art.tall * RISE + 0.1;
  const down = top ? up : across * Math.SQRT1_2 * 0.5 + over * 0.6;
  const width = Math.ceil(reachX * 2 * level);
  const height = Math.ceil((up + down) * level);
  const footX = width / 2;
  const footY = up * level;

  const plain = makeCanvas(width, height);
  const ctx = plain.getContext('2d')!;
  ctx.translate(footX, footY);
  const seed = look.variant * 53 + look.kind.length * 7 + look.kind.charCodeAt(0);
  const pen = new PropPen(ctx, level, look.turn, look.look, look.tint, seed, (look.beat ?? 0) / BEATS);
  art.draw(pen, look.tint ?? art.colour ?? '#999999', look.joins);
  pen.finish();

  // The line round it: its own shape, dark, drawn a little to every side.
  const shape = makeCanvas(width, height);
  const shapeCtx = shape.getContext('2d')!;
  shapeCtx.drawImage(plain, 0, 0);
  // Soft glows are not part of the shape: each pass keeps less of what is see-through.
  shapeCtx.globalCompositeOperation = 'destination-in';
  for (let i = 0; i < 5; i++) shapeCtx.drawImage(plain, 0, 0);
  shapeCtx.globalCompositeOperation = 'source-in';
  shapeCtx.fillStyle = OUTLINE;
  shapeCtx.fillRect(0, 0, width, height);
  const canvas = makeCanvas(width, height);
  const out = canvas.getContext('2d')!;
  const fine = look.kind === 'flowers' || look.kind === 'tallGrass';
  const r = Math.max(0.6, level * (fine ? 0.007 : 0.016));
  out.globalAlpha = fine ? 0.3 : 0.55;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    out.drawImage(shape, Math.cos(angle) * r, Math.sin(angle) * r);
  }
  out.globalAlpha = 1;
  out.drawImage(plain, 0, 0);
  return { canvas, level, footX, footY, solid: top ? null : solidParts(canvas) };
}

/** The picture of a piece for a size on screen, in pixels for one square. */
export function propPicture(look: PropLook, pixels: number, frame: ArtFrame): PropPicture | null {
  const best = LEVELS.find((level) => level >= pixels * 0.85) ?? LEVELS[LEVELS.length - 1];
  const key = lookKey(look);
  const keys = [best, ...LEVELS.filter((level) => level !== best).reverse()].map(
    (level) => `${key}:${level}`
  );
  // One that moves stands still until its next picture is drawn.
  if (look.beat) keys.splice(1, 0, `${lookKey({ ...look, beat: 0 })}:${best}`);
  return pictureFor(pictures, keys, frame, () => drawPicture(look, best));
}

/** Kinds that grow, and so come in several shapes. */
const GROWS = new Set<PropKindId>([
  'oak',
  'pine',
  'birch',
  'deadTree',
  'bush',
  'rocks',
  'boulder',
  'flowers',
  'tallGrass',
  'campfire',
  'bookshelf',
  'ruin',
]);

export function variantOf(prop: Pick<SceneProp, 'id' | 'kind'>): number {
  if (!GROWS.has(prop.kind)) return 0;
  let n = 0;
  for (let i = 0; i < prop.id.length; i++) n = (Math.imul(n, 31) + prop.id.charCodeAt(i)) | 0;
  return Math.floor(hash(n, prop.kind.length) * VARIANTS);
}

const RUNS = { wall: ['wall', 'gate', 'ruin'], fence: ['fence', 'gate'] } as const;

/**
 * The sides each wall and fence carries on to, by id. One that meets others
 * turns towards them; one that stands alone, or at the end of a run, goes
 * straight through its square.
 */
export function joinsOf(props: readonly SceneProp[]): Map<string, number> {
  const at = new Map<string, SceneProp[]>();
  for (const prop of props) {
    if (
      prop.kind !== 'wall' &&
      prop.kind !== 'fence' &&
      prop.kind !== 'gate' &&
      prop.kind !== 'ruin'
    )
      continue;
    const { width, height } = propSize(prop);
    for (let y = prop.y; y < prop.y + height; y++) {
      for (let x = prop.x; x < prop.x + width; x++) {
        const key = `${x},${y}`;
        const there = at.get(key);
        if (there) there.push(prop);
        else at.set(key, [prop]);
      }
    }
  }
  const joins = new Map<string, number>();
  const sides = [
    [0, 1, JOIN.north, 1],
    [1, 0, JOIN.east, 0],
    [0, -1, JOIN.south, 1],
    [-1, 0, JOIN.west, 0],
  ] as const;
  for (const prop of props) {
    if (prop.kind !== 'wall' && prop.kind !== 'fence') continue;
    const family: readonly string[] = RUNS[prop.kind];
    let found = 0;
    for (const [dx, dy, bit, axis] of sides) {
      const next = at.get(`${prop.x + dx},${prop.y + dy}`);
      // A gate or a ruin runs one way only.
      if (
        next?.some(
          (other) =>
            family.includes(other.kind) && (other.kind === prop.kind || other.turn % 2 === axis)
        )
      )
        found |= bit;
    }
    const upright = JOIN.north | JOIN.south;
    const level = JOIN.east | JOIN.west;
    if (found === 0) found = prop.turn % 2 === 0 ? level : upright;
    else if (found === JOIN.north || found === JOIN.south) found = upright;
    else if (found === JOIN.east || found === JOIN.west) found = level;
    joins.set(prop.id, found);
  }
  return joins;
}

/** How a piece looks from a camera turn. */
export function lookOf(
  prop: SceneProp,
  joins: ReadonlyMap<string, number>,
  rotation: number,
  look: Look
): PropLook {
  const runs = joins.get(prop.id);
  return {
    kind: prop.kind,
    // Walls and fences are drawn by the sides they join, not by their turn.
    turn: ((runs === undefined ? prop.turn : 0) + rotation) % 4,
    look,
    tint: PROP_KINDS[prop.kind].size && prop.tint ? prop.tint : undefined,
    variant: variantOf(prop),
    joins: runs ?? 0,
  };
}

// ── Where pieces stand ────────────────────────────────────────────────────

/** Squares from `u0` up to but not including `u1`, on the board as the camera sees it. */
export interface Stand {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

/** The part of the turned board a footprint covers. */
export function standOf(cell: Cell, size: { width: number; height: number }, view: IsoView): Stand {
  const p = toBoard(cell.x, cell.y, view);
  const q = toBoard(cell.x + size.width, cell.y + size.height, view);
  return {
    u0: Math.min(p.u, q.u),
    v0: Math.min(p.v, q.v),
    u1: Math.max(p.u, q.u),
    v1: Math.max(p.v, q.v),
  };
}

export interface PlacedProp {
  readonly prop: SceneProp;
  readonly look: PropLook;
  readonly stand: Stand;
  /** The middle of what it stands on, in iso pixels. */
  readonly foot: Point;
  readonly height: number;
}

/** Every piece of a scene, where it stands in a view. */
export function placeProps(
  props: readonly SceneProp[],
  heights: HeightGrid | null,
  view: IsoView
): PlacedProp[] {
  const joins = joinsOf(props);
  return props.map((prop) => {
    const size = propSize(prop);
    const cell = { x: prop.x, y: prop.y };
    let height = 0;
    for (let y = prop.y; y < prop.y + size.height; y++) {
      for (let x = prop.x; x < prop.x + size.width; x++)
        height = Math.max(height, heightAt(heights, x, y));
    }
    return {
      prop,
      look: lookOf(prop, joins, view.rotation, 'iso'),
      stand: standOf(cell, size, view),
      foot: footprintCentre(cell, size, height, view),
      height,
    };
  });
}

/** One strip of a piece, or all of it, and the turned square it is drawn after. */
export interface PropStrip {
  readonly placed: PlacedProp;
  readonly u: number;
  readonly v: number;
  /**
   * From where to where across the board, counted as `u - v` at the piece's
   * front edges. Null is without an end.
   */
  readonly from: number | null;
  readonly to: number | null;
}

/** Whether something in `other` stands beside the front of a piece, where its order against a part of it matters. */
export function besideFront(stand: Stand, other: Stand): boolean {
  const right = other.u0 >= stand.u1 && other.v0 < stand.v1;
  const left = other.v0 >= stand.v1 && other.u0 < stand.u1;
  const near =
    other.u0 < stand.u1 + 4 &&
    other.v0 < stand.v1 + 4 &&
    other.u1 > stand.u0 - 4 &&
    other.v1 > stand.v0 - 4;
  return (right || left) && near;
}

/**
 * When a piece is drawn: whole, after the nearest square it covers, or cut
 * into a strip for each square along its two front edges.
 */
export function stripsOf(placed: PlacedProp, cut: boolean): PropStrip[] {
  const { u0, v0, u1, v1 } = placed.stand;
  if (!cut || (u1 - u0 === 1 && v1 - v0 === 1)) {
    return [{ placed, u: u1 - 1, v: v1 - 1, from: null, to: null }];
  }
  const strips: PropStrip[] = [];
  // Along the front left edge, from the left corner to the nearest one.
  for (let u = u0; u < u1 - 1; u++)
    strips.push({ placed, u, v: v1 - 1, from: u === u0 ? null : u - v1, to: u + 1 - v1 });
  strips.push({
    placed,
    u: u1 - 1,
    v: v1 - 1,
    from: u1 - u0 === 1 ? null : u1 - 1 - v1,
    to: v1 - v0 === 1 ? null : u1 - v1 + 1,
  });
  for (let v = v1 - 2; v >= v0; v--)
    strips.push({ placed, u: u1 - 1, v, from: u1 - v - 1, to: v === v0 ? null : u1 - v });
  return strips;
}

/** Whether a point in iso pixels shows a solid part of a piece. */
export function showsAt(
  placed: PlacedProp,
  picture: PropPicture,
  x: number,
  y: number,
  view: IsoView
): boolean {
  if (!picture.solid) return false;
  const scale = ((placed.prop.scale ?? 1) * view.gridSize) / picture.level;
  const px = Math.floor(((x - placed.foot.x) / scale + picture.footX) / SOLID_STEP);
  const py = Math.floor(((y - placed.foot.y) / scale + picture.footY) / SOLID_STEP);
  if (px < 0 || py < 0 || px >= picture.solid.width || py >= picture.solid.height) return false;
  return picture.solid.on[py * picture.solid.width + px] === 1;
}

/** Something standing on the board that scenery must not hide. */
export interface Figure {
  readonly cell: Cell;
  readonly size: { readonly width: number; readonly height: number };
  readonly height: number;
}

/**
 * Whether a piece hides a figure: the figure stands behind it, and most of
 * the figure's body is under something solid in the picture.
 */
export function hidesFigure(
  placed: PlacedProp,
  picture: PropPicture,
  figure: Figure,
  view: IsoView
): boolean {
  const stand = standOf(figure.cell, figure.size, view);
  const { u1, v1, u0, v0 } = placed.stand;
  const after = stand.u0 >= u1 || stand.v0 >= v1;
  // One standing on the piece's own squares is drawn over it.
  const upon = stand.u0 >= u0 && stand.v0 >= v0 && !after;
  if (after || upon) return false;
  const foot = footprintCentre(figure.cell, figure.size, figure.height, view);
  const tall = view.gridSize * Math.max(figure.size.width, figure.size.height);
  let hidden = 0;
  // A standing figure is about 1.6 cells tall, a round marker about one.
  for (const up of [0.2, 0.65, 1.1]) {
    for (const side of [-0.16, 0.16]) {
      if (showsAt(placed, picture, foot.x + side * tall, foot.y - up * tall, view)) hidden++;
    }
  }
  return hidden >= 3;
}

/** The nearest piece whose picture shows at a point in iso pixels, or null. */
export function pickProp(
  x: number,
  y: number,
  placed: readonly PlacedProp[],
  view: IsoView
): SceneProp | null {
  const frame = unhurried();
  let found: PlacedProp | null = null;
  let foundDepth = -Infinity;
  for (const entry of placed) {
    const depth = entry.stand.u1 + entry.stand.v1;
    if (depth < foundDepth) continue;
    const picture = propPicture(entry.look, 48, frame);
    if (!picture || !showsAt(entry, picture, x, y, view)) continue;
    found = entry;
    foundDepth = depth;
  }
  return found?.prop ?? null;
}

/** Draw a piece, or one strip of it. */
export function drawPropStrip(
  ctx: CanvasRenderingContext2D,
  strip: PropStrip,
  picture: PropPicture,
  alpha: number,
  view: IsoView
): void {
  const { placed } = strip;
  const scale = ((placed.prop.scale ?? 1) * view.gridSize) / picture.level;
  const left = placed.foot.x - picture.footX * scale;
  const top = placed.foot.y - picture.footY * scale;
  const { width, height } = picture.canvas;
  let from = 0;
  let to = width;
  if (strip.from !== null || strip.to !== null) {
    const mid = (placed.stand.u0 + placed.stand.u1 - placed.stand.v0 - placed.stand.v1) / 2;
    const column = (at: number) =>
      Math.max(
        0,
        Math.min(
          width,
          Math.round(picture.footX + ((at - mid) * view.gridSize * Math.SQRT1_2) / scale)
        )
      );
    if (strip.from !== null) from = column(strip.from);
    if (strip.to !== null) to = column(strip.to);
  }
  if (to <= from) return;
  // Whole strips overlap by a pixel, so no line shows between them; see-through
  // ones would show the overlap instead.
  const lap = alpha === 1 && to < width ? 1 : 0;
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.drawImage(
    picture.canvas,
    from,
    0,
    to - from + lap,
    height,
    left + from * scale,
    top,
    (to - from + lap) * scale,
    height * scale
  );
  ctx.globalAlpha = before;
}

// ── Shadows ───────────────────────────────────────────────────────────────

/** Trace the shadow of a piece: what it stands on, drawn out away from the light. */
export function drawPropShadow(
  ctx: CanvasRenderingContext2D,
  look: PropLook,
  foot: Point,
  size: number
): void {
  const { shadow } = PROP_ART[look.kind];
  if (!shadow.round && !shadow.box) return;
  const pen = new PropPen(ctx, size, look.turn, look.look, undefined, 0);
  const reach = shadow.tall * size * 0.75;
  // Falls to the right and a little back in the tactical view.
  const cast =
    look.look === 'iso' ? { x: reach, y: -reach * 0.18 } : { x: reach * 0.6, y: reach * 0.35 };
  const outline: Point[] = [];
  if (shadow.round) {
    const { rx, ry } = pen.ring(shadow.round);
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      outline.push({ x: Math.cos(angle) * rx, y: Math.sin(angle) * ry });
    }
  } else if (shadow.box) {
    const boxes =
      look.joins === 0
        ? [shadow.box]
        : [
            ...(look.joins & (JOIN.east | JOIN.west)
              ? ([
                  [
                    look.joins & JOIN.west ? -0.5 : -0.18,
                    -0.18,
                    look.joins & JOIN.east ? 0.5 : 0.18,
                    0.18,
                  ],
                ] as const)
              : []),
            ...(look.joins & (JOIN.north | JOIN.south)
              ? ([
                  [
                    -0.18,
                    look.joins & JOIN.south ? -0.5 : -0.18,
                    0.18,
                    look.joins & JOIN.north ? 0.5 : 0.18,
                  ],
                ] as const)
              : []),
          ];
    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.fillStyle = 'rgba(36, 24, 58, 0.24)';
    ctx.beginPath();
    for (const [a0, b0, a1, b1] of boxes) {
      traceHull(
        ctx,
        [pen.p(a0, b0, 0), pen.p(a1, b0, 0), pen.p(a1, b1, 0), pen.p(a0, b1, 0)].flatMap((p) => [
          p,
          { x: p.x + cast.x, y: p.y + cast.y },
        ])
      );
    }
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(foot.x, foot.y);
  for (const [k, alpha] of [
    [1.08, 0.09],
    [0.92, 0.17],
  ]) {
    ctx.fillStyle = `rgba(36, 24, 58, ${alpha})`;
    ctx.beginPath();
    traceHull(
      ctx,
      outline.flatMap((p) => [
        { x: p.x * k * 0.75, y: p.y * k * 0.75 },
        { x: p.x * k + cast.x * 0.45, y: p.y * k + cast.y * 0.45 },
      ])
    );
    ctx.fill();
  }
  ctx.restore();
}

/** Add the outline round some points to the current path. */
function traceHull(ctx: CanvasRenderingContext2D, points: Point[]): void {
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const half = (list: Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const a = hull[hull.length - 2];
        const b = hull[hull.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  [...half(sorted), ...half(sorted.reverse())].forEach((p, i) =>
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)
  );
  ctx.closePath();
}

// ── From above, and on buttons ────────────────────────────────────────────

/** Draw every piece as it looks from above, on a picture of the whole map `level` pixels to a square. */
export function drawPropTops(ctx: CanvasRenderingContext2D, scene: MapScene, level: number): void {
  const frame = unhurried();
  const joins = joinsOf(scene.props);
  const entries = scene.props
    .map((prop) => {
      const size = propSize(prop);
      return {
        prop,
        look: lookOf(prop, joins, 0, 'top'),
        foot: {
          x: (prop.x + size.width / 2) * level,
          y: (scene.rows - prop.y - size.height / 2) * level,
        },
      };
    })
    .sort((a, b) => PROP_ART[a.prop.kind].tall - PROP_ART[b.prop.kind].tall);
  for (const { look, foot } of entries) drawPropShadow(ctx, look, foot, level);
  for (const { prop, look, foot } of entries) {
    const picture = propPicture(look, level, frame);
    if (!picture) continue;
    const scale = ((prop.scale ?? 1) * level) / picture.level;
    ctx.drawImage(
      picture.canvas,
      foot.x - picture.footX * scale,
      foot.y - picture.footY * scale,
      picture.canvas.width * scale,
      picture.canvas.height * scale
    );
  }
}

/** Draw a kind of scenery to fill a button. */
export function drawPropPreview(
  canvas: HTMLCanvasElement,
  kind: PropKindId,
  tint: string | undefined,
  turn = 0
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const joins = kind === 'wall' || kind === 'fence' ? JOIN.east | JOIN.west : 0;
  const look: PropLook = { kind, turn, look: 'iso', tint, variant: 0, joins };
  const picture = propPicture(look, 96, unhurried());
  if (!picture) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(
    canvas.width / picture.canvas.width,
    canvas.height / picture.canvas.height
  );
  const w = picture.canvas.width * scale;
  const h = picture.canvas.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture.canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
}
