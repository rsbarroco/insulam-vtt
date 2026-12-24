/**
 * Gaining a level: what a sheet keeps, what a level asks, and sheets the
 * builder did not make. That a level equals the character built at it is
 * levelUpProperty.test.ts.
 */
import { RULES_AS_WRITTEN } from '../../../utils/characterRules';
import type { ClassName } from '../advancement';
import { multiclassRefusal, planLevel } from '../levelUp';
import { firstLevel, gainLevel, type Sheet } from './helpers/levelling';

type Named = { name: string; description?: string };
const upTo = (classes: ClassName[], level: number, rules = RULES_AS_WRITTEN): Sheet => {
  let { sheet } = firstLevel(classes, rules);
  while ((sheet.level as number) < level) sheet = gainLevel(sheet, rules).sheet;
  return sheet;
};
const names = (sheet: Sheet) => (sheet.featuresAndTraits as Array<Named | string>).map((entry) => (typeof entry === 'string' ? entry : entry.name));
const question = (sheet: Sheet, id: string, answers: Record<string, string[]> = {}, rules = RULES_AS_WRITTEN) => {
  const planned = planLevel(sheet, rules, answers);
  if (!planned.ok) throw new Error(planned.reason);
  return planned.plan.questions.find((entry) => entry.id === id);
};

describe('the campaign’s limit on ability scores in a feat’s text', () => {
  const house = { ...RULES_AS_WRITTEN, abilityScoreCap22: true };
  const grappler = (sheet: Sheet) => (sheet.featuresAndTraits as Named[]).find((entry) => entry.name.startsWith('Grappler'))?.description;
  const withGrappler = (rules = RULES_AS_WRITTEN) => gainLevel(upTo(['Fighter'], 3, rules), rules, { given: { feat: ['Grappler'], 'feat:4': ['Grappler'] } }).sheet;

  it('is written on the sheet, and on one that has the printed text at its next level, unless the player rewrote it', () => {
    expect(grappler(withGrappler(house))).toContain('to a maximum of 22');
    const printed = withGrappler();
    expect(grappler(printed)).toContain('to a maximum of 20');
    expect(grappler(gainLevel(printed, house).sheet)).toContain('to a maximum of 22');
    const own = { ...printed, featuresAndTraits: (printed.featuresAndTraits as Named[]).map((entry) => (entry.name.startsWith('Grappler') ? { ...entry, description: 'Mine: 20.' } : entry)) };
    expect(grappler(gainLevel(own, house).sheet)).toBe('Mine: 20.');
  });
});

