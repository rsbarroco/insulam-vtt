// ============================================
// What a spell does besides its damage, once its attack or its saves are
// rolled: the riders of a hit (Guiding Bolt's Advantage, Chill Touch, Ice
// Knife's burst), the effects a failed save leaves (Banishment, Bestow
// Curse, Command), the pushes, and what comes of them as turns start and end.
//
// Effects that last as long as the spell are on the creature's token
// (castEffects.ts); the short ones, counted in turns, are `rider` marks of
// the fight, named by their spell.
// ============================================

import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from '../auth';
import type { Token } from '../shared';
import { prisma } from '../../config/database';
import { readTokens } from '../../utils/prisma-json';
import { distanceFeet } from '../../utils/boardSight';
import { noClearPath, type PathMap } from '../../utils/clearPath';
import { fogHides, type FoggedMap } from '../../utils/fogMask';
import type { CombatAction, DamageComponent } from '../../rules/dnd/actions';
import type { AttackResult } from '../../rules/dnd/resolveAttack';
import type { SaveResult } from '../../rules/dnd/resolveSave';
import type { Ability } from '../../rules/dnd/conditions';
import { adjustedDamage, applyDamage, halfDamage, rollDamage, type DamageType } from '../../rules/dnd/damage';
import { SPELL_NUMBERS } from '../../rules/dnd/spellNumbers';
import { rollDie } from '../../rules/dnd/d20';
import { castEffectOf, confusedBehaviour, divineWordOn, FAILED_SAVE_EFFECTS } from '../../rules/dnd/castEffects';
import { lastingSpellsOf, type LastingSpell } from '../../rules/dnd/spellEffects';
import type { HitSpell } from '../../rules/dnd/weaponSpells';
import { durationRounds, lastsText } from '../../rules/dnd/spellCasts';
import { findSpell } from '../../rules/dnd/spells';
import { withPotentSpellcasting } from '../../rules/dnd/druid';
import { followUpActions, type KeptSpell } from '../../rules/dnd/spellFollowUps';
import { addEffects, beginRunning, changeTokens, runningOf, withMetadata, type RunningSpell } from '../runningSpells';
import { getState, setState, type WeaponMark } from '../initiativeState';
import { onTurnEnd, onTurnStart } from '../turnHooks';
import { aimWind, followCommand, orbLeap } from './spellTurns';
import { addMark, applyDealt, applyRiders, combatant, creatureTypeOf, endConcentration, giveCondition, healToken, hiddenFromPlayers, immunityTo, pushToken, releaseSpellConditions, sheetOf, standing, startConcentration } from './combat';
import { castingModifierOf, endEffectOn, killOutright, saveAgainst, sayRoll, tellTable } from './spellHooks';

interface Board extends FoggedMap, Omit<PathMap, keyof FoggedMap> {
  id: string;
  width: number;
  height: number;
  feetPerSquare: number;
  diagonalRule?: string | null;
}

const flat = (map: Board) => ({ heights: null, feetPerSquare: map.feetPerSquare, diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const) });

// ---------- Follow-ups ----------

/** The actions a creature's running spells give it, and Dragon's Breath on it. */
export function runningActions(token: Token, sheet: Record<string, unknown> | null): CombatAction[] {
  const own: KeptSpell[] = runningOf(token.metadata).map((entry) => {
    const spell = findSpell(entry.spellId);
    const whole = spell ? durationRounds(spell, entry.level) : null;
    return { ...entry, age: whole !== null && entry.rounds !== null ? Math.max(0, whole - entry.rounds) : 0 };
  });
  const held = lastingSpellsOf(token.metadata).flatMap((entry): KeptSpell[] => (entry.id && entry.running ? [{ ...entry, id: entry.running, spellId: entry.id, level: entry.level ?? 1 }] : []));
  if (own.length === 0 && held.length === 0) return [];
  return followUpActions(own, held, typeof sheet?.level === 'number' ? sheet.level : 1, (action) => (sheet ? withPotentSpellcasting(sheet, [action])[0] : action));
}

/** The numbers of a cast its running spell keeps for later turns. */
export function castNumbers(action: CombatAction, token: Token | undefined, sheet: Record<string, unknown> | null, choice?: string): Partial<RunningSpell> {
  const modifier = token ? castingModifierOf(token, sheet) : 0;
  const dc = action.save?.dc ?? (action.attack ? action.attack.bonus + 8 : undefined);
  return {
    ...(dc !== undefined ? { dc } : {}),
    ...(action.attack ? { bonus: action.attack.bonus } : action.save ? { bonus: action.save.dc - 8 } : {}),
    modifier,
    ...(choice ? { detail: choice } : {}),
  };
}

/** Scorching Ray's rays after the first: hurled with the cast already paid for. The action, or null when none is left. */
export function nextRay(token: Token, listed: CombatAction): CombatAction | null {
  const kept = runningOf(token.metadata).find((entry) => entry.spellId === 'scorching-ray' && (entry.left ?? 0) > 0);
  if (!kept || listed.spell?.id !== 'scorching-ray') return null;
  const { spell, recharge: _recharge, perDay: _perDay, freeCast: _freeCast, ...ray } = listed;
  return { ...ray, followUp: { running: kept.id, spellId: spell!.id, level: kept.level, free: true } };
}

