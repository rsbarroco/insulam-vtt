// ============================================
// Which tokens on the table's map each player is sent
//
// The map itself, the turn order and the lines a fight writes in the dice log
// and the chat must agree on what a player may know of: a creature under fog,
// in the dark or behind a wall is not on their map, so it is not named to
// them anywhere else either. All of them ask here, and here asks the filters
// the map is sent through (utils/spirit-layer.ts).
//
// On a lit map the answer is raycast, and a fight asks for it several times
// between two changes of the map, so it is kept by the map's row: each write
// of a map gives it a new `updatedAt`, and sending the map or a move works
// the answer out anyway and leaves it there (`sightKept`).
// ============================================

import { prisma } from '../config/database';
import { filterTokensByRole, getSpiritVisibilityBatch, sightKept, tokensInSight, type SightMap } from '../utils/spirit-layer';
import type { Token } from './shared';

/** A map's row without its walls, lights and scenery, which are read only when a lit map has to be worked out. */
export const SHOWN_COLUMNS = {
  id: true, tokens: true, updatedAt: true, width: true, height: true, gridSize: true,
  fogEnabled: true, fogData: true, lightingEnabled: true, globalIllumination: true,
} as const;
const TERRAIN = { ...SHOWN_COLUMNS, wallSegments: true, lights: true, tileHeights: true, scene: true } as const;

export type ShownRow = Omit<SightMap, 'wallSegments' | 'lights' | 'tileHeights' | 'scene'> &
  Partial<SightMap> & { id: string; tokens: unknown; updatedAt?: Date };

export interface Viewer {
  role?: string;
  userId?: string;
}

/** A player's view of a map's tokens: those the role filter keeps, as they are sent, and which of them they are sent. */
export interface Shown {
  forRole: Token[];
  sent: ReadonlySet<string>;
}

/** The party's own: a player's character, and whatever a player controls. Everybody at the table knows of them. */
export const ofTheParty = (token: Pick<Token, 'type' | 'controlledBy'>): boolean => token.type === 'player' || !!token.controlledBy;

/** What each of these players is shown on the map, by `viewerKey`. A DM is not asked about. */
export async function shownTo(
  campaignId: string,
  row: ShownRow,
  viewers: readonly Viewer[],
  plane?: ReadonlyMap<string, boolean>
): Promise<Map<string, Shown>> {
  const shown = new Map<string, Shown>();
  const players = viewers.filter((viewer): viewer is Viewer & { userId: string } => viewer.role !== 'DM' && !!viewer.userId);
  if (players.length === 0) return shown;
  const spirits = plane ?? (await getSpiritVisibilityBatch(campaignId, players.map(({ userId }) => userId)));
  let whole: (SightMap & { updatedAt?: Date }) | null = 'wallSegments' in row ? (row as SightMap) : null;
  for (const viewer of players) {
    if (shown.has(viewerKey(viewer))) continue;
    const role = viewer.role ?? 'PLAYER';
    const spirit = spirits.get(viewer.userId) ?? false;
    const forRole = filterTokensByRole(row.tokens, role, spirit, viewer.userId);
    let sent = row.lightingEnabled ? sightKept.get(row, role, viewer.userId, spirit) : undefined;
    if (!sent) {
      if (row.lightingEnabled && !whole) whole = await prisma.map.findUnique({ where: { id: row.id }, select: TERRAIN });
      const board = whole ?? (row as SightMap);
      sent = new Set(tokensInSight({ ...board, fogEnabled: row.fogEnabled, fogData: row.fogData }, forRole, role, viewer.userId).map(({ id }) => id));
      // Kept only when the walls and lights are those of the same row.
      if (row.lightingEnabled && whole && +(whole.updatedAt ?? 0) === +(row.updatedAt ?? 0)) sightKept.set(row, role, viewer.userId, spirit, sent);
    }
    shown.set(viewerKey(viewer), { forRole, sent });
  }
  return shown;
}

export const viewerKey = ({ role, userId }: Viewer): string => `${role ?? 'PLAYER'}:${userId}`;

/** The tokens the turn order may name to a player: those they are sent, and the party's wherever it stands. */
export function tokensForOrder(row: Pick<ShownRow, 'tokens'>, { forRole, sent }: Shown): Token[] {
  const party = new Set(((Array.isArray(row.tokens) ? row.tokens : []) as Token[]).filter(ofTheParty).map(({ id }) => id));
  return forRole.filter(({ id }) => sent.has(id) || party.has(id));
}
