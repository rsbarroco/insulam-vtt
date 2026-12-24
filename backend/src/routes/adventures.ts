/**
 * Adventures: ordered scenes over the campaign's prepared maps.
 *
 * The DM prepares and runs them here. A member reads one thing, `GET /table`:
 * what the table is being shown. Everything else of an adventure (its notes,
 * its secret objectives, the scenes still to come) answers the DM alone.
 */

import { Router, type NextFunction, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import type { z } from 'zod';
import { campaignDM, campaignMember } from '../middleware/compose';
import type { AuthenticatedRequest } from '../middleware/rbac';
import { prisma } from '../config/database';
import { uploadLimiter } from './assets';
import { CharacterLimitReached, CHARACTER_LIMIT_REACHED } from './characters';
import { AdventureFileProblem } from '../adventures/adventureFile';
import { sampleAdventure } from '../adventures/sample';
import {
  AdventureRefusal,
  addScene,
  createAdventure,
  deleteAdventure,
  deleteScene,
  dmView,
  editAdventure,
  editScene,
  exportAdventure,
  goToScene,
  importAdventure,
  listAdventures,
  readAdventureUpload,
  startSceneFight,
  tableView,
} from '../services/adventures';
import { takeReadyCharacter } from '../services/readyCharacters';
import { ADVENTURE_LIMITS, AdventureEditSchema, GoSchema, NewAdventureSchema, NewSceneSchema, SceneEditSchema } from '../validators/adventures';
import { MULTIPART_FIELD_LIMITS, MULTIPART_NAME_CHARSET } from '../utils/multipartLimits';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

/** A handler whose refusals are answered as such, and anything else as a failure to do `what`. */
function answer(what: string, handler: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      return await handler(req, res);
    } catch (error) {
      if (error instanceof AdventureRefusal) {
        return res.status(error.status).json({ error: error.error, message: error.message, ...(error.code ? { code: error.code } : {}) });
      }
      if (error instanceof AdventureFileProblem) return res.status(400).json({ error: 'Validation Error', message: error.message });
      if (error instanceof CharacterLimitReached) return res.status(400).json({ error: 'Validation Error', message: CHARACTER_LIMIT_REACHED });
      logger.error(`Error: ${what}`, { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: `Failed to ${what}` });
    }
  };
}

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  throw new AdventureRefusal(400, 'Validation Error', parsed.error.issues[0]?.message ?? 'Invalid request');
}

/** The adventure as the DM sees it now, for the answer of every change. */
async function seen(campaignId: string, id: string) {
  const adventure = await prisma.adventure.findFirst({ where: { id, campaignId } });
  if (!adventure) throw new AdventureRefusal(404, 'Not Found', 'Adventure not found');
  return { adventure: await dmView(campaignId, adventure) };
}

/**
 * GET /api/campaigns/:campaignId/adventures
 * Every adventure with its scenes. DM only.
 */
router.get(
  '/',
  campaignDM,
  answer('read the adventures', async (req, res) => res.json({ adventures: await listAdventures(req.params.campaignId) }))
);

/**
 * GET /api/campaigns/:campaignId/adventures/table
 * What the table is shown: the text being read aloud, the open objectives of
 * the scene it is in, and the ready characters nobody has taken. Any member.
 */
router.get(
  '/table',
  campaignMember,
  answer('read the scene', async (req, res) => res.json({ table: await tableView(req.params.campaignId) }))
);

/**
 * POST /api/campaigns/:campaignId/adventures
 * A new adventure with no scenes. Body: { name, description? }. DM only.
 */
router.post(
  '/',
  campaignDM,
  answer('create the adventure', async (req, res) => {
    const { campaignId } = req.params;
    const created = await createAdventure(campaignId, read(NewAdventureSchema, req.body));
    return res.status(201).json(await seen(campaignId, created.id));
  })
);

/**
 * POST /api/campaigns/:campaignId/adventures/sample
 * Add the adventure that comes with the app, with its maps. DM only, in a
 * D&D 5e campaign.
 */
router.post(
  '/sample',
  campaignDM,
  answer('add the sample adventure', async (req, res) => {
    const { campaignId } = req.params;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true } });
    if (campaign?.gameSystem !== 'DND_5E') throw new AdventureRefusal(400, 'Validation Error', 'The sample adventure is for a D&D 5e campaign');
    const created = await importAdventure(campaignId, sampleAdventure());
    return res.status(201).json(await seen(campaignId, created.id));
  })
);

const upload = multer({
  ...MULTIPART_NAME_CHARSET,
  // Read in memory: a file is a few megabytes at most, and is checked at once.
  storage: multer.memoryStorage(),
  limits: { fileSize: ADVENTURE_LIMITS.fileBytes, files: 1, ...MULTIPART_FIELD_LIMITS },
}).single('file');

const receiveFile: RequestHandler<Record<string, string>> = (req, res, next: NextFunction) => {
  upload(req as never, res as never, (error: unknown) => {
    if (!error) return next();
    const tooLarge = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'File Too Large' : 'Validation Error',
      message: tooLarge ? `An adventure file can be at most ${ADVENTURE_LIMITS.fileBytes / (1024 * 1024)} MB.` : 'Send one file, in a form field called "file".',
    });
  });
};

/**
 * POST /api/campaigns/:campaignId/adventures/import
 * An adventure from a file an export made. Multipart, field `file`. DM only.
 */
