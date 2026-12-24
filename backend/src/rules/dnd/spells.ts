// ============================================
// The spell catalogue, from the System Reference Document 5.2.1
//
// `data/srd-5.2.1-spells.json` holds the spells of the SRD 5.2.1 as the
// document gives them, built by `scripts/srd-spells.py`. The SRD is published
// by Wizards of the Coast under CC-BY-4.0; see SRD_ATTRIBUTION.md.
//
// A spell says what it does in sentences. What the engine can run of one is
// read from those sentences here: a spell attack, a saving throw, the damage,
// the area. What cannot be read stays as text for the table.
// ============================================

import catalogue from './data/srd-5.2.1-spells.json';
import type { Ability } from './conditions';
import type { DamageRoll } from './damage';
import {
  ABILITY_NAMES,
  parseDamageRoll,
  parseDamageType,
  type ActionCost,
  type AreaOfEffect,
  type CombatAction,
  type DamageComponent,
} from './actions';
import { castEffectOf } from './castEffects';
import { featureCastName, featureCastsOf, type FeatureCast } from './featureCasts';
import { resourcesOf } from './resources';
import { castProfileOf, CASTS, castsAsRitual, castTargets, NO_SAVE_AS_CAST, takesLonger } from './spellCasts';
import { saveTargets, SPELL_NUMBERS } from './spellNumbers';
import { spellTargetCount } from './spellConditions';
import { zoneSpellOf } from './spellZones';
import { BUFF_SPELLS, FAILED_SAVE_SPELLS, targetsAt } from './spellEffects';

export interface Spell {
  /** The name in lower case with hyphens: "fire-bolt". */
  id: string;
  name: string;
  /** 0 for a cantrip. */
  level: number;
  school: string;
  classes: string[];
  castingTime: string;
  ritual: boolean;
  range: string;
  components: string[];
  material: string | null;
  duration: string;
  concentration: boolean;
  /** The description, a paragraph at a time. Tables are flattened into their text. */
  description: string[];
  /** "Using a Higher-Level Spell Slot" or "Cantrip Upgrade", when the spell has one. */
  higherLevels: string | null;
}

const SPELLS: readonly Spell[] = catalogue.spells;
const BY_KEY = new Map<string, Spell>();
const key = (name: string) => name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// By its name as printed too: most lookups are by it, and need nothing worked out.
for (const spell of SPELLS) BY_KEY.set(spell.id, spell).set(spell.name, spell);

/** The attribution the licence asks for, as the document words it. */
export const SRD_ATTRIBUTION: string = catalogue.attribution;

/** Every spell of the catalogue, in the document's order. */
export function allSpells(): readonly Spell[] {
  return SPELLS;
}

/** A spell by its id or its name, whatever the case and apostrophes. */
export function findSpell(name: string | null | undefined): Spell | null {
  return name ? (BY_KEY.get(name) ?? BY_KEY.get(key(name)) ?? null) : null;
}

