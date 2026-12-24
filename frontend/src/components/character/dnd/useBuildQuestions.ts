import { useEffect, useRef, useState } from 'react';
import type { DndBuildDraft, DndBuildQuestion } from '@/types';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { withPicks } from './questionPicks';

/** Long enough that ticking through a list asks the server once in a while and not at every tick. */
const PAUSE_MS = 200;

/**
 * What the builder's form still asks, as the server works it out for what is
 * chosen so far. While an answer is on its way the last questions stay, with
 * the picks as the form has them.
 */
export function useBuildQuestions(
  campaignId: string,
  draft: DndBuildDraft | null
): { questions: DndBuildQuestion[]; problem: string | null } {
  const key = draft ? JSON.stringify(draft) : '';
  const [answer, setAnswer] = useState<{ key: string; questions: DndBuildQuestion[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!key) return;
    let current = true;
    const timer = setTimeout(
      () => {
        api
          .getDndBuildQuestions(campaignId, JSON.parse(key) as DndBuildDraft)
          .then(({ questions }) => {
            if (!current) return;
            setAnswer({ key, questions });
            setProblem(null);
          })
          .catch((error: unknown) => {
            if (current)
              setProblem(apiErrorMessage(error) ?? 'The choices left could not be worked out');
          });
      },
      first.current ? 0 : PAUSE_MS
    );
    first.current = false;
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [campaignId, key]);

  // Out of date, the picks are the form's.
  const questions = (answer?.questions ?? []).map((question) =>
    answer!.key === key ? question : withPicks(question, draft?.answers ?? {})
  );
  return { questions, problem };
}