describe('what the player has', () => {
  let before: Sheet;
  let after: Sheet;
  beforeAll(() => {
    const sheet = upTo(['Wizard'], 4);
    const casting = sheet.spellcasting as Record<string, unknown>;
    const slots = casting.slots as Record<string, { total: number; expended: number }>;
    before = {
      ...sheet,
      hp: { ...(sheet.hp as object), maximum: (sheet.hp as { maximum: number }).maximum + 5, current: 7, temporary: 3 },
      hitDice: (sheet.hitDice as object[]).map((pool) => ({ ...pool, remaining: 1 })),
      armorClass: 19,
      savingThrows: { ...(sheet.savingThrows as Record<string, object>), wisdom: { proficient: true, bonus: 9 } },
      skills: { ...(sheet.skills as object), arcana: { proficient: true, expertise: false, bonus: 11 } },
      inventory: [{ name: 'Cloak of Many Pockets', quantity: 1, equipped: true }],
      currency: { gp: 321 },
      notes: 'The baron lies.',
      backstory: 'Raised by owls.',
      featureUses: { arcaneRecovery: 1 },
      featuresAndTraits: [
        { name: 'Owl Friend', description: 'Homebrew.' },
        ...(sheet.featuresAndTraits as Named[]).map((entry) => (entry.name.startsWith('Arcane Recovery') ? { ...entry, description: 'My own words.' } : entry)),
      ],
      attacks: [
        { name: 'Quarterstaff', attackBonus: 6, damageRoll: '1d6+3', damageType: 'Bludgeoning' },
        { name: 'Moon Whip', attackBonus: 5, damageRoll: '1d8', damageType: 'Radiant' },
      ],
      spellcasting: {
        ...casting,
        spellSaveDC: (casting.spellSaveDC as number) + 1,
        slots: { ...slots, '1': { ...slots['1'], expended: 3 }, '2': { ...slots['2'], expended: 1 } },
        spells: [...(casting.spells as object[]), { name: 'Owlstorm', level: 1, prepared: true, description: 'Homebrew.' }],
      },
    };
    after = gainLevel(before, RULES_AS_WRITTEN).sheet;
  });

  it('keeps what is spent and what is current', () => {
    expect(after.hp).toMatchObject({ current: 7, temporary: 3 });
    expect(after.featureUses).toEqual({ arcaneRecovery: 1 });
    const slots = (after.spellcasting as { slots: Record<string, object> }).slots;
    expect(slots['1']).toEqual({ total: 4, expended: 3 });
    expect(slots['2']).toEqual({ total: 3, expended: 1 });
    expect(slots['3']).toEqual({ total: 2, expended: 0 });
    // One new Hit Die, not spent.
    expect(after.hitDice).toEqual([expect.objectContaining({ die: 'd6', maximum: 5, remaining: 2 })]);
  });

  it('raises a number the player changed by what the level gives', () => {
    const maximum = (sheet: Sheet) => (sheet.hp as { maximum: number }).maximum;
    // A d6's average and Constitution 13.
    expect(maximum(after)).toBe(maximum(before) + 4 + 1);
    expect(after.armorClass).toBe(19);
    expect(after.proficiencyBonus).toBe(3);
    expect((after.savingThrows as Record<string, object>).wisdom).toEqual({ proficient: true, bonus: 10 });
    expect((after.skills as Record<string, object>).arcana).toMatchObject({ bonus: 12 });
    const dc = (sheet: Sheet) => (sheet.spellcasting as { spellSaveDC: number }).spellSaveDC;
    expect(dc(after)).toBe(dc(before) + 1);
  });

  it('leaves the player’s own entries and texts', () => {
    for (const key of ['inventory', 'currency', 'notes', 'backstory'] as const) expect(after[key]).toEqual(before[key]);
    expect((after.featuresAndTraits as Named[])[0]).toEqual({ name: 'Owl Friend', description: 'Homebrew.' });
    expect((after.featuresAndTraits as Named[]).find((entry) => entry.name.startsWith('Arcane Recovery'))?.description).toBe('My own words.');
    expect((after.spellcasting as { spells: Named[] }).spells).toContainEqual({ name: 'Owlstorm', level: 1, prepared: true, description: 'Homebrew.' });
  });

  it('raises the attacks of the document’s weapons and names the others', () => {
    const { plan } = gainLevel(before, RULES_AS_WRITTEN);
    expect(after.attacks).toEqual([
      expect.objectContaining({ name: 'Quarterstaff', attackBonus: 7, damageRoll: '1d6+3' }),
      { name: 'Moon Whip', attackBonus: 5, damageRoll: '1d8', damageType: 'Radiant' },
    ]);
    expect(plan.notes.join(' ')).toContain('Moon Whip');
  });

  it('is not changed itself', () => {
    expect(before.level).toBe(4);
  });
});

