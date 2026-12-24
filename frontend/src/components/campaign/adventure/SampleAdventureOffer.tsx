// ============================================
// A DM whose campaign is still empty is offered the sample adventure
// ============================================

import { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { adventuresKey, useAdventures } from '@/hooks/useAdventures';
import { api } from '@/services/api';
import mapService from '@/services/map.service';
import { apiErrorMessage } from '@/utils/errors';

export default function SampleAdventureOffer({
  campaignId,
  onAdded,
}: {
  campaignId: string;
  onAdded: () => void;
}) {
  const adventures = useAdventures(campaignId);
  // The maps made since the page was opened: the query below was asked before them.
  const { campaign } = useCampaign();
  const maps = useQuery({
    queryKey: ['adventure-maps', campaignId],
    queryFn: () => mapService.getMaps(campaignId),
  });
  const client = useQueryClient();
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (dismissed || adventures.data?.length !== 0 || maps.data?.length !== 0 || campaign?.maps?.length)
    return null;

  const add = async () => {
    setBusy(true);
    try {
      const added = await api.addSampleAdventure(campaignId);
      client.setQueryData(adventuresKey(campaignId), [added]);
      onAdded();
    } catch (error) {
      showToast(apiErrorMessage(error) ?? 'The sample adventure could not be added', 'error');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-moss-green/20 bg-moss-green/10 px-4 py-2">
      <p className="text-sm text-ink">
        This campaign has no maps yet. Start with a ready adventure: four scenes for four characters
        of level 3, who come with it.
      </p>
      <Button size="sm" icon={Sparkles} disabled={busy} onClick={() => void add()}>
        Add the sample adventure
      </Button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Not now"
        title="Not now"
        className="rounded-sm p-1 text-ink-muted hover:bg-ink/10"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
