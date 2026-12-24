// ============================================
// What stops a player from putting their own token somewhere
//
// Whose token it is, its plane and the session's pause are settled before
// (services/permissions.ts). Two things are left, and neither ever binds the
// DM: a D&D character at 0 Hit Points walks nowhere, and nobody ends a move
// in another creature's space. The page keeps the second rule itself for the
// creatures it draws, so the server asks only about those the player is not
// sent, and says no more than that the way is blocked.
//
// Asked by both channels a token moves through: token.move.end and the REST
// token update.
// ============================================

import { prisma } from '../config/database';
import { extractCharacterHp } from '../utils/characterHp';
import { filterMapData, getSpiritVisibility, type MapData } from '../utils/spirit-layer';
import type { Token } from '../websocket/shared';
import { vanishedOf } from '../websocket/vanish';

const DND = 'DND_5E';

export const WAY_BLOCKED = 'The way is blocked';

/** The D&D sheets of the characters these tokens are bound to, by character. */
async function sheetsOf(campaignId: string, tokens: readonly Token[]): Promise<Map<string, Record<string, unknown>>> {
  const ids = [...new Set(tokens.flatMap((token) => token.characterId ?? []))];
  if (ids.length === 0) return new Map();
  const rows = await prisma.character.findMany({
    where: { id: { in: ids }, campaignId, gameSystem: DND },
    select: { id: true, data: true },
  });
  return new Map(rows.map((row) => [row.id, (row.data ?? {}) as Record<string, unknown>]));
}

/** How a creature stands at 0 Hit Points, or null while it has some or keeps none. A creature without a sheet is dead there. */
export function downAt(token: Token, sheet: Record<string, unknown> | undefined): 'dying' | 'stable' | 'dead' | null {
  const kept = extractCharacterHp(DND, sheet);
  if (kept) return kept.current <= 0 ? (kept.down ?? 'dying') : null;
  return token.hp && token.hp.max > 0 && token.hp.current <= 0 ? 'dead' : null;
}

/** The dead among these tokens: a character with three failed death saves, any other creature at 0 Hit Points. */
export async function deadAmong(campaignId: string, tokens: readonly Token[]): Promise<Set<string>> {
  const sheets = await sheetsOf(campaignId, tokens);
  return new Set(
    tokens
      .filter((token) => {
        const sheet = token.characterId ? sheets.get(token.characterId) : undefined;
        // A character whose sheet is not here to read is not taken for dead by the copy on its token.
        if (!sheet && (token.characterId || (token.type ?? 'npc') !== 'npc')) return false;
        return downAt(token, sheet) === 'dead';
      })
      .map((token) => token.id)
  );
}

function overlaps(token: Pick<Token, 'position' | 'size'>, at: { x: number; y: number }, size: { width: number; height: number }): boolean {
  const own = token.size ?? { width: 1, height: 1 };
  return (
    at.x < token.position.x + own.width &&
    at.x + size.width > token.position.x &&
    at.y < token.position.y + own.height &&
    at.y + size.height > token.position.y
  );
}

/** Why a player may not move this token of theirs there, or null when they may. */
export async function playerMoveRefusal(
  map: MapData & { campaign?: unknown },
  tokens: readonly Token[],
  token: Token,
  to: { x: number; y: number },
  userId: string
): Promise<string | null> {
  if (to.x === token.position.x && to.y === token.position.y) return null;
  const campaign = await prisma.campaign.findUnique({ where: { id: map.campaignId }, select: { gameSystem: true } });
  const dnd = campaign?.gameSystem === DND;
  const size = token.size ?? { width: 1, height: 1 };
  const there = tokens.filter(
    (other) => other.id !== token.id && other.layer === token.layer && other.type !== 'object' && overlaps(other, to, size)
  );
  const sheets = await sheetsOf(map.campaignId, [token, ...there]);
  const sheet = (one: Token) => (one.characterId ? sheets.get(one.characterId) : undefined);
  const down = dnd ? downAt(token, sheet(token)) : null;
  if (down) return down === 'dead' ? `${token.name} is dead and cannot move` : `${token.name} is at 0 Hit Points and cannot move`;

  // A body holds no space, as on the page, nor does a creature a spell has taken off the map.
  const standing = there.filter((other) => downAt(other, sheet(other)) === null && !vanishedOf(other.metadata));
  if (standing.length === 0) return null;
  const sent = new Set(
    filterMapData(map, 'PLAYER', await getSpiritVisibility(map.campaignId, userId), userId).tokens.map(({ id }) => id)
  );
  return standing.some(({ id }) => !sent.has(id)) ? WAY_BLOCKED : null;
}
