/**
 * Taking an action back once the turn it was taken on has passed: only what
 * the action did goes, and the order and the turn stay as they are.
 */

import { undoneCombat } from '../combatUndo';
import type { CombatState, SpellZone, WeaponMark } from '../initiativeState';

const entry = (tokenId: string) => ({ tokenId, mapId: 'm', name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null });
const state = (over: Partial<CombatState> = {}): CombatState => ({
  active: true,
  round: 1,
  currentTokenId: 'a',
  combatants: [entry('a'), entry('b'), entry('c')],
  turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 },
  reactionsSpent: [],
  dodging: [],
  opportunities: [],
  marks: [],
  zones: [],
  ...over,
});
const old: WeaponMark = { kind: 'concentration', attackerId: 'a', targetId: 'a', action: 'Bless', turnEndsLeft: 1 };
const held: WeaponMark = { kind: 'concentration', attackerId: 'a', targetId: 'a', action: 'Hold Person', turnEndsLeft: 1 };
const paralyzed: WeaponMark = { kind: 'condition', attackerId: 'b', targetId: 'b', condition: 'Paralyzed', ends: 'save', turnEndsLeft: 1, action: 'Hold Person' };
const vex: WeaponMark = { kind: 'vex', attackerId: 'c', targetId: 'b', turnEndsLeft: 2 };
const zone = (id: string): SpellZone => ({
  id,
  spell: 'Web',
  casterId: 'a',
  mapId: 'm',
  shape: 'cube',
  sizeFeet: 20,
  center: { x: 1, y: 1 },
  save: { ability: 'dex', dc: 13 },
  slotLevel: 2,
  spared: [],
  concentration: true,
});

describe('undoneCombat', () => {
  it('puts the whole state back while the turn the action was taken on goes on', () => {
    const before = state({ marks: [old] });
    const after = state({ marks: [held, paralyzed], turn: { movementSpent: 0, dashes: 0, action: 'Magic', bonusAction: false, attacks: 0 } });
    expect(undoneCombat(after, { combat: before, after: { combat: after, serial: 4 } }, 4)).toBe(before);
  });

  it('once the turn has passed, takes back only what the action did, and keeps the turn', () => {
    const before = state({ marks: [old, vex], zones: [zone('web-1')] });
    // Hold Person: a new concentration ends Bless and the old Web; Counterspell-like reaction spent by c.
    const after = state({ marks: [vex, held, paralyzed], zones: [zone('web-2')], reactionsSpent: ['c'] });
    const now = state({
      currentTokenId: 'b',
      marks: [{ ...vex, turnEndsLeft: 1 }, held, { ...paralyzed, turnEndsLeft: 1 }],
      zones: [zone('web-2')],
      reactionsSpent: ['c', 'a'],
      turn: { movementSpent: 5, dashes: 0, action: null, bonusAction: false, attacks: 0 },
    });
    const undone = undoneCombat(now, { combat: before, after: { combat: after, serial: 4 } }, 5);
    expect(undone.currentTokenId).toBe('b');
    expect(undone.turn?.movementSpent).toBe(5);
    expect(undone.marks).toEqual([{ ...vex, turnEndsLeft: 1 }, old]);
    expect(undone.zones.map((kept) => kept.id)).toEqual(['web-1']);
    expect(undone.reactionsSpent).toEqual(['a']);
  });

  it('with no state kept after the action (an older snapshot), puts the state from before it back', () => {
    const before = state();
    expect(undoneCombat(state({ currentTokenId: 'b' }), { combat: before }, 9)).toBe(before);
  });
});
