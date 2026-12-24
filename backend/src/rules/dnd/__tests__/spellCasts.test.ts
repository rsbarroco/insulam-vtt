import { AFTER_HIT_EFFECTS, CAST_EFFECTS, castEffectOf, FAILED_SAVE_EFFECTS, imageHit, resistancesOf } from '../castEffects';
import { CASTS, castProfileOf, castsAsRitual, castTargets, dispelDC, durationRounds, healAmount, lastsText, restoreDice, shareOut, takesLonger } from '../spellCasts';
import { checkModeWithSpells, saveWithSpells, spellDefences, spellEffectsOn, spellSpeed, wardedBySpell, type LastingSpell } from '../spellEffects';
import { actionFromSpell, findSpell, type Spell } from '../spells';

const spell = (id: string): Spell => {
  const found = findSpell(id);
  if (!found) throw new Error(`${id} is not in the catalogue`);
  return found;
};
const text = (id: string) => spell(id).description.join(' ');
const on = (id: string, detail?: string): LastingSpell[] => [{ spell: spell(id).name, id, casterId: 'c', ...(detail ? { detail } : {}) }];

describe('the spells combat.cast casts', () => {
  it('are in the catalogue, and an effect has its row', () => {
    for (const [id, profile] of Object.entries(CASTS)) {
      expect(findSpell(id)).not.toBeNull();
      if (profile.kind === 'effect') expect(castEffectOf(id, profile.choice?.options[0])).toBeDefined();
    }
    for (const id of Object.keys(CAST_EFFECTS)) expect(CASTS[id]?.kind === 'effect' || CASTS[id]?.kind === 'restore' || FAILED_SAVE_EFFECTS.has(id) || AFTER_HIT_EFFECTS.has(id)).toBe(true);
  });

  it('each says in its text what its row does', () => {
    for (const [id, row] of Object.entries(CAST_EFFECTS)) {
      if (row.resist && row.resist !== 'detail') expect(text(id)).toMatch(/Resistance/);
      if (row.immune) expect(text(id)).toMatch(/Immunity/);
      if (row.saves?.mode === 'advantage' || row.checks?.mode === 'advantage') expect(text(id)).toMatch(/Advantage/);
      for (const condition of [...(row.conditions ?? []), ...(row.wards?.conditions ?? [])]) expect(text(id)).toContain(condition);
      if (row.regains) expect(text(id)).toContain('regains 1 Hit Point');
    }
  });

  it('one more target a slot level where the text says so', () => {
    for (const [id, profile] of Object.entries(CASTS)) {
      if (profile.perSlotLevel) expect(spell(id).higherLevels).toMatch(/one additional creature|target one/i);
    }
    expect(castTargets(spell('invisibility'), castProfileOf(spell('invisibility')), 4)).toBe(3);
    expect(castTargets(spell('stoneskin'), castProfileOf(spell('stoneskin')), 9)).toBe(1);
  });
});

describe('how long a spell lasts', () => {
  it('is read off its Duration, in rounds', () => {
    expect(durationRounds(spell('misty-step'), 2)).toBe(0);
    expect(durationRounds(spell('stoneskin'), 4)).toBe(600);
    expect(durationRounds(spell('mage-hand'), 0)).toBe(10);
    expect(durationRounds(spell('continual-flame'), 2)).toBeNull();
  });

  it('Hex lasts longer with a higher slot', () => {
    expect([1, 2, 3, 5].map((level) => lastsText(durationRounds(spell('hex'), level)))).toEqual(['for 1 hour', 'for 4 hours', 'for 8 hours', 'for 1 day']);
  });

  it('knows a Ritual and a long casting', () => {
    expect(castsAsRitual(spell('detect-magic'))).toBe(true);
    expect(castsAsRitual(spell('bless'))).toBe(false);
    expect(takesLonger(spell('raise-dead').castingTime)).toBe(true);
    expect(takesLonger(spell('healing-word').castingTime)).toBe(false);
  });
});

