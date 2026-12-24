// ============================================
// Initiative tracker handlers (DM-only controls; the order is sent to every
// member as they may see it, see sendInitiativeState).
// initiative.add / remove / set / roll / reorder / start / next / end /
// request_state
// ============================================

import { featuresAtInitiative, waitingSwaps } from './initiativeFeatures';
import { Server } from 'socket.io';
import { AuthenticatedSocket, type AuthenticatedFields } from '../auth';
import { prisma } from '../../config/database';
import { rollDice, parseDiceExpression, DiceParserError } from '../../utils/dice-parser';
import {
  resolveCharacterInitiative,
  resolveStatBlockInitiative,
  DEFAULT_INITIATIVE_EXPRESSION,
} from '../../utils/rules/initiative';
import { deadAmong } from '../../services/playerMoves';
import logger from '../../utils/logger';
import { withSuperiorInspiration } from '../../rules/dnd/bard';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { viewerIdFor } from '../../utils/spirit-layer';
import { knownSquares, zonesKnown } from '../../utils/fogMask';
import { canControlToken, canReadMap, canRollDice } from '../../services/permissions';
import {
  getState as getCombatState,
  setState as setCombatState,
  clearState as clearCombatState,
  sortCombatants,
  withoutCombatants,
  passTurnOn,
  stepBackTo,
  endedConditions,
  freshTurn,
  someoneActing,
  projectCombatState,
  type SentCombatState,
  getVersion,
  startSend,
  latestSend,
  playerHasRolled,
  markPlayerRolled,
  type CombatantEntry,
  type CombatantSource,
} from '../initiativeState';
import { bestEffort, campaignSockets, emitCharacterUpdated, getSocketInstance, stillInCampaign } from '../utils';
import { broadcastMapData, stateRequestAllowed, withinCeiling } from '../shared';
import { ofTheParty, SHOWN_COLUMNS, shownTo, tokensForOrder, viewerKey, type Shown, type ShownRow } from '../shownTokens';
import { carryIntoFight, carryOutOfFight } from '../runningSpells';
import { ensureFight, noteFight } from '../fightStore';
import { passingTurns, runTurnEnd, runTurnStart, type HookProgress, type PassingTurn } from '../turnHooks';
import { InitiativeNextSchema, TurnEndSchema, TurnUpdateSchema } from '../../validators/turn';

/** What a send needs of a socket; a connected one and a fetched one both have it. */
type Recipient = Pick<AuthenticatedFields, 'userId' | 'role'> & {
  id?: string;
  emit(event: 'initiative.state', state: SentCombatState): unknown;
  emit(event: 'dice.rolled' | 'dice.rolled.secret', roll: Record<string, unknown>): unknown;
};

/**
 * The sockets in the campaign that are sent `token` at all: every DM's, and
 * a player's when the token stands on the map the campaign is showing and the
 * order names it to them. The dice log entry for a token's roll goes to these and no one
 * else, so a hidden or off-plane combatant the tracker keeps from a player is
 * not announced to them by its roll.
 */
async function recipientsSentToken(
  io: Server,
  campaignId: string,
  token: ReturnType<typeof readTokens>[number],
  mapId: string
): Promise<Recipient[]> {
  const recipients = (await campaignSockets(io, campaignId)).map((s) => s as unknown as Recipient);
  const names = await namedTo(campaignId, token, mapId, recipients);
  return stillInCampaign(recipients, campaignId).filter((r) => r.role === 'DM' || names(r));
}

/** Whether the turn order names `token` to each of these members: false for all when its map is not on screen. */
async function namedTo(
  campaignId: string,
  token: ReturnType<typeof readTokens>[number],
  mapId: string,
  members: ReadonlyArray<{ role?: string; userId?: string }>
): Promise<(member: { role?: string; userId?: string }) => boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const table = campaign?.currentMapId === mapId ? await prisma.map.findUnique({ where: { id: mapId }, select: SHOWN_COLUMNS }) : null;
  if (!table) return () => false;
  const shown = await shownTo(campaignId, table, members);
  return (member) => {
    const theirs = shown.get(viewerKey(member));
    return !!theirs && theirs.forRole.some(({ id }) => id === token.id) && (theirs.sent.has(token.id) || ofTheParty(token));
  };
}

/** Superior Inspiration: the D&D character's sheet with Bardic Inspiration back up to two uses, when it has the feature and fewer. */
async function regainOnInitiative(campaignId: string, characterId: string): Promise<void> {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId } });
    if (!fresh || fresh.gameSystem !== 'DND_5E') return null;
    const regained = withSuperiorInspiration((fresh.data ?? {}) as Record<string, unknown>);
    return regained ? tx.character.update({ where: { id: characterId }, data: { data: toJson(regained.sheet) } }) : null;
  });
  if (updated) await emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false });
}

/**
 * Send the order to the given sockets, or to every socket in the campaign,
 * each as they may see it. The combatants' tokens are read as they are now,
 * so a name, picture or hit points the DM changes follow the token, and a
 * player's copy goes through the same role filter as the map itself: a hidden
 * token's entry, one out of their sight (shownTokens.ts), one on a map the
 * campaign is not showing, and hit points behind a bar the DM keeps off,
 * never reach them. On a map with fog they are told of a spell's area only the
 * squares they know. The stored state is the DM's view and is not changed.
 */

export async function sendInitiativeState(io: Server, campaignId: string, only?: Recipient[]): Promise<void> {
  sending.set(campaignId, (sending.get(campaignId) ?? 0) + 1);
  try {
    await sendOrder(io, campaignId, only);
  } finally {
    const left = sending.get(campaignId)! - 1;
    if (left > 0) sending.set(campaignId, left);
    else sending.delete(campaignId);
  }
}

