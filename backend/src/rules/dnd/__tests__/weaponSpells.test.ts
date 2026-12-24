import type { CombatAction } from '../actions';
import type { LastingSpell } from '../spellEffects';
import { findSpell } from '../spells';
import { castAfterHit, HIT_SPELLS, hitSpellChosen, hitSpellDamage, hitSpellOptions, trueStrikeDice, withTrueStrike, withWeaponSpells } from '../weaponSpells';

const attack = (name: string, kind: 'melee' | 'ranged' = 'melee', more: Partial<CombatAction> = {}): CombatAction => ({
  name, cost: 'action', source: 'sheet', weapon: name,
  attack: { kind, bonus: 5, reachFeet: 5, damage: [{ roll: { count: 1, sides: 6, bonus: 3 }, type: 'bludgeoning' }] }, ...more,
} as CombatAction);
const context = { level: 5, casting: 4, abilityOf: () => 3 };
const held = (id: string, more: Partial<LastingSpell> = {}): LastingSpell[] => [{ spell: findSpell(id)!.name, id, casterId: 'c', ...more }];

describe('weapons under a spell', () => {
  it('Shillelagh takes a Club or a Quarterstaff only, and a better Strength is kept', () => {
    const [staff, greatclub, bow] = withWeaponSpells([attack('Quarterstaff'), attack('Greatclub'), attack('Shortbow', 'ranged')], held('shillelagh', { detail: 'Force' }), context);
    expect(staff.attack).toMatchObject({ bonus: 6, damage: [{ roll: { count: 1, sides: 10, bonus: 4 }, type: 'force' }] });
    expect(greatclub.attack!.bonus).toBe(5);
    expect(bow.attack!.bonus).toBe(5);
    const [strong] = withWeaponSpells([attack('Club')], held('shillelagh'), { ...context, casting: 1 });
    expect(strong).toMatchObject({ castingAbility: false, attack: { bonus: 5, damage: [{ roll: { sides: 10, bonus: 3 }, type: 'bludgeoning' }] } });
  });

  it('Magic Weapon is on one weapon, with the bonus of its slot', () => {
    const [mace, sword] = withWeaponSpells([attack('Mace'), attack('Longsword')], held('magic-weapon', { level: 6, detail: 'Mace' }), context);
    expect([mace.attack!.bonus, sword.attack!.bonus]).toEqual([8, 5]);
  });

  it('True Strike is listed for each weapon and for no spell or Unarmed Strike', () => {
    const cantrip: CombatAction = { name: 'True Strike', cost: 'action', source: 'spell', spell: { id: 'true-strike', level: 0 } };
    const all = withTrueStrike([attack('Mace'), attack('Fire Bolt', 'ranged', { source: 'spell', spell: { id: 'fire-bolt', level: 0 } }), cantrip], context);
    expect(all.map((action) => action.name)).toEqual(['Mace', 'Fire Bolt', 'True Strike (Mace)']);
    expect(all[2].attack).toMatchObject({ bonus: 6, damage: [{ roll: { bonus: 4 } }, { roll: { count: 1, sides: 6 }, type: 'radiant' }] });
    expect([1, 5, 11, 17].map(trueStrikeDice)).toEqual([0, 1, 2, 3]);
  });
});

describe('spells cast right after a hit', () => {
  it('are the ones whose casting time says so, Divine Smite with them', () => {
    for (const spell of HIT_SPELLS) {
      expect([spell.id, castAfterHit(spell.id), findSpell(spell.id)!.level]).toEqual([spell.id, true, spell.level]);
      if (spell.damage) expect(findSpell(spell.id)!.description.join(' ')).toContain(`extra ${spell.damage.roll.count}d${spell.damage.roll.sides}`);
    }
    expect(castAfterHit('divine-smite')).toBe(true);
    expect(castAfterHit('fireball')).toBe(false);
  });

  it('are offered by weapon, slot and preparation', () => {
    const sheet = { spellcasting: { spells: [{ name: 'Searing Smite', level: 1, prepared: true }, { name: 'Ensnaring Strike', level: 1, prepared: true }, { name: 'Shining Smite', level: 2, prepared: false }] } } as never;
    expect(hitSpellOptions(sheet, attack('Mace'), [1, 3])).toEqual(['Searing Smite (level 1)', 'Searing Smite (level 3)', 'Ensnaring Strike (level 1)', 'Ensnaring Strike (level 3)']);
    expect(hitSpellOptions(sheet, attack('Longbow', 'ranged'), [1])).toEqual(['Ensnaring Strike (level 1)']);
    expect(hitSpellOptions(sheet, attack('Unarmed Strike', 'melee', { source: 'unarmed', unarmed: 'damage' }), [1])).toEqual(['Searing Smite (level 1)']);
    const chosen = hitSpellChosen('Searing Smite (level 3)')!;
    expect(hitSpellDamage(chosen.spell, chosen.slotLevel)).toEqual({ roll: { count: 3, sides: 6 }, type: 'fire' });
    expect(hitSpellChosen('Divine Smite (level 1)')).toBeNull();
  });
});
