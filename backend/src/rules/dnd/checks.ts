// ============================================
// Ability checks, by the D&D rules
//
// A d20 plus the creature's bonus for the ability or the skill, against a
// Difficulty Class when the table sets one (SRD 5.2.1, "D20 Tests";
// `playing-the-game-ability-checks`). A creature's own conditions change the
// roll: Poisoned and Frightened give Disadvantage on ability checks, and each
// level of Exhaustion takes 2 from every D20 Test.
//
// Pure: the caller reads the bonus from the sheet or the stat block.
// ============================================

import { lucky } from './species';
import { rerollD20 } from './heroicInspiration';
import { d20Penalty, type Ability, type ConditionState } from './conditions';
import { rollD20, rollDie, rollMode, type D20Roll, type RollDie, type RollMode } from './d20';

/** The DC the Hide action's Dexterity (Stealth) check must meet. */
export const HIDE_DC = 15;

/** The eighteen skills as a sheet keys them, with the ability each uses and the name the rules print. */
export const SKILL_CHECKS = {
  acrobatics: { ability: 'dex', name: 'Acrobatics' },
  animalHandling: { ability: 'wis', name: 'Animal Handling' },
  arcana: { ability: 'int', name: 'Arcana' },
  athletics: { ability: 'str', name: 'Athletics' },
  deception: { ability: 'cha', name: 'Deception' },
  history: { ability: 'int', name: 'History' },
  insight: { ability: 'wis', name: 'Insight' },
  intimidation: { ability: 'cha', name: 'Intimidation' },
  investigation: { ability: 'int', name: 'Investigation' },
  medicine: { ability: 'wis', name: 'Medicine' },
  nature: { ability: 'int', name: 'Nature' },
  perception: { ability: 'wis', name: 'Perception' },
  performance: { ability: 'cha', name: 'Performance' },
  persuasion: { ability: 'cha', name: 'Persuasion' },
  religion: { ability: 'int', name: 'Religion' },
  sleightOfHand: { ability: 'dex', name: 'Sleight of Hand' },
  stealth: { ability: 'dex', name: 'Stealth' },
  survival: { ability: 'wis', name: 'Survival' },
} as const satisfies Record<string, { ability: Ability; name: string }>;

export type SkillCheck = keyof typeof SKILL_CHECKS;

export const ABILITY_CHECK_NAMES: Readonly<Record<Ability, string>> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

/** A passive check: 10 plus the bonus. Passive Perception is this for Perception. */
export function passiveScore(bonus: number): number {
  return 10 + bonus;
}

export interface CheckModifiers {
  /** The creature's conditions give Disadvantage. */
  disadvantage: boolean;
  /** Its Rage gives Advantage on a Strength check. */
  advantage: boolean;
  /** A flat change to the roll, from Exhaustion. */
  penalty: number;
  /** Why, for the log. */
  reasons: string[];
}

/** How a creature's own conditions change an ability check it makes. */
export function checkModifiers(state: ConditionState, ability?: Ability): CheckModifiers {
  const reasons: string[] = [];
  if (state.has.has('poisoned')) reasons.push('Disadvantage: Poisoned');
  if (state.has.has('frightened')) reasons.push('Disadvantage: Frightened');
  const disadvantage = reasons.length > 0;
  // A Rage gives Advantage on Strength checks.
  const advantage = ability === 'str' && state.raging;
  if (advantage) reasons.push('Advantage: Rage');
  return { disadvantage, advantage, penalty: d20Penalty(state), reasons };
}

export interface CheckRequest {
  /** Who makes it, for the log. */
  name: string;
  /** "Dexterity (Stealth)", "Strength". */
  label: string;
  bonus: number;
  /** The Difficulty Class, when the table set one. */
  dc?: number;
  /** Advantage or Disadvantage the table grants beyond what the conditions give. */
  mode?: RollMode;
  conditions: ConditionState;
  /** The ability the check uses, when the conditions care which. */
  ability?: Ability;
  /** A Halfling's Luck: a 1 on the d20 is rolled again. */
  lucky?: boolean;
  /** Reasons the caller found, written as the engine writes its own: "Advantage: Remarkable Athlete". */
  extraReasons?: readonly string[];
  /** A Rogue's Reliable Talent, on a check that uses a proficiency: a d20 of 9 or lower counts as 10. */
  reliable?: boolean;
  /** A failed check one d20 of which is rolled again, the new roll standing (Heroic Inspiration): the roll as first made, and what rolls it again. */
  rerolled?: { roll: D20Roll; label: string };
  /** What a spell added to the roll, already in `bonus`, for the summary: "Guidance +3". */
  note?: string;
}

