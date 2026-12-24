// ============================================
// Level up
//
// One level at a time. The server says what the level asks and what it
// changes on the sheet, for the answers given so far; this shows both, sends
// each answer back, and saves only when the player says so. The Hit Die is
// rolled by the server when the level is saved, and no sooner.
// ============================================

import { useEffect, useEffectEvent, useState } from 'react';
import { ArrowUpCircle, Loader2 } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import type {
  Character,
  DndAnswers,
  DndLevelChange,
  DndLevelGained,
  DndLevelPreview,
} from '@/types';
import api from '@/services/api';
import { apiErrorCode, apiErrorMessage } from '@/utils/errors';
import QuestionField from './QuestionField';
import { withPicks } from './questionPicks';

const PAUSE_MS = 150;
const HINT = 'text-xs text-ink-muted';
const PARTS: Array<{ kind: DndLevelChange['kind']; title: string }> = [
  { kind: 'number', title: 'Numbers' },
  { kind: 'feature', title: 'Features' },
  { kind: 'proficiency', title: 'Proficiencies' },
  { kind: 'spell', title: 'Spells' },
  { kind: 'resource', title: 'Resources' },
];

/** What a level changes, by part of the sheet, with the rule text of each feature. */
function Changes({ changes }: { changes: DndLevelChange[] }) {
  return (
    <>
      {PARTS.map(({ kind, title }) => {
        const among = changes.filter((change) => change.kind === kind);
        if (among.length === 0) return null;
        return (
          <div key={kind}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {title}
            </h4>
            <ul className="mt-1 space-y-1">
              {among.map((change, index) => (
                <li key={index} className="text-sm text-ink break-words">
                  {change.removed && <span className="text-ink-muted">Removed: </span>}
                  <span className={change.removed ? 'line-through' : undefined}>
                    {change.label}
                  </span>
                  {change.to !== undefined && (
                    <span className="font-medium">
                      : {change.from !== undefined && `${change.from} → `}
                      {change.to}
                    </span>
                  )}
                  {change.text && (
                    <details className={HINT}>
                      <summary className="cursor-pointer text-brand-ink">What it does</summary>
                      <span className="block whitespace-pre-line mt-1">{change.text}</span>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
      <h4 className="text-sm font-medium text-warning-ink">For you to do on the sheet</h4>
      <ul className="mt-1 list-disc pl-4 space-y-1 text-sm text-ink">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  );
}

export default function LevelUpDialog({
  character,
  onClose,
  onSaved,
}: {
  character: Pick<Character, 'id' | 'name'>;
  onClose: () => void;
  /** The character as stored with its new level. */
  onSaved: (character: Character) => void;
}) {
  const [answers, setAnswers] = useState<DndAnswers>({});
  /** The server's word on `answers`; out of date while it is of other answers. */
  const [preview, setPreview] = useState<{ of: DndAnswers; plan: DndLevelPreview } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [changedMeanwhile, setChangedMeanwhile] = useState(false);
  const [duringFight, setDuringFight] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gained, setGained] = useState<DndLevelGained | null>(null);

  const load = useEffectEvent(async (given: DndAnswers, isCurrent: () => boolean) => {
    try {
      const plan = await api.previewLevelUp(character.id, given);
      if (!isCurrent()) return;
      setPreview({ of: given, plan });
      setProblem(null);
    } catch (error) {
      if (isCurrent()) setProblem(apiErrorMessage(error) ?? 'The level could not be worked out');
    }
  });

  useEffect(() => {
    if (gained) return;
    let current = true;
    const timer = setTimeout(
      () => void load(answers, () => current),
      Object.keys(answers).length === 0 ? 0 : PAUSE_MS
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [answers, gained]);

  const plan = preview?.plan ?? null;
  const fresh = preview !== null && preview.of === answers;
  const questions = (plan?.questions ?? []).map((question) =>
    fresh ? question : withPicks(question, answers)
  );
  const fightAllows = !plan?.inFight || (plan.mayDuringFight && duringFight);

  const save = async () => {
    if (!plan) return;
    setSaving(true);
    setProblem(null);
    try {
      const done = await api.levelUp(character.id, {
        answers,
        updatedAt: plan.updatedAt,
        ...(duringFight ? { duringFight: true } : {}),
      });
      setGained(done);
      setChangedMeanwhile(false);
      onSaved(done.character);
    } catch (error) {
      const message = apiErrorMessage(error) ?? 'The level could not be saved';
      if (apiErrorCode(error) === 'CHARACTER_CHANGED') {
        // Worked out again on the character as it is now, with the same answers: nothing was saved.
        setAnswers({ ...answers });
        setPreview(null);
        setChangedMeanwhile(true);
      } else setProblem(message);
    } finally {
      setSaving(false);
    }
  };

  const another = () => {
    setAnswers({});
    setPreview(null);
    setProblem(null);
    setGained(null);
  };

  if (gained) {
    return (
      // A window of its own, so it opens at its top and not where the questions were scrolled to.
      <Modal
        key="gained"
        open
        onClose={onClose}
        title={`${character.name} is level ${gained.level}`}
        icon={ArrowUpCircle}
        size="lg"
        layer="overlay"
        footer={
          <>
            {gained.level < 20 && (
              <Button variant="secondary" onClick={another}>
                Gain level {gained.level + 1}
              </Button>
            )}
            <Button onClick={onClose}>Done</Button>
          </>
        }
      >
        <div className="space-y-4" aria-live="polite">
          {gained.rolled && (
            <p className="text-sm text-ink">
              The Hit Die rolled <strong>{gained.rolled.result}</strong> (d{gained.rolled.die}).
            </p>
          )}
          <Notes notes={gained.notes} />
          <Changes changes={gained.changes} />
        </div>
      </Modal>
    );
  }

  const open = questions.filter((question) => question.picked.length < question.min);
  return (
    <Modal
      open
      onClose={onClose}
      title={plan ? `${character.name}: level ${plan.level}` : `Level up ${character.name}`}
      icon={ArrowUpCircle}
      size="xl"
      layer="overlay"
      closeDisabled={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            disabled={saving || !fresh || !plan?.ready || !fightAllows}
          >
            {saving ? 'Saving…' : plan ? `Gain level ${plan.level}` : 'Level up'}
          </Button>
        </>
      }
    >
      {!plan && !problem && (
        <p className="text-sm text-ink-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Working out the level…
        </p>
      )}
      {plan && (
        <div className="space-y-4">
          {changedMeanwhile && (
            <p role="status" className="text-sm text-warning-ink">
              {character.name} was changed while this was open, and nothing was saved. This is the
              level worked out again on the character as it is now.
            </p>
          )}
          {plan.inFight && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-ink">
              {plan.mayDuringFight ? (
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={duringFight}
                    onChange={(event) => setDuringFight(event.target.checked)}
                  />
                  <span>
                    {character.name} is in a running fight. Give it the level now all the same: what
                    it has spent stays spent, and the new numbers count from here on.
                  </span>
                </label>
              ) : (
                `${character.name} is in a running fight. The level can be looked through now, and gained when the fight is over, or by the DM.`
              )}
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-5">
            <section className="space-y-3 min-w-0" aria-label="Choices of this level">
              <h3 className="text-sm font-semibold text-ink">To choose</h3>
              {questions.length === 0 && <p className={HINT}>This level asks nothing.</p>}
              {questions.map((question) => (
                <QuestionField
                  key={question.id}
                  question={question}
                  disabled={saving}
                  onChange={(picked) => setAnswers({ ...answers, [question.id]: picked })}
                />
              ))}
              {fresh &&
                plan.errors.map((error) => (
                  <p key={error} className="text-sm text-danger-ink">
                    {error}
                  </p>
                ))}
            </section>
            <section
              className="space-y-3 min-w-0 lg:sticky lg:top-0 lg:self-start"
              aria-label="What changes"
            >
              <h3 className="text-sm font-semibold text-ink">What changes on the sheet</h3>
              {plan.changes.length === 0 && (
                <p className={HINT}>Shown once the choices above say which level it is.</p>
              )}
              <Changes changes={plan.changes} />
              <Notes notes={plan.notes} />
              <p className={HINT}>
                Everything else on the sheet stays as it is: your current hit points (a level heals
                nothing), slots and uses spent, what is carried and worn, notes, and what was
                written by hand.
              </p>
            </section>
          </div>
          {open.length > 0 && (
            <p className="text-sm text-warning-ink">
              Still to choose: {open.map((question) => question.title).join(', ')}
            </p>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {problem}
        </p>
      )}
    </Modal>
  );
}
