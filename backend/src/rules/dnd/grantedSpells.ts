// ============================================
// Spells a feat, a species or a feature grants, by the D&D rules
//
// SRD 5.2.1:
//
//   • Magic Initiate (Origin feat): two cantrips and one level 1 spell of
//     the Cleric, Druid or Wizard list, with Intelligence, Wisdom or Charisma
//     as their spellcasting ability, chosen when the feat is taken. The
//     level 1 spell is always prepared and cast once without a slot until a
//     Long Rest, or with a slot. A background that gives "Magic Initiate
//     (Cleric)" gives that list; a feat taken another way (a level's feat, a
//     campaign's free origin feat) chooses it. Taken again, it is another
//     list.
//   • Species: an Elf's lineage, a Gnome's and a Tiefling's legacy give a
//     cantrip at level 1 (a Rock Gnome two, and a Tiefling's Otherworldly
//     Presence Thaumaturgy) and a spell at character levels 3 and 5, always
//     prepared and cast once without a slot until a Long Rest (a Forest
//     Gnome's Speak with Animals as many times as the Proficiency Bonus).
//     Intelligence, Wisdom or Charisma is their ability, chosen at the build.
//   • Mystic Arcanum (Warlock 11, 13, 15, 17): its spells are cast once a
//     Long Rest without a slot, and never with one (spellChoices.ts has the
//     levels and checks the picks).
//
// On the sheet the spells are where combat reads them: cantrips in
// `spellcasting.cantrips`, the others in `spellcasting.spells`, prepared.
// The sheet has one spellcasting ability, so `spellcasting.grantedSpells`
// says for each granted spell where it comes from, the ability it is cast
// with when that is not the sheet's, and how many times a Long Rest it is
// cast without a slot. Those uses are counted like the other once-a-rest
// features (resources.ts), under the name "Misty Step (Elven Lineage)".
//
//   • What other features let the player choose (featureChoices.ts): a Bard's
//     Magical Discoveries, a Blessed or Druidic Warrior's cantrips, the
//     cantrips and rituals of a Pact of the Tome, a Wizard's Spell Mastery
//     and Signature Spells.
//
// Gaining a level brings the next species spell and more of a Forest Gnome's
// uses, and asks Magic Initiate's Spell Change (levelUp.ts). Left to the
// sheet: a High Elf's cantrip swapped on a Long Rest.
//
// Pure.
// ============================================

import { findSpecies, type Species } from './origins';
import { classSpellList } from './spellChoices';
import { findSpell, freeCastName, type Spell } from './spells';

export type CastingAbility = 'int' | 'wis' | 'cha';
export const CASTING_ABILITIES: readonly CastingAbility[] = ['int', 'wis', 'cha'];
export const ABILITY_LABEL: Readonly<Record<CastingAbility, string>> = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export const MAGIC_INITIATE = 'Magic Initiate';
export const MAGIC_INITIATE_LISTS = ['Cleric', 'Druid', 'Wizard'] as const;
export type MagicInitiateList = (typeof MAGIC_INITIATE_LISTS)[number];
export const MYSTIC_ARCANUM = 'Mystic Arcanum';

/** A granted spell as the sheet keeps it, beside its name in `cantrips` or `spells`. */
export interface GrantedSpell {
  name: string;
  /** What grants it: "Magic Initiate", "Elven Lineage", "Mystic Arcanum". */
  source: string;
  /** Its spellcasting ability in full ("Wisdom"), when it is not the sheet's. */
  ability?: string;
  /** How many times it is cast without a spell slot until a Long Rest. */
  freeCasts?: number;
  /** It is never cast with a slot: Mystic Arcanum. */
  noSlots?: boolean;
  /** Those casts come back on a Short Rest too: a Wizard's Signature Spells. */
  shortRest?: boolean;
}

export { freeCastName };

// ── Species ──────────────────────────────────────────────────────────────

/** The species traits whose spells take the ability chosen at the build. */
const LINEAGE_TRAITS = ['Elven Lineage', 'Fiendish Legacy', 'Gnomish Lineage'];

export interface SpeciesSpell {
  /** The character level it comes at. */
  level: number;
  spell: string;
  source: string;
  /** Casts without a slot a Long Rest; 'proficiency' for as many as the Proficiency Bonus; 0 for a cantrip. */
  freeCasts: number | 'proficiency';
}

