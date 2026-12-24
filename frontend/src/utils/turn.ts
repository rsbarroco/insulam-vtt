// ============================================
// The turn in combat, by the D&D rules
//
// What the acting combatant has left of its movement, and the actions a
// creature can take on its turn. The server keeps the counts (CombatState's
// `turn`); nothing here or there enforces them.
// ============================================

import type { CombatState, TurnState } from '@/types';
import { castSpeed } from './castSpeed';

/**
 * The actions the 2024 rules give every creature, by name. The name is what
 * the turn records. The VTT applies the effect of two: Dash adds the
 * creature's speed to its movement for the turn, and Dodge gives attack
 * rolls against it Disadvantage and its Dexterity saving throws Advantage
 * until its next turn starts (the server keeps who is dodging).
 */
export const STANDARD_ACTIONS = [
  'Attack',
  'Dash',
  'Disengage',
  'Dodge',
  'Help',
  'Hide',
  'Influence',
  'Magic',
  'Ready',
  'Search',
  'Study',
  'Utilize',
] as const;

export const DASH = 'Dash';

type Moving = Pick<TurnState, 'dashes' | 'halfMoves'>;

/** Feet the combatant may move this turn: its speed, once more for each Dash, and half of it for each move a feature gave. */
export function movementBudget(speed: number, turn: Moving): number {
  return speed * (1 + turn.dashes) + Math.floor(speed / 2) * (turn.halfMoves ?? 0);
}

/** Feet of movement it has left this turn, never below 0. */
export function movementLeft(
  speed: number,
  turn: Moving & Pick<TurnState, 'movementSpent'>
): number {
  return Math.max(0, movementBudget(speed, turn) - turn.movementSpent);
}

/**
 * The turn fields to send when the action taken changes. Taking Dash as the
 * action counts one Dash, and giving it up takes that one back; a Dash from
 * anything else (a bonus action, say) is left as it was.
 */
export function actionChange(
  turn: Pick<TurnState, 'action' | 'dashes'>,
  action: string | null
): { action: string | null; dashes: number } {
  const wasDash = turn.action === DASH;
  const isDash = action === DASH;
  const dashes = turn.dashes + (isDash && !wasDash ? 1 : 0) - (wasDash && !isDash ? 1 : 0);
  return { action, dashes: Math.max(0, dashes) };
}

/** What a Slow mastery takes from a creature's Speed: 10 feet, however many weapons slowed it. A Goliath's Frost's Chill takes as many of its own. */
export const SLOW_FEET = 10;

/** What a Barbarian's Hamstring Blow takes from a creature's Speed: 15 feet. */
export const HAMSTRING_FEET = 15;

/**
 * A Speed with any Slow and Hamstring Blow on the creature taken off, never
 * below 0, and halved after a Stunning Strike it saved against.
 */
export function slowedSpeed(speed: number, marks: CombatState['marks'], tokenId: string): number {
  const slow = SLOW_FEET * new Set(marks.filter((mark) => mark.kind === 'slow' && mark.targetId === tokenId).map((mark) => mark.action ?? '')).size;
  const hamstring = marks.some((mark) => mark.kind === 'hamstring' && mark.targetId === tokenId) ? HAMSTRING_FEET : 0;
  const reduced = Math.max(0, speed - slow - hamstring);
  return marks.some((mark) => mark.kind === 'stunning' && mark.targetId === tokenId) ? Math.floor(reduced / 2) : reduced;
}

/** The spells whose condition leaves a creature with a Speed of 0: Haste's lethargy, Hypnotic Pattern. */
export const SPEED_ZERO_SPELLS: readonly string[] = ['Haste', 'Hypnotic Pattern', 'Power Word Stun (Speed 0)'];

/**
 * A Speed with the spells on the creature, as the server's spellSpeed counts
 * it (backend rules/dnd/spellEffects.ts): 0 under Haste's lethargy or
 * Hypnotic Pattern, doubled by Haste, halved (rounded down) by Slow.
 */
export function spelledSpeed(speed: number, marks: CombatState['marks'], tokenId: string): number {
  const on = marks.filter((mark) => mark.targetId === tokenId);
  if (on.some((mark) => mark.kind === 'condition' && mark.action && SPEED_ZERO_SPELLS.includes(mark.action))) return 0;
  const spells = new Set(on.filter((mark) => mark.kind === 'spell').map((mark) => mark.action));
  const hasted = spells.has('Haste') ? speed * 2 : speed;
  return spells.has('Slow') ? Math.floor(hasted / 2) : hasted;
}

/**
 * A creature's Speed in the fight: the Slow mastery, Hamstring Blow and a
 * saved Stunning Strike (slowedSpeed), then its spells (castSpeed, on its
 * token's `metadata`; spelledSpeed).
 */
export function fightSpeed(speed: number, marks: CombatState['marks'], tokenId: string, metadata?: Record<string, unknown> | null): number {
  return spelledSpeed(castSpeed(slowedSpeed(speed, marks, tokenId), metadata), marks, tokenId);
}

/** A Speed on a turn the creature took Steady Aim: 0 until the turn ends. */
export function steadiedSpeed(speed: number, turn: Pick<TurnState, 'steadyAim'> | null): number {
  return turn?.steadyAim ? 0 : speed;
}

/** The marks a creature carries, as the tracker names them. */
export function markLabels(marks: CombatState['marks'], tokenId: string): string[] {
  const labels: string[] = [];
  if (marks.some((mark) => mark.kind === 'sap' && mark.targetId === tokenId)) labels.push('Sapped');
  if (marks.some((mark) => mark.kind === 'slow' && mark.targetId === tokenId)) labels.push('Slowed');
  if (marks.some((mark) => mark.kind === 'hamstring' && mark.targetId === tokenId)) labels.push('Hamstrung');
  if (marks.some((mark) => mark.kind === 'stunning' && mark.targetId === tokenId)) labels.push('Staggered (Stunning Strike)');
  if (marks.some((mark) => mark.kind === 'addle' && mark.targetId === tokenId)) labels.push('Addled (no Opportunity Attacks)');
  if (marks.some((mark) => mark.kind === 'shield' && mark.targetId === tokenId)) labels.push('Shield (+5 AC)');
  if (marks.some((mark) => mark.kind === 'vex' && mark.targetId === tokenId)) labels.push('Vexed');
  if (marks.some((mark) => mark.kind === 'studied' && mark.targetId === tokenId)) labels.push('Studied');
  if (marks.some((mark) => mark.kind === 'rage' && mark.targetId === tokenId)) labels.push('Raging');
  if (marks.some((mark) => mark.kind === 'help' && mark.targetId === tokenId)) labels.push('Distracted');
  if (marks.some((mark) => mark.kind === 'ready' && mark.targetId === tokenId)) labels.push('Readied against');
  if (marks.some((mark) => mark.kind === 'reckless' && mark.attackerId === tokenId)) labels.push('Reckless');
  // Bless, Bane, Haste and what a spell leaves for a turn (Guiding Bolt, Command), by name: nothing else on screen says who has one.
  for (const mark of marks) {
    if ((mark.kind === 'spell' || mark.kind === 'rider' || mark.kind === 'feature') && mark.targetId === tokenId && mark.action && !labels.includes(mark.action)) labels.push(mark.action);
  }
  const held = marks.find((mark) => mark.kind === 'concentration' && mark.attackerId === tokenId);
  if (held) labels.push(`Concentrating (${held.action ?? 'a spell'})`);
  return labels;
}

/** Feet as the bar shows them: whole, or with a half. */
export function formatFeet(feet: number): string {
  return Number.isInteger(feet) ? String(feet) : feet.toFixed(1);
}
