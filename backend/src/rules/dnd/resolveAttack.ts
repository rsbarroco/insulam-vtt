// ============================================
// Resolving one attack, by the D&D rules
//
// Everything the rules ask of an attack roll, in order: can the attacker
// act, is the target in reach or range and not behind total cover, what do
// the conditions of both and the distance do to the roll, the roll against
// Armor Class with cover, and on a hit the damage, doubled dice on a
// Critical Hit, through the target's defences and Temporary Hit Points.
//
// Pure: the caller loads the two creatures and the board, and stores what
// comes back. Nothing here reads or writes anything.
// ============================================

import { coverWith, distanceFeet, type BoardHeights, type Bystander, type Cover, type Scenery, type Standing } from '../../utils/boardSight';
import type { CombatAction, DamageComponent } from './actions';
import { attackModifiers, canAct, readConditions } from './conditions';
import { attackRoll, coverBonus, rollDie, rollMode, type AttackOutcome, type RollDie, type RollMode } from './d20';
import { lucky } from './species';
import type { DamageReduction } from './reactions';
import { atLeastThree } from './feats';
import { rerollD20 } from './heroicInspiration';
import { adjustedDamage, applyDamage, rerollLowest, rollDamage, type DamageType, type Defences, type HitPoints, type RolledDamage } from './damage';

export interface Combatant {
  name: string;
  standing: Standing;
  /** Null when the creature has no sheet or stat block that gives one. */
  armorClass: number | null;
  /** Null when the creature tracks no hit points. */
  hp: HitPoints | null;
  /** Condition names as the token carries them. */
  conditions: readonly string[];
  /** Exhaustion level, when the sheet tracks one. */
  exhaustion?: number;
  /** Strength and Dexterity scores, when a sheet gives them: a Heavy weapon asks 13. */
  scores?: { str: number | null; dex: number | null };
  defences?: Defences;
  /** A Halfling's Luck: a 1 on its d20 is rolled again. */
  lucky?: boolean;
  /** A Barbarian's Danger Sense: Advantage on Dexterity saving throws unless Incapacitated. */
  dangerSense?: boolean;
  /** A Rogue's or Monk's Evasion: no damage on a successful Dexterity save for half, half on a failed one, unless Incapacitated. */
  evasion?: boolean;
  /** Half Cover a feature gives it, and which (Smite of Protection). */
  shelter?: string | null;
}

/** The cover between two creatures, Half at least for one a feature shelters. */
export const shelteredCover = <T extends { cover: Cover; by?: string | null }>(found: T, target: Pick<Combatant, 'shelter'>): T =>
  target.shelter && found.cover === 'none' ? { ...found, cover: 'half', by: target.shelter } : found;

