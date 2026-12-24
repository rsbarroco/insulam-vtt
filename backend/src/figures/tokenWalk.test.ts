import { facingAfterWalk, MAX_WALK_SQUARES, stepFacing, straightWalk, walkedPath } from './tokenWalk';

describe('stepFacing', () => {
  const from = { x: 5, y: 5 };
  it('looks the way of a straight step: north is up the rows', () => {
    expect(stepFacing(from, { x: 5, y: 6 })).toBe(0);
    expect(stepFacing(from, { x: 6, y: 5 })).toBe(1);
    expect(stepFacing(from, { x: 5, y: 4 })).toBe(2);
    expect(stepFacing(from, { x: 4, y: 5 })).toBe(3);
  });
  it('keeps the facing on a diagonal that goes its way, and looks across otherwise', () => {
    expect(stepFacing(from, { x: 6, y: 6 }, 0)).toBe(0);
    expect(stepFacing(from, { x: 6, y: 6 }, 1)).toBe(1);
    expect(stepFacing(from, { x: 6, y: 6 }, 2)).toBe(1);
    expect(stepFacing(from, { x: 4, y: 4 }, undefined)).toBe(3);
  });
  it('keeps the facing without a step', () => {
    expect(stepFacing(from, from, 3)).toBe(3);
    expect(stepFacing(from, from)).toBeUndefined();
  });
});

describe('straightWalk', () => {
  it('steps one square at a time to the end', () => {
    expect(straightWalk({ x: 1, y: 1 }, { x: 4, y: 1 })).toEqual([{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }]);
    expect(straightWalk({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual([]);
    const walk = straightWalk({ x: 0, y: 0 }, { x: 7, y: 3 });
    expect(walk).toHaveLength(7);
    expect(walkedPath(walk, { x: 0, y: 0 }, { x: 7, y: 3 })).toEqual(walk);
  });
});

describe('walkedPath', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 1, y: 2 };
  it('takes neighbouring squares from the start to the end, and only their x and y', () => {
    expect(walkedPath([{ x: 0, y: 1, note: 'psst' }, { x: 1, y: 2 }], from, to)).toEqual([{ x: 0, y: 1 }, { x: 1, y: 2 }]);
  });
  it.each([
    ['nothing', undefined],
    ['no squares', []],
    ['a jump', [{ x: 1, y: 2 }]],
    ['a square walked on the spot', [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 2 }]],
    ['another end', [{ x: 0, y: 1 }]],
    ['half a square', [{ x: 0.5, y: 1 }, { x: 1, y: 2 }]],
    ['something else', ['north', null]],
  ])('refuses %s', (_what, raw) => {
    expect(walkedPath(raw, from, to)).toBeNull();
  });
  it('refuses one longer than a walk may be', () => {
    const steps = Array.from({ length: MAX_WALK_SQUARES + 1 }, (_, i) => ({ x: (i + 1) % 2, y: 0 }));
    expect(walkedPath(steps, from, steps[steps.length - 1])).toBeNull();
  });
});

it('a walk leaves the token facing the way its last step went', () => {
  expect(facingAfterWalk({ x: 0, y: 0 }, [{ x: 1, y: 0 }, { x: 1, y: 1 }], 2)).toBe(0);
  expect(facingAfterWalk({ x: 0, y: 0 }, [], 2)).toBe(2);
});
