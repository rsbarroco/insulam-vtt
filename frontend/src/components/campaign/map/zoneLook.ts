// ============================================
// How a spell's area looks on the map
//
// Each lasting area is coloured by what it does: its damage type, or the
// stuff it is made of. Colour alone would not tell them apart for everyone,
// so each kind also has its own hatching and its own edge, and the spell's
// name stands at the edge of its area. Both views draw from here.
//
// Pure.
// ============================================

import type { SpellZone } from '@/types';
import type { Cell } from '@/utils/areaSquares';

/** The marks drawn over each square of an area. */
export type ZonePattern = 'rising' | 'falling' | 'cross' | 'dots' | 'level' | 'chevrons' | 'plain';

export interface ZoneLook {
  /** The colour, as `r, g, b`. */
  rgb: string;
  pattern: ZonePattern;
  /** The edge's dashes and gaps, in screen pixels; none for a solid edge. */
  dash: readonly number[];
}

const FIRE: ZoneLook = { rgb: '232, 90, 24', pattern: 'chevrons', dash: [] };
const COLD: ZoneLook = { rgb: '110, 190, 235', pattern: 'cross', dash: [] };
const RADIANT: ZoneLook = { rgb: '240, 200, 70', pattern: 'dots', dash: [2, 4] };
const NECROTIC: ZoneLook = { rgb: '120, 60, 130', pattern: 'falling', dash: [2, 4] };
const POISON: ZoneLook = { rgb: '120, 175, 40', pattern: 'dots', dash: [6, 4] };
const PLANTS: ZoneLook = { rgb: '60, 130, 60', pattern: 'cross', dash: [6, 4] };
const BLADES: ZoneLook = { rgb: '175, 185, 200', pattern: 'rising', dash: [] };
const FORCE: ZoneLook = { rgb: '124, 92, 196', pattern: 'level', dash: [] };
const STONE: ZoneLook = { rgb: '120, 108, 96', pattern: 'rising', dash: [] };
const SHADOW: ZoneLook = { rgb: '20, 16, 32', pattern: 'falling', dash: [10, 4] };
const MIST: ZoneLook = { rgb: '205, 212, 220', pattern: 'level', dash: [6, 4] };
const WEBS: ZoneLook = { rgb: '225, 225, 215', pattern: 'cross', dash: [2, 3] };
const OIL: ZoneLook = { rgb: '110, 86, 40', pattern: 'level', dash: [2, 3] };
const HUSH: ZoneLook = { rgb: '90, 130, 150', pattern: 'plain', dash: [10, 6] };
/** An area with no look of its own. */
const OTHER: ZoneLook = FORCE;

/** Every spell the server keeps an area for (its ROWS, rules/dnd/spellZones.ts); a test holds the two together. */
export const SPELL_LOOKS: Readonly<Record<string, ZoneLook>> = {
  'spirit-guardians': RADIANT,
  'conjure-woodland-beings': FORCE,
  moonbeam: RADIANT,
  'spike-growth': PLANTS,
  'stinking-cloud': POISON,
  web: WEBS,
  grease: OIL,
  'sleet-storm': COLD,
  'black-tentacles': SHADOW,
  cloudkill: POISON,
  'incendiary-cloud': FIRE,
  'insect-plague': { ...POISON, rgb: '150, 120, 40', pattern: 'chevrons' },
  entangle: PLANTS,
  'wall-of-fire': FIRE,
  'blade-barrier': BLADES,
  'wall-of-thorns': PLANTS,
  'wall-of-force': FORCE,
  'prismatic-wall': RADIANT,
  'wind-wall': FORCE,
  'wall-of-stone': STONE,
  'wall-of-ice': COLD,
  silence: HUSH,
  darkness: SHADOW,
  'fog-cloud': MIST,
};

/** A damage type its caster chose in place of the spell's own (Spirit Guardians' Necrotic). */
const TYPE_LOOKS: Readonly<Record<string, ZoneLook>> = {
  fire: FIRE,
  cold: COLD,
  radiant: RADIANT,
  necrotic: NECROTIC,
  poison: POISON,
  force: FORCE,
};

export function zoneLook(zone: Pick<SpellZone, 'spell' | 'damageType'>): ZoneLook {
  const id = zone.spell
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-');
  return TYPE_LOOKS[zone.damageType?.toLowerCase() ?? ''] ?? SPELL_LOOKS[id] ?? OTHER;
}

export interface PlanePoint {
  x: number;
  y: number;
}

/** The marks of a pattern on one square, as lines between corners measured 0 to 1; a dot is a line of no length. */
const MARKS: Readonly<
  Record<ZonePattern, ReadonlyArray<readonly [number, number, number, number]>>
> = {
  plain: [],
  rising: [
    [0, 0.5, 0.5, 0],
    [0, 1, 1, 0],
    [0.5, 1, 1, 0.5],
  ],
  falling: [
    [0.5, 0, 1, 0.5],
    [0, 0, 1, 1],
    [0, 0.5, 0.5, 1],
  ],
  cross: [
    [0, 1, 1, 0],
    [0, 0, 1, 1],
  ],
  dots: [
    [0.25, 0.25, 0.25, 0.25],
    [0.75, 0.75, 0.75, 0.75],
  ],
  level: [
    [0, 0.25, 1, 0.25],
    [0, 0.75, 1, 0.75],
  ],
  chevrons: [
    [0.15, 0.45, 0.5, 0.15],
    [0.5, 0.15, 0.85, 0.45],
    [0.15, 0.9, 0.5, 0.6],
    [0.5, 0.6, 0.85, 0.9],
  ],
};

