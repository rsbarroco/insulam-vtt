// ============================================
// COMBAT.CAST: the spells with no attack roll, area or healing dice of their
// own, and the end of a spell its caster keeps going.
//
// What a spell does is rules/dnd/spellCasts.ts, castEffects.ts and
// summons.ts; what lasts is kept by runningSpells.ts. A spell in none of them
// is cast as its text: the slot is spent, its time and concentration are
// kept, and the table reads what it does.
// ============================================

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { readTokens, toJson } from '../../utils/prisma-json';
import { noClearPath } from '../../utils/clearPath';
import { lightAt } from '../../utils/spirit-layer';
import { distanceFeet } from '../../utils/boardSight';
import { canControlToken } from '../../services/permissions';
import { CombatCastSchema } from '../../validators/combat';
import { ackFrom, refuseRequest, type SocketAck } from '../ack';
import type { AuthenticatedSocket } from '../auth';
import { withinCeiling, type Token } from '../shared';
import { bestEffort, emitCharacterUpdated } from '../utils';
import { getState, setState, someoneActing } from '../initiativeState';
import { commitUndo, prepareUndo } from '../combatUndo';
import { castPlay } from '../combatPlay';
import { beginRunning, changeTokens, endRunning, runningOf, summonedBy, withMetadata, type RunningSpell } from '../runningSpells';
import type { CombatAction } from '../../rules/dnd/actions';
import { canAct, readConditions } from '../../rules/dnd/conditions';
import { rollDie } from '../../rules/dnd/d20';
import { adjustedDamage, rollDamage } from '../../rules/dnd/damage';
import { castEffectOf } from '../../rules/dnd/castEffects';
import {
  castProfileOf, castTargets, dispelDC, durationRounds, healAmount, lastsText, RESTORE_ENDS, restoreDice, shareOut, type CastProfile,
} from '../../rules/dnd/spellCasts';
import { castWithSlot, findSpell, type SheetSpellcasting, type Spell } from '../../rules/dnd/spells';
import { lastingSpellsOf } from '../../rules/dnd/spellEffects';
import { freeSquares, summonsOf, transformInto } from '../../rules/dnd/summons';
import { blessedHealerHealing, discipleOfLifeBonus, hasSupremeHealing } from '../../rules/dnd/cleric';
import { readDeathSaves } from '../../rules/dnd/deathSaves';
import { challengeNumber } from '../../rules/dnd/monsters';
import type { ResourceName } from '../../rules/dnd/resources';
import {
  actionsOf, applyDealt, applyRiders, combatant, currentMapOf, dailyUseRefusal, endSpells, giveTemporaryHitPointsTo, healToken, hiddenFromPlayers, keptFrom, mostHealing, offerCounterspell,
  releaseSpellConditions, sheetOf, spendAction, spendBonusAction, spendDailyUse, spendSheetUse, standing, startConcentration, takeCondition,
} from './combat';
import { castingModifierOf, endedByActing, endEffectOn, killOutright, saveAgainst, spellRefusal, tellTable } from './spellHooks';
import { fogHides } from '../../utils/fogMask';
import { resendInitiativeState } from './initiative';
import { payForCast, secondSlotRefusal } from './slotCasts';
import { castingMetamagic, extendCasting, quickenedAction, raisedBy, spendMetamagic } from './metamagic';
import { arrivalRefusal, boardOf, cellsOf, moveTo, overlaps, seesSquare, type Moved, type PlayedMap } from './castPlace';
import { changeSheet, useTableFeature } from './tableFeatures';
import { isSpellTurn } from '../../rules/dnd/spellTurns';
import { stoppedByWord, useSpellTurn } from './spellTurns';
import { wordsOfCreation } from '../../rules/dnd/bard';
import { RITUAL_ADEPT } from '../../rules/dnd/bookCasts';
import { DIVINE_INTERVENTION } from '../../rules/dnd/divineIntervention';
import { WISH_RESTS } from '../../rules/dnd/resources';
import { BERRIES, BERRIES_MADE, BERRIES_MS, berriesAfter } from '../../rules/dnd/goodberries';
import { isFeatureEffect } from '../../rules/dnd/timedFeatures';

interface Casting {
  io: Server;
  socket: AuthenticatedSocket;
  campaignId: string;
  map: PlayedMap;
  caster: Token;
  sheet: Record<string, unknown> | null;
  action: CombatAction;
  spell: Spell;
  profile: CastProfile;
  level: number;
  /** The slot it spends; null for a cantrip, a ritual or a cast without a slot. */
  slotLevel: number | null;
  targets: Token[];
  choice: string | undefined;
  point: { x: number; y: number } | undefined;
  modifier: number;
  dc: number;
  attackBonus: number;
}

/** What a casting did: the lines for the log, and what the spell keeps going. */
interface Outcome {
  lines: string[];
  created?: string[];
  moved?: Moved[];
}

/** The numbers a caster casts with: its sheet's, or the ones its action or stat block writes. */
function numbersOf(token: Token, sheet: Record<string, unknown> | null, actions: readonly CombatAction[]): { modifier: number; dc: number; attackBonus: number } {
  const casting = sheet?.spellcasting as { spellSaveDC?: unknown; spellAttackBonus?: unknown } | null | undefined;
  const modifier = castingModifierOf(token, sheet);
  const listedDc = actions.find((action) => action.source === 'spell' && action.save)?.save?.dc;
  const dc = typeof casting?.spellSaveDC === 'number' ? casting.spellSaveDC : (listedDc ?? 10 + modifier);
  return { modifier, dc, attackBonus: typeof casting?.spellAttackBonus === 'number' ? casting.spellAttackBonus : dc - 8 };
}