/** Count a ray hurled: the first of a cast keeps the others, and the last ends the count. */
export async function countRay(io: Server, campaignId: string, mapId: string, casterId: string, action: CombatAction, slotLevel: number | null): Promise<void> {
  const caster = (id: string, change: (list: RunningSpell[]) => RunningSpell[]) =>
    changeTokens(io, campaignId, mapId, (list) => list.map((token) => (token.id === id ? withMetadata(token, { running: change(runningOf(token.metadata)) }) : token)));
  if (action.followUp?.spellId === 'chromatic-orb') {
    // The leap is made, whether it hits or not; one that hits can leave another (spellTurns.ts).
    const { running } = action.followUp;
    await caster(casterId, (list) => list.filter((entry) => entry.id !== running));
  } else if (action.followUp?.spellId === 'scorching-ray') {
    const { running } = action.followUp;
    await caster(casterId, (list) => list.flatMap((entry) => (entry.id !== running ? [entry] : (entry.left ?? 0) > 1 ? [{ ...entry, left: entry.left! - 1 }] : [])));
  } else if (action.spell?.id === 'scorching-ray') {
    const level = slotLevel ?? 2;
    await caster(casterId, (list) => list.filter((entry) => entry.spellId !== 'scorching-ray'));
    await beginRunning(io, campaignId, mapId, casterId, { spell: 'Scorching Ray', spellId: 'scorching-ray', level, concentration: false, rounds: 1, left: 2 + Math.max(0, level - 2) });
  }
}

// ---------- Riders counted in turns ----------

/** Keep a rider until a number of `owner`'s turns have ended: the coming one, or this one and the next. */
function addRider(campaignId: string, owner: string, targetId: string, action: string, more: Partial<WeaponMark> = {}): void {
  const combat = getState(campaignId);
  if (!combat.active) return;
  combat.marks = [
    ...combat.marks.filter((mark) => !(mark.kind === 'rider' && mark.targetId === targetId && mark.action === action)),
    { ...more, kind: 'rider', attackerId: owner, targetId, action, turnEndsLeft: combat.currentTokenId === owner ? 2 : 1 },
  ];
  setState(campaignId, combat);
}

const riderOn = (campaignId: string, targetId: string, action: string): WeaponMark | undefined =>
  getState(campaignId).marks.find((mark) => mark.kind === 'rider' && mark.targetId === targetId && mark.action === action);

/** Guiding Bolt on the target and Vicious Mockery on the attacker: what they do to the next attack roll. */
export function riderReasons(campaignId: string, attackerId: string, target: Pick<Token, 'id' | 'name'>): string[] {
  return [
    ...(riderOn(campaignId, target.id, 'Guiding Bolt') ? [`Advantage: Guiding Bolt (${target.name})`] : []),
    ...(riderOn(campaignId, attackerId, 'Vicious Mockery') ? ['Disadvantage: Vicious Mockery'] : []),
    ...(riderOn(campaignId, attackerId, 'Heat Metal') ? ['Disadvantage: Heat Metal'] : []),
  ];
}

/** The attack roll is made: the riders that were for the next one are used. */
export function useRiders(campaignId: string, attackerId: string, targetId: string): void {
  const combat = getState(campaignId);
  const used = (mark: WeaponMark) =>
    mark.kind === 'rider' && ((mark.action === 'Guiding Bolt' && mark.targetId === targetId) || (mark.action === 'Vicious Mockery' && mark.targetId === attackerId));
  if (!combat.marks.some(used)) return;
  combat.marks = combat.marks.filter((mark) => !used(mark));
  setState(campaignId, combat);
}

/** A creature Starry Wisp or Shining Smite lights, as an attacker meets it: no benefit from the Invisible condition. */
export function litByWisp<T extends { conditions: readonly string[] }>(campaignId: string, token: Pick<Token, 'id' | 'metadata'>, creature: T): T {
  const lit = lastingSpellsOf(token.metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.lit) || riderOn(campaignId, token.id, 'Starry Wisp') !== undefined ||
    // Faerie Fire: its creature "can't benefit from the Invisible condition".
    getState(campaignId).marks.some((mark) => mark.kind === 'spell' && mark.action === 'Faerie Fire' && mark.targetId === token.id);
  return lit ? { ...creature, conditions: creature.conditions.filter((name) => name.toLowerCase() !== 'invisible') } : creature;
}

/** Whether a creature cannot regain Hit Points now, and why: Chill Touch. */
export function healingStopped(campaignId: string, tokenId: string): string | null {
  return riderOn(campaignId, tokenId, 'Chill Touch') ? 'Chill Touch' : null;
}

// ---------- After a spell's attack ----------

