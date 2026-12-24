// ============================================
// The DM's choice to see the map as a player does: on or off, and through
// whose eyes. MapView holds it, so that it stays as it is when the DM goes
// from one view of the map to the other.
// ============================================

import { useState } from 'react';
import type { PreviewSelection } from './map/previewSelection';

export interface PreviewChoice {
  on: boolean;
  setOn: (on: boolean) => void;
  selection: PreviewSelection | null;
  setSelection: (selection: PreviewSelection | null) => void;
}

export function usePreviewChoice(): PreviewChoice {
  const [on, setOn] = useState(false);
  const [selection, setSelection] = useState<PreviewSelection | null>(null);
  return { on, setOn, selection, setSelection };
}
