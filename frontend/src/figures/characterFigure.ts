import { GameSystem } from '@/types';
import { suggestRecipe, type SuggestionSheet } from './suggestRecipe';
import type { FigureRecipe, MadeFigure } from './types';

/** The figure a character's sheet suggests: for D&D 5e, from its species, classes and equipped items. */
export function suggestionFor(
  gameSystem: string | null | undefined,
  sheet: unknown
): FigureRecipe | undefined {
  if (gameSystem !== GameSystem.DND_5E || !sheet || typeof sheet !== 'object') return undefined;
  try {
    return suggestRecipe(sheet as SuggestionSheet);
  } catch {
    // A sheet from a file may hold anything; the server says what is wrong with it.
    return undefined;
  }
}

/** What a new character made from a filled-in sheet stands as until its player chooses. */
export function firstFigure(
  gameSystem: string | null | undefined,
  sheet: unknown
): MadeFigure | undefined {
  const recipe = suggestionFor(gameSystem, sheet);
  return recipe && { kind: 'made', recipe };
}