export interface AfterHit {
  io: Server;
  campaignId: string;
  map: Board;
  tokens: readonly Token[];
  caster: Token;
  target: Token;
  action: CombatAction;
  result: AttackResult;
  level: number;
}

/** What a spell attack does besides its damage. The lines for the log come back. */
export async function afterSpellHit({ io, campaignId, map, tokens, caster, target, action, result, level }: AfterHit): Promise<string[]> {
  const id = action.source === 'spell' ? (action.spell?.id ?? action.followUp?.spellId) : undefined;
  if (!id) return [];
  // Ice Knife bursts whether it hits or misses.
  if (id === 'ice-knife') return iceBurst(io, campaignId, map, tokens, caster, target, action, level);
  if (!result.outcome.hit) return [];
  if (id === 'chromatic-orb') return orbLeap({ io, campaignId, map, tokens, caster, target, action, result, level });
  const inFight = getState(campaignId).active;
  const lines: string[] = [];
  if (id === 'vampiric-touch') {
    const healed = halfDamage(result.dealt);
    if (healed > 0) {
      await healToken(io, campaignId, map.id, caster, healed);
      lines.push(`${caster.name} regains ${healed} Hit Points`);
    }
    return lines;
  }
  if (result.dropped || !inFight) return lines;
  switch (id) {
    case 'guiding-bolt':
      addRider(campaignId, caster.id, target.id, 'Guiding Bolt');
      lines.push(`the next attack roll against ${target.name} before the end of ${caster.name}'s next turn has Advantage`);
      break;
    case 'chill-touch':
      addRider(campaignId, caster.id, target.id, 'Chill Touch');
      lines.push(`${target.name} can't regain Hit Points until the end of ${caster.name}'s next turn`);
      break;
    case 'starry-wisp':
      addRider(campaignId, caster.id, target.id, 'Starry Wisp');
      lines.push(`${target.name} sheds Dim Light and can't benefit from being Invisible until the end of ${caster.name}'s next turn`);
      break;
    case 'ray-of-frost':
      addMark(campaignId, { kind: 'slow', attackerId: caster.id, targetId: target.id });
      lines.push(`${target.name}'s Speed is 10 ft less until the start of ${caster.name}'s next turn`);
      break;
    case 'shocking-grasp':
      addMark(campaignId, { kind: 'addle', attackerId: target.id, targetId: target.id });
      lines.push(`${target.name} can't make Opportunity Attacks until the start of its next turn`);
      break;
    case 'acid-arrow':
      lines.push(burnsLater(campaignId, target, 'Acid Arrow', 2 + Math.max(0, level - 2)));
      break;
    case 'conjure-fey': {
      lines.push(
        ...(await applyRiders(io, campaignId, map.id, caster, target, [{ condition: 'Frightened', until: `start of ${caster.name}'s next turn` }]))
      );
      break;
    }
  }
  return lines;
}

/** Acid that burns again at the end of the creature's next turn. */
function burnsLater(campaignId: string, target: Token, spell: string, dice: number): string {
  addRider(campaignId, target.id, target.id, spell, { amount: dice });
  return `${target.name} takes ${dice}d4 Acid damage at the end of its next turn`;
}

/** How far apart two creatures are, in feet, on the flat. */
export const feetApart = (map: Board, one: Token, other: Token): number => distanceFeet(standing(one), standing(other), flat(map));

/** The conditions an effect puts on a creature, without those it is immune to, and the lines that say which. */
async function takenBy(campaignId: string, mapId: string, from: Token, target: Token, conditions: readonly string[]): Promise<{ taken: string[]; lines: string[] }> {
  const taken: string[] = [];
  const lines: string[] = [];
  for (const condition of conditions) {
    const immune = await immunityTo(campaignId, mapId, target, condition, { spell: true, creatureType: creatureTypeOf(from) });
    if (immune) lines.push(`${target.name} is immune to the ${condition} condition (${immune})`);
    else taken.push(condition);
  }
  return { taken, lines };
}

/** A weapon attack made under Magic Weapon with no weapon named yet: this is the one it is on. */
export async function nameMagicWeapon(io: Server, campaignId: string, mapId: string, attacker: Token, action: CombatAction): Promise<string[]> {
  if (action.source !== 'sheet' || action.spell || !lastingSpellsOf(attacker.metadata).some((entry) => entry.id === 'magic-weapon' && entry.detail === undefined)) return [];
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((token) =>
      token.id === attacker.id
        ? withMetadata(token, { spellEffects: lastingSpellsOf(token.metadata).map((entry) => (entry.id === 'magic-weapon' && entry.detail === undefined ? { ...entry, detail: action.name } : entry)) })
        : token
    )
  );
  return [`Magic Weapon is on ${action.name}`];
}

