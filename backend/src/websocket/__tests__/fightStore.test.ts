/**
 * Writing the fight under way behind the turn, and reading it back: when a
 * write starts, that writes never pass one another, and what is read back
 * from rows that are fine, old, new or broken. The rows here are an object;
 * fightRestart.integration.test.ts uses the database.
 */

import { z } from 'zod';
import {
  ensureFight,
  fightWritesSettled,
  FIGHT_VERSION,
  flushFights,
  forgetEveryFight,
  forgetFight,
  keepFightsIn,
  keepInFight,
  noteFight,
  type FightRows,
} from '../fightStore';
import { advanceTurn, clearState, getState, setState, turnSerial, type CombatantEntry, type CombatState } from '../initiativeState';
import logger from '../../utils/logger';

const C = 'campaign-1';
const entry = (tokenId: string): CombatantEntry => ({
  tokenId,
  mapId: 'map',
  name: tokenId,
  imageUrl: '',
  initiative: 10,
  hp: null,
  type: 'npc',
  disposition: null,
});
const fight = (over: Partial<CombatState> = {}) =>
  setState(C, { active: true, round: 1, currentTokenId: 'a', combatants: [entry('a'), entry('b')], ...over });

/** Rows in memory; a write waits for `release` while `held`. */
function memoryRows() {
  const kept = new Map<string, { version: number; state: unknown }>();
  const log: number[] = [];
  let running = 0;
  const gate: { held: boolean; waiting: Array<() => void>; failNext: number; mostAtOnce: number } = { held: false, waiting: [], failNext: 0, mostAtOnce: 0 };
  const rows: FightRows = {
    read: async (id) => kept.get(id) ?? null,
    write: async (id, version, state) => {
      running += 1;
      gate.mostAtOnce = Math.max(gate.mostAtOnce, running);
      if (gate.held) await new Promise<void>((resolve) => gate.waiting.push(resolve));
      else await new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
      running -= 1;
      if (gate.failNext > 0) {
        gate.failNext -= 1;
        throw new Error('no database');
      }
      const parsed = JSON.parse(state) as { combat: CombatState };
      log.push(parsed.combat.round);
      kept.set(id, { version, state: parsed });
      return true;
    },
    remove: async (id) => {
      kept.delete(id);
    },
  };
  return { rows, kept, log, gate };
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A restarted server: nothing in memory, the same rows. */
async function restart(rows: FightRows, hooks = {}) {
  await flushFights();
  forgetEveryFight();
  keepFightsIn(rows, hooks);
}

beforeEach(() => {
  forgetEveryFight();
  jest.spyOn(logger, 'warn').mockImplementation(() => logger);
  jest.spyOn(logger, 'error').mockImplementation(() => logger);
});
afterEach(() => {
  keepFightsIn(null);
  jest.restoreAllMocks();
});

describe('writing', () => {
  it('takes many quick changes in few writes, never two at once and never out of order', async () => {
    const { rows, kept, log, gate } = memoryRows();
    keepFightsIn(rows);
    fight();
    for (let i = 0; i < 300; i += 1) {
      const state = getState(C);
      advanceTurn(state);
      setState(C, state);
      if (i % 10 === 0) await wait(1);
    }
    await flushFights();
    expect(gate.mostAtOnce).toBe(1);
    expect(log.length).toBeLessThan(100);
    expect(log).toEqual([...log].sort((a, b) => a - b));
    expect((kept.get(C)!.state as { combat: CombatState }).combat.round).toBe(getState(C).round);
    expect(getState(C).round).toBe(151);
  });

  it('writes a change made during a write after it', async () => {
    const { rows, kept, log, gate } = memoryRows();
    keepFightsIn(rows);
    gate.held = true;
    fight();
    await wait(40);
    expect(gate.waiting).toHaveLength(1);
    fight({ round: 7 });
    await wait(40);
    expect(gate.waiting).toHaveLength(1);
    gate.held = false;
    gate.waiting[0]();
    await flushFights();
    expect(log).toEqual([1, 7]);
    expect((kept.get(C)!.state as { combat: CombatState }).combat.round).toBe(7);
  });

  it('tries again when a write fails', async () => {
    const { rows, log, gate } = memoryRows();
    keepFightsIn(rows);
    gate.failNext = 1;
    fight();
    await wait(60);
    expect(log).toEqual([]);
    await wait(700);
    expect(log).toEqual([1]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('removes the row when the fight ends, also with a write of it running', async () => {
    const { rows, kept, gate } = memoryRows();
    keepFightsIn(rows);
    gate.held = true;
    fight();
    await wait(40);
    clearState(C);
    gate.held = false;
    gate.waiting[0]();
    await flushFights();
    expect(kept.has(C)).toBe(false);
  });

  it('writes nothing for a campaign with nobody in the order, nor over a fight that has not been read', async () => {
    const { rows, kept } = memoryRows();
    keepFightsIn(rows);
    fight();
    await restart(rows);
    noteFight(C);
    await wait(40);
    await fightWritesSettled();
    expect(kept.has(C)).toBe(true);
    keepFightsIn(rows);
    setState('other', { active: false, round: 0, currentTokenId: null, combatants: [] });
    await flushFights();
    expect(kept.has('other')).toBe(false);
    forgetFight('other');
  });
});

describe('reading', () => {
  it('brings back the whole state, and the turn’s number with it', async () => {
    const { rows } = memoryRows();
    keepFightsIn(rows);
    fight({
      round: 3,
      currentTokenId: 'b',
      turn: { movementSpent: 15, dashes: 1, action: 'Attack', bonusAction: true, attacks: 2, disengaged: true, steadyAim: 'used', deathSaved: true },
      reactionsSpent: ['a'],
      dodging: ['a'],
      opportunities: [{ attackerId: 'a', targetId: 'b', from: { x: 1, y: 2 }, reason: 'Retaliation' }],
      marks: [
        { kind: 'concentration', attackerId: 'a', targetId: 'a', action: 'Web', turnEndsLeft: 1 },
        {
          kind: 'condition',
          attackerId: 'a',
          targetId: 'b',
          turnEndsLeft: 2,
          condition: 'Restrained',
          ends: 'save',
          save: { ability: 'str', dc: 15 },
          spell: { casterId: 'a', mapId: 'map', concentration: true, onDamage: 'advantage', then: 'x' },
          action: 'Web',
          detail: 'd',
          amount: 3,
        },
      ],
      zones: [
        {
          id: 'z',
          spell: 'Wall of Fire',
          casterId: 'a',
          mapId: 'map',
          shape: 'wall',
          sizeFeet: 60,
          center: null,
          save: { ability: 'dex', dc: 15 },
          slotLevel: 4,
          spared: ['b'],
          concentration: true,
          endsRound: 9,
          damageType: 'fire',
          cells: [{ x: 1, y: 1 }],
          hot: [{ x: 1, y: 2 }],
          difficult: 4,
          halvesSpeed: true,
          blocks: true,
        },
      ],
      skipped: ['a'],
      held: { tokenId: 'a', round: 3, turn: { movementSpent: 5, dashes: 0, action: null, bonusAction: false, attacks: 0 } },
    });
    const before = structuredClone(getState(C));
    const serial = turnSerial(C);
    await restart(rows);
    expect(getState(C).combatants).toEqual([]);
    await ensureFight(C);
    expect(getState(C)).toEqual(before);
    expect(turnSerial(C)).toBe(serial);
  });

  it('reads once for many at the same time, who all find it', async () => {
    const { rows } = memoryRows();
    keepFightsIn(rows);
    fight({ round: 4 });
    const read = jest.spyOn(rows, 'read');
    const restored = jest.fn(async () => wait(20));
    await restart(rows, { restored });
    await Promise.all(Array.from({ length: 5 }, () => ensureFight(C).then(() => expect(restored.mock.results[0]?.type).toBe('return'))));
    expect(read).toHaveBeenCalledTimes(1);
    expect(restored).toHaveBeenCalledTimes(1);
    expect(getState(C).round).toBe(4);
  });

  const good = { active: true, round: 2, currentTokenId: 'a', combatants: [entry('a')] };
  it.each([
    ['text', 'nonsense'],
    ['no combat', {}],
    ['a combat of another shape', { combat: { active: 'yes', combatants: 5 } }],
    ['a combatant with no id', { combat: { ...good, combatants: [{ name: 'x' }] } }],
    ['null', null],
  ])('drops a state it cannot read (%s), saying so, and removes it', async (_what, state) => {
    const { rows, kept } = memoryRows();
    kept.set(C, { version: FIGHT_VERSION, state });
    const dropped = jest.fn();
    keepFightsIn(rows, { dropped });
    await ensureFight(C);
    expect(getState(C).combatants).toEqual([]);
    expect(dropped).toHaveBeenCalledWith(C);
    expect(logger.warn).toHaveBeenCalled();
    expect(kept.has(C)).toBe(false);
    // And the next fight is kept as any.
    fight();
    await flushFights();
    expect(kept.has(C)).toBe(true);
  });

  it.each([FIGHT_VERSION - 1, FIGHT_VERSION + 1])('drops a state of version %s, which has no way here', async (version) => {
    const { rows, kept } = memoryRows();
    kept.set(C, { version, state: { combat: good } });
    const dropped = jest.fn();
    keepFightsIn(rows, { dropped });
    await ensureFight(C);
    expect(dropped).toHaveBeenCalledTimes(1);
    expect(getState(C).active).toBe(false);
  });

  it('reads a state stored before fields were added, with parts it does not know', async () => {
    const { rows, kept } = memoryRows();
    kept.set(C, { version: FIGHT_VERSION, state: { combat: { ...good, later: 1 }, somethingNew: { $set: [1] } } });
    keepFightsIn(rows);
    await ensureFight(C);
    expect(getState(C)).toMatchObject({ round: 2, marks: [], zones: [], opportunities: [], turn: null });
  });

  it('drops a lesser part it cannot read and keeps the fight', async () => {
    const uses = new Map<string, Set<string>>();
    keepInFight('testUses', uses, z.set(z.string()));
    const { rows, kept } = memoryRows();
    kept.set(C, { version: FIGHT_VERSION, state: { combat: good, testUses: { $set: [4] } } });
    keepFightsIn(rows);
    await ensureFight(C);
    expect(getState(C).round).toBe(2);
    expect(uses.has(C)).toBe(false);
  });

  it('asks again when the database could not be read', async () => {
    const { rows, kept } = memoryRows();
    kept.set(C, { version: FIGHT_VERSION, state: { combat: good } });
    jest.spyOn(rows, 'read').mockRejectedValueOnce(new Error('down'));
    keepFightsIn(rows);
    await expect(ensureFight(C)).rejects.toThrow('down');
    await ensureFight(C);
    expect(getState(C).round).toBe(2);
  });
});
