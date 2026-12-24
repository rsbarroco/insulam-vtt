import { expect, it } from 'vitest';
import { unstretched } from '../pictureSquares';

it('gives the squares of the picture’s shape, keeping the longer side', () => {
  expect(unstretched({ width: 3000, height: 1500 }, { width: 20, height: 20 })).toEqual({
    width: 20,
    height: 10,
  });
  expect(unstretched({ width: 1000, height: 4000 }, { width: 20, height: 20 })).toEqual({
    width: 5,
    height: 20,
  });
});

it('says nothing when the squares fit, or almost', () => {
  expect(unstretched({ width: 2000, height: 1990 }, { width: 20, height: 20 })).toBeNull();
  expect(unstretched({ width: 3000, height: 1500 }, { width: 40, height: 20 })).toBeNull();
  expect(unstretched({ width: 0, height: 0 }, { width: 20, height: 20 })).toBeNull();
});
