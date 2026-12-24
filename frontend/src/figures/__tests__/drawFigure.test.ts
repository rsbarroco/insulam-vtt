import { describe, expect, it } from 'vitest';
import { SRD_WEAPONS } from '@/utils/srdWeapons';
import { COLOUR_ROLES, COLOURS, GROUP_IDS, GROUPS, PLAIN_RECIPE, type GroupId } from '../catalogue';
import { isHexColour } from '../colour';
import { drawFigure, FIGURE_BOX } from '../drawFigure';
import { weaponPart } from '../suggestRecipe';
import type { FigureRecipe } from '../types';
import { drawn, recordingContext } from './recordingContext';

const SIDES = ['front', 'back'] as const;

const plain = (
  parts: Record<string, string> = {},
  colours: Record<string, string> = {}
): FigureRecipe => ({
  v: 1,
  parts: { ...PLAIN_RECIPE.parts, ...parts },
  colours: { ...PLAIN_RECIPE.colours, ...colours },
});

const draw = (recipe: FigureRecipe, side: 'front' | 'back', mirrored = false) => {
  const recording = recordingContext();
  drawFigure(recording.ctx, recipe, side, { mirrored });
  expect(recording.depth()).toBe(0);
  return recording;
};

const everyPart = GROUP_IDS.flatMap((group) =>
  Object.keys(GROUPS[group].parts).map((id) => [group, id] as [GroupId, string])
);

describe('drawFigure', () => {
  it('keeps the box the scene places figures by', () => {
    expect(FIGURE_BOX).toEqual({ width: 256, height: 384, footX: 128, footY: 368 });
  });

  it.each(everyPart)('draws %s %s from the front and the back, on every build', (group, id) => {
    for (const build of Object.keys(GROUPS.build.parts))
      for (const side of SIDES)
        expect(draw(plain({ build, [group]: id }), side).calls.length).toBeGreaterThan(100);
  });

  it.each(GROUP_IDS)('draws every choice of %s differently from having none', (group) => {
    const { parts, fallback } = GROUPS[group];
    const without = drawn(draw(plain({ [group]: fallback }), 'front'));
    for (const id of Object.keys(parts)) {
      if (id === 'none' || id === fallback) continue;
      expect(drawn(draw(plain({ [group]: id }), 'front')) !== without, `${group} ${id}`).toBe(true);
    }
  });

  it('skips a part, a group and a colour it does not know', () => {
    const expected = drawn(draw(plain(), 'front'));
    const odd = plain(
      {
        cloak: 'from-a-later-version',
        main: 'constructor',
        horns: '__proto__',
        wings: 'feathered',
      },
      { skin: 'red', outfit: '#12', sparkle: '#ffffff' }
    );
    const base = plain({}, { skin: COLOURS.skin.fallback, outfit: COLOURS.outfit.fallback });
    expect(drawn(draw(odd, 'front'))).toBe(drawn(draw(base, 'front')));
    expect(expected).toBeTruthy();
    expect(() => draw(odd, 'back')).not.toThrow();
  });

  it('draws a recipe with nothing in it, and a damaged one', () => {
    for (const recipe of [
      { v: 1, parts: {}, colours: {} },
      { v: 1 },
      { v: 1, parts: { hair: 7 }, colours: { skin: null } },
    ])
      for (const side of SIDES)
        expect(() => draw(recipe as unknown as FigureRecipe, side)).not.toThrow();
  });

  it('turns the other way when mirrored, on both sides', () => {
    for (const side of SIDES)
      expect(drawn(draw(PLAIN_RECIPE, side, true))).not.toBe(drawn(draw(PLAIN_RECIPE, side)));
  });

  it('has a drawing for each weapon of the reference document', () => {
    for (const { name } of SRD_WEAPONS) {
      const part = weaponPart(name);
      expect(part && GROUPS.main.parts[part], name).toBeTruthy();
    }
  });

  it('offers only colours a recipe can hold, each once', () => {
    for (const role of COLOUR_ROLES) {
      const { fallback, swatches } = COLOURS[role];
      const hexes = swatches.map(({ hex }) => hex);
      expect(
        hexes.every((hex) => isHexColour(hex) && hex === hex.toLowerCase()),
        role
      ).toBe(true);
      expect(new Set(hexes).size, role).toBe(hexes.length);
      expect(hexes, role).toContain(fallback);
    }
  });
});
