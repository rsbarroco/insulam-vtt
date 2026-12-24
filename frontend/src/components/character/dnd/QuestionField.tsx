// ============================================
// A question the server puts, and its options
//
// The builder and the level-up dialog ask what the rules give to choose. The
// server says what (rules/dnd/questions.ts); this shows any of them: a few
// options to pick one from as radio buttons, many as a list, several to tick,
// and ability score points to share out. One not answered in full is flagged.
// ============================================

import { useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { DndQuestion, DndQuestionOption } from '@/types';

/** Lists longer than this get a box to search them, and scroll. */
const LONG = 24;
/** One of up to this many is picked with radio buttons, each with its rule text at hand. */
const FEW = 5;

const HINT = 'text-xs text-ink-muted';

function Detail({ text }: { text: string }) {
  return (
    <details className={`${HINT} mt-0.5`}>
      <summary className="cursor-pointer text-brand-ink">What it does</summary>
      <span className="block whitespace-pre-line mt-1">{text}</span>
    </details>
  );
}

/** "Level 3, Evocation": spells are laid out by the first part of their hint. */
const groupOf = (option: DndQuestionOption) =>
  /^(Cantrip|Level \d+)(?=,|$)/.exec(option.hint ?? '')?.[1] ?? '';

function Tick({
  option,
  checked,
  full,
  type,
  name,
  grouped,
  onToggle,
}: {
  option: DndQuestionOption;
  checked: boolean;
  full: boolean;
  type: 'checkbox' | 'radio';
  name?: string;
  /** Its level is the heading above it, so the hint leaves it out. */
  grouped: boolean;
  onToggle: () => void;
}) {
  const hint = grouped ? option.hint?.replace(/^(Cantrip|Level \d+),\s*/, '') : option.hint;
  const blocked = !checked && (full || !!option.disabled);
  return (
    <div className="min-w-0">
      <label className={`flex items-start gap-1.5 text-sm text-ink ${blocked ? 'opacity-60' : ''}`}>
        <input
          type={type}
          name={name}
          className="mt-1 shrink-0"
          aria-label={option.label}
          checked={checked}
          disabled={blocked}
          onChange={onToggle}
        />
        <span className="min-w-0 break-words">
          {/* "Blindness/Deafness" may break after the slash. */}
          {option.label.replace(/\//g, '/\u200b')}
          {hint && <span className={`${HINT} block`}>{hint}</span>}
          {option.disabled && !checked && (
            <span className={`${HINT} block`}>{option.disabled}</span>
          )}
        </span>
      </label>
      {option.detail && (
        <div className="pl-5">
          <Detail text={option.detail} />
        </div>
      )}
    </div>
  );
}

export default function QuestionField({
  question,
  from,
  disabled,
  onChange,
}: {
  question: DndQuestion;
  /** What gives it: "Rogue 1". */
  from?: string;
  disabled?: boolean;
  onChange: (picked: string[]) => void;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const { options, picked, min, max } = question;
  const open = picked.length < min;
  const one = max === 1;
  const repeat = question.repeat ?? 1;
  const long = options.length > LONG;
  // By level, cantrips first: "Cantrip" sorts before "Level 1".
  const groups = [...new Set(options.map(groupOf))].sort();
  const grouped = groups.length > 0 && !groups.includes('');
  const chosen = options.find((option) => option.value === picked[0]);
  const wanted = search.trim().toLowerCase();
  const shown = wanted
    ? options.filter((option) =>
        `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(wanted)
      )
    : options;

  const toggle = (value: string) => {
    if (one) onChange([value]);
    else
      onChange(
        picked.includes(value) ? picked.filter((other) => other !== value) : [...picked, value]
      );
  };

  const body = () => {
    if (options.length === 0) return <p className={HINT}>Nothing to choose from yet.</p>;

    if (repeat > 1)
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {options.map((option) => {
            const count = picked.filter((value) => value === option.value).length;
            const less = () => {
              const at = picked.lastIndexOf(option.value);
              onChange(picked.filter((_, index) => index !== at));
            };
            return (
              <div key={option.value} className="flex items-center gap-1.5 text-sm text-ink">
                <button
                  type="button"
                  aria-label={`Less ${option.label}`}
                  disabled={count === 0}
                  onClick={less}
                  className="p-1 rounded-sm bg-ink/10 hover:bg-ink/20 disabled:opacity-40"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <span className="w-6 text-center" aria-label={`${option.label} points`}>
                  +{count}
                </span>
                <button
                  type="button"
                  aria-label={`More ${option.label}`}
                  disabled={!!option.disabled || count >= repeat || picked.length >= max}
                  onClick={() => onChange([...picked, option.value])}
                  className="p-1 rounded-sm bg-ink/10 hover:bg-ink/20 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <span className="min-w-0">
                  {option.label}
                  {(option.disabled ?? option.hint) && (
                    <span className={`${HINT} block`}>{option.disabled ?? option.hint}</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      );

    if (one && (min === 0 || options.length > FEW))
      return (
        <>
          <select
            aria-label={question.title}
            value={picked[0] ?? ''}
            onChange={(event) => onChange(event.target.value ? [event.target.value] : [])}
            className="input-cozy w-full disabled:opacity-50"
          >
            <option value="">{min === 0 ? 'None' : 'Choose…'}</option>
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={!!option.disabled && option.value !== picked[0]}
              >
                {option.label}
                {(option.disabled ?? option.hint) && ` (${option.disabled ?? option.hint})`}
              </option>
            ))}
          </select>
          {chosen?.detail && <Detail text={chosen.detail} />}
        </>
      );

    const ticks = (among: DndQuestionOption[]) => (
      <div
        className={
          options.some((option) => option.detail)
            ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2'
            : 'grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1'
        }
      >
        {among.map((option) => (
          <Tick
            key={option.value}
            option={option}
            checked={picked.includes(option.value)}
            full={!one && picked.length >= max}
            type={one ? 'radio' : 'checkbox'}
            name={one ? id : undefined}
            grouped={grouped}
            onToggle={() => toggle(option.value)}
          />
        ))}
      </div>
    );
    return (
      <>
        {long && (
          <input
            type="search"
            aria-label={`Search ${question.title}`}
            placeholder="Search…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="input-cozy w-full text-sm py-1"
          />
        )}
        {long && picked.length > 0 && (
          <p className={HINT}>
            Chosen:{' '}
            {picked
              .map((value) => options.find((option) => option.value === value)?.label ?? value)
              .join(', ')}
          </p>
        )}
        <div className={long ? 'max-h-72 overflow-y-auto pr-1 space-y-2' : 'space-y-2'}>
          {grouped
            ? groups.map((group) => {
                const among = shown.filter((option) => groupOf(option) === group);
                return (
                  among.length > 0 && (
                    <div key={group}>
                      <span className="block text-xs font-medium text-ink-muted">
                        {group === 'Cantrip' ? 'Cantrips' : group}
                      </span>
                      {ticks(among)}
                    </div>
                  )
                );
              })
            : ticks(shown)}
          {shown.length === 0 && <p className={HINT}>Nothing matches.</p>}
        </div>
      </>
    );
  };

  return (
    <fieldset
      disabled={disabled}
      data-question={question.id}
      className={`rounded-lg border p-3 space-y-2 min-w-0 ${open ? 'border-warning/50' : 'border-ink/10'}`}
    >
      <legend className="text-sm font-medium text-ink px-1">
        {question.title}
        {from ? ` · ${from}` : ''}
        {max > 1 ? ` (${picked.length} of ${max})` : ''}
        {open && <span className="badge-warning ml-2">Still to choose</span>}
      </legend>
      {question.text && <p className={HINT}>{question.text}</p>}
      {body()}
    </fieldset>
  );
}
