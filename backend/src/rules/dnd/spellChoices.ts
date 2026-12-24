// ============================================
// The spells a new character chooses, by the D&D rules
//
// SRD 5.2.1, each casting class's Spellcasting (Pact Magic for a Warlock):
//
//   • Cantrips: as many as the Cantrips column of the class table gives at
//     the class's level, from the class's spell list.
//   • Prepared spells: as many as the Prepared Spells column gives, from the
//     class's list, each of a level the class has spell slots for (its own
//     table's slots; a Warlock's Pact Magic slot level).
//   • A Wizard's spellbook: six level 1 Wizard spells, and two more for each
//     Wizard level after the first, each of a level the Wizard had slots for
//     when it learned it. Its prepared spells are chosen from the book. The
//     sheet lists the book as its spells, the ones not prepared with
//     `prepared: false`.
//   • Spells a feature makes always prepared do not count against the
//     number: those a class feature names ("you always have the Hunter's
//     Mark spell prepared") and those of the subclass's spell table (Life
//     Domain Spells, Oath of Devotion Spells, Draconic Spells, Fiend Spells),
//     at the class levels the table gives them: 3, 5, 7 and 9, a Paladin's
//     3, 5, 9, 13 and 17. The document's tables lose those level headings,
//     so they are written here.
//
//   • A Circle of the Land Druid's spells, of the land the player chose
//     (featureChoices.ts), are always prepared from Druid level 3: the
//     table's rows come at Druid levels 3, 5, 7 and 9, a heading the
//     document's flattened table loses, so they are written here too. The
//     land changes on a Long Rest; the sheet is where it is changed then.
//   • A Warlock's Mystic Arcanum: one Warlock spell of level 6 at Warlock
//     level 11, 7 at 13, 8 at 15 and 9 at 17 (the class table's "Mystic
//     Arcanum (level 6 spell)"), chosen with the Warlock's spells and cast
//     once a Long Rest without a slot (grantedSpells.ts).
//   • A Divine Order's Thaumaturge and a Primal Order's Magician know one
//     more cantrip of the class's list: the build passes it as an extra.
//
// The spells of feats and species (Magic Initiate, an Elf's lineage, a
// Tiefling's legacy) are grantedSpells.ts's.
//
// The spells a feature lets the player choose and keep (Magical Discoveries,
// Spell Mastery, Signature Spells, a Blessed Warrior's cantrips, an Evocation
// Savant's additions to the spellbook) are options of that feature
// (featureChoices.ts), passed in as extras.
//
//   • A Bard's Magical Secrets: from Bard level 10, each new prepared spell,
//     and one replaced at each level gained, can come from the Cleric, Druid
//     and Wizard lists too. So a Bard can have at most as many of those as it
//     has gained and replaced since level 10.
//
// Under gestalt, each casting class chooses its own, by its own table.
//
// Pure.
// ============================================

import type { ClassName } from './advancement';
import { columnAt, featuresUpTo, findClass } from './classes';
import { allSpells, findSpell, type Spell } from './spells';

export interface ClassSpellcasting {
  /** By class level, level 1 first. */
  cantrips: number[];
  prepared: number[];
  /** The highest level of spell the class has slots for, by class level. */
  maxSpellLevel: number[];
  /** A Wizard's spellbook size by level; null for every other class. */
  spellbook: number[] | null;
  /** The spells features make always prepared, and the class level each comes at. */
  alwaysPrepared: Array<{ level: number; spell: string; subclass: boolean }>;
  /** A Bard's Magical Secrets: how many prepared spells can be of other classes' lists, by level, and which lists; null for another class. */
  secrets: { upTo: number[]; lists: string[] } | null;
  /** A Circle of the Land Druid's spells by land ("Arid"), and the Druid level each comes at; null for another class. */
  landSpells: Record<string, Array<{ level: number; spell: string }>> | null;
  /** A Warlock's Mystic Arcanum: the class level each comes at and the level of the spell; null for another class. */
  mysticArcanum: Array<{ level: number; spellLevel: number }> | null;
}

const LEVELS = Array.from({ length: 20 }, (_, index) => index + 1);
const count = (text: string | null) => (text && /^\d+$/.test(text) ? Number(text) : 0);