const running = (cast: Casting, rounds: number | null, extra: Partial<RunningSpell> = {}) => ({
  spell: cast.spell.name, spellId: cast.spell.id, level: cast.level, concentration: cast.spell.concentration, rounds, dc: cast.dc, bonus: cast.attackBonus, modifier: cast.modifier, ...extra,
});

/** Keep the spell going on its caster's token, with its effect on the creatures. */
const begin = (cast: Casting, effects: Parameters<typeof beginRunning>[5] = [], extra: Partial<RunningSpell> = {}, also?: Parameters<typeof beginRunning>[6]) =>
  beginRunning(cast.io, cast.campaignId, cast.map.id, cast.caster.id, running(cast, durationRounds(cast.spell, cast.level), extra), effects, also);

async function castEffect(cast: Casting): Promise<Outcome> {
  const { spell, choice, caster, targets, dc } = cast;
  const lines: string[] = [];
  let on = targets;
  // Enlarge/Reduce: a creature that is not willing makes the save; one of its caster's side is.
  if (cast.profile.resisted) {
    on = [];
    for (const token of targets) {
      if (token.id === caster.id || (token.disposition ?? 'neutral') === (caster.disposition ?? 'neutral') || (token.type === 'player' && caster.type === 'player')) {
        on.push(token);
        continue;
      }
      const save = await saveAgainst(cast.campaignId, cast.map.id, token, cast.profile.resisted, dc);
      lines.push(`${token.name}: ${save.text}, ${save.success ? 'resists' : 'fails'}`);
      if (!save.success) on.push(token);
    }
  }
  if (on.length === 0) return { lines };
  const row = castEffectOf(spell.id, choice);
  await begin(
    cast,
    on.map((token) => ({
      tokenId: token.id,
      effect: {
        ...(choice ? { detail: choice } : {}),
        ...(spell.id === 'mirror-image' ? { amount: 3 } : {}),
        ...(spell.id === 'sanctuary' || spell.id === 'dragons-breath' ? { dc } : {}),
      },
      ...(row?.conditions ? { conditions: row.conditions } : {}),
    })),
    choice ? { detail: choice } : {}
  );
  lines.push(`${on.map((token) => token.name).join(', ')}: under ${spell.name}${choice ? ` (${choice})` : ''} ${lastsText(durationRounds(spell, cast.level))}`);
  if (spell.id === 'protection-from-poison') {
    for (const token of on.filter((entry) => (entry.conditions ?? []).some((name) => name.toLowerCase() === 'poisoned'))) {
      await takeCondition(cast.io, cast.campaignId, cast.map.id, token.id, 'Poisoned');
      lines.push(`${token.name} is no longer Poisoned`);
    }
  }
  return { lines };
}

/** Take conditions off a creature for good, with the marks that would have ended them. */
async function cureOf(cast: Casting, token: Token, names: readonly string[]): Promise<string[]> {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const had = (token.conditions ?? []).filter((name) => wanted.has(name.toLowerCase()));
  if (had.length === 0) return [];
  const combat = getState(cast.campaignId);
  const kept = combat.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === token.id && wanted.has((mark.condition ?? '').toLowerCase())));
  if (kept.length !== combat.marks.length) {
    combat.marks = kept;
    setState(cast.campaignId, combat);
  }
  for (const name of had) await takeCondition(cast.io, cast.campaignId, cast.map.id, token.id, name);
  return had;
}

async function castRestore(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, caster, sheet, spell, targets, level } = cast;
  const lines: string[] = [];
  const sheets = await Promise.all(targets.map((token) => sheetOf(token, campaignId)));
  const missing = targets.map((token, index) => {
    const hp = combatant(token, sheets[index]).hp;
    return hp ? Math.max(0, hp.max - Math.max(0, hp.current)) : 0;
  });
  const dice = restoreDice(spell.id, level, cast.modifier);
  const shares = spell.id === 'mass-heal' ? shareOut(700, missing) : [];
  let healedAnother = false;
  for (const [index, token] of targets.entries()) {
    // The Life Domain's Supreme Healing, and Beacon of Hope on the creature: the most the dice can give.
    const most = hasSupremeHealing(sheet) || mostHealing(token);
    const rolled = dice ? (most ? { total: dice.count * dice.sides + dice.bonus, dice: [] as number[] } : rollDamage(dice)) : null;
    const fixed = spell.id === 'heal' ? healAmount(level) : spell.id === 'power-word-heal' ? missing[index] : (shares[index] ?? 0);
    const amount = (rolled ? rolled.total : fixed) + discipleOfLifeBonus(sheet, cast.slotLevel);
    if (amount > 0) await healToken(io, campaignId, map.id, token, amount);
    if (token.id !== caster.id) healedAnother = true;
    const ended = await cureOf(cast, token, RESTORE_ENDS[spell.id] ?? []);
    const how = rolled && rolled.dice.length > 0 ? ` (${dice!.count}d${dice!.sides} [${rolled.dice.join(', ')}])` : '';
    lines.push(`${token.name} regains ${amount} Hit Points${how}${ended.length > 0 ? ` and is no longer ${ended.join(' and ')}` : ''}`);
  }
  const owed = blessedHealerHealing(sheet, cast.slotLevel, healedAnother);
  if (owed > 0) {
    const blessed = await healToken(io, campaignId, map.id, caster, owed);
    if (blessed > 0) lines.push(`${caster.name} regains ${blessed} Hit Points (Blessed Healer)`);
  }
  if (spell.id === 'regenerate') await begin(cast, targets.map((token) => ({ tokenId: token.id, effect: {} })));
  return { lines };
}

