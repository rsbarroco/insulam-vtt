// ============================================
// Scene stamps: areas of a built scene the DM saved, to put down again on any
// map of the campaign. Cut and pasted in the browser (utils/sceneStamp.ts);
// kept here, for the DM's eyes only: a stamp can be of a place the players
// have not been to.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignDM } from '../middleware/compose';
import { prisma } from '../config/database';
import { checkStamp, STAMP_LIMITS } from '../utils/sceneStamp';
import { toJson } from '../utils/prisma-json';
import logger from '../utils/logger';

const router = Router();

const FIELDS = { id: true, name: true, data: true } as const;

/** A stored stamp as it is sent; null when it cannot be read any more. */
function shown(row: { id: string; name: string; data: unknown }) {
  const checked = checkStamp(row.data);
  return checked.ok ? { id: row.id, name: row.name, stamp: checked.value } : null;
}

/**
 * GET /api/campaigns/:campaignId/scene-stamps
 * The campaign's stamps, oldest first (DM only).
 */
router.get('/:campaignId/scene-stamps', campaignDM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await prisma.sceneStamp.findMany({
      where: { campaignId: req.params.campaignId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: FIELDS,
    });
    return res.status(200).json({ stamps: rows.map(shown).filter(Boolean) });
  } catch (error) {
    logger.error('Error fetching scene stamps', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch stamps' });
  }
});

/**
 * POST /api/campaigns/:campaignId/scene-stamps
 * Save an area as a stamp (DM only). Body: { name, stamp: SceneStamp }.
 */
router.post('/:campaignId/scene-stamps', campaignDM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > STAMP_LIMITS.maxNameLength) {
      return res.status(400).json({
        error: 'Validation Error',
        message: `A stamp needs a name of 1 to ${STAMP_LIMITS.maxNameLength} characters`,
      });
    }
    const checked = checkStamp(req.body?.stamp);
    if (!checked.ok) return res.status(400).json({ error: 'Validation Error', message: checked.message });
    const kept = await prisma.sceneStamp.count({ where: { campaignId } });
    if (kept >= STAMP_LIMITS.perCampaign) {
      return res.status(400).json({
        error: 'Validation Error',
        message: `A campaign keeps ${STAMP_LIMITS.perCampaign} stamps. Delete one to make room.`,
      });
    }
    const row = await prisma.sceneStamp.create({ data: { campaignId, name, data: toJson(checked.value) }, select: FIELDS });
    return res.status(201).json({ stamp: shown(row) });
  } catch (error) {
    logger.error('Error saving a scene stamp', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the stamp' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/scene-stamps/:stampId
 * Delete a stamp (DM only). What was put down from it stays.
 */
router.delete('/:campaignId/scene-stamps/:stampId', campaignDM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, stampId } = req.params;
    const gone = await prisma.sceneStamp.deleteMany({ where: { id: stampId, campaignId } });
    if (gone.count === 0) return res.status(404).json({ error: 'Not Found', message: 'Stamp not found' });
    return res.status(200).json({ message: 'Stamp deleted' });
  } catch (error) {
    logger.error('Error deleting a scene stamp', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete the stamp' });
  }
});

export default router;
