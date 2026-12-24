// ============================================
// Where the spells on a creature meet the attacks, saves and damage of the
// combat handlers: Sanctuary's save, Mirror Image's duplicates, Fire
// Shield's flames, Warding Bond's shared damage, Death Ward, the spells that
// end once their creature acts, and what a turn's start does to the spells
// kept going (runningSpells.ts).
// ============================================

import type { Server } from 'socket.io';
import { randomUUID } from 'crypto';
import type { AuthenticatedFields, AuthenticatedSocket } from '../auth';
import { bestEffort, campaignSockets, emitCharacterUpdated, sendSystemMessage, stillInCampaign } from '../utils';
import type { Token } from '../shared';
import { sendRollWithPlay, type CombatPlay } from '../combatPlay';
import { toldOf } from '../unshownNames';
import { withTold } from '../../utils/tableLines';
import type { CombatAction, DamageComponent } from '../../rules/dnd/actions';
import type { AttackResult, Combatant } from '../../rules/dnd/resolveAttack';
import { applyDamage, rollDamage } from '../../rules/dnd/damage';
import { keenSightFeet } from '../../rules/dnd/senses';
import { findSpell } from '../../rules/dnd/spells';
import { rollDie, savingThrow } from '../../rules/dnd/d20';
import { hasLuck, lucky, speciesSaveAdvantage } from '../../rules/dnd/species';
import { readConditions, saveModifiers, type Ability } from '../../rules/dnd/conditions';
import { castEffectOf, FIRE_SHIELDS, imageHit } from '../../rules/dnd/castEffects';
import { awayBySpell, isOfType, lastingSpellsOf, type LastingSpell } from '../../rules/dnd/spellEffects';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { changeTokens, countRunning, endRunning, runningOf, withMetadata, withoutEffects } from '../runningSpells';
import { getState, setState, turnSerial, withoutCombatants } from '../initiativeState';
import { VANISHED, vanishedOf } from '../vanish';
import { onTurnStart } from '../turnHooks';
import {
  ABILITY_FULL,
  abilityModifierOf,
  applyDealt,
  auraFor,
  combatant,
  creatureTypeOf,
  endSpells,
  healToken,
  hiddenFromPlayers,
  logRoll,
  saveBonusOf,
  sheetOf,
  spellSave,
  withSpellMode,
} from './combat';

const effectNamed = (token: Pick<Token, 'metadata'>, id: string): LastingSpell | undefined => lastingSpellsOf(token.metadata).find((entry) => entry.id === id);

/**
 * Why a creature cannot act on another now, or be reached by one: it is on another plane or in a demiplane
 * (Banishment, Maze, Etherealness), or it is a cloud of mist that attacks nobody (Gaseous Form). Null otherwise.
 */
export function spellRefusal(source: Token, targets: readonly Token[], acting = true): string | null {
  const gone = awayBySpell(source.metadata);
  if (gone && targets.some((token) => token.id !== source.id)) return `${source.name} is ${gone.where} (${gone.spell})`;
  if (acting && lastingSpellsOf(source.metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.harmless)) {
    return `${source.name} is in Gaseous Form, and cannot attack or cast spells`;
  }
  for (const token of targets) {
    const away = token.id === source.id ? null : awayBySpell(token.metadata);
    if (away) return `${token.name} is ${away.where} (${away.spell})`;
  }
  return null;
}

/** What the spells on both do to an attack roll beyond `attackedWith`: Foresight, and the creature types Protection from Evil and Good keeps away. */
export function spellAttackReasons(attacker: Token, target: Token, withStrength = false): string[] {
  const reasons: string[] = [];
  for (const entry of lastingSpellsOf(attacker.metadata)) {
    const row = castEffectOf(entry.id, entry.detail);
    if (row?.attacksWith) reasons.push(`${row.attacksWith}: ${entry.spell}`);
    if (row?.strengthAttacksWith && withStrength) reasons.push(`${row.strengthAttacksWith}: ${entry.spell}`);
    if (row?.attacksCasterWith && entry.casterId === target.id) reasons.push(`${row.attacksCasterWith}: ${entry.spell}`);
  }
  for (const entry of lastingSpellsOf(target.metadata)) {
    const row = castEffectOf(entry.id, entry.detail)?.attackedWith;
    if (row?.fromTypes && isOfType(creatureTypeOf(attacker), row.fromTypes)) reasons.push(`${row.mode}: ${entry.spell} (${target.name})`);
  }
  return [...new Set(reasons)];
}