export interface AttackRequest {
  attacker: Combatant;
  target: Combatant;
  action: CombatAction;
  board: {
    heights: BoardHeights | null;
    feetPerSquare: number;
    diagonalRule: 'flat' | 'alternating';
    /** Other creatures standing on the board, which can give cover. */
    others: readonly Bystander[];
    /** Scenery and walls, on a map whose scene counts in the rules (utils/coverOnMap.ts). */
    scenery?: Scenery;
  };
  /** Advantage or Disadvantage the table grants beyond what the engine can see. */
  mode?: RollMode;
  /** Who cannot see whom, for a reason the conditions do not give: darkness on a lit map. */
  unseen?: { attacker?: boolean; target?: boolean };
  /**
   * An enemy within 5 feet of the attacker that sees it and is not
   * Incapacitated: a ranged attack roll has Disadvantage beside it.
   */
  crowdedBy?: string;
  /** Reasons the caller found, written as the engine writes its own: "Advantage: Vex". */
  extraReasons?: readonly string[];
  /**
   * Damage a feature adds to a hit, once the roll's Advantage or Disadvantage
   * is known (a Rogue's Sneak Attack asks it); null when it adds none.
   */
  bonusDamage?: (mode: RollMode) => { label: string; damage: DamageComponent } | null;
  /** Savage Attacker: on a hit, the weapon's damage dice are rolled twice and the better roll is used. */
  savage?: boolean;
  /** Great Weapon Fighting: a 1 or 2 on a damage die counts as a 3. */
  greatWeapon?: boolean;
  /** Damage spells cast on a hit add, whatever the roll's mode: Divine Smite. Their dice are doubled on a Critical Hit. */
  hitDamage?: ReadonlyArray<{ label: string; damage: DamageComponent }>;
  /** A feature that gives up any Advantage on this roll and refuses one with Disadvantage, by name: "Brutal Strike". */
  forgoAdvantage?: string;
  /**
   * The d20 already rolled, with a die added once it missed: Bardic
   * Inspiration (or taken off once it hit, as a negative number: Cutting Words). The roll is kept, the die added to its total, and the hit
   * or miss decided again; a 1 still misses.
   */
  inspired?: { roll: AttackOutcome['roll']; added: number; label: string };
  /** Overchannel: each damage die of the hit at its highest number. */
  maximum?: boolean;
  /** The lowest d20 that makes a hit a Critical Hit: a Champion's Improved (19) or Superior (18) Critical. 20 when left out. */
  criticalFrom?: number;
  /**
   * A missed roll whose d20 a feature turned into a 20 afterwards (a Rogue's
   * Stroke of Luck): the roll as first made, and the feature's name.
   */
  turned?: { roll: AttackOutcome['roll']; label: string };
  /**
   * The roll already made, to be decided again as it stands against the
   * target as it now is: a hit the target answered with the Shield spell,
   * which raised its Armor Class. No die is rolled for the attack again.
   */
  kept?: { roll: AttackOutcome['roll'] };
  /**
   * A feature of the target that lets no attack roll against it have
   * Advantage unless it is Incapacitated, by name: "Elusive".
   */
  noAdvantage?: string;
  /**
   * A missed roll one d20 of which is rolled again, the new roll standing
   * (Heroic Inspiration): the roll as first made, and what rolls it again.
   */
  rerolled?: { roll: AttackOutcome['roll']; label: string };
  /**
   * A missed roll a feature turns into a hit afterwards (Boon of Combat
   * Prowess): the roll as made, which stays, and the feature's name.
   */
  hitInstead?: { roll: AttackOutcome['roll']; label: string };
  /**
   * What spells did to the numbers of this roll, for the bonuses line: "Bless +3", "Shield of Faith: +2 AC". Kept
   * through every time the roll is decided again.
   */
  notes?: readonly string[];
}

export interface AttackRefusal {
  ok: false;
  reason: string;
}

export interface AttackResult {
  ok: true;
  distanceFeet: number;
  cover: Cover;
  /** What gives that cover, when it has a name the table may hear: "barrel". */
  coverBy?: string | null;
  /** Why the roll had Advantage or Disadvantage, in the order found. */
  reasons: string[];
  outcome: AttackOutcome;
  /** One entry per damage line of the action, as rolled; empty on a miss. */
  damage: Array<{ type: DamageType | null; rolled: RolledDamage }>;
  /** The features that added damage to the hit, by name: "Sneak Attack". */
  bonuses: string[];
  /** Damage after the target's defences. */
  dealt: number;
  /** The target's hit points afterwards, or null when it tracks none. */
  hp: HitPoints | null;
  dropped: boolean;
  instantDeath: boolean;
  /** The target's reaction that halved the damage of the hit. */
  halvedBy?: string;
  /** The target's reaction that took damage off the hit, and how much. */
  reducedBy?: { label: string; amount: number };
  /** One line for the log. */
  summary: string;
}

const refuse = (reason: string): AttackRefusal => ({ ok: false, reason });

/** Why a target cannot be chosen: "Goblin is behind total cover (stone wall)". */
export const behindTotalCover = (name: string, by: string | null) => `${name} is behind total cover${by ? ` (${by})` : ''}`;

