/**
 * The spell catalogue and what the engine reads from it.
 *
 * The catalogue is the SRD 5.2.1's own text, so these check that the build
 * kept every spell whole and that the reading of attacks, saves, damage and
 * areas holds on spells whose rules are well known.
 */

import { castWithSlot, slotsLeft, withSlotSpent, spellActionsFromSheet, actionFromSpell, allSpells, filterSpells, findSpell, spellDamage, spellMechanics, SRD_ATTRIBUTION, concentrationSpellsOf, spellHealing } from '../spells';

const spell = (name: string) => {
  const found = findSpell(name);
  if (!found) throw new Error(`no spell ${name}`);
  return found;
};
const caster = { spellAttackBonus: 7, spellSaveDC: 15, level: 5 };

it('lays a Cube originating from the caster against the caster, and any other where it is aimed', () => {
  expect(spellMechanics(spell('Thunderwave')).area).toEqual({ shape: 'cube', sizeFeet: 15, fromCaster: true });
  expect(spellMechanics(spell('Slow')).area).toEqual({ shape: 'cube', sizeFeet: 40 });
});

it('reads how far a spell cast on oneself is then aimed', () => {
  // With a range of 0 the server refused every target.
  expect(spellMechanics(spell('Produce Flame')).rangeFeet).toBe(60);
  expect(spellMechanics(spell('Eyebite')).rangeFeet).toBe(60);
  expect(spellMechanics(spell('Burning Hands')).rangeFeet).toBe(0);
  expect(spellMechanics(spell('Spirit Guardians')).rangeFeet).toBe(0);
});

