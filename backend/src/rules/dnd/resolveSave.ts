// ============================================
// Resolving an effect that calls for a saving throw, by the D&D rules
//
// A dragon's breath or a Fireball: the damage is rolled once, each target
// makes the saving throw against the DC with what its own conditions give,
// and takes the damage, half of it or none. A target behind cover from where
// the effect comes adds the cover to a Dexterity save.
//
// Pure, like resolveAttack: the caller loads the creatures and the board and
// stores what comes back.
// ============================================

import { lucky } from './species';
import { coverWith, distanceFeet, type CoverFound, type Standing } from '../../utils/boardSight';
import type { CombatAction } from './actions';
import { canAct, readConditions, saveModifiers, type Ability } from './conditions';
import { coverBonus, rollDie, rollMode, savingThrow, type RollDie, type SaveInput, type SaveOutcome } from './d20';
import { adjustedDamage, applyDamage, halfDamage, rollDamage, type DamageType, type HitPoints, type RolledDamage } from './damage';
import { behindTotalCover, shelteredCover } from './resolveAttack';
import type { AttackRefusal, AttackRequest, Combatant } from './resolveAttack';

export interface SaveTarget extends Combatant {
  /** What the creature adds to a save with the action's ability. Null when nothing gives one. */
  saveBonus: number | null;
  /** Heightened Spell: Disadvantage on this save. */
  disadvantage?: boolean;
  /** Careful Spell: the save succeeds, and half damage becomes none. */
  protected?: boolean;
  /** Haste: Advantage on this save (a Dexterity one). */
  advantage?: boolean;
  /** What spells added to the save, already in `saveBonus`, for the summary: "Bless +2". */
  note?: string;
}

export interface SaveRequest {
  source: Combatant;
  targets: readonly SaveTarget[];
  action: CombatAction;
  board: AttackRequest['board'];
  /** Where an area starts, for the cover its creatures have from it; the source's own space when not given. */
  origin?: Standing;
  /** Overchannel: each damage die at its highest number. */
  maximum?: boolean;
  /** What says so of a protected creature in the summary, when not Careful Spell: "Sculpt Spells". */
  protectedBy?: string;
  /**
   * What was rolled already, to work the result out again once a reaction
   * changed a save (a Fighter's Indomitable): the damage as rolled, and each
   * target's save as it stands, with the first roll of one rolled again.
   */
  fixed?: {
    damage: SaveResult['damage'];
    saves: ReadonlyArray<{ outcome: SaveOutcome; first?: SaveOutcome; rerolledBy?: string; inspired?: number; turned?: SaveOutcome; inspiredBy?: string }>;
  };
}

export interface TargetSaveResult {
  name: string;
  outcome: SaveOutcome;
  /** Damage after the save and the target's defences. */
  dealt: number;
  /** The target's hit points afterwards, or null when it tracks none. */
  hp: HitPoints | null;
  dropped: boolean;
  instantDeath: boolean;
  /** Evasion changed the damage it took. */
  evaded?: boolean;
  /** Careful Spell protected it from the damage. */
  protected?: boolean;
  /** Indomitable rerolled a failed save: the first roll; `outcome` is the reroll, which stands. */
  rerolled?: SaveOutcome;
  /** The feature that rerolled it, when not Indomitable: "Disciplined Survivor". */
  rerolledBy?: string;
  /** Bardic Inspiration added this much to a failed save; `outcome` has it in its total. */
  inspired?: number;
  /** Stroke of Luck turned a failed save's d20 into a 20: the save as it stood; `outcome` is with the 20. */
  turned?: SaveOutcome;
  /** The feature that added it, when not Bardic Inspiration: "Dark One's Own Luck". */
  inspiredBy?: string;
  /** What the save was rolled with, for a feature that rolls it again. */
  rolledWith: SaveInput;
}

export interface SaveResult {
  ok: true;
  ability: Ability;
  dc: number;
  /** The damage as rolled once for every target; empty when the effect deals none. */
  damage: Array<{ type: DamageType | null; rolled: RolledDamage }>;
  /** One entry per target, in the order asked. */
  targets: TargetSaveResult[];
  /** One line for the log. */
  summary: string;
}

const ABILITY_LABELS: Readonly<Record<Ability, string>> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

const refuse = (reason: string): AttackRefusal => ({ ok: false, reason });

