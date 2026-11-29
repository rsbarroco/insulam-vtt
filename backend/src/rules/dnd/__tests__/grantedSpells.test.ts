/**
 * Spells a feat, a species or a feature grants, written by the builder and
 * cast from the sheet: Magic Initiate, an Elf's lineage, a Tiefling's
 * legacy, a Gnome's lineage, a Divine or Primal Order's extra cantrip, a
 * Circle of the Land's spells and a Warlock's Mystic Arcanum.
 */

import { RULES_AS_WRITTEN as written } from '../../../utils/characterRules';
import { dnd5eCharacterDataSchema } from '../../../validators/game-systems/dnd5e.schema';
import type { ClassName } from '../advancement';
import { buildCharacter, type CharacterChoices } from '../buildCharacter';
import { magicInitiateListOf, magicInitiateRefusals, speciesSpellsOf } from '../grantedSpells';
import { resourcesOf, restoreResources, spendResource } from '../resources';
import { classSpellList, landSpellsAt, mysticArcanumAt, spellAllowance, type AllowanceExtra, type SpellPicks } from '../spellChoices';
import { castWithSlot, freeCastOf, spellActionsFromSheet, spellSaveDCFor, type SheetSpellcasting } from '../spells';

type Sheet = Record<string, unknown>;

/** Valid picks for a class at a level: the first spells of its list, leaving out what `skip` names. */
function picksFor(name: ClassName, level: number, skip: readonly string[] = [], extra: AllowanceExtra = {}): SpellPicks {
  const allowance = spellAllowance(name, level, extra)!;
  const free = (spells: ReturnType<typeof classSpellList>) => spells.filter((spell) => !skip.includes(spell.name) && !allowance.alwaysPrepared.includes(spell.name));
  const cantrips = free(classSpellList(name, 'cantrip')).slice(0, allowance.cantrips).map((spell) => spell.name);
  if (allowance.spellbook !== null) {
    const book = free(classSpellList(name, 'spell', 1)).slice(0, allowance.spellbook).map((spell) => spell.name);
    return { class: name, cantrips, spellbook: book, prepared: book.slice(0, allowance.prepared) };
  }
  const prepared = free(classSpellList(name, 'spell', allowance.maxSpellLevel)).slice(0, allowance.prepared).map((spell) => spell.name);
  const arcanum = allowance.mysticArcanum.map((spellLevel) => classSpellList(name, 'spell', spellLevel).find((spell) => spell.level === spellLevel)!.name);
  return { class: name, cantrips, prepared, ...(arcanum.length > 0 ? { mysticArcanum: arcanum } : {}) };
}

/** The Ability Score Improvements due by a level: the first to the casting ability, the others to Constitution. */
const asi = (level: number, ability: 'int' | 'wis' | 'cha') =>
  [4, 8, 12, 16].filter((at) => at <= level).map((at) => ({ level: at, feat: 'Ability Score Improvement', featPoints: { [at === 4 ? ability : 'con']: 2 } }));

/** A High Elf Wizard with the Acolyte's Magic Initiate (Cleric): Intelligence 17 (+3), Wisdom 15 (+2). */
const elfWizard = (level: number, extra: Partial<CharacterChoices> = {}): CharacterChoices => ({
  name: 'Aelar',
  species: 'Elf',
  background: 'Acolyte',
  classes: ['Wizard'],
  level,
  abilityScores: { str: 8, dex: 14, con: 13, int: 15, wis: 14, cha: 10 },
  backgroundIncreases: { int: 2, wis: 1 },
  originFeat: 'Magic Initiate',
  skills: ['arcana', 'history'],
  improvements: level >= 4 ? asi(level, 'cha') : [],
  featureChoices: { elvenLineage: ['High Elf'] },
  speciesSpellAbility: 'int',
  magicInitiate: [{ list: 'Cleric', ability: 'wis', cantrips: ['Sacred Flame', 'Guidance'], spell: 'Bless' }],
  spells: [picksFor('Wizard', level, ['Prestidigitation', 'Detect Magic', 'Misty Step', 'Bless'])],
  ...extra,
});

