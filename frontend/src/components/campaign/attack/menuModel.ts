// ============================================
// What the attack menu shows, and in what order
//
// The server lists a creature's actions in one flat list. A caster has thirty
// or more, so the menu groups them (weapons, cantrips, spells by level,
// features), puts what was used lately first, says what each costs, and sets
// apart what cannot be used now, with the reason.
//
// Pure, but for the few lines at the end that keep what was used in this
// browser.
// ============================================

import type { CombatActionSummary, TurnState } from '@/types';
import { optionalStorage } from '@/utils/optionalStorage';

export type Area = NonNullable<NonNullable<CombatActionSummary['save']>['area']>;

export interface Creature {
  id: string;
  name: string;
  /** Dead: left out of a spell's targets until the caster asks for it. */
  dead?: boolean;
  /** On the other side: left out of the lists of whom a spell helps. */
  foe?: boolean;
}

export const signed = (bonus: number) => (bonus >= 0 ? `+${bonus}` : String(bonus));

export const ABILITY_LABELS = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
} as const;

// ── What an action does, in a line ─────────────────────────────────────────

/** A spell cast on creatures it chooses: how many, and how far. */
function buffText(buff: NonNullable<CombatActionSummary['buff']>): string {
  const reach =
    buff.rangeFeet <= 0 ? 'self' : buff.rangeFeet <= 5 ? 'touch' : `range ${buff.rangeFeet} ft`;
  if (buff.self) return `on yourself · ${reach}`;
  const more = buff.perSlotLevel > 0 ? `, ${buff.perSlotLevel} more a slot level above` : '';
  return `on up to ${buff.maxTargets} ${buff.maxTargets === 1 ? 'creature' : 'creatures'}${more} · ${reach}`;
}

