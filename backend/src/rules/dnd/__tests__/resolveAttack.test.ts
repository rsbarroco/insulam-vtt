import { resolveAttack, withExtraDamage, withReaction, type AttackRequest, type Combatant } from '../resolveAttack';
import type { CombatAction } from '../actions';
import type { RollDie } from '../d20';

const dice = (...values: number[]): RollDie => {
  let next = 0;
  return () => values[next++];
};

const creature = (name: string, x: number, over: Partial<Combatant> = {}): Combatant => ({
  name,
  standing: { cell: { x, y: 2 }, size: { width: 1, height: 1 } },
  armorClass: 14,
  hp: { current: 20, max: 20, temp: 0 },
  conditions: [],
  ...over,
});

const sword: CombatAction = {
  name: 'Longsword',
  cost: 'action',
  source: 'sheet',
  attack: { kind: 'melee', bonus: 5, reachFeet: 5, damage: [{ roll: { count: 1, sides: 8, bonus: 3 }, type: 'slashing' }] },
};
const bow: CombatAction = {
  name: 'Longbow',
  cost: 'action',
  source: 'sheet',
  attack: { kind: 'ranged', bonus: 6, rangeFeet: { normal: 30, long: 60 }, damage: [{ roll: { count: 1, sides: 8, bonus: 4 }, type: 'piercing' }] },
};

const request = (over: Partial<AttackRequest> = {}): AttackRequest => ({
  attacker: creature('Knight', 2),
  target: creature('Ogre', 3),
  action: sword,
  board: { heights: null, feetPerSquare: 5, diagonalRule: 'flat', others: [] },
  ...over,
});

const ok = (result: ReturnType<typeof resolveAttack>) => {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
};
const refusal = (result: ReturnType<typeof resolveAttack>) => {
  if (result.ok) throw new Error('expected a refusal');
  return result.reason;
};

describe('a hit', () => {
  it('rolls the damage and takes it from the target', () => {
    const result = ok(resolveAttack(request(), dice(12, 6)));

    expect(result.outcome.hit).toBe(true);
    expect(result.dealt).toBe(9);
    expect(result.hp).toEqual({ current: 11, max: 20, temp: 0 });
    expect(result.summary).toBe('Longsword vs Ogre (AC 14): hit, 9 slashing damage');
  });

  it('rolls the dice twice on a 20', () => {
    const result = ok(resolveAttack(request(), dice(20, 6, 5)));

    expect(result.outcome.critical).toBe(true);
    expect(result.dealt).toBe(14);
    expect(result.summary).toContain('critical hit');
  });

  it('halves damage the target resists', () => {
    const target = creature('Ogre', 3, { defences: { resistances: ['slashing'] } });
    expect(ok(resolveAttack(request({ target }), dice(12, 6))).dealt).toBe(4);
  });

  it('says when the target drops, and when it is killed outright', () => {
    const weak = creature('Goblin', 3, { hp: { current: 5, max: 7, temp: 0 } });
    const dropped = ok(resolveAttack(request({ target: weak }), dice(12, 4)));
    expect(dropped.hp?.current).toBe(0);
    expect(dropped.summary).toBe('Longsword vs Goblin (AC 14): hit, 7 slashing damage; Goblin drops to 0 hit points');

    const frail = creature('Rat', 3, { hp: { current: 1, max: 2, temp: 0 } });
    expect(ok(resolveAttack(request({ target: frail }), dice(12, 8))).summary).toContain('killed outright');
  });

  it('reports the damage of a target that tracks no hit points, and changes nothing', () => {
    const result = ok(resolveAttack(request({ target: creature('Door', 3, { hp: null }) }), dice(12, 6)));
    expect(result.dealt).toBe(9);
    expect(result.hp).toBeNull();
  });
});

describe('a miss', () => {
  it('rolls no damage and leaves the target alone', () => {
    const result = ok(resolveAttack(request(), dice(3)));

    expect(result.outcome.hit).toBe(false);
    expect(result.damage).toEqual([]);
    expect(result.hp).toEqual({ current: 20, max: 20, temp: 0 });
    expect(result.summary).toBe('Longsword vs Ogre (AC 14): miss with 8 (d20 3 + 5)');
  });
});

