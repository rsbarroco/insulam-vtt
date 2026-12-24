// ============================================
// Keeping players in step with manual fog
//
// On a map with fog a player is sent only the terrain and creatures they may
// know (utils/fogMask.ts). Anything that changes what that is, a stroke of
// the fog brush, their own token's step, the DM building or opening a door,
// comes here, and each player is sent what is now different for them: the
// heights, scenery, walls and lights as they know them, and the creatures
// that came out of the fog or went under it.
//
// What each connection was last sent is remembered as a digest, so a change
// under fog, or one that opens nothing of a kind, is not sent at all: that
// something changed there would itself tell a player something. Changes come
// faster than a map can be worked out for a whole table, so one pass per map
// runs at a time and takes everything that arrived since the last.
// ============================================

import { createHash } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { canReadMap } from '../services/permissions';
import type { FogOperation, FogState } from '../types/walls';
import { fogSquareOf } from '../utils/fogMask';
import logger from '../utils/logger';
import {
  filterTokensByRole, getSpiritVisibility, getSpiritVisibilityBatch, playerSightOnLitMap, terrainSentTo, viewerIdFor,
  type MapData, type SentTerrain, type TerrainMap,
} from '../utils/spirit-layer';
import type { AuthenticatedFields } from './auth';
import { orderFollowsSight } from './handlers/initiative';
import { campaignSockets, stillInCampaign, type CampaignSocket } from './utils';

/** The parts of a map's terrain, each with the event that replaces it on a page. */
const PARTS: { [F in keyof SentTerrain]: (s: CampaignSocket, mapId: string, terrain: SentTerrain) => void } = {
  tileHeights: (s, mapId, { tileHeights }) => s.emit('heights:replaced', { mapId, tileHeights }),
  scene: (s, mapId, { scene }) => s.emit('scene:replaced', { mapId, scene }),
  wallSegments: (s, mapId, { wallSegments }) => s.emit('walls:replaced', { mapId, segments: wallSegments }),
  lights: (s, mapId, { lights }) => s.emit('lights:replaced', { mapId, lights }),
};
type Field = keyof SentTerrain;
const FIELDS = Object.keys(PARTS) as Field[];

/** The columns of a map its terrain, as one member is sent it, is worked out from. */
export const TERRAIN_COLUMNS = {
  width: true, height: true, gridSize: true, fogEnabled: true, fogData: true, lightingEnabled: true,
  wallSegments: true, lights: true, tileHeights: true, scene: true, tokens: true,
} as const;

/** A map's terrain as one member is sent it, for a request of theirs. The member may read the map: the caller has asked. */
export async function terrainForMember(
  member: { role?: string; userId?: string; campaignId?: string },
  map: TerrainMap & { tokens: unknown }
): Promise<SentTerrain> {
  const { role, userId, campaignId } = member;
  if (role === 'DM' || !map.fogEnabled) return terrainSentTo(role, map, [], undefined);
  const spiritVisible = userId && campaignId ? await getSpiritVisibility(campaignId, userId) : false;
  return terrainSentTo(role, map, filterTokensByRole(map.tokens, role ?? 'PLAYER', spiritVisible, userId), viewerIdFor(role, userId));
}

/** What a connection has of one map's terrain, by digest. */
interface Held {
  mapId: string;
  parts: Partial<Record<Field, string>>;
}
const heldBy = new Map<string, Held>();

/** Players who know the same squares are sent the same lists (terrainSentTo), so each list is digested once. */
const digests = new WeakMap<object, string>();
function digestOf(value: unknown): string {
  if (typeof value !== 'object' || value === null) return 'none';
  const digest = digests.get(value) ?? createHash('sha1').update(JSON.stringify(value)).digest('base64');
  digests.set(value, digest);
  return digest;
}

/**
 * Remember what a connection was just sent of a map's terrain, when it was
 * sent outside a pass: with the map itself, or in answer to a request.
 */
