/**
 * Initiative State Manager
 * The combat state of each campaign, in memory.
 *
 * Every read is of the copy in memory, so a turn never waits on the database.
 * Each change is written behind it (fightStore.ts), and the first use after a
 * restart reads it back (`ensureFight`), so a fight goes on where it was. The
 * initiative *values* are also on the tokens (`token.initiative` in
 * Map.tokens).
 */

import { z } from 'zod';
import { forgetEveryFight, forgetFight, keepInFight, noteFight, touchFight } from './fightStore';
import { CombatStateSchema } from './fightSchema';

export interface CombatantEntry {
  tokenId: string;
  /** The map the token is on, so a send can look the token up as it is now. */
  mapId: string;
  name: string;
  imageUrl: string;
  initiative: number | null;
  hp: { current: number; max: number; temp: number } | null;
  type: 'player' | 'npc' | 'object';
  disposition: 'friendly' | 'neutral' | 'hostile' | null;
}

/**
 * What the acting combatant has spent of its turn, by the D&D rules: its
 * movement, its action and its bonus action. The server keeps the count and
 * does not enforce it; the table sees what is left.
 */
export interface TurnState {
  /** Feet of movement spent this turn. */
  movementSpent: number;
  /** Times it has taken the Dash action this turn; each adds its speed to its movement. */
  dashes: number;
  /** The action taken this turn, by name, or null while it still has one. */
  action: string | null;
  /** Whether the bonus action is spent. */
  bonusAction: boolean;
  /** Attacks made with the Attack action this turn. Extra Attack lets a character make more than one. */
  attacks: number;
  /** Disengaged with a Bonus Action (Cunning Action, Patient Defense, Step of the Wind): its movement provokes no Opportunity Attacks. */
  disengaged?: boolean;
  /**
   * A Rogue's Steady Aim, taken this turn: its Speed is 0 until the turn
   * ends, and its next attack roll this turn has Advantage (`ready`, then
   * `used` once that roll is made).
   */
  steadyAim?: 'ready' | 'used';
  /** The death save of this turn is rolled: a character makes one, at the start of its turn. */
  deathSaved?: true;
  /** Moves of half its Speed a feature gave it this turn (Tactical Shift, Withdraw), over its movement. */
  halfMoves?: number;
  /** Feet of movement still to make this turn that provoke no Opportunity Attacks. */
  slip?: number;
  /** Haste's additional action: the attack or the Hide it was taken for, still to make, or `used`. */
  hasted?: 'attack' | 'hide' | 'used';
  /** The creatures that have cast a spell with a spell slot on this turn, whoever's it is (handlers/slotCasts.ts). The server's to keep. */
  slotCasts?: string[];
}

export interface CombatState {
  active: boolean;
  round: number;
  /** tokenId of the currently-acting combatant, null if combat not started */
  currentTokenId: string | null;
  /** Ordered list of combatants (descending by initiative) */
  combatants: CombatantEntry[];
  /** The acting combatant's turn so far; null when nobody is acting. */
  turn: TurnState | null;
  /** tokenIds whose reaction is spent. A combatant's comes back at the start of its turn. */
  reactionsSpent: string[];
  /**
   * tokenIds that took the Dodge action on their last turn: attack rolls
   * against one have Disadvantage and it makes Dexterity saving throws with
   * Advantage, until its next turn starts.
   */
  dodging: string[];
  /**
   * The Opportunity Attacks the acting combatant's movement has offered this
   * turn: who may attack whom, and where the target stood when it left the
   * attacker's reach, which is where the attack finds it. Gone when the
   * attack is made, the attacker's reaction is otherwise spent, or the turn
   * passes.
   */
  opportunities: OpportunityOffer[];
  /** What a weapon's mastery left on a creature: Sap, Slow or Vex, until it is used or runs out. */
  marks: WeaponMark[];
  /** The areas spells left on the map (Spirit Guardians, Moonbeam, Web…; rules/dnd/spellZones.ts), until they end. */
  zones: SpellZone[];
  /** The dead creatures (tokenIds) whose turns were passed over just before this one; sent to the DM alone, who can give one its turn. */
  skipped?: string[];
}