describe('reach and range', () => {
  it('refuses a melee attack on a target out of reach', () => {
    expect(refusal(resolveAttack(request({ target: creature('Ogre', 5) }), dice()))).toBe('Ogre is 15 ft away, beyond the reach of 5 ft');
  });

  it('throws a Thrown weapon past its reach, as a ranged attack', () => {
    const javelin: CombatAction = { ...sword, name: 'Javelin', attack: { ...sword.attack!, rangeFeet: { normal: 30, long: 120 } } };
    const at = (square: number, over: Partial<AttackRequest> = {}) => request({ action: javelin, target: creature('Ogre', square), ...over });

    expect(ok(resolveAttack(at(3), dice(12, 6))).reasons).toEqual([]);
    expect(ok(resolveAttack(at(8), dice(12, 6))).reasons).toEqual([]);
    expect(ok(resolveAttack(at(10), dice(12, 12, 6))).reasons).toEqual(['Disadvantage: the target is at long range']);
    expect(refusal(resolveAttack(at(30), dice()))).toContain('beyond the range of 120 ft');
    // In hand it is a melee attack, which an enemy at one's side does not hinder.
    expect(ok(resolveAttack(at(3, { crowdedBy: 'Goblin' }), dice(12, 6))).reasons).toEqual([]);
    expect(ok(resolveAttack(at(8, { crowdedBy: 'Goblin' }), dice(12, 12, 6))).reasons).toEqual(['Disadvantage: Goblin is within 5 feet']);
  });

  it('refuses a ranged attack past the long range', () => {
    const far = request({ action: bow, attacker: creature('Archer', 0), target: creature('Ogre', 14) });
    expect(refusal(resolveAttack(far, dice()))).toContain('beyond the range of 60 ft');
  });

  it('gives Disadvantage at long range', () => {
    const long = request({ action: bow, attacker: creature('Archer', 0), target: creature('Ogre', 9) });
    const result = ok(resolveAttack(long, dice(17, 2)));

    expect(result.outcome.roll.mode).toBe('disadvantage');
    expect(result.reasons).toContain('Disadvantage: the target is at long range');
    expect(result.outcome.hit).toBe(false);
  });
});

describe('cover', () => {
  // A wall one step tall next to the target: half cover.
  const heights = { cols: 12, rows: 5, heights: new Array<number>(60).fill(0) };
  heights.heights[2 * 12 + 8] = 1;
  const behindWall = request({
    action: bow,
    attacker: creature('Archer', 2),
    target: creature('Ogre', 9),
    board: { heights, feetPerSquare: 5, diagonalRule: 'flat', others: [] },
  });

  it('adds to the Armor Class', () => {
    const result = ok(resolveAttack(behindWall, dice(9, 3, 3)));
    expect(result.cover).toBe('half');
    expect(result.outcome.armorClass).toBe(16);
    // 9 + 6 = 15: a hit on AC 14, a miss behind half cover.
    expect(result.outcome.hit).toBe(false);
  });

  it('refuses a target behind total cover', () => {
    const tall = { ...heights, heights: [...heights.heights] };
    tall.heights[2 * 12 + 8] = 9;
    const hidden = { ...behindWall, board: { ...behindWall.board, heights: tall } };
    expect(refusal(resolveAttack(hidden, dice()))).toBe('Ogre is behind total cover (raised ground)');
  });
});

