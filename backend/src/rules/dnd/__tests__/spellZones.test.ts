import { TABLE_ZONES, inZone, lineSides, moveThrough, nearWall, pathCells, wallLayout, withinMove, zoneDamage, zoneEndsRound, zoneSaveDeals, zoneSpellIds, zoneSpellOf, middleSquare } from '../spellZones';
import { readFileSync } from 'fs';
import path from 'path';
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
      if (row.wall) {
        // A wall: its longest line, as feet or as ten 10-foot panels, and a ring (or a dome or globe) as wide as it says.
        expect([id, row.area.sizeFeet]).toEqual([id, row.wall.lineFeet]);
        expect([id, text.includes(`up to ${row.wall.lineFeet} feet long`) || (row.wall.lineFeet === 100 && /ten 10-foot/.test(text))]).toEqual([id, true]);
        const across = [`${row.wall.ringFeet} feet in diameter`, `${row.wall.ringFeet}-foot diameter`, `radius of up to ${row.wall.ringFeet / 2} feet`];
        if (id !== 'wall-of-stone' && id !== 'wind-wall') expect([id, across.some((words) => text.includes(words))]).toEqual([id, true]);
        if (row.wall.blocks) expect([id, /(Nothing can physically pass|solid stone|wall of ice)/.test(text)]).toEqual([id, true]);
        if (row.wall.hotSide) expect([id, text]).toEqual([id, expect.stringContaining('One side of the wall, selected by you')]);
      } else expect([id, text.replace(/(\d+)foot/, '$1-foot')]).toEqual([id, expect.stringContaining(`${row.area.sizeFeet}-foot`)]);
      if (row.difficult === 1) expect([id, text]).toEqual([id, expect.stringContaining('Difficult Terrain')]);
      if (row.difficult === 3) expect([id, text]).toEqual([id, expect.stringContaining('it must spend 4 feet of movement')]);
      if (row.halvesSpeed) expect([id, text]).toEqual([id, expect.stringContaining('Speed is halved')]);
      if (row.burns) expect([id, text]).toEqual([id, expect.stringContaining('deals 5d8 Fire damage to each creature that ends its turn within 10 feet')]);
      if (row.laterDamageType) expect([id, text]).toEqual([id, expect.stringContaining(`${row.laterDamageType[0].toUpperCase()}${row.laterDamageType.slice(1)} damage on a failed save`)]);
      // Each trigger is in the text.
      if (row.enter) expect([id, /\benters?\b/.test(text)]).toEqual([id, true]);
      if (row.start) expect([id, /starts its turn/.test(text)]).toEqual([id, true]);
      if (row.end) expect([id, /ends (its|it) turn/.test(text)]).toEqual([id, true]);
      if (row.movesInto) expect([id, /(enters (a creature’s space|the space of a creature)|moves into its space)/.test(text)]).toEqual([id, true]);
      if (row.oncePerTurn) expect([id, /(only once per turn|first time\b[^.]*\bon a turn)/.test(text)]).toEqual([id, true]);
      if (row.spares) expect([id, /designate creatures to be unaffected|you can force that creature/.test(text)]).toEqual([id, true]);
      if (row.movable) expect([id, text]).toEqual([id, expect.stringContaining(`move the Cylinder up to ${row.movable} feet`)]);
      if (row.perFiveFeet) expect([id, text]).toEqual([id, expect.stringContaining('2d4 Piercing damage for every 5 feet')]);
      if (row.effect === 'poisonedThisTurn') expect([id, text]).toEqual([id, expect.stringContaining('Poisoned condition until the end of the current turn')]);
      if (row.effect === 'loseConcentration') expect([id, text]).toEqual([id, expect.stringContaining('lose Concentration')]);
      if (row.minutes) expect(findSpell(id)!.duration).toBe(`${row.minutes} minute${row.minutes === 1 ? '' : 's'}`);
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

describe('movement in a zone', () => {
  it('makes Difficult Terrain of the areas whose text says so, and halves the Speed in Spirit Guardians', () => {
    for (const id of ['spike-growth', 'web', 'grease', 'sleet-storm', 'black-tentacles', 'insect-plague', 'entangle', 'blade-barrier']) {
      expect([id, zoneSpellOf({ id })?.difficult]).toEqual([id, 1]);
    }
    expect(zoneSpellOf({ id: 'wall-of-thorns' })?.difficult).toBe(3);
    expect(zoneSpellOf({ id: 'spirit-guardians' })?.halvesSpeed).toBe(true);
    expect(zoneSpellOf({ id: 'moonbeam' })?.difficult).toBeUndefined();
    // Nothing of it is left to the table's sentence any more.
    for (const id of zoneSpellIds()) expect([id, zoneSpellOf({ id })!.table]).not.toEqual([id, expect.stringMatching(/Difficult Terrain|halved Speed/)]);
  });
});

