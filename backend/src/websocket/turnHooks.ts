// ============================================
// What happens as a combatant's turn ends, and as the next one starts
//
// The initiative handlers pass the turn on; what the rules make happen at
// the end of a creature's turn (a save it repeats against a condition) is
// the combat handlers'. They register here, and the initiative handlers run
// what is registered before the turn passes, so neither imports the other.
// ============================================

import type { Server } from 'socket.io';
import { z } from 'zod';
import type { AuthenticatedSocket } from './auth';
import { keepInFight } from './fightStore';
import { bestEffort } from './utils';

/**
 * A turn that is passing: which hooks have run, for whom. In memory only
 * while it passes, so one found in a fight read back was cut short, and goes
 * on from there (handlers/initiative.ts).
 */
export interface PassingTurn {
  phase: 'end' | 'start';
  tokenId: string;
  round: number;
  /** How many of the phase's hooks have run. */
  done: number;
  /** As a turn starts: the conditions whose time is up, still to come off their tokens. */
  ended: Array<{ tokenId: string; condition: string }>;
}

export const passingTurns = new Map<string, PassingTurn>();
keepInFight(
  'passing',
  passingTurns,
  z.object({
    phase: z.enum(['end', 'start']),
    tokenId: z.string(),
    round: z.number(),
    done: z.number().int(),
    ended: z.array(z.object({ tokenId: z.string(), condition: z.string() })),
  })
);

export type TurnEndHook = (
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  tokenId: string
) => Promise<void>;

const hooks: TurnEndHook[] = [];
const startHooks: TurnEndHook[] = [];

/** Run `hook` each time a combatant's turn starts, once it is the one acting. */
export function onTurnStart(hook: TurnEndHook): void {
  if (!startHooks.includes(hook)) startHooks.push(hook);
}

/**
 * How far a run of the hooks is, so that one cut short by the server's end
 * goes on where it was: it starts after the first `from`, and `done` hears
 * the number behind it as each ends.
 */
export interface HookProgress {
  from: number;
  done: (count: number) => void;
}

async function run(list: readonly TurnEndHook[], what: string, progress: HookProgress | undefined, args: Parameters<TurnEndHook>): Promise<void> {
  for (const [index, hook] of list.entries()) {
    if (index < (progress?.from ?? 0)) continue;
    await bestEffort(what, () => hook(...args));
    progress?.done(index + 1);
  }
}

/** Everything registered for the start of `tokenId`'s turn. */
export async function runTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string, progress?: HookProgress): Promise<void> {
  await run(startHooks, 'the start of a turn', progress, [io, socket, campaignId, tokenId]);
}

/** Run `hook` each time a combatant's turn ends, before the next one starts. */
export function onTurnEnd(hook: TurnEndHook): void {
  if (!hooks.includes(hook)) hooks.push(hook);
}

/** Everything registered for the end of `tokenId`'s turn; a hook that fails does not stop the turn passing. */
export async function runTurnEnd(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  tokenId: string,
  progress?: HookProgress
): Promise<void> {
  await run(hooks, 'the end of a turn', progress, [io, socket, campaignId, tokenId]);
}