/** Searing Smite, Shining Smite or Ensnaring Strike, cast right after a hit: the slot is spent and the damage dealt already. */
export async function castOnHit(
  io: Server,
  campaignId: string,
  map: Board,
  caster: Token,
  target: Token,
  cast: { spell: HitSpell; slotLevel: number },
  dc: number,
  dropped: boolean
): Promise<string[]> {
  const spell = findSpell(cast.spell.id)!;
  const row = castEffectOf(spell.id)!;
  const lines = spell.concentration ? await releaseSpellConditions(io, campaignId, startConcentration(campaignId, caster.id, spell.name)) : [];
  const over = async (): Promise<string[]> => {
    if (spell.concentration) await releaseSpellConditions(io, campaignId, endConcentration(campaignId, caster.id));
    return lines;
  };
  if (dropped) return over();
  const { taken, lines: immune } = await takenBy(campaignId, map.id, caster, target, row.conditions ?? []);
  lines.push(...immune);
  if (row.conditions && taken.length === 0) return over();
  if (spell.id === 'ensnaring-strike') {
    const large = Math.max(target.size?.width ?? 1, target.size?.height ?? 1) >= 2;
    const save = await saveAgainst(campaignId, map.id, target, 'str', dc, { advantage: large });
    lines.push(`${spell.name}: ${target.name} ${save.success ? 'saves' : 'fails'} (${save.text})`);
    if (save.success) return over();
  }
  await beginRunning(
    io, campaignId, map.id, caster.id,
    { spell: spell.name, spellId: spell.id, level: cast.slotLevel, concentration: spell.concentration, rounds: durationRounds(spell, cast.slotLevel), dc },
    [{ tokenId: target.id, effect: { dc }, conditions: taken }]
  );
  lines.push(`${target.name}: under ${spell.name} ${lastsText(durationRounds(spell, cast.slotLevel))}`);
  return lines;
}

async function harm(io: Server, campaignId: string, mapId: string, token: Token, damage: readonly DamageComponent[], half = false): Promise<{ dealt: number; said: string; notes: string[]; dropped: boolean }> {
  const sheet = await sheetOf(token, campaignId);
  const struck = combatant(token, sheet);
  const rolled = damage.map((line) => ({ type: line.type, rolled: rollDamage(line.roll) }));
  const instances = rolled.map((line) => ({ amount: half ? halfDamage(line.rolled.total) : line.rolled.total, type: line.type ?? ('force' as DamageType) }));
  const applied = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, instances, struck.defences);
  const notes = await applyDealt(io, campaignId, mapId, [{ token, sheet, dealt: applied.dealt, hp: struck.hp ? applied.hp : null }]);
  const dice = damage.map((line, index) => `${line.roll.count}d${line.roll.sides} [${rolled[index].rolled.dice.join(', ')}]`).join(' + ');
  return { dealt: applied.dealt, said: `${applied.dealt} ${[...new Set(damage.map((line) => line.type).filter(Boolean))].join(' and ')} damage (${dice})`, notes, dropped: struck.hp !== null && applied.dropped };
}

/** Why the creatures chosen cannot all be struck: Chain Lightning's bolts leap 30 feet from the first at most. */
export function leapRefusal(map: Board, action: CombatAction, targets: readonly Token[]): string | null {
  const near = SPELL_NUMBERS[action.source === 'spell' ? (action.spell?.id ?? '') : '']?.targets?.nearFirst;
  const far = near === undefined ? undefined : targets.slice(1).find((token) => distanceFeet(standing(token), standing(targets[0]), flat(map)) > near);
  return far ? `${far.name} is more than ${near} ft from ${targets[0].name}` : null;
}

/** Ice Knife: the target and each creature within 5 feet of it save against the Cold damage, rolled once for them all. */
async function iceBurst(io: Server, campaignId: string, map: Board, tokens: readonly Token[], caster: Token, target: Token, action: CombatAction, level: number): Promise<string[]> {
  const dc = (action.attack?.bonus ?? 0) + 8;
  const rolled = rollDamage({ count: 2 + Math.max(0, level - 1), sides: 6 });
  const near = tokens.filter((token) => token.layer === target.layer && !(token.hp && token.hp.current <= 0) && (token.id === target.id || distanceFeet(standing(token), standing(target), flat(map)) <= 5) && !noClearPath(target, token, map));
  const unshown = (token: Token) => hiddenFromPlayers(token) || fogHides(map, token, token.controlledBy);
  const lines = [`the shard explodes for ${rolled.total} Cold damage [${rolled.dice.join(', ')}]`];
  const now = await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } });
  const fresh = now ? readTokens(now.tokens) : [];
  for (const caught of near) {
    // As the hit left it: the target may just have lost Hit Points.
    const token = fresh.find((entry) => entry.id === caught.id);
    if (!token) continue;
    // A creature its caster's players are not shown: the DM applies it, and nothing here names it.
    if (unshown(token) && !unshown(caster)) continue;
    const save = await saveAgainst(campaignId, map.id, token, 'dex', dc);
    if (save.success) {
      lines.push(`${token.name} saves (${save.text})`);
      continue;
    }
    const sheet = await sheetOf(token, campaignId);
    const struck = combatant(token, sheet);
    const applied = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: rolled.total, type: 'cold' }], struck.defences);
    const notes = await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt: applied.dealt, hp: struck.hp ? applied.hp : null }]);
    lines.push(`${token.name} fails (${save.text}) and takes ${applied.dealt}`, ...notes);
  }
  return lines;
}

