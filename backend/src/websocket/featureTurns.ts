// The features of the species, the boons and timedFeatures.ts used once a turn, kept with the fight.

import { z } from 'zod';
import { keepInFight } from './fightStore';
import { getState, turnSerial } from './initiativeState';

const used = new Map<string, { turn: string; keys: Set<string> }>();
keepInFight('featureTurns', used, z.object({ turn: z.string(), keys: z.set(z.string()) }), {
  current: (campaignId, value) => value.turn === `${turnSerial(campaignId)}`,
});

/** Whether a creature has used a feature on this turn of the fight; never outside one. */
export function featureUsed(campaignId: string, tokenId: string, feature: string): boolean {
  const kept = used.get(campaignId);
  return getState(campaignId).active && kept?.turn === `${turnSerial(campaignId)}` && kept.keys.has(`${tokenId}:${feature}`);
}

export function useFeatureThisTurn(campaignId: string, tokenId: string, feature: string): void {
  if (!getState(campaignId).active) return;
  const turn = `${turnSerial(campaignId)}`;
  const kept = used.get(campaignId);
  if (kept?.turn === turn) kept.keys.add(`${tokenId}:${feature}`);
  else used.set(campaignId, { turn, keys: new Set([`${tokenId}:${feature}`]) });
}