async function sendOrder(io: Server, campaignId: string, only?: Recipient[]): Promise<void> {
  const state = getCombatState(campaignId);
  const version = getVersion(campaignId);
  // A send to everyone is numbered; a reply to one socket takes the number
  // of the last send to everyone.
  const sendNumber = only ? latestSend(campaignId) : startSend(campaignId);
  // A change that lands while this send is still reading starts its own
  // send with the newer state or tokens; this one would arrive after it and
  // show the older, so it is dropped instead. Checked before every emit.
  const overtaken = () => getVersion(campaignId) !== version || latestSend(campaignId) !== sendNumber;
  const recipients: Recipient[] = only ?? (await campaignSockets(io, campaignId)).map((s) => s as unknown as Recipient);
  if (recipients.length === 0 || overtaken()) return;

  // Nothing in the order means nothing to look up: every client asks for
  // the state when it opens a campaign, and a reply that costs several
  // queries for an empty list was the most expensive request a member could
  // repeat.
  if (state.combatants.length === 0) {
    const nothing = new Map<string, CombatantSource>();
    for (const r of stillInCampaign(recipients, campaignId)) {
      r.emit('initiative.state', projectCombatState(state, nothing, r.role === 'DM'));
      noteListed(r, []);
    }
    return;
  }

  const mapIds = [...new Set(state.combatants.map((c) => c.mapId))];
  const [maps, campaign] = await Promise.all([
    prisma.map.findMany({ where: { id: { in: mapIds }, campaignId }, select: SHOWN_COLUMNS }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
  ]);
  const tokens = maps.flatMap((m) => readTokens(m.tokens));
  // A player is sent the map the campaign is showing and no other, so the
  // order names for them only what stands on it. A combatant on a prepared
  // map, added there or moved there mid-fight, stays the DM's.
  const table = maps.find((m) => m.id === campaign?.currentMapId);
  const shown = table ? await shownTo(campaignId, table, recipients) : new Map<string, Shown>();
  if (overtaken()) return;
  // The spell areas on that map, where fog keeps some of their squares from players.
  const zones = state.zones ?? [];
  const fogged = zones.length > 0 && campaign?.currentMapId
    ? await prisma.map.findFirst({
        where: { id: campaign.currentMapId, campaignId, fogEnabled: true },
        select: { width: true, height: true, fogEnabled: true, fogData: true, feetPerSquare: true, diagonalRule: true },
      })
    : null;
  if (overtaken()) return;
  const byId = (list: CombatantSource[]) => new Map(list.map((t) => [t.id, t]));

  const forDM = byId(tokens);
  for (const r of stillInCampaign(recipients, campaignId)) {
    if (r.role === 'DM') {
      r.emit('initiative.state', projectCombatState(state, forDM, true));
      continue;
    }
    if (!r.userId) continue;
    const theirs = shown.get(viewerKey(r));
    const forRole = theirs?.forRole ?? [];
    const listed = table && theirs ? tokensForOrder(table, theirs) : [];
    const sent = projectCombatState(state, byId(listed), false, new Set(forRole.map(({ id }) => id)));
    const viewer = viewerIdFor(r.role, r.userId);
    const known = fogged && knownSquares(fogged, forRole, viewer);
    if (known) {
      const board = { feetPerSquare: fogged.feetPerSquare, diagonalRule: fogged.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const) };
      sent.zones = zonesKnown(sent.zones, known, forRole, viewer, fogged, board);
    }
    r.emit('initiative.state', sent);
    noteListed(r, sent.combatants);
  }
}

/** Whom the order last sent to each connection named, so that a change of sight that names the same is not sent. */
const listedTo = new Map<string, string>();
const listing = (combatants: ReadonlyArray<{ tokenId: string }>): string => combatants.map(({ tokenId }) => tokenId).join();
function noteListed(r: Recipient, combatants: ReadonlyArray<{ tokenId: string }>): void {
  if (r.id) listedTo.set(r.id, listing(combatants));
}
/** A connection is gone. */
export const forgetListed = (socketId: string): boolean => listedTo.delete(socketId);

/** The sends to everyone under way in each campaign: one may be about to send what it read before a creature moved. */
const sending = new Map<string, number>();

/**
 * The players' sight of the table's map has changed: a creature walked, a
 * door opened, the fog or a light changed. The order is sent again when it
 * would now name other creatures to one of them, and only then. `map` is the
 * map as it now is; what each player is sent of it was just worked out to
 * tell them of the change, and is not worked out again (shownTokens.ts).
 */
export async function orderFollowsSight(io: Server, campaignId: string, map: ShownRow, plane?: ReadonlyMap<string, boolean>): Promise<void> {
  const { combatants } = getCombatState(campaignId);
  if (combatants.length === 0) return;
  await bestEffort('the turn order after a change of sight', async () => {
    const players = (await campaignSockets(io, campaignId)).map((s) => s as unknown as Recipient).filter((r) => r.role !== 'DM' && r.userId);
    const shown = await shownTo(campaignId, map, players, plane);
    const stale = players.some((r) => {
      const held = r.id === undefined ? undefined : listedTo.get(r.id);
      const theirs = shown.get(viewerKey(r));
      if (held === undefined || !theirs) return false;
      const ids = new Set(tokensForOrder(map, theirs).map(({ id }) => id));
      return listing(combatants.filter(({ tokenId }) => ids.has(tokenId))) !== held;
    });
    if (stale || sending.has(campaignId)) await sendInitiativeState(io, campaignId);
  });
}

/**
 * Send the order again after something changed, and never let that fail the
 * change: the state or the token is already saved by the time this runs, so
 * a database blip here used to tell the DM "Failed to add to initiative"
 * for an addition that had been made, and a retry was refused as a
 * duplicate. The next change, or a client's request on reconnect, catches
 * everyone up.
 */
export async function resendInitiativeState(io: Server, campaignId: string): Promise<void> {
  try {
    await sendInitiativeState(io, campaignId);
  } catch (error) {
    logger.warn('initiative.state fan-out failed; the change stands', { err: error, campaignId });
  }
}

