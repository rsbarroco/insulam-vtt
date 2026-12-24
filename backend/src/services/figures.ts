/**
 * The pictures a figure names, for everything that asks what a record uses.
 *
 * A figure's front and back are asset addresses like a token's `imageUrl`:
 * who may name one is checked before it is stored (storableFigure), and
 * everything that reads "this record uses that asset" reads them here too
 * (services/permissions, services/assetUsage, the campaign export).
 */

import type { Figure } from '../figures/types';
import { FigureSchema } from '../validators/figures';
import { normalizeAssetUrl } from '../utils/asset-urls';
import { canReferenceAsset } from './permissions';
import { figureAddresses } from '../figures/addresses';

export const FIGURE_PICTURE_REFUSAL = 'You do not have access to that figure picture';

/** A figure read from a JSON column; null when there is none or it cannot be read. */
export function readFigure(value: unknown): Figure | null {
  const parsed = FigureSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The figure as it is stored: its pictures under their full addresses, each
 * one the caller may use, by the same check a token's picture goes through.
 * Null when they may not. `stored` is the figure the record has now, whose
 * pictures may stay; `campaignId` is passed for the DM's writes only, as it
 * is for a token's picture.
 */
export async function storableFigure(
  figure: Figure,
  userId: string,
  stored?: Figure | null,
  campaignId?: string
): Promise<Figure | null> {
  if (figure.kind !== 'picture') return figure;
  const kept = figureAddresses(stored);
  const usable = async (address: string): Promise<string | null> => {
    const full = normalizeAssetUrl(address, 'tokens');
    if (!full) return null;
    return kept.includes(full) || (await canReferenceAsset(full, userId, undefined, campaignId)) ? full : null;
  };
  const front = await usable(figure.front);
  if (!front) return null;
  if (figure.back === undefined) return { ...figure, front };
  const back = await usable(figure.back);
  return back ? { ...figure, front, back } : null;
}

/**
 * The figure with each picture's address replaced, for the campaign export
 * and import. One whose front has no replacement is no figure; one whose back
 * has none is seen from the front only.
 */
export function remapFigure(
  figure: Figure | null | undefined,
  remap: (address: string) => string | null
): Figure | null {
  if (!figure) return null;
  if (figure.kind !== 'picture') return figure;
  const { front: oldFront, back: oldBack, ...placed } = figure;
  const front = remap(oldFront);
  if (!front) return null;
  const back = oldBack === undefined ? null : remap(oldBack);
  return { ...placed, front, ...(back ? { back } : {}) };
}
