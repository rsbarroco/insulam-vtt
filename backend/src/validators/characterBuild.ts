// ============================================
// The choices a character is built from, as a client sends them
// ============================================

import { z } from 'zod';
import { CLASS_NAMES } from '../rules/dnd/advancement';
import { SKILLS } from '../rules/dnd/skills';
import { AnswersSchema } from './characterLevel';

const ability = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
const name = z.string().trim().min(1).max(200);
const points = z.partialRecord(ability, z.number().int().min(0).max(2));
const scores = z.object(Object.fromEntries(ability.options.map((key) => [key, z.number().int().min(1).max(30)])) as Record<
  (typeof ability.options)[number],
  z.ZodNumber
>);

export const CharacterChoicesSchema = z
  .object({
    name,
    species: name,
    background: name,
    classes: z.array(z.enum(CLASS_NAMES)).min(1).max(2),
    level: z.number().int().min(1).max(20),
    abilityScores: scores,
    backgroundIncreases: points,
    originFeat: name,
    skills: z.array(z.enum(Object.keys(SKILLS) as [keyof typeof SKILLS, ...Array<keyof typeof SKILLS>])).max(18),
    improvements: z
      .array(z.object({ level: z.number().int().min(1).max(20), feat: name, featPoints: points.optional(), abilityPoints: points.optional() }).strict())
      .max(40),
    // By choice id, the labels of the options taken (rules/dnd/featureChoices.ts).
    featureChoices: z.record(z.string().trim().min(1).max(60), z.array(name).max(40)).optional(),
    // The option letters of the starting equipment of the first class and of the background.
    equipment: z.object({ class: z.string().trim().min(1).max(2), background: z.string().trim().min(1).max(2) }).strict().optional(),
    // The kinds of weapons carried whose mastery property the character uses.
    masteries: z.array(name).max(6).optional(),
    // Each casting class's cantrips and prepared spells, and a Wizard's spellbook (rules/dnd/spellChoices.ts).
    spells: z
      .array(
        z
          .object({
            class: z.enum(CLASS_NAMES),
            cantrips: z.array(name).max(10).optional(),
            prepared: z.array(name).max(30).optional(),
            spellbook: z.array(name).max(50).optional(),
            mysticArcanum: z.array(name).max(4).optional(),
          })
          .strict()
      )
      .max(2)
      .optional(),
    // For each Magic Initiate taken: its list, ability, two cantrips and level 1 spell (rules/dnd/grantedSpells.ts).
    magicInitiate: z
      .array(
        z
          .object({
            list: z.enum(['Cleric', 'Druid', 'Wizard']),
            ability: z.enum(['int', 'wis', 'cha']),
            cantrips: z.array(name).max(2),
            spell: name,
          })
          .strict()
      )
      .max(6)
      .optional(),
    // The ability the species' spells are cast with.
    speciesSpellAbility: z.enum(['int', 'wis', 'cha']).optional(),
  })
  .strict();

/** What the form holds so far, for the questions it still asks (rules/dnd/buildQuestions.ts). A name is '' until it is chosen. */
const later = z.string().trim().max(200).default('');
export const BuildDraftSchema = z
  .object({
    species: later,
    background: later,
    classes: z.array(z.enum(CLASS_NAMES)).max(2).default([]),
    level: z.number().int().min(1).max(20),
    originFeat: later,
    skills: z.array(z.enum(Object.keys(SKILLS) as [keyof typeof SKILLS, ...Array<keyof typeof SKILLS>])).max(18).default([]),
    feats: z.array(name).max(40).default([]),
    equipment: z.object({ class: z.string().trim().max(2).default(''), background: z.string().trim().max(2).default('') }).strict().default({ class: '', background: '' }),
    answers: AnswersSchema.default({}),
  })
  .strict();