const build = (choices: CharacterChoices) => {
  const result = buildCharacter(choices, written);
  if (!result.ok) throw new Error(result.errors.join(' | '));
  return result.sheet;
};
const refusals = (choices: CharacterChoices) => {
  const result = buildCharacter(choices, written);
  return result.ok ? [] : result.errors;
};
const casting = (sheet: Sheet) => sheet.spellcasting as { cantrips: string[]; spells: Array<{ name: string; prepared: boolean }>; grantedSpells?: Array<Record<string, unknown>> };
const actions = (sheet: Sheet) => spellActionsFromSheet(sheet as SheetSpellcasting);
const named = (sheet: Sheet, name: string) => actions(sheet).find((action) => action.name === name);

describe('the species’ spells', () => {
  it('reads each lineage and legacy of the reference document', () => {
    expect(speciesSpellsOf('Elf', 'High Elf').map((entry) => [entry.level, entry.spell])).toEqual([[1, 'Prestidigitation'], [3, 'Detect Magic'], [5, 'Misty Step']]);
    expect(speciesSpellsOf('Elf', 'Drow').map((entry) => entry.spell)).toEqual(['Dancing Lights', 'Faerie Fire', 'Darkness']);
    expect(speciesSpellsOf('Tiefling', 'Infernal').map((entry) => [entry.spell, entry.source])).toEqual([
      ['Fire Bolt', 'Fiendish Legacy'], ['Hellish Rebuke', 'Fiendish Legacy'], ['Darkness', 'Fiendish Legacy'], ['Thaumaturgy', 'Otherworldly Presence'],
    ]);
    // Otherworldly Presence comes with any legacy, or none chosen yet.
    expect(speciesSpellsOf('Tiefling', null).map((entry) => entry.spell)).toEqual(['Thaumaturgy']);
    expect(speciesSpellsOf('Gnome', 'Forest Gnome')).toEqual([
      { level: 1, spell: 'Minor Illusion', source: 'Gnomish Lineage', freeCasts: 0 },
      { level: 1, spell: 'Speak with Animals', source: 'Gnomish Lineage', freeCasts: 'proficiency' },
    ]);
    expect(speciesSpellsOf('Gnome', 'Rock Gnome').map((entry) => entry.spell)).toEqual(['Mending', 'Prestidigitation']);
    expect(speciesSpellsOf('Dwarf', null)).toEqual([]);
  });

  it('gives an Elf its cantrip at level 1 and its spells at 3 and 5, with the ability chosen', () => {
    const at = (level: number) => {
      const sheet = build(elfWizard(level));
      return { cantrips: casting(sheet).cantrips, granted: (casting(sheet).grantedSpells ?? []).filter((entry) => entry.source === 'Elven Lineage').map((entry) => entry.name) };
    };
    expect(at(1).granted).toEqual(['Prestidigitation']);
    expect(at(1).cantrips).toContain('Prestidigitation');
    expect(at(3).granted).toEqual(['Prestidigitation', 'Detect Magic']);
    expect(at(5).granted).toEqual(['Prestidigitation', 'Detect Magic', 'Misty Step']);
    const sheet = build(elfWizard(5));
    expect(casting(sheet).grantedSpells).toContainEqual({ name: 'Misty Step', source: 'Elven Lineage', ability: 'Intelligence', freeCasts: 1 });
    expect(casting(sheet).spells).toContainEqual(expect.objectContaining({ name: 'Misty Step', prepared: true }));
  });

  it('writes nothing of the species’ spells without the ability, and refuses an ability for a species with none', () => {
    const sheet = build(elfWizard(3, { speciesSpellAbility: undefined }));
    expect(casting(sheet).cantrips).not.toContain('Prestidigitation');
    expect(refusals({ ...elfWizard(1), species: 'Dwarf', featureChoices: {} })).toEqual(['Dwarf has no spells to choose an ability for']);
  });

  it('gives a Forest Gnome as many casts of Speak with Animals as its Proficiency Bonus', () => {
    const sheet = build({ ...elfWizard(5), species: 'Gnome', featureChoices: { gnomishLineage: ['Forest Gnome'] } });
    expect(casting(sheet).grantedSpells).toContainEqual({ name: 'Speak with Animals', source: 'Gnomish Lineage', ability: 'Intelligence', freeCasts: 3 });
    expect(resourcesOf(sheet).find((entry) => entry.name === 'Speak with Animals (Gnomish Lineage)')).toMatchObject({ max: 3, used: 0 });
  });
});

