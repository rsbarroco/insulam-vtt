// ============================================
// First aid (SRD 5.2.1, "Stabilizing a Character"): "You can take the Help
// action to try to stabilize a creature with 0 Hit Points, which requires a
// successful DC 10 Wisdom (Medicine) check."
//
// The check is `combat.check`'s, so whatever bears on an ability check bears
// on this one. Here is what comes before it (who may, on whom, from where)
// and after it: the sheet marked Stable. Only a creature with a character
// sheet keeps death saves; any other at 0 Hit Points is dead.
//
// The Healer's Kit is the table's: the reference data names the kit in a
// background's equipment and gives no text for what it does.
// ============================================

import type { Server } from 'socket.io';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { extractCharacterHp } from '../../utils/characterHp';
import { isDying, readDeathSaves } from '../../rules/dnd/deathSaves';
import { canAct, readConditions } from '../../rules/dnd/conditions';
import { distanceFeet } from '../../utils/boardSight';
import { noClearPath } from '../../utils/clearPath';
import { readTileHeights } from '../../utils/tileHeights';
import { getState, someoneActing } from '../initiativeState';
import type { AuthenticatedSocket } from '../auth';
import type { Token } from '../shared';
import { bestEffort, emitCharacterUpdated } from '../utils';
import { combatant, keptFrom, sheetOf, standing, type currentMapOf } from './combat';

/** The Difficulty Class of the Medicine check that makes a dying creature Stable. */
export const FIRST_AID_DC = 10;
const REACH_FEET = 5;
const DND = 'DND_5E';

type CombatMap = NonNullable<Awaited<ReturnType<typeof currentMapOf>>>;

/** The creature first aid is given to, or why it cannot be: nothing is rolled or spent before this. */
export async function firstAidPatient(
  socket: AuthenticatedSocket,
  campaignId: string,
  map: CombatMap,
  tokens: readonly Token[],
  helper: Token,
  targetId: string
): Promise<Token | { error: string }> {
  const patient = tokens.find((t) => t.id === targetId);
  if (
    !patient ||
    patient.id === helper.id ||
    patient.layer !== helper.layer ||
    keptFrom(socket, patient, map)
  ) {
    return { error: 'That creature is not on the map' };
  }
  if (!canAct(readConditions(combatant(helper, await sheetOf(helper, campaignId)).conditions))) {
    return { error: `${helper.name} is Incapacitated and cannot act` };
  }
  const sheet = await sheetOf(patient, campaignId);
  const hp = sheet ? extractCharacterHp(DND, sheet) : (patient.hp ?? null);
  if (!hp || hp.current > 0) return { error: `${patient.name} is not at 0 Hit Points` };
  const saves = readDeathSaves(sheet?.deathSaves);
  if (!sheet || saves.failures >= 3)
    return { error: `${patient.name} is dead, and first aid does not raise the dead` };
  if (saves.successes >= 3) return { error: `${patient.name} is Stable already` };

  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  if (distanceFeet(standing(helper), standing(patient), board) > REACH_FEET) {
    return { error: `${patient.name} is more than ${REACH_FEET} feet from ${helper.name}` };
  }
  const behind = noClearPath(helper, patient, map);
  if (behind) return { error: behind };

  // The Help action, on the helper's own turn; the DM may overrule, as for Help in an attack.
  const combat = getState(campaignId);
  if (combat.active && socket.role !== 'DM') {
    if (!someoneActing(combat) || combat.currentTokenId !== helper.id || !combat.turn) {
      return { error: 'First aid is the Help action, on the helper’s own turn' };
    }
    if (combat.turn.action !== null)
      return { error: `${helper.name} has taken its action this turn` };
  }
  return patient;
}

/**
 * Mark a character's sheet Stable and tell the table. False when it is no
 * longer dying: healed, dead, or stabilized by another meanwhile.
 */
export async function stabilize(
  io: Server,
  campaignId: string,
  characterId: string
): Promise<boolean> {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const sheet = (fresh?.data ?? null) as Record<string, unknown> | null;
    const hp = extractCharacterHp(DND, sheet);
    if (!sheet || !hp || !isDying(hp.current, readDeathSaves(sheet.deathSaves))) return null;
    return tx.character.update({
      where: { id: characterId },
      data: { data: toJson({ ...sheet, deathSaves: { successes: 3, failures: 0 } }) },
    });
  });
  if (!updated) return false;
  const hp = extractCharacterHp(DND, updated.data as Record<string, unknown>);
  if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp });
  await bestEffort('sheet after a creature was stabilized', () =>
    emitCharacterUpdated(campaignId, updated, {
      characterId,
      userId: updated.userId,
      tokensChanged: false,
    })
  );
  return true;
}
