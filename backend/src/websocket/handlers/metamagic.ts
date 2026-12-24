// ============================================
// Metamagic as a spell is cast (rules/dnd/metamagic.ts), for every way a
// spell is cast: an attack, a save, healing, a buff, or combat.cast
//
// One option a spell, or two while a Sorcerer of level 7 has Innate Sorcery
// active (Sorcery Incarnate); at level 20 one option on each of its turns
// then costs nothing (Arcane Apotheosis).
// ============================================

import type { Server } from 'socket.io';
import type { MetamagicChoice } from '../../validators/combat';
import type { CombatAction } from '../../rules/dnd/actions';
import { hasFeature, readFeatures } from '../../rules/dnd/featureEffects';
import { carefulCount, distantAction, extendedRounds, knowsMetamagic, METAMAGIC, transmutedAction, type CastingMetamagic } from '../../rules/dnd/metamagic';
import { resourcesOf } from '../../rules/dnd/resources';
import { durationRounds, lastsText } from '../../rules/dnd/spellCasts';
import { findSpell } from '../../rules/dnd/spells';
import { featureUsed, useFeatureThisTurn } from '../featureTurns';
import { getState, setState, someoneActing, type SpellZone } from '../initiativeState';
import { changeTokens, runningOf, withMetadata } from '../runningSpells';
import type { Token } from '../shared';
import { innateSorceryActive, spendSheetUse } from './combat';

const APOTHEOSIS = 'Arcane Apotheosis';

export interface Metamagic {
  action: CombatAction;
  cost: number;
  /** Arcane Apotheosis pays for one of the options. */
  free: boolean;
  quickened: boolean;
  subtle: boolean;
  extended: boolean;
  protectedIds: ReadonlySet<string>;
  heightenedId: string | null;
}

/** The levels a casting gains over its slot: one with Twinned Spell. */
export const raisedBy = (chosen: MetamagicChoice | undefined): number => (chosen?.option === 'twinned' || chosen?.also?.option === 'twinned' ? 1 : 0);

/** Sorcery Incarnate: two Metamagic options on one spell while Innate Sorcery is active. */
export const canCombineMetamagic = (campaignId: string, token: Token, sheet: Record<string, unknown>): boolean =>
  innateSorceryActive(campaignId, token.id) && hasFeature(readFeatures(sheet), 'Sorcery Incarnate');

/** The spell as the Metamagic chosen changes it, or why it cannot be used. Nothing is spent here. */
export function castingMetamagic(
  campaignId: string,
  token: Token,
  sheet: Record<string, unknown> | null,
  action: CombatAction,
  chosen: MetamagicChoice,
  targetIds: readonly string[],
  slotLevel: number | null
): { error: string } | Metamagic {
  const { also, ...first } = chosen;
  const options = also ? [first, also] : [first];
  const active = innateSorceryActive(campaignId, token.id);
  const features = readFeatures(sheet);
  if (also) {
    if (also.option === first.option) return { error: 'Two Metamagic options on one spell are different ones' };
    if (!sheet || !canCombineMetamagic(campaignId, token, sheet)) return { error: 'Two Metamagic options on one spell need Sorcery Incarnate, while Innate Sorcery is active' };
  }
  const made: Metamagic = { action, cost: 0, free: false, quickened: false, subtle: false, extended: false, protectedIds: new Set(), heightenedId: null };
  let dearest = 0;
  for (const one of options) {
    const option: CastingMetamagic = one.option;
    const { name, cost } = METAMAGIC[option];
    if (!sheet || !knowsMetamagic(sheet, option)) return { error: `${token.name} does not know ${name}` };
    if (made.action.source !== 'spell') return { error: `${name} changes a spell` };
    const picked = one.targetIds ?? [];
    if (option === 'careful' || option === 'heightened') {
      if (!made.action.save) return { error: `${name} changes a spell that calls for a saving throw` };
      if (picked.length === 0 || picked.some((id) => !targetIds.includes(id))) return { error: `${name} picks creatures among the spell's targets` };
      if (option === 'heightened' && picked.length !== 1) return { error: 'Heightened Spell picks one target' };
      const most = carefulCount(sheet);
      if (option === 'careful' && picked.length > most) return { error: `Careful Spell protects ${most} ${most === 1 ? 'creature' : 'creatures'} at most` };
      if (option === 'careful') made.protectedIds = new Set(picked);
      else made.heightenedId = picked[0];
    }
    if (option === 'quickened') {
      if (action.cost !== 'action' || action.cast?.longer) return { error: 'Quickened Spell changes a spell cast as an action' };
      const combat = getState(campaignId);
      if (someoneActing(combat) && combat.currentTokenId === token.id && combat.turn?.bonusAction) return { error: `${token.name} has used its Bonus Action this turn` };
      made.quickened = true;
    }
    if (option === 'subtle') made.subtle = true;
    if (option === 'extended') {
      const spell = action.spell ? findSpell(action.spell.id) : null;
      if (!spell || extendedRounds(durationRounds(spell, slotLevel ?? spell.level)) === null) return { error: 'Extended Spell changes a spell with a duration of 1 minute or longer' };
      made.extended = true;
    }
    if (option === 'distant') {
      const changed = distantAction(made.action);
      if (!changed) return { error: 'Distant Spell changes a spell with a range of Touch or more' };
      made.action = changed;
    }
    if (option === 'transmuted') {
      if (!one.damageType) return { error: 'Transmuted Spell names the damage type the spell deals instead' };
      const changed = transmutedAction(made.action, one.damageType);
      if (!changed) return { error: 'Transmuted Spell changes Acid, Cold, Fire, Lightning, Poison or Thunder damage to another of those types' };
      made.action = changed;
    }
    made.cost += cost;
    dearest = Math.max(dearest, cost);
  }
  const combat = getState(campaignId);
  if (active && hasFeature(features, APOTHEOSIS) && combat.currentTokenId === token.id && !featureUsed(campaignId, token.id, APOTHEOSIS)) {
    made.free = true;
    made.cost -= dearest;
  }
  const points = resourcesOf(sheet!).find((entry) => entry.name === 'Sorcery Points');
  if (made.cost > 0 && (!points || points.max - points.used < made.cost)) {
    return { error: `${options.map((one) => METAMAGIC[one.option].name).join(' and ')} ${also ? 'cost' : 'costs'} ${made.cost} Sorcery ${made.cost === 1 ? 'Point' : 'Points'}` };
  }
  return made;
}

