// ============================================
// The spells a creature keeps going, and taking them off again
//
// A spell cast through `combat.cast` that lasts is an entry on its caster's
// token (`metadata.running`), with how long it has left; what it does to a
// creature is an entry on that creature's token (`metadata.spellEffects`,
// rules/dnd/spellEffects.ts). Both are on the map, so they last through a
// restart, a map kept for next week and the end of a fight.
//
// Its time is counted in rounds while a fight is under way (one less at the
// start of each of the caster's turns) and by the clock outside one: the
// entry keeps both, and each count puts the other right.
//
// When a spell ends (its time, its caster's concentration, Dispel Magic, the
// caster's word) everything it put on the map goes with it: the effects, the
// conditions they gave, the creatures it summoned, the forms it changed.
// ============================================

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { BUFF_SPELLS, lastingSpellsOf, type LastingSpell } from '../rules/dnd/spellEffects';
import { broadcastMapData, type Token } from './shared';
import { bestEffort } from './utils';
import { settleVanished } from './vanish';
import { findSpell } from '../rules/dnd/spells';
import { getState, setState, withoutCombatants, type SpellZone, type WeaponMark } from './initiativeState';

/** Six seconds, the length of a round. */
const ROUND_MS = 6000;

export interface RunningSpell {
  id: string;
  /** Its name, and its catalogue id. */
  spell: string;
  spellId: string;
  level: number;
  concentration: boolean;
  /** Rounds left; null for a spell with no end but its dispelling. */
  rounds: number | null;
  /** When it ends by the clock, which counts outside a fight. */
  until: number | null;
  detail?: string;
  /** Extended Spell: twice its time, and Advantage on the saves that keep its Concentration. */
  extended?: true;
  /** Its caster's save DC, spell attack bonus and spellcasting modifier. */
  dc?: number;
  bonus?: number;
  modifier?: number;
  /** The area it leaves on the map, while no fight keeps it with its own (initiativeState.ts, `zones`). */
  zone?: SpellZone;
  /** Rays still to hurl: Scorching Ray, which is over with the last. Leaps left to Chromatic Orb. */
  left?: number;
  /** Chromatic Orb: the creature it leaps from, and the ones it was aimed at. */
  leap?: { from: string; struck: string[] };
  /** Gust of Wind: which way it blows from its caster, in squares. */
  aim?: { x: number; y: number };
}

/** The spells a token's creature keeps going. */
export function runningOf(metadata: Record<string, unknown> | null | undefined): RunningSpell[] {
  const list = metadata?.running;
  return Array.isArray(list) ? list.filter((entry): entry is RunningSpell => typeof entry?.id === 'string' && typeof entry.spell === 'string') : [];
}

/** Whether a creature on the map was summoned by a spell, and by whose. */
export function summonedBy(token: Pick<Token, 'metadata'>): { casterId: string; running: string } | null {
  const by = (token.metadata as Record<string, unknown> | undefined)?.summonedBy as { casterId?: unknown; running?: unknown } | undefined;
  return by && typeof by.casterId === 'string' && typeof by.running === 'string' ? { casterId: by.casterId, running: by.running } : null;
}

type Change = (list: Token[]) => Token[] | null;

/** Change a map's tokens under its lock and send the map again; null from `change` leaves it. What the map has after comes back. */
export async function changeTokens(io: Server, campaignId: string, mapId: string, change: Change): Promise<Token[] | null> {
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const next = change(readTokens(fresh.tokens));
    // A creature a spell takes off the map, or lets go of (vanish.ts).
    return next ? tx.map.update({ where: { id: mapId }, data: { tokens: toJson(settleVanished(next, fresh)) } }) : null;
  });
  if (!updated) return null;
  await bestEffort('map after a spell', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  return readTokens(updated.tokens);
}

/** A token with some of its metadata changed; null, or an empty list, takes a key off. */
export const withMetadata = (token: Token, changes: Record<string, unknown>): Token => {
  const metadata: Record<string, unknown> = { ...(token.metadata ?? {}), ...changes };
  for (const key of Object.keys(changes)) {
    const value = changes[key];
    if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) delete metadata[key];
  }
  return { ...token, metadata };
};

