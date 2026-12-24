/**
 * The numbers of the species' traits, the timed features, the casts without a
 * slot, Metamagic and the spells of later turns, against the text the SRD
 * 5.2.1 files of the repository give them.
 */

import classes from '../data/srd-5.2.1-classes.json';
import origins from '../data/srd-5.2.1-origins.json';
import { BRUTAL_EFFECTS, brutalRefusal, FORCEFUL_FEET, HAMSTRING_FEET } from '../brutalStrike';
import { bookCasts } from '../bookCasts';
import { approachPath, fleePath, segmentsCross, squaresApart } from '../commandedPath';
import { interventionSpells } from '../divineIntervention';
import { FEATURE_CASTS, featureCastsOf } from '../featureCasts';
import { BERRIES_MADE, BERRIES_MS, berriesAfter, berriesOf } from '../goodberries';
import { initiativeOptions, regainedAtInitiative, uncannyMetabolism } from '../initiativeFeatures';
import { extendedRounds, METAMAGIC } from '../metamagic';
import { empoweredStrikes } from '../monk';
import { QUIVERING_PALM_FOCUS, quiveringPalmAction, vibrationsOf } from '../quiveringPalm';
import { restoreResources, WISH_RESTS } from '../resources';
import { shelteredCover } from '../resolveAttack';
import { keenSightFeet } from '../senses';
import { breathWeaponActions, breathWeaponDice, draconicAncestry, GIANT_BOONS, GIANT_HIT_DAMAGE, giantBoon, STORMS_THUNDER, stonesEndurance } from '../speciesActions';
import { castWithSlot, findSpell, spellActionsFromSheet, type SheetSpellcasting } from '../spells';
import { healingLight, inGust, orbLeaps, orbLeapsOf, RELEASES, spellTurnActions } from '../spellTurns';
import { FEATURE_EFFECTS, TIMED_FEATURES, timedFeatureActions } from '../timedFeatures';

const features = (...names: string[]) => ({ featuresAndTraits: names.map((name) => ({ name, description: '' })) });
const plain = (text: string) => text.replace(/’/g, "'");
const traitText = (species: string, trait: string) => plain(JSON.stringify(origins.species.find((entry) => entry.name === species)!.traits.find((entry) => entry.name === trait)));
const featText = (name: string) => plain(JSON.stringify(origins.feats.find((entry) => entry.name === name)));
const classText = (name: string) => {
  for (const entry of classes.classes) {
    for (const feature of [...entry.features, ...entry.subclass.features]) if (plain(feature.name) === name) return plain(feature.text.join(' '));
  }
  throw new Error(`no feature ${name}`);
};
const optionText = (name: string) => {
  for (const entry of classes.classes) {
    for (const list of (entry as { optionLists?: Array<{ options: Array<{ name: string }> }> }).optionLists ?? []) {
      const found = list.options.find((option) => plain(option.name) === name);
      if (found) return plain(JSON.stringify(found));
    }
  }
  throw new Error(`no option ${name}`);
};

