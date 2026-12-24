// ============================================
// The figure of a token that was given none
//
// A creature with neither a figure nor a picture of its own stands in the
// tactical view as what it is called, or for the DM, whose screen has its stat
// block, as what that says it is. Nothing is stored: it is worked out here,
// from the token this viewer was sent and nothing else. A player's copy of an
// obscured token has no name and no stat block (utils/tokenMask.ts), and one
// the DM renamed has only the new name, so neither can be told from its figure.
// ============================================

import type { Token } from '@/types';
import { suggestMonster } from './suggestMonster';
import type { Figure, MadeFigure } from './types';

/**
 * A figure that stands for having none: a token given it keeps its round
 * marker, where one with nothing would be drawn as a stand-in.
 */
export const ROUND_MARKER: MadeFigure = {
  kind: 'made',
  recipe: { v: 1, parts: { body: 'none' }, colours: {} },
};

export const isRoundMarker = (figure: Figure | null | undefined): boolean =>
  figure?.kind === 'made' && figure.recipe.parts.body === 'none';

/** Whether a figure is one of the drawn creatures, and no person made part by part. */
export const isCreatureFigure = (figure: Figure | null | undefined): boolean =>
  figure?.kind === 'made' && figure.recipe.parts.body !== undefined && !isRoundMarker(figure);

type StandInToken = Pick<
  Token,
  'type' | 'characterId' | 'name' | 'imageUrl' | 'figure' | 'statBlock'
>;

/** The figure to draw for a token that has none, or null for a round marker. */
export function standInFor(token: StandInToken, isDM: boolean): MadeFigure | null {
  if (token.figure || token.imageUrl || token.characterId || token.type !== 'npc') return null;
  const creatureType = isDM ? token.statBlock?.creatureType : null;
  return suggestMonster({ name: token.name, creatureType })?.figure ?? null;
}