/** What of the state the server keeps to itself: no client is sent it, and the page's own type has none of it. */
export interface CombatState {
  /** While a skipped creature has its turn after all: the turn that was interrupted for it, which goes on afterwards. */
  held?: HeldTurn;
}

export interface HeldTurn {
  tokenId: string;
  round: number;
  turn: TurnState;
}

/**
 * An area a spell left on a map, whose effect falls on a creature that enters it or starts or ends its turn there
 * (rules/dnd/spellZones.ts). `center` is the square it was aimed at, or null for an Emanation round its caster.
 * `save` is what a creature rolls against it, null when it has none (Spike Growth, Silence). `spared`: the creatures
 * its caster chose to be unaffected (Spirit Guardians). `endsRound`: the round it ends in, as its caster's turn
 * starts, for a spell the server times (Grease); one with Concentration ends with it. A wall (`shape: 'wall'`) is
 * the squares in `cells`, its line's first square or its ring's centre in `center`.
 */
export interface SpellZone {
  id: string;
  spell: string;
  casterId: string;
  mapId: string;
  shape: 'sphere' | 'cube' | 'cylinder' | 'emanation' | 'wall';
  sizeFeet: number;
  center: { x: number; y: number } | null;
  save: { ability: string; dc: number } | null;
  slotLevel: number;
  spared: string[];
  concentration: boolean;
  endsRound?: number;
  /** A damage type its caster chose in place of the spell's first (Spirit Guardians' Necrotic). */
  damageType?: string;
  /** A wall's squares (Wall of Fire, Blade Barrier, Wall of Force…). A player is sent these of any area partly under fog: the squares they know. */
  cells?: Array<{ x: number; y: number }>;
  /** The squares within 10 feet of Wall of Fire's burning side. */
  hot?: Array<{ x: number; y: number }>;
  /**
   * Movement in it, for the reach the table is shown (movement is counted, not enforced): each foot into a square of
   * it costs `difficult` feet more (1 for Difficult Terrain), double for a creature whose Speed it halves
   * (`halvesSpeed`, Spirit Guardians: not its caster nor the creatures spared), and nobody moves through a square of a
   * wall that `blocks` (Wall of Force, Stone, Ice).
   */
  difficult?: number;
  halvesSpeed?: true;
  blocks?: true;
}