export function resolveAttack(request: AttackRequest, roll: RollDie = rollDie): AttackResult | AttackRefusal {
  const { attacker, target, action, board } = request;
  const profile = action.attack;
  if (!profile) return refuse(`${action.name} has no attack roll the VTT can make`);
  if (target.armorClass === null) return refuse(`${target.name} has no Armor Class to roll against`);

  const attackerState = readConditions(attacker.conditions, attacker.exhaustion);
  const targetState = readConditions(target.conditions, target.exhaustion);
  if (!canAct(attackerState)) return refuse(`${attacker.name} is Incapacitated and cannot attack`);

  const distance = distanceFeet(attacker.standing, target.standing, board);
  const { cover, by: coverBy } = shelteredCover(coverWith(attacker.standing, target.standing, board), target);
  if (cover === 'total') return refuse(behindTotalCover(target.name, coverBy));

  // A Thrown weapon is a melee attack within its reach and a ranged one beyond it.
  const thrown = profile.kind === 'melee' && profile.rangeFeet !== undefined && distance > (profile.reachFeet ?? 5);
  const ranged = profile.kind === 'ranged' || thrown;
  let longRange = false;
  if (ranged) {
    const range = profile.rangeFeet;
    if (range) {
      const farthest = range.long ?? range.normal;
      if (distance > farthest) return refuse(`${target.name} is ${distance} ft away, beyond the range of ${farthest} ft`);
      longRange = distance > range.normal;
    }
  } else {
    const reach = profile.reachFeet ?? 5;
    if (distance > reach) return refuse(`${target.name} is ${distance} ft away, beyond the reach of ${reach} ft`);
  }

  const modifiers = attackModifiers({
    attacker: attackerState,
    target: targetState,
    distanceFeet: distance,
    ranged,
    unseenAttacker: request.unseen?.attacker,
    unseenTarget: request.unseen?.target,
  });
  const reasons = [...modifiers.reasons];
  if (ranged && request.crowdedBy) reasons.push(`Disadvantage: ${request.crowdedBy} is within 5 feet`);
  if (longRange) reasons.push('Disadvantage: the target is at long range');
  if (profile.heavy && attacker.scores) {
    const score = ranged ? attacker.scores.dex : attacker.scores.str;
    if (score !== null && score < 13) reasons.push(`Disadvantage: a Heavy weapon wants ${ranged ? 'Dexterity' : 'Strength'} 13`);
  }
  reasons.push(...(request.extraReasons ?? []));
  if (request.mode === 'advantage') reasons.push('Advantage: granted by the table');
  if (request.mode === 'disadvantage') reasons.push('Disadvantage: imposed by the table');
  // Elusive: no attack roll has Advantage against the target, unless it is Incapacitated.
  if (request.noAdvantage && canAct(targetState)) {
    const kept = reasons.filter((reason) => !reason.startsWith('Advantage'));
    if (kept.length < reasons.length) {
      kept.push(`No Advantage: ${request.noAdvantage} (${target.name})`);
      reasons.splice(0, reasons.length, ...kept);
    }
  }
  // Brutal Strike: any Advantage is given up, and a roll with Disadvantage cannot be chosen.
  if (request.forgoAdvantage) {
    if (reasons.some((reason) => reason.startsWith('Disadvantage'))) {
      return refuse(`${request.forgoAdvantage} is not used on a roll with Disadvantage`);
    }
    const kept = reasons.filter((reason) => !reason.startsWith('Advantage'));
    if (kept.length < reasons.length) kept.push(`Forgoes Advantage: ${request.forgoAdvantage}`);
    reasons.splice(0, reasons.length, ...kept);
  }
  const mode = rollMode(
    reasons.some((reason) => reason.startsWith('Advantage')),
    reasons.some((reason) => reason.startsWith('Disadvantage'))
  );

  // A d20 turned into a 20 is a roll of 20: a hit, and a Critical Hit.
  const turned = request.turned
    ? { roll: { ...request.turned.roll, natural: 20, total: 20 + request.turned.roll.modifier }, added: 0, label: request.turned.label }
    : null;
  // One d20 rolled again: the new roll is read as any other.
  const rerolled = request.rerolled && !request.kept
    ? { roll: rerollD20(request.rerolled.roll, attacker.lucky ? lucky(roll) : roll), added: 0, label: request.rerolled.label }
    : null;
  const outcome = request.kept
    ? inspiredOutcome({ roll: request.kept.roll, added: 0, label: '' }, target.armorClass, cover, modifiers.criticalOnHit, request.criticalFrom)
    : request.hitInstead
    ? inspiredOutcome({ ...request.hitInstead, added: 0 }, target.armorClass, cover, modifiers.criticalOnHit, request.criticalFrom, true)
    : turned
    ? inspiredOutcome(turned, target.armorClass, cover, modifiers.criticalOnHit, request.criticalFrom)
    : rerolled
    ? inspiredOutcome(rerolled, target.armorClass, cover, modifiers.criticalOnHit, request.criticalFrom)
    : request.inspired
    ? inspiredOutcome(request.inspired, target.armorClass, cover, modifiers.criticalOnHit, request.criticalFrom)
    : attackRoll(
    {
      bonus: profile.bonus + modifiers.penalty,
      armorClass: target.armorClass,
      cover,
      mode,
      criticalOnHit: modifiers.criticalOnHit,
      criticalFrom: request.criticalFrom,
    },
    attacker.lucky ? lucky(roll) : roll
  );

  // Said with the Armor Class wherever the attack is summed up.
  if (cover !== 'none') outcome.coverNote = `${cover} cover${coverBy ? `: ${coverBy}` : ''}`;

  const damage: AttackResult['damage'] = [];
  const bonuses: string[] = [...(request.notes ?? [])];
  if (request.inspired && !request.kept) bonuses.push(`${request.inspired.label} ${request.inspired.added < 0 ? '-' : '+'}${Math.abs(request.inspired.added)}`);
  if (turned && !request.kept) bonuses.push(`${turned.label}: the d20 becomes a 20`);
  if (rerolled && request.rerolled) bonuses.push(`${rerolled.label}: the d20 is rolled again (${Math.min(...request.rerolled.roll.dice)} becomes ${rerolled.roll.dice[rerolled.roll.dice.length - 1]})`);
  if (request.hitInstead && !request.kept) bonuses.push(`${request.hitInstead.label}: the miss becomes a hit`);
  let dealt = 0;
  let hp = target.hp;
  let dropped = false;
  let instantDeath = false;
  if (outcome.hit) {
    const dieRoll: RollDie = request.maximum ? (sides) => sides : request.greatWeapon ? atLeastThree(roll) : roll;
    const rollWeapon = () =>
      profile.damage.map((component) => ({ type: component.type, rolled: rollDamage(component.roll, outcome.critical, dieRoll) }));
    const weaponTotal = (lines: AttackResult['damage']) => lines.reduce((sum, line) => sum + line.rolled.total, 0);
    let weapon = rollWeapon();
    if (request.savage) {
      const again = rollWeapon();
      if (weaponTotal(again) > weaponTotal(weapon)) weapon = again;
      bonuses.push('Savage Attacker');
    }
    damage.push(...weapon);
    const bonus = request.bonusDamage?.(mode) ?? null;
    if (bonus) {
      bonuses.push(bonus.label);
      damage.push({ type: bonus.damage.type, rolled: rollDamage(bonus.damage.roll, outcome.critical, dieRoll) });
    }
    for (const extra of request.hitDamage ?? []) {
      bonuses.push(extra.label);
      damage.push({ type: extra.damage.type, rolled: rollDamage(extra.damage.roll, outcome.critical, dieRoll) });
    }
    // Each line meets the target's defences on its own; damage of no named
    // type meets none.
    dealt = damage.reduce(
      (sum, entry) =>
        sum +
        (entry.type === null
          ? entry.rolled.total
          : adjustedDamage({ amount: entry.rolled.total, type: entry.type }, target.defences ?? {})),
      0
    );
    if (target.hp) {
      // Already adjusted, so applied as it stands.
      const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
      hp = applied.hp;
      dropped = applied.dropped;
      instantDeath = applied.instantDeath;
    }
  }

  return {
    ok: true,
    distanceFeet: distance,
    cover,
    coverBy,
    reasons,
    outcome,
    damage,
    bonuses,
    dealt,
    hp,
    dropped,
    instantDeath,
    summary: summarize(target.name, action.name, outcome, damage, dealt, dropped, instantDeath),
  };
}

