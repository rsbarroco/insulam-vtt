// ============================================
// What a resolved combat roll looks like on the board
//
// The dice log says in words what the server resolved. A play says the same
// in a form the tactical view can show: who acted and how, on whom, and what
// came of it. It goes out with the roll, as the `play` field of `dice.rolled`.
//
// A play never says more than the line of the log it goes with, and less to a
// player who is not sent one of its tokens (a creature in the dark, on the
// other plane, or hidden): that token is left out, and so is everything that
// would tell where it stands. A roll the log keeps for the DM takes its play
// with it.
// ============================================

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { AreaOfEffect, CombatAction } from '../rules/dnd/actions';
import type { AttackResult } from '../rules/dnd/resolveAttack';
import type { SaveResult } from '../rules/dnd/resolveSave';
import { areaOf } from '../rules/dnd/spells';
import type { Token } from './shared';
import { TOLD_TO_ALL, type Told } from '../utils/tableLines';
import { filterMapData, getSpiritVisibilityBatch } from '../utils/spirit-layer';
import type { AuthenticatedSocket } from './auth';
import { bestEffort, campaignSockets, stillInCampaign } from './utils';

export interface PlayTarget {
  id: string;
  outcome: 'hit' | 'crit' | 'miss' | 'saved' | 'failed' | 'healed' | 'touched';
  /** Hit Points lost, or regained when healed, as the log gives them. */
  amount?: number;
}

export interface CombatPlay {
  mapId: string;
  /** The token that acted. Left out when nobody did (a fall, a spell's area) and for who is not sent it. */
  by?: string;
  /** How it acted; left out with `by`. */
  move?: 'melee' | 'thrown' | 'shot' | 'bolt' | 'touch' | 'cast';
  /** Damage types, the first line of damage first. */
  types: string[];
  /** The area it filled: where it was aimed, a square or a token. */
  area?: AreaOfEffect & { at?: { x: number; y: number }; on?: string };
  targets: PlayTarget[];
}

const typesOf = (lines: ReadonlyArray<{ type?: string | null }>): string[] => [
  ...new Set(lines.flatMap(({ type }) => (type ? [type] : []))),
];

export function attackPlay(mapId: string, by: string, target: string, action: CombatAction, result: AttackResult): CombatPlay {
  const melee = action.attack?.kind !== 'ranged';
  const thrown = melee && action.attack?.rangeFeet !== undefined && result.distanceFeet > (action.attack.reachFeet ?? 5);
  const spell = action.source === 'spell' || action.spell !== undefined;
  const { hit, critical } = result.outcome;
  return {
    mapId,
    by,
    move: spell ? (melee ? 'touch' : 'bolt') : thrown ? 'thrown' : melee ? 'melee' : 'shot',
    types: typesOf(hit ? result.damage : (action.attack?.damage ?? [])),
    targets: [hit ? { id: target, outcome: critical ? 'crit' : 'hit', amount: result.dealt } : { id: target, outcome: 'miss' }],
  };
}

/**
 * The area an action is shown to fill. One a stat block leaves someone out of
 * ("each enemy in a 30-foot Emanation") is in its text only, since the rules
 * leave to the DM who is in it; the picture reads it there.
 */
export function shownArea(action: CombatAction, source: Token): AreaOfEffect | null {
  if (action.area) return action.area;
  const actions = source.statBlock?.actions as { name?: string; description?: string }[] | undefined;
  const text = Array.isArray(actions) ? actions.find(({ name }) => name?.startsWith(action.name))?.description : null;
  return text ? areaOf(text) : null;
}

/** `by` is null for an area already lying on the map: nobody acts, its targets only save. */
export function savePlay(
  mapId: string,
  by: string | null,
  targets: readonly string[],
  action: CombatAction,
  result: Pick<SaveResult, 'targets'>,
  area?: CombatPlay['area']
): CombatPlay {
  return {
    mapId,
    ...(by ? { by, move: action.unarmed ? ('melee' as const) : ('cast' as const) } : {}),
    types: typesOf(action.save?.damage ?? []),
    ...(area ? { area } : {}),
    targets: result.targets.map((target, index) => ({
      id: targets[index],
      outcome: target.outcome.success ? 'saved' : 'failed',
      ...(target.dealt > 0 ? { amount: target.dealt } : {}),
    })),
  };
}

