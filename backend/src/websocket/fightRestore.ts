// ============================================
// A fight and the end of the server: settling it before a stop, and after a
// restart
//
// Told to stop (SIGTERM, an upgrade), the server refuses the questions still
// waiting, lets the actions under way end, and writes every fight down.
// Killed, it had written each change as it came. Either way the first member
// to come back finds the fight as it was (fightStore.ts); here what the stop
// may have left loose is settled: combatants whose token is gone, and
// questions nobody waits for any more, which the table is told of.
// ============================================

import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens } from '../utils/prisma-json';
import type { AuthenticatedFields } from './auth';
import { fightRows } from './fightRows';
import { flushFights, keepFightsIn } from './fightStore';
import { requestsEnded, stopRequests } from './fightWork';
import { clearState, getState, setState, withoutCombatants } from './initiativeState';
import { refuseOpenPrompts, takeCutShortQuestions, type OpenQuestion } from './reactionPrompts';
import { passingTurns } from './turnHooks';
import { sendSystemMessage } from './utils';

/** The longest a stop waits for the actions under way, within the shutdown's grace (utils/shutdown.ts). */
export const SETTLE_WAIT_MS = 3_000;

/** What a DM is told on coming back, once each: it names creatures the players may not know of. */
const forTheDM = new Map<string, { text: string; told: Set<string> }>();

/** Keep fights in the database from now on, and read them back. */
export function keepFights(): void {
  keepFightsIn(fightRows, { restored: settleRestoredFight, dropped: tellDropped });
}

/** The shutdown's two steps: before the sockets close, and before the database does. */
export const fightsAtShutdown = {
  async settle(): Promise<void> {
    stopRequests();
    const asked = refuseOpenPrompts();
    if (!(await requestsEnded(SETTLE_WAIT_MS))) logger.warn('Some requests were still running as the server stopped; what they had changed is kept');
    for (const campaignId of asked) {
      await sendSystemMessage(campaignId, 'The server is restarting. A choice was waiting for an answer: it counts as declined, the roll went on without it, and nothing was spent for it.');
    }
  },
  save: flushFights,
};

async function tellDropped(campaignId: string): Promise<void> {
  clearState(campaignId);
  const text = 'The server restarted and could not read the fight that was under way. Hit points, conditions and spell slots are as they were; the DM starts the fight again.';
  forTheDM.set(campaignId, { text, told: new Set() });
  await sendSystemMessage(campaignId, text);
}

async function settleRestoredFight(campaignId: string): Promise<void> {
  await matchTokens(campaignId);
  const questions = takeCutShortQuestions(campaignId);
  if (questions.length === 0) return;
  const passing = passingTurns.has(campaignId);
  const outcomes = [...new Set(questions.map((question) => outcomeFor(question, passing)))];
  await sendSystemMessage(campaignId, `The server restarted while a choice was waiting for an answer: ${outcomes.join(' Another: ')}`);
  forTheDM.set(campaignId, {
    text: `The server restarted. ${questions.map((question) => `${question.tokenName} was being asked: "${question.text}" Without an answer, ${outcomeFor(question, passing)}`).join(' ')}`,
    told: new Set(),
  });
}

/** What a question cut short means for the action it was about. */
function outcomeFor({ standing }: OpenQuestion, passing: boolean): string {
  if (standing === 'yes') return 'the roll before it stands without it, and nothing was spent for it.';
  if (standing === 'part') return 'the action it was about stopped part-way: the DM checks the hit points it left and what it spent.';
  if (passing) return 'what it was about is worked out again as the turn passes.';
  return 'the action it was about was not carried out and is not spent: take it again.';
}

/**
 * The order against the tokens as the database has them: a token deleted or
 * moved to another map in the last moment before the stop may not have
 * reached the kept order.
 */
async function matchTokens(campaignId: string): Promise<void> {
  const state = getState(campaignId);
  const maps = await prisma.map.findMany({
    where: { campaignId, id: { in: [...new Set(state.combatants.map((c) => c.mapId))] } },
    select: { id: true, tokens: true },
  });
  const mapOf = new Map(maps.flatMap((map) => readTokens(map.tokens).map((token) => [token.id, map.id] as const)));
  if (state.combatants.some((c) => !mapOf.has(c.tokenId))) {
    for (const map of await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })) {
      for (const token of readTokens(map.tokens)) mapOf.set(token.id, map.id);
    }
  }
  if (state.combatants.every((c) => mapOf.get(c.tokenId) === c.mapId)) {
    // Stored through setState once, so what is kept holds together as any state does.
    setState(campaignId, state);
    return;
  }
  const kept = withoutCombatants(state, (c) => !mapOf.has(c.tokenId)) ?? state;
  setState(campaignId, { ...kept, combatants: kept.combatants.map((c) => ({ ...c, mapId: mapOf.get(c.tokenId) ?? c.mapId })) });
}

/** Tell a DM that has just joined what the restart left for them, once. */
export function tellDM(member: Pick<AuthenticatedFields, 'campaignId' | 'role' | 'userId'> & { emit(event: string, data: unknown): unknown }): void {
  if (member.role !== 'DM' || !member.campaignId || !member.userId) return;
  const notice = forTheDM.get(member.campaignId);
  if (!notice || notice.told.has(member.userId)) return;
  notice.told.add(member.userId);
  member.emit('error', { message: notice.text });
}