// ---------- Prismatic Spray ----------

const RAYS: ReadonlyArray<{ name: string; type?: DamageType; condition?: string }> = [
  { name: 'Red', type: 'fire' }, { name: 'Orange', type: 'acid' }, { name: 'Yellow', type: 'lightning' }, { name: 'Green', type: 'poison' }, { name: 'Blue', type: 'cold' },
  { name: 'Indigo', condition: 'Restrained' }, { name: 'Violet', condition: 'Blinded' },
];

/** Prismatic Spray: a d8 for each creature says which ray strikes it (two rays on an 8), and that ray its damage or condition. */
export function prismaticRays(result: SaveResult, targets: ReadonlyArray<ReturnType<typeof combatant>>, roll = rollDie): { result: SaveResult; given: string[][] } {
  const total = result.damage.reduce((sum, line) => sum + line.rolled.total, 0);
  const again = (): number => {
    const die = roll(8);
    return die === 8 ? again() : die;
  };
  const given: string[][] = [];
  const said: string[] = [];
  const struck = result.targets.map((target, index) => {
    const first = roll(8);
    const rays = (first === 8 ? [again(), again()] : [first]).map((die) => RAYS[die - 1]);
    const saved = target.outcome.success;
    const own = targets[index];
    // Evasion: nothing on a success, half on a failure.
    const amount = target.evaded || target.protected ? (saved ? 0 : halfDamage(total)) : saved ? halfDamage(total) : total;
    const dealt = rays.reduce((sum, ray) => sum + (ray.type ? adjustedDamage({ amount, type: ray.type }, own.defences ?? {}) : 0), 0);
    const applied = own.hp && dealt > 0 ? applyDamage(own.hp, [{ amount: dealt, type: 'force' }]) : null;
    given.push(saved ? [] : rays.flatMap((ray) => (ray.condition ? [ray.condition] : [])));
    said.push(
      `${target.name} ${saved ? 'saves' : 'fails'}${target.outcome.roll ? ` (${target.outcome.roll.total})` : ''}, ${rays.map((ray) => ray.name).join(' and ')}: ${dealt} damage${applied?.instantDeath ? ', killed outright' : applied?.dropped ? ', drops to 0' : ''}`
    );
    return { ...target, dealt, hp: applied?.hp ?? own.hp, dropped: applied?.dropped ?? false, instantDeath: applied?.instantDeath ?? false };
  });
  return { result: { ...result, targets: struck, summary: `Prismatic Spray (DC ${result.dc} Dexterity, ${total}): ${said.join('; ')}` }, given };
}

// ---------- After a spell's saves ----------

/** Push a creature straight away, `feet` at most, stopping at the first square another creature is in. The feet it went. */
export async function pushAway(io: Server, campaignId: string, map: Board, pusher: Token, targetId: string, feet: number): Promise<number> {
  const now = await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } });
  const list = now ? readTokens(now.tokens) : [];
  let gone = 0;
  for (let step = 0; step < Math.round(feet / map.feetPerSquare); step++) {
    const target = list.find((token) => token.id === targetId);
    if (!target) break;
    const dx = Math.sign(target.position.x + (target.size?.width ?? 1) / 2 - (pusher.position.x + (pusher.size?.width ?? 1) / 2));
    const dy = Math.sign(target.position.y + (target.size?.height ?? 1) / 2 - (pusher.position.y + (pusher.size?.height ?? 1) / 2));
    const there = { x: target.position.x + dx, y: target.position.y + dy, w: target.size?.width ?? 1, h: target.size?.height ?? 1 };
    const taken = list.some(
      (token) =>
        token.id !== targetId && token.layer === target.layer && !(token.hp && token.hp.current <= 0) &&
        token.position.x < there.x + there.w && token.position.x + (token.size?.width ?? 1) > there.x &&
        token.position.y < there.y + there.h && token.position.y + (token.size?.height ?? 1) > there.y
    );
    if (taken || !(await pushToken(io, campaignId, map, pusher, target))) break;
    target.position = { ...target.position, x: Math.max(0, Math.min(map.width - there.w, there.x)), y: Math.max(0, Math.min(map.height - there.h, there.y)) };
    gone += map.feetPerSquare;
  }
  return gone;
}

const PUSHES: Readonly<Record<string, number>> = { thunderwave: 10, 'gust-of-wind': 15 };

interface AfterSaves {
  io: Server;
  campaignId: string;
  map: Board;
  caster: Token;
  targets: readonly Token[];
  action: CombatAction;
  result: SaveResult;
  level: number;
  choice?: string;
  /** What the cast keeps going, when it lasts. */
  running: RunningSpell | null;
  /** The square it was aimed at. */
  point?: { x: number; y: number };
}

