/**
 * Standing figures: which side is seen, how big they are, what is drawn after
 * what, what is said over their heads, and where a click finds them.
 */

import { describe, it, expect } from 'vitest';
import {
  drawStandingToken,
  drawTokenLabels,
  figureBox,
  figureSide,
  pickToken,
  standAnchor,
  tokenFoot,
  type IsoFigure,
  type IsoToken,
} from '../iso/drawFigures';
import { maskHit, maskOf, rasterHeight, RASTER_HEIGHTS } from '../iso/figureRaster';
import { createHeightGrid, withHeight } from '../iso/heightGrid';
import type { IsoView, QuarterTurn } from '../iso/projection';
import { figureBoxOf } from '@/figures/drawFigure';
import type { Facing } from '@/figures/types';

const view = (rotation: QuarterTurn = 0): IsoView => ({ cols: 8, rows: 8, gridSize: 50, rotation });
const image = (width = 100, height = 200) =>
  ({ naturalWidth: width, naturalHeight: height }) as HTMLImageElement;
const picture = (over: Partial<Extract<IsoFigure, { kind: 'picture' }>> = {}): IsoFigure => ({
  kind: 'picture',
  front: image(),
  scale: 1,
  footX: 0.5,
  footY: 1,
  ...over,
});
const token = (over: Partial<IsoToken> = {}): IsoToken => ({
  id: 'a',
  cell: { x: 3, y: 3 },
  size: { width: 1, height: 1 },
  image: undefined,
  colour: '#888888',
  alpha: 1,
  ...over,
});

/** A context that keeps the texts, pictures and fills it is given. */
function recorder(panX = 0) {
  const texts: string[] = [];
  const images: unknown[] = [];
  const fills: string[] = [];
  const scales: number[] = [];
  const state: Record<string, unknown> = {
    fillStyle: '',
    canvas: { width: 1000, height: 1000 },
    getTransform: () => ({ a: 1, d: 1, e: panX, f: 0 }),
  };
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key === 'fillText') return (text: string) => texts.push(text);
      if (key === 'drawImage') return (picture: unknown) => images.push(picture);
      if (key === 'fill') return () => fills.push(String(target.fillStyle));
      if (key === 'scale') return (x: number) => scales.push(x);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
      return key in target ? target[key] : () => {};
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, images, fills, scales };
}

describe('figureSide', () => {
  const seen = (rotation: QuarterTurn) =>
    ([0, 1, 2, 3] as Facing[]).map((facing) => {
      const { side, mirrored } = figureSide(facing, view(rotation));
      return `${side}${mirrored ? ' mirrored' : ''}`;
    });

  it('shows the front of those walking towards the viewer, and mirrors those going left', () => {
    expect(seen(0)).toEqual(['back', 'front', 'front mirrored', 'back mirrored']);
  });

  it('turns with the camera: each facing is seen from all four sides in a full turn', () => {
    const turns = ([0, 1, 2, 3] as QuarterTurn[]).map(seen);
    for (const facing of [0, 1, 2, 3]) {
      expect(new Set(turns.map((turn) => turn[facing])).size).toBe(4);
    }
    // Opposite facings are never seen from the same side.
    for (const turn of turns) expect(turn[0].startsWith('back')).toBe(turn[2].startsWith('front'));
  });
});

describe('figureBox', () => {
  const foot = { x: 200, y: 300 };
  it('puts the marked foot point of a picture on the tile, mirrored with the picture', () => {
    const figure = picture({ footX: 0.25, footY: 0.9 });
    const right = figureBox({ ...token({ facing: 1 }), figure }, foot, view());
    expect(right.x + right.width * 0.25).toBeCloseTo(foot.x);
    expect(right.y + right.height * 0.9).toBeCloseTo(foot.y);
    const left = figureBox({ ...token({ facing: 2 }), figure }, foot, view());
    expect(left.mirrored).toBe(true);
    expect(left.x + left.width * 0.75).toBeCloseTo(foot.x);
  });

  it('grows with the footprint and the scale, and keeps the shape of the picture', () => {
    const one = figureBox({ ...token(), figure: picture() }, foot, view());
    const large = figureBox(
      { ...token({ size: { width: 2, height: 2 } }), figure: picture() },
      foot,
      view()
    );
    const scaled = figureBox({ ...token(), figure: picture({ scale: 1.5 }) }, foot, view());
    expect(large.height).toBeCloseTo(one.height * 2);
    expect(scaled.height).toBeCloseTo(one.height * 1.5);
    expect(one.width / one.height).toBeCloseTo(0.5);
  });

  it('stands a made figure on its drawn feet', () => {
    const figure: IsoFigure = { kind: 'made', recipe: { v: 1, parts: {}, colours: {} } };
    const box = figureBox({ ...token(), figure }, foot, view());
    expect(box.x + box.width / 2).toBeCloseTo(foot.x);
    expect(box.y + (box.height * 368) / 384).toBeCloseTo(foot.y);
  });

  it('gives a wide creature its own box, at the scale of the characters beside it', () => {
    const person: IsoFigure = { kind: 'made', recipe: { v: 1, parts: {}, colours: {} } };
    const recipe = { v: 1 as const, parts: { body: 'dragon' }, colours: {} };
    const own = figureBoxOf(recipe);
    for (const facing of [0, 1, 2, 3] as Facing[]) {
      const box = figureBox(
        { ...token({ facing }), figure: { kind: 'made', recipe } },
        foot,
        view()
      );
      const beside = figureBox({ ...token({ facing }), figure: person }, foot, view());
      const unit = beside.height / 384;
      expect(box.width).toBeCloseTo(own.width * unit);
      expect(box.height).toBeCloseTo(own.height * unit);
      expect(box.x + own.footX * unit).toBeCloseTo(foot.x);
      expect(box.y + own.footY * unit).toBeCloseTo(foot.y);
    }
  });
});

