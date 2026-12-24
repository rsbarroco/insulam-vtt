// ============================================
// Asking a creature's player whether it takes a reaction, as the rules say
//
// Some features are chosen once the roll is known: a Rogue's Uncanny Dodge
// after an attack hits it, a Fighter's Indomitable after it fails a save. The
// server resolving the roll stops, asks whoever controls the creature (its
// player, or the DM for a token no player controls) with `combat.prompt`, and
// waits for `combat.react`. No answer before the time runs out, or nobody
// there to ask, is a refusal: the roll goes on without the feature.
//
// The question is open for one answer: the first one closes it, and every
// member hears `combat.promptClosed` so a prompt still on screen goes away.
//
// A server that stops while a question is open: told to stop (SIGTERM), it
// takes every open question as refused, lets the rolls go on to their end and
// keeps the fight as they left it. Killed outright, it had written down which
// questions were open and whether the roll each follows already stood
// (`standing`), and says so when the fight is read back (fightRestore.ts).
// ============================================

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { z } from 'zod';
import type { AuthenticatedFields } from './auth';
import { campaignSockets } from './utils';
import { keepInFight, noteFight } from './fightStore';
import { fightsStopping } from './fightWork';
import { questionFor } from './unshownNames';
import { canControlToken } from '../services/permissions';

/** How long a player has to answer, by default. */
export const PROMPT_TIMEOUT_MS = 30_000;
let timeoutMs = PROMPT_TIMEOUT_MS;

/** For tests: how long a prompt waits for its answer. */
export function setPromptTimeout(ms: number): void {
  timeoutMs = ms;
}

interface Pending {
  campaignId: string;
  controlledBy: string | null;
  options: readonly string[];
  finish: (choice: string | null, reason?: 'moved') => void;
  /** For a roll the DM asked for: the map it was asked on. */
  askedOn?: string;
  /** What its asker is shown, and until when. */
  offer: { promptId: string; tokenId: string; tokenName: string; text: string; options: string[] };
  until: number;
}

const pending = new Map<string, Pending>();

/**
 * Whether the roll a question follows is already in the Hit Points, with what
 * it cost spent: not yet, all of it, or only part.
 */
export type Standing = 'no' | 'yes' | 'part';

/** An open question as it is kept with the fight. */
export interface OpenQuestion {
  tokenName: string;
  text: string;
  standing: Standing;
}

/** The questions open in each campaign's fight, by prompt id: only for a server that is killed while they wait. */
const openQuestions = new Map<string, Map<string, OpenQuestion>>();
keepInFight(
  'openQuestions',
  openQuestions,
  z.map(z.string(), z.object({ tokenName: z.string(), text: z.string(), standing: z.enum(['no', 'yes', 'part']) })),
  { current: (_campaignId, open) => open.size > 0 }
);

/** The questions that were open when the server was killed, taken off the restored fight. */
export function takeCutShortQuestions(campaignId: string): OpenQuestion[] {
  const open = [...(openQuestions.get(campaignId)?.values() ?? [])];
  openQuestions.delete(campaignId);
  if (open.length > 0) noteFight(campaignId);
  return open;
}

export interface PromptRequest {
  token: { id: string; name: string; controlledBy?: string | null };
  /** What it is asked: "Ogre hits Hero for 14 bludgeoning damage." */
  text: string;
  /** The features it may use, by name; the answer is one of them or none. */
  options: readonly string[];
  /** Whether the roll it follows already stands; 'no' when left out. */
  standing?: Standing;
  /** A roll the DM asks for, by the map on screen: it is no longer asked for once the table is on another. */
  askedOn?: string;
}

/**
 * Ask whoever controls the token which of the options it uses, and wait for
 * the answer: one of the options, or null for none (also when nobody answers
 * in time, or nobody who could is connected).
 */
