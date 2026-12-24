// ============================================
// A player without a character in the campaign is offered to make one
//
// On the campaign page, above the map, where it shows whichever panels are
// open. The builder was reachable only from the Characters page, after
// choosing the campaign there, and a new player did not find it.
// ============================================

import { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import NewCharacterModal from '@/components/character/NewCharacterModal';
import Button from '@/components/ui/Button';
import { useToast } from '@/contexts/ToastContext';
import { queryKeys, useCharactersQuery } from '@/hooks/queries';
import { GameSystem, type Campaign } from '@/types';

export default function FirstCharacterOffer({
  campaign,
}: {
  campaign: Pick<Campaign, 'id' | 'gameSystem'>;
}) {
  const characters = useCharactersQuery();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState(false);
  const [making, setMaking] = useState(false);

  const none =
    characters.data !== undefined &&
    !characters.data.some((character) => character.campaignId === campaign.id);

  return (
    <>
      {none && !dismissed && !making && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 bg-moss-green/10 border-b border-moss-green/20">
          <p className="text-sm text-ink">
            You have no character in this campaign yet.
            {campaign.gameSystem === GameSystem.DND_5E &&
              ' The guided builder asks what the rules give you to choose, and fills in the sheet.'}
          </p>
          <Button size="sm" onClick={() => setMaking(true)}>
            <UserPlus className="w-4 h-4 mr-1.5 inline" aria-hidden="true" />
            Make a character
          </Button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Not now"
            title="Not now"
            className="p-1 rounded-sm text-ink-muted hover:bg-ink/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {making && (
        <NewCharacterModal
          isOpen
          campaign={campaign}
          preselectedGameSystem={campaign.gameSystem}
          startGuided
          onClose={() => setMaking(false)}
          onSuccess={(character) => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.characters });
            showToast(`${character.name} is in the campaign`, 'success');
          }}
        />
      )}
    </>
  );
}
