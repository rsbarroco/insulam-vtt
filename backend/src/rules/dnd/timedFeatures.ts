// ============================================
// Features used from the menu that last, move their creature or touch others,
// by the D&D rules (SRD 5.2.1)
//
// Each is a row: whose it is, what it costs, and what it does. They are listed
// among a character's actions and made with `combat.cast`, as a spell of the
// same kind is: a feature that lasts is kept on its creature's token with the
// spells it keeps going (runningSpells.ts), its effect on numbers read from
// FEATURE_EFFECTS as a spell's is from castEffects.ts. None is a spell: it
// takes no slot, no Counterspell answers it and Dispel Magic does not end it.
//
// Pure: a sheet and what its token carries in, actions out.
// ============================================

import type { CombatAction } from './actions';
import type { CastEffect } from './castEffects';
import type { DamageType } from './damage';
import { hasFeat } from './feats';
import { hasFeature, readFeatures } from './featureEffects';
import { abilityModifier, classLevel, resourcesOf, spendResource, type ResourceName } from './resources';
import { giantBoon } from './speciesActions';
import { slotsLeft, withSlotSpent, type SheetSpellcasting } from './spells';
import { DIVINE_INTERVENTION, interventionSpells } from './divineIntervention';

type Sheet = Record<string, unknown>;

