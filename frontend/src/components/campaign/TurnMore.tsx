// ============================================
// The rest of a turn, behind one button
//
// A character of two classes has a dozen features on its turn, and the bar
// that held them all covered the lower map. The bar keeps what every turn
// uses; the rest opens above it, and stays open until it is closed. On a phone
// it lies over the board, so there it closes once something in it was used.
// What a feature asks (whom to heal, how much) opens inside, in line.
// ============================================

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useMediaQuery } from '@/hooks/useMediaQuery';

export default function TurnMore({
  name,
  used = 0,
  children,
}: {
  name: string;
  /** How many times something in it was used so far. */
  used?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const narrow = useMediaQuery('(max-width: 639px)');
  const [seen, setSeen] = useState(used);
  if (used !== seen) {
    setSeen(used);
    if (narrow) setOpen(false);
  }
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !panelRef.current?.contains(document.activeElement)) return;
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [open]);
  return (
    <>
      <Button
        ref={buttonRef}
        variant="secondary"
        size="sm"
        icon={MoreHorizontal}
        className="max-sm:[&>svg]:mr-0"
        aria-expanded={open}
        title="Class features, checks, concentration and the rest of what a turn can hold"
        onClick={() => setOpen((shown) => !shown)}
      >
        <span className="max-sm:sr-only">More</span>
      </Button>
      {open && (
        <div
          ref={panelRef}
          role="group"
          aria-label={`More for ${name}`}
          className="absolute bottom-full inset-x-0 mx-auto mb-2 w-max max-w-full sm:max-w-md max-h-[45vh] overflow-y-auto glass-panel bg-parchment/95 backdrop-blur-xs p-2 flex flex-wrap items-center gap-2 shadow-lg [&_.absolute]:static [&_.absolute]:translate-x-0 [&_.absolute]:mt-2 [&_.absolute]:mb-0 [&_.absolute]:max-w-full [&_.absolute]:shadow-none"
        >
          {children}
        </div>
      )}
    </>
  );
}