const SIDES: ReadonlyArray<{ beyond: readonly [number, number]; line: readonly number[] }> = [
  { beyond: [0, -1], line: [0, 0, 1, 0] },
  { beyond: [0, 1], line: [0, 1, 1, 1] },
  { beyond: [-1, 0], line: [0, 0, 0, 1] },
  { beyond: [1, 0], line: [1, 0, 1, 1] },
];

/**
 * Draw one square of an area: its tint, its marks, and its edge where the
 * area ends. `at` places a point of the square, its corners measured 0 to 1,
 * so the same code draws the flat map and the tilted one.
 */
export function drawZoneSquare(
  ctx: CanvasRenderingContext2D,
  cell: Cell,
  zone: {
    look: ZoneLook;
    has: (x: number, y: number) => boolean;
    /** A wall nobody moves through is drawn solid, and the heat beside a wall faint. */
    weight?: 'solid' | 'faint';
  },
  at: (u: number, v: number) => PlanePoint,
  pixel: number
): void {
  const { look, weight } = zone;
  const line = ([x1, y1, x2, y2]: readonly number[]) => {
    const from = at(x1, y1);
    const to = at(x2, y2);
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  };
  ctx.save();
  ctx.fillStyle = `rgba(${look.rgb}, ${weight === 'solid' ? 0.68 : weight === 'faint' ? 0.16 : 0.28})`;
  const corners = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (const corner of corners.slice(1)) ctx.lineTo(corner.x, corner.y);
  ctx.closePath();
  ctx.fill();
  if (weight !== 'faint' && MARKS[look.pattern].length > 0) {
    ctx.strokeStyle = `rgba(${look.rgb}, 0.6)`;
    ctx.lineCap = 'round';
    ctx.lineWidth = (look.pattern === 'dots' ? 4 : 1.25) * pixel;
    ctx.beginPath();
    for (const mark of MARKS[look.pattern]) line(mark);
    ctx.stroke();
  }
  // The edge, on a dark line so that it stands out on any map.
  const edges = SIDES.filter(({ beyond }) => !zone.has(cell.x + beyond[0], cell.y + beyond[1]));
  if (weight !== 'faint' && edges.length > 0) {
    ctx.lineCap = 'butt';
    for (const [colour, width, dash] of [
      ['rgba(0, 0, 0, 0.45)', 4, []],
      [`rgba(${look.rgb}, 1)`, 2.5, look.dash],
    ] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * pixel;
      ctx.setLineDash(dash.map((length) => length * pixel));
      ctx.beginPath();
      for (const { line: side } of edges) line(side);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Write each area's name on its edge: at the first of `spots` where it covers
 * nobody (`standing`, the bodies on the board), or the first of them when all
 * are taken. Names that would fall on each other are stacked.
 */
export function drawZoneNames(
  ctx: CanvasRenderingContext2D,
  zones: ReadonlyArray<{ spell: string; look: ZoneLook; spots: readonly PlanePoint[] }>,
  pixel: number,
  standing: readonly Box[] = []
): void {
  const written: Box[] = [];
  ctx.save();
  const fontSize = 11 * pixel;
  ctx.font = `bold ${fontSize}px 'Inter', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { spell, look, spots } of zones) {
    if (spots.length === 0) continue;
    const w = ctx.measureText(spell).width + 10 * pixel;
    const h = fontSize + 6 * pixel;
    const at = (spot: PlanePoint): Box => ({ x: spot.x - w / 2, y: spot.y - h / 2, w, h });
    const box = at(
      spots.find((spot) => ![...standing, ...written].some((other) => overlap(at(spot), other))) ??
        spots[0]
    );
    while (written.some((other) => overlap(box, other))) box.y -= h;
    written.push(box);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(box.x, box.y, w, h);
    ctx.strokeStyle = `rgba(${look.rgb}, 1)`;
    ctx.lineWidth = 1.5 * pixel;
    ctx.strokeRect(box.x, box.y, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(spell, box.x + w / 2, box.y + h / 2);
  }
  ctx.restore();
}

/**
 * Where an area's name can go, best first: the middle of its edge at the top
 * of the screen, that edge's ends, then the same at the bottom, then its sides.
 */
export function edgeSpots(points: readonly PlanePoint[]): PlanePoint[] {
  if (points.length === 0) return [];
  const row = (y: number): PlanePoint[] => {
    const xs = points.filter((point) => Math.abs(point.y - y) < 1e-6).map((point) => point.x);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    return [(left + right) / 2, left, right].map((x) => ({ x, y }));
  };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const sides = [Math.min(...xs), Math.max(...xs)].map((x) => ({ x, y: (top + bottom) / 2 }));
  return [...row(top), ...row(bottom), ...sides];
}
