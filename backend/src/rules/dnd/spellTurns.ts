// ============================================
// What a spell lets a creature do on its later turns, besides an attack or a
// save its caster forces (spellFollowUps.ts), by the SRD 5.2.1
//
//   • The creature a spell holds takes an action to be free of it:
//     Irresistible Dance ("the target can take an action to collect itself
//     and repeat the save"), Maze (a DC 20 Intelligence (Investigation)
//     check), Ensnaring Strike (a Strength (Athletics) check), Phantasmal
//     Force (an Intelligence (Investigation) check).
//   • Conjure Celestial's Healing Light, on the creatures its caster names.
//   • Gust of Wind: "As a Bonus Action on your later turns, you can change
//     the direction in which the Line blasts from you."
//
// They are listed after a creature's own actions and made with
// `combat.cast`, as the features of timedFeatures.ts are.
//
// Pure.
// ============================================

import type { CombatAction } from './actions';
import type { LastingSpell } from './spellEffects';
import { findSpell } from './spells';

export interface Release {
  /** What the menu calls it, after the spell's name. */
  what: string;
  /** The saving throw it repeats, or the check it makes. */
  save?: 'wis';
  check?: 'investigation' | 'athletics';
  /** The DC in place of the caster's spell save DC. */
  dc?: number;
}

/** The spells whose creature takes an action to be free of them. */
export const RELEASES: Readonly<Record<string, Release>> = {
  'irresistible-dance': { what: 'collect itself', save: 'wis' },
  maze: { what: 'find the way out', check: 'investigation', dc: 20 },
  'ensnaring-strike': { what: 'tear free', check: 'athletics' },
  'phantasmal-force': { what: 'examine the phantasm', check: 'investigation' },
};

export const HEALING_LIGHT = 'healing-light';
export const TURN_THE_WIND = 'gust-turn';
const RELEASE = 'release:';

/** The spell an action's feature frees its creature of, or null. */
export const releaseOf = (feature: string): string | null => (feature.startsWith(RELEASE) ? feature.slice(RELEASE.length) : null);

/** Whether a feature of the menu is one of this module's. */
export const isSpellTurn = (feature: string): boolean => feature === HEALING_LIGHT || feature === TURN_THE_WIND || releaseOf(feature) !== null;

interface Kept {
  spellId: string;
  level: number;
  modifier?: number;
}

const text = (id: string) => findSpell(id)?.description.join('\n\n') ?? '';

/** The dice of Healing Light: 4d12, one more for each slot level above 7, and the spellcasting ability modifier. */
export const healingLight = (level: number, modifier: number) => ({ roll: { count: 4 + Math.max(0, level - 7), sides: 12 }, bonus: modifier });

/** The actions the spells on a creature (`held`), and those it keeps going (`running`), let it take. */
export function spellTurnActions(held: readonly LastingSpell[], running: readonly Kept[]): CombatAction[] {
  const actions: CombatAction[] = [];
  for (const id of new Set(held.map((entry) => entry.id ?? ''))) {
    const row = RELEASES[id];
    if (!row) continue;
    actions.push({
      name: `${findSpell(id)!.name}: ${row.what}`, cost: 'action', source: 'sheet', text: text(id),
      cast: { kind: 'feature', maxTargets: 1, self: true }, feature: { id: `${RELEASE}${id}` },
    });
  }
  const celestial = running.find((entry) => entry.spellId === 'conjure-celestial');
  if (celestial) {
    actions.push({
      name: 'Conjure Celestial: Healing Light', cost: 'action', source: 'sheet', text: text('conjure-celestial'), rangeFeet: 300,
      cast: { kind: 'feature', maxTargets: 12 }, feature: { id: HEALING_LIGHT, free: true },
    });
  }
  if (running.some((entry) => entry.spellId === 'gust-of-wind')) {
    actions.push({
      name: 'Gust of Wind: turn the wind', cost: 'bonusAction', source: 'sheet', text: text('gust-of-wind'), rangeFeet: 60,
      cast: { kind: 'feature', maxTargets: 0 }, feature: { id: TURN_THE_WIND, point: true },
    });
  }
  return actions;
}

/**
 * Whether a creature stands in the wind: the Line is 60 feet long and 10 feet wide, two squares, which are the square
 * its caster's centre points along and the one to the left of it. `at` and `from` are centres, in squares.
 */
export function inGust(from: { x: number; y: number }, aim: { x: number; y: number }, at: { x: number; y: number }, feetPerSquare = 5): boolean {
  const length = Math.hypot(aim.x, aim.y);
  if (length === 0) return false;
  const [ux, uy] = [aim.x / length, aim.y / length];
  const [dx, dy] = [at.x - from.x, at.y - from.y];
  const along = dx * ux + dy * uy;
  const aside = ux * dy - uy * dx;
  const wide = 5 / feetPerSquare;
  return along > 0.01 && along <= 60 / feetPerSquare + 0.51 && aside > -wide + 0.01 && aside <= wide + 0.01;
}

/** Chromatic Orb: it leaps when two or more of the d8s show the same number. */
export const orbLeaps = (dice: readonly number[]): boolean => new Set(dice).size < dice.length;

/** How many times it can leap: as many as the slot's level. */
export const orbLeapsOf = (slotLevel: number): number => Math.max(1, slotLevel);
