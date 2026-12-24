// ============================================
// Spells on the turns after their cast, where they are more than an attack or
// a save their caster forces (SRD 5.2.1; rules/dnd/spellTurns.ts lists the
// actions):
//
//   • Haste's additional action: Attack (one attack only), Dash, Disengage,
//     Hide or Utilize.
//   • The action that frees a creature of Irresistible Dance, Maze,
//     Ensnaring Strike or Phantasmal Force.
//   • Conjure Celestial's Healing Light, on the creatures its caster names.
//   • Gust of Wind: the way it blows, the save of a creature that ends its
//     turn in it, and the Bonus Action that turns it.
//   • Chromatic Orb's leaps.
//   • Command's Approach and Flee: the creature walks, on its own turn.
//   • Blink: the d6 at the end of each turn, and the way back.
// ============================================

import type { Server } from 'socket.io';
import { prisma } from '../../config/database';
import { readTokens } from '../../utils/prisma-json';
import { coverBetween, distanceFeet, standingGround } from '../../utils/boardSight';
import { sceneryBefore } from '../../utils/coverOnMap';
import { fogHides } from '../../utils/fogMask';
import { sightOnMap } from '../../utils/sceneOnMap';
import { readTileHeights } from '../../utils/tileHeights';
import type { WallSegment } from '../../types/walls';
import type { AuthenticatedSocket } from '../auth';
import { castPlay } from '../combatPlay';
import { commitUndo, prepareUndo } from '../combatUndo';
import { featureUsed, useFeatureThisTurn } from '../featureTurns';
import { getState, setState, someoneActing } from '../initiativeState';
import { addEffects, beginRunning, changeRunning, endRunning, runningOf } from '../runningSpells';
import type { Token } from '../shared';
import { onTurnEnd, onTurnStart } from '../turnHooks';
import type { CombatAction } from '../../rules/dnd/actions';
import { approachPath, fleePath, segmentsCross, type Square, type Steps } from '../../rules/dnd/commandedPath';
import { canAct, effectiveSpeed, readConditions } from '../../rules/dnd/conditions';
import { rollDie } from '../../rules/dnd/d20';
import { rollDamage } from '../../rules/dnd/damage';
import { sheetSpeed } from '../../rules/dnd/species';
import { lastingSpellsOf, spellSpeed } from '../../rules/dnd/spellEffects';
import { HEALING_LIGHT, healingLight, inGust, orbLeaps, orbLeapsOf, RELEASES, releaseOf, TURN_THE_WIND } from '../../rules/dnd/spellTurns';
import { healToken, hiddenFromPlayers, keptFrom, offerOpportunityAttacks, sheetOf, skillBonusOf, spendAction, spendBonusAction, standing, type currentMapOf } from './combat';
import { boardOf, moveTo } from './castPlace';
import { resendInitiativeState } from './initiative';
import { endEffectOn, saveAgainst, sayRoll, spellRefusal, tellTable } from './spellHooks';
import { pushAway, tokenInFight, type AfterHit } from './spellAftermath';
import { unshown, type Using } from './tableFeatures';

type PlayedMap = NonNullable<Awaited<ReturnType<typeof currentMapOf>>>;

// ---------- Haste ----------

const HASTE_ACTIONS = ['Attack', 'Dash', 'Disengage', 'Hide', 'Utilize'] as const;

/** Take Haste's additional action on the creature's own turn. The attack and the Hide are made next, as any other. */
export async function takeHasteAction(io: Server, campaignId: string, map: PlayedMap, token: Token, as: string | undefined): Promise<{ summary: string } | { refusal: string }> {
  const combat = getState(campaignId);
  if (!someoneActing(combat) || combat.currentTokenId !== token.id || !combat.turn) return { refusal: 'Haste’s additional action is taken on the creature’s own turn' };
  if (!combat.marks.some((mark) => mark.kind === 'spell' && mark.action === 'Haste' && mark.targetId === token.id)) return { refusal: `${token.name} is not under Haste` };
  if (combat.turn.hasted) return { refusal: `${token.name} has used Haste’s additional action this turn` };
  if (!canAct(readConditions(token.conditions ?? []))) return { refusal: `${token.name} is Incapacitated and cannot act` };
  const chosen = HASTE_ACTIONS.find((name) => name === as);
  if (!chosen) return { refusal: 'Haste’s additional action is the Attack (one attack only), Dash, Disengage, Hide or Utilize action' };
  const undo = await prepareUndo(campaignId, map.id, [token.characterId]);
  const now = getState(campaignId);
  now.turn = {
    ...now.turn!,
    hasted: chosen === 'Attack' ? 'attack' : chosen === 'Hide' ? 'hide' : 'used',
    ...(chosen === 'Dash' ? { dashes: now.turn!.dashes + 1 } : {}),
    ...(chosen === 'Disengage' ? { disengaged: true } : {}),
  };
  setState(campaignId, now);
  await resendInitiativeState(io, campaignId);
  const summary = `Haste: ${token.name} takes the ${chosen} action${chosen === 'Attack' ? ', one attack only' : ''} besides its own`;
  commitUndo(campaignId, undo, summary);
  await tellTable(io, campaignId, summary, unshown(map, token));
  return { summary };
}

