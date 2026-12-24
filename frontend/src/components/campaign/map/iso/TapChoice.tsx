// ============================================
// The creatures a tap may have meant
//
// On a phone showing the whole board, creatures side by side are closer
// together than a finger is wide. A tap that could mean several offers their
// names; a mouse, which points at one, never sees this.
// ============================================

import type { Token } from '@/types';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

/** How far from a tap, in screen pixels, the middle of a creature may be and still be what was meant. */
const FINGER = 18;
/** The most creatures the list names, the nearest first. */
const MOST = 6;
const WIDTH = 208;
const ROW = 44;

export interface Tapped {
  x: number;
  y: number;
  tokens: Token[];
  choose: (token: Token) => void;
}

/** The tokens whose middle is within a finger of a point of the screen, the nearest first. */
export function tokensNear(
  at: { x: number; y: number },
  bodies: readonly { token: Token; centre: { x: number; y: number } }[]
): Token[] {
  return bodies
    .map(({ token, centre }) => ({ token, far: Math.hypot(centre.x - at.x, centre.y - at.y) }))
    .filter(({ far }) => far <= FINGER)
    .sort((a, b) => a.far - b.far)
    .slice(0, MOST - 1)
    .map(({ token }) => token);
}

/** Those a finger may have meant: the one it is on first, then those near it, the dead only when nobody living is there. */
export function meantByTap(
  on: Token | null | undefined,
  near: readonly Token[],
  isDead: (token: Token) => boolean
): Token[] {
  const all = on ? [on, ...near.filter(({ id }) => id !== on.id)] : [...near];
  const living = all.filter((token) => !isDead(token));
  return living.length > 0 ? living : all;
}

export default function TapChoice({
  tapped,
  tokens,
  view,
  onClose,
}: {
  tapped: Tapped;
  /** The tokens the viewer sees now: one that left while the list was open is not named. */
  tokens: readonly Token[];
  view: { width: number; height: number };
  onClose: () => void;
}) {
  const there = tapped.tokens.flatMap(({ id }) => tokens.find((token) => token.id === id) ?? []);
  if (there.length === 0) return null;
  const height = ROW * (there.length + 1) + 16;
  const kept = (value: number, most: number) => Math.max(8, Math.min(value, most - 8));
  return (
    <div
      role="menu"
      aria-label="Which one?"
      className="glass-panel absolute z-30 bg-parchment/95 p-2 text-sm text-ink"
      style={{
        left: kept(tapped.x - WIDTH / 2, view.width - WIDTH),
        top: kept(tapped.y + FINGER, view.height - height),
        width: WIDTH,
      }}
    >
      {there.map((token) => (
        <button
          key={token.id}
          type="button"
          role="menuitem"
          className="block min-h-11 w-full truncate rounded-sm px-2 text-left font-medium hover:bg-ink/10"
          onClick={() => {
            onClose();
            tapped.choose(token);
          }}
        >
          {tokenDisplayName(token)}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        className="block min-h-11 w-full px-2 text-left text-ink-muted"
        onClick={onClose}
      >
        None of these
      </button>
    </div>
  );
}