export async function askReaction(io: Server, campaignId: string, request: PromptRequest): Promise<string | null> {
  if (request.options.length === 0 || fightsStopping()) return null;
  const controlledBy = request.token.controlledBy ?? null;
  const members = await campaignSockets(io, campaignId);
  const askable = members.filter((member) => {
    const fields = member as unknown as AuthenticatedFields;
    // A token a player controls is that player's to answer for; any other, the DM's.
    return controlledBy ? fields.userId === controlledBy : fields.role === 'DM';
  });
  if (askable.length === 0) return null;
  // A player is not told the name of a creature out of their character's sight.
  const text = controlledBy ? await questionFor(campaignId, controlledBy, request.text) : request.text;
  if (fightsStopping()) return null;
  const promptId = randomUUID();
  return new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => close(null), timeoutMs);
    const close = (choice: string | null, reason?: 'moved') => {
      if (!pending.has(promptId)) return;
      pending.delete(promptId);
      clearTimeout(timer);
      openQuestions.get(campaignId)?.delete(promptId);
      noteFight(campaignId);
      io.to(campaignId).emit('combat.promptClosed', { promptId, choice, ...(reason ? { reason } : {}) });
      resolve(choice);
    };
    const offer = {
      promptId,
      tokenId: request.token.id,
      tokenName: request.token.name,
      text,
      options: [...request.options],
    };
    pending.set(promptId, { campaignId, controlledBy, options: request.options, finish: close, askedOn: request.askedOn, offer, until: Date.now() + timeoutMs });
    const open = openQuestions.get(campaignId) ?? new Map<string, OpenQuestion>();
    open.set(promptId, { tokenName: offer.tokenName, text: request.text, standing: request.standing ?? 'no' });
    openQuestions.set(campaignId, open);
    noteFight(campaignId);
    for (const member of askable) member.emit('combat.prompt', { ...offer, expiresInMs: timeoutMs });
  });
}

/**
 * A member that has just joined is sent the questions still open that are
 * theirs to answer: one whose connection dropped comes back to them, and a
 * page keeps none from before (after a restart, no one waits for its answer).
 */
export function sendOpenPrompts(member: Pick<AuthenticatedFields, 'campaignId' | 'role' | 'userId'> & { emit(event: string, data: unknown): unknown }): void {
  for (const open of pending.values()) {
    if (open.campaignId !== member.campaignId) continue;
    if (open.controlledBy ? member.userId !== open.controlledBy : member.role !== 'DM') continue;
    member.emit('combat.prompt', { ...open.offer, expiresInMs: Math.max(0, open.until - Date.now()) });
  }
}

/**
 * The table is on `mapId`: a roll the DM asked for on another map is no
 * longer asked for, and whoever was asked is told so.
 */
export function closeChecksLeftBehind(campaignId: string, mapId: string): void {
  for (const open of [...pending.values()]) {
    if (open.campaignId === campaignId && open.askedOn !== undefined && open.askedOn !== mapId) open.finish(null, 'moved');
  }
}

/** Close every open question as refused; the campaigns that had one. */
export function refuseOpenPrompts(): string[] {
  const open = [...pending.values()];
  for (const prompt of open) prompt.finish(null);
  return [...new Set(open.map((prompt) => prompt.campaignId))];
}

/** An answer to a prompt from a member: refused when the prompt is gone or the member may not answer for the token. */
export function answerPrompt(
  member: { campaignId?: string; role?: string; userId?: string },
  promptId: string,
  choice: string | null
): { ok: true } | { ok: false; error: string } {
  const open = pending.get(promptId);
  if (!open || open.campaignId !== member.campaignId) return { ok: false, error: 'That question is no longer open' };
  if (!canControlToken(member.role, open.controlledBy, member.userId)) {
    return { ok: false, error: 'You can only answer for your own token' };
  }
  if (choice !== null && !open.options.includes(choice)) return { ok: false, error: 'That is not one of the choices' };
  open.finish(choice);
  return { ok: true };
}

/** For tests: forget every open prompt. */
export function clearPrompts(): void {
  refuseOpenPrompts();
}