/**
 * A lasting weapon mastery. Sap: the target's next attack roll has
 * Disadvantage, until the attacker's next turn starts. Slow: the target's
 * Speed is 10 feet less, until the attacker's next turn starts. Vex: the
 * attacker's next attack roll against the target has Advantage, until the end
 * of the attacker's next turn (`turnEndsLeft` counts the attacker's turns
 * still to end before it goes). Rage: the barbarian (attacker and target
 * both) is raging until the end of its next turn, kept going by each attack
 * it makes on its turn. Help: the next attack roll an ally of the helper
 * (`attackerId`) makes against the target has Advantage, until the helper's
 * next turn starts. Ready: the attacker has readied an attack against the
 * target, to be made with its reaction when the trigger comes, until its next
 * turn starts. Condition: a condition an action gave the target lasts until
 * the start, or the end, of the `attackerId` creature's next turn; the server
 * takes it off the token then. Recharge: the creature (both ids) has spent
 * the action `action`, until a d6 at the start of one of its turns rolls high
 * enough. Legendary: one Legendary Action the creature (both ids) has taken
 * this round; all of them go at the start of its turn. Concentration: the
 * caster (both ids) concentrates on the spell `action`, until it ends it, casts
 * another, fails a save when damaged or drops to 0 Hit Points. Reckless: the
 * Barbarian (both ids) attacks recklessly, until the start of its next turn.
 * Hamstring: the Barbarian's Hamstring Blow takes 15 feet
 * off the target's Speed until the start of the Barbarian's next turn.
 * Stunning: a target that saved against the Monk's Stunning Strike has its
 * Speed halved until the start of the Monk's next turn, and the next attack
 * roll against it has Advantage (`action: 'used'` once that roll is made).
 * Studied: a Fighter's Studied Attacks, after its attack roll missed the
 * target: its next attack roll against it has Advantage, until the end of the
 * Fighter's next turn.
 * Addle: Open Hand Technique keeps the creature (both ids) from Opportunity
 * Attacks until the start of its next turn.
 * Innate: the Sorcerer (both ids) has its Innate Sorcery active for a minute,
 * counted as ten of its own turns ending.
 * Shield: the caster of the Shield spell (both ids) has +5 to its Armor Class
 * until the start of its next turn.
 * Spell: a spell (`action`, its name) the `attackerId` creature cast changes the
 * target's numbers (Bless, Bane, Shield of Faith, Haste, Slow, Guidance with
 * its skill in `detail`, Resistance with its damage type, Heroism with its
 * Temporary Hit Points in `amount`, Blur, Faerie Fire; spellEffects.ts), until
 * the caster's concentration on it ends; Slow's `save` is repeated at the end
 * of each of the target's turns.
 * Rider: what a spell's hit or failed save leaves for a turn (`action`, the
 * spell: Guiding Bolt, Chill Touch, Vicious Mockery, Command with its word in
 * `detail`, Acid Arrow with its d4s in `amount`), until so many of the
 * `attackerId` creature's turns have ended (handlers/spellAftermath.ts).
 * Feature: what a class feature named in `action` leaves until the start of
 * the `attackerId` creature's next turn (Staggering Blow, Sundering Blow,
 * Smite of Protection; handlers/martialFeatures.ts).
 */
export interface WeaponMark {
  kind: 'sap' | 'slow' | 'vex' | 'rage' | 'help' | 'ready' | 'condition' | 'recharge' | 'legendary' | 'concentration' | 'reckless' | 'hamstring' | 'stunning' | 'studied' | 'addle' | 'innate' | 'shield' | 'spell' | 'rider' | 'feature';
  attackerId: string;
  targetId: string;
  turnEndsLeft: number;
  /**
   * For a `condition` mark: the condition, and whether it ends as that turn starts or ends, on a repeated save, or
   * when the spell that gave it ends (`spell`).
   */
  condition?: string;
  ends?: 'start' | 'end' | 'save' | 'spell';
  /** For `ends: 'save'`: the save the target repeats at the end of each of its turns (and a spell's save on damage). */
  save?: { ability: string; dc: number };
  /**
   * For a `condition` mark a spell gave (its name in `action`): the caster, the map the target is on, whether it
   * ends with the caster's concentration, what damage does to it (`end`s it, or the target saves again, with
   * Advantage for `advantage`), and the condition a failed repeated save gives in its place (Sleep).
   */
  spell?: { casterId: string; mapId: string; concentration: boolean; onDamage?: 'end' | 'save' | 'advantage'; then?: string };
  /** For a `recharge` mark: the action spent, until a d6 at the start of the creature's turn gives it back. */
  action?: string;
  /** For a `spell` mark: what its caster chose (Guidance's skill, Resistance's damage type). */
  detail?: string;
  /** For a `spell` mark: a number it keeps (Heroism's Temporary Hit Points). */
  amount?: number;
}

/** The combat state as a member is sent it: an offered attack without where its target stood. */
export type SentCombatState = Omit<CombatState, 'opportunities' | 'held' | 'turn'> & {
  turn: Omit<TurnState, 'slotCasts'> | null;
  opportunities: Array<Pick<OpportunityOffer, 'attackerId' | 'targetId' | 'reason'>>;
};

export interface OpportunityOffer {
  attackerId: string;
  targetId: string;
  from: { x: number; y: number };
  /** Set when it is not an Opportunity Attack: a Berserker's Retaliation against the creature that damaged it, whoever's turn it is. */
  reason?: 'Retaliation';
}

