// ============================================
// The shape of a combat state read back from the database (fightStore.ts)
//
// What was stored by an older server may lack fields added since, so whatever
// can be missing has a default. The checks at the end make the compiler
// refuse a field added to the state and forgotten here, which would be
// dropped at the next restart.
// ============================================

import { z } from 'zod';
import type { CombatantEntry, CombatState, OpportunityOffer, SpellZone, TurnState, WeaponMark } from './initiativeState';

const id = z.string();
const cell = z.object({ x: z.number(), y: z.number() });
const save = z.object({ ability: z.string(), dc: z.number() });

const combatant = z.object({
  tokenId: id,
  mapId: id,
  name: z.string(),
  imageUrl: z.string(),
  initiative: z.number().nullable(),
  hp: z.object({ current: z.number(), max: z.number(), temp: z.number() }).nullable().catch(null),
  type: z.enum(['player', 'npc', 'object']),
  disposition: z.enum(['friendly', 'neutral', 'hostile']).nullable(),
});

const turn = z.object({
  movementSpent: z.number().default(0),
  dashes: z.number().default(0),
  action: z.string().nullable().default(null),
  bonusAction: z.boolean().default(false),
  attacks: z.number().default(0),
  disengaged: z.boolean().optional(),
  steadyAim: z.enum(['ready', 'used']).optional(),
  deathSaved: z.literal(true).optional(),
  halfMoves: z.number().optional(),
  hasted: z.enum(['attack', 'hide', 'used']).optional(),
  slip: z.number().optional(),
  slotCasts: z.array(id).optional(),
});

const offer = z.object({ attackerId: id, targetId: id, from: cell, reason: z.literal('Retaliation').optional() });

const mark = z.object({
  kind: z.enum([
    'sap', 'slow', 'vex', 'rage', 'help', 'ready', 'condition', 'recharge', 'legendary', 'concentration', 'reckless',
    'hamstring', 'stunning', 'studied', 'addle', 'innate', 'shield', 'spell', 'rider', 'feature',
  ]),
  attackerId: id,
  targetId: id,
  turnEndsLeft: z.number(),
  condition: z.string().optional(),
  ends: z.enum(['start', 'end', 'save', 'spell']).optional(),
  save: save.optional(),
  spell: z
    .object({
      casterId: id,
      mapId: id,
      concentration: z.boolean(),
      onDamage: z.enum(['end', 'save', 'advantage']).optional(),
      then: z.string().optional(),
    })
    .optional(),
  action: z.string().optional(),
  detail: z.string().optional(),
  amount: z.number().optional(),
});

const zone = z.object({
  id,
  spell: z.string(),
  casterId: id,
  mapId: id,
  shape: z.enum(['sphere', 'cube', 'cylinder', 'emanation', 'wall']),
  sizeFeet: z.number(),
  center: cell.nullable(),
  save: save.nullable(),
  slotLevel: z.number(),
  spared: z.array(id).default([]),
  concentration: z.boolean(),
  endsRound: z.number().optional(),
  damageType: z.string().optional(),
  cells: z.array(cell).optional(),
  hot: z.array(cell).optional(),
  difficult: z.number().optional(),
  halvesSpeed: z.literal(true).optional(),
  blocks: z.literal(true).optional(),
});

const state = z.object({
  active: z.boolean(),
  round: z.number().int().min(0),
  currentTokenId: id.nullable(),
  combatants: z.array(combatant),
  turn: turn.nullable().default(null),
  reactionsSpent: z.array(id).default([]),
  dodging: z.array(id).default([]),
  opportunities: z.array(offer).default([]),
  marks: z.array(mark).default([]),
  zones: z.array(zone).default([]),
  skipped: z.array(id).optional(),
  held: z.object({ tokenId: id, round: z.number(), turn }).optional(),
});

export const CombatStateSchema: z.ZodType<CombatState> = state;

/** Every field of `T`, which `S` has to have too. */
type Whole<T, S extends Record<keyof T, unknown>> = S;
type Fields<S extends z.ZodType> = Required<z.infer<S>>;
/** Fails to compile when the state gains a field that is not read back. */
export type EveryFieldIsRead = [
  Whole<CombatState, Fields<typeof state>>,
  Whole<CombatantEntry, Fields<typeof combatant>>,
  Whole<TurnState, Fields<typeof turn>>,
  Whole<OpportunityOffer, Fields<typeof offer>>,
  Whole<WeaponMark, Fields<typeof mark>>,
  Whole<SpellZone, Fields<typeof zone>>,
  Whole<Record<WeaponMark['kind'], true>, Record<z.infer<typeof mark>['kind'], true>>,
];
