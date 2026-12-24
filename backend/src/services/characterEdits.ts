// ============================================
// Changing a character's sheet: who may, and telling its table
//
// Shared by the sheet's own save (routes/characters.ts) and by gaining a
// level (routes/characterLevels.ts), so the two cannot disagree about either.
// ============================================

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { mayReadCharacter, ownerStillIn } from '../utils/characterCampaign';
import { extractCharacterHp, sameCharacterHp } from '../utils/characterHp';
import logger from '../utils/logger';
import { readJsonObject } from '../utils/prisma-json';
import { broadcastToCampaign, emitCharacterUpdated } from '../websocket/utils';

export type EditAccess =
  | { ok: true; /** The DM of the character's campaign. */ keeper: boolean }
  | { ok: false; status: 403 | 404; error: string; message: string };

/**
 * Whether a user may change a character: its owner, or the DM of its campaign.
 * Someone who may not read it is answered as if it were not there.
 */
export async function characterEditAccess(
  character: { userId: string; campaignId: string | null },
  userId: string,
  verb: 'edit' | 'level up'
): Promise<EditAccess> {
  if (!(await mayReadCharacter(character, userId))) {
    return { ok: false, status: 404, error: 'Not Found', message: 'Character not found' };
  }
  // A spectator in that campaign may not edit even their own character: a
  // token bound to it follows the sheet on every screen (its bar, its
  // downed fade, its picture), and spectators change nothing at the table.
  const membership = character.campaignId
    ? await prisma.campaignMembership.findUnique({
        where: { userId_campaignId: { userId, campaignId: character.campaignId } },
      })
    : null;
  if (membership?.role === 'SPECTATOR') {
    return { ok: false, status: 403, error: 'Forbidden', message: `Spectators cannot ${verb} a character in this campaign` };
  }
  const keeper = membership?.role === 'DM';
  const allowed =
    character.userId === userId || (keeper && character.campaignId !== null && (await ownerStillIn(character.userId, character.campaignId)));
  if (!allowed) return { ok: false, status: 403, error: 'Forbidden', message: `You do not have permission to ${verb} this character` };
  return { ok: true, keeper };
}

/**
 * Tell a character's campaign that its sheet was saved, and return that
 * campaign's id; null when there is none to tell. A character whose owner was
 * removed and still names the campaign is not that table's to read.
 * Never throws for a failed broadcast: the save is made.
 */
export async function announceSheetSaved(
  saved: Character,
  previousData: Prisma.JsonValue,
  userId: string,
  tokensChanged: boolean
): Promise<string | null> {
  const campaignId = saved.campaignId && (await ownerStillIn(saved.userId, saved.campaignId)) ? saved.campaignId : null;
  if (!campaignId) return null;
  try {
    await emitCharacterUpdated(campaignId, saved, {
      characterId: saved.id,
      userId,
      // Lets the map refetch only when a token actually changed, rather
      // than on every sheet save — HP edits broadcast through here too.
      tokensChanged,
    });

    // Hit points additionally go out as `character.hp.updated`, the narrow
    // event the campaign screen's HP cache is built on — it feeds both the
    // roster cards and the HP bars drawn on map tokens.
    //
    // Until this was added, only the roster's own +/- control emitted it,
    // from a WebSocket handler. Editing HP on the sheet took the REST route
    // instead, so the new value reached the database and the broadcast above
    // but never the cache, and the campaign screen went on showing the old
    // number until the page was refreshed and the roster refetched.
    //
    // Sent only when the value really moved: every roster card and token bar
    // re-renders on this, and most sheet saves do not touch hit points.
    const previousHp = extractCharacterHp(saved.gameSystem, readJsonObject(previousData));
    const currentHp = extractCharacterHp(saved.gameSystem, readJsonObject(saved.data));
    if (currentHp && !sameCharacterHp(previousHp, currentHp)) {
      broadcastToCampaign(campaignId, 'character.hp.updated', { characterId: saved.id, hp: currentHp });
    }
  } catch (error) {
    logger.error('Failed to broadcast character update', { err: error });
  }
  return campaignId;
}
