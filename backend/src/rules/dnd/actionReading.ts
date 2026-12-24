// ============================================
// What the server reads from a stat block's actions, in plain words
//
// A Dungeon Master writes a creature's actions as sentences, and combat
// resolves what it can read of them. This says what that is, entry by entry,
// from the very actions combat runs (actionsFromStatBlock,
// statBlockSpellActions, multiattackSteps, conditionsOnHit and
// conditionsOnFailure): it reads nothing of its own, so what it says is what
// a fight does.
//
// Pure: a stat block's lists in, words out.
// ============================================

import { conditionsOnFailure, conditionsOnHit, turnLimit, type ConditionRider } from './actionConditions';
import { actionsFromStatBlock, areaOf, damageIn, saveIn, type AreaOfEffect, type AttackProfile, type CombatAction, type DamageComponent } from './actions';
import type { Ability } from './conditions';
import { multiattackSteps } from './multiattack';
import { COUNTERSPELL, FEATHER_FALL, HELLISH_REBUKE, SHIELD } from './reactionSpells';
import { findSpell } from './spells';
import { spellsCastBy, statBlockSpellActions, statBlockSpellcasting } from './statBlockSpells';

export interface ActionReading {
  /** The server resolves something of it. False: it is read as text only. */
  resolved: boolean;
  /** What the server resolves, or that it resolves nothing. */
  summary: string;
  /** What the text says that is left to the table, a sentence each. */
  left: string[];
}

