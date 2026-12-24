// ============================================
// The spell browser's lists: which spells to show, and what one adds
// ============================================

import type { DndSpellSummary } from '@/types';

/** A name as the server compares it: whatever the case, the apostrophes and the hyphens. */
export const spellKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** The classes that have a spell list, in alphabetical order. */
export const spellClasses = (spells: readonly DndSpellSummary[]): string[] =>
  [...new Set(spells.flatMap((spell) => spell.classes))].sort();

/** Those of them a sheet's Class boxes name: "Fighter / Wizard" and "Wizard 3" are both a Wizard. */
export function classesNamed(written: string, among: readonly string[]): string[] {
  const words = written.toLowerCase().split(/[^a-z]+/);
  return among.filter((name) => words.includes(name.toLowerCase()));
}

export interface SpellFilters {
  search: string;
  /** '' for every level. */
  level: number | '';
  /** The spells of any of these classes; null for all. */
  classes: readonly string[] | null;
}

/** The spells that pass the filters, by level and name. */
export function browseSpells(
  spells: readonly DndSpellSummary[],
  { search, level, classes }: SpellFilters
): DndSpellSummary[] {
  const words = spellKey(search);
  return spells
    .filter(
      (spell) =>
        (level === '' || spell.level === level) &&
        (!classes || spell.classes.some((name) => classes.includes(name))) &&
        spellKey(spell.name).includes(words)
    )
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/** The row a sheet keeps for a spell of level 1 or higher: what the guided builder writes. */
export const sheetSpell = (spell: DndSpellSummary) => ({
  name: spell.name,
  level: spell.level,
  prepared: true,
  ritual: spell.ritual,
  concentration: spell.concentration,
});

/** "Level 1 Divination", "Evocation cantrip". */
export const spellKind = (spell: DndSpellSummary) =>
  spell.level === 0 ? `${spell.school} cantrip` : `Level ${spell.level} ${spell.school}`;