/** A creature's conditions as one that sees Invisible creatures meets them (See Invisibility, True Seeing; Blindsight or Truesight within its feet). */
export function seenBy<T extends { conditions: readonly string[] }>(viewer: Token, creature: T, viewerSheet: Record<string, unknown> | null = null, apart = Infinity): T {
  const sees =
    keenSightFeet(viewerSheet, viewer.statBlock) >= apart ||
    lastingSpellsOf(viewer.metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.seesInvisible) ||
    lastingSpellsOf((creature as { metadata?: Record<string, unknown> }).metadata).some((entry) => castEffectOf(entry.id, entry.detail)?.lit);
  return sees ? { ...creature, conditions: creature.conditions.filter((name) => name.toLowerCase() !== 'invisible') } : creature;
}

/** The damage a hit adds for the spells on the attacker (Divine Favor, Enlarge, Conjure Minor Elementals on a creature `apart` feet away) and its Hex on the target. */
export function spellHitDamage(attacker: Token, target: Token, action: CombatAction, apart: number): Array<{ label: string; damage: DamageComponent }> {
  const added: Array<{ label: string; damage: DamageComponent }> = [];
  const own = action.attack?.damage[0]?.type ?? null;
  const seen = new Set<string>();
  for (const entry of action.source === 'spell' ? [] : lastingSpellsOf(attacker.metadata)) {
    const dice = castEffectOf(entry.id, entry.detail)?.weaponDice;
    if (!dice || dice.less || seen.has(entry.id!)) continue;
    seen.add(entry.id!);
    added.push({ label: entry.detail ?? entry.spell, damage: { roll: { count: dice.count, sides: dice.sides }, type: dice.type ?? own } });
  }
  for (const entry of lastingSpellsOf(attacker.metadata)) {
    const near = castEffectOf(entry.id, entry.detail)?.near;
    if (!near || apart > near.feet) continue;
    const count = near.count + near.perSlot * Math.max(0, (entry.level ?? 0) - (findSpell(entry.spell)?.level ?? 0));
    added.push({ label: entry.spell, damage: { roll: { count, sides: near.sides }, type: (entry.detail ?? 'Fire').toLowerCase() as DamageComponent['type'] } });
  }
  for (const entry of lastingSpellsOf(target.metadata)) {
    const mine = entry.casterId === attacker.id ? castEffectOf(entry.id, entry.detail)?.hexed : undefined;
    if (mine) added.push({ label: entry.spell, damage: { roll: { count: mine.count, sides: mine.sides }, type: mine.type } });
  }
  return added;
}

/** Reduce's 1d4 and Ray of Enfeeblement's 1d8 off a weapon's or an Unarmed Strike's damage, which stays 1 at least with Reduce; null when neither is on the attacker. */
export function reducedDamage(attacker: Token, action: CombatAction, result: AttackResult): { label: string; amount: number } | null {
  if (!result.outcome.hit || action.source === 'spell') return null;
  const less = lastingSpellsOf(attacker.metadata).filter((entry, index, list) => castEffectOf(entry.id, entry.detail)?.weaponDice?.less && list.findIndex((other) => other.id === entry.id) === index);
  if (less.length === 0) return null;
  const total = result.damage.reduce((sum, line) => sum + line.rolled.total, 0);
  const rolled = less.reduce((sum, entry) => sum + rollDie(castEffectOf(entry.id, entry.detail)!.weaponDice!.sides), 0);
  const amount = Math.min(rolled, Math.max(0, less.some((entry) => entry.id === 'enlarge-reduce') ? total - 1 : total));
  return amount > 0 ? { label: less.map((entry) => entry.detail ?? entry.spell).join(' and '), amount } : null;
}

