// ============================================
// The answers to the server's questions, as a client sends them:
// those of the builder and those a level is gained with
// ============================================

import { z } from 'zod';

/** By question id (rules/dnd/questions.ts), the values picked. What they mean is checked against the rules, not here. */
export const AnswersSchema = z.record(z.string().min(1).max(100), z.array(z.string().max(200)).max(60)).refine((given) => Object.keys(given).length <= 80, 'Too many answers');

export const LevelPreviewSchema = z.object({ answers: AnswersSchema.default({}) }).strict();

export const LevelUpSchema = z
  .object({
    answers: AnswersSchema,
    // The character's `updatedAt` as the preview gave it: the level is saved on that version only.
    updatedAt: z.iso.datetime({ message: 'updatedAt must be the ISO timestamp the character was loaded with' }),
    // The DM's word that a character in a running fight gains its level there.
    duringFight: z.boolean().optional(),
  })
  .strict();
