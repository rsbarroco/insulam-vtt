/** Where the party's tokens arrive in a scene. */

import { placeParty, type Board } from '../partyPlacement';

const one = { width: 1, height: 1 };
const token = (width = 1) => ({ position: { x: 0, y: 0 }, size: { width, height: width } });
const board = (blocked: Array<[number, number]> = [], width = 6, height = 5): Board => {
  const marks = new Array(width * height).fill(0);
  for (const [x, y] of blocked) marks[y * width + x] = 1;
  return { width, height, heights: { cols: width, rows: height, heights: new Array(width * height).fill(0), blocked: marks } as Board['heights'] };
};
const distinct = (places: Array<{ x: number; y: number }>) => new Set(places.map((p) => `${p.x},${p.y}`)).size;

it('takes the entry squares in order, past a taken and an impassable one', () => {
  const standing = [{ position: { x: 1, y: 0 }, size: one }];
  const entry = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }];
  const places = placeParty([{ token: token() }, { token: token() }], entry, standing, board([[2, 0]]));
  expect(places).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }]);
});

it('puts the rest beside the last entry square, one to a square and on the map', () => {
  const places = placeParty(Array.from({ length: 5 }, () => ({ token: token() })), [{ x: 0, y: 0 }], [], board());
  expect(places[0]).toEqual({ x: 0, y: 0 });
  expect(distinct(places)).toBe(5);
  for (const { x, y } of places) expect(x >= 0 && y >= 0 && x < 6 && y < 5).toBe(true);
});

it('gives back the place somebody left, before anyone arriving may take it', () => {
  const wanted = { x: 2, y: 2 };
  const entry = [wanted, { x: 3, y: 2 }];
  expect(placeParty([{ token: token() }, { token: token(), wanted }], entry, [], board())).toEqual([{ x: 3, y: 2 }, wanted]);
  const occupied = [{ position: wanted, size: one }];
  expect(placeParty([{ token: token(), wanted }], entry, occupied, board())).toEqual([{ x: 3, y: 2 }]);
});

it('finds a Large creature room for all its squares', () => {
  const [at] = placeParty([{ token: token(2) }], [{ x: 5, y: 4 }], [], board());
  expect(at).toEqual({ x: 4, y: 3 });
});

it('comes in at the middle with no entry squares, and somewhere on a map with no room', () => {
  expect(placeParty([{ token: token() }], [], [], board())).toEqual([{ x: 3, y: 2 }]);
  const full = board(Array.from({ length: 4 }, (_, i): [number, number] => [i % 2, Math.floor(i / 2)]), 2, 2);
  expect(placeParty([{ token: token() }], [{ x: 9, y: 9 }], [], full)).toEqual([{ x: 1, y: 1 }]);
});
