// ============================================
// What the features of a species or a class add once an attack has hit or a
// creature has taken damage, asked of its player then (SRD 5.2.1): a
// Goliath's Fire's Burn, Frost's Chill, Hill's Tumble, Stone's Endurance and
// Storm's Thunder, and a Monk's Quivering Palm. `combat.attack` and
// `combat.save` ask here, each in one line.
// ============================================

import type { Server } from 'socket.io';
import { distanceFeet } from '../../utils/boardSight';
import { fogHides, type FoggedMap } from '../../utils/fogMask';
import type { AuthenticatedSocket } from '../auth';
import { getState, someoneActing } from '../initiativeState';
import { askReaction } from '../reactionPrompts';
import { changeTokens, withMetadata } from '../runningSpells';
import type { Token } from '../shared';
import type { CombatAction } from '../../rules/dnd/actions';
import { castEffectOf } from '../../rules/dnd/castEffects';
import { canAct, readConditions } from '../../rules/dnd/conditions';
import { applyDamage, rollDamage, type HitPoints } from '../../rules/dnd/damage';
import { attacksPerAction, readFeatures } from '../../rules/dnd/featureEffects';
import { hasQuiveringPalm, newVibrations, QUIVERING_PALM, QUIVERING_PALM_FOCUS, VIBRATIONS, vibrationsOf } from '../../rules/dnd/quiveringPalm';
import { withExtraDamage, type AttackResult, type Combatant } from '../../rules/dnd/resolveAttack';
import { resourcesOf } from '../../rules/dnd/resources';
import { GIANT_HIT_DAMAGE, giantBoon, STORMS_THUNDER, type GiantBoon } from '../../rules/dnd/speciesActions';
import { isOfType, lastingSpellsOf } from '../../rules/dnd/spellEffects';
import { addMark, applyDealt, combatant, creatureTypeOf, giveCondition, hiddenFromPlayers, sheetOf, spendReaction, spendSheetUse, standing } from './combat';
import { boardOf } from './castPlace';
import { spellRefusal, tellTable } from './spellHooks';

type Sheet = Record<string, unknown> | null;
type Board = Parameters<typeof boardOf>[0] & FoggedMap & { id: string };

const left = (sheet: Sheet, name: string): number => {
  const own = sheet ? resourcesOf(sheet).find((entry) => entry.name === name) : undefined;
  return own ? own.max - own.used : 0;
};

/** The boon of a creature's Giant Ancestry while it has a use left; null otherwise. */
export const boonLeft = (sheet: Sheet): GiantBoon | null => (left(sheet, 'Giant Ancestry') > 0 ? giantBoon(sheet) : null);

/** Fire's Burn and Frost's Chill: extra damage on a hit that deals some. The result after it, and the boon used, to be spent with the attack. */
export async function offerGiantDamage(io: Server, campaignId: string, attacker: Token, sheet: Sheet, target: { token: Token; seen: Combatant }, action: CombatAction, result: AttackResult): Promise<{ result: AttackResult; boon: GiantBoon | null }> {
  const boon = boonLeft(sheet);
  const damage = boon ? GIANT_HIT_DAMAGE[boon] : undefined;
  if (!boon || !damage || !result.outcome.hit || result.dealt <= 0) return { result, boon: null };
  const choice = await askReaction(io, campaignId, {
    token: attacker,
    text: `${attacker.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${target.token.name} with ${action.name} for ${result.dealt} damage. ${boon}: ${damage.roll.count}d${damage.roll.sides} ${damage.type} damage more${boon === "Frost's Chill" ? ', and its Speed is 10 ft lower' : ''}.`,
    options: [boon],
  });
  return choice === boon ? { result: withExtraDamage(result, target.seen, action.name, { label: boon, damage }), boon } : { result, boon: null };
}

/** After the hit is in: Frost's Chill on the creature's Speed, Hill's Tumble and Quivering Palm asked. The lines for the log; the vibrations are told to nobody but the Monk and the DM. */
export async function afterGiantHit(
  io: Server,
  campaignId: string,
  mapId: string,
  attacker: Token,
  sheet: Sheet,
  target: Token,
  action: CombatAction,
  result: AttackResult,
  used: GiantBoon | null,
  fell: boolean
): Promise<string[]> {
  if (!result.outcome.hit) return [];
  const lines: string[] = [];
  if (used === "Frost's Chill" && !fell) {
    addMark(campaignId, { kind: 'slow', attackerId: attacker.id, targetId: target.id, action: "Frost's Chill" });
    lines.push(`${target.name}'s Speed is 10 ft lower until the start of ${attacker.name}'s next turn (Frost's Chill)`);
  }
  if (fell) return lines;
  const size = Math.max(target.size?.width ?? 1, target.size?.height ?? 1);
  if (boonLeft(sheet) === "Hill's Tumble" && result.dealt > 0 && size <= 2 && !readConditions(target.conditions ?? []).has.has('prone')) {
    const choice = await askReaction(io, campaignId, { token: attacker, text: `${attacker.name} hits ${target.name} with ${action.name}.`, options: ["Hill's Tumble"], standing: 'yes' });
    if (choice && (await spendSheetUse(campaignId, attacker, 'Giant Ancestry'))) {
      await giveCondition(io, campaignId, mapId, target.id, 'Prone');
      lines.push(`Hill's Tumble: ${target.name} is Prone`);
    }
  }
  const strike = action.unarmed === 'damage' || action.name.trim().toLowerCase() === 'unarmed strike';
  // Read again: Stunning Strike may just have taken a Focus Point.
  const now = strike && hasQuiveringPalm(sheet) ? await sheetOf(attacker, campaignId) : null;
  if (now && left(now, 'Focus Points') >= QUIVERING_PALM_FOCUS) {
    const held = vibrationsOf(attacker.metadata);
    if (held?.targetId !== target.id) {
      const option = `${QUIVERING_PALM} (${QUIVERING_PALM_FOCUS} Focus Points)`;
      const choice = await askReaction(io, campaignId, {
        token: attacker,
        text: `${attacker.name} hits ${target.name} with an Unarmed Strike. Start lethal vibrations in its body?${held ? ` Those in ${held.name} end harmlessly.` : ''}`,
        options: [option],
        standing: 'yes',
      });
      if (choice === option && (await spendSheetUse(campaignId, attacker, 'Focus Points', QUIVERING_PALM_FOCUS))) {
        await changeTokens(io, campaignId, mapId, (list) => list.map((token) => (token.id === attacker.id ? withMetadata(token, { [VIBRATIONS]: newVibrations(now, target) }) : token)));
        await tellTable(io, campaignId, `${attacker.name} sets the vibrations of ${QUIVERING_PALM} in ${target.name}`, true);
      }
    }
  }
  return lines;
}

