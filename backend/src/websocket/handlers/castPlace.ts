// ============================================
// Where on the map a spell or a feature puts a creature: the squares its
// caster sees, the ones that are free, and the move there with the spell
// areas it arrives in.
// ============================================

import type { Server } from 'socket.io';
import { readTileHeights } from '../../utils/tileHeights';
import { creatureSees } from '../../utils/spirit-layer';
import { coverBetween, type Standing } from '../../utils/boardSight';
import { sceneryBefore } from '../../utils/coverOnMap';
import { readConditions } from '../../rules/dnd/conditions';
import type { AuthenticatedSocket } from '../auth';
import { changeTokens } from '../runningSpells';
import { loadFogState, type Token } from '../shared';
import { bestEffort } from '../utils';
import { standing, zonesAfterMove, type currentMapOf } from './combat';

export type PlayedMap = NonNullable<Awaited<ReturnType<typeof currentMapOf>>>;

interface Placing {
  io: Server;
  socket: AuthenticatedSocket;
  campaignId: string;
  map: PlayedMap;
  caster: Token;
}

/** A creature put on another square, as an undo reads it. */
export interface Moved {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export const boardOf = (map: { tileHeights: unknown; feetPerSquare: number; diagonalRule: string }) => ({
  heights: readTileHeights(map.tileHeights),
  feetPerSquare: map.feetPerSquare,
  diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
});

export const cellsOf = (token: Token) => ({ x: token.position.x, y: token.position.y, width: token.size?.width ?? 1, height: token.size?.height ?? 1 });
export const overlaps = (a: ReturnType<typeof cellsOf>, b: ReturnType<typeof cellsOf>) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether the caster sees a square: the walls, the light, the ground and the scenery between, and the fog a player is under. */
export function seesSquare(cast: Pick<Placing, 'caster' | 'map' | 'socket'>, at: { x: number; y: number }, size = { width: 1, height: 1 }): boolean {
  const { caster, map, socket } = cast;
  if (socket.role === 'DM') return true;
  if (readConditions(caster.conditions ?? []).has.has('blinded')) return false;
  if (map.fogEnabled) {
    const fog = loadFogState(map, map.fogData as unknown as Parameters<typeof loadFogState>[1]);
    if (!fog.revealed[(map.height - 1 - at.y) * fog.fogCols + at.x]) return false;
  }
  const there: Standing = { ...standing(caster), cell: at, size };
  if (coverBetween(standing(caster), there, { heights: readTileHeights(map.tileHeights), others: [], scenery: sceneryBefore(caster, map) }) === 'total') return false;
  return creatureSees(caster, { position: at, size }, map.lightingEnabled ? map : { ...map, globalIllumination: true });
}

/** Why a creature cannot arrive on a square, in words that name nobody hidden; null when it can. */
export function arrivalRefusal(name: string, cast: Pick<Placing, 'caster' | 'map' | 'socket'>, mover: Token, tokens: readonly Token[], at: { x: number; y: number }): string | null {
  const { map, caster } = cast;
  const size = { width: mover.size?.width ?? 1, height: mover.size?.height ?? 1 };
  if (at.x < 0 || at.y < 0 || at.x + size.width > map.width || at.y + size.height > map.height) return 'That space is off the map';
  const there = { ...at, ...size };
  const busy = tokens.some((token) => token.id !== mover.id && token.id !== caster.id && token.layer === mover.layer && token.type !== 'object' && overlaps(there, cellsOf(token)));
  return busy || !seesSquare(cast, at, size) ? `${name}: choose an unoccupied space ${caster.name} can see` : null;
}

/** Put creatures on other squares, and tell the areas they arrive in. */
export async function moveTo(cast: Omit<Placing, 'caster'>, moves: ReadonlyArray<{ id: string; to: { x: number; y: number } }>): Promise<Moved[]> {
  const { io, socket, campaignId, map } = cast;
  const moved: Moved[] = [];
  const after = await changeTokens(io, campaignId, map.id, (list) =>
    list.map((token) => {
      const move = moves.find((entry) => entry.id === token.id);
      if (!move) return token;
      moved.push({ id: token.id, from: { x: token.position.x, y: token.position.y }, to: move.to });
      return { ...token, position: { ...token.position, ...move.to } };
    })
  );
  for (const step of moved) await bestEffort('spell areas after a teleport', () => zonesAfterMove(io, socket, campaignId, map, after ?? [], step.id, step.from));
  return moved;
}