/**
 * Send the order again when a spell area lies on this map: on a map with fog
 * a player is told only of the squares of it they know, and those changed.
 */
export async function resendZonesOn(io: Server, campaignId: string, mapId: string): Promise<void> {
  if ((getCombatState(campaignId).zones ?? []).some((zone) => zone.mapId === mapId)) await resendInitiativeState(io, campaignId);
}

/**
 * The same from a REST route, which has no socket server in hand. A member's
 * copy of the order depends on their plane, their role and each token, so
 * the routes that change any of those call this. Skipped while nothing is in
 * the order, unless told otherwise (a deletion that emptied it still has to
 * be sent).
 */
export async function resendInitiative(campaignId: string, options: { evenWhenEmpty?: boolean } = {}): Promise<void> {
  await ensureFight(campaignId).catch((error: unknown) => logger.warn('The kept fight could not be read', { err: error, campaignId }));
  if (!options.evenWhenEmpty && getCombatState(campaignId).combatants.length === 0) return;
  let io: Server;
  try {
    io = getSocketInstance();
  } catch {
    return;
  }
  await resendInitiativeState(io, campaignId);
}

/**
 * Store a token's initiative on its map, in the list as it is under the map's
 * lock like every other write to a map's tokens. A token no longer on the
 * map is left alone, and the answer is false.
 */
async function setTokenInitiative(mapId: string, tokenId: string, value: number | null): Promise<boolean> {
  return withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } });
    const tokens = readTokens(fresh.tokens);
    const index = tokens.findIndex((t) => t.id === tokenId);
    if (index === -1) return false;
    tokens[index] = { ...tokens[index], initiative: value };
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return true;
  });
}

/**
 * Whether every member who is not a DM is sent `token`, online or not: it
 * stands on the map the table is showing, and each of them is told of it in
 * the order (visible, on their plane, in their sight or of the party). A roll for a token some player is
 * not sent is stored and sent as a secret roll.
 */
async function sentToEveryPlayer(campaignId: string, token: ReturnType<typeof readTokens>[number], mapId: string): Promise<boolean> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'DM' } }, select: { userId: true, role: true } });
  return members.every(await namedTo(campaignId, token, mapId, members));
}

/**
 * Take off their tokens the conditions whose time is up: a condition an
 * action gave "until the start of the ogre's next turn" ends as that turn
 * starts. Each map the fight is on is changed under its lock and sent again.
 */
async function takeOffEndedConditions(
  io: Server,
  campaignId: string,
  state: { combatants: ReadonlyArray<{ tokenId: string; mapId: string }> },
  ended: ReadonlyArray<{ tokenId: string; condition: string }>
): Promise<void> {
  if (ended.length === 0) return;
  const byMap = new Map<string, Array<{ tokenId: string; condition: string }>>();
  for (const entry of ended) {
    const mapId = state.combatants.find((c) => c.tokenId === entry.tokenId)?.mapId;
    if (mapId) byMap.set(mapId, [...(byMap.get(mapId) ?? []), entry]);
  }
  for (const [mapId, entries] of byMap) {
    await bestEffort('conditions whose time is up', async () => {
      const updated = await withMapsLocked([mapId], async (tx) => {
        const fresh = await tx.map.findUnique({ where: { id: mapId } });
        if (!fresh) return null;
        const list = readTokens(fresh.tokens);
        let changed = false;
        for (const { tokenId, condition } of entries) {
          const token = list.find((t) => t.id === tokenId);
          const kept = (token?.conditions ?? []).filter((name) => name.toLowerCase() !== condition.toLowerCase());
          if (token && kept.length !== (token.conditions ?? []).length) {
            token.conditions = kept;
            changed = true;
          }
        }
        return changed ? tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } }) : null;
      });
      if (updated) await broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]);
    });
  }
}

/**
 * The campaigns whose turn is passing: the hooks of the turn's end and the next one's start run first, and one may
 * wait up to 30 s on a prompt (a zone's save offering Indomitable, Self-Restoration). A second Next or End Turn
 * sent meanwhile is refused, so the hooks do not run twice for the same turn.
 */
const passing = new Set<string>();

/** Run `pass` unless a turn of the campaign is already passing; false when one is. */
async function passTurnOnce(campaignId: string, pass: () => Promise<void>): Promise<boolean> {
  if (passing.has(campaignId)) return false;
  passing.add(campaignId);
  try {
    await pass();
  } finally {
    passing.delete(campaignId);
    passingTurns.delete(campaignId);
    noteFight(campaignId);
  }
  return true;
}

/** Note how far the passing turn is, so that a server that ends meanwhile can go on from there. */
function notePassing(campaignId: string, entry: Omit<PassingTurn, 'done'>, from: number): HookProgress {
  const at = (done: number) => {
    passingTurns.set(campaignId, { ...entry, done });
    noteFight(campaignId);
  };
  at(from);
  return { from, done: at };
}

/**
 * The creatures in the order that are dead, whose turns are passed over: by
 * the D&D rules a monster dies at 0 Hit Points and a character at three
 * failed death saves. Not a dying character, who rolls death saves on its
 * turns, nor a token with no Hit Points kept.
 */
async function deadInOrder(campaignId: string): Promise<Set<string>> {
  const { combatants } = getCombatState(campaignId);
  const maps = await prisma.map.findMany({
    where: { campaignId, campaign: { gameSystem: 'DND_5E' }, id: { in: [...new Set(combatants.map((c) => c.mapId))] } },
    select: { tokens: true },
  });
  const inOrder = new Set(combatants.map((c) => c.tokenId));
  return deadAmong(campaignId, maps.flatMap((map) => readTokens(map.tokens)).filter((token) => inOrder.has(token.id)));
}

