// ============================================
// COMBAT.CAST for what is no spell: the features of timedFeatures.ts and
// Goodberry's berries. They share the menu, the targets and the square of a
// spell cast this way, and none of its slot, Counterspell or Magic action.
//
// Also here: what a feature of these does later, on a turn's start, on
// damage that would drop a creature, and when its creature is Incapacitated.
// ============================================

import type { Server } from 'socket.io';
import type { z } from 'zod';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { distanceFeet } from '../../utils/boardSight';
import { fogHides } from '../../utils/fogMask';
import { lightAt } from '../../utils/spirit-layer';
import type { CombatCastSchema } from '../../validators/combat';
import type { SocketAck } from '../ack';
import type { AuthenticatedSocket } from '../auth';
import { castPlay } from '../combatPlay';
import { commitUndo, prepareUndo } from '../combatUndo';
import { featureUsed, useFeatureThisTurn } from '../featureTurns';
import { getState, setState, someoneActing } from '../initiativeState';
import { beginRunning, changeTokens, endRunning, runningOf, withMetadata } from '../runningSpells';
import type { Token } from '../shared';
import { onTurnStart } from '../turnHooks';
import { bestEffort, emitCharacterUpdated } from '../utils';
import type { CombatAction } from '../../rules/dnd/actions';
import { auraFeet, auraOfProtectionBonus } from '../../rules/dnd/auras';
import { castEffectOf } from '../../rules/dnd/castEffects';
import { canAct, readConditions } from '../../rules/dnd/conditions';
import { applyDamage } from '../../rules/dnd/damage';
import { INTERVENTION } from '../../rules/dnd/divineIntervention';
import { BERRIES, berriesAfter, berriesOf, berriesUntil, EAT_BERRY, HAND_BERRIES } from '../../rules/dnd/goodberries';
import { sideOf } from '../../rules/dnd/opportunity';
import { abilityModifier, resourcesOf } from '../../rules/dnd/resources';
import { lastsText } from '../../rules/dnd/spellCasts';
import { lastingSpellsOf } from '../../rules/dnd/spellEffects';
import { ENDED_BY_INCAPACITATED, spendFeature, timedFeature } from '../../rules/dnd/timedFeatures';
import { applyDealt, combatant, healToken, hiddenFromPlayers, isRaging, keptFrom, setWildShape, proficiencyBonusOf, sheetOf, spendBonusAction, spendSheetUse, standing } from './combat';
import { arrivalRefusal, boardOf, cellsOf, moveTo, overlaps, type Moved, type PlayedMap } from './castPlace';
import { resendInitiativeState } from './initiative';
import { endedByActing, endEffectOn, spellRefusal, tellTable } from './spellHooks';

export interface Using {
  io: Server;
  socket: AuthenticatedSocket;
  campaignId: string;
  map: PlayedMap;
  tokens: Token[];
  caster: Token;
  sheet: Record<string, unknown> | null;
  action: CombatAction;
  data: z.infer<typeof CombatCastSchema>;
  refuse: (message: string) => void;
  ack: SocketAck | null;
}

/** Whether a player at the table may be shown a creature at all: not hidden, and not in the fog of the one who plays it. */
export const unshown = (map: PlayedMap, token: Token) => hiddenFromPlayers(token) || fogHides(map, token, token.controlledBy);

/** Change a character's sheet under its lock, and send it. False when `change` refuses. */
export async function changeSheet(campaignId: string, characterId: string, change: (sheet: Record<string, unknown>) => { ok: true; sheet: Record<string, unknown>; note?: string } | { ok: false; reason: string }): Promise<{ note?: string } | { refusal: string }> {
  const done = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const made = fresh ? change((fresh.data ?? {}) as Record<string, unknown>) : { ok: false as const, reason: 'The character is gone' };
    if (!made.ok) return { refusal: made.reason };
    return { note: made.note, updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(made.sheet) } }) };
  });
  if ('refusal' in done) return { refusal: done.refusal! };
  await bestEffort('sheet after a feature', () => emitCharacterUpdated(campaignId, done.updated, { characterId, userId: done.updated.userId, tokensChanged: false }));
  return done.note ? { note: done.note } : {};
}

