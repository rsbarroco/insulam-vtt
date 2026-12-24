import type { CombatAction } from '../../rules/dnd/actions';
import { playSeenBy, shownArea, type CombatPlay } from '../combatPlay';
import type { Token } from '../shared';

const play = (extra: Partial<CombatPlay> = {}): CombatPlay => ({
  mapId: 'm',
  by: 'mage',
  move: 'cast',
  types: ['fire'],
  targets: [
    { id: 'orc', outcome: 'failed', amount: 20 },
    { id: 'elf', outcome: 'saved', amount: 10 },
  ],
  ...extra,
});

describe('playSeenBy', () => {
  it('leaves a play whole for who is sent every token in it', () => {
    const whole = play({ area: { shape: 'cone', sizeFeet: 15, on: 'orc' } });
    expect(playSeenBy(whole, new Set(['mage', 'orc', 'elf']))).toEqual(whole);
  });

  it('says nothing of an attacker the viewer is not sent, nor how it acted', () => {
    expect(playSeenBy(play(), new Set(['elf']))).toEqual({
      mapId: 'm',
      types: ['fire'],
      targets: [{ id: 'elf', outcome: 'saved', amount: 10 }],
    });
  });

  it.each(['cone', 'line', 'emanation'] as const)('keeps back a %s that would point at an unseen caster', (shape) => {
    const seen = playSeenBy(play({ area: { shape, sizeFeet: 15, at: { x: 1, y: 1 } } }), new Set(['orc', 'elf']));
    expect(seen).not.toHaveProperty('area');
  });

  it('keeps back a cube that starts at an unseen caster', () => {
    const seen = playSeenBy(play({ area: { shape: 'cube', sizeFeet: 15, fromCaster: true, on: 'orc' } }), new Set(['orc']));
    expect(seen).not.toHaveProperty('area');
  });

  it('shows a sphere aimed at a square, but not one centred on a creature the viewer is not sent', () => {
    const area = { shape: 'sphere' as const, sizeFeet: 20 };
    expect(playSeenBy(play({ area: { ...area, at: { x: 4, y: 4 } } }), new Set(['elf']))?.area).toBeDefined();
    expect(playSeenBy(play({ area: { ...area, on: 'orc' } }), new Set(['mage', 'elf']))).not.toHaveProperty('area');
  });

  it('is nothing when none of its tokens are sent', () => {
    expect(playSeenBy(play(), new Set(['bystander']))).toBeNull();
  });

  it('shows a seen attacker act, without saying there was a target out of sight', () => {
    const seen = playSeenBy(play({ targets: [{ id: 'orc', outcome: 'miss' }] }), new Set(['mage']));
    expect(seen).toEqual({ mapId: 'm', by: 'mage', move: 'cast', types: ['fire'], targets: [] });
  });
});

describe('shownArea', () => {
  const breath = { name: 'Acid Breath' } as CombatAction;
  const dragon = (description: string) => ({ statBlock: { actions: [{ name: 'Acid Breath (Recharge 5–6)', description }] } }) as unknown as Token;

  it('reads a breath weapon from the stat block, and an action that carries its area as it is', () => {
    const text = 'Dexterity Saving Throw: DC 11, each creature in a 15-foot-long, 5-foot-wide Line. Failure: 22 (5d8) Acid damage.';
    expect(shownArea(breath, dragon(text))).toEqual({ shape: 'line', sizeFeet: 15 });
    const area = { shape: 'cone', sizeFeet: 60 } as const;
    expect(shownArea({ ...breath, area }, dragon(text))).toBe(area);
  });

  it('is none for a save that fills no area', () => {
    expect(shownArea(breath, dragon('Constitution Saving Throw: DC 11, one creature.'))).toBeNull();
    expect(shownArea(breath, {} as Token)).toBeNull();
  });
});