/** The attack or the Hide of Haste's action is made. */
export function useHaste(campaignId: string): void {
  const now = getState(campaignId);
  if (!now.turn) return;
  now.turn = { ...now.turn, hasted: 'used' };
  setState(campaignId, now);
}

// ---------- From the menu ----------

/** Use one of the actions of rules/dnd/spellTurns.ts. */
export async function useSpellTurn(use: Using): Promise<void> {
  const { io, socket, campaignId, map, tokens, caster, sheet, action, data, refuse, ack } = use;
  const id = action.feature!.id;
  const combat = getState(campaignId);
  const fighting = combat.active && combat.combatants.some((entry) => entry.tokenId === caster.id);
  const ownTurn = someoneActing(combat) && combat.currentTokenId === caster.id && combat.turn !== null;
  const isDm = socket.role === 'DM';
  if (data.ritual || data.slotLevel !== undefined || data.metamagic) return refuse(`${action.name} is not cast again`);
  // Healing Light also falls on another creature's turn, as it enters the Cylinder or ends its turn there.
  if (fighting && !isDm && !ownTurn && id !== HEALING_LIGHT) return refuse(`${action.name} is used on the creature’s own turn`);
  if (fighting && !isDm && action.cost === 'bonusAction' && combat.turn!.bonusAction) return refuse(`${caster.name} has used its Bonus Action this turn`);

  const released = releaseOf(id);
  if (released) {
    const row = RELEASES[released];
    // Of two castings on it, the one that is harder to be free of last: any is the creature's to try.
    const entry = lastingSpellsOf(caster.metadata).find((kept) => kept.id === released);
    if (!entry) return refuse(`${caster.name} is not under that spell`);
    if (ownTurn && !isDm && combat.turn!.action !== null) return refuse(`${caster.name} has used its action this turn`);
    if (released !== 'maze' && !canAct(readConditions(caster.conditions ?? []))) return refuse(`${caster.name} is Incapacitated and cannot act`);
    const dc = row.dc ?? entry.dc;
    if (dc === undefined) return refuse(`${action.name}: its DC is not kept; the table rolls it`);
    const undo = await prepareUndo(campaignId, map.id, [caster.characterId]);
    let rolled: { success: boolean; total: number; text: string };
    if (row.save) rolled = await saveAgainst(campaignId, map.id, caster, row.save, dc);
    else {
      const bonus = skillBonusOf(caster, sheet, row.check!) ?? 0;
      const state = readConditions(caster.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined);
      const die = rollDie(20);
      const total = die + bonus - 2 * state.exhaustion;
      rolled = { success: total >= dc, total, text: `d20 ${die}${bonus < 0 ? ' - ' : ' + '}${Math.abs(bonus)}${state.exhaustion > 0 ? ` - ${2 * state.exhaustion}` : ''} = ${total} vs DC ${dc}` };
    }
    const ends = rolled.success ? await endRunning(io, campaignId, entry.casterId, (kept) => kept.id === entry.running) : [];
    if (rolled.success && ends.length === 0) ends.push(...(await endEffectOn(io, campaignId, map.id, caster.id, (kept) => kept.id === released)));
    await spendAction(io, campaignId, caster.id, row.save ? 'Magic' : row.check === 'investigation' ? 'Study' : 'Utilize');
    const summary = `${action.name}: ${caster.name} ${row.save ? 'repeats the save' : `makes ${row.check === 'athletics' ? 'a Strength (Athletics)' : 'an Intelligence (Investigation)'} check`}, ${rolled.text}, ${rolled.success ? 'success' : 'failure'}${ends.length > 0 ? `; ${ends.join('; ')}` : ''}`;
    commitUndo(campaignId, undo, summary);
    await sayRoll(io, socket, campaignId, rolled.total, caster.name, summary, unshown(map, caster));
    return void ack?.({ ok: true, summary });
  }

  if (id === TURN_THE_WIND) {
    const kept = runningOf(caster.metadata).find((entry) => entry.spellId === 'gust-of-wind');
    if (!kept) return refuse(`${caster.name} keeps no Gust of Wind`);
    if (!data.point || (data.point.x === caster.position.x && data.point.y === caster.position.y)) return refuse('Choose a square the wind blows toward');
    const undo = await prepareUndo(campaignId, map.id, [caster.characterId]);
    await changeRunning(io, campaignId, map.id, caster.id, kept.id, { aim: toward(caster, data.point) });
    if (ownTurn) spendBonusAction(campaignId, caster.id);
    await resendInitiativeState(io, campaignId);
    const summary = `${caster.name} turns the Gust of Wind`;
    commitUndo(campaignId, undo, summary);
    await tellTable(io, campaignId, summary, unshown(map, caster), castPlay(map.id, caster.id, []));
    return void ack?.({ ok: true, summary });
  }

  // Healing Light: each creature its caster names regains the Hit Points, once on a turn.
  const kept = runningOf(caster.metadata).find((entry) => entry.spellId === 'conjure-celestial');
  if (!kept) return refuse(`${caster.name} keeps no Conjure Celestial`);
  const targets: Token[] = [];
  for (const other of new Set(data.targetIds ?? [])) {
    const token = tokens.find((entry) => entry.id === other);
    if (!token || token.layer !== caster.layer || keptFrom(socket, token, map)) return refuse('That creature is not on the map');
    if (featureUsed(campaignId, token.id, HEALING_LIGHT)) return refuse(`${token.name} has been bathed in the light this turn`);
    targets.push(token);
  }
  if (targets.length === 0) return refuse('Choose the creatures the Healing Light shines on');
  if (targets.length > action.cast!.maxTargets) return refuse(`${action.name} chooses ${action.cast!.maxTargets} creatures at most`);
  const barred = spellRefusal(caster, targets, false);
  if (barred) return refuse(barred);
  const undo = await prepareUndo(campaignId, map.id, targets.map((token) => token.characterId));
  const { roll, bonus } = healingLight(kept.level, kept.modifier ?? 0);
  const lines: string[] = [];
  let whole = 0;
  for (const token of targets) {
    const rolled = rollDamage({ ...roll, bonus });
    whole += rolled.total;
    await healToken(io, campaignId, map.id, token, rolled.total);
    useFeatureThisTurn(campaignId, token.id, HEALING_LIGHT);
    lines.push(`${token.name} regains ${rolled.total} Hit Points (${roll.count}d12 [${rolled.dice.join(', ')}] + ${bonus})`);
  }
  await resendInitiativeState(io, campaignId);
  const summary = `Conjure Celestial, Healing Light: ${lines.join('; ')}`;
  commitUndo(campaignId, undo, summary);
  await sayRoll(io, socket, campaignId, whole, caster.name, summary, unshown(map, caster) || targets.some((token) => unshown(map, token)));
  ack?.({ ok: true, summary });
}

