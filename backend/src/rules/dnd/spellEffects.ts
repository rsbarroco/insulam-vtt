// ============================================
// Spells that change the numbers of rolls and Armor Class while they last
// (SRD 5.2.1)
//
// Bless adds 1d4 to a target's attack rolls and saving throws, Bane takes
// 1d4 off them (a Charisma save resists), Guidance adds 1d4 to ability checks
// with the skill chosen, Resistance takes 1d4 off damage of the type chosen
// once a turn. Shield of Faith adds 2 to AC; Haste adds 2 and gives Advantage
// on Dexterity saves; Slow takes 2 off AC and Dexterity saves (a Wisdom save
// resists, repeated at the end of each of the target's turns). Mage Armor
// makes an unarmored creature's base AC 13 + its Dexterity modifier;
// Barkskin makes an AC lower than 17 into 17. Aid raises the Hit Point
// maximum and current Hit Points by 5 (5 more a slot level above 2). False
// Life gives 2d4 + 4 Temporary Hit Points (5 more a slot level above 1);
// Heroism gives the spellcasting modifier in Temporary Hit Points at the
// start of each of the target's turns. Blur gives attack rolls against the
// caster Disadvantage; Faerie Fire gives attack rolls against a creature
// that failed its save Advantage.
//
// A spell under concentration is a mark on its target in the fight, which
// goes when its caster's concentration does. Mage Armor, Barkskin and Aid,
// which last an hour or eight, are kept on the target token's metadata
// (`spellEffects`). A creature benefits once from a spell at a time: casting
// it again on the same creature replaces the earlier casting.
//
// Pure: the caller reads the marks and the token, and rolls with what comes
// back.
// ============================================

import type { Ability } from './conditions';
import type { DamageType } from './damage';
import { rollDie, type RollDie } from './d20';
import type { Spell } from './spells';
import { SKILL_CHECKS, type SkillCheck } from './checks';
import { castEffectOf, covers, resistancesOf, type CastEffect } from './castEffects';

/** How a spell that helps creatures is cast: whom it may choose, and what it asks for. */
export interface BuffProfile {
  /** The creatures it chooses at its own level. */
  targets: number;
  /** The creatures it adds for each slot level above its own. */
  perSlotLevel?: number;
  /** It is cast on its caster alone (Blur, False Life). */
  self?: boolean;
  /** What the caster chooses as it casts: Guidance's skill, Resistance's damage type. */
  choice?: 'skill' | 'damageType';
  /** Kept on the token (an hour or more, no concentration) rather than as a mark in the fight. */
  lasting?: boolean;
  /** Done as it is cast, nothing left to keep: False Life. */
  instant?: boolean;
}

/** The spells cast on chosen creatures with no attack roll and no save, by catalogue id. */
export const BUFF_SPELLS: Readonly<Record<string, BuffProfile>> = {
  bless: { targets: 3, perSlotLevel: 1 },
  guidance: { targets: 1, choice: 'skill' },
  resistance: { targets: 1, choice: 'damageType' },
  'shield-of-faith': { targets: 1 },
  haste: { targets: 1 },
  heroism: { targets: 1, perSlotLevel: 1 },
  blur: { targets: 1, self: true },
  'mage-armor': { targets: 1, lasting: true },
  barkskin: { targets: 1, lasting: true },
  aid: { targets: 3, lasting: true },
  'false-life': { targets: 1, self: true, instant: true },
};

/** The spells whose effect lands on each creature that fails its save, by catalogue id, and how many they choose. */
export const FAILED_SAVE_SPELLS: Readonly<Record<string, { targets?: number; perSlotLevel?: number }>> = {
  bane: { targets: 3, perSlotLevel: 1 },
  slow: { targets: 6 },
  'faerie-fire': {},
};

/** The damage types Resistance can be cast against. */
export const RESISTANCE_TYPES: readonly DamageType[] = ['acid', 'bludgeoning', 'cold', 'fire', 'lightning', 'necrotic', 'piercing', 'poison', 'radiant', 'slashing', 'thunder'];

/** How many creatures a spell of this table chooses when cast with a slot of `slotLevel`. */
export function targetsAt(spell: Pick<Spell, 'level'>, profile: { targets?: number; perSlotLevel?: number }, slotLevel: number): number | undefined {
  if (profile.targets === undefined) return undefined;
  return profile.targets + (profile.perSlotLevel ?? 0) * Math.max(0, Math.min(9, slotLevel) - spell.level);
}

