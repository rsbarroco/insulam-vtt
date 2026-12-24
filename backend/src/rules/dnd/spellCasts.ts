// ============================================
// Spells cast through `combat.cast` (SRD 5.2.1)
//
// A spell with an attack roll, a save, healing dice, darts or a zone is
// resolved by the handlers of those. This table has the others: what each
// does (`kind`), whom it is cast on, what is chosen as it is cast, and how
// long it lasts. A spell that is in no table is cast all the same: its slot
// is spent, its duration and concentration are kept, and its text goes to
// the table, which does the rest (spellTable.ts says why).
//
// Pure: a spell in, how it is cast out.
// ============================================

import type { Spell } from './spells';
import { SUMMON_CHOICES, TRANSFORMS, transformForms } from './summons';

export type CastKind =
  /** Not a spell: a feature of timedFeatures.ts. */
  | 'feature'
  /** Its text is the table's to play. */
  | 'text'
  /** An effect kept on the creatures chosen (castEffects.ts). */
  | 'effect'
  /** Hit Points back without the healing dice of `combat.heal`: Heal, Mass Heal, Power Word Heal, Regenerate. */
  | 'restore'
  /** Ends conditions: Lesser and Greater Restoration, Remove Curse. */
  | 'cure'
  /** Brings a dead creature back. */
  | 'revive'
  | 'stabilize'
  | 'dispel'
  /** Power Word Kill and Stun: the target's Hit Points decide. */
  | 'powerWord'
  /** Misty Step, Dimension Door: the caster to the square chosen. */
  | 'teleport'
  /** Creatures of its caster's on the map (summons.ts). */
  | 'summon'
  /** Another creature's stat block over the target's own: Polymorph. */
  | 'transform';

export interface CastProfile {
  kind: CastKind;
  /** The creatures it chooses at its own level; 0 when it is aimed at none. */
  targets: number;
  /** One more for each slot level above the spell's own. */
  perSlotLevel?: number;
  /** Cast on its caster alone. */
  self?: true;
  /** Cannot be cast on its caster. */
  others?: true;
  /** What the caster chooses as it casts, and the words it chooses from. */
  choice?: { label: string; options: readonly string[] };
  /** A creature that does not want it makes this save, and it does nothing on a success. */
  resisted?: 'con';
  /** A square is chosen on the map: where it teleports, or where what it summons appears. */
  point?: true;
}

const ABILITIES = ['Strength', 'Dexterity', 'Intelligence', 'Wisdom', 'Charisma'] as const;
const EVERY_ABILITY = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'] as const;

