// ============================================
// Drawing the tactical (isometric) view
//
// One pass over the board, farthest cell first: each cell is drawn as a
// raised tile with the map picture on its top face, then the tokens standing
// on it. A nearer tile is drawn later, so a tall one hides what is behind it
// with no further bookkeeping.
//
// Pure: `(ctx, scene, camera) => void`, no React, like the top-down layers.
// ============================================

import { heightAt, isBlocked, isDifficult, type HeightGrid } from './heightGrid';
import {
  cellDiamond,
  drawOrder,
  isoMetrics,
  projectPoint,
  type Cell,
  type Diamond,
  type IsoView,
  type Point,
} from './projection';
import {
  drawStandingToken,
  drawTokenLabels,
  standAnchor,
  tokenBodyCentre,
  type IsoToken,
  type LabelMemory,
} from './drawFigures';
import { frontSteps, paintBuiltScene, type BuiltScene } from './drawTerrain';
import { isKnown, type SceneSight } from './sceneSight';
import { paintPlainBoard, paintSight } from './drawSight';
import { paintWalls, type WallPieces } from './drawMapWalls';

export type { IsoToken } from './drawFigures';
export { footprintHeight, nearestFootprintCell } from './footprint';

/** Zoom and pan of the iso scene on the canvas. */
export interface IsoCamera {
  readonly zoom: number;
  readonly pan: Point;
}

export interface IsoScene {
  readonly view: IsoView;
  readonly heights: HeightGrid | null;
  /** The map picture, laid over the tile tops. Null draws plain tiles. */
  readonly mapImage: HTMLImageElement | null;
  readonly showGrid: boolean;
  /** Ground and scenery built by the DM, drawn over the picture. */
  readonly built?: BuiltScene | null;
  readonly tokens: readonly IsoToken[];
  /** What this viewer may be shown; absent or null, everything. Heights, scenery and tokens come already cut to it. */
  readonly sight?: SceneSight | null;
  /** The map's walls and doors this viewer is shown, cut up by wallPieces. */
  readonly walls?: WallPieces | null;
  /** The door pointed at. */
  readonly pointedDoorId?: string | null;
  /** Device pixels to a CSS pixel, which names and bars are sized by. */
  readonly pixelRatio?: number;
  /** The token pointed at, whose name is shown at any zoom. */
  readonly pointedId?: string | null;
  /** Where the names went last frame, which steadies where they go in this one. */
  readonly labelMemory?: LabelMemory;
  /** The cell under the pointer. */
  readonly hoverCell: Cell | null;
  /** Where a held token would be put down, and whether it may be. */
  readonly drop: {
    readonly token: IsoToken;
    readonly cell: Cell;
    /** Which way the token would face there. */
    readonly facing?: IsoToken['facing'];
    readonly blocked: boolean;
    /** The token has a reach and this cell is outside it. The move is still allowed. */
    readonly outOfReach?: boolean;
  } | null;
  /** A line of sight from one token to another, drawn over the board. */
  readonly sightLine?: {
    readonly from: IsoToken;
    readonly to: IsoToken;
    readonly colour: string;
  } | null;
  /** Squares an area of effect being aimed covers, as `x,y`. */
  readonly area?: ReadonlySet<string> | null;
  /** The areas spells left on the map: the squares each covers, as `x,y`, and where its name goes. */
  readonly zones?: ReadonlyArray<{
    readonly spell: string;
    readonly cells: ReadonlySet<string>;
    readonly label: Cell | null;
    /** The squares within 10 feet of a wall's burning side (Wall of Fire). */
    readonly hot?: ReadonlySet<string>;
    /** A wall nobody moves through (Wall of Force, Stone, Ice). */
    readonly blocks?: boolean;
  }>;
  /** Cells a token can walk to this move, and the way to the pointed one. */
  readonly reach?: {
    /** Bottom-left cells the token can stop on, as `x,y`. */
    readonly stops: ReadonlySet<string>;
    readonly size: { readonly width: number; readonly height: number };
    /** Bottom-left cells walked to reach the pointed cell, in order. */
    readonly path: readonly Cell[];
  } | null;
}