/** What Aid adds to Hit Points at a slot level. */
export function aidAmount(slotLevel: number): number {
  return 5 * Math.max(1, Math.min(9, slotLevel) - 1);
}

/** False Life's Temporary Hit Points at a slot level: 2d4 + 4, and 5 more a level above 1. */
export function falseLife(slotLevel: number, roll: RollDie = rollDie): { dice: number[]; total: number; bonus: number } {
  const dice = [roll(4), roll(4)];
  const bonus = 4 + 5 * Math.max(0, Math.min(9, slotLevel) - 1);
  return { dice, bonus, total: dice[0] + dice[1] + bonus };
}

/**
 * A spell kept on a token's metadata: Mage Armor, Barkskin, Aid (with what it added to Hit Points), a concentration
 * spell of this table cast outside a fight, and the effects of castEffects.ts.
 */
export interface LastingSpell {
  spell: string;
  casterId: string;
  amount?: number;
  /** The spell's catalogue id, for the effects of castEffects.ts. */
  id?: string;
  /** What was chosen as it was cast. */
  detail?: string;
  /** The level it was cast at, which Dispel Magic asks. */
  level?: number;
  /** The save DC of its caster: Sanctuary's. */
  dc?: number;
  /** The running spell of its caster it is part of (runningSpells.ts). */
  running?: string;
  /** The conditions it put on the token, taken off with it. */
  gave?: string[];
  /** The size its creature had before it: Large Form. */
  size?: { width: number; height: number };
  /** Successes and failures of the saves it repeats, for a spell the third of either settles. */
  passed?: number;
  failed?: number;
}

/** The lasting spells a token's metadata keeps. */
export function lastingSpellsOf(metadata: Record<string, unknown> | null | undefined): LastingSpell[] {
  const list = metadata?.spellEffects;
  return Array.isArray(list)
    ? list.filter((entry): entry is LastingSpell => typeof entry?.spell === 'string' && typeof entry.casterId === 'string')
    : [];
}

/** A mark of the fight as this module reads it (`WeaponMark` of kind `spell`). */
export interface SpellMark {
  kind: string;
  attackerId: string;
  targetId: string;
  /** The spell's name. */
  action?: string;
  /** Guidance's skill, Resistance's damage type. */
  detail?: string;
  /** Heroism's Temporary Hit Points. */
  amount?: number;
}

/** A d4 added to (1) or taken off (-1) a roll, and the spell that does it. */
export interface SpellDie {
  label: string;
  sign: 1 | -1;
}

/** What the spells on a creature do to its numbers. */
export interface SpellEffects {
  /** Dice on its attack rolls: Bless, Bane. */
  attackDice: SpellDie[];
  /** Dice on its saving throws: Bless, Bane. */
  saveDice: SpellDie[];
  /** Guidance: the skill it adds 1d4 to. */
  guidedSkill: string | null;
  /** Resistance: the damage type it takes 1d4 off. */
  resisting: DamageType | null;
  /** Mage Armor is on it. */
  mageArmor: boolean;
  /** Barkskin: the lowest its AC can be. */
  armorFloor: number | null;
  /** What spells add to its AC (Shield of Faith, Haste) or take off (Slow), each with its name. */
  armorBonuses: Array<{ label: string; amount: number }>;
  /** Haste: Advantage on Dexterity saves. */
  dexAdvantage: boolean;
  /** Slow: −2 to Dexterity saves. */
  dexPenalty: number;
  /** Why attack rolls against it have Advantage or Disadvantage, as the attack engine writes it. */
  attackedWith: string[];
  /** The effects of castEffects.ts on it, each with its name and the choice made. */
  cast: Array<{ label: string; id: string; row: CastEffect; entry: LastingSpell }>;
}

const BY_NAME: Record<string, string> = {
  Bless: 'bless',
  Bane: 'bane',
  Guidance: 'guidance',
  Resistance: 'resistance',
  'Shield of Faith': 'shield-of-faith',
  Haste: 'haste',
  Slow: 'slow',
  Blur: 'blur',
  'Faerie Fire': 'faerie-fire',
  'Mage Armor': 'mage-armor',
  Barkskin: 'barkskin',
};

/**
 * What the spells on a creature do to its numbers, from the marks of the
 * fight and the lasting spells on its token. One of each spell counts, however
 * many casters put it there.
 */
