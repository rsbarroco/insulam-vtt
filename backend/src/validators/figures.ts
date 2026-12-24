/**
 * How a token stands in the tactical view: a picture of the whole figure, or
 * the choices one is drawn from (figures/types.ts). Shared by the token
 * routes, the token templates, the creature library and the campaign import,
 * so a figure one of them stores is one the others take.
 *
 * Every member of the campaign is sent a figure with each map fetch and draws
 * it, so a recipe is bounded in every direction: how many parts and colours
 * it names, how long each name and choice is, and what a colour may be. Keys
 * nobody declared are dropped. What a part's name means is the client's
 * (figures/drawFigure.ts); one it does not know is drawn as nothing.
 */

import { z } from 'zod';
import type { Figure } from '../figures/types';

export const FIGURE_LIMITS = {
  maxParts: 40,
  maxColours: 40,
  maxNameLength: 40,
  minScale: 0.25,
  maxScale: 4,
} as const;

/** A part, a choice or a colour's name: starts with a letter, so `__proto__` is not one. */
const NameSchema = z
  .string()
  .max(FIGURE_LIMITS.maxNameLength)
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/, 'must be letters, digits, "-" or "_", starting with a letter');
/** A choice may also start with a digit, or be empty for "none". */
const ChoiceSchema = z
  .string()
  .max(FIGURE_LIMITS.maxNameLength)
  .regex(/^[a-zA-Z0-9_-]*$/, 'must be letters, digits, "-" or "_"');
const ColourSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour as #rrggbb');

const named = <T extends z.ZodType>(value: T, most: number, what: string) =>
  z.record(NameSchema, value).refine((record) => Object.keys(record).length <= most, {
    message: `has too many ${what} (${most} maximum)`,
  });

export const FigureRecipeSchema = z.object({
  v: z.literal(1),
  parts: named(ChoiceSchema, FIGURE_LIMITS.maxParts, 'parts'),
  colours: named(ColourSchema, FIGURE_LIMITS.maxColours, 'colours'),
});

const PictureFigureSchema = z.object({
  kind: z.literal('picture'),
  front: z.string().min(1).max(500),
  back: z.string().min(1).max(500).optional(),
  scale: z.number().min(FIGURE_LIMITS.minScale).max(FIGURE_LIMITS.maxScale),
  footX: z.number().min(0).max(1),
  footY: z.number().min(0).max(1),
});

export const FigureSchema: z.ZodType<Figure> = z.discriminatedUnion('kind', [
  PictureFigureSchema,
  z.object({ kind: z.literal('made'), recipe: FigureRecipeSchema }),
]);

/** Which way a token faces: 0 north, 1 east, 2 south, 3 west. */
export const FacingSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
