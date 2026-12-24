// ============================================
// What a viewer may be shown of the tactical board
//
// Each square is unknown, remembered or seen. An unknown square is nothing
// but darkness at ground level: its height, ground, scenery and marks are
// taken out of what the view is given (shownHeights, shownScene), so nothing
// that draws, picks or measures can let them slip. A remembered one keeps its
// terrain, dimmed, and shows nothing that happens there now.
//
// Two things hide squares, as in the top-down view: the DM's fog, and on a
// lit map what the viewer's tokens see now or have seen before.
//
// Squares here are numbered as heights are, row by row from the bottom left.
// Fog, explored memory and samples are numbered from the top left.
//
// Pure: no React, no canvas.
// ============================================

import type { MapScene } from '@/utils/mapScene';
import { propSize } from '@/utils/mapScene';
import { propRule } from '@/utils/sceneRules';
import type { HeightGrid } from './heightGrid';
import type { Cell } from './projection';
import type { SightRaster } from './sightRaster';

export const UNKNOWN = 0;
export const REMEMBERED = 1;
export const SEEN = 2;

/** The colour of what is not known, as in the top-down view. */
export const DARK = [15, 12, 25] as const;
/** The veil over what is only remembered: grey, so colours fade under it. */
const MEMORY = [38, 35, 48] as const;
const MEMORY_VEIL = 0.72;
/** The DM's fog, which hides nothing from the DM. */
const DM_FOG_VEIL = 0.42;

export interface SceneSight {
  readonly cols: number;
  readonly rows: number;
  /** UNKNOWN, REMEMBERED or SEEN for each square. */
  readonly cells: Uint8Array;
  /** How dark a thing standing on each square is, 0 to 1. */
  readonly shade: Float32Array;
  /** The veil laid over the board: `per` samples to a square's side, from the top left, as RGBA. */
  readonly veil: { readonly per: number; readonly data: Uint8ClampedArray };
  /** The map is dark but for its lights, so lamps and fires glow. */
  readonly night: boolean;
}

export interface SightInput {
  readonly cols: number;
  readonly rows: number;
  /** Squares the fog leaves clear; null on a map without fog. */
  readonly revealed: ReadonlySet<number> | null;
  /** Squares the viewer's own tokens stand on, clear whatever the fog says. */
  readonly own: ReadonlySet<number>;
  /** What the viewer sees and how well, on a map with dynamic lighting. */
  readonly raster: SightRaster | null;
  /** Squares the viewer has seen before, on a map that remembers them. */
  readonly explored: ReadonlySet<number> | null;
  readonly night: boolean;
  /** Light sources to colour the lit ground by, in map pixels. */
  readonly glows?: readonly {
    readonly x: number;
    readonly y: number;
    readonly reach: number;
    readonly colour: string;
  }[];
  readonly gridSize: number;
}

/** Samples to a square's side on a map without lighting, where only edges need them. */
const FOG_PER = 4;