/** Every spell of a class's list, by level and name. */
export const spellsOfClass = (className: string): Spell[] =>
  SPELLS.filter((spell) => spell.classes.includes(className)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

export interface SpellFilter {
  level?: number;
  /** A class that has the spell on its list. */
  class?: string;
  school?: string;
  /** Part of the name. */
  search?: string;
}

export function filterSpells(filter: SpellFilter): Spell[] {
  const search = filter.search?.trim().toLowerCase();
  const className = filter.class?.toLowerCase();
  const school = filter.school?.toLowerCase();
  return SPELLS.filter(
    (spell) =>
      (filter.level === undefined || spell.level === filter.level) &&
      (!className || spell.classes.some((name) => name.toLowerCase() === className)) &&
      (!school || spell.school.toLowerCase() === school) &&
      (!search || spell.name.toLowerCase().includes(search))
  );
}

/** What the engine can run of a spell, before the caster's own numbers. */
export interface SpellMechanics {
  cost: ActionCost | null;
  /** Null for a range that is not a distance: Sight, Unlimited, Special. Self and Touch are 0 and 5. */
  rangeFeet: number | null;
  attack: 'melee' | 'ranged' | null;
  save: Ability | null;
  /** The first damage the spell names, at the level it is first cast at. */
  damage: DamageComponent[];
  halfOnSuccess: boolean;
  area: AreaOfEffect | null;
  /** The dice added for each slot level above the spell's own. */
  perSlotLevel: DamageRoll | null;
  /** The same for each damage, for a spell that adds to more than its first (spellNumbers.ts). */
  perSlotLevels?: ReadonlyArray<DamageRoll | null>;
  /** A cantrip's dice at character levels 5, 11 and 17. */
  cantripUpgrade: [DamageRoll, DamageRoll, DamageRoll] | null;
}

function costOf(castingTime: string): ActionCost | null {
  if (/^Bonus Action/.test(castingTime)) return 'bonusAction';
  if (/^Reaction/.test(castingTime)) return 'reaction';
  return /^Action/.test(castingTime) ? 'action' : null;
}

function rangeOf(range: string, text = ''): number | null {
  // Produce Flame and Eyebite are cast on oneself and then aimed: "a creature … within 60 feet of you".
  const aimed = range === 'Self' && /spell attack|saving throw/.test(text) && !areaOf(text) ? /creature\b[^.]* within (\d+) feet of you\b/.exec(text) : null;
  if (aimed) return Number(aimed[1]);
  if (range === 'Self') return 0;
  if (range === 'Touch') return 5;
  const feet = /^([\d,]+) feet$/.exec(range);
  if (feet) return Number(feet[1].replace(/,/g, ''));
  const miles = /^([\d,]+) miles?$/.exec(range);
  return miles ? Number(miles[1].replace(/,/g, '')) * 5280 : null;
}

const SHAPES = 'Sphere|Cone|Cube|Line|Cylinder|Emanation';

/** The area a text names, or null. */
export function areaOf(text: string): AreaOfEffect | null {
  const found =
    new RegExp(`(\\d+)-foot(?:-radius)?(?:, \\d+-foot-?high)? (${SHAPES})`).exec(text) ??
    new RegExp(`(\\d+)-foot-long(?:, \\d+-foot-wide)? (${SHAPES})`).exec(text);
  if (!found) return null;
  const shape = found[2].toLowerCase() as AreaOfEffect['shape'];
  const fromCaster = shape === 'cube' && text.includes('Cube originating from you');
  return { shape, sizeFeet: Number(found[1]), ...(fromCaster ? { fromCaster: true as const } : {}) };
}

/** "8d6 Fire damage", "1d8 + 4 Necrotic damage" and "2d8 Radiant damage" as components. */
function damageOf(sentence: string): DamageComponent[] {
  const found = /(\d+d\d+(?: [+−-] \d+)?) (?:([A-Z][a-z]+) )?damage/.exec(sentence);
  const roll = found ? parseDamageRoll(found[1]) : null;
  return roll ? [{ roll, type: parseDamageType(found![2]) }] : [];
}

export function spellMechanics(spell: Spell): SpellMechanics {
  const text = spell.description.join(' ');
  const attack = /\b(melee|ranged) spell attack/i.exec(text);
  const save = new RegExp(`(${Object.keys(ABILITY_NAMES).join('|')}) saving throw`, 'i').exec(text);
  const higher = spell.higherLevels ?? '';
  const perSlot = /increases by (\d+d\d+) for each spell slot level above/.exec(higher);
  const row = SPELL_NUMBERS[spell.id];
  const upgrades = [...higher.matchAll(/\((\d+d\d+)\)/g)].map((match) => parseDamageRoll(match[1]));

  return {
    cost: costOf(spell.castingTime),
    rangeFeet: rangeOf(spell.range, text),
    attack: attack ? (attack[1].toLowerCase() as 'melee' | 'ranged') : null,
    save: save ? ABILITY_NAMES[save[1].toLowerCase()] : null,
    damage: row?.damage ? [...row.damage] : damageOf(text),
    halfOnSuccess: row?.half !== false && HALF_ON_SUCCESS.some((pattern) => pattern.test(text)),
    area: row && 'area' in row ? (row.area ?? null) : areaOf(text),
    perSlotLevel: perSlot ? parseDamageRoll(perSlot[1]) : null,
    ...(row?.perSlot ? { perSlotLevels: row.perSlot } : {}),
    cantripUpgrade:
      spell.level === 0 && upgrades.length === 3 && upgrades.every(Boolean)
        ? (upgrades as [DamageRoll, DamageRoll, DamageRoll])
        : null,
  };
}

/**
 * The SRD's ways of saying a successful save halves the damage: "takes half as
 * much damage on a successful save", "On a successful save, the creature takes
 * half as much damage (only)", "…half the initial damage only", and the
 * Prismatic spells' "Successful Save: Half as much damage."
 */
const HALF_ON_SUCCESS: readonly RegExp[] = [
  /half as much damage on a successful (one|save)/i,
  /on a successful save, [^.]*\btakes half (as much|the initial) damage/i,
  /successful save: half as much damage/i,
];

/** The caster's numbers a spell is cast with. */
export interface Caster {
  spellAttackBonus: number;
  spellSaveDC: number;
  /** Character level, which is what makes a cantrip stronger. */
  level?: number;
  /** The spellcasting ability modifier, which a healing spell adds. */
  abilityModifier?: number;
}

/**
 * The healing a spell restores to one creature, cast with a slot of
 * `slotLevel`: "regains Hit Points equal to 2d8 plus your spellcasting ability
 * modifier", and "The healing increases by 2d8 for each spell slot level above
 * 1". Null for a spell that heals some other way.
 */
export function spellHealing(spell: Spell, slotLevel: number, modifier: number): { roll: { count: number; sides: number }; bonus: number } | null {
  const text = spell.description.join(' ');
  const base = /regains? (?:a number of )?Hit Points equal to (\d+)d(\d+) plus your spellcasting ability modifier/i.exec(text);
  if (!base) return null;
  const sides = Number(base[2]);
  let count = Number(base[1]);
  const more = /healing increases by (\d+)d(\d+) for each spell slot level above (\d)/i.exec(spell.higherLevels ?? '');
  if (more && Number(more[2]) === sides) count += Number(more[1]) * Math.max(0, slotLevel - Number(more[3]));
  return { roll: { count, sides }, bonus: modifier };
}

/** The damage of a spell cast with a slot of `slotLevel` by a caster of `casterLevel`. */
export function spellDamage(spell: Spell, mechanics: SpellMechanics, slotLevel: number, casterLevel = 1): DamageComponent[] {
  const [first, ...rest] = mechanics.damage;
  if (!first) return [];
  if (mechanics.cantripUpgrade) {
    if (casterLevel < 5) return mechanics.damage;
    const upgraded = mechanics.cantripUpgrade[casterLevel >= 17 ? 2 : casterLevel >= 11 ? 1 : 0];
    return [{ ...first, roll: { ...first.roll, ...upgraded } }, ...rest];
  }
  const above = Math.max(0, Math.min(9, slotLevel) - spell.level);
  if (mechanics.perSlotLevels) {
    return mechanics.damage.map((component, index) => {
      const more = mechanics.perSlotLevels![index];
      return more ? { ...component, roll: { ...component.roll, count: component.roll.count + above * more.count } } : component;
    });
  }
  if (!mechanics.perSlotLevel || above === 0 || mechanics.perSlotLevel.sides !== first.roll.sides) return mechanics.damage;
  return [{ ...first, roll: { ...first.roll, count: first.roll.count + above * mechanics.perSlotLevel.count } }, ...rest];
}

/**
 * A spell as an action the engine can run, for a caster. One with neither an
 * attack roll, a saving throw, healing, darts nor an area it leaves comes
 * back as a `cast` (spellCasts.ts), as does one that takes longer than a turn
 * to cast.
 */
export function actionFromSpell(spell: Spell, caster: Caster, slotLevel: number = spell.level): CombatAction | null {
  const mechanics = spellMechanics(spell);
  const longer = takesLonger(spell.castingTime);
  if (!mechanics.cost && !longer) return null;
  const numbers = SPELL_NUMBERS[spell.id];
  const own = caster.abilityModifier ?? 0;
  const damage = spellDamage(spell, mechanics, slotLevel, caster.level).map((component, index) => {
    if (index > 0 || !(numbers?.modifier || numbers?.explodes)) return component;
    return { ...component, roll: { ...component.roll, ...(numbers.modifier ? { bonus: own } : { explodes: Math.max(0, own) }) } };
  });
  const action: CombatAction = {
    name: spell.name,
    cost: mechanics.cost ?? 'action',
    source: 'spell',
    spell: { id: spell.id, level: spell.level },
    text: spell.description.join('\n\n'),
  };
  if (mechanics.rangeFeet !== null) action.rangeFeet = mechanics.rangeFeet;
  if (mechanics.area) action.area = mechanics.area;
  const asCast = (): CombatAction => {
    const profile = castProfileOf(spell);
    delete action.area;
    action.cast = {
      kind: profile.kind,
      maxTargets: castTargets(spell, profile, slotLevel),
      ...(profile.self ? { self: true } : {}),
      ...(profile.others ? { others: true } : {}),
      ...(profile.choice ? { choice: profile.choice } : {}),
      ...(longer ? { longer: spell.castingTime.replace(/ or Ritual$/, '') } : {}),
      ...(castsAsRitual(spell) ? { ritual: true } : {}),
    };
    if (action.rangeFeet === undefined) action.rangeFeet = 5;
    if (spell.id === 'spare-the-dying') action.rangeFeet = 15 * ((caster.level ?? 1) >= 17 ? 8 : (caster.level ?? 1) >= 11 ? 4 : (caster.level ?? 1) >= 5 ? 2 : 1);
    return action;
  };
  // A spell the server casts by its own row, and one with a save or an attack the caster does not call for as it casts.
  // (one that only draws its area is placed on the map, with no save: Prismatic Wall).
  if (!longer && NO_SAVE_AS_CAST.has(spell.id) && zoneSpellOf(spell)?.visual) return action;
  if (longer || CASTS[spell.id] || NO_SAVE_AS_CAST.has(spell.id)) return asCast();
  const healing = spellHealing(spell, slotLevel, caster.abilityModifier ?? 0);
  if (healing) {
    action.heal = healing;
    if (action.rangeFeet === undefined) action.rangeFeet = 5;
    return action;
  }
  // A spell that helps the creatures it chooses (Bless, Haste, Mage Armor, Aid…): cast with `combat.heal` and targetIds.
  const buff = BUFF_SPELLS[spell.id];
  if (buff) {
    action.buff = {
      maxTargets: targetsAt(spell, buff, slotLevel) ?? 1,
      ...(buff.self ? { self: true } : {}),
      ...(buff.choice ? { choice: buff.choice } : {}),
      ...(spell.id === 'heroism' ? { amount: Math.max(0, caster.abilityModifier ?? 0) } : {}),
    };
    if (action.rangeFeet === undefined) action.rangeFeet = 5;
    return action;
  }
  // Magic Missile: darts that strike with no roll, one more for each slot level above the spell's.
  if (spell.id === 'magic-missile' && damage[0]) {
    action.darts = { count: 3 + Math.max(0, Math.min(9, slotLevel) - spell.level), damage: damage[0] };
    return action;
  }
  if (numbers?.choice) action.choice = numbers.choice;
  if (numbers?.missHalf) action.missHalf = true;
  // Scorching Ray: three rays, one more for each slot level above the spell's, each at a creature of its own.
  if (spell.id === 'scorching-ray') action.beams = 3 + Math.max(0, Math.min(9, slotLevel) - spell.level);
  if (mechanics.attack === 'melee') {
    action.attack = { kind: 'melee', bonus: caster.spellAttackBonus, reachFeet: Math.max(5, mechanics.rangeFeet ?? 5), damage };
  } else if (mechanics.attack === 'ranged' && mechanics.rangeFeet !== null) {
    action.attack = { kind: 'ranged', bonus: caster.spellAttackBonus, rangeFeet: { normal: mechanics.rangeFeet, long: null }, damage };
  } else if (mechanics.save) {
    action.save = { ability: mechanics.save, dc: caster.spellSaveDC, damage, halfOnSuccess: mechanics.halfOnSuccess, ...(numbers?.sure ? { sure: true as const } : {}) };
    // Bane and Slow choose so many creatures; what a failed save leaves is in spellEffects.ts.
    const chooses = FAILED_SAVE_SPELLS[spell.id] ? targetsAt(spell, FAILED_SAVE_SPELLS[spell.id], slotLevel) : undefined;
    if (chooses !== undefined) action.maxTargets = chooses;
  }
  // Hold Person and its kind: one creature more for each slot level above the spell's.
  // Searing Smite, Ensnaring Strike: cast as a hit lands, not from the menu, so their save is not asked there.
  if (/immediately after/.test(spell.castingTime)) delete action.save;
  const targets = spellTargetCount(spell, slotLevel);
  if (targets !== null && action.save) action.maxTargets = targets;
  // A save with no area is aimed at one creature, or as many as the spell says.
  const aimedAt = action.save && !action.area && !zoneSpellOf(spell) && action.maxTargets === undefined && !FAILED_SAVE_SPELLS[spell.id] ? saveTargets(spell, slotLevel) : null;
  if (aimedAt !== null) action.maxTargets = aimedAt;
  // Nothing to roll as it is cast: its text, its slot and how long it lasts. A Reaction is asked when its trigger comes.
  if (!action.attack && !action.save && !zoneSpellOf(spell) && mechanics.cost !== 'reaction' && !/immediately after/.test(spell.castingTime)) return asCast();
  return action;
}

const proficiencyOf = (data: SheetSpellcasting | null | undefined) =>
  typeof data?.proficiencyBonus === 'number' ? data.proficiencyBonus : 2 + Math.floor((Math.max(1, data?.level ?? 1) - 1) / 4);

/** The spellcasting ability modifier a sheet implies: its spell attack bonus less its Proficiency Bonus. */
function castingModifier(data: SheetSpellcasting | null | undefined): number {
  return (data?.spellcasting?.spellAttackBonus ?? 0) - proficiencyOf(data);
}

/** A spell a feat, a species or a feature grants, as the sheet keeps it (grantedSpells.ts). */
export interface SheetGrantedSpell {
  name: string;
  source: string;
  ability?: string;
  freeCasts?: number;
  noSlots?: boolean;
}

/** The part of a D&D 5e sheet that spells are cast from. */
export interface SheetSpellcasting {
  level?: number;
  proficiencyBonus?: number;
  stats?: Partial<Record<string, { score?: number; modifier?: number } | undefined>>;
  spellcasting?: {
    spellSaveDC?: number;
    spellAttackBonus?: number;
    cantrips?: readonly string[];
    spells?: ReadonlyArray<{ name: string; level: number; prepared?: boolean }>;
    slots?: Partial<Record<string, { total?: number; expended?: number } | undefined>> | null;
    grantedSpells?: readonly SheetGrantedSpell[];
  } | null;
}

/** The spells a sheet says a feat, its species or a feature grants. */
export function grantedSpellsOf(data: SheetSpellcasting | null | undefined): SheetGrantedSpell[] {
  const list = data?.spellcasting?.grantedSpells;
  return Array.isArray(list) ? list.filter((entry) => typeof entry?.name === 'string' && typeof entry.source === 'string') : [];
}

/** The name a granted spell's cast without a slot is listed and counted under: "Misty Step (Elven Lineage)". */
export const freeCastName = (grant: Pick<SheetGrantedSpell, 'name' | 'source'>) => `${grant.name} (${grant.source})`;

const grantOf = (data: SheetSpellcasting | null | undefined, spell: Spell) =>
  grantedSpellsOf(data).find((entry) => findSpell(entry.name)?.id === spell.id) ?? null;

/**
 * The numbers a sheet casts a spell with: the sheet's own, or, for a spell
 * granted with an ability of its own (Magic Initiate's Wisdom on an
 * Intelligence sheet), the Proficiency Bonus and that ability's modifier.
 * Null when the sheet has neither.
 */
function casterFor(data: SheetSpellcasting | null | undefined, spell: Spell): Caster | null {
  const casting = data?.spellcasting;
  const ability = grantOf(data, spell)?.ability?.trim().toLowerCase();
  const stat = ability ? data?.stats?.[ability] : undefined;
  if (stat && (typeof stat.modifier === 'number' || typeof stat.score === 'number')) {
    const modifier = typeof stat.modifier === 'number' ? stat.modifier : Math.floor(((stat.score ?? 10) - 10) / 2);
    const proficiency = proficiencyOf(data);
    return { spellAttackBonus: proficiency + modifier, spellSaveDC: 8 + proficiency + modifier, level: data?.level, abilityModifier: modifier };
  }
  if (!casting || typeof casting.spellAttackBonus !== 'number' || typeof casting.spellSaveDC !== 'number') return null;
  return { spellAttackBonus: casting.spellAttackBonus, spellSaveDC: casting.spellSaveDC, level: data?.level, abilityModifier: castingModifier(data) };
}

/** The spell save DC a sheet casts a spell with: its own, or a granted spell's ability's. */
export function spellSaveDCFor(data: SheetSpellcasting | null | undefined, name: string): number | null {
  const spell = findSpell(name);
  return spell ? (casterFor(data, spell)?.spellSaveDC ?? null) : null;
}

/** How many casts without a slot a granted spell has left until a Long Rest, of how many. */
export function freeCastsLeft(data: SheetSpellcasting | null | undefined, resource: string): { max: number; left: number } | null {
  const found = resourcesOf(data as Record<string, unknown>).find((entry) => entry.name === resource);
  return found ? { max: found.max, left: found.max - found.used } : null;
}

/**
 * A sheet's granted spell cast without a slot, when it has a use left: the
 * level it is cast at, and the use, by name ("Hellish Rebuke (Fiendish
 * Legacy)"). Null for a spell it has no such cast of.
 */
export function freeCastOf(data: SheetSpellcasting | null | undefined, name: string): { level: number; resource: string } | null {
  const spell = findSpell(name);
  const grant = spell ? grantOf(data, spell) : null;
  if (!spell || !grant || !grant.freeCasts || spell.level === 0) return null;
  const listed = (data?.spellcasting?.spells ?? []).some((entry) => entry.prepared !== false && findSpell(entry.name)?.id === spell.id);
  if (!listed) return null;
  const resource = freeCastName(grant);
  return (freeCastsLeft(data, resource)?.left ?? 0) > 0 ? { level: spell.level, resource } : null;
}

/** A spell cast without a slot by a feature's leave, as an action; null for a sheet that casts nothing. */
export function featureCastAction(data: SheetSpellcasting | null | undefined, cast: FeatureCast): CombatAction | null {
  const spell = findSpell(cast.spell);
  const caster = spell ? casterFor(data, spell) : null;
  const action = spell && caster ? actionFromSpell(spell, caster) : null;
  if (!action) return null;
  const resource = featureCastName(cast);
  const { cost } = spellMechanics(spell!);
  const made: CombatAction = { ...action, name: resource, freeCast: { resource, ...(cast.atWill ? { atWill: true as const } : {}), ...(cast.self ? { self: true as const } : {}), ...(cast.dim ? { dim: true as const } : {}) } };
  if (cast.asAction && made.cast) {
    const { longer: _longer, ritual: _ritual, ...rest } = made.cast;
    return { ...made, cost: cost ?? 'action', cast: rest };
  }
  if (!cast.self) return made;
  // On its caster alone: a buff or an effect of its own, and a spell that asks an unwilling creature for a save asks none.
  if (made.buff) return { ...made, buff: { ...made.buff, maxTargets: 1, self: true } };
  const { save: _save, maxTargets: _most, ...plain } = made;
  return { ...plain, rangeFeet: 0, cast: { kind: castEffectOf(spell!.id) ? 'effect' : 'text', maxTargets: 1, self: true } };
}

/**
 * The spells on a sheet that the catalogue knows and that can be cast in a
 * turn: its cantrips and its prepared spells, each at its own level. A sheet
 * lists a spell by name, so one the catalogue does not have is left out, as
 * is everything when the sheet has no spell attack bonus and save DC.
 */
export function spellActionsFromSheet(data: SheetSpellcasting | null | undefined): CombatAction[] {
  const casting = data?.spellcasting;
  if (!casting) return [];
  const names = [
    ...(casting.cantrips ?? []),
    ...(casting.spells ?? []).filter((entry) => entry.prepared !== false).map((entry) => entry.name),
  ];
  const actions: CombatAction[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const spell = findSpell(name);
    if (!spell || seen.has(spell.id)) continue;
    seen.add(spell.id);
    // The smites and Ensnaring Strike are asked after the hit they follow (weaponSpells.ts).
    if (/immediately after hitting/.test(spell.castingTime)) continue;
    const caster = casterFor(data, spell);
    // Mystic Arcanum is cast without a slot only: its one way is listed below.
    if (!caster || grantOf(data, spell)?.noSlots) continue;
    const action = actionFromSpell(spell, caster);
    if (action) actions.push(action);
  }
  // A granted spell's cast without a slot, once a Long Rest (or as many as the grant says), listed apart: one the
  // sheet still lists among its spells.
  for (const grant of grantedSpellsOf(data)) {
    const spell = findSpell(grant.name);
    const caster = spell ? casterFor(data, spell) : null;
    if (!spell || !caster || !seen.has(spell.id) || spell.level === 0 || !grant.freeCasts || grant.freeCasts < 1) continue;
    const action = actionFromSpell(spell, caster);
    const resource = freeCastName(grant);
    if (action) actions.push({ ...action, name: resource, freeCast: { resource } });
  }
  // What a feature or an invocation lets it cast without a slot, whether or not the sheet lists the spell.
  for (const cast of featureCastsOf(data as Record<string, unknown>)) {
    const action = featureCastAction(data, cast);
    if (action) actions.push(action);
  }
  return actions;
}

/** The concentration spells a sheet has ready: its cantrips and prepared spells that need Concentration, by name. */
export function concentrationSpellsOf(data: SheetSpellcasting | null | undefined): string[] {
  const casting = data?.spellcasting;
  const names = [
    ...(casting?.cantrips ?? []),
    ...(casting?.spells ?? []).filter((entry) => entry.prepared !== false).map((entry) => entry.name),
  ];
  return [...new Set(names.map((name) => findSpell(name)).filter((spell) => spell?.concentration).map((spell) => spell!.name))];
}

/** The spell slots a sheet has left, by level. Levels with none left are absent. */
export function slotsLeft(data: SheetSpellcasting | null | undefined): Record<number, number> {
  const left: Record<number, number> = {};
  for (let level = 1; level <= 9; level++) {
    const slot = data?.spellcasting?.slots?.[String(level)];
    const remaining = Math.max(0, Math.floor(slot?.total ?? 0) - Math.floor(slot?.expended ?? 0));
    if (remaining > 0) left[level] = remaining;
  }
  return left;
}

/**
 * A spell action of a sheet as it is cast with a slot of `slotLevel`: the
 * same action with the damage of that slot. A cantrip takes no slot. Refuses
 * a slot below the spell's level, and a level the sheet has no slot left at.
 * `slotLevel` left out means the spell's own level.
 */
export function castWithSlot(
  data: SheetSpellcasting | null | undefined,
  action: CombatAction,
  slotLevel?: number,
  /** Twinned Spell: the levels added to the slot's, for one more creature. */
  raise = 0
): { action: CombatAction; slotLevel: number | null } | { error: string } {
  const cast = action.spell;
  const spell = cast ? findSpell(cast.id) : null;
  const caster = spell ? casterFor(data, spell) : null;
  if (!spell || !caster) {
    return slotLevel === undefined ? { action, slotLevel: null } : { error: `${action.name} is not a spell, and takes no spell slot` };
  }
  if (raise > 0) {
    const from = Math.max(spell.level, slotLevel ?? spell.level);
    const most = (level: number) => {
      const made = spell.level > 0 && level <= 9 ? actionFromSpell(spell, caster, level) : null;
      return made?.cast?.maxTargets ?? made?.buff?.maxTargets ?? made?.maxTargets ?? 0;
    };
    if (most(from + raise) <= most(from)) return { error: 'Twinned Spell changes a spell that a higher slot aims at one more creature' };
  }
  // A granted spell's cast without a slot: at its own level, while a use is left.
  if (action.freeCast) {
    if (slotLevel !== undefined && slotLevel !== spell.level) return { error: `${action.name} is cast without a spell slot, at level ${spell.level}` };
    if (action.freeCast.atWill) return { action: raise > 0 ? { ...action, ...raisedTargets(spell, caster, spell.level + raise) } : action, slotLevel: null };
    if ((freeCastsLeft(data, action.freeCast.resource)?.left ?? 0) <= 0) return { error: `No use of ${action.name} left until a Long Rest` };
    return { action: raise > 0 ? { ...action, ...raisedTargets(spell, caster, spell.level + raise) } : action, slotLevel: null };
  }
  if (spell.level === 0) {
    return slotLevel === undefined || slotLevel === 0 ? { action, slotLevel: null } : { error: `${spell.name} is a cantrip, and takes no spell slot` };
  }
  const level = slotLevel ?? spell.level;
  if (level < spell.level) return { error: `${spell.name} needs a spell slot of level ${spell.level} or higher` };
  if (!slotsLeft(data)[level]) return { error: `No level ${level} spell slot left to cast ${spell.name}` };
  return { action: actionFromSpell(spell, caster, level + raise) ?? action, slotLevel: level };
}

/** What a cast without a slot becomes at a higher effective level. */
function raisedTargets(spell: Spell, caster: Parameters<typeof actionFromSpell>[1], level: number): Partial<CombatAction> {
  const made = actionFromSpell(spell, caster, level);
  return made ? { ...(made.save ? { save: made.save } : {}), ...(made.cast ? { cast: made.cast } : {}), ...(made.buff ? { buff: made.buff } : {}), ...(made.maxTargets !== undefined ? { maxTargets: made.maxTargets } : {}) } : {};
}

/**
 * The sheet with one slot of `level` spent, or null when it has none left
 * there. Changes nothing but that slot's `expended`.
 */
export function withSlotSpent<T extends SheetSpellcasting>(data: T, level: number): T | null {
  const slot = data.spellcasting?.slots?.[String(level)];
  if (!data.spellcasting || !slot || !slotsLeft(data)[level]) return null;
  return {
    ...data,
    spellcasting: {
      ...data.spellcasting,
      slots: { ...data.spellcasting.slots, [String(level)]: { ...slot, expended: Math.floor(slot.expended ?? 0) + 1 } },
    },
  };
}
