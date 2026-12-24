// ============================================
// The database side of keeping a fight across a restart (fightStore.ts)
// ============================================

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { databaseBeingReplaced } from '../services/restoreState';
import type { FightRows } from './fightStore';

/** Nothing is written while a restore replaces the database; the store tries again, or forgets when the restore is done. */
function refuseDuringRestore(): void {
  if (databaseBeingReplaced()) throw new Error('The database is being replaced');
}

export const fightRows: FightRows = {
  async read(campaignId) {
    return prisma.campaignFight.findUnique({ where: { campaignId }, select: { version: true, state: true } });
  },

  async write(campaignId, version, state) {
    refuseDuringRestore();
    const data = { version, state: JSON.parse(state) as Prisma.InputJsonValue };
    try {
      await prisma.campaignFight.upsert({ where: { campaignId }, create: { campaignId, ...data }, update: data, select: { version: true } });
      return true;
    } catch (error) {
      // The campaign has been deleted, and its fight with it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') return false;
      throw error;
    }
  },

  async remove(campaignId) {
    refuseDuringRestore();
    await prisma.campaignFight.deleteMany({ where: { campaignId } });
  },
};
