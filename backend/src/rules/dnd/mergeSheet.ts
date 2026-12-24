// ============================================
// Putting a gained level onto a sheet
//
// `base` is the sheet the character's choices make at the level it is at,
// `next` the one they make a level later (characterState.ts). Only what is
// different between the two is written, onto the sheet the player has:
//
//   • a number goes up by as much as the two differ, so a bonus the player
//     wrote in stays;
//   • a feature, a spell or a proficiency that is new is added, one that is
//     replaced is taken out by name, and everything else is left as it is,
//     the player's own entries and their edited texts among it;
//   • what is spent stays spent: current Hit Points, spell slots, uses of
//     features, Hit Dice. A new Hit Die and a new slot come unspent;
//   • the attacks of the document's weapons get the new bonus; another
//     attack is named in the notes, for the player to raise.
//
// Inventory, coins, notes, the story and the figure are not touched.
//
// Pure.
// ============================================

import { findSrdWeapon, type WeaponAttack } from '../../utils/srdWeapons';
import { ABILITIES, ABILITY_NAMES, abilityLabel, modifierOf, recordOf, wielderOf, type CharacterState, type HitDicePool, type Resolved } from './characterState';
import { classesIn, levelsOf, type Path } from './classPath';
import { bareName, boxItems, plainName, type Sheet } from './readSheet';
import { columnAt } from './classes';
import type { ClassName } from './advancement';
import type { GrantedSpell } from './grantedSpells';
import { SKILL_KEYS, SKILLS, skillLabel } from './skills';
import type { SheetSpell } from './spellChoices';
import { findSpell } from './spells';
import { attackFor, type Wielder } from './startingEquipment';

export interface Change {
  kind: 'number' | 'feature' | 'spell' | 'proficiency' | 'resource';
  label: string;
  /** What it was and what it is, for a number. */
  from?: string;
  to?: string;
  /** The rule's own text, for a feature. */
  text?: string;
  /** It is taken out, not put in. */
  removed?: boolean;
}

interface Side {
  state: CharacterState;
  at: Resolved;
  sheet: Sheet;
}
type Entry = { name: string; description?: string };
type Row = Record<string, unknown>;

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const record = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {});
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const signed = (value: number) => (value < 0 ? `−${-value}` : `+${value}`);
const nameOf = (entry: string | Entry) => (typeof entry === 'string' ? entry : entry.name);

/** "1d8+3" with its bonus raised by `delta`; null for a roll that is not dice and a bonus. */
function raisedRoll(roll: string, delta: number): string | null {
  const found = /^\s*(\d*d\d+|\d+)\s*(?:([+\-−])\s*(\d+))?\s*$/i.exec(roll);
  if (!found) return null;
  const bonus = (found[3] ? Number(found[3]) * (found[2] === '+' ? 1 : -1) : 0) + delta;
  return bonus === 0 ? found[1] : `${found[1]}${bonus < 0 ? '-' : '+'}${Math.abs(bonus)}`;
}

/** The part of a list of proficiencies `next` has and `base` does not. */
const added = (base: unknown, next: unknown) => {
  const had = new Set(boxItems(base).map(plainName));
  return boxItems(next).filter((item) => !had.has(plainName(item)));
};

function mergeAttacks(rows: Row[], base: Wielder, next: Wielder, notes: string[]): Row[] {
  const changed = base.proficiencyBonus !== next.proficiencyBonus || base.str !== next.str || base.dex !== next.dex;
  const own: string[] = [];
  const out = rows.map((row) => {
    const weapon = findSrdWeapon(typeof row.name === 'string' ? row.name : '');
    if (!weapon) {
      if (changed && typeof row.name === 'string') own.push(row.name);
      return row;
    }
    const before: WeaponAttack & { useMastery?: boolean } = attackFor(weapon, base);
    const after = attackFor(weapon, next);
    const merged: Row = { ...row };
    if (number(row.attackBonus) !== null) merged.attackBonus = (row.attackBonus as number) + after.attackBonus - before.attackBonus;
    if (row.damageRoll === before.damageRoll) merged.damageRoll = after.damageRoll;
    else if (before.damageRoll !== after.damageRoll && typeof row.damageRoll === 'string') {
      const modifier = (roll: string) => Number(/[+-]\d+$/.exec(roll)?.[0] ?? 0);
      const raised = raisedRoll(row.damageRoll, modifier(after.damageRoll) - modifier(before.damageRoll));
      if (raised) merged.damageRoll = raised;
      else own.push(row.name as string);
    }
    if (typeof row.notes === 'string' && before.notes && row.notes.includes(before.notes)) merged.notes = row.notes.replace(before.notes, after.notes);
    if (after.useMastery) merged.useMastery = true;
    return merged;
  });
  if (own.length > 0) notes.push(`These attacks are not of the reference document’s weapons, so their bonus is yours to raise: ${[...new Set(own)].join(', ')}.`);
  return out;
}

