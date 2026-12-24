import { masked, sentTo, unknownIn, withoutTold, withTold, TOLD_TO_ALL } from '../tableLines';

const names = (unknown: string[], known: string[] = []) => ({ unknown: new Set(unknown), known: new Set(known) });

describe('the names a player is not to read in a line', () => {
  it('finds them as whole words, a longer name before the one it holds', () => {
    expect(unknownIn('Goblin 2 hits Mira', names(['Goblin'], ['Goblin 2']))).toEqual([]);
    expect(unknownIn('Goblin hits Mira, and Goblin 2 misses', names(['Goblin'], ['Goblin 2']))).toEqual(['Goblin']);
    expect(unknownIn('Mage Armor on Mira', names(['Mage'], ['Mage Armor']))).toEqual([]);
    expect(unknownIn('The Ogress roars', names(['Ogre']))).toEqual([]);
    expect(unknownIn('Skeleton (a) falls', names(['Skeleton (a)']))).toEqual(['Skeleton (a)']);
  });

  it('puts an unknown creature in their place, and leaves the rest', () => {
    expect(masked('Goblin hits Goblin 2', names(['Goblin'], ['Goblin 2']))).toBe('Unknown creature hits Goblin 2');
    expect(masked('Mira hits', names([]))).toBe('Mira hits');
  });
});

describe('a stored line', () => {
  it('keeps whom it was told to, and hands that to nobody', () => {
    const json = withTold({ total: 4 }, { withheldFrom: ['bo'], sentAs: { ada: { purpose: 'Unknown creature' } } });
    expect(sentTo(json, 'ada')).toEqual({ purpose: 'Unknown creature' });
    expect(sentTo(json, 'bo')).toEqual({});
    expect(withoutTold(json)).toEqual({ total: 4 });
    expect(withoutTold(withTold(null, { withheldFrom: ['bo'], sentAs: {} }))).toBeNull();
    expect(withTold({ total: 4 }, TOLD_TO_ALL)).toEqual({ total: 4 });
    expect(sentTo(null, 'ada')).toEqual({});
  });
});
