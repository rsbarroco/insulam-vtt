// ============================================
// FigureEditor — the ways to a figure, and back to the round marker
//
// The body of FigureDialog, without the dialog, so a dialog that is already
// open (the character builder) can show it as a step of its own.
// ============================================

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Circle } from 'lucide-react';
import { Button } from '@/components/ui';
import { isCreatureFigure } from '@/figures/standIn';
import type { Figure, FigureRecipe } from '@/figures/types';
import { cn } from '@/utils/cn';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import FigureCreatureTab from './FigureCreatureTab';
import FigureMaker from './FigureMaker';
import FigurePictureTab from './FigurePictureTab';

export interface FigureEditorProps {
  value: Figure | null;
  /** Whose figure it is. */
  name: string;
  /** What the maker starts from when there is no made figure yet. */
  suggestion?: FigureRecipe;
  campaignId?: string | null;
  /** Offer the drawn creatures too: for the DM's tokens, not for a character. */
  creatures?: boolean;
  /** Something to know before changing it. */
  note?: string;
  /** Null is the round marker. Rejects when it is not stored; the reason is shown here. */
  onSave(figure: Figure | null): Promise<void>;
  onCancel(): void;
  cancelLabel?: string;
  onBusyChange?(busy: boolean): void;
}

type Way = 'picture' | 'made' | 'creature';
const WAYS: ReadonlyArray<{ id: Way; label: string }> = [
  { id: 'creature', label: 'Choose a creature' },
  { id: 'picture', label: 'Upload a picture' },
  { id: 'made', label: 'Make a character' },
];

export default function FigureEditor({
  value,
  name,
  suggestion,
  campaignId,
  creatures = false,
  note,
  onSave,
  onCancel,
  cancelLabel = 'Cancel',
  onBusyChange,
}: FigureEditorProps) {
  const ways = creatures ? WAYS : WAYS.filter(({ id }) => id !== 'creature');
  const creature = value?.kind === 'made' && isCreatureFigure(value) ? value.recipe : null;
  const [way, setWay] = useState<Way>(() => {
    if (creatures && (creature || !value)) return 'creature';
    return value?.kind ?? (suggestion ? 'made' : 'picture');
  });
  // Each way is kept once opened, so looking at another loses nothing.
  const [visited, setVisited] = useState<ReadonlySet<Way>>(() => new Set([way]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const uid = useId();

  const open = (kind: Way) => {
    setWay(kind);
    setVisited((before) => new Set(before).add(kind));
    setError(null);
  };

  const save = async (make: () => Promise<Figure | null>) => {
    if (busy) return;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      await onSave(await make());
    } catch (reason) {
      setError(apiErrorMessage(reason) || errorMessage(reason) || 'The figure was not saved.');
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  const move = (event: KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const to = (index + (event.key === 'ArrowRight' ? 1 : ways.length - 1)) % ways.length;
    open(ways[to].id);
    tabs.current[to]?.focus();
  };

  return (
    <div className="flex flex-col gap-4">
      {note && <p className="text-sm text-ink-secondary">{note}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Ways to a figure"
          className="flex flex-wrap gap-1 rounded-cozy bg-surface p-1"
        >
          {ways.map(({ id, label }, index) => (
            <button
              key={id}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${id}`}
              aria-selected={way === id}
              aria-controls={`${uid}-panel-${id}`}
              tabIndex={way === id ? 0 : -1}
              disabled={busy}
              onClick={() => open(id)}
              onKeyDown={(event) => move(event, index)}
              className={cn(
                'min-h-9 rounded-cozy px-3 py-1.5 text-sm font-medium focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand',
                way === id
                  ? 'bg-brand text-brand-text'
                  : 'text-ink-secondary hover:bg-surface-light'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {value && (
          <Button
            variant="ghost"
            size="sm"
            icon={Circle}
            disabled={busy}
            onClick={() => void save(async () => null)}
          >
            Use the round marker
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-cozy bg-danger/10 p-3 text-sm text-danger-ink">
          {error}
        </p>
      )}

      {ways.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          id={`${uid}-panel-${id}`}
          aria-labelledby={`${uid}-tab-${id}`}
          hidden={way !== id}
        >
          {visited.has(id) &&
            (id === 'creature' ? (
              <FigureCreatureTab
                value={creature}
                name={name}
                busy={busy}
                onSave={(figure) => void save(async () => figure)}
                onCancel={onCancel}
                cancelLabel={cancelLabel}
              />
            ) : id === 'picture' ? (
              <FigurePictureTab
                value={value?.kind === 'picture' ? value : null}
                name={name}
                campaignId={campaignId}
                busy={busy}
                save={(make) => void save(make)}
                onCancel={onCancel}
                cancelLabel={cancelLabel}
              />
            ) : (
              <FigureMaker
                value={value?.kind === 'made' && !creature ? value.recipe : null}
                suggestion={suggestion}
                busy={busy}
                onSave={(recipe) => void save(async () => ({ kind: 'made', recipe }))}
                onCancel={onCancel}
                cancelLabel={cancelLabel}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