export function spellEffectsOn(tokenId: string, marks: readonly SpellMark[], lasting: readonly LastingSpell[] = []): SpellEffects {
  const effects: SpellEffects = {
    attackDice: [],
    saveDice: [],
    guidedSkill: null,
    resisting: null,
    mageArmor: false,
    armorFloor: null,
    armorBonuses: [],
    dexAdvantage: false,
    dexPenalty: 0,
    attackedWith: [],
    cast: [],
  };
  const seen = new Set<string>();
  const on = [
    ...marks.filter((mark) => mark.kind === 'spell' && mark.targetId === tokenId && mark.action).map((mark) => ({ name: mark.action!, detail: mark.detail })),
    ...lasting.map((entry) => ({ name: entry.spell, detail: entry.detail })),
  ];
  for (const entry of lasting) {
    const row = castEffectOf(entry.id, entry.detail);
    // One of each spell counts, whoever cast it; Enhance Ability and its kind count once for each choice.
    const key = `${entry.id}:${entry.detail ?? ''}`;
    if (!row || !entry.id || seen.has(key)) continue;
    seen.add(key);
    effects.cast.push({ label: entry.spell, id: entry.id, row, entry });
    if (row.armor) effects.armorBonuses.push({ label: entry.spell, amount: row.armor });
    if (row.attackedWith && !row.attackedWith.fromTypes) effects.attackedWith.push(`${row.attackedWith.mode}: ${entry.spell}`);
  }
  for (const { name, detail } of on) {
    const id = BY_NAME[name];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    switch (id) {
      case 'bless':
        effects.attackDice.push({ label: 'Bless', sign: 1 });
        effects.saveDice.push({ label: 'Bless', sign: 1 });
        break;
      case 'bane':
        effects.attackDice.push({ label: 'Bane', sign: -1 });
        effects.saveDice.push({ label: 'Bane', sign: -1 });
        break;
      case 'guidance':
        effects.guidedSkill = detail ?? null;
        break;
      case 'resistance':
        effects.resisting = (detail as DamageType | undefined) ?? null;
        break;
      case 'shield-of-faith':
        effects.armorBonuses.push({ label: 'Shield of Faith', amount: 2 });
        break;
      case 'haste':
        effects.armorBonuses.push({ label: 'Haste', amount: 2 });
        effects.dexAdvantage = true;
        break;
      case 'slow':
        effects.armorBonuses.push({ label: 'Slow', amount: -2 });
        effects.dexPenalty -= 2;
        break;
      case 'blur':
        effects.attackedWith.push('Disadvantage: Blur');
        break;
      case 'faerie-fire':
        effects.attackedWith.push('Advantage: Faerie Fire');
        break;
      case 'mage-armor':
        effects.mageArmor = true;
        break;
      case 'barkskin':
        effects.armorFloor = 17;
        break;
    }
  }
  return effects;
}

/**
 * A creature's Armor Class with its spells: Mage Armor's base of 13 + the
 * Dexterity modifier (with a Shield's 2) when it wears no armor and that is
 * better than its own, then Barkskin's 17 for an AC lower than that, then
 * what Shield of Faith, Haste and Slow add or take off. Null stays null.
 */
export function armorWithSpells(
  armorClass: number | null,
  effects: SpellEffects,
  wearer: { dex: number; armored: boolean; shield: boolean }
): { armorClass: number | null; notes: string[] } {
  if (armorClass === null) return { armorClass, notes: [] };
  const notes: string[] = [];
  let ac = armorClass;
  if (effects.mageArmor && !wearer.armored) {
    const mage = 13 + wearer.dex + (wearer.shield ? 2 : 0);
    if (mage > ac) {
      ac = mage;
      notes.push(`Mage Armor: AC ${mage}`);
    }
  }
  if (effects.armorFloor !== null && ac < effects.armorFloor) {
    ac = effects.armorFloor;
    notes.push(`Barkskin: AC ${effects.armorFloor}`);
  }
  for (const bonus of effects.armorBonuses) {
    ac += bonus.amount;
    notes.push(`${bonus.label}: ${bonus.amount > 0 ? '+' : ''}${bonus.amount} AC`);
  }
  return { armorClass: ac, notes };
}

/** The d4s of Bless and Bane, rolled: what they add up to, and "Bless +3, Bane -1" for the log. */
export function rollSpellDice(dice: readonly SpellDie[], roll: RollDie = rollDie): { total: number; note: string | null } {
  if (dice.length === 0) return { total: 0, note: null };
  const rolled = dice.map((die) => ({ ...die, value: roll(4) * die.sign }));
  return {
    total: rolled.reduce((sum, die) => sum + die.value, 0),
    note: rolled.map((die) => `${die.label} ${die.value < 0 ? '-' : '+'}${Math.abs(die.value)}`).join(', '),
  };
}