/** Storm's Thunder: a creature within 60 feet that damaged the Goliath takes 1d8 Thunder damage; its player is asked, for its Reaction. */
export async function offerStormsThunder(io: Server, campaignId: string, map: Board, source: Token, damaged: Token, dealt: number): Promise<void> {
  if (dealt <= 0 || source.id === damaged.id || !damaged.characterId || getState(campaignId).reactionsSpent.includes(damaged.id)) return;
  const sheet = await sheetOf(damaged, campaignId);
  if (boonLeft(sheet) !== "Storm's Thunder" || !canAct(readConditions(combatant(damaged, sheet).conditions))) return;
  if (distanceFeet(standing(damaged), standing(source), boardOf(map)) > STORMS_THUNDER.feet || spellRefusal(damaged, [source], false)) return;
  const unseen = hiddenFromPlayers(source) || fogHides(map, source, damaged.controlledBy);
  const choice = await askReaction(io, campaignId, {
    token: damaged,
    text: `${unseen ? 'A creature' : source.name} deals ${dealt} damage to ${damaged.name}.`,
    options: ["Storm's Thunder"],
    standing: 'yes',
  });
  if (!choice || getState(campaignId).reactionsSpent.includes(damaged.id) || !(await spendSheetUse(campaignId, damaged, 'Giant Ancestry'))) return;
  await spendReaction(io, campaignId, damaged.id);
  const rolled = rollDamage(STORMS_THUNDER.damage.roll);
  const struckSheet = await sheetOf(source, campaignId);
  const struck = combatant(source, struckSheet);
  const applied: { dealt: number; hp: HitPoints } = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: rolled.total, type: 'thunder' }], struck.defences);
  const notes = await applyDealt(io, campaignId, map.id, [{ token: source, sheet: struckSheet, dealt: applied.dealt, hp: struck.hp ? applied.hp : null }]);
  await tellTable(io, campaignId, [`Storm's Thunder: ${source.name} takes ${applied.dealt} thunder damage (1d8 [${rolled.dice.join(', ')}])`, ...notes].join('; '), unseen || hiddenFromPlayers(damaged));
}

/** Why an action that spends a feature's uses, or takes the place of an attack, cannot be made now; null when it can. */
export function usesRefusal(socket: Pick<AuthenticatedSocket, 'role'>, campaignId: string, token: Token, sheet: Sheet, action: CombatAction): string | null {
  if (action.uses && left(sheet, action.uses.resource) < action.uses.amount) return `${token.name} has no use of ${action.uses.resource} left`;
  if (!action.asAttack || socket.role === 'DM') return null;
  const combat = getState(campaignId);
  const turn = someoneActing(combat) && combat.currentTokenId === token.id ? combat.turn : null;
  if (!turn) return null;
  if (turn.action !== null && turn.action !== 'Attack') return `${token.name} has taken its action this turn`;
  return turn.attacks >= (sheet ? attacksPerAction(readFeatures(sheet)) : 1) ? `${token.name} has made the attacks of its Attack action` : null;
}

/** Holy Nimbus's Holy Ward, and the effects like it: Advantage on the saves a creature of a type forces. */
export const wardedFrom = (target: Token, source: Token): boolean =>
  lastingSpellsOf(target.metadata).some((entry) => {
    const from = castEffectOf(entry.id, entry.detail)?.savesFrom;
    return from !== undefined && isOfType(creatureTypeOf(source), from.types);
  });

/** The creature whose vibrations an action ends must be the one chosen. */
export const vibrationsRefusal = (source: Token, action: CombatAction, targetIds: readonly string[]): string | null => {
  const held = action.vibrations ? vibrationsOf(source.metadata) : null;
  return action.vibrations && (!held || targetIds.length !== 1 || targetIds[0] !== held.targetId) ? `${QUIVERING_PALM}: choose the creature that carries the vibrations${held ? `, ${held.name}` : ''}` : null;
};
