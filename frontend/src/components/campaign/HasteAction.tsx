import { useState } from 'react';
import Button from '@/components/ui/Button';
import type socketService from '@/services/socket';
import type { CombatState } from '@/types';

const CHOICES = ['Attack', 'Dash', 'Disengage', 'Hide', 'Utilize'] as const;

interface HasteActionProps {
  socket: typeof socketService;
  combat: CombatState;
  onResult: (message: string, ok: boolean) => void;
}

/**
 * The additional action Haste gives the acting creature on each of its turns:
 * Attack (one attack only), Dash, Disengage, Hide or Utilize. The attack is
 * then made from the attack menu, and takes nothing else of the turn.
 */
export default function HasteAction({ socket, combat, onResult }: HasteActionProps) {
  const [chosen, setChosen] = useState<(typeof CHOICES)[number]>('Attack');
  const { currentTokenId: actingId, turn, marks } = combat;
  const hasted = marks.some(
    (mark) => mark.kind === 'spell' && mark.action === 'Haste' && mark.targetId === actingId
  );
  if (!actingId || !turn || !hasted) return null;
  if (turn.hasted) {
    return (
      <span className="text-ink-muted" title="Haste: one additional action on each of its turns">
        {turn.hasted === 'attack'
          ? 'Haste: attack to make'
          : turn.hasted === 'hide'
            ? 'Haste: Hide to roll'
            : 'Haste action used'}
      </span>
    );
  }
  const take = async () => {
    const answer = await socket.useFeature(actingId, 'Haste', undefined, undefined, { as: chosen });
    if (!answer.ok || chosen !== 'Hide')
      return onResult(answer.ok ? answer.summary : answer.error, answer.ok);
    const hidden = await socket.resolveCheck({ tokenId: actingId, hide: true });
    onResult(hidden.ok ? hidden.summary : hidden.error, hidden.ok);
  };
  return (
    <span className="flex items-center gap-1" role="group" aria-label="Haste">
      <label
        className="flex items-center gap-1"
        title="Haste: an additional action on this turn, for one attack, Dash, Disengage, Hide or Utilize"
      >
        Haste
        <select
          className="input-cozy py-1 text-sm"
          value={chosen}
          onChange={(event) => setChosen(event.target.value as (typeof CHOICES)[number])}
        >
          {CHOICES.map((action) => (
            <option key={action} value={action}>
              {action === 'Attack' ? 'One attack' : action}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="secondary"
        size="sm"
        aria-label={`Take Haste's action: ${chosen}`}
        onClick={() => void take()}
      >
        Take
      </Button>
    </span>
  );
}
