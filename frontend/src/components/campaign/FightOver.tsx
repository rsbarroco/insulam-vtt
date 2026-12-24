// ============================================
// Every hostile creature is down: the DM is told, and offered the end
//
// Above the turn bar, for the DM alone. It never ends the fight by itself, and
// it goes away when the DM says there is more to come, until a hostile
// creature stands again and falls.
// ============================================

import { useEffect, useState } from 'react';
import { Flag } from 'lucide-react';
import Button from '@/components/ui/Button';

export default function FightOver({
  over,
  waiting,
  end,
}: {
  /** Whether every hostile creature in the fight is down. */
  over: boolean;
  /** The names of hostile creatures on the map that are not in the fight. */
  waiting: string[];
  end: () => void;
}) {
  const [goOn, setGoOn] = useState(false);
  useEffect(() => {
    if (!over) setGoOn(false);
  }, [over]);
  if (!over || goOn) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 w-full text-sm text-ink"
    >
      <Flag className="w-4 h-4 text-brand-ink" aria-hidden="true" />
      <span className="font-medium">Every hostile creature in the fight is down.</span>
      {waiting.length > 0 && (
        <span className="text-ink-muted">
          On the map but not in the fight: {waiting.join(', ')}.
        </span>
      )}
      <Button variant="primary" size="sm" onClick={end}>
        End combat
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setGoOn(true)}>
        Go on
      </Button>
    </div>
  );
}
