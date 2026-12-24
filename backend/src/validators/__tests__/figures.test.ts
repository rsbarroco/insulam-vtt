import { FigureSchema, FIGURE_LIMITS } from '../figures';
import { validateTokenShapes } from '../tokens';

const made = (recipe: object = {}) => ({ kind: 'made', recipe: { v: 1, parts: { body: 'stout' }, colours: { skin: '#aa8866' }, ...recipe } });
const picture = (fields: object = {}) => ({ kind: 'picture', front: '/api/assets/tokens/x', scale: 1, footX: 0.5, footY: 1, ...fields });
const many = (n: number, value: string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, value]));

describe('FigureSchema', () => {
  it('takes a made figure and a picture, and drops what nobody declared', () => {
    expect(FigureSchema.parse({ ...made(), extra: 1 })).toEqual(made());
    expect(FigureSchema.parse(picture({ back: 'b', extra: 1 }))).toEqual(picture({ back: 'b' }));
  });

  it.each([
    ['another version', made({ v: 2 })],
    ['another kind', { kind: 'script' }],
    ['no recipe', { kind: 'made' }],
    ['too many parts', made({ parts: many(FIGURE_LIMITS.maxParts + 1, 'a') })],
    ['too many colours', made({ colours: many(FIGURE_LIMITS.maxColours + 1, '#000000') })],
    ['a long choice', made({ parts: { body: 'a'.repeat(FIGURE_LIMITS.maxNameLength + 1) } })],
    ['a long part name', made({ parts: { ['a'.repeat(FIGURE_LIMITS.maxNameLength + 1)]: 'a' } })],
    ['markup in a choice', made({ parts: { body: '<b>' } })],
    ['a part named with a space', made({ parts: { 'a b': 'c' } })],
    ['a choice that is not text', made({ parts: { body: { nested: 1 } } })],
    ['a named colour', made({ colours: { skin: 'red' } })],
    ['a short colour', made({ colours: { skin: '#abc' } })],
    ['a colour that is a url', made({ colours: { skin: 'url(http://x)' } })],
    ['no front', picture({ front: '' })],
    ['a long address', picture({ front: 'a'.repeat(501) })],
    ['no size at all', picture({ scale: 0 })],
    ['a giant', picture({ scale: 100 })],
    ['feet outside the picture', picture({ footY: 1.2 })],
  ])('refuses %s', (_what, figure) => {
    expect(FigureSchema.safeParse(figure).success).toBe(false);
  });

  it('takes a recipe as big as it may be', () => {
    expect(FigureSchema.safeParse(made({ parts: many(FIGURE_LIMITS.maxParts, 'a'), colours: many(FIGURE_LIMITS.maxColours, '#000000') })).success).toBe(true);
  });
});

describe('a token payload', () => {
  it('carries a figure, none, and a facing of 0 to 3', () => {
    expect(validateTokenShapes({ figure: made(), facing: 3 })).toEqual({ ok: true, value: expect.objectContaining({ figure: made(), facing: 3 }) });
    expect(validateTokenShapes({ figure: null })).toMatchObject({ ok: true, value: { figure: null } });
    for (const facing of [4, -1, 1.5, '1', null]) expect(validateTokenShapes({ facing }).ok).toBe(false);
  });
});
