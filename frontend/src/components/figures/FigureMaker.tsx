// ============================================
// FigureMaker — make a standing figure from drawn parts
//
// Works on its own copy: nothing leaves it until Save. The choices are native
// radio buttons under pictures and swatches, so arrow keys, screen readers and
// touch all work as they do on any form.
// ============================================

import {
  useDeferredValue,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Dices, Sparkles, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui';
import {
  COLOURS,
  findPart,
  GROUPS,
  PLAIN_RECIPE,
  type ColourRole,
  type GroupId,
} from '@/figures/catalogue';
import { isHexColour } from '@/figures/colour';
import { BUILDS, skeleton } from '@/figures/skeleton';
import { randomRecipe } from '@/figures/suggestRecipe';
import type { FigureRecipe } from '@/figures/types';
import { cn } from '@/utils/cn';
import FigureFooter from './FigureFooter';
import FigureCanvas, { WHOLE_FIGURE, type FigureView } from './FigureCanvas';

export interface FigureMakerProps {
  /** The saved figure, or null to start from the suggestion. */
  value: FigureRecipe | null;
  suggestion?: FigureRecipe;
  onSave(recipe: FigureRecipe): void;
  onCancel(): void;
  /** What leaving without saving is called, where it is not a cancel. */
  cancelLabel?: string;
  /** While a save is under way. */
  busy?: boolean;
}

// ── What each tab holds ─────────────────────────────────────────────────────

interface Tab {
  id: string;
  label: string;
  /** Part groups and colours, in the order shown. */
  groups: readonly GroupId[];
  colours: readonly ColourRole[];
}

const TABS: readonly Tab[] = [
  { id: 'body', label: 'Body', groups: ['build'], colours: ['skin'] },
  {
    id: 'species',
    label: 'Species',
    groups: ['head', 'ears', 'horns', 'tusks', 'tail', 'marks'],
    colours: ['skin'],
  },
  { id: 'head', label: 'Head', groups: ['face', 'hair', 'beard'], colours: ['eyes', 'hair'] },
  {
    id: 'clothes',
    label: 'Clothes',
    groups: ['outfit', 'headwear', 'cloak'],
    colours: ['outfit', 'under', 'trim', 'cloak'],
  },
  {
    id: 'gear',
    label: 'Gear',
    groups: ['armour', 'main', 'off'],
    colours: ['metal', 'leather', 'gem'],
  },
];

/** Groups whose choices are shown from the shoulders up. */
const HEAD_GROUPS: ReadonlySet<GroupId> = new Set([
  'head',
  'ears',
  'horns',
  'tusks',
  'marks',
  'face',
  'hair',
  'beard',
  'headwear',
]);

/** Choices of these groups are clearer from behind. */
const BACK_GROUPS: ReadonlySet<GroupId> = new Set(['cloak', 'tail']);

/** Set aside in the pictures of the head's own choices, which they would cover. */
const BARE_HEAD = { headwear: 'none', main: 'none', off: 'none' } as const;

/** Closer in on what a hand holds. */
const HAND_VIEWS: Partial<Record<GroupId, FigureView>> = {
  main: { x: 0, y: 40, width: 194, height: 291 },
  off: { x: 62, y: 40, width: 194, height: 291 },
};

/** A dragon's head has no use for these. */
const HUMAN_ONLY: ReadonlySet<GroupId> = new Set([
  'ears',
  'tusks',
  'marks',
  'face',
  'hair',
  'beard',
]);

const VIEWS = [
  { id: 'front-right', label: 'Front, facing right', side: 'front', mirrored: false },
  { id: 'front-left', label: 'Front, facing left', side: 'front', mirrored: true },
  { id: 'back-right', label: 'Back, facing right', side: 'back', mirrored: false },
  { id: 'back-left', label: 'Back, facing left', side: 'back', mirrored: true },
] as const;

const partOf = (recipe: FigureRecipe, group: GroupId): string => {
  const id = recipe.parts[group];
  return findPart(group, id) ? id : GROUPS[group].fallback;
};
const colourOf = (recipe: FigureRecipe, role: ColourRole): string => {
  const hex = recipe.colours[role];
  return isHexColour(hex) ? hex.toLowerCase() : COLOURS[role].fallback;
};

function headView(recipe: FigureRecipe): FigureView {
  const sk = skeleton(BUILDS[partOf(recipe, 'build')]);
  const size = 168 * sk.u;
  return { x: sk.hx - size / 2, y: Math.max(0, sk.hy - size * 0.56), width: size, height: size };
}

// ── The recipe and its past ─────────────────────────────────────────────────

interface History {
  now: FigureRecipe;
  past: readonly FigureRecipe[];
  /** The control being dragged: its many changes are undone as one. */
  drag: string | null;
}

type Change =
  | { type: 'set'; recipe: FigureRecipe }
  | { type: 'part'; group: GroupId; id: string }
  | { type: 'colour'; role: ColourRole; hex: string; dragging?: boolean }
  | { type: 'drop' }
  | { type: 'undo' };

const MOST_UNDO = 60;

function change(state: History, action: Change): History {
  const push = (now: FigureRecipe, drag: string | null = null): History => ({
    now,
    past:
      drag !== null && drag === state.drag
        ? state.past
        : [...state.past, state.now].slice(-MOST_UNDO),
    drag,
  });
  switch (action.type) {
    case 'set':
      return push(action.recipe);
    case 'part':
      return push({ ...state.now, parts: { ...state.now.parts, [action.group]: action.id } });
    case 'colour':
      return push(
        {
          ...state.now,
          colours: { ...state.now.colours, [action.role]: action.hex.toLowerCase() },
        },
        action.dragging ? action.role : null
      );
    case 'drop':
      return state.drag === null ? state : { ...state, drag: null };
    case 'undo': {
      const before = state.past[state.past.length - 1];
      return before ? { now: before, past: state.past.slice(0, -1), drag: null } : state;
    }
  }
}

// ── The maker ───────────────────────────────────────────────────────────────

export default function FigureMaker({
  value,
  suggestion,
  onSave,
  onCancel,
  cancelLabel = 'Cancel',
  busy = false,
}: FigureMakerProps) {
  const [{ now, past }, dispatch] = useReducer(change, null, () => ({
    now: value ?? suggestion ?? PLAIN_RECIPE,
    past: [],
    drag: null,
  }));
  const [tabId, setTabId] = useState(TABS[0].id);
  const [viewId, setViewId] = useState<string>(VIEWS[0].id);
  const [said, setSaid] = useState('');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const uid = useId();

  // The pictures under the choices follow a moment later on a slow device.
  const shown = useDeferredValue(now);
  const tab = TABS.find(({ id }) => id === tabId) ?? TABS[0];
  const view = VIEWS.find(({ id }) => id === viewId) ?? VIEWS[0];
  const dragon = partOf(now, 'head') === 'dragon';
  const groups = tab.groups.filter((group) => !dragon || !HUMAN_ONLY.has(group));

  const moveTab = (event: KeyboardEvent, index: number) => {
    const last = TABS.length - 1;
    const to = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setTabId(TABS[to].id);
    tabRefs.current[to]?.focus();
  };

  return (
    <div className="flex flex-col gap-4 text-ink">
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <section
          aria-label="Your figure"
          className="flex shrink-0 items-center justify-center gap-2 rounded-cozy bg-surface p-2 md:w-64 md:gap-3 md:p-3 md:flex-col"
        >
          <FigureCanvas
            recipe={now}
            side={view.side}
            mirrored={view.mirrored}
            height={138}
            label={`Your figure. ${view.label}`}
            className="md:hidden"
          />
          <FigureCanvas
            recipe={now}
            side={view.side}
            mirrored={view.mirrored}
            height={340}
            label={`Your figure. ${view.label}`}
            className="hidden md:block"
          />
          <fieldset className="grid shrink-0 grid-cols-2 gap-1.5 md:grid-cols-4 md:gap-2">
            <legend className="sr-only">View</legend>
            {VIEWS.map((entry) => (
              <label
                key={entry.id}
                title={entry.label}
                className={cn(CHOICE, 'justify-center p-0.5 md:p-1')}
              >
                <input
                  type="radio"
                  name={`${uid}-view`}
                  className="sr-only"
                  checked={entry.id === view.id}
                  onChange={() => setViewId(entry.id)}
                />
                <span className="sr-only">{entry.label}</span>
                <FigureCanvas
                  recipe={now}
                  side={entry.side}
                  mirrored={entry.mirrored}
                  height={56}
                />
              </label>
            ))}
          </fieldset>
          <div className="flex min-w-0 flex-col gap-2 md:w-full">
            <Button
              variant="secondary"
              className={TOOL}
              size="sm"
              icon={Dices}
              onClick={() => {
                dispatch({ type: 'set', recipe: randomRecipe() });
                setSaid('A random figure was made.');
              }}
            >
              Random
            </Button>
            {suggestion && (
              <Button
                variant="secondary"
                className={TOOL}
                size="sm"
                icon={Sparkles}
                onClick={() => {
                  dispatch({ type: 'set', recipe: suggestion });
                  setSaid('The figure suggested by the character sheet was put on.');
                }}
              >
                Suggested
              </Button>
            )}
            <Button
              variant="secondary"
              className={TOOL}
              size="sm"
              icon={Undo2}
              disabled={past.length === 0}
              onClick={() => {
                dispatch({ type: 'undo' });
                setSaid('The last change was undone.');
              }}
            >
              Undo
            </Button>
            <span role="status" className="sr-only">
              {said}
            </span>
          </div>
        </section>

        <div className="min-w-0 flex-1">
          <div
            role="tablist"
            aria-label="Parts of the figure"
            className="flex flex-wrap gap-1 border-b border-ink/15 pb-2"
          >
            {TABS.map(({ id, label }, index) => (
              <button
                key={id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`${uid}-tab-${id}`}
                aria-selected={id === tab.id}
                aria-controls={`${uid}-panel`}
                tabIndex={id === tab.id ? 0 : -1}
                onClick={() => setTabId(id)}
                onKeyDown={(event) => moveTab(event, index)}
                className={cn(
                  'min-h-9 rounded-cozy px-2 py-1.5 text-sm md:px-3 font-medium focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand',
                  id === tab.id ? 'bg-brand text-brand-text' : 'text-ink-secondary hover:bg-surface'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`${uid}-panel`}
            aria-labelledby={`${uid}-tab-${tab.id}`}
            className="relative mt-3 max-h-[40vh] space-y-5 overflow-y-auto overflow-x-hidden pr-1 md:max-h-[56vh]"
          >
            {groups.map((group) => (
              <PartChoices
                key={group}
                name={`${uid}-${group}`}
                group={group}
                recipe={shown}
                chosen={partOf(now, group)}
                onChoose={(id) => dispatch({ type: 'part', group, id })}
              />
            ))}
            {tab.colours.map((role) => (
              <ColourChoices
                key={role}
                name={`${uid}-${role}`}
                role={role}
                chosen={colourOf(now, role)}
                onChoose={(hex, dragging) => dispatch({ type: 'colour', role, hex, dragging })}
                onDrop={() => dispatch({ type: 'drop' })}
              />
            ))}
          </div>
        </div>
      </div>

      <FigureFooter
        cancelLabel={cancelLabel}
        busy={busy}
        onCancel={onCancel}
        onSave={() => onSave(now)}
      />
    </div>
  );
}

// ── Choices ─────────────────────────────────────────────────────────────────

/** Words only on a phone, where the buttons stand beside the figure. */
const TOOL = 'max-md:px-1! max-md:[&>svg]:hidden';

const CHOICE =
  'flex cursor-pointer flex-col items-center rounded-cozy border-2 border-transparent bg-surface-light transition-colors hover:border-brand/50 ' +
  'has-checked:border-brand has-checked:bg-brand/15 has-focus-visible:ring-2 has-focus-visible:ring-brand has-focus-visible:ring-offset-1';

interface PartChoicesProps {
  name: string;
  group: GroupId;
  recipe: FigureRecipe;
  chosen: string;
  onChoose(id: string): void;
}

function PartChoices({ name, group, recipe, chosen, onChoose }: PartChoicesProps) {
  const { label, parts } = GROUPS[group];
  const view = useMemo(
    () => (HEAD_GROUPS.has(group) ? headView(recipe) : (HAND_VIEWS[group] ?? WHOLE_FIGURE)),
    [group, recipe]
  );
  const options = useMemo(() => {
    const worn = { ...recipe.parts, ...(HEAD_GROUPS.has(group) ? BARE_HEAD : {}) };
    return Object.keys(parts).map((id) => ({
      id,
      recipe: { ...recipe, parts: { ...worn, [group]: id } },
    }));
  }, [parts, group, recipe]);
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-ink">{label}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2">
        {options.map((option) => (
          <label key={option.id} className={cn(CHOICE, 'p-1')}>
            <input
              type="radio"
              name={name}
              value={option.id}
              className="sr-only"
              checked={option.id === chosen}
              onChange={() => onChoose(option.id)}
            />
            <FigureCanvas
              recipe={option.recipe}
              side={BACK_GROUPS.has(group) ? 'back' : 'front'}
              height={HEAD_GROUPS.has(group) ? 68 : 96}
              view={view}
            />
            <span className="w-full text-center text-xs leading-tight text-ink-secondary">
              {parts[option.id].label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ColourChoicesProps {
  name: string;
  role: ColourRole;
  chosen: string;
  onChoose(hex: string, dragging: boolean): void;
  /** The colour picker was left: its next change is a new one. */
  onDrop(): void;
}

function ColourChoices({ name, role, chosen, onChoose, onDrop }: ColourChoicesProps) {
  const { label, swatches } = COLOURS[role];
  const custom = !swatches.some(({ hex }) => hex === chosen);
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-ink">{label} colour</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((swatch) => (
          <label
            key={swatch.hex}
            title={swatch.name}
            className="cursor-pointer rounded-full border-2 border-transparent p-0.5 has-checked:border-brand has-focus-visible:ring-2 has-focus-visible:ring-brand"
          >
            <input
              type="radio"
              name={name}
              value={swatch.hex}
              className="sr-only"
              checked={swatch.hex === chosen}
              onChange={() => onChoose(swatch.hex, false)}
            />
            <span className="sr-only">{swatch.name}</span>
            <span
              aria-hidden="true"
              className="block h-7 w-7 rounded-full border border-ink/30"
              style={{ backgroundColor: swatch.hex }}
            />
          </label>
        ))}
        <label
          className={cn(
            'flex cursor-pointer items-center gap-1.5 rounded-cozy border-2 px-2 py-1 text-xs text-ink-secondary',
            custom ? 'border-brand' : 'border-ink/20'
          )}
        >
          Custom
          <input
            type="color"
            aria-label={`Custom ${label.toLowerCase()} colour`}
            value={chosen}
            onChange={(event) => onChoose(event.target.value, true)}
            onBlur={onDrop}
            className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
      </div>
    </fieldset>
  );
}
