// ============================================
// Preparing a scene: its map, texts, entry squares, objectives and challenges
//
// Nothing is saved until Save. The monsters are not here: they are the tokens
// on the scene's map, placed and hidden with the tools of the map itself.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Input, Select, Textarea } from '@/components/ui/Input';
import mapService from '@/services/map.service';
import type { AdventureScene, SceneEdit } from '@/types/adventure';
import { CHECK_ABILITIES, CHECK_SKILLS } from '@/utils/abilityChecks';
import { rollChoice, rollOf } from './challengeText';
import EntrySquares from './EntrySquares';

type Objective = NonNullable<SceneEdit['objectives']>[number];
type Challenge = NonNullable<SceneEdit['challenges']>[number];

/** A row of a list, with a key of its own while it has no id. */
let rows = 0;
const row = <T,>(value: T): { key: string; value: T } => ({ key: `row-${++rows}`, value });

export default function SceneEditor({
  campaignId,
  scene,
  saving,
  onSave,
  onCancel,
  onDirty,
}: {
  campaignId: string;
  /** Null for a new scene. */
  scene: AdventureScene | null;
  saving: boolean;
  onSave: (edit: SceneEdit) => void;
  onCancel: () => void;
  onDirty: () => void;
}) {
  const maps = useQuery({
    queryKey: ['adventure-maps', campaignId],
    queryFn: () => mapService.getMaps(campaignId),
    staleTime: 0,
  });
  const [name, setName] = useState(scene?.name ?? '');
  const [mapId, setMapId] = useState(scene?.map ? scene.mapId : '');
  const [copyMap, setCopyMap] = useState(false);
  const [readAloud, setReadAloud] = useState(scene?.readAloud ?? '');
  const [notes, setNotes] = useState(scene?.notes ?? '');
  const [entry, setEntry] = useState(scene?.entry ?? []);
  const [objectives, setObjectives] = useState(() =>
    (scene?.objectives ?? []).map((o) => row<Objective>(o))
  );
  const [challenges, setChallenges] = useState(() =>
    (scene?.challenges ?? []).map((c) => row<Challenge>(c))
  );
  const rowId = useId();

  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) onDirty();
  }, [touched, onDirty]);

  // The panel keeps how far the list of scenes was scrolled; the form starts at its top.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    void formRef.current?.scrollIntoView?.({ block: 'start' });
  }, []);

  const change = <T,>(rows: Array<{ key: string; value: T }>, key: string, part: Partial<T>) =>
    rows.map((r) => (r.key === key ? { ...r, value: { ...r.value, ...part } } : r));

  const save = () =>
    onSave({
      name: name.trim(),
      ...(mapId !== scene?.mapId || copyMap ? { mapId, copyMap } : {}),
      readAloud,
      notes,
      entry,
      objectives: objectives.map((r) => r.value).filter((o) => o.text.trim()),
      challenges: challenges.map((r) => r.value).filter((c) => c.name.trim()),
    });

  return (
    <form
      ref={formRef}
      className="space-y-5"
      onChange={() => setTouched(true)}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field label="Name" required>
        {({ 'aria-required': _required, ...field }) => (
          <Input
            {...field}
            required
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>

      <div className="space-y-2">
        <Field
          label="Map"
          required
          hint="The monsters are the tokens on this map. Place and hide them there before you play."
        >
          {({ 'aria-required': _required, ...field }) => (
            <Select
              {...field}
              required
              value={mapId}
              onChange={(e) => {
                setMapId(e.target.value);
                if (e.target.value !== mapId)
                  setEntry(e.target.value === scene?.mapId ? scene.entry : []);
              }}
            >
              <option value="" disabled>
                {maps.data?.length === 0 ? 'Make a map in the Map Library first' : 'Choose a map'}
              </option>
              {maps.data?.map((map) => (
                <option key={map.id} value={map.id}>
                  {map.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={copyMap}
            onChange={(e) => setCopyMap(e.target.checked)}
          />
          Use a copy, so that playing the scene leaves this map as it is
        </label>
      </div>

      {mapId && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Where the party arrives</legend>
          <EntrySquares
            campaignId={campaignId}
            mapId={mapId}
            squares={entry}
            onChange={(squares) => {
              setEntry(squares);
              setTouched(true);
            }}
          />
        </fieldset>
      )}

      <Field label="Text to read aloud" hint="The players can see it when you show it.">
        {(field) => (
          <Textarea
            {...field}
            rows={5}
            maxLength={5000}
            className="resize-y"
            value={readAloud}
            onChange={(e) => setReadAloud(e.target.value)}
          />
        )}
      </Field>
      <Field label="Your notes" hint="Only you see them.">
        {(field) => (
          <Textarea
            {...field}
            rows={6}
            maxLength={10000}
            className="resize-y"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        )}
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-ink">Objectives</legend>
        {objectives.map(({ key, value }, i) => (
          <div key={key} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`Objective ${i + 1}`}
              maxLength={300}
              className="min-w-48 flex-1"
              value={value.text}
              onChange={(e) => setObjectives((all) => change(all, key, { text: e.target.value }))}
            />
            <label className="flex items-center gap-1.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={value.secret}
                onChange={(e) =>
                  setObjectives((all) => change(all, key, { secret: e.target.checked }))
                }
              />
              Secret
            </label>
            <Button
              type="button"
              variant="ghost"
              iconOnly
              icon={Trash2}
              aria-label={`Delete objective ${i + 1}`}
              onClick={() => {
                setObjectives((all) => all.filter((r) => r.key !== key));
                setTouched(true);
              }}
            />
          </div>
        ))}
        {objectives.length < 20 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={Plus}
            onClick={() =>
              setObjectives((all) => [
                ...all,
                row<Objective>({ text: '', secret: false, done: false }),
              ])
            }
          >
            Add an objective
          </Button>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-ink">Challenges</legend>
        {challenges.map(({ key, value }, i) => (
          <div key={key} className="space-y-2 rounded-lg border border-moss-green/20 p-3">
            <div className="flex items-center gap-2">
              <Input
                aria-label={`Challenge ${i + 1}`}
                placeholder="Cross the wet beam"
                maxLength={200}
                value={value.name}
                onChange={(e) => setChallenges((all) => change(all, key, { name: e.target.value }))}
              />
              <Button
                type="button"
                variant="ghost"
                iconOnly
                icon={Trash2}
                aria-label={`Delete challenge ${i + 1}`}
                onClick={() => {
                  setChallenges((all) => all.filter((r) => r.key !== key));
                  setTouched(true);
                }}
              />
            </div>
            <div className="flex gap-2">
              <Select
                aria-label={`Roll of challenge ${i + 1}`}
                className="flex-1"
                value={rollChoice(value)}
                onChange={(e) => {
                  const roll = rollOf(e.target.value);
                  if (roll)
                    setChallenges((all) =>
                      change(all, key, { skill: undefined, ability: undefined, ...roll })
                    );
                }}
              >
                <optgroup label="Skills">
                  {CHECK_SKILLS.map((skill) => (
                    <option key={skill.key} value={`skill:${skill.key}`}>
                      {skill.name} ({skill.ability})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Ability checks">
                  {CHECK_ABILITIES.map((ability) => (
                    <option key={ability.key} value={`ability:${ability.key}`}>
                      {ability.name} check
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Saving throws">
                  {CHECK_ABILITIES.map((ability) => (
                    <option key={ability.key} value={`save:${ability.key}`}>
                      {ability.name} save
                    </option>
                  ))}
                </optgroup>
              </Select>
              <label
                className="flex items-center gap-1.5 text-sm text-ink"
                htmlFor={`${rowId}-${key}`}
              >
                DC
                <Input
                  id={`${rowId}-${key}`}
                  type="number"
                  min={1}
                  max={40}
                  required
                  className="w-20"
                  value={Number.isNaN(value.dc) ? '' : value.dc}
                  onChange={(e) =>
                    setChallenges((all) => change(all, key, { dc: e.target.valueAsNumber }))
                  }
                />
              </label>
            </div>
            <Textarea
              aria-label={`What challenge ${i + 1} means`}
              placeholder="What a success and a failure mean"
              rows={2}
              maxLength={1000}
              value={value.note}
              onChange={(e) => setChallenges((all) => change(all, key, { note: e.target.value }))}
            />
          </div>
        ))}
        {challenges.length < 20 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={Plus}
            onClick={() =>
              setChallenges((all) => [
                ...all,
                row<Challenge>({ name: '', kind: 'check', skill: 'perception', dc: 12, note: '' }),
              ])
            }
          >
            Add a challenge
          </Button>
        )}
      </fieldset>

      <div className="sticky bottom-0 -mx-6 flex justify-end gap-2 border-t border-moss-green/20 bg-paper-white px-6 py-3">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || !name.trim() || !mapId}>
          {saving ? 'Saving…' : scene ? 'Save the scene' : 'Add the scene'}
        </Button>
      </div>
    </form>
  );
}
