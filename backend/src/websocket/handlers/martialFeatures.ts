// ============================================
// The marks and moves martial features leave on a turn (SRD 5.2.1)
//
//   • A move of half the Speed that costs no movement: Tactical Shift,
//     Instinctive Pounce, Withdraw, Forceful Blow, Remarkable Athlete. All
//     but Instinctive Pounce's keeps off Opportunity Attacks for as many feet
//     (`turn.slip`); the others are only more feet for the turn.
//   • Improved Brutal Strike: Staggering Blow (Disadvantage on the target's
//     next save, no Opportunity Attacks) and Sundering Blow (+5 to the next
//     attack roll another creature makes against it).
//   • Smite of Protection: Half Cover for the Paladin and its allies in the
//     Aura of Protection, until the start of its next turn.
//   • Improved Blessed Strikes with Potent Spellcasting: Temporary Hit Points.
// ============================================

import type { Server } from 'socket.io';
import { distanceFeet } from '../../utils/boardSight';
import { fogHides, type FoggedMap } from '../../utils/fogMask';
import { getState, setState, someoneActing } from '../initiativeState';
import { askReaction } from '../reactionPrompts';
import type { Token } from '../shared';
import type { CombatAction } from '../../rules/dnd/actions';
import { auraFeet } from '../../rules/dnd/auras';
import { canAct, effectiveSpeed, readConditions } from '../../rules/dnd/conditions';
import { hasImprovedPotentSpellcasting } from '../../rules/dnd/cleric';
import { sideOf } from '../../rules/dnd/opportunity';
import { abilityModifier } from '../../rules/dnd/resources';
import { sheetSpeed } from '../../rules/dnd/species';
import { lastingSpellsOf, spellSpeed } from '../../rules/dnd/spellEffects';
import { findSpell } from '../../rules/dnd/spells';
import { addMark, giveTemporaryHitPointsTo, hiddenFromPlayers, sheetOf, standing } from './combat';
import { boardOf } from './castPlace';

type Sheet = Record<string, unknown> | null;
type Board = Parameters<typeof boardOf>[0] & FoggedMap & { id: string };

const SMITE_OF_PROTECTION = 'Smite of Protection';
const STAGGERING = 'Staggering Blow';
const SUNDERING = 'Sundering Blow';
export const SUNDERING_BONUS = 5;

const side = (token: Token) => sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });

/** Half the Speed more to move this turn; with `safe`, as many feet of it provoke no Opportunity Attacks. Only on the creature's own turn; what the log says comes back. */
export function giveHalfMove(campaignId: string, token: Token, sheet: Sheet, feature: string, safe: boolean): string[] {
  const combat = getState(campaignId);
  if (!someoneActing(combat) || combat.currentTokenId !== token.id || !combat.turn) return [];
  // Half of what its Speed is now: nothing once Steady Aim, a grapple or a spell has made it 0.
  const own = combat.turn.steadyAim ? 0 : spellSpeed(effectiveSpeed(sheetSpeed(sheet) ?? 30, readConditions(token.conditions ?? [])), token.id, combat.marks, lastingSpellsOf(token.metadata)).speed;
  if (own <= 0) return [];
  const feet = Math.floor(own / 2);
  combat.turn = { ...combat.turn, halfMoves: (combat.turn.halfMoves ?? 0) + 1, ...(safe ? { slip: (combat.turn.slip ?? 0) + feet } : {}) };
  setState(campaignId, combat);
  return [`${feature}: ${token.name} can move ${feet} ft more${safe ? ' without provoking Opportunity Attacks' : ''}`];
}

/** Whether a move is covered by the feet that provoke no Opportunity Attacks, which it uses up. */
export function slipsAway(campaignId: string, map: Parameters<typeof boardOf>[0], mover: Token, from: { x: number; y: number }): boolean {
  const combat = getState(campaignId);
  const slip = combat.turn?.slip ?? 0;
  if (slip <= 0 || combat.currentTokenId !== mover.id) return false;
  const feet = distanceFeet(standing({ ...mover, position: from }), standing(mover), boardOf(map));
  combat.turn = { ...combat.turn!, slip: Math.max(0, slip - feet) };
  setState(campaignId, combat);
  return feet <= slip;
}

const marked = (campaignId: string, action: string, targetId: string) =>
  getState(campaignId).marks.find((mark) => mark.kind === 'feature' && mark.action === action && mark.targetId === targetId);

function takeMark(campaignId: string, action: string, targetId: string): void {
  const combat = getState(campaignId);
  combat.marks = combat.marks.filter((mark) => !(mark.kind === 'feature' && mark.action === action && mark.targetId === targetId));
  setState(campaignId, combat);
}