describe('Magic Initiate', () => {
  it('takes the list a background names, or any when it is free', () => {
    expect(magicInitiateListOf('Magic Initiate (Cleric)')).toBe('Cleric');
    expect(magicInitiateListOf('Magic Initiate')).toBeNull();
    const pick = { list: 'Wizard' as const, ability: 'int' as const, cantrips: ['Fire Bolt', 'Light'], spell: 'Shield' };
    expect(magicInitiateRefusals([pick], [null])).toEqual([]);
    expect(magicInitiateRefusals([pick], ['Cleric'])).toEqual(['This Magic Initiate gives the Cleric list']);
    expect(magicInitiateRefusals([pick, pick], [null, null])).toEqual(['Magic Initiate taken again chooses a different spell list']);
    expect(magicInitiateRefusals([pick], [])).toEqual(['This character has no Magic Initiate feat']);
    expect(magicInitiateRefusals([{ ...pick, cantrips: ['Fire Bolt'] }], [null])).toEqual(['Magic Initiate gives two different cantrips']);
    expect(magicInitiateRefusals([{ ...pick, cantrips: ['Fire Bolt', 'Sacred Flame'] }], [null])).toEqual(['Sacred Flame is not a cantrip of the Wizard list']);
    expect(magicInitiateRefusals([{ ...pick, spell: 'Misty Step' }], [null])).toEqual(['Misty Step is not a level 1 spell of the Wizard list']);
  });

  it('writes two cantrips and a level 1 spell, cast with Wisdom on an Intelligence sheet', () => {
    const wizard = picksFor('Wizard', 1);
    const sheet = build(elfWizard(1, { spells: [{ ...wizard, cantrips: ['Fire Bolt', 'Ray of Frost', 'Mage Hand'] }] }));
    expect(casting(sheet).cantrips).toEqual(expect.arrayContaining(['Sacred Flame', 'Guidance']));
    expect(casting(sheet).spells).toContainEqual(expect.objectContaining({ name: 'Bless', prepared: true }));
    expect(casting(sheet).grantedSpells).toContainEqual({ name: 'Bless', source: 'Magic Initiate', ability: 'Wisdom', freeCasts: 1 });
    expect(dnd5eCharacterDataSchema.safeParse(sheet).success).toBe(true);
    // Wisdom 15 (+2) and Proficiency Bonus 2: DC 12; the Wizard's own Intelligence 17 (+3): DC 13.
    expect(named(sheet, 'Sacred Flame')?.save?.dc).toBe(12);
    expect(spellSaveDCFor(sheet as SheetSpellcasting, 'Sacred Flame')).toBe(12);
    expect(named(sheet, 'Fire Bolt')?.attack?.bonus).toBe(5);
    expect((sheet.spellcasting as { spellSaveDC: number }).spellSaveDC).toBe(13);
  });

  it('casts the level 1 spell once a Long Rest without a slot, and with a slot as often as there are slots', () => {
    const sheet = build(elfWizard(1, { magicInitiate: [{ list: 'Cleric', ability: 'wis', cantrips: ['Sacred Flame', 'Guidance'], spell: 'Guiding Bolt' }] }));
    const free = named(sheet, 'Guiding Bolt (Magic Initiate)')!;
    expect(free).toMatchObject({ freeCast: { resource: 'Guiding Bolt (Magic Initiate)' }, attack: { bonus: 4 } });
    expect(named(sheet, 'Guiding Bolt')?.attack?.bonus).toBe(4);
    expect(castWithSlot(sheet as SheetSpellcasting, free)).toEqual({ action: free, slotLevel: null });
    expect(castWithSlot(sheet as SheetSpellcasting, free, 2)).toEqual({ error: 'Guiding Bolt (Magic Initiate) is cast without a spell slot, at level 1' });
    // A reaction spell granted so is offered by this, first, in its prompt.
    expect(freeCastOf(sheet as SheetSpellcasting, 'Guiding Bolt')).toEqual({ level: 1, resource: 'Guiding Bolt (Magic Initiate)' });
    expect(freeCastOf(sheet as SheetSpellcasting, 'Sacred Flame')).toBeNull();
    const spent = spendResource(sheet, 'Guiding Bolt (Magic Initiate)');
    expect(spent.ok).toBe(true);
    const after = (spent as { sheet: Sheet }).sheet;
    expect(castWithSlot(after as SheetSpellcasting, free)).toEqual({ error: 'No use of Guiding Bolt (Magic Initiate) left until a Long Rest' });
    expect(freeCastOf(after as SheetSpellcasting, 'Guiding Bolt')).toBeNull();
    // A Short Rest gives nothing back; a Long Rest does.
    expect(resourcesOf(restoreResources(after, 'short').sheet).find((entry) => entry.name === 'Guiding Bolt (Magic Initiate)')?.used).toBe(1);
    expect(resourcesOf(restoreResources(after, 'long').sheet).find((entry) => entry.name === 'Guiding Bolt (Magic Initiate)')?.used).toBe(0);
  });

  it('refuses a list the background does not give, and a spell a class also chooses', () => {
    expect(refusals(elfWizard(1, { magicInitiate: [{ list: 'Wizard', ability: 'int', cantrips: ['Light', 'Mage Hand'], spell: 'Shield' }] }))).toContain(
      'This Magic Initiate gives the Cleric list'
    );
    const wizard = picksFor('Wizard', 1, ['Prestidigitation']);
    expect(refusals(elfWizard(1, { spells: [{ ...wizard, cantrips: ['Prestidigitation', ...wizard.cantrips!.slice(1)] }] }))).toContain(
      'Prestidigitation is already granted by Elven Lineage: choose another for Wizard'
    );
  });

  it('gives a character with no casting class a spellcasting ability of its own', () => {
    const sheet = build({
      name: 'Brann',
      species: 'Human',
      background: 'Acolyte',
      classes: ['Fighter'],
      level: 1,
      abilityScores: { str: 15, dex: 13, con: 14, int: 8, wis: 14, cha: 10 },
      backgroundIncreases: { wis: 2, cha: 1 },
      originFeat: 'Magic Initiate',
      skills: ['athletics', 'perception'],
      improvements: [],
      magicInitiate: [{ list: 'Cleric', ability: 'wis', cantrips: ['Sacred Flame', 'Guidance'], spell: 'Cure Wounds' }],
    });
    expect(sheet.spellcasting).toMatchObject({ ability: 'Wisdom', spellSaveDC: 13, spellAttackBonus: 5 });
    expect(dnd5eCharacterDataSchema.safeParse(sheet).success).toBe(true);
    expect(named(sheet, 'Sacred Flame')?.save?.dc).toBe(13);
    expect(named(sheet, 'Cure Wounds (Magic Initiate)')?.heal).toEqual({ roll: { count: 2, sides: 8 }, bonus: 3 });
  });
});