// ---------- Gust of Wind ----------

const centre = (token: Token) => ({ x: token.position.x + (token.size?.width ?? 1) / 2, y: token.position.y + (token.size?.height ?? 1) / 2 });

const toward = (caster: Token, square: Square) => {
  const from = centre(caster);
  return { x: square.x + 0.5 - from.x, y: square.y + 0.5 - from.y };
};

/** Keep the way a Gust of Wind blows as it is cast: toward the square aimed at, or the middle of the creatures it caught. */
export async function aimWind(io: Server, campaignId: string, mapId: string, caster: Token, running: string, targets: readonly Token[], point?: Square): Promise<void> {
  const from = centre(caster);
  const middle = targets.map(centre);
  const aim = point ? toward(caster, point) : middle.length > 0 ? { x: middle.reduce((sum, at) => sum + at.x, 0) / middle.length - from.x, y: middle.reduce((sum, at) => sum + at.y, 0) / middle.length - from.y } : null;
  if (aim && (aim.x !== 0 || aim.y !== 0)) await changeRunning(io, campaignId, mapId, caster.id, running, { aim });
}

/** "A creature that ends its turn in the Line must make the same save." */
async function windAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  const map = found ? await prisma.map.findUnique({ where: { id: found.mapId } }) : null;
  if (!map) return;
  for (const caster of readTokens(map.tokens)) {
    const wind = runningOf(caster.metadata).find((entry) => entry.spellId === 'gust-of-wind' && entry.aim && entry.dc !== undefined);
    if (!wind || caster.id === tokenId) continue;
    const token = (await tokenInFight(campaignId, tokenId))?.token;
    if (!token || token.layer !== caster.layer || token.type === 'object' || spellRefusal(caster, [token], false)) continue;
    if (!inGust(centre(caster), wind.aim!, centre(token), map.feetPerSquare)) continue;
    if (coverBetween(standing(caster), standing(token), { heights: readTileHeights(map.tileHeights), others: [], scenery: sceneryBefore(caster, map) }) === 'total') continue;
    const save = await saveAgainst(campaignId, map.id, token, 'str', wind.dc!);
    const feet = save.success ? 0 : await pushAway(io, campaignId, map, caster, token.id, 15);
    await sayRoll(
      io, socket, campaignId, save.total, token.name,
      `${token.name} ends its turn in the Gust of Wind: ${save.text}, ${save.success ? 'success' : feet > 0 ? `failure, pushed ${feet} ft` : 'failure, with nowhere to be pushed'}`,
      unshown(map, token) || unshown(map, caster)
    );
  }
}
onTurnEnd(windAtTurnEnd);

