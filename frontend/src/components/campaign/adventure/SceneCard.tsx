// ============================================
// A scene in the DM's list: a line to go to it by, and what the DM runs it with
// ============================================

import { useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  Pencil,
  Swords,
  Trash2,
  Users,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import type { CombatCheckAck, CombatCheckEvent } from '@/types';
import type { AdventureScene, SceneEdit } from '@/types/adventure';
import { cn } from '@/utils/cn';
import ChallengeCall, { type PartyToken } from './ChallengeCall';

export interface SceneCardProps {
  scene: AdventureScene;
  /** Its place in the adventure, from 1. */
  number: number;
  count: number;
  current: boolean;
  textShown: boolean;
  busy: boolean;
  /** The party's tokens, while this is the scene on the table. */
  party: PartyToken[];
  /** How many of those who travel are not on the scene's map yet. */
  missing: number;
  fighting: boolean;
  onGo: () => void;
  onFight: () => void;
  onShowText: (shown: boolean) => void;
  onEdit: () => void;
  onChange: (edit: SceneEdit) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
  resolve: (check: CombatCheckEvent) => Promise<CombatCheckAck>;
}

const heading = 'text-xs font-semibold uppercase tracking-wide text-ink-secondary';

export default function SceneCard({
  scene,
  number,
  count,
  current,
  textShown,
  busy,
  party,
  missing,
  fighting,
  onGo,
  onFight,
  onShowText,
  onEdit,
  onChange,
  onMove,
  onDelete,
  resolve,
}: SceneCardProps) {
  const [opened, setOpened] = useState<boolean | null>(null);
  // The scene on the table is open until the DM closes it; the others are closed until opened.
  const open = opened ?? current;
  const bodyId = useId();
  const standing = scene.monsters.filter((monster) => !monster.down);

  return (
    <li
      className={cn(
        'rounded-cozy border bg-surface',
        current ? 'border-brand ring-1 ring-brand' : 'border-moss-green/20'
      )}
    >
      <div className="flex items-start gap-2 p-3">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpened(!open)}
        >
          {open ? (
            <ChevronDown className="mt-0.5 h-5 w-5 shrink-0" />
          ) : (
            <ChevronRight className="mt-0.5 h-5 w-5 shrink-0" />
          )}
          <span className="min-w-0">
            <span className="block font-semibold text-ink">
              {number}. {scene.name}
            </span>
            <span
              className={cn('block text-xs', scene.map ? 'text-ink-secondary' : 'text-danger-ink')}
            >
              {current && <span className="font-semibold text-brand-ink">On the table now · </span>}
              {scene.map
                ? `${standing.length} ${standing.length === 1 ? 'creature' : 'creatures'} standing`
                : 'Its map was deleted: edit the scene and choose another'}
            </span>
          </span>
        </button>
        {!current && scene.map && (
          <Button type="button" size="sm" icon={MapPin} disabled={busy} onClick={onGo}>
            Go
          </Button>
        )}
      </div>

      {open && (
        <div id={bodyId} className="space-y-4 border-t border-moss-green/20 p-3">
          {current && (
            <div className="flex flex-wrap gap-2">
              {!fighting && (
                <Button type="button" size="sm" icon={Swords} disabled={busy} onClick={onFight}>
                  Start the fight here
                </Button>
              )}
              {missing > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={Users}
                  disabled={busy}
                  onClick={onGo}
                >
                  Bring the party here ({missing} missing)
                </Button>
              )}
            </div>
          )}

          {scene.readAloud && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className={heading}>Read aloud</h4>
                {current && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon={textShown ? EyeOff : Eye}
                    disabled={busy}
                    onClick={() => onShowText(!textShown)}
                  >
                    {textShown ? 'Take off the screens' : 'Show the players'}
                  </Button>
                )}
              </div>
              <p className="whitespace-pre-line border-l-4 border-accent/60 pl-3 text-sm italic text-ink">
                {scene.readAloud}
              </p>
            </section>
          )}
          {scene.notes && (
            <section className="space-y-1.5">
              <h4 className={heading}>Your notes</h4>
              <p className="whitespace-pre-line text-sm text-ink">{scene.notes}</p>
            </section>
          )}
          {scene.objectives.length > 0 && (
            <section className="space-y-1.5">
              <h4 className={heading}>Objectives</h4>
              <ul className="space-y-1">
                {scene.objectives.map((objective) => (
                  <li key={objective.id}>
                    <label className="flex items-start gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={objective.done}
                        disabled={busy}
                        onChange={(e) =>
                          onChange({
                            objectives: scene.objectives.map((o) =>
                              o.id === objective.id ? { ...o, done: e.target.checked } : o
                            ),
                          })
                        }
                      />
                      <span className={cn(objective.done && 'line-through text-ink-secondary')}>
                        {objective.text}
                      </span>
                      {objective.secret && (
                        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-ink-secondary">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Secret
                        </span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {scene.challenges.length > 0 && (
            <section className="space-y-1.5">
              <h4 className={heading}>Challenges</h4>
              <ul className="space-y-2">
                {scene.challenges.map((challenge) => (
                  <ChallengeCall
                    key={challenge.id}
                    challenge={challenge}
                    party={party}
                    resolve={resolve}
                  />
                ))}
              </ul>
            </section>
          )}
          {scene.monsters.length > 0 && (
            <section className="space-y-1.5">
              <h4 className={heading}>On the map</h4>
              <ul className="flex flex-wrap gap-1.5">
                {scene.monsters.map((monster) => (
                  <li
                    key={monster.tokenId}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border border-moss-green/30 px-2 py-0.5 text-xs text-ink',
                      monster.down && 'line-through text-ink-secondary'
                    )}
                  >
                    {!monster.visible && <EyeOff className="h-3.5 w-3.5" aria-label="Hidden" />}
                    {monster.name}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex items-center gap-1 border-t border-moss-green/20 pt-2">
            <Button type="button" size="sm" variant="ghost" icon={Pencil} onClick={onEdit}>
              Edit
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              iconOnly
              icon={ArrowUp}
              aria-label={`Move ${scene.name} up`}
              disabled={busy || number === 1}
              onClick={() => onMove(-1)}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              iconOnly
              icon={ArrowDown}
              aria-label={`Move ${scene.name} down`}
              disabled={busy || number === count}
              onClick={() => onMove(1)}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={Trash2}
              className="ml-auto text-danger-ink"
              disabled={busy}
              onClick={onDelete}
            >
              Delete
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
