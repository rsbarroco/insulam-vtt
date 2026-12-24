// ============================================
// Spells that leave an area on the map (SRD 5.2.1)
//
// Spirit Guardians, Moonbeam, Web, Spike Growth and their kind create an
// area that lasts, and whose effect falls on a creature as it enters the area
// or starts or ends its turn there: "whenever the Emanation enters a
// creature's space and whenever a creature enters the Emanation or ends its
// turn there, the creature must make a Wisdom saving throw" (Spirit
// Guardians), "The first time a creature enters the webs on a turn or starts
// its turn there" (Web). As with spellConditions.ts, this is a table, one row
// a spell, checked against the catalogue's text by the tests.
//
// A zone is kept in the fight's state (initiativeState.ts, `zones`): its
// centre square, or its caster for an Emanation that moves with it, its shape
// and size from the spell, its save and DC, the slot it was cast with and the
// creatures its caster spared. It goes when its caster's concentration ends,
// when its duration (counted in rounds) runs out, when the fight ends or when
// the DM removes it.
//
// Which squares a zone covers is counted flat, the way an area aimed at a
// square is in combat.save: a Sphere or a Cylinder takes every creature
// within its radius of the square aimed at, a Cube the squares of its side
// laid round that square, an Emanation every creature within its size of its
// caster (but not the caster). Heights are not counted.
//
// Pure: the caller reads the tokens and the fight, and rolls with what
// comes back.
// ============================================

import { distanceFeet, type Standing } from '../../utils/boardSight';
import type { AreaOfEffect, DamageComponent } from './actions';
import type { DamageRoll, DamageType } from './damage';
import { findSpell, spellDamage, spellMechanics, type Spell } from './spells';

/** What a spell's area does, and when. */
export interface ZoneSpell {
  /** Its shape and size, as the spell writes them (a wall's: the longest straight wall it makes). */
  area: { shape: 'sphere' | 'cube' | 'cylinder' | 'emanation' | 'wall'; sizeFeet: number };
  /**
   * A wall: a line of squares from one square to another, up to `lineFeet` long, or a ring of squares round a square,
   * up to `ringFeet` across. `blocks`: nothing moves through its squares while it lasts (Wall of Force, Stone, Ice).
   * `hotSide`: its caster picks the side that burns (Wall of Fire), whose squares within 10 feet are kept with it.
   */
  wall?: { lineFeet: number; ringFeet: number; blocks?: true; hotSide?: true };
  /** Each foot moved into a square of the area costs this many feet more: 1 for Difficult Terrain, 3 for Wall of Thorns' 4 feet a foot. */
  difficult?: number;
  /** A creature it affects has its Speed halved while in it (Spirit Guardians): every foot moved there costs double. */
  halvesSpeed?: true;
  /** Its damage on entering or ending a turn there is dealt with no save (Wall of Fire); its save is the one as it appears. */
  burns?: true;
  /** The damage type of its later saves, where the spell names another than as it appears (Wall of Thorns' Slashing). */
  laterDamageType?: DamageType;
  /** The creatures in the area when it appears save as the spell is cast (combat.save rolls them); false: nothing happens then. */
  castSave: boolean;
  /** A creature that enters the area makes the save. */
  enter?: boolean;
  /** A creature that starts its turn in the area makes the save. */
  start?: boolean;
  /** A creature that ends its turn in the area makes the save. */
  end?: boolean;
  /** The area moving into a creature's space makes it save (Spirit Guardians, Moonbeam). */
  movesInto?: boolean;
  /** "A creature makes this save only once per turn" (or "the first time … on a turn"). */
  oncePerTurn?: boolean;
  /** The Emanation moves with its caster. */
  follows?: true;
  /** The caster designates creatures it does not affect as it casts. */
  spares?: true;
  /** Its caster can move it, this far, as a Magic action on a later turn. */
  movable?: number;
  /** The spell's damage on a failed save (half on a success when it says so). */
  damage?: true;
  /** Damage for every 5 feet a creature moves into or within it, no save (Spike Growth). */
  perFiveFeet?: DamageRoll & { type: 'piercing' };
  /** What else a failed save does: Poisoned until the end of the turn (Stinking Cloud), Concentration lost (Sleet Storm). */
  effect?: 'poisonedThisTurn' | 'loseConcentration';
  /** Drawn on the map, with no save or damage the server resolves. */
  visual?: true;
  /** Its duration in minutes, for a spell without Concentration: the server ends it after so many rounds. */
  minutes?: number;
  /** What of the spell the table resolves. */
  table: string;
}

