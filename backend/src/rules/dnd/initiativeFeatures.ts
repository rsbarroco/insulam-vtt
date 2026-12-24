// ============================================
// What a creature gets back when it rolls Initiative (SRD 5.2.1)
//
//   • Uncanny Metabolism (Monk 2): it can regain all expended Focus Points,
//     and then Hit Points equal to its Monk level plus its Martial Arts die,
//     once until a Long Rest. Its player is asked.
//   • Perfect Focus (Monk 15): when it does not use Uncanny Metabolism, it
//     regains expended Focus Points until it has 4, if it has 3 or fewer.
//   • Persistent Rage (Barbarian 15): it can regain every expended use of
//     Rage, once until a Long Rest. Its player is asked.
//   • Evergreen Wild Shape (Archdruid, Druid 20): with no use of Wild Shape
//     left, it regains one.
//   • Boon of Fate: Improve Fate can be used again.
//
// Pure: a sheet in, the sheet after it and what to say out.
// ============================================

import { hasPersistentRage, withRagesRegained } from './barbarian';
import { hasFeature, readFeatures } from './featureEffects';
import { classLevel, resourcesOf, spendResource, type ResourceName } from './resources';

type Sheet = Record<string, unknown>;

export const UNCANNY_METABOLISM = 'Uncanny Metabolism';
export const PERSISTENT_RAGE = 'Persistent Rage';
/** Perfect Focus: Focus Points until it has this many. */
export const PERFECT_FOCUS = 4;

const use = (sheet: Sheet, name: ResourceName) => resourcesOf(sheet).find((entry) => entry.name === name);
const withUsed = (sheet: Sheet, name: ResourceName, used: number): Sheet => ({ ...sheet, featureUses: { ...((sheet.featureUses ?? {}) as Record<string, unknown>), [name]: used } });
const left = (sheet: Sheet, name: ResourceName) => {
  const own = use(sheet, name);
  return own ? own.max - own.used : 0;
};

/** What the player is asked as Initiative is rolled: only what would give something back. */
export function initiativeOptions(sheet: Sheet): string[] {
  const options: string[] = [];
  if (left(sheet, UNCANNY_METABOLISM) > 0 && (use(sheet, 'Focus Points')?.used ?? 0) > 0) options.push(UNCANNY_METABOLISM);
  if (hasPersistentRage(sheet) && left(sheet, PERSISTENT_RAGE) > 0 && (use(sheet, 'Rage')?.used ?? 0) > 0) options.push(PERSISTENT_RAGE);
  return options;
}

/** The sheet with every Focus Point back and the use spent, and the Hit Points it regains with a Martial Arts die that rolled `rolled`; null without a use. */
export function uncannyMetabolism(sheet: Sheet, rolled: number): { sheet: Sheet; healing: number } | null {
  const spent = spendResource(sheet, UNCANNY_METABOLISM);
  return spent.ok ? { sheet: withUsed(spent.sheet, 'Focus Points', 0), healing: classLevel(sheet, 'Monk') + rolled } : null;
}

export function persistentRage(sheet: Sheet): Sheet | null {
  const spent = spendResource(sheet, PERSISTENT_RAGE);
  return spent.ok ? withRagesRegained(spent.sheet) : null;
}

/** What comes back with no choice to make; `metabolized` when Uncanny Metabolism was used on this roll. Null when nothing does. */
export function regainedAtInitiative(sheet: Sheet, metabolized: boolean): { sheet: Sheet; lines: string[] } | null {
  let next = sheet;
  const lines: string[] = [];
  const focus = use(next, 'Focus Points');
  if (!metabolized && focus && focus.max - focus.used < PERFECT_FOCUS && hasFeature(readFeatures(sheet), 'Perfect Focus')) {
    next = withUsed(next, 'Focus Points', Math.max(0, focus.max - PERFECT_FOCUS));
    lines.push(`Perfect Focus: ${PERFECT_FOCUS} Focus Points`);
  }
  const shape = use(next, 'Wild Shape');
  if (shape && shape.used >= shape.max && classLevel(sheet, 'Druid') >= 20 && hasFeature(readFeatures(sheet), 'Archdruid')) {
    next = withUsed(next, 'Wild Shape', shape.used - 1);
    lines.push('Evergreen Wild Shape: one use of Wild Shape');
  }
  if ((use(next, 'Improve Fate')?.used ?? 0) > 0) {
    next = withUsed(next, 'Improve Fate', 0);
    lines.push('Improve Fate can be used again');
  }
  return lines.length > 0 ? { sheet: next, lines } : null;
}