export const ISO_COLOURS = {
  tileTop: '#7c8a6b',
  sideLeft: '#6f5b47',
  sideRight: '#54432f',
  grid: 'rgba(0, 0, 0, 0.28)',
  hover: 'rgba(255, 255, 255, 0.28)',
  dropAllowed: 'rgba(96, 200, 120, 0.45)',
  dropBlocked: 'rgba(220, 80, 70, 0.5)',
  dropOutOfReach: 'rgba(235, 170, 60, 0.5)',
  reach: 'rgba(80, 150, 255, 0.3)',
  path: 'rgba(80, 150, 255, 0.6)',
  area: 'rgba(235, 95, 50, 0.42)',
  zone: 'rgba(124, 92, 196, 0.34)',
  zoneWall: 'rgba(70, 60, 110, 0.7)',
  zoneHot: 'rgba(230, 110, 30, 0.3)',
  zoneLabel: 'rgba(0, 0, 0, 0.72)',
  zoneText: '#ffffff',
  difficult: 'rgba(92, 64, 38, 0.38)',
  impassable: 'rgba(28, 24, 30, 0.5)',
  impassableCross: 'rgba(235, 225, 210, 0.85)',
  sightClear: 'rgba(96, 200, 120, 0.95)',
  sightCover: 'rgba(235, 170, 60, 0.95)',
  sightBlocked: 'rgba(220, 80, 70, 0.95)',
} as const;

function tracePolygon(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
}

function traceDiamond(ctx: CanvasRenderingContext2D, diamond: Diamond): void {
  tracePolygon(ctx, [diamond.top, diamond.right, diamond.bottom, diamond.left]);
}

/** Whether a tile's column, from its top face down to the ground, can be on the canvas. */
function onCanvas(
  diamond: Diamond,
  drop: number,
  camera: IsoCamera,
  canvas: { width: number; height: number }
): boolean {
  const left = diamond.left.x * camera.zoom + camera.pan.x;
  const right = diamond.right.x * camera.zoom + camera.pan.x;
  const top = diamond.top.y * camera.zoom + camera.pan.y;
  const bottom = (diamond.bottom.y + drop) * camera.zoom + camera.pan.y;
  return right >= 0 && left <= canvas.width && bottom >= 0 && top <= canvas.height;
}

/** Lay one cell of the map picture over a tile's top face. */
function drawTileTop(
  ctx: CanvasRenderingContext2D,
  cell: Cell,
  height: number,
  scene: IsoScene
): void {
  const { view, mapImage } = scene;
  if (!mapImage || mapImage.naturalWidth === 0) {
    traceDiamond(ctx, cellDiamond(cell, height, view));
    ctx.fillStyle = ISO_COLOURS.tileTop;
    ctx.fill();
    return;
  }
  // The picture's cell, seen from above, has its top-left corner at the
  // cell's north-west corner. Map the unit square onto the projected face.
  const origin = projectPoint(cell.x, cell.y + 1, height, view);
  const east = projectPoint(cell.x + 1, cell.y + 1, height, view);
  const south = projectPoint(cell.x, cell.y, height, view);
  const cellW = mapImage.naturalWidth / view.cols;
  const cellH = mapImage.naturalHeight / view.rows;
  ctx.save();
  ctx.transform(
    east.x - origin.x,
    east.y - origin.y,
    south.x - origin.x,
    south.y - origin.y,
    origin.x,
    origin.y
  );
  // A hair wider than the face, so neighbouring tiles leave no seam.
  ctx.drawImage(
    mapImage,
    cell.x * cellW,
    (view.rows - 1 - cell.y) * cellH,
    cellW,
    cellH,
    -0.01,
    -0.01,
    1.02,
    1.02
  );
  ctx.restore();
}

/** The two faces of a raised tile that look towards the viewer. */
function drawTileSides(ctx: CanvasRenderingContext2D, diamond: Diamond, drop: number): void {
  if (drop <= 0) return;
  const down = (point: Point): Point => ({ x: point.x, y: point.y + drop });
  tracePolygon(ctx, [diamond.left, diamond.bottom, down(diamond.bottom), down(diamond.left)]);
  ctx.fillStyle = ISO_COLOURS.sideLeft;
  ctx.fill();
  tracePolygon(ctx, [diamond.bottom, diamond.right, down(diamond.right), down(diamond.bottom)]);
  ctx.fillStyle = ISO_COLOURS.sideRight;
  ctx.fill();
}

