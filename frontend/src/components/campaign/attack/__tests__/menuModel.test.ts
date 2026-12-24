import { beforeEach, describe, expect, it } from 'vitest';
import type { CombatActionSummary, TurnState } from '@/types';
import {
  costMarks,
  grouped,
  helpUnavailable,
  matches,
  offered,
  reachingFirst,
  rememberUse,
  unavailable,
  usesOf,
  type Moment,
} from '../menuModel';

let index = 0;
const action = (over: Partial<CombatActionSummary>): CombatActionSummary =>
  ({
    index: index++,
    name: 'Action',
    cost: 'action',
    attack: null,
    spell: null,
    save: null,
    ...over,
  }) as CombatActionSummary;

const sword = action({
  name: 'Longsword',
  attack: { kind: 'melee', bonus: 5, reachFeet: 5, damage: '1d8+3 slashing' },
});
const bow = action({
  name: 'Longbow',
  attack: { kind: 'ranged', bonus: 5, rangeFeet: { normal: 150, long: 600 }, damage: '1d8' },
});
const bolt = action({
  name: 'Fire Bolt',
  attack: { kind: 'ranged', bonus: 7, rangeFeet: { normal: 120, long: null }, damage: '2d10 fire' },
  spell: { level: 0, slotLevels: [], verbal: true },
});
const fireball = action({
  name: 'Fireball',
  spell: { level: 3, slotLevels: [3, 4], verbal: true },
  save: {
    ability: 'dex',
    dc: 15,
    halfOnSuccess: true,
    damage: '8d6 fire',
    rangeFeet: 150,
    area: { shape: 'sphere', sizeFeet: 20 },
  },
});
const shield = action({
  name: 'Shield',
  cost: 'reaction',
  spell: { level: 1, slotLevels: [1] },
  buff: { maxTargets: 1, perSlotLevel: 0, rangeFeet: 0, self: true },
});
const parry = action({
  name: 'Riposte',
  cost: 'reaction',
  attack: { kind: 'melee', bonus: 5, reachFeet: 5, damage: '1d8' },
});
const spark = action({
  name: 'Divine Spark',
  save: { ability: 'con', dc: 14, halfOnSuccess: true, damage: '1d8', rangeFeet: 30 },
});

const calm: Moment = {
  turn: null,
  reactionSpent: false,
  attacksPerAction: 1,
  distanceFeet: 5,
  silenced: false,
  raging: false,
  metamagic: [],
};
const turn = (over: Partial<TurnState> = {}): TurnState => ({
  movementSpent: 0,
  dashes: 0,
  action: null,
  bonusAction: false,
  attacks: 0,
  ...over,
});

describe('offered', () => {
  it('leaves out a sheet’s reaction spells, and keeps a stat block’s reactions', () => {
    const names = offered([sword, shield, parry], false).map((entry) => entry.name);
    expect(names).toEqual(['Longsword', 'Riposte']);
  });

  it('offers only areas at an empty square', () => {
    expect(offered([sword, bolt, fireball, spark], true)).toEqual([fireball]);
  });
});

describe('grouped', () => {
  it('puts weapons, cantrips, spells by level, features and reactions apart, in that order', () => {
    const labels = grouped([spark, parry, fireball, bolt, sword], {}).map((group) => group.label);
    expect(labels).toEqual([
      'Weapons',
      'Cantrips',
      'Level 3 spells',
      'Features and other actions',
      'Reactions',
    ]);
  });

  it('puts what was used last first, and what was used most first in its group', () => {
    const more = [
      sword,
      bow,
      bolt,
      fireball,
      spark,
      parry,
      action({ name: 'Dagger', attack: sword.attack }),
    ];
    const groups = grouped(more, {
      Fireball: { count: 1, last: 50 },
      Longbow: { count: 9, last: 10 },
      'Fire Bolt': { count: 2, last: 40 },
      Dagger: { count: 3, last: 5 },
    });
    expect(groups[0].label).toBe('Used lately');
    expect(groups[0].actions.map((entry) => entry.name)).toEqual([
      'Fireball',
      'Fire Bolt',
      'Longbow',
    ]);
    // Each action is listed once.
    expect(groups.flatMap((group) => group.actions)).toHaveLength(more.length);
    expect(groups[1].actions.map((entry) => entry.name)).toEqual(['Dagger', 'Longsword']);
  });
});

describe('costMarks', () => {
  it('says what of the turn an action takes, and its slot', () => {
    expect(costMarks(sword)).toEqual(['Action']);
    expect(costMarks(fireball)).toEqual(['Action', 'Slot 3+']);
    expect(costMarks(parry)).toEqual(['Reaction']);
    const guardians = action({ spell: { level: 3, slotLevels: [3], concentration: true } });
    expect(costMarks(guardians)).toContain('Concentration');
  });
});