describe('conditions', () => {
  it('gives Advantage against a Prone target up close, and a Critical Hit on a Paralyzed one', () => {
    const prone = ok(resolveAttack(request({ target: creature('Ogre', 3, { conditions: ['Prone'] }) }), dice(2, 15, 4)));
    expect(prone.outcome.roll.mode).toBe('advantage');
    expect(prone.outcome.hit).toBe(true);

    const helpless = ok(resolveAttack(request({ target: creature('Ogre', 3, { conditions: ['Paralyzed'] }) }), dice(10, 10, 4, 4)));
    expect(helpless.outcome.critical).toBe(true);
  });

  it('takes Exhaustion from the roll', () => {
    const tired = ok(resolveAttack(request({ attacker: creature('Knight', 2, { exhaustion: 2 }) }), dice(12)));
    // 12 + 5 - 4 = 13, a miss on AC 14.
    expect(tired.outcome.roll.total).toBe(13);
    expect(tired.outcome.hit).toBe(false);
  });

  it('refuses an Incapacitated attacker', () => {
    const stunned = request({ attacker: creature('Knight', 2, { conditions: ['Stunned'] }) });
    expect(refusal(resolveAttack(stunned, dice()))).toBe('Knight is Incapacitated and cannot attack');
  });

  it('lets the table grant Advantage, which a Disadvantage cancels', () => {
    expect(ok(resolveAttack(request({ mode: 'advantage' }), dice(2, 15, 4))).outcome.roll.mode).toBe('advantage');
    const poisoned = request({ mode: 'advantage', attacker: creature('Knight', 2, { conditions: ['Poisoned'] }) });
    expect(ok(resolveAttack(poisoned, dice(12, 4))).outcome.roll.mode).toBe('normal');
  });
});

describe('what cannot be resolved', () => {
  it('refuses an action with no attack roll', () => {
    const text: CombatAction = { name: 'Multiattack', cost: 'action', source: 'statBlock', text: 'Two attacks.' };
    expect(refusal(resolveAttack(request({ action: text }), dice()))).toBe('Multiattack has no attack roll the VTT can make');
  });

  it('refuses a target with no Armor Class', () => {
    expect(refusal(resolveAttack(request({ target: creature('Crate', 3, { armorClass: null }) }), dice()))).toBe('Crate has no Armor Class to roll against');
  });
});

describe('a Heavy weapon', () => {
  const maul: CombatAction = { ...sword, name: 'Maul', attack: { ...sword.attack!, heavy: true } };
  const heavyBow: CombatAction = { ...bow, name: 'Longbow', attack: { ...bow.attack!, heavy: true } };

  it('has Disadvantage in the hands of a creature under Strength 13', () => {
    const result = ok(resolveAttack(request({ action: maul, attacker: creature('Kid', 2, { scores: { str: 12, dex: 16 } }) }), dice(18, 3, 4)));
    expect(result.reasons).toEqual(['Disadvantage: a Heavy weapon wants Strength 13']);
    expect(result.outcome.roll.dice).toEqual([18, 3]);
  });

  it('asks Dexterity for a ranged one', () => {
    const result = ok(resolveAttack(request({ action: heavyBow, target: creature('Ogre', 6), attacker: creature('Kid', 2, { scores: { str: 18, dex: 10 } }) }), dice(18, 3)));
    expect(result.reasons).toEqual(['Disadvantage: a Heavy weapon wants Dexterity 13']);
  });

  it('is rolled as usual with 13 or more, or when no sheet gives the scores', () => {
    expect(ok(resolveAttack(request({ action: maul, attacker: creature('Knight', 2, { scores: { str: 13, dex: 8 } }) }), dice(12, 3))).reasons).toEqual([]);
    expect(ok(resolveAttack(request({ action: maul }), dice(12, 3))).reasons).toEqual([]);
  });
});

describe('damage a feature adds', () => {
  const sneak = { label: 'Sneak Attack (2d6)', damage: { roll: { count: 2, sides: 6, bonus: 0 }, type: 'slashing' as const } };

  it('is asked with the roll’s mode and rolled on a hit, doubled on a Critical Hit', () => {
    const modes: string[] = [];
    const hit = ok(resolveAttack(request({ mode: 'advantage', bonusDamage: (mode) => (modes.push(mode), sneak) }), dice(3, 12, 6, 2, 3)));
    expect(modes).toEqual(['advantage']);
    expect(hit.bonuses).toEqual(['Sneak Attack (2d6)']);
    expect(hit.dealt).toBe(14);

    const critical = ok(resolveAttack(request({ bonusDamage: () => sneak }), dice(20, 6, 5, 1, 1, 1, 1)));
    expect(critical.dealt).toBe(18);
  });

  it('is nothing on a miss, or when the feature gives none', () => {
    expect(ok(resolveAttack(request({ bonusDamage: () => sneak }), dice(2))).bonuses).toEqual([]);
    expect(ok(resolveAttack(request({ bonusDamage: () => null }), dice(12, 6))).dealt).toBe(9);
  });
});

