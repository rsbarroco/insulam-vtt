// ============================================
// The D&D rules a campaign builds its characters by
//
// What the reference document offers (species, backgrounds, feats, classes)
// with the campaign's own switches, and the sheet a set of choices makes.
// Mounted under /api/campaigns. Building stores nothing: the sheet that
// comes back is saved through POST /api/characters like any other.
//
// The rules of play themselves, as the document words them, are read here
// too: the text the table looks a rule up in. So are the text of one spell,
// and what combat makes of the actions a stat block writes.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignDM, campaignMember } from '../middleware/compose';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readCharacterRules } from '../utils/characterRules';
import { ActionListsSchema } from '../validators/actionReading';
import { BuildDraftSchema, CharacterChoicesSchema } from '../validators/characterBuild';
import { CLASSES, improvements, type Tracks } from '../rules/dnd/advancement';
import { allClasses } from '../rules/dnd/classes';
import { allBackgrounds, allFeats, featInCampaign, allSpecies } from '../rules/dnd/origins';
import { buildCharacter, classSkillChoices, featPointsRule } from '../rules/dnd/buildCharacter';
import { buildQuestions } from '../rules/dnd/buildQuestions';
import { choiceCatalogue, FEATURE_CHOICES } from '../rules/dnd/featureChoices';
import { hasSpeciesSpells, speciesSpellsOf } from '../rules/dnd/grantedSpells';
import { allRules, RULES_SOURCE } from '../rules/dnd/rulesText';
import { backgroundEquipment, classEquipment, weaponMasteryCount } from '../rules/dnd/startingEquipment';
import { classSpellcasting } from '../rules/dnd/spellChoices';
import { readStatBlockActions } from '../rules/dnd/actionReading';
import { allSpells, findSpell, SRD_ATTRIBUTION } from '../rules/dnd/spells';

const router = Router();

/**
 * The campaign's switches, or null for a campaign that is not set to D&D 5e.
 * A campaign with no system takes no D&D 5e characters (POST /api/characters
 * holds a character to its campaign's system), so it builds none.
 */
async function rulesOf(campaignId: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true, characterRules: true } });
  if (campaign?.gameSystem !== 'DND_5E') return null;
  return readCharacterRules(campaign.characterRules);
}

const NOT_DND = { error: 'Not Found', message: 'This campaign is not set to D&D 5e' };

/**
 * GET /api/campaigns/:campaignId/rules/dnd
 * Everything character creation chooses from, with the campaign's switches.
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId/rules/dnd', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rules = await rulesOf(req.params.campaignId);
    if (!rules) return res.status(404).json(NOT_DND);
    return res.status(200).json({
      source: 'System Reference Document 5.2.1',
      characterRules: rules,
      // A species whose lineage or legacy gives spells: by the option chosen ('' for none yet), the spells and the level each comes at.
      species: allSpecies().map((entry) =>
        hasSpeciesSpells(entry.name)
          ? {
              ...entry,
              spellsByLineage: Object.fromEntries(
                ['', ...(FEATURE_CHOICES.find((choice) => choice.species === entry.name)?.options.map((option) => option.label) ?? [])].map((label) => [
                  label,
                  speciesSpellsOf(entry.name, label || null),
                ])
              ),
            }
          : entry
      ),
      backgrounds: allBackgrounds().map((background) => ({ ...background, startingEquipment: backgroundEquipment(background) })),
      feats: allFeats().map((feat) => ({ ...featInCampaign(feat, rules), abilityPoints: featPointsRule(feat, rules) })),
      classes: allClasses().map((entry) => ({
        id: entry.id,
        name: entry.name,
        coreTraits: entry.coreTraits,
        hitDie: CLASSES[entry.name].hitDie,
        savingThrows: CLASSES[entry.name].saves,
        caster: CLASSES[entry.name].caster,
        skillChoices: classSkillChoices(entry.name),
        featuresByLevel: entry.featuresByLevel,
        subclass: entry.subclass.name,
        // The levels that give a feat or ability score points to a character of this class alone.
        improvements: improvements([entry.name] as Tracks, 20, rules),
        // The packages its starting equipment offers, read from its Core Traits.
        startingEquipment: classEquipment(entry.name),
        // How many kinds of weapons its Weapon Mastery covers, by level; all 0 without the feature.
        weaponMastery: Array.from({ length: 20 }, (_, index) => weaponMasteryCount(entry.name, index + 1)),
        // Its cantrips, prepared spells, highest spell level and always-prepared spells by level; null for a class that casts none.
        spellcasting: classSpellcasting(entry.name),
      })),
      // The spells of the reference document, for the classes' lists. Their text is asked for a spell at a time (below).
      spells: allSpells().map((spell) => ({
        id: spell.id,
        name: spell.name,
        level: spell.level,
        classes: spell.classes,
        school: spell.school,
        castingTime: spell.castingTime,
        ritual: spell.ritual,
        concentration: spell.concentration,
      })),
      // The options a feature or a species makes a character choose, and the name the sheet gets for each.
      featureChoices: choiceCatalogue(),
    });
  } catch (error) {
    logger.error('Error reading the D&D rules', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the rules' });
  }
});

/** Whether combat in this campaign goes by the D&D rules: it is set to D&D 5e, or to no system. */
async function fightsByDnd(campaignId: string): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true } });
  return campaign !== null && (campaign.gameSystem === null || campaign.gameSystem === 'DND_5E');
}