describe('Divine Order and Primal Order', () => {
  const cleric = (order: string, cantrips: number): CharacterChoices => ({
    name: 'Odo',
    species: 'Human',
    background: 'Soldier',
    classes: ['Cleric'],
    level: 1,
    abilityScores: { str: 14, dex: 13, con: 14, int: 8, wis: 15, cha: 10 },
    backgroundIncreases: { str: 2, con: 1 },
    originFeat: 'Savage Attacker',
    skills: ['history', 'medicine'],
    improvements: [],
    featureChoices: { divineOrder: [order] },
    equipment: { class: 'A', background: 'A' },
    spells: [picksFor('Cleric', 1, [], { cantrips })],
  });

  it('lets a Thaumaturge know one more cantrip', () => {
    const sheet = build(cleric('Thaumaturge', 1));
    expect(casting(sheet).cantrips).toHaveLength(4);
    expect((sheet.featuresAndTraits as Array<{ name: string }>).map((entry) => entry.name)).toContain('Divine Order: Thaumaturge (Cleric 1)');
    expect(refusals(cleric('Thaumaturge', 0))).toEqual(['Cleric chooses 4 cantrips at level 1']);
    expect(refusals(cleric('Protector', 1))).toEqual(['Cleric chooses 3 cantrips at level 1']);
  });

  it('gives a Protector Martial weapons and Heavy armor, and a Warden Medium armor', () => {
    const sheet = build(cleric('Protector', 0));
    expect(sheet.proficiencies).toMatchObject({ weapons: 'Simple weapons; Martial weapons', armor: expect.stringContaining('Heavy armor') });
    // The Soldier's Spear and the Cleric's Mace; a Martial weapon would now be proficient too.
    const druid = build({
      ...cleric('Warden', 0),
      classes: ['Druid'],
      skills: ['arcana', 'nature'],
      featureChoices: { primalOrder: ['Warden'] },
      spells: [picksFor('Druid', 1)],
    });
    expect((druid.proficiencies as { armor: string }).armor).toContain('Medium armor');
    expect(refusals({ ...cleric('Protector', 0), featureChoices: { primalOrder: ['Warden'] } })).toEqual(['This character has no Primal Order to choose']);
  });
});