/** The spells a curse is laid with, which Remove Curse and Greater Restoration lift. */
const CURSES = new Set(['hex', 'bestow-curse']);

async function castCure(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, spell, choice, targets } = cast;
  const [token] = targets;
  if (spell.id === 'remove-curse' || choice === 'A curse') {
    const ended = await endEffectOn(io, campaignId, map.id, token.id, (entry) => CURSES.has(entry.id ?? ''));
    return { lines: ended.length > 0 ? ended : [`${token.name}: the table ends the curses on it`] };
  }
  if (choice === '1 Exhaustion level') {
    const characterId = token.characterId;
    const lowered = characterId
      ? await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
          const fresh = await tx.character.findUnique({ where: { id: characterId } });
          const data = (fresh?.data ?? {}) as Record<string, unknown>;
          const level = typeof data.exhaustionLevel === 'number' ? data.exhaustionLevel : 0;
          if (!fresh || level <= 0) return null;
          return { level: level - 1, updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...data, exhaustionLevel: level - 1 }) } }) };
        })
      : null;
    if (!lowered) return { lines: [`${token.name} has no Exhaustion level kept on a sheet`] };
    await bestEffort('sheet after a restoration', () =>
      emitCharacterUpdated(campaignId, lowered.updated, { characterId: characterId!, userId: lowered.updated.userId, tokensChanged: false })
    );
    return { lines: [`${token.name} has ${lowered.level} Exhaustion ${lowered.level === 1 ? 'level' : 'levels'} left`] };
  }
  if (choice === 'Hit Point maximum reduction' || choice === 'Ability score reduction') {
    return { lines: [`${token.name}: the table puts back its ${choice === 'Ability score reduction' ? 'ability score' : 'Hit Point maximum'}`] };
  }
  const ended = await cureOf(cast, token, [choice!]);
  return { lines: [ended.length > 0 ? `${token.name} is no longer ${ended.join(' and ')}` : `${token.name} is not ${choice}`] };
}

async function castRevive(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, spell, targets } = cast;
  const [token] = targets;
  const hp = combatant(token, await sheetOf(token, campaignId)).hp;
  const whole = spell.id === 'resurrection' || spell.id === 'true-resurrection';
  const amount = whole && hp ? hp.max : 1;
  await healToken(io, campaignId, map.id, token, amount);
  await cureOf(cast, token, ['Unconscious', 'Dead']);
  const penalty = spell.id === 'raise-dead' || spell.id === 'resurrection' ? '; it has -4 to D20 Tests, 1 less after each Long Rest (the table keeps it)' : '';
  return { lines: [`${token.name} returns to life with ${amount} Hit ${amount === 1 ? 'Point' : 'Points'}${penalty}`] };
}

async function castStabilize(cast: Casting): Promise<Outcome> {
  const [token] = cast.targets;
  const characterId = token.characterId;
  if (!characterId) return { lines: [`${token.name} is Stable`] };
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return null;
    return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...((fresh.data ?? {}) as object), deathSaves: { successes: 3, failures: 0 } }) } });
  });
  if (updated) {
    await bestEffort('sheet after a creature was stabilized', () => emitCharacterUpdated(cast.campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false }));
  }
  return { lines: [`${token.name} is Stable`] };
}

async function castDispel(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, targets, level, modifier } = cast;
  const [target] = targets;
  const tokens = readTokens((await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } }))?.tokens ?? []);
  const token = tokens.find((entry) => entry.id === target.id) ?? target;
  const combat = getState(campaignId);
  const keptBy = (casterId: string, match: (entry: RunningSpell) => boolean) => runningOf(tokens.find((entry) => entry.id === casterId)?.metadata).find(match);
  // Every ongoing spell on the creature: the effects on its token, the fight's marks, the form it was given, and the spell that called it.
  const found = new Map<string, { name: string; level: number; end: () => Promise<unknown> }>();
  for (const entry of lastingSpellsOf(token.metadata).filter((other) => !isFeatureEffect(other.id))) {
    found.set(`${entry.casterId}:${entry.spell}:${entry.detail ?? ''}`, {
      name: entry.spell,
      level: entry.level ?? findSpell(entry.spell)?.level ?? 1,
      end: () => endEffectOn(io, campaignId, map.id, token.id, (other) => other.casterId === entry.casterId && other.spell === entry.spell && other.detail === entry.detail),
    });
  }
  for (const mark of combat.marks.filter((entry) => entry.targetId === token.id && entry.action && (entry.kind === 'spell' || (entry.kind === 'condition' && entry.spell)))) {
    const casterId = mark.spell?.casterId ?? mark.attackerId;
    const key = `${casterId}:${mark.action}:`;
    if ([...found.keys()].some((other) => other.startsWith(key))) continue;
    found.set(key, {
      name: mark.action!,
      level: keptBy(casterId, (entry) => entry.spell === mark.action)?.level ?? findSpell(mark.action!)?.level ?? 1,
      end: async () => {
        const now = getState(campaignId);
        const gone = now.marks.filter((other) => other.targetId === token.id && other.action === mark.action && (other.spell?.casterId ?? other.attackerId) === casterId && other.kind !== 'concentration');
        now.marks = now.marks.filter((other) => !gone.includes(other));
        setState(campaignId, now);
        await releaseSpellConditions(io, campaignId, gone);
      },
    });
  }
  const by = summonedBy(token) ?? ((token.metadata as Record<string, unknown>)?.polymorph as { casterId: string; running: string } | undefined) ?? null;
  const called = by ? keptBy(by.casterId, (entry) => entry.id === by.running) : undefined;
  if (by && called && !/instantaneous/i.test(findSpell(called.spellId)?.duration ?? '')) {
    found.set(called.id, { name: called.spell, level: called.level, end: () => endSpells(io, campaignId, by.casterId, [called]) });
  }
  if (found.size === 0) return { lines: [`no ongoing spell on ${token.name} for the VTT to end`] };
  const lines: string[] = [];
  for (const entry of found.values()) {
    const dc = dispelDC(entry.level, level);
    const die = dc === null ? 0 : rollDie(20);
    if (dc !== null && die + modifier < dc) {
      lines.push(`${entry.name} holds (${die} + ${modifier} vs DC ${dc})`);
      continue;
    }
    await entry.end();
    lines.push(`${entry.name} ends on ${token.name}${dc === null ? '' : ` (${die} + ${modifier} vs DC ${dc})`}`);
  }
  return { lines };
}

