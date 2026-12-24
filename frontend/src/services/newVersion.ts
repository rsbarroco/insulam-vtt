/**
 * A page left open while the server is upgraded still asks for the parts of
 * the version it was loaded from, which are gone.
 *
 * When a part does not load, the page asks which version the server gives
 * out now. If it is another, and nothing on the page would be lost, it loads
 * itself again, once for each version: a second failure for the same one is
 * shown and left to the reader, so a server in trouble makes no page loop.
 */

import { hasUnsavedWork } from '@/services/unsavedWork';

const RELOADED_FOR = 'cozyvtt.reloadedFor';

/** The boxes and choices changed by hand on this page. */
const touched = new Set<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
document.addEventListener(
  'input',
  ({ target }) => {
    if (
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLInputElement && target.type !== 'search')
    ) {
      touched.add(target);
    }
  },
  true
);

/** Whether loading the page again could take something from the reader: unsaved changes, words typed, an open dialog. */
export function somethingToLose(): boolean {
  for (const box of touched) if (!box.isConnected) touched.delete(box);
  return (
    hasUnsavedWork() ||
    [...touched].some((box) => box.value !== '') ||
    document.querySelector('[role="dialog"]') !== null
  );
}

/** The script a page starts from: built files are named by what is in them, so each version has its own. */
const entryOf = (page: Document): string | null =>
  page.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null;

/** The version the server gives out now when it is not this page's, or null. */
async function newVersion(): Promise<string | null> {
  try {
    const answer = await fetch('/', { cache: 'no-store' });
    if (!answer.ok) return null;
    const now = entryOf(new DOMParser().parseFromString(await answer.text(), 'text/html'));
    return now && now !== entryOf(document) ? now : null;
  } catch {
    return null;
  }
}

/** Notes that the page is about to load itself for this version. False when it did before, or cannot keep the note. */
function firstTimeFor(version: string): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_FOR) === version) return false;
    sessionStorage.setItem(RELOADED_FOR, version);
    return sessionStorage.getItem(RELOADED_FOR) === version;
  } catch {
    return false;
  }
}

/** What to do about a part that did not load. */
export type MissingPart = 'reloading' | 'newVersion' | 'unreachable';

export async function partMissing(reload: () => void): Promise<MissingPart> {
  const version = await newVersion();
  if (!version) return 'unreachable';
  if (somethingToLose() || !firstTimeFor(version)) return 'newVersion';
  reload();
  return 'reloading';
}