/** The creatures that failed Sanctuary's save this turn, by campaign and turn: they choose another target or lose the attack. */
const turnedAside = new Map<string, Set<string>>();

/**
 * Sanctuary: a creature that targets the warded one with an attack roll or a damaging spell makes a Wisdom save
 * first; on a failure it chooses another target or loses the attack. The refusal, or null when it may go on. An
 * attacker that failed is not asked again this turn.
 */
export async function sanctuaryRefusal(io: Server, socket: AuthenticatedSocket, campaignId: string, mapId: string, attacker: Token, target: Token): Promise<string | null> {
  const ward = attacker.id === target.id ? undefined : effectNamed(target, 'sanctuary');
  if (!ward || ward.dc === undefined) return null;
  const turn = `${turnSerial(campaignId)}:${attacker.id}:${target.id}`;
  const failed = turnedAside.get(campaignId) ?? new Set<string>();
  if (getState(campaignId).active && failed.has(turn)) return `${attacker.name} cannot bring itself to attack ${target.name} this turn (Sanctuary)`;
  const save = await saveAgainst(campaignId, mapId, attacker, 'wis', ward.dc);
  const summary = `Sanctuary: ${attacker.name} ${save.success ? `can attack ${target.name}` : `must choose another target than ${target.name}, or lose the attack`} (${save.text})`;
  await sayRoll(io, socket, campaignId, save.total, attacker.name, summary, hiddenFromPlayers(attacker) || hiddenFromPlayers(target));
  if (save.success) return null;
  turnedAside.set(campaignId, new Set([...[...failed].filter((key) => key.startsWith(`${turnSerial(campaignId)}:`)), turn]));
  return summary;
}

/** One saving throw outside `combat.save`, with the creature's conditions, spells and aura on it. */
export async function saveAgainst(
  campaignId: string,
  mapId: string,
  token: Token,
  ability: Ability,
  dc: number,
  extra: { advantage?: boolean; conditions?: readonly string[] } = {}
): Promise<{ success: boolean; total: number; text: string }> {
  const sheet = await sheetOf(token, campaignId);
  const modifiers = saveModifiers(readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), ability);
  const aura = await auraFor(campaignId, mapId, token);
  const spelled = spellSave(campaignId, token, ability);
  const outcome = savingThrow(
    {
      bonus: (saveBonusOf(token, sheet, ability) ?? 0) + aura.bonus + modifiers.penalty + spelled.bonus,
      dc,
      mode: withSpellMode(modifiers.mode, { advantage: spelled.advantage || extra.advantage === true || speciesSaveAdvantage(sheet, ability, extra.conditions) !== null, disadvantage: spelled.disadvantage }),
      autoFail: modifiers.autoFail,
    },
    hasLuck(sheet) ? lucky(rollDie) : rollDie
  );
  const label = `${ABILITY_FULL[ability][0].toUpperCase()}${ABILITY_FULL[ability].slice(1)}`;
  const rolled = outcome.roll ? `${outcome.roll.total} vs DC ${dc}` : `fails, DC ${dc}`;
  return { success: outcome.success, total: outcome.roll?.total ?? 0, text: `${label} ${rolled}${spelled.note ? `, ${spelled.note}` : ''}` };
}

/** A creature dies without damage (Power Word Kill, Divine Word), unless a Death Ward undoes it. The lines for the log. */
export async function killOutright(io: Server, campaignId: string, mapId: string, token: Token): Promise<string[]> {
  if (deathWarded(token)) return [`${token.name} is not killed (Death Ward)`, ...(await endEffectOn(io, campaignId, mapId, token.id, (entry) => entry.id === 'death-ward'))];
  const sheet = await sheetOf(token, campaignId);
  const { hp } = combatant(token, sheet);
  const notes = await applyDealt(io, campaignId, mapId, [{ token, sheet, dealt: (hp?.current ?? 0) + (hp?.temp ?? 0), hp: hp ? { ...hp, current: 0, temp: 0 } : null }]);
  if (token.characterId && sheet) {
    const characterId = token.characterId;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id: characterId } });
      if (!fresh) return null;
      const data = (fresh.data ?? {}) as Record<string, unknown>;
      return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...data, hp: { ...(data.hp as object), current: 0 }, deathSaves: { successes: 0, failures: 3 } }) } });
    });
    if (updated) await bestEffort('sheet after a death', () => emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false }));
  }
  return [`${token.name} dies`, ...notes];
}

