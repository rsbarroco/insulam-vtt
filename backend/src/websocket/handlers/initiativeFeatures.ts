// What rolling Initiative gives back to a character (rules/dnd/initiativeFeatures.ts): asked of its player where the
// rules leave it a choice, after the order has gone out to the table.

import type { Server } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { rollDie } from '../../rules/dnd/d20';
import { initiativeOptions, PERSISTENT_RAGE, persistentRage, regainedAtInitiative, UNCANNY_METABOLISM, uncannyMetabolism } from '../../rules/dnd/initiativeFeatures';
import { martialArtsDie } from '../../rules/dnd/monk';
import { applyHpDelta } from './characters';
import type { Token } from '../shared';
import { askReaction } from '../reactionPrompts';
import { emitCharacterUpdated } from '../utils';
import { keepInFight } from '../fightStore';
import { freshTurn, getState, setState, sortCombatants, type CombatState } from '../initiativeState';
import { onTurnEnd } from '../turnHooks';
import { resendInitiativeState } from './initiative';
import { commitUndo, prepareUndo } from '../combatUndo';
import { hasFeat } from '../../rules/dnd/feats';
import { readFeatures } from '../../rules/dnd/featureEffects';
import { canAct, readConditions } from '../../rules/dnd/conditions';
import { sideOf } from '../../rules/dnd/opportunity';
import { fogHides } from '../../utils/fogMask';
import { readTokens, toJson } from '../../utils/prisma-json';
import { hiddenFromPlayers, sheetOf } from './combat';
import { tellTable } from './spellHooks';

type Sheet = Record<string, unknown>;

/** Change the sheet under its lock and send it; `change` answers null to leave it. */
async function change(campaignId: string, characterId: string, by: (sheet: Sheet) => { sheet: Sheet; line: string } | null): Promise<string | null> {
  const done = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const next = fresh ? by((fresh.data ?? {}) as Sheet) : null;
    return next ? { line: next.line, updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(next.sheet) } }) } : null;
  });
  if (!done) return null;
  await emitCharacterUpdated(campaignId, done.updated, { characterId, userId: done.updated.userId, tokensChanged: false });
  return done.line;
}

/** What rolling Initiative does for the creature that rolled, and the Alert swaps that waited for this roll. */
export async function featuresAtInitiative(io: Server, campaignId: string, token: Token): Promise<void> {
  await ownFeatures(io, campaignId, token);
  await waitingSwaps(io, campaignId);
}

async function ownFeatures(io: Server, campaignId: string, token: Token): Promise<void> {
  const { characterId } = token;
  const sheet = characterId ? await sheetOf(token, campaignId) : null;
  if (!characterId || !sheet) return;
  const lines: string[] = [];
  const say = (line: string | null) => void (line && lines.push(line));
  let metabolized = false;
  for (const option of initiativeOptions(sheet)) {
    const text = option === UNCANNY_METABOLISM ? 'regain all expended Focus Points, and Hit Points equal to its Monk level plus its Martial Arts die' : 'regain every expended use of Rage';
    if ((await askReaction(io, campaignId, { token, text: `${token.name} rolls Initiative: it can ${text}, once until a Long Rest.`, options: [option] })) !== option) continue;
    if (option === PERSISTENT_RAGE) {
      say(await change(campaignId, characterId, (own) => {
        const next = persistentRage(own);
        return next && { sheet: next, line: `${PERSISTENT_RAGE}: every use of Rage` };
      }));
      continue;
    }
    metabolized = true;
    const rolled = rollDie(martialArtsDie(sheet));
    say(await change(campaignId, characterId, (own) => {
      const next = uncannyMetabolism(own, rolled);
      if (!next) return null;
      const healed = applyHpDelta('DND_5E', next.sheet, next.healing);
      return { sheet: 'error' in healed ? next.sheet : (healed.data as Sheet), line: `${UNCANNY_METABOLISM}: every Focus Point, and ${next.healing} Hit Points (Martial Arts die ${rolled})` };
    }));
    const hp = (await sheetOf(token, campaignId))?.hp as { current?: number; max?: number; temporary?: number } | undefined;
    if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp: { current: hp.current ?? 0, max: hp.max ?? 0, temp: hp.temporary ?? 0 } });
  }
  say(await change(campaignId, characterId, (own) => {
    const next = regainedAtInitiative(own, metabolized);
    return next && { sheet: next.sheet, line: next.lines.join('; ') };
  }));
  await initiativeSwap(io, campaignId, token, sheet);
  if (lines.length > 0) await tellTable(io, campaignId, `${token.name} rolls Initiative and regains: ${lines.join('; ')}`, hiddenFromPlayers(token));
}