export function noteTerrainSent(socketId: string, mapId: string, sent: Partial<SentTerrain>): void {
  const kept = heldBy.get(socketId);
  const held: Held = kept?.mapId === mapId ? kept : { mapId, parts: {} };
  for (const field of FIELDS) if (field in sent) held.parts[field] = digestOf(sent[field]);
  heldBy.set(socketId, held);
}

/**
 * Forget what a connection had: it is gone, or on a map without fog, whose
 * edits are told one by one, or its user is now the DM. Answers whether it
 * had `mapId` cut to what a player knows.
 */
export function forgetTerrain(socketId: string, mapId?: string): boolean {
  const had = heldBy.get(socketId)?.mapId === mapId;
  heldBy.delete(socketId);
  return had;
}

/**
 * How many times a map's fog has been changed since the server started: a
 * token being dragged is decided again, for who may see it, after each.
 */
const epochs = new Map<string, number>();
export const fogEpoch = (mapId: string): number => epochs.get(mapId) ?? 0;

/** The squares an operation changes, with whether each was revealed before. Applies nothing. */
export function squaresChanged(fog: FogState, operation: FogOperation): Map<number, boolean> {
  const changed = new Map<number, boolean>();
  const set = (cell: number, to: boolean) => {
    if (cell >= 0 && cell < fog.revealed.length && fog.revealed[cell] !== to) changed.set(cell, !to);
  };
  if (operation.op === 'reveal' || operation.op === 'hide') {
    for (const cell of operation.cells) set(cell, operation.op === 'reveal');
  } else {
    for (let cell = 0; cell < fog.revealed.length; cell++) set(cell, operation.op === 'reveal_all');
  }
  return changed;
}

/** What has changed on a map since its last pass. */
interface Pending {
  /** Fog squares changed, with whether each was revealed before the first change. */
  squares: Map<number, boolean>;
  /** The fog changed at all, so the revealed squares are sent. */
  fog: boolean;
  /** Send the terrain whatever anyone has, and on a map without fog too. */
  whole: boolean;
  done: Promise<void>;
}
const waiting = new Map<string, Pending>();
const running = new Map<string, Promise<void>>();

/**
 * Bring every player on a map in step with its fog, after a change to it, to
 * its terrain or to where a player's own token stands. Resolves once a pass
 * that began after the call has gone out; never throws, as the change is
 * already saved. Nothing happens on a map that is not on screen, whose
 * players are sent nothing of it, or on one without fog unless `whole`.
 */
export function syncPlayers(
  io: Server,
  campaignId: string,
  mapId: string,
  change: { squares?: ReadonlyMap<number, boolean>; whole?: boolean } = {}
): Promise<void> {
  if (change.squares) epochs.set(mapId, fogEpoch(mapId) + 1);
  let pending = waiting.get(mapId);
  if (!pending) {
    const made: Pending = { squares: new Map(), fog: false, whole: false, done: Promise.resolve() };
    waiting.set(mapId, made);
    made.done = (running.get(mapId) ?? Promise.resolve()).then(async () => {
      waiting.delete(mapId);
      const pass = runPass(io, campaignId, mapId, made).catch((err) => {
        logger.warn('Players not brought in step with the fog; the change stands', { err, mapId });
      });
      running.set(mapId, pass);
      await pass;
      if (running.get(mapId) === pass) running.delete(mapId);
    });
    pending = made;
  }
  if (change.squares) {
    pending.fog = true;
    for (const [square, was] of change.squares) if (!pending.squares.has(square)) pending.squares.set(square, was);
  }
  if (change.whole) pending.whole = true;
  return pending.done;
}