describe('drawStandingToken', () => {
  const ground = { view: view(), heights: null };
  it('uses the back picture from behind, the front when there is none', () => {
    const [front, back] = [image(), image()];
    const north = recorder();
    drawStandingToken(north.ctx, token({ facing: 0, figure: picture({ front, back }) }), ground, 1);
    expect(north.images).toEqual([back]);
    const alone = recorder();
    drawStandingToken(alone.ctx, token({ facing: 0, figure: picture({ front }) }), ground, 1);
    expect(alone.images).toEqual([front]);
  });

  it('leaves out a figure that is off the canvas', () => {
    const away = recorder(5000);
    drawStandingToken(away.ctx, token({ figure: picture() }), ground, 1);
    expect(away.images).toHaveLength(0);
  });

  it('flips a picture that looks left', () => {
    const { ctx, scales } = recorder();
    drawStandingToken(ctx, token({ facing: 2, figure: picture() }), ground, 1);
    expect(scales).toEqual([-1]);
  });

  it('keeps the round picture of a token with no figure, or its letter', () => {
    const round = image();
    const pictured = recorder();
    drawStandingToken(pictured.ctx, token({ image: round, initial: 'G' }), ground, 1);
    expect(pictured.images).toEqual([round]);
    expect(pictured.texts).toEqual([]);
    const plain = recorder();
    drawStandingToken(plain.ctx, token({ initial: 'G' }), ground, 1);
    expect(plain.texts).toEqual(['G']);
  });
});

describe('standAnchor', () => {
  it('is the near cell of the footprint for a standing token', () => {
    expect(
      standAnchor(token({ size: { width: 2, height: 2 } }), { view: view(), heights: null })
    ).toEqual({ x: 4, y: 3 });
  });

  it('keeps a walker behind a taller tile in front until it has climbed', () => {
    const heights = withHeight(createHeightGrid(8, 8), 4, 3, 4);
    const at = { x: 3.4, y: 3 };
    const climbing = token({ walk: { at, height: 1, facing: 1, squares: 0 } });
    const up = token({ walk: { at, height: 4, facing: 1, squares: 0 } });
    expect(standAnchor(climbing, { view: view(), heights })).toEqual({ x: 3, y: 3 });
    expect(standAnchor(up, { view: view(), heights })).toEqual({ x: 4, y: 3 });
  });
});