// ---------- Chromatic Orb ----------

/** A hit with the orb: with two d8s alike it can leap, a last action of the same cast. */
export async function orbLeap({ io, campaignId, map, caster, target, action, result, level }: AfterHit): Promise<string[]> {
  const dice = result.damage.flatMap((line) => line.rolled.dice);
  if (!orbLeaps(dice)) return [];
  const earlier = action.followUp ? runningOf(caster.metadata).find((entry) => entry.id === action.followUp!.running) : undefined;
  const left = action.followUp ? (earlier?.left ?? 1) - 1 : orbLeapsOf(level);
  if (left <= 0) return [];
  const type = action.attack?.damage[0]?.type;
  await beginRunning(io, campaignId, map.id, caster.id, {
    spell: 'Chromatic Orb', spellId: 'chromatic-orb', level, concentration: false, rounds: 1, left,
    bonus: action.attack!.bonus, ...(type ? { detail: type[0].toUpperCase() + type.slice(1) } : {}),
    leap: { from: target.id, struck: [...(earlier?.leap?.struck ?? []), target.id] },
  });
  return ['two dice show the same number: the orb can leap to another creature within 30 ft of it (Chromatic Orb: leap, among the actions)'];
}

/** Why the orb cannot leap to a creature: it was aimed at it already, or it stands farther than 30 feet from the last one. */
export function orbRefusal(campaignMap: Parameters<typeof boardOf>[0], caster: Token, action: CombatAction, target: Token, tokens: readonly Token[]): string | null {
  if (action.followUp?.spellId !== 'chromatic-orb') return null;
  const kept = runningOf(caster.metadata).find((entry) => entry.id === action.followUp!.running);
  if (!kept?.leap) return 'The orb has no leap left';
  if (kept.leap.struck.includes(target.id)) return `Each creature is targeted once by the orb: not ${target.name} again`;
  const from = tokens.find((token) => token.id === kept.leap!.from);
  return from && distanceFeet(standing(from), standing(target), boardOf(campaignMap)) > 30 ? `${target.name} is more than 30 feet from the creature the orb leaps from` : null;
}

// ---------- Command ----------