/** The feature list with the ones the level adds, each after the one the rules list it after, and without the ones it replaces. */
function mergeFeatures(current: Array<string | Entry>, base: Entry[], next: Entry[], changes: Change[]): Array<string | Entry> {
  const out = [...current];
  // By name and how many of it there are: a feat can be taken twice.
  const count = (entries: ReadonlyArray<string | Entry>) => {
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(plainName(nameOf(entry)), (counts.get(plainName(nameOf(entry))) ?? 0) + 1);
    return counts;
  };
  const had = count(base);
  const has = count(next);
  for (const [name, times] of had) {
    for (let left = times - (has.get(name) ?? 0); left > 0; left--) {
      const at = out.findIndex((entry) => plainName(nameOf(entry)) === name);
      if (at < 0) continue;
      changes.push({ kind: 'feature', label: nameOf(out[at]), removed: true });
      out.splice(at, 1);
    }
  }
  const seen = new Map<string, number>();
  next.forEach((entry, index) => {
    const name = plainName(entry.name);
    const time = (seen.get(name) ?? 0) + 1;
    seen.set(name, time);
    const old = base.filter((other) => plainName(other.name) === name)[time - 1];
    if (old) {
      // The same feature with something more in its text (what was chosen for it): written unless the player changed the text.
      if (old.description === entry.description) return;
      const at = out.findIndex((other) => typeof other !== 'string' && plainName(other.name) === name && other.description === old.description);
      if (at >= 0) out[at] = { ...(out[at] as Entry), description: entry.description };
      return;
    }
    // Written by hand before its level, under its own name or with the class after it.
    if (time === 1 && out.some((other) => plainName(nameOf(other)) === name || bareName(nameOf(other)) === name)) return;
    let at = -1;
    for (let before = index - 1; before >= 0 && at < 0; before--) {
      const previous = plainName(next[before].name);
      out.forEach((other, position) => {
        if (plainName(nameOf(other)) === previous) at = position;
      });
    }
    out.splice(at >= 0 ? at + 1 : out.length, 0, entry);
    changes.push({ kind: 'feature', label: entry.name, text: entry.description });
  });
  return out;
}

/** Hit Dice: one more of the level's die, unspent, in the pool of that die or in a new one. */
function mergeHitDice(pools: Row[], base: HitDicePool[], next: HitDicePool[]): Row[] {
  const out = pools.map((pool) => ({ ...pool }));
  for (const pool of next) {
    const old = base.find((entry) => entry.die === pool.die);
    const more = pool.maximum - (old?.maximum ?? 0);
    if (more <= 0) continue;
    const total = (row: Row) => /^\s*(\d+)\s*(d\d+)\s*$/i.exec(typeof row.total === 'string' ? row.total : '');
    const at = out.findIndex((row) => (typeof row.die === 'string' && row.die ? row.die.toLowerCase() === pool.die : total(row)?.[2].toLowerCase() === pool.die));
    if (at < 0) {
      out.push({ ...pool, maximum: more, remaining: more });
      continue;
    }
    const row = out[at];
    const packed = total(row);
    if (number(row.maximum) !== null) row.maximum = (row.maximum as number) + more;
    if (packed) row.total = `${Number(packed[1]) + more}${packed[2]}`;
    row.remaining = (number(row.remaining) ?? 0) + more;
    if (old && row.class === old.class) row.class = pool.class;
  }
  return out;
}