const hex = (colour: string): [number, number, number] => {
  const n = parseInt(colour.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function sceneSight(input: SightInput): SceneSight {
  const { cols, rows, revealed, own, raster, explored } = input;
  const cells = new Uint8Array(cols * rows);
  const shade = new Float32Array(cols * rows);
  const per = raster?.per ?? FOG_PER;
  const width = cols * per;
  const height = rows * per;
  const dark = new Float32Array(width * height);
  const grey = new Uint8Array(width * height);

  for (let down = 0; down < rows; down++) {
    for (let x = 0; x < cols; x++) {
      const fogCell = down * cols + x;
      const cell = (rows - 1 - down) * cols + x;
      const open = !revealed || revealed.has(fogCell) || own.has(fogCell);
      const remembered = explored?.has(fogCell) ?? false;
      let seen = !raster;
      let total = 0;
      for (let j = down * per; j < (down + 1) * per; j++) {
        for (let i = j * width + x * per, end = i + per; i < end; i++) {
          let veil = 0;
          if (raster) {
            if (raster.seen[i]) seen = true;
            veil = 1 - raster.lit[i];
            if (remembered && veil > MEMORY_VEIL) {
              veil = MEMORY_VEIL;
              grey[i] = 1;
            }
          }
          dark[i] = open ? veil : 1;
          total += veil;
        }
      }
      cells[cell] = !open ? UNKNOWN : seen ? SEEN : remembered ? REMEMBERED : UNKNOWN;
      shade[cell] = cells[cell] === UNKNOWN ? 1 : total / (per * per);
      if (cells[cell] === UNKNOWN && open) {
        for (let j = down * per; j < (down + 1) * per; j++)
          dark.fill(1, j * width + x * per, j * width + (x + 1) * per);
      }
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const soft = soften(dark, width, height);
  const step = input.gridSize / per;
  // Light colours what it shows: a thin wash over the ground, fainter towards
  // its edge and the less is seen. Added up over the lights, as red, green, blue.
  const washes = new Float32Array(raster && input.glows?.length ? width * height * 4 : 0);
  for (const glow of raster ? (input.glows ?? []) : []) {
    const [r, g, b] = hex(glow.colour);
    const from = (at: number) => Math.max(0, Math.floor((at - glow.reach) / step));
    const to = (at: number, end: number) => Math.min(end, Math.ceil((at + glow.reach) / step));
    for (let j = from(glow.y); j < to(glow.y, height); j++) {
      for (let i = from(glow.x); i < to(glow.x, width); i++) {
        const at = j * width + i;
        if (!raster!.seen[at] || soft[at] >= 0.9) continue;
        const far = Math.hypot((i + 0.5) * step - glow.x, (j + 0.5) * step - glow.y) / glow.reach;
        if (far >= 1) continue;
        const wash = 0.3 * (1 - far) * (1 - far) * (1 - soft[at] * 0.6);
        washes[at * 4] = r * wash + washes[at * 4] * (1 - wash);
        washes[at * 4 + 1] = g * wash + washes[at * 4 + 1] * (1 - wash);
        washes[at * 4 + 2] = b * wash + washes[at * 4 + 2] * (1 - wash);
        washes[at * 4 + 3] = wash + washes[at * 4 + 3] * (1 - wash);
      }
    }
  }
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const at = j * width + i;
      const veil = soft[at];
      const base = grey[at] ? MEMORY : DARK;
      const wash = washes[at * 4 + 3] || 0;
      const under = veil * (1 - wash);
      const alpha = wash + under;
      if (alpha <= 0) continue;
      for (let c = 0; c < 3; c++)
        data[at * 4 + c] = ((washes[at * 4 + c] || 0) + base[c] * under) / alpha;
      data[at * 4 + 3] = alpha * 255;
    }
  }
  return { cols, rows, cells, shade, veil: { per, data }, night: input.night };
}

/** Each sample the mean of the nine round it, so the veil has no steps. */
function soften(from: Float32Array, width: number, height: number): Float32Array {
  const across = new Float32Array(from.length);
  const out = new Float32Array(from.length);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const at = j * width + i;
      across[at] = (from[at - (i > 0 ? 1 : 0)] + from[at] + from[at + (i < width - 1 ? 1 : 0)]) / 3;
    }
  }
  for (let j = 0; j < height; j++) {
    const up = j > 0 ? width : 0;
    const down = j < height - 1 ? width : 0;
    for (let i = 0; i < width; i++) {
      const at = j * width + i;
      out[at] = (across[at - up] + across[at] + across[at + down]) / 3;
    }
  }
  return out;
}

/** The DM's own view of a fogged map: everything shown, with a tint where players see nothing. */
export function dmFogSight(
  cols: number,
  rows: number,
  revealed: readonly boolean[]
): SceneSight | null {
  if (revealed.length !== cols * rows || revealed.every(Boolean)) return null;
  const data = new Uint8ClampedArray(cols * rows * 4);
  revealed.forEach((clear, at) => {
    if (!clear) data.set([...DARK, DM_FOG_VEIL * 255], at * 4);
  });
  return {
    cols,
    rows,
    cells: new Uint8Array(cols * rows).fill(SEEN),
    shade: new Float32Array(cols * rows),
    veil: { per: 1, data },
    night: false,
  };
}

/** What a square is to the viewer. Everything is seen where nothing is hidden. */
export function cellSight(sight: SceneSight | null | undefined, cell: Cell): number {
  if (!sight) return SEEN;
  if (cell.x < 0 || cell.y < 0 || cell.x >= sight.cols || cell.y >= sight.rows) return UNKNOWN;
  return sight.cells[cell.y * sight.cols + cell.x];
}

export const isKnown = (sight: SceneSight | null | undefined, cell: Cell): boolean =>
  cellSight(sight, cell) !== UNKNOWN;