async function castPowerWord(cast: Casting): Promise<Outcome> {
  if (cast.targets.length > 1) {
    // Words of Creation: the same word to each.
    const lines: string[] = [];
    for (const target of cast.targets) lines.push(...(await castPowerWord({ ...cast, targets: [target] })).lines);
    return { lines };
  }
  const { io, campaignId, map, caster, spell, targets, dc } = cast;
  const [token] = targets;
  const sheet = await sheetOf(token, campaignId);
  const seen = combatant(token, sheet);
  const current = seen.hp?.current ?? 0;
  if (spell.id === 'power-word-stun') {
    if (current > 150) {
      stoppedByWord(campaignId, caster.id, token.id);
      return { lines: [`${token.name} is not stunned: its Speed is 0 until the start of ${caster.name}'s next turn`] };
    }
    const link = { name: spell.name, casterId: caster.id, mapId: map.id, concentration: false };
    return { lines: await applyRiders(io, campaignId, map.id, caster, token, [{ condition: 'Stunned', repeats: true }], { ability: 'con', dc }, link) };
  }
  if (current <= 100) return { lines: await killOutright(io, campaignId, map.id, token) };
  const rolled = rollDamage({ count: 12, sides: 12 });
  const dealt = adjustedDamage({ amount: rolled.total, type: 'psychic' }, seen.defences ?? {});
  const left = seen.hp ? { ...seen.hp, temp: Math.max(0, seen.hp.temp - dealt), current: Math.max(0, seen.hp.current - Math.max(0, dealt - seen.hp.temp)) } : null;
  const notes = await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt, hp: left }]);
  return { lines: [`${token.name} takes ${dealt} psychic damage (12d12 [${rolled.dice.join(', ')}])`, ...notes] };
}

/** Refused before anything is spent: where a teleport or what is summoned goes, and the form chosen. */
async function placeRefusal(cast: Casting): Promise<string | null> {
  const { spell, profile, caster, map, point, targets, choice, action } = cast;
  if (!profile.point) return null;
  if (!point) return `${spell.name}: choose the square on the map`;
  const tokens = readTokens(map.tokens);
  const board = boardOf(map);
  const reach = spell.id === 'misty-step' ? 30 : (action.rangeFeet ?? 5);
  if (distanceFeet(standing(caster), { ...standing(caster), cell: point }, board) > reach) return `That space is beyond the ${reach} ft range of ${spell.name}`;
  if (profile.kind === 'summon') {
    const made = summonsOf(spell.id, cast.level, choice, { attackBonus: cast.attackBonus, saveDC: cast.dc, modifier: cast.modifier });
    if ('error' in made) return made.error;
    return seesSquare(cast, point) ? null : `${spell.name}: choose a space ${caster.name} can see`;
  }
  // Dimension Door goes where the caster cannot see, and fails there against whoever is in the way.
  if (spell.id === 'misty-step') return arrivalRefusal(spell.name, cast, caster, tokens, point);
  const far = targets.find((token) => distanceFeet(standing(caster), standing(token), board) > 5);
  return far ? `${far.name} must be within 5 feet of ${caster.name}` : null;
}

async function castTeleport(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, caster, targets, spell } = cast;
  const point = cast.point!;
  const tokens = readTokens(map.tokens);
  const travellers = [caster, ...targets];
  const taken = tokens.filter((token) => !travellers.some((own) => own.id === token.id) && token.layer === caster.layer && token.type !== 'object').map(cellsOf);
  const own = cellsOf(caster);
  const blocked = point.x < 0 || point.y < 0 || point.x + own.width > map.width || point.y + own.height > map.height || taken.some((other) => overlaps({ ...own, ...point }, other));
  const moves = [{ id: caster.id, to: point }];
  if (!blocked) {
    for (const token of targets) {
      const size = Math.max(token.size?.width ?? 1, token.size?.height ?? 1);
      const [spot] = freeSquares(point, size, 1, map, [...taken, { ...own, ...point }], Math.max(own.width, size)) ?? [];
      if (spot) moves.push({ id: token.id, to: spot });
    }
  }
  if (blocked || moves.length < travellers.length) {
    // "If you would arrive in a space occupied by a creature… each take 4d6 Force damage, and the teleportation fails."
    const lines = [`${spell.name} fails`];
    const rolled = rollDamage({ count: 4, sides: 6 });
    for (const token of travellers) {
      const sheet = await sheetOf(token, campaignId);
      const seen = combatant(token, sheet);
      const dealt = adjustedDamage({ amount: rolled.total, type: 'force' }, seen.defences ?? {});
      const hp = seen.hp ? { ...seen.hp, temp: Math.max(0, seen.hp.temp - dealt), current: Math.max(0, seen.hp.current - Math.max(0, dealt - seen.hp.temp)) } : null;
      lines.push(`${token.name} takes ${dealt} force damage (4d6 [${rolled.dice.join(', ')}])`, ...(await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt, hp }])));
    }
    return { lines };
  }
  const moved = await moveTo(cast, moves);
  return { lines: [`${travellers.map((token) => token.name).join(' and ')} ${travellers.length === 1 ? 'teleports' : 'teleport'}`], moved };
}

