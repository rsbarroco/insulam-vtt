import { charmsOrFrightens, countercharmIdle } from '../bard';
import {
  TABLE_SPELLS,
  chosenConditions,
  immuneByStatBlock,
  spellConditionIds,
  spellConditionsOf,
  spellTargetCount,
  targetableType,
} from '../spellConditions';
import { actionFromSpell, allSpells, findSpell, spellMechanics } from '../spells';

const textOf = (id: string) => findSpell(id)!.description.join(' ');

describe('the table of spell conditions', () => {
  it('has a row only for spells of the catalogue, each giving conditions its text names', () => {
    for (const id of spellConditionIds()) {
      const spell = findSpell(id);
      expect(spell?.id).toBe(id);
      const row = spellConditionsOf(spell)!;
      for (const condition of [...row.conditions, ...(row.choose ?? []), ...(row.then ? [row.then] : [])]) {
        expect([id, textOf(id)]).toEqual([id, expect.stringContaining(condition)]);
      }
      // A row the server applies is one the VTT casts: a save, or an attack for a hit.
      const mechanics = spellMechanics(spell!);
      expect([id, row.onHit ? mechanics.attack !== null : mechanics.save !== null]).toEqual([id, true]);
    }
  });

  it('accounts for every spell whose save or attack gives a condition: a row, or a reason the table resolves it', () => {
    const rows = new Set(spellConditionIds());
    const missing = allSpells()
      .filter((spell) => /\b(?:has|have) the \w+(?: or \w+)? conditions?\b/.test(spell.description.join(' ')))
      .filter((spell) => /saving throw|spell attack/i.test(spell.description.join(' ')))
      .map((spell) => spell.id)
      .filter((id) => !rows.has(id) && TABLE_SPELLS[id] === undefined);
    expect(missing).toEqual([]);
    for (const id of Object.keys(TABLE_SPELLS)) {
      expect(findSpell(id)?.id).toBe(id);
      expect(rows.has(id)).toBe(false);
    }
  });

  it('reads the rows the brief names as the SRD writes them', () => {
    expect(spellConditionsOf({ id: 'hold-person' })).toMatchObject({ conditions: ['Paralyzed'], ends: 'repeat', creatureType: 'Humanoid' });
    expect(spellConditionsOf({ id: 'sleep' })).toMatchObject({ conditions: ['Incapacitated'], then: 'Unconscious', onDamage: 'end' });
    expect(spellConditionsOf({ id: 'hideous-laughter' })).toMatchObject({ conditions: ['Prone', 'Incapacitated'], ends: 'repeat', onDamage: 'advantage' });
    expect(spellConditionsOf({ id: 'hypnotic-pattern' })).toMatchObject({ conditions: ['Charmed', 'Incapacitated'], onDamage: 'end', whileFirst: true });
    expect(spellConditionsOf({ id: 'ray-of-sickness' })).toMatchObject({ conditions: ['Poisoned'], ends: 'turn', until: 'end', onHit: true });
    expect(spellConditionsOf({ id: 'fireball' })).toBeNull();
    expect(spellConditionsOf(null)).toBeNull();
  });
});

describe('spellTargetCount', () => {
  it('adds a creature for each slot level above the spell’s', () => {
    expect(spellTargetCount(findSpell('Hold Person')!, 2)).toBe(1);
    expect(spellTargetCount(findSpell('Hold Person')!, 4)).toBe(3);
    expect(spellTargetCount(findSpell('Charm Person')!, 1)).toBe(1);
    expect(spellTargetCount(findSpell('Hold Monster')!, 9)).toBe(5);
    expect(spellTargetCount(findSpell('Sleep')!, 3)).toBeNull();
    expect(spellTargetCount(findSpell('Fireball')!, 5)).toBeNull();
  });

  it('is the most creatures the cast action chooses', () => {
    const caster = { spellAttackBonus: 5, spellSaveDC: 13 };
    expect(actionFromSpell(findSpell('Hold Person')!, caster)?.maxTargets).toBe(1);
    expect(actionFromSpell(findSpell('Hold Person')!, caster, 3)?.maxTargets).toBe(2);
    expect(actionFromSpell(findSpell('Fireball')!, caster, 3)?.maxTargets).toBeUndefined();
  });
});

describe('chosenConditions', () => {
  const blindness = spellConditionsOf({ id: 'blindness-deafness' })!;
  const hold = spellConditionsOf({ id: 'hold-person' })!;
  it('takes the caster’s choice for a spell that asks for one, and none for another', () => {
    expect(chosenConditions(blindness, 'Blindness/Deafness', 'deafened')).toEqual(['Deafened']);
    expect(chosenConditions(blindness, 'Blindness/Deafness', undefined)).toEqual({ error: 'Blindness/Deafness: choose the Blinded or Deafened condition' });
    expect(chosenConditions(blindness, 'Blindness/Deafness', 'Prone')).toEqual({
      error: 'Blindness/Deafness gives the Blinded or Deafened condition, not Prone',
    });
    expect(chosenConditions(hold, 'Hold Person', undefined)).toEqual(['Paralyzed']);
    expect(chosenConditions(hold, 'Hold Person', 'Blinded')).toEqual({ error: 'Hold Person gives no condition to choose' });
  });
});

describe('immunity and creature type', () => {
  it('reads a stat block’s Condition Immunities', () => {
    expect(immuneByStatBlock('Charmed, Exhaustion, Frightened', 'Charmed')).toBe(true);
    expect(immuneByStatBlock('Charmed, Exhaustion', 'exhaustion')).toBe(true);
    expect(immuneByStatBlock('Poisoned', 'Paralyzed')).toBe(false);
    expect(immuneByStatBlock(undefined, 'Charmed')).toBe(false);
  });

  it('refuses a stat block of another type, never a token without one', () => {
    const hold = spellConditionsOf({ id: 'hold-person' })!;
    expect(targetableType(hold, 'Medium Humanoid (Elf)')).toBe(true);
    expect(targetableType(hold, 'Large Giant')).toBe(false);
    expect(targetableType(hold, undefined)).toBe(true);
    expect(targetableType(spellConditionsOf({ id: 'hold-monster' })!, 'Large Giant')).toBe(true);
  });
});

describe('Countercharm reads the table', () => {
  const spell = (id: string) => ({ source: 'spell' as const, name: findSpell(id)!.name, spell: { id, level: findSpell(id)!.level } });
  it('answers a spell that charms or frightens, and not one that paralyzes', () => {
    expect(charmsOrFrightens(spell('charm-person'))).toBe(true);
    expect(charmsOrFrightens(spell('hypnotic-pattern'))).toBe(true);
    expect(charmsOrFrightens(spell('hold-person'))).toBe(false);
  });
  it('is never idle for a spell, whose other effects are not read', () => {
    expect(countercharmIdle(spell('charm-person'), false, { charmed: 'Aura of Devotion' })).toBe(false);
  });
});
