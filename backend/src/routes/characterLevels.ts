// ============================================
// Gaining a level
//
// The rules decide (rules/dnd/levelUp.ts): these routes say what a level
// asks and changes, and save it. The client sends answers, never a sheet.
//
// A character in a running fight does not gain a level: its turn, its
// spent slots and the effects on it were counted with the level it had, and
// by the rules experience is given after the encounter. The DM may say
// otherwise (`duringFight`), and what is spent then stays spent.
// ============================================

import { Router, type Response } from 'express';
import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { authenticated } from '../middleware/compose';
import type { AuthenticatedRequest } from '../middleware/rbac';
import { rollDie } from '../rules/dnd/d20';
import { planLevel, type LevelPlan } from '../rules/dnd/levelUp';
import { announceSheetSaved, characterEditAccess } from '../services/characterEdits';
import { readCharacterRules, type CharacterRules } from '../utils/characterRules';
import { characterForReader } from '../utils/keeperNotes';
import logger from '../utils/logger';
import { readJsonObject, readTokens, toJson } from '../utils/prisma-json';
import { migrateLegacySheetFields } from '../utils/sheetFieldMigrations';
import { validateCharacterData } from '../validators/game-systems';
import { LevelPreviewSchema, LevelUpSchema } from '../validators/characterLevel';
import { getState } from '../websocket/initiativeState';

const router = Router();

const NOT_DND = { error: 'Bad Request', message: 'Only a D&D 5e character gains levels here' };
const CHANGED = {
  error: 'Conflict',
  code: 'CHARACTER_CHANGED',
  message: 'This character was changed after you loaded it. Load it again and make your change on the new version.',
};
const IN_FIGHT = {
  error: 'Conflict',
  code: 'IN_FIGHT',
  message: 'This character is in a running fight. Gain the level when it is over, or ask the DM to.',
};

/** The campaign's rules for characters; the defaults for a character in none, as a new campaign has them. */
async function rulesFor(campaignId: string | null): Promise<CharacterRules> {
  const campaign = campaignId ? await prisma.campaign.findUnique({ where: { id: campaignId }, select: { characterRules: true } }) : null;
  return readCharacterRules(campaign?.characterRules);
}

/** Whether one of the character's tokens is in the order of its campaign's running fight. */
async function inRunningFight(character: Pick<Character, 'id' | 'campaignId'>): Promise<boolean> {
  if (!character.campaignId) return false;
  const state = getState(character.campaignId);
  if (!state.active) return false;
  const fighting = new Set(state.combatants.map((entry) => entry.tokenId));
  const maps = await prisma.map.findMany({
    where: { campaignId: character.campaignId, id: { in: [...new Set(state.combatants.map((entry) => entry.mapId))] } },
    select: { tokens: true },
  });
  return maps.some((map) => readTokens(map.tokens).some((token) => token.characterId === character.id && fighting.has(token.id)));
}

const sheetOf = (character: Character) => readJsonObject(migrateLegacySheetFields('DND_5E', character.data) as Character['data']) ?? {};

/** A plan as the client shows it. The sheet it makes is saved here and never sent for the client to save. */
const shown = ({ sheet: _sheet, rolled: _rolled, ...plan }: LevelPlan) => plan;

/**
 * POST /api/characters/:id/level-up/preview
 * What the character's next level asks, with the answers given so far, and
 * what it changes on the sheet. Stores nothing.
 * Requires: Authentication
 * Authorization: Character owner OR campaign DM, as for saving the sheet
 */
router.post('/:id/level-up/preview', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const parsed = LevelPreviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid answers' });
    const character = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!character) return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    const access = await characterEditAccess(character, userId, 'level up');
    if (!access.ok) return res.status(access.status).json({ error: access.error, message: access.message });
    if (character.gameSystem !== 'DND_5E') return res.status(400).json(NOT_DND);

    const planned = planLevel(sheetOf(character), await rulesFor(character.campaignId), parsed.data.answers);
    if (!planned.ok) return res.status(422).json({ error: 'Unprocessable', code: 'CANNOT_LEVEL', message: planned.reason });
    const inFight = await inRunningFight(character);
    return res.status(200).json({
      ...shown(planned.plan),
      ready: planned.plan.sheet !== null,
      updatedAt: character.updatedAt,
      // In a running fight, and whether this person can say it gains the level all the same.
      inFight,
      mayDuringFight: inFight && access.keeper,
    });
  } catch (error) {
    logger.error('Error planning a level', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to work out the level' });
  }
});

/**
 * POST /api/characters/:id/level-up
 * Gain the level: checked again from the answers, the Hit Die rolled here
 * when that was chosen, and saved on the version of the character previewed.
 * Requires: Authentication
 * Authorization: Character owner OR campaign DM, as for saving the sheet;
 * in a running fight, the DM alone and only with `duringFight`
 */
router.post('/:id/level-up', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const parsed = LevelUpSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid answers' });
    const { answers, updatedAt, duringFight } = parsed.data;
    const character = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!character) return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    const access = await characterEditAccess(character, userId, 'level up');
    if (!access.ok) return res.status(access.status).json({ error: access.error, message: access.message });
    if (character.gameSystem !== 'DND_5E') return res.status(400).json(NOT_DND);
    if ((await inRunningFight(character)) && !(access.keeper && duringFight)) return res.status(409).json(IN_FIGHT);
    if (character.updatedAt.getTime() !== new Date(updatedAt).getTime()) return res.status(409).json(CHANGED);

    // Whatever is missing or wrong is said before a die is rolled, so a refusal never shows one.
    const rules = await rulesFor(character.campaignId);
    const sheet = sheetOf(character);
    const checked = planLevel(sheet, rules, answers);
    if (!checked.ok) return res.status(422).json({ error: 'Unprocessable', code: 'CANNOT_LEVEL', message: checked.reason });
    if (!checked.plan.sheet) {
      const errors = [...checked.plan.errors, ...checked.plan.open.map((title) => `Still to choose: ${title}`)];
      return res.status(400).json({ error: 'Validation Error', message: errors[0], errors });
    }
    const made = planLevel(sheet, rules, answers, rollDie);
    if (!made.ok || !made.plan.sheet) throw new Error('A level that was complete is not any more');

    const valid = validateCharacterData('DND_5E', made.plan.sheet);
    if (!valid.success) {
      const issue = valid.errors.issues[0];
      return res.status(400).json({
        error: 'Validation Error',
        message: `The sheet has something it cannot be saved with (${issue?.path.join('.')}: ${issue?.message}). Open it, correct it and try again.`,
      });
    }
    // Saved on the version it was worked out from: a change in between, by the table or another page, is not written over.
    const { count } = await prisma.character.updateMany({ where: { id: character.id, updatedAt: character.updatedAt }, data: { data: toJson(valid.data) } });
    if (count === 0) return res.status(409).json(CHANGED);
    const saved = await prisma.character.findUniqueOrThrow({ where: { id: character.id }, include: { campaign: { select: { id: true, name: true } } } });
    await announceSheetSaved(saved, character.data, userId, false);

    return res.status(200).json({
      character: characterForReader(saved, access.keeper),
      level: made.plan.level,
      changes: made.plan.changes,
      notes: made.plan.notes,
      ...(made.plan.rolled ? { rolled: made.plan.rolled } : {}),
    });
  } catch (error) {
    logger.error('Error gaining a level', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to gain the level' });
  }
});

export default router;