/** Whether a fight is under way with a combatant acting. */
export function someoneActing(state: CombatState): boolean {
  return state.active && state.currentTokenId !== null;
}

/** A turn with nothing spent. */
export function freshTurn(): TurnState {
  return { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 };
}

/** The marks that last until a number of their maker's turns have ended. */
const countsEnds = (mark: WeaponMark) => mark.kind === 'vex' || mark.kind === 'rage' || mark.kind === 'studied' || mark.kind === 'innate' || mark.kind === 'rider' || (mark.kind === 'condition' && mark.ends === 'end');

/** The acting combatant's turn ends: one turn less for the marks it made that count its turns. */
function countTurnEnd(state: CombatState): void {
  const ending = state.currentTokenId;
  state.marks = state.marks
    .map((mark) => (countsEnds(mark) && mark.attackerId === ending ? { ...mark, turnEndsLeft: mark.turnEndsLeft - 1 } : mark))
    .filter((mark) => mark.turnEndsLeft > 0);
}

/** The zones of the combatant whose turn starts that the server times (Grease) and whose last round is over end. */
export function endTimedZones(state: CombatState, tokenId: string): boolean {
  const kept = (state.zones ?? []).filter((zone) => !(zone.casterId === tokenId && zone.endsRound !== undefined && state.round >= zone.endsRound));
  if (kept.length === (state.zones ?? []).length) return false;
  state.zones = kept;
  return true;
}

/**
 * Pass the turn on as `advanceTurn` does, past the creatures `dead` names. A
 * dead creature's turn still starts and ends as the rules count turns: what
 * lasts until its next turn, or a number of rounds from its turn, ends as it
 * would have. It does nothing itself: no save repeated, no recharge rolled.
 * With nobody left alive in the order nobody is passed over. A turn that was
 * interrupted to give a skipped creature its own goes on instead.
 */
export function passTurnOn(state: CombatState, dead: ReadonlySet<string>): { resumed: boolean } {
  const held = state.held;
  state.held = undefined;
  state.skipped = [];
  if (held && held.tokenId !== state.currentTokenId && state.combatants.some((c) => c.tokenId === held.tokenId)) {
    countTurnEnd(state);
    state.currentTokenId = held.tokenId;
    state.round = held.round;
    state.turn = held.turn;
    state.opportunities = [];
    return { resumed: true };
  }
  advanceTurn(state);
  if (state.combatants.every((c) => dead.has(c.tokenId))) return { resumed: false };
  while (state.currentTokenId && dead.has(state.currentTokenId)) {
    state.skipped.push(state.currentTokenId);
    endTimedZones(state, state.currentTokenId);
    advanceTurn(state);
  }
  return { resumed: false };
}

/** Give a creature that was just passed over its turn; the turn under way waits for it. False when it was not. */
export function stepBackTo(state: CombatState, tokenId: string): boolean {
  if (!state.skipped?.includes(tokenId) || !state.currentTokenId || !state.turn) return false;
  // Below the acting combatant in the order, it was skipped before the round turned.
  const place = (id: string | null) => state.combatants.findIndex((c) => c.tokenId === id);
  const round = place(tokenId) > place(state.currentTokenId) ? state.round - 1 : state.round;
  state.held = { tokenId: state.currentTokenId, round: state.round, turn: state.turn };
  state.skipped = [];
  state.currentTokenId = tokenId;
  state.round = round;
  state.turn = freshTurn();
  state.opportunities = [];
  return true;
}

/**
 * Pass the turn to the next combatant in the order, into a new round after
 * the last. The one whose turn begins has a fresh turn and its reaction
 * back. Changes `state`; the caller stores it.
 */
