// ============================================
// Work a request leaves for after its answer
//
// A change to a light or a token goes to the table a moment later, so that a
// burst goes as one map. Nothing waits for it, and it never throws. What it
// runs is counted here, so that whoever closes the database can wait for it:
// the tests do, at the end of each file.
// ============================================

import logger from './logger';

const waiting = new Set<NodeJS.Timeout>();
const running = new Set<Promise<void>>();

/** Note work under way that nothing awaits. A failure is logged as `failed`, with `about`. */
export function followUp(work: Promise<unknown>, failed: string, about: Record<string, unknown>): void {
  const run: Promise<void> = work
    .then(() => undefined, (err) => { logger.warn(failed, { err, ...about }); })
    .finally(() => { running.delete(run); });
  running.add(run);
}

/** Do `work` in `ms`, unless cancelled first. It does not keep the process up. */
export function followUpIn(ms: number, work: () => Promise<unknown>, failed: string, about: Record<string, unknown>): { cancel: () => void } {
  const timer = setTimeout(() => {
    waiting.delete(timer);
    followUp(work(), failed, about);
  }, ms);
  timer.unref?.();
  waiting.add(timer);
  return { cancel: () => { clearTimeout(timer); waiting.delete(timer); } };
}

/** Drop what has not started, and wait for what has. */
export async function settleFollowUps(): Promise<void> {
  for (const timer of waiting) clearTimeout(timer);
  waiting.clear();
  while (running.size > 0) await Promise.all(running);
}