function mergeSpellcasting(sheet: Sheet, base: Side, next: Side, changes: Change[]): Row | undefined {
  const target = record(next.sheet.spellcasting);
  if (!next.sheet.spellcasting) return sheet.spellcasting as Row | undefined;
  const source = record(base.sheet.spellcasting);
  if (!sheet.spellcasting) {
    for (const name of list<string>(target.cantrips)) changes.push({ kind: 'spell', label: name });
    for (const spell of list<SheetSpell>(target.spells)) changes.push({ kind: 'spell', label: spell.name });
    return target;
  }
  const out: Row = { ...record(sheet.spellcasting) };
  if (!out.class || out.class === source.class) out.class = target.class;
  if (!out.ability && target.ability) out.ability = target.ability;
  for (const key of ['spellSaveDC', 'spellAttackBonus'] as const) {
    const was = number(source[key]);
    const is = number(target[key]);
    if (is === null) continue;
    const now = number(out[key]);
    out[key] = now === null || was === null ? is : now + is - was;
  }
  const same = (a: string, b: string) => (findSpell(a)?.id ?? plainName(a)) === (findSpell(b)?.id ?? plainName(b));
  const drop = (name: string) => changes.push({ kind: 'spell', label: name, removed: true });

  const cantrips = [...list<string>(out.cantrips)];
  for (const name of list<string>(source.cantrips)) {
    if (list<string>(target.cantrips).some((other) => same(other, name))) continue;
    const at = cantrips.findIndex((other) => same(other, name));
    if (at >= 0) drop(cantrips.splice(at, 1)[0]);
  }
  for (const name of list<string>(target.cantrips)) {
    if (cantrips.some((other) => same(other, name))) continue;
    cantrips.push(name);
    changes.push({ kind: 'spell', label: name });
  }
  out.cantrips = cantrips;

  const spells = [...list<SheetSpell>(out.spells)];
  for (const spell of list<SheetSpell>(source.spells)) {
    if (list<SheetSpell>(target.spells).some((other) => same(other.name, spell.name))) continue;
    const at = spells.findIndex((other) => same(other.name, spell.name));
    if (at >= 0) drop(spells.splice(at, 1)[0].name);
  }
  for (const spell of list<SheetSpell>(target.spells)) {
    const at = spells.findIndex((other) => same(other.name, spell.name));
    const old = list<SheetSpell>(source.spells).find((other) => same(other.name, spell.name));
    if (at >= 0) {
      // Prepared by this level (a Wizard's own spell mastered, a subclass's): the rest stays as the player has it.
      if (spell.prepared && !old?.prepared && !spells[at].prepared) {
        spells[at] = { ...spells[at], prepared: true };
        changes.push({ kind: 'spell', label: `${spell.name} (prepared)` });
      }
      continue;
    }
    const after = spells.findIndex((other) => other.level > spell.level || (other.level === spell.level && other.name.localeCompare(spell.name) > 0));
    spells.splice(after >= 0 ? after : spells.length, 0, spell);
    changes.push({ kind: 'spell', label: spell.prepared ? spell.name : `${spell.name} (not prepared)` });
  }
  out.spells = spells;

  const key = (grant: GrantedSpell) => `${findSpell(grant.name)?.id ?? plainName(grant.name)}|${grant.source}`;
  const before = new Map(list<GrantedSpell>(source.grantedSpells).map((grant) => [key(grant), grant]));
  const after = new Map(list<GrantedSpell>(target.grantedSpells).map((grant) => [key(grant), grant]));
  const grants = list<GrantedSpell>(out.grantedSpells).flatMap((grant) => {
    const old = before.get(key(grant));
    const now = after.get(key(grant));
    if (old && !now) return [];
    // A Forest Gnome's casts go up with the Proficiency Bonus.
    return old && now && old.freeCasts !== now.freeCasts ? [{ ...grant, freeCasts: (grant.freeCasts ?? 0) + (now.freeCasts ?? 0) - (old.freeCasts ?? 0) }] : [grant];
  });
  for (const [id, grant] of after) if (!before.has(id) && !grants.some((other) => key(other) === id)) grants.push(grant);
  // In the rules' order when they are all the rules' own.
  const order = [...after.keys()];
  if (grants.every((grant) => after.has(key(grant)))) grants.sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)));
  if (grants.length > 0 || out.grantedSpells) out.grantedSpells = grants;

  // Slots: the totals change by what the level gives, and those spent stay spent. A Warlock's slots
  // rise a level all together: what was spent of them is spent of the new ones.
  const slots = record(out.slots) as Record<string, { total?: number; expended?: number } | undefined>;
  const row = (from: unknown, level: number) => record(record(from)[String(level)]);
  let carried = 0;
  const merged: Row = {};
  for (let level = 1; level <= 9; level++) {
    const delta = (number(row(target.slots, level).total) ?? 0) - (number(row(source.slots, level).total) ?? 0);
    const now = slots[String(level)] ?? {};
    const total = Math.max(0, (now.total ?? 0) + delta);
    const spent = now.expended ?? 0;
    const kept = Math.min(total, spent + (delta > 0 ? carried : 0));
    if (delta > 0) carried = 0;
    carried += Math.max(0, spent - total);
    merged[String(level)] = { total, expended: kept };
    if (delta !== 0) changes.push({ kind: 'number', label: `Level ${level} spell slots`, from: String(now.total ?? 0), to: String(total) });
  }
  out.slots = merged;
  return out;
}

