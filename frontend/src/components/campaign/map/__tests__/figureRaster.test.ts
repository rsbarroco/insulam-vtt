import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FigureRecipe } from '@/figures/types';

const drawFigure = vi.fn();
vi.mock('@/figures/drawFigure', async (original) => ({
  ...(await original<object>()),
  drawFigure: (...given: unknown[]) => drawFigure(...given),
}));
import { beginRasterFrame, endRasterFrame, figureRaster } from '../iso/figureRaster';

let now = 0;
const rasterFrame = (draw: () => void): boolean => {
  beginRasterFrame();
  draw();
  return endRasterFrame();
};
const recipe = (name: string): FigureRecipe => ({ v: 1, parts: { hair: name }, colours: {} });

beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D & null);
  // Each figure takes five milliseconds to draw.
  drawFigure.mockReset().mockImplementation(() => (now += 5));
});
afterEach(() => vi.restoreAllMocks());

describe('drawing many figures at a new size', () => {
  it('spreads the work over frames, showing a size it has until then', () => {
    const crowd = ['a', 'b', 'c', 'd', 'e'].map(recipe);
    for (const one of crowd) figureRaster(one, 'front', false, 90);
    let heights: Array<number | undefined> = [];
    const frame = () => {
      heights = [];
      return rasterFrame(() => {
        for (const one of crowd) heights.push(figureRaster(one, 'front', false, 300)?.height);
      });
    };
    expect(frame()).toBe(true);
    expect(heights).toEqual([384, 384, 96, 96, 96]);
    expect(frame()).toBe(true);
    expect(frame()).toBe(false);
    expect(heights).toEqual([384, 384, 384, 384, 384]);
    // All kept now: nothing more is drawn.
    drawFigure.mockClear();
    expect(frame()).toBe(false);
    expect(drawFigure).not.toHaveBeenCalled();
  });

  it('draws a figure never seen before at the smallest size rather than not at all', () => {
    const heights: Array<number | undefined> = [];
    const again = rasterFrame(() => {
      for (const name of ['p', 'q', 'r'])
        heights.push(figureRaster(recipe(name), 'back', true, 700)?.height);
    });
    expect(heights).toEqual([768, 768, 96]);
    expect(again).toBe(true);
  });

  it('has no limit outside a frame', () => {
    for (const name of ['x', 'y', 'z'])
      expect(figureRaster(recipe(name), 'front', false, 300)?.height).toBe(384);
  });
});