describe('walls', () => {
  const fire = zoneSpellOf({ id: 'wall-of-fire' })!;
  const force = zoneSpellOf({ id: 'wall-of-force' })!;

  it('keeps Wall of Fire, Blade Barrier and Wall of Thorns as zones, and the blocking walls as walls that block', () => {
    expect(fire).toMatchObject({ castSave: true, enter: true, end: true, burns: true, damage: true, wall: { lineFeet: 60, ringFeet: 20, hotSide: true } });
    expect(zoneSpellOf({ id: 'blade-barrier' })).toMatchObject({ wall: { lineFeet: 100, ringFeet: 60 }, enter: true, end: true, oncePerTurn: true });
    expect(zoneSpellOf({ id: 'wall-of-thorns' })).toMatchObject({ laterDamageType: 'slashing' });
    for (const id of ['wall-of-force', 'wall-of-stone', 'wall-of-ice']) expect([id, zoneSpellOf({ id })?.wall?.blocks]).toEqual([id, true]);
    // Prismatic Wall is drawn, and its layers are the table's.
    expect(zoneSpellOf({ id: 'prismatic-wall' })).toMatchObject({ visual: true, castSave: false });
    expect(zoneDamage('wall-of-fire', 5)).toEqual([{ roll: { count: 6, sides: 8 }, type: 'fire' }]);
  });

  it('lays a line of squares from the first to the last, up to the spell’s length', () => {
    const laid = wallLayout(force, { from: { x: 2, y: 5 }, to: { x: 6, y: 5 } }, board);
    expect(laid).toEqual({ cells: [2, 3, 4, 5, 6].map((x) => ({ x, y: 5 })), hot: [] });
    expect(wallLayout(fire, { from: { x: 0, y: 0 }, to: { x: 12, y: 0 }, side: 'north' }, board)).toEqual({ error: 'The wall is 65 ft long; it can be up to 60 ft' });
    expect(wallLayout(force, { from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, side: 'north' }, board)).toEqual({ error: 'That wall has no side to choose' });
    expect(wallLayout(fire, { from: { x: 0, y: 0 }, to: { x: 1, y: 0 } }, board)).toEqual({ error: 'Choose the side of the wall that burns' });
  });

  it('keeps the squares within 10 feet of Wall of Fire’s burning side, and only those', () => {
    const laid = wallLayout(fire, { from: { x: 2, y: 5 }, to: { x: 6, y: 5 }, side: 'south' }, board);
    if ('error' in laid) throw new Error(laid.error);
    expect(laid.hot).toContainEqual({ x: 4, y: 7 });
    expect(laid.hot).not.toContainEqual({ x: 4, y: 8 });
    expect(laid.hot.every((cell) => cell.y > 5)).toBe(true);
    expect(lineSides({ x: 2, y: 5 }, { x: 6, y: 5 })).toEqual(['north', 'south']);
    expect(lineSides({ x: 0, y: 0 }, { x: 3, y: 3 })).toEqual(['north', 'south', 'east', 'west']);
    expect(wallLayout(fire, { from: { x: 2, y: 5 }, to: { x: 6, y: 5 }, side: 'east' }, board)).toEqual({ error: 'A wall from that square to that one has no east side' });
    const zone = { shape: 'wall' as const, sizeFeet: 60, center: { x: 2, y: 5 }, casterId: 'c', cells: laid.cells, hot: laid.hot };
    expect(inZone(zone, at(4, 5, 'a'), null, board)).toBe(true);
    expect(inZone(zone, at(4, 6, 'a'), null, board)).toBe(false);
    expect(nearWall(zone, at(4, 6, 'a'), null, board)).toBe(true);
    expect(nearWall(zone, at(4, 4, 'a'), null, board)).toBe(false);
  });

  it('rings a square at the radius chosen, burning inside or out', () => {
    const laid = wallLayout(fire, { from: { x: 10, y: 10 }, radiusFeet: 10, side: 'inside' }, board);
    if ('error' in laid) throw new Error(laid.error);
    expect(laid.cells).toHaveLength(16);
    expect(laid.cells).toContainEqual({ x: 12, y: 8 });
    expect(laid.hot).toContainEqual({ x: 10, y: 10 });
    expect(laid.hot).toHaveLength(9);
    expect(wallLayout(fire, { from: { x: 10, y: 10 }, radiusFeet: 15, side: 'inside' }, board)).toEqual({ error: 'The ring is 30 ft across; it can be up to 20 ft' });
    expect(wallLayout(fire, { from: { x: 10, y: 10 }, radiusFeet: 10, side: 'north' }, board)).toEqual({ error: 'A ring burns inside or outside' });
    // Off the map's edge, no square.
    const edge = wallLayout(force, { from: { x: 0, y: 0 }, radiusFeet: 10 }, { ...board, cols: 5, rows: 5 });
    if ('error' in edge) throw new Error(edge.error);
    expect(edge.cells.every((cell) => cell.x >= 0 && cell.y >= 0)).toBe(true);
  });
});

describe('what the menu says of a zone', () => {
  const row = (id: string) => zoneSpellOf({ id, level: 2, name: id } as Parameters<typeof zoneSpellOf>[0])!;

  it('promises no damage for Web, whose 2d4 Fire is that of burning webs', () => {
    expect(zoneSaveDeals(row('web'))).toBe(false);
    expect(zoneSaveDeals(row('moonbeam'))).toBe(true);
    expect(zoneSaveDeals(row('wall-of-fire'))).toBe(true);
  });

  it('is centred on the middle square of a big creature', () => {
    const at = (side: number) => middleSquare({ cell: { x: 4, y: 6 }, size: { width: side, height: side } } as Parameters<typeof middleSquare>[0]);
    expect(at(1)).toEqual({ x: 4, y: 6 });
    expect(at(2)).toEqual({ x: 4, y: 6 });
    expect(at(3)).toEqual({ x: 5, y: 7 });
  });

  it('has a look of its own on the map for every spell in the table', () => {
    const looks = readFileSync(path.resolve(__dirname, '../../../../../frontend/src/components/campaign/map/zoneLook.ts'), 'utf-8');
    const table = looks.slice(looks.indexOf('SPELL_LOOKS'));
    expect(zoneSpellIds().filter((id) => !new RegExp(`^  '?${id}'?:`, 'm').test(table))).toEqual([]);
  });
});
