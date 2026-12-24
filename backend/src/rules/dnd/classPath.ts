// ============================================
// Which class a character took at each level
//
// A sheet has one level and names its classes in one line, "Fighter /
// Wizard". For a gestalt character that is all there is to know: it is each
// of them at its full level. A multiclass character is not, so the sheet's
// `build` record (characterState.ts) keeps the class each track took at each
// character level, and this reads it.
//
// The record is only believed while it fits the sheet: every track as long
// as the sheet's level, and the same classes as the sheet names. A sheet
// whose level or class was changed by hand is read as it always was, each
// class at the sheet's level.
//
// SRD 5.2.1, "Multiclassing": a class's features and numbers go by the levels
// in that class; Proficiency Bonus and cantrip damage go by the character's.
//
// Pure.
// ============================================

import { CLASS_NAMES, MAX_LEVEL, type ClassName } from './advancement';

/** For each track (one, or two at once when gestalt), the class taken at each character level. */
export type Path = ClassName[][];
export type ClassLevels = Partial<Record<ClassName, number>>;

const IS_CLASS = new Set<string>(CLASS_NAMES);

/** The path of a character that took one class a track all the way. */
export const straightPath = (tracks: readonly ClassName[], level: number): Path =>
  tracks.map((name) => Array.from({ length: Math.max(1, Math.min(MAX_LEVEL, level)) }, () => name));

/** How many levels a path has in each class. The tracks never share one. */
export function levelsOf(path: readonly (readonly ClassName[])[]): ClassLevels {
  const levels: ClassLevels = {};
  for (const name of path.flat()) levels[name] = (levels[name] ?? 0) + 1;
  return levels;
}

/** The classes of a path in the order they were first taken, the first track's first. */
export const classesIn = (path: readonly (readonly ClassName[])[]): ClassName[] => [...new Set(path.flat())];

const namesOf = (written: unknown) =>
  typeof written === 'string'
    ? written.split('/').map((name) => name.trim().toLowerCase()).filter(Boolean)
    : [];

/** The path a sheet's `build` record gives, or null when it has none that fits the sheet. */
export function pathOf(sheet: Record<string, unknown> | null | undefined): Path | null {
  const path = (sheet?.build as { path?: unknown } | undefined)?.path;
  if (!sheet || !Array.isArray(path) || path.length < 1 || path.length > 2) return null;
  const fits = path.every((track) => Array.isArray(track) && track.length === sheet.level && track.every((name) => IS_CLASS.has(name as string)));
  if (!fits) return null;
  const known = classesIn(path as Path).map((name) => name.toLowerCase()).sort();
  return known.join() === [...new Set(namesOf(sheet.class))].sort().join() ? (path as Path) : null;
}
