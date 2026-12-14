/**
 * zoneCells.ts
 * The squares a spell's area covers, as the server counts them
 * (backend/src/rules/dnd/spellZones.ts): a Sphere or a Cylinder takes every
 * square within its radius of the square aimed at, a Cube the squares of its
 * side laid round that square, an Emanation every square within its size of
 * its caster's footprint (not the caster's own squares), a wall the squares
 * the server laid for it. Counted flat, as the server does, so what is drawn
 * is what the saves are rolled for.
 */

import type { SpellZone } from '@/types';

export interface Cell {
  x: number;
  y: number;
}

export interface ZoneBoard {
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
  /** The map's size in squares; cells off the map are left out. */
  cols: number;
  rows: number;
}

/** A caster's footprint: its top-left square and its size in squares. */
export interface Footprint {
  x: number;
  y: number;
  width: number;
  height: number;
}

const gap = (aStart: number, aLength: number, bStart: number, bLength: number) =>
  Math.max(0, bStart - (aStart + aLength - 1), aStart - (bStart + bLength - 1));

function feetBetween(cell: Cell, other: Footprint, board: ZoneBoard): number {
  const dx = gap(cell.x, 1, other.x, other.width);
  const dy = gap(cell.y, 1, other.y, other.height);
  const squares =
    Math.max(dx, dy) +
    (board.diagonalRule === 'alternating' ? Math.floor(Math.min(dx, dy) / 2) : 0);
  return squares * board.feetPerSquare;
}

/** The squares the zone covers now, or [] when it cannot be placed (an Emanation whose caster is not on the map). */
export function zoneCells(
  zone: Pick<SpellZone, 'shape' | 'sizeFeet' | 'center' | 'cells'>,
  caster: Footprint | null,
  board: ZoneBoard
): Cell[] {
  const per = Math.max(1, board.feetPerSquare);
  const reach = Math.floor(zone.sizeFeet / per);
  const inside = (cell: Cell) =>
    cell.x >= 0 && cell.y >= 0 && cell.x < board.cols && cell.y < board.rows;
  if (zone.shape === 'wall') return (zone.cells ?? []).filter(inside);
  const cells: Cell[] = [];
  if (zone.shape === 'emanation') {
    if (!caster) return [];
    for (let y = caster.y - reach - 1; y <= caster.y + caster.height + reach; y += 1) {
      for (let x = caster.x - reach - 1; x <= caster.x + caster.width + reach; x += 1) {
        const cell = { x, y };
        const own =
          x >= caster.x &&
          x < caster.x + caster.width &&
          y >= caster.y &&
          y < caster.y + caster.height;
        if (!own && inside(cell) && feetBetween(cell, caster, board) <= zone.sizeFeet)
          cells.push(cell);
      }
    }
    return cells;
  }
  if (!zone.center) return [];
  const { x: cx, y: cy } = zone.center;
  if (zone.shape === 'cube') {
    const side = Math.max(1, Math.round(zone.sizeFeet / per));
    const x0 = cx - Math.floor((side - 1) / 2);
    const y0 = cy - Math.floor((side - 1) / 2);
    for (let y = y0; y < y0 + side; y += 1) {
      for (let x = x0; x < x0 + side; x += 1) if (inside({ x, y })) cells.push({ x, y });
    }
    return cells;
  }
  const centre = { x: cx, y: cy, width: 1, height: 1 };
  for (let y = cy - reach - 1; y <= cy + reach + 1; y += 1) {
    for (let x = cx - reach - 1; x <= cx + reach + 1; x += 1) {
      const cell = { x, y };
      if (inside(cell) && feetBetween(cell, centre, board) <= zone.sizeFeet) cells.push(cell);
    }
  }
  return cells;
}

/** The square a zone's name is written over: its centre, or its caster's top-left square. */
export function zoneLabelCell(
  zone: Pick<SpellZone, 'center'>,
  caster: Footprint | null
): Cell | null {
  return zone.center ?? (caster ? { x: caster.x, y: caster.y } : null);
}
