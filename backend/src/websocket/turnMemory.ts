// ============================================
// What combat remembers of a turn beside the combat state
//
// Who has used what "once a turn" allows once, the extra attacks a turn has
// left, the attacks readied. The maps are the combat handlers'
// (handlers/combat.ts); their shapes are here, so that they are kept with the
// fight across a restart of the server (fightStore.ts). A record of a turn
// names the turn by its number (turnSerial) and means nothing once it has
// passed, so only the current turn's is kept.
// ============================================

import { z } from 'zod';
import { DAMAGE_TYPES, type DamageType } from '../rules/dnd/damage';
import { keepInFight } from './fightStore';
import { turnSerial } from './initiativeState';

/** The creatures that have used a feature on a turn. */
export interface TurnTokens {
  turn: string;
  tokens: Set<string>;
}

/** What each attacker has done this turn that a weapon's extra attack follows from. */
export interface TurnAttacks {
  turn: string;
  /** Hits with a weapon whose Cleave mastery the attacker uses. */
  cleaveHits: Array<{ attackerId: string; targetId: string }>;
  /** The Light weapons each attacker has attacked with, and whether one has Nick. */
  lightWeapons: Map<string, Array<{ name: string; nick: boolean }>>;
  cleaved: Set<string>;
  lightExtra: Set<string>;
  /** The Unarmed Strikes each Monk has left from Flurry of Blows this turn. */
  flurry: Map<string, number>;
}

/** What a turn remembers for a Hunter: the attacks made on it, and the once-per-turn features used. */
export interface HunterTurn {
  turn: string;
  /** Each attack made this turn, and the weapon it was made with (null for a spell or an Unarmed Strike). */
  attacked: Array<{ attackerId: string; targetId: string; weapon: string | null }>;
  /** Each attack roll that hit this turn: Multiattack Defense answers the attacker's others. */
  hits: Array<{ attackerId: string; targetId: string }>;
  colossus: Set<string>;
  hordeBroken: Set<string>;
  superiorPrey: Set<string>;
  /** Superior Hunter's Defense: the damage types each Hunter resists until the turn ends. */
  resisting: Map<string, DamageType[]>;
}

/** The attack a creature has readied: which of its actions, against whom, and for what trigger. */
export interface ReadiedAttack {
  targetId: string;
  action: number;
  name: string;
  trigger: string;
}

const id = z.string();
const ids = z.set(id);
const pair = z.object({ attackerId: id, targetId: id });

interface TurnMemory {
  /** The features a creature uses once a turn, by name: TurnTokens each. */
  tokens: Record<string, Map<string, TurnTokens>>;
  warlockTurnUses: Map<string, { turn: string; used: Set<string> }>;
  turnAttacks: Map<string, TurnAttacks>;
  hunterTurns: Map<string, HunterTurn>;
  zoneSaves: Map<string, { turn: string; zones: Map<string, Set<string>> }>;
  readiedAttacks: Map<string, Map<string, ReadiedAttack>>;
  actionSurges: Map<string, { tokenId: string; round: number }>;
  peerlessAims: Map<string, Set<string>>;
  endedSpells: Map<string, Array<{ spell: string; targetIds: string[] }>>;
}

/** Keep the combat handlers' maps with the fight. */
export function keepTurnMemory(memory: TurnMemory): void {
  const current = { current: (campaignId: string, value: { turn: string }) => value.turn === `${turnSerial(campaignId)}` };
  const turn = z.string();
  for (const [name, map] of Object.entries(memory.tokens)) keepInFight(name, map, z.object({ turn, tokens: ids }), current);
  keepInFight('warlockTurnUses', memory.warlockTurnUses, z.object({ turn, used: ids }), current);
  keepInFight(
    'turnAttacks',
    memory.turnAttacks,
    z.object({
      turn,
      cleaveHits: z.array(pair),
      lightWeapons: z.map(id, z.array(z.object({ name: z.string(), nick: z.boolean() }))),
      cleaved: ids,
      lightExtra: ids,
      flurry: z.map(id, z.number()),
    }),
    current
  );
  keepInFight(
    'hunterTurns',
    memory.hunterTurns,
    z.object({
      turn,
      attacked: z.array(pair.extend({ weapon: z.string().nullable() })),
      hits: z.array(pair),
      colossus: ids,
      hordeBroken: ids,
      superiorPrey: ids,
      resisting: z.map(id, z.array(z.enum(DAMAGE_TYPES))),
    }),
    current
  );
  keepInFight('zoneSaves', memory.zoneSaves, z.object({ turn, zones: z.map(id, ids) }), current);
  keepInFight(
    'readiedAttacks',
    memory.readiedAttacks,
    z.map(id, z.object({ targetId: id, action: z.number().int(), name: z.string(), trigger: z.string() }))
  );
  keepInFight('actionSurges', memory.actionSurges, z.object({ tokenId: id, round: z.number() }));
  keepInFight('peerlessAims', memory.peerlessAims, ids);
  keepInFight('endedSpells', memory.endedSpells, z.array(z.object({ spell: z.string(), targetIds: z.array(id) })));
}