/** Staggering Blow and Sundering Blow on the creature a Brutal Strike hit, until the start of the Barbarian's next turn. */
export function brutalMark(campaignId: string, attacker: Token, target: Token, effect: 'staggering' | 'sundering'): string {
  const action = effect === 'staggering' ? STAGGERING : SUNDERING;
  takeMark(campaignId, action, target.id);
  addMark(campaignId, { kind: 'feature', attackerId: attacker.id, targetId: target.id, action });
  if (effect === 'sundering') return `Sundering Blow: the next attack roll another creature makes against ${target.name} has +${SUNDERING_BONUS}`;
  addMark(campaignId, { kind: 'addle', attackerId: attacker.id, targetId: target.id });
  const combat = getState(campaignId);
  combat.opportunities = combat.opportunities.filter((offered) => offered.attackerId !== target.id);
  setState(campaignId, combat);
  return `Staggering Blow: ${target.name} has Disadvantage on its next saving throw, and can't make Opportunity Attacks until ${attacker.name}'s next turn`;
}

/** Staggering Blow on the save a creature is about to make, which uses it up. */
export function staggeredSave(campaignId: string, tokenId: string): boolean {
  if (!marked(campaignId, STAGGERING, tokenId)) return false;
  takeMark(campaignId, STAGGERING, tokenId);
  return true;
}

/** What Sundering Blow adds to an attack roll: nothing to the Barbarian's own. */
export const sundered = (campaignId: string, attackerId: string, targetId: string): number => {
  const mark = marked(campaignId, SUNDERING, targetId);
  return mark && mark.attackerId !== attackerId ? SUNDERING_BONUS : 0;
};
/** The attack roll is made: the bonus is gone. */
export const useSundering = (campaignId: string, attackerId: string, targetId: string): void => {
  if (sundered(campaignId, attackerId, targetId) > 0) takeMark(campaignId, SUNDERING, targetId);
};

export const smiteOfProtection = (campaignId: string, paladin: Token): void => addMark(campaignId, { kind: 'feature', attackerId: paladin.id, targetId: paladin.id, action: SMITE_OF_PROTECTION });

/** The Half Cover a creature has from a Paladin's Smite of Protection where it stands: whose, or null. */
export async function shelterOf(campaignId: string, map: Parameters<typeof boardOf>[0], tokens: readonly Token[], target: Token): Promise<string | null> {
  for (const mark of getState(campaignId).marks) {
    if (mark.kind !== 'feature' || mark.action !== SMITE_OF_PROTECTION) continue;
    const paladin = tokens.find((token) => token.id === mark.attackerId);
    if (!paladin || paladin.layer !== target.layer || !canAct(readConditions(paladin.conditions ?? []))) continue;
    if (paladin.id !== target.id && (side(paladin) === null || side(paladin) !== side(target))) continue;
    const feet = auraFeet(await sheetOf(paladin, campaignId));
    if (distanceFeet(standing(paladin), standing(target), boardOf(map)) <= feet) return SMITE_OF_PROTECTION;
  }
  return null;
}

/** Improved Potent Spellcasting: once a Cleric cantrip deals damage, Temporary Hit Points for the Cleric or a creature within 60 feet, asked of its player. */
export async function offerVitality(io: Server, campaignId: string, map: Board, tokens: readonly Token[], cleric: Token, sheet: Sheet, action: CombatAction, dealt: number): Promise<string[]> {
  if (dealt <= 0 || !sheet || action.spell?.level !== 0 || !hasImprovedPotentSpellcasting(sheet) || !findSpell(action.spell.id)?.classes.includes('Cleric')) return [];
  const amount = 2 * abilityModifier(sheet, 'wisdom');
  if (amount <= 0) return [];
  const board = boardOf(map);
  const near = tokens.filter(
    (token) =>
      token.id === cleric.id ||
      (token.layer === cleric.layer && side(token) !== null && side(token) === side(cleric) && !hiddenFromPlayers(token) && !fogHides(map, token, cleric.controlledBy) && distanceFeet(standing(cleric), standing(token), board) <= 60)
  );
  // Two creatures of one name are one answer: the nearer.
  const byName = new Map<string, Token>();
  for (const token of [...near].sort((a, b) => distanceFeet(standing(cleric), standing(a), board) - distanceFeet(standing(cleric), standing(b), board))) {
    if (!byName.has(token.name.slice(0, 60))) byName.set(token.name.slice(0, 60), token);
  }
  const choice = await askReaction(io, campaignId, {
    token: cleric,
    text: `${cleric.name}'s ${action.name} deals damage. Improved Blessed Strikes: who gains ${amount} Temporary Hit Points?`,
    options: [...byName.keys()].slice(0, 12),
  });
  const chosen = choice ? byName.get(choice) : undefined;
  if (!chosen) return [];
  await giveTemporaryHitPointsTo(io, campaignId, map.id, chosen, amount);
  return [`Improved Blessed Strikes: ${chosen.name} gains ${amount} Temporary Hit Points`];
}
