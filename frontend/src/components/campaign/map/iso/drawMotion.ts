// ============================================
// Painting what sceneMotion.ts says is in the air
//
// drawIsoScene calls `cell` after a square is drawn and before what stands on
// it, so an area burns round the feet of creatures and behind the nearer ones;
// `over` once the board is done; and `remarks` last, over the names.
//
// Only squares this viewer sees now are drawn on, whatever covers them.
// ============================================

import { cellSight, SEEN, type SceneSight } from './sceneSight';
import { GROUNDS } from '@/utils/mapScene';
import type { BuiltScene } from './drawTerrain';
import {
  drawAreaCell,
  drawBlow,
  drawGathering,
  drawGlint,
  drawImpact,
  drawMissile,
  drawZoneCell,
  lookOfZone,
} from './effectArt';
import { clear, hash } from './artColour';
import { tokenBodyCentre, tokenFoot, type IsoToken } from './drawFigures';
import { heightAt, type HeightGrid } from './heightGrid';
import { projectPoint, type Cell, type Diamond, type IsoView, type Point } from './projection';
import {
  CELL_MS,
  REMARK_MS,
  ROUND_TICKS,
  type Remark,
  type Saying,
  type SceneMotion,
  type Spot,
} from './sceneMotion';

type Ctx = CanvasRenderingContext2D;

export interface MotionPainter {
  cell(ctx: Ctx, cell: Cell, diamond: Diamond): void;
  over(ctx: Ctx): void;
  remarks(ctx: Ctx, zoom: number, pixelRatio: number): void;
}

/** What the painter is told of the scene. */
export interface MotionScene {
  readonly view: IsoView;
  readonly heights: HeightGrid | null;
  readonly tokens: readonly IsoToken[];
  readonly sight?: SceneSight | null;
  readonly built?: BuiltScene | null;
  readonly zones?: ReadonlyArray<{
    readonly spell: string;
    readonly cells: ReadonlySet<string>;
    readonly hot?: ReadonlySet<string>;
  }>;
}

const WATER = GROUNDS.indexOf('water');
const LAVA = GROUNDS.indexOf('lava');
const LIVELY = new Set(['campfire', 'lamp', 'banner']);
const livelyScenes = new WeakMap<object, boolean>();

/** Whether anything on a board moves besides its creatures: water, a fire, a lamp, a banner, a spell. */
export function isLively(built: BuiltScene | null | undefined, zones: readonly unknown[]): boolean {
  if (zones.length > 0) return true;
  if (!built) return false;
  let lively = livelyScenes.get(built.scene);
  if (lively === undefined) {
    const { ground, props } = built.scene;
    lively =
      props.some(({ kind }) => LIVELY.has(kind)) ||
      [...ground].some((kind) => kind === WATER || kind === LAVA);
    livelyScenes.set(built.scene, lively);
  }
  return lively;
}

const SAYINGS: Readonly<Record<Saying, { fill: string; edge: string; size: number }>> = {
  damage: { fill: '#ffffff', edge: '#7a1420', size: 21 },
  crit: { fill: '#ffe27a', edge: '#8a1420', size: 30 },
  miss: { fill: '#e6e8ee', edge: '#333846', size: 16 },
  saved: { fill: '#bfeaff', edge: '#1d4a68', size: 14 },
  heal: { fill: '#c9ffd3', edge: '#17592f', size: 21 },
  condition: { fill: '#ffd58a', edge: '#5e3408', size: 14 },
  plain: { fill: '#f1ece2', edge: '#443a3a', size: 14 },
};