export function advanceTurn(state: CombatState): void {
  // The turn that ends counts down a Vex its combatant made.
  countTurnEnd(state);
  const nextIndex = state.combatants.findIndex((c) => c.tokenId === state.currentTokenId) + 1;
  if (nextIndex >= state.combatants.length) {
    state.round += 1;
    state.currentTokenId = state.combatants[0].tokenId;
  } else {
    state.currentTokenId = state.combatants[nextIndex].tokenId;
  }
  state.turn = freshTurn();
  state.reactionsSpent = state.reactionsSpent.filter((tokenId) => tokenId !== state.currentTokenId);
  state.dodging = state.dodging.filter((tokenId) => tokenId !== state.currentTokenId);
  state.opportunities = [];
  // Sap, Slow, Help and a readied attack last until the start of the attacker's next turn.
  // A condition saved against again lasts until a save ends it, and one a spell gave until the spell ends.
  state.marks = state.marks.filter(
    (mark) =>
      countsEnds(mark) ||
      (mark.kind === 'condition' && (mark.ends === 'save' || mark.ends === 'spell')) ||
      mark.kind === 'recharge' ||
      mark.kind === 'concentration' ||
      mark.kind === 'spell' ||
      mark.attackerId !== state.currentTokenId
  );
}

/** The conditions whose marks a change of the marks has ended: they come off their tokens. */
export function endedConditions(before: readonly WeaponMark[], after: readonly WeaponMark[]): Array<{ tokenId: string; condition: string }> {
  return before
    .filter((mark) => mark.kind === 'condition' && mark.condition)
    .filter(
      (mark) =>
        !after.some(
          (kept) => kept.kind === 'condition' && kept.attackerId === mark.attackerId && kept.targetId === mark.targetId && kept.condition === mark.condition
        )
    )
    .map((mark) => ({ tokenId: mark.targetId, condition: mark.condition! }));
}

const campaignStates = new Map<string, CombatState>();
keepInFight('combat', campaignStates, CombatStateSchema);

/**
 * How many times each campaign's state has been replaced. A send reads the
 * state, then the combatants' tokens and each player's plane, before it
 * emits; a change that lands meanwhile starts its own send with the newer
 * state, and the older send checks this before emitting so it never arrives
 * after the newer one. Ending the fight is the case that bit: its send has
 * nothing to look up and finished first, and the earlier send then showed
 * every client a fight that had ended.
 */
const versions = new Map<string, number>();

function bump(campaignId: string): void {
  versions.set(campaignId, (versions.get(campaignId) ?? 0) + 1);
}

export function getVersion(campaignId: string): number {
  return versions.get(campaignId) ?? 0;
}

/**
 * Sends of the whole order to a campaign, numbered as they start. The
 * version above changes only with the order itself, but a send also carries
 * each combatant's token as it is now, and a token change (hit points, a
 * hidden creature) starts a send without changing the order. A send that a
 * later whole-campaign send has started behind is dropped, since the later
 * one reads newer tokens and reaches everyone.
 */
const sends = new Map<string, number>();

/** Number a send of the whole order to the campaign as it starts. */
export function startSend(campaignId: string): number {
  const next = (sends.get(campaignId) ?? 0) + 1;
  sends.set(campaignId, next);
  // Each action ends by sending the order: what it changed beside the state is kept too.
  noteFight(campaignId);
  return next;
}

/** The number of the most recent whole-campaign send to have started. */
export function latestSend(campaignId: string): number {
  return sends.get(campaignId) ?? 0;
}

/**
 * A number for each turn of each campaign's combats, which moves on when the
 * turn, the round or the fight itself changes (and when the state is
 * forgotten): what is allowed "once on each turn" is counted against it.
 */
const turnSerials = new Map<string, { serial: number; seen: string }>();
keepInFight('turnSerial', turnSerials, z.object({ serial: z.number().int(), seen: z.string() }), { outlives: true });

function noteTurn(campaignId: string, state: CombatState | null): void {
  const seen = state ? `${state.active}:${state.round}:${state.currentTokenId ?? ''}` : '';
  const kept = turnSerials.get(campaignId);
  if (kept && kept.seen === seen && state) return;
  turnSerials.set(campaignId, { serial: (kept?.serial ?? 0) + 1, seen });
}

