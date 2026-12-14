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
import type { DamageRoll } from './damage';
import { findSpell, spellDamage, spellMechanics, type Spell } from './spells';

/** What a spell's area does, and when. */
export interface ZoneSpell {
  /** Its shape and size, as the spell writes them. */
  area: { shape: 'sphere' | 'cube' | 'cylinder' | 'emanation'; sizeFeet: number };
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
    table: 'the halved Speed of the creatures it affects',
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
    table: 'the Difficult Terrain, and the Wisdom (Perception or Survival) check to recognize the terrain as hazardous',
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
    table: 'the Difficult Terrain and Lightly Obscured area, the webs collapsing without an anchor, the Strength (Athletics) check to break free, leaving the webs, and the fire that burns them',
  },
  grease: {
    area: { shape: 'cube', sizeFeet: 10 },
    castSave: true,
    enter: true,
    end: true,
    minutes: 1,
    table: 'the Difficult Terrain, and standing up from Prone',
  },
  'sleet-storm': {
    area: { shape: 'cylinder', sizeFeet: 20 },
    castSave: false,
    enter: true,
    start: true,
    oncePerTurn: true,
    effect: 'loseConcentration',
    table: 'the Heavily Obscured area, the doused flames and the Difficult Terrain',
  },
  'black-tentacles': {
    area: { shape: 'cube', sizeFeet: 20 },
    castSave: true,
    enter: true,
    end: true,
    oncePerTurn: true,
    damage: true,
    table: 'the Difficult Terrain, and the Strength (Athletics) check a Restrained creature takes an action for',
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
    table: 'the Lightly Obscured area and the Difficult Terrain',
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
  'wall-of-fire': 'a line or a ring with one burning side, which a square-based zone does not draw',
  'wall-of-thorns': 'a wall whose shape the caster chooses',
  'blade-barrier': 'a wall whose shape the caster chooses',
  'prismatic-wall': 'a wall a creature passes through, its layers rolled apart',
  'gust-of-wind': 'a Line that pushes, aimed anew each turn',
  'conjure-animals': 'the pack moves, and its caster chooses whether to force the save',
  'conjure-celestial': 'the caster chooses healing or searing light for each creature',
  'conjure-elemental': 'the spirit’s own effect, which its caster chooses to force',
  'conjure-woodland-beings': 'its caster chooses whether to force each save',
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

/** Every spell id the table has a row for. */
export function zoneSpellIds(): string[] {
  return Object.keys(ROWS);
}

/** A zone as the fight keeps it: the fields this module reads. */
export interface ZoneGeometry {
  shape: AreaOfEffect['shape'];
  sizeFeet: number;
  /** The square aimed at; null for an Emanation, which is round its caster. */
  center: { x: number; y: number } | null;
  casterId: string;
}

/** A board as the distance rule needs it, counted flat. */
export interface ZoneBoard {
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
}

const one = (cell: { x: number; y: number }): Standing => ({ cell, size: { width: 1, height: 1 } });

/** Whether a creature standing at `who` is in the zone, its caster standing at `caster` (for an Emanation). */
export function inZone(zone: ZoneGeometry, who: Standing & { id: string }, caster: Standing | null, board: ZoneBoard): boolean {
  const flat = { heights: null, feetPerSquare: board.feetPerSquare, diagonalRule: board.diagonalRule };
  if (zone.shape === 'emanation') {
    if (!caster || who.id === zone.casterId) return false;
    return distanceFeet(who, caster, flat) <= zone.sizeFeet;
  }
  if (!zone.center) return false;
  if (zone.shape === 'cube') {
    const side = Math.max(1, Math.round(zone.sizeFeet / Math.max(1, board.feetPerSquare)));
    const x0 = zone.center.x - Math.floor((side - 1) / 2);
    const y0 = zone.center.y - Math.floor((side - 1) / 2);
    return who.cell.x < x0 + side && who.cell.x + who.size.width > x0 && who.cell.y < y0 + side && who.cell.y + who.size.height > y0;
  }
  return distanceFeet(who, one(zone.center), flat) <= zone.sizeFeet;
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
