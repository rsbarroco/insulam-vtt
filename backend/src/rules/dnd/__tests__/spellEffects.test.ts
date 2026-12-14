import { actionFromSpell, findSpell } from '../spells';
import {
  aidAmount,
  armorWithSpells,
  falseLife,
  spellSpeed,
  lapsedSpellMarks,
  rollSpellDice,
  saveWithSpells,
  spellEffectsOn,
} from '../spellEffects';

const caster = { spellAttackBonus: 5, spellSaveDC: 13, abilityModifier: 3 };
const mark = (action: string, targetId = 't', attackerId = 'c', detail?: string) => ({ kind: 'spell', attackerId, targetId, action, turnEndsLeft: 1, detail });

describe('spell effects', () => {
  it('lists Bless as a spell cast on up to three creatures, one more a slot level above', () => {
    const bless = findSpell('Bless')!;
    expect(actionFromSpell(bless, caster)?.buff).toEqual({ maxTargets: 3 });
    expect(actionFromSpell(bless, caster, 3)?.buff).toEqual({ maxTargets: 5 });
    expect(actionFromSpell(findSpell('Heroism')!, caster)?.buff).toEqual({ maxTargets: 1, amount: 3 });
    expect(actionFromSpell(findSpell('Guidance')!, caster)?.buff).toEqual({ maxTargets: 1, choice: 'skill' });
    expect(actionFromSpell(findSpell('Blur')!, caster)?.buff).toEqual({ maxTargets: 1, self: true });
  });

  it('keeps Bane a Charisma save that chooses three creatures, one more a slot level above', () => {
    const bane = actionFromSpell(findSpell('Bane')!, caster, 2);
    expect(bane?.save?.ability).toBe('cha');
    expect(bane?.maxTargets).toBe(4);
    expect(actionFromSpell(findSpell('Slow')!, caster)?.maxTargets).toBe(6);
  });

  it('counts one of each spell on a creature', () => {
    const effects = spellEffectsOn('t', [mark('Bless'), mark('Bless', 't', 'other'), mark('Bane'), mark('Bless', 'u')]);
    expect(effects.attackDice).toEqual([
      { label: 'Bless', sign: 1 },
      { label: 'Bane', sign: -1 },
    ]);
  });

  it('works out Armor Class: Mage Armor, Barkskin, then the bonuses', () => {
    const wearer = { dex: 2, armored: false, shield: false };
    const mage = spellEffectsOn('t', [], [{ spell: 'Mage Armor', casterId: 'c' }]);
    expect(armorWithSpells(12, mage, wearer)).toEqual({ armorClass: 15, notes: ['Mage Armor: AC 15'] });
    expect(armorWithSpells(12, mage, { ...wearer, armored: true }).armorClass).toBe(12);
    const bark = spellEffectsOn('t', [mark('Shield of Faith'), mark('Haste')], [{ spell: 'Barkskin', casterId: 'c' }]);
    expect(armorWithSpells(12, bark, wearer)).toEqual({ armorClass: 21, notes: ['Barkskin: AC 17', 'Shield of Faith: +2 AC', 'Haste: +2 AC'] });
    expect(armorWithSpells(19, spellEffectsOn('t', [mark('Slow')]), wearer).armorClass).toBe(17);
  });

  it('rolls the d4s of Bless and Bane, and gives Haste and Slow to Dexterity saves', () => {
    const dice = [3, 1];
    expect(rollSpellDice([{ label: 'Bless', sign: 1 }, { label: 'Bane', sign: -1 }], () => dice.shift()!)).toEqual({ total: 2, note: 'Bless +3, Bane -1' });
    expect(saveWithSpells(spellEffectsOn('t', [mark('Haste')]), 'dex')).toEqual({ bonus: 0, advantage: true, note: 'Advantage: Haste' });
    expect(saveWithSpells(spellEffectsOn('t', [mark('Slow')]), 'dex')).toEqual({ bonus: -2, advantage: false, note: 'Slow -2' });
    expect(saveWithSpells(spellEffectsOn('t', [mark('Slow')]), 'wis')).toEqual({ bonus: 0, advantage: false, note: null });
  });

  it('ends a spell mark when its caster no longer concentrates on it', () => {
    const concentrates = (spell: string) => spell !== 'Mage Armor';
    const marks = [mark('Bless'), mark('Haste', 't', 'd'), { kind: 'concentration', attackerId: 'd', targetId: 'd', action: 'Haste' }];
    const { kept, lapsed } = lapsedSpellMarks(marks, concentrates);
    expect(lapsed.map((m) => m.action)).toEqual(['Bless']);
    expect(kept).toHaveLength(2);
  });

  it('gives Aid and False Life their numbers by slot level', () => {
    expect(aidAmount(2)).toBe(5);
    expect(aidAmount(4)).toBe(15);
    expect(falseLife(2, () => 2)).toEqual({ dice: [2, 2], bonus: 9, total: 13 });
  });
});

describe('spellSpeed', () => {
  const spell = (action: string, targetId = 't') => ({ kind: 'spell', attackerId: 'c', targetId, action });
  it('doubles the Speed under Haste and halves it under Slow', () => {
    expect(spellSpeed(30, 't', [spell('Haste')])).toEqual({ speed: 60, notes: ['Haste: Speed doubled'] });
    expect(spellSpeed(30, 't', [spell('Slow')])).toEqual({ speed: 15, notes: ['Slow: Speed halved'] });
    expect(spellSpeed(25, 't', [spell('Slow')]).speed).toBe(12);
    expect(spellSpeed(30, 't', [spell('Haste'), spell('Slow')]).speed).toBe(30);
    expect(spellSpeed(30, 't', [spell('Haste', 'other')]).speed).toBe(30);
  });

  it('sets it to 0 under Haste’s lethargy and Hypnotic Pattern', () => {
    const lethargy = { kind: 'condition', attackerId: 't', targetId: 't', condition: 'Incapacitated', action: 'Haste' };
    expect(spellSpeed(30, 't', [lethargy])).toEqual({ speed: 0, notes: ['Haste: Speed 0'] });
    expect(spellSpeed(30, 't', [{ kind: 'condition', attackerId: 'c', targetId: 't', condition: 'Charmed', action: 'Hypnotic Pattern' }]).speed).toBe(0);
    expect(spellSpeed(30, 't', [{ kind: 'condition', attackerId: 'c', targetId: 't', condition: 'Restrained', action: 'Web' }]).speed).toBe(30);
  });
});
