// ============================================
// The species traits a player uses, by the D&D rules (SRD 5.2.1, Character
// Origins)
//
//   • Breath Weapon (Dragonborn): in place of one attack of the Attack action,
//     a 15-foot Cone or a 30-foot Line, chosen each time; a Dexterity save
//     (DC 8 + Constitution modifier + Proficiency Bonus) against 1d10 damage
//     of the ancestry's type, 2d10 at character level 5, 3d10 at 11 and 4d10
//     at 17, half on a success.
//   • Giant Ancestry (Goliath): one boon. Fire's Burn (1d10 Fire), Frost's
//     Chill (1d6 Cold, Speed 10 feet lower until the start of the Goliath's
//     next turn) and Hill's Tumble (a Large or smaller target is Prone) follow
//     a hit; Stone's Endurance (1d12 + Constitution modifier off the damage)
//     and Storm's Thunder (1d8 Thunder to a creature within 60 feet) are
//     Reactions to damage; Cloud's Jaunt is in timedFeatures.ts.
//   • Adrenaline Rush (Orc): the Dash action as a Bonus Action, and Temporary
//     Hit Points equal to the Proficiency Bonus.
//   • Powerful Build (Goliath): Advantage on a check to end the Grappled
//     condition.
//
// Pure: a sheet in, its actions and numbers out.
// ============================================

import type { CombatAction, DamageComponent } from './actions';
import type { DamageType } from './damage';
import { readFeatures } from './featureEffects';
import { abilityModifier } from './resources';
import { speciesOf } from './species';

type Sheet = Record<string, unknown>;

const level = (sheet: Sheet) => (typeof sheet.level === 'number' ? sheet.level : 1);
const proficiency = (sheet: Sheet) => (typeof sheet.proficiencyBonus === 'number' ? sheet.proficiencyBonus : 2 + Math.floor((level(sheet) - 1) / 4));

/** The damage type of a Dragonborn's Draconic Ancestry; null for another species, or one that names no dragon. */
export function draconicAncestry(sheet: Sheet | null): DamageType | null {
  const found = speciesOf(sheet);
  if (!found?.choice) return null;
  const row = (found.species.tables?.['Draconic Ancestors'] ?? []).find((entry) => entry.dragon?.toLowerCase() === found.choice!.toLowerCase());
  return row?.damageType ? (row.damageType.toLowerCase() as DamageType) : null;
}

/** How many d10s the Breath Weapon rolls at a character level. */
export function breathWeaponDice(characterLevel: number): number {
  return characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
}

/** A Dragonborn's Breath Weapon as its two shapes; none for a sheet that does not name its dragon. */
export function breathWeaponActions(sheet: Sheet): CombatAction[] {
  const type = draconicAncestry(sheet);
  if (!type) return [];
  const damage: DamageComponent[] = [{ roll: { count: breathWeaponDice(level(sheet)), sides: 10 }, type }];
  return ([['Cone', 'cone', 15], ['Line', 'line', 30]] as const).map(([label, shape, sizeFeet]) => ({
    name: `Breath Weapon (${label})`,
    cost: 'action' as const,
    source: 'sheet' as const,
    uses: { resource: 'Breath Weapon' as const, amount: 1 },
    asAttack: true as const,
    area: { shape, sizeFeet },
    text: `In place of one attack of the Attack action: each creature in a ${sizeFeet}-foot ${label}${shape === 'line' ? ' that is 5 feet wide' : ''} makes a Dexterity save, half damage on a success.`,
    save: { ability: 'dex' as const, dc: 8 + abilityModifier(sheet, 'constitution') + proficiency(sheet), damage, halfOnSuccess: true },
  }));
}

export type GiantBoon = "Cloud's Jaunt" | "Fire's Burn" | "Frost's Chill" | "Hill's Tumble" | "Stone's Endurance" | "Storm's Thunder";
export const GIANT_BOONS: readonly GiantBoon[] = ["Cloud's Jaunt", "Fire's Burn", "Frost's Chill", "Hill's Tumble", "Stone's Endurance", "Storm's Thunder"];

