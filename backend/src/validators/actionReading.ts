// ============================================
// The action lists of a stat block, as a client sends them to be read
//
// The limits are the stat block's own: what could not be saved is not read.
// ============================================

import { z } from 'zod';
import { MAX_STAT_BLOCK_LENGTH } from './statBlock';
import { STAT_BLOCK_LIMITS } from './statBlockLimits';

const list = z
  .array(
    z
      .object({
        name: z.string().max(STAT_BLOCK_LIMITS.maxEntryNameLength),
        description: z.string().max(STAT_BLOCK_LIMITS.maxEntryDescriptionLength),
      })
      .strict()
  )
  .max(STAT_BLOCK_LIMITS.maxListEntries)
  .optional();

export const ActionListsSchema = z
  .object({ actions: list, bonusActions: list, reactions: list, legendaryActions: list })
  .strict()
  .refine((lists) => JSON.stringify(lists).length <= MAX_STAT_BLOCK_LENGTH, {
    message: `The actions are too long (${MAX_STAT_BLOCK_LENGTH / 1024} KB maximum)`,
  });
