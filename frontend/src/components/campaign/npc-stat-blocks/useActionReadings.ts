import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '@/services/api';
import { useDebounce } from '@/hooks/useDebounce';
import type { DndActionList, DndActionReading, NpcStatBlock } from '@/types';

/** What is known of an entry: its reading, that it is on its way, or that the server could not be asked. */
export type EntryReading = DndActionReading | 'reading' | 'failed';

/** The lists of a stat block whose entries combat reads. */
export const READ_LISTS: readonly DndActionList[] = [
  'actions',
  'bonusActions',
  'reactions',
  'legendaryActions',
];

/** How long the typing rests before the server is asked, in milliseconds. */
export const READ_DELAY = 400;

type Lists = Partial<Record<DndActionList, Array<{ name: string; description: string }>>>;

/**
 * What combat makes of a stat block's actions, asked of the server a moment
 * after the last change: the reader is the server's own, so the words cannot
 * differ from what a fight does. All four lists go together, since a
 * Multiattack is read from the names of the others. With no campaign nothing
 * is asked.
 */
export function useActionReadings(
  campaignId: string | null | undefined,
  statBlock: NpcStatBlock
): (list: DndActionList, index: number) => EntryReading {
  const written = useMemo(
    () =>
      JSON.stringify(
        Object.fromEntries(
          READ_LISTS.map((list) => [
            list,
            (statBlock[list] ?? []).map(({ name, description }) => ({
              name: name ?? '',
              description: description ?? '',
            })),
          ])
        )
      ),
    [statBlock]
  );
  const settled = useDebounce(written, READ_DELAY);
  const [answer, setAnswer] = useState<{
    of: string;
    readings: Record<DndActionList, DndActionReading[]> | null;
  } | null>(null);

  useEffect(() => {
    if (!campaignId) return;
    const lists = JSON.parse(settled) as Lists;
    if (READ_LISTS.every((list) => lists[list]?.length === 0)) return;
    let current = true;
    Promise.resolve()
      .then(() => api.readDndActions(campaignId, lists))
      .then((readings) => current && setAnswer({ of: settled, readings }))
      .catch(() => current && setAnswer({ of: settled, readings: null }));
    return () => {
      current = false;
    };
  }, [campaignId, settled]);

  // A reading is of the words it was made from: with anything typed since, the next is on its way.
  return useCallback(
    (list, index) => {
      if (answer?.of !== written) return 'reading';
      return answer.readings?.[list]?.[index] ?? 'failed';
    },
    [answer, written]
  );
}