/** Tint the top faces of a footprint. */
/** An impassable square: darkened, with a cross from corner to corner. */
function drawImpassable(ctx: CanvasRenderingContext2D, diamond: Diamond, zoom: number): void {
  traceDiamond(ctx, diamond);
  ctx.fillStyle = ISO_COLOURS.impassable;
  ctx.fill();
  const inset = (from: Point, to: Point) => ({ x: from.x + (to.x - from.x) * 0.25, y: from.y + (to.y - from.y) * 0.25 });
  ctx.beginPath();
  const a = inset(diamond.top, diamond.bottom);
  const b = inset(diamond.bottom, diamond.top);
  const c = inset(diamond.left, diamond.right);
  const d = inset(diamond.right, diamond.left);
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.moveTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.save();
  ctx.strokeStyle = ISO_COLOURS.impassableCross;
  ctx.lineWidth = 2 / zoom;
  ctx.stroke();
  ctx.restore();
}

function tintFootprint(
  ctx: CanvasRenderingContext2D,
  cell: Cell,
  size: { width: number; height: number },
  colour: string,
  scene: IsoScene
): void {
  ctx.fillStyle = colour;
  for (let dy = 0; dy < size.height; dy++) {
    for (let dx = 0; dx < size.width; dx++) {
      const target = { x: cell.x + dx, y: cell.y + dy };
      traceDiamond(
        ctx,
        cellDiamond(target, heightAt(scene.heights, target.x, target.y), scene.view)
      );
      ctx.fill();
    }
  }
}

/**
 * Draw the whole scene. The canvas is cleared first; `canvas` is its size in
 * the same pixels the camera's pan is measured in.
 */