/** What a creature's spells do to a saving throw it makes with `ability`: dice rolled, Slow's −2, Haste's Advantage. */
export function saveWithSpells(effects: SpellEffects, ability: Ability, roll: RollDie = rollDie): { bonus: number; advantage: boolean; disadvantage?: boolean; note: string | null } {
  const dice = rollSpellDice(effects.saveDice, roll);
  const slowed = ability === 'dex' ? effects.dexPenalty : 0;
  const cast = effects.cast.filter(({ row, entry }) => row.saves && covers(row.saves.abilities, ability, entry.detail));
  const helped = cast.filter(({ row }) => row.saves!.mode === 'advantage').map(({ label }) => label);
  const hindered = cast.filter(({ row }) => row.saves!.mode === 'disadvantage').map(({ label }) => label);
  if (ability === 'dex' && effects.dexAdvantage) helped.push('Haste');
  const added = effects.cast.filter(({ row }) => row.saveBonus);
  const notes = [
    ...(dice.note ? [dice.note] : []),
    ...(slowed ? [`Slow ${slowed}`] : []),
    ...added.map(({ label, row }) => `${label} +${row.saveBonus}`),
    ...helped.map((label) => `Advantage: ${label}`),
    ...hindered.map((label) => `Disadvantage: ${label}`),
  ];
  return {
    bonus: dice.total + slowed + added.reduce((sum, { row }) => sum + row.saveBonus!, 0),
    advantage: helped.length > 0 && hindered.length === 0,
    ...(hindered.length > 0 && helped.length === 0 ? { disadvantage: true } : {}),
    note: notes.length > 0 ? notes.join(', ') : null,
  };
}

/** Guidance on an ability check: 1d4 when the check uses the skill chosen. */
export function checkWithSpells(effects: SpellEffects, skill: string | undefined, roll: RollDie = rollDie): { bonus: number; note: string | null } {
  const added = effects.cast.filter(({ row }) => row.skillBonus && row.skillBonus.skill === skill);
  const flat = added.reduce((sum, { row }) => sum + row.skillBonus!.amount, 0);
  const notes = added.map(({ label, row }) => `${label} +${row.skillBonus!.amount}`);
  if (!skill || effects.guidedSkill !== skill) return { bonus: flat, note: notes.length > 0 ? notes.join(', ') : null };
  const rolled = rollSpellDice([{ label: 'Guidance', sign: 1 }], roll);
  return { bonus: rolled.total + flat, note: [rolled.note, ...notes].join(', ') };
}

/** What a creature's spells do to the mode of an ability check with `ability`: Enhance Ability, Foresight, Hex. */
export function checkModeWithSpells(effects: SpellEffects, ability: Ability): string[] {
  return effects.cast
    .filter(({ row, entry }) => row.checks && covers(row.checks.abilities, ability, entry.detail))
    .map(({ label, row }) => `${row.checks!.mode === 'advantage' ? 'Advantage' : 'Disadvantage'}: ${label}`);
}

/** The damage types a creature's spells give it Resistance and Immunity to, from the lasting spells on its token. */
export function spellDefences(lasting: readonly LastingSpell[]): { resistances: DamageType[]; immunities: DamageType[] } {
  const resistances = new Set<DamageType>();
  const immunities = new Set<DamageType>();
  for (const entry of lasting) {
    if (!entry.id) continue;
    for (const type of resistancesOf(entry.id, entry.detail)) resistances.add(type);
    for (const type of castEffectOf(entry.id, entry.detail)?.immune ?? []) immunities.add(type);
  }
  return { resistances: [...resistances], immunities: [...immunities] };
}

/** Which spell keeps a condition from a creature, or null: Freedom of Movement, Mind Blank, Protection from Evil and Good. */
export function wardedBySpell(lasting: readonly LastingSpell[], condition: string, from: { spell: boolean; creatureType?: string | null }): string | null {
  for (const entry of lasting) {
    const wards = castEffectOf(entry.id, entry.detail)?.wards;
    if (!wards || !wards.conditions.some((name) => name.toLowerCase() === condition.toLowerCase())) continue;
    if (wards.fromSpells && !from.spell) continue;
    if (wards.fromTypes && !isOfType(from.creatureType, wards.fromTypes)) continue;
    return entry.spell;
  }
  return null;
}