export const CASTS: Readonly<Record<string, CastProfile>> = {
  // Effects kept on creatures
  'aura-of-life': { kind: 'effect', targets: 12 },
  'beacon-of-hope': { kind: 'effect', targets: 12 },
  blink: { kind: 'effect', targets: 1, self: true },
  'conjure-minor-elementals': { kind: 'effect', targets: 1, self: true, choice: { label: 'Damage type', options: ['Acid', 'Cold', 'Fire', 'Lightning'] } },
  'death-ward': { kind: 'effect', targets: 1 },
  'dispel-evil-and-good': { kind: 'effect', targets: 1, self: true },
  'divine-favor': { kind: 'effect', targets: 1, self: true },
  'dragons-breath': { kind: 'effect', targets: 1, choice: { label: 'Damage type', options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'] } },
  'enhance-ability': { kind: 'effect', targets: 1, perSlotLevel: 1, choice: { label: 'Ability', options: ABILITIES } },
  'enlarge-reduce': { kind: 'effect', targets: 1, resisted: 'con', choice: { label: 'Effect', options: ['Enlarge', 'Reduce'] } },
  etherealness: { kind: 'effect', targets: 1, self: true },
  'expeditious-retreat': { kind: 'effect', targets: 1, self: true },
  'fire-shield': { kind: 'effect', targets: 1, self: true, choice: { label: 'Shield', options: ['Warm shield', 'Chill shield'] } },
  fly: { kind: 'effect', targets: 1, perSlotLevel: 1 },
  foresight: { kind: 'effect', targets: 1 },
  'freedom-of-movement': { kind: 'effect', targets: 1, perSlotLevel: 1 },
  'gaseous-form': { kind: 'effect', targets: 1, perSlotLevel: 1 },
  'greater-invisibility': { kind: 'effect', targets: 1 },
  hex: { kind: 'effect', targets: 1, others: true, choice: { label: 'Disadvantage on checks with', options: EVERY_ABILITY } },
  'holy-aura': { kind: 'effect', targets: 12 },
  'hunters-mark': { kind: 'effect', targets: 1, others: true },
  invisibility: { kind: 'effect', targets: 1, perSlotLevel: 1 },
  longstrider: { kind: 'effect', targets: 1, perSlotLevel: 1 },
  'magic-weapon': { kind: 'effect', targets: 1 },
  maze: { kind: 'effect', targets: 1, others: true },
  'mind-blank': { kind: 'effect', targets: 1 },
  mislead: { kind: 'effect', targets: 1, self: true },
  'mirror-image': { kind: 'effect', targets: 1, self: true },
  'pass-without-trace': { kind: 'effect', targets: 12 },
  'protection-from-energy': { kind: 'effect', targets: 1, choice: { label: 'Resistance to', options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder'] } },
  'protection-from-evil-and-good': { kind: 'effect', targets: 1 },
  'protection-from-poison': { kind: 'effect', targets: 1 },
  sanctuary: { kind: 'effect', targets: 1 },
  'see-invisibility': { kind: 'effect', targets: 1, self: true },
  shillelagh: { kind: 'effect', targets: 1, self: true, choice: { label: 'Damage type', options: ['The weapon’s own', 'Force'] } },
  'spider-climb': { kind: 'effect', targets: 1, perSlotLevel: 1 },
  stoneskin: { kind: 'effect', targets: 1 },
  'true-seeing': { kind: 'effect', targets: 1 },
  'warding-bond': { kind: 'effect', targets: 1, others: true },

  // Hit Points, conditions, life and death
  heal: { kind: 'restore', targets: 1 },
  'mass-heal': { kind: 'restore', targets: 12 },
  'power-word-heal': { kind: 'restore', targets: 1 },
  'prayer-of-healing': { kind: 'restore', targets: 5 },
  regenerate: { kind: 'restore', targets: 1 },
  'mass-cure-wounds': { kind: 'restore', targets: 6 },
  'mass-healing-word': { kind: 'restore', targets: 6 },
  'lesser-restoration': { kind: 'cure', targets: 1, choice: { label: 'Ends', options: ['Blinded', 'Deafened', 'Paralyzed', 'Poisoned'] } },
  'greater-restoration': {
    kind: 'cure',
    targets: 1,
    choice: { label: 'Ends', options: ['Charmed', 'Petrified', '1 Exhaustion level', 'Hit Point maximum reduction', 'A curse', 'Ability score reduction'] },
  },
  'remove-curse': { kind: 'cure', targets: 1 },
  revivify: { kind: 'revive', targets: 1, others: true },
  'raise-dead': { kind: 'revive', targets: 1, others: true },
  resurrection: { kind: 'revive', targets: 1, others: true },
  'true-resurrection': { kind: 'revive', targets: 1, others: true },
  'spare-the-dying': { kind: 'stabilize', targets: 1, others: true },
  'dispel-magic': { kind: 'dispel', targets: 1 },
  'power-word-kill': { kind: 'powerWord', targets: 1, others: true },
  'power-word-stun': { kind: 'powerWord', targets: 1, others: true },

  // Places and creatures
  'conjure-elemental': { kind: 'text', targets: 0, choice: { label: 'The element', options: ['Air (Lightning)', 'Earth (Thunder)', 'Fire (Fire)', 'Water (Cold)'] } },
  'misty-step': { kind: 'teleport', targets: 0, point: true },
  'dimension-door': { kind: 'teleport', targets: 1, others: true, point: true },
  ...Object.fromEntries(Object.entries(SUMMON_CHOICES).map(([id, row]) => [id, { kind: 'summon', targets: 0, point: true, choice: { label: row.label, options: row.options() } } as CastProfile])),
  ...Object.fromEntries(
    Object.entries(TRANSFORMS).map(([id, row]) => [
      id,
      { kind: 'transform', targets: id === 'animal-shapes' ? 12 : 1, ...(row.self ? { self: true } : {}), choice: { label: 'Form', options: transformForms(id) } } as CastProfile,
    ])
  ),
};

/**
 * Spells whose text writes a saving throw or a spell attack that nobody makes as they are cast: what they call
 * makes it, or a creature does later, so casting them asks for none.
 */
export const NO_SAVE_AS_CAST: ReadonlySet<string> = new Set([
  'conjure-animals', 'conjure-celestial', 'conjure-elemental', 'control-water', 'detect-thoughts', 'delayed-blast-fireball', 'dispel-evil-and-good',
  'faithful-hound', 'flaming-sphere', 'flame-blade', 'produce-flame', 'find-steed', 'forcecage', 'giant-insect', 'guardian-of-faith', 'prismatic-wall', 'seeming', 'summon-dragon',
]);

/** How `combat.cast` casts a spell: its row, or its text for the table. */
export function castProfileOf(spell: Pick<Spell, 'id'>): CastProfile {
  return CASTS[spell.id] ?? { kind: 'text', targets: 0 };
}

/** How many creatures a cast chooses with a slot of `slotLevel`. */
export function castTargets(spell: Pick<Spell, 'level'>, profile: CastProfile, slotLevel: number): number {
  return profile.targets + (profile.perSlotLevel ?? 0) * Math.max(0, Math.min(9, slotLevel) - spell.level);
}

const ROUNDS: Readonly<Record<string, number>> = { round: 1, minute: 10, hour: 600, day: 14400 };

/**
 * How many rounds a spell lasts, cast with a slot of `slotLevel`: 0 for an
 * Instantaneous one, null for one with no end but its dispelling. Hex and
 * Hunter's Mark, and Bestow Curse, last longer with a higher slot.
 */
export function durationRounds(spell: Pick<Spell, 'id' | 'duration'>, slotLevel: number): number | null {
  if (spell.id === 'hex') return ROUNDS.hour * (slotLevel >= 5 ? 24 : slotLevel >= 3 ? 8 : slotLevel === 2 ? 4 : 1);
  if (spell.id === 'hunters-mark') return ROUNDS.hour * (slotLevel >= 5 ? 24 : slotLevel >= 3 ? 8 : 1);
  if (/instantaneous/i.test(spell.duration)) return 0;
  const found = /(\d+) (round|minute|hour|day)/i.exec(spell.duration);
  return found ? Number(found[1]) * ROUNDS[found[2].toLowerCase()] : null;
}

/** A length of time in words, for the log: "1 minute", "8 hours". */
export function lastsText(rounds: number | null): string {
  if (rounds === null) return 'until dispelled';
  const said = (count: number, unit: string) => `for ${count} ${unit}${count === 1 ? '' : 's'}`;
  if (rounds % ROUNDS.day === 0) return said(rounds / ROUNDS.day, 'day');
  if (rounds % ROUNDS.hour === 0) return said(rounds / ROUNDS.hour, 'hour');
  if (rounds % ROUNDS.minute === 0) return said(rounds / ROUNDS.minute, 'minute');
  return said(rounds, 'round');
}

/** Whether a casting time is longer than a turn: "10 minutes", "1 hour". */
export function takesLonger(castingTime: string): boolean {
  return !/^(Action|Bonus Action|Reaction)/.test(castingTime);
}

/** Whether a spell can be cast as a Ritual: ten minutes more, and no slot. */
export function castsAsRitual(spell: Pick<Spell, 'castingTime' | 'ritual'>): boolean {
  return spell.ritual === true || /ritual/i.test(spell.castingTime);
}

/** Hit Points a `restore` spell gives each creature, as dice and a bonus: null for the ones with a rule of their own. */
export function restoreDice(id: string, slotLevel: number, modifier: number): { count: number; sides: number; bonus: number } | null {
  if (id === 'regenerate') return { count: 4, sides: 8, bonus: 15 };
  if (id === 'prayer-of-healing') return { count: 2 + Math.max(0, slotLevel - 2), sides: 8, bonus: 0 };
  if (id === 'mass-cure-wounds') return { count: 5 + Math.max(0, slotLevel - 5), sides: 8, bonus: modifier };
  if (id === 'mass-healing-word') return { count: 2 + Math.max(0, slotLevel - 3), sides: 4, bonus: modifier };
  return null;
}

/** Heal's Hit Points at a slot level: 70, and 10 more a level above 6. */
export const healAmount = (slotLevel: number) => 70 + 10 * Math.max(0, slotLevel - 6);

/** The conditions a `restore` spell ends on each creature it heals. */
export const RESTORE_ENDS: Readonly<Record<string, readonly string[]>> = {
  heal: ['Blinded', 'Deafened', 'Poisoned'],
  'mass-heal': ['Blinded', 'Deafened', 'Poisoned'],
  'power-word-heal': ['Charmed', 'Frightened', 'Paralyzed', 'Poisoned', 'Stunned'],
};

/** Mass Heal's 700 Hit Points among creatures missing `missing` each, in the order they were chosen. */
export function shareOut(pool: number, missing: readonly number[]): number[] {
  let left = pool;
  return missing.map((need) => {
    const given = Math.min(left, Math.max(0, need));
    left -= given;
    return given;
  });
}

/** Whether Dispel Magic, cast with a slot of `slotLevel`, ends a spell without a check, and the DC of the check otherwise. */
export function dispelDC(spellLevel: number, slotLevel: number): number | null {
  return spellLevel <= Math.max(3, slotLevel) ? null : 10 + spellLevel;
}
