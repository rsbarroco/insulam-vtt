/**
 * Drawing a built scene. The pictures themselves are looked at; these pin what
 * decides them: when a piece is drawn against figures and tall tiles in every
 * turn of the camera, when it fades, how walls join, and that a frame stops
 * drawing new pictures when its time is up.
 */

import { describe, it, expect, vi } from 'vitest';
import { PROP_KINDS, type PropKindId, type SceneProp } from '@/utils/mapScene';
import { PictureCache, pictureFor, startFrame } from '../iso/artCache';
import {
  hidesFigure,
  joinsOf,
  lookOf,
  placeProps,
  stripsOf,
  type PropPicture,
} from '../iso/drawProps';
import { frontSteps } from '../iso/drawTerrain';
import { createHeightGrid, withHeight } from '../iso/heightGrid';
import { JOIN, PROP_ART } from '../iso/propArt';
import { drawOrder, toBoard, type Cell, type IsoView, type QuarterTurn } from '../iso/projection';

const TURNS = [0, 1, 2, 3] as QuarterTurn[];
const view = (rotation: QuarterTurn = 0): IsoView => ({
  cols: 12,
  rows: 10,
  gridSize: 50,
  rotation,
});
const prop = (
  kind: PropKindId,
  x: number,
  y: number,
  turn: SceneProp['turn'] = 0,
  id = `${kind}${x},${y}`
): SceneProp => ({
  id,
  kind,
  x,
  y,
  turn,
});

/** Where in the drawing order each cell comes. */
function orderOf(v: IsoView): Map<string, number> {
  return new Map([...drawOrder(v)].map((cell, i) => [`${cell.x},${cell.y}`, i]));
}
const middleOf = (cell: Cell, v: IsoView) => toBoard(cell.x + 0.5, cell.y + 0.5, v);

describe('the order of scenery and figures', () => {
  it('draws a piece after every square it covers, in all four turns', () => {
    for (const rotation of TURNS) {
      const v = view(rotation);
      const order = orderOf(v);
      const at = new Map(
        [...drawOrder(v)].map((cell) => [
          `${Math.floor(middleOf(cell, v).u)},${Math.floor(middleOf(cell, v).v)}`,
          cell,
        ])
      );
      const [house] = placeProps([prop('houseLarge', 3, 3, 1)], null, v);
      const [whole] = stripsOf(house, false);
      const anchor = at.get(`${whole.u},${whole.v}`)!;
      const [w, h] = PROP_KINDS.houseLarge.size;
      for (let y = 3; y < 3 + w; y++) {
        for (let x = 3; x < 3 + h; x++) {
          expect(order.get(`${anchor.x},${anchor.y}`)).toBeGreaterThanOrEqual(
            order.get(`${x},${y}`)!
          );
        }
      }
    }
  });

  it('cuts a wide piece into strips that cover it from corner to corner without gaps', () => {
    for (const rotation of TURNS) {
      const [house] = placeProps([prop('houseSmall', 4, 4)], null, view(rotation));
      const strips = stripsOf(house, true);
      const { u0, u1, v0, v1 } = house.stand;
      expect(strips).toHaveLength(u1 - u0 + (v1 - v0) - 1);
      const sorted = [...strips].sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity));
      expect(sorted[0].from).toBeNull();
      expect(sorted[sorted.length - 1].to).toBeNull();
      sorted.slice(1).forEach((strip, i) => expect(strip.from).toBe(sorted[i].to));
    }
  });

  it('draws a figure beside the front of a house after the strip next to it', () => {
    // A figure one square in front of any part of the house must not be under it.
    for (const rotation of TURNS) {
      const v = view(rotation);
      const order = orderOf(v);
      const cellAt = new Map(
        [...drawOrder(v)].map((cell) => [
          `${Math.floor(middleOf(cell, v).u)},${Math.floor(middleOf(cell, v).v)}`,
          cell,
        ])
      );
      const [house] = placeProps([prop('houseSmall', 4, 4)], null, v);
      const place = (u: number, w: number) => {
        const cell = cellAt.get(`${u},${w}`)!;
        return order.get(`${cell.x},${cell.y}`)!;
      };
      for (const strip of stripsOf(house, true)) {
        const { u1, v1 } = house.stand;
        if (strip.v === v1 - 1) expect(place(strip.u, v1)).toBeGreaterThan(place(strip.u, strip.v));
        if (strip.u === u1 - 1) expect(place(u1, strip.v)).toBeGreaterThan(place(strip.u, strip.v));
      }
    }
  });

  it('stands on the tallest square under it', () => {
    const flat = placeProps([prop('houseSmall', 4, 4)], null, view())[0];
    const raised = placeProps(
      [prop('houseSmall', 4, 4)],
      withHeight(createHeightGrid(12, 10), 5, 5, 4),
      view()
    )[0];
    expect(raised.height).toBe(4);
    expect(raised.foot.y).toBeLessThan(flat.foot.y);
  });

  it('turns with the camera', () => {
    const cart = prop('cart', 2, 2, 1);
    expect(TURNS.map((rotation) => lookOf(cart, new Map(), rotation, 'iso').turn)).toEqual([
      1, 2, 3, 0,
    ]);
    // The two steps towards the viewer do too, and always lead to later squares.
    for (const rotation of TURNS) {
      const order = orderOf(view(rotation));
      const { left, right } = frontSteps(rotation);
      for (const by of [left, right])
        expect(order.get(`${5 + by.x},${5 + by.y}`)).toBeGreaterThan(order.get('5,5')!);
    }
  });
});