/** The current turn's number for a campaign: two reads on the same turn give the same one. */
export function turnSerial(campaignId: string): number {
  return turnSerials.get(campaignId)?.serial ?? 0;
}

function defaultState(): CombatState {
  return {
    active: false,
    round: 0,
    currentTokenId: null,
    combatants: [],
    turn: null,
    reactionsSpent: [],
    dodging: [],
    opportunities: [],
    marks: [],
    zones: [],
  };
}

export function getState(campaignId: string): CombatState {
  return campaignStates.get(campaignId) ?? defaultState();
}

/** A combat state as it may be handed in: the turn fields may be left out. */
export type CombatStateInput = Omit<CombatState, 'turn' | 'reactionsSpent' | 'dodging' | 'opportunities' | 'marks' | 'zones'> &
  Partial<Pick<CombatState, 'turn' | 'reactionsSpent' | 'dodging' | 'opportunities' | 'marks' | 'zones'>>;

export function setState(campaignId: string, input: CombatStateInput): void {
  const listed = new Set(input.combatants.map((c) => c.tokenId));
  // What is stored always holds together: somebody acting has a turn, nobody
  // acting has none, and only combatants in the order have a spent reaction.
  const state: CombatState = {
    ...input,
    // A turn stored before attacks were counted has made none.
    turn: input.active && input.currentTokenId ? { ...freshTurn(), ...(input.turn ?? {}) } : null,
    reactionsSpent: (input.reactionsSpent ?? []).filter((tokenId) => listed.has(tokenId)),
    dodging: input.active ? (input.dodging ?? []).filter((tokenId) => listed.has(tokenId)) : [],
    // Only for the one acting, and only from combatants with their reaction left.
    opportunities:
      input.active && input.currentTokenId
        ? (input.opportunities ?? []).filter(
            (offer) =>
              (offer.targetId === input.currentTokenId || offer.reason === 'Retaliation') &&
              listed.has(offer.attackerId) &&
              !(input.reactionsSpent ?? []).includes(offer.attackerId)
          )
        : [],
    marks: input.active ? (input.marks ?? []).filter((mark) => listed.has(mark.attackerId) && listed.has(mark.targetId)) : [],
    // A zone lasts while its caster is in the fight.
    zones: input.active ? (input.zones ?? []).filter((zone) => listed.has(zone.casterId)) : [],
  };
  const skipped = input.active ? (input.skipped ?? []).filter((id) => listed.has(id)) : [];
  if (skipped.length > 0) state.skipped = skipped;
  else delete state.skipped;
  if (!input.active || !input.held || !listed.has(input.held.tokenId)) delete state.held;
  campaignStates.set(campaignId, state);
  touchFight(campaignId);
  noteTurn(campaignId, state);
  bump(campaignId);
  // A combatant that has left the order may be rolled for again when it
  // comes back.
  const rolled = playerRolls.get(campaignId);
  if (rolled) {
    for (const tokenId of rolled) {
      if (!state.combatants.some((c) => c.tokenId === tokenId)) rolled.delete(tokenId);
    }
  }
}

/** Forget every campaign's combat state, after a restore replaces the database under it. */
export function clearAllState(): void {
  for (const campaignId of campaignStates.keys()) {
    bump(campaignId);
    noteTurn(campaignId, null);
  }
  forgetEveryFight();
}

export function clearState(campaignId: string): void {
  forgetFight(campaignId);
  noteTurn(campaignId, null);
  bump(campaignId);
}

/**
 * The combatants a player has rolled initiative for, by campaign. A player
 * rolls once each time their token joins the order: rolling again until a
 * good number came up was open to anyone. The DM can still change the
 * number. Kept apart from the state, which is sent to clients as it is; a
 * combatant leaving the order, or the fight ending, forgets its roll.
 */
const playerRolls = new Map<string, Set<string>>();
keepInFight('rolled', playerRolls, z.set(z.string()));