export function drawIsoScene(
  ctx: CanvasRenderingContext2D,
  scene: IsoScene,
  camera: IsoCamera,
  canvas: { width: number; height: number }
): void {
  const { view, heights } = scene;
  const { stepH } = isoMetrics(view.gridSize);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(camera.zoom, 0, 0, camera.zoom, camera.pan.x, camera.pan.y);

  // Which tokens are drawn straight after which cell.
  const standingOn = new Map<string, IsoToken[]>();
  const stand = (token: IsoToken) => {
    const anchor = standAnchor(token, scene);
    const key = `${anchor.x},${anchor.y}`;
    const list = standingOn.get(key);
    if (list) list.push(token);
    else standingOn.set(key, [token]);
  };
  for (const token of scene.tokens) stand(token);
  // The held token's ghost stands where it would be put down.
  const ghost: IsoToken | null = scene.drop
    ? {
        ...scene.drop.token,
        cell: scene.drop.cell,
        facing: scene.drop.facing ?? scene.drop.token.facing,
        walk: undefined,
        alpha: 0.6,
      }
    : null;
  if (ghost) stand(ghost);

  // The cells under every footprint the token could stop on, and under the
  // way to the pointed one.
  const reachCells = new Set<string>();
  const pathCells = new Set<string>();
  if (scene.reach) {
    const { size } = scene.reach;
    const cover = (into: Set<string>, origin: Cell) => {
      for (let dy = 0; dy < size.height; dy++) {
        for (let dx = 0; dx < size.width; dx++) into.add(`${origin.x + dx},${origin.y + dy}`);
      }
    };
    for (const stop of scene.reach.stops) {
      const [x, y] = stop.split(',').map(Number);
      cover(reachCells, { x, y });
    }
    for (const step of scene.reach.path) cover(pathCells, step);
  }

  const tinted = (cell: Cell, origin: Cell, size: { width: number; height: number }) =>
    cell.x >= origin.x &&
    cell.y >= origin.y &&
    cell.x < origin.x + size.width &&
    cell.y < origin.y + size.height;

  const dim = scene.sight ? paintSight(ctx, scene.sight, scene, camera, frontSteps) : null;
  const walls = scene.walls?.size
    ? paintWalls(ctx, scene.walls, view, camera.zoom, scene.pointedDoorId)
    : null;
  ctx.lineWidth = 1 / camera.zoom;
  const outline = (diamond: Diamond) => {
    if (!scene.showGrid) return;
    traceDiamond(ctx, diamond);
    ctx.lineWidth = 1 / camera.zoom;
    ctx.strokeStyle = ISO_COLOURS.grid;
    ctx.stroke();
  };
  const painter = scene.built
    ? paintBuiltScene(
        ctx,
        scene.built,
        {
          view,
          heights,
          hasPicture: Boolean(scene.mapImage?.naturalWidth),
          showGrid: scene.showGrid,
          figures: ghost ? [...scene.tokens, ghost] : scene.tokens,
          dim,
        },
        camera,
        canvas,
        (cell, height) => drawTileTop(ctx, cell, height, scene)
      )
    : dim
      ? paintPlainBoard(view, heights, dim, {
          tile: (cell, height, diamond) => {
            drawTileSides(ctx, diamond, height * stepH);
            drawTileTop(ctx, cell, height, scene);
          },
          grid: outline,
          onCanvas: (diamond) => onCanvas(diamond, 0, camera, canvas),
        })
      : null;

  for (const cell of drawOrder(view)) {
    const height = heightAt(heights, cell.x, cell.y);
    const diamond = cellDiamond(cell, height, view);
    const drop = height * stepH;
    const tokens = standingOn.get(`${cell.x},${cell.y}`);
    // A token stands above its tile, so the tile being off the canvas does
    // not mean the token is; draw those tiles anyway.
    if (!tokens && !painter?.holds(`${cell.x},${cell.y}`) && !walls?.holds(`${cell.x},${cell.y}`) && !onCanvas(diamond, drop, camera, canvas)) continue;

    if (painter) painter.tile(cell, height, diamond);
    else {
      drawTileSides(ctx, diamond, drop);
      drawTileTop(ctx, cell, height, scene);
    }
    if (!painter) outline(diamond);
    const key = `${cell.x},${cell.y}`;
    const known = isKnown(scene.sight, cell);
    if (isDifficult(scene.heights, cell.x, cell.y))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.difficult, scene);
    if (isBlocked(scene.heights, cell.x, cell.y) && !painter?.closedByScenery(cell))
      drawImpassable(ctx, diamond, camera.zoom);
    if (scene.zones?.some((zone) => zone.blocks && zone.cells.has(key)))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.zoneWall, scene);
    else if (scene.zones?.some((zone) => zone.cells.has(key)))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.zone, scene);
    else if (scene.zones?.some((zone) => zone.hot?.has(key)))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.zoneHot, scene);
    if (scene.area?.has(key))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.area, scene);
    else if (known && pathCells.has(key))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.path, scene);
    else if (known && reachCells.has(key))
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.reach, scene);
    if (scene.drop && tinted(cell, scene.drop.cell, scene.drop.token.size)) {
      tintFootprint(
        ctx,
        cell,
        { width: 1, height: 1 },
        scene.drop.blocked
          ? ISO_COLOURS.dropBlocked
          : scene.drop.outOfReach
            ? ISO_COLOURS.dropOutOfReach
            : ISO_COLOURS.dropAllowed,
        scene
      );
    } else if (scene.hoverCell && scene.hoverCell.x === cell.x && scene.hoverCell.y === cell.y) {
      tintFootprint(ctx, cell, { width: 1, height: 1 }, ISO_COLOURS.hover, scene);
    }
    walls?.draw(key, false);
    painter?.props(key);
    if (tokens) {
      for (const token of tokens) {
        if (dim) dim.token(token);
        else drawStandingToken(ctx, token, scene, camera.zoom);
      }
    }
    walls?.draw(key, true);
  }

  painter?.finish();
  drawTokenLabels(ctx, scene.tokens, scene, {
    zoom: camera.zoom,
    pixelRatio: scene.pixelRatio,
    pointedId: scene.pointedId,
    memory: scene.labelMemory,
  });

  // Each spell area's name, over its centre square (or its caster), above everything on the board.
  for (const zone of scene.zones ?? []) {
    if (!zone.label) continue;
    const top = cellDiamond(zone.label, heightAt(heights, zone.label.x, zone.label.y), view).top;
    const fontSize = Math.max(10, 11 / camera.zoom);
    ctx.font = `bold ${fontSize}px 'Inter', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pad = 4 / camera.zoom;
    const w = ctx.measureText(zone.spell).width;
    const h = fontSize + pad * 2;
    ctx.fillStyle = ISO_COLOURS.zoneLabel;
    ctx.fillRect(top.x - w / 2 - pad, top.y - h, w + pad * 2, h);
    ctx.fillStyle = ISO_COLOURS.zoneText;
    ctx.fillText(zone.spell, top.x, top.y - h / 2);
  }

  // Over everything, so the line reads even where a tile hides one end.
  if (scene.sightLine) {
    const { from, to, colour } = scene.sightLine;
    const a = tokenBodyCentre(from, scene);
    const b = tokenBodyCentre(to, scene);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
    ctx.lineWidth = 2.5 / camera.zoom;
    ctx.strokeStyle = colour;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