/** Whether a stat block's creature type ("Fiend (Demon)") is one of `types`, written in lower case. */
export function isOfType(creatureType: string | null | undefined, types: readonly string[]): boolean {
  const written = (creatureType ?? '').toLowerCase();
  return types.some((type) => new RegExp(`\\b${type}\\b`).test(written));
}

/** Where a creature is that a spell took away (Banishment, Maze, Etherealness), and the spell; null when it is here. */
export function awayBySpell(metadata: Record<string, unknown> | null | undefined): { spell: string; where: string } | null {
  for (const entry of lastingSpellsOf(metadata)) {
    const where = castEffectOf(entry.id, entry.detail)?.away;
    if (where) return { spell: entry.spell, where };
  }
  return null;
}

/** Whether a sheet's name for a skill is one of the eighteen. */
export function isSkill(skill: string): skill is SkillCheck {
  return Object.prototype.hasOwnProperty.call(SKILL_CHECKS, skill);
}

/** The marks with a spell under concentration whose caster no longer concentrates on it, and the marks kept. */
export function lapsedSpellMarks<T extends SpellMark>(marks: readonly T[], concentrates: (spell: string) => boolean): { kept: T[]; lapsed: T[] } {
  const kept: T[] = [];
  const lapsed: T[] = [];
  for (const mark of marks) {
    const held = mark.kind !== 'spell' || !mark.action || !concentrates(mark.action) || marks.some((other) => other.kind === 'concentration' && other.attackerId === mark.attackerId && other.action === mark.action);
    (held ? kept : lapsed).push(mark);
  }
  return { kept, lapsed };
}

/** The spells whose condition leaves a creature with a Speed of 0 while it lasts: Haste's lethargy, Hypnotic Pattern. */
export const SPEED_ZERO_SPELLS: readonly string[] = ['Haste', 'Hypnotic Pattern', 'Power Word Stun (Speed 0)'];

/** A condition mark as `spellSpeed` reads it. */
interface ConditionMark {
  kind: string;
  targetId: string;
  action?: string;
  condition?: string;
}

/**
 * A creature's Speed with the spells on it: 0 under Haste's lethargy or Hypnotic Pattern (a condition mark the
 * spell left), doubled by Haste, halved by Slow (rounded down). The speed it starts from has the creature's
 * conditions and other effects already counted. With each spell that changed it, for the bar.
 */
export function spellSpeed(
  speed: number,
  tokenId: string,
  marks: readonly (SpellMark | ConditionMark)[],
  lasting: readonly LastingSpell[] = []
): { speed: number; notes: string[] } {
  const stopped = marks.find((mark) => mark.kind === 'condition' && mark.targetId === tokenId && mark.action && SPEED_ZERO_SPELLS.includes(mark.action));
  if (stopped) return { speed: 0, notes: [`${stopped.action}: Speed 0`] };
  const on = new Set([...marks.filter((mark) => mark.kind === 'spell' && mark.targetId === tokenId).map((mark) => mark.action), ...lasting.map((entry) => entry.spell)]);
  let feet = speed;
  const notes: string[] = [];
  // Longstrider's 10 feet, and Fly's or Gaseous Form's Fly Speed: nothing gives a Speed back to a creature that has none.
  const cast = lasting.flatMap((entry) => (castEffectOf(entry.id, entry.detail)?.speed ? [{ spell: entry.spell, ...castEffectOf(entry.id, entry.detail)!.speed! }] : []));
  const stride = cast.find((entry) => entry.add);
  if (stride && speed > 0) {
    feet += stride.add!;
    notes.push(`${stride.spell}: +${stride.add} ft`);
  }
  for (const entry of cast) {
    if (entry.fly === undefined || speed <= 0) continue;
    // Draconic Flight: a Fly Speed equal to its Speed, whatever that is.
    const fly = entry.fly === 'own' ? feet : entry.fly;
    if (entry.walk !== undefined || entry.fly === 'own') feet = fly;
    else if (fly <= feet) continue;
    else feet = fly;
    notes.push(`${entry.spell}: Fly Speed ${fly} ft`);
  }
  if (on.has('Haste')) {
    feet *= 2;
    notes.push('Haste: Speed doubled');
  }
  if (on.has('Slow') && !lasting.some((entry) => entry.id === 'freedom-of-movement')) {
    feet = Math.floor(feet / 2);
    notes.push('Slow: Speed halved');
  }
  return { speed: feet, notes };
}