describe('what a level asks', () => {
  it('gives a Wizard two spells for the spellbook, and prepares only from it', () => {
    const wizard = upTo(['Wizard'], 2);
    const book = question(wizard, 'spellbook:Wizard')!;
    expect(book).toMatchObject({ min: 2, max: 2 });
    const pick = book.options.find((option) => option.hint?.startsWith('Level 2'))!.value;
    const prepared = question(wizard, 'prepared:Wizard', { 'spellbook:Wizard': [pick] })!;
    expect(prepared.options.map((option) => option.value)).toContain(pick);
    expect(question(wizard, 'prepared:Wizard')!.options.map((option) => option.value)).not.toContain(pick);
  });

  it('raises the Hit Points of every level when Constitution goes up', () => {
    const fighter = upTo(['Fighter'], 3);
    const con = gainLevel(fighter, RULES_AS_WRITTEN, { given: { feat: ['Ability Score Improvement'], featPoints: ['con', 'con'] } }).sheet;
    // 13 to 15 is 1 more on each of 4 levels, and the d10's average with it.
    expect((con.hp as { maximum: number }).maximum).toBe((fighter.hp as { maximum: number }).maximum + 6 + 1 + 4);
  });

  it('rolls the larger Hit Die once in gestalt, when the level is saved', () => {
    const { sheet } = firstLevel(['Barbarian', 'Wizard']);
    const asked: number[] = [];
    const answers = gainLevel(sheet, undefined, { given: { hitPoints: ['roll'] } }).answers;
    const preview = planLevel(sheet, { ...RULES_AS_WRITTEN, gestalt: true }, answers);
    expect(preview.ok && preview.plan.changes.find((change) => change.label === 'Hit Point maximum')?.to).toMatch(/ to /);
    const saved = planLevel(sheet, { ...RULES_AS_WRITTEN, gestalt: true }, answers, (sides) => (asked.push(sides), 11));
    expect(asked).toEqual([12]);
    expect(saved.ok && saved.plan.rolled).toEqual({ die: 12, result: 11 });
    const con = Math.floor(((sheet.stats as Record<string, { score: number }>).constitution.score - 10) / 2);
    expect(saved.ok && (saved.plan.sheet!.hp as { maximum: number }).maximum).toBe((sheet.hp as { maximum: number }).maximum + 11 + con);
  });

  it('lets a Sorcerer replace a cantrip, a spell and a Metamagic option', () => {
    const sorcerer = upTo(['Sorcerer'], 4);
    const ids = planLevel(sorcerer, RULES_AS_WRITTEN, {});
    if (!ids.ok) throw new Error(ids.reason);
    expect(ids.plan.questions.map((entry) => entry.id)).toEqual(expect.arrayContaining(['swapOut:metamagic', 'swapOut:cantrip:Sorcerer', 'swapOut:prepared:Sorcerer']));
    const out = question(sorcerer, 'swapOut:prepared:Sorcerer')!.options[0].value;
    const { sheet } = gainLevel(sorcerer, RULES_AS_WRITTEN, { given: { 'swapOut:prepared:Sorcerer': [out] } });
    expect((sheet.spellcasting as { spells: Named[] }).spells.map((spell) => spell.name)).not.toContain(out);
  });

  it('says what is still open and gives no sheet until it is answered', () => {
    const planned = planLevel(upTo(['Fighter'], 3), RULES_AS_WRITTEN, {});
    expect(planned.ok && planned.plan.open).toEqual(expect.arrayContaining(['Hit Points', 'Feat']));
    expect(planned.ok && planned.plan.sheet).toBeNull();
  });

  it('stops at level 20', () => {
    expect(planLevel({ class: 'Fighter', level: 20 }, RULES_AS_WRITTEN, {})).toMatchObject({ ok: false });
  });
});

describe('another class', () => {
  it('asks 13 in the primary abilities of both', () => {
    const scores = { str: 13, dex: 10, con: 10, int: 12, wis: 13, cha: 13 };
    expect(multiclassRefusal('Paladin', ['Fighter'], scores)).toBeNull();
    expect(multiclassRefusal('Wizard', ['Fighter'], scores)).toBe('Needs Intelligence 13 for Wizard');
    expect(multiclassRefusal('Cleric', ['Rogue'], scores)).toBe('Needs Dexterity 13 for Rogue');
    expect(multiclassRefusal('Monk', ['Fighter'], scores)).toBe('Needs Dexterity 13 for Monk');
  });

  it('starts it at its level 1 with the proficiencies multiclassing gives, and counts slots by the shared table', () => {
    const paladin = upTo(['Paladin'], 3);
    const { sheet, plan } = gainLevel(paladin, RULES_AS_WRITTEN, { given: { 'class:0': ['Sorcerer'] } });
    expect(sheet.class).toBe('Paladin / Sorcerer');
    expect(sheet.level).toBe(4);
    expect(names(sheet)).toEqual(expect.arrayContaining(['Innate Sorcery (Sorcerer 1)', 'Lay On Hands (Paladin 1)']));
    // Half of 3, rounded up, and 1: caster level 3.
    const slots = (sheet.spellcasting as { slots: Record<string, { total: number }> }).slots;
    expect([slots['1'].total, slots['2'].total]).toEqual([4, 2]);
    expect(sheet.hitDice).toEqual([expect.objectContaining({ die: 'd10', maximum: 3 }), expect.objectContaining({ die: 'd6', maximum: 1, remaining: 1 })]);
    // No feat: that is a class's level 4, not the character's.
    expect(plan.questions.some((entry) => entry.id.startsWith('feat'))).toBe(false);
    // And it goes on from there.
    expect(gainLevel(sheet, RULES_AS_WRITTEN, { given: { 'class:0': ['Sorcerer'] } }).sheet).toMatchObject({ level: 5, class: 'Paladin / Sorcerer' });
  });

  it('is not offered for the class of the other gestalt track', () => {
    const { sheet } = firstLevel(['Fighter', 'Wizard']);
    const options = question(sheet, 'class:0', {}, { ...RULES_AS_WRITTEN, gestalt: true })!.options.map((option) => option.value);
    expect(options[0]).toBe('Fighter');
    expect(options).not.toContain('Wizard');
  });
});