/** The boon of a Goliath's Giant Ancestry: "Giant Ancestry: Fire’s Burn (Goliath)" on its sheet, or its name in brackets after the species. */
export function giantBoon(sheet: Sheet | null): GiantBoon | null {
  const found = speciesOf(sheet);
  if (!sheet || found?.species.name !== 'Goliath') return null;
  const written = [found.choice ?? '', ...readFeatures(sheet).map((feature) => feature.name)].map((name) => name.toLowerCase().replace(/’/g, "'"));
  return GIANT_BOONS.find((boon) => written.some((name) => name.includes(boon.toLowerCase()))) ?? null;
}

/** What Fire's Burn and Frost's Chill add to a hit that deals damage. */
export const GIANT_HIT_DAMAGE: Readonly<Partial<Record<GiantBoon, DamageComponent>>> = {
  "Fire's Burn": { roll: { count: 1, sides: 10 }, type: 'fire' },
  "Frost's Chill": { roll: { count: 1, sides: 6 }, type: 'cold' },
};
/** What Storm's Thunder deals back, and how far. */
export const STORMS_THUNDER: { damage: DamageComponent; feet: number } = { damage: { roll: { count: 1, sides: 8 }, type: 'thunder' }, feet: 60 };

/** Stone's Endurance: 1d12 plus the Constitution modifier off the damage, of any type. */
export function stonesEndurance(sheet: Sheet, types: readonly DamageType[]): { label: string; roll: { count: number; sides: number; bonus: number }; types: readonly DamageType[] } {
  return { label: "Stone's Endurance", roll: { count: 1, sides: 12, bonus: abilityModifier(sheet, 'constitution') }, types };
}

/** The Temporary Hit Points Adrenaline Rush gives. */
export const adrenalineRush = (sheet: Sheet): number => proficiency(sheet);

const hasTrait = (sheet: Sheet | null, trait: string) => speciesOf(sheet)?.species.traits.some((entry) => entry.name === trait) === true;
export const hasPowerfulBuild = (sheet: Sheet | null): boolean => hasTrait(sheet, 'Powerful Build');
/** Naturally Stealthy (Halfling): it can take the Hide action obscured only by a creature at least one size larger. */
export const hasNaturallyStealthy = (sheet: Sheet | null): boolean => hasTrait(sheet, 'Naturally Stealthy');

/** The uses a sheet's species traits have until a rest, for resources.ts. */
export function speciesUses(sheet: Sheet): Array<{ name: 'Breath Weapon' | 'Draconic Flight' | 'Stonecunning' | 'Giant Ancestry' | 'Large Form' | 'Adrenaline Rush'; max: number; shortRest: 'all' | 'none' }> {
  const bonus = proficiency(sheet);
  return [
    ...(draconicAncestry(sheet) ? [{ name: 'Breath Weapon' as const, max: bonus, shortRest: 'none' as const }] : []),
    ...(hasTrait(sheet, 'Draconic Flight') && level(sheet) >= 5 ? [{ name: 'Draconic Flight' as const, max: 1, shortRest: 'none' as const }] : []),
    ...(hasTrait(sheet, 'Stonecunning') ? [{ name: 'Stonecunning' as const, max: bonus, shortRest: 'none' as const }] : []),
    ...(giantBoon(sheet) ? [{ name: 'Giant Ancestry' as const, max: bonus, shortRest: 'none' as const }] : []),
    ...(hasTrait(sheet, 'Large Form') && level(sheet) >= 5 ? [{ name: 'Large Form' as const, max: 1, shortRest: 'none' as const }] : []),
    ...(hasTrait(sheet, 'Adrenaline Rush') ? [{ name: 'Adrenaline Rush' as const, max: bonus, shortRest: 'all' as const }] : []),
  ];
}
