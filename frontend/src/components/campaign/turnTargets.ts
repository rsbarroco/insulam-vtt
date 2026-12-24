// ============================================
// Whom the acting creature may choose for a feature that helps
//
// The turn bar's lists (Lay on Hands, Preserve Life, Bardic Inspiration) hold
// the acting creature and the others in the fight on its side. The dead are
// left out, since nothing in these lists raises them, and so is whoever the
// feature's own rule leaves out. The server checks range and sight.
//
// Pure: no React, no socket.
// ============================================

import type { CombatState, Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { isHostile } from './map/iso/tacticalStats';
import { isTokenDead, isTokenDowned, visibleTokenHp } from './map/tokenHitTest';

export interface HelpTargets {
  /** Whoever can be touched and healed: the living, the acting creature first. */
  living: Array<{ id: string; name: string }>;
  /** Of those, the Bloodied, and the ones whose Hit Points this viewer is not shown. */
  bloodied: Array<{ id: string; name: string }>;
  /** Of the others, who can hear a word of inspiration: not one at 0 Hit Points. */
  hearing: Array<{ id: string; name: string }>;
}

export function helpTargets(
  acting: Token | null,
  combat: Pick<CombatState, 'combatants'>,
  tokens: readonly Token[],
  characterHp: Record<string, CharacterHpInfo>,
  isDM: boolean
): HelpTargets {
  if (!acting) return { living: [], bloodied: [], hearing: [] };
  const others = combat.combatants.flatMap(({ tokenId }) => {
    const token = tokenId === acting.id ? undefined : tokens.find((entry) => entry.id === tokenId);
    return token &&
      (isDM || token.visible !== false) &&
      isHostile(token) === isHostile(acting) &&
      !isTokenDead(token, characterHp)
      ? [token]
      : [];
  });
  const named = (list: readonly Token[]) =>
    list.map((token) => ({ id: token.id, name: tokenDisplayName(token) }));
  return {
    living: named([acting, ...others]),
    bloodied: named(
      [acting, ...others].filter((token) => {
        const hp = visibleTokenHp(token, characterHp, isDM);
        return !hp || hp.current <= hp.max / 2;
      })
    ),
    hearing: named(others.filter((token) => !isTokenDowned(token, characterHp))),
  };
}

/**
 * Whether every hostile creature in the fight is down: there was one at
 * least, and none has Hit Points left. One whose Hit Points nobody keeps
 * counts as standing.
 */
export function hostilesDown(
  combat: Pick<CombatState, 'combatants'>,
  tokens: readonly Token[],
  characterHp: Record<string, CharacterHpInfo>
): boolean {
  const hostile = combat.combatants.flatMap((entry) => {
    const token = tokens.find(({ id }) => id === entry.tokenId);
    if (!token) return entry.disposition === 'hostile' ? [(entry.hp?.current ?? 1) <= 0] : [];
    return isHostile(token) ? [isTokenDowned(token, characterHp)] : [];
  });
  return hostile.length > 0 && hostile.every(Boolean);
}

/** The hostile creatures standing on the map that are not in the fight, such as one still hidden. */
export function hostilesWaiting(
  combat: Pick<CombatState, 'combatants'>,
  tokens: readonly Token[],
  characterHp: Record<string, CharacterHpInfo>
): Token[] {
  const inOrder = new Set(combat.combatants.map(({ tokenId }) => tokenId));
  return tokens.filter(
    (token) => !inOrder.has(token.id) && isHostile(token) && !isTokenDowned(token, characterHp)
  );
}
