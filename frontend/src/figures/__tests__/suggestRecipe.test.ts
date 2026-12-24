import { describe, expect, it } from 'vitest';
import { findPart, GROUP_IDS, GROUPS, COLOURS } from '../catalogue';
import { drawFigure } from '../drawFigure';
import { randomRecipe, streamFrom, suggestRecipe, type SuggestionSheet } from '../suggestRecipe';
import type { FigureRecipe } from '../types';
import { recordingContext } from './recordingContext';

const CLASSES = [
  'Barbarian',
  'Bard',
  'Cleric',
  'Druid',
  'Fighter',
  'Monk',
  'Paladin',
  'Ranger',
  'Rogue',
  'Sorcerer',
  'Warlock',
  'Wizard',
];
const SPECIES = [
  'Dragonborn (Red)',
  'Dwarf',
  'Elf (Drow)',
  'Elf (High Elf)',
  'Elf (Wood Elf)',
  'Gnome (Forest Gnome)',
  'Goliath (Stone Giant)',
  'Halfling',
  'Human',
  'Orc',
  'Tiefling (Infernal)',
];

const sheet = (
  race: string,
  cls: string,
  more: Partial<SuggestionSheet> = {}
): SuggestionSheet => ({ race, class: cls, characterName: 'Someone', ...more });
const wearing = (...names: string[]) =>
  ({
    inventory: names.map((name) => ({ name, equipped: true, quantity: 1 })),
  }) as Partial<SuggestionSheet>;

