import { TABLE_ZONES, inZone, moveThrough, pathCells, withinMove, zoneDamage, zoneEndsRound, zoneSpellIds, zoneSpellOf } from '../spellZones';
import { spellConditionsOf } from '../spellConditions';
import { allSpells, findSpell, spellMechanics } from '../spells';

const textOf = (id: string) => findSpell(id)!.description.join(' ');
const board = { feetPerSquare: 5, diagonalRule: 'flat' as const };
const at = (x: number, y: number, id = 'c') => ({ id, cell: { x, y }, size: { width: 1, height: 1 } });

describe('the table of spell zones', () => {
  it('has a row only for spells of the catalogue, each as its text writes it', () => {
    for (const id of zoneSpellIds()) {
      const spell = findSpell(id);
      expect(spell?.id).toBe(id);
      const row = zoneSpellOf(spell)!;
      const text = textOf(id);
      // The shape and size are the spell's own.
      const shape = row.area.shape === 'cube' ? /(Cube|square)/ : new RegExp(row.area.shape, 'i');
      expect([id, shape.test(text)]).toEqual([id, true]);
      expect([id, text.replace(/(\d+)foot/, '$1-foot')]).toEqual([id, expect.stringContaining(`${row.area.sizeFeet}-foot`)]);
      // Each trigger is in the text.
      if (row.enter) expect([id, /\benters?\b/.test(text)]).toEqual([id, true]);
      if (row.start) expect([id, /starts its turn/.test(text)]).toEqual([id, true]);
      if (row.end) expect([id, /ends (its|it) turn/.test(text)]).toEqual([id, true]);
      if (row.movesInto) expect([id, /(enters a creature’s space|moves into its space)/.test(text)]).toEqual([id, true]);
      if (row.oncePerTurn) expect([id, /(only once per turn|first time\b[^.]*\bon a turn)/.test(text)]).toEqual([id, true]);
      if (row.spares) expect([id, /designate creatures to be unaffected/.test(text)]).toEqual([id, true]);
      if (row.movable) expect([id, text]).toEqual([id, expect.stringContaining(`move the Cylinder up to ${row.movable} feet`)]);
      if (row.perFiveFeet) expect([id, text]).toEqual([id, expect.stringContaining('2d4 Piercing damage for every 5 feet')]);
      if (row.effect === 'poisonedThisTurn') expect([id, text]).toEqual([id, expect.stringContaining('Poisoned condition until the end of the current turn')]);
      if (row.effect === 'loseConcentration') expect([id, text]).toEqual([id, expect.stringContaining('lose Concentration')]);
      if (row.minutes) expect(findSpell(id)!.duration).toBe(`${row.minutes} minute`);
      if (!row.minutes && !row.visual) expect([id, findSpell(id)!.concentration]).toEqual([id, true]);
      // A save on cast, a damaging save, or a save on a trigger: the spell names a saving throw the VTT rolls.
      const mechanics = spellMechanics(spell!);
      if (row.castSave || row.damage || row.enter || row.start || row.end) expect([id, mechanics.save]).not.toEqual([id, null]);
      if (row.damage) expect([id, zoneDamage(id, spell!.level).length]).toEqual([id, 1]);
      if (row.visual) expect([id, row.enter || row.start || row.end || row.damage]).toEqual([id, undefined]);
    }
  });

  it('accounts for every spell whose area makes a creature save as it enters or on its turn: a row, or a reason', () => {
    const notZones = new Set(['antipathy-sympathy', 'command', 'control-water', 'delayed-blast-fireball', 'dream', 'fear', 'gaseous-form', 'magic-jar']);
    const missing = allSpells()
      .filter((spell) => /(enters? (the|its|that|a|an|your|this)|starts? its turn|ends? its turn)/.test(spell.description.join(' ')))
      .filter((spell) => /saving throw/.test(spell.description.join(' ')))
      .map((spell) => spell.id)
      .filter((id) => !notZones.has(id) && !zoneSpellOf({ id }) && TABLE_ZONES[id] === undefined);
    expect(missing).toEqual([]);
    for (const id of Object.keys(TABLE_ZONES)) {
      expect(findSpell(id)?.id).toBe(id);
      expect(zoneSpellOf({ id })).toBeNull();
    }
  });

  it('leaves the conditions to spellConditions.ts', () => {
    expect(spellConditionsOf({ id: 'web' })?.conditions).toEqual(['Restrained']);
    expect(spellConditionsOf({ id: 'black-tentacles' })?.conditions).toEqual(['Restrained']);
    expect(spellConditionsOf({ id: 'grease' })?.conditions).toEqual(['Prone']);
    expect(spellConditionsOf({ id: 'sleet-storm' })?.conditions).toEqual(['Prone']);
  });

  it('reads the rows the brief names', () => {
    expect(zoneSpellOf({ id: 'spirit-guardians' })).toMatchObject({ follows: true, spares: true, enter: true, end: true, castSave: false });
    expect(zoneSpellOf({ id: 'moonbeam' })).toMatchObject({ movable: 60, castSave: true });
    expect(zoneSpellOf({ id: 'web' })).toMatchObject({ enter: true, start: true, castSave: false });
    expect(zoneSpellOf({ id: 'silence' })).toMatchObject({ visual: true });
    expect(zoneSpellOf({ id: 'fireball' })).toBeNull();
    expect(zoneSpellOf({ id: 'cloud-of-daggers' })).toBeNull();
  });
});