/** Whether a creature can step from one square to the next: on the map, no wall, scenery, cliff or creature in the way. */
function stepsOn(map: PlayedMap | NonNullable<Awaited<ReturnType<typeof prisma.map.findUnique>>>, mover: Token, tokens: readonly Token[]): Steps {
  const walls = (sightOnMap(map.wallSegments, map.lights, map, map.height, map.gridSize).walls as WallSegment[]).filter((wall) => wall.type !== 'door-open');
  const heights = readTileHeights(map.tileHeights);
  const size = { width: mover.size?.width ?? 1, height: mover.size?.height ?? 1 };
  const others = tokens.filter((token) => token.id !== mover.id && token.layer === mover.layer && token.type !== 'object' && !(token.hp && token.hp.max > 0 && token.hp.current <= 0));
  const pixel = (at: Square) => ({ x: (at.x + size.width / 2) * map.gridSize, y: (map.height - at.y - size.height / 2) * map.gridSize });
  return (from, to) => {
    if (to.x < 0 || to.y < 0 || to.x + size.width > map.width || to.y + size.height > map.height) return false;
    if (others.some((token) => to.x < token.position.x + (token.size?.width ?? 1) && token.position.x < to.x + size.width && to.y < token.position.y + (token.size?.height ?? 1) && token.position.y < to.y + size.height)) return false;
    if (heights?.blocked?.[to.y * heights.cols + to.x]) return false;
    const rise = Math.abs(standingGround({ ...standing(mover), cell: to }, heights) - standingGround({ ...standing(mover), cell: from }, heights));
    if (heights?.cliff !== undefined && rise >= heights.cliff) return false;
    const [a, b] = [pixel(from), pixel(to)];
    return !walls.some((wall) => segmentsCross(a, b, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }));
  };
}

/**
 * The turn of a creature that failed its save against Command. Approach walks it by the shortest way toward the
 * caster, Flee the farthest it can get with its Speed and the Dash action, and either can draw Opportunity Attacks;
 * every other word, and an Approach that ends within 5 feet, leaves it no action and no movement. The DM's undo takes
 * it back.
 */
export async function followCommand(io: Server, socket: AuthenticatedSocket, campaignId: string, mapId: string, tokenId: string, casterId: string | undefined, word: string): Promise<{ said: string; secret: boolean }> {
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  const tokens = map ? readTokens(map.tokens) : [];
  const token = tokens.find((entry) => entry.id === tokenId);
  const caster = tokens.find((entry) => entry.id === casterId);
  const nothing = { said: '', secret: false };
  if (!map || !token || !COMMANDED.has(word)) return nothing;
  const undo = await prepareUndo(campaignId, mapId, [token.characterId]);
  let feet = 0;
  let over = word !== 'Flee' && word !== 'Approach';
  const secret = unshown(map, token);
  if (caster && !over) {
    const sheet = await sheetOf(token, campaignId);
    const state = readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined);
    const own = sheetSpeed(sheet) ?? (token as { speed?: number | null }).speed ?? 30;
    const speed = spellSpeed(effectiveSpeed(own, state), token.id, getState(campaignId).marks, lastingSpellsOf(token.metadata)).speed;
    // A Prone creature stands up first, with half its Speed.
    const paces = Math.floor((state.has.has('prone') ? Math.floor(speed / 2) : speed) / map.feetPerSquare);
    const board = boardOf(map);
    const apart = (at: Square) => distanceFeet(standing(caster), { ...standing(token), cell: at }, board);
    const from = { x: token.position.x, y: token.position.y };
    const open = stepsOn(map, token, tokens);
    const path = word === 'Flee' ? fleePath(from, apart, canAct(state) ? paces + Math.floor(speed / map.feetPerSquare) : paces, open) : approachPath(from, (at) => apart(at) <= 5, paces, open);
    const to = path[path.length - 1];
    if (to) {
      feet = path.length * map.feetPerSquare;
      const moved = await moveTo({ io, socket, campaignId, map }, [{ id: token.id, to }]);
      if (undo) undo.moved = moved;
    }
    over = word === 'Flee' || apart(to ?? from) <= 5;
    const combat = getState(campaignId);
    if (combat.turn && combat.currentTokenId === tokenId) {
      combat.turn = { ...combat.turn, movementSpent: combat.turn.movementSpent + feet, ...(word === 'Flee' && canAct(state) ? { action: 'Dash', dashes: combat.turn.dashes + 1 } : {}) };
      setState(campaignId, combat);
    }
    if (to) {
      const after = await prisma.map.findUnique({ where: { id: mapId } });
      if (after) await offerOpportunityAttacks(io, campaignId, after, readTokens(after.tokens), tokenId, from);
    }
  }
  if (over) {
    const combat = getState(campaignId);
    if (combat.turn && combat.currentTokenId === tokenId) {
      combat.turn = { ...combat.turn, action: combat.turn.action ?? 'Command', bonusAction: true };
      setState(campaignId, combat);
    }
  }
  await resendInitiativeState(io, campaignId);
  const summary = `Command (${word}): ${token.name}${feet > 0 ? ` moves ${feet} ft` : ''}`;
  commitUndo(campaignId, undo, summary);
  return { said: `${feet > 0 ? `: ${feet} ft` : ''}${over ? '; its turn is over' : ''}`, secret };
}