describe('the catalogue', () => {
  it('holds every spell of the document, each one whole', () => {
    const spells = allSpells();
    expect(spells).toHaveLength(339);
    expect(new Set(spells.map((s) => s.id)).size).toBe(339);
    for (const s of spells) {
      expect(s.name).toMatch(/^[A-Z][A-Za-z’/ -]+$/);
      expect(s.level).toBeGreaterThanOrEqual(0);
      expect(s.level).toBeLessThanOrEqual(9);
      expect(s.classes.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(0);
      expect(s.castingTime && s.range && s.duration).toBeTruthy();
      expect(s.components.length).toBeGreaterThan(0);
      expect(s.components.includes('M')).toBe(s.material !== null);
    }
  });

  it('carries the attribution the licence asks for', () => {
    expect(SRD_ATTRIBUTION).toContain('System Reference Document 5.2.1');
    expect(SRD_ATTRIBUTION).toContain('https://creativecommons.org/licenses/by/4.0/legalcode');
  });

  it('finds a spell by name, whatever the case and apostrophes', () => {
    expect(spell('fire bolt').id).toBe('fire-bolt');
    expect(spell("Hunter's Mark").name).toBe('Hunter’s Mark');
    expect(findSpell('Silvery Barbs')).toBeNull();
    expect(findSpell('')).toBeNull();
  });

  it('filters by level, class, school and name', () => {
    expect(filterSpells({ level: 0, class: 'wizard' }).map((s) => s.name)).toContain('Fire Bolt');
    expect(filterSpells({ class: 'Paladin' }).every((s) => s.classes.includes('Paladin'))).toBe(true);
    expect(filterSpells({ search: 'cure' }).map((s) => s.name)).toEqual(['Cure Wounds', 'Mass Cure Wounds']);
    expect(filterSpells({ school: 'evocation', level: 3 }).map((s) => s.name)).toContain('Fireball');
  });

  it('knows rituals, concentration and materials', () => {
    expect(spell('Detect Magic')).toMatchObject({ ritual: true, concentration: true });
    expect(spell('Fireball')).toMatchObject({ ritual: false, concentration: false, material: 'a ball of bat guano and sulfur' });
  });
});

describe('reading a spell', () => {
  it('reads a save for half in an area', () => {
    expect(spellMechanics(spell('Fireball'))).toMatchObject({
      cost: 'action',
      rangeFeet: 150,
      attack: null,
      save: 'dex',
      halfOnSuccess: true,
      area: { shape: 'sphere', sizeFeet: 20 },
      damage: [{ roll: { count: 8, sides: 6 }, type: 'fire' }],
      perSlotLevel: { count: 1, sides: 6 },
    });
  });

  it('reads a ranged spell attack and a cantrip that grows', () => {
    const mechanics = spellMechanics(spell('Fire Bolt'));
    expect(mechanics).toMatchObject({ attack: 'ranged', rangeFeet: 120, save: null, damage: [{ roll: { count: 1, sides: 10 }, type: 'fire' }] });
    expect(mechanics.cantripUpgrade?.map((roll) => roll.count)).toEqual([2, 3, 4]);
  });

  it('reads a melee spell attack at touch', () => {
    expect(spellMechanics(spell('Shocking Grasp'))).toMatchObject({ attack: 'melee', rangeFeet: 5 });
  });

  it('reads cones, lines and the cost of a casting time', () => {
    expect(spellMechanics(spell('Burning Hands')).area).toEqual({ shape: 'cone', sizeFeet: 15 });
    expect(spellMechanics(spell('Lightning Bolt')).area).toEqual({ shape: 'line', sizeFeet: 100 });
    expect(spellMechanics(spell('Healing Word')).cost).toBe('bonusAction');
    expect(spellMechanics(spell('Shield')).cost).toBe('reaction');
    expect(spellMechanics(spell('Identify')).cost).toBeNull();
  });

  it('reads a save with no damage', () => {
    expect(spellMechanics(spell('Hold Person'))).toMatchObject({ save: 'wis', damage: [], halfOnSuccess: false });
  });

  it('halves the damage on a save however the SRD words it', () => {
    for (const name of ['Fireball', 'Spirit Guardians', 'Moonbeam', 'Thunderwave', 'Harm', 'Sunburst', 'Vitriolic Sphere', 'Prismatic Spray', 'Dissonant Whispers']) {
      expect([name, spellMechanics(spell(name)).halfOnSuccess]).toEqual([name, true]);
    }
    for (const name of ['Sacred Flame', 'Hold Person', 'Resilient Sphere']) {
      expect([name, spellMechanics(spell(name)).halfOnSuccess]).toEqual([name, false]);
    }
  });
});

describe('casting', () => {
  it('adds dice for a higher slot', () => {
    const fireball = spell('Fireball');
    const mechanics = spellMechanics(fireball);
    expect(spellDamage(fireball, mechanics, 3)[0].roll.count).toBe(8);
    expect(spellDamage(fireball, mechanics, 5)[0].roll.count).toBe(10);
  });

  it("grows a cantrip with the caster's level", () => {
    const bolt = spell('Fire Bolt');
    const mechanics = spellMechanics(bolt);
    expect(spellDamage(bolt, mechanics, 0, 4)[0].roll.count).toBe(1);
    expect(spellDamage(bolt, mechanics, 0, 5)[0].roll.count).toBe(2);
    expect(spellDamage(bolt, mechanics, 0, 17)[0].roll.count).toBe(4);
  });

  it('makes an attack action with the caster’s bonus', () => {
    expect(actionFromSpell(spell('Fire Bolt'), caster)).toMatchObject({
      name: 'Fire Bolt',
      cost: 'action',
      source: 'spell',
      attack: { kind: 'ranged', bonus: 7, rangeFeet: { normal: 120, long: null }, damage: [{ roll: { count: 2, sides: 10 }, type: 'fire' }] },
    });
  });

  it('makes a save action with the caster’s DC', () => {
    expect(actionFromSpell(spell('Fireball'), caster, 4)).toMatchObject({
      save: { ability: 'dex', dc: 15, halfOnSuccess: true, damage: [{ roll: { count: 9, sides: 6 }, type: 'fire' }] },
      area: { shape: 'sphere', sizeFeet: 20 },
      rangeFeet: 150,
    });
  });

  it('keeps only the text of a spell it cannot run, and says when one is too slow for a turn', () => {
    const light = actionFromSpell(spell('Light'), caster);
    expect(light?.attack).toBeUndefined();
    expect(light?.save).toBeUndefined();
    expect(light?.text).toContain('sheds Bright Light');
    expect(actionFromSpell(spell('Identify'), caster)?.cast).toEqual({ kind: 'text', maxTargets: 0, longer: '1 minute', ritual: true });
  });
});

describe('the spells on a sheet', () => {
  const sheet = {
    level: 5,
    spellcasting: {
      spellAttackBonus: 7,
      spellSaveDC: 15,
      cantrips: ['Fire Bolt', 'A Cantrip Of My Own'],
      spells: [
        { name: 'fireball', level: 3, prepared: true },
        { name: 'Lightning Bolt', level: 3, prepared: false },
        { name: 'Identify', level: 1, prepared: true },
        { name: 'Fireball', level: 3, prepared: true },
      ],
    },
  };

  it('lists the cantrips and prepared spells the catalogue knows', () => {
    expect(spellActionsFromSheet(sheet).map((action) => action.name)).toEqual(['Fire Bolt', 'Fireball', 'Identify']);
  });

  it('casts them with the sheet’s numbers and level', () => {
    const [bolt] = spellActionsFromSheet(sheet);
    expect(bolt.attack).toMatchObject({ bonus: 7, damage: [{ roll: { count: 2, sides: 10 } }] });
  });

  it('lists nothing for a sheet that does not cast', () => {
    expect(spellActionsFromSheet({ spellcasting: { cantrips: ['Fire Bolt'] } })).toEqual([]);
    expect(spellActionsFromSheet(null)).toEqual([]);
  });
});

describe('spell slots', () => {
  const sheet = {
    level: 5,
    spellcasting: {
      spellAttackBonus: 7,
      spellSaveDC: 15,
      cantrips: ['Fire Bolt'],
      spells: [{ name: 'Fireball', level: 3, prepared: true }],
      slots: { '1': { total: 4, expended: 4 }, '3': { total: 2, expended: 1 }, '4': { total: 1, expended: 0 } },
    },
  };
  const [bolt, fireball] = spellActionsFromSheet(sheet);

  it('counts what is left at each level', () => {
    expect(slotsLeft(sheet)).toEqual({ 3: 1, 4: 1 });
    expect(slotsLeft(null)).toEqual({});
  });

  it('casts a spell at its own level by default, and stronger with a higher slot', () => {
    expect(castWithSlot(sheet, fireball)).toMatchObject({ slotLevel: 3, action: { save: { damage: [{ roll: { count: 8 } }] } } });
    expect(castWithSlot(sheet, fireball, 4)).toMatchObject({ slotLevel: 4, action: { save: { damage: [{ roll: { count: 9 } }] } } });
  });

  it('refuses a slot too low, and a level with nothing left', () => {
    expect(castWithSlot(sheet, fireball, 1)).toEqual({ error: 'Fireball needs a spell slot of level 3 or higher' });
    expect(castWithSlot(sheet, fireball, 5)).toEqual({ error: 'No level 5 spell slot left to cast Fireball' });
  });

  it('takes no slot for a cantrip or for an action that is not a spell', () => {
    expect(castWithSlot(sheet, bolt)).toMatchObject({ slotLevel: null });
    expect(castWithSlot(sheet, bolt, 1)).toEqual({ error: 'Fire Bolt is a cantrip, and takes no spell slot' });
    const sword = { name: 'Longsword', cost: 'action' as const, source: 'sheet' as const };
    expect(castWithSlot(sheet, sword)).toEqual({ action: sword, slotLevel: null });
    expect(castWithSlot(sheet, sword, 1)).toMatchObject({ error: expect.stringContaining('not a spell') });
  });

  it('spends one slot and nothing else', () => {
    const spent = withSlotSpent(sheet, 3);
    expect(spent?.spellcasting.slots['3']).toEqual({ total: 2, expended: 2 });
    expect(spent?.spellcasting.slots['4']).toEqual({ total: 1, expended: 0 });
    expect(sheet.spellcasting.slots['3'].expended).toBe(1);
    expect(withSlotSpent(spent!, 3)).toBeNull();
    expect(withSlotSpent(sheet, 2)).toBeNull();
  });
});

describe('concentrationSpellsOf', () => {
  it('lists the ready spells that need Concentration', () => {
    expect(
      concentrationSpellsOf({
        spellcasting: {
          cantrips: ['Fire Bolt'],
          spells: [
            { name: 'Bless', level: 1, prepared: true },
            { name: 'Haste', level: 3, prepared: false },
            { name: 'Magic Missile', level: 1, prepared: true },
          ],
        },
      })
    ).toEqual(['Bless']);
  });
});

describe('spellHealing', () => {
  it('reads the dice and the modifier, and the dice a higher slot adds', () => {
    expect(spellHealing(findSpell('Cure Wounds')!, 1, 3)).toEqual({ roll: { count: 2, sides: 8 }, bonus: 3 });
    expect(spellHealing(findSpell('Cure Wounds')!, 3, 3)).toEqual({ roll: { count: 6, sides: 8 }, bonus: 3 });
    expect(spellHealing(findSpell('Mass Healing Word')!, 4, 2)).toEqual({ roll: { count: 3, sides: 4 }, bonus: 2 });
    expect(spellHealing(findSpell('Fireball')!, 3, 3)).toBeNull();
  });
});