describe('fading before a figure', () => {
  // A solid block two squares wide and three tall, standing on its middle.
  const SOLID = 4;
  const solid: PropPicture = {
    canvas: { width: 100, height: 150 } as HTMLCanvasElement,
    level: 50,
    footX: 50,
    footY: 140,
    solid: {
      width: 100 / SOLID,
      height: Math.ceil(150 / SOLID),
      on: new Uint8Array(Math.ceil((100 / SOLID) * Math.ceil(150 / SOLID))).fill(1),
    },
  };
  const figure = (cell: Cell) => ({ cell, size: { width: 1, height: 1 }, height: 0 });

  it('happens for one right behind it, and not for one in front, on it or far away', () => {
    for (const rotation of TURNS) {
      const v = view(rotation);
      const { left, right } = frontSteps(rotation);
      const [tree] = placeProps([prop('oak', 5, 5)], null, v);
      const behind = { x: 5 - left.x - right.x, y: 5 - left.y - right.y };
      const before = { x: 5 + left.x + right.x, y: 5 + left.y + right.y };
      expect(hidesFigure(tree, solid, figure(behind), v)).toBe(true);
      expect(hidesFigure(tree, solid, figure(before), v)).toBe(false);
      expect(hidesFigure(tree, solid, figure({ x: 5, y: 5 }), v)).toBe(false);
      expect(hidesFigure(tree, solid, figure({ x: 0, y: 0 }), v)).toBe(false);
    }
  });
});

describe('walls and fences', () => {
  it('turn towards the ones beside them and run straight on at an end', () => {
    const joins = joinsOf([prop('wall', 2, 2), prop('wall', 3, 2), prop('wall', 3, 3)]);
    expect(joins.get('wall3,2')).toBe(JOIN.west | JOIN.north);
    expect(joins.get('wall2,2')! & JOIN.east).toBe(JOIN.east);
  });

  it('do not join each other', () => {
    const alone = joinsOf([prop('wall', 2, 2)]).get('wall2,2');
    expect(joinsOf([prop('wall', 2, 2), prop('fence', 2, 3)]).get('wall2,2')).toBe(alone);
  });
});

it('has a picture for every kind of scenery', () => {
  expect(Object.keys(PROP_ART).sort()).toEqual(Object.keys(PROP_KINDS).sort());
});

describe('pictures kept between frames', () => {
  it('drops the ones used longest ago when they take too much room', () => {
    const cache = new PictureCache<number>((weight) => weight, 10);
    cache.set('a', 4);
    cache.set('b', 4);
    cache.get('a');
    cache.set('c', 4);
    expect([cache.has('a'), cache.has('b'), cache.has('c')]).toEqual([true, false, true]);
  });

  it('are drawn once, and not at all when the frame has no time left', () => {
    const cache = new PictureCache<string>(() => 1);
    const draw = vi.fn(() => 'fine');
    const frame = startFrame();
    expect(pictureFor(cache, ['fine', 'rough'], frame, draw)).toBe('fine');
    expect(pictureFor(cache, ['fine', 'rough'], frame, draw)).toBe('fine');
    expect(draw).toHaveBeenCalledTimes(1);

    const late = { left: -1000, unfinished: false };
    cache.set('other', 'stand-in');
    expect(pictureFor(cache, ['new', 'other'], late, draw)).toBe('stand-in');
    expect(pictureFor(cache, ['new', 'none'], late, draw)).toBeNull();
    expect(late.unfinished).toBe(true);
    expect(draw).toHaveBeenCalledTimes(1);
  });
});
