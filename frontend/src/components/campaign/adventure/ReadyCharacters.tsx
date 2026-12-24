// ============================================
// The ready characters an adventure brings, for a player to take one
// ============================================

import { useState } from 'react';
import { Users } from 'lucide-react';
import FigureCanvas from '@/components/figures/FigureCanvas';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import type { ReadyCharacter } from '@/types/adventure';
import { apiErrorMessage } from '@/utils/errors';

export default function ReadyCharacters({
  campaignId,
  characters,
  onClose,
  onTaken,
}: {
  campaignId: string;
  characters: ReadyCharacter[];
  onClose: () => void;
  onTaken: (name: string) => void;
}) {
  const [taking, setTaking] = useState(false);
  const { showToast } = useToast();

  const take = async (ready: ReadyCharacter) => {
    setTaking(true);
    try {
      const { character } = await api.takeReadyCharacter(
        campaignId,
        ready.adventureId,
        ready.index
      );
      onTaken(character.name);
    } catch (error) {
      showToast(apiErrorMessage(error) ?? 'The character could not be taken', 'error');
      setTaking(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Take a ready character"
      icon={Users}
      size="lg"
      closeDisabled={taking}
    >
      {characters.length === 0 && (
        <p className="text-sm text-ink">Every ready character is taken.</p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {characters.map((ready) => (
          <li
            key={`${ready.adventureId}-${ready.index}`}
            className="flex gap-3 rounded-cozy border border-moss-green/20 bg-surface p-3"
          >
            {ready.figure?.kind === 'made' && (
              <FigureCanvas
                recipe={ready.figure.recipe}
                height={130}
                className="shrink-0 self-center"
              />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h3 className="font-semibold text-ink">{ready.name}</h3>
              <p className="text-xs text-ink-secondary">
                {ready.species} {ready.classes.join(' and ')}, level {ready.level} ·{' '}
                {ready.background}
              </p>
              <p className="flex-1 text-sm text-ink">{ready.about}</p>
              <Button
                size="sm"
                disabled={taking}
                onClick={() => void take(ready)}
                className="self-start"
              >
                Play {ready.name.split(' ')[0]}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