/** The numbers of the class tables a player keeps in mind that are not on the sheet as such: Rages, Sneak Attack dice. */
function tableChanges(base: Path, next: Path): Change[] {
  const before = levelsOf(base);
  const after = levelsOf(next);
  const COLUMNS: Partial<Record<ClassName, string[]>> = {
    Barbarian: ['Rages', 'Rage Damage'], Bard: ['Bardic Die'], Cleric: ['Channel Divinity'], Druid: ['Wild Shape'], Fighter: ['Second Wind'],
    Monk: ['Martial Arts', 'Focus Points', 'Unarmored Movement'], Paladin: ['Channel Divinity'], Ranger: ['Favored Enemy'], Rogue: ['Sneak Attack'],
    Sorcerer: ['Sorcery Points'],
  };
  return classesIn(next).flatMap((name) =>
    (COLUMNS[name] ?? []).flatMap((column) => {
      const was = before[name] ? (columnAt(name, column, before[name]!) ?? '—') : '—';
      const is = columnAt(name, column, after[name]!) ?? '—';
      return was === is ? [] : [{ kind: 'resource' as const, label: column, from: was, to: is }];
    })
  );
}

export function mergeLevel(
  sheet: Sheet,
  base: Side,
  next: Side & { wielder: Wielder },
  options: { path: Path; pendingRoll?: { die: number; average: number } }
): { sheet: Sheet; changes: Change[]; notes: string[] } {
  const changes: Change[] = [];
  const notes: string[] = [];
  const out: Sheet = { ...sheet };
  /** A number of the sheet raised by what the two sides differ; nothing when the sheet does not have it. */
  const raise = (key: string, label: string | null) => {
    const was = number(sheet[key]);
    const delta = (number(next.sheet[key]) ?? 0) - (number(base.sheet[key]) ?? 0);
    if (was === null || delta === 0) return;
    out[key] = was + delta;
    if (label) changes.push({ kind: 'number', label, from: String(was), to: String(was + delta) });
  };

  out.level = next.at.level;
  changes.push({ kind: 'number', label: 'Level', from: String(base.at.level), to: String(next.at.level) });
  // The class line: a new class goes after the ones there; one that says its levels ("Fighter 3") says them no more, the record does.
  const classes = next.at.classes;
  const written = (typeof sheet.class === 'string' ? sheet.class : '').split('/').map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (written.length !== classes.length || classes.some((name) => !written.includes(name.toLowerCase()))) out.class = classes.join(' / ');
  const nowLevels = next.at.levels;
  const thenLevels = base.at.levels;
  if (classes.length > 1) {
    for (const name of classes) {
      if (nowLevels[name] !== thenLevels[name]) changes.push({ kind: 'number', label: `${name} level`, from: String(thenLevels[name] ?? 0), to: String(nowLevels[name]) });
    }
  }

  // ── Hit Points and Hit Dice ────────────────────────────────────────────
  const hp = record(sheet.hp);
  const gained = (record(next.sheet.hp).maximum as number) - (record(base.sheet.hp).maximum as number);
  const maximum = number(hp.maximum);
  out.hp = maximum === null ? next.sheet.hp : { ...hp, maximum: Math.max(1, maximum + gained) };
  const from = maximum ?? 0;
  const roll = options.pendingRoll;
  changes.push({
    kind: 'number', label: 'Hit Point maximum', from: String(from),
    to: roll ? `${from + gained - roll.average + 1} to ${from + gained - roll.average + roll.die}` : String(maximum === null ? record(next.sheet.hp).maximum : maximum + gained),
  });
  const pools = list<Row>(sheet.hitDice);
  const nextPools = next.sheet.hitDice as HitDicePool[];
  out.hitDice = pools.length > 0 ? mergeHitDice(pools, base.sheet.hitDice as HitDicePool[], nextPools) : nextPools;
  const newDie = nextPools.find((pool) => pool.maximum > ((base.sheet.hitDice as HitDicePool[]).find((other) => other.die === pool.die)?.maximum ?? 0));
  if (newDie) changes.push({ kind: 'resource', label: 'Hit Dice', to: `one more ${newDie.die}` });

  // ── Scores, saves, skills ──────────────────────────────────────────────
  raise('proficiencyBonus', 'Proficiency Bonus');
  const stats = record(sheet.stats);
  const newStats: Row = { ...stats };
  for (const ability of ABILITIES) {
    const delta = next.state.scores[ability] - base.state.scores[ability];
    if (delta === 0) continue;
    const score = next.state.scores[ability];
    newStats[ABILITY_NAMES[ability]] = { ...record(stats[ABILITY_NAMES[ability]]), score, modifier: Math.floor((score - 10) / 2) };
    changes.push({ kind: 'number', label: abilityLabel(ability), from: String(base.state.scores[ability]), to: String(score) });
  }
  out.stats = newStats;
  const saves = record(sheet.savingThrows);
  if (sheet.savingThrows) {
    const mergedSaves: Row = { ...saves };
    for (const ability of ABILITIES) {
      const name = ABILITY_NAMES[ability];
      const row = record(saves[name]);
      const was = record(record(base.sheet.savingThrows)[name]);
      const is = record(record(next.sheet.savingThrows)[name]);
      const modifier = Math.floor((next.state.scores[ability] - 10) / 2) - Math.floor((base.state.scores[ability] - 10) / 2);
      const gains = is.proficient === true && was.proficient !== true && row.proficient !== true;
      const proficient = row.proficient === true || gains;
      const bonus = modifier + (gains ? (next.sheet.proficiencyBonus as number) : proficient ? (next.sheet.proficiencyBonus as number) - (base.sheet.proficiencyBonus as number) : 0);
      mergedSaves[name] = { ...row, ...(gains ? { proficient: true } : {}), ...(number(row.bonus) !== null ? { bonus: (row.bonus as number) + bonus } : {}) };
      if (gains) changes.push({ kind: 'proficiency', label: `${abilityLabel(ability)} saving throws` });
    }
    out.savingThrows = mergedSaves;
  } else out.savingThrows = next.sheet.savingThrows;
  const nextSkills = record(next.sheet.skills);
  const baseSkills = record(base.sheet.skills);
  const skills = record(sheet.skills);
  const mergedSkills: Row = {};
  for (const skill of SKILL_KEYS) {
    const is = record(nextSkills[skill]);
    const was = record(baseSkills[skill]);
    const row = sheet.skills ? record(skills[skill]) : was;
    const proficient = row.proficient === true || (is.proficient === true && was.proficient !== true);
    const expertise = row.expertise === true || (is.expertise === true && was.expertise !== true);
    // A box the player ticked or cleared counts as it is on the sheet; the rest, half the bonus of Jack of All Trades too, as the rules have it.
    const asRules = (row.proficient === true) === (was.proficient === true) && (row.expertise === true) === (was.expertise === true);
    const times = (has: boolean, twice: boolean) => (twice ? 2 : has ? 1 : 0);
    const ability = SKILLS[skill];
    const delta = asRules
      ? (is.bonus as number) - (was.bonus as number)
      : modifierOf(next.state.scores[ability]) - modifierOf(base.state.scores[ability]) +
        times(proficient, expertise) * (next.sheet.proficiencyBonus as number) - times(row.proficient === true, row.expertise === true) * (base.sheet.proficiencyBonus as number);
    mergedSkills[skill] = {
      ...row,
      proficient,
      expertise,
      bonus: (number(row.bonus) ?? (was.bonus as number)) + delta,
    };
    if (is.expertise && !was.expertise) changes.push({ kind: 'proficiency', label: `Expertise in ${skillLabel(skill)}` });
    else if (is.proficient && !was.proficient) changes.push({ kind: 'proficiency', label: skillLabel(skill) });
  }
  out.skills = mergedSkills;
  raise('passivePerception', null);
  raise('initiativeBonus', null);
  raise('initiative', 'Initiative');
  raise('armorClass', 'Armor Class');
  raise('speed', 'Speed');

  // ── Proficiencies ──────────────────────────────────────────────────────
  const boxes = sheet.proficiencies && !Array.isArray(sheet.proficiencies) ? record(sheet.proficiencies) : null;
  const flat = list<string>(Array.isArray(sheet.proficiencies) ? sheet.proficiencies : sheet.proficienciesAndLanguages);
  const mergedBoxes: Row = { ...(boxes ?? {}) };
  const news: string[] = [];
  for (const key of ['armor', 'weapons', 'tools', 'languages'] as const) {
    const more = added(record(base.sheet.proficiencies)[key], record(next.sheet.proficiencies)[key]).filter(
      (item) => !boxItems(mergedBoxes[key]).some((other) => plainName(other) === plainName(item))
    );
    if (more.length === 0) continue;
    news.push(...more);
    const text = typeof mergedBoxes[key] === 'string' ? (mergedBoxes[key] as string).trim() : '';
    mergedBoxes[key] = [text, ...more].filter(Boolean).join(key === 'languages' ? ', ' : '; ');
    for (const label of more) changes.push({ kind: 'proficiency', label });
  }
  if (news.length > 0) {
    if (boxes || flat.length === 0) out.proficiencies = mergedBoxes;
    if (flat.length > 0) out[Array.isArray(sheet.proficiencies) ? 'proficiencies' : 'proficienciesAndLanguages'] = [...flat, ...news];
  }

  // ── Attacks, features, spells ──────────────────────────────────────────
  if (Array.isArray(sheet.attacks)) out.attacks = mergeAttacks(list<Row>(sheet.attacks), wielderOf(base.state, base.at), next.wielder, notes);
  for (const name of next.state.masteries) if (!base.state.masteries.includes(name)) changes.push({ kind: 'proficiency', label: `Weapon Mastery: ${name}` });
  out.featuresAndTraits = mergeFeatures(list<string | Entry>(sheet.featuresAndTraits), base.sheet.featuresAndTraits as Entry[], next.sheet.featuresAndTraits as Entry[], changes);
  changes.push(...tableChanges(base.state.path, options.path));
  const spellcasting = mergeSpellcasting(sheet, base, next, changes);
  if (spellcasting) out.spellcasting = spellcasting;
  const casting = record(out.spellcasting);
  const wasCasting = record(sheet.spellcasting);
  for (const [key, label] of [['spellSaveDC', 'Spell save DC'], ['spellAttackBonus', 'Spell attack bonus']] as const) {
    const was = number(wasCasting[key]);
    const is = number(casting[key]);
    if (was !== null && is !== null && was !== is) {
      const show = (value: number) => (key === 'spellAttackBonus' ? signed(value) : String(value));
      changes.push({ kind: 'number', label, from: show(was), to: show(is) });
    }
  }
  out.build = recordOf(next.state);
  return { sheet: out, changes, notes };
}