describe('unavailable', () => {
  const why = (entry: CombatActionSummary, moment: Partial<Moment>) =>
    unavailable(entry, { ...calm, ...moment });

  it('refuses what has no slot, no use left, or no reach', () => {
    const dry = { ...fireball, spell: { level: 3, slotLevels: [] } };
    expect(why(dry, {})).toEqual({ reason: 'No spell slot left', refused: true });
    expect(why({ ...spark, perDay: { max: 2, left: 0 } }, {})?.refused).toBe(true);
    expect(why({ ...spark, recharge: { min: 5, ready: false } }, {})?.reason).toBe('Not recharged');
    expect(why(sword, { distanceFeet: 30 })).toEqual({
      reason: 'Out of range: 30 ft away, reaches 5 ft',
      refused: true,
    });
    expect(why(bow, { distanceFeet: 400 })).toBeNull();
    expect(why(bolt, { distanceFeet: 125 })?.refused).toBe(true);
    expect(why(bolt, { distanceFeet: 125, metamagic: ['distant'] })).toBeNull();
  });

  it('says that the action is spent, and still lets it be opened', () => {
    expect(why(fireball, { turn: turn({ action: 'Dash' }) })).toEqual({
      reason: 'Action already used: Dash',
      refused: false,
    });
    expect(why(fireball, { turn: turn({ action: 'Dash' }), metamagic: ['quickened'] })).toBeNull();
    const word = { ...spark, cost: 'bonusAction' as const };
    expect(why(word, { turn: turn({ action: 'Dash' }) })).toBeNull();
    expect(why(word, { turn: turn({ bonusAction: true }) })?.reason).toMatch(/Bonus Action/);
    expect(why(parry, { reactionSpent: true })?.reason).toMatch(/Reaction/);
  });

  it('counts the attacks of the Attack action', () => {
    const attacked = (attacks: number) => ({ turn: turn({ action: 'Attack', attacks }) });
    expect(why(sword, { ...attacked(1), attacksPerAction: 2 })).toBeNull();
    expect(why(sword, { ...attacked(2), attacksPerAction: 2 })?.reason).toBe('All 2 attacks made');
    expect(why(sword, { ...attacked(3), attacksPerAction: null })).toBeNull();
  });

  it('stops a spell with a Verbal component in a Silence, and every spell in a rage', () => {
    expect(why(bolt, { silenced: true })?.reason).toMatch(/Silenced/);
    expect(why(sword, { silenced: true })).toBeNull();
    expect(why(bolt, { raging: true })?.reason).toMatch(/raging/);
    expect(why(sword, { raging: true })).toBeNull();
  });
});

describe('matches', () => {
  it('searches the name, the group and what it does', () => {
    expect(matches(fireball, 'fireb')).toBe(true);
    expect(matches(fireball, 'level 3 fire')).toBe(true);
    expect(matches(sword, 'slashing')).toBe(true);
    expect(matches(sword, 'fire')).toBe(false);
  });
});

describe('what was used', () => {
  beforeEach(() => localStorage.clear());

  it('is kept for each creature apart, with how often and when', () => {
    rememberUse('mage', 'Fireball', 10);
    rememberUse('mage', 'Fireball', 20);
    rememberUse('rogue', 'Dagger', 30);
    expect(usesOf('mage')).toEqual({ Fireball: { count: 2, last: 20 } });
    expect(usesOf('rogue')).toEqual({ Dagger: { count: 1, last: 30 } });
  });

  it('forgets the creatures used longest ago, and reads past what is damaged', () => {
    for (let n = 0; n < 45; n += 1) rememberUse(`token-${n}`, 'Bite', n);
    expect(usesOf('token-0')).toEqual({});
    expect(usesOf('token-44')).toEqual({ Bite: { count: 1, last: 44 } });
    localStorage.setItem('insulam.attackMenu.uses', '{"a": {"Bite": 3}, "b"');
    expect(usesOf('a')).toEqual({});
    localStorage.setItem('insulam.attackMenu.uses', '{"a": {"Bite": 3}}');
    expect(usesOf('a')).toEqual({});
  });
});

describe('reachingFirst', () => {
  const both = action({
    name: 'Multiattack',
    multiattack: [{ count: 2, choices: [sword.index, bow.index] }],
  });
  const choices = (distance: number | null) =>
    reachingFirst([both, sword, bow], distance)[0].multiattack![0].choices;

  it('puts the attack that reaches the target first', () => {
    expect(choices(70)).toEqual([bow.index, sword.index]);
  });

  it('keeps the stat block’s order when both reach, or the distance is not known', () => {
    expect(choices(5)).toEqual([sword.index, bow.index]);
    expect(choices(null)).toEqual([sword.index, bow.index]);
  });
});

describe('one spell slot a turn', () => {
  const moment: Moment = { ...calm, turn: turn({ action: 'Magic' }), slotCast: true };
  const reason = 'One spell slot a turn: already used on a spell';

  it('closes the spells that need a slot, whatever they cost, and says why', () => {
    const word = { ...shield, name: 'Healing Word', cost: 'bonusAction' as const };
    expect(unavailable(word, { ...moment, turn: turn() })).toEqual({ reason, refused: false });
    expect(unavailable(shield, { ...moment, turn: null })).toEqual({ reason, refused: false });
  });

  it('leaves cantrips and weapons alone', () => {
    expect(unavailable(bolt, { ...moment, turn: turn() })).toBeNull();
    expect(unavailable(sword, { ...moment, turn: turn() })).toBeNull();
  });
});

it('offers the Help action against a creature within 5 feet only', () => {
  expect(helpUnavailable({ ...calm, distanceFeet: 5 })).toEqual({});
  expect(helpUnavailable({ ...calm, distanceFeet: 30 })).toEqual({
    spent: 'Out of range: 30 ft away, reaches 5 ft',
    refused: true,
  });
  expect(helpUnavailable({ ...calm, turn: turn({ action: 'Attack' }) }).spent).toContain('Attack');
});