const COMMANDED: ReadonlySet<string> = new Set(['Approach', 'Drop', 'Flee', 'Grovel', 'Halt']);

// ---------- Blink ----------

const AWAY = 'blink-away';

/** "Roll 1d6 at the end of each of your turns for the duration. On a roll of 4–6, you vanish." */
async function blinkAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  const running = found ? runningOf(found.token.metadata).find((entry) => entry.spellId === 'blink') : undefined;
  if (!found || !running) return;
  const map = await prisma.map.findUnique({ where: { id: found.mapId } });
  if (!map) return;
  const secret = unshown(map, found.token);
  const die = rollDie(6);
  if (die >= 4) await addEffects(io, campaignId, found.mapId, tokenId, { ...running, spell: 'Blink (Ethereal Plane)', spellId: AWAY }, [{ tokenId, effect: {} }]);
  await sayRoll(io, socket, campaignId, die, found.token.name, `Blink: d6 ${die}, ${found.token.name} ${die >= 4 ? 'vanishes into the Ethereal Plane until the start of its next turn' : 'stays'}`, secret);
}
onTurnEnd(blinkAtTurnEnd);

/** It is back at the start of its turn: where it was, or the nearest free space; its player moves it up to 10 feet from there. */
async function blinkAtTurnStart(io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  if (!found || !lastingSpellsOf(found.token.metadata).some((entry) => entry.id === AWAY)) return;
  await endEffectOn(io, campaignId, found.mapId, tokenId, (entry) => entry.id === AWAY);
  const back = (await tokenInFight(campaignId, tokenId))?.token;
  const map = await prisma.map.findUnique({ where: { id: found.mapId } });
  if (!back || !map) return;
  await tellTable(io, campaignId, `${back.name} is back from the Ethereal Plane (Blink), in an unoccupied space within 10 ft of the one it left`, hiddenFromPlayers(back) || fogHides(map, back, back.controlledBy), castPlay(map.id, back.id, []));
}
onTurnStart(blinkAtTurnStart);


// ---------- Power Word Stun ----------

/** A creature with more than 150 Hit Points: "its Speed is 0 until the start of your next turn". */
export function stoppedByWord(campaignId: string, casterId: string, targetId: string): void {
  const combat = getState(campaignId);
  if (!combat.active) return;
  combat.marks = [...combat.marks, { kind: 'condition', attackerId: casterId, targetId, condition: 'Speed 0', ends: 'start', turnEndsLeft: 1, action: 'Power Word Stun (Speed 0)' }];
  setState(campaignId, combat);
}

// ---------- Hurl Through Hell ----------

const HURLED = 'hurl-through-hell';

/** The creature is off the map until the end of the Warlock's next turn. Only in a fight, whose turns bring it back. */
export async function hurlAway(io: Server, campaignId: string, mapId: string, warlock: Token, target: Token): Promise<void> {
  const combat = getState(campaignId);
  if (!combat.active) return;
  await beginRunning(
    io, campaignId, mapId, warlock.id,
    { spell: 'Hurl Through Hell', spellId: HURLED, level: 0, concentration: false, rounds: null, left: combat.currentTokenId === warlock.id ? 2 : 1 },
    [{ tokenId: target.id, effect: {} }]
  );
}

async function hurledAtTurnEnd(io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  const kept = found ? runningOf(found.token.metadata).find((entry) => entry.spellId === HURLED) : undefined;
  if (!found || !kept) return;
  if ((kept.left ?? 1) > 1) return changeRunning(io, campaignId, found.mapId, tokenId, kept.id, { left: kept.left! - 1 });
  const lines = await endRunning(io, campaignId, tokenId, (entry) => entry.id === kept.id);
  if (lines.length > 0) await tellTable(io, campaignId, `${found.token.name}: ${lines.join('; ')}`, hiddenFromPlayers(found.token));
}
onTurnEnd(hurledAtTurnEnd);
