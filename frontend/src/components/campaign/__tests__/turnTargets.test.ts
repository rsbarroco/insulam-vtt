/**
 * Whom the turn bar offers for a feature that helps, and when a fight is over.
 */

import { describe, expect, it } from 'vitest';
import { TokenDisposition, TokenLayer, type CombatState, type Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { helpTargets, hostilesDown, hostilesWaiting } from '../turnTargets';

const token = (id: string, over: Partial<Token> = {}): Token =>
  ({
    id,
    name: id,
    imageUrl: '',
    position: { x: 0, y: 0 },
    size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN,
    visible: true,
    controlledBy: null,
    rotation: 0,
    conditions: [],
    metadata: {},
    disposition: TokenDisposition.FRIENDLY,
    ...over,
  }) as Token;
const hp = (current: number, max = 10) => ({ hp: { current, max, temp: 0 } }) as Partial<Token>;
const foe = { disposition: TokenDisposition.HOSTILE };
const order = (...tokens: Token[]) =>
  ({
    combatants: tokens.map((t) => ({
      tokenId: t.id,
      disposition: t.disposition ?? null,
      hp: null,
    })),
  }) as unknown as CombatState;
const ids = (list: Array<{ id: string }>) => list.map(({ id }) => id);

const cleric = token('cleric', hp(9));
const bloodied = token('bloodied', hp(4));
const hale = token('hale', hp(10));
const dying = token('dying', { characterId: 'c-dying' });
const dead = token('dead', { characterId: 'c-dead' });
const hidden = token('hidden', { ...hp(3), visible: false });
const enemy = token('enemy', { ...hp(2), ...foe });
const everyone = [cleric, bloodied, hale, dying, dead, hidden, enemy];
const sheets = {
  'c-dying': { current: 0, max: 10, down: 'dying' },
  'c-dead': { current: 0, max: 10, down: 'dead' },
} as unknown as Record<string, CharacterHpInfo>;

describe('helpTargets', () => {
  it('leaves the dead, the other side and the hidden out of a healing touch', () => {
    const { living } = helpTargets(cleric, order(...everyone), everyone, sheets, false);
    expect(ids(living)).toEqual(['cleric', 'bloodied', 'hale', 'dying']);
  });

  it('offers Preserve Life to the Bloodied alone', () => {
    const { bloodied: low } = helpTargets(cleric, order(...everyone), everyone, sheets, true);
    expect(ids(low)).toEqual(['bloodied', 'dying', 'hidden']);
  });

  it('offers inspiration to the others who can hear it, not to one at 0 Hit Points', () => {
    const { hearing } = helpTargets(cleric, order(...everyone), everyone, sheets, false);
    expect(ids(hearing)).toEqual(['bloodied', 'hale']);
  });

  it('gives a hostile creature its own side', () => {
    const other = token('other', { ...hp(5), ...foe });
    const { living } = helpTargets(
      enemy,
      order(enemy, other, hale),
      [enemy, other, hale],
      {},
      true
    );
    expect(ids(living)).toEqual(['enemy', 'other']);
  });
});

describe('hostilesDown', () => {
  const fallen = token('fallen', { ...hp(0), ...foe });

  it('is true once every hostile creature in the fight is at 0', () => {
    expect(hostilesDown(order(cleric, fallen), [cleric, fallen], {})).toBe(true);
    expect(hostilesDown(order(cleric, fallen, enemy), [cleric, fallen, enemy], {})).toBe(false);
  });

  it('is false for a fight with no hostile creature, or one whose Hit Points nobody keeps', () => {
    expect(hostilesDown(order(cleric), [cleric], {})).toBe(false);
    const unknown = token('unknown', foe);
    expect(hostilesDown(order(fallen, unknown), [fallen, unknown], {})).toBe(false);
  });

  it('names the hostile creatures standing on the map outside the fight', () => {
    const list = [cleric, fallen, enemy];
    expect(ids(hostilesWaiting(order(cleric, fallen), list, {}))).toEqual(['enemy']);
  });
});
