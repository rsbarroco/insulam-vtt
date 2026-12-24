// ============================================
// FigureCreatureTab — one of the drawn creatures, for a token of the DM's
//
// What is chosen is stored as the token's own figure, so players are sent the
// drawing and never the name it stands under here. An obscured token is sent
// without its figure, as without everything else (utils/tokenMask.ts).
// ============================================

import { useDeferredValue, useId, useMemo, useState } from 'react';
import { recipeKey } from '@/figures/figureThumbnail';
import { DRAWN_CREATURES, suggestMonster } from '@/figures/suggestMonster';
import type { FigureRecipe, MadeFigure } from '@/figures/types';
import { cn } from '@/utils/cn';
import { FigureThumb } from './FigureField';
import FigureFooter from './FigureFooter';

/** How many are drawn at first, and with each press of the button below them. */
const PAGE = 24;

interface FigureCreatureTabProps {
  value: FigureRecipe | null;
  /** The token's name: a figure that suits it is offered first. */
  name: string;
  busy: boolean;
  onSave(figure: MadeFigure): void;
  onCancel(): void;
  cancelLabel: string;
}

export default function FigureCreatureTab({
  value,
  name,
  busy,
  onSave,
  onCancel,
  cancelLabel,
}: FigureCreatureTabProps) {
  const group = useId();
  const [typed, setTyped] = useState('');
  const [shown, setShown] = useState(PAGE);
  const wanted = useDeferredValue(typed.trim().toLowerCase());

  const known = (recipe: FigureRecipe | undefined | null) => {
    if (!recipe) return null;
    const key = recipeKey(recipe);
    return DRAWN_CREATURES.find((entry) => recipeKey(entry.figure.recipe) === key)?.name ?? null;
  };
  // What it has now, else what its name suggests, stands first in the list.
  const [first] = useState(() => known(value) ?? known(suggestMonster({ name })?.figure.recipe));
  const [chosen, setChosen] = useState<string | null>(first);

  const found = useMemo(() => {
    if (wanted) {
      return DRAWN_CREATURES.filter((entry) => entry.name.toLowerCase().includes(wanted));
    }
    return [...DRAWN_CREATURES].sort((a, b) => Number(b.name === first) - Number(a.name === first));
  }, [wanted, first]);
  const figure = DRAWN_CREATURES.find((entry) => entry.name === chosen)?.figure;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-secondary">
        Everyone who sees the token sees the figure you save. A drawing can tell players what a
        creature is, whatever you call it.
      </p>
      <input
        type="search"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setShown(PAGE);
        }}
        placeholder="Search creatures"
        aria-label="Search creatures"
        className="input-cozy w-full"
      />
      <fieldset disabled={busy} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        <legend className="sr-only">Creatures</legend>
        {found.slice(0, shown).map((entry) => (
          <label
            key={entry.name}
            className={cn(
              'relative flex cursor-pointer flex-col items-center gap-1 rounded-cozy border p-2 text-center text-xs focus-within:ring-2 focus-within:ring-brand',
              entry.name === chosen
                ? 'border-brand bg-brand/10 text-ink'
                : 'border-ink/15 text-ink-secondary hover:bg-ink/5'
            )}
          >
            <input
              type="radio"
              name={group}
              className="sr-only"
              checked={entry.name === chosen}
              onChange={() => setChosen(entry.name)}
            />
            <FigureThumb figure={entry.figure} className="h-20 w-full" />
            <span className="break-words">{entry.name}</span>
          </label>
        ))}
      </fieldset>
      {found.length === 0 && (
        <p className="text-sm text-ink-muted">No drawn creature is called that.</p>
      )}
      {found.length > shown && (
        <button
          type="button"
          onClick={() => setShown((count) => count + PAGE)}
          className="min-h-9 self-center rounded-cozy px-3 text-sm font-medium text-brand-ink hover:bg-brand/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
        >
          Show more ({found.length - shown} left)
        </button>
      )}
      <FigureFooter
        cancelLabel={cancelLabel}
        busy={busy}
        disabled={!figure}
        onCancel={onCancel}
        onSave={() => figure && onSave(figure)}
      />
    </div>
  );
}
