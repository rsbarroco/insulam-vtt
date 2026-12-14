// ============================================
// The conditions a spell gives the creatures that fail its save, or that its
// attack hits (SRD 5.2.1)
//
// A spell's text says it in sentences that differ from spell to spell: "must
// succeed on a Wisdom saving throw or have the Paralyzed condition for the
// duration. At the end of each of its turns, the target repeats the save,
// ending the spell on itself on a success" (Hold Person), "has the
// Incapacitated condition until the end of its next turn, at which point it
// must repeat the save" (Sleep). Rather than a parser that would read most of
// them and misread a few, this is a table, one row a spell, checked against
// the catalogue's text by the tests: every condition a row gives is named in
// its spell, and every spell that gives a condition is either a row here or
// listed in TABLE_SPELLS with what the table resolves instead.
//
// How each row ends, besides the spell's own end (its caster's concentration
// ending, for a concentration spell):
//   • `repeat`: the target saves again at the end of each of its turns; a
//     success ends the spell on it, every condition it gave at once.
//   • `spell`: it lasts until the spell ends, or damage ends it (`onDamage`).
//   • `turn`: until the start or end of the caster's next turn (`until`).
//   • `none`: the condition stays, with nothing to end it but the table
//     (Grease's Prone, which standing up ends).
//
// Pure: a spell in, what it gives out.
// ============================================

import type { Spell } from './spells';

export interface SpellConditions {
  /** The conditions given, all of them. */
  conditions: string[];
  /** One of these instead, chosen by the caster as the spell is cast (Blindness/Deafness). */
  choose?: string[];
  ends: 'repeat' | 'spell' | 'turn' | 'none';
  /** For `turn`: when it ends, of the caster's next turn. */
  until?: 'start' | 'end';
  /** When the target takes damage: the spell ends on it, or it saves again (with Advantage, for Hideous Laughter). */
  onDamage?: 'end' | 'save' | 'advantage';
  /** Sleep: a failed repeated save gives this condition in place of the first, for the rest of the spell. */
  then?: string;
  /** The later conditions are given only while the first is: Hypnotic Pattern Incapacitates while it Charms. */
  whileFirst?: boolean;
  /** The creature type it targets, as stat blocks write it. */
  creatureType?: 'Humanoid' | 'Beast';
  /** One more creature for each slot level above the spell's: the count of creatures it targets at its own level. */
  targetsPerSlot?: number;
  /** Given by a hit of the spell's attack, not a failed save. */
  onHit?: boolean;
  /** A creature with Immunity to the Exhaustion condition is not affected (Sleep). */
  exhaustionImmune?: boolean;
  /** What of the spell the server leaves to the table. */
  table?: string;
}