router.post(
  '/import',
  campaignDM,
  uploadLimiter,
  receiveFile,
  answer('import the adventure', async (req, res) => {
    const { campaignId } = req.params;
    const file = (req as { file?: Express.Multer.File }).file;
    if (!file) throw new AdventureRefusal(400, 'Validation Error', 'Send one file, in a form field called "file".');
    const created = await importAdventure(campaignId, readAdventureUpload(file.buffer));
    return res.status(201).json(await seen(campaignId, created.id));
  })
);

/**
 * GET /api/campaigns/:campaignId/adventures/:id/export
 * The adventure as a file: its scenes and their maps, with the monsters and
 * without the players' tokens, pictures or what happened in play. DM only.
 */
router.get(
  '/:id/export',
  campaignDM,
  answer('export the adventure', async (req, res) => {
    const file = await exportAdventure(req.params.campaignId, req.params.id);
    const text = JSON.stringify(file);
    if (Buffer.byteLength(text) > ADVENTURE_LIMITS.fileBytes) {
      throw new AdventureRefusal(400, 'Limit Exceeded', `This adventure makes a file over ${ADVENTURE_LIMITS.fileBytes / (1024 * 1024)} MB, which no campaign could import. Split it in two.`);
    }
    const name = file.name.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 60) || 'adventure';
    res.setHeader('Content-Disposition', `attachment; filename="${name}.adventure.json"`);
    return res.type('application/json').send(text);
  })
);

/**
 * PUT /api/campaigns/:campaignId/adventures/:id
 * Change its name, description, order of scenes, who travels with the party,
 * whether the current scene's text is shown, or stop offering its characters.
 * DM only.
 */
router.put(
  '/:id',
  campaignDM,
  answer('save the adventure', async (req, res) => {
    const { campaignId, id } = req.params;
    await editAdventure(campaignId, id, read(AdventureEditSchema, req.body));
    return res.json(await seen(campaignId, id));
  })
);

/**
 * DELETE /api/campaigns/:campaignId/adventures/:id
 * Delete an adventure. Its maps stay in the campaign. DM only.
 */
router.delete(
  '/:id',
  campaignDM,
  answer('delete the adventure', async (req, res) => {
    await deleteAdventure(req.params.campaignId, req.params.id);
    return res.json({ message: 'Adventure deleted' });
  })
);

/**
 * POST /api/campaigns/:campaignId/adventures/:id/scenes
 * Add a scene at the end, on one of the campaign's maps or on a copy of it.
 * DM only.
 */
router.post(
  '/:id/scenes',
  campaignDM,
  answer('add the scene', async (req, res) => {
    const { campaignId, id } = req.params;
    const scene = await addScene(campaignId, id, read(NewSceneSchema, req.body));
    return res.status(201).json({ ...(await seen(campaignId, id)), sceneId: scene.id });
  })
);

/**
 * PUT /api/campaigns/:campaignId/adventures/:id/scenes/:sceneId
 * Change any of a scene's fields; a list sent replaces the one stored. DM only.
 */
router.put(
  '/:id/scenes/:sceneId',
  campaignDM,
  answer('save the scene', async (req, res) => {
    const { campaignId, id, sceneId } = req.params;
    await editScene(campaignId, id, sceneId, read(SceneEditSchema, req.body));
    return res.json(await seen(campaignId, id));
  })
);

/**
 * DELETE /api/campaigns/:campaignId/adventures/:id/scenes/:sceneId
 * Delete a scene. Its map stays in the campaign. DM only.
 */
router.delete(
  '/:id/scenes/:sceneId',
  campaignDM,
  answer('delete the scene', async (req, res) => {
    const { campaignId, id, sceneId } = req.params;
    await deleteScene(campaignId, id, sceneId);
    return res.json(await seen(campaignId, id));
  })
);

/**
 * POST /api/campaigns/:campaignId/adventures/:id/scenes/:sceneId/go
 * Bring the table to a scene: its map, and the party's tokens on its entry
 * squares. Body: { showText?, endFight? }. Answers 409 with code
 * FIGHT_RUNNING while creatures are in the tracker and `endFight` is not
 * set. DM only.
 */
router.post(
  '/:id/scenes/:sceneId/go',
  campaignDM,
  answer('go to the scene', async (req, res) => {
    const { campaignId, id, sceneId } = req.params;
    await goToScene(campaignId, id, sceneId, read(GoSchema, req.body));
    return res.json(await seen(campaignId, id));
  })
);

/**
 * POST /api/campaigns/:campaignId/adventures/:id/scenes/:sceneId/fight
 * Put the scene's hostile creatures and the party in the initiative tracker.
 * DM only, for the scene the table is in.
 */
router.post(
  '/:id/scenes/:sceneId/fight',
  campaignDM,
  answer('start the fight', async (req, res) => {
    const { campaignId, id, sceneId } = req.params;
    return res.json(await startSceneFight(campaignId, id, sceneId));
  })
);

/**
 * POST /api/campaigns/:campaignId/adventures/:id/characters/:index/take
 * Take one of the adventure's ready characters: it is built under the
 * campaign's rules and is the caller's own from then on. A player or the DM.
 */
router.post(
  '/:id/characters/:index/take',
  campaignMember,
  answer('take the character', async (req, res) => {
    const { campaignId, id, index } = req.params;
    if (req.campaignMembership!.role === 'SPECTATOR') throw new AdventureRefusal(403, 'Forbidden', 'A spectator has no character');
    if (!/^\d{1,2}$/.test(index)) throw new AdventureRefusal(404, 'Not Found', 'That character is not offered');
    const { id: characterId, name } = await takeReadyCharacter(campaignId, id, Number(index), req.session.userId!);
    return res.status(201).json({ character: { id: characterId, name } });
  })
);

export default router;