describe('the numbers of the healing and dispelling spells', () => {
  it('Heal, Mass Heal, Regenerate and the mass cures', () => {
    expect([6, 9].map(healAmount)).toEqual([70, 100]);
    expect(shareOut(700, [500, 300, 10])).toEqual([500, 200, 0]);
    expect(restoreDice('regenerate', 7, 4)).toEqual({ count: 4, sides: 8, bonus: 15 });
    expect(restoreDice('mass-cure-wounds', 6, 4)).toEqual({ count: 6, sides: 8, bonus: 4 });
    expect(restoreDice('mass-healing-word', 3, 4)).toEqual({ count: 2, sides: 4, bonus: 4 });
  });

  it('Dispel Magic: no check at level 3 or at the slot’s level, DC 10 + the level above it', () => {
    expect(dispelDC(3, 3)).toBeNull();
    expect(dispelDC(5, 5)).toBeNull();
    expect(dispelDC(5, 4)).toBe(15);
  });
});

describe('what an effect changes', () => {
  it('resistances: Stoneskin, Protection from Energy by its choice, Mind Blank’s Immunity', () => {
    expect(spellDefences(on('stoneskin')).resistances).toEqual(['bludgeoning', 'piercing', 'slashing']);
    expect(resistancesOf('protection-from-energy', 'Fire')).toEqual(['fire']);
    expect(resistancesOf('fire-shield', 'Warm shield')).toEqual(['cold']);
    expect(spellDefences(on('mind-blank')).immunities).toEqual(['psychic']);
  });

  it('saves and checks: Beacon of Hope on Wisdom alone, Enhance Ability by its choice', () => {
    const hope = spellEffectsOn('t', [], on('beacon-of-hope'));
    expect(saveWithSpells(hope, 'wis').advantage).toBe(true);
    expect(saveWithSpells(hope, 'dex').advantage).toBe(false);
    const strong = spellEffectsOn('t', [], on('enhance-ability', 'Strength'));
    expect(checkModeWithSpells(strong, 'str').join()).toContain('Advantage');
    expect(checkModeWithSpells(strong, 'dex')).toEqual([]);
  });

  it('conditions kept away: Protection from Evil and Good only from its creature types', () => {
    expect(wardedBySpell(on('protection-from-evil-and-good'), 'Charmed', { spell: false, creatureType: 'Medium Fiend' })).toContain('Protection from Evil and Good');
    expect(wardedBySpell(on('protection-from-evil-and-good'), 'Charmed', { spell: false, creatureType: 'Medium Humanoid' })).toBeNull();
  });

  it('Speed: Longstrider adds 10 feet', () => {
    expect(spellSpeed(30, 't', [], on('longstrider')).speed).toBe(40);
  });

  it('Mirror Image: any d6 of 3 or higher', () => {
    const roll = (dice: number[]) => () => dice.shift()!;
    expect(imageHit(3, roll([1, 2, 3]))).toEqual({ hit: true, dice: [1, 2, 3] });
    expect(imageHit(2, roll([1, 2])).hit).toBe(false);
  });
});

describe('the menu', () => {
  const caster = { spellAttackBonus: 6, spellSaveDC: 14, level: 5, abilityModifier: 4 } as Parameters<typeof actionFromSpell>[1];
  it('lists a spell with no roll as a cast, with what it chooses', () => {
    expect(actionFromSpell(spell('invisibility'), caster, 3)?.cast).toMatchObject({ kind: 'effect', maxTargets: 2 });
    expect(actionFromSpell(spell('light'), caster)?.cast).toEqual({ kind: 'text', maxTargets: 0 });
  });
  it('leaves a smite to the hit, and a Reaction to its trigger', () => {
    for (const id of ['searing-smite', 'ensnaring-strike', 'shield', 'feather-fall']) {
      const action = actionFromSpell(spell(id), caster);
      expect(action?.cast).toBeUndefined();
      expect(action?.save).toBeUndefined();
    }
  });
});