describe('the feats that change the damage', () => {
  it('Savage Attacker keeps the better of two damage rolls', () => {
    const result = ok(resolveAttack(request({ savage: true }), dice(12, 2, 7)));
    expect(result.dealt).toBe(10);
    expect(result.bonuses).toEqual(['Savage Attacker']);
  });

  it('Great Weapon Fighting counts a 1 or 2 as a 3', () => {
    expect(ok(resolveAttack(request({ greatWeapon: true }), dice(12, 1))).dealt).toBe(6);
  });
});


describe('a reaction that halves the damage', () => {
  it('halves a hit, rounding down, and says so', () => {
    const hit = ok(resolveAttack(request(), dice(12, 6)));
    const dodged = withReaction(hit, creature('Ogre', 3), 'Longsword', { kind: 'halve', label: 'Uncanny Dodge' });
    expect(dodged.dealt).toBe(4);
    expect(dodged.hp?.current).toBe(16);
    expect(dodged.halvedBy).toBe('Uncanny Dodge');
    expect(dodged.summary).toBe('Longsword vs Ogre (AC 14): hit, 4 slashing damage (halved by Uncanny Dodge)');
  });

  it('leaves a miss as it is', () => {
    const miss = ok(resolveAttack(request(), dice(2)));
    expect(withReaction(miss, creature('Ogre', 3), 'Longsword', { kind: 'halve', label: 'Uncanny Dodge' })).toBe(miss);
  });
});

describe('damage a spell adds on a hit', () => {
  it('adds the dice, doubled on a Critical Hit, and names it', () => {
    const smite = { label: 'Divine Smite (level 1)', damage: { roll: { count: 2, sides: 8 }, type: 'radiant' as const } };
    const hit = ok(resolveAttack(request({ hitDamage: [smite] }), dice(12, 6, 3, 4)));
    expect(hit.dealt).toBe(16);
    expect(hit.bonuses).toEqual(['Divine Smite (level 1)']);
    const crit = ok(resolveAttack(request({ hitDamage: [smite] }), dice(20, 1, 1, 1, 1, 1, 1)));
    // 2d8 + 3 for the sword, 4d8 for the smite.
    expect(crit.dealt).toBe(9);
  });
});

describe('a reaction that takes damage off a hit', () => {
  const deflect = { kind: 'reduce' as const, reduction: { label: 'Deflect Attacks', roll: { count: 1, sides: 10, bonus: 5 }, types: ['bludgeoning', 'piercing', 'slashing'] as const } };
  const reduce = { ...deflect, reduction: { ...deflect.reduction, types: [...deflect.reduction.types] } };

  it('takes the roll off a hit of a type it answers, to no less than 0', () => {
    // 6 + 3 = 9 slashing; 2 + 5 = 7 off.
    const hit = withReaction(ok(resolveAttack(request(), dice(12, 6))), creature('Ogre', 3), 'Longsword', reduce, dice(2));
    expect(hit.dealt).toBe(2);
    expect(hit.reducedBy).toEqual({ label: 'Deflect Attacks', amount: 7 });
    expect(hit.summary).toBe('Longsword vs Ogre (AC 14): hit, 2 slashing damage (7 taken off by Deflect Attacks)');
    const all = withReaction(ok(resolveAttack(request(), dice(12, 1))), creature('Ogre', 3), 'Longsword', reduce, dice(10));
    expect(all.dealt).toBe(0);
    expect(all.hp?.current).toBe(20);
  });

  it('does nothing against a type it does not answer', () => {
    const fire: typeof sword = { ...sword, attack: { ...sword.attack!, damage: [{ roll: { count: 1, sides: 8, bonus: 3 }, type: 'fire' }] } };
    const hit = withReaction(ok(resolveAttack(request({ action: fire }), dice(12, 6))), creature('Ogre', 3), 'Longsword', reduce, dice(2));
    expect(hit.dealt).toBe(9);
    expect(hit.reducedBy).toBeUndefined();
  });
});

