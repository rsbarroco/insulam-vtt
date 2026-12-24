// ============================================
// ActionListEditor: one list of a stat block (traits, actions…) as the DM
// types it, with what combat reads of each entry and templates to start from.
// Used by the token's stat block editor and by the Creature Library's form.
// ============================================

import { useId } from 'react';
import { Plus, X } from 'lucide-react';
import { STAT_BLOCK_LIMITS } from '@/constants/statBlockLimits';
import { ActionReadingLine, ActionTemplates, ReadingHelp } from './ActionReading';
import type { EntryReading } from './useActionReadings';

export type ActionEntry = { name: string; description: string };

export default function ActionListEditor({
  items,
  onChange,
  readings,
}: {
  items: ActionEntry[];
  onChange: (updated: ActionEntry[]) => void;
  /** What combat reads of the entry at an index. Left out where combat reads nothing. */
  readings?: (index: number) => EntryReading;
}) {
  const full = items.length >= STAT_BLOCK_LIMITS.maxListEntries;
  const readingId = useId();
  const addItem = () => onChange([...items, { name: '', description: '' }]);

  const updateItem = (idx: number, changes: Partial<ActionEntry>) => {
    const updated = items.map((item, i) => (i === idx ? { ...item, ...changes } : item));
    onChange(updated);
  };

  const removeItem = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="pl-1 space-y-1.5">
      {readings && <ReadingHelp />}
      {items.map((item, i) => (
        <div key={i} className="flex gap-1 items-start">
          <div className="flex-1 space-y-0.5">
            <input
              type="text"
              value={item.name}
              onChange={(e) => updateItem(i, { name: e.target.value })}
              placeholder="Ability name"
              maxLength={STAT_BLOCK_LIMITS.maxEntryNameLength}
              className="input-cozy w-full text-xs font-semibold"
            />
            <textarea
              value={item.description}
              onChange={(e) => updateItem(i, { description: e.target.value })}
              placeholder="Description..."
              maxLength={STAT_BLOCK_LIMITS.maxEntryDescriptionLength}
              rows={readings ? 3 : 2}
              aria-describedby={readings ? `${readingId}-${i}` : undefined}
              className={`input-cozy w-full text-xs ${readings ? 'resize-y' : 'resize-none'}`}
            />
            {readings && <ActionReadingLine id={`${readingId}-${i}`} reading={readings(i)} />}
          </div>
          <button
            type="button"
            onClick={() => removeItem(i)}
            className="p-1 mt-1 text-ink-muted hover:text-danger-ink transition-colors shrink-0"
            title="Remove"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addItem}
        disabled={full}
        className="flex items-center gap-1 text-[10px] text-brand-ink hover:text-brand-ink/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus className="w-3 h-3" /> Add entry
      </button>
      {readings && <ActionTemplates disabled={full} onAdd={(entry) => onChange([...items, entry])} />}
    </div>
  );
}
