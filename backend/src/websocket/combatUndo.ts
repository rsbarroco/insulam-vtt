// ============================================
// Undoing the last combat actions the server resolved
//
// Before an attack, a save, a heal, a fall or a class feature changes
// anything, its handler takes a snapshot of what it may change: the Hit
// Points, conditions, uses a day (`dailyUses`) and spells of the tokens on the map, the sheets of the
// characters involved, and the combat state (turn, marks, reactions, the
// spell areas). Once the action is done the snapshot is kept, with the
// action's log line and the combat state as the action left it, five at most
// for each campaign. The DM's `combat.undo` puts the last one back.
//
// While the turn the action was taken on goes on, the whole combat state goes
// back. Once the turn has passed, the order, the round, whose turn it is and
// what that turn has spent stay as they are now, and only what the action did
// is taken back: the marks it left (conditions, concentration, spells such as
// Bless) and the spell areas it placed go, the ones it ended come back, and a
// reaction or a Dodge it spent is given back.
//
// A creature the action summoned goes, one it took off the map comes back, and one it moved goes back where it
// stood unless it has moved since. Only what was snapshot is restored: a token moved since stays where it is,
// and a sheet's other changes since the action are lost with it, which is
// why it is the DM's and the last action's.
//
// Kept in memory only: a restart of the server forgets it, though the fight
// goes on (fightStore.ts). Each snapshot holds whole character sheets, and
// putting one back over what was changed while the server was away would lose
// that without anyone having seen it.
// ============================================

import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import type { Token } from './shared';
import { noteFight } from './fightStore';
import { getState, setState, turnSerial, withoutCombatants, type CombatState, type WeaponMark } from './initiativeState';
import { DAILY_USES } from '../rules/dnd/statBlockSpells';

export interface CombatSnapshot {
  mapId: string;
  /** `dailyUses`: a stat block's uses a day spent, from the token's metadata (null when none). */
  tokens: Array<{ id: string; hp: unknown; conditions: unknown; dailyUses?: unknown; spells?: Record<string, unknown>; size?: unknown }>;
  /** The tokens a spell put on the map (a summons), moved (a teleport, a push) or took off it. */
  created?: string[];
  moved?: Array<{ id: string; from: { x: number; y: number }; to: { x: number; y: number } }>;
  removed?: Token[];
  characters: Array<{ id: string; data: unknown }>;
  combat: CombatState;
  /** The combat state as the action left it, and the turn it was taken on (turnSerial). */
  after?: { combat: CombatState; serial: number };
  summary: string;
}

/** What spells keep on a token's metadata (runningSpells.ts, wildShape.ts), which goes back with the action. */
const SPELL_KEYS = ['spellEffects', 'running', 'wildShape', 'polymorph', 'goodberries', 'vibrations', 'divineIntervention', 'vanished'] as const;

const KEPT = 5;
const history = new Map<string, CombatSnapshot[]>();

/** What an action may change, read before it changes it; null when there is no map to read. */
export async function prepareUndo(
  campaignId: string,
  mapId: string,
  characterIds: ReadonlyArray<string | null | undefined>
): Promise<Omit<CombatSnapshot, 'summary'> | null> {
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
  if (!map) return null;
  const ids = [...new Set(characterIds.filter((id): id is string => typeof id === 'string'))];
  const characters =
    ids.length > 0
      ? await prisma.character.findMany({
          where: { id: { in: ids }, campaignId },
          select: { id: true, data: true },
        })
      : [];
  return {
    mapId,
    tokens: readTokens(map.tokens).map((token) => ({
      id: token.id,
      hp: token.hp ?? null,
      conditions: token.conditions ?? [],
      dailyUses: token.metadata?.[DAILY_USES] ?? null,
      size: token.size ?? null,
      spells: Object.fromEntries(SPELL_KEYS.map((key) => [key, token.metadata?.[key] ?? null])),
    })),
    characters: characters.map((character) => ({ id: character.id, data: character.data })),
    combat: structuredClone(getState(campaignId)),
  };
}

/** Keep a done action's snapshot, with its log line, as the one to undo first. */
export function commitUndo(
  campaignId: string,
  snapshot: Omit<CombatSnapshot, 'summary'> | null,
  summary: string
): void {
  if (!snapshot) return;
  const kept = history.get(campaignId) ?? [];
  const after = { combat: structuredClone(getState(campaignId)), serial: turnSerial(campaignId) };
  history.set(campaignId, [...kept, { ...snapshot, after, summary }].slice(-KEPT));
  noteFight(campaignId);
}

/** The last kept action, taken off the list; null when there is none. */
export function takeLastUndo(campaignId: string): CombatSnapshot | null {
  const kept = history.get(campaignId) ?? [];
  const last = kept.pop() ?? null;
  history.set(campaignId, kept);
  return last;
}

/** How many actions can be undone, for the bar. */
export function undoCount(campaignId: string): number {
  return history.get(campaignId)?.length ?? 0;
}

/** Forget a campaign's actions, as when its combat state is forgotten. */
export function clearUndo(campaignId: string): void {
  history.delete(campaignId);
}

