// ============================================
// Keeping the fight under way across a restart of the server
//
// A fight lives in memory, in maps keyed by campaign: the combat state, what
// each creature has used this turn, the attacks readied. Each such map is
// registered here with `keepInFight` and the shape of its values. After a
// change (`touchFight`) the campaign's values are written to the database as
// one JSON document, and the first use of the campaign after a start
// (`ensureFight`) reads it back.
//
// Writing never holds up a turn. A change only marks the campaign; the write
// starts a moment later and takes everything changed until then. One write
// runs at a time for a campaign, so an older state never lands on a newer one,
// and changes made during a write are taken by one more after it. A write that
// fails is tried again.
//
// Without `keepFightsIn` (most tests) nothing is written or read.
// ============================================

import { z } from 'zod';
import logger from '../utils/logger';

/**
 * The shape of the stored document. A field added with a default, or a part
 * that may be missing, needs no new number. Raise it when an older document
 * would be misread, with a step in UPGRADES if it can be brought up to date.
 */
export const FIGHT_VERSION = 1;

/** By version: how a document of that version becomes one of the next. A version with no step is dropped. */
const UPGRADES: Readonly<Record<number, (state: unknown) => unknown>> = {};

/** Where fights are kept (fightRows.ts keeps them in the database). */
export interface FightRows {
  read(campaignId: string): Promise<{ version: number; state: unknown } | null>;
  /** Answers false when the campaign is gone, and there is nothing to keep the fight for. */
  write(campaignId: string, version: number, state: string): Promise<boolean>;
  remove(campaignId: string): Promise<void>;
}

export interface FightStoreHooks {
  /** After a kept fight is back in memory, before anyone is shown it. */
  restored?(campaignId: string): Promise<void>;
  /** After a kept fight could not be read and was dropped. */
  dropped?(campaignId: string): Promise<void>;
}

interface Part {
  map: Map<string, unknown>;
  schema: z.ZodType;
  /** Whether a value is worth writing (a turn's record, once the turn has passed, is not). */
  current: (campaignId: string, value: unknown) => boolean;
  /** Stays in memory when the fight is forgotten. */
  outlives: boolean;
}

/** The part without which there is no fight to keep. */
const COMBAT = 'combat';
const parts = new Map<string, Part>();

/** Have a map keyed by campaign written with the campaign's fight, and read back after a restart. */
export function keepInFight<T>(
  name: string,
  map: Map<string, T>,
  schema: z.ZodType<T>,
  options: { current?: (campaignId: string, value: T) => boolean; outlives?: boolean } = {}
): void {
  parts.set(name, {
    map: map as Map<string, unknown>,
    schema,
    current: (options.current ?? (() => true)) as Part['current'],
    outlives: options.outlives ?? false,
  });
}

interface Slot {
  loading: Promise<void> | null;
  loaded: boolean;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  writing: Promise<void> | null;
  /** What the row holds: its text, null for no row, undefined when not known. */
  stored: string | null | undefined;
  failures: number;
}

let rows: FightRows | null = null;
let hooks: FightStoreHooks = {};
const slots = new Map<string, Slot>();

/** How long after a change its write starts: enough to take in the other changes of the same step. */
const WRITE_AFTER_MS = 15;
const RETRY_MAX_MS = 30_000;

/** Keep fights in `where` from now on; null stops. What was waiting to be written is forgotten. */
export function keepFightsIn(where: FightRows | null, withHooks: FightStoreHooks = {}): void {
  forgetSlots();
  rows = where;
  hooks = withHooks;
}

function slotOf(campaignId: string): Slot {
  let slot = slots.get(campaignId);
  if (!slot) {
    slot = { loading: null, loaded: false, dirty: false, timer: null, writing: null, stored: undefined, failures: 0 };
    slots.set(campaignId, slot);
  }
  return slot;
}

// ---- Writing ----

