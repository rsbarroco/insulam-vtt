import { expect, it } from 'vitest';
import { downState } from '../downState';

it('is null for a creature that stands, or whose hit points are not known', () => {
  expect(downState({ current: 1 }, true)).toBeNull();
  expect(downState(null, false)).toBeNull();
});

it('is dead for a creature at 0, and what the death saves say for a character', () => {
  expect(downState({ current: 0 }, false)).toBe('dead');
  expect(downState({ current: 0 }, true)).toBe('dying');
  expect(downState({ current: 0, down: 'stable' }, true)).toBe('stable');
  expect(downState({ current: 0, down: 'dead' }, true)).toBe('dead');
});