/** A line in the dice log for a number the server worked out. */
export async function sayRoll(io: Server, socket: AuthenticatedSocket, campaignId: string, total: number, name: string, summary: string, secret: boolean): Promise<void> {
  const expression = String(total);
  await logRoll(io, socket, campaignId, { expression, total, breakdown: { expression, rolls: [{ type: 'modifier' as const, value: total }], total, formula: `${total} = ${total}` } }, name, summary, secret);
}

/** Tell the table what was cast, with the spell's text and what it looks like on the board; the DM alone when the caster is hidden. */
export async function tellTable(io: Server, campaignId: string, content: string, secret: boolean, play?: CombatPlay): Promise<void> {
  if (!secret) {
    const told = await toldOf(campaignId, { content }, play);
    const kept = withTold(null, told) as Record<string, unknown>;
    return sendSystemMessage(campaignId, content, Object.keys(kept).length > 0 ? kept : undefined, (line) =>
      sendRollWithPlay(io, campaignId, { ...line, metadata: null }, play ?? null, 'chat.system', told)
    );
  }
  for (const member of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((member as unknown as AuthenticatedFields).role === 'DM') {
      member.emit('chat.system', { id: randomUUID(), content, metadata: null, timestamp: new Date().toISOString(), ...(play ? { play } : {}) });
    }
  }
}

/** Take one effect off one creature; a spell with no creature left under it ends for its caster too. */
export async function endEffectOn(io: Server, campaignId: string, mapId: string, tokenId: string, which: (entry: LastingSpell) => boolean): Promise<string[]> {
  const lost: LastingSpell[] = [];
  let name = '';
  const tokens = await changeTokens(io, campaignId, mapId, (list) => {
    const token = list.find((entry) => entry.id === tokenId);
    lost.push(...lastingSpellsOf(token?.metadata).filter(which));
    if (!token || lost.length === 0) return null;
    name = token.name;
    return list.map((entry) => (entry.id === tokenId ? withoutEffects(entry, which) : entry));
  });
  if (!tokens) return [];
  for (const entry of lost) {
    if (!entry.running || tokens.some((token) => lastingSpellsOf(token.metadata).some((other) => other.running === entry.running))) continue;
    const running = runningOf(tokens.find((token) => token.id === entry.casterId)?.metadata).filter((other) => other.id === entry.running);
    if (running[0]?.concentration) await endSpells(io, campaignId, entry.casterId, running);
    else await endRunning(io, campaignId, entry.casterId, (other) => other.id === entry.running);
  }
  return lost.map((entry) => `${entry.spell} ends on ${name}`);
}

/** Invisibility and Sanctuary end once their creature makes an attack roll, casts a spell or deals damage. */
export async function endedByActing(io: Server, campaignId: string, mapId: string, token: Token, did: 'attack' | 'cast' | 'damage' | 'act'): Promise<string[]> {
  const ends = (entry: LastingSpell) => castEffectOf(entry.id, entry.detail)?.endsOn?.includes(did) === true;
  return lastingSpellsOf(token.metadata).some(ends) ? endEffectOn(io, campaignId, mapId, token.id, ends) : [];
}

/**
 * Mirror Image: a hit rolls a d6 for each duplicate left, and any 3 or higher has it strike a duplicate, which is
 * destroyed. An attacker that is Blinded, or has Blindsight or Truesight, is not fooled.
 */