/** Where a creature that becomes `size` squares wide has the room, keeping the space it has; null when it has none. */
function roomFor(map: PlayedMap, tokens: readonly Token[], token: Token, size: number): { x: number; y: number } | null {
  const own = cellsOf(token);
  const taken = tokens.filter((other) => other.id !== token.id && other.layer === token.layer && other.type !== 'object').map(cellsOf);
  for (let down = 0; down <= size - own.height; down++) {
    for (let left = 0; left <= size - own.width; left++) {
      const at = { x: own.x - left, y: own.y - down, width: size, height: size };
      if (at.x < 0 || at.y < 0 || at.x + size > map.width || at.y + size > map.height) continue;
      if (!taken.some((other) => overlaps(at, other))) return { x: at.x, y: at.y };
    }
  }
  return null;
}

/** Use one of the features of timedFeatures.ts, or Goodberry's berries. */
export async function useTableFeature(use: Using): Promise<void> {
  const { io, socket, campaignId, map, tokens, caster, sheet, action, data, refuse, ack } = use;
  const isDm = socket.role === 'DM';
  const id = action.feature!.id;
  const row = timedFeature(id);
  const combat = getState(campaignId);
  const fighting = combat.active && combat.combatants.some((entry) => entry.tokenId === caster.id);
  const ownTurn = someoneActing(combat) && combat.currentTokenId === caster.id && combat.turn !== null;
  if (data.ritual || data.slotLevel !== undefined) return refuse(`${action.name} is no spell`);

  const listed = action.cast!.choice;
  const choice = listed?.options.find((option) => option.toLowerCase() === data.choice?.toLowerCase());
  if (listed && !choice) return refuse(`${action.name}: choose ${listed.label.toLowerCase()}`);

  // Whom it is used on.
  const { maxTargets, self } = action.cast!;
  const ids = self ? [caster.id] : [...new Set(data.targetIds ?? [])];
  if (self && (data.targetIds ?? []).some((other) => other !== caster.id)) return refuse(`${action.name} is used on oneself alone`);
  if (ids.length > maxTargets) return refuse(`${action.name} chooses ${maxTargets} ${maxTargets === 1 ? 'creature' : 'creatures'} at most`);
  if (id === 'goodberry' && ids.length === 0) ids.push(caster.id);
  if (ids.length === 0 && maxTargets > 0) return refuse(`Choose the creatures ${action.name} is used on`);
  const targets: Token[] = [];
  for (const other of ids) {
    const token = tokens.find((entry) => entry.id === other);
    if (!token || token.layer !== caster.layer || keptFrom(socket, token, map)) return refuse('That creature is not on the map');
    if (token.id !== caster.id && distanceFeet(standing(caster), standing(token), boardOf(map)) > (action.rangeFeet ?? 5)) {
      return refuse(`${token.name} is beyond the ${action.rangeFeet ?? 5} ft range of ${action.name}`);
    }
    targets.push(token);
  }
  const barred = spellRefusal(caster, targets, false);
  if (barred) return refuse(barred);

  // When it can be used.
  if (fighting && !isDm) {
    if (!ownTurn) return refuse(`${action.name} is used on the creature’s own turn`);
    if (action.cost === 'bonusAction' && combat.turn!.bonusAction) return refuse(`${caster.name} has used its Bonus Action this turn`);
    if (id === 'superior-defense' && (combat.turn!.action !== null || combat.turn!.movementSpent > 0 || combat.turn!.bonusAction)) return refuse('Superior Defense is used at the start of the turn');
    if (id === 'blink-steps') {
      if (combat.turn!.action !== 'Attack' && combat.turn!.action !== 'Magic') return refuse('Blink Steps follows the Attack action or the Magic action');
      if (featureUsed(campaignId, caster.id, id)) return refuse(`${caster.name} has used Blink Steps after this action`);
    }
  }
  if (id === 'merge-with-shadows' && !isDm && lightAt(map, caster) === 'bright') return refuse(`${caster.name} must be in Dim Light or Darkness`);
  if (row?.rounds && runningOf(caster.metadata).some((entry) => entry.spellId === id)) return refuse(`${action.name} already lasts on ${caster.name}`);

  // Where it goes.
  if (action.feature!.point) {
    if (!data.point) return refuse(`${action.name}: choose the square on the map`);
    const far = distanceFeet(standing(caster), { ...standing(caster), cell: data.point }, boardOf(map)) > (action.rangeFeet ?? 30);
    if (far) return refuse(`That space is beyond the ${action.rangeFeet ?? 30} ft range of ${action.name}`);
    const taken = arrivalRefusal(action.name, { caster, map, socket }, caster, tokens, data.point);
    if (taken) return refuse(taken);
  }
  const wide = castEffectOf(id)?.grows ?? 0;
  const grows = wide > (caster.size?.width ?? 1) ? roomFor(map, tokens, caster, wide) : null;
  if (wide > (caster.size?.width ?? 1) && !grows) return refuse(`${caster.name} has no room to become Large there`);

  const undo = await prepareUndo(campaignId, map.id, [caster.characterId, ...targets.map((token) => token.characterId)]);
  let note: string | undefined;
  if (row && sheet && caster.characterId && (row.uses || id === 'nature-magician')) {
    const spent = await changeSheet(campaignId, caster.characterId, (fresh) => spendFeature(id, fresh, choice));
    if ('refusal' in spent) return refuse(spent.refusal);
    note = spent.note;
  }
  if (action.cost === 'bonusAction' && ownTurn) spendBonusAction(campaignId, caster.id);
  const lines: string[] = await endedByActing(io, campaignId, map.id, caster, 'act');
  const moved: Moved[] = [];

  if (id === 'goodberry') lines.push(...(await berries(use, targets[0], choice!)));
  else if (id === 'divine-intervention') {
    await changeTokens(io, campaignId, map.id, (list) => list.map((token) => (token.id === caster.id ? withMetadata(token, { [INTERVENTION]: choice }) : token)));
    const summary = `${choice} is among ${caster.name}'s actions, cast without a spell slot`;
    commitUndo(campaignId, undo, summary);
    return void ack?.({ ok: true, summary });
  } else if (id === 'gift-of-the-protectors') {
    await endRunning(io, campaignId, caster.id, (entry) => entry.spellId === id);
    await beginRunning(io, campaignId, map.id, caster.id, { spell: action.name, spellId: id, level: 0, concentration: false, rounds: null }, targets.map((token) => ({ tokenId: token.id, effect: {} })));
    lines.push(`its page bears ${targets.map((token) => token.name).join(', ')}`);
  } else if (row?.teleport) {
    moved.push(...(await moveTo({ io, socket, campaignId, map }, [{ id: caster.id, to: data.point! }])));
    if (id === 'blink-steps') useFeatureThisTurn(campaignId, caster.id, id);
    lines.push('it teleports');
  } else if (row && (row.rounds || castEffectOf(id))) {
    const was = { width: caster.size?.width ?? 1, height: caster.size?.height ?? 1 };
    await beginRunning(
      io, campaignId, map.id, caster.id,
      { spell: action.name, spellId: id, level: 0, concentration: false, rounds: row.rounds ?? null },
      [{ tokenId: caster.id, effect: grows ? { size: was } : {}, conditions: castEffectOf(id)?.conditions }],
      grows ? (list) => list.map((token) => (token.id === caster.id ? { ...token, size: { width: wide, height: wide }, position: { ...token.position, ...grows } } : token)) : undefined
    );
    if (grows) moved.push({ id: caster.id, from: { x: caster.position.x, y: caster.position.y }, to: grows });
    lines.push(row.rounds ? lastsText(row.rounds) : 'it is Invisible');
  }
  if (note) lines.push(note);
  if (undo && moved.length > 0) undo.moved = moved;
  await resendInitiativeState(io, campaignId);
  const summary = `${caster.name}: ${id === 'goodberry' ? 'Goodberry' : action.name}${lines.length > 0 ? `, ${lines.join('; ')}` : ''}`;
  commitUndo(campaignId, undo, summary);
  await tellTable(io, campaignId, summary, unshown(map, caster) || targets.some((token) => unshown(map, token)), castPlay(map.id, caster.id, targets.map((token) => token.id)));
  ack?.({ ok: true, summary });
}