/** What a spell does to the creatures besides its damage and the conditions of spellConditions.ts, once their saves are rolled. */
export async function afterSpellSaves(after: AfterSaves): Promise<string[]> {
  const { io, campaignId, map, caster, targets, action, result, level, choice, running } = after;
  const id = action.source === 'spell' ? (action.spell?.id ?? action.followUp?.spellId) : undefined;
  if (!id) return [];
  const lines: string[] = [];
  if (id === 'gust-of-wind' && running) await aimWind(io, campaignId, map.id, caster, running.id, targets, after.point);
  const failed = targets.filter((_, index) => !result.targets[index].outcome.success && !result.targets[index].dropped);

  if (FAILED_SAVE_EFFECTS.has(id) && failed.length > 0) {
    const spell = findSpell(id)!;
    const row = castEffectOf(id, choice);
    const on: Token[] = [];
    const conditions = new Map<string, string[]>();
    for (const token of failed) {
      if (id === 'resilient-sphere' && (token.size?.width ?? 1) > 2) continue;
      // A creature immune to the condition the spell works by is not under it. Banishment's goes with the demiplane.
      const kept = row?.conditions && !row.away ? await takenBy(campaignId, map.id, caster, token, row.conditions) : { taken: [...(row?.conditions ?? [])], lines: [] };
      lines.push(...kept.lines);
      if (row?.conditions && kept.taken.length === 0) continue;
      conditions.set(token.id, kept.taken);
      on.push(token);
    }
    if (running && on.length > 0) {
      await addEffects(io, campaignId, map.id, caster.id, running, on.map((token) => ({ tokenId: token.id, effect: { ...(choice ? { detail: choice } : {}), dc: result.dc }, conditions: conditions.get(token.id) })));
      lines.push(`${on.map((token) => token.name).join(', ')}: under ${spell.name}${choice ? ` (${choice})` : ''} ${lastsText(durationRounds(spell, level))}`);
    }
    if (id === 'banishment') {
      const outsiders = on.filter((token) => /aberration|celestial|elemental|fey|fiend/i.test(creatureTypeOf(token) ?? ''));
      if (outsiders.length > 0) lines.push(`${outsiders.map((token) => token.name).join(', ')} does not return if the spell lasts its whole minute (the DM removes the token)`);
    }
  }

  if (id === 'divine-word') {
    for (const token of failed) {
      const hp = combatant(token, await sheetOf(token, campaignId)).hp;
      const befalls = divineWordOn(hp?.current ?? Infinity);
      if (befalls && 'dies' in befalls) lines.push(...(await killOutright(io, campaignId, map.id, token)));
      else if (befalls) {
        const { taken, lines: immune } = await takenBy(campaignId, map.id, caster, token, befalls.conditions);
        lines.push(...immune);
        if (taken.length > 0) {
          await beginRunning(io, campaignId, map.id, caster.id, { spell: 'Divine Word', spellId: id, level, concentration: false, rounds: befalls.rounds }, [{ tokenId: token.id, effect: {}, conditions: taken }]);
          lines.push(`${token.name} is ${taken.join(', ')} ${lastsText(befalls.rounds)}`);
        }
      }
      if (/celestial|elemental|fey|fiend/i.test(creatureTypeOf(token) ?? '')) lines.push(`${token.name} is forced back to its plane of origin (the DM removes the token)`);
    }
    return lines;
  }

  for (const [index, token] of targets.entries()) {
    const outcome = result.targets[index];
    const saved = outcome.outcome.success;
    if (id === 'ray-of-enfeeblement' && saved) {
      addMark(campaignId, { kind: 'sap', attackerId: caster.id, targetId: token.id });
      lines.push(`${token.name} has Disadvantage on its next attack roll until the start of ${caster.name}'s next turn`);
      continue;
    }
    if (outcome.dropped) {
      if (id === 'disintegrate') lines.push(`${token.name} is disintegrated: only True Resurrection or Wish can revive it`);
      if (id === 'finger-of-death' && /humanoid/i.test(creatureTypeOf(token) ?? '')) lines.push(`${token.name} rises as a Zombie at the start of ${caster.name}'s next turn, under its orders (the DM places it)`);
      continue;
    }
    if (saved) continue;
    if (PUSHES[id]) {
      const feet = await pushAway(io, campaignId, map, caster, token.id, PUSHES[id]);
      lines.push(feet > 0 ? `${token.name} is pushed ${feet} ft` : `${token.name} has nowhere to be pushed`);
    }
    switch (id) {
      case 'vicious-mockery':
        addRider(campaignId, token.id, token.id, 'Vicious Mockery');
        lines.push(`${token.name} has Disadvantage on its next attack roll before the end of its next turn`);
        break;
      case 'vitriolic-sphere':
        if (getState(campaignId).active) lines.push(burnsLater(campaignId, token, 'Vitriolic Sphere', 5));
        break;
      case 'dissonant-whispers':
        lines.push(`${token.name} must use its Reaction, if it has one, to move as far from ${caster.name} as it can`);
        break;
      case 'heat-metal':
        addRider(campaignId, caster.id, token.id, 'Heat Metal');
        lines.push(`${token.name} drops the object, or has Disadvantage on attack rolls and ability checks until the start of ${caster.name}'s next turn`);
        break;
      case 'command':
        addRider(campaignId, token.id, token.id, 'Command', { detail: choice, spell: { casterId: caster.id, mapId: map.id, concentration: false } });
        lines.push(`${token.name} follows the command on its next turn: ${choice}`);
        break;
      case 'harm':
        lines.push(...(await lowerMaximum(io, campaignId, map.id, token, outcome.dealt)));
        break;
      case 'telekinesis':
        lines.push(
          ...(await applyRiders(io, campaignId, map.id, caster, token, [{ condition: 'Restrained', until: `end of ${caster.name}'s next turn` }])),
          `${caster.name} moves ${token.name} up to 30 ft (drag its token)`
        );
        break;
      case 'conjure-elemental':
        lines.push(...(await applyRiders(io, campaignId, map.id, caster, token, [{ condition: 'Restrained' }])));
        break;
      case 'earthquake':
        lines.push(`${token.name}'s Concentration is broken, if it has any (the table ends it)`);
        break;
    }
  }
  return lines;
}