/** What the options cost, spent as the spell is cast. */
export async function spendMetamagic(campaignId: string, token: Token, meta: Pick<Metamagic, 'cost' | 'free'>): Promise<void> {
  if (meta.free) useFeatureThisTurn(campaignId, token.id, APOTHEOSIS);
  if (meta.cost > 0) await spendSheetUse(campaignId, token, 'Sorcery Points', meta.cost);
}

/**
 * Extended Spell, once the spell is on its caster's token: twice the time, by the rounds and by the clock, and the
 * mark that gives Advantage on the saves that keep it. What the log says comes back.
 */
export async function extendCasting(io: Server, campaignId: string, mapId: string, casterId: string, action: Pick<CombatAction, 'spell'>, meta: Pick<Metamagic, 'extended'> | null): Promise<string[]> {
  const id = action.spell?.id;
  if (!meta?.extended || !id) return [];
  let lasts: number | null = null;
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((token) => {
      if (token.id !== casterId) return token;
      const running = runningOf(token.metadata);
      const newest = running.map((entry) => entry.spellId === id && !entry.extended).lastIndexOf(true);
      if (newest < 0) return token;
      const entry = running[newest];
      lasts = extendedRounds(entry.rounds);
      if (lasts === null) return token;
      const added = lasts - entry.rounds!;
      return withMetadata(token, { running: running.map((other, index) => (index === newest ? { ...entry, rounds: lasts, until: (entry.until ?? Date.now()) + added * 6000, extended: true } : other)) });
    })
  );
  return lasts === null ? [] : [`Extended Spell: ${lastsText(lasts)}`];
}

/** Extended Spell on an area that ends in a round of its own (Grease): twice the rounds. */
export function extendZone(campaignId: string, placed: SpellZone): void {
  if (placed.endsRound === undefined) return;
  const combat = getState(campaignId);
  placed.endsRound += placed.endsRound - combat.round;
  combat.zones = combat.zones.map((zone) => (zone.id === placed.id ? { ...zone, endsRound: placed.endsRound } : zone));
  setState(campaignId, combat);
}

/** Whether the spell a creature concentrates on was extended: Advantage on the save that keeps it. */
export const concentratesExtended = (token: Pick<Token, 'metadata'>): boolean => runningOf(token.metadata).some((entry) => entry.concentration && entry.extended === true);

/** A casting as its Metamagic changes it, a Quickened one costing the Bonus Action. */
export const quickenedAction = (action: CombatAction, meta: Metamagic | null): CombatAction => (meta ? { ...meta.action, ...(meta.quickened ? { cost: 'bonusAction' as const } : {}) } : action);