describe('a Circle of the Land Druid', () => {
  const druid = (level: number, land: string): CharacterChoices => {
    const spells = landSpellsAt(land, level);
    const extra = { alwaysPrepared: spells.filter((spell) => spell.level > 0).map((spell) => spell.name) };
    return {
      name: 'Fen',
      species: 'Human',
      background: 'Sage',
      classes: ['Druid'],
      level,
      abilityScores: { str: 10, dex: 14, con: 13, int: 12, wis: 15, cha: 8 },
      backgroundIncreases: { wis: 2, con: 1 },
      originFeat: 'Magic Initiate',
      skills: ['nature', 'perception'],
      improvements: asi(level, 'wis'),
      featureChoices: { landType: [land] },
      spells: [picksFor('Druid', level, [], extra)],
    };
  };

  it('reads the table, rows at Druid levels 3, 5, 7 and 9', () => {
    expect(landSpellsAt('Arid', 3).map((spell) => spell.name)).toEqual(['Blur', 'Burning Hands', 'Fire Bolt']);
    expect(landSpellsAt('Polar', 9).map((spell) => spell.name)).toEqual(['Fog Cloud', 'Hold Person', 'Ray of Frost', 'Sleet Storm', 'Ice Storm', 'Cone of Cold']);
    expect(landSpellsAt('Temperate', 5).map((spell) => spell.name)).toEqual(['Misty Step', 'Shocking Grasp', 'Sleep', 'Lightning Bolt']);
    expect(landSpellsAt('Tropical', 2)).toEqual([]);
  });

  it('has its land’s spells prepared by its level, its cantrip among the cantrips', () => {
    const sheet = build(druid(5, 'Arid'));
    expect(casting(sheet).cantrips).toContain('Fire Bolt');
    const prepared = casting(sheet).spells.filter((spell) => spell.prepared).map((spell) => spell.name);
    expect(prepared).toEqual(expect.arrayContaining(['Blur', 'Burning Hands', 'Fireball']));
    expect(prepared).not.toContain('Blight');
    // Wisdom 19 (+4) and Proficiency Bonus 3: Fire Bolt at +7, Fireball DC 15.
    expect(named(sheet, 'Fire Bolt')?.attack?.bonus).toBe(7);
    expect(named(sheet, 'Fireball')?.save?.dc).toBe(15);
    expect(build(druid(7, 'Arid')).spellcasting).toMatchObject({ spells: expect.arrayContaining([expect.objectContaining({ name: 'Blight', prepared: true })]) });
  });

  it('does not choose a land spell again among the prepared ones', () => {
    const choices = druid(5, 'Polar');
    const prepared = [...choices.spells![0].prepared!.slice(1), 'Hold Person'];
    expect(refusals({ ...choices, spells: [{ ...choices.spells![0], prepared }] })).toEqual(['Hold Person is always prepared by a feature, and is not chosen']);
  });
});