/** The conditions an effect needs on its creature, which are put there once; the ones it had already are not the spell's. */
function withEffect(token: Token, effect: LastingSpell, conditions: readonly string[]): Token {
  const has = (name: string) => (token.conditions ?? []).some((own) => own.toLowerCase() === name.toLowerCase());
  const earlier = lastingSpellsOf(token.metadata);
  const same = earlier.filter((entry) => entry.spell === effect.spell && (entry.detail === effect.detail || effect.id !== 'enhance-ability'));
  const already = same.flatMap((entry) => entry.gave ?? []);
  const gave = conditions.filter((name) => !has(name) || already.includes(name));
  const entry: LastingSpell = { ...effect, ...(gave.length > 0 ? { gave } : {}) };
  return {
    ...withMetadata(token, { spellEffects: [...earlier.filter((other) => !same.includes(other)), entry] }),
    conditions: [...(token.conditions ?? []), ...conditions.filter((name) => !has(name))],
  };
}

/** An effect taken off a token, with the conditions it gave that no other effect gives too. */
export function withoutEffects(token: Token, gone: (entry: LastingSpell) => boolean): Token {
  const effects = lastingSpellsOf(token.metadata);
  const lost = effects.filter(gone);
  if (lost.length === 0) return token;
  const kept = effects.filter((entry) => !gone(entry));
  const still = new Set(kept.flatMap((entry) => entry.gave ?? []));
  const off = new Set(lost.flatMap((entry) => entry.gave ?? []).filter((name) => !still.has(name)).map((name) => name.toLowerCase()));
  const size = lost.find((entry) => entry.size)?.size;
  return { ...withMetadata(token, { spellEffects: kept }), ...(size ? { size } : {}), conditions: (token.conditions ?? []).filter((name) => !off.has(name.toLowerCase())) };
}

export type NewRunning = Omit<RunningSpell, 'id' | 'until'>;

/**
 * Start a spell its caster keeps going: the entry on the caster's token, the effect on each creature, and whatever
 * else `also` changes on the map. A casting replaces its caster's earlier casting of the same spell only where the
 * spell says so (`replaces`), which the caller ends first. The entry comes back.
 */
export async function beginRunning(
  io: Server,
  campaignId: string,
  mapId: string,
  casterId: string,
  spell: NewRunning,
  effects: ReadonlyArray<{ tokenId: string; effect: Omit<LastingSpell, 'spell' | 'casterId' | 'id' | 'level' | 'running'>; conditions?: readonly string[] }> = [],
  also?: (list: Token[], running: RunningSpell) => Token[]
): Promise<RunningSpell> {
  // One concentration at a time: the spell kept with it before this one ends, if nothing has ended it yet.
  if (spell.concentration) {
    letGo.get(campaignId)?.delete(casterId);
    await endRunning(io, campaignId, casterId, (entry) => entry.concentration);
  }
  const running: RunningSpell = { ...spell, id: randomUUID(), until: spell.rounds === null ? null : Date.now() + spell.rounds * ROUND_MS };
  await changeTokens(io, campaignId, mapId, (list) => {
    let next = list.map((token) => {
      let changed = token;
      if (token.id === casterId) changed = withMetadata(changed, { running: [...runningOf(changed.metadata), running] });
      for (const { tokenId, effect, conditions } of effects) {
        if (tokenId !== token.id) continue;
        changed = withEffect(changed, { spell: spell.spell, id: spell.spellId, casterId, level: spell.level, running: running.id, ...effect }, conditions ?? []);
      }
      return changed;
    });
    next = withoutReplaced(list, next, spell.spellId, effects.map((entry) => entry.tokenId));
    if (also) next = also(next, running);
    return next;
  });
  return running;
}

/** The same spell cast again on a creature takes the earlier casting's place: one left on nobody is kept no more. */
function withoutReplaced(before: readonly Token[], after: Token[], spellId: string, on: readonly string[]): Token[] {
  const held = (list: readonly Token[]) => list.flatMap((token) => lastingSpellsOf(token.metadata).filter((entry) => entry.id === spellId).map((entry) => entry.running));
  const left = new Set(held(after));
  const gone = new Set(held(before.filter((token) => on.includes(token.id))).filter((id) => id !== undefined && !left.has(id)));
  if (gone.size === 0) return after;
  return after.map((token) => {
    const own = runningOf(token.metadata);
    const kept = own.filter((entry) => !gone.has(entry.id));
    return kept.length === own.length ? token : withMetadata(token, { running: kept.length > 0 ? kept : null });
  });
}

