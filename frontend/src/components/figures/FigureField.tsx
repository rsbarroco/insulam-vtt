// ============================================
// FigureField — a figure in one of the DM's forms: what it is, and a button
// ============================================

import { Suspense, useMemo, useState } from 'react';
import { lazyPart } from '@/components/common/lazyPart';
import { PersonStanding } from 'lucide-react';
import { figureThumbnail } from '@/figures/figureThumbnail';
import { isRoundMarker, ROUND_MARKER } from '@/figures/standIn';
import type { Figure } from '@/figures/types';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';

const FigureDialog = lazyPart(() => import('./FigureDialog'));

interface FigureFieldProps {
  value: Figure | null | undefined;
  name: string;
  campaignId: string;
  /** What the tactical view draws while no figure is chosen, if anything. */
  standIn?: Figure | null;
  /** The stand-in comes from the stat block, which players are not sent. */
  standInForDmOnly?: boolean;
  /** Said in the dialog. */
  note?: string;
  onSave(figure: Figure | null): Promise<void> | void;
  className?: string;
}

/** A figure's front as a small picture, or a silhouette when there is none. */
export function FigureThumb({ figure, className }: { figure?: Figure | null; className?: string }) {
  const source = useMemo(
    () =>
      figure?.kind === 'made' ? figureThumbnail(figure.recipe, { height: 144 }) : figure?.front,
    [figure]
  );
  return source ? (
    <img src={source} alt="" className={cn('object-contain', className)} />
  ) : (
    <PersonStanding aria-hidden="true" className={cn('text-ink-muted', className)} />
  );
}

export default function FigureField({
  value,
  name,
  campaignId,
  standIn,
  standInForDmOnly,
  note,
  onSave,
  className,
}: FigureFieldProps) {
  const [open, setOpen] = useState(false);
  const chosen = isRoundMarker(value) ? null : value;
  const suggested = value ? null : standIn;
  const [refused, setRefused] = useState('');
  const store = async (figure: Figure | null) => {
    setRefused('');
    try {
      await onSave(figure);
    } catch (error) {
      setRefused(apiErrorMessage(error) || 'Could not save that');
    }
  };
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <span className="flex h-16 w-11 shrink-0 items-center justify-center rounded-cozy bg-ink/5 p-1">
        <FigureThumb figure={chosen ?? suggested} className="h-full w-full" />
      </span>
      <div className="min-w-0 text-xs">
        <p className="text-ink-secondary">
          {chosen
            ? 'Stands upright in the tactical view.'
            : suggested && standInForDmOnly
              ? 'You see it by the type in its stat block. Players see a round marker until you give it a figure.'
              : suggested
                ? 'Drawn in the tactical view as what it is called, until you choose.'
                : 'A round marker in the tactical view.'}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 min-h-8 rounded-cozy border border-brand/30 px-3 py-1 font-medium text-brand-ink hover:bg-brand/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
        >
          {chosen ? 'Change the figure' : 'Give it a figure'}
        </button>
        {suggested && standInForDmOnly && (
          <button
            type="button"
            onClick={() => void store(suggested)}
            className="ml-2 mt-1 min-h-8 rounded-cozy px-2 py-1 font-medium text-brand-ink hover:bg-brand/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
          >
            Show players this one
          </button>
        )}
        {standIn && !chosen && (
          <button
            type="button"
            onClick={() => void store(suggested ? ROUND_MARKER : null)}
            className="ml-2 mt-1 min-h-8 rounded-cozy px-2 py-1 font-medium text-brand-ink hover:bg-brand/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
          >
            {suggested
              ? 'Use a round marker'
              : standInForDmOnly
                ? 'Draw it by its type, for you'
                : 'Draw it as what it is called'}
          </button>
        )}
        {refused && (
          <p role="alert" className="mt-1 text-danger-ink">
            {refused}
          </p>
        )}
      </div>
      {open && (
        <Suspense fallback={null}>
          <FigureDialog
            value={chosen ?? null}
            name={name}
            campaignId={campaignId}
            creatures
            note={note}
            onSave={async (figure) => {
              await onSave(figure);
            }}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
