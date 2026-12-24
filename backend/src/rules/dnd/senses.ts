// ============================================
// Blindsight and Truesight, by the D&D rules (SRD 5.2.1)
//
// Within their range they see a creature that is Invisible, and in Darkness.
// A sheet gets them from a feature: a Ranger's Feral Senses (Blindsight, 30
// feet), a Warlock's Witch Sight (Truesight, 30 feet) and the Boon of
// Truesight (60 feet). A stat block writes them in its senses.
//
// Pure.
// ============================================

import { hasFeat } from './feats';
import { hasFeature, readFeatures } from './featureEffects';

/** How far a creature sees what is Invisible, in feet; 0 without such a sense. */
export function keenSightFeet(sheet: Record<string, unknown> | null, statBlock?: unknown): number {
  const features = readFeatures(sheet);
  const senses = (statBlock as { senses?: unknown } | null | undefined)?.senses;
  const written = typeof senses === 'string' ? [...senses.matchAll(/(?:blindsight|truesight)\s+(\d+)/gi)].map((found) => Number(found[1])) : [];
  return Math.max(0, ...written, hasFeature(features, 'Feral Senses') ? 30 : 0, hasFeature(features, 'Witch Sight') ? 30 : 0, hasFeat(features, 'Boon of Truesight') ? 60 : 0);
}