/** A spell made with `combat.cast`: what it does, how far and how long. */
function castText(cast: NonNullable<CombatActionSummary['cast']>): string {
  const reach = cast.self
    ? 'on yourself'
    : cast.rangeFeet <= 0
      ? 'self'
      : cast.rangeFeet <= 5
        ? 'touch'
        : `range ${cast.rangeFeet} ft`;
  return [
    cast.kind === 'text' ? 'the table plays its text' : '',
    reach,
    /instantaneous/i.test(cast.duration) ? '' : cast.duration.replace(/^Concentration, /, ''),
    cast.ritual ? 'Ritual' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function rangeText(attack: NonNullable<CombatActionSummary['attack']>): string {
  const range = attack.rangeFeet;
  const far =
    range && (range.long ? `range ${range.normal}/${range.long} ft` : `range ${range.normal} ft`);
  // A Thrown weapon has both.
  if (attack.kind === 'melee')
    return `reach ${attack.reachFeet ?? 5} ft${far ? `, thrown ${far}` : ''}`;
  return far ?? 'ranged';
}

function attackText(attack: NonNullable<CombatActionSummary['attack']>): string {
  return `${signed(attack.bonus)} to hit · ${rangeText(attack)}${attack.damage ? ` · ${attack.damage}` : ''}`;
}

/** A spell that leaves an area: its size, and that it lasts on the map. */
function zoneText(zone: NonNullable<CombatActionSummary['zone']>): string {
  const reach = zone.follows ? 'round you' : `range ${zone.rangeFeet} ft`;
  if (zone.wall) {
    return `a wall up to ${zone.wall.lineFeet} ft long or a ring ${zone.wall.ringFeet} ft across · ${reach}${zone.wall.blocks ? ' · nothing moves through it' : ''}`;
  }
  return `${zone.sizeFeet} ft ${zone.shape} · ${reach} · stays on the map${zone.visual ? ' (drawn only)' : ''}`;
}

export function saveText(save: NonNullable<CombatActionSummary['save']>): string {
  const parts = [`DC ${save.dc} ${ABILITY_LABELS[save.ability]} save`];
  if (save.damage) parts.push(save.halfOnSuccess ? `${save.damage}, half on a save` : save.damage);
  if (save.area)
    parts.push(
      `${save.area.sizeFeet} ft ${save.area.shape}${save.area.fromCaster ? ' from you' : ''}`
    );
  return parts.join(' · ');
}

/** What an action does, with its range and the uses it has left. */
export function describe(action: CombatActionSummary): string {
  const what = action.attack
    ? attackText(action.attack)
    : action.buff
      ? buffText(action.buff)
      : action.heal
        ? `heals ${action.heal.dice} · ${action.heal.rangeFeet <= 5 ? 'touch' : `range ${action.heal.rangeFeet} ft`}`
        : action.darts
          ? `${action.darts.count} darts, ${action.darts.damage} each · no roll · range ${action.darts.rangeFeet} ft`
          : action.save
            ? `${saveText(action.save)}${action.zone ? ' · stays on the map' : ''}`
            : action.zone
              ? zoneText(action.zone)
              : action.cast
                ? castText(action.cast)
                : '';
  const uses = [
    action.legendary &&
      `Legendary, ${action.legendary.max - action.legendary.used}/${action.legendary.max} left`,
    action.perDay && `${action.perDay.left}/${action.perDay.max} a day left`,
    action.perLongRest &&
      `no slot, ${action.perLongRest.left}/${action.perLongRest.max} left until a Long Rest`,
  ].filter(Boolean);
  return [what, ...uses].filter(Boolean).join(' · ');
}

/** The area an action is aimed with: its save's, or the one it leaves on the map (a wall is placed with its picker). */
export function areaOf(action: CombatActionSummary): Area | null {
  if (action.save?.area) return action.save.area;
  const zone = action.zone;
  return zone && zone.shape !== 'wall' ? { shape: zone.shape, sizeFeet: zone.sizeFeet } : null;
}

/** A levelled spell cast with a slot: a stat block's spell, or a sheet's granted one, takes none. */
export const takesSlot = (action: CombatActionSummary) =>
  action.spell !== null && action.spell.level > 0 && !action.spell.noSlot;

// ── What it costs ──────────────────────────────────────────────────────────

const COSTS: Record<CombatActionSummary['cost'], string> = {
  action: 'Action',
  bonusAction: 'Bonus Action',
  reaction: 'Reaction',
  legendary: 'Legendary',
};

/** The cost of an action, as its marks: what of the turn it takes, and the lowest slot. */
export function costMarks(action: CombatActionSummary): string[] {
  return [
    action.free || action.cast?.free ? 'No action' : (action.cast?.longer ?? COSTS[action.cost]),
    ...(takesSlot(action) ? [`Slot ${action.spell!.level}+`] : []),
    ...(action.spell?.concentration ? ['Concentration'] : []),
  ];
}

// ── What can be used now ───────────────────────────────────────────────────

/** What the menu knows of the moment it is opened in. */
export interface Moment {
  /** The turn as spent so far, when the attacker is the one acting; null when it is not, or outside a fight. */
  turn: TurnState | null;
  reactionSpent: boolean;
  /** How many attacks its Attack action makes; null when the server does not count them (a stat block). */
  attacksPerAction: number | null;
  /** How far the target is, as the server measures it; null when it is not known. */
  distanceFeet: number | null;
  /** It stands in a Silence, where a spell with a Verbal component cannot be cast. */
  silenced: boolean;
  raging: boolean;
  /** It has cast a spell with a spell slot this turn, which allows one. */
  slotCast?: boolean;
  metamagic: readonly string[];
}

export interface Unavailable {
  reason: string;
  /** The server refuses it. What it does not refuse (an action already taken) can still be opened: the DM may allow it. */
  refused: boolean;
}

const refused = (reason: string): Unavailable => ({ reason, refused: true });
const against = (reason: string): Unavailable => ({ reason, refused: false });

/** How far an action reaches one creature, in feet; null when it is not aimed at one, or does not say. */
export function reachOf(action: CombatActionSummary): number | null {
  if (action.attack) {
    const { kind, reachFeet, rangeFeet } = action.attack;
    const far = rangeFeet ? (rangeFeet.long ?? rangeFeet.normal) : null;
    return kind === 'melee' ? Math.max(reachFeet ?? 5, far ?? 0) : far;
  }
  if (action.heal) return Math.max(5, action.heal.rangeFeet);
  if (action.darts) return action.darts.rangeFeet;
  if (action.buff) return action.buff.self ? null : Math.max(5, action.buff.rangeFeet);
  if (action.cast) {
    const { kind, self, others, point, maxTargets, rangeFeet } = action.cast;
    // One that can be cast on its caster too is never out of range of the menu.
    return kind === 'text' || self || point || !others || maxTargets !== 1
      ? null
      : Math.max(5, rangeFeet);
  }
  if (action.zone) {
    return action.zone.follows || action.zone.shape === 'wall' || action.zone.rangeFeet <= 0
      ? null
      : action.zone.rangeFeet;
  }
  const save = action.save;
  // An area that starts at its caster is aimed, not put on the target.
  if (!save || !save.rangeFeet || save.area?.fromCaster) return null;
  if (save.area && !['sphere', 'cylinder', 'cube'].includes(save.area.shape)) return null;
  return save.rangeFeet;
}

/**
 * The actions, with each step of a Multiattack that can be one of several
 * attacks offering first those that reach the target: a Scout 70 feet away
 * shoots its Longbow, and does not swing the Shortsword its text names first.
 */
export function reachingFirst(
  actions: readonly CombatActionSummary[],
  distanceFeet: number | null
): CombatActionSummary[] {
  if (distanceFeet === null) return [...actions];
  const beyond = (index: number) => {
    const made = actions.find((action) => action.index === index);
    return Number(distanceFeet > ((made && reachOf(made)) ?? Infinity));
  };
  return actions.map((action) =>
    action.multiattack
      ? {
          ...action,
          multiattack: action.multiattack.map((step) => ({
            ...step,
            choices: [...step.choices].sort((a, b) => beyond(a) - beyond(b)),
          })),
        }
      : action
  );
}

/** Why an action cannot be used now, or null when it can. */
export function unavailable(action: CombatActionSummary, moment: Moment): Unavailable | null {
  if (takesSlot(action) && action.spell!.slotLevels.length === 0)
    return refused('No spell slot left');
  if (action.recharge && !action.recharge.ready) return refused('Not recharged');
  if (action.perDay && action.perDay.left <= 0) return refused('No use left today');
  if (action.perLongRest && action.perLongRest.left <= 0)
    return refused('No use left until a Long Rest');
  if (action.legendary && action.legendary.used >= action.legendary.max)
    return refused('No Legendary Action left this round');
  if (action.spell && moment.raging) return refused('No spells while raging');

  const reach = reachOf(action);
  if (reach !== null && moment.distanceFeet !== null) {
    const far =
      action.spell && moment.metamagic.includes('distant') ? Math.max(30, reach * 2) : reach;
    if (moment.distanceFeet > far)
      return refused(`Out of range: ${moment.distanceFeet} ft away, reaches ${far} ft`);
  }
  if (action.spell?.verbal && moment.silenced && !moment.metamagic.includes('subtle'))
    return against('Silenced: it has a Verbal component');
  if (moment.slotCast && takesSlot(action))
    return against('One spell slot a turn: already used on a spell');

  if (action.cost === 'reaction')
    return moment.reactionSpent ? against('Reaction already used') : null;
  const turn = moment.turn;
  if (action.cast?.free) return null;
  if (action.cast?.longer && turn) return refused(`Takes ${action.cast.longer} to cast`);
  if (!turn) return null;
  if (action.cost === 'bonusAction')
    return turn.bonusAction ? against('Bonus Action already used') : null;
  if (action.cost !== 'action' || !turn.action) return null;
  const weapon = action.attack !== null && action.spell === null;
  if (weapon || action.multiattack) {
    // What follows an attack (Cleave, the Light weapon's, Flurry of Blows) is under the weapon.
    if ((action.extras ?? []).length > 0) return null;
    if (turn.action === 'Attack') {
      const most = moment.attacksPerAction;
      return most !== null && turn.attacks >= most
        ? against(most === 1 ? 'Attack already made' : `All ${most} attacks made`)
        : null;
    }
  }
  if (action.spell && moment.metamagic.includes('quickened') && !turn.bonusAction) return null;
  return against(`Action already used: ${turn.action}`);
}

/** How far the Help action reaches, against an enemy or to give first aid: within 5 feet of the helper. */
export const HELP_FEET = 5;

/** Why the Help action cannot be taken against the target now, as the list says it; nothing when it can. */
export function helpUnavailable(moment: Moment): { spent?: string; refused?: true } {
  if (moment.distanceFeet !== null && moment.distanceFeet > HELP_FEET) {
    return {
      spent: `Out of range: ${moment.distanceFeet} ft away, reaches ${HELP_FEET} ft`,
      refused: true,
    };
  }
  return moment.turn?.action ? { spent: `Action already used: ${moment.turn.action}` } : {};
}

// ── Groups ─────────────────────────────────────────────────────────────────

export interface MenuGroup {
  key: string;
  label: string;
  actions: CombatActionSummary[];
}

const isMultiattack = (action: CombatActionSummary) => (action.multiattack ?? []).length > 0;

/**
 * The actions the menu lists for what it is open on: a creature, or an empty
 * square, which only an area can be aimed at. A reaction spell of a sheet
 * (Shield, Counterspell, Hellish Rebuke) is left out: the server offers it
 * when its trigger comes.
 */
export function offered(
  actions: readonly CombatActionSummary[],
  atSquare: boolean
): CombatActionSummary[] {
  return actions.filter((action) => {
    if (action.cost === 'reaction' && action.spell && !action.spell.noSlot) return false;
    if (atSquare) {
      // A teleport or a summoning goes to a square; a spell for creatures does not.
      if (action.cast) return action.cast.point === true || action.cast.maxTargets === 0;
      // An area round its caster (Spirit Guardians) is not aimed at a square.
      return !action.zone?.follows && (Boolean(action.save?.area) || action.zone !== undefined);
    }
    return (
      (action.cast !== undefined && !action.cast.point) ||
      isMultiattack(action) ||
      action.attack !== null ||
      action.save !== null ||
      action.zone !== undefined ||
      action.heal !== undefined ||
      action.darts !== undefined ||
      action.buff !== undefined
    );
  });
}

function groupOf(action: CombatActionSummary): { key: string; label: string; order: number } {
  if (action.cost === 'legendary')
    return { key: 'legendary', label: 'Legendary Actions', order: 20 };
  if (action.followUp) return { key: 'running', label: 'Spells you keep going', order: 0 };
  if (action.cost === 'reaction') return { key: 'reactions', label: 'Reactions', order: 21 };
  if (action.spell) {
    const { level } = action.spell;
    return level === 0
      ? { key: 'cantrips', label: 'Cantrips', order: 2 }
      : { key: `level-${level}`, label: `Level ${level} spells`, order: 2 + level };
  }
  if (action.attack || isMultiattack(action)) return { key: 'weapons', label: 'Weapons', order: 1 };
  return { key: 'features', label: 'Features and other actions', order: 19 };
}

/** What a creature used from the menu: how often each action, by name, and when last. */
export type Uses = Record<string, { count: number; last: number }>;

/** How many of the actions used last are put first. */
const LATELY = 3;
/** With fewer entries than this, everything is in sight and nothing is moved to the top. */
const FEW = 7;

/** The actions in groups, what was used lately first, and what was used most first within a group. */
export function grouped(actions: readonly CombatActionSummary[], uses: Uses): MenuGroup[] {
  const lately =
    actions.length < FEW
      ? []
      : actions
          .filter((action) => uses[action.name])
          .sort((a, b) => uses[b.name].last - uses[a.name].last)
          .slice(0, LATELY);
  const groups = new Map<string, MenuGroup & { order: number }>();
  for (const action of actions) {
    if (lately.includes(action)) continue;
    const { key, label, order } = groupOf(action);
    const group = groups.get(key) ?? { key, label, order, actions: [] };
    group.actions.push(action);
    groups.set(key, group);
  }
  const often = (action: CombatActionSummary) => uses[action.name]?.count ?? 0;
  return [
    ...(lately.length > 0 ? [{ key: 'lately', label: 'Used lately', actions: lately }] : []),
    ...[...groups.values()]
      .sort((a, b) => a.order - b.order)
      .map(({ key, label, actions: list }) => ({
        key,
        label,
        actions: [...list].sort((a, b) => often(b) - often(a)),
      })),
  ];
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f’']/g, '');

/** Whether an action answers what was typed: every word, in its name, its group or what it does. */
export function matches(action: CombatActionSummary, typed: string): boolean {
  const text = plain(
    [action.name, groupOf(action).label, describe(action), ...costMarks(action)].join(' ')
  );
  return plain(typed)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

// ── What was used, kept in this browser ────────────────────────────────────

const USES_KEY = 'insulam.attackMenu.uses';
/** Creatures remembered; the one used longest ago is forgotten first. */
const MOST_CREATURES = 40;

function readAll(): Record<string, Uses> {
  try {
    const stored: unknown = JSON.parse(optionalStorage.getItem(USES_KEY) ?? '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, Uses>)
      : {};
  } catch {
    return {};
  }
}

/** What this creature used from the menu, in this browser. */
export function usesOf(creature: string): Uses {
  const stored: unknown = readAll()[creature];
  if (!stored || typeof stored !== 'object') return {};
  return Object.fromEntries(
    Object.entries(stored as Uses).filter(
      ([, use]) => Number.isFinite(use?.count) && Number.isFinite(use?.last)
    )
  );
}

/** Remember that a creature used an action. */
export function rememberUse(creature: string, action: string, now = Date.now()): void {
  const all = readAll();
  const uses = usesOf(creature);
  all[creature] = { ...uses, [action]: { count: (uses[action]?.count ?? 0) + 1, last: now } };
  const newest = (entry: Uses) =>
    Math.max(0, ...Object.values(entry ?? {}).map((use) => use?.last ?? 0));
  const kept = Object.entries(all)
    .sort(([, a], [, b]) => newest(b) - newest(a))
    .slice(0, MOST_CREATURES);
  optionalStorage.setItem(USES_KEY, JSON.stringify(Object.fromEntries(kept)));
}
