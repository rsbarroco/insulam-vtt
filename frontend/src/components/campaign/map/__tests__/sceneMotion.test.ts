/** Who moves in the scene and what is said over whose head, by the clock. */

import { beforeEach, describe, expect, it } from 'vitest';
import { LANDS_AT, MOTIONS } from '@/figures/motion';
import type { CombatPlay } from '@/types/combatPlay';
import type { IsoToken } from '../iso/drawFigures';
import { remarkPlace } from '../iso/drawMotion';
import { REMARK_MS, REST_MS, SceneMotion, TICK_MS } from '../iso/sceneMotion';

const BOARD = { cols: 20, rows: 20, feetPerSquare: 5 };
const token = (id: string, x: number, extra: Partial<IsoToken> = {}): IsoToken => ({
  id,
  cell: { x, y: 1 },
  size: { width: 1, height: 1 },
  image: undefined,
  colour: '#888888',
  alpha: 1,
  facing: 2,
  hp: { current: 20, max: 20, temp: 0 },
  conditions: [],
  lies: null,
  ...extra,
});
const hurt = (from: IsoToken, current: number, extra: Partial<IsoToken> = {}): IsoToken => ({
  ...from,
  hp: { current, max: 20, temp: 0 },
  ...extra,
});
const knight = token('knight', 2);
const orc = token('orc', 5);
const wolf = token('wolf', 8);
const strike = (extra: Partial<CombatPlay> = {}): CombatPlay => ({
  mapId: 'm',
  by: 'knight',
  move: 'melee',
  types: ['slashing'],
  targets: [{ id: 'orc', outcome: 'hit', amount: 7 }],
  ...extra,
});
/** When a blow begun at 0 lands. */
const LANDS = MOTIONS.strike.ms * LANDS_AT.strike + 40;

let motion: SceneMotion;
const all = [knight, orc, wolf];
/** The scene at a moment, stepped through as the canvas would. */
const until = (tokens: readonly IsoToken[], to: number, from = 0) => {
  for (let now = from; now <= to; now += 16) motion.step(tokens, now);
  motion.step(tokens, to);
};
const doing = (id: string, tokens: readonly IsoToken[], now: number) =>
  motion.dress(tokens, now).find((entry) => entry.id === id)?.motion?.name;
const said = () => motion.remarks.map(({ spot, text, saying }) => [spot.id, text, saying]);

beforeEach(() => {
  motion = new SceneMotion();
  motion.stir(0);
  motion.observe('m', all, 0);
});

describe('a resolved attack', () => {
  it('is an attacker that turns and strikes, a target that takes it as it lands, and the number', () => {
    motion.play(strike(), all, BOARD, 0);
    expect(doing('knight', all, 100)).toBe('strike');
    expect(motion.dress(all, 100)[0].facing).toBe(1);
    expect(doing('orc', all, 100)).toBe('idle');
    expect(doing('orc', all, LANDS + 20)).toBe('hit');
    const [remark] = motion.remarks;
    expect(remark).toMatchObject({ text: '7', saying: 'damage' });
    expect(remarkPlace(remark, 100, true)).toBeNull();
    expect(remarkPlace(remark, remark.from + 50, true)).not.toBeNull();
  });

  it('says a miss, and nobody is struck', () => {
    motion.play(strike({ targets: [{ id: 'orc', outcome: 'miss' }] }), all, BOARD, 0);
    expect(said()).toEqual([['orc', 'Miss', 'miss']]);
    expect(doing('orc', all, LANDS + 20)).toBe('idle');
  });

  it('shows a spell with no roll: its caster casts, it settles on each creature, and nothing is said', () => {
    const touched = [{ id: 'orc', outcome: 'touched' as const }, { id: 'wolf', outcome: 'touched' as const }];
    motion.play(strike({ move: 'cast', types: [], targets: touched }), all, BOARD, 0);
    expect(doing('knight', all, 100)).toBe('cast');
    expect(motion.effects.map(({ kind }) => kind).sort()).toEqual(['gather', 'impact', 'impact']);
    expect(said()).toEqual([]);
    expect(doing('orc', all, LANDS + 400)).toBe('idle');
  });

  it('marks a critical hit', () => {
    motion.play(strike({ targets: [{ id: 'orc', outcome: 'crit', amount: 18 }] }), all, BOARD, 0);
    expect(said()).toEqual([['orc', '18', 'crit']]);
  });

  it('shows only the blow when the attacker is not seen', () => {
    motion.play(strike({ by: undefined, move: undefined }), all, BOARD, 0);
    expect(motion.effects.map(({ kind }) => kind)).toEqual(['blow']);
    expect(motion.effects[0]).toMatchObject({ by: null });
    expect(doing('orc', all, 60)).toBe('hit');
  });

  it('shows nothing of a creature this viewer is not shown', () => {
    motion.play(strike({ by: undefined, move: undefined }), [knight, wolf], BOARD, 0);
    expect(motion.running(1)).toBe(false);
    expect(motion.remarks).toHaveLength(0);
  });

  it('is of another map and shows nothing', () => {
    motion.play(strike({ mapId: 'other' }), all, BOARD, 0);
    expect(motion.running(1)).toBe(false);
  });
});

