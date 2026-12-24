// ============================================
// WallPicker — where a wall spell goes (Wall of Fire, Blade Barrier, Wall of
// Force…), under its row in the attack menu.
//
// A line runs from one square to another: open the menu on the square where
// it starts and press Start here, then open it on the square where it ends.
// A ring goes round the square the menu is open on, at the radius chosen.
// Wall of Fire also asks which side burns. The server lays the squares
// (rules/dnd/spellZones.ts, wallLayout) and refuses a wall longer or wider
// than the spell allows.
// ============================================

import { useEffect, useRef, useState } from 'react';
import type { CombatActionSummary, WallSide } from '@/types';
import Button from '@/components/ui/Button';

type Cell = { x: number; y: number };

/** What the menu sends: the square in `point`, and the line's end or the ring's radius in `wall`. */
export interface WallPlan {
  point: Cell;
  wall: { to?: Cell; radiusFeet?: number; side?: WallSide };
}

/** Where each caster started each wall spell's line, kept while the menu is closed and opened again. */
const starts = new Map<string, Cell>();

const COMPASS: ReadonlyArray<{ side: WallSide; normal: Cell }> = [
  { side: 'north', normal: { x: 0, y: -1 } },
  { side: 'south', normal: { x: 0, y: 1 } },
  { side: 'east', normal: { x: 1, y: 0 } },
  { side: 'west', normal: { x: -1, y: 0 } },
];

/** The compass sides a line from `from` to `to` has, as the server counts them: those not along it. */
export function lineSides(from: Cell, to: Cell): WallSide[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return [];
  return COMPASS.filter(({ normal }) => dx * normal.y - dy * normal.x !== 0).map(
    ({ side }) => side
  );
}

/** Squares from one square to another, both counted: the line's length in squares. */
const squaresAlong = (from: Cell, to: Cell) =>
  Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) + 1;

const same = (a: Cell | undefined, b: Cell | undefined) =>
  a !== undefined && b !== undefined && a.x === b.x && a.y === b.y;

export default function WallPicker({
  attackerId,
  action,
  point,
  onChange,
  onStarted,
}: {
  attackerId: string;
  action: CombatActionSummary;
  /** The square the menu is open on, if it is open on a square. */
  point?: Cell;
  onChange: (plan: WallPlan | null) => void;
  /** A line's first square was chosen: what to do next. The menu closes, so the far end can be reached. */
  onStarted: (next: string) => void;
}) {
  const wall = action.zone?.wall;
  const key = `${attackerId}:${action.name}`;
  const [form, setForm] = useState<'line' | 'ring'>('line');
  const [start, setStart] = useState<Cell | undefined>(() => starts.get(key));
  const [radius, setRadius] = useState(5);
  const [side, setSide] = useState<WallSide | ''>('');
  // The menu's handler, called when the plan changes, not when the menu draws again.
  const report = useRef(onChange);
  report.current = onChange;

  const ringSides: WallSide[] = ['inside', 'outside'];
  const sides = form === 'ring' ? ringSides : start && point ? lineSides(start, point) : [];
  const chosenSide = wall?.hotSide ? (sides.includes(side as WallSide) ? side : sides[0]) : '';

  useEffect(() => {
    const send = report.current;
    if (!wall || !point) return send(null);
    const burning = chosenSide ? { side: chosenSide as WallSide } : {};
    if (form === 'ring') return send({ point, wall: { radiusFeet: radius, ...burning } });
    if (!start || same(start, point)) return send(null);
    send({ point: start, wall: { to: point, ...burning } });
  }, [wall, point, form, radius, start, chosenSide]);

  if (!wall) return null;
  if (!point) {
    return (
      <span className="block px-2 pb-1 text-xs text-ink-muted">
        Open the menu on an empty square to place the wall.
      </span>
    );
  }
  const radii = Array.from({ length: Math.floor(wall.ringFeet / 2 / 5) }, (_, i) => (i + 1) * 5);
  const startHere = () => {
    starts.set(key, point);
    setStart(point);
    onStarted(`${action.name} starts at (${point.x}, ${point.y}). Open the menu where it ends.`);
  };
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1 text-xs text-ink-muted">
      <select
        aria-label={`${action.name}: shape`}
        className="input-cozy text-xs py-0.5"
        value={form}
        onChange={(event) => setForm(event.target.value as 'line' | 'ring')}
      >
        <option value="line">Line, up to {wall.lineFeet} ft</option>
        <option value="ring">Ring, up to {wall.ringFeet} ft across</option>
      </select>
      {form === 'line' &&
        (start && !same(start, point) ? (
          <>
            <span className="text-ink">
              From square ({start.x}, {start.y}) to here ({squaresAlong(start, point) * 5} ft)
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={startHere}>
              Start here instead
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={startHere}>
              Start here
            </Button>
            <span>
              {start ? 'then open the menu where it ends' : 'Start the line on this square'}
            </span>
          </>
        ))}
      {form === 'ring' && (
        <label className="flex items-center gap-1">
          Radius
          <select
            aria-label={`${action.name}: radius`}
            className="input-cozy text-xs py-0.5"
            value={radius}
            onChange={(event) => setRadius(Number(event.target.value))}
          >
            {radii.map((feet) => (
              <option key={feet} value={feet}>
                {feet} ft
              </option>
            ))}
          </select>
        </label>
      )}
      {wall.hotSide && sides.length > 0 && (
        <label className="flex items-center gap-1">
          Burning side
          <select
            aria-label={`${action.name}: burning side`}
            className="input-cozy text-xs py-0.5"
            value={chosenSide}
            onChange={(event) => setSide(event.target.value as WallSide)}
          >
            {sides.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      )}
    </span>
  );
}