/** A Set and a Map as JSON holds them. */
const pack = (_key: string, value: unknown): unknown =>
  value instanceof Set ? { $set: [...value] } : value instanceof Map ? { $map: [...value] } : value;

function unpack(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unpack);
  if (value === null || typeof value !== 'object') return value;
  const { $set, $map } = value as { $set?: unknown; $map?: unknown };
  if (Array.isArray($set)) return new Set($set.map(unpack));
  if (Array.isArray($map) && $map.every((pair) => Array.isArray(pair) && pair.length === 2)) {
    return new Map($map.map((pair) => [unpack(pair[0]), unpack(pair[1])] as [unknown, unknown]));
  }
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, unpack(inner)]));
}

/** Everything kept of a campaign's fight as JSON, or null with nobody in the initiative order. */
function documentOf(campaignId: string): string | null {
  const combat = parts.get(COMBAT)?.map.get(campaignId) as { combatants?: unknown[] } | undefined;
  if (!combat?.combatants?.length) return null;
  const document: Record<string, unknown> = {};
  for (const [name, part] of parts) {
    const value = part.map.get(campaignId);
    if (value !== undefined && part.current(campaignId, value)) document[name] = value;
  }
  return JSON.stringify(document, pack);
}

/** Something of the campaign's fight has changed: write it soon. */
export function touchFight(campaignId: string): void {
  if (!rows) return;
  const slot = slotOf(campaignId);
  // Memory was changed before the kept fight was read: what is in memory is the newer.
  slot.loaded = true;
  slot.dirty = true;
  schedule(campaignId, slot, WRITE_AFTER_MS);
}

/**
 * The same for a change beside the combat state (a turn's record, an open
 * question), and at the end of each action: never takes an unread fight as
 * changed, so it cannot write over one.
 */
export function noteFight(campaignId: string): void {
  if (rows && slots.get(campaignId)?.loaded) touchFight(campaignId);
}

function schedule(campaignId: string, slot: Slot, after: number): void {
  if (slot.timer || slot.writing) return;
  slot.timer = setTimeout(() => {
    slot.timer = null;
    void writeNow(campaignId, slot);
  }, after);
}

/** Write the campaign's fight as it is now; the write already running, when there is one. */
function writeNow(campaignId: string, slot: Slot): Promise<void> {
  if (slot.writing) return slot.writing;
  slot.writing = write(campaignId, slot).finally(() => {
    slot.writing = null;
    if (slots.get(campaignId) !== slot) return;
    if (slot.dirty) {
      schedule(campaignId, slot, slot.failures > 0 ? Math.min(RETRY_MAX_MS, 250 * 2 ** slot.failures) : WRITE_AFTER_MS);
    }
  });
  return slot.writing;
}

async function write(campaignId: string, slot: Slot): Promise<void> {
  const to = rows;
  if (!to || !slot.dirty) return;
  slot.dirty = false;
  try {
    const document = documentOf(campaignId);
    if (document === slot.stored) return;
    if (document === null) await to.remove(campaignId);
    else if (!(await to.write(campaignId, FIGHT_VERSION, document))) {
      slot.stored = null;
      return;
    }
    slot.stored = document;
    slot.failures = 0;
  } catch (error) {
    // What the row holds now is not known, and the change is still to be written.
    slot.stored = undefined;
    slot.dirty = true;
    slot.failures += 1;
    if (slot.failures === 1) logger.error('A fight could not be saved; it is tried again', { err: error, campaignId });
  }
}

/** Write every fight that has changes waiting, as before a shutdown. One that cannot be written is logged and left. */
export async function flushFights(): Promise<void> {
  await Promise.all(
    [...slots].map(async ([campaignId, slot]) => {
      if (slot.writing) await slot.writing;
      if (slot.timer) clearTimeout(slot.timer);
      slot.timer = null;
      if (slot.dirty) await writeNow(campaignId, slot);
    })
  );
}

/** The writes running now have ended; none is started. */
export async function fightWritesSettled(): Promise<void> {
  await Promise.all([...slots.values()].map((slot) => slot.writing));
}