export function motionPainter(motion: SceneMotion, now: number, scene: MotionScene): MotionPainter {
  const { view, heights, sight, built } = scene;
  const unit = view.gridSize;
  const full = motion.level === 'full';
  const beat = motion.beat(now) / ROUND_TICKS;
  const areas = motion.effects.filter((effect) => effect.kind === 'area');
  const zones = full
    ? (scene.zones ?? []).map(({ spell, cells, hot }) => ({
        look: lookOfZone(spell),
        cells,
        wall: hot !== undefined,
      }))
    : [];
  const byId = new Map(scene.tokens.map((token) => [token.id, token]));
  const seen = (cell: Cell) => !sight || cellSight(sight, cell) === SEEN;
  const ground = { view, heights };

  /** Where a spot is now, or null where this viewer does not see it. */
  const at = (spot: Spot): Point | null => {
    const token = spot.id === undefined ? undefined : byId.get(spot.id);
    if (token) return tokenBodyCentre(token, ground);
    const cell = { x: Math.floor(spot.x), y: Math.floor(spot.y) };
    if (!seen(cell)) return null;
    const p = projectPoint(spot.x, spot.y, heightAt(heights, cell.x, cell.y), view);
    return { x: p.x, y: p.y - unit * 0.3 };
  };
  /** The hands of someone: ahead of the middle and a little over it. */
  const hands = (spot: Spot, towards: Point | null): Point | null => {
    const middle = at(spot);
    const token = spot.id === undefined ? undefined : byId.get(spot.id);
    if (!middle || !token) return middle;
    const foot = tokenFoot(token, ground);
    const up = (foot.y - middle.y) * 0.25;
    const reach = unit * 0.4 * Math.max(token.size.width, token.size.height);
    const angle = towards ? Math.atan2(towards.y - middle.y, towards.x - middle.x) : 0;
    return {
      x: middle.x + (towards ? Math.cos(angle) * reach : 0),
      y: middle.y - up + (towards ? Math.sin(angle) * reach * 0.6 : 0),
    };
  };

  return {
    cell(ctx, cell, diamond) {
      if (!full && areas.length === 0) return;
      if (!seen(cell)) return;
      const key = `${cell.x},${cell.y}`;
      const seed = cell.y * view.cols + cell.x;
      if (full && built) {
        const kind = built.scene.ground[seed];
        if ((kind === WATER || kind === LAVA) && hash(seed, 5) < 0.75)
          drawGlint(ctx, diamond, unit, beat, seed, kind === LAVA);
      }
      for (const { look, cells, wall } of zones)
        if (cells.has(key)) drawZoneCell(ctx, look, diamond, unit, beat, seed, wall);
      for (const area of areas) {
        const delay = area.cells.get(key);
        if (delay === undefined) continue;
        if (area.still) {
          const t = (now - area.from) / area.ms;
          if (t < 0) continue;
          ctx.beginPath();
          for (const p of [diamond.top, diamond.right, diamond.bottom, diamond.left])
            ctx.lineTo(p.x, p.y);
          ctx.closePath();
          ctx.fillStyle = clear(area.look.colours[1], 0.45);
          ctx.fill();
          continue;
        }
        const t = (now - area.from - delay) / CELL_MS;
        drawAreaCell(
          ctx,
          area.look,
          diamond,
          unit,
          t,
          seed + area.seed * 997,
          area.tall,
          area.soft
        );
      }
    },
    over(ctx) {
      for (const effect of motion.effects) {
        const t = (now - effect.from) / effect.ms;
        if (t < 0 || t > 1) continue;
        ctx.save();
        switch (effect.kind) {
          case 'gather': {
            const p = hands(effect.at, null);
            if (p) drawGathering(ctx, effect.look, p, unit, t, effect.seed);
            break;
          }
          case 'missile': {
            const to = at(effect.end);
            const from = to && hands(effect.start, to);
            if (!to || !from) break;
            // A miss goes over the shoulder and is gone.
            const end = effect.wide
              ? {
                  x:
                    to.x +
                    (to.x - from.x) *
                      (unit / Math.max(unit, Math.hypot(to.x - from.x, to.y - from.y))) *
                      0.7,
                  y: to.y - unit * 0.55,
                }
              : to;
            if (effect.wide && t > 0.8) ctx.globalAlpha = (1 - t) * 5;
            drawMissile(ctx, effect.missile, effect.look, from, end, unit, t, effect.seed);
            break;
          }
          case 'blow': {
            const p = at(effect.at);
            const by = effect.by && at(effect.by);
            if (!p) break;
            const heading = by ? Math.atan2(p.y - by.y, p.x - by.x) : null;
            drawBlow(ctx, effect.type, p, heading, unit, t, effect.seed, effect.strong);
            break;
          }
          case 'impact': {
            const p = at(effect.at);
            if (p) drawImpact(ctx, effect.look, p, unit, t, effect.seed, effect);
            break;
          }
          case 'area':
            break;
        }
        ctx.restore();
      }
    },
    remarks(ctx, zoom, pixelRatio) {
      const px = pixelRatio / zoom;
      for (const remark of motion.remarks) {
        const place = remarkPlace(remark, now, full);
        if (!place) continue;
        const token = byId.get(remark.spot.id ?? '');
        // Over what this viewer no longer sees, nothing is said.
        const middle = token ? tokenBodyCentre(token, ground) : at(remark.spot);
        if (!middle) continue;
        const foot = token ? tokenFoot(token, ground) : middle;
        ctx.save();
        ctx.globalAlpha = place.alpha;
        ctx.translate(
          middle.x + (remark.row % 2 ? 1 : 0) * 6 * px,
          middle.y - (foot.y - middle.y) * 0.35 - (place.up + remark.row * 20) * px
        );
        ctx.scale(px * place.scale, px * place.scale);
        writeRemark(ctx, remark);
        ctx.restore();
      }
    },
  };
}

/** How high a remark has risen, how large and how solid it is; null before it is made. */
export function remarkPlace(
  { from }: Pick<Remark, 'from'>,
  now: number,
  moves: boolean
): { up: number; scale: number; alpha: number } | null {
  const t = (now - from) / REMARK_MS;
  if (t < 0 || t >= 1) return null;
  if (!moves) return { up: 12, scale: 1, alpha: 1 };
  const grow = Math.min(1, t * 9);
  return {
    up: 8 + 26 * (1 - (1 - t) ** 2),
    scale: t < 0.24 ? 0.6 + grow * 0.6 - Math.max(0, t - 0.11) * 1.5 : 1,
    alpha: t > 0.72 ? (1 - t) / 0.28 : 1,
  };
}

/** The words of a remark, round the origin, in CSS pixels. */
export function writeRemark(ctx: Ctx, { saying, text }: Pick<Remark, 'saying' | 'text'>): void {
  const { fill, edge, size } = SAYINGS[saying];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const write = (words: string, y: number, of: number) => {
    ctx.font = `800 ${of}px 'Inter', system-ui, sans-serif`;
    ctx.lineWidth = Math.max(3.5, of * 0.24);
    ctx.strokeStyle = edge;
    ctx.strokeText(words, 0, y);
    ctx.fillStyle = fill;
    ctx.fillText(words, 0, y);
  };
  if (saying === 'crit') {
    drawBurst(ctx, size);
    write('Critical!', -size * 0.92, 13);
  }
  write(text, 0, size);
}

/** The star behind a critical hit. */
function drawBurst(ctx: Ctx, size: number): void {
  ctx.beginPath();
  for (let i = 0; i < 22; i++) {
    const r = i % 2 === 0 ? size * (1.15 + (i % 4) * 0.09) : size * 0.8;
    const a = (i / 22) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * 0.86);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(190, 32, 40, 0.88)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(70, 8, 18, 0.9)';
  ctx.stroke();
}
