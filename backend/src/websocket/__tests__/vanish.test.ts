// A creature gone for good keeps a marker that holds no space, until the DM shows its token again (vanish.ts).

import type { Token } from '../shared';
import { offTheMap, returnTo, settleVanished } from '../vanish';

const map = { width: 10, height: 10 };
const token = (id: string, x: number, more: Partial<Token> = {}): Token => ({ id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...more }) as unknown as Token;
const banished = { spellEffects: [{ id: 'banishment', spell: 'Banishment', casterId: 'cleric', running: 'r' }] };
const gone = { vanished: { x: 2, y: 1, visible: true, gone: true } };

it('stays off the map once the spell is over, and holds no space', () => {
  const [kept] = settleVanished([token('fiend', 2, { visible: false, metadata: gone })], map);
  expect(kept).toMatchObject({ visible: false, metadata: gone });
  expect(offTheMap(kept)).toBe(true);
  // Another creature comes back to that very square.
  expect(returnTo(token('ogre', 5), { x: 2, y: 1 }, [kept], map)).toEqual({ x: 2, y: 1 });
});

it('is on the map again once the DM shows it, and can be taken away again', () => {
  const shown = token('fiend', 2, { metadata: { ...gone, ...banished } });
  expect(offTheMap(token('fiend', 2, { metadata: gone }))).toBe(false);
  const [away] = settleVanished([shown], map);
  expect(away).toMatchObject({ visible: false, metadata: { vanished: { x: 2, y: 1, visible: true } } });
  expect(away.metadata!.vanished).not.toHaveProperty('gone');
});
