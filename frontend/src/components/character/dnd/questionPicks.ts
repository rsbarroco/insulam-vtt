import type { DndAnswers, DndQuestion } from '@/types';

/**
 * A question with the picks the form has for it: for as long as the server's
 * answer to the latest pick is on its way. Only what it still offers, and no
 * more than it takes.
 */
export function withPicks<Q extends DndQuestion>(question: Q, answers: DndAnswers): Q {
  const given = answers[question.id];
  if (!given) return question;
  return {
    ...question,
    picked: given
      .filter((value) => question.options.some((option) => option.value === value))
      .slice(0, question.max),
  };
}