/** Harm: the Hit Point maximum falls by the damage taken, to 1 at least. A sheet's stays with the table. */
async function lowerMaximum(io: Server, campaignId: string, mapId: string, token: Token, dealt: number): Promise<string[]> {
  if (dealt <= 0) return [];
  if (token.characterId) return [`${token.name}'s Hit Point maximum is ${dealt} lower (change it on the sheet)`];
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((entry) => {
      if (entry.id !== token.id || !entry.hp) return entry;
      const max = Math.max(1, entry.hp.max - dealt);
      return { ...entry, hp: { ...entry.hp, max, current: Math.min(entry.hp.current, max) } };
    })
  );
  return [`${token.name}'s Hit Point maximum is ${dealt} lower`];
}

// ---------- As turns start and end ----------

export async function tokenInFight(campaignId: string, tokenId: string): Promise<{ mapId: string; token: Token; caster: (id: string) => Token | undefined } | null> {
  const mapId = getState(campaignId).combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } }) : null;
  const tokens = map ? readTokens(map.tokens) : [];
  const token = tokens.find((entry) => entry.id === tokenId);
  return mapId && token ? { mapId, token, caster: (id) => tokens.find((entry) => entry.id === id) } : null;
}

const COMMANDS: Readonly<Record<string, string>> = {
  Approach: 'moves toward the caster by the shortest route',
  Drop: 'drops whatever it is holding, then ends its turn',
  Flee: 'spends its turn moving away from the caster, with the Dash action',
  Grovel: 'is Prone, then ends its turn',
  Halt: "doesn't move and takes no action or Bonus Action",
};

/** As a creature's turn starts: the command it follows, and what a confused one does. */
async function commandsAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const command = riderOn(campaignId, tokenId, 'Command');
  const found = await tokenInFight(campaignId, tokenId);
  if (!found) return;
  const { token, mapId } = found;
  if (command?.detail) {
    if (command.detail === 'Grovel') await giveCondition(io, campaignId, mapId, tokenId, 'Prone');
    const walked = await followCommand(io, socket, campaignId, mapId, tokenId, command.spell?.casterId, command.detail);
    await tellTable(io, campaignId, `Command (${command.detail}): ${token.name} ${COMMANDS[command.detail]}${walked.said}`, walked.secret || hiddenFromPlayers(token));
  }
  if (lastingSpellsOf(token.metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.confused)) {
    const die = rollDie(10);
    await sayRoll(io, socket, campaignId, die, token.name, `Confusion: ${token.name} ${confusedBehaviour(die, die === 1 ? rollDie(4) : 1)} (d10 ${die}); no Bonus Actions or Reactions`, hiddenFromPlayers(token));
  }
}
onTurnStart(commandsAtTurnStart);

/** The damage of a spell's dice on a creature, one more a slot level. */
const grown = (dice: { count: number; sides: number; type: DamageType; perSlot?: number }, entry: LastingSpell): DamageComponent => ({
  roll: { count: dice.count + (dice.perSlot ?? 0) * Math.max(0, (entry.level ?? 0) - (findSpell(entry.spell)?.level ?? 0)), sides: dice.sides },
  type: dice.type,
});