/**
 * A hit with damage a feature adds once the attacker knows it hit: Divine
 * Smite. Its dice are the attack's, so a Critical Hit doubles them; the
 * target's defences meet it as they meet the rest, and its hit points are
 * worked out again from what they were before the hit. A miss is left as it is.
 */
export function withExtraDamage(
  result: AttackResult,
  target: Pick<Combatant, 'name' | 'hp' | 'defences'>,
  actionName: string,
  extra: { label: string; damage: DamageComponent },
  roll: RollDie = rollDie
): AttackResult {
  if (!result.outcome.hit) return result;
  const rolled = rollDamage(extra.damage.roll, result.outcome.critical, roll);
  const line = { type: extra.damage.type, rolled };
  const added = line.type === null ? rolled.total : adjustedDamage({ amount: rolled.total, type: line.type }, target.defences ?? {});
  const dealt = result.dealt + added;
  let hp = target.hp;
  let dropped = false;
  let instantDeath = false;
  if (target.hp && dealt > 0) {
    const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
    hp = applied.hp;
    dropped = applied.dropped;
    instantDeath = applied.instantDeath;
  }
  const damage = [...result.damage, line];
  return {
    ...result,
    damage,
    bonuses: [...result.bonuses, extra.label],
    dealt,
    hp,
    dropped,
    instantDeath,
    summary: summarize(target.name, actionName, result.outcome, damage, dealt, dropped, instantDeath),
  };
}

