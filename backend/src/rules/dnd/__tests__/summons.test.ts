import { actionsFromStatBlock } from '../actions';
import { familiarForms, freeSquares, SUMMON_CHOICES, summonsOf, transformForms, transformInto, undeadMade } from '../summons';
import { findSpell } from '../spells';

const by = { attackBonus: 8, saveDC: 16, modifier: 4 };
const made = (id: string, level: number, choice: string) => {
  const summons = summonsOf(id, level, choice, by);
  if ('error' in summons) throw new Error(summons.error);
  return summons;
};
const actionsOf = (id: string, level: number, choice: string) =>
  actionsFromStatBlock(made(id, level, choice).creatures[0].statBlock as unknown as Parameters<typeof actionsFromStatBlock>[0]);

describe('what spells summon', () => {
  it('are spells of the catalogue, each with something to choose', () => {
    for (const [id, row] of Object.entries(SUMMON_CHOICES)) {
      expect(findSpell(id)).not.toBeNull();
      expect(row.options().length).toBeGreaterThan(0);
      expect(made(id, 9, row.options()[0]).creatures.length).toBeGreaterThan(0);
    }
  });

  it('Animate Dead makes one, and two more a slot level above 3', () => {
    expect(made('animate-dead', 3, 'skeleton').creatures.map((c) => c.name)).toEqual(['Skeleton']);
    expect(made('animate-dead', 5, 'Zombie').creatures).toHaveLength(5);
    expect(summonsOf('animate-dead', 3, 'Lich', by)).toHaveProperty('error');
  });

  it('Create Undead by its table of slots', () => {
    expect([6, 7, 8, 9].map((level) => undeadMade('Ghoul', level))).toEqual([3, 4, 5, 6]);
    expect([7, 8, 9].map((level) => undeadMade('Wight', level))).toEqual([null, 2, 3]);
    expect([8, 9].map((level) => undeadMade('Mummy', level))).toEqual([null, 2]);
    expect(summonsOf('create-undead', 6, 'Mummy', by)).toEqual({ error: 'A level 6 slot animates no Mummy' });
  });

  it('a familiar is a Beast of Challenge Rating 0 that cannot attack', () => {
    expect(familiarForms()).toEqual(expect.arrayContaining(['Bat', 'Cat', 'Owl', 'Raven', 'Weasel']));
    expect(made('find-familiar', 1, 'Owl').creatures[0].statBlock.creatureType).toBe('Tiny Fey');
    expect(actionsOf('find-familiar', 1, 'Owl')).toEqual([]);
  });

  it('the stat blocks printed with a spell take the slot’s level and the caster’s numbers', () => {
    const steed = made('find-steed', 4, 'Fiend').creatures[0].statBlock;
    expect([steed.ac, steed.hpMax, steed.speed]).toEqual([14, 45, '60 ft., Fly 60 ft.']);
    expect(made('find-steed', 2, 'Fey').creatures[0].statBlock.speed).toBe('60 ft.');
    const slam = actionsOf('find-steed', 4, 'Fiend').find((action) => action.name === 'Otherworldly Slam');
    expect(slam?.attack).toMatchObject({ bonus: 8, damage: [{ roll: { count: 1, sides: 8, bonus: 4 }, type: 'necrotic' }] });

    const dragon = made('summon-dragon', 7, 'Cold').creatures[0].statBlock;
    expect([dragon.ac, dragon.hpMax]).toEqual([21, 70]);
    expect(dragon.actions?.[0].description).toContain('three Rend attacks');
    expect(actionsOf('summon-dragon', 7, 'Cold').find((action) => action.name === 'Breath Weapon')?.save).toMatchObject({ ability: 'dex', dc: 16 });

    const spider = made('giant-insect', 4, 'Spider').creatures[0].statBlock;
    expect([spider.ac, spider.hpMax]).toEqual([15, 30]);
    expect(spider.actions?.map((action) => action.name)).toEqual(['Multiattack', 'Poison Jab', 'Web Bolt']);
  });

  it('Animate Objects counts a Large object twice and a Huge one three times', () => {
    expect(made('animate-objects', 5, 'Medium').creatures).toHaveLength(4);
    expect(made('animate-objects', 5, 'Large').creatures).toHaveLength(2);
    expect(made('animate-objects', 5, 'Huge').creatures).toHaveLength(1);
    expect(actionsOf('animate-objects', 6, 'Large').find((action) => action.name === 'Slam')?.attack?.damage).toEqual([
      { roll: { count: 3, sides: 6, bonus: 7 }, type: 'force' },
    ]);
  });
});

describe('the forms a spell gives', () => {
  it('Polymorph takes a Beast no higher than the target’s rating', () => {
    expect(transformForms('polymorph')).toContain('Mammoth');
    expect(transformForms('polymorph')).not.toContain('Lich');
    expect(transformInto('polymorph', 'Ape', 1)).toHaveProperty('name', 'Ape');
    expect(transformInto('polymorph', 'Mammoth', 5)).toHaveProperty('error');
  });

  it('Animal Shapes: Large or smaller, rating 4 or lower whatever the target’s; Shapechange: no Construct or Undead', () => {
    expect(transformForms('animal-shapes')).not.toContain('Mammoth');
    expect(transformInto('animal-shapes', 'Lion', 0)).toHaveProperty('name', 'Lion');
    expect(transformForms('shapechange')).not.toContain('Skeleton');
  });
});

describe('free squares', () => {
  it('are the nearest ones, on the board and not in anyone', () => {
    const taken = [{ x: 0, y: 0, width: 1, height: 1 }];
    expect(freeSquares({ x: 0, y: 0 }, 1, 3, { width: 2, height: 2 }, taken)).toEqual([{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]);
    expect(freeSquares({ x: 0, y: 0 }, 2, 1, { width: 2, height: 2 }, taken)).toBeNull();
  });
});