/** Creatures with Alert whose question waits for an ally's Initiative, by campaign. */
const waiting = new Map<string, Set<string>>();
keepInFight('alertSwaps', waiting, z.set(z.string()));

/** Once a creature has had a turn, the swap that followed its roll is past. */
onTurnEnd(async (_io, _socket, campaignId, tokenId) => void waiting.get(campaignId)?.delete(tokenId));

/** Whether a creature is acting in the fight and has spent something of its turn: its Initiative is no longer to be swapped. */
function actedAlready(state: CombatState, tokenId: string): boolean {
  const turn = state.active && state.currentTokenId === tokenId ? state.turn : null;
  return turn !== null && (turn.movementSpent > 0 || turn.dashes > 0 || turn.action !== null || turn.bonusAction || turn.attacks > 0);
}

/** Ask the swaps held back in this campaign again: each one is asked, or goes on waiting, the fight on or not. */
export async function waitingSwaps(io: Server, campaignId: string): Promise<void> {
  const held = [...(waiting.get(campaignId) ?? [])];
  waiting.delete(campaignId);
  for (const tokenId of held) {
    const entry = getState(campaignId).combatants.find((combatant) => combatant.tokenId === tokenId);
    const map = entry ? await prisma.map.findUnique({ where: { id: entry.mapId }, select: { tokens: true } }) : null;
    const token = map && readTokens(map.tokens).find((found) => found.id === tokenId);
    const sheet = token ? await sheetOf(token, campaignId) : null;
    if (token && sheet) await initiativeSwap(io, campaignId, token, sheet);
  }
}

/** Alert: "Immediately after you roll Initiative, you can swap your Initiative with the Initiative of one willing ally in the same combat."
 * An ally that has not rolled has nothing to swap: the question waits until every ally in the order has, or the creature has had a turn. */
async function initiativeSwap(io: Server, campaignId: string, token: Token, sheet: Sheet): Promise<void> {
  if (!hasFeat(readFeatures(sheet), 'Alert') || !canAct(readConditions(token.conditions ?? []))) return;
  const own = getState(campaignId).combatants.find((entry) => entry.tokenId === token.id);
  const map = own ? await prisma.map.findUnique({ where: { id: own.mapId } }) : null;
  if (!own || own.initiative === null || !map || actedAlready(getState(campaignId), token.id)) return;
  let unrolled = false;
  const side = (other: Token) => sideOf({ type: other.type ?? 'npc', disposition: other.disposition ?? null });
  const byLabel = new Map<string, string>();
  for (const entry of getState(campaignId).combatants) {
    const other = readTokens(map.tokens).find((found) => found.id === entry.tokenId);
    if (!other || other.id === token.id || side(other) === null || side(other) !== side(token)) continue;
    if (hiddenFromPlayers(other) || fogHides(map, other, token.controlledBy) || !canAct(readConditions(other.conditions ?? []))) continue;
    if (entry.initiative === null) {
      unrolled = true;
      continue;
    }
    byLabel.set(`${other.name.slice(0, 50)} (${entry.initiative})`, other.id);
  }
  if (unrolled) {
    waiting.set(campaignId, (waiting.get(campaignId) ?? new Set<string>()).add(token.id));
    return;
  }
  if (byLabel.size === 0) return;
  const choice = await askReaction(io, campaignId, {
    token,
    text: `${token.name} rolls Initiative: ${own.initiative}. Alert: swap it with the Initiative of a willing ally?`,
    options: [...byLabel.keys()].slice(0, 12),
  });
  const chosen = choice ? byLabel.get(choice) : undefined;
  if (!chosen) return;
  const undo = await prepareUndo(campaignId, map.id, []);
  const state = getState(campaignId);
  const [mine, theirs] = [state.combatants.find((entry) => entry.tokenId === token.id), state.combatants.find((entry) => entry.tokenId === chosen)];
  if (!mine || !theirs || actedAlready(state, token.id)) return;
  const [to, from] = [theirs.initiative, mine.initiative];
  state.combatants = sortCombatants(state.combatants.map((entry) => (entry === mine ? { ...entry, initiative: to } : entry === theirs ? { ...entry, initiative: from } : entry)));
  // Swapped as its own turn starts: the ally has the place it leaves, and the turn with it.
  if (state.active && state.currentTokenId === token.id) {
    state.currentTokenId = chosen;
    state.turn = freshTurn();
  }
  setState(campaignId, state);
  await resendInitiativeState(io, campaignId);
  const summary = `Alert: ${token.name} and ${theirs.name} swap their Initiative (${to} and ${from})`;
  commitUndo(campaignId, undo, summary);
  await tellTable(io, campaignId, summary, hiddenFromPlayers(token));
}