async function castSummon(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, caster, spell, choice, level } = cast;
  const made = summonsOf(spell.id, level, choice, { attackBonus: cast.attackBonus, saveDC: cast.dc, modifier: cast.modifier });
  if ('error' in made) return { lines: [made.error] };
  // One familiar and one steed at a time.
  const before = runningOf(caster.metadata).filter((entry) => entry.spellId === spell.id);
  const lines = made.replaces ? await endRunning(io, campaignId, caster.id, (entry) => before.some((other) => other.id === entry.id)) : [];
  const tokens = readTokens((await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } }))?.tokens ?? []);
  const taken = tokens.filter((token) => token.layer === caster.layer && token.type !== 'object').map(cellsOf);
  const spots = freeSquares(cast.point!, made.creatures[0].size, made.creatures.length, map, taken);
  if (!spots) return { lines: [...lines, 'no room for it on the map: the table places it'] };
  const created: Token[] = [];
  const rounds = made.rounds !== undefined ? made.rounds : durationRounds(spell, level);
  await beginRunning(io, campaignId, map.id, caster.id, running(cast, rounds, { ...(choice ? { detail: choice } : {}) }), [], (list, entry) => {
    for (const [index, creature] of made.creatures.entries()) {
      created.push({
        id: randomUUID(), name: creature.name, imageUrl: '', position: spots[index], size: { width: creature.size, height: creature.size },
        layer: caster.layer, visible: caster.visible, controlledBy: caster.controlledBy ?? null, rotation: 0, conditions: [],
        metadata: { summonedBy: { casterId: caster.id, running: entry.id, ...(made.vanishes ? { vanishes: true } : {}) } },
        type: 'npc', disposition: caster.disposition ?? (caster.type === 'player' ? 'friendly' : null),
        hp: { current: creature.statBlock.hpMax, max: creature.statBlock.hpMax, temp: 0 }, showHpBar: true,
        statBlock: creature.statBlock as unknown as Record<string, unknown>,
        ...(caster.obscured ? { obscured: true } : {}),
      });
    }
    return [...list, ...created];
  });
  // Summon Dragon: its caster shares the Resistance chosen, on the same spell.
  if (spell.id === 'summon-dragon') {
    await changeTokens(io, campaignId, map.id, (list) =>
      list.map((token) => {
        const own = token.id === caster.id ? runningOf(token.metadata).filter((entry) => entry.spellId === spell.id).pop() : undefined;
        if (!own) return token;
        return withMetadata(token, { spellEffects: [...lastingSpellsOf(token.metadata), { spell: spell.name, id: spell.id, casterId: caster.id, level, running: own.id, detail: choice }] });
      })
    );
  }
  // "In combat, the creature shares your Initiative count, but it takes its turn immediately after yours."
  const combat = getState(campaignId);
  const place = combat.combatants.findIndex((entry) => entry.tokenId === caster.id);
  if (place >= 0) {
    const { initiative } = combat.combatants[place];
    combat.combatants = [
      ...combat.combatants.slice(0, place + 1),
      ...created.map((token) => ({ tokenId: token.id, mapId: map.id, name: token.name, imageUrl: '', initiative, hp: token.hp ?? null, type: 'npc' as const, disposition: token.disposition ?? null })),
      ...combat.combatants.slice(place + 1),
    ];
    setState(campaignId, combat);
    await resendInitiativeState(io, campaignId);
  }
  lines.push(`${created.map((token) => token.name).join(', ')} ${created.length === 1 ? 'appears' : 'appear'}${rounds === null ? '' : ` ${lastsText(rounds)}`}`);
  return { lines, created: created.map((token) => token.id) };
}

/** A creature's Challenge Rating, or its character's level. */
function ratingOf(token: Token, sheet: Record<string, unknown> | null): number {
  if (sheet) return typeof sheet.level === 'number' ? sheet.level : 1;
  const rating = (token.statBlock as { challengeRating?: unknown } | null | undefined)?.challengeRating;
  return typeof rating === 'string' || typeof rating === 'number' ? challengeNumber(String(rating)) || 0 : 0;
}