/**
 * A hit with the spell's own damage dice partly rolled again once its damage
 * is known: Empowered Spell rerolls the lowest `count` of them, and the new
 * rolls stand. The target's defences and hit points are worked out again.
 */
export function withRerolledDamage(
  result: AttackResult,
  target: Pick<Combatant, 'name' | 'hp' | 'defences'>,
  action: Pick<CombatAction, 'name' | 'attack'>,
  count: number,
  roll: RollDie = rollDie
): AttackResult {
  if (!result.outcome.hit || !action.attack) return result;
  const sides = result.damage.map((_, index) => action.attack!.damage[index]?.roll.sides);
  const rerolled = rerollLowest(
    result.damage.map((line) => line.rolled),
    sides,
    count,
    roll
  );
  const damage = result.damage.map((line, index) => ({ ...line, rolled: rerolled[index] }));
  const dealt = damage.reduce(
    (sum, entry) => sum + (entry.type === null ? entry.rolled.total : adjustedDamage({ amount: entry.rolled.total, type: entry.type }, target.defences ?? {})),
    0
  );
  let hp = target.hp;
  let dropped = false;
  let instantDeath = false;
  if (target.hp && dealt > 0) {
    const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
    hp = applied.hp;
    dropped = applied.dropped;
    instantDeath = applied.instantDeath;
  }
  return {
    ...result,
    damage,
    dealt,
    hp,
    dropped,
    instantDeath,
    bonuses: [...result.bonuses, 'Empowered Spell'],
    summary: summarize(target.name, action.name, result.outcome, damage, dealt, dropped, instantDeath),
  };
}

/** A reaction the target takes once a hit is known: halving its damage, or taking a roll off it. */
export type HitReaction =
  | { kind: 'halve'; label: string }
  | { kind: 'reduce'; reduction: DamageReduction }
  /** Resistance to one of the hit's damage types, gained as it lands: Superior Hunter's Defense. */
  | { kind: 'resist'; type: DamageType; label: string };

/**
 * A hit as the target's reaction leaves it: Uncanny Dodge halves the damage
 * (round down); Deflect Attacks takes its roll off a hit whose damage has a
 * type it answers, to no less than 0. The target's hit points are worked out
 * again from what they were before the hit. A miss is left as it is.
 */
export function withReaction(
  result: AttackResult,
  target: Pick<Combatant, 'name' | 'hp'> & Pick<Partial<Combatant>, 'defences'>,
  actionName: string,
  reaction: HitReaction,
  roll: RollDie = rollDie
): AttackResult {
  if (!result.outcome.hit) return result;
  let dealt = result.dealt;
  let note: string;
  let changed: Pick<AttackResult, 'halvedBy' | 'reducedBy'>;
  if (reaction.kind === 'halve') {
    dealt = Math.floor(dealt / 2);
    note = `halved by ${reaction.label}`;
    changed = { halvedBy: reaction.label };
  } else if (reaction.kind === 'resist') {
    // Each line meets the target's defences again, now with the Resistance.
    const defences = { ...(target.defences ?? {}), resistances: [...(target.defences?.resistances ?? []), reaction.type] };
    const resisted = result.damage.reduce(
      (sum, entry) => sum + (entry.type === null ? entry.rolled.total : adjustedDamage({ amount: entry.rolled.total, type: entry.type }, defences)),
      0
    );
    note = `Resistance to ${reaction.type} damage from ${reaction.label}`;
    changed = { reducedBy: { label: reaction.label, amount: dealt - resisted } };
    dealt = resisted;
  } else {
    const { reduction } = reaction;
    if (!result.damage.some((entry) => entry.type !== null && reduction.types.includes(entry.type))) return result;
    const amount = Math.max(0, rollDamage({ count: reduction.roll.count, sides: reduction.roll.sides, bonus: reduction.roll.bonus }, false, roll).total);
    dealt = Math.max(0, dealt - amount);
    note = `${amount} taken off by ${reduction.label}`;
    changed = { reducedBy: { label: reduction.label, amount } };
  }
  let hp = target.hp;
  let dropped = false;
  let instantDeath = false;
  if (target.hp && dealt > 0) {
    const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
    hp = applied.hp;
    dropped = applied.dropped;
    instantDeath = applied.instantDeath;
  }
  return {
    ...result,
    ...changed,
    dealt,
    hp,
    dropped,
    instantDeath,
    summary: summarize(target.name, actionName, result.outcome, result.damage, dealt, dropped, instantDeath, note),
  };
}