describe('species', () => {
  it('Breath Weapon: 1d10, 2d10 at level 5, 3d10 at 11, 4d10 at 17, in a Cone or a Line', () => {
    expect(traitText('Dragonborn', 'Breath Weapon')).toMatch(/1d10.*levels 5 \(2d10\), 11 \(3d10\), and 17 \(4d10\)/);
    expect([1, 4, 5, 10, 11, 16, 17, 20].map(breathWeaponDice)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    const sheet = { species: 'Dragonborn (Red)', level: 5, proficiencyBonus: 3, stats: { constitution: { score: 14, modifier: 2 } } };
    expect(draconicAncestry(sheet)).toBe('fire');
    const [cone, line] = breathWeaponActions(sheet);
    expect(cone).toMatchObject({ area: { shape: 'cone', sizeFeet: 15 }, save: { ability: 'dex', dc: 13, halfOnSuccess: true } });
    expect(line).toMatchObject({ area: { shape: 'line', sizeFeet: 30 } });
    expect(breathWeaponActions({ species: 'Dwarf', level: 5 })).toEqual([]);
  });

  it('Giant Ancestry: the six boons with their dice', () => {
    const text = traitText('Goliath', 'Giant Ancestry');
    for (const boon of GIANT_BOONS) {
      expect(text).toContain(boon);
      expect(giantBoon({ species: 'Goliath', ...features(`Giant Ancestry: ${boon}`) })).toBe(boon);
    }
    expect(text).toMatch(/Fire's Burn.*?1d10 Fire/);
    expect(text).toMatch(/Frost's Chill.*?1d6 Cold/);
    expect(text).toMatch(/Stone's Endurance.*?1d12/);
    expect(text).toMatch(/Storm's Thunder.*?60 feet.*?1d8 Thunder/);
    expect(GIANT_HIT_DAMAGE["Fire's Burn"]).toEqual({ roll: { count: 1, sides: 10 }, type: 'fire' });
    expect(GIANT_HIT_DAMAGE["Frost's Chill"]).toEqual({ roll: { count: 1, sides: 6 }, type: 'cold' });
    expect(STORMS_THUNDER).toMatchObject({ feet: 60, damage: { roll: { count: 1, sides: 8 }, type: 'thunder' } });
    expect(stonesEndurance({ stats: { constitution: { score: 16, modifier: 3 } } }, ['cold']).roll).toEqual({ count: 1, sides: 12, bonus: 3 });
  });

  it('the traits that last 10 minutes are kept 100 rounds', () => {
    for (const [species, trait, id] of [['Dragonborn', 'Draconic Flight', 'draconic-flight'], ['Dwarf', 'Stonecunning', 'stonecunning'], ['Goliath', 'Large Form', 'large-form']] as const) {
      expect(traitText(species, trait)).toContain('10 minutes');
      expect(TIMED_FEATURES.find((row) => row.id === id)?.rounds).toBe(100);
    }
    expect(traitText('Goliath', 'Large Form')).toContain('your Speed increases by 10 feet');
    expect(FEATURE_EFFECTS['large-form']).toMatchObject({ speed: { add: 10 }, grows: 2, checks: { mode: 'advantage', abilities: ['str'] } });
  });
});

describe('Metamagic', () => {
  it.each([['extended', 'Extended Spell'], ['subtle', 'Subtle Spell'], ['twinned', 'Twinned Spell'], ['quickened', 'Quickened Spell'], ['heightened', 'Heightened Spell'], ['careful', 'Careful Spell']] as const)('%s costs what the option says', (id, name) => {
    const cost = Number(/[Cc]ost"?:\s*"?(\d)/.exec(optionText(name))?.[1]);
    expect(METAMAGIC[id]).toEqual({ name, cost });
  });

  it('Extended doubles the time to 24 hours at most, for a spell of a minute or longer', () => {
    expect(optionText('Extended Spell')).toMatch(/1 minute or longer.*double.*maximum duration of 24 hours/);
    expect(extendedRounds(10)).toBe(20);
    expect(extendedRounds(14400)).toBe(14400);
    expect(extendedRounds(9000)).toBe(14400);
    expect(extendedRounds(5)).toBeNull();
    expect(extendedRounds(null)).toBeNull();
  });

  it('Twinned raises the effective level by 1 for a target more, without a higher slot', () => {
    expect(optionText('Twinned Spell')).toContain("increase the spell's effective level by 1");
    const sheet = { level: 9, spellcasting: { spellAttackBonus: 7, spellSaveDC: 15, cantrips: [], spells: [{ name: 'Invisibility', level: 2, prepared: true }], slots: { '2': { total: 1, expended: 0 } } } } as unknown as SheetSpellcasting;
    const listed = spellActionsFromSheet(sheet).find((action) => action.name === 'Invisibility')!;
    const cast = castWithSlot(sheet, listed, 2, 1);
    expect('error' in cast ? cast.error : [cast.slotLevel, cast.action.cast?.maxTargets]).toEqual([2, 2]);
  });
});

describe('casts without a slot', () => {
  it('every row is an option of the SRD that names its spell', () => {
    for (const row of FEATURE_CASTS) {
      const text = [() => optionText(row.source), () => classText(row.source)].map((read) => { try { return read(); } catch { return ''; } }).join(' ');
      expect([row.source, plain(text).includes(plain(row.spell))]).toEqual([row.source, true]);
      expect(findSpell(row.spell)).not.toBeNull();
    }
    expect(featureCastsOf({ class: 'Warlock', level: 5, ...features('Mask of Many Faces') }).map((row) => row.spell)).toEqual(['Disguise Self']);
    expect(featureCastsOf({ class: 'Warlock', level: 5 })).toEqual([]);
  });

  it('Ritual Adept: a Ritual of the spellbook that is not prepared, and no other spell of it', () => {
    expect(classText('Ritual Adept')).toContain("You needn't have the spell prepared");
    const spells = [{ name: 'Detect Magic', level: 1, prepared: false }, { name: 'Shield', level: 1, prepared: false }, { name: 'Identify', level: 1, prepared: true }];
    const wizard = { class: 'Wizard', level: 3, ...features('Ritual Adept'), spellcasting: { spellAttackBonus: 5, spellSaveDC: 13, cantrips: [], spells, slots: {} } };
    expect(bookCasts(wizard).map((action) => [action.name, action.cast?.ritual])).toEqual([['Detect Magic (Ritual Adept)', true]]);
    expect(bookCasts({ ...wizard, featuresAndTraits: [] })).toEqual([]);
  });

  it('Natural Recovery: a spell of the land the sheet names, at level 6', () => {
    expect(classText('Natural Recovery')).toContain('without expending a spell slot');
    const druid = (level: number) => ({ class: 'Druid', level, ...features('Circle of the Land Spells (Polar)', 'Natural Recovery'), spellcasting: { spellAttackBonus: 7, spellSaveDC: 15, cantrips: [], spells: [], slots: {} } });
    expect(bookCasts(druid(6)).map((action) => action.name)).toEqual(['Fog Cloud', 'Hold Person', 'Sleet Storm'].map((name) => `${name} (Natural Recovery)`));
    expect(bookCasts(druid(5))).toEqual([]);
  });

  it('Divine Intervention: Cleric spells to level 5 without a Reaction, and Wish at level 20 for 2d4 Long Rests', () => {
    expect(classText('Divine Intervention')).toMatch(/Cleric spell of level 5 or lower that doesn't require a Reaction/);
    const names = interventionSpells({ class: 'Cleric', level: 10, ...features('Divine Intervention') });
    expect(names).toContain('Flame Strike');
    expect(names).not.toContain('Heal');
    expect(names).not.toContain('Wish');
    const greater = { class: 'Cleric', level: 20, ...features('Divine Intervention', 'Greater Divine Intervention') };
    expect(interventionSpells(greater)).toContain('Wish');
    // Three Long Rests: kept through the first two and every Short Rest.
    let sheet: Record<string, unknown> = { ...greater, featureUses: { 'Divine Intervention': 1, [WISH_RESTS]: 3 } };
    sheet = restoreResources(sheet, 'short').sheet;
    expect(sheet.featureUses).toEqual({ 'Divine Intervention': 1, [WISH_RESTS]: 3 });
    sheet = restoreResources(restoreResources(sheet, 'long').sheet, 'long').sheet;
    expect(sheet.featureUses).toEqual({ 'Divine Intervention': 1, [WISH_RESTS]: 1 });
    expect(restoreResources(sheet, 'long').sheet.featureUses).toEqual({});
  });
});

describe('class features', () => {
  it('Improved Brutal Strike: the effects and the distances', () => {
    const text = `${classText('Brutal Strike')} ${classText('Improved Brutal Strike')}`;
    for (const effect of BRUTAL_EFFECTS) expect(text.toLowerCase()).toContain(`${effect} blow`);
    expect(text).toContain(`pushed ${FORCEFUL_FEET} feet`);
    expect(text).toContain(`reduced by ${HAMSTRING_FEET} feet`);
    const barbarian = (level: number) => ({ class: 'Barbarian', level, ...features('Brutal Strike', 'Improved Brutal Strike') });
    expect(brutalRefusal(barbarian(9), ['sundering'])).not.toBeNull();
    expect(brutalRefusal(barbarian(13), ['sundering'])).toBeNull();
    expect(brutalRefusal(barbarian(13), ['sundering', 'forceful'])).not.toBeNull();
    expect(brutalRefusal(barbarian(17), ['sundering', 'forceful'])).toBeNull();
  });

  it('Quivering Palm: 4 Focus Points, 10d12 Force, the vibrations lasting a day a Monk level', () => {
    const text = classText('Quivering Palm');
    expect(text).toMatch(/4 Focus Points/);
    expect(text).toMatch(/10d12 Force damage/);
    expect(QUIVERING_PALM_FOCUS).toBe(4);
    const action = quiveringPalmAction({ class: 'Monk', level: 17, proficiencyBonus: 6, stats: { wisdom: { score: 20, modifier: 5 } } }, 'Ogre');
    expect(action.save).toMatchObject({ ability: 'con', dc: 19, halfOnSuccess: true, damage: [{ roll: { count: 10, sides: 12 }, type: 'force' }] });
    expect(vibrationsOf({ vibrations: { targetId: 'a', name: 'Ogre', until: 5 } }, 6)).toBeNull();
  });

  it('Uncanny Metabolism and Perfect Focus as Initiative is rolled', () => {
    expect(classText('Uncanny Metabolism')).toMatch(/regain all expended Focus Points.*Monk level plus the number rolled/);
    expect(classText('Perfect Focus')).toMatch(/until you have 4 if you have 3 or fewer/);
    const monk = { class: 'Monk', level: 15, ...features('Uncanny Metabolism', 'Perfect Focus'), featureUses: { 'Focus Points': 13 } };
    expect(initiativeOptions(monk)).toEqual(['Uncanny Metabolism']);
    expect(uncannyMetabolism(monk, 7)).toMatchObject({ healing: 22 });
    expect(regainedAtInitiative(monk, false)!.sheet.featureUses).toMatchObject({ 'Focus Points': 11 });
    expect(regainedAtInitiative(monk, true)).toBeNull();
  });

  it('Empowered Strikes adds the strike with Force damage', () => {
    expect(classText('Empowered Strikes')).toContain('Force damage');
    const strike = { name: 'Unarmed Strike', cost: 'action' as const, source: 'sheet' as const, unarmed: 'damage' as const, attack: { kind: 'melee' as const, bonus: 5, reachFeet: 5, damage: [{ roll: { count: 1, sides: 8 }, type: 'bludgeoning' as const }] } };
    expect(empoweredStrikes({ class: 'Monk', level: 6, ...features('Empowered Strikes') }, [strike])[0].attack!.damage[0].type).toBe('force');
    expect(empoweredStrikes({ class: 'Monk', level: 5 }, [strike])).toEqual([]);
  });

  it('Smite of Protection gives Half Cover, no less than the cover there is', () => {
    expect(classText('Smite of Protection')).toContain('Half Cover');
    expect(shelteredCover({ cover: 'none' }, { shelter: 'Smite of Protection' }).cover).toBe('half');
    expect(shelteredCover({ cover: 'three-quarters' }, { shelter: 'Smite of Protection' }).cover).toBe('three-quarters');
    expect(shelteredCover({ cover: 'none' }, {}).cover).toBe('none');
  });

  it('the senses that find what is Invisible', () => {
    expect(classText('Feral Senses')).toContain('Blindsight with a range of 30 feet');
    expect(optionText('Witch Sight')).toContain('Truesight with a range of 30 feet');
    expect(featText('Boon of Truesight')).toContain('Truesight with a range of 60 feet');
    expect(keenSightFeet(features('Feral Senses'))).toBe(30);
    expect(keenSightFeet(features('Boon of Truesight', 'Witch Sight'))).toBe(60);
    expect(keenSightFeet(null, { senses: 'Blindsight 10 ft., Darkvision 60 ft.' })).toBe(10);
    expect(keenSightFeet(null, { senses: 'Darkvision 60 ft.' })).toBe(0);
  });

  it('lists none of the timed features to a sheet without them', () => {
    expect(timedFeatureActions({ class: 'Fighter', level: 20 })).toEqual([]);
  });
});

describe('Goodberry', () => {
  it('makes ten berries, gone after 24 hours', () => {
    const text = findSpell('Goodberry')!.description.join(' ');
    expect(text).toMatch(/[Tt]en berries/);
    expect(findSpell('Goodberry')!.duration).toContain('24 hours');
    const made = { goodberries: berriesAfter(undefined, BERRIES_MADE, 1000 + BERRIES_MS, 1000) };
    expect(berriesOf(made, 2000)).toBe(10);
    expect(berriesOf(made, 1001 + BERRIES_MS)).toBe(0);
  });
});

describe('spells on later turns', () => {
  const text = (name: string) => plain(findSpell(name)!.description.join(' '));

  it('the action that frees a creature is the one its spell gives', () => {
    expect(text('Irresistible Dance')).toContain('take an action to collect itself and repeat the save');
    expect(text('Maze')).toContain('DC 20 Intelligence (Investigation) check');
    expect(text('Ensnaring Strike')).toContain('Strength (Athletics) check');
    expect(text('Phantasmal Force')).toContain('Intelligence (Investigation) check');
    expect(Object.keys(RELEASES).sort()).toEqual(['ensnaring-strike', 'irresistible-dance', 'maze', 'phantasmal-force']);
    expect(RELEASES.maze.dc).toBe(20);
    expect(spellTurnActions([{ spell: 'Maze', id: 'maze', casterId: 'a' }], []).map((action) => action.name)).toEqual(['Maze: find the way out']);
  });

  it('Healing Light: 4d12 plus the modifier, a die more a slot level above 7', () => {
    expect(text('Conjure Celestial')).toContain('4d12 plus your spellcasting ability modifier');
    expect(healingLight(7, 5)).toEqual({ roll: { count: 4, sides: 12 }, bonus: 5 });
    expect(healingLight(9, 5).roll.count).toBe(6);
  });

  it('Gust of Wind: a Line 60 feet long and 10 feet wide', () => {
    expect(text('Gust of Wind')).toContain('60 feet long and 10 feet wide');
    const at = (x: number, y: number) => inGust({ x: 0.5, y: 0.5 }, { x: 1, y: 0 }, { x: x + 0.5, y: y + 0.5 });
    expect([at(1, 0), at(12, 0), at(13, 0), at(-1, 0)]).toEqual([true, true, false, false]);
    // Two squares across: the axis and the one to its left.
    expect([-2, -1, 0, 1, 2].filter((y) => at(5, y))).toEqual([0, 1]);
  });

  it('Chromatic Orb leaps on two dice alike, as often as the slot’s level', () => {
    expect(text('Chromatic Orb')).toContain('the same number on two or more of the d8s');
    expect([orbLeaps([1, 2, 3]), orbLeaps([4, 2, 4])]).toEqual([false, true]);
    expect([orbLeapsOf(1), orbLeapsOf(3)]).toEqual([1, 3]);
  });

  it('Command: the shortest way there, the farthest away', () => {
    const wall = (x: number, y: number) => x === 3 && y < 5;
    const open = (_: unknown, to: { x: number; y: number }) => to.x >= 0 && to.y >= 0 && to.x < 10 && to.y < 10 && !wall(to.x, to.y);
    const caster = { x: 0, y: 0 };
    const way = approachPath({ x: 6, y: 0 }, (at) => squaresApart(at, caster) <= 1, 6, open);
    expect(way).toHaveLength(6);
    expect(way.some((at) => wall(at.x, at.y))).toBe(false);
    expect(approachPath({ x: 1, y: 1 }, (at) => squaresApart(at, caster) <= 1, 6, open)).toEqual([]);
    const away = fleePath({ x: 1, y: 1 }, (at) => squaresApart(at, caster), 4, open);
    expect(away[away.length - 1]).toMatchObject({ y: 5 });
    expect(segmentsCross({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: -1 }, { x: 1, y: 1 })).toBe(true);
    expect(segmentsCross({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 3, y: -1 }, { x: 3, y: 1 })).toBe(false);
  });
});