async function castTransform(cast: Casting): Promise<Outcome> {
  const { io, campaignId, map, caster, spell, choice, targets, dc } = cast;
  const lines: string[] = [];
  const changed: Token[] = [];
  const save = spell.id === 'polymorph' || spell.id === 'true-polymorph';
  for (const token of targets) {
    const willing = token.id === caster.id || (token.type === 'player' && caster.type === 'player') || (token.disposition ?? 'neutral') === (caster.disposition ?? 'neutral');
    if (save && !willing) {
      const saved = await saveAgainst(campaignId, map.id, token, 'wis', dc);
      lines.push(`${token.name}: ${saved.text}, ${saved.success ? 'resists' : 'fails'}`);
      if (saved.success) continue;
    }
    changed.push(token);
  }
  if (changed.length === 0) return { lines };
  const form = transformInto(spell.id, choice, 30);
  if ('error' in form) return { lines: [form.error] };
  const ids = new Set(changed.map((token) => token.id));
  const ends = spell.id === 'polymorph';
  await begin(cast, [], { detail: form.name }, (list, entry) =>
    list.map((token) => (ids.has(token.id) ? withMetadata(token, { wildShape: form.name, polymorph: { casterId: caster.id, running: entry.id, ...(ends ? { ends: true } : {}) } }) : token))
  );
  for (const token of changed) await giveTemporaryHitPointsTo(io, campaignId, map.id, token, form.statBlock.hpMax);
  lines.push(`${changed.map((token) => token.name).join(', ')} ${changed.length === 1 ? 'becomes' : 'become'} a ${form.name} (${form.statBlock.hpMax} Temporary Hit Points)`);
  return { lines };
}

const HANDLERS: Readonly<Record<CastProfile['kind'], (cast: Casting) => Promise<Outcome>>> = {
  text: async (cast) => {
    // Goodberry: ten berries in the caster's hand, eaten one at a time as a Bonus Action (tableFeatures.ts).
    if (cast.spell.id === 'goodberry') {
      await changeTokens(cast.io, cast.campaignId, cast.map.id, (list) =>
        list.map((token) => (token.id === cast.caster.id ? withMetadata(token, { [BERRIES]: berriesAfter(token.metadata, BERRIES_MADE, Date.now() + BERRIES_MS) }) : token))
      );
      return { lines: [`${BERRIES_MADE} berries appear in its hand, for 24 hours`] };
    }
    const rounds = durationRounds(cast.spell, cast.level);
    if (rounds !== 0) await begin(cast, [], cast.choice ? { detail: cast.choice } : {});
    return { lines: rounds === 0 ? [] : [lastsText(rounds)] };
  },
  effect: castEffect, restore: castRestore, cure: castCure, revive: castRevive, stabilize: castStabilize, dispel: castDispel, powerWord: castPowerWord,
  teleport: castTeleport, summon: castSummon, transform: castTransform,
  // Made before a casting is (tableFeatures.ts).
  feature: async () => ({ lines: [] }),
};

/** What the state of the target asks: a corpse for Revivify, a creature at 0 Hit Points for Spare the Dying, a form its rating allows. */
async function stateRefusal(cast: Casting): Promise<string | null> {
  const { spell, profile, targets, campaignId, socket, choice } = cast;
  for (const token of targets) {
    const sheet = await sheetOf(token, campaignId);
    const hp = combatant(token, sheet).hp;
    if (profile.kind === 'revive' || profile.kind === 'stabilize') {
      if (!hp || hp.current > 0) return `${token.name} is not at 0 Hit Points`;
      const dead = !sheet || readDeathSaves(sheet.deathSaves).failures >= 3;
      if (profile.kind === 'revive' && !dead && socket.role !== 'DM') return `${token.name} is not dead`;
      if (profile.kind === 'stabilize' && sheet && dead) return `${token.name} is dead`;
    }
    if (profile.kind === 'transform') {
      const form = transformInto(spell.id, choice, ratingOf(token, sheet));
      if ('error' in form) return form.error;
    }
  }
  return null;
}