describe('a roll that forgoes its Advantage', () => {
  it('rolls one d20 where it had Advantage, and says why', () => {
    const result = ok(resolveAttack(request({ mode: 'advantage', forgoAdvantage: 'Brutal Strike' }), dice(12, 6)));
    expect(result.outcome.roll.mode).toBe('normal');
    expect(result.reasons).toEqual(['Forgoes Advantage: Brutal Strike']);
  });

  it('is refused on a roll with Disadvantage', () => {
    expect(refusal(resolveAttack(request({ mode: 'disadvantage', forgoAdvantage: 'Brutal Strike' })))).toBe(
      'Brutal Strike is not used on a roll with Disadvantage'
    );
  });
});

describe('damage added once the hit is known', () => {
  const smite = { label: 'Divine Smite (level 1)', damage: { roll: { count: 2, sides: 8 }, type: 'radiant' as const } };

  it('adds the dice, doubled on a Critical Hit, against the target’s defences', () => {
    const hit = withExtraDamage(ok(resolveAttack(request(), dice(12, 6))), creature('Ogre', 3), 'Longsword', smite, dice(3, 4));
    expect(hit).toMatchObject({ dealt: 16, bonuses: ['Divine Smite (level 1)'] });
    expect(hit.hp?.current).toBe(4);
    const crit = withExtraDamage(ok(resolveAttack(request(), dice(20, 1, 1))), creature('Ogre', 3), 'Longsword', smite, dice(1, 1, 1, 1));
    expect(crit.dealt).toBe(9);
    const resistant = creature('Ogre', 3, { defences: { resistances: ['radiant'] } });
    expect(withExtraDamage(ok(resolveAttack(request({ target: resistant }), dice(12, 6))), resistant, 'Longsword', smite, dice(3, 4)).dealt).toBe(12);
  });

  it('leaves a miss as it is', () => {
    const miss = ok(resolveAttack(request(), dice(2)));
    expect(withExtraDamage(miss, creature('Ogre', 3), 'Longsword', smite)).toBe(miss);
  });
});

describe('Elusive', () => {
  it('takes every Advantage off an attack roll against the target, and says so', () => {
    const result = ok(resolveAttack(request({ mode: 'advantage', extraReasons: ['Advantage: Vex'], noAdvantage: 'Elusive' }), dice(4, 19, 5)));
    expect(result.outcome.roll).toMatchObject({ mode: 'normal', dice: [4] });
    expect(result.reasons).toEqual(['No Advantage: Elusive (Ogre)']);
  });

  it('leaves Disadvantage, and does nothing for an Incapacitated target', () => {
    const hindered = ok(resolveAttack(request({ mode: 'disadvantage', extraReasons: ['Advantage: Vex'], noAdvantage: 'Elusive' }), dice(15, 4)));
    expect(hindered.outcome.roll).toMatchObject({ mode: 'disadvantage', natural: 4 });
    const stunned = ok(
      resolveAttack(request({ target: creature('Ogre', 3, { conditions: ['stunned'] }), noAdvantage: 'Elusive' }), dice(4, 19, 5))
    );
    expect(stunned.outcome.roll.mode).toBe('advantage');
  });
});

describe('Stroke of Luck', () => {
  it('turns a missed roll into a 20: a Critical Hit, with the damage rolled', () => {
    const missed = ok(resolveAttack(request(), dice(1)));
    expect(missed.outcome.hit).toBe(false);
    const turned = ok(resolveAttack(request({ turned: { roll: missed.outcome.roll, label: 'Stroke of Luck' } }), dice(5, 6)));
    expect(turned.outcome).toMatchObject({ hit: true, critical: true });
    expect(turned.outcome.roll).toMatchObject({ natural: 20, total: 25 });
    expect(turned.dealt).toBe(5 + 6 + 3);
    expect(turned.bonuses).toContain('Stroke of Luck: the d20 becomes a 20');
  });
});