/** The class level each row of a subclass's spell table comes at. */
const TABLE_LEVELS: Partial<Record<ClassName, number[]>> = { Paladin: [3, 5, 9, 13, 17] };
const DEFAULT_TABLE_LEVELS = [3, 5, 7, 9];

const SPELL_NAMES = [...allSpells()].map((spell) => spell.name).sort((a, b) => b.length - a.length);
const plain = (text: string) => text.replace(/[’']/g, "'");

/**
 * The rows of a subclass's spell table, read from the document's flattened
 * text: "… Prepared Spells Aid, Bless, Cure Wounds, Lesser Restoration Mass
 * Healing Word, Revivify …". Names in a row are joined by commas; a new row
 * starts where two names meet without one.
 */
export function spellTableRows(text: string): string[][] {
  const source = plain(text);
  const rows: string[][] = [];
  let at = 0;
  let lastEnd = -1;
  while (at < source.length) {
    const name = at === 0 || /\W/.test(source[at - 1]) ? SPELL_NAMES.find((candidate) => source.startsWith(plain(candidate), at) && !/\w/.test(source[at + candidate.length] ?? '')) : undefined;
    if (!name) {
      at += 1;
      continue;
    }
    const between = lastEnd >= 0 ? source.slice(lastEnd, at) : null;
    if (between !== null && /^,\s*$/.test(between)) rows[rows.length - 1].push(name);
    else rows.push([name]);
    lastEnd = at + name.length;
    at = lastEnd;
  }
  return rows;
}

function alwaysPreparedOf(name: ClassName): Array<{ level: number; spell: string; subclass: boolean }> {
  const found: Array<{ level: number; spell: string; subclass: boolean }> = [];
  const ownSubclass = new Set(findClass(name)?.subclass.features ?? []);
  for (const feature of featuresUpTo(name, 20)) {
    const text = feature.text.join(' ');
    const listed = /always have the listed spells prepared\.?/.exec(text);
    if (listed) {
      const table = text.slice(listed.index + listed[0].length);
      const levels = TABLE_LEVELS[name] ?? DEFAULT_TABLE_LEVELS;
      spellTableRows(table).forEach((row, index) => {
        for (const spell of row) found.push({ level: levels[index] ?? feature.level, spell, subclass: ownSubclass.has(feature) });
      });
      continue;
    }
    for (const match of text.matchAll(/always have the (.+?) spells? prepared/g)) {
      for (const part of match[1].split(/\s+and\s+/)) {
        const spell = findSpell(part);
        if (spell) found.push({ level: feature.level, spell: spell.name, subclass: ownSubclass.has(feature) });
      }
    }
  }
  return found;
}

/**
 * The Circle of the Land Spells table, by land. The document flattens it to
 * "Arid Land Druid Level Circle Spells Blur, Burning Hands, Fire Bolt Fireball
 * Blight Wall of Stone Polar Land …", which loses the Druid Level column: its
 * rows are levels 3, 5, 7 and 9.
 */
const LAND_LEVELS = [3, 5, 7, 9];
function landSpellsOf(name: ClassName): Record<string, Array<{ level: number; spell: string }>> | null {
  const feature = featuresUpTo(name, 20).find((entry) => entry.name === 'Circle of the Land Spells');
  if (!feature) return null;
  const text = feature.text.join(' ');
  const out: Record<string, Array<{ level: number; spell: string }>> = {};
  const headings = [...text.matchAll(/(\w+) Land Druid Level Circle Spells/g)];
  headings.forEach((heading, index) => {
    const table = text.slice(heading.index + heading[0].length, headings[index + 1]?.index ?? text.length);
    out[heading[1]] = spellTableRows(table).flatMap((row, at) => row.map((spell) => ({ level: LAND_LEVELS[at] ?? 9, spell })));
  });
  return Object.keys(out).length > 0 ? out : null;
}

/** The levels a class table gives a "Mystic Arcanum (level 6 spell)" at. */
function mysticArcanumOf(name: ClassName): Array<{ level: number; spellLevel: number }> | null {
  const found: Array<{ level: number; spellLevel: number }> = [];
  (findClass(name)?.featuresByLevel ?? []).forEach((names, index) => {
    for (const entry of names) {
      const arcanum = /^Mystic Arcanum \(level (\d) spell\)$/.exec(entry);
      if (arcanum) found.push({ level: index + 1, spellLevel: Number(arcanum[1]) });
    }
  });
  return found.length > 0 ? found : null;
}

/** The Bard level Magical Secrets comes at, and the lists it opens. */
function secretsOf(name: ClassName, prepared: readonly number[]): ClassSpellcasting['secrets'] {
  const feature = findClass(name)?.features.find((entry) => entry.name === 'Magical Secrets');
  if (!feature) return null;
  const before = prepared[feature.level - 2];
  return { upTo: LEVELS.map((level) => (level < feature.level ? 0 : prepared[level - 1] - before + (level - feature.level + 1))), lists: ['Cleric', 'Druid', 'Wizard'] };
}

const CACHE = new Map<ClassName, ClassSpellcasting | null>();

/** What a class's Spellcasting lets its character choose, level by level; null for a class that casts no spells. */
export function classSpellcasting(name: ClassName): ClassSpellcasting | null {
  if (CACHE.has(name)) return CACHE.get(name)!;
  const columns = findClass(name)?.columns ?? {};
  let result: ClassSpellcasting | null = null;
  if (columns['Prepared Spells']) {
    const maxSpellLevel = LEVELS.map((level) => {
      if (columns['Slot Level']) return count(columnAt(name, 'Slot Level', level));
      let highest = 0;
      for (let slot = 1; slot <= 9; slot++) if (count(columnAt(name, `Spell Slots Level ${slot}`, level)) > 0) highest = slot;
      return highest;
    });
    const prepared = LEVELS.map((level) => count(columnAt(name, 'Prepared Spells', level)));
    result = {
      cantrips: LEVELS.map((level) => count(columnAt(name, 'Cantrips', level))),
      prepared,
      maxSpellLevel,
      spellbook: name === 'Wizard' ? LEVELS.map((level) => 6 + 2 * (level - 1)) : null,
      alwaysPrepared: alwaysPreparedOf(name),
      secrets: secretsOf(name, prepared),
      landSpells: landSpellsOf(name),
      mysticArcanum: mysticArcanumOf(name),
    };
  }
  CACHE.set(name, result);
  return result;
}

/** The spells a class has on its list, cantrips (level 0) or of levels 1 to `maxLevel`. */
export function classSpellList(name: ClassName, kind: 'cantrip' | 'spell', maxLevel = 9): Spell[] {
  return allSpells().filter(
    (spell) => spell.classes.includes(name) && (kind === 'cantrip' ? spell.level === 0 : spell.level >= 1 && spell.level <= maxLevel)
  );
}

/** The spells a class's features make always prepared at a level; those of its subclass left out for one that is not the document's. */
export function alwaysPreparedAt(name: ClassName, level: number, withSubclass = true): string[] {
  return [...new Set((classSpellcasting(name)?.alwaysPrepared ?? []).filter((entry) => entry.level <= level && (withSubclass || !entry.subclass)).map((entry) => entry.spell))];
}

/** The spells a Circle of the Land Druid has prepared for a land ("Arid") at a Druid level, cantrips among them. */
export function landSpellsAt(land: string, level: number): Spell[] {
  const table = classSpellcasting('Druid')?.landSpells ?? {};
  const rows = Object.entries(table).find(([name]) => name.toLowerCase() === land.trim().toLowerCase())?.[1] ?? [];
  return rows.filter((row) => row.level <= level).flatMap((row) => findSpell(row.spell) ?? []);
}

/** The levels of the Mystic Arcanum spells a Warlock has at a level: [6, 7] at 13. */
export function mysticArcanumAt(level: number): number[] {
  return (classSpellcasting('Warlock')?.mysticArcanum ?? []).filter((entry) => entry.level <= level).map((entry) => entry.spellLevel);
}

/** What one casting class chooses at a level: how many of each, and from what. */
export interface SpellAllowance {
  class: ClassName;
  cantrips: number;
  prepared: number;
  maxSpellLevel: number;
  spellbook: number | null;
  alwaysPrepared: string[];
  /** A Warlock's Mystic Arcanum: one spell of each of these levels. */
  mysticArcanum: number[];
}

/** What another feature adds to a class's choice: a Thaumaturge's extra cantrip, a Land Druid's prepared spells. */
export interface AllowanceExtra {
  cantrips?: number;
  alwaysPrepared?: readonly string[];
  /** Spells a Wizard's features add to its spellbook beside the two of each level: Evocation Savant's. */
  book?: readonly string[];
  /** Spells and cantrips the character has from elsewhere (a feat, its species), which the class does not choose. */
  elsewhere?: readonly string[];
  /** The character's subclass is not the document's: its spells are not either. */
  otherSubclass?: boolean;
}

/** The levels a character has in its classes: one number for all of them, or each class's own. */
export type LevelsIn = number | Partial<Record<ClassName, number>>;
const levelOf = (levels: LevelsIn, name: ClassName) => (typeof levels === 'number' ? levels : (levels[name] ?? 1));

/** Whether a class can choose a spell for its list: one of its own, or with Magical Secrets one of the lists that opens. */
export const canLearn = (name: ClassName, level: number, spell: Spell): boolean =>
  spell.classes.includes(name) ||
  ((classSpellcasting(name)?.secrets?.upTo[level - 1] ?? 0) > 0 && classSpellcasting(name)!.secrets!.lists.some((list) => spell.classes.includes(list)));

export function spellAllowance(name: ClassName, level: number, extra: AllowanceExtra = {}): SpellAllowance | null {
  const casting = classSpellcasting(name);
  if (!casting) return null;
  const at = Math.max(1, Math.min(20, level)) - 1;
  const always = [...new Set([...alwaysPreparedAt(name, level, !extra.otherSubclass), ...(extra.alwaysPrepared ?? [])])];
  const maxSpellLevel = casting.maxSpellLevel[at];
  // A count the list cannot fill is the list's size.
  const cantrips = Math.min(casting.cantrips[at] + (extra.cantrips ?? 0), classSpellList(name, 'cantrip').filter((spell) => !extra.elsewhere?.includes(spell.name)).length);
  const pool = classSpellList(name, 'spell', maxSpellLevel).filter((spell) => !always.includes(spell.name) && !(casting.spellbook === null && extra.elsewhere?.includes(spell.name))).length;
  const added = extra.book?.length ?? 0;
  const spellbook = casting.spellbook ? Math.min(casting.spellbook[at], pool - added) : null;
  const mysticArcanum = name === 'Warlock' ? mysticArcanumAt(level) : [];
  return { class: name, cantrips, prepared: Math.min(casting.prepared[at], spellbook === null ? pool : spellbook + added), maxSpellLevel, spellbook, alwaysPrepared: always, mysticArcanum };
}

export interface SpellPicks {
  class: ClassName;
  cantrips?: readonly string[];
  prepared?: readonly string[];
  /** A Wizard's spellbook, the prepared spells among them. */
  spellbook?: readonly string[];
  /** A Warlock's Mystic Arcanum: one spell of each level it has one of. */
  mysticArcanum?: readonly string[];
}

/**
 * The most spells of level `spellLevel` or higher a Wizard's book can hold
 * at a level: two for each Wizard level after the first that had slots of
 * that level. The six of level 1 are level 1.
 */
export function spellbookCeiling(level: number, spellLevel: number): number {
  const casting = classSpellcasting('Wizard')!;
  if (spellLevel <= 1) return casting.spellbook![level - 1];
  return 2 * LEVELS.filter((at) => at >= 2 && at <= level && casting.maxSpellLevel[at - 1] >= spellLevel).length;
}

/** Why one more spell does not go into a Wizard's spellbook beside those in it: only so many can be of the higher levels. */
export function spellbookFull(level: number, book: readonly string[], spell: string): string | null {
  const levels = [...book, spell].map((name) => findSpell(name)?.level ?? 1);
  for (let spellLevel = levels[levels.length - 1]; spellLevel >= 2; spellLevel--) {
    const ceiling = spellbookCeiling(level, spellLevel);
    if (levels.filter((entry) => entry >= spellLevel).length > ceiling) return `At most ${ceiling} of level ${spellLevel} or higher`;
  }
  return null;
}

/** Why one more spell of another class's list is not prepared: Magical Secrets covers those learned since level 10. */
export function secretsFull(name: ClassName, level: number, prepared: readonly string[], spell: string): string | null {
  const secrets = classSpellcasting(name)?.secrets?.upTo[level - 1] ?? 0;
  const foreign = (entry: string) => !findSpell(entry)?.classes.includes(name);
  return secrets > 0 && foreign(spell) && prepared.filter(foreign).length >= secrets ? `At most ${secrets} of other lists` : null;
}

/** Everything wrong with the spells chosen for the casting classes of a character. */
export function spellPicksRefusals(
  tracks: readonly ClassName[],
  levels: LevelsIn,
  picks: readonly SpellPicks[],
  extras: Partial<Record<ClassName, AllowanceExtra>> = {}
): string[] {
  const errors: string[] = [];
  for (const pick of picks) {
    if (!tracks.includes(pick.class)) errors.push(`${pick.class} is not one of this character's classes`);
    else if (!classSpellcasting(pick.class)) errors.push(`${pick.class} has no spells to choose`);
  }
  for (const name of tracks) {
    const level = levelOf(levels, name);
    const allowance = spellAllowance(name, level, extras[name]);
    if (!allowance) continue;
    const entries = picks.filter((pick) => pick.class === name);
    if (entries.length !== 1) {
      errors.push(`Choose the spells of ${name} once`);
      continue;
    }
    const pick = entries[0];
    const check = (list: readonly string[] | undefined, what: string, wanted: number, allowed: (spell: Spell) => string | null) => {
      const spells = (list ?? []).map((written) => ({ written, spell: findSpell(written) }));
      const unknown = spells.find((entry) => !entry.spell);
      if (unknown) {
        errors.push(`"${unknown.written}" is not a spell of the reference document`);
        return [];
      }
      const found = spells.map((entry) => entry.spell!);
      if (new Set(found.map((spell) => spell.id)).size !== found.length) errors.push(`${name} chooses each of its ${what} once`);
      if (found.length !== wanted) errors.push(`${name} chooses ${wanted} ${what} at level ${level}`);
      for (const spell of found) {
        const refusal = allowed(spell);
        if (refusal) {
          errors.push(refusal);
          break;
        }
      }
      return found;
    };
    const onList = (spell: Spell) => (spell.classes.includes(name) ? null : `${spell.name} is not on the ${name} spell list`);
    check(pick.cantrips, 'cantrips', allowance.cantrips, (spell) => onList(spell) ?? (spell.level === 0 ? null : `${spell.name} is not a cantrip`));
    const leveled = (spell: Spell) =>
      (canLearn(name, level, spell) ? null : onList(spell)) ??
      (spell.level === 0 ? `${spell.name} is a cantrip` : null) ??
      (spell.level > allowance.maxSpellLevel ? `${name} has no spell slots of level ${spell.level} for ${spell.name}` : null) ??
      (allowance.alwaysPrepared.includes(spell.name) ? `${spell.name} is always prepared by a feature, and is not chosen` : null);
    if (allowance.spellbook !== null) {
      const book = check(pick.spellbook, 'spells for the spellbook', allowance.spellbook, leveled);
      for (let spellLevel = 2; spellLevel <= allowance.maxSpellLevel; spellLevel++) {
        const ceiling = spellbookCeiling(level, spellLevel);
        if (book.filter((spell) => spell.level >= spellLevel).length > ceiling) {
          errors.push(`A level ${level} Wizard's spellbook holds at most ${ceiling} spells of level ${spellLevel} or higher: two for each level that had those slots`);
          break;
        }
      }
      const added = (extras[name]?.book ?? []).flatMap((written) => findSpell(written) ?? []);
      const twice = book.find((spell) => added.some((other) => other.id === spell.id));
      if (twice) errors.push(`${twice.name} is already in the spellbook by another feature: choose another`);
      const inBook = new Set([...book, ...added].map((spell) => spell.id));
      check(pick.prepared, 'prepared spells', allowance.prepared, (spell) => (inBook.has(spell.id) ? null : `${spell.name} is not in the spellbook`));
    } else {
      if ((pick.spellbook ?? []).length > 0) errors.push(`${name} keeps no spellbook`);
      const prepared = check(pick.prepared, 'prepared spells', allowance.prepared, leveled);
      const secrets = classSpellcasting(name)?.secrets?.upTo[level - 1] ?? 0;
      if (secrets > 0 && prepared.filter((spell) => !spell.classes.includes(name)).length > secrets) {
        errors.push(`Magical Secrets at ${name} level ${level} covers at most ${secrets} spells of other lists: those learned or replaced since level 10`);
      }
    }
    // Mystic Arcanum: one Warlock spell of each level the table gives, cast without a slot.
    if (allowance.mysticArcanum.length === 0) {
      if ((pick.mysticArcanum ?? []).length > 0) errors.push(`${name} has no Mystic Arcanum at level ${level}`);
      continue;
    }
    const before = errors.length;
    const arcana = check(pick.mysticArcanum, 'Mystic Arcanum spells', allowance.mysticArcanum.length, (spell) => onList(spell));
    const arcanaLevels = arcana.map((spell) => spell.level).sort((a, b) => a - b);
    if (errors.length === before && arcanaLevels.join() !== allowance.mysticArcanum.join()) {
      errors.push(`Mystic Arcanum at level ${level} is one Warlock spell of each level: ${allowance.mysticArcanum.join(', ')}`);
    }
  }
  return errors;
}

export interface SheetSpell {
  name: string;
  level: number;
  prepared: boolean;
  ritual: boolean;
  concentration: boolean;
}

const sheetSpell = (spell: Spell, prepared: boolean): SheetSpell => ({
  name: spell.name,
  level: spell.level,
  prepared,
  ritual: spell.ritual,
  concentration: spell.concentration,
});

/**
 * The cantrips and spells the sheet lists for checked picks: each class's
 * always-prepared spells, its prepared spells, and a Wizard's spellbook with
 * those not prepared marked so. A spell two classes both have is listed once,
 * prepared if either prepares it.
 */
export function sheetSpellsOf(
  tracks: readonly ClassName[],
  levels: LevelsIn,
  picks: readonly SpellPicks[],
  extras: Partial<Record<ClassName, AllowanceExtra & { alwaysCantrips?: readonly string[] }>> = {}
): { cantrips: string[]; spells: SheetSpell[] } {
  const cantrips: string[] = [];
  const spells = new Map<string, SheetSpell>();
  const add = (spell: Spell | null, prepared: boolean) => {
    if (!spell) return;
    const known = spells.get(spell.id);
    spells.set(spell.id, sheetSpell(spell, prepared || (known?.prepared ?? false)));
  };
  for (const name of tracks) {
    if (!classSpellcasting(name)) continue;
    for (const spell of [...alwaysPreparedAt(name, levelOf(levels, name), !extras[name]?.otherSubclass), ...(extras[name]?.alwaysPrepared ?? [])]) add(findSpell(spell), true);
    for (const written of extras[name]?.alwaysCantrips ?? []) {
      const spell = findSpell(written);
      if (spell && !cantrips.includes(spell.name)) cantrips.push(spell.name);
    }
    const pick = picks.find((entry) => entry.class === name);
    for (const written of pick?.cantrips ?? []) {
      const spell = findSpell(written);
      if (spell && !cantrips.includes(spell.name)) cantrips.push(spell.name);
    }
    const prepared = new Set((pick?.prepared ?? []).map((written) => findSpell(written)?.id));
    for (const written of [...(pick?.spellbook ?? []), ...(extras[name]?.book ?? [])]) add(findSpell(written), prepared.has(findSpell(written)?.id));
    for (const written of pick?.prepared ?? []) add(findSpell(written), true);
    // Mystic Arcanum is listed for combat to read; grantedSpells.ts says it is cast without a slot.
    for (const written of pick?.mysticArcanum ?? []) add(findSpell(written), true);
  }
  return { cantrips, spells: [...spells.values()].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) };
}
