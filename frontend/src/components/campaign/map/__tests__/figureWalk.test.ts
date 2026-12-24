/** A token walking to its new square: where it is drawn at each moment. */

import { describe, it, expect } from 'vitest';
import { beginWalk, onTheirWalks, walkPose, WALK_MAX_MS, WALK_STEP_MS } from '../iso/figureWalk';
import { createHeightGrid, withHeight } from '../iso/heightGrid';

const ONE = { width: 1, height: 1 };
const start = { x: 0, y: 0 };
const east = [
  { x: 1, y: 0 },
  { x: 2, y: 0 },
];

describe('a walk', () => {
  it('goes from square to square, a step at a time, and is over at the end', () => {
    const walk = beginWalk(start, east, 2, 1000);
    expect(walk.stepMs).toBe(WALK_STEP_MS);
    expect(walkPose(walk, 1000, ONE, null)?.at).toEqual({ x: 0, y: 0 });
    expect(walkPose(walk, 1000 + 75, ONE, null)?.at).toEqual({ x: 0.5, y: 0 });
    expect(walkPose(walk, 1000 + 225, ONE, null)?.at).toEqual({ x: 1.5, y: 0 });
    expect(walkPose(walk, 1000 + 300, ONE, null)).toBeNull();
  });

  it('turns with each step', () => {
    const walk = beginWalk(
      start,
      [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
      2,
      0
    );
    expect(walkPose(walk, 10, ONE, null)?.facing).toBe(1);
    expect(walkPose(walk, 160, ONE, null)?.facing).toBe(0);
  });

  it('takes no longer than the cap, however far it goes', () => {
    const far = Array.from({ length: 60 }, (_, i) => ({ x: i + 1, y: 0 }));
    const walk = beginWalk(start, far, 1, 0);
    expect(walkPose(walk, WALK_MAX_MS - 5, ONE, null)).not.toBeNull();
    expect(walkPose(walk, WALK_MAX_MS + 1, ONE, null)).toBeNull();
  });

  it('is up before it crosses onto a taller tile, and down only after leaving one', () => {
    const heights = withHeight(createHeightGrid(3, 1), 1, 0, 2);
    const walk = beginWalk(start, east, 1, 0);
    expect(walkPose(walk, 37.5, ONE, heights)?.height).toBeCloseTo(1);
    expect(walkPose(walk, 75, ONE, heights)?.height).toBe(2);
    expect(walkPose(walk, 225, ONE, heights)?.height).toBe(2);
    expect(walkPose(walk, 262.5, ONE, heights)?.height).toBeCloseTo(1);
  });

  it('goes on from where a walk still under way is', () => {
    const first = beginWalk(start, east, 2, 0);
    const second = beginWalk({ x: 2, y: 0 }, [{ x: 2, y: 1 }], 1, 225, first);
    expect(walkPose(second, 225, ONE, null)?.at).toEqual({ x: 1.5, y: 0 });
    expect(second.squares[second.squares.length - 1]).toEqual({ x: 2, y: 1 });
    // One long over is not walked again.
    expect(beginWalk({ x: 2, y: 0 }, [{ x: 2, y: 1 }], 1, 9000, first).squares).toHaveLength(2);
  });
});

describe('onTheirWalks', () => {
  const token = (x: number) => ({ id: 'a', cell: { x, y: 0 }, size: ONE });
  it('places the walking token and forgets a walk that is over or no longer leads to it', () => {
    const walks = new Map([['a', beginWalk(start, east, 1, 0)]]);
    expect(onTheirWalks([token(2)], walks, 75, null)[0].walk?.at).toEqual({ x: 0.5, y: 0 });
    expect(onTheirWalks([token(2)], walks, 900, null)[0]).not.toHaveProperty('walk');
    expect(walks.size).toBe(0);

    walks.set('a', beginWalk(start, east, 1, 0));
    expect(onTheirWalks([token(5)], walks, 75, null)[0]).not.toHaveProperty('walk');
    expect(walks.size).toBe(0);
  });
});