/** The rest of a turn's start: the conditions whose time is up come off, then the start hooks from where they were. */
async function startTurn(io: Server, socket: AuthenticatedSocket, campaignId: string, start: PassingTurn): Promise<void> {
  const progress = notePassing(campaignId, start, start.done);
  await takeOffEndedConditions(io, campaignId, getCombatState(campaignId), start.ended);
  await runTurnStart(io, socket, campaignId, start.tokenId, progress);
}

/**
 * End the acting combatant's turn and start the next one's: what the rules
 * make happen as it ends (a repeated save), the turn passed on past the dead,
 * and what happens as the next starts. `only` names whose turn is ended: it
 * is left alone when another's has come meanwhile. False when a turn of the
 * campaign is already passing.
 */
async function passTurn(io: Server, socket: AuthenticatedSocket, campaignId: string, only?: string): Promise<boolean> {
  return passTurnOnce(campaignId, async () => {
    const before = getCombatState(campaignId);
    if (before.currentTokenId) {
      const cut = passingTurns.get(campaignId);
      const from = cut?.phase === 'end' && cut.tokenId === before.currentTokenId && cut.round === before.round ? cut.done : 0;
      const ending = { phase: 'end' as const, tokenId: before.currentTokenId, round: before.round, ended: [] };
      await runTurnEnd(io, socket, campaignId, before.currentTokenId, notePassing(campaignId, ending, from));
    }
    const dead = await deadInOrder(campaignId);
    const state = getCombatState(campaignId);
    if (!state.active || state.combatants.length === 0 || (only !== undefined && state.currentTokenId !== only)) return;
    const marksBefore = state.marks;
    const { resumed } = passTurnOn(state, dead);
    setCombatState(campaignId, state);
    const start: PassingTurn = {
      phase: 'start',
      tokenId: state.currentTokenId!,
      round: state.round,
      done: 0,
      ended: endedConditions(marksBefore, getCombatState(campaignId).marks),
    };
    // A turn that goes on after a skipped creature's has started already.
    if (resumed) await takeOffEndedConditions(io, campaignId, state, start.ended);
    else await startTurn(io, socket, campaignId, start);
    await resendInitiativeState(io, campaignId);
    logger.debug('the turn passed', { round: state.round, current: state.currentTokenId, campaignId });
  });
}

/** After a restart, once the DM is back: a turn whose start was cut short has the rest of it. */
export async function finishTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string): Promise<void> {
  const cut = passingTurns.get(campaignId);
  if (cut?.phase !== 'start' || passing.has(campaignId)) return;
  await passTurnOnce(campaignId, async () => {
    const state = getCombatState(campaignId);
    if (!state.active || state.currentTokenId !== cut.tokenId || state.round !== cut.round) return;
    await startTurn(io, socket, campaignId, cut);
    await resendInitiativeState(io, campaignId);
  });
}

