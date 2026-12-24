import { allSpells, actionFromSpell, findSpell, spellDamage, spellMechanics } from '../spells';
import { choiceRefusal, SPELL_NUMBERS, withChosenType } from '../spellNumbers';
import { FOLLOW_UPS, followUpActions } from '../spellFollowUps';
import { castEffectOf, confusedBehaviour, FAILED_SAVE_EFFECTS } from '../castEffects';
import { rollDamage } from '../damage';
import { resolveSave } from '../resolveSave';

const caster = { spellAttackBonus: 7, spellSaveDC: 15, level: 9, abilityModifier: 4 };
const said = (name: string, slot?: number) => {
  const action = actionFromSpell(findSpell(name)!, caster, slot)!;
  return (action.attack ?? action.save)!.damage.map(({ roll, type }) => `${roll.count}d${roll.sides}${roll.bonus ? `+${roll.bonus}` : ''} ${type}`).join(', ');
};
const textOf = (id: string) => findSpell(id)!.description.join(' ');

describe('the numbers a parser does not read', () => {
  it('has rows for spells of the catalogue only', () => {
    for (const id of [...Object.keys(SPELL_NUMBERS), ...Object.keys(FOLLOW_UPS), ...FAILED_SAVE_EFFECTS]) expect([id, findSpell(id)?.id]).toEqual([id, id]);
  });

  it('deals every damage a spell names, with what a higher slot adds to each', () => {
    expect(said('Ice Storm')).toBe('2d10 bludgeoning, 4d6 cold');
    expect(said('Ice Storm', 6)).toBe('4d10 bludgeoning, 4d6 cold');
    expect(said('Flame Strike', 7)).toBe('7d6 fire, 7d6 radiant');
    expect(said('Meteor Swarm')).toBe('20d6 fire, 20d6 bludgeoning');
    expect(said('Spiritual Weapon', 4)).toBe('3d8+4 force');
    expect(said('Arcane Sword')).toBe('4d12+4 force');
    expect(said('Conjure Fey', 7)).toBe('4d12+4 psychic');
    expect(said('Ice Knife', 3)).toBe('1d10 piercing');
    expect(said('Arcane Hand', 6)).toBe('7d8 force');
  });

  it('deals none for damage that is not the cast’s', () => {
    for (const name of ['Web', 'Earthquake', 'Phantasmal Force', 'Bestow Curse']) expect([name, spellMechanics(findSpell(name)!).damage]).toEqual([name, []]);
    expect(spellMechanics(findSpell('Storm of Vengeance')!).halfOnSuccess).toBe(false);
  });

  it('writes its damage and its choices as the text does', () => {
    for (const [id, row] of Object.entries(SPELL_NUMBERS)) {
      for (const { roll } of row.damage ?? []) expect([id, textOf(id).includes(`${roll.count}d${roll.sides}`)]).toEqual([id, true]);
      if (row.modifier) expect([id, /plus your spellcasting ability modifier/.test(textOf(id))]).toEqual([id, true]);
      if (row.choice && id !== 'bestow-curse' && id !== 'contagion') for (const option of row.choice.options) expect([id, option, textOf(id).includes(option)]).toEqual([id, option, true]);
    }
  });

  it('aims a save with no area at one creature, or as many as the text says', () => {
    const most = (name: string, slot?: number) => actionFromSpell(findSpell(name)!, caster, slot)!.maxTargets;
    expect([most('Blight'), most('Disintegrate'), most('Sacred Flame'), most('Harm')]).toEqual([1, 1, 1, 1]);
    expect([most('Command'), most('Command', 3), most('Banishment', 6), most('Chain Lightning'), most('Chain Lightning', 8)]).toEqual([1, 3, 3, 4, 6]);
    expect([most('Fireball'), most('Divine Word'), most('Compulsion')]).toEqual([undefined, undefined, undefined]);
  });

  it('takes the type chosen, and refuses a choice the spell does not offer', () => {
    const orb = actionFromSpell(findSpell('Chromatic Orb')!, caster)!;
    expect(withChosenType(orb.attack!.damage, 'chromatic-orb', 'Thunder')[0].type).toBe('thunder');
    expect(choiceRefusal('Chromatic Orb', orb.choice, undefined)).toContain('choose damage type (Acid, Cold');
    expect(choiceRefusal('Chromatic Orb', orb.choice, 'Radiant')).toBe('Chromatic Orb cannot be cast with Radiant');
    expect(choiceRefusal('Fire Bolt', undefined, 'Cold')).toBe('Fire Bolt has nothing to choose');
  });

  it('rolls another d8 for each 8 of Sorcerous Burst, up to the modifier', () => {
    const burst = actionFromSpell(findSpell('Sorcerous Burst')!, { ...caster, abilityModifier: 2 })!;
    const rolls = [8, 3, 8, 8, 1];
    expect(rollDamage(burst.attack!.damage[0].roll, false, () => rolls.shift()!).dice).toEqual([8, 3, 8, 8]);
  });

  it('burns what holds the metal whatever the save', () => {
    const heat = actionFromSpell(findSpell('Heat Metal')!, caster)!;
    const standing = { cell: { x: 0, y: 0 }, size: { width: 1, height: 1 } };
    const creature = { name: 'Knight', standing, armorClass: 18, hp: { current: 30, max: 30, temp: 0 }, conditions: [], saveBonus: 20 };
    const result = resolveSave(
      { source: creature, targets: [creature], action: heat, board: { heights: null, feetPerSquare: 5, diagonalRule: 'flat', others: [] } } as unknown as Parameters<typeof resolveSave>[0],
      () => 4
    );
    expect(result).toMatchObject({ ok: true, targets: [{ dealt: 8, outcome: { success: true } }] });
  });

  it('halves nothing it should not and keeps the damage of every other spell as it was read', () => {
    for (const spell of allSpells()) {
      const mechanics = spellMechanics(spell);
      if (!SPELL_NUMBERS[spell.id]) expect(spellDamage(spell, mechanics, spell.level)).toEqual(mechanics.damage);
    }
  });
});