export function resolveSave(request: SaveRequest, roll: RollDie = rollDie): SaveResult | AttackRefusal {
  const { source, targets, action, board } = request;
  const profile = action.save;
  if (!profile) return refuse(`${action.name} calls for no saving throw the VTT can make`);
  if (targets.length === 0) return refuse(`${action.name} needs at least one target`);
  if (!canAct(readConditions(source.conditions, source.exhaustion))) {
    return refuse(`${source.name} is Incapacitated and cannot act`);
  }

  // How far a target may be: the action's range, and for an area what the
  // area adds beyond the point it starts from. An action that gives no range
  // (a stat block's sentence) is not checked.
  const farthest =
    action.rangeFeet === undefined ? null : action.rangeFeet + (action.area ? action.area.sizeFeet * (action.area.shape === 'sphere' || action.area.shape === 'cylinder' ? 2 : 1) : 0);

  const covers: CoverFound[] = [];
  for (const target of targets) {
    if (target.saveBonus === null) return refuse(`${target.name} has no ${ABILITY_LABELS[profile.ability]} save to roll`);
    const distance = distanceFeet(source.standing, target.standing, board);
    if (farthest !== null && farthest > 0 && distance > farthest) {
      return refuse(`${target.name} is ${distance} ft away, beyond what ${action.name} can reach (${farthest} ft)`);
    }
    const found = shelteredCover(coverWith((board.scenery && request.origin) || source.standing, target.standing, board), target);
    // A single target behind total cover cannot be chosen. Whom an area leaves
    // out is settled before (clearPath.ts), where the scene counts in the rules;
    // elsewhere ground between them is the table's to judge.
    if (found.cover === 'total' && !action.area) return refuse(behindTotalCover(target.name, found.by));
    covers.push(found);
  }

  const damage = request.fixed?.damage ?? profile.damage.map((component) => ({ type: component.type, rolled: rollDamage(component.roll, false, request.maximum ? (sides) => sides : roll) }));

  const results = targets.map((target, index): TargetSaveResult => {
    const state = readConditions(target.conditions, target.exhaustion);
    const modifiers = saveModifiers(state, profile.ability, { dangerSense: target.dangerSense });
    const cover = profile.ability === 'dex' && covers[index].cover !== 'total' ? coverBonus(covers[index].cover) : 0;
    // Heightened Spell's Disadvantage meets whatever Advantage the creature has, as any other.
    const mode = rollMode(
      modifiers.mode === 'advantage' || target.advantage === true,
      modifiers.mode === 'disadvantage' || target.disadvantage === true
    );
    const input: SaveInput = { bonus: target.saveBonus! + modifiers.penalty + cover, dc: profile.dc, mode, autoFail: modifiers.autoFail };
    // A save rolled again (Indomitable) stands as rolled; on a second pass the others are not rolled anew.
    const fixed = request.fixed?.saves[index];
    const rerolled = fixed?.first;
    // Careful Spell: the save succeeds without a roll.
    const outcome = target.protected ? { roll: null, dc: profile.dc, success: true } : (fixed?.outcome ?? savingThrow(input, target.lucky ? lucky(roll) : roll));
    // Evasion: a Dexterity save for half damage gives none on a success and half on a failure.
    const evades = (target.protected === true || (target.evasion === true && profile.ability === 'dex' && canAct(state))) && profile.halfOnSuccess === true;
    const dealt = damage.reduce((sum, entry) => {
      const amount = outcome.success && !profile.sure
        ? profile.halfOnSuccess && !evades
          ? halfDamage(entry.rolled.total)
          : 0
        : evades
          ? halfDamage(entry.rolled.total)
          : entry.rolled.total;
      return sum + (entry.type === null ? amount : adjustedDamage({ amount, type: entry.type }, target.defences ?? {}));
    }, 0);
    let hp = target.hp;
    let dropped = false;
    let instantDeath = false;
    if (target.hp && dealt > 0) {
      // Already adjusted, so applied as it stands.
      const applied = applyDamage(target.hp, [{ amount: dealt, type: 'force' }]);
      hp = applied.hp;
      dropped = applied.dropped;
      instantDeath = applied.instantDeath;
    }
    return {
      name: target.name,
      outcome,
      dealt,
      hp,
      dropped,
      instantDeath,
      ...(evades && damage.length > 0 ? (target.protected ? { protected: true } : { evaded: true }) : {}),
      ...(rerolled ? { rerolled } : {}),
      ...(rerolled && fixed?.rerolledBy ? { rerolledBy: fixed.rerolledBy } : {}),
      ...(fixed?.inspired ? { inspired: fixed.inspired } : {}),
      ...(fixed?.turned ? { turned: fixed.turned } : {}),
      ...(fixed?.inspired && fixed.inspiredBy ? { inspiredBy: fixed.inspiredBy } : {}),
      rolledWith: input,
    };
  });

  const rolled = damage.map((entry) => `${entry.rolled.total}${entry.type ? ` ${entry.type}` : ''}`).join(' + ');
  const each = results.map((result, index) => {
    const note = targets[index].note;
    const rolledSave = result.outcome.roll ? ` (${result.outcome.roll.total}${note ? `, ${note}` : ''})` : ' (no roll)';
    // A die added before Stroke of Luck is in the total the luck turned: it is said with that total.
    const added = result.turned ? result.turned.roll : result.outcome.roll;
    const inspiration = result.inspired && added ? `fails (${added.total - result.inspired}), ${result.inspiredBy ?? 'Bardic Inspiration'} +${result.inspired}: ` : '';
    const luck = result.turned ? `fails (${result.turned.roll?.total}), Stroke of Luck, the d20 becomes a 20: ` : '';
    const verdict = `${result.rerolled ? `fails (${result.rerolled.roll?.total}), ${result.rerolledBy ?? 'Indomitable'}: ` : ''}${inspiration}${luck}${result.outcome.success ? 'saves' : 'fails'}`;
    // Cover that raised the save is said with what gave it.
    const { cover, by } = covers[index];
    const behind = profile.ability === 'dex' && result.outcome.roll && coverBonus(cover) > 0 ? `, ${cover} cover${by ? `: ${by}` : ''}` : '';
    const harm = damage.length > 0 ? `, ${result.dealt} damage${result.evaded ? ' (Evasion)' : result.protected ? ` (${request.protectedBy ?? 'Careful Spell'})` : ''}` : '';
    const fate = result.instantDeath ? ', killed outright' : result.dropped ? ', drops to 0' : '';
    return `${result.name} ${verdict}${rolledSave}${behind}${harm}${fate}`;
  });
  const head = `${action.name} (DC ${profile.dc} ${ABILITY_LABELS[profile.ability]}${rolled ? `, ${rolled}` : ''})`;

  return { ok: true, ability: profile.ability, dc: profile.dc, damage, targets: results, summary: `${head}: ${each.join('; ')}` };
}
