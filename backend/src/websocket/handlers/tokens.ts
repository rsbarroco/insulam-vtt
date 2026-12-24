// ============================================
// Token movement handlers
// token.move.start / token.move (throttled) / token.move.end
// ============================================

import { Server } from 'socket.io';
import { throttle } from '../../utils/throttle';
import { AuthenticatedSocket } from '../auth';
import { ackFrom, refuseRequest } from '../ack';
import { prisma } from '../../config/database';
import {
  canActOnTokenPlane, getSpiritVisibilityBatch, filterTokensByRole, playerSightOnLitMap, sightKept, tokenForRecipient, viewerIdFor,
} from '../../utils/spirit-layer';
import { clearOfFog, revealedOn } from '../../utils/fogMask';
import { fogEpoch, syncPlayers } from '../playerFog';
import { orderFollowsSight, resendZonesOn } from './initiative';
import { ofTheParty } from '../shownTokens';
import type { Map as MapRow } from '@prisma/client';
import type { WallSegment } from '../../types/walls';
import logger from '../../utils/logger';
import { Token, tokenMoveLimiter, limiterKey, withinCeiling } from '../shared';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked, clampTokenPosition } from '../../utils/mapTokens';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from '../../services/permissions';
import { playerMoveRefusal } from '../../services/playerMoves';
import { bestEffort, campaignSockets, stillInCampaign } from '../utils';
import { offerOpportunityAttacks, zonesAfterMove } from './combat';
import { facingAfterWalk, straightWalk, walkedPath } from '../../figures/tokenWalk';
import type { Facing } from '../../figures/types';

/** How one member is sent a dragged token. */
interface FrameRecipient {
  /** Whether they may see the token where it is put: always, on a map with neither fog nor lighting. */
  sees: (token: Token) => boolean;
  /** The token as they are sent it, with only the fields they may have. */
  shown: (token: Token) => Token;
}

/** Who a drag's frames may reach, and which of them have the token now. */
interface DragAudience {
  recipients: Map<string, FrameRecipient>;
  holding: Set<string>;
  /** Those who had it where it stood, or since the drag began: of a creature outside the party, nobody else is shown it before it is put down. */
  had: Set<string>;
}

/** Why a socket may not move a token, in the words the client already shows. */
const moveRefusal = (role: string | undefined): string =>
  role === 'SPECTATOR' ? 'Spectators cannot move tokens' : 'You do not have permission to move this token';

/**
 * How long a drag's decision of who may see the token is reused, at most,
 * lit map or not. On a lit map the decision includes each player's line of
 * sight, which on a map of a thousand walls takes tens of milliseconds per
 * player token and per light, and every frame is tested against it, so it
 * is worked out again no more often than this.
 */
export const DRAG_DECISION_MS = 1000;

