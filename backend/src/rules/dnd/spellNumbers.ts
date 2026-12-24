// ============================================
// The numbers of a spell its sentences do not give a parser (SRD 5.2.1)
//
// spells.ts reads a spell's first damage, its area and the dice a higher slot
// adds. Some spells say more than that: a second damage beside the first (Ice
// Storm's cold), the spellcasting modifier in place of a number (Spiritual
// Weapon), a type chosen as it is cast (Chromatic Orb), damage that is not
// the cast's at all (Web's fire), or how many creatures it may be aimed at.
// One row for each of those; a spell with no row is read right.
//
// Pure: a spell's id in, its numbers out.
// ============================================

import type { AreaOfEffect, DamageComponent } from './actions';
import type { DamageRoll, DamageType } from './damage';

export interface SpellNumbers {
  /** The damage it deals as it is cast, in place of the first its text names; none for a spell that deals it later. */
  damage?: readonly DamageComponent[];
  /** What each slot level above the spell's adds to each of those, in place of what its text says of the first. */
  perSlot?: ReadonlyArray<DamageRoll | null>;
  /** The spellcasting ability modifier is added to the damage. */
  modifier?: true;
  area?: AreaOfEffect;
  /** What the caster chooses as it casts: the damage type, or what the spell does. */
  choice?: { label: string; options: readonly string[]; damageType?: true };
  /** Whether a success halves the damage, for a text whose halves are another save's. */
  half?: false;
  /** The damage is dealt whatever the save. */
  sure?: true;
  /** A miss deals half the damage. */
  missHalf?: true;
  /** The highest roll of a die adds another, as often as the spellcasting modifier: Sorcerous Burst. */
  explodes?: true;
  /** How many creatures it is aimed at, and how many more a slot level; null for as many as its caster chooses. */
  targets?: { count: number; perSlot?: number; /** How near the first the others must be, in feet. */ nearFirst?: number } | null;
}

const d = (count: number, sides: number, type: DamageType, bonus = 0): DamageComponent => ({ roll: { count, sides, ...(bonus ? { bonus } : {}) }, type });
const die = (count: number, sides: number): DamageRoll => ({ count, sides });
const ABILITIES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];

export const SPELL_NUMBERS: Readonly<Record<string, SpellNumbers>> = {
  'acid-arrow': { missHalf: true },
  'arcane-hand': { damage: [d(5, 8, 'force')], perSlot: [die(2, 8)] },
  'arcane-sword': { damage: [d(4, 12, 'force')], modifier: true },
  banishment: { targets: { count: 1, perSlot: 1 } },
  'bestow-curse': {
    damage: [],
    choice: { label: 'The curse', options: [...ABILITIES.map((name) => `Disadvantage with ${name}`), 'Disadvantage on attacks against you', 'A save each turn or Dodge', '1d8 more Necrotic damage from you'] },
  },
  'call-lightning': { area: { shape: 'sphere', sizeFeet: 5 } },
  'chain-lightning': { targets: { count: 4, perSlot: 1, nearFirst: 30 } },
  'chromatic-orb': { choice: { label: 'Damage type', options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison', 'Thunder'], damageType: true } },
  command: { targets: { count: 1, perSlot: 1 }, choice: { label: 'The command', options: ['Approach', 'Drop', 'Flee', 'Grovel', 'Halt'] } },
  'conjure-celestial': { damage: [d(6, 12, 'radiant')], perSlot: [die(1, 12)] },
  'conjure-fey': { damage: [d(3, 12, 'psychic')], modifier: true },
  compulsion: { targets: null },
  contagion: { choice: { label: 'Disadvantage on saves with', options: ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'] } },
  'control-water': { damage: [], targets: null },
  'divine-word': { targets: null },
  earthquake: { damage: [], half: false, area: { shape: 'sphere', sizeFeet: 100 } },
  enthrall: { targets: null },
  eyebite: { choice: { label: 'The effect', options: ['Asleep', 'Panicked', 'Sickened'] } },
  'flame-blade': { damage: [d(3, 6, 'fire')], modifier: true },
  'flame-strike': { damage: [d(5, 6, 'fire'), d(5, 6, 'radiant')], perSlot: [die(1, 6), die(1, 6)], area: { shape: 'cylinder', sizeFeet: 10 } },
  'gust-of-wind': { area: { shape: 'line', sizeFeet: 60 } },
  'mass-suggestion': { targets: { count: 12 } },
  'heat-metal': { sure: true },
  'ice-knife': { perSlot: [null] },
  'ice-storm': { damage: [d(2, 10, 'bludgeoning'), d(4, 6, 'cold')], perSlot: [die(1, 10), null] },
  'meteor-swarm': { damage: [d(20, 6, 'fire'), d(20, 6, 'bludgeoning')] },
  'phantasmal-force': { damage: [], area: undefined, targets: { count: 1 } },
  'reverse-gravity': { area: { shape: 'cylinder', sizeFeet: 50 } },
  seeming: { targets: null },
  'sorcerous-burst': { choice: { label: 'Damage type', options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison', 'Psychic', 'Thunder'], damageType: true }, explodes: true },
  'spiritual-weapon': { damage: [d(1, 8, 'force')], modifier: true, perSlot: [die(1, 8)] },
  'prismatic-spray': { damage: [{ roll: die(12, 6), type: null }] },
  'storm-of-vengeance': { half: false, area: { shape: 'sphere', sizeFeet: 300 } },
  web: { damage: [] },
};

/** The most creatures a spell with a save and no area is aimed at, cast with a slot of `slotLevel`; null for as many as its caster chooses. */
export function saveTargets(spell: { id: string; level: number }, slotLevel: number): number | null {
  const row = SPELL_NUMBERS[spell.id]?.targets;
  if (row === null) return null;
  return (row?.count ?? 1) + (row?.perSlot ?? 0) * Math.max(0, Math.min(9, slotLevel) - spell.level);
}

/** The damage with the type its caster chose, for a spell whose choice is one; the damage as it is for any other. */
export function withChosenType(damage: readonly DamageComponent[], spellId: string, choice: string | undefined): DamageComponent[] {
  if (!SPELL_NUMBERS[spellId]?.choice?.damageType || !choice) return [...damage];
  return damage.map((component) => ({ ...component, type: choice.toLowerCase() as DamageType }));
}

/** Why a cast's choice cannot be taken: missing, not one the spell offers, or for a spell that offers none. Null when it can. */
export function choiceRefusal(spellName: string, offered: { label: string; options: readonly string[] } | undefined, choice: string | undefined): string | null {
  if (!offered) return choice === undefined ? null : `${spellName} has nothing to choose`;
  if (choice === undefined) return `${spellName}: choose ${offered.label.toLowerCase()} (${offered.options.join(', ')})`;
  return offered.options.includes(choice) ? null : `${spellName} cannot be cast with ${choice}`;
}