/** Put a spell its caster already keeps going on creatures: the ones that failed the save it was cast with. */
export async function addEffects(
  io: Server,
  campaignId: string,
  mapId: string,
  casterId: string,
  spell: RunningSpell,
  effects: ReadonlyArray<{ tokenId: string; effect: Omit<LastingSpell, 'spell' | 'casterId' | 'id' | 'level' | 'running'>; conditions?: readonly string[] }>
): Promise<void> {
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((token) => {
      const own = effects.find((entry) => entry.tokenId === token.id);
      return own ? withEffect(token, { spell: spell.spell, id: spell.spellId, casterId, level: spell.level, running: spell.id, ...own.effect }, own.conditions ?? []) : token;
    })
  );
}

/** Change a spell its caster keeps going: where the weapon it called stands. */
export async function changeRunning(io: Server, campaignId: string, mapId: string, casterId: string, id: string, changes: Partial<RunningSpell>): Promise<void> {
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((token) =>
      token.id === casterId ? withMetadata(token, { running: runningOf(token.metadata).map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)) }) : token
    )
  );
}

/** The part of a map's tokens a spell that ended leaves: its effects, its creatures and its forms gone. */
export function endedOn(list: Token[], casterId: string, ended: readonly RunningSpell[]): { list: Token[]; freed: string[]; removed: Token[] } {
  const ids = new Set(ended.map((entry) => entry.id));
  const freed: string[] = [];
  const removed: Token[] = [];
  const next: Token[] = [];
  for (const token of list) {
    const by = summonedBy(token);
    if (by && by.casterId === casterId && ids.has(by.running)) {
      removed.push(token);
      continue;
    }
    let changed = withoutEffects(token, (entry) => entry.running !== undefined && ids.has(entry.running));
    if (changed !== token) freed.push(token.name);
    const form = (changed.metadata as Record<string, unknown> | undefined)?.polymorph as { running?: unknown } | undefined;
    if (form && typeof form.running === 'string' && ids.has(form.running)) {
      changed = withMetadata(changed, { polymorph: null, wildShape: null });
      if (!freed.includes(token.name)) freed.push(token.name);
    }
    if (token.id === casterId) changed = withMetadata(changed, { running: runningOf(changed.metadata).filter((entry) => !ids.has(entry.id)) });
    next.push(changed);
  }
  return { list: next, freed, removed };
}

/** The maps a creature's spells can be on: the ones the fight is on, and the one the table is on. */
export async function mapsInPlay(campaignId: string): Promise<string[]> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  return [...new Set([...getState(campaignId).combatants.map((entry) => entry.mapId), ...(campaign?.currentMapId ? [campaign.currentMapId] : [])])];
}

/**
 * End the spells of a caster that `which` picks, wherever it stands: what they put on the map goes, and the lines
 * for the log come back.
 */
export async function endRunning(io: Server, campaignId: string, casterId: string, which: (entry: RunningSpell) => boolean): Promise<string[]> {
  const lines: string[] = [];
  for (const mapId of await mapsInPlay(campaignId)) {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    const caster = map ? readTokens(map.tokens).find((token) => token.id === casterId) : undefined;
    if (!caster || !runningOf(caster.metadata).some(which)) continue;
    let gone: Token[] = [];
    await changeTokens(io, campaignId, mapId, (list) => {
      const own = list.find((token) => token.id === casterId);
      const ended = runningOf(own?.metadata).filter(which);
      if (ended.length === 0) return null;
      const after = endedOn(list, casterId, ended);
      gone = after.removed;
      for (const entry of ended) lines.push(`${entry.spell} ends${after.freed.length > 0 && ended.length === 1 ? ` on ${after.freed.join(', ')}` : ''}`);
      if (after.removed.length > 0) lines.push(`${after.removed.map((token) => token.name).join(', ')} ${after.removed.length === 1 ? 'is' : 'are'} gone`);
      return after.list;
    });
    if (gone.length > 0) {
      const left = withoutCombatants(getState(campaignId), (entry) => gone.some((token) => token.id === entry.tokenId));
      if (left) setState(campaignId, left);
    }
  }
  return lines;
}

/** The casters whose concentration ended, by campaign, until `settleConcentration` takes their spells off the map. */
const letGo = new Map<string, Set<string>>();

/** A creature's concentration has ended, or another spell has taken it: the spells it kept with it are to go. */
export function noteConcentrationEnd(campaignId: string, casterId: string): void {
  letGo.set(campaignId, (letGo.get(campaignId) ?? new Set()).add(casterId));
}

/** End the concentration spells of the casters noted, and say so. */
export async function settleConcentration(io: Server, campaignId: string): Promise<string[]> {
  const casters = letGo.get(campaignId);
  if (!casters) return [];
  letGo.delete(campaignId);
  const lines: string[] = [];
  for (const casterId of casters) lines.push(...(await endRunning(io, campaignId, casterId, (entry) => entry.concentration)));
  return lines;
}