async function cast(io: Server, socket: AuthenticatedSocket, campaignId: string, data: ReturnType<typeof CombatCastSchema.parse>, ack: SocketAck | null): Promise<void> {
  const refuse = (message: string) => refuseRequest(socket, ack, message);
  const map = await currentMapOf(io, campaignId);
  if (!map) return refuse('Combat is resolved for D&D campaigns, on the map on screen');
  const tokens = readTokens(map.tokens);
  const caster = tokens.find((token) => token.id === data.casterId);
  if (!caster || !canControlToken(socket.role, caster.controlledBy, socket.userId)) return refuse('You can only act for your own token');
  const hidden = hiddenFromPlayers(caster);

  // The caster's word that ends a spell: no action.
  if (data.end !== undefined) {
    const own = runningOf(caster.metadata).filter((entry) => entry.id === data.end);
    if (own.length === 0) return refuse(`${caster.name} is not keeping that spell going`);
    const undo = await prepareUndo(campaignId, map.id, []);
    if (undo) undo.removed = tokens.filter((token) => summonedBy(token)?.running === data.end);
    const lines = await endSpells(io, campaignId, caster.id, own);
    await resendInitiativeState(io, campaignId);
    const summary = `${caster.name} ends ${own[0].spell}${lines.length > 1 ? `: ${lines.slice(1).join('; ')}` : ''}`;
    commitUndo(campaignId, undo, summary);
    await tellTable(io, campaignId, summary, hidden);
    return void ack?.({ ok: true, summary });
  }

  const sheet = await sheetOf(caster, campaignId);
  if (!canAct(readConditions(combatant(caster, sheet).conditions))) return refuse(`${caster.name} is Incapacitated and cannot act`);
  const actions = actionsOf(caster, sheet);
  const listed = actions[data.action!];
  if (!listed?.cast) return refuse('That is not a spell cast this way');
  if (listed.feature && isSpellTurn(listed.feature.id)) return useSpellTurn({ io, socket, campaignId, map, tokens, caster, sheet, action: listed, data, refuse, ack });
  if (listed.feature) return useTableFeature({ io, socket, campaignId, map, tokens, caster, sheet, action: listed, data, refuse, ack });
  const spell = findSpell(listed.spell?.id ?? listed.name);
  if (!spell) return refuse(`${listed.name} is not a spell the VTT knows`);
  const isDm = socket.role === 'DM';
  const combat = getState(campaignId);
  const fighting = combat.active && combat.combatants.some((entry) => entry.tokenId === caster.id);
  const ownTurn = someoneActing(combat) && combat.currentTokenId === caster.id && combat.turn !== null;

  // A Ritual takes ten minutes more and no slot; a long casting does not fit in a turn.
  const ritual = data.ritual === true || listed.freeCast?.resource.endsWith(`(${RITUAL_ADEPT})`) === true;
  if (ritual && !listed.cast.ritual) return refuse(`${spell.name} is not a Ritual`);
  if (fighting && !isDm && (ritual || listed.cast.longer)) return refuse(`${spell.name} takes ${listed.cast.longer ?? '10 minutes'} to cast${ritual ? ' as a Ritual' : ''}, more than a turn`);
  if (ritual && data.slotLevel !== undefined) return refuse('A Ritual is cast at the spell’s own level, without a slot');
  const noUseLeft = ritual ? null : dailyUseRefusal(caster, listed);
  if (noUseLeft) return refuse(noUseLeft);
  const priced = ritual ? { action: listed, slotLevel: null } : castWithSlot(sheet as SheetSpellcasting | null, listed, data.slotLevel, raisedBy(data.metamagic));
  if ('error' in priced) return refuse(priced.error);
  const secondSlot = secondSlotRefusal(socket, campaignId, caster, priced.slotLevel);
  if (secondSlot) return refuse(secondSlot);
  const meta = data.metamagic ? castingMetamagic(campaignId, caster, sheet, priced.action.cast ? priced.action : listed, data.metamagic, data.targetIds ?? [], priced.slotLevel) : null;
  if (meta && 'error' in meta) return refuse(meta.error);
  const action = quickenedAction(priced.action.cast ? priced.action : listed, meta);
  const level = (priced.slotLevel ?? action.spell?.level ?? spell.level) + raisedBy(data.metamagic);
  const own = castProfileOf(spell);
  // An invocation's casting on its caster alone (Levitate, Invisibility): no other creature, and no save.
  const profile: CastProfile = listed.freeCast?.self ? { ...own, kind: listed.cast.kind, targets: 1, self: true, resisted: undefined } : own;
  if (listed.freeCast?.dim && !isDm && lightAt(map, caster) === 'bright') return refuse(`${listed.name}: ${caster.name} must be in Dim Light or Darkness`);

  // Whom it is cast on.
  const ids = profile.self ? [caster.id] : [...new Set(data.targetIds ?? [])];
  const words = wordsOfCreation(sheet, spell.id);
  const most = castTargets(spell, profile, level) + (words ? 1 : 0);
  if (profile.self && (data.targetIds ?? []).some((id) => id !== caster.id)) return refuse(`${spell.name} is cast on its caster alone`);
  if (ids.length > most) return refuse(most === 0 ? `${spell.name} is aimed at no creature` : `${spell.name} chooses ${most} ${most === 1 ? 'creature' : 'creatures'} at most at this level`);
  if (ids.length === 0 && most > 0 && profile.kind !== 'teleport') return refuse(`Choose the creatures ${spell.name} is cast on`);
  const board = boardOf(map);
  const reach = action.rangeFeet ?? 5;
  const targets: Token[] = [];
  for (const id of ids) {
    const token = tokens.find((entry) => entry.id === id);
    if (!token || token.layer !== caster.layer || keptFrom(socket, token, map)) return refuse('That creature is not on the map');
    if (profile.others && token.id === caster.id) return refuse(`${spell.name} is cast on another creature`);
    if (profile.kind !== 'teleport' && token.id !== caster.id && distanceFeet(standing(caster), standing(token), board) > reach) {
      return refuse(`${token.name} is beyond the ${reach <= 5 ? 'touch' : `${reach} ft range`} of ${spell.name}`);
    }
    const hidden = noClearPath(caster, token, map);
    if (hidden) return refuse(hidden);
    targets.push(token);
  }
  if (words && targets.length === 2 && distanceFeet(standing(targets[0]), standing(targets[1]), board) > 10) return refuse(`Words of Creation: ${targets[1].name} is more than 10 feet from ${targets[0].name}`);
  const barred = spellRefusal(caster, targets);
  if (barred) return refuse(barred);
  const choice = profile.choice?.options.find((option) => option.toLowerCase() === data.choice?.toLowerCase());
  if (profile.choice && !choice) return refuse(`${spell.name}: choose ${profile.choice.label.toLowerCase()}`);

  const casting: Casting = { io, socket, campaignId, map, caster, sheet, action, spell, profile, level, slotLevel: priced.slotLevel, targets, choice, point: data.point, ...numbersOf(caster, sheet, actions) };
  const unfit = (await placeRefusal(casting)) ?? (await stateRefusal(casting));
  if (unfit) return refuse(unfit);
  if (ownTurn && action.cost === 'bonusAction' && combat.turn!.bonusAction && !isDm) return refuse(`${caster.name} has used its Bonus Action this turn`);

  const spendCost = async () => {
    if (listed.cast!.longer || ritual) return;
    if (action.cost === 'bonusAction') {
      if (ownTurn) spendBonusAction(campaignId, caster.id);
      await resendInitiativeState(io, campaignId);
    } else await spendAction(io, campaignId, caster.id, 'Magic');
  };
  if (action.spell && !ritual) {
    const countered = await offerCounterspell(io, socket, campaignId, map, tokens, caster, sheet, action, meta?.subtle);
    if (countered) {
      await spendCost();
      return void ack?.({ ok: true, summary: countered, countered: true });
    }
  }

  const undo = await prepareUndo(campaignId, map.id, [caster.characterId, ...targets.map((token) => token.characterId)]);
  const unpaid = await payForCast(socket, campaignId, caster, spell.name, priced.slotLevel);
  if (unpaid) return refuse(unpaid);
  if (!ritual && listed.perDay && !(await spendDailyUse(io, campaignId, map.id, caster.id, listed.name, listed.perDay))) return refuse(`${caster.name} has no use of ${listed.name} left today`);
  if (!ritual && listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, caster, listed.freeCast.resource as ResourceName))) return refuse(`No use of ${listed.name} left until a Long Rest`);

  if (meta) await spendMetamagic(campaignId, caster, meta);
  // Greater Divine Intervention: a Wish keeps the feature away for 2d4 Long Rests.
  const wished = listed.freeCast?.resource === DIVINE_INTERVENTION && spell.id === 'wish' ? rollDie(4) + rollDie(4) : 0;
  const lines = await endedByActing(io, campaignId, map.id, caster, 'cast');
  if (wished > 0) {
    await changeSheet(campaignId, caster.characterId!, (own) => ({ ok: true, sheet: { ...own, featureUses: { ...((own.featureUses ?? {}) as Record<string, unknown>), [WISH_RESTS]: wished } } }));
    lines.push(`Divine Intervention is back after ${wished} Long Rests (2d4)`);
  }
  // Its concentration takes the place of the one before it, whose spell ends now.
  if (spell.concentration) lines.push(...(await releaseSpellConditions(io, campaignId, startConcentration(campaignId, caster.id, spell.name, spell.id === 'hunters-mark' ? targets[0].id : caster.id))));
  // Expeditious Retreat: "you take the Dash action" as it is cast.
  const outcome = await HANDLERS[profile.kind](casting);
  if (spell.id === 'expeditious-retreat' && ownTurn) {
    const now = getState(campaignId);
    if (now.turn) now.turn = { ...now.turn, dashes: now.turn.dashes + 1 };
    setState(campaignId, now);
    outcome.lines.push('it takes the Dash action');
  }
  lines.push(...(await extendCasting(io, campaignId, map.id, caster.id, action, meta)));
  await spendCost();
  if (undo) {
    if (outcome.created) undo.created = outcome.created;
    if (outcome.moved) undo.moved = outcome.moved;
    // What the cast took off the map (an earlier familiar, a dispelled spirit) comes back with an undo.
    const now = readTokens((await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } }))?.tokens ?? []);
    undo.removed = tokens.filter((token) => summonedBy(token) && !now.some((other) => other.id === token.id));
  }
  const said = [...outcome.lines, ...lines].filter(Boolean).join('; ');
  const summary = `${caster.name} casts ${spell.name}${ritual ? ' as a Ritual' : priced.slotLevel !== null ? ` (level ${priced.slotLevel})` : ''}${said ? `: ${said}` : ''}`;
  commitUndo(campaignId, undo, summary);
  const unseen = hidden || [caster, ...targets].some((token) => hiddenFromPlayers(token) || fogHides(map, token, token.controlledBy));
  await tellTable(io, campaignId, profile.kind === 'text' ? `${summary}\n${action.text ?? spell.description.join('\n')}` : summary, unseen, castPlay(map.id, caster.id, targets.map((token) => token.id)));
  ack?.({ ok: true, summary });
  logger.debug('combat.cast', { campaignId, casterId: caster.id, spell: spell.id });
}