async function runPass(io: Server, campaignId: string, mapId: string, change: Pending): Promise<void> {
  const brief = await prisma.map.findUnique({
    where: { id: mapId },
    select: { campaignId: true, fogEnabled: true, campaign: { select: { currentMapId: true } } },
  });
  if (!brief || brief.campaignId !== campaignId || brief.campaign.currentMapId !== mapId) return;
  if (!brief.fogEnabled && !change.whole) return;
  const players = (await campaignSockets(io, campaignId)).filter((s) => {
    const { role, userId } = fields(s);
    return userId && role !== 'DM' && canReadMap(role, mapId, brief.campaign.currentMapId);
  });
  if (players.length === 0) return;
  const plane = await getSpiritVisibilityBatch(campaignId, players.map((s) => fields(s).userId!));
  // Read last, so what goes out is as new as it can be.
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  if (!map) return;
  const revealed = map.fogEnabled && change.fog ? revealedSquares(map) : null;
  for (const s of stillInCampaign(players, campaignId)) {
    const { role, userId } = fields(s);
    const forRole = filterTokensByRole(map.tokens, role ?? 'PLAYER', plane.get(userId!) ?? false, userId);
    const viewer = viewerIdFor(role, userId);
    sendTerrain(s, map, terrainSentTo(role, map, forRole, viewer), change.whole);
    if (!revealed) continue;
    if (change.squares.size > 0) sendCreatures(s, map, forRole, viewer, change.squares, revealed.set);
    s.emit('fog:cells', { mapId, revealedCells: revealed.list, fogCols: map.width, fogRows: map.height, cellPx: map.gridSize });
  }
  await orderFollowsSight(io, campaignId, map, plane);
}

const fields = (s: CampaignSocket) => s as unknown as AuthenticatedFields;

function sendTerrain(s: CampaignSocket, map: MapData, terrain: SentTerrain, whole: boolean): void {
  const held = heldBy.get(s.id);
  const have = held?.mapId === map.id ? held.parts : {};
  for (const field of FIELDS) {
    if (!whole && have[field] === digestOf(terrain[field])) continue;
    PARTS[field](s, map.id, terrain);
  }
  if (map.fogEnabled) noteTerrainSent(s.id, map.id, terrain);
  else forgetTerrain(s.id);
}

/** The creatures a change of fog uncovered for a player, and those it covered; never one they could not have had. */
function sendCreatures(
  s: CampaignSocket,
  map: MapData,
  forRole: ReturnType<typeof filterTokensByRole>,
  viewer: string | undefined,
  squares: ReadonlyMap<number, boolean>,
  revealed: ReadonlySet<number>
): void {
  const touched = forRole.filter((token) => {
    if (viewer !== undefined && token.controlledBy === viewer) return false;
    const { col, row } = fogSquareOf(token, map.height);
    if (col < 0 || row < 0 || col >= map.width || row >= map.height) return false;
    const square = row * map.width + col;
    return squares.has(square) && squares.get(square) !== revealed.has(square);
  });
  if (touched.length === 0) return;
  const sight = map.lightingEnabled
    ? playerSightOnLitMap(forRole, viewer, map.wallSegments, map.width, map.height, map.gridSize, map.lights, map.globalIllumination, map)
    : null;
  for (const token of touched) {
    // In the dark either way: they did not have it, and are told nothing.
    if (sight && !sight.seesToken(token)) continue;
    const { col, row } = fogSquareOf(token, map.height);
    if (revealed.has(row * map.width + col)) s.emit('token:appeared', { token, mapId: map.id });
    else s.emit('token:disappeared', { tokenId: token.id, mapId: map.id });
  }
}

/** A map's revealed squares, none when its fog is missing or of another size. */
function revealedSquares(map: MapData): { list: number[]; set: ReadonlySet<number> } {
  const list: number[] = [];
  const stored = map.fogData as Partial<FogState> | null;
  if (stored?.fogCols === map.width && stored.fogRows === map.height && Array.isArray(stored.revealed)) {
    stored.revealed.forEach((clear, square) => {
      if (clear) list.push(square);
    });
  }
  return { list, set: new Set(list) };
}