export async function mirrorImages(io: Server, campaignId: string, mapId: string, attacker: Token, target: Token, hit: AttackResult, hp: Combatant['hp']): Promise<AttackResult> {
  const images = effectNamed(target, 'mirror-image');
  if (!images || !hit.outcome.hit || !images.amount) return hit;
  const senses = JSON.stringify((attacker.statBlock as { senses?: unknown } | null | undefined)?.senses ?? '');
  const sees = /blindsight|truesight/i.test(senses) || (attacker.conditions ?? []).some((name) => name.toLowerCase() === 'blinded') || effectNamed(attacker, 'true-seeing') !== undefined;
  if (sees) return hit;
  const rolled = imageHit(images.amount, rollDie);
  const dice = `d6s ${rolled.dice.join(', ')}`;
  if (!rolled.hit) return { ...hit, bonuses: [...hit.bonuses, `Mirror Image: no duplicate is hit (${dice})`] };
  const left = images.amount - 1;
  if (left === 0) await endEffectOn(io, campaignId, mapId, target.id, (entry) => entry.id === 'mirror-image');
  else {
    await changeTokens(io, campaignId, mapId, (list) =>
      list.map((token) =>
        token.id === target.id
          ? withMetadata(token, { spellEffects: lastingSpellsOf(token.metadata).map((entry) => (entry.id === 'mirror-image' ? { ...entry, amount: left } : entry)) })
          : token
      )
    );
  }
  const said = `a duplicate of ${target.name} is hit instead and destroyed (Mirror Image, ${dice}; ${left} left)`;
  return { ...hit, outcome: { ...hit.outcome, hit: false, critical: false }, damage: [], dealt: 0, hp, dropped: false, summary: `${hit.summary.split(':')[0]}: ${said}` };
}

/** Fire Shield: a creature within 5 feet that hits with a melee attack roll takes 2d8 Fire or Cold damage. */
export async function fireShieldFlames(io: Server, campaignId: string, mapId: string, attacker: Token, attackerSheet: Record<string, unknown> | null, target: Token, action: CombatAction, result: AttackResult): Promise<string[]> {
  const shield = effectNamed(target, 'fire-shield');
  const row = shield?.detail ? FIRE_SHIELDS[shield.detail] : undefined;
  if (!row || !result.outcome.hit || action.attack?.kind !== 'melee' || result.distanceFeet > 5) return [];
  const rolled = rollDamage({ count: 2, sides: 8 });
  const struck = combatant(attacker, attackerSheet);
  const applied = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: rolled.total, type: row.deals }], struck.defences);
  const notes = await applyDealt(io, campaignId, mapId, [{ token: attacker, sheet: attackerSheet, dealt: applied.dealt, hp: struck.hp ? applied.hp : null }]);
  return [`Fire Shield: ${attacker.name} takes ${applied.dealt} ${row.deals} damage (2d8 [${rolled.dice.join(', ')}])`, ...notes];
}

/** Death Ward on a creature: the entry, when damage or death would find it. */
export const deathWarded = (token: Pick<Token, 'metadata'>): boolean => effectNamed(token, 'death-ward') !== undefined;

/** Warding Bond: each time the warded creature takes damage, its caster takes the same amount. */
export async function wardingBond(io: Server, campaignId: string, mapId: string, damaged: Token, dealt: number): Promise<string[]> {
  const bond = effectNamed(damaged, 'warding-bond');
  if (!bond || dealt <= 0) return [];
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
  const caster = map ? readTokens(map.tokens).find((token) => token.id === bond.casterId) : undefined;
  if (!caster) return [];
  const sheet = await sheetOf(caster, campaignId);
  const hp = combatant(caster, sheet).hp;
  const applied = hp ? applyDamage(hp, [{ amount: dealt, type: 'force' }]) : null;
  const notes = await applyDealt(io, campaignId, mapId, [{ token: caster, sheet, dealt, hp: applied?.hp ?? null }]);
  const fell = applied?.dropped ? await endRunning(io, campaignId, caster.id, (entry) => entry.spellId === 'warding-bond') : [];
  return [`Warding Bond: ${caster.name} takes ${dealt} damage too`, ...notes, ...fell];
}

/**
 * After damage: a familiar, a steed or a summoned spirit at 0 Hit Points disappears, and Polymorph ends on a creature
 * with none of its Temporary Hit Points left.
 */
