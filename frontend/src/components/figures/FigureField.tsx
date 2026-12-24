// ============================================
// FigureField — a figure in one of the DM's forms: what it is, and a button
// ============================================

import { lazy, Suspense, useMemo, useState } from 'react';
import { PersonStanding } from 'lucide-react';
import { figureThumbnail } from '@/figures/figureThumbnail';
import type { Figure } from '@/figures/types';
import { cn } from '@/utils/cn';

const FigureDialog = lazy(() => import('./FigureDialog'));

interface FigureFieldProps {
  value: Figure | null | undefined;
  name: string;
  campaignId: string;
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
  note,
  onSave,
  className,
}: FigureFieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <span className="flex h-16 w-11 shrink-0 items-center justify-center rounded-cozy bg-ink/5 p-1">
        <FigureThumb figure={value} className="h-full w-full" />
      </span>
      <div className="min-w-0 text-xs">
        <p className="text-ink-secondary">
          {value ? 'Stands upright in the tactical view.' : 'A round marker in the tactical view.'}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 min-h-8 rounded-cozy border border-brand/30 px-3 py-1 font-medium text-brand-ink hover:bg-brand/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
        >
          {value ? 'Change the figure' : 'Give it a figure'}
        </button>
      </div>
      {open && (
        <Suspense fallback={null}>
          <FigureDialog
            value={value ?? null}
            name={name}
            campaignId={campaignId}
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
