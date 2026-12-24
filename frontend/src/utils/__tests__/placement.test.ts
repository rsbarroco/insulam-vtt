/** Creatures added one after another do not land on each other or share a name. */
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { freeSpotNearMiddle, numberedName } from '../placement';
import { useViewCentre } from '../viewCentre';

const one = { width: 1, height: 1 };
const map = { width: 20, height: 15 };

describe('the square a new token goes to', () => {
  it('is the middle of the map while that is free', () => {
    expect(freeSpotNearMiddle(map, one, [])).toEqual({ x: 10, y: 7 });
  });

  it('is beside what stands there, and never on it', () => {
    const placed: { position: { x: number; y: number }; size: typeof one }[] = [];
    for (let i = 0; i < 6; i++)
      placed.push({ position: freeSpotNearMiddle(map, one, placed), size: one });
    expect(new Set(placed.map(({ position }) => `${position.x},${position.y}`)).size).toBe(6);
  });

  it('has room for the whole of a large creature', () => {
    const size = { width: 2, height: 2 };
    const at = freeSpotNearMiddle(map, size, [{ position: { x: 10, y: 7 }, size: one }]);
    const covers = at.x <= 10 && at.x + 1 >= 10 && at.y <= 7 && at.y + 1 >= 7;
    expect(covers).toBe(false);
  });

  it('is the middle again on a map with no room', () => {
    const full = [{ position: { x: 0, y: 0 }, size: { width: 20, height: 15 } }];
    expect(freeSpotNearMiddle(map, one, full)).toEqual({ x: 10, y: 7 });
  });
});

describe('on the map on screen', () => {
  const shown = { ...map, id: 'map-a' };

  it('is the middle of what is on screen, and the squares beside it for the next ones', () => {
    const view = renderHook(({ middle }) => useViewCentre('map-a', () => middle), {
      initialProps: { middle: { x: 3, y: 12 } },
    });
    const first = freeSpotNearMiddle(shown, one, []);
    expect(first).toEqual({ x: 3, y: 12 });
    const next = freeSpotNearMiddle(shown, one, [{ position: first, size: one }]);
    expect(Math.hypot(next.x - 3, next.y - 12)).toBe(1);

    view.rerender({ middle: { x: 17, y: 2 } });
    expect(freeSpotNearMiddle(shown, one, [])).toEqual({ x: 17, y: 2 });
    // Another map is not the one on screen, and neither is this one once its view closes.
    expect(freeSpotNearMiddle({ ...shown, id: 'map-b' }, one, [])).toEqual({ x: 10, y: 7 });
    view.unmount();
    expect(freeSpotNearMiddle(shown, one, [])).toEqual({ x: 10, y: 7 });
  });

  it('is never a square nobody can stand on', () => {
    const blocked = new Array(map.width * map.height).fill(0);
    blocked[7 * map.width + 10] = 1;
    expect(freeSpotNearMiddle({ ...map, tileHeights: { blocked } }, one, [])).not.toEqual({ x: 10, y: 7 });
  });
});

it('numbers the second creature of a name, and fills a gap', () => {
  expect(numberedName('Goblin', [])).toBe('Goblin');
  expect(numberedName('Goblin', [{ name: 'Goblin' }])).toBe('Goblin 2');
  expect(numberedName('Goblin', [{ name: 'Goblin' }, { name: 'Goblin 3' }])).toBe('Goblin 2');
});
