// ============================================
// The tactical board's tokens for the keyboard and screen readers
//
// The board is a canvas, which has nothing in it to focus. This is one tab
// stop holding a button for each token, the arrow keys going from one to the
// next. It is out of sight until it has the keyboard's focus; then the board
// rings the token and the button shows its name.
// ============================================

import { useImperativeHandle, useRef, useState, type Ref } from 'react';

export interface ListedToken {
  readonly id: string;
  readonly name: string;
  /** What else is said of it: its square, its hit points, its conditions. */
  readonly detail: string;
}

export interface TokenListHandle {
  /** Give a token's button focus, if the token is listed. */
  focus: (tokenId: string) => void;
}

interface TacticalTokenListProps {
  tokens: readonly ListedToken[];
  /** The token the keyboard is on, or null when it is elsewhere. */
  onFocusToken: (tokenId: string | null) => void;
  onOpen: (tokenId: string) => void;
  ref?: Ref<TokenListHandle>;
}

export default function TacticalTokenList({
  tokens,
  onFocusToken,
  onOpen,
  ref,
}: TacticalTokenListProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const stop = tokens.some((token) => token.id === stopId) ? stopId : tokens[0]?.id;
  const buttons = () => [...(barRef.current?.querySelectorAll('button') ?? [])];

  useImperativeHandle(ref, () => ({
    focus: (tokenId) =>
      buttons()
        .find((button) => button.dataset.token === tokenId)
        ?.focus({ preventScroll: true }),
  }));

  if (tokens.length === 0) return null;

  const onKeyDown = (event: React.KeyboardEvent) => {
    const all = buttons();
    const at = all.indexOf(event.target as HTMLButtonElement);
    const to = {
      ArrowRight: (at + 1) % all.length,
      ArrowDown: (at + 1) % all.length,
      ArrowLeft: (at - 1 + all.length) % all.length,
      ArrowUp: (at - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all[to]?.focus();
  };

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Tokens on the board: arrow keys to choose, Enter for a token's menu"
      onKeyDown={onKeyDown}
    >
      {tokens.map((token) => (
        <button
          key={token.id}
          type="button"
          data-token={token.id}
          tabIndex={token.id === stop ? 0 : -1}
          aria-haspopup="dialog"
          className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-4 focus-visible:left-4 focus-visible:z-20 focus-visible:max-w-[calc(100%-2rem)] focus-visible:rounded-cozy focus-visible:bg-parchment focus-visible:px-3 focus-visible:py-1.5 focus-visible:text-sm focus-visible:text-ink focus-visible:ring-2 focus-visible:ring-brand"
          onFocus={(event) => {
            setStopId(token.id);
            // Focus given back after a click is not someone looking for a token.
            if (event.currentTarget.matches(':focus-visible')) onFocusToken(token.id);
          }}
          onBlur={() => onFocusToken(null)}
          onClick={() => onOpen(token.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            onOpen(token.id);
          }}
        >
          <span className="font-medium">{token.name}</span>{' '}
          <span className="text-ink-muted">{token.detail}</span>
        </button>
      ))}
    </div>
  );
}