const ROWS: Readonly<Record<string, SpellConditions>> = {
  'hold-person': { conditions: ['Paralyzed'], ends: 'repeat', creatureType: 'Humanoid', targetsPerSlot: 1 },
  'hold-monster': { conditions: ['Paralyzed'], ends: 'repeat', targetsPerSlot: 1 },
  'blindness-deafness': { conditions: [], choose: ['Blinded', 'Deafened'], ends: 'repeat', targetsPerSlot: 1 },
  'hideous-laughter': {
    conditions: ['Prone', 'Incapacitated'],
    ends: 'repeat',
    onDamage: 'advantage',
    targetsPerSlot: 1,
    table: 'it cannot end the Prone condition on itself while the spell lasts',
  },
  sunburst: { conditions: ['Blinded'], ends: 'repeat' },
  sleep: {
    conditions: ['Incapacitated'],
    ends: 'repeat',
    then: 'Unconscious',
    onDamage: 'end',
    exhaustionImmune: true,
    table: 'creatures that do not sleep (such as elves) succeed automatically, and shaking one awake is an action',
  },
  'charm-person': {
    conditions: ['Charmed'],
    ends: 'spell',
    onDamage: 'end',
    creatureType: 'Humanoid',
    targetsPerSlot: 1,
    table: 'Advantage on the save when the caster or its allies are fighting it; any damage ends it, not only the caster’s or its allies’',
  },
  'charm-monster': {
    conditions: ['Charmed'],
    ends: 'spell',
    onDamage: 'end',
    targetsPerSlot: 1,
    table: 'Advantage on the save when the caster or its allies are fighting it; any damage ends it, not only the caster’s or its allies’',
  },
  'animal-friendship': { conditions: ['Charmed'], ends: 'spell', onDamage: 'end', creatureType: 'Beast', targetsPerSlot: 1 },
  suggestion: { conditions: ['Charmed'], ends: 'spell', onDamage: 'end', table: 'the suggested course of activity' },
  'mass-suggestion': { conditions: ['Charmed'], ends: 'spell', onDamage: 'end', table: 'the suggested course of activity' },
  'dominate-person': { conditions: ['Charmed'], ends: 'spell', onDamage: 'save', creatureType: 'Humanoid', table: 'Advantage on the first save when fighting it, and the commands' },
  'dominate-beast': { conditions: ['Charmed'], ends: 'spell', onDamage: 'save', creatureType: 'Beast', table: 'Advantage on the first save when fighting it, and the commands' },
  'dominate-monster': { conditions: ['Charmed'], ends: 'spell', onDamage: 'save', table: 'Advantage on the first save when fighting it, and the commands' },
  'hypnotic-pattern': {
    conditions: ['Charmed', 'Incapacitated'],
    ends: 'spell',
    onDamage: 'end',
    whileFirst: true,
    table: 'another creature shaking it out of its stupor (its Speed of 0 is shown in the reach and the turn bar)',
  },
  fear: {
    conditions: ['Frightened'],
    ends: 'spell',
    table: 'dropping what it holds, the Dash away, and the save it makes when it ends its turn out of line of sight',
  },
  compulsion: { conditions: ['Charmed'], ends: 'spell', table: 'the forced movement and the save after it' },
  'irresistible-dance': { conditions: ['Charmed'], ends: 'spell', table: 'the dance, its Disadvantages and Advantages, and the save it takes an action for' },
  banishment: { conditions: ['Incapacitated'], ends: 'spell', targetsPerSlot: 1, table: 'the trip to the demiplane (the token stays on the map)' },
  entangle: { conditions: ['Restrained'], ends: 'spell', table: 'the Strength (Athletics) check to break free' },
  web: { conditions: ['Restrained'], ends: 'spell', table: 'the Strength (Athletics) check to break free (the save on entering or starting a turn in the webs is a zone, spellZones.ts)' },
  'black-tentacles': { conditions: ['Restrained'], ends: 'spell', table: 'the Strength (Athletics) check (the save on entering or ending a turn in the area is a zone, spellZones.ts)' },
  'flesh-to-stone': { conditions: ['Restrained'], ends: 'spell', table: 'the three saves that free it or turn it to stone (Petrified)' },
  'storm-of-vengeance': { conditions: ['Deafened'], ends: 'spell', table: 'the effects of the later turns' },
  weird: { conditions: ['Frightened'], ends: 'spell', table: 'the save at the end of each of its turns and its 5d10 Psychic damage' },
  'color-spray': { conditions: ['Blinded'], ends: 'turn', until: 'end' },
  sunbeam: { conditions: ['Blinded'], ends: 'turn', until: 'start' },
  'ray-of-sickness': { conditions: ['Poisoned'], ends: 'turn', until: 'end', onHit: true },
  grease: { conditions: ['Prone'], ends: 'none', table: 'standing up (the save on entering or ending a turn in the grease is a zone, spellZones.ts)' },
  'sleet-storm': { conditions: ['Prone'], ends: 'none', table: 'nothing more (the save on entering or starting a turn there, with the lost Concentration, is a zone, spellZones.ts)' },
  earthquake: { conditions: ['Prone'], ends: 'none', table: 'the broken Concentration, the fissures and the collapsing structures' },
  contagion: { conditions: ['Poisoned'], ends: 'none', table: 'the chosen ability’s Disadvantage and the three saves that end it or make it last 7 days' },
};