/** A berry eaten, or some handed to a creature beside. */
async function berries({ io, campaignId, map, caster }: Pick<Using, 'io' | 'campaignId' | 'map' | 'caster'>, target: Token, choice: string): Promise<string[]> {
  const given = HAND_BERRIES[choice] ?? 1;
  const eats = choice === EAT_BERRY;
  await changeTokens(io, campaignId, map.id, (list) => {
    const until = berriesUntil(list.find((token) => token.id === caster.id)?.metadata);
    return list.map((token) => {
      let changed = token;
      if (token.id === caster.id && (eats || target.id !== caster.id)) changed = withMetadata(changed, { [BERRIES]: berriesAfter(changed.metadata, -given, until) });
      if (!eats && token.id === target.id && target.id !== caster.id) changed = withMetadata(changed, { [BERRIES]: berriesAfter(changed.metadata, given, until) });
      return changed;
    });
  });
  if (!eats) return [target.id === caster.id ? 'keeps them' : `hands ${target.name} ${given} ${given === 1 ? 'berry' : 'berries'}`];
  await healToken(io, campaignId, map.id, target, 1);
  const now = await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } });
  const left = berriesOf(readTokens(now?.tokens ?? []).find((token) => token.id === caster.id)?.metadata);
  return [`${target.name} eats a berry and regains 1 Hit Point (${left} left)`];
}