const ROWS: Readonly<Record<string, ZoneSpell>> = {
  'spirit-guardians': {
    area: { shape: 'emanation', sizeFeet: 15 },
    castSave: false,
    enter: true,
    end: true,
    movesInto: true,
    oncePerTurn: true,
    follows: true,
    spares: true,
    damage: true,
    halvesSpeed: true,
    table: 'the spirits’ appearance',
  },
  'conjure-woodland-beings': {
    area: { shape: 'emanation', sizeFeet: 10 },
    castSave: false,
    enter: true,
    end: true,
    movesInto: true,
    oncePerTurn: true,
    follows: true,
    spares: true,
    damage: true,
    table: 'the Disengage action as a Bonus Action',
  },
  moonbeam: {
    area: { shape: 'cylinder', sizeFeet: 5 },
    castSave: true,
    enter: true,
    end: true,
    movesInto: true,
    oncePerTurn: true,
    movable: 60,
    damage: true,
    table: 'the Dim Light, and a shape-shifted creature reverting to its true form',
  },
  'spike-growth': {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: false,
    perFiveFeet: { count: 2, sides: 4, type: 'piercing' },
    difficult: 1,
    table: 'the Wisdom (Perception or Survival) check to recognize the terrain as hazardous',
  },
  'stinking-cloud': {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: false,
    start: true,
    effect: 'poisonedThisTurn',
    table: 'the Heavily Obscured area, and that a creature Poisoned this way can take neither an action nor a Bonus Action',
  },
  web: {
    area: { shape: 'cube', sizeFeet: 20 },
    castSave: false,
    enter: true,
    start: true,
    oncePerTurn: true,
    difficult: 1,
    table: 'the Lightly Obscured area, the webs collapsing without an anchor, the Strength (Athletics) check to break free, leaving the webs, and the fire that burns them',
  },
  grease: {
    area: { shape: 'cube', sizeFeet: 10 },
    castSave: true,
    enter: true,
    end: true,
    minutes: 1,
    difficult: 1,
    table: 'standing up from Prone',
  },
  'sleet-storm': {
    area: { shape: 'cylinder', sizeFeet: 20 },
    castSave: false,
    enter: true,
    start: true,
    oncePerTurn: true,
    effect: 'loseConcentration',
    difficult: 1,
    table: 'the Heavily Obscured area and the doused flames',
  },
  'black-tentacles': {
    area: { shape: 'cube', sizeFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    difficult: 1,
    table: 'the Strength (Athletics) check a Restrained creature takes an action for',
  },
  cloudkill: {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    movesInto: true,
    oncePerTurn: true,
    damage: true,
    table: 'the Heavily Obscured area, and the Sphere moving 10 feet away from its caster at the start of each of its turns (the DM moves the zone)',
  },
  'incendiary-cloud': {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    movesInto: true,
    oncePerTurn: true,
    damage: true,
    table: 'the Heavily Obscured area, and the cloud moving 10 feet at the start of each of its caster’s turns (the DM moves the zone)',
  },
  'insect-plague': {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    difficult: 1,
    table: 'the Lightly Obscured area',
  },
  entangle: {
    area: { shape: 'cube', sizeFeet: 20 },
    castSave: true,
    difficult: 1,
    table: 'the Strength (Athletics) check a Restrained creature takes an action for',
  },
  'wall-of-fire': {
    area: { shape: 'wall', sizeFeet: 60 },
    wall: { lineFeet: 60, ringFeet: 20, hotSide: true },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    burns: true,
    table: 'the opaque wall blocking sight (draw it with the Walls tool), its height, and a wall not on a line of squares',
  },
  'blade-barrier': {
    area: { shape: 'wall', sizeFeet: 100 },
    wall: { lineFeet: 100, ringFeet: 60 },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    difficult: 1,
    table: 'the Three-Quarters Cover it provides, its height, and a wall not on a line of squares',
  },
  'wall-of-thorns': {
    area: { shape: 'wall', sizeFeet: 60 },
    wall: { lineFeet: 60, ringFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    difficult: 3,
    laterDamageType: 'slashing',
    table: 'the wall blocking line of sight (draw it with the Walls tool), and 1d8 more of each damage a slot level above 6',
  },
  'wind-wall': {
    area: { shape: 'wall', sizeFeet: 50 },
    wall: { lineFeet: 50, ringFeet: 15 },
    castSave: true,
    table: 'what the wind keeps out: gases, Small or smaller flying creatures, ordinary projectiles',
  },
  'prismatic-wall': {
    area: { shape: 'wall', sizeFeet: 90 },
    wall: { lineFeet: 90, ringFeet: 30 },
    castSave: false,
    visual: true,
    minutes: 10,
    table: 'its seven layers and what passing through each does, the Blinded condition within 20 feet of it, the creatures it spares, and destroying it layer by layer',
  },
  'wall-of-force': {
    area: { shape: 'wall', sizeFeet: 100 },
    wall: { lineFeet: 100, ringFeet: 20, blocks: true },
    castSave: false,
    table: 'a wall of panels in another shape than a line or a ring, a horizontal or floating wall, pushing a creature it cuts through to one side, and Disintegrate',
  },
  'wall-of-stone': {
    area: { shape: 'wall', sizeFeet: 100 },
    wall: { lineFeet: 100, ringFeet: 30, blocks: true },
    castSave: false,
    table: 'the panels’ other shapes (bridges, ramps, battlements), pushing a creature it cuts through to one side and the save to escape an enclosure, breaking a panel, and the wall becoming permanent',
  },
  'wall-of-ice': {
    area: { shape: 'wall', sizeFeet: 100 },
    wall: { lineFeet: 100, ringFeet: 20, blocks: true },
    castSave: true,
    table: 'pushing a creature it cuts through to one side, breaking a section (AC 12, 30 Hit Points) and the sheet of frigid air left behind',
  },
  silence: {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: false,
    visual: true,
    table: 'the Deafened condition and the Immunity to Thunder damage inside, and that no spell with a Verbal component can be cast there',
  },
  darkness: {
    area: { shape: 'sphere', sizeFeet: 15 },
    castSave: false,
    visual: true,
    table: 'the magical Darkness (Darkvision cannot see through it), cast on an object instead, and dispelling light of level 2 or lower',
  },
  'fog-cloud': {
    area: { shape: 'sphere', sizeFeet: 20 },
    castSave: false,
    visual: true,
    table: 'the Heavily Obscured area (its radius grows 20 feet a slot level above 1: the server draws the first 20 feet)',
  },
};

/**
 * Spells of the SRD that leave an area with an effect on entering or on a turn there, which the server does not
 * keep as a zone, and why. The DM guide lists them.
 */
export const TABLE_ZONES: Readonly<Record<string, string>> = {
  'gust-of-wind': 'a Line that pushes and is aimed anew each turn: spellTurns.ts asks its saves',
  'conjure-animals': 'the pack moves, and its caster chooses whether to force the save',
  'conjure-celestial': 'the caster chooses healing or searing light for each creature: actions of its running spell',
  'conjure-elemental': 'the spirit’s own effect, which its caster chooses to force',
  'flaming-sphere': 'a sphere its caster moves and rams, an object rather than an area',
  'guardian-of-faith': 'a guardian that ends after dealing 60 damage',
  'magic-circle': 'a barrier against creature types, with no save on entering',
  symbol: 'a glyph that triggers later, with an effect chosen from a list',
  'zone-of-truth': 'the save decides only whether a creature can lie',
};

/** What a spell's lasting area does, or null when the server keeps no zone for it. */
export function zoneSpellOf(spell: Pick<Spell, 'id'> | { id: string } | null | undefined): ZoneSpell | null {
  return spell ? (ROWS[spell.id] ?? null) : null;
}

/**
 * Whether the saves the server rolls for a zone deal the damage its spell's text gives. Not Web: its 2d4 Fire damage
 * is what burning webs do, which the table resolves.
 */
export function zoneSaveDeals(row: ZoneSpell): boolean {
  return row.damage === true || row.castSave;
}

/** Every spell id the table has a row for. */
export function zoneSpellIds(): string[] {
  return Object.keys(ROWS);
}

/** A zone as the fight keeps it: the fields this module reads. */
export interface ZoneGeometry {
  shape: AreaOfEffect['shape'] | 'wall';
  sizeFeet: number;
  /** The square aimed at; null for an Emanation, which is round its caster. */
  center: { x: number; y: number } | null;
  casterId: string;
  /** A wall's squares. */
  cells?: ReadonlyArray<{ x: number; y: number }>;
  /** The squares within 10 feet of a wall's burning side (Wall of Fire). */
  hot?: ReadonlyArray<{ x: number; y: number }>;
}

/** A board as the distance rule needs it, counted flat. */
export interface ZoneBoard {
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
}

/**
 * The square an area aimed at a creature is centred on: the middle one of its space, or the one before the middle of a
 * space an even number of squares wide. Kept in step with the menu's aim (frontend utils/areaSquares.ts).
 */
export function middleSquare(who: Standing): { x: number; y: number } {
  return { x: who.cell.x + Math.floor((who.size.width - 1) / 2), y: who.cell.y + Math.floor((who.size.height - 1) / 2) };
}

const one = (cell: { x: number; y: number }): Standing => ({ cell, size: { width: 1, height: 1 } });

/** Whether a creature standing at `who` is in the zone, its caster standing at `caster` (for an Emanation). */
export function inZone(zone: ZoneGeometry, who: Standing & { id: string }, caster: Standing | null, board: ZoneBoard): boolean {
  const flat = { heights: null, feetPerSquare: board.feetPerSquare, diagonalRule: board.diagonalRule };
  if (zone.shape === 'emanation') {
    if (!caster || who.id === zone.casterId) return false;
    return distanceFeet(who, caster, flat) <= zone.sizeFeet;
  }
  if (zone.shape === 'wall') return covers(zone.cells ?? [], who);
  if (!zone.center) return false;
  if (zone.shape === 'cube') {
    const side = Math.max(1, Math.round(zone.sizeFeet / Math.max(1, board.feetPerSquare)));
    const x0 = zone.center.x - Math.floor((side - 1) / 2);
    const y0 = zone.center.y - Math.floor((side - 1) / 2);
    return who.cell.x < x0 + side && who.cell.x + who.size.width > x0 && who.cell.y < y0 + side && who.cell.y + who.size.height > y0;
  }
  return distanceFeet(who, one(zone.center), flat) <= zone.sizeFeet;
}

/** Whether a creature's footprint covers any of these squares. */
function covers(cells: ReadonlyArray<{ x: number; y: number }>, who: Standing): boolean {
  return cells.some((cell) => cell.x >= who.cell.x && cell.x < who.cell.x + who.size.width && cell.y >= who.cell.y && cell.y < who.cell.y + who.size.height);
}

/** Whether a creature is inside a wall or within 10 feet of its burning side (Wall of Fire's end of a turn). */
export function nearWall(zone: ZoneGeometry, who: Standing & { id: string }, caster: Standing | null, board: ZoneBoard): boolean {
  return inZone(zone, who, caster, board) || (zone.shape === 'wall' && covers(zone.hot ?? [], who));
}

/**
 * The squares a creature passes through moving in a straight line from one square to another, one a step, the
 * first after where it set out and the last where it stops.
 */
export function pathCells(from: { x: number; y: number }, to: { x: number; y: number }): Array<{ x: number; y: number }> {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  return Array.from({ length: steps }, (_, index) => ({
    x: from.x + Math.round(((index + 1) * dx) / steps),
    y: from.y + Math.round(((index + 1) * dy) / steps),
  }));
}

/** What a move did with a zone: whether it took the creature in from outside, and how many squares it moved inside. */
export function moveThrough(
  zone: ZoneGeometry,
  mover: { id: string; size: Standing['size'] },
  from: { x: number; y: number },
  to: { x: number; y: number },
  caster: Standing | null,
  board: ZoneBoard
): { entered: boolean; squaresInside: number } {
  const at = (cell: { x: number; y: number }) => inZone(zone, { id: mover.id, cell, size: mover.size }, caster, board);
  const wasIn = at(from);
  let entered = false;
  let squaresInside = 0;
  for (const cell of pathCells(from, to)) {
    if (!at(cell)) continue;
    squaresInside += 1;
    if (!wasIn) entered = true;
  }
  return { entered, squaresInside };
}

/** The damage a zone's save deals, at the slot it was cast with (Spirit Guardians' Necrotic when its caster chose it). */
export function zoneDamage(spellId: string, slotLevel: number, damageType?: string): DamageComponent[] {
  const spell = findSpell(spellId);
  if (!spell || !ROWS[spell.id]?.damage) return [];
  const damage = spellDamage(spell, spellMechanics(spell), slotLevel);
  return damageType ? damage.map((component) => ({ ...component, type: damageType as DamageComponent['type'] })) : damage;
}

/** The round a zone of so many minutes cast in `round` ends in, at the start of its caster's turn (10 rounds a minute). */
export function zoneEndsRound(row: ZoneSpell, round: number): number | undefined {
  return row.minutes ? round + row.minutes * 10 : undefined;
}

/** Whether a zone moved this far stays within what its spell lets the caster move it. */
export function withinMove(row: ZoneSpell, from: { x: number; y: number }, to: { x: number; y: number }, board: ZoneBoard): boolean {
  if (!row.movable) return false;
  return distanceFeet(one(from), one(to), { heights: null, ...board }) <= row.movable;
}

// ============================================
// Walls: a line of squares, or a ring
// ============================================

/** The side of a wall that burns: of a line, the compass side; of a ring, its inside or its outside. */
export type WallSide = 'north' | 'south' | 'east' | 'west' | 'inside' | 'outside';

/** Where its caster puts a wall: from `from` to `to` for a line, or round `from` at `radiusFeet` for a ring. */
export interface WallPlacement {
  from: { x: number; y: number };
  to?: { x: number; y: number };
  radiusFeet?: number;
  side?: WallSide;
}

const NORMALS: Record<'north' | 'south' | 'east' | 'west', { x: number; y: number }> = {
  north: { x: 0, y: -1 },
  south: { x: 0, y: 1 },
  east: { x: 1, y: 0 },
  west: { x: -1, y: 0 },
};

/** Squares between two squares, by the board's diagonal rule. */
function squaresBetween(a: { x: number; y: number }, b: { x: number; y: number }, board: ZoneBoard): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) + (board.diagonalRule === 'alternating' ? Math.floor(Math.min(dx, dy) / 2) : 0);
}

