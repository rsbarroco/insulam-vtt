// ============================================
// One spell slot a turn (SRD 5.2.1, "Casting Spells"): "On a turn, you can
// expend only one spell slot to cast a spell."
//
// Counted for each creature on each turn of a fight, whoever's turn it is, so
// a Reaction cast on another creature's turn has an allowance of its own. It
// is kept with the turn (`TurnState.slotCasts`), and goes where the turn goes:
// back with an undo, over a restart, away as the next turn starts. A cast
// without a slot is never asked about here, and neither is a slot spent on
// something that casts no spell (Font of Magic, Eldritch Smite, Wild
// Resurgence). A slot that is not expended after all (a countered spell, Boon
// of Spell Recall) does not count.
// ============================================

import { getState, setState, someoneActing } from '../initiativeState';
import type { Token } from '../shared';
import { spendSlot } from './combat';

/** Whether a creature has cast a spell with a slot on this turn; never outside a fight. */
export function slotCastThisTurn(campaignId: string, tokenId: string): boolean {
  const combat = getState(campaignId);
  return someoneActing(combat) && (combat.turn?.slotCasts ?? []).includes(tokenId);
}

/** Count (or take back) a creature's spell cast with a slot on this turn. */
export function noteSlotCast(campaignId: string, tokenId: string, cast = true): void {
  const combat = getState(campaignId);
  if (!someoneActing(combat) || !combat.turn) return;
  const others = (combat.turn.slotCasts ?? []).filter((id) => id !== tokenId);
  combat.turn = { ...combat.turn, slotCasts: cast ? [...others, tokenId] : others };
  setState(campaignId, combat);
}

/** Why a creature cannot cast with a slot of `slotLevel` now, or null. The DM may overrule, as with the rest of the turn. */
export function secondSlotRefusal(member: { role?: string }, campaignId: string, caster: Pick<Token, 'id' | 'name'>, slotLevel: number | null): string | null {
  if (slotLevel === null || member.role === 'DM' || !slotCastThisTurn(campaignId, caster.id)) return null;
  return `${caster.name} has already cast a spell with a spell slot this turn: only one a turn. A cantrip, or a spell that takes no slot, can still be cast`;
}

/**
 * Spend the slot a spell is cast with, and count it for the turn; null, or why it cannot be. The turn is asked again
 * here, and counted before the sheet is written: another cast may have been sent while a question was open.
 */
export async function payForCast(
  member: { role?: string; userId?: string },
  campaignId: string,
  caster: Pick<Token, 'id' | 'name' | 'characterId'>,
  spell: string,
  slotLevel: number | null
): Promise<string | null> {
  if (slotLevel === null) return null;
  const second = secondSlotRefusal(member, campaignId, caster, slotLevel);
  if (second) return second;
  const before = slotCastThisTurn(campaignId, caster.id);
  noteSlotCast(campaignId, caster.id);
  const spent = await spendSlot(campaignId, member.userId!, caster.characterId!, slotLevel);
  if (spent !== true && !before) noteSlotCast(campaignId, caster.id, false);
  return spent ? null : `No level ${slotLevel} spell slot left to cast ${spell}`;
}
