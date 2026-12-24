// ============================================
// The first step of the attack menu: which action
//
// The actions in groups (menuModel.ts), with what each costs. A row opens the
// action's options; the button at its end makes it at once, as it stands,
// when nothing has to be chosen. What cannot be used now is kept apart, with
// the reason. The arrow keys move through the rows.
// ============================================

import { useRef, useState } from 'react';
import type { CombatActionSummary } from '@/types';
import { cn } from '@/utils/cn';
import { verbFor } from './choices';
import {
  areaOf,
  costMarks,
  describe,
  grouped,
  matches,
  takesSlot,
  unavailable,
  type Area,
  type Moment,
  type Unavailable,
  type Uses,
} from './menuModel';

/** Something the menu does that is not one of the attacker's actions: Help, Hunter's Mark. */
export interface OtherAction {
  name: string;
  detail: string;
  marks: string[];
  title: string;
  spent?: string;
  /** The server refuses it: the row cannot be opened. */
  refused?: boolean;
  /** What the target needs most now: listed before the attacks. */
  first?: boolean;
  run: () => void;
}

/** With more entries than this, a box to search them. */
const LONG = 8;

/** An action the button of its row can make as it stands: no slot to choose, no wall to place, nobody to pick. */
const quick = (action: CombatActionSummary) =>
  !takesSlot(action) && !action.zone?.wall && !action.areaHeal && !action.cast?.choice && !action.choice;

function Marks({ marks }: { marks: string[] }) {
  return (
    <span className="flex shrink-0 flex-wrap justify-end gap-1">
      {marks.map((mark) => (
        <span
          key={mark}
          className="rounded-sm border border-ink/25 px-1 text-[11px] leading-4 text-ink-muted"
        >
          {mark}
        </span>
      ))}
    </span>
  );
}

const ROW =
  'min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-ink/10 focus-visible:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand';

function Row({
  name,
  marks,
  detail,
  reason,
  title,
  disabled,
  now,
  onOpen,
  onAim,
}: {
  name: string;
  marks: string[];
  detail: string;
  /** Why it cannot be used now. */
  reason?: Unavailable;
  title?: string;
  disabled: boolean;
  /** Makes the action at once. */
  now?: { label: string; text: string; run: () => void };
  onOpen: () => void;
  onAim?: (on: boolean) => void;
}) {
  return (
    <li
      className="flex items-stretch gap-1"
      onPointerEnter={onAim && (() => onAim(true))}
      onPointerLeave={onAim && (() => onAim(false))}
      onFocus={onAim && (() => onAim(true))}
      onBlur={onAim && (() => onAim(false))}
    >
      <button
        type="button"
        data-row
        title={title}
        disabled={disabled || reason?.refused === true}
        onClick={onOpen}
        className={cn(ROW, reason && 'opacity-70')}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium text-ink">{name}</span>
          <Marks marks={marks} />
        </span>
        {detail && <span className="block text-xs text-ink-muted">{detail}</span>}
        {reason && <span className="block text-xs text-danger-ink">{reason.reason}</span>}
      </button>
      {now && !reason && (
        <button
          type="button"
          disabled={disabled}
          aria-label={now.label}
          title={`${now.label} now, as the rules give it`}
          onClick={now.run}
          className="shrink-0 self-center rounded-md border border-brand/50 px-2 py-1.5 text-xs font-medium text-brand-ink hover:bg-brand/15 disabled:opacity-50"
        >
          {now.text}
        </button>
      )}
    </li>
  );
}