describe('the news of the hit points, which comes before the roll', () => {
  it('is said once when a roll explains it', () => {
    const after = [knight, hurt(orc, 13), wolf];
    motion.observe('m', after, 0);
    motion.play(strike(), after, BOARD, 40);
    until(after, 900, 40);
    expect(said()).toEqual([['orc', '7', 'damage']]);
  });

  it('is said by itself when none does', () => {
    const after = [knight, hurt(orc, 13), wolf];
    motion.observe('m', after, 0);
    motion.step(after, 100);
    expect(motion.remarks).toHaveLength(0);
    until(after, 400, 100);
    expect(said()).toEqual([['orc', '7', 'damage']]);
    // The roll comes at last, after a reaction was asked for: the number is not said again.
    motion.play(strike(), after, BOARD, 5000);
    expect(motion.remarks.filter(({ from }) => from > 4000)).toHaveLength(0);
    expect(doing('knight', after, 5100)).toBe('strike');
  });

  it('says healing, and nothing of temporary hit points that ran out', () => {
    motion.observe('m', [knight, hurt(orc, 10), wolf], 0);
    motion.clear();
    const after = [{ ...knight, hp: { current: 20, max: 20, temp: 5 } }, hurt(orc, 16), wolf];
    motion.observe('m', after, 1000);
    motion.observe('m', [knight, after[1], wolf], 1010);
    until(after, 1400, 1010);
    expect(said()).toEqual([['orc', '+6', 'heal']]);
  });

  it('says a condition gained after the blow that gave it', () => {
    const after = [knight, { ...orc, conditions: ['Poisoned'] }, wolf];
    motion.observe('m', after, 0);
    motion.play(strike(), after, BOARD, 20);
    until(after, 700, 20);
    expect(said()).toEqual([
      ['orc', '7', 'damage'],
      ['orc', 'Poisoned', 'condition'],
    ]);
  });

  it('is no news of a creature that has just come into sight', () => {
    motion.observe('m', [knight], 0);
    const after = [knight, hurt(orc, 3, { lies: 'down' })];
    motion.observe('m', after, 100);
    until(after, 600, 100);
    expect(motion.remarks).toHaveLength(0);
    expect(doing('orc', after, 110)).toBe('down');
  });
});

describe('a creature that drops', () => {
  const down = [knight, hurt(orc, 0, { lies: 'down' }), wolf];

  it('stands until the blow lands, then falls and lies', () => {
    motion.observe('m', down, 0);
    motion.play(strike(), down, BOARD, 30);
    expect(doing('orc', down, 200)).not.toMatch(/fall|down/);
    expect(doing('orc', down, 30 + LANDS + 40)).toBe('fall');
    expect(doing('orc', down, 2000)).toBe('down');
  });

  it('gets up again by the way it fell, backwards', () => {
    motion.observe('m', down, 0);
    motion.observe('m', all, 5000);
    const frames = [5330, 5500, 5700, 5900].map(
      (now) => motion.dress(all, now).find(({ id }) => id === 'orc')?.motion
    );
    expect(frames.map((frame) => frame?.name)).toEqual(['fall', 'fall', 'fall', 'fall']);
    const indexes = frames.map((frame) => frame!.index);
    expect(indexes).toEqual([...indexes].sort((a, b) => b - a));
    expect(doing('orc', all, 7000)).toBe('idle');
  });

  it('goes prone in its own way', () => {
    const prone = [knight, { ...orc, lies: 'prone' as const }, wolf];
    motion.observe('m', prone, 0);
    expect(doing('orc', prone, 400)).toBe('drop');
    expect(doing('orc', prone, 2000)).toBe('prone');
  });
});

describe('an area', () => {
  const crowd = Array.from({ length: 12 }, (_, i) =>
    token(`c${i}`, 4 + (i % 4), { cell: { x: 4 + (i % 4), y: 1 + Math.floor(i / 4) } })
  );
  const fireball: CombatPlay = {
    mapId: 'm',
    by: 'knight',
    move: 'cast',
    types: ['fire'],
    area: { shape: 'sphere', sizeFeet: 20, at: { x: 5, y: 2 } },
    targets: crowd.map(({ id }, i) => ({
      id,
      outcome: i % 2 ? 'saved' : 'failed',
      amount: i % 2 ? 14 : 28,
    })),
  };

  it('opens from its middle and is over for twelve creatures in two and a half seconds', () => {
    const tokens = [knight, ...crowd];
    motion.observe('m', tokens, 0);
    motion.play(fireball, tokens, BOARD, 0);
    const area = motion.effects.find((effect) => effect.kind === 'area');
    expect(area?.kind === 'area' && area.cells.get('5,2')).toBe(0);
    expect(area?.kind === 'area' && area.cells.get('8,2')).toBeGreaterThan(0);
    expect(motion.remarks.filter(({ text }) => text === '28')).toHaveLength(6);
    expect(motion.remarks.filter(({ text }) => text === 'Saved')).toHaveLength(6);
    until(tokens, 2600);
    expect(motion.running(2600)).toBe(false);
  });

  it('is not drawn when its caster is unseen and it would point at them', () => {
    motion.play(
      { ...fireball, by: undefined, move: undefined, area: undefined },
      [...all, ...crowd],
      BOARD,
      0
    );
    expect(motion.effects.some(({ kind }) => kind === 'area')).toBe(false);
  });

  it('is bright no more than twice in a second', () => {
    motion.observe('m', [knight, ...crowd], 0);
    for (let i = 0; i < 6; i++) motion.play(fireball, [knight, ...crowd], BOARD, i * 10);
    const bright = motion.effects.flatMap((e) => (e.kind === 'area' && !e.soft ? [e.from] : []));
    for (const at of bright)
      expect(bright.filter((other) => other >= at && other < at + 1000).length).toBeLessThanOrEqual(
        2
      );
    expect(motion.effects.filter((e) => e.kind === 'area')).toHaveLength(6);
  });
});