export interface CheckResult {
  roll: D20Roll;
  total: number;
  /** Null when no DC was set: the table reads the total. */
  success: boolean | null;
  reasons: string[];
  /** Tactical Mind's 1d10 on a failed check, and whether it turned the check into a success. */
  tacticalMind?: { rolled: number; success: boolean };
  /** One line for the log. */
  summary: string;
}

export function resolveCheck(request: CheckRequest, roll: RollDie = rollDie): CheckResult {
  const modifiers = checkModifiers(request.conditions, request.ability);
  const reasons = [...modifiers.reasons];
  reasons.push(...(request.extraReasons ?? []));
  if (request.mode === 'advantage') reasons.push('Advantage: granted by the table');
  if (request.mode === 'disadvantage') reasons.push('Disadvantage: imposed by the table');
  const mode = rollMode(
    reasons.some((reason) => reason.startsWith('Advantage')),
    reasons.some((reason) => reason.startsWith('Disadvantage'))
  );
  const die = request.lucky ? lucky(roll) : roll;
  const asRolled = request.rerolled ? rerollD20(request.rerolled.roll, die) : rollD20(request.bonus + modifiers.penalty, mode, die);
  const again = request.rerolled
    ? ` (${request.rerolled.label}: the d20 is rolled again, ${Math.min(...request.rerolled.roll.dice)} becomes ${asRolled.dice[asRolled.dice.length - 1]})`
    : '';
  const rolled = request.reliable ? withReliableTalent(asRolled) : asRolled;
  if (rolled !== asRolled) reasons.push(`Reliable Talent: the ${asRolled.natural} on the d20 counts as 10`);
  const success = request.dc === undefined ? null : rolled.total >= request.dc;
  const verdict =
    success === null
      ? `${rolled.total}`
      : `${rolled.total} vs DC ${request.dc}: ${success ? 'success' : 'failure'}`;
  return {
    roll: rolled,
    total: rolled.total,
    success,
    reasons,
    summary: `${request.name} ${request.label} check: ${verdict}${request.note ? ` (${request.note})` : ''}${again}`,
  };
}

/** Reliable Talent (Rogue 7): a d20 of 9 or lower is treated as a 10. */
export function withReliableTalent(rolled: D20Roll): D20Roll {
  if (rolled.natural >= 10) return rolled;
  return { ...rolled, natural: 10, total: 10 + rolled.modifier };
}

/**
 * A failed check with a Rogue's Stroke of Luck once its player chose it: the
 * d20 becomes a 20, which may turn the check into a success.
 */
export function withStrokeOfLuck(result: CheckResult, dc: number): CheckResult {
  if (result.success !== false) return result;
  // Whatever was added after the roll (Tactical Mind, Bardic Inspiration) stays added.
  const total = result.total - result.roll.natural + 20;
  const success = total >= dc;
  return {
    ...result,
    roll: { ...result.roll, natural: 20, total: 20 + result.roll.modifier },
    total,
    success,
    summary: `${result.summary}; Stroke of Luck, the d20 becomes a 20: ${total}, ${success ? 'success' : 'still a failure'}`,
  };
}

/**
 * A failed check with a Fighter's Tactical Mind added once its player chose
 * it: the 1d10 rolled, which may turn the check into a success.
 */
export function withTacticalMind(result: CheckResult, dc: number, rolled: number): CheckResult {
  if (result.success !== false) return result;
  const total = result.total + rolled;
  const success = total >= dc;
  return {
    ...result,
    total,
    success,
    tacticalMind: { rolled, success },
    summary: `${result.summary}; Tactical Mind +${rolled}: ${total}, ${success ? 'success' : 'still a failure'}`,
  };
}

/**
 * A failed check with a Bardic Inspiration die added once its player chose
 * it: the die rolled, which may turn the check into a success.
 */
export function withInspiration(result: CheckResult, dc: number, rolled: number, label = 'Bardic Inspiration'): CheckResult {
  if (result.success !== false) return result;
  const total = result.total + rolled;
  const success = total >= dc;
  return {
    ...result,
    total,
    success,
    summary: `${result.summary}; ${label} +${rolled}: ${total}, ${success ? 'success' : 'still a failure'}`,
  };
}

/** A successful check with something taken off it (Boon of Fate), which may turn it into a failure. */
export function withFatePenalty(result: CheckResult, dc: number, rolled: number, label: string): CheckResult {
  if (result.success !== true) return result;
  const total = result.total - rolled;
  const success = total >= dc;
  return { ...result, total, success, summary: `${result.summary}; ${label} -${rolled}: ${total}, ${success ? 'still a success' : 'failure'}` };
}

/**
 * A check with no DC with a die added once its player chose it (Dark One's
 * Own Luck): the table reads the new total.
 */
export function withAddedDie(result: CheckResult, rolled: number, label: string): CheckResult {
  const total = result.total + rolled;
  return { ...result, total, summary: `${result.summary}; ${label} +${rolled}: ${total}` };
}