export default function ActionList({
  actions,
  others,
  moment,
  uses,
  busy,
  onOpen,
  onNow,
  onAim,
}: {
  actions: readonly CombatActionSummary[];
  others: readonly OtherAction[];
  moment: Moment;
  uses: Uses;
  busy: boolean;
  onOpen: (action: CombatActionSummary) => void;
  onNow: (action: CombatActionSummary) => void;
  onAim: (area: Area | null) => void;
}) {
  const [typed, setTyped] = useState('');
  const [showSpent, setShowSpent] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const searching = typed.trim() !== '';
  const found = searching ? actions.filter((action) => matches(action, typed)) : actions;
  const reasons = new Map(found.map((action) => [action.index, unavailable(action, moment)]));
  const usable = found.filter((action) => !reasons.get(action.index));
  const spent = found.filter((action) => reasons.get(action.index));
  const groups = grouped(usable, uses);
  const shownOthers = others.filter(
    (other) =>
      !searching ||
      `${other.name} ${other.detail}`.toLowerCase().includes(typed.trim().toLowerCase())
  );
  const urgent = shownOthers.filter((other) => other.first && !other.spent);
  const readyOthers = shownOthers.filter((other) => !other.first && !other.spent);
  const spentOthers = shownOthers.filter((other) => other.spent);
  const spentCount = spent.length + spentOthers.length;
  const openSpent = showSpent || searching || (usable.length === 0 && spent.length > 0);

  /** The arrow keys go from row to row; Home and End to the first and the last. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const inBox = event.target instanceof HTMLInputElement;
    if (inBox && event.key !== 'ArrowDown') return;
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-row]:not(:disabled)') ?? []),
    ];
    if (rows.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const at = rows.findIndex((row) => row.parentElement?.contains(document.activeElement));
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? rows.length - 1
          : event.key === 'ArrowDown'
            ? Math.min(rows.length - 1, at + 1)
            : Math.max(0, at - 1);
    rows[next].focus();
    rows[next].scrollIntoView?.({ block: 'nearest' });
  };

  const rowOf = (action: CombatActionSummary, reason?: Unavailable) => (
    <Row
      key={action.index}
      name={action.name}
      marks={costMarks(action)}
      detail={describe(action)}
      reason={reason}
      disabled={busy}
      onOpen={() => onOpen(action)}
      onAim={(on) => onAim(on ? areaOf(action) : null)}
      now={
        quick(action)
          ? {
              label: `${verbFor(action)} ${action.name}`,
              text: verbFor(action).split(' ')[0],
              run: () => onNow(action),
            }
          : undefined
      }
    />
  );
  const otherRow = (other: OtherAction) => (
    <Row
      key={other.name}
      name={other.name}
      marks={other.marks}
      detail={other.detail}
      title={other.title}
      reason={other.spent ? { reason: other.spent, refused: other.refused === true } : undefined}
      disabled={busy}
      onOpen={other.run}
    />
  );
  const heading = 'px-2 pt-1 text-xs font-semibold text-ink-muted';

  return (
    <div ref={listRef} className="space-y-1" onKeyDown={onKeyDown}>
      {actions.length + others.length > LONG && (
        <input
          type="search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="Search actions"
          aria-label="Search actions"
          className="input-cozy sticky top-0 z-10 w-full py-1 text-sm"
        />
      )}
      {urgent.length > 0 && <ul>{urgent.map(otherRow)}</ul>}
      {groups.map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h3 className={heading}>{group.label}</h3>
          <ul>
            {group.actions.map((action) => rowOf(action))}
            {group.key === 'features' && readyOthers.map(otherRow)}
          </ul>
        </section>
      ))}
      {readyOthers.length > 0 && !groups.some((group) => group.key === 'features') && (
        <section aria-label="Features and other actions">
          <h3 className={heading}>Features and other actions</h3>
          <ul>{readyOthers.map(otherRow)}</ul>
        </section>
      )}
      {spentCount > 0 && (
        <section aria-label="Not usable now">
          <button
            type="button"
            aria-expanded={openSpent}
            onClick={() => setShowSpent((shown) => !shown)}
            className={cn(heading, 'w-full rounded-md py-1 text-left hover:bg-ink/10')}
          >
            {openSpent ? '▾' : '▸'} Not usable now ({spentCount})
          </button>
          {openSpent && (
            <ul>
              {spent.map((action) => rowOf(action, reasons.get(action.index)!))}
              {spentOthers.map(otherRow)}
            </ul>
          )}
        </section>
      )}
      {searching && found.length + shownOthers.length === 0 && (
        <p className="px-2 text-sm text-ink-muted">Nothing here is called that.</p>
      )}
    </div>
  );
}