export function registerCastHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * COMBAT.CAST — A caster casts a spell that `combat.actions` lists with `cast` (by its place there), at a slot level or as a `ritual` (no slot, not during the caster's fight): an effect kept on the `targetIds`, Hit Points or conditions restored, a creature revived or stabilized, spells dispelled, a Power Word, a teleport or a summoning at the `point` chosen, a transformation into the form named in `choice`, or a spell whose text the table plays. It is also how a character uses what `combat.actions` lists with `cast.kind: 'feature'`: a timed trait or feature (Draconic Flight, Large Form, Superior Defense, Holy Nimbus…), a cast without a slot, or what a spell lets a creature do on a later turn. `metamagic` takes the options of a Sorcerer. The caster and those it is on go with the `chat.system` line as its `play`, cut for each member to the tokens they are sent. The slot, the action or Bonus Action, and the concentration are spent and kept, Counterspell is asked, and the spell's time is counted. Or, with `end`, the caster ends a spell it keeps going (its `id` in the `running` list of `combat.actions`), which takes no action. The DM, or the player who controls the caster.
   */
  socket.on('combat.cast', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      if (!withinCeiling(socket, 'combat.cast', ack)) return;
      const parsed = CombatCastSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      await cast(io, socket, socket.campaignId, parsed.data, ack);
    } catch (error) {
      logger.error('combat.cast failed', { err: error });
      refuseRequest(socket, ack, 'Failed to cast the spell');
    }
  });
}
