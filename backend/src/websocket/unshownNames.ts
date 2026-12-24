// ============================================
// What each player may read of a fight in words
//
// A creature out of a player's sight is not on their map nor in their turn
// order (shownTokens.ts). The lines the server writes of a fight are treated
// as those about a creature the DM has hidden: a line that names it is not
// sent to that player. Only a blow out of the dark is, as an unknown
// creature's, when all it lands on is theirs to see; and a question to their
// character says "an unseen creature". Lines are written in dozens of places, so this is asked where
// they are sent, by the names of the creatures on the map.
// ============================================

import { prisma } from '../config/database';
import { allSpells } from '../rules/dnd/spells';
import { masked, unknownIn, withoutNames, type Names, type Told } from '../utils/tableLines';
import type { CombatPlay } from './combatPlay';
import { SHOWN_COLUMNS, shownTo, tokensForOrder, viewerKey } from './shownTokens';
import type { Token } from './shared';

/** The names a player knows, and the creatures they are shown by id. */
interface TheirNames extends Names {
  shown: ReadonlyMap<string, string>;
  unshown: ReadonlyMap<string, string>;
}

/** Each player's names on the map the table is on: which they are shown, and which they are not. Nobody online or not is left out. */
export async function namesFor(campaignId: string, only?: string): Promise<Map<string, TheirNames>> {
  const names = new Map<string, TheirNames>();
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { currentMapId: true, memberships: { where: { role: { not: 'DM' }, ...(only ? { userId: only } : {}) }, select: { userId: true, role: true } } },
  });
  if (!campaign?.currentMapId || campaign.memberships.length === 0) return names;
  const map = await prisma.map.findUnique({ where: { id: campaign.currentMapId }, select: SHOWN_COLUMNS });
  if (!map) return names;
  const all = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
  const shown = await shownTo(campaignId, map, campaign.memberships);
  for (const member of campaign.memberships) {
    const theirs = shown.get(viewerKey(member));
    const told = theirs ? tokensForOrder(map, theirs) : [];
    const known = new Set(told.map(({ name }) => name));
    const unknown = new Set(all.map(({ name }) => name).filter((name) => name && !known.has(name)));
    // "Mage Armor" is not the Mage in the next room.
    for (const { name } of unknown.size > 0 ? allSpells() : []) if ([...unknown].some((other) => name !== other && name.includes(other))) known.add(name);
    const shownIds = new Map(told.map(({ id, name }) => [id, name]));
    const unshown = new Map(all.filter(({ id }) => !shownIds.has(id)).map(({ id, name }) => [id, name]));
    names.set(member.userId, { unknown, known, shown: shownIds, unshown });
  }
  return names;
}

/** What each player is told of a line of the log or the chat, given its words and what it looks like on the board. */
export async function toldOf(campaignId: string, words: Record<string, string>, play?: CombatPlay | null): Promise<Told> {
  const told: Told = { withheldFrom: [], sentAs: {} };
  for (const [userId, names] of await namesFor(campaignId)) {
    const found = new Set(Object.values(words).flatMap((text) => unknownIn(text, names)));
    if (found.size === 0) continue;
    const striker = play?.by !== undefined ? names.unshown.get(play.by) : undefined;
    const lands = !!play && play.targets.length > 0 && play.targets.every(({ id }) => names.shown.has(id));
    if (lands && striker !== undefined && [...found].every((name) => name === striker)) {
      told.sentAs[userId] = Object.fromEntries(Object.entries(words).map(([key, text]) => [key, masked(text, names)]));
    } else told.withheldFrom.push(userId);
  }
  return told;
}

/** A roll the DM makes by hand: sent to everyone, a creature they are not shown as an unknown one. */
export async function toldAsUnknown(campaignId: string, words: Record<string, string>): Promise<Told> {
  const sentAs: Told['sentAs'] = {};
  for (const [userId, names] of await namesFor(campaignId)) {
    if (Object.values(words).some((text) => unknownIn(text, names).length > 0)) {
      sentAs[userId] = Object.fromEntries(Object.entries(words).map(([key, text]) => [key, masked(text, names)]));
    }
  }
  return { withheldFrom: [], sentAs };
}

/** A question as its player may read it. */
export async function questionFor(campaignId: string, userId: string, text: string): Promise<string> {
  const names = (await namesFor(campaignId, userId)).get(userId);
  return names ? withoutNames(text, names, { first: 'An unseen creature', later: 'an unseen creature' }) : text;
}