const ALL_BUT = (...left: DamageType[]): DamageType[] =>
  (['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const).filter((type) => !left.includes(type));

/** What each feature does to the numbers of its creature while it lasts, by the id its effect is kept under. */
export const FEATURE_EFFECTS: Readonly<Record<string, CastEffect>> = {
  'draconic-flight': { speed: { fly: 'own' } },
  stonecunning: {},
  'large-form': { checks: { mode: 'advantage', abilities: ['str'] }, speed: { add: 10 }, grows: 2 },
  'dragon-wings': { speed: { fly: 60 } },
  'superior-defense': { resist: ALL_BUT('force') },
  'holy-nimbus': { savesFrom: { types: ['fiend', 'undead'], mode: 'advantage' } },
  'smite-of-protection': {},
  // Blink, on the turns its creature is on the Ethereal Plane (websocket/handlers/spellTurns.ts).
  // Hurl Through Hell, until the end of the Warlock's next turn.
  'hurl-through-hell': { away: 'in the Lower Planes', vanishes: true },
  'blink-away': { away: 'on the Ethereal Plane', vanishes: true },
  'merge-with-shadows': { conditions: ['Invisible'], endsOn: ['attack', 'cast', 'damage', 'act'] },
};

/** The features that end when their creature has the Incapacitated condition. */
export const ENDED_BY_INCAPACITATED: ReadonlySet<string> = new Set(['draconic-flight', 'superior-defense']);

/** Whether an effect kept on a token is a feature's, and no spell. */
export const isFeatureEffect = (id: string | null | undefined): boolean => !!id && id in FEATURE_EFFECTS;

export interface TimedFeature {
  id: string;
  name: string;
  cost: 'action' | 'bonusAction' | 'free';
  has: (sheet: Sheet) => boolean;
  /** The use it spends, and how many of it. */
  uses?: { resource: ResourceName; amount: number };
  /** How long it lasts, in rounds. */
  rounds?: number;
  /** It teleports its creature this far, to an unoccupied space it can see. */
  teleport?: number;
  /** The creatures it is used on, and how far. */
  targets?: (sheet: Sheet) => { most: number; feet: number; others?: true };
  choice?: (sheet: Sheet) => { label: string; options: string[] } | null;
  text: string;
}

const named = (feature: string) => (sheet: Sheet) => hasFeature(readFeatures(sheet), feature) || readFeatures(sheet).some((entry) => entry.name.replace(/’/g, "'").replace(/\s*\(.*\)$/, '').toLowerCase() === feature.toLowerCase());
const holds = (resource: ResourceName) => (sheet: Sheet) => resourcesOf(sheet).some((entry) => entry.name === resource);

/** How many uses of Wild Shape a Druid has left. */
const wildShapesLeft = (sheet: Sheet) => {
  const own = resourcesOf(sheet).find((entry) => entry.name === 'Wild Shape');
  return own ? own.max - own.used : 0;
};

export const TIMED_FEATURES: readonly TimedFeature[] = [
  {
    id: 'draconic-flight', name: 'Draconic Flight', cost: 'bonusAction', has: holds('Draconic Flight'), uses: { resource: 'Draconic Flight', amount: 1 }, rounds: 100,
    text: 'Spectral wings last for 10 minutes, or until you retract them or are Incapacitated: a Fly Speed equal to your Speed.',
  },
  {
    id: 'stonecunning', name: 'Stonecunning', cost: 'bonusAction', has: holds('Stonecunning'), uses: { resource: 'Stonecunning', amount: 1 }, rounds: 100,
    text: 'Tremorsense with a range of 60 feet for 10 minutes, while you are on or touching a stone surface.',
  },
  {
    id: 'clouds-jaunt', name: "Cloud's Jaunt", cost: 'bonusAction', has: (sheet) => giantBoon(sheet) === "Cloud's Jaunt", uses: { resource: 'Giant Ancestry', amount: 1 }, teleport: 30,
    text: 'You magically teleport up to 30 feet to an unoccupied space you can see.',
  },
  {
    id: 'large-form', name: 'Large Form', cost: 'bonusAction', has: holds('Large Form'), uses: { resource: 'Large Form', amount: 1 }, rounds: 100,
    text: 'Your size is Large for 10 minutes or until you end it, if the space is there: Advantage on Strength checks, and your Speed is 10 feet higher.',
  },
  {
    id: 'dragon-wings', name: 'Dragon Wings', cost: 'bonusAction', has: holds('Dragon Wings'), uses: { resource: 'Dragon Wings', amount: 1 }, rounds: 600,
    text: 'Draconic wings last for 1 hour or until you dismiss them: a Fly Speed of 60 feet. With the use spent, 3 Sorcery Points restore it.',
  },
  {
    id: 'superior-defense', name: 'Superior Defense', cost: 'free', has: (sheet) => classLevel(sheet, 'Monk') >= 18 && named('Superior Defense')(sheet), uses: { resource: 'Focus Points', amount: 3 }, rounds: 10,
    text: 'At the start of your turn, for 3 Focus Points: Resistance to all damage except Force damage for 1 minute, or until you are Incapacitated.',
  },
  {
    id: 'holy-nimbus', name: 'Holy Nimbus', cost: 'bonusAction', has: holds('Holy Nimbus'), uses: { resource: 'Holy Nimbus', amount: 1 }, rounds: 100,
    text: 'For 10 minutes or until you end it: Advantage on saves a Fiend or an Undead forces on you; an enemy that starts its turn in your Aura of Protection takes Radiant damage equal to your Charisma modifier plus your Proficiency Bonus; and the aura is sunlight. With the use spent, a level 5 spell slot restores it.',
  },
  {
    id: 'nature-magician', name: 'Nature Magician', cost: 'free', has: holds('Nature Magician'), uses: { resource: 'Nature Magician', amount: 1 },
    choice: (sheet) => {
      const most = Math.min(4, wildShapesLeft(sheet));
      return most > 0 ? { label: 'Uses of Wild Shape', options: Array.from({ length: most }, (_, index) => natureMagicianOption(index + 1)) } : null;
    },
    text: 'Uses of Wild Shape become a single spell slot, 2 spell levels for each use. Once until a Long Rest.',
  },
  {
    id: 'divine-intervention', name: DIVINE_INTERVENTION, cost: 'free', has: holds(DIVINE_INTERVENTION),
    choice: (sheet) => {
      const options = interventionSpells(sheet);
      return options.length > 0 ? { label: 'Spell', options } : null;
    },
    text: 'Choose any Cleric spell of level 5 or lower that is not cast with a Reaction: it is then among your actions, cast as a Magic action without a spell slot or Material components. Once until a Long Rest, spent as the spell is cast.',
  },
  {
    id: 'blink-steps', name: 'Blink Steps', cost: 'free', has: (sheet) => hasFeat(readFeatures(sheet), 'Boon of Dimensional Travel'), teleport: 30,
    text: 'Immediately after you take the Attack action or the Magic action, you teleport up to 30 feet to an unoccupied space you can see.',
  },
  {
    id: 'merge-with-shadows', name: 'Merge with Shadows', cost: 'bonusAction', has: (sheet) => hasFeat(readFeatures(sheet), 'Boon of the Night Spirit'),
    text: 'While within Dim Light or Darkness, you have the Invisible condition until you take an action, a Bonus Action or a Reaction.',
  },
  {
    id: 'gift-of-the-protectors', name: 'Gift of the Protectors', cost: 'free', has: named('Gift of the Protectors'),
    targets: (sheet) => ({ most: Math.max(1, abilityModifier(sheet, 'charisma')), feet: 5 }),
    text: 'The names on the page of your Book of Shadows, in place of those written before. When a named creature is reduced to 0 Hit Points but not killed outright, it drops to 1 Hit Point instead, once until you finish a Long Rest.',
  },
];

export const natureMagicianOption = (uses: number): string => `${uses} ${uses === 1 ? 'use' : 'uses'}: a level ${uses * 2} slot`;

/** The row of a feature an action uses. */
export const timedFeature = (id: string | undefined): TimedFeature | null => TIMED_FEATURES.find((row) => row.id === id) ?? null;

/** The timed features of a sheet, as actions made with `combat.cast`. */
export function timedFeatureActions(sheet: Sheet): CombatAction[] {
  return TIMED_FEATURES.flatMap((row): CombatAction[] => {
    if (!row.has(sheet)) return [];
    const restore = restoreOption(row.id, sheet);
    const choice = restore ? { label: 'Its use is spent', options: [restore] } : row.choice?.(sheet);
    if (row.choice && !choice) return [];
    const targets = row.targets?.(sheet);
    return [
      {
        name: row.name,
        cost: row.cost === 'free' ? 'action' : row.cost,
        source: 'sheet',
        feature: { id: row.id, ...(row.cost === 'free' ? { free: true as const } : {}), ...(row.teleport ? { point: true as const } : {}), ...(row.rounds ? { rounds: row.rounds } : {}) },
        ...(row.uses ? { uses: row.uses } : {}),
        rangeFeet: row.teleport ?? targets?.feet ?? 0,
        text: row.text,
        cast: {
          kind: 'feature',
          maxTargets: targets?.most ?? (row.teleport ? 0 : 1),
          ...(targets ? (targets.others ? { others: true as const } : {}) : row.teleport ? {} : { self: true as const }),
          ...(choice ? { choice } : {}),
        },
      },
    ];
  });
}

/** A spent use a feature can be given back by another cost (no action): 3 Sorcery Points, a level 5 spell slot. */
const RESTORED_BY: Readonly<Record<string, { points: number } | { slot: number }>> = {
  'dragon-wings': { points: 3 },
  'holy-nimbus': { slot: 5 },
};

/** What brings back the spent use of a feature, as its option in the menu; null while the use is there, or when nothing left can. */
export function restoreOption(id: string, sheet: Sheet): string | null {
  const row = timedFeature(id);
  const by = RESTORED_BY[id];
  const own = row?.uses && resourcesOf(sheet).find((entry) => entry.name === row.uses!.resource);
  if (!by || !own || own.used < own.max) return null;
  if ('points' in by) {
    const points = resourcesOf(sheet).find((entry) => entry.name === 'Sorcery Points');
    return points && points.max - points.used >= by.points ? `Spend ${by.points} Sorcery Points` : null;
  }
  return slotsLeft(sheet as SheetSpellcasting)[by.slot] ? `Expend a level ${by.slot} spell slot` : null;
}

type Change = { ok: true; sheet: Sheet; note?: string } | { ok: false; reason: string };

/** The sheet with what a feature costs spent: its use, or what restores it when that is spent, or Nature Magician's uses of Wild Shape for a slot. */
export function spendFeature(id: string, sheet: Sheet, choice?: string): Change {
  const row = timedFeature(id);
  if (!row) return { ok: false, reason: 'The sheet has no such feature' };
  if (id === 'nature-magician') {
    const uses = Number(/^\d/.exec(choice ?? '')?.[0] ?? 0);
    const level = uses * 2;
    const shaped = spendResource(sheet, 'Wild Shape', uses);
    if (uses < 1 || !shaped.ok) return { ok: false, reason: shaped.ok ? 'Choose how many uses of Wild Shape to convert' : shaped.reason };
    const casting = (shaped.sheet.spellcasting ?? {}) as { slots?: Record<string, { total?: number; expended?: number }> };
    const slot = casting.slots?.[String(level)];
    const expended = Math.floor(slot?.expended ?? 0);
    // The sheet counts slots as expended out of a total, so one must be expended to come back.
    if (!slot || expended <= 0) return { ok: false, reason: `No level ${level} spell slot is expended to give back` };
    const marked = spendResource({ ...shaped.sheet, spellcasting: { ...casting, slots: { ...casting.slots, [String(level)]: { ...slot, expended: expended - 1 } } } }, 'Nature Magician');
    return marked.ok ? { ok: true, sheet: marked.sheet, note: `${uses} ${uses === 1 ? 'use' : 'uses'} of Wild Shape become a level ${level} spell slot` } : marked;
  }
  if (!row.uses) return { ok: true, sheet };
  const option = restoreOption(id, sheet);
  const by = option ? RESTORED_BY[id] : undefined;
  if (by && 'points' in by) {
    // Restored, and spent again at once: only the points are gone.
    const spent = spendResource(sheet, 'Sorcery Points', by.points);
    return spent.ok ? { ok: true, sheet: spent.sheet, note: `${by.points} Sorcery Points restored its use` } : spent;
  }
  if (by && 'slot' in by) {
    const spent = withSlotSpent(sheet as SheetSpellcasting, by.slot) as Sheet | null;
    return spent ? { ok: true, sheet: spent, note: `a level ${by.slot} spell slot restored its use` } : { ok: false, reason: `No level ${by.slot} spell slot left` };
  }
  const spent = spendResource(sheet, row.uses.resource, row.uses.amount);
  return spent.ok ? { ok: true, sheet: spent.sheet } : spent;
}