describe('drawTokenLabels', () => {
  const ground = { view: view(), heights: null };
  const goblin = token({
    name: 'Goblin',
    hp: { current: 5, max: 10, temp: 0 },
    conditions: ['prone', 'poisoned', 'stunned', 'blinded', 'grappled'],
  });

  it('names a token, marks its conditions and counts the ones left out', () => {
    const { ctx, texts } = recorder();
    drawTokenLabels(ctx, [goblin], ground, { zoom: 1 });
    expect(texts[0]).toBe('Goblin');
    expect(texts).toHaveLength(6);
    expect(texts[1]).toBe('PR');
    expect(texts[5]).toBe('+1');
  });

  it('draws no bar without hit points to show', () => {
    const bars = (hp: IsoToken['hp']) => {
      const { ctx, fills } = recorder();
      drawTokenLabels(ctx, [token({ hp })], ground, { zoom: 1 });
      return fills.length;
    };
    expect(bars(null)).toBe(0);
    expect(bars({ current: 0, max: 0, temp: 0 })).toBe(0);
    expect(bars({ current: 0, max: 8, temp: 0 })).toBe(1);
    expect(bars({ current: 4, max: 8, temp: 0 })).toBe(2);
    expect(bars({ current: 4, max: 8, temp: 3 })).toBe(3);
  });

  it('names only the token whose turn it is, or pointed at, on a board drawn small', () => {
    const others = [
      goblin,
      token({ id: 'b', name: 'Orc', ring: '#facc15' }),
      token({ id: 'c', name: 'Wolf' }),
    ];
    const { ctx, texts } = recorder();
    drawTokenLabels(ctx, others, ground, { zoom: 0.3, pointedId: 'c' });
    expect(texts.sort()).toEqual(['Orc', 'Wolf']);
  });

  it('leaves out names there is no room for, and shows one again while its token is pointed at', () => {
    const pile = ['Ann', 'Bob', 'Cid', 'Dot'].map((name, i) => token({ id: name, name, cell: { x: 3, y: 3 + i * 0.01 } }));
    const names = (pointedId?: string) => {
      const { ctx, texts } = recorder();
      drawTokenLabels(ctx, pile, ground, { zoom: 2, pointedId });
      return texts;
    };
    const shown = names();
    expect(shown).toHaveLength(3);
    const left = pile.find(({ name }) => !shown.includes(name!))!;
    // Drawn last, over the others, which stay.
    expect(names(left.id)).toEqual([...shown, left.name]);
  });
});

describe('pickToken', () => {
  const ground = { view: view(), heights: null };
  it('finds a figure by its body, far above its tile, and not beside it', () => {
    const tall = token({ figure: picture({ front: image(100, 400) }) });
    const foot = tokenFoot(tall, ground);
    const pick = (dx: number, dy: number) =>
      pickToken(foot.x + dx, foot.y + dy, [tall], null, view())?.id ?? null;
    expect(pick(0, -70)).toBe('a');
    expect(pick(0, -2)).toBe('a');
    expect(pick(30, -70)).toBeNull();
    expect(pick(0, -90)).toBeNull();
  });

  it('takes the nearer of two bodies in line, whatever their order in the list', () => {
    const near = token({ id: 'near', cell: { x: 4, y: 2 }, figure: picture() });
    const far = token({ id: 'far', cell: { x: 3, y: 3 }, figure: picture() });
    const head = tokenFoot(near, ground);
    for (const list of [
      [near, far],
      [far, near],
    ]) {
      expect(pickToken(head.x, head.y - 60, list, null, view())?.id).toBe('near');
    }
  });

  it('finds one lying on the ground where it lies, and the one standing behind above it', () => {
    const far = token({ id: 'far', cell: { x: 3, y: 3 }, figure: picture() });
    for (const lies of ['down', 'prone'] as const) {
      const fallen = token({ id: 'fallen', cell: { x: 4, y: 2 }, figure: picture(), lies });
      const foot = tokenFoot(fallen, ground);
      const pick = (dx: number, dy: number) =>
        pickToken(foot.x + dx, foot.y + dy, [far, fallen], null, view())?.id;
      expect(pick(0, -45)).toBe('far');
      expect(pick(25, -5)).toBe('fallen');
    }
  });

  it('finds a walking token where it is drawn', () => {
    const walking = token({
      figure: picture(),
      walk: { at: { x: 1, y: 3 }, height: 0, facing: 1, squares: 0 },
    });
    const drawn = tokenFoot(walking, ground);
    const standing = tokenFoot(token(), ground);
    expect(pickToken(drawn.x, drawn.y - 40, [walking], null, view())?.id).toBe('a');
    expect(pickToken(standing.x, standing.y - 40, [walking], null, view())).toBeNull();
  });
});

describe('the outline of a figure', () => {
  it('is its solid pixels and those right beside them', () => {
    const rgba = new Uint8ClampedArray(10 * 10 * 4);
    rgba[(5 * 10 + 5) * 4 + 3] = 255;
    rgba[(1 * 10 + 1) * 4 + 3] = 10;
    const mask = maskOf(rgba, 10, 10);
    expect(mask.top).toBeCloseTo(0.5);
    expect(maskHit(mask, 0.55, 0.55)).toBe(true);
    expect(maskHit(mask, 0.65, 0.65)).toBe(true);
    expect(maskHit(mask, 0.85, 0.55)).toBe(false);
    expect(maskHit(mask, 0.15, 0.15)).toBe(false);
  });

  it('is kept at the smallest size that is large enough', () => {
    expect(rasterHeight(100)).toBe(192);
    expect(rasterHeight(96)).toBe(96);
    expect(rasterHeight(5000)).toBe(RASTER_HEIGHTS[RASTER_HEIGHTS.length - 1]);
  });
});