/**
 * Spells whose text gives a condition the server does not give, and why: the
 * table resolves them. The DM guide lists them.
 */
export const TABLE_SPELLS: Readonly<Record<string, string>> = {
  'antipathy-sympathy': 'cast over an hour, on an area',
  'arcane-hand': 'its Grasping Hand is a Bonus Action of the hand, not the cast',
  command: 'the command (Grovel leaves the target Prone) is chosen and followed by the table',
  'conjure-elemental': 'the summoned spirit’s effect, not the cast',
  'conjure-fey': 'the summoned spirit’s effect, not the cast',
  'contact-other-plane': 'the caster’s own save',
  'dispel-evil-and-good': 'it ends the Charmed, Frightened or Possessed condition rather than giving one',
  'divine-word': 'the effect depends on the target’s Hit Points, read from a table',
  'ensnaring-strike': 'a rider of a weapon hit, saved against apart',
  eyebite: 'the effect is chosen, and the caster targets again on later turns',
  'find-steed': 'the steed’s own effect',
  'freezing-sphere': 'only creatures swimming in water it freezes',
  geas: 'cast over a minute, with no fight to resolve',
  'giant-insect': 'the insect’s own attack',
  'holy-aura': 'a save made by an attacker that hits a creature in the aura',
  imprisonment: 'cast over a minute, with a choice of prisons',
  'mind-spike': 'it names the Invisible condition without giving it',
  'modify-memory': 'cast in a minute-long conversation',
  'power-word-stun': 'no save at first: the target’s Hit Points decide',
  'prismatic-spray': 'each target’s ray is rolled on a table',
  'prismatic-wall': 'a wall a creature passes through',
  'stinking-cloud': 'it has no save as it is cast: the save of a creature that starts its turn in the cloud, and its Poisoned condition until the end of that turn, are a zone (spellZones.ts)',
  symbol: 'a glyph that triggers later',
  telekinesis: 'the Restrained condition lasts while the caster holds the creature',
};

/** What a spell gives the creatures it affects, or null when the server gives it nothing. */
export function spellConditionsOf(spell: Pick<Spell, 'id'> | { id: string } | null | undefined): SpellConditions | null {
  return spell ? (ROWS[spell.id] ?? null) : null;
}

/** Every spell id the table has a row for. */
export function spellConditionIds(): string[] {
  return Object.keys(ROWS);
}

/** How many creatures a spell that adds one a slot level targets, cast with a slot of `slotLevel`; null for any other. */
export function spellTargetCount(spell: Pick<Spell, 'id' | 'level'>, slotLevel: number): number | null {
  const row = ROWS[spell.id];
  if (!row?.targetsPerSlot) return null;
  return row.targetsPerSlot + Math.max(0, Math.min(9, slotLevel) - spell.level);
}

/**
 * The conditions a cast gives, with the caster's choice for a spell that asks
 * for one, or why the choice cannot be taken.
 */
export function chosenConditions(row: SpellConditions, spellName: string, choice: string | undefined): string[] | { error: string } {
  if (!row.choose) {
    return choice === undefined ? row.conditions : { error: `${spellName} gives no condition to choose` };
  }
  if (choice === undefined) return { error: `${spellName}: choose the ${row.choose.join(' or ')} condition` };
  const found = row.choose.find((name) => name.toLowerCase() === choice.toLowerCase());
  return found ? [found] : { error: `${spellName} gives the ${row.choose.join(' or ')} condition, not ${choice}` };
}

/** Whether a stat block's "Condition Immunities" line names a condition. */
export function immuneByStatBlock(conditionImmunities: unknown, condition: string): boolean {
  return typeof conditionImmunities === 'string' && new RegExp(`\\b${condition}\\b`, 'i').test(conditionImmunities);
}

/** Whether a stat block's creature type is the one a spell targets; a token without one (a character) is not refused. */
export function targetableType(row: SpellConditions, creatureType: unknown): boolean {
  if (!row.creatureType || typeof creatureType !== 'string' || creatureType.trim() === '') return true;
  return new RegExp(`\\b${row.creatureType}\\b`, 'i').test(creatureType);
}