describe('a Warlock’s Mystic Arcanum', () => {
  const warlock = (level: number, arcanum?: string[]): CharacterChoices => {
    const picks = picksFor('Warlock', level);
    return {
      name: 'Mor',
      species: 'Human',
      background: 'Acolyte',
      classes: ['Warlock'],
      level,
      abilityScores: { str: 10, dex: 14, con: 13, int: 12, wis: 8, cha: 15 },
      backgroundIncreases: { cha: 2, int: 1 },
      originFeat: 'Magic Initiate',
      skills: ['arcana', 'deception'],
      improvements: asi(level, 'cha'),
      spells: [arcanum ? { ...picks, mysticArcanum: arcanum } : picks],
    };
  };

  it('comes at Warlock levels 11, 13, 15 and 17', () => {
    expect([10, 11, 13, 15, 17, 20].map((level) => mysticArcanumAt(level))).toEqual([[], [6], [6, 7], [6, 7, 8], [6, 7, 8, 9], [6, 7, 8, 9]]);
    expect(spellAllowance('Warlock', 13)!.mysticArcanum).toEqual([6, 7]);
    expect(spellAllowance('Wizard', 20)!.mysticArcanum).toEqual([]);
  });

  it('is chosen with the Warlock’s spells: one Warlock spell of each level', () => {
    expect(refusals(warlock(11, []))).toEqual(['Warlock chooses 1 Mystic Arcanum spells at level 11']);
    expect(refusals(warlock(11, ['Hold Monster']))).toEqual(['Mystic Arcanum at level 11 is one Warlock spell of each level: 6']);
    expect(refusals(warlock(11, ['Sunburst']))).toEqual(['Sunburst is not on the Warlock spell list']);
    expect(refusals(warlock(10, ['Circle of Death']))).toEqual(['Warlock has no Mystic Arcanum at level 10']);
  });

  it('is cast once a Long Rest without a slot, and never with one', () => {
    const sheet = build(warlock(11, ['Circle of Death']));
    expect(casting(sheet).grantedSpells).toEqual([{ name: 'Circle of Death', source: 'Mystic Arcanum', ability: 'Charisma', freeCasts: 1, noSlots: true }]);
    expect(named(sheet, 'Circle of Death')).toBeUndefined();
    // Charisma 19 (+4) at level 11: Proficiency Bonus 4, DC 16.
    expect(named(sheet, 'Circle of Death (Mystic Arcanum)')).toMatchObject({ save: { ability: 'con', dc: 16 }, freeCast: { resource: 'Circle of Death (Mystic Arcanum)' } });
    expect(resourcesOf(sheet).find((entry) => entry.name === 'Circle of Death (Mystic Arcanum)')).toMatchObject({ max: 1, used: 0, shortRest: 'none' });
  });
});
