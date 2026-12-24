// ============================================
// lazyPart — React.lazy, for a page that may outlive its server's version
//
// A part that does not load used to throw, and the error page took everything
// on screen with it. Here the rest of the page stays, and a note says what to
// do; or the page has loaded itself again already (services/newVersion.ts).
// ============================================

import { lazy, useState, type ComponentType, type LazyExoticComponent } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import { errorSummary } from '@/utils/errors';
import { partMissing, type MissingPart } from '@/services/newVersion';

const WORDS: Record<Exclude<MissingPart, 'reloading'>, { title: string; text: string }> = {
  newVersion: {
    title: 'A new version is out',
    text: 'This page was opened before it, and part of it is no longer there. Reload to go on. What you typed here and did not save is lost by that, so copy it first.',
  },
  unreachable: {
    title: 'Part of the page did not load',
    text: 'Check your connection, then reload the page. What you typed here and did not save is lost by that, so copy it first.',
  },
};

export function MissingPartNotice({
  why,
  onClose,
}: {
  why: keyof typeof WORDS;
  /** The dialog that did not load is closed with the note, so it can be asked for again. */
  onClose?: () => void;
}) {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return createPortal(
    <div
      role="alert"
      className="fixed inset-x-4 bottom-4 z-9998 mx-auto max-w-md rounded-lg border-2 border-info/30 bg-surface-light p-4 text-ink shadow-lg"
    >
      <p className="font-semibold">{WORDS[why].title}</p>
      <p className="mt-1 text-sm">{WORDS[why].text}</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setShown(false);
            onClose?.();
          }}
        >
          Not now
        </Button>
        <Button size="sm" icon={RefreshCcw} onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    </div>,
    document.body
  );
}

type Part<Props> = { default: ComponentType<Props> };

export function lazyPart<Props>(
  load: () => Promise<Part<Props>>
): LazyExoticComponent<ComponentType<Props>> {
  return lazy(() =>
    load().catch(async (error: unknown): Promise<Part<Props>> => {
      console.error('A part of the page did not load:', errorSummary(error));
      const why = await partMissing(() => window.location.reload());
      // The page is on its way out: what waits for the part goes on waiting.
      if (why === 'reloading') return new Promise(() => {});
      return {
        default: (props) => (
          <MissingPartNotice why={why} onClose={(props as { onClose?: () => void }).onClose} />
        ),
      };
    })
  );
}