/**
 * GET /api/campaigns/:campaignId/rules/dnd/spells/:spellId
 * One spell of the reference document with its text. The catalogue above
 * lists every spell without it, which would be a third of a megabyte.
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId/rules/dnd/spells/:spellId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!(await rulesOf(req.params.campaignId))) return res.status(404).json(NOT_DND);
    const spell = findSpell(req.params.spellId);
    if (!spell) return res.status(404).json({ error: 'Not Found', message: 'The reference document has no such spell' });
    return res.status(200).json({ spell, attribution: SRD_ATTRIBUTION });
  } catch (error) {
    logger.error('Error reading a spell', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the spell' });
  }
});

/**
 * POST /api/campaigns/:campaignId/rules/dnd/read-actions
 * What combat resolves of the actions a stat block writes, entry by entry,
 * in plain words: for the DM who is writing them. Stores nothing.
 * Requires: Campaign DM
 */
router.post('/:campaignId/rules/dnd/read-actions', campaignDM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!(await fightsByDnd(req.params.campaignId))) return res.status(404).json(NOT_DND);
    const parsed = ActionListsSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return res.status(400).json({ error: 'Validation Error', message: issue ? `${issue.path.join('.') || 'actions'}: ${issue.message}` : 'Invalid actions' });
    }
    return res.status(200).json(readStatBlockActions(parsed.data));
  } catch (error) {
    logger.error('Error reading the actions of a stat block', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the actions' });
  }
});

/**
 * GET /api/campaigns/:campaignId/rules/dnd/reference
 * The rules of play, in the reference document's own words: every heading of
 * "Playing the Game" and of the "Rules Glossary" with what stands under it.
 * For a campaign set to D&D 5e or to no system, the ones the VTT resolves
 * combat for.
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId/rules/dnd/reference', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!(await fightsByDnd(req.params.campaignId))) return res.status(404).json(NOT_DND);
    return res.status(200).json({ source: RULES_SOURCE, license: 'CC-BY-4.0', sections: allRules() });
  } catch (error) {
    logger.error('Error reading the rules of play', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the rules' });
  }
});

/**
 * POST /api/campaigns/:campaignId/rules/dnd/build/questions
 * What the choices made so far give to choose, each with the options the
 * character can take now, and the parts of the choices the answers make.
 * Stores nothing.
 * Requires: Campaign membership (any role)
 */
router.post('/:campaignId/rules/dnd/build/questions', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rules = await rulesOf(req.params.campaignId);
    if (!rules) return res.status(404).json(NOT_DND);
    const parsed = BuildDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return res.status(400).json({ error: 'Validation Error', message: issue ? `${issue.path.join('.') || 'choices'}: ${issue.message}` : 'Invalid choices' });
    }
    return res.status(200).json(buildQuestions(parsed.data, rules));
  } catch (error) {
    logger.error('Error reading what a character still chooses', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to work out the choices' });
  }
});

/**
 * POST /api/campaigns/:campaignId/rules/dnd/build
 * The D&D 5e sheet a set of choices makes under the campaign's rules, or
 * everything wrong with the choices or left to choose. Stores nothing.
 * Requires: Campaign membership (any role)
 */
router.post('/:campaignId/rules/dnd/build', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rules = await rulesOf(req.params.campaignId);
    if (!rules) return res.status(404).json(NOT_DND);
    const parsed = CharacterChoicesSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue ? `${issue.path.join('.') || 'choices'}: ${issue.message}` : 'Invalid choices';
      return res.status(400).json({ error: 'Validation Error', message, errors: [message] });
    }
    const built = buildCharacter(parsed.data, rules);
    if (!built.ok) return res.status(400).json({ error: 'Validation Error', message: built.errors[0], errors: built.errors });
    // A choice the rules ask for and the player has not made would be missing from the sheet without a word.
    if (built.open.length > 0) {
      const errors = built.open.map(({ title, missing }) => `Still to choose: ${title}${missing > 1 ? ` (${missing} more)` : ''}`);
      return res.status(400).json({ error: 'Validation Error', message: errors[0], errors });
    }
    return res.status(200).json({ sheet: built.sheet, summary: built.summary });
  } catch (error) {
    logger.error('Error building a character', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to build the character' });
  }
});

export default router;