/**
 * A hit with a number taken off its damage roll before the target's defences
 * meet it: Cutting Words. It comes off the damage as rolled, a line at a
 * time, to no less than 0; the target's hit points are worked out again from
 * what they were before the hit. A miss is left as it is.
 */
export function withDamageRollReduced(
  result: AttackResult,
  target: Pick<Combatant, 'name' | 'hp' | 'defences'>,
  actionName: string,
  cut: { label: string; amount: number }
): AttackResult {
  if (!result.outcome.hit || cut.amount <= 0) return result;
  let left = cut.amount;
  const damage = result.damage.map((line) => {
    const taken = Math.min(left, Math.max(0, line.rolled.total));
    left -= taken;
    return taken > 0 ? { ...line, rolled: { ...line.rolled, total: line.rolled.total - taken } } : line;
  });
  const dealt = damage.reduce(
    (sum, entry) => sum + (entry.type === null ? entry.rolled.total : adjustedDamage({ amount: entry.rolled.total, type: entry.type }, target.defences ?? {})),
    0
  );
  let hp = target.hp;
  let dropped = false;
  let instantDeath = false;
  if (target.hp && dealt > 0) {
    const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
    hp = applied.hp;
    dropped = applied.dropped;
    instantDeath = applied.instantDeath;
  }
  return {
    ...result,
    damage,
    dealt,
    hp,
    dropped,
    instantDeath,
    bonuses: [...result.bonuses, `${cut.label} -${cut.amount} damage`],
    summary: summarize(target.name, actionName, result.outcome, damage, dealt, dropped, instantDeath),
  };
}

function summarize(
  target: string,
  action: string,
  outcome: AttackOutcome,
  damage: AttackResult['damage'],
  dealt: number,
  dropped: boolean,
  instantDeath: boolean,
  note?: string
): string {
  const versus = `${action} vs ${target} (AC ${outcome.armorClass}${outcome.coverNote ? `, ${outcome.coverNote}` : ''})`;
  if (!outcome.hit) {
    const { natural, total } = outcome.roll;
    const added = total - natural;
    return `${versus}: miss with ${total} (d20 ${natural} ${added < 0 ? '-' : '+'} ${Math.abs(added)})`;
  }
  const types = [...new Set(damage.map((entry) => entry.type).filter(Boolean))].join(' and ');
  const amount = `${dealt}${types ? ` ${types}` : ''} damage${note ? ` (${note})` : ''}`;
  const fate = instantDeath ? `; ${target} is killed outright` : dropped ? `; ${target} drops to 0 hit points` : '';
  return `${versus}: ${outcome.critical ? 'critical hit' : 'hit'}, ${amount}${fate}`;
}

/** A missed attack roll with a die added afterwards: the same d20, a new total, the hit decided again. */
function inspiredOutcome(
  inspired: NonNullable<AttackRequest['inspired']>,
  armorClass: number,
  cover: Cover,
  criticalOnHit: boolean | undefined,
  criticalFrom = 20,
  hits = false
): AttackOutcome {
  const rolled = { ...inspired.roll, total: inspired.roll.total + inspired.added };
  const needed = armorClass + coverBonus(cover);
  const hit = hits || rolled.natural === 20 || (rolled.natural !== 1 && rolled.total >= needed);
  return { roll: rolled, armorClass: needed, hit, critical: hit && (rolled.natural >= criticalFrom || criticalOnHit === true) };
}
