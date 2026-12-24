import { describe, it, expect } from 'vitest';
import type { CombatState } from '@/types';
import { actionChange, fightSpeed, formatFeet, markLabels, movementBudget, movementLeft, slowedSpeed, spelledSpeed, STANDARD_ACTIONS, steadiedSpeed } from '../turn';

describe('movement on a turn', () => {
  it('is the speed, once more for each Dash', () => {
    expect(movementBudget(30, { dashes: 0 })).toBe(30);
    expect(movementBudget(30, { dashes: 1 })).toBe(60);
    expect(movementBudget(30, { dashes: 2 })).toBe(90);
  });

  it('leaves what has not been spent, never less than nothing', () => {
    expect(movementLeft(30, { dashes: 0, movementSpent: 12.5 })).toBe(17.5);
    expect(movementLeft(30, { dashes: 1, movementSpent: 45 })).toBe(15);
    expect(movementLeft(30, { dashes: 0, movementSpent: 40 })).toBe(0);
  });
});

describe('actionChange', () => {
  it('counts a Dash when Dash becomes the action', () => {
    expect(actionChange({ action: null, dashes: 0 }, 'Dash')).toEqual({
      action: 'Dash',
      dashes: 1,
    });
  });

  it('takes that Dash back when the action changes or is given up', () => {
    expect(actionChange({ action: 'Dash', dashes: 1 }, 'Attack')).toEqual({
      action: 'Attack',
      dashes: 0,
    });
    expect(actionChange({ action: 'Dash', dashes: 1 }, null)).toEqual({ action: null, dashes: 0 });
  });

  it('leaves a Dash that came from elsewhere alone', () => {
    expect(actionChange({ action: 'Attack', dashes: 1 }, 'Dodge')).toEqual({
      action: 'Dodge',
      dashes: 1,
    });
    expect(actionChange({ action: 'Dash', dashes: 2 }, null)).toEqual({ action: null, dashes: 1 });
  });

  it('does not count Dash twice', () => {
    expect(actionChange({ action: 'Dash', dashes: 1 }, 'Dash')).toEqual({
      action: 'Dash',
      dashes: 1,
    });
  });
});

describe('formatFeet', () => {
  it('shows whole feet plainly and half feet with the half', () => {
    expect(formatFeet(30)).toBe('30');
    expect(formatFeet(12.5)).toBe('12.5');
  });
});

describe('STANDARD_ACTIONS', () => {
  it('lists Dash, which the bar gives an effect', () => {
    expect(STANDARD_ACTIONS).toContain('Dash');
  });
});

describe('weapon marks', () => {
  const marks = [
    { kind: 'slow' as const, attackerId: 'a', targetId: 'ogre', turnEndsLeft: 1 },
    { kind: 'slow' as const, attackerId: 'b', targetId: 'ogre', turnEndsLeft: 1 },
    { kind: 'sap' as const, attackerId: 'a', targetId: 'ogre', turnEndsLeft: 1 },
    { kind: 'help' as const, attackerId: 'b', targetId: 'ogre', turnEndsLeft: 1 },
    { kind: 'ready' as const, attackerId: 'b', targetId: 'wolf', turnEndsLeft: 1 },
    { kind: 'vex' as const, attackerId: 'a', targetId: 'wolf', turnEndsLeft: 2 },
  ];

  it('takes 10 feet off a Slowed creature, once however many slowed it, never below 0', () => {
    expect(slowedSpeed(40, marks, 'ogre')).toBe(30);
    expect(slowedSpeed(5, marks, 'ogre')).toBe(0);
    expect(slowedSpeed(40, marks, 'wolf')).toBe(40);
    const hamstrung = [...marks, { kind: 'hamstring' as const, attackerId: 'hero', targetId: 'ogre', turnEndsLeft: 1 }];
    // Slow's 10 feet and a Hamstring Blow's 15 add up.
    expect(slowedSpeed(40, hamstrung, 'ogre')).toBe(15);
    expect(markLabels(hamstrung, 'ogre')).toContain('Hamstrung');
    // A saved Stunning Strike halves what is left.
    const staggered = [...hamstrung, { kind: 'stunning' as const, attackerId: 'monk', targetId: 'ogre', turnEndsLeft: 1 }];
    expect(slowedSpeed(40, staggered, 'ogre')).toBe(7);
    expect(markLabels(staggered, 'ogre')).toContain('Staggered (Stunning Strike)');
    // Open Hand Technique's Addle is on the creature itself.
    const addled = [{ kind: 'addle' as const, attackerId: 'ogre', targetId: 'ogre', turnEndsLeft: 1 }];
    expect(markLabels(addled, 'ogre')).toEqual(['Addled (no Opportunity Attacks)']);
    // The Shield spell is on its caster until its next turn starts.
    const shielded = [{ kind: 'shield' as const, attackerId: 'mage', targetId: 'mage', turnEndsLeft: 1 }];
    expect(markLabels(shielded, 'mage')).toEqual(['Shield (+5 AC)']);
    // What a spell's hit leaves for a turn is on whom it struck.
    const lit = [{ kind: 'rider' as const, attackerId: 'cleric', targetId: 'ogre', action: 'Guiding Bolt', turnEndsLeft: 1 }];
    expect(markLabels(lit, 'ogre')).toEqual(['Guiding Bolt']);
    expect(markLabels(lit, 'cleric')).toEqual([]);
  });

  it('names the spells on a creature that change its numbers', () => {
    const blessed = [
      { kind: 'concentration', attackerId: 'cleric', targetId: 'cleric', action: 'Bless', turnEndsLeft: 1 },
      { kind: 'spell', attackerId: 'cleric', targetId: 'cleric', action: 'Bless', turnEndsLeft: 1 },
      { kind: 'spell', attackerId: 'cleric', targetId: 'hero', action: 'Bless', turnEndsLeft: 1 },
    ] as CombatState['marks'];
    expect(markLabels(blessed, 'hero')).toEqual(['Bless']);
    expect(markLabels(blessed, 'cleric')).toEqual(['Bless', 'Concentrating (Bless)']);
    expect(markLabels(blessed, 'ogre')).toEqual([]);
  });

  it('names what a creature carries', () => {
    expect(markLabels(marks, 'ogre')).toEqual(['Sapped', 'Slowed', 'Distracted']);
    expect(markLabels(marks, 'wolf')).toEqual(['Vexed', 'Readied against']);
    expect(markLabels(marks, 'hero')).toEqual([]);
    expect(markLabels([{ kind: 'rage', attackerId: 'hero', targetId: 'hero', turnEndsLeft: 2 }], 'hero')).toEqual(['Raging']);
    expect(markLabels([{ kind: 'studied', attackerId: 'hero', targetId: 'ogre', turnEndsLeft: 2 }], 'ogre')).toEqual(['Studied']);
    expect(markLabels([{ kind: 'concentration', attackerId: 'hero', targetId: 'hero', action: 'Bless', turnEndsLeft: 1 }], 'hero')).toEqual(['Concentrating (Bless)']);
  });
});