/** Whether a player has rolled for this combatant in this fight. */
export function playerHasRolled(campaignId: string, tokenId: string): boolean {
  return playerRolls.get(campaignId)?.has(tokenId) ?? false;
}

/** Record a player's roll for a combatant, or take it back (`rolled` false) when it did not happen. */
export function markPlayerRolled(campaignId: string, tokenId: string, rolled = true): void {
  let marks = playerRolls.get(campaignId);
  if (!marks) {
    if (!rolled) return;
    marks = new Set();
    playerRolls.set(campaignId, marks);
  }
  if (rolled) marks.add(tokenId);
  else marks.delete(tokenId);
  noteFight(campaignId);
}

/**
 * Drop the combatants `gone` names, when a token or a whole map is deleted.
 * An entry whose token is gone used to linger for the DM (the projection kept
 * the copy taken when it joined) while players no longer saw it, so the two
 * disagreed about the order. Returns whether anything was dropped.
 */
export function removeCombatants(campaignId: string, gone: (entry: CombatantEntry) => boolean): boolean {
  const next = withoutCombatants(getState(campaignId), gone);
  if (!next) return false;
  setState(campaignId, next);
  return true;
}

/**
 * The order without the combatants `gone` picks, or null when it picks none.
 * If the acting combatant is among them the turn passes on as Next would: to
 * the first one after them who stays, or round to the top of the order in a
 * new round. With nobody left the fight is over: an active round with no
 * combatants can be neither advanced nor ended, since the tracker draws
 * those controls beside a combatant and the server refuses Next and Start on
 * an empty order. The tracker's Remove and a deleted token both go through
 * this.
 */
export function withoutCombatants(state: CombatState, gone: (entry: CombatantEntry) => boolean): CombatState | null {
  const kept = state.combatants.filter((c) => !gone(c));
  if (kept.length === state.combatants.length) return null;
  if (kept.length === 0) return defaultState();
  let { currentTokenId, round } = state;
  const currentIndex = state.combatants.findIndex((c) => c.tokenId === currentTokenId);
  if (currentIndex !== -1 && gone(state.combatants[currentIndex])) {
    const after = state.combatants.slice(currentIndex + 1).find((c) => !gone(c));
    if (after) {
      currentTokenId = after.tokenId;
    } else {
      currentTokenId = kept[0].tokenId;
      if (state.active) round += 1;
    }
  }
  // A skipped creature that had its turn after all has left: the turn it interrupted goes on.
  const held = state.held;
  if (held && currentTokenId !== state.currentTokenId && kept.some((c) => c.tokenId === held.tokenId)) {
    return {
      ...withoutCombatants({ ...state, held: undefined, currentTokenId: held.tokenId, round: held.round, turn: held.turn }, gone)!,
    };
  }
  // The turn passed on with the combatant that left: the one now acting
  // starts its own, with its reaction back.
  const passedOn = currentTokenId !== state.currentTokenId;
  return {
    ...state,
    combatants: kept,
    currentTokenId,
    round,
    turn: passedOn ? freshTurn() : state.turn,
    reactionsSpent: state.reactionsSpent.filter(
      (tokenId) => kept.some((c) => c.tokenId === tokenId) && !(passedOn && tokenId === currentTokenId)
    ),
    dodging: state.dodging.filter(
      (tokenId) => kept.some((c) => c.tokenId === tokenId) && !(passedOn && tokenId === currentTokenId)
    ),
    opportunities: passedOn ? [] : state.opportunities.filter((offer) => kept.some((c) => c.tokenId === offer.attackerId)),
    marks: state.marks.filter((mark) => kept.some((c) => c.tokenId === mark.attackerId) && kept.some((c) => c.tokenId === mark.targetId)),
    zones: (state.zones ?? []).filter((zone) => kept.some((c) => c.tokenId === zone.casterId)),
  };
}