describe('a sheet the builder did not make', () => {
  const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((name) => [name, { score: 14, modifier: 2 }]));
  const written: Sheet = {
    name: 'Old Hand', class: 'Fighter', level: 4, race: 'Tiefling of the North', stats, proficiencyBonus: 2,
    hp: { maximum: 40, current: 12, temporary: 0 },
    hitDice: [{ total: '4d10', remaining: 2 }],
    featuresAndTraits: ['Second Wind', 'Action Surge', { name: 'Improved Critical', description: '19 or 20' }, 'Scar of the Old War'],
    attacks: [{ name: 'Longsword', attackBonus: 4, damageRoll: '1d8+2', damageType: 'Slashing' }],
  };

  it('gains the level, asks what it cannot tell and overwrites nothing', () => {
    const { sheet, plan } = gainLevel(written, RULES_AS_WRITTEN);
    expect(sheet).toMatchObject({ level: 5, proficiencyBonus: 3, race: 'Tiefling of the North', hp: { maximum: 40 + 6 + 2, current: 12 } });
    expect(sheet.hitDice).toEqual([expect.objectContaining({ total: '5d10', remaining: 3 })]);
    expect(names(sheet)).toEqual(expect.arrayContaining(['Second Wind', 'Scar of the Old War', 'Extra Attack (Fighter 5)', 'Improved Critical']));
    expect((sheet.featuresAndTraits as Named[]).find((entry) => entry.name === 'Improved Critical')?.description).toBe('19 or 20');
    expect(sheet.attacks).toEqual([expect.objectContaining({ attackBonus: 5, damageRoll: '1d8+2' })]);
    expect(plan.notes.join(' ')).toContain('Tiefling of the North');
    // What the sheet does not name is offered, not added.
    const missing = question(written, 'missingFeatures')!;
    expect(missing.min).toBe(0);
    expect(missing.options.map((option) => option.label)).toContain('Weapon Mastery');
    expect(names(sheet).some((name) => name.startsWith('Weapon Mastery'))).toBe(false);
  });

  it('asks how the levels of two classes are divided, once', () => {
    const two: Sheet = { ...written, class: 'Fighter / Rogue', level: 5, featuresAndTraits: [] };
    const ways = question(two, 'ways')!;
    expect(ways.options.length).toBeGreaterThan(1);
    const { sheet } = gainLevel(two, RULES_AS_WRITTEN, { given: { ways: [ways.options[0].value] } });
    expect(sheet.level).toBe(6);
    expect(question(sheet, 'ways')).toBeUndefined();
  });

  it('refuses a class the document does not have, and says so', () => {
    const planned = planLevel({ ...written, class: 'Blood Hunter' }, RULES_AS_WRITTEN, {});
    expect(planned).toMatchObject({ ok: false, reason: expect.stringContaining('Blood Hunter') });
  });

  it('goes on after the class or level was changed by hand', () => {
    const { sheet } = firstLevel(['Fighter'], RULES_AS_WRITTEN);
    expect(gainLevel({ ...sheet, level: 5 }, RULES_AS_WRITTEN).sheet.level).toBe(6);
  });
});
