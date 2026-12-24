// ============================================
// The square in the middle of what is on screen
//
// Each map view says which square that is while it is shown; the libraries
// put a new token near it, where the DM is looking, rather than in the middle
// of a map that may be somewhere else.
// ============================================

import { useEffect, useRef } from 'react';

type Cell = { x: number; y: number };

let shown: { mapId: string; middle: () => Cell | null } | null = null;

/** Keep the middle of a map view known for as long as the view is shown. */
export function useViewCentre(mapId: string | undefined, middle: () => Cell | null): void {
  const latest = useRef(middle);
  useEffect(() => {
    latest.current = middle;
  });
  useEffect(() => {
    if (!mapId) return;
    const own = { mapId, middle: () => latest.current() };
    shown = own;
    return () => {
      if (shown === own) shown = null;
    };
  }, [mapId]);
}

/** The square of this map in the middle of the screen; null when the map is not on screen, or lies off its middle. */
export function viewCentre(mapId: string): Cell | null {
  return shown?.mapId === mapId ? shown.middle() : null;
}