export function registerTokenHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * Who is sent a token's drag frames: the DM's sockets, and the players the
   * map fetch would send the token to where each frame puts it. On a map with
   * fog that means the square is revealed, and on a lit one that their tokens
   * can see that position, so a token carried out of
   * a player's sight stops reaching them, and they are told it has gone, at
   * the frame that takes it out; one carried back is sent to them there. A
   * creature outside the party that stood out of their sight is not sent to
   * them before it is put down: a DM picks one up in the dark and points at
   * its target to attack. Frames arrive up to sixty times a second, so the expensive
   * part (who may have the token at all, and each player's line of sight) is
   * decided once, on the start event or the first frame, and each frame only
   * tests its position against it. The decision is reused until
   * token.move.end clears it, or until the token is hidden, shown or moved to
   * the other plane mid-drag, which changes who may see it and so decides
   * again. Who may see it also turns on each player's plane, their role, the
   * map on screen, and on a lit map the walls, lights and their own tokens,
   * which can change mid-drag without touching the token, so the decision is
   * made again at least every DRAG_DECISION_MS as well.
   */
  const drags = new Map<string, { seenAs: string; epoch: number; at: number; mapId: string; deciding: Promise<DragAudience> }>();
  const seenAs = (token: Pick<Token, 'visible' | 'layer'>) => `${token.visible !== false}|${token.layer}`;
  function dragAudienceFor(mapId: string, token: Token): Promise<DragAudience> {
    const cached = drags.get(token.id);
    const now = Date.now();
    const sameSight = cached !== undefined && cached.seenAs === seenAs(token);
    // A stroke of the fog brush changes who sees where, so it is decided again at once.
    const epoch = fogEpoch(mapId);
    if (sameSight && cached.epoch === epoch && now - cached.at < DRAG_DECISION_MS) return cached.deciding;
    // The promise is cached, not its result, so frames that arrive while the
    // first one is still being decided wait for it instead of deciding again.
    // Decided again for the same drag, who has the token is what the frames
    // so far have left them with; a change of visibility or plane has its own
    // fan-out, so who has it then starts again from where it stands.
    const previous = sameSight ? cached.deciding : null;
    const deciding = decideDragAudience(mapId, token.id).then(async (audience) => {
      const before = previous ? await previous.catch(() => null) : null;
      if (before) {
        audience.holding = before.holding;
        for (const id of before.had) audience.had.add(id);
      }
      return audience;
    });
    drags.set(token.id, { seenAs: seenAs(token), epoch, at: now, mapId, deciding });
    return deciding;
  }
  async function decideDragAudience(mapId: string, tokenId: string): Promise<DragAudience> {
    const audience: DragAudience = { recipients: new Map(), holding: new Set(), had: new Set() };
    const campaignId = socket.campaignId;
    if (!campaignId) return audience;
    const map = await prisma.map.findUnique({
      where: { id: mapId },
      include: { campaign: { select: { currentMapId: true } } },
    });
    if (!map) return audience;
    const tokens = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
    const token = tokens.find((t) => t.id === tokenId);
    if (!token) return audience;
    const members = await campaignSockets(io, campaignId);
    const playerIds = members
      .map((s) => s as unknown as AuthenticatedSocket)
      .filter((a) => a.role !== 'DM' && a.userId)
      .map((a) => a.userId as string);
    const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
    for (const s of stillInCampaign(members, campaignId)) {
      if (s.id === socket.id) continue;
      const recipient = frameRecipient(s as unknown as AuthenticatedSocket, map, tokens, tokenId, spiritVisibility);
      if (!recipient) continue;
      audience.recipients.set(s.id, recipient);
      if (!recipient.sees(token)) continue;
      audience.holding.add(s.id);
      audience.had.add(s.id);
    }
    return audience;
  }

  /**
   * How one member is sent a token while it is dragged, or null when they
   * may not have it wherever it goes: every DM, and a player for whom the
   * role filter keeps it (visible, on their plane), where the fog is
   * revealed, with the line of sight their tokens have on a lit map. A map the DM is preparing is theirs
   * until they switch to it.
   */
  function frameRecipient(
    member: AuthenticatedSocket,
    map: MapRow & { campaign: { currentMapId: string | null } },
    tokens: Token[],
    tokenId: string,
    spiritVisibility: Map<string, boolean>
  ): FrameRecipient | null {
    if (!canReadMap(member.role, map.id, map.campaign.currentMapId)) return null;
    if (member.role === 'DM') return { sees: () => true, shown: (t) => t };
    if (!member.userId) return null;
    const forRole = filterTokensByRole(tokens, member.role ?? 'PLAYER', spiritVisibility.get(member.userId) ?? false, member.userId);
    if (!forRole.some((t) => t.id === tokenId)) return null;
    const viewer = viewerIdFor(member.role, member.userId);
    const shown = (t: Token) => tokenForRecipient(t, viewer);
    return { sees: sightOf(map, forRole, viewer), shown };
  }

  /**
   * Whether a player may see a token, asked of it wherever it is put: their
   * own always; any other where the fog leaves it clear and, on a lit map,
   * their tokens can see it. The two rules the map fetch filters by.
   */
  function sightOf(map: MapRow, forRole: Token[], viewer: string | undefined): (token: Token) => boolean {
    const revealed = revealedOn(map);
    const sight = map.lightingEnabled
      ? playerSightOnLitMap(
          forRole, viewer, map.wallSegments as unknown as WallSegment[],
          map.width, map.height, map.gridSize, map.lights, map.globalIllumination, map
        )
      : null;
    return (t) =>
      (viewer !== undefined && t.controlledBy === viewer)
      || (clearOfFog(t, map, revealed) && (sight?.seesToken(t) ?? true));
  }

  /**
   * Who a recipient is told moved the token. An obscured token's controller
   * is part of what obscuring hides (the roster maps the id to a name), so
   * while a token is obscured only the DM and the mover's own screens learn
   * who moved it; anyone else is told null.
   */
  function moverShownTo(token: Token, recipient: AuthenticatedSocket): string | null {
    const mover = socket.userId ?? null;
    if (token.obscured !== true) return mover;
    return recipient.role === 'DM' || recipient.userId === socket.userId ? mover : null;
  }

  /**
   * Which way the token faces, for a recipient's copy of a move. Obscuring a
   * token hides its facing (utils/tokenMask), so whoever is sent the mask is
   * not told it here either.
   */
  function facingShownTo(token: Token, recipient: AuthenticatedSocket): { facing?: Facing } {
    const masked = token.obscured === true && recipient.role !== 'DM'
      && !canControlToken(recipient.role, token.controlledBy, recipient.userId);
    return masked || token.facing === undefined ? {} : { facing: token.facing };
  }

  /**
   * The start of a drag, to the members decided for it who have the token
   * where it stands.
   */
  async function emitDragStart(token: Token, mapId: string): Promise<void> {
    const audience = await dragAudienceFor(mapId, token);
    // Decided once for the whole drag, so each event goes only to those of
    // them still in this campaign: a socket that authenticated into another
    // since is not sent its old table's token positions. Reading the room
    // is in memory, with no database work per frame.
    for (const s of await campaignSockets(io, socket.campaignId!)) {
      if (audience.holding.has(s.id)) {
        s.emit('token.move.start', { tokenId: token.id, mapId, movedBy: moverShownTo(token, s as unknown as AuthenticatedSocket) });
      }
    }
  }

  /**
   * One drag frame. Each member decided for the drag is tested at the
   * frame's position: one who sees it there, and had it when it was picked
   * up, is sent the frame, and first the token itself if they lost it on the
   * way; one who had it and no longer sees
   * it is told it has gone, and sent nothing more until it comes back.
   */
  async function emitDragFrame(token: Token, mapId: string, x: number, y: number): Promise<void> {
    const audience = await dragAudienceFor(mapId, token);
    const there: Token = { ...token, position: { x, y } };
    for (const s of await campaignSockets(io, socket.campaignId!)) {
      const recipient = audience.recipients.get(s.id);
      if (!recipient || !(ofTheParty(token) || audience.had.has(s.id))) continue;
      if (recipient.sees(there)) {
        if (!audience.holding.has(s.id)) {
          s.emit('token:appeared', { token: recipient.shown(there), mapId });
          audience.holding.add(s.id);
        }
        s.emit('token.moved', { tokenId: token.id, mapId, x, y, dragging: true, movedBy: moverShownTo(token, s as unknown as AuthenticatedSocket) });
      } else if (audience.holding.delete(s.id)) {
        s.emit('token:disappeared', { tokenId: token.id, mapId });
      }
    }
  }

  /**
   * The carrier's connection is gone: every token it was carrying goes back
   * where it stands on the screens its frames reached. Putting it down or
   * letting it go is the carrier's to send, so a tab that closed or a
   * connection that dropped mid-hold left the token drawn at the last frame
   * on everyone else's screen.
   *
   * A drag let go without a drop stays recorded until now, and the DM may
   * since have hidden the token and moved it somewhere secret, so who is
   * told is decided again from the map as it is, as for a refused drop: a
   * screen the map would not give the token to now is told it has gone.
   */
  socket.on('disconnect', () => {
    const campaignId = socket.campaignId;
    const held = [...drags.entries()];
    drags.clear();
    if (!campaignId) return;
    for (const [tokenId, drag] of held) {
      void bestEffort('token drag release on disconnect', async () => {
        const audience = await drag.deciding;
        const map = await prisma.map.findUnique({
          where: { id: drag.mapId },
          include: { campaign: { select: { currentMapId: true } } },
        });
        if (!map || map.campaignId !== campaignId) return;
        const tokens = readTokens(map.tokens);
        const token = tokens.find((t) => t.id === tokenId);
        if (!token) return;
        // Everyone decided for the drag, not only those still holding it: a
        // frame may have carried it out of someone's sight, and they are
        // given it back if it stands in their view.
        const told = stillInCampaign(await campaignSockets(io, campaignId), campaignId).filter((s) => audience.recipients.has(s.id));
        const playerIds = told
          .map((s) => s as unknown as AuthenticatedSocket)
          .filter((a) => a.role !== 'DM' && a.userId)
          .map((a) => a.userId as string);
        const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
        const back = { tokenId, mapId: drag.mapId, x: token.position.x, y: token.position.y, movedBy: null };
        for (const s of told) {
          const recipient = frameRecipient(s as unknown as AuthenticatedSocket, map, tokens, tokenId, spiritVisibility);
          const holds = audience.holding.has(s.id);
          if (recipient?.sees(token)) {
            if (!holds) s.emit('token:appeared', { token: recipient.shown(token), mapId: drag.mapId });
            s.emit('token.moved', { ...back, ...facingShownTo(token, s as unknown as AuthenticatedSocket) });
          } else if (holds) {
            s.emit('token:disappeared', { tokenId, mapId: drag.mapId });
          }
        }
      });
    }
  });

  /**
   * TOKEN.MOVE.START - User begins dragging a token
   * Validates permission and broadcasts to campaign
   */
  socket.on('token.move.start', async (data: { tokenId: string; mapId: string }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      // Flood ceiling, before any work: a start reads the whole map before
      // any of its refusals, and on a lit map decides line of sight for the
      // drag. A drag sends one, so it has a budget of its own, apart from
      // the frames.
      if (!withinCeiling(socket, 'token.move.start')) return;

      const { tokenId, mapId } = data;

      if (!tokenId || !mapId) {
        socket.emit('error', { message: 'tokenId and mapId required' });
        return;
      }

      // A new drag: whoever this token's frames went to last time is decided
      // afresh, in case the last drag never reached token.move.end. Cleared
      // before the first await, so frames sent right behind this event share
      // the one decision instead of making one this then throws away.
      drags.delete(tokenId);

      // Fetch the map, with the campaign's status for the pause rule below
      // and its current map: a map the DM is preparing is not a player's to
      // touch until it is shown (canReadMap, the rule its fetch applies)
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        include: { campaign: { select: { status: true, currentMapId: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        socket.emit('error', { message: 'Map not found' });
        return;
      }

      // Get tokens array
      const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      const token = tokensArray.find((t) => t.id === tokenId);

      if (!token) {
        socket.emit('error', { message: 'Token not found' });
        return;
      }

      // The same rule the REST update route applies, so the channels cannot
      // drift: the DM, or a player (never a spectator) who controls it.
      if (!canControlToken(socket.role, token.controlledBy, socket.userId)) {
        socket.emit('error', { message: moveRefusal(socket.role) });
        return;
      }

      // The same plane rule the REST update route applies.
      if (!(await canActOnTokenPlane(socket.role, token, socket.campaignId, socket.userId!))) {
        socket.emit('error', { message: 'You cannot interact with spirit layer tokens' });
        return;
      }

      // And the same session rule: a player's drag waits for the session.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        socket.emit('error', { message: PAUSED_MOVE_REFUSAL });
        return;
      }

      await emitDragStart(token, mapId);

      logger.debug('token.move.start', { tokenId, userId: socket.userId, mapId });
    } catch (error) {
      logger.error('token.move.start failed', { err: error });
      socket.emit('error', { message: 'Failed to start token movement' });
    }
  });

  /**
   * TOKEN.MOVE - Position updates during drag (throttled to 60/s)
   * Validates coordinates and broadcasts to campaign
   */
  const handleTokenMove = throttle(async (socket: AuthenticatedSocket, data: { tokenId: string; mapId: string; x: number; y: number }) => {
    try {
      if (!socket.campaignId) {
        return; // Silently ignore if not authenticated
      }

      // Flood ceiling: drop excess frames silently — the 16ms throttle
      // already paces legitimate drags well under this limit. Frames have
      // this budget to themselves; the start and the drop have their own.
      if (!tokenMoveLimiter.check(limiterKey(socket), 150, 1000)) {
        return;
      }

      const { tokenId, mapId, x, y } = data;

      if (!tokenId || !mapId || typeof x !== 'number' || typeof y !== 'number') {
        return; // Silently ignore invalid data during rapid updates
      }

      // Single fetch covers bounds validation AND the spirit-layer check below
      // (this handler fires up to ~60×/s during a drag, so one query per frame
      // instead of two is the meaningful per-frame win).
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        select: { width: true, height: true, campaignId: true, tokens: true, campaign: { select: { status: true, currentMapId: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        return; // Silently ignore invalid map during rapid updates
      }

      // Validate coordinates are within map bounds
      if (x < 0 || x >= map.width || y < 0 || y >= map.height) {
        socket.emit('error', { message: 'Token position out of bounds' });
        return;
      }

      // Get the token to check if it's a spirit layer token
      const movingTokens = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      const movingToken = movingTokens.find((t) => t.id === tokenId);

      // Who may move this token, the same checks token.move.start makes.
      // Nothing server-side ties a start event to the moves that follow it,
      // so this cannot lean on that one. Refusals are silent because this
      // fires up to 60 times a second and an error per frame would be its own
      // problem; token.move.end answers properly.
      if (!movingToken) {
        return;
      }

      if (!canControlToken(socket.role, movingToken.controlledBy, socket.userId)) {
        return;
      }

      // The plane rule, as on the start and the drop. It reads the database
      // only for a spirit-layer token moved by someone other than the DM.
      if (!(await canActOnTokenPlane(socket.role, movingToken, socket.campaignId, socket.userId!))) {
        return;
      }

      // A player's frames are dropped through a pause too, or the token
      // would still wander on everyone else's screen.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        return;
      }

      // To those decided for the drag who can see this position (on a lit
      // map; everyone decided for it otherwise). Marked as a frame: a page
      // draws the token where it is being carried but leaves where it
      // stands, which decides sight and explored memory, until the drop, so
      // carrying a player's token about reveals nothing on the way.
      await emitDragFrame(movingToken, mapId, x, y);
    } catch (error) {
      logger.error('token.move failed', { err: error });
    }
  }, 16); // 16ms = ~60fps (1000ms / 60fps = 16.67ms)

  socket.on('token.move', (data: { tokenId: string; mapId: string; x: number; y: number }) => {
    handleTokenMove(socket, data);
  });

  /**
   * TOKEN.MOVE.END - User finishes dragging (final position)
   * Updates database and broadcasts to campaign. A client that passes an acknowledgement is answered { ok: true } once the token stands there, or { ok: false, error } when the move was refused.
   */
  socket.on('token.move.end', async (data: { tokenId: string; mapId: string; x: number; y: number; path?: unknown }, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) {
        refuseRequest(socket, ack, 'Not authenticated to a campaign');
        return;
      }

      // Flood ceiling, before any work: each drop is a write under the
      // map's lock and, on a lit map, line of sight for every player. A drag
      // ends with one, so the drops have a budget of their own; the frames
      // keep theirs.
      if (!withinCeiling(socket, 'token.move.end')) return;

      const { tokenId, mapId, x: dropX, y: dropY } = data;

      // Whole squares, as the client always sends: other clients draw a
      // fraction half a square from where sight and stored position count it.
      if (!tokenId || !mapId || !Number.isInteger(dropX) || !Number.isInteger(dropY)) {
        refuseRequest(socket, ack, 'Invalid token move data');
        return;
      }

      // Fetch the map, with the campaign's status for the pause rule below
      // and its current map, for whether this socket may move tokens on it
      // and who is told
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        include: { campaign: { select: { status: true, currentMapId: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        refuseRequest(socket, ack, 'Map not found');
        return;
      }

      // Validate coordinates are within map bounds
      if (dropX < 0 || dropX >= map.width || dropY < 0 || dropY >= map.height) {
        refuseRequest(socket, ack, 'Token position out of bounds');
        return;
      }

      // Get tokens array
      const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      const tokenIndex = tokensArray.findIndex((t) => t.id === tokenId);

      if (tokenIndex === -1) {
        refuseRequest(socket, ack, 'Token not found');
        return;
      }

      const token = tokensArray[tokenIndex];
      // The whole footprint on the map, the rule the client applies before
      // it sends a drop; everyone, the mover included, is told where it went.
      const { x, y } = clampTokenPosition({ x: dropX, y: dropY }, token.size ?? { width: 1, height: 1 }, map);
      // The drag is over; the next one is decided afresh. Who its frames
      // went to is kept for a refused drop, below.
      const sawTheDrag = drags.get(tokenId)?.deciding;
      drags.delete(tokenId);
      const campaignId = socket.campaignId;

      /**
       * A drop refused after the token was picked up: the mover's screen has
       * already drawn it, and the frames reached everyone the drag went to.
       * Tell them where the token is; the correction names no mover, since
       * nobody moved it. Only when the drag began here with frames this
       * socket was allowed to send (`sawTheDrag`), or `evenWithoutDrag` says
       * the mover is told regardless. And only a screen that opening the map
       * now would give the token to: the drag may be long over (a cancelled
       * hold sends no token.move.end), and the DM may since have hidden the
       * token and moved it somewhere secret. On a lit map a frame may have
       * taken the token from a screen, or given it one that cannot see where
       * it stands; each is put back in step.
       */
      const putBack = async (evenWithoutDrag: boolean) => {
        if (!sawTheDrag && !evenWithoutDrag) return;
        const audience = sawTheDrag ? await sawTheDrag : null;
        const told = stillInCampaign(await campaignSockets(io, campaignId), campaignId)
          .filter((s) => s.id === socket.id || audience?.recipients.has(s.id));
        const playerIds = told
          .map((s) => s as unknown as AuthenticatedSocket)
          .filter((a) => a.role !== 'DM' && a.userId)
          .map((a) => a.userId as string);
        const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
        const back = { tokenId, mapId, x: token.position.x, y: token.position.y, movedBy: null };
        for (const s of told) {
          const recipient = frameRecipient(s as unknown as AuthenticatedSocket, map, tokensArray, tokenId, spiritVisibility);
          const holds = s.id === socket.id || audience === null || audience.holding.has(s.id);
          if (recipient && recipient.sees(token)) {
            if (!holds) s.emit('token:appeared', { token: recipient.shown(token), mapId });
            s.emit('token.moved', { ...back, ...facingShownTo(token, s as unknown as AuthenticatedSocket) });
          } else if (holds && s.id !== socket.id && recipient) {
            s.emit('token:disappeared', { tokenId, mapId });
          }
        }
      };

      // See token.move.start: one rule, shared with the REST update route.
      // Control can be taken away mid-drag (a demotion, a new controller).
      if (!canControlToken(socket.role, token.controlledBy, socket.userId)) {
        refuseRequest(socket, ack, moveRefusal(socket.role));
        await putBack(false);
        return;
      }

      // The same plane rule the REST update route applies.
      if (!(await canActOnTokenPlane(socket.role, token, socket.campaignId, socket.userId!))) {
        refuseRequest(socket, ack, 'You cannot interact with spirit layer tokens');
        await putBack(false);
        return;
      }

      // And the same session rule: a player's move waits for the session.
      // A pause can land after the token was picked up; the mover controls
      // the token, so they are told where it is whenever they may see it.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        refuseRequest(socket, ack, PAUSED_MOVE_REFUSAL);
        await putBack(true);
        return;
      }

      // Nor does a player walk a character at 0 Hit Points, or end a move in
      // the space of a creature they are not shown.
      const refusal = socket.role === 'DM' ? null : await playerMoveRefusal(map, tokensArray, token, { x, y }, socket.userId!);
      if (refusal) {
        refuseRequest(socket, ack, refusal);
        await putBack(true);
        return;
      }

      // Update token position, in the list as it is under the map's lock: a
      // DM's add or delete landing during the drag used to be written away.
      const cameFrom = { ...token.position };
      token.position = { x, y };
      // The squares walked, as the mover's screen found them, or straight
      // there; the token is left facing the way its last step went. Only for
      // looks: what the move costs and provokes is decided elsewhere.
      const path = walkedPath(data.path, cameFrom, token.position);
      token.facing = facingAfterWalk(cameFrom, path ?? straightWalk(cameFrom, token.position), token.facing);
      const facing = token.facing;
      // The fog too as it is under the lock, which its strokes take: a stroke
      // before this is in it, and one after finds the token where it now is.
      const { tokens: updatedTokens, ...fog } = await withMapsLocked([mapId], async (tx) => {
        const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, fogEnabled: true, fogData: true } });
        const tokens = readTokens(fresh.tokens);
        const index = tokens.findIndex((t) => t.id === tokenId);
        if (index !== -1) tokens[index] = { ...tokens[index], position: { x, y }, ...(facing !== undefined && { facing }) };
        const { updatedAt } = await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) }, select: { updatedAt: true } });
        return { tokens, updatedAt, fogEnabled: fresh.fogEnabled, fogData: fresh.fogData };
      });
      const now = { ...map, ...fog };
      ack?.({ ok: true });

      // To each member as the map fetch would now send them the token: the
      // plane and hidden-token rules (filterTokensByRole) come first, then the
      // fog and line of sight, so nobody is sent a token here that opening the
      // map would not have given them, and the payloads carry no DM notes. A
      // map the DM is preparing reaches only DMs. The sender is included, as
      // confirmation that the write went through.
      const audience = sawTheDrag ? await sawTheDrag.catch(() => null) : null;
      const members = await campaignSockets(io, campaignId);
      const playerIds = members
        .map((s) => s as unknown as AuthenticatedSocket)
        .filter((a) => a.role !== 'DM' && a.userId)
        .map((a) => a.userId as string);
      const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
      const revealed = revealedOn(now);
      for (const s of stillInCampaign(members, campaignId)) {
        const recipient = s as unknown as AuthenticatedSocket;
        const move = { tokenId, mapId, x, y, ...facingShownTo(token, recipient), movedBy: moverShownTo(token, recipient) };
        if (recipient.role === 'DM') {
          s.emit('token.moved', { ...move, ...(path && { path }) });
          continue;
        }
        if (!recipient.userId || !canReadMap(recipient.role, mapId, map.campaign.currentMapId)) continue;
        const viewer = viewerIdFor(recipient.role, recipient.userId);
        const forRole = filterTokensByRole(
          updatedTokens, recipient.role ?? 'PLAYER', spiritVisibility.get(recipient.userId) ?? false, recipient.userId
        );
        const sees = sightOf(now, forRole, viewer);
        // Kept for the order and the log, which go by what each player is sent.
        if (now.lightingEnabled) {
          const spirit = spiritVisibility.get(recipient.userId) ?? false;
          sightKept.set(now, recipient.role ?? 'PLAYER', recipient.userId, spirit, new Set(forRole.filter(sees).map(({ id }) => id)));
        }

        // Only a token this player may have at all is ever named to them:
        // hidden and off-plane tokens are not in forRole, so no
        // token:disappeared carries their ids, nor that of one the fog kept
        // from them before the move and after it.
        const moved = forRole.find((t) => t.id === tokenId);
        const own = viewer !== undefined && token.controlledBy === viewer;
        if (moved) {
          const start = { ...moved, position: cameFrom };
          // They had it where it stood, or a frame of the drag left them with it.
          const had = sees(start) || audience?.holding.has(s.id) === true;
          if (sees(moved)) {
            // On a lit map, without the squares it walked: some may be out of
            // this player's sight. Under fog, with them when all are revealed.
            const walked = path && !map.lightingEnabled
              && (own || [cameFrom, ...path].every((position) => clearOfFog({ ...moved, position }, now, revealed)));
            // The full token as well where they may not have it yet; a page
            // that does have it keeps its own.
            s.emit('token.moved', { ...move, ...(walked && { path }) });
            if (map.lightingEnabled || now.fogEnabled) s.emit('token:appeared', { token: moved, mapId });
          } else if (had || (map.lightingEnabled && clearOfFog(start, now, revealed))) {
            s.emit('token:disappeared', { tokenId, mapId });
          }
        }

        // On a lit map, a player who moved their OWN token sees from elsewhere:
        // re-sync all OTHER tokens so those that left or entered view go at once.
        if (map.lightingEnabled && own) {
          for (const other of forRole) {
            // Their own tokens they always have; those under fog they never had.
            if (other.id === tokenId || other.controlledBy === viewer || !clearOfFog(other, now, revealed)) continue;
            if (sees(other)) s.emit('token:appeared', { token: other, mapId });
            else s.emit('token:disappeared', { tokenId: other.id, mapId });
          }
        }
      }

      // A player's own token opens the terrain it stands on, whoever moved it.
      if (now.fogEnabled && token.controlledBy) {
        await syncPlayers(io, campaignId, mapId);
        await resendZonesOn(io, campaignId, mapId);
      }
      if ((now.fogEnabled || now.lightingEnabled) && mapId === map.campaign.currentMapId) {
        await orderFollowsSight(io, campaignId, { ...now, tokens: updatedTokens }, spiritVisibility);
      }

      // Moving out of a hostile creature's reach on its own turn offers that creature an Opportunity Attack.
      if (mapId === map.campaign.currentMapId && (cameFrom.x !== x || cameFrom.y !== y)) {
        await bestEffort('opportunity attacks after a move', () =>
          offerOpportunityAttacks(io, campaignId, now, updatedTokens, tokenId, cameFrom)
        );
        // Entering a spell's area (Moonbeam, Web…), moving through Spike Growth, or carrying Spirit Guardians onto creatures.
        await bestEffort('spell areas after a move', () => zonesAfterMove(io, socket, campaignId, now, updatedTokens, tokenId, cameFrom));
      }

      logger.debug('token.move.end', { tokenId, x, y, userId: socket.userId });
    } catch (error) {
      logger.error('token.move.end failed', { err: error });
      refuseRequest(socket, ack, 'Failed to finalize token movement');
    }
  });
}