/** Whether a sight hides nothing and darkens nothing, so the board can be drawn as if there were none. */
export function showsAll(sight: SceneSight): boolean {
  if (sight.cells.some((cell) => cell !== SEEN)) return false;
  const { data } = sight.veil;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 2) return false;
  return true;
}

/** Which squares are known, 1 or 0. Remembered and seen ones alike. */
export function knownSquares(sight: SceneSight): Uint8Array {
  return sight.cells.map((cell) => (cell === UNKNOWN ? 0 : 1));
}

/** The heights with nothing said of unknown squares: flat, and without marks. */
export function shownHeights(heights: HeightGrid, known: Uint8Array): HeightGrid {
  const only = (values: readonly number[]) => values.map((value, i) => (known[i] ? value : 0));
  return {
    ...heights,
    heights: only(heights.heights),
    ...(heights.difficult ? { difficult: only(heights.difficult) } : {}),
    ...(heights.blocked ? { blocked: only(heights.blocked) } : {}),
  };
}

/**
 * Heights to work out movement by: an unknown square is taken to be as high
 * as the known ground nearest to it. Walking into the dark then costs what
 * open, level ground does, and no climb or fall is made up at its edge.
 */
export function guessedHeights(heights: HeightGrid, known: Uint8Array): HeightGrid {
  const shown = shownHeights(heights, known);
  const { cols, rows } = heights;
  const filled = [...shown.heights];
  const done = known.slice();
  let edge: number[] = [];
  known.forEach((is, at) => {
    if (is) edge.push(at);
  });
  while (edge.length > 0) {
    const next: number[] = [];
    for (const at of edge) {
      const x = at % cols;
      const y = Math.floor(at / cols);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        const to = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || done[to]) continue;
        done[to] = 1;
        filled[to] = filled[at];
        next.push(to);
      }
    }
    edge = next;
  }
  return { ...shown, heights: filled };
}

/**
 * The pieces that stop sight and are seen from outside, by id. The squares
 * behind their near side are unknown, or all of them for a house with walls
 * round it, and the piece is shown whole all the same. Not one with a square
 * under the fog: that part is not the viewer's to know of. `clear` holds the
 * squares out of the fog, counted from the top left; null without fog.
 */
export function solidInSight(
  scene: MapScene,
  known: Uint8Array,
  clear: ReadonlySet<number> | null
): ReadonlySet<string> {
  const { cols, rows } = scene;
  const solid = new Set<string>();
  for (const prop of scene.props) {
    if (!prop.room && !(scene.rules && propRule(prop).sight)) continue;
    const { width, height } = propSize(prop);
    let fogged = false;
    let seen = false;
    for (let y = prop.y - 1; y <= prop.y + height; y++) {
      for (let x = prop.x - 1; x <= prop.x + width; x++) {
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const inside = x >= prop.x && y >= prop.y && x < prop.x + width && y < prop.y + height;
        if (inside && clear && !clear.has((rows - 1 - y) * cols + x)) fogged = true;
        if ((inside || prop.room) && known[y * cols + x]) seen = true;
      }
    }
    if (seen && !fogged) solid.add(prop.id);
  }
  return solid;
}

/**
 * The scene with only the scenery that stands on a known square, and what is
 * seen whole. The same scene when that is all of it.
 */
export function shownScene(
  scene: MapScene,
  known: Uint8Array,
  whole?: ReadonlySet<string>
): MapScene {
  const props = scene.props.filter((prop) => {
    if (whole?.has(prop.id)) return true;
    const { width, height } = propSize(prop);
    for (let y = prop.y; y < prop.y + height; y++)
      for (let x = prop.x; x < prop.x + width; x++) if (known[y * scene.cols + x]) return true;
    return false;
  });
  return props.length === scene.props.length ? scene : { ...scene, props };
}

/** A spell's area as a viewer may know of it: only the squares they see now. Areas out of sight go. */
export function zonesInSight<T extends { cells: readonly Cell[]; hot?: readonly Cell[] }>(
  zones: readonly T[],
  sight: SceneSight | null
): readonly T[] {
  if (!sight) return zones;
  const inSight = (cell: Cell) => cellSight(sight, cell) === SEEN;
  return zones
    .map((zone) => ({
      ...zone,
      cells: zone.cells.filter(inSight),
      ...(zone.hot ? { hot: zone.hot.filter(inSight) } : {}),
    }))
    .filter((zone) => zone.cells.length > 0);
}
