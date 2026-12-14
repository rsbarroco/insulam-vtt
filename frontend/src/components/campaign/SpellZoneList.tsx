// ============================================
// The areas spells left on the map, in the turn bar: each spell and its
// caster, and for the DM a button that takes it off the map. The map views
// draw them; the server rolls their saves.
// ============================================

import { useState } from 'react';
import { X } from 'lucide-react';
import { useGameStore, useTokenList } from '@/stores/gameStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

export default function SpellZoneList({ isDM }: { isDM: boolean }) {
  const zones = useGameStore((s) => s.combat.zones);
  const tokens = useTokenList();
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  if (zones.length === 0) return null;

  const remove = async (zoneId: string) => {
    setBusy(true);
    const answer = await socket.changeZone({ zoneId, op: 'remove' });
    setBusy(false);
    showToast(answer.ok ? answer.summary : answer.error, answer.ok ? 'info' : 'error');
  };

  return (
    <span
      className="flex flex-wrap items-center gap-1 text-xs text-ink-muted"
      aria-label="Spell areas"
    >
      {zones.map((zone) => {
        const caster = tokens.find((token) => token.id === zone.casterId);
        return (
          <span
            key={zone.id}
            className="inline-flex items-center gap-1 rounded-full border border-ink/20 px-2 py-0.5 text-ink"
          >
            {zone.spell}
            {caster && <span className="text-ink-muted">· {tokenDisplayName(caster)}</span>}
            {isDM && (
              <button
                type="button"
                disabled={busy}
                aria-label={`Remove ${zone.spell} from the map`}
                title="Take this area off the map (the caster's concentration is not changed)"
                className="text-ink-muted hover:text-danger-ink disabled:opacity-50"
                onClick={() => void remove(zone.id)}
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
    </span>
  );
}
