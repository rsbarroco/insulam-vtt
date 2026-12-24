// ============================================
// What is chosen in the attack menu's second step, before the action is made
// ============================================

import type {
  AttackMode,
  BrutalEffect,
  CastingMetamagic,
  CombatActionsAck,
  CombatActionSummary,
  CombatExtraAttack,
  CunningEffect,
  PactDamageType,
  TacticalMastery,
  TransmutedType,
} from '@/types';
import type { WallPlan } from '../WallPicker';
import { takesSlot } from './menuModel';

/** What the server says of the attacker: its actions, and the features that change them. */
export type Listed = Extract<CombatActionsAck, { ok: true }>;

export interface Choices {
  mode: AttackMode;
  /** The level of the slot a levelled spell is cast with; the lowest when not chosen. */
  slot: number | null;
  /** What a readied attack waits for. */
  trigger: string;
  reckless: boolean;
  brutal: '' | BrutalEffect;
  brutalSecond: '' | BrutalEffect;
  /** Tactical Master: the mastery used in place of the weapon's own. */
  mastery: '' | TacticalMastery;
  cunning: '' | CunningEffect;
  cunningSecond: '' | CunningEffect;
  /** Imbue the weapon with Sacred Weapon as this attack is made, and deal Radiant damage with it. */
  imbue: boolean;
  radiant: boolean;
  pactDamage: '' | PactDamageType;
  meta: '' | CastingMetamagic;
  /** A second option on the same spell, with Sorcery Incarnate. */
  metaSecond: '' | CastingMetamagic;
  transmuteTo: TransmutedType;
  overchannel: boolean;
  /** The other creatures an action that chooses several is also aimed at. */
  alsoAt: string[];
  /** The condition of a spell that lets its caster choose one (Blindness/Deafness). */
  condition: string | null;
  /** What the caster chooses as it casts (Guidance's skill, Resistance's damage type). */
  buffChoice: string | null;
  /** Spirit Guardians: the creatures it spares, and Necrotic damage in place of Radiant. */
  spared: string[];
  necrotic: boolean;
  /** The creatures Sculpt Spells protects. */
  sculpted: string[];
  /** Where a wall goes: the line's start and end, or the ring's centre and radius. */
  wall: WallPlan | null;
  /** A Multiattack: which action each of its steps is made with. */
  picks: Record<number, number>;
  /** Offer the dead among the targets too. */
  withDead: boolean;
  /** A spell for one creature cast on its caster rather than the creature the menu is on. */
  onSelf: boolean;
  /** Cast as a Ritual: no slot, ten minutes more. */
  ritual: boolean;
}

export const FRESH: Choices = {
  mode: 'normal',
  slot: null,
  trigger: '',
  reckless: false,
  brutal: '',
  brutalSecond: '',
  mastery: '',
  cunning: '',
  cunningSecond: '',
  imbue: false,
  radiant: false,
  pactDamage: '',
  meta: '',
  metaSecond: '',
  transmuteTo: 'fire',
  overchannel: false,
  alsoAt: [],
  condition: null,
  buffChoice: null,
  spared: [],
  necrotic: false,
  sculpted: [],
  wall: null,
  picks: {},
  withDead: false,
  onSelf: false,
  ritual: false,
};

/** The slot a spell is cast with: the one chosen, or the lowest the caster has; undefined when it takes none. */
export function slotOf(action: CombatActionSummary, choices: Choices): number | undefined {
  return takesSlot(action) && !choices.ritual
    ? (choices.slot ?? action.spell!.slotLevels[0])
    : undefined;
}

const levelsAbove = (action: CombatActionSummary, slot: number | undefined) =>
  Math.max(0, (slot ?? action.spell?.level ?? 0) - (action.spell?.level ?? 0));