export async function afterDamage(io: Server, campaignId: string, mapId: string, damaged: ReadonlyArray<{ token: Token; current: number; temp: number }>): Promise<string[]> {
  const lines: string[] = [];
  for (const { token, current, temp } of damaged) {
    const by = token.metadata?.summonedBy as { casterId?: string; running?: string; vanishes?: boolean } | undefined;
    if (by?.vanishes && current <= 0) {
      const tokens = await changeTokens(io, campaignId, mapId, (list) => list.filter((entry) => entry.id !== token.id));
      const left = withoutCombatants(getState(campaignId), (entry) => entry.tokenId === token.id);
      if (left) setState(campaignId, left);
      lines.push(`${token.name} disappears`);
      // The last of a spell's creatures ends it for its caster.
      const others = tokens?.some((entry) => (entry.metadata?.summonedBy as { running?: string } | undefined)?.running === by.running);
      if (!others && by.casterId) await endRunning(io, campaignId, by.casterId, (entry) => entry.id === by.running);
      continue;
    }
    const form = token.metadata?.polymorph as { casterId?: string; running?: string; ends?: boolean } | undefined;
    if (form?.ends && form.casterId && temp <= 0) {
      const casterId = form.casterId;
      const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
      const own = map ? runningOf(readTokens(map.tokens).find((entry) => entry.id === casterId)?.metadata).filter((entry) => entry.id === form.running) : [];
      lines.push(...(await endSpells(io, campaignId, casterId, own)));
    }
  }
  return lines;
}

/** At the start of a creature's turn: a round passes for the spells it keeps, and Regenerate gives it 1 Hit Point. */
async function spellsAtTurnStart(io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const mapId = getState(campaignId).combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  if (!mapId) return;
  const over = await countRunning(io, campaignId, tokenId);
  // Banished for the whole minute, a creature of another plane does not come back (vanish.ts): the DM has its token.
  const banished = over.filter((entry) => entry.spellId === 'banishment').map((entry) => entry.id);
  if (banished.length > 0) {
    await changeTokens(io, campaignId, mapId, (list) =>
      list.map((entry) =>
        vanishedOf(entry.metadata) && /aberration|celestial|elemental|fey|fiend/i.test(creatureTypeOf(entry) ?? '') && lastingSpellsOf(entry.metadata).some((kept) => kept.running && banished.includes(kept.running))
          ? { ...withMetadata(entry, { [VANISHED]: { ...vanishedOf(entry.metadata)!, gone: true } }), visible: false }
          : entry
      )
    );
  }
  const lines = await endSpells(io, campaignId, tokenId, over);
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
  const token = map ? readTokens(map.tokens).find((entry) => entry.id === tokenId) : undefined;
  if (!token) return;
  const regained = lastingSpellsOf(token.metadata).reduce((most, entry) => Math.max(most, castEffectOf(entry.id, entry.detail)?.regains ?? 0), 0);
  const hp = regained > 0 ? combatant(token, await sheetOf(token, campaignId)).hp : null;
  if (hp && hp.current < hp.max) {
    await healToken(io, campaignId, mapId, token, regained);
    lines.push(`${token.name} regains ${regained} Hit Point (Regenerate)`);
  }
  if (lines.length > 0) await tellTable(io, campaignId, `${token.name}: ${lines.join('; ')}`, hiddenFromPlayers(token));
}
onTurnStart(spellsAtTurnStart);

/** The spellcasting modifier the numbers of a cast imply, or the best of the three mental ones. */
export function castingModifierOf(token: Token, sheet: Record<string, unknown> | null): number {
  const casting = sheet?.spellcasting as { spellAttackBonus?: unknown } | null | undefined;
  const proficiency = typeof sheet?.proficiencyBonus === 'number' ? sheet.proficiencyBonus : 2;
  if (typeof casting?.spellAttackBonus === 'number') return casting.spellAttackBonus - proficiency;
  return Math.max(...(['int', 'wis', 'cha'] as const).map((ability) => abilityModifierOf(token, sheet, ability) ?? 0));
}
