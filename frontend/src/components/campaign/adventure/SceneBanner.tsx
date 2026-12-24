// ============================================
// What the table is shown of a scene, over the map
//
// The text the DM is reading and the open objectives. The DM has both in the
// adventure's panel, so this is for the others. It opens by itself for
// a new text and folds to one line once read, so the map stays in view.
// ============================================

import { useEffect, useState } from 'react';
import { CheckSquare, ChevronDown, ScrollText, Square, X } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAdventureTable } from '@/hooks/useAdventures';
import { cn } from '@/utils/cn';

export default function SceneBanner() {
  const { campaign } = useCampaign();
  return campaign ? <Banner campaignId={campaign.id} /> : null;
}

function Banner({ campaignId }: { campaignId: string }) {
  const { data } = useAdventureTable(campaignId);
  const [open, setOpen] = useState(false);
  const loaded = data !== undefined;
  const text = data?.text ?? null;
  // A text folded away stays folded over a reload; the DM showing it again, or another one, opens it.
  const read = `scene-read:${campaignId}`;
  useEffect(() => {
    if (!loaded) return;
    if (text === null) sessionStorage.removeItem(read);
    setOpen(text !== null && sessionStorage.getItem(read) !== text);
  }, [loaded, text, read]);
  const fold = () => {
    if (text !== null) sessionStorage.setItem(read, text);
    setOpen(false);
  };

  const objectives = data?.objectives ?? [];
  if (!text && objectives.length === 0) return null;
  const done = objectives.filter((objective) => objective.done).length;

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="absolute right-4 top-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-moss-green/30 bg-paper-white/95 px-3 py-1.5 text-xs font-medium text-ink shadow-md"
      >
        <ScrollText className="h-4 w-4 text-brand-ink" aria-hidden="true" />
        {/* Beside the map's buttons, so on a phone the word is left to a screen reader. */}
        <span className="sr-only sm:not-sr-only">
          {objectives.length > 0 ? 'Objectives' : 'The scene'}
        </span>
        {objectives.length > 0 && ` ${done}/${objectives.length}`}
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    );

  return (
    <section
      aria-label="The scene"
      className="absolute right-2 top-[4.5rem] z-10 flex max-h-[60%] w-[min(26rem,calc(100%-1rem))] flex-col rounded-cozy border border-moss-green/30 bg-paper-white/95 shadow-lg"
    >
      <div className="flex items-center gap-2 px-3 pt-2">
        <ScrollText className="h-4 w-4 text-brand-ink" aria-hidden="true" />
        <h3 className="flex-1 text-sm font-semibold text-ink">
          {text ? 'The scene' : 'Objectives'}
        </h3>
        <button
          type="button"
          onClick={fold}
          aria-label="Fold the scene away"
          className="rounded-sm p-1.5 text-ink-secondary hover:bg-ink/10"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-3 overflow-y-auto px-3 pb-3" aria-live="polite">
        {text && (
          <p className="whitespace-pre-line text-sm italic leading-relaxed text-ink">{text}</p>
        )}
        {objectives.length > 0 && (
          <ul className="space-y-1">
            {objectives.map((objective) => {
              const Icon = objective.done ? CheckSquare : Square;
              return (
                <li key={objective.id} className="flex items-start gap-2 text-sm text-ink">
                  <Icon
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink"
                    aria-label={objective.done ? 'Done' : 'Open'}
                  />
                  <span className={cn(objective.done && 'line-through text-ink-secondary')}>
                    {objective.text}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