describe('several plays', () => {
  it('come after each other, and once too many wait the rest begin at once', () => {
    for (let i = 0; i < 8; i++) motion.play(strike(), all, BOARD, i);
    const lands = motion.remarks.map(({ from }) => from);
    expect(lands).toEqual([...lands].sort((a, b) => a - b));
    expect(lands[1]).toBeGreaterThan(lands[0]);
    expect(lands[7]).toBeLessThanOrEqual(7 + 900 + LANDS + 40);
  });

  it('lets a new act of a creature overtake the one it is in', () => {
    motion.play(strike(), all, BOARD, 0);
    motion.play({ ...strike(), move: 'cast', types: ['fire'] }, all, BOARD, 430);
    expect(doing('knight', all, 300)).toBe('strike');
    expect(doing('knight', all, 470)).toBe('cast');
  });
});

describe('what stops it', () => {
  it('is an undo, which is not shown as healing', () => {
    const after = [knight, hurt(orc, 0, { lies: 'down' }), wolf];
    motion.observe('m', after, 0);
    motion.play(
      strike({ targets: [{ id: 'orc', outcome: 'crit', amount: 20 }] }),
      after,
      BOARD,
      10
    );
    motion.undo(200);
    expect(motion.running(200)).toBe(false);
    motion.observe('m', all, 260);
    until(all, 900, 260);
    expect(motion.remarks).toHaveLength(0);
    expect(doing('orc', all, 270)).toBe('idle');
  });

  it('is a hidden tab, which plays no backlog when it comes back', () => {
    motion.play(strike(), all, BOARD, 0);
    motion.setHidden(true, 50);
    expect(motion.running(60)).toBe(false);
    expect(motion.nextTick(60, all, true)).toBeNull();
    const after = [knight, hurt(orc, 0, { lies: 'down' }), wolf];
    motion.observe('m', after, 100);
    motion.play(strike(), after, BOARD, 120);
    motion.setHidden(false, 9000);
    until(after, 9600, 9000);
    expect(motion.remarks).toHaveLength(0);
    expect(doing('orc', after, 9010)).toBe('down');
  });

  it('is a minute with nobody there: everyone breathes out and the drawing ends', () => {
    expect(motion.nextTick(1000, all, false)).toBeLessThanOrEqual(TICK_MS * 2 + 1);
    expect(motion.nextTick(1000, all, true)).toBeLessThanOrEqual(TICK_MS + 1);
    const late = REST_MS + 10_000;
    expect(motion.nextTick(late, all, true)).toBeNull();
    for (const { motion: at } of motion.dress(all, late))
      expect(at).toMatchObject({ name: 'idle', index: 0 });
    expect(motion.beat(late)).toBe(0);
    motion.stir(late);
    expect(motion.nextTick(late, all, false)).not.toBeNull();
    for (const { motion: at } of motion.dress(all, late)) expect(at).toMatchObject({ index: 0 });
  });

  it('never moves a thing', () => {
    const table = token('table', 3, { stiff: true });
    motion.observe('m', [table], 0);
    expect(motion.dress([table], 700)[0].motion).toBeUndefined();
    expect(motion.nextTick(700, [table], false)).toBeNull();
  });
});

describe.each(['reduced', 'off'] as const)('with motion %s', (level) => {
  beforeEach(() => {
    motion.level = level;
  });

  it('keeps still poses and plain numbers', () => {
    const after = [knight, hurt(orc, 0, { lies: 'down' }), wolf];
    motion.observe('m', after, 0);
    motion.play(strike(), after, BOARD, 10);
    expect(doing('knight', after, 100)).toBeUndefined();
    expect(doing('orc', after, 100)).toBe('down');
    expect(motion.effects).toHaveLength(0);
    expect(said()).toEqual([['orc', '7', 'damage']]);
    const [remark] = motion.remarks;
    expect(remarkPlace(remark, 100, false)).toEqual(remarkPlace(remark, REMARK_MS - 100, false));
    expect(motion.nextTick(100, after, true)).toBeNull();
  });
});
