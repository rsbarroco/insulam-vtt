// ============================================
// Lines of the dice log and the chat that name a creature some players do
// not have on their map
//
// A line keeps, in its own JSON, whom it was not sent to (`withheldFrom`) and
// who was sent other words in place of its own (`sentAs`). The history
// (routes/campaigns.ts) leaves out and words the same, and hands neither to
// anyone.
// ============================================

import { Prisma } from '@prisma/client';

/** What a player is told in place of a creature's name, as the Dice panel has it for a hidden one. */
export const UNKNOWN_CREATURE = 'Unknown creature';

/** Finds the names of creatures in a line; a longer name first, so that "Goblin 2" is not taken for "Goblin". */
function finder(names: Iterable<string>): RegExp | null {
  const list = [...new Set(names)].filter((name) => name.trim() !== '').sort((a, b) => b.length - a.length);
  if (list.length === 0) return null;
  const any = list.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'gu');
}

/** What a player knows and does not know the names of: `other` is anything longer a name may be part of, a spell say. */
export interface Names {
  unknown: ReadonlySet<string>;
  known: ReadonlySet<string>;
}

/** The names in `text` this player is not to read. */
export function unknownIn(text: string, { unknown, known }: Names): string[] {
  if (unknown.size === 0) return [];
  const found = finder([...unknown, ...known]);
  return found ? [...new Set(text.match(found) ?? [])].filter((name) => unknown.has(name)) : [];
}

/** `text` with those names replaced: `by` alone at its start, and in lower case, with an article, further on. */
export function withoutNames(text: string, { unknown, known }: Names, by: { first: string; later: string }): string {
  const found = unknown.size > 0 ? finder([...unknown, ...known]) : null;
  return found ? text.replace(found, (name, at: number) => (unknown.has(name) ? (at === 0 ? by.first : by.later) : name)) : text;
}

/** What a line was to the players: whom it was kept from, and the words some were sent in place of its own. */
export interface Told {
  withheldFrom: string[];
  sentAs: Record<string, Record<string, string>>;
}

export const TOLD_TO_ALL: Told = { withheldFrom: [], sentAs: {} };

/** A line's JSON with that in it, when there is any. */
export const withTold = (json: object | null, { withheldFrom, sentAs }: Told): object | null => ({
  ...json,
  ...(withheldFrom.length > 0 ? { withheldFrom } : {}),
  ...(Object.keys(sentAs).length > 0 ? { sentAs } : {}),
});

/** The rows a member may read: those whose JSON column does not say they were kept from them. */
export function notWithheld<Column extends 'breakdown' | 'metadata'>(column: Column, userId: string) {
  const kept = (test: Prisma.JsonNullableFilter) => ({ [column]: { path: ['withheldFrom'], ...test } }) as { [C in Column]: Prisma.JsonNullableFilter };
  // A line with no list has nothing there, which the second test alone would not answer for.
  return { OR: [kept({ equals: Prisma.DbNull }), { NOT: kept({ array_contains: [userId] }) }] };
}

/** A line's JSON without that; null when nothing else is in it. */
export function withoutTold(json: unknown): unknown {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return json ?? null;
  const { withheldFrom: _from, sentAs: _as, ...rest } = json as Partial<Told>;
  return Object.keys(rest).length > 0 ? rest : null;
}

/** The words this member was sent in place of a stored line's own, if any. */
export const sentTo = (json: unknown, userId: string): Record<string, string> =>
  (typeof json === 'object' && json !== null && (json as Partial<Told>).sentAs?.[userId]) || {};

/** A roll's words without the creatures a player does not know of. */
export const masked = (text: string, names: Names): string => withoutNames(text, names, { first: UNKNOWN_CREATURE, later: UNKNOWN_CREATURE });
