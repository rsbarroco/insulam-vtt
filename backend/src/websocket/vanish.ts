// ============================================
// Creatures a spell takes off the map: Banishment, Maze, Blink
// (castEffects.ts, `vanishes`)
//
// While the effect is on it, its token is hidden from the players, and where
// it stood is kept: "the target reappears in the space it left or in the
// nearest unoccupied space if that space is occupied" (Banishment). The DM
// sees it all the while. Settled in every change of a map's tokens
// (runningSpells.ts), so whatever ends the spell brings the creature back.
//
// Pure: a map's tokens in, the tokens out.
// ============================================

import { castEffectOf } from '../rules/dnd/castEffects';
import { lastingSpellsOf } from '../rules/dnd/spellEffects';
import type { Token } from './shared';

export const VANISHED = 'vanished';

export interface Vanished {
  x: number;
  y: number;
  /** Whether the players saw its token before. */
  visible: boolean;
  /** It does not come back: a creature of another plane banished for the whole minute. Its token stays, hidden, until the DM shows or removes it. */
  gone?: true;
}

export function vanishedOf(metadata: Record<string, unknown> | null | undefined): Vanished | null {
  const kept = metadata?.[VANISHED] as Partial<Vanished> | undefined;
  return kept && typeof kept.x === 'number' && typeof kept.y === 'number' && typeof kept.visible === 'boolean' ? (kept as Vanished) : null;
}

/** Whether a creature is off the map, its token a marker that holds no space. One gone for good is back once the DM shows its token. */
export function offTheMap(token: Pick<Token, 'metadata' | 'visible'>): boolean {
  const kept = vanishedOf(token.metadata);
  return kept !== null && !(kept.gone && token.visible !== false);
}

const taken = (token: Token): boolean => lastingSpellsOf(token.metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.vanishes);

const boxOf = (token: Token, at: { x: number; y: number }) => ({ x: at.x, y: at.y, w: token.size?.width ?? 1, h: token.size?.height ?? 1 });
type Box = ReturnType<typeof boxOf>;
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The space a creature left, or the nearest free one. */
export function returnTo(token: Token, left: { x: number; y: number }, list: readonly Token[], map: { width: number; height: number }): { x: number; y: number } {
  const others = list.filter((other) => other.id !== token.id && other.layer === token.layer && other.type !== 'object' && !offTheMap(other) && !(other.hp && other.hp.max > 0 && other.hp.current <= 0)).map((other) => boxOf(other, other.position));
  const own = boxOf(token, left);
  let best: { x: number; y: number; far: number } | null = null;
  for (let y = 0; y + own.h <= map.height; y++) {
    for (let x = 0; x + own.w <= map.width; x++) {
      const far = Math.max(Math.abs(x - left.x), Math.abs(y - left.y)) + Math.hypot(x - left.x, y - left.y) / 1000;
      if (best && far >= best.far) continue;
      if (!others.some((other) => meet({ ...own, x, y }, other))) best = { x, y, far };
    }
  }
  return best ? { x: best.x, y: best.y } : left;
}

/** The tokens with those a spell has just taken away hidden, and those it lets go of back. */
export function settleVanished(list: Token[], map: { width: number; height: number }): Token[] {
  let next = list;
  for (const token of list) {
    // One gone for good keeps its marker, until the DM has shown it again.
    const kept = offTheMap(token) ? vanishedOf(token.metadata) : null;
    const away = taken(token);
    if (away === (kept !== null) || kept?.gone) continue;
    let changed: Token;
    if (away) {
      const marker: Vanished = { x: token.position.x, y: token.position.y, visible: token.visible !== false };
      changed = { ...token, visible: false, metadata: { ...(token.metadata ?? {}), [VANISHED]: marker } };
    } else {
      const { [VANISHED]: _gone, ...metadata } = (token.metadata ?? {}) as Record<string, unknown>;
      changed = { ...token, visible: kept!.visible, position: { ...token.position, ...returnTo(token, kept!, next, map) }, metadata };
    }
    next = next.map((other) => (other.id === token.id ? changed : other));
  }
  return next;
}