/** The spells whose time is up by the clock, on a map's tokens: outside a fight only, since rounds count in one. */
export function overdue(tokens: readonly Token[], now = Date.now()): Array<{ casterId: string; ids: string[] }> {
  return tokens
    .map((token) => ({ casterId: token.id, ids: runningOf(token.metadata).filter((entry) => entry.until !== null && entry.until <= now).map((entry) => entry.id) }))
    .filter((entry) => entry.ids.length > 0);
}

/** One round passes for a caster's spells as its turn starts; the ones with no round left come back, for the caller to end. */
export async function countRunning(io: Server, campaignId: string, casterId: string): Promise<RunningSpell[]> {
  for (const mapId of await mapsInPlay(campaignId)) {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    const caster = map ? readTokens(map.tokens).find((token) => token.id === casterId) : undefined;
    if (!caster || !runningOf(caster.metadata).some((entry) => entry.rounds !== null)) continue;
    const counted = (entry: RunningSpell): RunningSpell => {
      if (entry.rounds === null) return entry;
      const rounds = Math.max(0, entry.rounds - 1);
      return { ...entry, rounds, until: Date.now() + rounds * ROUND_MS };
    };
    const tokens = await changeTokens(io, campaignId, mapId, (list) =>
      list.map((token) => (token.id === casterId ? withMetadata(token, { running: runningOf(token.metadata).map(counted) }) : token))
    );
    return runningOf(tokens?.find((token) => token.id === casterId)?.metadata).filter((entry) => entry.rounds === 0);
  }
  return [];
}

/** A Long Rest, in rounds: eight hours. */
const LONG_REST_ROUNDS = 4800;

/**
 * A map's tokens after the creatures `resting` finish a Long Rest: their concentration and the spells with eight
 * hours or less left end, on whomever they were, longer ones have eight hours less, and a spell of another's that had
 * no more than that left ends on them.
 */
export function afterLongRest(list: Token[], resting: ReadonlySet<string>): { list: Token[]; ended: string[] } {
  let next = list;
  const ended: string[] = [];
  const over = (entry: RunningSpell) => entry.concentration || (entry.rounds !== null && entry.rounds <= LONG_REST_ROUNDS);
  for (const id of resting) {
    const gone = runningOf(next.find((token) => token.id === id)?.metadata).filter(over);
    ended.push(...gone.map((entry) => entry.spell));
    next = endedOn(next, id, gone).list;
  }
  const short = new Set(next.flatMap((token) => runningOf(token.metadata).filter(over).map((entry) => entry.id)));
  next = next.map((token) => {
    if (!resting.has(token.id)) return token;
    const rested = withoutEffects(token, (entry) => entry.running === undefined || short.has(entry.running));
    const running = runningOf(rested.metadata);
    if (running.length === 0) return rested;
    return withMetadata(rested, {
      running: running.map((entry) => (entry.rounds === null ? entry : { ...entry, rounds: entry.rounds - LONG_REST_ROUNDS, until: (entry.until ?? Date.now()) - LONG_REST_ROUNDS * ROUND_MS })),
    });
  });
  return { list: next, ended };
}

/** Outside a fight, keep a spell's area with the spell on its caster's token: it lasts, moves and ends with it. */
export async function holdZone(io: Server, campaignId: string, mapId: string, zone: SpellZone): Promise<void> {
  if (getState(campaignId).active) return;
  await changeTokens(io, campaignId, mapId, (list) =>
    list.map((token) => {
      if (token.id !== zone.casterId) return token;
      const own = runningOf(token.metadata);
      const last = own.filter((entry) => entry.spell === zone.spell).pop();
      // A second casting moves the area: one of each spell for a caster, as in a fight.
      return last ? withMetadata(token, { running: own.flatMap((entry) => (entry === last ? [{ ...entry, zone }] : entry.spell === zone.spell && entry.zone ? [] : [entry])) }) : token;
    })
  );
}

/**
 * As a fight starts: the concentration each combatant kept on its token becomes the fight's mark, and so do the
 * spells that are marks in a fight (Bless, Haste…) on the creatures they are on. The rounds left are read off the
 * clock, which has counted until now.
 */
