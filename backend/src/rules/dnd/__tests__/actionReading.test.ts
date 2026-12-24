import { readStatBlockActions, TEXT_ONLY, type ActionLists } from '../actionReading';
import { actionFromStatBlockEntry } from '../actions';
import { allMonsters } from '../monsters';

const readOne = (name: string, description: string, list: keyof ActionLists = 'actions') => readStatBlockActions({ [list]: [{ name, description }] })[list][0];
const summary = (description: string, name = 'Action') => readOne(name, description).summary;

describe('what the server says it reads of an attack', () => {
  it.each([
    ['Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6 + 3) Slashing damage.', 'Melee attack +5, reach 5 ft, 2d6 + 3 slashing'],
    ['Melee Weapon Attack: +4 to hit, reach 10 ft., one target. Hit: 5 (1d6 + 2) piercing damage.', 'Melee attack +4, reach 10 ft, 1d6 + 2 piercing'],
    ['Ranged Attack Roll: +6, range 30/120 ft. Hit: 11 (2d6 + 4) Piercing damage plus 3 (1d6) Fire damage.', 'Ranged attack +6, range 30/120 ft, 2d6 + 4 piercing plus 1d6 fire'],
    ['Melee or Ranged Attack Roll: +6, reach 5 ft. or range 30/120 ft. Hit: 1 Piercing damage.', 'Melee attack +6, reach 5 ft or range 30/120 ft, 1 piercing'],
    ['Melee Attack Roll: +5, reach 5 ft. Hit: the target is embarrassed.', 'Melee attack +5, reach 5 ft, no damage'],
  ])('%s', (text, words) => {
    expect(readOne('Claw', text)).toEqual({ resolved: true, summary: words, left: [] });
  });

  it('names the conditions a hit leaves, as combat applies them', () => {
    expect(summary('Melee Attack Roll: +4, reach 5 ft. Hit: 7 (1d10 + 2) Slashing damage. If the target is a Medium or smaller creature, it has the Grappled condition (escape DC 12).')).toBe(
      'Melee attack +4, reach 5 ft, 1d10 + 2 slashing; Grappled on a hit (Medium or smaller)'
    );
  });

  it('says what of its text the table is left with', () => {
    expect(readOne('Bite', 'Melee Attack Roll: +5, reach 5 ft. Hit: 6 (1d6 + 3) Piercing damage, and the target must succeed on a DC 11 Constitution saving throw or take 9 (2d8) Poison damage.').left).toEqual([
      'The DC 11 Constitution save it also names is left to the table',
    ]);
    expect(readOne('Scimitar', 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing damage if the attack roll had Advantage.').left).toEqual([
      'Damage other than the hit’s own is left to the table',
    ]);
  });
});

describe('what the server says it reads of a saving throw', () => {
  it('names the save, the area, the damage and the recharge', () => {
    expect(summary('Dexterity Saving Throw: DC 13, each creature in a 15-foot Cone. Failure: 21 (6d6) Fire damage. Success: Half damage.', 'Fire Breath (Recharge 5–6)')).toBe(
      'DC 13 Dexterity save, everyone in a 15 ft cone, 6d6 fire, half on a success; Recharge 5-6'
    );
    expect(summary('The dragon exhales fire in a 15-foot cone. Each creature in that area must make a DC 11 Dexterity saving throw, taking 24 (7d6) fire damage on a failed save, or half as much damage on a successful one.', 'Fire Breath (1/Day)')).toBe(
      'DC 11 Dexterity save, everyone in a 15 ft cone, 7d6 fire, half on a success; 1 use a day'
    );
  });

  it('says when a target saves again, and how long a condition holds', () => {
    expect(summary('Wisdom Saving Throw: DC 12, one creature within 60 feet. Failure: The target has the Frightened condition and repeats the save at the end of each of its turns.')).toBe(
      'DC 12 Wisdom save, one target, no damage; Frightened on a failed save, with a new save at the end of each of its turns'
    );
  });

  it('leaves an area with anyone kept out of it to the table', () => {
    const reading = readOne('Roar', 'Wisdom Saving Throw: DC 12, each enemy in a 30-foot Emanation originating from the sphinx. Failure: 3 (1d6) Psychic damage.');
    expect(reading.summary).toBe('DC 12 Wisdom save, one target, 1d6 psychic');
    expect(reading.left).toEqual(['Who is in its 30 ft emanation is left to the table: the server takes one target at a time']);
  });
});

describe('what else combat makes of an entry', () => {
  it('counts the attacks of a Multiattack, from the other entries', () => {
    const claw = { name: 'Claw', description: 'Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6 + 3) Slashing damage.' };
    const multi = { name: 'Multiattack', description: 'The beast makes two Claw attacks.' };
    expect(readStatBlockActions({ actions: [multi, claw] }).actions[0].summary).toBe('Multiattack: 2 × Claw');
    expect(readStatBlockActions({ actions: [multi] }).actions[0]).toEqual({ resolved: false, summary: TEXT_ONLY, left: [] });
    expect(readStatBlockActions({ actions: [claw], legendaryActions: [{ name: 'Lash', description: 'The beast makes one Claw attack.' }] }).legendaryActions[0].summary).toBe('Multiattack: 1 × Claw');
  });

  it('lists the spells of a Spellcasting entry, and the ones a reaction casts', () => {
    const lists: ActionLists = {
      actions: [
        {
          name: 'Spellcasting',
          description: 'The mage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 14, +6 to hit with spell attacks): At Will: Light, Not a Spell 2/Day Each: Fireball (level 4 version)',
        },
      ],
      reactions: [{ name: 'Protective Magic (3/Day)', description: 'The mage casts Counterspell or Shield in response to that spell’s trigger.' }],
    };
    const read = readStatBlockActions(lists);
    expect(read.actions[0].summary).toBe('Casts Light, Fireball (2 a day); spell save DC 14; spell attack +6');
    expect(read.reactions[0].summary).toBe('Asks when it could cast Counterspell or Shield (3 a day)');
  });

  it('says so of an entry it reads nothing of', () => {
    expect(readOne('Glare (Recharge 6)', 'It glares.')).toEqual({ resolved: false, summary: TEXT_ONLY, left: [] });
    expect(readOne('', '')).toEqual({ resolved: false, summary: TEXT_ONLY, left: [] });
  });
});

it('gives a reading for every entry of the reference document, resolved whenever combat has a roll for it', () => {
  for (const monster of allMonsters()) {
    const block = monster.statBlock as ActionLists;
    const read = readStatBlockActions(block);
    for (const list of ['actions', 'bonusActions', 'reactions', 'legendaryActions'] as const) {
      expect(read[list]).toHaveLength(block[list]?.length ?? 0);
      for (const [index, entry] of (block[list] ?? []).entries()) {
        const action = actionFromStatBlockEntry(entry, 'action');
        if (action.attack || action.save) expect([entry.name, read[list][index].resolved]).toEqual([entry.name, true]);
      }
    }
  }
});