/** As a creature's turn starts: Searing Smite burns and is saved against, Ensnaring Strike's vines pierce. */
async function burnsAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  if (!found) return;
  const { mapId, token } = found;
  for (const entry of lastingSpellsOf(token.metadata)) {
    const burns = castEffectOf(entry.id, entry.detail)?.burns;
    if (!burns) continue;
    const fresh = (await tokenInFight(campaignId, tokenId))?.token ?? token;
    const hurt = await harm(io, campaignId, mapId, fresh, [grown(burns, entry)]);
    const lines = [`${entry.spell}: ${token.name} takes ${hurt.said}`, ...hurt.notes];
    if (burns.save && entry.dc !== undefined) {
      const save = await saveAgainst(campaignId, mapId, token, burns.save, entry.dc, { conditions: castEffectOf(entry.id, entry.detail)?.conditions });
      lines.push(`${save.text}, ${save.success ? 'success' : 'failure'}`);
      if (save.success) lines.push(...(await endEffectOn(io, campaignId, mapId, tokenId, (other) => other.running === entry.running && other.id === entry.id)));
    }
    await sayRoll(io, socket, campaignId, hurt.dealt, token.name, lines.join('; '), hiddenFromPlayers(token));
  }
}
onTurnStart(burnsAtTurnStart);

/** Contagion, Flesh to Stone: count a repeated save; the third of a kind settles the spell. The line for the log. */
async function countThrice(io: Server, campaignId: string, mapId: string, token: Token, entry: LastingSpell, success: boolean, failedCondition: string | undefined): Promise<string[]> {
  const passed = (entry.passed ?? 0) + (success ? 1 : 0);
  const failed = (entry.failed ?? 0) + (success ? 0 : 1);
  const same = (other: LastingSpell) => other.running === entry.running && other.id === entry.id;
  if (passed >= 3) return endEffectOn(io, campaignId, mapId, token.id, same);
  // Settled by a third failure: no save is made again, and what the spell gave stays until it ends.
  const settled = failed >= 3;
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((other) => {
      if (other.id !== token.id) return other;
      const swap = settled && failedCondition !== undefined;
      const gave = swap ? [failedCondition] : entry.gave;
      const changed = withMetadata(other, {
        spellEffects: lastingSpellsOf(other.metadata).map((kept) => {
          if (!same(kept)) return kept;
          const { dc: _dc, ...rest } = kept;
          return settled ? { ...rest, passed, failed, ...(gave ? { gave } : {}) } : { ...kept, passed, failed };
        }),
      });
      return swap ? { ...changed, conditions: [...(other.conditions ?? []).filter((name) => !(entry.gave ?? []).includes(name) && name !== failedCondition), failedCondition] } : changed;
    })
  );
  if (!settled) return [`${passed} of 3 successes, ${failed} of 3 failures`];
  return [failedCondition ? `the third failure: ${token.name} is ${failedCondition}` : `the third failure: ${entry.spell} lasts out its time`];
}

/** As a creature's turn ends: the acid still on it burns, and it saves again against the spells that let it. */
async function spellSavesAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const found = await tokenInFight(campaignId, tokenId);
  if (!found) return;
  const { mapId, token } = found;
  const secret = hiddenFromPlayers(token);
  // The mark is made on another's turn, so the turn ending here is the creature's next one, unless it was made in this very turn.
  for (const mark of getState(campaignId).marks.filter((entry) => entry.kind === 'rider' && entry.targetId === tokenId && entry.amount !== undefined && entry.turnEndsLeft <= 1)) {
    const burn = await harm(io, campaignId, mapId, token, [{ roll: { count: mark.amount!, sides: 4 }, type: 'acid' }]);
    await sayRoll(io, socket, campaignId, burn.dealt, token.name, [`${mark.action}: ${token.name} takes ${burn.said}`, ...burn.notes].join('; '), secret);
  }
  for (const entry of lastingSpellsOf(token.metadata)) {
    const row = castEffectOf(entry.id, entry.detail);
    if (!row?.repeats || entry.dc === undefined) continue;
    const save = await saveAgainst(campaignId, mapId, token, row.repeats as Ability, entry.dc, { conditions: row.conditions });
    const lines = [`${token.name} repeats the save against ${entry.spell}: ${save.text}, ${save.success ? 'success' : 'failure'}`];
    if (row.thrice) lines.push(...(await countThrice(io, campaignId, mapId, token, entry, save.success, row.thrice.failed)));
    else if (save.success) lines.push(...(await endEffectOn(io, campaignId, mapId, tokenId, (other) => other.running === entry.running && other.id === entry.id)));
    else if (row.hurts) {
      const hurt = await harm(io, campaignId, mapId, token, [grown(row.hurts, entry)]);
      lines.push(`it takes ${hurt.said}`, ...hurt.notes);
    }
    await sayRoll(io, socket, campaignId, save.total, token.name, lines.join('; '), secret);
  }
}
onTurnEnd(spellSavesAtTurnEnd);

/** Weird: a failed repeated save deals 5d10 Psychic damage. The words for the log, or nothing for another spell. */
export async function hurtOnFailedRepeat(io: Server, campaignId: string, mapId: string, token: Token, spell: string | undefined): Promise<string> {
  if (spell !== 'Weird') return '';
  const hurt = await harm(io, campaignId, mapId, token, [{ roll: { count: 5, sides: 10 }, type: 'psychic' }]);
  return ['', `it takes ${hurt.said}`, ...hurt.notes].join('; ');
}