describe('what a running spell lets its caster do later', () => {
  const kept = (spellId: string, level: number, more = {}) => ({ id: 'run', spellId, level, dc: 15, bonus: 7, modifier: 4, ...more });

  it('repeats the attack or the save, with no slot of its own', () => {
    const [weapon] = followUpActions([kept('spiritual-weapon', 3)], []);
    expect(weapon).toMatchObject({ name: 'Spiritual Weapon: attack again', cost: 'bonusAction', attack: { bonus: 7, damage: [{ roll: { count: 2, sides: 8, bonus: 4 }, type: 'force' }] } });
    expect(weapon.spell).toBeUndefined();
    const [bolt] = followUpActions([kept('call-lightning', 3)], []);
    expect(bolt).toMatchObject({ cost: 'action', area: { shape: 'sphere', sizeFeet: 5 }, save: { ability: 'dex', dc: 15, halfOnSuccess: true, damage: [{ roll: { count: 3, sides: 10 }, type: 'lightning' }] } });
  });

  it('gives Dragon’s Breath to the creature it is on, with the type chosen', () => {
    expect(followUpActions([kept('dragons-breath', 2, { detail: 'Cold' })], [])).toEqual([]);
    const [breath] = followUpActions([], [kept('dragons-breath', 3, { detail: 'Cold' })]);
    expect(breath).toMatchObject({ area: { shape: 'cone', sizeFeet: 15 }, save: { damage: [{ roll: { count: 4, sides: 6 }, type: 'cold' }] } });
  });

  it('grows the bead of Delayed Blast Fireball by 1d6 a round, and ends it', () => {
    const [blast] = followUpActions([kept('delayed-blast-fireball', 8, { age: 3 })], []);
    expect(blast).toMatchObject({ followUp: { free: true, ends: true }, save: { damage: [{ roll: { count: 16, sides: 6 }, type: 'fire' }] } });
  });

  it('says in its text what each follow-up is', () => {
    for (const [id, rows] of Object.entries(FOLLOW_UPS)) {
      const text = `${textOf(id)} `;
      for (const row of rows) {
        if (row.cost === 'bonusAction') expect([id, /Bonus Action/.test(text)]).toEqual([id, true]);
        if (row.cost === 'action') expect([id, /Magic action/.test(text)]).toEqual([id, true]);
      }
    }
  });
});

describe('what a failed save leaves', () => {
  it('has a row for each, and the text says how it ends', () => {
    for (const id of FAILED_SAVE_EFFECTS) {
      const row = castEffectOf(id, 'Disadvantage with Strength')!;
      expect([id, row]).not.toEqual([id, null]);
      if (row.thrice) expect([id, /three (of these saves|times)/.test(textOf(id))]).toEqual([id, true]);
      if (row.repeats) expect([id, /at the end of each of its turns/i.test(textOf(id))]).toEqual([id, true]);
    }
  });

  it('reads the table of Confusion', () => {
    expect(confusedBehaviour(1, 2)).toContain('move east');
    expect(confusedBehaviour(6, 1)).toBe("doesn't move or take actions");
    expect(confusedBehaviour(8, 1)).toContain('one melee attack');
    expect(confusedBehaviour(10, 1)).toBe('chooses its behavior');
  });
});