/** "You know the Mending and Prestidigitation cantrips." */
function cantripsIn(text: string | undefined): Spell[] {
  const found: Spell[] = [];
  for (const match of (text ?? '').matchAll(/know the (.+?) cantrips?\b/g)) {
    for (const part of match[1].split(/\s*,\s*|\s+and\s+/)) {
      const spell = findSpell(part);
      if (spell?.level === 0 && !found.includes(spell)) found.push(spell);
    }
  }
  return found;
}

const lineageTrait = (species: Species) => species.traits.find((trait) => LINEAGE_TRAITS.includes(trait.name)) ?? null;

/** Whether a species has spells that take an ability chosen at the build. */
export function hasSpeciesSpells(speciesName: string): boolean {
  const species = findSpecies(speciesName);
  return species !== null && lineageTrait(species) !== null;
}

/**
 * Every spell a species gives with the lineage or legacy chosen (null for
 * none chosen yet), at any level: the lineage's own from its table or its
 * option, and a trait's cantrip that takes the lineage's ability (a
 * Tiefling's Otherworldly Presence).
 */
export function speciesSpellsOf(speciesName: string, lineage: string | null): SpeciesSpell[] {
  const species = findSpecies(speciesName);
  const trait = species ? lineageTrait(species) : null;
  if (!species || !trait) return [];
  const out: SpeciesSpell[] = [];
  const chosen = lineage?.trim().toLowerCase();
  if (chosen) {
    const row = Object.values(species.tables ?? {})
      .flat()
      .find((entry) => entry.name?.toLowerCase() === chosen);
    for (const spell of cantripsIn(row?.level1)) out.push({ level: 1, spell: spell.name, source: trait.name, freeCasts: 0 });
    for (const [level, written] of [[3, row?.level3], [5, row?.level5]] as const) {
      const spell = findSpell(written);
      if (spell) out.push({ level, spell: spell.name, source: trait.name, freeCasts: 1 });
    }
    const option = trait.options?.find((entry) => entry.name.toLowerCase() === chosen);
    for (const spell of cantripsIn(option?.text)) out.push({ level: 1, spell: spell.name, source: trait.name, freeCasts: 0 });
    const always = /always have the (.+?) spell prepared/.exec(option?.text ?? '');
    const spell = findSpell(always?.[1]);
    if (spell) out.push({ level: 1, spell: spell.name, source: trait.name, freeCasts: /equal to your Proficiency Bonus/.test(option!.text) ? 'proficiency' : 1 });
  }
  for (const other of species.traits) {
    if (other === trait || !/same spellcasting ability/.test(other.text)) continue;
    for (const spell of cantripsIn(other.text)) out.push({ level: 1, spell: spell.name, source: other.name, freeCasts: 0 });
  }
  return out;
}

// ── Magic Initiate ───────────────────────────────────────────────────────

export interface MagicInitiatePick {
  list: MagicInitiateList;
  ability: CastingAbility;
  cantrips: readonly string[];
  spell: string;
}

/** The list a Magic Initiate taken from a background must use ("Magic Initiate (Cleric)"), or null for a free choice. */
export function magicInitiateListOf(feat: string | null | undefined): MagicInitiateList | null {
  const named = /\((\w+)\)\s*$/.exec(feat ?? '')?.[1];
  return MAGIC_INITIATE_LISTS.find((list) => list === named) ?? null;
}

/**
 * Everything wrong with the Magic Initiate picks: one for each time the feat
 * is taken at most (`fixed` is the list each one must be, null for any),
 * each a different list, two cantrips and a level 1 spell of it.
 */