/** The compass sides a line from `from` to `to` has: those not along it. None for a wall of one square. */
export function lineSides(from: { x: number; y: number }, to: { x: number; y: number }): WallSide[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return [];
  return (Object.keys(NORMALS) as Array<keyof typeof NORMALS>).filter((side) => dx * NORMALS[side].y - dy * NORMALS[side].x !== 0);
}

/**
 * The squares of a wall as its caster places it, and the squares within 10 feet of its burning side, or why it
 * cannot go there: a line longer than the spell allows, a ring wider, a side the wall does not have. `board` may
 * carry the map's size, to leave out squares off it.
 */
export function wallLayout(
  row: ZoneSpell,
  placed: WallPlacement,
  board: ZoneBoard & { cols?: number; rows?: number }
): { cells: Array<{ x: number; y: number }>; hot: Array<{ x: number; y: number }> } | { error: string } {
  const wall = row.wall;
  if (!wall) return { error: 'That spell makes no wall' };
  const per = Math.max(1, board.feetPerSquare);
  const onMap = (cell: { x: number; y: number }) =>
    cell.x >= 0 && cell.y >= 0 && (board.cols === undefined || cell.x < board.cols) && (board.rows === undefined || cell.y < board.rows);
  const near = Math.floor(10 / per);
  const { from } = placed;
  if ((placed.to === undefined) === (placed.radiusFeet === undefined)) return { error: 'A wall is a line to a square or a ring of a radius' };
  if (wall.hotSide && !placed.side) return { error: 'Choose the side of the wall that burns' };
  if (!wall.hotSide && placed.side) return { error: 'That wall has no side to choose' };
  const cells: Array<{ x: number; y: number }> = [];
  const hot: Array<{ x: number; y: number }> = [];
  if (placed.to) {
    const to = placed.to;
    const feet = (Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) + 1) * per;
    if (feet > wall.lineFeet) return { error: `The wall is ${feet} ft long; it can be up to ${wall.lineFeet} ft` };
    cells.push(from, ...pathCells(from, to));
    if (placed.side) {
      if (!lineSides(from, to).includes(placed.side)) return { error: `A wall from that square to that one has no ${placed.side} side` };
      const normal = NORMALS[placed.side as keyof typeof NORMALS];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const cross = (cell: { x: number; y: number }) => dx * (cell.y - from.y) - dy * (cell.x - from.x);
      const wanted = Math.sign(dx * normal.y - dy * normal.x);
      const seen = new Set(cells.map((cell) => `${cell.x},${cell.y}`));
      for (const wallCell of cells) {
        for (let y = wallCell.y - near; y <= wallCell.y + near; y += 1) {
          for (let x = wallCell.x - near; x <= wallCell.x + near; x += 1) {
            const cell = { x, y };
            const key = `${x},${y}`;
            if (seen.has(key) || squaresBetween(cell, wallCell, board) > near || Math.sign(cross(cell)) !== wanted) continue;
            seen.add(key);
            hot.push(cell);
          }
        }
      }
    }
  } else {
    const radiusFeet = placed.radiusFeet!;
    if (radiusFeet < per || radiusFeet % per !== 0) return { error: `A ring's radius is a whole number of squares (${per} ft each)` };
    if (radiusFeet * 2 > wall.ringFeet) return { error: `The ring is ${radiusFeet * 2} ft across; it can be up to ${wall.ringFeet} ft` };
    if (placed.side && placed.side !== 'inside' && placed.side !== 'outside') return { error: 'A ring burns inside or outside' };
    const radius = radiusFeet / per;
    for (let y = from.y - radius - near; y <= from.y + radius + near; y += 1) {
      for (let x = from.x - radius - near; x <= from.x + radius + near; x += 1) {
        const away = squaresBetween({ x, y }, from, board);
        if (away === radius) cells.push({ x, y });
        else if (placed.side === 'inside' && away < radius && away >= radius - near) hot.push({ x, y });
        else if (placed.side === 'outside' && away > radius && away <= radius + near) hot.push({ x, y });
      }
    }
  }
  return { cells: cells.filter(onMap), hot: hot.filter(onMap) };
}