export async function carryIntoFight(io: Server, campaignId: string): Promise<void> {
  const now = Date.now();
  const marks: WeaponMark[] = [];
  const zones: SpellZone[] = [];
  for (const mapId of new Set(getState(campaignId).combatants.map((entry) => entry.mapId))) {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    const tokens = map ? readTokens(map.tokens) : [];
    if (!tokens.some((token) => runningOf(token.metadata).length > 0)) continue;
    for (const token of tokens) {
      const held = runningOf(token.metadata).find((entry) => entry.concentration && (entry.until === null || entry.until > now));
      // Hunter's Mark: the mark names the creature marked.
      const marked = held?.spellId === 'hunters-mark' ? tokens.find((other) => lastingSpellsOf(other.metadata).some((entry) => entry.running === held.id)) : undefined;
      if (held) marks.push({ kind: 'concentration', attackerId: token.id, targetId: marked?.id ?? token.id, action: held.spell, turnEndsLeft: 1 });
      for (const effect of lastingSpellsOf(token.metadata)) {
        if (effect.running && BUFF_SPELLS[findSpell(effect.spell)?.id ?? '']) {
          marks.push({
            kind: 'spell', attackerId: effect.casterId, targetId: token.id, action: effect.spell, turnEndsLeft: 1,
            ...(effect.detail ? { detail: effect.detail } : {}), ...(effect.amount !== undefined ? { amount: effect.amount } : {}),
          });
        }
      }
    }
    await changeTokens(io, campaignId, mapId, (list) =>
      list.map((token) => {
        const running = runningOf(token.metadata);
        if (running.length === 0) return token;
        const inFight = getState(campaignId).combatants.some((entry) => entry.tokenId === token.id);
        return withMetadata(token, {
          running: running.map(({ zone, ...entry }) => {
            const rounds = entry.until === null ? null : Math.max(1, Math.ceil((entry.until - now) / ROUND_MS));
            // The area joins the fight's own; one whose caster is not in the order stays with its spell.
            if (zone && inFight) zones.push({ ...zone, ...(entry.concentration || rounds === null ? {} : { endsRound: getState(campaignId).round + rounds }) });
            return { ...entry, rounds: rounds ?? entry.rounds, ...(zone && !inFight ? { zone } : {}) };
          }),
        });
      })
    );
  }
  const state = getState(campaignId);
  if ((marks.length === 0 && zones.length === 0) || !state.active) return;
  state.marks = [...state.marks, ...marks];
  state.zones = [...(state.zones ?? []), ...zones];
  setState(campaignId, state);
}

/**
 * Before a fight ends: what its marks keep of the spells still going (Bless on its creatures, the conditions of Hold
 * Person) goes on the tokens, where they last out their time.
 */
export async function carryOutOfFight(io: Server, campaignId: string): Promise<void> {
  const state = getState(campaignId);
  const kept = state.marks.filter((mark) => (mark.kind === 'spell' && mark.action) || (mark.kind === 'condition' && mark.spell && mark.condition && mark.action));
  const zones = state.zones ?? [];
  if (!state.active || (kept.length === 0 && zones.length === 0)) return;
  for (const mapId of new Set(state.combatants.map((entry) => entry.mapId))) {
    await changeTokens(io, campaignId, mapId, (list) => {
      let changed = false;
      const next = list.map((token) => {
        let own = lastingSpellsOf(token.metadata);
        for (const mark of kept.filter((entry) => entry.targetId === token.id)) {
          const casterId = mark.spell?.casterId ?? mark.attackerId;
          const running = runningOf(list.find((other) => other.id === casterId)?.metadata).find((entry) => entry.spell === mark.action);
          if (!running) continue;
          const same = own.find((entry) => entry.running === running.id);
          const gave = mark.kind === 'condition' ? [...new Set([...(same?.gave ?? []), mark.condition!])] : same?.gave;
          own = [
            ...own.filter((entry) => entry !== same),
            {
              spell: running.spell, casterId, id: running.spellId, level: running.level, running: running.id,
              ...(mark.detail ? { detail: mark.detail } : {}), ...(mark.amount !== undefined ? { amount: mark.amount } : {}), ...(gave ? { gave } : {}),
            },
          ];
          changed = true;
        }
        const running = runningOf(token.metadata).map((entry) => {
          const area = zones.find((zone) => zone.casterId === token.id && zone.mapId === mapId && zone.spell === entry.spell);
          if (!area) return entry;
          changed = true;
          const { endsRound: _endsRound, ...zone } = area;
          return { ...entry, zone };
        });
        return withMetadata(token, { spellEffects: own, running });
      });
      return changed ? next : null;
    });
  }
}
