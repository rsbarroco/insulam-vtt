// ============================================
// The Boon of Fate (SRD 5.2.1): "When you or another creature within 60 feet
// of you succeeds on or fails a D20 Test, you can roll 2d4 and apply the total
// rolled as a bonus or penalty to the d20 roll", once until Initiative is
// rolled or a rest.
//
// The holder is asked where it can help its side: a failure of its own side's
// creature, a success of another's. Attack rolls and the checks and saves of
// `combat.check` ask it; the saves of an area are the table's.
// ============================================

import type { Server } from 'socket.io';
import { distanceFeet } from '../../utils/boardSight';
import { fogHides, type FoggedMap } from '../../utils/fogMask';
import { rollDie } from '../../rules/dnd/d20';
import { hasFeat } from '../../rules/dnd/feats';
import { readFeatures } from '../../rules/dnd/featureEffects';
import { sideOf } from '../../rules/dnd/opportunity';
import { resourcesOf } from '../../rules/dnd/resources';
import { askReaction } from '../reactionPrompts';
import type { Token } from '../shared';
import { hiddenFromPlayers, sheetOf, spendSheetUse, standing } from './combat';
import { boardOf } from './castPlace';

const FATE = 'Boon of Fate';
const FATE_FEET = 60;

/** Whose fate changes the roll and by how much, or null; the use is spent when it is taken. */
export async function offerFate(io: Server, campaignId: string, map: Parameters<typeof boardOf>[0] & FoggedMap, tokens: readonly Token[], creature: Token, text: string, succeeded: boolean): Promise<{ holder: string; added: number } | null> {
  const side = (token: Token) => sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });
  for (const token of tokens) {
    if (!token.characterId || token.layer !== creature.layer) continue;
    const ally = token.id === creature.id || (side(token) !== null && side(token) === side(creature));
    if (ally === succeeded || distanceFeet(standing(token), standing(creature), boardOf(map)) > FATE_FEET) continue;
    if (token.id !== creature.id && (hiddenFromPlayers(creature) || fogHides(map, creature, token.controlledBy))) continue;
    const sheet = await sheetOf(token, campaignId);
    const use = sheet && hasFeat(readFeatures(sheet), FATE) ? resourcesOf(sheet).find((entry) => entry.name === 'Improve Fate') : undefined;
    if (!use || use.used >= use.max) continue;
    const choice = await askReaction(io, campaignId, { token, text: `${text} ${token.name} can ${succeeded ? 'take 2d4 off' : 'add 2d4 to'} the roll.`, options: [FATE] });
    if (choice !== FATE || !(await spendSheetUse(campaignId, token, 'Improve Fate'))) continue;
    const rolled = rollDie(4) + rollDie(4);
    return { holder: token.name, added: succeeded ? -rolled : rolled };
  }
  return null;
}
export const fateLabel = (fate: { holder: string }): string => `${fate.holder}'s ${FATE}`;