/**
 * Put a snapshot back: the tokens' Hit Points and conditions on its map (the
 * tokens still there), the characters' sheets, and the combat state. Answers
 * the map and the characters as they are after, for the caller to send.
 */
export async function restoreSnapshot(campaignId: string, snapshot: CombatSnapshot) {
  const map = await withMapsLocked([snapshot.mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: snapshot.mapId } });
    if (!fresh) return null;
    const created = new Set(snapshot.created ?? []);
    const here = readTokens(fresh.tokens).filter((token) => !created.has(token.id));
    const gone = (snapshot.removed ?? []).filter((token) => !here.some((other) => other.id === token.id));
    const list = [...here, ...gone].map((token) => {
      const was = snapshot.tokens.find((entry) => entry.id === token.id);
      if (!was) return token;
      const metadata = { ...(token.metadata ?? {}) };
      if (was.dailyUses !== undefined) {
        if (was.dailyUses === null) delete metadata[DAILY_USES];
        else metadata[DAILY_USES] = was.dailyUses;
      }
      for (const [key, value] of Object.entries(was.spells ?? {})) {
        if (value === null) delete metadata[key];
        else metadata[key] = value;
      }
      // A size an effect gave or took off (Large Form) goes with the effect; one the DM changed since stays.
      const sized = (kept: unknown) => JSON.stringify((Array.isArray(kept) ? kept : []).filter((entry) => entry?.size));
      const size = was.size && sized(token.metadata?.spellEffects) !== sized(was.spells?.spellEffects) ? { size: was.size as typeof token.size } : {};
      // One the action moved goes back, unless it has moved since.
      const step = snapshot.moved?.find((entry) => entry.id === token.id && entry.to.x === token.position.x && entry.to.y === token.position.y);
      // A creature a spell took off the map comes back, or one it let go of goes again.
      const [away, wasAway] = [token.metadata?.vanished as { visible?: boolean } | undefined, was.spells?.vanished];
      const seen = !!away === !!wasAway ? {} : { visible: wasAway ? false : away?.visible !== false };
      return { ...token, ...seen, ...(step ? { position: { ...token.position, ...step.from } } : {}), ...size, hp: was.hp as typeof token.hp, conditions: was.conditions as string[], metadata };
    });
    return tx.map.update({ where: { id: snapshot.mapId }, data: { tokens: toJson(list) } });
  });
  const characters = [];
  for (const character of snapshot.characters) {
    const updated = await prisma.character
      .update({ where: { id: character.id }, data: { data: toJson(character.data) } })
      .catch(() => null);
    if (updated) characters.push(updated);
  }
  // The fight's state goes back only while that fight goes on: an undo after it ended does not start it again.
  if (getState(campaignId).active && snapshot.combat.active) {
    const back = undoneCombat(getState(campaignId), snapshot, turnSerial(campaignId));
    const created = new Set(snapshot.created ?? []);
    setState(campaignId, (created.size > 0 ? withoutCombatants(back, (entry) => created.has(entry.tokenId)) : null) ?? back);
  }
  return { map, characters };
}

/** A mark as the same mark, whatever turns it has counted down since. */
const markKey = (mark: WeaponMark): string => JSON.stringify({ ...mark, turnEndsLeft: 0 });

/**
 * The combat state with an action taken back. On the turn it was taken on, the state from before it. Once the
 * turn has passed: the state as it is now, less the marks, spell areas, spent reactions and Dodges the action
 * added, with the marks and areas it ended put back.
 */
export function undoneCombat(now: CombatState, snapshot: Pick<CombatSnapshot, 'combat' | 'after'>, serialNow: number): CombatState {
  const { combat: before, after } = snapshot;
  if (!after || after.serial === serialNow) return before;
  const beforeMarks = new Set(before.marks.map(markKey));
  const afterMarks = new Set(after.combat.marks.map(markKey));
  const added = new Set([...afterMarks].filter((key) => !beforeMarks.has(key)));
  const ended = before.marks.filter((mark) => !afterMarks.has(markKey(mark)));
  const kept = now.marks.filter((mark) => !added.has(markKey(mark)));
  const keptKeys = new Set(kept.map(markKey));
  const beforeZones = new Set((before.zones ?? []).map((zone) => zone.id));
  const afterZones = new Set((after.combat.zones ?? []).map((zone) => zone.id));
  const nowZones = (now.zones ?? []).filter((zone) => beforeZones.has(zone.id) || !afterZones.has(zone.id));
  const spentBy = (list: (state: CombatState) => string[]) => new Set(list(after.combat).filter((id) => !list(before).includes(id)));
  const reactions = spentBy((state) => state.reactionsSpent);
  const dodges = spentBy((state) => state.dodging);
  return {
    ...now,
    marks: [...kept, ...ended.filter((mark) => !keptKeys.has(markKey(mark)))],
    zones: [...nowZones, ...(before.zones ?? []).filter((zone) => !afterZones.has(zone.id) && !nowZones.some((kept) => kept.id === zone.id))],
    reactionsSpent: now.reactionsSpent.filter((id) => !reactions.has(id)),
    dodging: now.dodging.filter((id) => !dodges.has(id)),
  };
}