export function registerInitiativeHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** Send the order to every member, each as they may see it, after a change. */
  async function broadcastInitiativeState(campaignId: string) {
    await resendInitiativeState(io, campaignId);
  }

  /**
   * INITIATIVE.ADD — DM adds a token to the combatant list.
   */
  socket.on('initiative.add', async (data: { tokenId: string; mapId: string }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.add')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return; }

      const { tokenId, mapId } = data;
      if (!tokenId || !mapId) { socket.emit('error', { message: 'tokenId and mapId required' }); return; }

      const map = await prisma.map.findUnique({ where: { id: mapId } });
      if (!map || map.campaignId !== socket.campaignId) { socket.emit('error', { message: 'Map not found' }); return; }

      const tokens = readTokens(map.tokens);
      const token = tokens.find((t) => t.id === tokenId);
      if (!token) { socket.emit('error', { message: 'Token not found' }); return; }

      const state = getCombatState(socket.campaignId);

      // Idempotent — don't add duplicates
      if (state.combatants.some((c) => c.tokenId === tokenId)) {
        socket.emit('error', { message: 'Token is already in initiative' });
        return;
      }

      const entry: CombatantEntry = {
        tokenId,
        mapId,
        name: token.name,
        imageUrl: token.imageUrl || '',
        // Always null, never `token.initiative`.
        //
        // A rolled value is persisted onto the map token, and ending combat
        // clears only the in-memory order — so the number outlives the fight it
        // was rolled for. Seeding from it meant a token joining a *new* fight
        // arrived carrying its result from the last one, already placed in the
        // order before anyone had rolled.
        //
        // Joining the order and having a place in it are separate steps: a
        // combatant sorts to the bottom as "—" until something rolls for it.
        initiative: null,
        hp: token.hp ?? null,
        type: token.type ?? 'npc',
        disposition: token.disposition ?? null,
      };

      state.combatants = sortCombatants([...state.combatants, entry]);
      setCombatState(socket.campaignId, state);
      await broadcastInitiativeState(socket.campaignId);
      logger.debug('initiative.add', { name: token.name, campaignId: socket.campaignId });
    } catch (error) {
      logger.error('initiative.add failed', { err: error });
      socket.emit('error', { message: 'Failed to add to initiative' });
    }
  });

  /**
   * INITIATIVE.REMOVE — DM removes a token from the combatant list.
   */
  socket.on('initiative.remove', async (data: { tokenId: string }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.remove')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return; }

      const { tokenId } = data;
      if (!tokenId) { socket.emit('error', { message: 'tokenId required' }); return; }

      // The turn passes on, and an emptied order ends the fight, as when a
      // combatant's token is deleted (withoutCombatants).
      const next = withoutCombatants(getCombatState(socket.campaignId), (c) => c.tokenId === tokenId);
      if (next) setCombatState(socket.campaignId, next);
      await broadcastInitiativeState(socket.campaignId);
    } catch (error) {
      logger.error('initiative.remove failed', { err: error });
      socket.emit('error', { message: 'Failed to remove from initiative' });
    }
  });

  /**
   * INITIATIVE.SET — DM manually sets a token's initiative value.
   */
  socket.on('initiative.set', async (data: { tokenId: string; mapId: string; value: number | null }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.set')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return; }

      const { tokenId, mapId, value } = data;
      if (!tokenId || !mapId) { socket.emit('error', { message: 'tokenId and mapId required' }); return; }
      if (value !== null && typeof value !== 'number') { socket.emit('error', { message: 'value must be a number or null' }); return; }

      // Persist to DB token record
      const map = await prisma.map.findUnique({ where: { id: mapId } });
      if (!map || map.campaignId !== socket.campaignId) { socket.emit('error', { message: 'Map not found' }); return; }

      await setTokenInitiative(mapId, tokenId, value);

      // Update in-memory combat state
      const state = getCombatState(socket.campaignId);
      const combatantIndex = state.combatants.findIndex((c) => c.tokenId === tokenId);
      if (combatantIndex !== -1) {
        state.combatants[combatantIndex].initiative = value;
        state.combatants = sortCombatants(state.combatants);
        setCombatState(socket.campaignId, state);
      }

      await broadcastInitiativeState(socket.campaignId);
      // A number set by hand can be the last one an Alert swap waits for.
      const { campaignId } = socket;
      await bestEffort('Alert after initiative.set', () => waitingSwaps(io, campaignId));
      logger.debug('initiative.set', { tokenId, value, campaignId: socket.campaignId });
    } catch (error) {
      logger.error('initiative.set failed', { err: error });
      socket.emit('error', { message: 'Failed to set initiative value' });
    }
  });

  /**
   * INITIATIVE.ROLL — roll initiative for a token using a dice expression.
   *
   * The DM may roll for anything on the map. A player may roll only for a token
   * they control, and only once the DM has put that token into the initiative
   * order — rolling is how you take your turn in a fight you are already part
   * of, not a way to insert yourself into one. Everything else about initiative
   * (who is in it, the order, whose turn it is) stays DM-only.
   *
   * This check is the real boundary: the tracker and the map menu only decide
   * whether to *offer* the control, and neither is trustworthy on its own.
   */
  socket.on('initiative.roll', async (data: { tokenId: string; mapId: string; expression?: unknown; characterName?: string }) => {
    // `characterName` is what older clients sent along; the server names the token itself now.
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      // The DM rolls for a whole encounter, so the DM's rolls have a ceiling
      // of their own. Everyone else's is a dice roll: it writes the map, tells
      // the table and re-sends the order, and is counted against the dice
      // ceiling before anything is checked, as dice.roll is, so a flood of
      // rolls that would be refused is held to it too.
      if (!withinCeiling(socket, socket.role === 'DM' ? 'initiative.roll' : 'dice.roll')) return;

      // A spectator may not roll, as with dice.roll, and is told so before
      // anything is read. The token check below refuses one too, for a role
      // that changes while this handler waits on the database.
      if (!canRollDice(socket.role)) {
        socket.emit('error', { message: 'Spectators cannot roll initiative' });
        return;
      }

      const { tokenId, mapId, expression } = data;
      if (!tokenId || !mapId) { socket.emit('error', { message: 'tokenId and mapId required' }); return; }
      if (expression !== undefined && typeof expression !== 'string') {
        socket.emit('error', { message: 'Invalid expression: it must be text, like 1d20+2' });
        return;
      }

      // `expression` is now only a fallback for combatants the server cannot
      // work initiative out for itself — see the resolution below. Validate it
      // when one is sent, since it still reaches the dice roller in that case.
      if (expression !== undefined) {
        try { parseDiceExpression(expression); } catch (err) {
          if (err instanceof DiceParserError) { socket.emit('error', { message: `Invalid expression: ${err.message}` }); return; }
          throw err;
        }
      }

      // Fetch token name from DB for logging, with the campaign's current map:
      // a prepared map is the DM's until they switch to it (canReadMap).
      const map = await prisma.map.findUnique({ where: { id: mapId }, include: { campaign: { select: { currentMapId: true } } } });
      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        socket.emit('error', { message: 'Map not found' });
        return;
      }

      const tokens = readTokens(map.tokens);
      const tokenIndex = tokens.findIndex((t) => t.id === tokenId);
      if (tokenIndex === -1) { socket.emit('error', { message: 'Token not found' }); return; }

      const token = tokens[tokenIndex];
      const state = getCombatState(socket.campaignId);
      const existingIndex = state.combatants.findIndex((c) => c.tokenId === tokenId);

      // Authorize. `controlledBy` is the same ownership field that decides who
      // may move a token (see handlers/tokens.ts), so a player can roll for
      // exactly the tokens they can already move.
      if (socket.role !== 'DM') {
        // The same predicate that decides who may move the token: a spectator
        // never, even one `controlledBy` still names from before a demotion.
        if (!canControlToken(socket.role, token.controlledBy, socket.userId)) {
          socket.emit('error', {
            message: socket.role === 'SPECTATOR'
              ? 'Spectators cannot roll initiative'
              : 'You can only roll initiative for your own token',
          });
          return;
        }
        if (existingIndex === -1) {
          socket.emit('error', { message: 'That token is not in the initiative order yet' });
          return;
        }
        // Initiative is rolled to establish the order, not to renegotiate it
        // mid-fight. Re-rolling re-sorts the combatants, and the turn pointer
        // walks the list by position — so a player who rolls their way above the
        // current combatant ends the round early and skips whoever was between
        // them. It would also be spammable until a good number came up. A DM can
        // still re-roll anyone, which is the case where it is a deliberate call.
        if (state.active) {
          socket.emit('error', { message: 'Combat has started — ask your DM to change your initiative' });
          return;
        }
        // Once each time the token joins the order, recorded now so a second
        // roll sent at the same moment is refused too.
        if (playerHasRolled(socket.campaignId, tokenId)) {
          socket.emit('error', { message: 'You have rolled initiative for this fight already. Ask your DM to change it.' });
          return;
        }
        markPlayerRolled(socket.campaignId, tokenId);
      }

      // Work out what initiative actually means for this combatant.
      //
      // The server decides, not the client. It has to: this is the only side
      // holding the character sheet, and Call of Cthulhu has no initiative roll
      // at all — combatants are ranked by Dexterity — which a client-supplied
      // dice expression cannot express. Deciding here also means the tracker's
      // die and the map menu produce the same number by construction rather
      // than by both remembering to compute it the same way.
      let resolution = null as ReturnType<typeof resolveCharacterInitiative>;
      if (token.characterId) {
        // Only a character of this campaign. Character ids are visible to
        // every member of any shared campaign, and anyone can be the DM of a
        // campaign they create, so a token bound to someone else's character
        // must not read that sheet.
        const character = await prisma.character.findFirst({
          where: { id: token.characterId, campaignId: socket.campaignId },
          select: { gameSystem: true, data: true },
        });
        if (character) {
          resolution = resolveCharacterInitiative(character.gameSystem, character.data);
        }
      }
      if (!resolution && token.statBlock) {
        const campaign = await prisma.campaign.findUnique({
          where: { id: socket.campaignId },
          select: { gameSystem: true },
        });
        resolution = resolveStatBlockInitiative(campaign?.gameSystem ?? null, token.statBlock);
      }

      // Nothing system-specific applies (a flexible sheet, a bare NPC token).
      //
      // A client-supplied expression is honoured only for the DM, who can set
      // any initiative value by hand anyway so gains nothing by lying. A player
      // always gets the default: they may control a token with no sheet and no
      // stat block (a DM can assign one to them), and without this they could
      // send `1d20+9999` and hand themselves the top of the order.
      const fallbackExpression =
        socket.role === 'DM' && expression ? expression : DEFAULT_INITIATIVE_EXPRESSION;

      let rolledValue: number;
      let rollResult: ReturnType<typeof rollDice> | null = null;
      let usedExpression = '';

      if (resolution && resolution.kind === 'fixed') {
        // No dice. The value *is* the answer.
        rolledValue = resolution.value;
      } else {
        usedExpression = resolution ? resolution.expression : fallbackExpression;
        try {
          parseDiceExpression(usedExpression);
        } catch {
          // A derived expression that will not parse is a bug on our side, not
          // the caller's — fall back rather than failing the player's roll.
          logger.warn('initiative.roll derived an unparseable expression', {
            usedExpression, campaignId: socket.campaignId,
          });
          usedExpression = DEFAULT_INITIATIVE_EXPRESSION;
        }
        rollResult = rollDice(usedExpression);
        rolledValue = rollResult.total;
      }

      // Persist to token, in the list as it is under the map's lock: the
      // copy fetched before the character lookups above is stale by now. A
      // token deleted meanwhile is not rolled for at all: the DM's roll used
      // to add it to the order anyway.
      if (!(await setTokenInitiative(mapId, tokenId, rolledValue))) {
        if (socket.role !== 'DM') markPlayerRolled(socket.campaignId, tokenId, false);
        socket.emit('error', { message: 'Token not found' });
        return;
      }

      // Superior Inspiration: a Bard of level 18 or more that rolls Initiative
      // regains uses of Bardic Inspiration until it has two.
      const bardId = token.characterId;
      if (bardId && rollResult) await bestEffort('Superior Inspiration', () => regainOnInitiative(socket.campaignId!, bardId));

      // Update in-memory state — add to combatants if not already present.
      // Only for a DM, and only a token that was not in the order when the
      // roll began: a player's roll is rejected above unless the token is
      // already a combatant, and a combatant that has left the order since
      // stays out.
      //
      // The order as it is now, not the copy read before the awaits above:
      // a concurrent roll re-sorts it, a remove shortens it, and the DM may
      // have ended the fight, which writing the old copy back would undo.
      const current = getCombatState(socket.campaignId);
      const combatantIndex = current.combatants.findIndex((c) => c.tokenId === tokenId);
      if (combatantIndex !== -1) {
        current.combatants[combatantIndex].initiative = rolledValue;
        current.combatants = sortCombatants(current.combatants);
        setCombatState(socket.campaignId, current);
      } else if (socket.role === 'DM' && existingIndex === -1) {
        // The DM's roll adds a token that was not in the order when the roll
        // began. One that was, and is gone now, was removed meanwhile (or
        // the fight ended), and stays out.
        current.combatants.push({
          tokenId,
          mapId,
          name: token.name,
          imageUrl: token.imageUrl || '',
          initiative: rolledValue,
          hp: token.hp ?? null,
          type: token.type ?? 'npc',
          disposition: token.disposition ?? null,
        });
        current.combatants = sortCombatants(current.combatants);
        setCombatState(socket.campaignId, current);
      }

      // Store the roll in the dice history and announce it, but only when dice
      // were actually thrown. A Call of Cthulhu investigator's initiative is
      // simply their Dexterity, and a dice-log entry claiming otherwise would
      // be a lie. The value still reaches everyone through the initiative
      // broadcast below.
      const campaignId = socket.campaignId;
      const roll = rollResult;
      // The roll is stored and ordered by now: a failure to write its dice
      // log entry is logged, and the new order below still goes out.
      if (roll) await bestEffort('initiative.roll dice log', async () => {
        const user = await prisma.user.findUnique({ where: { id: socket.userId }, select: { displayName: true } });
        // The server names the token; a name the client sends is not used.
        // An obscured token is stored and sent under the placeholder, except
        // to the player who rolled for it, who knows it.
        const publicName = token.obscured === true ? 'Unknown creature' : token.name;
        // A token some player is not sent makes a secret roll: the roller
        // and the DM see it, in the history too.
        const secret = !(await sentToEveryPlayer(campaignId, token, mapId));
        const stored = await prisma.diceRoll.create({
          data: {
            campaignId,
            userId: socket.userId!,
            expression: usedExpression,
            result: rolledValue,
            breakdown: toJson(roll),
            characterName: publicName,
            purpose: `${publicName} Initiative`,
            secret,
          },
        });
        const rollData = {
          id: stored.id,
          userId: socket.userId,
          userName: user?.displayName ?? 'DM',
          characterName: publicName,
          expression: usedExpression,
          result: rolledValue,
          breakdown: roll,
          purpose: `${publicName} Initiative`,
          timestamp: stored.rolledAt.toISOString(),
          secret,
        };
        const named = { ...rollData, characterName: token.name, purpose: `${token.name} Initiative` };
        const recipients = await recipientsSentToken(io, campaignId, token, mapId);
        for (const r of recipients) {
          const isRoller = r.userId === socket.userId;
          if (secret && !isRoller && r.role !== 'DM') continue;
          if (secret && !isRoller) {
            r.emit('dice.rolled.secret', { ...rollData, originalRoller: socket.userId, isAuditView: true });
          } else {
            r.emit('dice.rolled', isRoller ? named : rollData);
          }
        }
      });

      await broadcastInitiativeState(campaignId);
      // Uncanny Metabolism, Persistent Rage and the like: asked with the order already out.
      if (roll) await bestEffort('features at Initiative', () => featuresAtInitiative(io, campaignId, token));
      logger.debug('initiative.roll', {
        rolled: !!rollResult, result: rolledValue, name: token.name, campaignId: socket.campaignId,
      });
    } catch (error) {
      logger.error('initiative.roll failed', { err: error });
      socket.emit('error', { message: 'Failed to roll initiative' });
    }
  });

  /**
   * INITIATIVE.REORDER — DM drags combatants into a custom order.
   */
  socket.on('initiative.reorder', async (data: { orderedTokenIds: string[] }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.reorder')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can reorder initiative' }); return; }

      const { orderedTokenIds } = data;
      if (!Array.isArray(orderedTokenIds)) { socket.emit('error', { message: 'orderedTokenIds must be an array' }); return; }

      const state = getCombatState(socket.campaignId);
      const combatantMap = new Map(state.combatants.map((c) => [c.tokenId, c]));
      const reordered: CombatantEntry[] = [];
      for (const id of orderedTokenIds) {
        const c = combatantMap.get(id);
        if (c) reordered.push(c);
      }
      // Keep any combatants not in the orderedTokenIds at the end
      for (const c of state.combatants) {
        if (!reordered.includes(c)) reordered.push(c);
      }
      state.combatants = reordered;
      setCombatState(socket.campaignId, state);
      await broadcastInitiativeState(socket.campaignId);
    } catch (error) {
      logger.error('initiative.reorder failed', { err: error });
      socket.emit('error', { message: 'Failed to reorder initiative' });
    }
  });

  /**
   * INITIATIVE.START — DM begins combat (round 1, first combatant active).
   */
  socket.on('initiative.start', async () => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.start')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can start combat' }); return; }

      const state = getCombatState(socket.campaignId);
      if (state.combatants.length === 0) { socket.emit('error', { message: 'Add combatants before starting combat' }); return; }

      const dead = await deadInOrder(socket.campaignId);
      state.active = true;
      state.round = 1;
      state.currentTokenId = (state.combatants.find((c) => !dead.has(c.tokenId)) ?? state.combatants[0]).tokenId;
      state.turn = freshTurn();
      state.reactionsSpent = [];
      state.dodging = [];
      state.opportunities = [];
      state.marks = [];
      setCombatState(socket.campaignId, state);
      // The spells kept on the tokens go on in the fight: concentration, Bless and its kind.
      await carryIntoFight(io, socket.campaignId);
      await broadcastInitiativeState(socket.campaignId);
      logger.info('initiative.start', { campaignId: socket.campaignId, first: state.combatants[0].name });
    } catch (error) {
      logger.error('initiative.start failed', { err: error });
      socket.emit('error', { message: 'Failed to start combat' });
    }
  });

  /**
   * INITIATIVE.NEXT — DM advances to the next combatant, past the dead of a D&D campaign (a monster at 0 Hit Points, a character with three failed death saves) (the DM's `initiative.state` names them in `skipped`). With `{ backTo: tokenId }` one just passed over has its turn after all, and the turn it interrupts goes on afterwards. Refused (`error`: `The turn is still passing`) while an earlier Next or End Turn is still running the end and start of the turn, such as a zone's save waiting on a prompt.
   */
  socket.on('initiative.next', async (data?: unknown) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.next')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can advance the turn' }); return; }
      const parsed = InitiativeNextSchema.safeParse(data ?? {});
      if (!parsed.success) { socket.emit('error', { message: parsed.error.issues[0]?.message ?? 'Invalid request' }); return; }
      const { backTo } = parsed.data;

      const current = getCombatState(socket.campaignId);
      if (!current.active || current.combatants.length === 0) { socket.emit('error', { message: 'Combat is not active' }); return; }

      const campaignId = socket.campaignId;
      if (backTo === undefined) {
        if (!(await passTurn(io, socket, campaignId))) socket.emit('error', { message: 'The turn is still passing' });
        return;
      }
      let given = false;
      const passed = await passTurnOnce(campaignId, async () => {
        const state = getCombatState(campaignId);
        given = stepBackTo(state, backTo);
        if (!given) return;
        setCombatState(campaignId, state);
        await startTurn(io, socket, campaignId, { phase: 'start', tokenId: backTo, round: state.round, done: 0, ended: [] });
        await broadcastInitiativeState(campaignId);
      });
      if (!passed) socket.emit('error', { message: 'The turn is still passing' });
      else if (!given) socket.emit('error', { message: 'That creature was not just skipped' });
    } catch (error) {
      logger.error('initiative.next failed', { err: error });
      socket.emit('error', { message: 'Failed to advance initiative' });
    }
  });

  /**
   * INITIATIVE.END — DM ends combat and clears all state.
   */
  socket.on('initiative.end', async () => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'initiative.end')) return;
      if (socket.role !== 'DM') { socket.emit('error', { message: 'Only the DM can end combat' }); return; }

      // The spells still going last out their time on the tokens.
      await carryOutOfFight(io, socket.campaignId);
      clearCombatState(socket.campaignId);
      await broadcastInitiativeState(socket.campaignId);
      logger.info('initiative.end', { campaignId: socket.campaignId });
    } catch (error) {
      logger.error('initiative.end failed', { err: error });
      socket.emit('error', { message: 'Failed to end combat' });
    }
  });

  /**
   * Whether this socket may act for a combatant: the DM for any, a player
   * for a token they control on the map the campaign is showing, by the same
   * rule that decides who may move it.
   */
  async function mayActFor(tokenId: string): Promise<boolean> {
    if (socket.role === 'DM') return true;
    if (!socket.campaignId) return false;
    const entry = getCombatState(socket.campaignId).combatants.find((c) => c.tokenId === tokenId);
    if (!entry) return false;
    const map = await prisma.map.findUnique({
      where: { id: entry.mapId },
      select: { campaignId: true, tokens: true, campaign: { select: { currentMapId: true } } },
    });
    if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, entry.mapId, map.campaign.currentMapId)) return false;
    const token = readTokens(map.tokens).find((t) => t.id === tokenId);
    return Boolean(token) && canControlToken(socket.role, token!.controlledBy, socket.userId);
  }

  /**
   * TURN.UPDATE — Record what the acting combatant has spent of its turn (movement in feet, Dash, its action, its bonus action), or whether a combatant's reaction is spent. Taking Dodge as the action makes the combatant dodge until its next turn starts: attack rolls against it have Disadvantage and its Dexterity saving throws Advantage. The DM, or the player who controls that token.
   */
  socket.on('turn.update', async (data: unknown) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'turn.update')) return;
      const parsed = TurnUpdateSchema.safeParse(data);
      if (!parsed.success) { socket.emit('error', { message: parsed.error.issues[0]?.message ?? 'Invalid turn update' }); return; }
      const { reaction, ...spent } = parsed.data;

      const before = getCombatState(socket.campaignId);
      if (!someoneActing(before)) { socket.emit('error', { message: 'Combat is not active' }); return; }
      const turnChanges = Object.keys(spent).length > 0;
      if (turnChanges && !(await mayActFor(before.currentTokenId!))) {
        socket.emit('error', { message: 'You can only change the turn of your own token' });
        return;
      }
      if (reaction && !(await mayActFor(reaction.tokenId))) {
        socket.emit('error', { message: 'You can only change the reaction of your own token' });
        return;
      }

      // Read again after the awaits above: the turn may have passed on.
      const state = getCombatState(socket.campaignId);
      if (!someoneActing(state) || state.currentTokenId !== before.currentTokenId) return;
      if (turnChanges) {
        const turn = { ...(state.turn ?? freshTurn()), ...spent };
        // Attacks are those of the Attack action: another action, or none, has made none.
        if (spent.action !== undefined && spent.action !== 'Attack' && spent.attacks === undefined) turn.attacks = 0;
        state.turn = turn;
        // Taking the Dodge action is what makes a creature dodge; taking it back undoes it.
        if (spent.action !== undefined) {
          const others = state.dodging.filter((tokenId) => tokenId !== state.currentTokenId);
          state.dodging = spent.action === 'Dodge' ? [...others, state.currentTokenId!] : others;
        }
      }
      if (reaction && state.combatants.some((c) => c.tokenId === reaction.tokenId)) {
        const others = state.reactionsSpent.filter((tokenId) => tokenId !== reaction.tokenId);
        state.reactionsSpent = reaction.spent ? [...others, reaction.tokenId] : others;
      }
      setCombatState(socket.campaignId, state);
      await broadcastInitiativeState(socket.campaignId);
    } catch (error) {
      logger.error('turn.update failed', { err: error });
      socket.emit('error', { message: 'Failed to update the turn' });
    }
  });

  /**
   * TURN.END — End the named combatant's turn and pass to the next in the order. The DM, or the player who controls that token. Ignored when it is no longer that combatant's turn, or while the turn is already passing.
   */
  socket.on('turn.end', async (data: unknown) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      if (!withinCeiling(socket, 'turn.end')) return;
      const parsed = TurnEndSchema.safeParse(data);
      if (!parsed.success) { socket.emit('error', { message: parsed.error.issues[0]?.message ?? 'Invalid turn end' }); return; }
      const { tokenId } = parsed.data;
      const before = getCombatState(socket.campaignId);
      if (!someoneActing(before)) { socket.emit('error', { message: 'Combat is not active' }); return; }
      if (!(await mayActFor(tokenId))) {
        socket.emit('error', { message: 'You can only end the turn of your own token' });
        return;
      }

      // The turn is named, so an end sent twice, or after the DM has moved
      // on, passes one turn and not two.
      if (!someoneActing(getCombatState(socket.campaignId)) || getCombatState(socket.campaignId).currentTokenId !== tokenId) return;
      const campaignId = socket.campaignId;
      // An end sent while the turn is already passing (its hooks waiting on a prompt) passes nothing more.
      await passTurn(io, socket, campaignId, tokenId);
    } catch (error) {
      logger.error('turn.end failed', { err: error });
      socket.emit('error', { message: 'Failed to end the turn' });
    }
  });

  /**
   * INITIATIVE.REQUEST_STATE — Client requests current state on (re)connect.
   */
  socket.on('initiative.request_state', async () => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'initiative.request_state')) return;
      await sendInitiativeState(io, socket.campaignId, [socket as unknown as Recipient]);
    } catch (error) {
      logger.error('initiative.request_state failed', { err: error });
    }
  });
}