/** Damage with no roll to hit and no save: a fall, thorns, a wall of fire. */
export const harmPlay = (mapId: string, target: string, amount: number, types: string[]): CombatPlay => ({
  mapId,
  types,
  targets: amount > 0 ? [{ id: target, outcome: 'hit', amount }] : [],
});

export const healPlay = (mapId: string, by: string | null, healed: ReadonlyArray<readonly [id: string, amount: number]>): CombatPlay => ({
  mapId,
  ...(by ? { by, move: 'cast' as const } : {}),
  types: [],
  targets: healed.filter(([, amount]) => amount > 0).map(([id, amount]) => ({ id, outcome: 'healed', amount })),
});

/** A spell or a feature with no roll of its own: who cast it, and whom it is on. */
export const castPlay = (mapId: string, by: string, targets: readonly string[], types: string[] = []): CombatPlay => ({
  mapId,
  by,
  move: 'cast',
  types,
  targets: targets.map((id) => ({ id, outcome: 'touched' })),
});

/** The areas that start at whoever makes them, and so say where that is. */
const fromTheCaster = (area: AreaOfEffect) =>
  area.shape === 'cone' || area.shape === 'line' || area.shape === 'emanation' || area.fromCaster === true;

/**
 * A play as one member may be sent it, given the tokens they are sent; null
 * when nothing of it is left.
 */
export function playSeenBy(play: CombatPlay, sent: ReadonlySet<string>): CombatPlay | null {
  const actor = play.by !== undefined && sent.has(play.by);
  const targets = play.targets.filter(({ id }) => sent.has(id));
  if (!actor && targets.length === 0) return null;
  const { mapId, types, area, by, move } = play;
  const placed = area && (area.on === undefined || sent.has(area.on)) && (actor || !fromTheCaster(area));
  return { mapId, ...(actor ? { by, move } : {}), types, ...(placed ? { area } : {}), targets };
}

/** Send a line of the dice log (or, by `event`, of the chat) to everyone in the campaign, each with as much of its play as they may see. */
export async function sendRollWithPlay(
  io: Server,
  campaignId: string,
  roll: Record<string, unknown>,
  play: CombatPlay | null,
  event: 'dice.rolled' | 'chat.system' = 'dice.rolled',
  /** Whom the line is kept from, and who is sent other words (unshownNames.ts). */
  told: Told = TOLD_TO_ALL
): Promise<void> {
  const members = stillInCampaign(await campaignSockets(io, campaignId), campaignId);
  const fields = members.map((member) => member as unknown as AuthenticatedSocket);
  const seen = new Map<string, CombatPlay | null>();
  const keyOf = ({ role, userId }: Pick<AuthenticatedSocket, 'role' | 'userId'>) => `${role}:${userId}`;
  // The log goes out whatever happens to its play.
  await bestEffort('what a combat roll looks like', async () => {
    if (!play) return;
    const players = fields.flatMap(({ role, userId }) => (role !== 'DM' && userId ? [{ role: role ?? 'PLAYER', userId }] : []));
    if (players.length === 0) return;
    const [spirits, map] = await Promise.all([
      getSpiritVisibilityBatch(campaignId, players.map(({ userId }) => userId)),
      prisma.map.findUnique({ where: { id: play.mapId } }),
    ]);
    if (!map) return;
    for (const player of players) {
      if (seen.has(keyOf(player))) continue;
      const { tokens } = filterMapData(map, player.role, spirits.get(player.userId) ?? false, player.userId);
      seen.set(keyOf(player), playSeenBy(play, new Set(tokens.map(({ id }) => id))));
    }
  });
  members.forEach((member, index) => {
    const { role, userId } = fields[index];
    if (role !== 'DM' && told.withheldFrom.includes(userId ?? '')) return;
    const words = role !== 'DM' && userId ? told.sentAs[userId] : undefined;
    const theirs = role === 'DM' ? play : seen.get(keyOf(fields[index]));
    const line = { ...roll, ...words, ...(theirs ? { play: theirs } : {}) };
    if (event === 'chat.system') member.emit('chat.system', line);
    else member.emit('dice.rolled', line);
  });
}