/** What keeps a creature at 1 Hit Point when damage would drop it to 0 and not kill it outright: its name on a Warlock's page (Gift of the Protectors). */
export async function pageOfShadows(campaignId: string, mapId: string, token: Token): Promise<{ from: string; spend: () => Promise<unknown> } | null> {
  const named = lastingSpellsOf(token.metadata).filter((entry) => entry.id === 'gift-of-the-protectors');
  if (named.length === 0) return null;
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
  for (const entry of named) {
    const holder = readTokens(map?.tokens ?? []).find((other) => other.id === entry.casterId);
    const sheet = holder ? await sheetOf(holder, campaignId) : null;
    const uses = sheet ? resourcesOf(sheet).find((other) => other.name === 'Gift of the Protectors') : undefined;
    if (holder && uses && uses.used < uses.max) return { from: 'Gift of the Protectors', spend: () => spendSheetUse(campaignId, holder, 'Gift of the Protectors') };
  }
  return null;
}

/** The features that end once their creature is Incapacitated: asked after damage and as a condition comes. */
export async function endWhenIncapacitated(io: Server, campaignId: string, mapId: string, token: Token): Promise<string[]> {
  const ends = lastingSpellsOf(token.metadata).filter((entry) => ENDED_BY_INCAPACITATED.has(entry.id ?? ''));
  const raging = isRaging(campaignId, token.id);
  const form = token.characterId ? (token.metadata as { wildShape?: unknown } | undefined)?.wildShape : undefined;
  if ((ends.length === 0 && !raging && !form) || canAct(readConditions(combatant(token, await sheetOf(token, campaignId)).conditions))) return [];
  const lines = ends.length > 0 ? await endEffectOn(io, campaignId, mapId, token.id, (entry) => ENDED_BY_INCAPACITATED.has(entry.id ?? '')) : [];
  if (raging) {
    const combat = getState(campaignId);
    combat.marks = combat.marks.filter((mark) => !(mark.kind === 'rage' && mark.attackerId === token.id));
    setState(campaignId, combat);
    lines.push('its Rage ends');
  }
  // A Druid's own form: Polymorph and the like last for their spell's time.
  if (form && !(token.metadata as { polymorph?: unknown }).polymorph) {
    await setWildShape(io, campaignId, { id: mapId }, token.id, null);
    lines.push('its Wild Shape form ends');
  }
  return lines;
}

/** Holy Nimbus: an enemy that starts its turn in the aura takes Radiant damage. Also ends what an Incapacitated creature keeps. */
async function featuresAtTurnStart(io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const mapId = getState(campaignId).combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  if (!map) return;
  const tokens = readTokens(map.tokens);
  const token = tokens.find((entry) => entry.id === tokenId);
  if (!token) return;
  const own = await endWhenIncapacitated(io, campaignId, map.id, token);
  if (own.length > 0) await tellTable(io, campaignId, `${token.name}: ${own.join('; ')}`, unshown(map, token));
  const side = sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });
  for (const paladin of tokens) {
    if (paladin.id === token.id || paladin.layer !== token.layer || !lastingSpellsOf(paladin.metadata).some((entry) => entry.id === 'holy-nimbus')) continue;
    const theirs = sideOf({ type: paladin.type ?? 'npc', disposition: paladin.disposition ?? null });
    if (side === null || theirs === null || side === theirs || spellRefusal(paladin, [token], false)) continue;
    const sheet = await sheetOf(paladin, campaignId);
    if (!sheet || auraOfProtectionBonus(sheet) === 0 || !canAct(readConditions(combatant(paladin, sheet).conditions))) continue;
    if (distanceFeet(standing(paladin), standing(token), boardOf(map)) > auraFeet(sheet)) continue;
    const struckSheet = await sheetOf(token, campaignId);
    const struck = combatant(token, struckSheet);
    const applied = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: Math.max(0, abilityModifier(sheet, 'charisma') + proficiencyBonusOf(paladin, sheet)), type: 'radiant' }], struck.defences);
    const notes = await applyDealt(io, campaignId, map.id, [{ token, sheet: struckSheet, dealt: applied.dealt, hp: struck.hp ? applied.hp : null }]);
    await tellTable(io, campaignId, [`Holy Nimbus: ${token.name} takes ${applied.dealt} radiant damage`, ...notes].join('; '), unshown(map, token) || unshown(map, paladin));
  }
}
onTurnStart(featuresAtTurnStart);