/** How many creatures besides the one aimed at a spell or a feature can choose, cast with this slot. */
export function extraTargets(
  action: CombatActionSummary,
  slot: number | undefined,
  /** Effective levels over the slot's: Twinned Spell's one. */
  raised = 0
): number {
  const above = levelsAbove(action, slot) + raised;
  if (action.buff) {
    return action.buff.self
      ? 0
      : action.buff.maxTargets - 1 + action.buff.perSlotLevel * above;
  }
  // Eldritch Blast's beams, Scorching Ray's rays and Magic Missile's darts can each strike another creature.
  if (action.darts) return dartsOf(action, slot) - 1;
  if (action.beams) return beamsOf(action, slot) - 1;
  if (action.cast) {
    const { self, point, maxTargets, perSlotLevel } = action.cast;
    // At a square, everyone it takes is another creature: Dimension Door's companion.
    return self ? 0 : maxTargets - (point ? 0 : 1) + perSlotLevel * above;
  }
  return (action.save?.maxTargets ?? 1) - 1 + (action.save?.targetsPerSlot ? above : 0);
}

/** How many creatures Sculpt Spells can spare: 1 + the level of the slot. */
export const sculptCap = (action: CombatActionSummary, slot: number | undefined) =>
  1 + (slot ?? action.spell?.level ?? 0);

/** Magic Missile's darts: one more for each slot level above the spell's. */
export const dartsOf = (action: CombatActionSummary, slot: number | undefined) =>
  (action.darts?.count ?? 0) + levelsAbove(action, slot);

/** Eldritch Blast's beams, or Scorching Ray's rays: one more ray for each slot level above the spell's. */
export const beamsOf = (action: CombatActionSummary, slot: number | undefined) =>
  action.beams ? action.beams + levelsAbove(action, slot) : 1;

/** So many beams, rays or darts shared out among creatures: one each in turn, the first having what is over. */
export const sharedOut = (count: number, creatures: number): number[] =>
  Array.from({ length: Math.min(count, creatures) }, (_, index) =>
    Math.ceil((count - index) / creatures)
  );

/** What a spell offers to choose as it is cast: a damage type, a command, a curse, a form. */
export const offeredBy = (action: CombatActionSummary) => action.choice ?? action.cast?.choice;

/** What the caster chooses as it casts, before it chooses anything else. */
export const buffChoiceOf = (action: CombatActionSummary, choices: Choices) =>
  choices.buffChoice ??
  offeredBy(action)?.options[0] ??
  (action.buff?.choice === 'skill' ? 'perception' : 'fire');

/** Whether this attack is, or is being made, a Sacred Weapon: a Melee weapon attack of the sheet's. */
export const sacredFor = (action: CombatActionSummary, choices: Choices, listed: Listed) =>
  Boolean(listed.sacredWeapon) &&
  action.attack?.kind === 'melee' &&
  !action.spell &&
  (choices.imbue || listed.sacredWeapon!.imbued === action.name);

/** The verb of an action's button. */
export const verbFor = (action: CombatActionSummary) =>
  action.spell ? 'Cast' : action.attack || action.multiattack?.length ? 'Attack with' : 'Use';

export const EXTRA_LABELS: Record<CombatExtraAttack, { label: string; title: string }> = {
  cleave: {
    label: 'Cleave',
    title:
      'After a hit with this weapon this turn: attack a creature within 5 feet of the first, without your ability modifier to the damage. Once a turn.',
  },
  flurry: {
    label: 'Flurry of Blows strike',
    title: 'One of the two Unarmed Strikes your Flurry of Blows gave this turn.',
  },
  horde: {
    label: 'Horde Breaker',
    title:
      'After an attack with this weapon this turn: attack a different creature within 5 feet of the first, in range, that you have not attacked this turn. Once on each of your turns.',
  },
  light: {
    label: 'Light extra attack',
    title:
      'After the Attack action with another Light weapon: one more attack, without your ability modifier to the damage. A Bonus Action, or part of the action with Nick.',
  },
};