export function magicInitiateRefusals(picks: readonly MagicInitiatePick[], fixed: ReadonlyArray<MagicInitiateList | null>): string[] {
  const errors: string[] = [];
  if (picks.length > fixed.length) {
    errors.push(fixed.length === 0 ? 'This character has no Magic Initiate feat' : `Magic Initiate is taken ${fixed.length === 1 ? 'once' : `${fixed.length} times`}`);
    return errors;
  }
  if (new Set(picks.map((pick) => pick.list)).size !== picks.length) errors.push('Magic Initiate taken again chooses a different spell list');
  // A feat whose list is fixed takes the pick of that list; the others take what is left, in order.
  const open = [...fixed];
  for (const pick of picks) {
    const at = open.indexOf(pick.list) >= 0 ? open.indexOf(pick.list) : open.indexOf(null);
    if (at < 0) {
      errors.push(`This Magic Initiate gives the ${fixed.filter(Boolean).join(' or ')} list`);
      continue;
    }
    open.splice(at, 1);
    if (!CASTING_ABILITIES.includes(pick.ability)) errors.push('Magic Initiate casts with Intelligence, Wisdom or Charisma');
    const cantrips = pick.cantrips.map((name) => ({ name, spell: findSpell(name) }));
    const unknown = [...cantrips, { name: pick.spell, spell: findSpell(pick.spell) }].find((entry) => !entry.spell);
    if (unknown) {
      errors.push(`"${unknown.name}" is not a spell of the reference document`);
      continue;
    }
    const list = new Set(classSpellList(pick.list, 'cantrip').map((spell) => spell.id));
    if (cantrips.length !== 2 || new Set(cantrips.map((entry) => entry.spell!.id)).size !== 2) errors.push('Magic Initiate gives two different cantrips');
    const wrong = cantrips.find((entry) => !list.has(entry.spell!.id));
    if (wrong) errors.push(`${wrong.spell!.name} is not a cantrip of the ${pick.list} list`);
    const spell = findSpell(pick.spell)!;
    if (spell.level !== 1 || !spell.classes.includes(pick.list)) errors.push(`${spell.name} is not a level 1 spell of the ${pick.list} list`);
  }
  return errors;
}

// ── On the sheet ─────────────────────────────────────────────────────────

export interface GrantSources {
  level: number;
  proficiencyBonus: number;
  species: string;
  lineage: string | null;
  /** The ability the species' spells take; without one, they are not written. */
  speciesAbility?: CastingAbility;
  magicInitiate: readonly MagicInitiatePick[];
  /** A Warlock's arcanum spells, already checked, and the ability the Warlock casts with. */
  mysticArcanum: readonly string[];
  /** The spells other features gave a choice of (featureChoices.ts), as the sheet keeps them. */
  chosen?: readonly GrantedSpell[];
}

export interface SheetGrants {
  cantrips: string[];
  /** Level 1 and higher, all prepared. */
  spells: string[];
  granted: GrantedSpell[];
  errors: string[];
}

/** What the grants write onto the sheet. A spell granted twice is refused: each is known once, with one ability. */
export function sheetGrantsOf(sources: GrantSources): SheetGrants {
  const out: SheetGrants = { cantrips: [], spells: [], granted: [], errors: [] };
  const add = (spell: Spell | null, grant: Omit<GrantedSpell, 'name'>) => {
    if (!spell) return;
    const twice = out.granted.find((entry) => findSpell(entry.name)?.id === spell.id);
    if (twice) {
      out.errors.push(`${spell.name} is granted by ${twice.source} and by ${grant.source}: choose another`);
      return;
    }
    (spell.level === 0 ? out.cantrips : out.spells).push(spell.name);
    out.granted.push({ name: spell.name, ...grant });
  };
  for (const pick of sources.magicInitiate) {
    const ability = ABILITY_LABEL[pick.ability];
    for (const cantrip of pick.cantrips) add(findSpell(cantrip), { source: MAGIC_INITIATE, ability });
    add(findSpell(pick.spell), { source: MAGIC_INITIATE, ability, freeCasts: 1 });
  }
  if (sources.speciesAbility) {
    const ability = ABILITY_LABEL[sources.speciesAbility];
    for (const entry of speciesSpellsOf(sources.species, sources.lineage).filter((one) => one.level <= sources.level)) {
      const casts = entry.freeCasts === 'proficiency' ? sources.proficiencyBonus : entry.freeCasts;
      add(findSpell(entry.spell), { source: entry.source, ability, ...(casts > 0 ? { freeCasts: casts } : {}) });
    }
  }
  for (const { name, ...grant } of sources.chosen ?? []) add(findSpell(name), grant);
  for (const written of sources.mysticArcanum) add(findSpell(written), { source: MYSTIC_ARCANUM, ability: 'Charisma', freeCasts: 1, noSlots: true });
  return out;
}