describe('steadiedSpeed', () => {
  it('is 0 on a turn Steady Aim was taken, before and after the attack it helps', () => {
    expect(steadiedSpeed(30, { steadyAim: 'ready' })).toBe(0);
    expect(steadiedSpeed(30, { steadyAim: 'used' })).toBe(0);
    expect(steadiedSpeed(30, {})).toBe(30);
    expect(steadiedSpeed(30, null)).toBe(30);
  });
});

describe('Speed with spells', () => {
  const spell = (action: string, targetId = 't') => ({ kind: 'spell' as const, attackerId: 'c', targetId, turnEndsLeft: 1, action });

  it('doubles under Haste and halves under Slow, in the movement budget with a Dash', () => {
    expect(spelledSpeed(30, [spell('Haste')], 't')).toBe(60);
    expect(movementBudget(fightSpeed(30, [spell('Haste')], 't'), { dashes: 1 })).toBe(120);
    expect(spelledSpeed(30, [spell('Slow')], 't')).toBe(15);
    expect(movementLeft(fightSpeed(30, [spell('Slow')], 't'), { dashes: 0, movementSpent: 10 })).toBe(5);
    expect(spelledSpeed(25, [spell('Slow')], 't')).toBe(12);
    expect(spelledSpeed(30, [spell('Haste', 'other')], 't')).toBe(30);
  });

  it('takes the Slow mastery off before Haste doubles what is left', () => {
    const marks = [{ kind: 'slow' as const, attackerId: 'a', targetId: 't', turnEndsLeft: 1 }, spell('Haste')];
    expect(fightSpeed(30, marks, 't')).toBe(40);
  });

  it('is 0 under Haste’s lethargy and Hypnotic Pattern', () => {
    const lethargy = { kind: 'condition' as const, attackerId: 't', targetId: 't', turnEndsLeft: 1, condition: 'Incapacitated', ends: 'end' as const, action: 'Haste' };
    expect(fightSpeed(30, [lethargy], 't')).toBe(0);
    const pattern = { kind: 'condition' as const, attackerId: 'c', targetId: 't', turnEndsLeft: 1, condition: 'Charmed', ends: 'spell' as const, action: 'Hypnotic Pattern' };
    expect(fightSpeed(30, [pattern, spell('Haste')], 't')).toBe(0);
  });
});

describe('what features and lasting spells do to a Speed', () => {
  const on = (...ids: string[]) => ({ spellEffects: ids.map((id) => ({ id })) });
  const slowed = (action?: string) => ({ kind: 'slow' as const, attackerId: 'a', targetId: 't', turnEndsLeft: 1, ...(action ? { action } : {}) });

  it('adds half the Speed for each move a feature gave', () => {
    expect(movementBudget(25, { dashes: 1, halfMoves: 1 })).toBe(62);
  });

  it('counts the spells on the token as the server does', () => {
    expect(fightSpeed(30, [], 't', on('longstrider'))).toBe(40);
    expect(fightSpeed(30, [], 't', on('fly'))).toBe(60);
    expect(fightSpeed(30, [], 't', on('gaseous-form'))).toBe(10);
    expect(fightSpeed(30, [], 't', on('large-form', 'draconic-flight'))).toBe(40);
    expect(fightSpeed(0, [], 't', on('fly', 'longstrider'))).toBe(0);
    expect(fightSpeed(30, [], 't', { spellEffects: 'nonsense' })).toBe(30);
  });

  it('counts Frost’s Chill beside a Slow weapon', () => {
    expect(fightSpeed(30, [slowed(), slowed("Frost's Chill")], 't')).toBe(10);
    expect(fightSpeed(30, [slowed(), slowed()], 't')).toBe(20);
  });
});
