// ============================================
// How a creature at 0 hit points stands: dying, stable or dead
//
// A character rolls death saves, which its sheet keeps and its hit points
// carry (utils/characterHp.ts); any other creature is dead at 0, as the rules
// have it unless the DM says otherwise.
// ============================================

import type { CharacterHpInfo } from './characterHp';

export type DownState = NonNullable<CharacterHpInfo['down']>;

export const DOWN_LABELS: Record<DownState, { label: string; title: string }> = {
  dying: { label: 'Dying', title: 'At 0 hit points, making death saving throws' },
  stable: { label: 'Stable', title: 'At 0 hit points, Stable: no more death saving throws' },
  dead: { label: 'Dead', title: 'At 0 hit points and dead' },
};

/** Null while it stands. `isCharacter`: it has a sheet, so it dies by its death saves only. */
export function downState(
  hp: Pick<CharacterHpInfo, 'current' | 'down'> | null | undefined,
  isCharacter: boolean
): DownState | null {
  if (!hp || hp.current > 0) return null;
  return hp.down ?? (isCharacter ? 'dying' : 'dead');
}