/** The bounds the server keeps saved recipes to. */
function expectFits(recipe: FigureRecipe) {
  const name = /^[A-Za-z0-9_-]{1,40}$/;
  expect(recipe.v).toBe(1);
  expect(Object.keys(recipe.parts).length).toBeLessThanOrEqual(40);
  expect(Object.keys(recipe.colours).length).toBeLessThanOrEqual(40);
  for (const [key, value] of Object.entries(recipe.parts)) {
    expect(key).toMatch(name);
    expect(value).toMatch(name);
  }
  for (const [key, value] of Object.entries(recipe.colours)) {
    expect(key).toMatch(name);
    expect(value).toMatch(/^#[0-9a-f]{6}$/);
  }
  for (const group of GROUP_IDS)
    expect(findPart(group, recipe.parts[group]), `${group} ${recipe.parts[group]}`).toBeTruthy();
}

describe('suggestRecipe', () => {
  it.each(CLASSES)('suggests a figure that fits and draws for a %s of every species', (cls) => {
    for (const race of SPECIES) {
      const recipe = suggestRecipe(sheet(race, cls));
      expectFits(recipe);
      for (const side of ['front', 'back'] as const)
        drawFigure(recordingContext().ctx, recipe, side);
    }
  });

  it('dresses each class in its own way', () => {
    const looks = CLASSES.map((cls) => {
      const { outfit, armour, cloak, main, off } = suggestRecipe(sheet('Human', cls)).parts;
      return [outfit, armour, cloak, main, off].join();
    });
    expect(new Set(looks).size).toBe(CLASSES.length);
  });

  it.each([
    ['Dragonborn (Red)', { head: 'dragon', tail: 'dragon' }],
    ['Dwarf', { build: 'short' }],
    ['Gnome (Forest Gnome)', { build: 'small' }],
    ['Halfling', { build: 'small' }],
    ['Orc', { tusks: 'small' }],
    ['Tiefling (Infernal)', { tail: 'thin' }],
    ['Human', { head: 'human', ears: 'round', horns: 'none', tusks: 'none', tail: 'none' }],
  ])('gives %s its features', (race, features) => {
    const { parts } = suggestRecipe(sheet(race, 'Fighter'));
    for (const [group, id] of Object.entries(features))
      if (group === 'tusks' && id !== 'none') expect(parts.tusks).not.toBe('none');
      else expect(parts[group], group).toBe(id);
  });

  it('gives a Tiefling horns and an Elf pointed ears', () => {
    expect(suggestRecipe(sheet('Tiefling', 'Bard')).parts.horns).not.toBe('none');
    expect(suggestRecipe(sheet('Elf', 'Bard')).parts.ears).not.toBe('round');
  });

  it('colours a Dragonborn by the ancestry the sheet names', () => {
    const skin = (race: string) => suggestRecipe(sheet(race, 'Fighter')).colours.skin;
    expect(
      new Set(['Red', 'Blue', 'Green', 'White', 'Black'].map((c) => skin(`Dragonborn (${c})`))).size
    ).toBe(5);
  });

  it('gives the same sheet the same figure, and another name another one', () => {
    const one = suggestRecipe(sheet('Human', 'Rogue'));
    expect(suggestRecipe(sheet('Human', 'Rogue'))).toEqual(one);
    const others = ['Ana', 'Bo', 'Cy', 'Di', 'Ed'].map((characterName) =>
      JSON.stringify(suggestRecipe(sheet('Human', 'Rogue', { characterName })))
    );
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it('puts what is equipped on and in the hands', () => {
    const worn = suggestRecipe(
      sheet('Human', 'Fighter', wearing('Chain Mail', 'Battleaxe', 'Shield'))
    ).parts;
    expect(worn).toMatchObject({ armour: 'chain', main: 'battleaxe' });
    expect(['heater', 'round', 'wooden']).toContain(worn.off);
    expect(
      suggestRecipe(sheet('Human', 'Fighter', wearing('Plate Armor', 'Greatsword'))).parts
    ).toMatchObject({ armour: 'plate', main: 'greatsword', off: 'none' });
  });

  it('reads both classes of a gestalt sheet', () => {
    const both = suggestRecipe(sheet('Human', 'Fighter / Wizard'));
    expectFits(both);
    expect(both).not.toEqual(suggestRecipe(sheet('Human', 'Fighter')));
    expect(both.parts.armour).toBe(suggestRecipe(sheet('Human', 'Fighter')).parts.armour);
  });

  it('follows the colours written on the sheet', () => {
    const { colours } = suggestRecipe(
      sheet('Human', 'Bard', {
        appearance: { hair: 'red', eyes: 'green' },
      } as Partial<SuggestionSheet>)
    );
    const hexOf = (role: 'hair' | 'eyes', name: string) =>
      COLOURS[role].swatches.find((s) => s.name === name)?.hex;
    expect(colours.hair).toBe(hexOf('hair', 'Ginger'));
    expect(colours.eyes).toBe(hexOf('eyes', 'Green'));
  });

  it('makes a figure of an empty or an unknown sheet', () => {
    for (const odd of [{}, sheet('Moon beast', 'Tax collector'), { inventory: null, class: null }])
      expectFits(suggestRecipe(odd as SuggestionSheet));
  });
});

describe('randomRecipe', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'always fits what the server keeps, and draws (%i)',
    (batch) => {
      const random = streamFrom(`many ${batch}`);
      for (let i = 0; i < 50; i += 1) {
        const recipe = randomRecipe(random);
        expectFits(recipe);
        drawFigure(recordingContext().ctx, recipe, i % 2 ? 'front' : 'back');
        if (['longbow', 'greataxe', 'maul', 'pike'].includes(recipe.parts.main))
          expect(recipe.parts.off).toBe('none');
      }
    }
  );

  it('is the same for the same draw of numbers', () => {
    expect(randomRecipe(streamFrom('x'))).toEqual(randomRecipe(streamFrom('x')));
    expect(randomRecipe(streamFrom('x'))).not.toEqual(randomRecipe(streamFrom('y')));
  });

  it('reaches every weapon', () => {
    const random = streamFrom('weapons');
    const seen = new Set(Array.from({ length: 1500 }, () => randomRecipe(random).parts.main));
    expect(seen.size).toBe(Object.keys(GROUPS.main.parts).length);
  });
});