// ---- Reading ----

/**
 * Have the campaign's fight in memory: the first call after a start reads the
 * kept one. Awaited before a member joins the campaign and before a route
 * reads or changes the order. Rejects when the database cannot be read, and
 * the next call tries again.
 */
export async function ensureFight(campaignId: string): Promise<void> {
  if (!rows) return;
  const slot = slotOf(campaignId);
  // One being read is waited for to the end, with what its restoring settles.
  if (fightInMemory(campaignId)) return;
  slot.loading ??= load(campaignId, slot).finally(() => {
    slot.loading = null;
  });
  await slot.loading;
}

/** Whether the campaign's fight is in memory, with nothing left to read. */
export function fightInMemory(campaignId: string): boolean {
  const slot = slots.get(campaignId);
  return !rows || (slot?.loaded === true && !slot.loading);
}

async function load(campaignId: string, slot: Slot): Promise<void> {
  const row = await rows!.read(campaignId);
  // Changed, or forgotten, while it was read.
  if (slot.loaded || slots.get(campaignId) !== slot) return;
  slot.loaded = true;
  if (!row) {
    slot.stored = null;
    return;
  }
  const values = readDocument(campaignId, row);
  if (!values) {
    await rows?.remove(campaignId).catch((error: unknown) => logger.warn('A dropped fight stays in the database', { err: error, campaignId }));
    slot.stored = undefined;
    await runHook('dropped', campaignId);
    return;
  }
  for (const [name, value] of values) parts.get(name)!.map.set(campaignId, value);
  logger.info('A fight goes on after a restart', { campaignId });
  await runHook('restored', campaignId);
}

async function runHook(name: 'restored' | 'dropped', campaignId: string): Promise<void> {
  try {
    await hooks[name]?.(campaignId);
  } catch (error) {
    logger.error(`A fight ${name} after a restart could not be settled`, { err: error, campaignId });
  }
}

/** The parts of a stored document, checked; null when it holds no fight that can be read. */
function readDocument(campaignId: string, row: { version: number; state: unknown }): Map<string, unknown> | null {
  let state = row.state;
  for (let version = row.version; version !== FIGHT_VERSION; version += 1) {
    const upgrade = version < FIGHT_VERSION ? UPGRADES[version] : undefined;
    if (!upgrade) {
      logger.warn('A fight kept by another version of the server cannot be read and is dropped', { campaignId, version: row.version });
      return null;
    }
    state = upgrade(state);
  }
  if (state === null || typeof state !== 'object' || Array.isArray(state)) {
    logger.warn('A kept fight cannot be read and is dropped', { campaignId });
    return null;
  }
  const values = new Map<string, unknown>();
  for (const [name, part] of parts) {
    const stored = (state as Record<string, unknown>)[name];
    if (stored === undefined) continue;
    const parsed = part.schema.safeParse(unpack(stored));
    if (parsed.success) values.set(name, parsed.data);
    else {
      const where = parsed.error.issues[0];
      logger.warn(`A kept fight's ${name} cannot be read and is dropped`, { campaignId, at: where?.path.join('.'), why: where?.message });
    }
  }
  if (values.has(COMBAT)) return values;
  if (!(COMBAT in state)) logger.warn('A kept fight has no combat in it and is dropped', { campaignId });
  return null;
}

// ---- Forgetting ----

/** The fight is over: what its turns had used goes with it, and the kept row. */
export function forgetFight(campaignId: string): void {
  for (const part of parts.values()) if (!part.outlives) part.map.delete(campaignId);
  touchFight(campaignId);
}

/** Forget every fight in memory without touching the database, which is another one now (a restore). */
export function forgetEveryFight(): void {
  for (const part of parts.values()) if (!part.outlives) part.map.clear();
  forgetSlots();
}

function forgetSlots(): void {
  for (const slot of slots.values()) if (slot.timer) clearTimeout(slot.timer);
  slots.clear();
}