/**
 * A sorted copy: descending initiative, the unrolled last. Ties keep the order
 * the combatants were added in (the sort is stable). A tie broken by name
 * would tell a player where an obscured combatant's real name falls in the
 * alphabet; the order of adding says nothing.
 */
export function sortCombatants(combatants: CombatantEntry[]): CombatantEntry[] {
  return [...combatants].sort((a, b) => {
    if (a.initiative === null) return b.initiative === null ? 0 : 1;
    if (b.initiative === null) return -1;
    return b.initiative - a.initiative;
  });
}

/** The fields of a map token a combatant is read from. */
export interface CombatantSource {
  id: string;
  name: string;
  imageUrl: string;
  hp?: { current: number; max: number; temp: number } | null;
  type?: 'player' | 'npc' | 'object';
  disposition?: 'friendly' | 'neutral' | 'hostile' | null;
}

/**
 * The state as one recipient may see it. Entries follow their tokens: a
 * player is given only the combatants the role filter keeps for them, with
 * the name, picture and hit points exactly as that token is sent to them
 * (the filter has already dropped hidden and off-plane tokens and the hit
 * points they may not know). A creature under fog, in the dark or behind a
 * wall is left out the same way (shownTokens.ts), the party's own never:
 * whoever is not sent the token is not told that it is in the order, whose
 * turn it is while it acts, nor that a spell area is its. The DM gets every
 * combatant with the token as
 * it is now, and the copy taken when it joined if the token is gone. The
 * stored state is not changed.
 */
export function projectCombatState(
  state: CombatState,
  tokens: ReadonlyMap<string, CombatantSource>,
  isDM: boolean,
  /** Creatures out of sight, not hidden: an area they left on the map is still there to see, without whose it is. */
  outOfSight: ReadonlySet<string> = new Set()
): SentCombatState {
  const combatants: CombatantEntry[] = [];
  for (const entry of state.combatants) {
    const token = tokens.get(entry.tokenId);
    if (!token) {
      if (isDM) combatants.push({ ...entry });
      continue;
    }
    combatants.push({
      ...entry,
      name: token.name,
      imageUrl: token.imageUrl || '',
      hp: token.hp ?? null,
      type: token.type ?? 'npc',
      disposition: token.disposition ?? null,
    });
  }
  const currentTokenId = combatants.some((c) => c.tokenId === state.currentTokenId) ? state.currentTokenId : null;
  // A turn belongs to the acting combatant, so a recipient who is not shown
  // that combatant is not shown its turn either; likewise a spent reaction.
  const listed = new Set(combatants.map((c) => c.tokenId));
  // Who has cast on this turn may be a creature this recipient does not know of.
  const { slotCasts: _slotCasts, ...turn } = state.turn ?? freshTurn();
  return {
    active: state.active,
    round: state.round,
    currentTokenId,
    combatants,
    turn: currentTokenId && state.turn ? turn : null,
    reactionsSpent: state.reactionsSpent.filter((tokenId) => listed.has(tokenId)),
    dodging: state.dodging.filter((tokenId) => listed.has(tokenId)),
    // Where the target stood is the server's to keep.
    opportunities: state.opportunities
      .filter((offer) => listed.has(offer.attackerId) && listed.has(offer.targetId))
      .map(({ attackerId, targetId, reason }) => ({ attackerId, targetId, ...(reason ? { reason } : {}) })),
    marks: state.marks.filter((mark) => listed.has(mark.attackerId) && listed.has(mark.targetId)),
    // A zone is drawn for everyone who is shown its caster. One that lies where it was cast stays when the caster is
    // only out of sight; one around its caster would say where it stands.
    zones: (state.zones ?? []).flatMap((zone) =>
      listed.has(zone.casterId) ? [zone] : zone.shape !== 'emanation' && outOfSight.has(zone.casterId) ? [{ ...zone, casterId: '' }] : []
    ),
    ...(isDM && state.skipped && state.skipped.length > 0 ? { skipped: state.skipped } : {}),
  };
}