describe('zoneDamage', () => {
  it('adds the dice of each slot level above, and takes the type chosen', () => {
    expect(zoneDamage('spirit-guardians', 3)).toEqual([{ roll: { count: 3, sides: 8 }, type: 'radiant' }]);
    expect(zoneDamage('spirit-guardians', 5, 'necrotic')).toEqual([{ roll: { count: 5, sides: 8 }, type: 'necrotic' }]);
    expect(zoneDamage('moonbeam', 3)[0].roll).toMatchObject({ count: 3, sides: 10 });
    expect(zoneDamage('web', 2)).toEqual([]);
  });
});

describe('inZone', () => {
  it('takes a Sphere within its radius of the square aimed at', () => {
    const zone = { shape: 'sphere' as const, sizeFeet: 20, center: { x: 10, y: 10 }, casterId: 'c' };
    expect(inZone(zone, at(14, 14, 'a'), null, board)).toBe(true);
    expect(inZone(zone, at(15, 10, 'a'), null, board)).toBe(false);
  });

  it('lays a Cube’s side round the square aimed at, and counts a large creature by any of its squares', () => {
    const zone = { shape: 'cube' as const, sizeFeet: 20, center: { x: 10, y: 10 }, casterId: 'c' };
    expect(inZone(zone, at(9, 9, 'a'), null, board)).toBe(true);
    expect(inZone(zone, at(12, 12, 'a'), null, board)).toBe(true);
    expect(inZone(zone, at(13, 10, 'a'), null, board)).toBe(false);
    expect(inZone(zone, at(8, 10, 'a'), null, board)).toBe(false);
    expect(inZone(zone, { id: 'a', cell: { x: 8, y: 10 }, size: { width: 2, height: 2 } }, null, board)).toBe(true);
  });

  it('takes an Emanation round its caster, but not the caster', () => {
    const zone = { shape: 'emanation' as const, sizeFeet: 15, center: null, casterId: 'c' };
    expect(inZone(zone, at(13, 10, 'a'), at(10, 10), board)).toBe(true);
    expect(inZone(zone, at(14, 10, 'a'), at(10, 10), board)).toBe(false);
    expect(inZone(zone, at(10, 10, 'c'), at(10, 10), board)).toBe(false);
  });
});

describe('moving through a zone', () => {
  const zone = { shape: 'sphere' as const, sizeFeet: 10, center: { x: 10, y: 10 }, casterId: 'c' };
  const mover = { id: 'a', size: { width: 1, height: 1 } };

  it('walks the squares of a straight move', () => {
    expect(pathCells({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
    expect(pathCells({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([]);
  });

  it('says whether the move took the creature in, and how many squares it moved inside', () => {
    expect(moveThrough(zone, mover, { x: 4, y: 10 }, { x: 9, y: 10 }, null, board)).toEqual({ entered: true, squaresInside: 2 });
    expect(moveThrough(zone, mover, { x: 9, y: 10 }, { x: 11, y: 10 }, null, board)).toEqual({ entered: false, squaresInside: 2 });
    // Through and out the other side: it entered on the way.
    expect(moveThrough(zone, mover, { x: 5, y: 10 }, { x: 15, y: 10 }, null, board)).toEqual({ entered: true, squaresInside: 5 });
    expect(moveThrough(zone, mover, { x: 0, y: 0 }, { x: 0, y: 5 }, null, board)).toEqual({ entered: false, squaresInside: 0 });
  });
});

describe('durations and moves', () => {
  it('ends a one-minute zone ten rounds on, and lets Moonbeam move 60 feet', () => {
    expect(zoneEndsRound(zoneSpellOf({ id: 'grease' })!, 2)).toBe(12);
    expect(zoneEndsRound(zoneSpellOf({ id: 'web' })!, 2)).toBeUndefined();
    const moonbeam = zoneSpellOf({ id: 'moonbeam' })!;
    expect(withinMove(moonbeam, { x: 0, y: 0 }, { x: 12, y: 5 }, board)).toBe(true);
    expect(withinMove(moonbeam, { x: 0, y: 0 }, { x: 13, y: 0 }, board)).toBe(false);
    expect(withinMove(zoneSpellOf({ id: 'web' })!, { x: 0, y: 0 }, { x: 1, y: 0 }, board)).toBe(false);
  });
});
