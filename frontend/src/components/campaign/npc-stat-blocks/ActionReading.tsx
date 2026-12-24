/**
 * What combat reads of a stat block's actions, beside the text the DM types:
 * a line under each entry, a word on how to write one, and entries to start
 * from. The words come from the server (useActionReadings).
 */

import { Dices, FileText, Plus } from 'lucide-react';
import { cn } from '@/utils/cn';
import { ACTION_TEMPLATES } from './actionTemplates';
import type { EntryReading } from './useActionReadings';

export function ActionReadingLine({ id, reading }: { id: string; reading: EntryReading }) {
  if (typeof reading === 'string') {
    return (
      <p id={id} className="text-[11px] text-ink-muted italic">
        {reading === 'reading' ? 'Reading…' : 'The server could not be asked what it reads here.'}
      </p>
    );
  }
  const Icon = reading.resolved ? Dices : FileText;
  return (
    <div id={id} className={cn('text-[11px]', reading.resolved ? 'text-ink' : 'text-ink-muted')}>
      <p className="flex gap-1">
        <Icon className="w-3 h-3 mt-0.5 shrink-0" aria-hidden />
        <span className="min-w-0 break-words">
          {reading.resolved && <strong>The server resolves: </strong>}
          {reading.summary}
        </span>
      </p>
      {reading.left.map((sentence) => (
        <p key={sentence} className="pl-4 text-ink-muted">
          {sentence}.
        </p>
      ))}
    </div>
  );
}

export function ReadingHelp() {
  return (
    <p className="text-[11px] text-ink-muted">
      Combat rolls what it can read. Write as the rules do: “Melee Attack Roll: +5, reach 5 ft. Hit:
      10 (2d6 + 3) Slashing damage.” Under each entry is what was understood.
    </p>
  );
}

export function ActionTemplates({
  disabled,
  onAdd,
}: {
  disabled: boolean;
  onAdd: (entry: { name: string; description: string }) => void;
}) {
  return (
    <div role="group" aria-label="Add from a template" className="flex flex-wrap gap-1.5">
      {ACTION_TEMPLATES.map(({ label, entry }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={() => onAdd({ ...entry })}
          className="flex items-center gap-1 px-2 py-1 rounded-sm border border-brand/30 text-[11px] text-brand-ink hover:bg-brand/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus className="w-3 h-3" aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}
