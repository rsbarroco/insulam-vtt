/**
 * Token names keeping off each other on the tactical board.
 */

import { describe, it, expect } from 'vitest';
import { MAX_LIFT, placeLabels, type LabelWish, type Rect } from '../iso/labelPlacement';

const label = (id: string, x: number, bottom = 100, width = 60, height = 16): LabelWish => ({
  id,
  x,
  bottom,
  width,
  height,
});
const boxes = (labels: LabelWish[], placed: ReadonlyMap<string, number | null>): Rect[] =>
  labels.flatMap(({ id, x, bottom, width, height }) => {
    const lift = placed.get(id);
    return lift === null || lift === undefined
      ? []
      : [
          {
            left: x - width / 2,
            right: x + width / 2,
            top: bottom - lift - height,
            bottom: bottom - lift,
          },
        ];
  });
const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('placeLabels', () => {
  it('leaves names with room where they are', () => {
    expect([...placeLabels([label('a', 0), label('b', 80)], [])]).toEqual([
      ['a', 0],
      ['b', 0],
    ]);
  });

  it('raises the later of two that meet just clear of the first', () => {
    const placed = placeLabels([label('near', 0), label('far', 20)], []);
    expect(placed.get('near')).toBe(0);
    expect(placed.get('far')).toBe(17);
  });

  it('leaves out one that would have to go too far up', () => {
    const placed = placeLabels(
      ['a', 'b', 'c', 'd'].map((id, i) => label(id, i * 5)),
      []
    );
    expect([...placed.values()]).toEqual([0, 17, MAX_LIFT, null]);
  });

  it('keeps off what is fixed, such as another token’s hit point bar', () => {
    const bar = { left: -10, right: 10, top: 90, bottom: 95 };
    expect(placeLabels([label('a', 0)], [bar]).get('a')).toBe(11);
  });

  it('never leaves two shown names on each other, in a crowd', () => {
    const crowd = Array.from({ length: 60 }, (_, i) =>
      label(`t${i}`, (i * 37) % 300, 100 + ((i * 53) % 90), 40 + ((i * 7) % 60))
    );
    const shown = boxes(crowd, placeLabels(crowd, []));
    expect(shown.length).toBeGreaterThan(5);
    shown.forEach((a, i) => shown.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it('gives the same answer again when nothing has moved', () => {
    const labels = [label('a', 0), label('b', 20), label('c', 40), label('d', 10)];
    const first = placeLabels(labels, []);
    const second = placeLabels(labels, [], first);
    expect([...placeLabels(labels, [], second)]).toEqual([...second]);
  });

  it('does not come and go at the edge of fitting', () => {
    const at = (x: number, before?: ReadonlyMap<string, number | null>) =>
      placeLabels([label('a', 0), label('b', x)], [], before);
    // Touching by a pixel raises it; the pixel back does not put it down.
    const raised = at(59);
    expect(raised.get('b')).toBe(17);
    expect(at(61).get('b')).toBe(0);
    expect(at(61, raised).get('b')).toBe(17);
    expect(at(67, raised).get('b')).toBe(0);
  });
});
