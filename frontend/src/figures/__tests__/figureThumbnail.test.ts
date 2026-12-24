import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAIN_RECIPE } from '../catalogue';
import { figureCanvas, figureThumbnail, recipeKey } from '../figureThumbnail';
import type { FigureRecipe } from '../types';
import { recordingContext } from './recordingContext';

const named = (colour: string): FigureRecipe => ({
  ...PLAIN_RECIPE,
  colours: { ...PLAIN_RECIPE.colours, gem: colour },
});

describe('figureThumbnail', () => {
  let getContext: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    getContext = vi.fn(() => recordingContext().ctx);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA');
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws once for the same figure, side and size', () => {
    const recipe = named('#000001');
    expect(figureThumbnail(recipe)).toBe('data:image/png;base64,AA');
    figureThumbnail({
      ...recipe,
      parts: Object.fromEntries(Object.entries(recipe.parts).reverse()),
    });
    expect(getContext).toHaveBeenCalledTimes(1);
    figureThumbnail(recipe, { side: 'back' });
    figureThumbnail(recipe, { mirrored: true });
    figureThumbnail(recipe, { height: 48 });
    figureThumbnail(named('#000002'));
    expect(getContext).toHaveBeenCalledTimes(5);
  });

  it('keeps the shape of the figure box', () => {
    const canvas = figureCanvas(named('#000003'), { height: 96 });
    expect([canvas?.width, canvas?.height]).toEqual([64, 96]);
  });

  it('forgets the least recently used', () => {
    const first = named('#100000');
    figureCanvas(first);
    for (let i = 1; i <= 130; i += 1)
      figureCanvas(named(`#1000${i.toString(16).padStart(2, '0')}`));
    const before = getContext.mock.calls.length;
    figureCanvas(named('#100082'));
    expect(getContext).toHaveBeenCalledTimes(before);
    figureCanvas(first);
    expect(getContext).toHaveBeenCalledTimes(before + 1);
  });

  it('gives null where nothing can be drawn, and tries again later', () => {
    getContext.mockReturnValueOnce(null as never);
    expect(figureThumbnail(named('#000004'))).toBeNull();
    expect(figureThumbnail(named('#000004'))).not.toBeNull();
  });

  it('tells recipes apart by what they hold', () => {
    expect(recipeKey(named('#000005'))).not.toBe(recipeKey(named('#000006')));
  });
});