export const ENTRY_LISTS = ['actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;
type Entries = Array<{ name: string; description: string }>;
export type ActionLists = Partial<Record<(typeof ENTRY_LISTS)[number], Entries>>;
export type ActionReadings = Record<(typeof ENTRY_LISTS)[number], ActionReading[]>;

export const TEXT_ONLY = 'Read as text only: the table resolves it';

/** The Reaction spells the server asks a stat block about (reactionSpells.ts). */
const ASKED = [SHIELD, COUNTERSPELL, HELLISH_REBUKE, FEATHER_FALL].map((name) => findSpell(name)?.id);

const ABILITIES: Readonly<Record<Ability, string>> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

const signed = (value: number) => (value < 0 ? `-${-value}` : `+${value}`);

function damageWords(damage: readonly DamageComponent[]): string {
  if (damage.length === 0) return 'no damage';
  return damage
    .map(({ roll, type }) => {
      const bonus = roll.bonus ?? 0;
      const dice = roll.count > 0 ? `${roll.count}d${roll.sides}${bonus ? ` ${bonus < 0 ? '-' : '+'} ${Math.abs(bonus)}` : ''}` : String(bonus);
      return type ? `${dice} ${type}` : dice;
    })
    .join(' plus ');
}

function attackWords(attack: AttackProfile): string {
  const range = attack.rangeFeet ? `range ${attack.rangeFeet.normal}${attack.rangeFeet.long ? `/${attack.rangeFeet.long}` : ''} ft` : null;
  const reach = attack.reachFeet !== undefined ? `reach ${attack.reachFeet} ft` : null;
  return [`${attack.kind === 'melee' ? 'Melee' : 'Ranged'} attack ${signed(attack.bonus)}`, [reach, range].filter(Boolean).join(' or '), damageWords(attack.damage)].filter(Boolean).join(', ');
}

const areaWords = (area: AreaOfEffect) => `${area.sizeFeet} ft ${area.shape}`;

function saveWords(action: CombatAction): string {
  const save = action.save!;
  const where = action.area ? `everyone in a ${areaWords(action.area)}${action.rangeFeet ? ` put down within ${action.rangeFeet} ft` : ''}` : 'one target';
  const damage = damageWords(save.damage);
  return [`DC ${save.dc} ${ABILITIES[save.ability]} save`, where, save.damage.length > 0 && save.halfOnSuccess ? `${damage}, half on a success` : damage].join(', ');
}

/** "Poisoned on a hit until the start of the spider's next turn", as applyRiders leaves it. */
function conditionWords(rider: ConditionRider, when: string): string {
  const size = rider.largest && rider.largest !== 'Gargantuan' ? ` (${rider.largest} or smaller)` : '';
  const ends = turnLimit(rider) ? ` until the ${rider.until}` : rider.repeats ? ', with a new save at the end of each of its turns' : '';
  return `${rider.condition} on a ${when}${size}${ends}`;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** What combat makes of every entry of a stat block's action lists, in the lists' own order. */
export function readStatBlockActions(lists: ActionLists): ActionReadings {
  const all = [...actionsFromStatBlock(lists), ...statBlockSpellActions(lists)];
  const names = all.map((action) => action.name);
  const casting = statBlockSpellcasting(lists);
  let index = 0;
  const read = (list: (typeof ENTRY_LISTS)[number]) => (lists[list] ?? []).map((entry) => readingOf(all[index++], entry, list));

  const readingOf = (action: CombatAction, entry: Entries[number], list: (typeof ENTRY_LISTS)[number]): ActionReading => {
    const text = action.text ?? '';
    const said: string[] = [];
    const left: string[] = [];

    if (action.attack) {
      said.push(attackWords(action.attack), ...conditionsOnHit(text).map((rider) => conditionWords(rider, 'hit')));
      const also = saveIn(text);
      if (also) left.push(`The DC ${also.dc} ${ABILITIES[also.ability]} save it also names is left to the table`);
      if (damageIn(text, true).length > action.attack.damage.length) left.push('Damage other than the hit’s own is left to the table');
    } else if (action.save) {
      said.push(saveWords(action), ...conditionsOnFailure(text).map((rider) => conditionWords(rider, 'failed save')));
      const area = action.area ? null : areaOf(text, true);
      if (area) left.push(`Who is in its ${areaWords(area)} is left to the table: the server takes one target at a time`);
      if (damageIn(text, true).length > action.save.damage.length) left.push('Damage that depends on something else is left to the table');
    }
    // What a use costs is counted only for what the server resolves.
    if (said.length > 0) {
      if (action.recharge) said.push(`Recharge ${action.recharge === 6 ? '6' : `${action.recharge}-6`}`);
      if (action.perDay) said.push(`${plural(action.perDay, 'use')} a day`);
    }

    // The steps the attack menu offers a Multiattack, or a Legendary Action that is one.
    const steps = /^multiattack/i.test(action.name) || action.cost === 'legendary' ? multiattackSteps(text, names) : null;
    if (steps) {
      const step = ({ count, choices }: (typeof steps)[number]) => `${count} × ${choices.map((choice) => names[choice].replace(/\s*\(.*$/, '')).join(' or ')}`;
      said.push(`Multiattack: ${steps.map(step).join(', ')}`);
    }

    if (casting && action.name === casting.entry && /^spellcasting\b/i.test(entry.name.trim())) {
      const spells = all.filter((made) => made.source === 'spell');
      if (spells.length > 0) {
        said.push(`Casts ${spells.map((made) => `${made.name}${made.perDay ? ` (${made.perDay} a day)` : ''}`).join(', ')}`);
        said.push(casting.spellSaveDC === null ? 'no spell save DC read' : `spell save DC ${casting.spellSaveDC}`);
        if (casting.spellAttackBonus !== null) said.push(`spell attack ${signed(casting.spellAttackBonus)}`);
      }
    } else if (list === 'reactions') {
      const asked = spellsCastBy(entry).filter((id) => ASKED.includes(id));
      if (asked.length > 0) said.push(`Asks when it could cast ${asked.map((id) => findSpell(id)!.name).join(' or ')}${action.perDay ? ` (${action.perDay} a day)` : ''}`);
    }

    return said.length > 0 ? { resolved: true, summary: said.join('; '), left } : { resolved: false, summary: TEXT_ONLY, left: [] };
  };

  // In the order actionsFromStatBlock lists them.
  const actions = read('actions');
  const bonusActions = read('bonusActions');
  const reactions = read('reactions');
  return { actions, bonusActions, reactions, legendaryActions: read('legendaryActions') };
}
