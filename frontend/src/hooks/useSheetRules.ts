import { useEffect, useState } from 'react';
import type { DndFeatureChoice, DndSpellSummary } from '@/types';
import api from '@/services/api';

/** What the sheet editor offers from the campaign's rules. */
export interface SheetRules {
  /** The options features make a character choose, with the name the sheet gets for each. */
  featureChoices: DndFeatureChoice[];
  /** The spells of the reference document. */
  spells: DndSpellSummary[];
}

const EMPTY: SheetRules = { featureChoices: [], spells: [] };

/**
 * What the campaign's rules list, for the sheet editor to offer. Empty while
 * loading, for a character in no campaign, and for a campaign that is not set
 * to D&D 5e: the editor then has names to type, as it always has.
 */
export function useSheetRules(campaignId: string | null | undefined): SheetRules {
  const [rules, setRules] = useState<SheetRules>(EMPTY);
  useEffect(() => {
    let current = true;
    setRules(EMPTY);
    if (!campaignId) return;
    Promise.resolve()
      .then(() => api.getDndRules(campaignId))
      .then((catalogue) => {
        if (current)
          setRules({
            featureChoices: catalogue?.featureChoices ?? EMPTY.featureChoices,
            spells: catalogue?.spells ?? EMPTY.spells,
          });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [campaignId]);
  return rules;
}
