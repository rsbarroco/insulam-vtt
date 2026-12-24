/**
 * Combat resolution: the server makes an attack for a token, by the D&D
 * rules, and applies what it does.
 *
 * The attacker's attacks come from its character sheet or its stat block;
 * the target's Armor Class and hit points from its own. Distance and cover
 * are worked out on the map as it is stored, with the same code the tactical
 * view shows them with. The roll is recorded in the dice log like any other.
 */

import { creatureSees } from '../../utils/spirit-layer';
import { sceneryBefore } from '../../utils/coverOnMap';
import { deadAmong } from '../../services/playerMoves';
import { areaOrigin, areaReach, noClearPath, type PathMap } from '../../utils/clearPath';
import { coverScenery } from '../../utils/sceneOnMap';
import { Server } from 'socket.io';
import { AuthenticatedSocket, type AuthenticatedFields } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { readTileHeights } from '../../utils/tileHeights';
import { extractCharacterHp } from '../../utils/characterHp';
import { canControlToken } from '../../services/permissions';
import { ackFrom, refuseRequest, type SocketAck } from '../ack';
import { broadcastMapData, withinCeiling, type Token } from '../shared';
import { attackPlay, castPlay, harmPlay, healPlay, savePlay, sendRollWithPlay, shownArea, type CombatPlay } from '../combatPlay';
import { bestEffort, campaignSockets, emitCharacterUpdated, sendSystemMessage, stillInCampaign } from '../utils';
import { getState as getCombatState, setState as setCombatState, endTimedZones, someoneActing, turnSerial, type SpellZone, type WeaponMark } from '../initiativeState';
import { inZone, middleSquare, moveThrough, nearWall, wallLayout, withinMove, zoneDamage, zoneEndsRound, zoneSaveDeals, zoneSpellOf, type WallPlacement, type ZoneBoard } from '../../rules/dnd/spellZones';
import { randomUUID } from 'crypto';
import { fateLabel, offerFate } from './fate';
import { brutalMark, giveHalfMove, offerVitality, shelterOf, slipsAway, smiteOfProtection, staggeredSave, sundered, useSundering } from './martialFeatures';
import { featureUsed, useFeatureThisTurn } from '../featureTurns';
import { FIRST_AID_DC, firstAidPatient, stabilize } from './firstAid';
import { noteSlotCast, payForCast, secondSlotRefusal, slotCastThisTurn } from './slotCasts';
import { toldOf } from '../unshownNames';
import { TOLD_TO_ALL, withTold } from '../../utils/tableLines';
import { canCombineMetamagic, castingMetamagic, concentratesExtended, extendCasting, extendZone, quickenedAction, raisedBy, spendMetamagic, type Metamagic } from './metamagic';
import { resendInitiativeState } from './initiative';
import {
  afterDamage, castingModifierOf, deathWarded, endedByActing, endEffectOn, fireShieldFlames, mirrorImages, reducedDamage, sanctuaryRefusal, seenBy, spellAttackReasons, spellHitDamage, spellRefusal, tellTable, wardingBond,
} from './spellHooks';
import { afterSpellHit, afterSpellSaves, castNumbers, countRay, castOnHit, feetApart, healingStopped, hurtOnFailedRepeat, leapRefusal, litByWisp, nameMagicWeapon, nextRay, prismaticRays, riderReasons, runningActions, useRiders } from './spellAftermath';
import { choiceRefusal, SPELL_NUMBERS, withChosenType } from '../../rules/dnd/spellNumbers';
import { beginRunning, endRunning, noteConcentrationEnd, overdue, runningOf, settleConcentration, afterLongRest, changeTokens, type RunningSpell, holdZone } from '../runningSpells';
import { applyHpDelta } from './characters';
import { CombatActionsSchema, CombatAttackSchema, CombatCheckSchema, CombatDeathSaveSchema, CombatFallSchema, CombatFeatureSchema, CombatRestSchema, CombatStandSchema, CombatSaveSchema, CombatHelpSchema, CombatReadySchema, CombatConcentrateSchema, CombatHealSchema, CombatUndoSchema, CombatReactSchema, CombatZoneSchema, type MetamagicChoice } from '../../validators/combat';
import { actionsFromSheet, actionsFromStatBlock, defencesFromStatBlock, legendaryUses, type AreaOfEffect, type CombatAction, type DamageComponent } from '../../rules/dnd/actions';
import { castWithSlot, concentrationSpellsOf, findSpell, spellMechanics, freeCastOf, freeCastsLeft, slotsLeft, spellActionsFromSheet, spellSaveDCFor, withSlotSpent, type SheetSpellcasting, type Spell } from '../../rules/dnd/spells';
import { afterGiantHit, boonLeft, offerGiantDamage, offerStormsThunder, usesRefusal, vibrationsRefusal, wardedFrom } from './hitFeatures';
import { endWhenIncapacitated, pageOfShadows } from './tableFeatures';
import { spellTurnActions } from '../../rules/dnd/spellTurns';
import { hasPowerfulBuild } from '../../rules/dnd/speciesActions';
import { hurlAway, orbRefusal, takeHasteAction, useHaste } from './spellTurns';
import { carriedActions, featureActions } from '../../rules/dnd/featureActions';
import { adrenalineRush, stonesEndurance } from '../../rules/dnd/speciesActions';
import { VIBRATIONS } from '../../rules/dnd/quiveringPalm';
import { castProfileOf, castTargets, durationRounds, lastsText } from '../../rules/dnd/spellCasts';
import { chosenConditions, immuneByStatBlock, spellConditionsOf, targetableType, type SpellConditions } from '../../rules/dnd/spellConditions';
import { resolveSave, type SaveResult } from '../../rules/dnd/resolveSave';
import { canAct, DODGING, effectiveSpeed, RAGING, readConditions, saveModifiers, type Ability } from '../../rules/dnd/conditions';
import { rollDie, rollMode, savingThrow, type D20Roll, type RollMode, type SaveOutcome } from '../../rules/dnd/d20';
import { leavesReachOf, sideOf } from '../../rules/dnd/opportunity';
import { resolveFall, withFeatherFall, withSlowFall } from '../../rules/dnd/falling';
import { longRest, spendHitDie, tokenLongRest } from '../../rules/dnd/rests';
import { bardicDie, classLevel, POINT_RESOURCES, rageDamage, resourcesOf, restoreResources, secondWindBonus, spendResource, type ResourceName } from '../../rules/dnd/resources';
import { canWrestle, proficiencyBonusForChallenge, pushedTo, unarmedActions } from '../../rules/dnd/unarmed';
import { challengeNumber } from '../../rules/dnd/monsters';
import { ABILITY_CHECK_NAMES, HIDE_DC, passiveScore, resolveCheck, SKILL_CHECKS, withAddedDie, withFatePenalty, withInspiration, withStrokeOfLuck, withTacticalMind, type SkillCheck } from '../../rules/dnd/checks';
import { adjustedDamage, applyDamage, concentrationDC, DAMAGE_TYPES, rerollLowest, rollDamage, type DamageType, type Defences, type HitPoints } from '../../rules/dnd/damage';
import { hasWeaponMastery, masteryEffect, weaponModifier } from '../../rules/dnd/masteries';
import { criticalFrom, DEFY_DEATH, duelingBonus, hasRemarkableAthlete, hasStudiedAttacks, hasSurvivor, heroicRally, readInventory, withDamageBonus } from '../../rules/dnd/fighter';
import { deathSavesAfterDamage, deathSavingThrow, isDying, readDeathSaves } from '../../rules/dnd/deathSaves';
import { attacksPerAction, featureName, featureOptions, hasFeature, readFeatures } from '../../rules/dnd/featureEffects';
import { resolveAttack, withDamageRollReduced, withExtraDamage, withReaction, withRerolledDamage, type AttackRequest, type AttackResult, type Combatant } from '../../rules/dnd/resolveAttack';
import { coverBetween, distanceFeet, type Bystander, type Standing } from '../../utils/boardSight';
import { clearOfFog, fogHides, type FoggedMap } from '../../utils/fogMask';
import { sneakAttackDamage, sneakAttackDice } from '../../rules/dnd/sneakAttack';
import { hitSpellChosen, hitSpellDamage, hitSpellOptions, trueStrikeAs, withTrueStrike, withWeaponSpells } from '../../rules/dnd/weaponSpells';
import { canSmiteWith, divineSmiteDamage, hasDivineSmite } from '../../rules/dnd/smites';
import { deflectReduction } from '../../rules/dnd/reactions';
import {
  COUNTERSPELL,
  counterable,
  FEATHER_FALL,
  HELLISH_REBUKE,
  hellishRebukeDamage,
  REACTION_SPELL_FEET,
  reactionSlots,
  SHIELD,
  SHIELD_BONUS,
  shieldTurnsHit,
  slotOption,
} from '../../rules/dnd/reactionSpells';
import { answerPrompt, askReaction } from '../reactionPrompts';
import {
  aidAmount, armorWithSpells, awayBySpell, BUFF_SPELLS, checkModeWithSpells, checkWithSpells, spellDefences, wardedBySpell, falseLife, FAILED_SAVE_SPELLS, isSkill, lapsedSpellMarks, lastingSpellsOf, RESISTANCE_TYPES, rollSpellDice, saveWithSpells,
  spellEffectsOn, spellSpeed, type LastingSpell, type SpellEffects,
} from '../../rules/dnd/spellEffects';
import { armorClassOf } from '../../utils/srdArmor';
import { DAILY_USES, dailyUsesLeft, statBlockCastOption, statBlockReactionCast, statBlockSpellActions, withDailyUseSpent } from '../../rules/dnd/statBlockSpells';
import { bardicSides, canCutWords, canUsePeerlessSkill, charmsOrFrightens, conditionsApplied, COUNTERCHARM_FEET, countercharmIdle, countercharmMode, CUT_ATTACK, CUT_DAMAGE, cutAttackOutcome, cutTurnsToMiss, CUTTING_WORDS_FEET, hasCountercharm, withCuttingWords, withInspirationRegained, withPeerlessSkill } from '../../rules/dnd/bard';
import { isMonkAttack, monkSaveDC } from '../../rules/dnd/stunningStrike';
import {
  flurryStrikes,
  martialArtsDie,
  OPEN_HAND_OPTIONS,
  OPEN_HAND_PUSH_FEET,
  redirectDamage,
  REDIRECT_MELEE_FEET,
  REDIRECT_RANGED_FEET,
  selfRestorable,
  slowFallReduction,
  wholenessOfBodyHealing,
  empoweredStrikes,
} from '../../rules/dnd/monk';
import { auraFeet, auraImmunities, auraOfProtectionBonus, EXPANDED_AURA_FEET } from '../../rules/dnd/auras';
import {
  ABJURE_FOES_TURNS, canBeSacred, CURE_COST, hasSacredWeapon, layOnHandsCures, paladinChannelActions, radiantStrikes, SACRED_WEAPON_MS,
  sacredWeaponBonus, withSacredWeapon,
} from '../../rules/dnd/paladin';
import { channelDivinityActions, TURN_UNDEAD_TURNS } from '../../rules/dnd/channelDivinity';
import { blessedHealerHealing, discipleOfLifeBonus, divineStrikeDamage, divineStrikeDice, DIVINE_STRIKE_OPTIONS, hasSupremeHealing, preserveLife, rollHealing, withPotentSpellcasting } from '../../rules/dnd/cleric';
import { castEffectOf } from '../../rules/dnd/castEffects';
import { wildShapeForms, wildShapeOf, wildShapeTemporaryHitPoints } from '../../rules/dnd/wildShape';
import {
  naturesWard,
  PRIMAL_STRIKE_OPTIONS,
  primalStrikeChoice,
  primalStrikeDice,
  shortRestRecovery,
  wildCompanion,
  wildResurgence,
  withDruidFeatures,
} from '../../rules/dnd/druid';
import { empoweredCount, knowsMetamagic, METAMAGIC, type CastingMetamagic } from '../../rules/dnd/metamagic';
import {
  convertSpellSlot, CREATED_SLOTS, createSpellSlot, elementalAffinity, INNATE_SORCERY_TURNS, sorcerousRestoration, useInnateSorcery, withElementalAffinity, withInnateSorcery,
} from '../../rules/dnd/sorcery';
import { canOverchannel, canSculpt, evokerCasting, potentMiss, resolveDarts, type EvokerCasting } from '../../rules/dnd/evoker';
import { repels, withInvocations } from '../../rules/dnd/invocations';
import { chooseCunningStrike, cunningEffectsOf, CUNNING_LABELS, cunningStrikeDC, hasPoisonersKit, type CunningEffect } from '../../rules/dnd/cunningStrike';
import {
  DARK_ONES_BLESSING_FEET,
  DARK_ONES_OWN_LUCK,
  DARK_ONES_OWN_LUCK_SIDES,
  darkOnesBlessing,
  ELDRITCH_SMITE,
  ELDRITCH_SMITE_PRONE,
  eldritchSmiteDamage,
  FIENDISH_VIGOR_TEMPORARY_HIT_POINTS,
  fiendishResilience,
  attacksWithPactWeapon,
  hasOwnLuckLeft,
  HURL_THROUGH_HELL,
  HURL_THROUGH_HELL_DAMAGE,
  HURL_THROUGH_HELL_SLOT,
  isFiend,
  isPactWeapon,
  LIFEDRINKER_OPTIONS,
  lifedrinkerDamage,
  magicalCunning,
  pactSlots,
  pactWeaponAttacks,
  restorePactSlots,
  warlockHas,
  warlockSaveDC,
  withPactDamage,
} from '../../rules/dnd/warlock';
import { brutalChoices, BRUTAL_LABELS, brutalRefusal, brutalStrikeDamage, FORCEFUL_FEET, HAMSTRING_FEET } from '../../rules/dnd/brutalStrike';
import {
  frenzyDamage, hasMindlessRage, hasPersistentRage, hasRetaliation, indomitableMight, intimidatingPresenceActions, mindlessRageBlocks,
  MINDLESS_RAGE_CONDITIONS, PERSISTENT_RAGE_TURNS, primalKnowledgeApplies, relentlessRageApplies, relentlessRageDC, relentlessRageHitPoints,
  withRagesRegained, withRelentlessRageUsed,
} from '../../rules/dnd/barbarian';
import { cannotBePutToSleep, endure, hasLuck, lucky, speciesResistances, speciesSaveAdvantage } from '../../rules/dnd/species';
import {
  archeryBonus, COMBAT_PROWESS, GRAPPLER, greatWeaponFighting, hasFeat, overcomeDefences, overwhelmingStrike, punchAndGrabApplies, savageAttackerApplies,
} from '../../rules/dnd/feats';
import {
  hasHeroicInspiration, hasHeroicWarrior, HEROIC_INSPIRATION, rerolledSave, resourcefulLongRest, withHeroicInspiration,
} from '../../rules/dnd/heroicInspiration';
import { onTurnEnd, onTurnStart } from '../turnHooks';
import { keepTurnMemory, type HunterTurn, type ReadiedAttack, type TurnAttacks, type TurnTokens } from '../turnMemory';
import { commitUndo, prepareUndo, restoreSnapshot, takeLastUndo, undoCount } from '../combatUndo';
import { multiattackSteps, type MultiattackStep } from '../../rules/dnd/multiattack';
import { hasSteadyAim, hasTurnFeature, steadyAimRefusal, turnFeatureEffect, type TurnFeature } from '../../rules/dnd/bonusActions';
import { conditionsOnFailure, conditionsOnHit, fits, sizeOfSquares, turnLimit, type ConditionRider } from '../../rules/dnd/actionConditions';
import { extrasOf, hasTwoWeaponFighting, withoutAbilityModifier, type ExtraAttack } from '../../rules/dnd/extraAttacks';
import {
  colossusSlayerApplies,
  colossusSlayerDamage,
  defensiveTactic,
  hasHunterFeature,
  hasRangerFeature,
  huntersLore,
  huntersMarkDamage,
  huntersPrey,
  isWeaponAttack,
  SUPERIOR_DEFENSE,
  superiorDefenseOptions,
  superiorDefenseType,
  tirelessShortRest,
  tirelessTemporaryHitPoints,
  withResistance,
} from '../../rules/dnd/ranger';

/** The one system whose rules the engine knows. */
const DND = 'DND_5E';

/** What the client is told of one action, enough to list and choose it. */
interface ActionSummary {
  index: number;
  name: string;
  cost: CombatAction['cost'];
  /** Present when the VTT can make the attack roll. */
  attack: { kind: 'melee' | 'ranged'; bonus: number; reachFeet?: number; rangeFeet?: { normal: number; long: number | null }; damage: string } | null;
  /** For a spell: its level, and for a levelled one the slot levels the caster can cast it with now; `noSlot` for a stat block's, cast with no slot. `verbal`: it has a Verbal component; `concentration`: it takes the caster's. */
  spell: { level: number; slotLevels: number[]; noSlot?: true; verbal?: true; concentration?: true } | null;
  /**
   * Present when the VTT can roll the targets' saving throws. `conditions`: what a failed save gives (a spell of
   * spellConditions.ts), or `chooseCondition`, one of which the caster picks; `targetsPerSlot`: one creature more for
   * each slot level above the spell's.
   */
  save: {
    ability: Ability;
    dc: number;
    halfOnSuccess: boolean;
    damage: string;
    rangeFeet?: number;
    area?: AreaOfEffect;
    maxTargets?: number;
    conditions?: string[];
    chooseCondition?: string[];
    targetsPerSlot?: true;
  } | null;
  /** The extra attacks the weapon can be made as: Cleave, or the Light weapon's extra attack. */
  extras?: ExtraAttack[];
  /** A "(Recharge 5–6)" action: the lowest d6 roll that gives it back, and whether it is ready now. */
  recharge?: { min: number; ready: boolean };
  /** A stat block's Multiattack: how many attacks, and which actions (by index) each may be. */
  multiattack?: MultiattackStep[];
  /** A Legendary Action: the uses the creature has a round, and how many it has taken. */
  legendary?: { max: number; used: number };
  /** A stat block's action or Spellcasting spell with uses a day ("2/Day Each"): how many, and how many are left today. */
  perDay?: { max: number; left: number };
  /** A sheet's granted spell cast without a slot (Magic Initiate, a species, Mystic Arcanum): its uses until a Long Rest, and how many are left. */
  perLongRest?: { max: number; left: number };
  /** A healing spell, made with `combat.heal`: what it restores at its own level ("2d8+3") and its range. */
  heal?: { dice: string; rangeFeet: number };
  /** Preserve Life, made with `combat.heal` and `shares`: the Hit Points to divide and how far it reaches. */
  divide?: { pool: number; rangeFeet: number };
  /** Land's Aid: the dice one creature in its area regains, named with `healId` in `combat.save`. */
  areaHeal?: string;
  /** What a spell with an attack or a save lets its caster choose as it is cast, sent as `choice` (Command, Bestow Curse, Chromatic Orb). */
  choice?: { label: string; options: string[] };
  /** What a running spell lets its caster do on a later turn (Spiritual Weapon's next attack); `free`: it takes no action. */
  followUp?: true;
  free?: true;
  /** Magic Missile, made with `combat.save` and `darts`: how many darts at its own level, what each deals and its range. */
  darts?: { count: number; damage: string; rangeFeet: number };
  /**
   * A spell cast on creatures it chooses (Bless, Haste, Mage Armor, Aid…), made with `combat.heal` and `targetIds`:
   * how many it chooses at its own level and how many more a slot level above, its range, whether it is the caster's
   * alone, and what the caster chooses as it casts (`skill` or `damageType`).
   */
  buff?: { maxTargets: number; perSlotLevel: number; rangeFeet: number; self?: true; choice?: 'skill' | 'damageType' };
  /**
   * A spell that leaves an area on the map (spellZones.ts), cast with `combat.save`: its shape and size, whether the
   * creatures in it save as it is cast (`castSave`; otherwise `targetIds` may be empty), whether its caster spares
   * creatures (`spares`, Spirit Guardians) and how far it can move it (`movable`, Moonbeam), and its range.
   */
  zone?: {
    shape: SpellZone['shape'];
    sizeFeet: number;
    castSave: boolean;
    rangeFeet: number;
    spares?: true;
    movable?: number;
    follows?: true;
    visual?: true;
    /** A wall, placed with `zone.wall`: a line up to `lineFeet` long or a ring up to `ringFeet` across, whether it blocks movement and whether its caster picks a burning side. */
    wall?: { lineFeet: number; ringFeet: number; blocks?: true; hotSide?: true };
  };
  /**
   * A spell made with `combat.cast` (spellCasts.ts): what it does (`text`: the table plays it), how many creatures it
   * chooses at its own level and how many more a slot level above, its range, whether it is its caster's alone or
   * never its caster's, what is chosen as it is cast, a casting time longer than a turn, whether it can be cast as a
   * Ritual, how long it lasts and its text.
   */
  cast?: {
    kind: NonNullable<CombatAction['cast']>['kind'];
    maxTargets: number;
    perSlotLevel: number;
    rangeFeet: number;
    self?: true;
    others?: true;
    /** Aimed at a square of the map: a teleport, a summoning. */
    point?: true;
    choice?: { label: string; options: string[] };
    longer?: string;
    ritual?: true;
    /** Takes no action: Superior Defense, Blink Steps. */
    free?: true;
    duration: string;
    text: string;
  };
}

export const standing = (token: Token): Standing => ({
  cell: { x: Math.floor(token.position.x), y: Math.floor(token.position.y) },
  size: { width: token.size?.width ?? 1, height: token.size?.height ?? 1 },
});
/** A creature that may be in the way: a hidden one, or one under the DM's fog, covers and is not named. */
const bystanderOn = (map: FoggedMap) => (token: Token): Bystander => ({
  ...standing(token), ...((token.visible === false || !clearOfFog(token, map)) && { secret: true }),
});

function damageLine({ roll, type }: DamageComponent): string {
  const dice = roll.count > 0 ? `${roll.count}d${roll.sides}` : '';
  const bonus = roll.bonus ? (dice ? `${roll.bonus > 0 ? '+' : '-'}${Math.abs(roll.bonus)}` : String(roll.bonus)) : '';
  return `${dice}${bonus}${type ? ` ${type}` : ''}`.trim();
}

function damageText(action: CombatAction): string {
  return (action.attack?.damage ?? []).map(damageLine).filter(Boolean).join(' + ');
}

/** What the menu says of a spell beyond its numbers: a Verbal component (a Silence stops it) and Concentration. */
function spellMarks(cast: NonNullable<CombatAction['spell']>): { verbal?: true; concentration?: true } {
  const spell = findSpell(cast.id);
  return {
    ...((cast.components ?? spell?.components ?? []).includes('V') ? { verbal: true as const } : {}),
    ...(spell?.concentration ? { concentration: true as const } : {}),
  };
}

export function summarizeAction(action: CombatAction, index: number, slots: Record<number, number>, spent: readonly string[] = []): ActionSummary {
  const attack = action.attack;
  const zoneRow = action.spell && action.source === 'spell' ? zoneSpellOf(action.spell) : null;
  return {
    ...(action.recharge ? { recharge: { min: action.recharge, ready: !spent.includes(action.name) } } : {}),
    ...(action.heal
      ? {
          heal: {
            dice: `${action.heal.roll.count}d${action.heal.roll.sides}${action.heal.bonus < 0 ? '-' : '+'}${Math.abs(action.heal.bonus)}`,
            rangeFeet: action.rangeFeet ?? 5,
          },
        }
      : {}),
    index,
    name: action.name,
    cost: action.cost,
    attack: attack
      ? { kind: attack.kind, bonus: attack.bonus, reachFeet: attack.reachFeet, rangeFeet: attack.rangeFeet, damage: damageText(action) }
      : null,
    spell: action.spell
      ? action.freeCast
        ? { level: action.spell.level, slotLevels: [], noSlot: true, ...spellMarks(action.spell) }
        : {
            level: action.spell.level,
            slotLevels: Object.keys(slots).map(Number).filter((level) => action.spell!.level > 0 && level >= action.spell!.level),
            ...spellMarks(action.spell),
          }
      : null,
    save: action.save
      ? {
          ability: action.save.ability,
          dc: action.save.dc,
          halfOnSuccess: action.save.halfOnSuccess,
          damage: zoneRow && !zoneSaveDeals(zoneRow) ? '' : (action.save.damage ?? []).map(damageLine).filter(Boolean).join(' + '),
          rangeFeet: action.rangeFeet,
          area: action.area,
          ...(action.maxTargets !== undefined ? { maxTargets: action.maxTargets } : {}),
          ...(() => {
            const row = action.spell && action.source === 'spell' ? spellConditionsOf(action.spell) : null;
            if (!row || row.onHit) return {};
            return {
              ...(row.choose ? { chooseCondition: row.choose } : { conditions: row.conditions }),
              ...(row.targetsPerSlot ? { targetsPerSlot: true as const } : {}),
            };
          })(),
          ...(SPELL_NUMBERS[action.spell?.id ?? '']?.targets?.perSlot ? { targetsPerSlot: true as const } : {}),
        }
      : null,
    ...(extrasOf(action).length > 0 ? { extras: extrasOf(action) } : {}),
    ...(action.beams && action.beams > 1 ? { beams: action.beams } : {}),
    ...(action.divide ? { divide: { pool: action.divide.pool, rangeFeet: action.rangeFeet ?? 30 } } : {}),
    ...(action.areaHeal ? { areaHeal: `${action.areaHeal.count}d${action.areaHeal.sides}` } : {}),
    ...(action.choice ? { choice: { label: action.choice.label, options: [...action.choice.options] } } : {}),
    ...(action.followUp ? { followUp: true as const, ...(action.followUp.free ? { free: true as const } : {}) } : {}),
    ...(action.darts ? { darts: { count: action.darts.count, damage: damageLine(action.darts.damage), rangeFeet: action.rangeFeet ?? 120 } } : {}),
    ...(() => {
      const row = zoneRow;
      if (!row) return {};
      return {
        zone: {
          shape: row.area.shape,
          sizeFeet: row.area.sizeFeet,
          castSave: row.castSave,
          rangeFeet: action.rangeFeet ?? 0,
          ...(row.spares ? { spares: true as const } : {}),
          ...(row.movable ? { movable: row.movable } : {}),
          ...(row.follows ? { follows: true as const } : {}),
          ...(row.visual ? { visual: true as const } : {}),
          ...(row.wall ? { wall: row.wall } : {}),
        },
      };
    })(),
    ...(action.buff
      ? {
          buff: {
            maxTargets: action.buff.maxTargets,
            perSlotLevel: BUFF_SPELLS[action.spell?.id ?? '']?.perSlotLevel ?? 0,
            rangeFeet: action.rangeFeet ?? 5,
            ...(action.buff.self ? { self: true as const } : {}),
            ...(action.buff.choice ? { choice: action.buff.choice } : {}),
          },
        }
      : {}),
    ...(action.cast ? { cast: castSummary(action) } : {}),
  };
}

/** What the menu needs of a spell made with `combat.cast`. */
function castSummary(action: CombatAction): NonNullable<ActionSummary['cast']> {
  const { kind, maxTargets, self, others, choice, longer, ritual } = action.cast!;
  const spell = findSpell(action.spell?.id ?? action.name);
  return {
    kind,
    maxTargets,
    perSlotLevel: spell ? castTargets(spell, castProfileOf(spell), spell.level + 1) - castTargets(spell, castProfileOf(spell), spell.level) : 0,
    rangeFeet: action.rangeFeet ?? 5,
    ...(self ? { self } : {}),
    ...(others ? { others } : {}),
    ...((spell && castProfileOf(spell).point) || action.feature?.point ? { point: true as const } : {}),
    ...(action.feature?.free ? { free: true as const } : {}),
    ...(choice ? { choice: { label: choice.label, options: [...choice.options] } } : {}),
    ...(longer ? { longer } : {}),
    ...(ritual ? { ritual } : {}),
    duration: spell?.duration ?? (action.feature?.rounds ? lastsText(action.feature.rounds).replace(/^for /, '') : ''),
    text: action.text ?? '',
  };
}

/** The sheet of the character a token is bound to, when it is a D&D one in this campaign. */
export async function sheetOf(token: Token, campaignId: string): Promise<Record<string, unknown> | null> {
  if (!token.characterId) return null;
  const character = await prisma.character.findFirst({
    where: { id: token.characterId, campaignId },
    select: { gameSystem: true, data: true },
  });
  if (!character || character.gameSystem !== DND) return null;
  return (character.data ?? null) as Record<string, unknown> | null;
}

/** A token's actions: its character's attacks and spells, or its stat block's. */
export function actionsOf(token: Token, sheet: Record<string, unknown> | null): CombatAction[] {
  // In a Wild Shape form the Beast's actions are the creature's, and it casts no spells.
  const form = wildShapeOf(token);
  const base = form
    ? actionsFromStatBlock(form.statBlock as unknown as Parameters<typeof actionsFromStatBlock>[0])
    : sheet
    ? [...actionsFromSheet({ attacks: attacksWithPactWeapon(sheet) }), ...withPotentSpellcasting(sheet, withInvocations(sheet, spellActionsFromSheet(sheet as SheetSpellcasting))), ...channelDivinityActions(sheet), ...paladinChannelActions(sheet), ...intimidatingPresenceActions(sheet), ...featureActions(sheet, token.metadata)]
    : token.statBlock
      ? [...actionsFromStatBlock(token.statBlock as Parameters<typeof actionsFromStatBlock>[0]), ...statBlockSpellActions(token.statBlock as Parameters<typeof statBlockSpellActions>[0])]
      : [];
  // A Druid's features: Potent Spellcasting on its cantrips, Land's Aid, and its spells in a form with Beast Spells.
  const druid = sheet ? withDruidFeatures(sheet, base, form !== null) : base;
  // Magic Weapon and Shillelagh on its weapons, and True Strike with each of them (weaponSpells.ts).
  const wielding = sheet && !form ? { level: typeof sheet.level === 'number' ? sheet.level : 1, casting: castingModifierOf(token, sheet), abilityOf: (action: CombatAction) => weaponModifierOf(action, token, sheet) } : null;
  const own = wielding ? withTrueStrike(withWeaponSpells(druid, lastingSpellsOf(token.metadata), wielding), wielding) : druid;
  // What its running spells let it do on later turns comes last of all (spellFollowUps.ts).
  const kept = [...runningActions(token, sheet), ...carriedActions(token.metadata), ...spellTurnActions(lastingSpellsOf(token.metadata), runningOf(token.metadata))];
  // Every creature has an Unarmed Strike. They come last, so its own actions keep their places.
  const strength = abilityModifierOf(token, sheet, 'str');
  if (strength === null) return [...own, ...kept];
  const listed = own.some((action) => action.name.trim().toLowerCase() === 'unarmed strike');
  const wrestling = unarmedActions(strength, proficiencyBonusOf(token, sheet)).filter((action) => !(listed && action.unarmed === 'damage'));
  return [...own, ...wrestling, ...kept, ...empoweredStrikes(sheet, [...own, ...wrestling])];
}

/** A creature's Proficiency Bonus: its sheet's, or the one its Challenge Rating gives. */
export function proficiencyBonusOf(token: Token, sheet: Record<string, unknown> | null): number {
  if (sheet) return typeof sheet.proficiencyBonus === 'number' ? sheet.proficiencyBonus : 2;
  const rating = (token.statBlock as { challengeRating?: unknown } | null | undefined)?.challengeRating;
  return proficiencyBonusForChallenge(typeof rating === 'string' || typeof rating === 'number' ? challengeNumber(String(rating)) || 0 : 0);
}

/** An ability score from a sheet's stats, or null. */
function scoreOf(sheet: Record<string, unknown>, ability: string): number | null {
  const score = (sheet.stats as Record<string, { score?: unknown } | undefined> | undefined)?.[ability]?.score;
  return typeof score === 'number' ? score : null;
}

/** A Rage's Resistance to Bludgeoning, Piercing and Slashing damage, on top of what the creature has. */
function withRageResistance(defences: Defences | undefined): Defences {
  const resistances = new Set<DamageType>([...(defences?.resistances ?? []), ...RAGE_RESISTANCES]);
  return { ...(defences ?? {}), resistances: [...resistances] };
}

/** The creature type a token's stat block writes ("Fiend (Demon)"), or null: a character's is not kept. */
export function creatureTypeOf(token: Token): string | null {
  const type = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  return typeof type === 'string' ? type : null;
}

/** What the spells on a creature resist or are immune to (Stoneskin, Protection from Energy, Mind Blank), on top of its own. */
function withSpellDefences(defences: Defences | undefined, token: Token): Defences | undefined {
  const { resistances, immunities } = spellDefences(lastingSpellsOf(token.metadata));
  if (resistances.length === 0 && immunities.length === 0) return defences;
  return {
    ...(defences ?? {}),
    resistances: [...new Set([...(defences?.resistances ?? []), ...resistances])],
    immunities: [...new Set([...(defences?.immunities ?? []), ...immunities])],
  };
}

/** Whether a token's barbarian is raging, by the combat state's marks. */
export function isRaging(campaignId: string, tokenId: string): boolean {
  return getCombatState(campaignId).marks.some((mark) => mark.kind === 'rage' && mark.attackerId === tokenId);
}

const RAGE_RESISTANCES = ['bludgeoning', 'piercing', 'slashing'] as const;

export function combatant(token: Token, sheet: Record<string, unknown> | null, dodging: readonly string[] = [], raging = false): Combatant {
  const block = (token.statBlock ?? null) as { ac?: unknown } | null;
  const sheetAc = sheet && typeof sheet.armorClass === 'number' ? sheet.armorClass : null;
  const blockAc = block && typeof block.ac === 'number' ? block.ac : null;
  const exhaustion = sheet && typeof sheet.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined;
  const features = sheet ? readFeatures(sheet) : [];
  // A character's species gives its resistances; a stat block writes its own.
  const ward = naturesWard(sheet)?.resistance;
  const affinity = sheet ? elementalAffinity(sheet) : null;
  // A Fiend Patron Warlock's Fiendish Resilience adds the type its feature names.
  const fiendish = sheet ? fiendishResilience(sheet) : null;
  const resisted = sheet ? [...speciesResistances(sheet), ...(ward ? [ward] : []), ...(affinity ? [affinity] : []), ...(fiendish ? [fiendish] : [])] : [];
  const own = sheet
    ? resisted.length > 0
      ? { resistances: resisted }
      : undefined
    : defencesFromStatBlock((token.statBlock ?? {}) as Parameters<typeof defencesFromStatBlock>[0]);
  const spelled = withSpellDefences(own, token);
  const hp = sheet ? extractCharacterHp(DND, sheet) : (token.hp ?? null);
  // A character at 0 Hit Points is Unconscious until it has one again. Read off
  // the Hit Points rather than written on the token, so healing by any route ends it.
  const down = sheet !== null && hp !== null && hp.max > 0 && hp.current <= 0;
  return {
    name: token.name,
    standing: standing(token),
    armorClass: wildShapeOf(token)?.statBlock.ac ?? (sheet ? sheetAc : blockAc),
    hp,
    conditions: [...(token.conditions ?? []), ...(down ? ['Unconscious'] : []), ...(dodging.includes(token.id) ? [DODGING] : []), ...(raging ? [RAGING] : [])],
    exhaustion,
    scores: (() => {
      const form = wildShapeOf(token);
      if (form) return { str: form.statBlock.abilities.str, dex: form.statBlock.abilities.dex };
      return sheet ? { str: scoreOf(sheet, 'strength'), dex: scoreOf(sheet, 'dexterity') } : undefined;
    })(),
    defences: raging ? withRageResistance(spelled) : spelled,
    ...(sheet && hasLuck(sheet) ? { lucky: true } : {}),
    ...(features.length > 0 && hasFeature(features, 'Danger Sense') ? { dangerSense: true } : {}),
    ...(features.length > 0 && hasFeature(features, 'Evasion') ? { evasion: true } : {}),
  };
}

/** The d20 and its modifier in the shape the dice log draws. */
function breakdownOf(result: AttackResult) {
  const { roll } = result.outcome;
  const notation = roll.mode === 'normal' ? '1d20' : roll.mode === 'advantage' ? '2d20kh1' : '2d20kl1';
  const sign = roll.modifier < 0 ? '-' : '+';
  const expression = `${notation}${sign}${Math.abs(roll.modifier)}`;
  return {
    expression,
    total: roll.total,
    breakdown: {
      expression,
      rolls: [
        { type: 'dice' as const, notation, count: roll.dice.length, sides: 20, results: roll.dice, kept: [roll.natural], total: roll.natural },
        { type: 'modifier' as const, value: roll.modifier },
      ],
      total: roll.total,
      formula: `[${roll.dice.join(', ')}] ${sign} ${Math.abs(roll.modifier)} = ${roll.total}`,
    },
  };
}

/** A player is told the same of a token that is hidden as of one that is not there. */
export const hiddenFromPlayers = (token: Token) => token.visible === false || token.obscured === true;

/** Whether a member may not know where this token is: hidden from the players, or under the DM's fog (utils/fogMask.ts). */
export const keptFrom = (member: { role?: string; userId?: string }, token: Token, map: FoggedMap): boolean =>
  member.role !== 'DM' && (hiddenFromPlayers(token) || fogHides(map, token, member.userId));

/** The same asked of whoever answers for a creature, before it is offered a reaction to `seen`: the DM, for one no player controls. */
const keptFromPlayerOf = (creature: Token, seen: Token, map: FoggedMap): boolean =>
  !!creature.controlledBy && fogHides(map, seen, creature.controlledBy);

/**
 * Take damage from each target's hit points, on its sheet or on its token, and
 * tell the table. A character whose species has Relentless Endurance left drops
 * to 1 instead of 0 when not killed outright; the lines that say so come back.
 * A raging Barbarian with Relentless Rage is asked first, and may save to stay up.
 */
export async function applyDealt(
  io: Server,
  campaignId: string,
  mapId: string,
  hits: ReadonlyArray<{ token: Token; sheet: Record<string, unknown> | null; dealt: number; hp: HitPoints | null; critical?: boolean }>
): Promise<string[]> {
  const notes: string[] = [];
  const onTokens = new Map<string, HitPoints>();
  // Where each damaged creature's Hit Points end up, for its concentration.
  const after: Array<{ token: Token; sheet: Record<string, unknown> | null; dealt: number; current: number; temp: number }> = [];
  for (const hit of hits) {
    if (hit.dealt <= 0) continue;
    const characterId = hit.token.characterId;
    if (characterId && hit.sheet) {
      // Relentless Rage: a raging Barbarian this damage would drop to 0 is asked, and makes its Constitution save.
      const relentlessRage = await relentlessRageSave(io, campaignId, mapId, hit.token, hit.sheet, hit.dealt);
      const page = await pageOfShadows(campaignId, mapId, hit.token);
      const applied = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return null;
        const change = applyHpDelta(DND, fresh.data, -hit.dealt);
        if ('error' in change) return null;
        const sheet = (fresh.data ?? {}) as Record<string, unknown>;
        const held = extractCharacterHp(DND, sheet);
        const before = held?.current ?? 0;
        // Relentless Endurance: down to 0 but not killed outright, the Orc stays at 1, once until a Long Rest.
        const relentless = resourcesOf(sheet).find((entry) => entry.name === 'Relentless Endurance');
        const endured =
          held && relentless && relentless.used < relentless.max ? endure(held, hit.dealt, change.hp.current) : null;
        if (endured !== null) {
          const spent = spendResource(sheet, 'Relentless Endurance');
          const kept = { ...(spent.ok ? spent.sheet : sheet), hp: { ...(change.data.hp as object), current: endured } };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(kept) } });
          return { hp: { ...change.hp, current: endured }, sheetChanged: updated, endured: true };
        }
        // Death Ward: the first time it would drop to 0 Hit Points, it drops to 1 instead, and the spell ends.
        if (held && before > 0 && change.hp.current <= 0 && deathWarded(hit.token)) {
          const kept = { ...change.data, hp: { ...(change.data.hp as object), current: 1 } };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(kept) } });
          return { hp: { ...change.hp, current: 1 }, sheetChanged: updated, endured: false, warded: true };
        }
        // Gift of the Protectors: a creature named on the page, not killed outright, drops to 1 instead.
        if (page && held && endure(held, hit.dealt, change.hp.current) !== null) {
          const kept = { ...change.data, hp: { ...(change.data.hp as object), current: 1 } };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(kept) } });
          return { hp: { ...change.hp, current: 1 }, sheetChanged: updated, endured: false, named: true };
        }
        // Relentless Rage: the save counts as a use; a success leaves twice the Barbarian level in Hit Points.
        const counted = relentlessRage ? withRelentlessRageUsed(change.data as Record<string, unknown>) : change.data;
        if (relentlessRage?.success && held && endure(held, hit.dealt, change.hp.current) !== null) {
          const current = relentlessRageHitPoints(sheet, change.hp.max);
          const kept = { ...counted, hp: { ...(change.data.hp as object), current } };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(kept) } });
          return { hp: { ...change.hp, current }, sheetChanged: updated, endured: false, raged: current };
        }
        // Damage at 0 Hit Points is a failed death save; dropping to 0 starts them afresh.
        const saves = deathSavesAfterDamage(readDeathSaves(sheet.deathSaves), before, change.hp.current, hit.critical === true);
        const data = saves ? { ...counted, deathSaves: saves } : counted;
        const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
        return { hp: extractCharacterHp(DND, data) ?? change.hp, sheetChanged: saves || relentlessRage ? updated : null, endured: false };
      });
      if (relentlessRage) {
        notes.push(`${relentlessRage.line}${applied && 'raged' in applied && applied.raged !== undefined ? `, ${applied.raged} Hit Points` : ''}`);
      }
      if (applied) io.to(campaignId).emit('character.hp.updated', { characterId, hp: applied.hp });
      if (applied?.endured) notes.push(`${hit.token.name} endures (Relentless Endurance): 1 Hit Point`);
      if (applied && 'warded' in applied && applied.warded) {
        notes.push(`${hit.token.name} endures (Death Ward): 1 Hit Point`, ...(await endEffectOn(io, campaignId, mapId, hit.token.id, (entry) => entry.id === 'death-ward')));
      }
      if (applied && 'named' in applied && applied.named) {
        await page!.spend();
        notes.push(`${hit.token.name} endures (${page!.from}): 1 Hit Point`);
      }
      if (applied) after.push({ token: hit.token, sheet: hit.sheet, dealt: hit.dealt, current: applied.hp.current, temp: applied.hp.temp });
      if (applied?.sheetChanged) {
        const changed = applied.sheetChanged;
        await bestEffort('sheet after a failed death save', () =>
          emitCharacterUpdated(campaignId, changed, { characterId, userId: changed.userId, tokensChanged: false })
        );
      }
    } else if (hit.hp) {
      const warded = hit.hp.current <= 0 && (hit.token.hp?.current ?? 0) > 0 && deathWarded(hit.token);
      if (warded) notes.push(`${hit.token.name} endures (Death Ward): 1 Hit Point`, ...(await endEffectOn(io, campaignId, mapId, hit.token.id, (entry) => entry.id === 'death-ward')));
      const page = !warded && hit.hp.current <= 0 && (hit.token.hp?.current ?? 0) > 0 ? await pageOfShadows(campaignId, mapId, hit.token) : null;
      const named = page !== null && hit.token.hp != null && endure(hit.token.hp, hit.dealt, hit.hp.current) !== null;
      if (named) {
        await page.spend();
        notes.push(`${hit.token.name} endures (${page.from}): 1 Hit Point`);
      }
      const left = warded || named ? { ...hit.hp, current: 1 } : hit.hp;
      onTokens.set(hit.token.id, left);
      after.push({ token: hit.token, sheet: hit.sheet, dealt: hit.dealt, current: left.current, temp: left.temp });
    }
  }
  notes.push(...(await keepConcentration(io, campaignId, after)));
  // Turn Undead ends for a creature that takes damage, and so do the spells that say so.
  for (const { token, sheet, dealt } of after) {
    if (dealt > 0) notes.push(...(await wardingBond(io, campaignId, mapId, token, dealt)));
    if (dealt > 0) notes.push(...(await endTurned(io, campaignId, mapId, token)), ...(await spellEndsOnDamage(io, campaignId, mapId, token, sheet)), ...(await endWhenIncapacitated(io, campaignId, mapId, token)));
  }
  const settled = () => afterDamage(io, campaignId, mapId, after);
  if (onTokens.size === 0) return [...notes, ...(await settled())];
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    let changed = false;
    for (const token of list) {
      const hp = onTokens.get(token.id);
      if (!hp) continue;
      token.hp = hp;
      changed = true;
    }
    return changed ? tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } }) : null;
  });
  if (updated) {
    await bestEffort('map after damage', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  }
  return [...notes, ...(await settled())];
}

/**
 * Relentless Rage (Barbarian 11): a raging Barbarian that this damage would
 * drop to 0 Hit Points without killing it outright is asked whether it makes
 * the Constitution save (DC 10, 5 more for each use since its last rest).
 * Null when the feature does not answer the damage or is not taken.
 */
async function relentlessRageSave(
  io: Server,
  campaignId: string,
  mapId: string,
  token: Token,
  sheet: Record<string, unknown>,
  dealt: number
): Promise<{ success: boolean; line: string } | null> {
  if (!relentlessRageApplies(sheet, isRaging(campaignId, token.id), extractCharacterHp(DND, sheet), dealt)) return null;
  // An Orc's Relentless Endurance, while it has it, keeps the creature up without a save.
  const endurance = resourcesOf(sheet).find((entry) => entry.name === 'Relentless Endurance');
  if (endurance && endurance.used < endurance.max) return null;
  const dc = relentlessRageDC(sheet);
  const choice = await askReaction(io, campaignId, {
    token,
    text: `${token.name} drops to 0 Hit Points while raging (${dealt} damage). Relentless Rage is a DC ${dc} Constitution save.`,
    options: ['Relentless Rage'],
    standing: 'part',
  });
  if (choice !== 'Relentless Rage') return null;
  const exhaustion = typeof sheet.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined;
  const modifiers = saveModifiers(readConditions(token.conditions ?? [], exhaustion), 'con');
  const aura = await auraFor(campaignId, mapId, token);
  const save = savingThrow(
    { bonus: (saveBonusOf(token, sheet, 'con') ?? 0) + aura.bonus + modifiers.penalty, dc, mode: modifiers.mode, autoFail: modifiers.autoFail },
    hasLuck(sheet) ? lucky(rollDie) : rollDie
  );
  const rolled = save.roll ? `${save.roll.total}` : 'no roll';
  return { success: save.success, line: `${token.name}'s Relentless Rage: Constitution ${rolled} vs DC ${dc}, ${save.success ? 'success' : 'failure'}` };
}

/** Whether a raging Berserker's Mindless Rage keeps a condition off the token. */
async function immuneWhileRaging(campaignId: string, token: Token, condition: string): Promise<boolean> {
  if (!isRaging(campaignId, token.id) || !MINDLESS_RAGE_CONDITIONS.some((name) => name.toLowerCase() === condition.toLowerCase())) return false;
  return mindlessRageBlocks(await sheetOf(token, campaignId), true, condition);
}

/**
 * Retaliation (Berserker 10): a creature with the feature that took damage
 * from one within 5 feet of it is asked, with its reaction left, whether it
 * retaliates; a yes offers it one melee attack against that creature, made
 * with `combat.attack` and `opportunity: true` like an Opportunity Attack.
 */
async function offerRetaliation(
  io: Server,
  campaignId: string,
  map: { id: string; tileHeights: unknown; feetPerSquare: number; diagonalRule: string },
  source: Token,
  damaged: Token,
  dealt: number
): Promise<void> {
  const before = getCombatState(campaignId);
  if (dealt <= 0 || !damaged.characterId || source.id === damaged.id || !before.active || before.reactionsSpent.includes(damaged.id)) return;
  if (!before.combatants.some((c) => c.tokenId === damaged.id) || !before.combatants.some((c) => c.tokenId === source.id)) return;
  if (!canAct(readConditions(damaged.conditions ?? []))) return;
  // The sheet as the damage left it: a creature at 0 Hit Points retaliates against nothing.
  const sheet = await sheetOf(damaged, campaignId);
  if (!hasRetaliation(sheet) || (extractCharacterHp(DND, sheet!)?.current ?? 0) <= 0) return;
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  if (distanceFeet(standing(damaged), standing(source), board) > 5) return;
  const choice = await askReaction(io, campaignId, {
    token: damaged,
    text: `${source.name} deals ${dealt} damage to ${damaged.name} from within 5 feet.`,
    options: ['Retaliation'],
    standing: 'yes',
  });
  if (choice !== 'Retaliation') return;
  const combat = getCombatState(campaignId);
  if (!combat.active || combat.reactionsSpent.includes(damaged.id)) return;
  combat.opportunities = [
    ...combat.opportunities.filter((offer) => !(offer.attackerId === damaged.id && offer.targetId === source.id)),
    { attackerId: damaged.id, targetId: source.id, from: source.position, reason: 'Retaliation' },
  ];
  setCombatState(campaignId, combat);
  await resendInitiativeState(io, campaignId);
}

type ReactionMap = Parameters<typeof creatureSees>[2] & FoggedMap & { id: string; tileHeights: unknown; feetPerSquare: number; diagonalRule: string; lightingEnabled: boolean };

/**
 * The slots a creature could cast a Reaction spell with right now, lowest
 * first: it has the spell prepared, a slot for it and none spent on a spell
 * this turn, its reaction, and can cast (it can act, has Hit Points, is not raging and is in no Wild Shape form).
 */
function reactionSpellSlots(campaignId: string, token: Token, sheet: Record<string, unknown> | null, spell: string): number[] {
  return sheet && canCastReaction(campaignId, token, sheet) && !slotCastThisTurn(campaignId, token.id) ? reactionSlots(sheet as SheetSpellcasting, spell) : [];
}

/** Whether a character could cast a Reaction spell now: it has its reaction, can act, has Hit Points, is not raging or in a form. */
function canCastReaction(campaignId: string, token: Token, sheet: Record<string, unknown>): boolean {
  if (getCombatState(campaignId).reactionsSpent.includes(token.id)) return false;
  if (!canAct(readConditions(token.conditions ?? [])) || isRaging(campaignId, token.id) || wildShapeOf(token)) return false;
  return (extractCharacterHp(DND, sheet)?.current ?? 1) > 0;
}

/**
 * How a creature can cast a Reaction spell right now: a slot of its sheet
 * (as `reactionSpellSlots`, lowest first), or a use of its stat block (a
 * reaction such as the Mage's Protective Magic, or its Spellcasting list),
 * with the prompt option that names it and the spell save DC it is cast with.
 */
interface ReactionCast {
  level: number;
  option: string;
  dc: number | null;
  /** A stat block's use a day it spends, by the name its metadata keeps; null for a slot or a cast at will. */
  daily: { name: string; perDay: number } | null;
  slot: boolean;
  /** A sheet's granted spell cast without a slot: the use it spends (resources.ts). */
  sheetUse?: string;
}

function reactionCasts(campaignId: string, token: Token, sheet: Record<string, unknown> | null, spell: string): ReactionCast[] {
  if (sheet) {
    // A granted spell's own ability (Magic Initiate, a Tiefling's legacy), and its cast without a slot first.
    const dc = spellSaveDCFor(sheet as SheetSpellcasting, spell);
    const free = canCastReaction(campaignId, token, sheet) ? freeCastOf(sheet as SheetSpellcasting, spell) : null;
    return [
      ...(free ? [{ level: free.level, option: `${free.resource.replace(/\)$/, '')}, no slot)`, dc, daily: null, slot: false, sheetUse: free.resource }] : []),
      ...reactionSpellSlots(campaignId, token, sheet, spell).map((level) => ({ level, option: slotOption(spell, level), dc, daily: null, slot: true })),
    ];
  }
  if (!token.statBlock || token.characterId || wildShapeOf(token) || getCombatState(campaignId).reactionsSpent.includes(token.id)) return [];
  if (!canAct(readConditions(token.conditions ?? [])) || (token.hp && token.hp.current <= 0)) return [];
  const cast = statBlockReactionCast(token.statBlock as Parameters<typeof statBlockReactionCast>[0], spell, token.metadata);
  if (!cast) return [];
  return [{ level: cast.level, option: statBlockCastOption(cast), dc: cast.spellSaveDC, daily: cast.perDay === null ? null : { name: cast.via, perDay: cast.perDay }, slot: false }];
}

/** Spend what a Reaction spell was cast with: the sheet's slot, or the stat block's use a day. False when it is gone. */
async function spendReactionCast(io: Server, campaignId: string, userId: string, mapId: string, token: Token, cast: ReactionCast): Promise<boolean> {
  if (cast.slot) return (await payForCast({ userId }, campaignId, token, cast.option, cast.level)) === null;
  if (cast.sheetUse) return spendSheetUse(campaignId, token, cast.sheetUse as ResourceName);
  return cast.daily ? spendDailyUse(io, campaignId, mapId, token.id, cast.daily.name, cast.daily.perDay) : true;
}

/**
 * Spend one of a stat block's uses a day ("2/Day Each", "(3/Day)"), kept on
 * its token's metadata, and tell the table. False when none is left.
 */
export async function spendDailyUse(io: Server, campaignId: string, mapId: string, tokenId: string, name: string, perDay: number): Promise<boolean> {
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const token = list.find((t) => t.id === tokenId);
    if (!token || dailyUsesLeft(token.metadata, name, perDay) === 0) return null;
    token.metadata = { ...(token.metadata ?? {}), [DAILY_USES]: withDailyUseSpent(token.metadata, name) };
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (!updated) return false;
  await bestEffort('map after a use a day', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  return true;
}

/**
 * A Long Rest for tokens with no character sheet on a map (one, or all of
 * them): Hit Points back to their maximum, Temporary Hit Points ended, the
 * stat block's uses a day given back, and its Recharge and Legendary marks
 * cleared. Kept as a combat action the DM can undo.
 */
async function longRestTokens(io: Server, campaignId: string, mapId: string, tokenId: string | null): Promise<{ summary: string } | { refusal: string }> {
  const undo = await prepareUndo(campaignId, mapId, []);
  const rested: Array<{ id: string; name: string; regained: string[] }> = [];
  let refusal: string | null = null;
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const named = tokenId ? list.find((t) => t.id === tokenId) : undefined;
    if (tokenId && !named) refusal = 'That token is not on the map on screen';
    else if (named?.characterId) refusal = `${named.name} has a character sheet: give its character the Long Rest`;
    // All of them: the dead stay dead. One named by the DM rests whatever its state.
    const chosen = tokenId ? (named && !named.characterId ? [named] : []) : list.filter((t) => !t.characterId && !(t.hp && t.hp.max > 0 && t.hp.current <= 0));
    if (refusal) return null;
    if (chosen.length === 0) {
      refusal = 'No living creature on this map is without a character sheet';
      return null;
    }
    for (const { id } of chosen) {
      // Read again for each: a spell that ends with one creature's rest can change the others, or take a summoned one away.
      let token = list.find((t) => t.id === id);
      if (!token) continue;
      const after = tokenLongRest(token, DAILY_USES);
      if (token.hp) token.hp = after.hp;
      token.metadata = after.metadata;
      // Mage Armor, Barkskin and Aid end with the rest; Aid's Hit Points go with it. So do the spells of eight hours or less.
      const lasting = lastingSpellsOf(token.metadata);
      const slept = afterLongRest(list, new Set([token.id]));
      list.splice(0, list.length, ...slept.list);
      token = list.find((t) => t.id === id)!;
      const kept = new Set(lastingSpellsOf(token.metadata).map((entry) => entry.spell));
      const aid = kept.has('Aid') ? 0 : (lasting.find((entry) => entry.spell === 'Aid')?.amount ?? 0);
      if (aid > 0 && token.hp) {
        const max = Math.max(1, token.hp.max - aid);
        token.hp = { ...token.hp, max, current: Math.min(token.hp.current, max) };
      }
      const over = [...new Set([...lasting.map((entry) => entry.spell).filter((spell) => !kept.has(spell)), ...slept.ended])];
      if (over.length > 0) after.regained.push(`${over.join(', ')} ended`);
      rested.push({ id: token.id, name: token.name, regained: after.regained });
    }
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (refusal || !updated) return { refusal: refusal ?? 'The map is gone' };
  const ids = new Set(rested.map((entry) => entry.id));
  const combat = getCombatState(campaignId);
  if (combat.marks.some((mark) => (mark.kind === 'recharge' || mark.kind === 'legendary') && ids.has(mark.attackerId))) {
    combat.marks = combat.marks.filter((mark) => !((mark.kind === 'recharge' || mark.kind === 'legendary') && ids.has(mark.attackerId)));
    setCombatState(campaignId, combat);
  }
  const gains = (entry: { regained: string[] }) => (entry.regained.length > 0 ? entry.regained.join(', ') : 'nothing to regain');
  const summary = tokenId
    ? `${rested[0].name} finishes a Long Rest: ${gains(rested[0])}`
    : `The creatures on the map finish a Long Rest: ${rested.map((entry) => `${entry.name} (${gains(entry)})`).join('; ')}`;
  commitUndo(campaignId, undo, summary);
  await bestEffort('map after a Long Rest', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  await resendInitiativeState(io, campaignId);
  return { summary };
}

/** Beacon of Hope: healing gives the creature the most its dice can. */
export function mostHealing(token: Token): boolean {
  return spellEffectsOn(token.id, [], lastingSpellsOf(token.metadata)).cast.some(({ row }) => row.mostHealing);
}

/** Why a stat block's action with uses a day cannot be taken now (none left today), or null. */
export function dailyUseRefusal(token: Token, action: CombatAction): string | null {
  return dailyUsesLeft(token.metadata, action.name, action.perDay) === 0 ? `${token.name} has no use of ${action.name} left today` : null;
}

/** Whether a creature sees another, for a Reaction spell that asks it: not Blinded, the other not Invisible, and on a lit map as the views draw it. */
function seesForReaction(viewer: Token, seen: Token, map: ReactionMap): boolean {
  if (readConditions(viewer.conditions ?? []).has.has('blinded') || readConditions(seen.conditions ?? []).has.has('invisible')) return false;
  if (keptFromPlayerOf(viewer, seen, map)) return false;
  return !map.lightingEnabled || creatureSees(viewer, seen, map);
}

/** The saving throw a Reaction spell forces on one creature, as `resolveSave` asks it; `tokens` are the map's. */
async function reactionSaveRequest(
  campaignId: string,
  map: ReactionMap,
  tokens: readonly Token[],
  caster: Token,
  casterSheet: Record<string, unknown> | null,
  target: Token,
  targetSheet: Record<string, unknown> | null,
  action: CombatAction
): Promise<Parameters<typeof resolveSave>[0]> {
  const own = saveBonusOf(target, targetSheet, action.save!.ability);
  const aura = await auraFor(campaignId, map.id, target);
  return {
    source: combatant(caster, casterSheet),
    targets: [
      {
        ...resistingThisTurn(campaignId, target.id, combatant(target, targetSheet, getCombatState(campaignId).dodging, isRaging(campaignId, target.id))),
        saveBonus: own === null ? null : own + aura.bonus,
      },
    ],
    action,
    board: {
      heights: readTileHeights(map.tileHeights),
      feetPerSquare: map.feetPerSquare,
      diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
      others: tokens.filter((t) => t.id !== caster.id && t.id !== target.id && t.layer === caster.layer && !(t.hp && t.hp.current <= 0)).map(bystanderOn(map)),
      scenery: sceneryBefore(caster, map),
    },
  };
}

/** Shield: the +5 to Armor Class its caster keeps until the start of its next turn. */
function shielded<T extends { armorClass: number | null }>(campaignId: string, tokenId: string, creature: T): T {
  const up = getCombatState(campaignId).marks.some((mark) => mark.kind === 'shield' && mark.targetId === tokenId);
  return up && creature.armorClass !== null ? { ...creature, armorClass: creature.armorClass + SHIELD_BONUS } : creature;
}

/**
 * What the spells on a creature do to its numbers: the marks of the fight and the lasting spells on its token.
 * `castingFrom` is a caster starting a concentration spell, whose rolls are made as it casts: its concentration
 * has already ended then (the moment it starts casting, as the rules say), so the spells it held up (Bless,
 * Bane, Haste…) count no more, though their marks come off only once the cast goes through.
 */
export function spellEffectsOf(campaignId: string, token: Token, castingFrom: string | null = null): SpellEffects {
  return spellEffectsOn(token.id, marksAsCasting(getCombatState(campaignId).marks, castingFrom), lastingSpellsOf(token.metadata));
}

/** The marks of the fight as they stand once `casterId`'s concentration ends; unchanged without a caster. */
function marksAsCasting(marks: WeaponMark[], casterId: string | null): WeaponMark[] {
  if (casterId === null || !marks.some((mark) => mark.kind === 'concentration' && mark.attackerId === casterId)) return marks;
  const without = marks.filter((mark) => !(mark.kind === 'concentration' && mark.attackerId === casterId));
  return lapsedSpellMarks(without, (spell) => findSpell(spell)?.concentration === true).kept;
}

/** The caster whose concentration a cast of `action` ends as it starts, or null for anything else. */
function concentrationCaster(action: CombatAction, casterId: string): string | null {
  return action.spell && findSpell(action.name)?.concentration === true ? casterId : null;
}

/** A creature's Armor Class with Mage Armor, Barkskin, Shield of Faith, Haste and Slow, and the notes that say so. */
function spellArmored<T extends { armorClass: number | null }>(
  campaignId: string,
  token: Token,
  sheet: Record<string, unknown> | null,
  creature: T,
  castingFrom: string | null = null
): T & { spellNotes: string[] } {
  const worn = sheet ? armorClassOf({ dex: 0, classes: [], features: [], equipped: readInventory(sheet).filter((item) => item.equipped).map((item) => item.name) }) : null;
  const armored = armorWithSpells(creature.armorClass, spellEffectsOf(campaignId, token, castingFrom), {
    dex: abilityModifierOf(token, sheet, 'dex') ?? 0,
    armored: worn?.armor != null,
    shield: worn?.shield === true,
  });
  return { ...creature, armorClass: armored.armorClass, spellNotes: armored.notes };
}

/** Bless, Bane, Haste and Slow on a creature's saving throw with `ability`, the d4s rolled now. */
export function spellSave(campaignId: string, token: Token, ability: Ability, castingFrom: string | null = null): ReturnType<typeof saveWithSpells> {
  const spelled = saveWithSpells(spellEffectsOf(campaignId, token, castingFrom), ability);
  return staggeredSave(campaignId, token.id) ? { ...spelled, disadvantage: true, note: [spelled.note, 'Staggering Blow'].filter(Boolean).join(', ') } : spelled;
}

/** What a creature's spells do to its save, with the Advantage its species gives it. */
function withSpeciesTrait(spelled: ReturnType<typeof saveWithSpells>, sheet: Record<string, unknown> | null, ability: Ability, conditions: readonly string[]): ReturnType<typeof saveWithSpells> {
  const trait = speciesSaveAdvantage(sheet, ability, conditions);
  return trait ? { ...spelled, advantage: true, note: [spelled.note, trait].filter(Boolean).join(', ') } : spelled;
}

/** A save's mode with the Advantage or Disadvantage a creature's spells give it. */
export function withSpellMode(mode: RollMode, spelled: { advantage: boolean; disadvantage?: boolean }): RollMode {
  return rollMode(mode === 'advantage' || spelled.advantage, mode === 'disadvantage' || spelled.disadvantage === true);
}

/**
 * Shield: a creature hit by an attack roll that +5 to its Armor Class would
 * turn into a miss, with the spell prepared, a slot and its reaction, is asked
 * before the damage is shown. The slot it casts it with (the lowest it has
 * left, since a higher one adds nothing), or the stat block's use, or null.
 */
async function offerShield(
  io: Server,
  campaignId: string,
  attacker: Token,
  target: Token,
  targetSheet: Record<string, unknown> | null,
  actionName: string,
  hit: AttackResult
): Promise<ReactionCast | null> {
  if (!shieldTurnsHit(hit.outcome)) return null;
  // Already up: its +5 is in the Armor Class the roll met.
  if (getCombatState(campaignId).marks.some((mark) => mark.kind === 'shield' && mark.targetId === target.id)) return null;
  const [cast] = reactionCasts(campaignId, target, targetSheet, SHIELD);
  if (cast === undefined) return null;
  const choice = await askReaction(io, campaignId, {
    token: target,
    text: `${attacker.name}'s ${actionName} hits ${target.name} (${hit.outcome.roll.total} against AC ${hit.outcome.armorClass}). Shield would make it a miss.`,
    options: [cast.option],
  });
  return choice === cast.option ? cast : null;
}

/**
 * Counterspell: as a creature casts a spell from its sheet with a Verbal,
 * Somatic or Material component, each creature on another side with
 * Counterspell prepared, a slot of level 3 or higher and its reaction, within
 * 60 feet and seeing the caster, is asked once. A yes spends its lowest such
 * slot and its reaction, and the caster makes a Constitution save against its
 * spell save DC. The log line when the spell dissipates (the cast ends there:
 * its action is spent, its slot kept), or null when the cast goes on.
 */
export async function offerCounterspell(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: ReactionMap,
  tokens: readonly Token[],
  caster: Token,
  casterSheet: Record<string, unknown> | null,
  action: CombatAction,
  subtle = false
): Promise<string | null> {
  if (!socket.userId || !counterable(action, subtle) || hiddenFromPlayers(caster)) return null;
  const side = sideOf({ type: caster.type ?? 'npc', disposition: caster.disposition ?? null });
  for (const reactor of tokens) {
    if (reactor.id === caster.id || reactor.layer !== caster.layer || (!reactor.characterId && !reactor.statBlock)) continue;
    const other = sideOf({ type: reactor.type ?? 'npc', disposition: reactor.disposition ?? null });
    if (side === null || other === null || other === side) continue;
    const sheet = await sheetOf(reactor, campaignId);
    const [cast] = reactionCasts(campaignId, reactor, sheet, COUNTERSPELL);
    const dc = cast?.dc;
    if (cast === undefined || typeof dc !== 'number' || !seesForReaction(reactor, caster, map)) continue;
    const counter: CombatAction = {
      name: COUNTERSPELL,
      cost: 'reaction',
      source: 'spell',
      rangeFeet: REACTION_SPELL_FEET,
      save: { ability: 'con', dc, damage: [], halfOnSuccess: false },
    };
    const request = await reactionSaveRequest(campaignId, map, tokens, reactor, sheet, caster, casterSheet, counter);
    // Out of range, behind total cover, or a caster with no save to roll: not asked.
    if (!resolveSave(request, () => 10).ok) continue;
    const option = cast.option;
    const choice = await askReaction(io, campaignId, {
      token: reactor,
      text: `${caster.name} casts ${action.name} within ${REACTION_SPELL_FEET} feet of ${reactor.name}.`,
      options: [option],
    });
    if (choice !== option) continue;
    const undo = await prepareUndo(campaignId, map.id, [reactor.characterId, caster.characterId]);
    if (!(await spendReactionCast(io, campaignId, socket.userId, map.id, reactor, cast))) continue;
    await spendReaction(io, campaignId, reactor.id);
    const result = resolveSave(request);
    if (!result.ok) continue;
    const countered = !result.targets[0].outcome.success;
    const summary = `${reactor.name} casts ${option} at ${caster.name}'s ${action.name}; ${result.summary}; ${
      countered ? `${action.name} dissipates: the action is spent, and no spell slot${action.perDay ? ' or use a day' : ''}` : `${action.name} is cast`
    }`;
    await logRoll(io, socket, campaignId, saveBreakdown(result, counter), reactor.name, summary, hiddenFromPlayers(reactor));
    commitUndo(campaignId, undo, summary);
    if (countered) return summary;
  }
  return null;
}

/**
 * Hellish Rebuke: once an action is settled, a creature it damaged that has
 * the spell prepared, a slot and its reaction, and sees the one that damaged
 * it within 60 feet, is asked which slot to rebuke with. That creature makes
 * a Dexterity save against the caster's spell save DC: 2d10 Fire damage, 1d10
 * more for each slot level above 1, half on a success.
 */
async function offerHellishRebuke(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: ReactionMap,
  source: Token,
  damaged: Token,
  dealt: number
): Promise<void> {
  if (dealt <= 0 || !socket.userId || (!damaged.characterId && !damaged.statBlock) || source.id === damaged.id || source.layer !== damaged.layer) return;
  if (hiddenFromPlayers(source) || !seesForReaction(damaged, source, map)) return;
  // The sheet and the map as the damage left them: a creature at 0 Hit Points rebukes nothing.
  const sheet = await sheetOf(damaged, campaignId);
  const fresh = await prisma.map.findUnique({ where: { id: map.id } });
  const tokens = fresh ? readTokens(fresh.tokens) : [];
  // A stat block's uses and Hit Points as the damage left them.
  const casts = reactionCasts(campaignId, tokens.find((t) => t.id === damaged.id) ?? damaged, sheet, HELLISH_REBUKE);
  const dc = casts[0]?.dc;
  const struck = tokens.find((t) => t.id === source.id);
  if (casts.length === 0 || typeof dc !== 'number' || !struck || (struck.hp && struck.hp.current <= 0)) return;
  const struckSheet = await sheetOf(struck, campaignId);
  const rebuke = (level: number): CombatAction => ({
    name: HELLISH_REBUKE,
    cost: 'reaction',
    source: 'spell',
    rangeFeet: REACTION_SPELL_FEET,
    save: { ability: 'dex', dc, damage: [hellishRebukeDamage(level)], halfOnSuccess: true },
  });
  const request = await reactionSaveRequest(campaignId, map, tokens, damaged, sheet, struck, struckSheet, rebuke(casts[0].level));
  if (!resolveSave(request, () => 10).ok) return;
  const choice = await askReaction(io, campaignId, {
    token: damaged,
    text: `${source.name} deals ${dealt} damage to ${damaged.name} from within ${REACTION_SPELL_FEET} feet.`,
    options: casts.map((cast) => cast.option),
    standing: 'yes',
  });
  const cast = casts.find((way) => way.option === choice);
  if (!cast) return;
  const undo = await prepareUndo(campaignId, map.id, [damaged.characterId, struck.characterId]);
  if (!(await spendReactionCast(io, campaignId, socket.userId, map.id, damaged, cast))) return;
  await spendReaction(io, campaignId, damaged.id);
  const action = rebuke(cast.level);
  const result = resolveSave({ ...request, action });
  if (!result.ok) return;
  const [target] = result.targets;
  const endured = await applyDealt(io, campaignId, map.id, [{ token: struck, sheet: struckSheet, dealt: target.dealt, hp: target.hp }]);
  const summary = [`${damaged.name} casts ${cast.option}`, result.summary, ...endured].join('; ');
  await logRoll(io, socket, campaignId, saveBreakdown(result, action), damaged.name, summary, hiddenFromPlayers(damaged), savePlay(map.id, damaged.id, [struck.id], action, result));
  commitUndo(campaignId, undo, summary);
}

/**
 * Feather Fall: as a creature falls, it and then each creature on its side
 * that sees it within 60 feet, with the spell prepared, a slot and its
 * reaction, is asked before the damage is shown. Who casts it and with which
 * slot (the lowest left), or null.
 */
async function offerFeatherFall(
  io: Server,
  campaignId: string,
  map: ReactionMap,
  tokens: readonly Token[],
  faller: Token,
  feet: number
): Promise<{ caster: Token; cast: ReactionCast } | null> {
  const side = sideOf({ type: faller.type ?? 'npc', disposition: faller.disposition ?? null });
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const near = tokens.filter(
    (t) =>
      t.id !== faller.id &&
      t.layer === faller.layer &&
      side !== null &&
      sideOf({ type: t.type ?? 'npc', disposition: t.disposition ?? null }) === side &&
      distanceFeet(standing(t), standing(faller), board) <= REACTION_SPELL_FEET &&
      seesForReaction(t, faller, map)
  );
  for (const caster of [faller, ...near]) {
    if (!caster.characterId && !caster.statBlock) continue;
    const [cast] = reactionCasts(campaignId, caster, await sheetOf(caster, campaignId), FEATHER_FALL);
    if (cast === undefined) continue;
    const choice = await askReaction(io, campaignId, { token: caster, text: `${faller.name} falls ${feet} ft.`, options: [cast.option] });
    if (choice === cast.option) return { caster, cast };
  }
  return null;
}

/** Put a condition on a token of the map, if it does not carry it already, and tell the table. */
export async function giveCondition(io: Server, campaignId: string, mapId: string, tokenId: string, condition: string): Promise<void> {
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const token = list.find((t) => t.id === tokenId);
    const carried = token?.conditions ?? [];
    if (!token || carried.some((name) => name.toLowerCase() === condition.toLowerCase())) return null;
    token.conditions = [...carried, condition];
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (updated) {
    await bestEffort('map after a condition', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
    // What an Incapacitated creature cannot keep: Rage, a Wild Shape form, Draconic Flight.
    const token = canAct(readConditions([condition])) ? undefined : readTokens(updated.tokens).find((entry) => entry.id === tokenId);
    const ended = token ? await endWhenIncapacitated(io, campaignId, mapId, token) : [];
    if (ended.length > 0) await tellTable(io, campaignId, `${token!.name}: ${ended.join('; ')}`, hiddenFromPlayers(token!) || fogHides(updated, token!, token!.controlledBy));
  }
}

/** Move a shoved token one square straight away from the one that shoved it. False when the board's edge leaves it where it is. */
export async function pushToken(
  io: Server,
  campaignId: string,
  map: { id: string; width: number; height: number },
  pusher: Token,
  target: Token,
  squares = 1
): Promise<boolean> {
  const size = (token: Token) => ({ width: token.size?.width ?? 1, height: token.size?.height ?? 1 });
  let to = { ...target.position };
  for (let step = 0; step < squares; step++) {
    to = pushedTo({ ...pusher.position, ...size(pusher) }, { ...to, ...size(target) }, { cols: map.width, rows: map.height });
  }
  if (to.x === target.position.x && to.y === target.position.y) return false;
  const updated = await withMapsLocked([map.id], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: map.id } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const token = list.find((t) => t.id === target.id);
    if (!token) return null;
    token.position = to;
    return tx.map.update({ where: { id: map.id }, data: { tokens: toJson(list) } });
  });
  if (!updated) return false;
  await bestEffort('map after a shove', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  return true;
}

/**
 * What the attack's weapon mastery does, for a character whose sheet marks
 * the weapon as one it uses and lists Weapon Mastery among its features:
 * Topple, Push and Graze are applied here. Answers a line for the log, or
 * null when nothing happened.
 */
async function applyMastery(
  io: Server,
  campaignId: string,
  map: { id: string; width: number; height: number; feetPerSquare: number },
  action: CombatAction,
  attackerToken: Token,
  attackerSheet: Record<string, unknown> | null,
  targetToken: Token,
  targetSheet: Record<string, unknown> | null,
  result: { outcome: { hit: boolean }; dealt: number },
  defences: Defences | undefined
): Promise<string | null> {
  if (!action.mastery || !action.weapon || !attackerSheet || !hasWeaponMastery(readFeatures(attackerSheet))) return null;
  const modifier = weaponModifier(action.weapon, {
    str: abilityModifierOf(attackerToken, attackerSheet, 'str') ?? 0,
    dex: abilityModifierOf(attackerToken, attackerSheet, 'dex') ?? 0,
  });
  const effect = masteryEffect(
    action.mastery,
    { hit: result.outcome.hit, dealt: result.dealt },
    { modifier, proficiencyBonus: proficiencyBonusOf(attackerToken, attackerSheet) },
    { squares: targetToken.size?.width ?? 1 },
    action.weapon,
    map.feetPerSquare
  );
  if (!effect) return null;
  if (effect.kind === 'topple') {
    const bonus = saveBonusOf(targetToken, targetSheet, 'con') ?? 0;
    const state = readConditions(targetToken.conditions ?? []);
    const modifiers = saveModifiers(state, 'con');
    const save = savingThrow({ bonus: bonus + modifiers.penalty, dc: effect.dc, mode: modifiers.mode, autoFail: modifiers.autoFail });
    const rolled = save.roll ? `${save.roll.total}` : 'no roll';
    if (save.success) return `Topple: ${targetToken.name} saves (Constitution ${rolled} vs DC ${effect.dc})`;
    await giveCondition(io, campaignId, map.id, targetToken.id, 'Prone');
    return `Topple: ${targetToken.name} fails (Constitution ${rolled} vs DC ${effect.dc}) and is Prone`;
  }
  if (effect.kind === 'mark') {
    addMark(campaignId, { kind: effect.mark, attackerId: attackerToken.id, targetId: targetToken.id });
    return effect.mark === 'sap'
      ? `Sap: ${targetToken.name} has Disadvantage on its next attack roll`
      : effect.mark === 'slow'
        ? `Slow: ${targetToken.name}'s Speed is 10 ft less`
        : `Vex: ${attackerToken.name} has Advantage on its next attack roll against ${targetToken.name}`;
  }
    if (effect.kind === 'push') {
    const moved = await pushToken(io, campaignId, map, attackerToken, targetToken, effect.squares);
    return moved ? `Push: ${targetToken.name} is pushed ${effect.squares * map.feetPerSquare} ft` : `Push: ${targetToken.name} has nowhere to be pushed`;
  }
  const type = (DAMAGE_TYPES as readonly string[]).includes(effect.type) ? (effect.type as DamageType) : null;
  const dealt = type ? adjustedDamage({ amount: effect.damage, type }, defences ?? {}) : effect.damage;
  if (dealt <= 0) return `Graze: ${targetToken.name} takes no damage`;
  const hp = targetSheet ? null : targetToken.hp ? applyDamage(targetToken.hp, [{ amount: dealt, type: 'force' }]).hp : null;
  await applyDealt(io, campaignId, map.id, [{ token: targetToken, sheet: targetSheet, dealt, hp }]);
  return `Graze: ${targetToken.name} takes ${dealt} ${effect.type} damage`;
}

/**
 * Keep a lasting mastery in the fight. A Vex made on the attacker's own turn
 * runs to the end of its next one; one made off its turn, to the end of the
 * coming one. A creature is Slowed by one weapon at most (Frost's Chill, named
 * in `action`, counts beside it), and a new mark of a
 * kind replaces the attacker's old one on the same target. The table hears of
 * it with the next send of the combat state.
 */
export function addMark(campaignId: string, mark: { kind: WeaponMark['kind']; attackerId: string; targetId: string; action?: string }): void {
  const combat = getCombatState(campaignId);
  if (!combat.active) return;
  const own = combat.currentTokenId === mark.attackerId;
  const others = combat.marks.filter(
    (kept) =>
      !(kept.kind === mark.kind && kept.targetId === mark.targetId && kept.action === mark.action && (mark.kind === 'slow' || kept.attackerId === mark.attackerId))
  );
  combat.marks = [...others, { ...mark, turnEndsLeft: (mark.kind === 'vex' || mark.kind === 'rage' || mark.kind === 'studied') && own ? 2 : 1 }];
  setCombatState(campaignId, combat);
}

/** An attack on the barbarian's own turn keeps its Rage going to the end of its next turn. */
function keepRaging(campaignId: string, tokenId: string): void {
  const combat = getCombatState(campaignId);
  // A Persistent Rage has longer left than an extension gives.
  combat.marks = combat.marks.map((mark) =>
    mark.kind === 'rage' && mark.attackerId === tokenId ? { ...mark, turnEndsLeft: Math.max(mark.turnEndsLeft, 2) } : mark
  );
  setCombatState(campaignId, combat);
}

/** The modifier of the ability a sheet's weapon attack is made with: Dexterity for a ranged weapon, the better for a Finesse one. */
function weaponModifierOf(action: CombatAction, token: Token, sheet: Record<string, unknown>): number {
  const str = abilityModifierOf(token, sheet, 'str') ?? 0;
  const dex = abilityModifierOf(token, sheet, 'dex') ?? 0;
  return action.weapon ? weaponModifier(action.weapon, { str, dex }) : action.attack?.kind === 'ranged' ? dex : str;
}

/** Whether an attack uses Strength: an Unarmed Strike, or a melee weapon attack that is not made with Dexterity. */
function usesStrength(action: CombatAction, token: Token, sheet: Record<string, unknown>): boolean {
  if (action.unarmed === 'damage') return true;
  if (action.castingAbility) return false;
  if (action.attack?.kind !== 'melee' || action.source === 'spell') return false;
  if (!action.weapon) return true;
  const str = abilityModifierOf(token, sheet, 'str') ?? 0;
  const dex = abilityModifierOf(token, sheet, 'dex') ?? 0;
  // A Finesse weapon uses the better of the two: a Strength attack when Strength is that one.
  return weaponModifier(action.weapon, { str, dex }) === str;
}

/** The marks an attack roll used: they go. */
function useMarks(campaignId: string, used: ReadonlyArray<WeaponMark | undefined>): void {
  const combat = getCombatState(campaignId);
  combat.marks = combat.marks.filter((mark) => !used.some((gone) => gone && gone.kind === mark.kind && gone.attackerId === mark.attackerId && gone.targetId === mark.targetId));
  setCombatState(campaignId, combat);
}

/** Take a condition off a token of the map, and tell the table. */
export async function takeCondition(io: Server, campaignId: string, mapId: string, tokenId: string, condition: string): Promise<void> {
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const token = list.find((t) => t.id === tokenId);
    const kept = (token?.conditions ?? []).filter((name) => name.toLowerCase() !== condition.toLowerCase());
    if (!token || kept.length === (token.conditions ?? []).length) return null;
    token.conditions = kept;
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (updated) {
    await bestEffort('map after a condition', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  }
}

/**
 * Spend one spell slot of `level` on a character's sheet and tell the table.
 * False when the sheet has none left there by the time it is asked, which a
 * second cast sent at the same moment can bring about; 'kept' when a feature
 * keeps the slot. A spell cast with it goes through payForCast (slotCasts.ts).
 */
export async function spendSlot(campaignId: string, userId: string, characterId: string, level: number, casting = true): Promise<boolean | 'kept'> {
  let recalled = '';
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const spent = fresh ? withSlotSpent((fresh.data ?? {}) as SheetSpellcasting, level) : null;
    if (!spent || !fresh) return null;
    // Boon of Spell Recall: a slot of level 1–4 is kept when a d4 comes up its level.
    if (casting && level <= 4 && hasFeat(readFeatures(spent as Record<string, unknown>), 'Boon of Spell Recall')) {
      const rolled = rollDie(4);
      if (rolled === level) {
        recalled = `Boon of Spell Recall (1d4: ${rolled}): ${fresh.name}'s level ${level} spell slot is not expended`;
        return fresh;
      }
    }
    return tx.character.update({ where: { id: characterId }, data: { data: toJson(spent) } });
  });
  if (!updated) return false;
  if (recalled) {
    await sendSystemMessage(campaignId, recalled);
    return 'kept';
  }
  await bestEffort('sheet after a spell slot was spent', () =>
    emitCharacterUpdated(campaignId, updated, { characterId, userId, tokensChanged: false })
  );
  return true;
}

/** On its own turn, what a combatant just did is its action, if it had not taken one. */
export async function spendAction(io: Server, campaignId: string, tokenId: string, name: string, countsAsAttack = false): Promise<void> {
  const combat = getCombatState(campaignId);
  if (someoneActing(combat) && combat.currentTokenId === tokenId && combat.turn) {
    const turn = combat.turn;
    const action = turn.action ?? name;
    // An attack counts towards the Attack action's attacks only while that is the action taken.
    const attacks = countsAsAttack && action === 'Attack' ? turn.attacks + 1 : turn.attacks;
    if (action !== turn.action || attacks !== turn.attacks) {
      combat.turn = { ...turn, action, attacks };
      setCombatState(campaignId, combat);
    }
  }
  await resendInitiativeState(io, campaignId);
}

/** On its own turn, the combatant's Bonus Action is spent. */
export function spendBonusAction(campaignId: string, tokenId: string): void {
  const now = getCombatState(campaignId);
  if (someoneActing(now) && now.currentTokenId === tokenId && now.turn) {
    now.turn = { ...now.turn, bonusAction: true };
    setCombatState(campaignId, now);
  }
}

/**
 * A class feature taken as a Bonus Action that changes the turn: Cunning
 * Action's Dash or Disengage, a Monk's Flurry of Blows, Patient Defense or
 * Step of the Wind, with the Focus Point it costs. On the creature's own turn,
 * with its Bonus Action left. Heightened Focus adds a third Flurry of Blows
 * strike, and Temporary Hit Points to Patient Defense taken with a Focus Point.
 */
async function takeTurnFeature(
  io: Server,
  campaignId: string,
  token: Token,
  characterId: string,
  feature: TurnFeature,
  options: { as?: 'Dash' | 'Disengage'; focus?: true },
  ownTurn: boolean
): Promise<{ summary: string; left: number } | { refusal: string }> {
  if (!ownTurn) return { refusal: `${feature} is a Bonus Action on the creature’s own turn` };
  const effect = turnFeatureEffect(feature, options);
  if ('refusal' in effect) return effect;
  let left = 0;
  const spent = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const sheet = (fresh?.data ?? {}) as Record<string, unknown>;
    if (!fresh || !hasTurnFeature(sheet, feature)) return { refusal: `${token.name} has no ${feature}` };
    // Heightened Focus (Monk 10): a third Flurry of Blows strike, and Temporary Hit Points with Patient Defense.
    const heightened = hasFeature(readFeatures(sheet), 'Heightened Focus') ? { sides: martialArtsDie(sheet) } : null;
    const rush = feature === 'Adrenaline Rush';
    if (effect.focus === 0 && !rush) return { updated: null, heightened };
    const result = rush ? spendResource(sheet, feature) : spendResource(sheet, 'Focus Points', effect.focus);
    if (!result.ok) return { refusal: `${token.name}: ${result.reason}` };
    left = result.left;
    return { updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(result.sheet) } }), heightened };
  });
  if ('refusal' in spent) return { refusal: spent.refusal! };
  if (spent.updated) {
    const updated = spent.updated;
    await bestEffort('sheet after a Focus Point', () =>
      emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
    );
  }
  const combat = getCombatState(campaignId);
  if (combat.turn) {
    combat.turn = {
      ...combat.turn,
      bonusAction: true,
      dashes: combat.turn.dashes + (effect.dash ? 1 : 0),
      ...(effect.disengage ? { disengaged: true } : {}),
    };
  }
  if (effect.dodge) combat.dodging = [...combat.dodging.filter((id) => id !== token.id), token.id];
  setCombatState(campaignId, combat);
  const strikes = effect.strikes > 0 ? flurryStrikes(spent.heightened !== null && spent.heightened !== undefined) : 0;
  if (strikes > 0) turnAttacksOf(campaignId)?.flurry.set(token.id, strikes);
  await resendInitiativeState(io, campaignId);
  // Heightened Focus: Patient Defense with a Focus Point gives two rolls of the Martial Arts die in Temporary Hit Points.
  let temporary = '';
  if (feature === 'Patient Defense' && effect.focus > 0 && spent.heightened) {
    const rolled = rollDie(spent.heightened.sides) + rollDie(spent.heightened.sides);
    const kept = await giveTemporaryHitPoints(io, campaignId, characterId, rolled);
    temporary = `; Heightened Focus: ${rolled} Temporary Hit Points${kept > rolled ? ` (keeps the ${kept} it has)` : ''}`;
  }
  // Adrenaline Rush: Temporary Hit Points equal to the Orc's Proficiency Bonus.
  if (feature === 'Adrenaline Rush') {
    const kept = await giveTemporaryHitPoints(io, campaignId, characterId, adrenalineRush(spent.updated!.data as Record<string, unknown>));
    temporary = `; ${kept} Temporary Hit Points (${left} ${left === 1 ? 'use' : 'uses'} left)`;
  }
  const did = [
    ...(effect.dash ? ['Dash'] : []),
    ...(effect.disengage ? ['Disengage'] : []),
    ...(effect.dodge ? ['Dodge'] : []),
    ...(strikes > 0 ? [`${strikes} Unarmed Strikes`] : []),
  ].join(' and ');
  const cost = effect.focus > 0 ? ` (1 Focus Point, ${left} left)` : '';
  return { summary: `${token.name} uses ${feature}: ${did}${cost}${temporary}`, left };
}

/**
 * Lay on Hands: the paladin touches a creature within 5 feet (or itself) and
 * restores Hit Points from its pool, as many as `amount` but no more than the
 * creature is missing, and spends 5 points for each condition it ends:
 * Poisoned, and with Restoring Touch Blinded, Charmed, Deafened, Frightened,
 * Paralyzed or Stunned.
 */
async function layOnHands(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: PathMap & FoggedMap & { id: string; tokens: Parameters<typeof readTokens>[0]; tileHeights: Parameters<typeof readTileHeights>[0]; feetPerSquare: number; diagonalRule: string },
  paladin: Token,
  targetId: string,
  amount: number | undefined,
  cures: string[]
): Promise<{ summary: string; left: number } | { refusal: string }> {
  const target = readTokens(map.tokens).find((t) => t.id === targetId);
  if (!target || target.layer !== paladin.layer || keptFrom(socket, target, map)) {
    return { refusal: 'That creature is not on the map' };
  }
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  if (target.id !== paladin.id && distanceFeet(standing(paladin), standing(target), board) > 5) {
    return { refusal: `${target.name} is beyond the reach of a touch` };
  }
  const hidden = noClearPath(paladin, target, map);
  if (hidden) return { refusal: hidden };
  const lost = await deadToHeal(socket, campaignId, [target]);
  if (lost) return { refusal: lost };
  const targetSheet = await sheetOf(target, campaignId);
  let cost: number;
  // The conditions ended, 5 points each; Hit Points are restored with them only when an amount is given.
  let healed = 0;
  if (cures.length > 0) {
    const allowed = layOnHandsCures(await sheetOf(paladin, campaignId));
    for (const cure of cures) {
      if (!allowed.includes(cure)) return { refusal: `${paladin.name}'s Lay on Hands does not end the ${cure} condition` };
      if (!(target.conditions ?? []).some((name) => name.toLowerCase() === cure.toLowerCase())) return { refusal: `${target.name} is not ${cure}` };
    }
    if (amount !== undefined) {
      const hp = targetSheet ? extractCharacterHp(DND, targetSheet) : target.hp ?? null;
      healed = hp ? Math.min(amount, Math.max(0, hp.max - hp.current)) : 0;
    }
    cost = CURE_COST * cures.length + healed;
  } else {
    const hp = targetSheet ? extractCharacterHp(DND, targetSheet) : target.hp ?? null;
    if (!hp) return { refusal: `${target.name} tracks no Hit Points` };
    const missing = Math.max(0, hp.max - hp.current);
    if (missing === 0) return { refusal: `${target.name} is at its Hit Point maximum` };
    cost = Math.min(amount ?? missing, missing);
  }

  const characterId = paladin.characterId!;
  const spent = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return { refusal: `${paladin.name} has no D&D character sheet` };
    const result = spendResource((fresh.data ?? {}) as Record<string, unknown>, 'Lay on Hands', cost);
    if (!result.ok) return { refusal: `${paladin.name}: ${result.reason}` };
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(result.sheet) } });
    return { updated, left: result.left };
  });
  if ('refusal' in spent) return { refusal: spent.refusal! };
  await bestEffort('sheet after Lay on Hands', () =>
    emitCharacterUpdated(campaignId, spent.updated, { characterId, userId: spent.updated.userId, tokensChanged: false })
  );

  if (cures.length > 0) {
    for (const cure of cures) await takeCondition(io, campaignId, map.id, target.id, cure);
    if (healed > 0) await healToken(io, campaignId, map.id, target, healed);
    const restored = healed > 0 ? ` and regains ${healed} Hit Points` : '';
    return { summary: `${paladin.name} uses Lay on Hands: ${target.name} is no longer ${cures.join(' or ')}${restored} (${spent.left} left)`, left: spent.left };
  }
  await healToken(io, campaignId, map.id, target, cost);
  return { summary: `${paladin.name} uses Lay on Hands: ${target.name} regains ${cost} Hit Points (${spent.left} left)`, left: spent.left };
}

/**
 * Preserve Life: a Life Domain Cleric's use of Channel Divinity restores five
 * times its Cleric level in Hit Points, divided as `shares` say among Bloodied
 * creatures within 30 feet (itself among them), none to more than half its
 * Hit Point maximum. Spends the use and the Magic action.
 */
async function dividePreserveLife(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: PathMap & FoggedMap & { id: string; tokens: Parameters<typeof readTokens>[0]; tileHeights: Parameters<typeof readTileHeights>[0]; feetPerSquare: number; diagonalRule: string },
  cleric: Token,
  actionIndex: number,
  shares: ReadonlyArray<{ targetId: string; amount: number }>,
  ack: SocketAck | null
): Promise<void> {
  const sheet = await sheetOf(cleric, campaignId);
  const action = actionsOf(cleric, sheet)[actionIndex];
  if (!action?.divide) return refuseRequest(socket, ack, 'Only Preserve Life divides Hit Points among creatures');
  const tokens = readTokens(map.tokens);
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const reach = action.rangeFeet ?? 30;
  const chosen: Token[] = [];
  for (const share of shares) {
    const token = tokens.find((t) => t.id === share.targetId);
    if (!token || token.layer !== cleric.layer || keptFrom(socket, token, map)) {
      return refuseRequest(socket, ack, 'That creature is not on the map');
    }
    if (chosen.some((other) => other.id === token.id)) return refuseRequest(socket, ack, `${token.name} is chosen twice`);
    if (token.id !== cleric.id && distanceFeet(standing(cleric), standing(token), board) > reach) {
      return refuseRequest(socket, ack, `${token.name} is beyond the ${reach} ft range of ${action.name}`);
    }
    const hidden = noClearPath(cleric, token, map);
    if (hidden) return refuseRequest(socket, ack, hidden);
    chosen.push(token);
  }
  const lost = await deadToHeal(socket, campaignId, chosen);
  if (lost) return refuseRequest(socket, ack, lost);
  const sheets = await Promise.all(chosen.map((token) => sheetOf(token, campaignId)));
  const plan = preserveLife(
    action.divide.pool,
    chosen.map((token, index) => ({
      name: token.name,
      hp: sheets[index] ? extractCharacterHp(DND, sheets[index]!) : (token.hp ?? null),
      amount: shares[index].amount,
    }))
  );
  if ('error' in plan) return refuseRequest(socket, ack, plan.error);

  const undo = await prepareUndo(campaignId, map.id, [cleric.characterId, ...chosen.map((token) => token.characterId)]);
  for (const [index, token] of chosen.entries()) {
    if (plan.restored[index] > 0) await healToken(io, campaignId, map.id, token, plan.restored[index]);
  }
  if (action.channel) await spendSheetUse(campaignId, cleric, action.channel);
  await spendAction(io, campaignId, cleric.id, 'Magic');
  const total = plan.restored.reduce((sum, amount) => sum + amount, 0);
  const summary = `${action.name}, a use of Channel Divinity: ${chosen.map((token, index) => `${token.name} regains ${plan.restored[index]} Hit Points`).join(', ')}`;
  await logRoll(
    io,
    socket,
    campaignId,
    {
      expression: String(total),
      total,
      breakdown: { expression: String(total), rolls: plan.restored.map((value) => ({ type: 'modifier' as const, value })), total, formula: `${plan.restored.join(' + ')} = ${total}` },
    },
    cleric.name,
    summary,
    hiddenFromPlayers(cleric) || chosen.some(hiddenFromPlayers),
    healPlay(map.id, cleric.id, chosen.map((token, index) => [token.id, plan.restored[index]]))
  );
  commitUndo(campaignId, undo, summary);
  ack?.({ ok: true, summary, healed: total, restored: chosen.map((token, index) => ({ tokenId: token.id, healed: plan.restored[index] })) });
  logger.debug('combat.heal', { campaignId, casterId: cleric.id, shares: shares.length, healed: total });
}

/**
 * A creature's Hit Point maximum and current Hit Points raised (or, negative, lowered) together: Aid, on its sheet
 * or on its token. The current Hit Points never go above the new maximum.
 */
export async function raiseHitPoints(io: Server, campaignId: string, mapId: string, token: Token, amount: number): Promise<void> {
  if (amount === 0) return;
  const characterId = token.characterId;
  if (characterId) {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id: characterId } });
      const sheet = (fresh?.data ?? {}) as Record<string, unknown>;
      const hp = (sheet.hp ?? {}) as { current?: number; maximum?: number; temporary?: number };
      if (!fresh || typeof hp.maximum !== 'number') return null;
      const maximum = Math.max(1, hp.maximum + amount);
      const current = Math.min(maximum, Math.max(0, (typeof hp.current === 'number' ? hp.current : hp.maximum) + amount));
      return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, hp: { ...hp, maximum, current } }) } });
    });
    if (!updated) return;
    const hp = extractCharacterHp(DND, (updated.data ?? {}) as Record<string, unknown>);
    if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp });
    await bestEffort('sheet after Aid', () => emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false }));
    return;
  }
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const found = list.find((t) => t.id === token.id);
    if (!found?.hp) return null;
    const max = Math.max(1, found.hp.max + amount);
    found.hp = { ...found.hp, max, current: Math.min(max, Math.max(0, found.hp.current + amount)) };
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (updated) await bestEffort('map after Aid', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
}

/** Temporary Hit Points for a creature, on its sheet or on its token: the larger of what it has and what it gains. */
export async function giveTemporaryHitPointsTo(io: Server, campaignId: string, mapId: string, token: Token, amount: number): Promise<void> {
  if (token.characterId) {
    await giveTemporaryHitPoints(io, campaignId, token.characterId, amount);
    return;
  }
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const found = list.find((t) => t.id === token.id);
    if (!found?.hp) return null;
    found.hp = { ...found.hp, temp: Math.max(found.hp.temp ?? 0, amount) };
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (updated) await bestEffort('map after Temporary Hit Points', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
}

/**
 * A spell that helps the creatures it chooses (spellEffects.ts), cast through `combat.heal` with `targetIds`: up
 * to as many as the slot allows, each within range (the caster alone for Blur and False Life). A spell under
 * concentration starts the caster's concentration and marks each creature in the fight (outside one it is
 * refused); Mage Armor, Barkskin and Aid are kept on each token's metadata, Aid raising its Hit Points; False Life
 * gives its Temporary Hit Points at once. Spends the slot and the action or Bonus Action, after Counterspell.
 */
async function castBuff(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: ReactionMap & { tokens: Parameters<typeof readTokens>[0]; tileHeights: Parameters<typeof readTileHeights>[0] },
  caster: Token,
  actionIndex: number,
  slotLevel: number | undefined,
  targetIds: readonly string[],
  choices: { skill?: string; damageType?: string; metamagic?: MetamagicChoice },
  ack: SocketAck | null
): Promise<void> {
  const sheet = await sheetOf(caster, campaignId);
  const listed = actionsOf(caster, sheet)[actionIndex];
  if (!listed?.buff) return refuseRequest(socket, ack, 'That is not a spell the caster casts on creatures it chooses');
  const noUseLeft = dailyUseRefusal(caster, listed);
  if (noUseLeft) return refuseRequest(socket, ack, noUseLeft);
  const cast = castWithSlot(sheet as SheetSpellcasting | null, listed, slotLevel, raisedBy(choices.metamagic));
  if ('error' in cast) return refuseRequest(socket, ack, cast.error);
  const secondSlot = secondSlotRefusal(socket, campaignId, caster, cast.slotLevel);
  if (secondSlot) return refuseRequest(socket, ack, secondSlot);
  const meta = choices.metamagic ? castingMetamagic(campaignId, caster, sheet, cast.action, choices.metamagic, targetIds, cast.slotLevel) : null;
  if (meta && 'error' in meta) return refuseRequest(socket, ack, meta.error);
  const action = quickenedAction(cast.action, meta);
  const buff = action.buff ?? listed.buff;
  const spell = findSpell(action.spell?.id ?? action.name);
  if (!spell) return refuseRequest(socket, ack, `${action.name} is not a spell the VTT knows`);
  const tokens = readTokens(map.tokens);
  // Blur and False Life are the caster's own; the others choose up to as many creatures as the slot allows.
  const ids = buff.self ? [caster.id] : [...new Set(targetIds)];
  if (buff.self && targetIds.some((id) => id !== caster.id)) return refuseRequest(socket, ack, `${action.name} is cast on its caster alone`);
  if (ids.length === 0) return refuseRequest(socket, ack, `Choose the creatures ${action.name} is cast on`);
  if (ids.length > buff.maxTargets) {
    return refuseRequest(socket, ack, `${action.name} chooses ${buff.maxTargets} ${buff.maxTargets === 1 ? 'creature' : 'creatures'} at most at this level`);
  }
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const reach = action.rangeFeet ?? 5;
  const chosen: Token[] = [];
  for (const id of ids) {
    const token = tokens.find((t) => t.id === id);
    if (!token || token.layer !== caster.layer || keptFrom(socket, token, map)) return refuseRequest(socket, ack, 'That creature is not on the map');
    if (token.id !== caster.id && distanceFeet(standing(caster), standing(token), board) > reach) {
      return refuseRequest(socket, ack, `${token.name} is beyond the ${reach <= 5 ? 'touch' : `${reach} ft range`} of ${action.name}`);
    }
    const hidden = noClearPath(caster, token, map);
    if (hidden) return refuseRequest(socket, ack, hidden);
    chosen.push(token);
  }
  const sheets = await Promise.all(chosen.map((token) => sheetOf(token, campaignId)));
  // What the caster chooses as it casts: Guidance's skill, Resistance's damage type.
  if (buff.choice === 'skill' && !(choices.skill && isSkill(choices.skill))) return refuseRequest(socket, ack, `${action.name}: choose a skill`);
  if (buff.choice === 'damageType' && !(choices.damageType && (RESISTANCE_TYPES as readonly string[]).includes(choices.damageType))) {
    return refuseRequest(socket, ack, `${action.name}: choose Acid, Bludgeoning, Cold, Fire, Lightning, Necrotic, Piercing, Poison, Radiant, Slashing or Thunder`);
  }
  const detail = buff.choice === 'skill' ? choices.skill : buff.choice === 'damageType' ? choices.damageType : undefined;
  // Mage Armor: a creature who isn't wearing armor.
  if (spell.id === 'mage-armor') {
    const armored = chosen.find((_, index) => {
      const own = sheets[index];
      return own && armorClassOf({ dex: 0, classes: [], features: [], equipped: readInventory(own).filter((item) => item.equipped).map((item) => item.name) }).armor !== null;
    });
    if (armored) return refuseRequest(socket, ack, `${armored.name} is wearing armor, which Mage Armor needs it not to`);
  }
  const combat = getCombatState(campaignId);
  const ownTurn = someoneActing(combat) && combat.currentTokenId === caster.id && combat.turn !== null;
  if (ownTurn && action.cost === 'bonusAction' && combat.turn!.bonusAction && socket.role !== 'DM') {
    return refuseRequest(socket, ack, `${caster.name} has used its Bonus Action this turn`);
  }
  const spendCost = async () => {
    if (action.cost === 'bonusAction') {
      if (ownTurn) spendBonusAction(campaignId, caster.id);
      await resendInitiativeState(io, campaignId);
    } else await spendAction(io, campaignId, caster.id, 'Magic');
  };
  // Counterspell: a spell cast from the sheet can be answered before it takes effect.
  if (action.spell) {
    const countered = await offerCounterspell(io, socket, campaignId, map, tokens, caster, sheet, action, meta?.subtle);
    if (countered) {
      await spendCost();
      return void ack?.({ ok: true, summary: countered, countered: true });
    }
  }
  const undo = await prepareUndo(campaignId, map.id, [caster.characterId, ...chosen.map((token) => token.characterId)]);
  const unpaid = await payForCast(socket, campaignId, caster, action.name, cast.slotLevel);
  if (unpaid) return refuseRequest(socket, ack, unpaid);
  if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, caster.id, listed.name, listed.perDay))) {
    return refuseRequest(socket, ack, `${caster.name} has no use of ${listed.name} left today`);
  }
  if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, caster, listed.freeCast.resource as ResourceName))) {
    return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
  }
  if (meta) await spendMetamagic(campaignId, caster, meta);
  const level = (cast.slotLevel ?? spell.level) + raisedBy(choices.metamagic);
  const names = chosen.map((token) => token.name).join(', ');
  const lines: string[] = await endedByActing(io, campaignId, map.id, caster, 'cast');
  if (spell.id === 'false-life') {
    const life = falseLife(level);
    await giveTemporaryHitPointsTo(io, campaignId, map.id, caster, life.total);
    lines.push(`${caster.name} gains ${life.total} Temporary Hit Points (2d4 [${life.dice.join(', ')}] + ${life.bonus})`);
  } else if (spell.concentration) {
    const released = await releaseSpellConditions(io, campaignId, startConcentration(campaignId, caster.id, spell.name));
    addSpellMarks(campaignId, caster.id, spell.name, chosen.map((token) => token.id), {
      ...(detail ? { detail } : {}),
      ...(buff.amount !== undefined ? { amount: buff.amount } : {}),
    });
    // Kept on the caster's token for its time, and outside a fight on the creatures too, where no mark can be.
    const extra = { ...(detail ? { detail } : {}), ...(buff.amount !== undefined ? { amount: buff.amount } : {}) };
    await beginRunning(
      io,
      campaignId,
      map.id,
      caster.id,
      { spell: spell.name, spellId: spell.id, level, concentration: true, rounds: durationRounds(spell, level), ...(detail ? { detail } : {}) },
      combat.active ? [] : chosen.map((token) => ({ tokenId: token.id, effect: extra }))
    );
    lines.push(`${names}: under ${spell.name}${detail ? ` (${detail})` : ''} while ${caster.name} concentrates`, ...released);
  } else {
    // Mage Armor, Barkskin, Aid: kept on each token until a Long Rest; casting it again replaces the earlier casting.
    const amount = spell.id === 'aid' ? aidAmount(level) : undefined;
    for (const token of chosen) {
      const kept = lastingSpellsOf(token.metadata);
      const earlier = kept.find((entry) => entry.spell === spell.name);
      const entry: LastingSpell = { spell: spell.name, casterId: caster.id, ...(amount !== undefined ? { amount: Math.max(amount, earlier?.amount ?? 0) } : {}) };
      await setTokenMetadata(io, campaignId, map.id, token.id, 'spellEffects', [...kept.filter((other) => other.spell !== spell.name), entry]);
      if (amount !== undefined) {
        const raised = Math.max(0, amount - (earlier?.amount ?? 0));
        await raiseHitPoints(io, campaignId, map.id, token, raised);
        lines.push(raised > 0 ? `${token.name}'s Hit Point maximum and current Hit Points rise by ${raised}` : `${token.name} already has as much from Aid`);
      }
    }
    if (amount === undefined) lines.push(`${names}: under ${spell.name} until a Long Rest`);
  }
  lines.push(...(await extendCasting(io, campaignId, map.id, caster.id, action, meta)));
  await spendCost();
  const summary = `${caster.name} casts ${action.name}${cast.slotLevel !== null ? ` (level ${cast.slotLevel})` : ''}: ${lines.join('; ')}`;
  commitUndo(campaignId, undo, summary);
  const unseen = [caster, ...chosen].some((token) => hiddenFromPlayers(token) || fogHides(map, token, token.controlledBy));
  await tellTable(io, campaignId, summary, unseen, castPlay(map.id, caster.id, chosen.map((token) => token.id)));
  ack?.({ ok: true, summary });
  logger.debug('combat.heal', { campaignId, casterId: caster.id, buff: spell.id, targets: ids.length });
}

/**
 * Magic Missile: darts that strike with no attack roll and no saving throw,
 * divided among the targets as `darts` say (all at one target when left out),
 * each within range and not behind total cover. Spends the slot and the Magic
 * action (the Bonus Action with Quickened Spell).
 */
async function castDarts(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: ReactionMap,
  tokens: readonly Token[],
  caster: Token,
  sheet: Record<string, unknown> | null,
  targets: readonly Token[],
  action: CombatAction,
  listed: CombatAction,
  slotLevel: number | null,
  darts: readonly number[] | undefined,
  meta: Metamagic | null,
  evoker: EvokerCasting,
  ack: SocketAck | null
): Promise<void> {
  const count = action.darts?.count ?? 0;
  if (!darts && targets.length !== 1) return refuseRequest(socket, ack, `Say how many of the ${count} darts strike each creature`);
  const sheets = await Promise.all(targets.map((token) => sheetOf(token, campaignId)));
  const involved = new Set([caster.id, ...targets.map((token) => token.id)]);
  const thrown = resolveDarts({
    source: combatant(caster, sheet),
    targets: targets.map((token, index) => ({
      ...combatant(token, sheets[index], getCombatState(campaignId).dodging, isRaging(campaignId, token.id)),
      darts: darts ? darts[index] : count,
    })),
    action,
    board: {
      heights: readTileHeights(map.tileHeights),
      feetPerSquare: map.feetPerSquare,
      diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
      others: tokens.filter((t) => !involved.has(t.id) && t.layer === caster.layer && !(t.hp && t.hp.current <= 0)).map(bystanderOn(map)),
      scenery: sceneryBefore(caster, map),
    },
    bonus: evoker.empowered,
    maximum: evoker.overchannel,
  });
  if (!thrown.ok) return refuseRequest(socket, ack, thrown.reason);
  // Counterspell: the spell can be answered before it takes effect.
  const countered = await offerCounterspell(io, socket, campaignId, map, tokens, caster, sheet, action);
  if (countered) {
    if (meta?.quickened) {
      spendBonusAction(campaignId, caster.id);
      await resendInitiativeState(io, campaignId);
    } else await spendAction(io, campaignId, caster.id, 'Magic');
    return void ack?.({ ok: true, summary: countered, countered: true, targets: [] });
  }
  // Shield: a creature targeted by Magic Missile takes no damage from it. One whose Shield is up already takes
  // none; one that could cast it is asked, before the damage is shown.
  const shieldNotes = new Map<number, string>();
  const shieldSlots = new Map<number, ReactionCast>();
  for (const [index, token] of targets.entries()) {
    if (thrown.targets[index].dealt <= 0) continue;
    if (getCombatState(campaignId).marks.some((mark) => mark.kind === 'shield' && mark.targetId === token.id)) {
      shieldNotes.set(index, `${token.name}'s ${SHIELD} stops the darts: no damage`);
      continue;
    }
    const [slot] = reactionCasts(campaignId, token, sheets[index], SHIELD);
    if (slot === undefined) continue;
    const option = slot.option;
    const struckBy = darts ? darts[index] : count;
    const choice = await askReaction(io, campaignId, {
      token,
      text: `${caster.name} casts ${action.name} at ${token.name}: ${struckBy} ${struckBy === 1 ? 'dart' : 'darts'}.`,
      options: [option],
    });
    if (choice !== option) continue;
    shieldSlots.set(index, slot);
    shieldNotes.set(index, `${token.name}'s ${option} stops the darts: no damage`);
  }
  const result = {
    ...thrown,
    targets: thrown.targets.map((target, index) =>
      shieldNotes.has(index) ? { ...target, dealt: 0, hp: combatant(targets[index], sheets[index]).hp, dropped: false, instantDeath: false } : target
    ),
    summary: [thrown.summary, ...shieldNotes.values()].join('; '),
  };

  const undo = await prepareUndo(campaignId, map.id, [caster.characterId, ...targets.map((token) => token.characterId)]);
  const unpaid = await payForCast(socket, campaignId, caster, action.name, slotLevel);
  if (unpaid) return refuseRequest(socket, ack, unpaid);
  if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, caster.id, listed.name, listed.perDay))) {
    return refuseRequest(socket, ack, `${caster.name} has no use of ${listed.name} left today`);
  }
  if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, caster, listed.freeCast.resource as ResourceName))) {
    return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
  }
  if (meta) await spendMetamagic(campaignId, caster, meta);
  // Shield cast: its slot, the reaction, and the +5 to Armor Class kept until the caster's next turn starts.
  for (const [index, slot] of shieldSlots) {
    await spendReactionCast(io, campaignId, socket.userId!, map.id, targets[index], slot);
    addMark(campaignId, { kind: 'shield', attackerId: targets[index].id, targetId: targets[index].id });
    await spendReaction(io, campaignId, targets[index].id);
  }
  const endured = await applyDealt(
    io,
    campaignId,
    map.id,
    result.targets.map((target, index) => ({ token: targets[index], sheet: sheets[index], dealt: target.dealt, hp: target.hp }))
  );
  const evokerLines = await settleEvoker(io, campaignId, map.id, caster, sheet, evoker, result.targets.some((target) => target.dealt > 0));
  evokerLines.push(...(await endedByActing(io, campaignId, map.id, caster, 'cast')));
  const summary = [result.summary, ...evokerLines, ...endured].join('; ');
  if (listed.cost === 'legendary') {
    spendLegendary(campaignId, caster.id);
    await resendInitiativeState(io, campaignId);
  } else if (meta?.quickened) {
    spendBonusAction(campaignId, caster.id);
    await resendInitiativeState(io, campaignId);
  } else await spendAction(io, campaignId, caster.id, 'Magic');
  const rolls = result.targets.flatMap((target) => target.rolls);
  const dice = rolls.flatMap((rolled) => rolled.dice);
  const flat = rolls.reduce((sum, rolled) => sum + rolled.bonus, 0);
  const total = rolls.reduce((sum, rolled) => sum + rolled.total, 0);
  const sides = action.darts?.damage.roll.sides ?? 4;
  const expression = `${dice.length}d${sides}${flat ? `+${flat}` : ''}`;
  await logRoll(
    io,
    socket,
    campaignId,
    {
      expression,
      total,
      breakdown: {
        expression,
        rolls: [
          { type: 'dice' as const, notation: `${dice.length}d${sides}`, count: dice.length, sides, results: dice, kept: dice, total: total - flat },
          ...(flat ? [{ type: 'modifier' as const, value: flat }] : []),
        ],
        total,
        formula: `[${dice.join(', ')}]${flat ? ` + ${flat}` : ''} = ${total}`,
      },
    },
    caster.name,
    summary,
    hiddenFromPlayers(caster) || targets.some(hiddenFromPlayers),
    { mapId: map.id, by: caster.id, move: 'bolt', types: ['force'], targets: result.targets.map(({ dealt }, index) => ({ id: targets[index].id, outcome: 'hit', amount: dealt })) }
  );
  commitUndo(campaignId, undo, summary);
  ack?.({
    ok: true,
    summary,
    targets: result.targets.map((target, index) => ({ tokenId: targets[index].id, saved: false, total: null, dealt: target.dealt })),
  });
  // Hellish Rebuke: a creature the darts damaged is asked, once the spell is settled.
  for (const [index, target] of result.targets.entries()) {
    await offerHellishRebuke(io, socket, campaignId, map, caster, targets[index], target.dealt);
  }
  logger.debug('combat.save', { campaignId, sourceId: caster.id, darts: count });
}

/** Why a player's healing cannot reach these creatures: the dead regain no Hit Points. The DM may still raise one. */
async function deadToHeal(socket: AuthenticatedSocket, campaignId: string, tokens: readonly Token[]): Promise<string | null> {
  if (socket.role === 'DM') return null;
  const dead = await deadAmong(campaignId, tokens);
  const found = tokens.find((token) => dead.has(token.id));
  return found ? `${found.name} is dead, and healing does not raise the dead` : null;
}

/** Give Hit Points back to a creature, on its sheet or on its token, and answer how many it was missing of them; a character healed from 0 starts its death saves afresh. */
export async function healToken(io: Server, campaignId: string, mapId: string, token: Token, amount: number): Promise<number> {
  const stopped = healingStopped(campaignId, token.id);
  if (stopped) {
    await tellTable(io, campaignId, `${token.name} can't regain Hit Points now (${stopped})`, hiddenFromPlayers(token));
    return 0;
  }
  let regained = 0;
  const characterId = token.characterId;
  if (characterId) {
    const healed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
      if (!fresh) return null;
      const change = applyHpDelta(DND, fresh.data, amount);
      if ('error' in change) return null;
      const before = extractCharacterHp(DND, (fresh.data ?? {}) as Record<string, unknown>)?.current ?? 1;
      const data = before <= 0 ? { ...change.data, deathSaves: { successes: 0, failures: 0 } } : change.data;
      const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
      regained = change.hp.current - Math.max(0, before);
      return { hp: change.hp, updated };
    });
    if (healed) {
      io.to(campaignId).emit('character.hp.updated', { characterId, hp: healed.hp });
      await bestEffort('sheet after healing', () =>
        emitCharacterUpdated(campaignId, healed.updated, { characterId, userId: healed.updated.userId, tokensChanged: false })
      );
    }
    return regained;
  }
  const updated = await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: mapId } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const found = list.find((t) => t.id === token.id);
    if (!found?.hp) return null;
    regained = Math.max(0, Math.min(amount, found.hp.max - found.hp.current));
    found.hp = { ...found.hp, current: Math.min(found.hp.max, found.hp.current + amount) };
    return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  });
  if (updated) {
    await bestEffort('map after healing', () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
  }
  return regained;
}

/**
 * Why a creature does not take a condition, or null: an Aura of Courage or of Devotion it stands in, a raging
 * Berserker's Mindless Rage, a Land Druid's Nature's Ward, or its stat block's Condition Immunities.
 */
export async function immunityTo(
  campaignId: string,
  mapId: string,
  target: Token,
  condition: string,
  from: { spell: boolean; creatureType?: string | null } = { spell: false }
): Promise<string | null> {
  const kept = wardedBySpell(lastingSpellsOf(target.metadata), condition, from);
  if (kept) return kept;
  // Heroism: "the creature is immune to the Frightened condition" while the spell lasts.
  if (condition.toLowerCase() === 'frightened' && getCombatState(campaignId).marks.some((mark) => mark.kind === 'spell' && mark.action === 'Heroism' && mark.targetId === target.id)) return 'Heroism';
  const warded = await auraImmunity(campaignId, mapId, target, condition);
  if (warded) return warded;
  if (await immuneWhileRaging(campaignId, target, condition)) return 'Mindless Rage';
  if (condition.toLowerCase() === 'poisoned' && target.characterId && naturesWard(await sheetOf(target, campaignId))) return "Nature's Ward";
  if (immuneByStatBlock(target.statBlock?.conditionImmunities, condition)) return 'Condition Immunities';
  return null;
}

/** A spell that gave a condition, for the mark that keeps it: its name, and the rest of `WeaponMark.spell`. */
type SpellLink = { name: string } & NonNullable<WeaponMark['spell']>;

/**
 * Give a creature the conditions an action's text gives it, those its size
 * allows, and say so for the log: "Ogre has the Grappled condition". One a
 * spell gave (`spell`) is marked with it, so that the spell's end takes it off.
 */
export async function applyRiders(
  io: Server,
  campaignId: string,
  mapId: string,
  source: Token,
  target: Token,
  riders: ConditionRider[],
  repeat?: { ability: Ability; dc: number },
  spell?: SpellLink
): Promise<string[]> {
  const size = sizeOfSquares(Math.max(target.size?.width ?? 1, target.size?.height ?? 1));
  const lines: string[] = [];
  for (const rider of riders.filter((entry) => fits(entry, size))) {
    // Aura of Courage, Aura of Devotion, Mindless Rage, Nature's Ward, a stat block's immunity: the condition does not take.
    const immune = await immunityTo(campaignId, mapId, target, rider.condition, { spell: spell !== undefined, creatureType: creatureTypeOf(source) });
    if (immune) {
      lines.push(`${target.name} is immune to the ${rider.condition} condition (${immune})`);
      continue;
    }
    await giveCondition(io, campaignId, mapId, target.id, rider.condition);
    // A condition tied to a turn is kept as a mark, and taken off when that turn starts or ends.
    const limit = turnLimit(rider);
    const combat = getCombatState(campaignId);
    const link = spell ? { action: spell.name, spell: { casterId: spell.casterId, mapId: spell.mapId, concentration: spell.concentration, ...(spell.onDamage ? { onDamage: spell.onDamage } : {}), ...(spell.then ? { then: spell.then } : {}) } } : {};
    const others = combat.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === target.id && mark.condition === rider.condition));
    if (!limit && rider.repeats && repeat && combat.active) {
      // Saved against again at the end of each of the target's turns.
      combat.marks = [...others, { kind: 'condition', attackerId: target.id, targetId: target.id, condition: rider.condition, ends: 'save', save: repeat, turnEndsLeft: 1, ...link }];
      setCombatState(campaignId, combat);
    } else if (limit && combat.active) {
      const whose = limit.whose === 'source' ? source.id : target.id;
      const ownTurn = combat.currentTokenId === whose;
      combat.marks = [
        ...others,
        { kind: 'condition', attackerId: whose, targetId: target.id, condition: rider.condition, ends: limit.ends, turnEndsLeft: limit.ends === 'end' && ownTurn ? 2 : 1, ...link },
      ];
      setCombatState(campaignId, combat);
    } else if (spell && combat.active) {
      // Until the spell ends: its caster's concentration, damage, or the table.
      combat.marks = [
        ...others,
        { kind: 'condition', attackerId: target.id, targetId: target.id, condition: rider.condition, ends: 'spell', turnEndsLeft: 1, ...(repeat ? { save: repeat } : {}), ...link },
      ];
      setCombatState(campaignId, combat);
    }
    lines.push(`${target.name} has the ${rider.condition} condition${rider.until ? ` until the ${rider.until}` : ''}`);
  }
  return lines;
}

/**
 * What a spell in the table of spellConditions.ts gives a creature that failed its save, or that its attack hit:
 * the conditions, marked to end as the spell says, and the log lines.
 */
async function applySpellConditions(
  io: Server,
  campaignId: string,
  mapId: string,
  caster: Token,
  target: Token,
  spell: Spell,
  row: SpellConditions,
  conditions: string[],
  save: { ability: Ability; dc: number } | undefined
): Promise<string[]> {
  // Sleep: a creature with Immunity to the Exhaustion condition, or that magic can't put to sleep, succeeds.
  if (row.exhaustionImmune && cannotBePutToSleep(await sheetOf(target, campaignId))) return [`${target.name} is unaffected by ${spell.name} (Trance)`];
  if (row.exhaustionImmune && immuneByStatBlock(target.statBlock?.conditionImmunities, 'Exhaustion')) {
    return [`${target.name} is unaffected by ${spell.name} (Immunity to the Exhaustion condition)`];
  }
  const link: SpellLink = {
    name: spell.name,
    casterId: caster.id,
    mapId,
    concentration: spell.concentration,
    ...(row.onDamage ? { onDamage: row.onDamage } : {}),
    ...(row.then ? { then: row.then } : {}),
  };
  const riders: ConditionRider[] = conditions.map((condition) => ({
    condition,
    ...(row.ends === 'repeat' ? { repeats: true } : {}),
    ...(row.ends === 'turn' ? { until: `${row.until} of ${caster.name}'s next turn` } : {}),
  }));
  if (!row.whileFirst) return applyRiders(io, campaignId, mapId, caster, target, riders, save, row.ends === 'none' ? undefined : link);
  // Hypnotic Pattern: the later conditions come with the first, and not without it.
  const first = await applyRiders(io, campaignId, mapId, caster, target, riders.slice(0, 1), save, link);
  if (first.some((line) => line.includes(' is immune to '))) return first;
  return [...first, ...(await applyRiders(io, campaignId, mapId, caster, target, riders.slice(1), save, link))];
}

/**
 * Take off the conditions of marks a spell's end released, and say so: "Goblin is no longer Paralyzed (Hold
 * Person ends)".
 */
export async function releaseSpellConditions(io: Server, campaignId: string, released: readonly WeaponMark[]): Promise<string[]> {
  const lines: string[] = [];
  for (const mark of released) {
    if (!mark.spell || !mark.condition) continue;
    await takeCondition(io, campaignId, mark.spell.mapId, mark.targetId, mark.condition);
    const map = await prisma.map.findUnique({ where: { id: mark.spell.mapId }, select: { tokens: true } });
    const name = map ? readTokens(map.tokens).find((t) => t.id === mark.targetId)?.name : undefined;
    lines.push(`${name ?? 'A creature'} is no longer ${mark.condition} (${mark.action} ends)`);
  }
  // The spells whose marks (Bless, Haste…) ended with the same concentration.
  lines.push(...(await settleSpellEnds(io, campaignId)));
  return lines;
}

/**
 * End spells their caster keeps going, for a reason other than its concentration breaking: their time is up, Dispel
 * Magic, the caster's word. The marks and areas of the fight go with what the map keeps.
 */
export async function endSpells(io: Server, campaignId: string, casterId: string, ended: readonly RunningSpell[]): Promise<string[]> {
  if (ended.length === 0) return [];
  const lines: string[] = [];
  const names = new Set(ended.map((entry) => entry.spell));
  const held = ended.find((entry) => entry.concentration);
  if (held && [held.spell, null].includes(concentrationOf(campaignId, casterId))) lines.push(...(await releaseSpellConditions(io, campaignId, endConcentration(campaignId, casterId))));
  const combat = getCombatState(campaignId);
  const released = combat.marks.filter((mark) => mark.kind === 'condition' && mark.spell?.casterId === casterId && names.has(mark.action ?? ''));
  const areas = (combat.zones ?? []).filter((zone) => zone.casterId === casterId && names.has(zone.spell));
  if (released.length > 0 || areas.length > 0) {
    combat.marks = combat.marks.filter((mark) => !released.includes(mark));
    combat.zones = (combat.zones ?? []).filter((zone) => !areas.includes(zone));
    setCombatState(campaignId, combat);
    lines.push(...(await releaseSpellConditions(io, campaignId, released)));
  }
  const ids = new Set(ended.map((entry) => entry.id));
  lines.push(...(await endRunning(io, campaignId, casterId, (entry) => ids.has(entry.id))));
  return lines;
}

/**
 * A spell with a duration resolved by an attack, a save or an area is kept on its caster's token too, so that its
 * time runs out, Dispel Magic finds it and its concentration holds outside a fight.
 */
async function keepCast(io: Server, campaignId: string, mapId: string, casterId: string, action: CombatAction, slotLevel: number | null, numbers: Partial<RunningSpell> = {}): Promise<RunningSpell | null> {
  const spell = action.spell ? findSpell(action.spell.id) : null;
  if (!spell) return null;
  const level = slotLevel ?? spell.level;
  const rounds = durationRounds(spell, level);
  if (rounds === 0) return null;
  return beginRunning(io, campaignId, mapId, casterId, {
    spell: spell.name, spellId: spell.id, level, concentration: spell.concentration, rounds,
    ...(action.save ? { dc: action.save.dc } : {}), ...numbers,
  });
}

/**
 * A creature that takes damage and carries a spell's condition that damage ends: the spell ends on it (Charm
 * Person, Hypnotic Pattern, Sleep), or it saves again, with Advantage for Hideous Laughter, and a success ends it.
 */
async function spellEndsOnDamage(io: Server, campaignId: string, mapId: string, token: Token, sheet: Record<string, unknown> | null): Promise<string[]> {
  const combat = getCombatState(campaignId);
  const marks = combat.marks.filter((mark) => mark.kind === 'condition' && mark.targetId === token.id && mark.spell?.onDamage);
  const lines: string[] = [];
  const settled = new Set<string>();
  for (const mark of marks) {
    const key = `${mark.spell!.casterId}:${mark.action}`;
    if (settled.has(key)) continue;
    settled.add(key);
    const same = (kept: WeaponMark) => kept.kind === 'condition' && kept.targetId === token.id && kept.spell?.casterId === mark.spell!.casterId && kept.action === mark.action;
    if (mark.spell!.onDamage !== 'end') {
      if (!mark.save) continue;
      const ability = mark.save.ability as Ability;
      const dc = mark.save.dc;
      const modifiers = saveModifiers(readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), ability, {
        dangerSense: hasFeature(readFeatures(sheet), 'Danger Sense'),
      });
      const advantage = mark.spell!.onDamage === 'advantage' || speciesSaveAdvantage(sheet, ability, [mark.condition!]) !== null;
      const mode: RollMode = advantage ? (modifiers.mode === 'disadvantage' ? 'normal' : 'advantage') : modifiers.mode;
      const aura = await auraFor(campaignId, mapId, token);
      const outcome = savingThrow(
        { bonus: (saveBonusOf(token, sheet, ability) ?? 0) + aura.bonus + modifiers.penalty, dc, mode, autoFail: modifiers.autoFail },
        hasLuck(sheet) ? lucky(rollDie) : rollDie
      );
      const label = `${ABILITY_FULL[ability][0].toUpperCase()}${ABILITY_FULL[ability].slice(1)}`;
      const rolled = outcome.roll ? `${outcome.roll.total} vs DC ${dc}` : `fails, DC ${dc}`;
      lines.push(`${token.name} saves again against ${mark.action} on taking damage (${label} ${rolled}${advantage ? ', with Advantage' : ''}): ${outcome.success ? 'success' : 'failure'}`);
      if (!outcome.success) continue;
    }
    const now = getCombatState(campaignId);
    const ended = now.marks.filter(same);
    now.marks = now.marks.filter((kept) => !same(kept));
    setCombatState(campaignId, now);
    lines.push(...(await releaseSpellConditions(io, campaignId, ended)));
  }
  return lines;
}

/** The log line for a class feature the server counts and the table applies. */
function featureSummary(name: string, feature: string, amount: number, left: number): string {
  const uses = `${left} ${left === 1 ? 'use' : 'uses'} left`;
  switch (feature) {
    case 'Channel Divinity':
      return `${name} uses Channel Divinity (${uses})`;
    case 'Wild Shape':
      return `${name} uses Wild Shape (${uses})`;
    case 'Favored Enemy':
      return `${name} casts Hunter's Mark without a spell slot (${uses})`;
    default:
      return `${name} spends ${amount} ${feature === 'Focus Points' ? 'Focus' : 'Sorcery'} ${amount === 1 ? 'Point' : 'Points'} (${left} left)`;
  }
}

/** The attack each token has readied, by campaign: which of its actions, against whom, and for what trigger. */
/** The turn in each campaign whose once-a-turn Warlock features have been used, as "feature:token". */
const warlockTurnUses = new Map<string, { turn: string; used: Set<string> }>();

/** Marks a turn in which a Warlock made an attack of its Attack action with a weapon that is not its pact weapon. */
const OFF_PACT = 'off-pact attack';

function warlockUsed(campaignId: string, feature: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const kept = warlockTurnUses.get(campaignId);
  return turn !== null && kept?.turn === turn && kept.used.has(`${feature}:${tokenId}`);
}

function useWarlock(campaignId: string, feature: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const kept = warlockTurnUses.get(campaignId);
  if (kept?.turn === turn) kept.used.add(`${feature}:${tokenId}`);
  else warlockTurnUses.set(campaignId, { turn, used: new Set([`${feature}:${tokenId}`]) });
}

/**
 * Dark One's Blessing: each Fiend Patron Warlock on the map gains Temporary Hit
 * Points when an enemy of its drops to 0 Hit Points by its own doing, or by
 * anyone's within 10 feet of it. The lines that say so come back.
 */
async function darkOnesBlessings(
  io: Server,
  campaignId: string,
  map: { tileHeights: unknown; feetPerSquare: number; diagonalRule: string },
  tokens: readonly Token[],
  byId: string,
  fallen: readonly Token[]
): Promise<string[]> {
  if (fallen.length === 0) return [];
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const lines: string[] = [];
  for (const token of tokens) {
    if (!token.characterId) continue;
    const side = sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });
    const enemyFell = fallen.some(
      (down) =>
        down.id !== token.id &&
        down.layer === token.layer &&
        down.type !== 'object' &&
        sideOf({ type: down.type ?? 'npc', disposition: down.disposition ?? null }) !== side &&
        (token.id === byId || distanceFeet(standing(token), standing(down), board) <= DARK_ONES_BLESSING_FEET)
    );
    if (!enemyFell) continue;
    const amount = darkOnesBlessing(await sheetOf(token, campaignId));
    if (amount <= 0) continue;
    const held = await giveTemporaryHitPoints(io, campaignId, token.characterId, amount);
    lines.push(`Dark One's Blessing: ${token.name} has ${held} Temporary Hit Points`);
  }
  return lines;
}

/** A character spends one Hit Point Die and regains the Hit Points, the table told; the line that says so, or null when it could not. */
async function spendHitDieOf(io: Server, campaignId: string, characterId: string, name: string): Promise<string | null> {
  const spent = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const die = fresh ? spendHitDie((fresh.data ?? {}) as Record<string, unknown>) : null;
    if (!die?.ok) return null;
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(die.sheet) } });
    return { die, updated };
  });
  if (!spent) return null;
  const { die, updated } = spent;
  io.to(campaignId).emit('character.hp.updated', { characterId, hp: { current: die.hp.current, max: die.hp.maximum, temp: die.hp.temporary } });
  await bestEffort('sheet after a Hit Point Die', () =>
    emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
  );
  return `${name} spends a Hit Point Die (d${die.sides} rolled ${die.rolled}) and regains ${die.regained} Hit Points`;
}

const readiedAttacks = new Map<string, Map<string, ReadiedAttack>>();

/** Who has used Stunning Strike on the current turn of each campaign's combat. */
const stunningStrikes = new Map<string, TurnTokens>();

function stunUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = stunningStrikes.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useStun(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = stunningStrikes.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else stunningStrikes.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** Who has dealt its Frenzy damage on the current turn of each campaign's combat. */
const frenzies = new Map<string, TurnTokens>();

function frenzyUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = frenzies.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useFrenzy(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = frenzies.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else frenzies.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** Who has used Primal Strike, and who Wild Resurgence's spell slot for a use, on the current turn of each campaign's combat. */
const primalStrikes = new Map<string, TurnTokens>();
const resurgences = new Map<string, TurnTokens>();

function usedThisTurn(kept: Map<string, { turn: string; tokens: Set<string> }>, campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = kept.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useThisTurn(kept: Map<string, { turn: string; tokens: Set<string> }>, campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = kept.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else kept.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** Who has had damage taken off by the Resistance spell on the current turn of each campaign's combat. */
const spellResistances = new Map<string, TurnTokens>();

/** Who has used Brutal Strike on the current turn of each campaign's combat. */
const brutalStrikes = new Map<string, TurnTokens>();

function brutalUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = brutalStrikes.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useBrutal(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = brutalStrikes.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else brutalStrikes.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** Who has used Savage Attacker on the current turn of each campaign's combat. */
const savageAttacks = new Map<string, TurnTokens>();

function savageUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = savageAttacks.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useSavage(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = savageAttacks.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else savageAttacks.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** What each attacker has done this turn that a weapon's extra attack follows from. */
const turnAttacks = new Map<string, TurnAttacks>();

/** This turn's record for a campaign, fresh when the turn has moved on; null outside combat. */
function turnAttacksOf(campaignId: string): TurnAttacks | null {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return null;
  const kept = turnAttacks.get(campaignId);
  if (kept?.turn === turn) return kept;
  const fresh: TurnAttacks = { turn, cleaveHits: [], lightWeapons: new Map(), cleaved: new Set(), lightExtra: new Set(), flurry: new Map() };
  turnAttacks.set(campaignId, fresh);
  return fresh;
}

/** What a turn remembers for a Hunter: the attacks made on it, and the once-per-turn features used. */
const hunterTurns = new Map<string, HunterTurn>();

/** This turn's record for a campaign, fresh when the turn has moved on; null outside combat. */
function hunterTurnOf(campaignId: string): HunterTurn | null {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return null;
  const kept = hunterTurns.get(campaignId);
  if (kept?.turn === turn) return kept;
  const fresh: HunterTurn = { turn, attacked: [], hits: [], colossus: new Set(), hordeBroken: new Set(), superiorPrey: new Set(), resisting: new Map() };
  hunterTurns.set(campaignId, fresh);
  return fresh;
}

/** A creature with the Resistance its Superior Hunter's Defense gave it this turn. */
function resistingThisTurn<T extends { defences?: Defences }>(campaignId: string, tokenId: string, creature: T): T {
  const types = hunterTurnOf(campaignId)?.resisting.get(tokenId) ?? [];
  return types.length > 0 ? { ...creature, defences: withResistance(creature.defences, types) } : creature;
}

/**
 * Superior Hunter's Prey: once per turn, when the Hunter damages the creature
 * its Hunter's Mark marks, its player is asked whether another creature within
 * 30 feet of it takes the mark's extra damage too. What that creature takes,
 * or null when none is chosen.
 */
async function superiorHuntersPrey(
  io: Server,
  campaignId: string,
  map: Parameters<typeof creatureSees>[2] & FoggedMap & { tileHeights: unknown; feetPerSquare: number; diagonalRule: string; lightingEnabled: boolean },
  tokens: readonly Token[],
  attacker: Token,
  attackerSheet: Record<string, unknown>,
  marked: Token,
  seesHidden: boolean
): Promise<{ token: Token; sheet: Record<string, unknown> | null; dealt: number; hp: HitPoints | null; line: string } | null> {
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const side = sideOf({ type: attacker.type ?? 'npc', disposition: attacker.disposition ?? null });
  const near = tokens
    .filter(
      (t) =>
        t.id !== attacker.id &&
        t.id !== marked.id &&
        t.layer === attacker.layer &&
        !(t.hp && t.hp.current <= 0) &&
        (seesHidden || !(hiddenFromPlayers(t) || keptFromPlayerOf(attacker, t, map))) &&
        (side === null || sideOf({ type: t.type ?? 'npc', disposition: t.disposition ?? null }) !== side) &&
        (!map.lightingEnabled || creatureSees(attacker, t, map))
    )
    .map((t) => ({ token: t, feet: distanceFeet(standing(t), standing(marked), board) }))
    .filter((entry) => entry.feet <= 30)
    .sort((a, b) => a.feet - b.feet)
    .slice(0, 8);
  if (near.length === 0) return null;
  // Two creatures of one name are told apart by a number.
  const options = new Map<string, Token>();
  for (const { token } of near) {
    const base = `Superior Hunter's Prey: ${token.name.slice(0, 28)}`;
    let label = base;
    for (let copy = 2; options.has(label); copy += 1) label = `${base} #${copy}`;
    options.set(label, token);
  }
  const choice = await askReaction(io, campaignId, {
    token: attacker,
    text: `${attacker.name} damages ${marked.name}, marked by Hunter's Mark. Another creature within 30 feet of it can take the mark's extra damage.`,
    options: [...options.keys()],
  });
  const second = choice ? options.get(choice) : undefined;
  if (!second) return null;
  const sheet = await sheetOf(second, campaignId);
  const creature = resistingThisTurn(campaignId, second.id, combatant(second, sheet, [], isRaging(campaignId, second.id)));
  const extra = huntersMarkDamage(attackerSheet);
  const rolled = rollDamage(extra.roll, false);
  const dealt = adjustedDamage({ amount: rolled.total, type: extra.type }, creature.defences ?? {});
  const hp = creature.hp && dealt > 0 ? applyDamage(creature.hp, [{ amount: dealt, type: extra.type }]).hp : creature.hp;
  return { token: second, sheet, dealt, hp, line: `Superior Hunter's Prey: ${second.name} takes ${dealt} Force damage (1d${extra.roll.sides}: ${rolled.total})` };
}

/** The ability modifier a weapon attack adds to its damage: Strength, Dexterity at range, the better for Finesse. */
function attackAbilityModifier(action: CombatAction, token: Token, sheet: Record<string, unknown> | null): number {
  const str = abilityModifierOf(token, sheet, 'str') ?? 0;
  const dex = abilityModifierOf(token, sheet, 'dex') ?? 0;
  if (action.attack?.finesse) return Math.max(str, dex);
  return action.attack?.kind === 'ranged' ? dex : str;
}

/** The turn in each campaign whose Sneak Attacks have been dealt, and by whom: once on each turn. */
const sneakAttacks = new Map<string, TurnTokens>();

/** The turn a Sneak Attack now would be dealt on; null outside combat, where nothing counts turns. */
function sneakTurnOf(campaignId: string): string | null {
  const combat = getCombatState(campaignId);
  return combat.active ? `${turnSerial(campaignId)}` : null;
}

function sneakAttackUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = sneakAttacks.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useSneakAttack(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = sneakAttacks.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else sneakAttacks.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** The turn in each campaign whose Divine Strikes have been dealt, and by whom: once on each of the Cleric's turns. */
const divineStrikes = new Map<string, TurnTokens>();

function divineStrikeUsed(campaignId: string, tokenId: string): boolean {
  const turn = sneakTurnOf(campaignId);
  const used = divineStrikes.get(campaignId);
  return turn !== null && used?.turn === turn && used.tokens.has(tokenId);
}

function useDivineStrike(campaignId: string, tokenId: string): void {
  const turn = sneakTurnOf(campaignId);
  if (turn === null) return;
  const used = divineStrikes.get(campaignId);
  if (used?.turn === turn) used.tokens.add(tokenId);
  else divineStrikes.set(campaignId, { turn, tokens: new Set([tokenId]) });
}

/** The turn each campaign's last Action Surge was used in: once a turn. */
const actionSurges = new Map<string, { tokenId: string; round: number }>();

/** What a Fighter's Indomitable adds to a save rolled again (its Fighter level), when it has a use left; null otherwise. */
function indomitableBonus(sheet: Record<string, unknown> | null): number | null {
  if (!sheet) return null;
  const uses = resourcesOf(sheet).find((entry) => entry.name === 'Indomitable');
  return uses && uses.used < uses.max ? classLevel(sheet, 'Fighter') : null;
}

/** Spend one use (or point) of a class feature on the token's sheet, and tell the table. */
export async function spendSheetUse(campaignId: string, token: Token, name: ResourceName, amount = 1): Promise<boolean> {
  const characterId = token.characterId;
  if (!characterId) return false;
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const spent = fresh ? spendResource((fresh.data ?? {}) as Record<string, unknown>, name, amount) : null;
    return spent?.ok ? tx.character.update({ where: { id: characterId }, data: { data: toJson(spent.sheet) } }) : null;
  });
  if (updated) {
    await bestEffort(`sheet after ${name}`, () =>
      emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
    );
  }
  return updated !== null;
}

/** A combatant's reaction is spent; what it was offered to spend it on goes with it. */
export async function spendReaction(io: Server, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  if (combat.active && combat.combatants.some((c) => c.tokenId === tokenId)) {
    combat.reactionsSpent = [...combat.reactionsSpent.filter((id) => id !== tokenId), tokenId];
    setCombatState(campaignId, combat);
  }
  await resendInitiativeState(io, campaignId);
}

/**
 * After the acting combatant has moved on its own turn: offer an Opportunity
 * Attack to each combatant on the other side whose reach it has left, that
 * can see it, can act, has its reaction and has a melee attack to make. A
 * creature that took the Disengage action provokes none. `from` is where the
 * mover stood; `tokens` are the map's tokens after the move.
 */
export async function offerOpportunityAttacks(
  io: Server,
  campaignId: string,
  map: {
    id: string;
    tileHeights: unknown;
    feetPerSquare: number;
    diagonalRule: string;
    lightingEnabled?: boolean;
    wallSegments?: unknown;
    lights?: unknown;
    scene?: unknown;
    width?: number;
    height?: number;
    gridSize?: number;
    globalIllumination?: boolean;
  } & FoggedMap,
  tokens: Token[],
  moverId: string,
  from: { x: number; y: number }
): Promise<void> {
  const before = getCombatState(campaignId);
  if (!someoneActing(before) || before.currentTokenId !== moverId || before.turn?.action === 'Disengage' || before.turn?.disengaged) return;
  const mover = tokens.find((t) => t.id === moverId);
  const moverSide = mover ? sideOf({ type: mover.type ?? 'npc', disposition: mover.disposition ?? null }) : null;
  if (!mover || !moverSide || readConditions(mover.conditions ?? []).has.has('invisible')) return;
  if (slipsAway(campaignId, map, mover, from)) return;

  const candidates = before.combatants
    .filter((c) => c.tokenId !== moverId && c.mapId === map.id && !before.reactionsSpent.includes(c.tokenId))
    // Open Hand Technique's Addle: no Opportunity Attacks until the start of the creature's next turn.
    .filter((c) => !before.marks.some((mark) => mark.kind === 'addle' && mark.targetId === c.tokenId))
    .map((c) => tokens.find((t) => t.id === c.tokenId))
    .filter((token): token is Token => {
      if (!token || token.layer !== mover.layer) return false;
      const side = sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });
      const state = readConditions(token.conditions ?? []);
      // A player's creature cannot see a token hidden from the players.
      // In the dark, a creature that cannot see the mover where it ends up is offered nothing.
      const dark =
        map.lightingEnabled === true &&
        map.width !== undefined &&
        map.height !== undefined &&
        map.gridSize !== undefined &&
        !creatureSees(token, mover, {
          wallSegments: map.wallSegments,
          lights: map.lights,
          width: map.width,
          height: map.height,
          gridSize: map.gridSize,
          globalIllumination: map.globalIllumination ?? false,
          scene: map.scene,
          tileHeights: map.tileHeights,
          feetPerSquare: map.feetPerSquare,
        });
      // Nor does a player's creature see one that sets out from under the fog.
      const fogged = keptFromPlayerOf(token, { ...mover, position: from }, map);
      const unseen = dark || fogged || state.has.has('blinded') || (side === 'party' && hiddenFromPlayers(mover));
      return side !== null && side !== moverSide && canAct(state) && !unseen && !(token.hp && token.hp.current <= 0);
    });
  if (candidates.length === 0) return;

  const sheets = await Promise.all(candidates.map((token) => sheetOf(token, campaignId)));
  const bystanders = candidates.flatMap((token, index) => {
    const sheet = sheets[index];
    if (sheet && (extractCharacterHp(DND, sheet)?.current ?? 1) <= 0) return [];
    const reaches = actionsOf(token, sheet)
      .filter((action) => action.source !== 'spell' && action.attack?.kind === 'melee')
      .map((action) => action.attack?.reachFeet ?? 5);
    return reaches.length > 0 ? [{ id: token.id, standing: standing(token), reachFeet: Math.max(...reaches) }] : [];
  });
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const scenery =
    map.gridSize !== undefined && map.height !== undefined
      ? coverScenery({ ...map, wallSegments: map.wallSegments, gridSize: map.gridSize, height: map.height })
      : undefined;
  const left = standing({ ...mover, position: from });
  // A wall or a closed door between them leaves nothing to strike at.
  const provoked = leavesReachOf(left, standing(mover), bystanders, board).filter((id) => {
    const by = scenery && bystanders.find((entry) => entry.id === id);
    return !by || coverBetween(by.standing, left, { heights: board.heights, others: [], scenery }) !== 'total';
  });
  if (provoked.length === 0) return;

  // Read again after the awaits: the turn may have passed on, or a reaction been spent.
  const combat = getCombatState(campaignId);
  if (!someoneActing(combat) || combat.currentTokenId !== moverId || combat.turn?.action === 'Disengage' || combat.turn?.disengaged) return;
  const fresh = provoked.filter(
    (attackerId) => !combat.reactionsSpent.includes(attackerId) && !combat.opportunities.some((o) => o.attackerId === attackerId)
  );
  if (fresh.length === 0) return;
  combat.opportunities = [...combat.opportunities, ...fresh.map((attackerId) => ({ attackerId, targetId: moverId, from }))];
  setCombatState(campaignId, combat);
  await resendInitiativeState(io, campaignId);
}

interface LoggedRoll {
  expression: string;
  total: number;
  breakdown: unknown;
}

/** Put a roll the server made in the dice log, for the table or for the DM alone. */
export async function logRoll(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  rolled: LoggedRoll,
  characterName: string,
  purpose: string,
  secret: boolean,
  /** The same result for the board to show, to each member as much as they may see. */
  play?: CombatPlay
): Promise<void> {
  const userId = socket.userId;
  if (!userId) return;
  await bestEffort('combat roll in the dice log', async () => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    // Players who are not shown a creature it names are not sent the line, now or in the history.
    const told = secret ? TOLD_TO_ALL : await toldOf(campaignId, { characterName, purpose: purpose.slice(0, 200) }, play);
    const stored = await prisma.diceRoll.create({
      data: {
        campaignId,
        userId,
        expression: rolled.expression,
        result: rolled.total,
        breakdown: toJson(withTold(rolled.breakdown as object, told)),
        characterName,
        purpose: purpose.slice(0, 200),
        secret,
      },
    });
    const rollData = {
      id: stored.id,
      userId,
      userName: user?.displayName ?? 'Unknown',
      characterName,
      expression: rolled.expression,
      result: rolled.total,
      breakdown: rolled.breakdown,
      purpose: stored.purpose,
      timestamp: stored.rolledAt.toISOString(),
      secret,
    };
    if (!secret) {
      await sendRollWithPlay(io, campaignId, rollData, play ?? null, 'dice.rolled', told);
      return;
    }
    for (const member of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      if ((member as unknown as AuthenticatedFields).role === 'DM') member.emit('dice.rolled', play ? { ...rollData, play } : rollData);
    }
  });
}

/** What a creature adds to a save: its sheet's total, or its stat block's bonus, modifier or ability score. */
/**
 * The best Aura of Protection a creature stands in: a Paladin on its side (or
 * itself), on its layer, within 10 feet (30 with Aura Expansion), able to act
 * and above 0 Hit Points. What it adds to the creature's saves and whose it
 * is, and the conditions the auras it stands in keep off it (Aura of Courage,
 * Aura of Devotion), each with whose aura does.
 */
export async function auraFor(
  campaignId: string,
  mapId: string,
  target: Token
): Promise<{ bonus: number; from: string | null; immune: Record<string, string> }> {
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  if (!map) return { bonus: 0, from: null, immune: {} };
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const side = sideOf({ type: target.type ?? 'npc', disposition: target.disposition ?? null });
  let best = { bonus: 0, from: null as string | null };
  const immune: Record<string, string> = {};
  for (const token of readTokens(map.tokens)) {
    if (!token.characterId || token.layer !== target.layer || (token.hp && token.hp.current <= 0)) continue;
    const ally = token.id === target.id || (side !== null && sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null }) === side);
    if (!ally || !canAct(readConditions(token.conditions ?? []))) continue;
    const away = distanceFeet(standing(token), standing(target), board);
    if (away > EXPANDED_AURA_FEET) continue;
    const sheet = await sheetOf(token, campaignId);
    if (away > auraFeet(sheet)) continue;
    const bonus = auraOfProtectionBonus(sheet);
    if (bonus > best.bonus) best = { bonus, from: token.name };
    for (const kept of auraImmunities(sheet)) immune[kept.condition] ??= `${token.name}'s ${kept.feature}`;
  }
  return { ...best, immune };
}

/** The aura that keeps a condition off a creature where it stands ("Hero's Aura of Courage"), or null. */
async function auraImmunity(campaignId: string, mapId: string, target: Token, condition: string): Promise<string | null> {
  if (!['frightened', 'charmed'].includes(condition.toLowerCase())) return null;
  return (await auraFor(campaignId, mapId, target)).immune[condition.toLowerCase()] ?? null;
}

/** A token without the conditions an aura it stands in keeps from affecting it: Frightened in an Aura of Courage, Charmed in an Aura of Devotion. */
async function calmedByAura(campaignId: string, mapId: string, token: Token): Promise<Token> {
  const carried = token.conditions ?? [];
  if (!carried.some((name) => ['frightened', 'charmed'].includes(name.toLowerCase()))) return token;
  const { immune } = await auraFor(campaignId, mapId, token);
  return { ...token, conditions: carried.filter((name) => !immune[name.toLowerCase()]) };
}

export function saveBonusOf(token: Token, sheet: Record<string, unknown> | null, ability: Ability): number | null {
  const full = ABILITY_FULL[ability];
  if (sheet) {
    const saves = sheet.savingThrows as Record<string, { bonus?: unknown } | undefined> | undefined;
    const bonus = saves?.[full]?.bonus;
    const own = typeof bonus === 'number' ? bonus : null;
    // In a Wild Shape form, a physical save uses the better of the Druid's and the Beast's.
    const form = replacedByForm(token, ability) ? wildShapeOf(token) : null;
    if (!form) return own;
    const changed = Boolean((token.metadata as Record<string, unknown> | undefined)?.polymorph);
    const beast = saveBonusOf({ ...token, metadata: {}, statBlock: form.statBlock as unknown as Record<string, unknown> }, null, ability);
    // Polymorph's form replaces every statistic, the better save with them.
    return own === null || (changed && beast !== null) ? beast : beast === null ? own : Math.max(own, beast);
  }
  const block = token.statBlock as
    | { savingThrows?: Record<string, number>; attributeModifiers?: Record<string, number>; abilities?: Record<string, number> }
    | null
    | undefined;
  if (!block) return null;
  for (const [name, bonus] of Object.entries(block.savingThrows ?? {})) {
    const key = name.trim().toLowerCase();
    if ((key === ability || key === full) && typeof bonus === 'number') return bonus;
  }
  const modifier = block.attributeModifiers?.[ability];
  if (typeof modifier === 'number') return modifier;
  const score = block.abilities?.[ability];
  return typeof score === 'number' ? Math.floor((score - 10) / 2) : null;
}

/** A d20 roll as the dice log keeps it. */
function loggedD20(roll: D20Roll): LoggedRoll {
  const notation = roll.mode === 'normal' ? '1d20' : roll.mode === 'advantage' ? '2d20kh1' : '2d20kl1';
  const sign = roll.modifier < 0 ? '-' : '+';
  const expression = `${notation}${sign}${Math.abs(roll.modifier)}`;
  return {
    expression,
    total: roll.total,
    breakdown: {
      expression,
      rolls: [
        { type: 'dice' as const, notation, count: roll.dice.length, sides: 20, results: roll.dice, kept: [roll.natural], total: roll.natural },
        { type: 'modifier' as const, value: roll.modifier },
      ],
      total: roll.total,
      formula: `[${roll.dice.join(', ')}] ${sign} ${Math.abs(roll.modifier)} = ${roll.total}`,
    },
  };
}

/**
 * A saving throw the DM calls for, with no effect behind it. What counts on
 * any save counts here, and a character that fails is asked what may answer a
 * failure. Null for a token with no bonus to read.
 */
async function calledSave(
  io: Server,
  campaignId: string,
  mapId: string,
  token: Token,
  sheet: Record<string, unknown> | null,
  ability: Ability,
  dc: number,
  mode: RollMode | undefined
): Promise<{ outcome: SaveOutcome; summary: string } | null> {
  const own = saveBonusOf(token, sheet, ability);
  if (own === null) return null;
  const creature = combatant(await calmedByAura(campaignId, mapId, token), sheet, [], isRaging(campaignId, token.id));
  const modifiers = saveModifiers(readConditions(creature.conditions, creature.exhaustion), ability, { dangerSense: sheet !== null && hasFeature(readFeatures(sheet), 'Danger Sense') });
  const aura = await auraFor(campaignId, mapId, token);
  const spelled = spellSave(campaignId, token, ability);
  const input = {
    bonus: own + modifiers.penalty + aura.bonus + spelled.bonus,
    dc,
    mode: rollMode(modifiers.mode === 'advantage' || spelled.advantage || mode === 'advantage', modifiers.mode === 'disadvantage' || mode === 'disadvantage'),
    autoFail: modifiers.autoFail,
  };
  const die = hasLuck(sheet) ? lucky(rollDie) : rollDie;
  const label = `${ABILITY_CHECK_NAMES[ability]} save`;
  const notes = [spelled.note, aura.bonus > 0 ? `${aura.from}'s Aura of Protection +${aura.bonus}` : null].filter((note): note is string => note !== null);
  let outcome = savingThrow(input, die);
  const failed = () => `${token.name} fails the ${label} (${outcome.roll?.total} vs DC ${dc}).`;
  const might = ability === 'str' && outcome.roll && !outcome.success ? indomitableMight(sheet, outcome.roll.total) : null;
  if (might !== null && outcome.roll && might >= dc) {
    notes.push(`Indomitable Might, rolled ${outcome.roll.total}`);
    outcome = { ...outcome, roll: { ...outcome.roll, total: might }, success: true };
  }
  if (outcome.roll && !outcome.success) {
    const fighter = indomitableBonus(sheet);
    const heroic = Boolean(token.characterId) && hasHeroicInspiration(sheet);
    const options = [...(fighter !== null ? ['Indomitable'] : []), ...(heroic ? [HEROIC_INSPIRATION] : [])];
    const choice = options.length > 0 ? await askReaction(io, campaignId, { token, text: failed(), options }) : null;
    if (choice === 'Indomitable') {
      outcome = savingThrow({ ...input, bonus: input.bonus + fighter! }, die);
      await spendSheetUse(campaignId, token, 'Indomitable');
      notes.push('rolled again with Indomitable');
    } else if (choice === HEROIC_INSPIRATION) {
      outcome = rerolledSave(outcome, die);
      await setHeroicInspiration(campaignId, token.characterId, false);
      notes.push(`rolled again with ${HEROIC_INSPIRATION}`);
    }
  }
  if (outcome.roll && !outcome.success) {
    const added = await offerInspiration(io, campaignId, mapId, token, failed());
    if (added !== null) {
      const total = outcome.roll.total + added;
      outcome = { ...outcome, roll: { ...outcome.roll, total }, success: total >= dc };
      notes.push(`Bardic Inspiration +${added}`);
    }
  }
  if (outcome.roll && !outcome.success && (await offerStrokeOfLuck(io, campaignId, token, sheet, failed()))) {
    const total = 20 + outcome.roll.modifier;
    outcome = { ...outcome, roll: { ...outcome.roll, natural: 20, total }, success: total >= dc };
    await spendSheetUse(campaignId, token, 'Stroke of Luck');
    notes.push('Stroke of Luck');
  }
  const verdict = outcome.roll ? `${outcome.roll.total} vs DC ${dc}: ${outcome.success ? 'success' : 'failure'}` : `fails (DC ${dc}): it cannot move`;
  return { outcome, summary: `${token.name} ${label}: ${verdict}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}` };
}

/** The scores a Wild Shape form replaces. */
const PHYSICAL: readonly Ability[] = ['str', 'dex', 'con'];

/** Whether the form a token is in replaces a score: the physical ones in Wild Shape, all of them under Polymorph. */
const replacedByForm = (token: Token, ability: Ability): boolean => PHYSICAL.includes(ability) || Boolean((token.metadata as Record<string, unknown> | undefined)?.polymorph);

/** A creature's ability modifier, from its sheet's stats or its stat block's scores. Null when neither gives one. */
export function abilityModifierOf(token: Token, sheet: Record<string, unknown> | null, ability: Ability): number | null {
  // In a Wild Shape form, the physical scores are the Beast's.
  const form = replacedByForm(token, ability) ? wildShapeOf(token) : null;
  if (form) return Math.floor((form.statBlock.abilities[ability as 'str' | 'dex' | 'con'] - 10) / 2);
  if (sheet) {
    const stat = (sheet.stats as Record<string, { score?: unknown; modifier?: unknown } | undefined> | undefined)?.[ABILITY_FULL[ability]];
    if (typeof stat?.modifier === 'number') return stat.modifier;
    return typeof stat?.score === 'number' ? Math.floor((stat.score - 10) / 2) : null;
  }
  const block = token.statBlock as { attributeModifiers?: Record<string, number>; abilities?: Record<string, number> } | null | undefined;
  if (!block) return null;
  const modifier = block.attributeModifiers?.[ability];
  if (typeof modifier === 'number') return modifier;
  const score = block.abilities?.[ability];
  return typeof score === 'number' ? Math.floor((score - 10) / 2) : null;
}

/**
 * A creature's bonus to a skill: the total its sheet keeps, or the one its
 * stat block lists; without either, the modifier of the skill's ability.
 */
export function skillBonusOf(token: Token, sheet: Record<string, unknown> | null, skill: SkillCheck): number | null {
  if (sheet) {
    const bonus = (sheet.skills as Record<string, { bonus?: unknown } | undefined> | undefined)?.[skill]?.bonus;
    if (typeof bonus === 'number') return bonus;
  } else {
    const listed = (token.statBlock as { skills?: Record<string, unknown> } | null | undefined)?.skills ?? {};
    const wanted = SKILL_CHECKS[skill].name.toLowerCase().replace(/\s+/g, '');
    for (const [name, bonus] of Object.entries(listed)) {
      if (name.toLowerCase().replace(/\s+/g, '') === wanted && typeof bonus === 'number') return bonus;
    }
  }
  return abilityModifierOf(token, sheet, SKILL_CHECKS[skill].ability);
}

export const ABILITY_FULL: Readonly<Record<Ability, string>> = {
  str: 'strength',
  dex: 'dexterity',
  con: 'constitution',
  int: 'intelligence',
  wis: 'wisdom',
  cha: 'charisma',
};

/** The damage dice of a save effect in the shape the dice log draws. */
function saveBreakdown(result: SaveResult, action: CombatAction): LoggedRoll {
  const lines = result.damage.map((entry, index) => ({ rolled: entry.rolled, sides: action.save?.damage[index]?.roll.sides ?? 0 }));
  const total = lines.reduce((sum, line) => sum + line.rolled.total, 0);
  const notation = ({ rolled, sides }: (typeof lines)[number]) =>
    `${rolled.dice.length > 0 ? `${rolled.dice.length}d${sides}` : ''}${rolled.bonus ? `${rolled.bonus > 0 && rolled.dice.length > 0 ? '+' : ''}${rolled.bonus}` : ''}`;
  // An effect with no damage still has a line in the log: its DC.
  const expression = lines.length > 0 ? lines.map(notation).join('+') : `DC ${result.dc}`;
  return {
    expression,
    total,
    breakdown: {
      expression,
      rolls: lines.flatMap(({ rolled, sides }) => [
        ...(rolled.dice.length > 0
          ? [{ type: 'dice' as const, notation: `${rolled.dice.length}d${sides}`, count: rolled.dice.length, sides, results: rolled.dice, kept: rolled.dice, total: rolled.total - rolled.bonus }]
          : []),
        ...(rolled.bonus ? [{ type: 'modifier' as const, value: rolled.bonus }] : []),
      ]),
      total,
      formula: lines.length > 0 ? `${lines.map(({ rolled }) => `[${rolled.dice.join(', ')}]${rolled.bonus ? ` + ${rolled.bonus}` : ''}`).join(' + ')} = ${total}` : `DC ${result.dc}`,
    },
  };
}

/** The spell a creature concentrates on, or null: the fight's mark, or with its `token` the one kept there outside a fight. */
export function concentrationOf(campaignId: string, tokenId: string, token?: Token): string | null {
  return getCombatState(campaignId).marks.find((mark) => mark.kind === 'concentration' && mark.attackerId === tokenId)?.action ?? runningOf(token?.metadata).find((entry) => entry.concentration)?.spell ?? null;
}

/** Whether a creature sees another, as far as the server can tell: not Blinded, the other not Invisible, and on a lit map not in darkness it cannot see into. */
export function seesCreature(viewer: Token, other: Token, map: Parameters<typeof creatureSees>[2] & { lightingEnabled: boolean }): boolean {
  if (readConditions(viewer.conditions ?? []).has.has('blinded') || readConditions(other.conditions ?? []).has.has('invisible')) return false;
  return !map.lightingEnabled || creatureSees(viewer, other, map);
}

/**
 * What an Evoker's features leave to say and to pay once its spell is
 * resolved: the notes for the log, the use of Overchannel, and the Necrotic
 * damage a use after the first deals the Wizard, past Resistance and Immunity.
 */
async function settleEvoker(
  io: Server,
  campaignId: string,
  mapId: string,
  token: Token,
  sheet: Record<string, unknown> | null,
  evoker: EvokerCasting,
  harmed: boolean
): Promise<string[]> {
  const lines: string[] = [];
  if (evoker.empowered > 0 && harmed) lines.push(`Empowered Evocation +${evoker.empowered}`);
  if (!evoker.overchannel) return lines;
  await spendSheetUse(campaignId, token, 'Overchannel');
  if (!evoker.backlash) return [...lines, 'Overchannel: maximum damage'];
  const rolled = rollDamage(evoker.backlash);
  lines.push(`Overchannel: maximum damage; ${token.name} takes ${rolled.total} Necrotic damage (${evoker.backlash.count}d12)`);
  lines.push(...(await applyDealt(io, campaignId, mapId, [{ token, sheet, dealt: rolled.total, hp: null }])));
  return lines;
}

/** A creature concentrates on a spell, ending its concentration on any other. */
/** Whether a token's Sorcerer has its Innate Sorcery active, by the combat state's marks. */
export function innateSorceryActive(campaignId: string, tokenId: string): boolean {
  return getCombatState(campaignId).marks.some((mark) => mark.kind === 'innate' && mark.attackerId === tokenId);
}

/** A spell as its Sorcerer casts it: Elemental Affinity's damage and, with Innate Sorcery active, a save DC 1 higher. */
function sorcerousSpell(campaignId: string, token: Token, sheet: Record<string, unknown> | null, action: CombatAction): CombatAction {
  if (!sheet || action.source !== 'spell') return action;
  const affine = withElementalAffinity(action, sheet);
  return innateSorceryActive(campaignId, token.id) ? withInnateSorcery(affine) : affine;
}

/**
 * Font of Magic and Innate Sorcery, as `combat.feature` uses them: a spell
 * slot created from Sorcery Points (a Bonus Action) or converted into them
 * (no action), or Innate Sorcery started for a minute of the fight (a Bonus
 * Action; with no use left, 2 Sorcery Points from Sorcerer level 7).
 */
async function useSorcery(
  io: Server,
  campaignId: string,
  mapId: string,
  token: Token,
  characterId: string,
  use: { feature: 'Font of Magic' | 'Innate Sorcery'; create?: number; convert?: number },
  ownTurn: boolean
): Promise<{ summary: string; left: number } | { refusal: string }> {
  const combat = getCombatState(campaignId);
  const bonusAction = use.feature === 'Innate Sorcery' || use.create !== undefined;
  if (bonusAction && ownTurn && combat.turn?.bonusAction) return { refusal: `${token.name} has used its Bonus Action this turn` };
  if (use.feature === 'Innate Sorcery') {
    if (!combat.active) return { refusal: 'Innate Sorcery is kept during combat' };
    if (innateSorceryActive(campaignId, token.id)) return { refusal: `${token.name}'s Innate Sorcery is already active` };
  }
  const undo = await prepareUndo(campaignId, mapId, [characterId]);
  const used = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return { refusal: `${token.name} has no D&D character sheet` };
    const sheet = (fresh.data ?? {}) as Record<string, unknown>;
    let result: { sheet: Record<string, unknown>; left: number; summary: string };
    if (use.feature === 'Innate Sorcery') {
      const innate = useInnateSorcery(sheet);
      if (!innate.ok) return { refusal: `${token.name}: ${innate.reason}` };
      const paid = innate.incarnate ? 'Sorcery Incarnate, 2 Sorcery Points' : `${innate.left} ${innate.left === 1 ? 'use' : 'uses'} left`;
      result = {
        sheet: innate.sheet,
        left: innate.left,
        summary: `${token.name} unleashes its Innate Sorcery for 1 minute: +1 to the save DC of its spells, Advantage on its spell attack rolls (${paid})`,
      };
    } else {
      const font = use.create !== undefined ? createSpellSlot(sheet, use.create) : convertSpellSlot(sheet, use.convert!);
      if (!font.ok) return { refusal: `${token.name}: ${font.reason}` };
      result = { sheet: font.sheet, left: font.left, summary: `${token.name} uses ${font.summary}` };
    }
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(result.sheet) } });
    return { updated, left: result.left, summary: result.summary };
  });
  if ('refusal' in used) return { refusal: used.refusal! };
  const { updated, left, summary } = used;
  await bestEffort('sheet after a Sorcerer feature', () =>
    emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
  );
  if (use.feature === 'Innate Sorcery') {
    const now = getCombatState(campaignId);
    now.marks = [...now.marks, { kind: 'innate', attackerId: token.id, targetId: token.id, turnEndsLeft: INNATE_SORCERY_TURNS }];
    setCombatState(campaignId, now);
  }
  if (bonusAction && ownTurn) spendBonusAction(campaignId, token.id);
  await resendInitiativeState(io, campaignId);
  commitUndo(campaignId, undo, summary);
  return { summary, left };
}

/** Keep the Beast a token has taken the form of in its metadata (null to leave it), and tell the table. */
export async function setWildShape(io: Server, campaignId: string, map: { id: string }, tokenId: string, form: string | null): Promise<void> {
  await setTokenMetadata(io, campaignId, map.id, tokenId, 'wildShape', form);
}

/** How long a Bardic Inspiration die is kept: an hour. */
const INSPIRATION_MS = 60 * 60 * 1000;

interface HeldInspiration {
  sides: number;
  from: string;
  until: number;
}

/** The Bardic Inspiration die a token holds, while the hour lasts; null otherwise. */
function inspirationOf(token: Token): HeldInspiration | null {
  const held = (token.metadata as Record<string, unknown> | undefined)?.bardicInspiration as Partial<HeldInspiration> | undefined;
  if (!held || typeof held.sides !== 'number' || typeof held.until !== 'number' || held.until < Date.now()) return null;
  return { sides: held.sides, from: typeof held.from === 'string' ? held.from : 'a Bard', until: held.until };
}

/**
 * Bardic Inspiration, as the rules have it: a creature that fails a D20
 * Test while it holds the die is asked whether to roll it and add the number.
 * The die is spent if it is rolled; what it rolled comes back, null if not.
 */
async function offerInspiration(io: Server, campaignId: string, mapId: string, token: Token, failed: string): Promise<number | null> {
  const held = inspirationOf(token);
  if (!held) return null;
  const choice = await askReaction(io, campaignId, {
    token,
    text: `${failed} ${token.name} holds a d${held.sides} Bardic Inspiration die from ${held.from}.`,
    options: ['Bardic Inspiration'],
  });
  if (choice !== 'Bardic Inspiration') return null;
  await setTokenMetadata(io, campaignId, mapId, token.id, 'bardicInspiration', null);
  return rollDie(held.sides);
}

/**
 * Stroke of Luck (Rogue 20), as the rules have it: a Rogue that fails a D20
 * Test with its use left is asked whether to turn the roll into a 20. True
 * when it is taken; the caller spends the use.
 */
async function offerStrokeOfLuck(io: Server, campaignId: string, token: Token, sheet: Record<string, unknown> | null, failed: string): Promise<boolean> {
  const uses = sheet ? resourcesOf(sheet).find((entry) => entry.name === 'Stroke of Luck') : undefined;
  if (!uses || uses.used >= uses.max) return false;
  const choice = await askReaction(io, campaignId, { token, text: `${failed} Stroke of Luck turns the d20 into a 20.`, options: ['Stroke of Luck'] });
  return choice === 'Stroke of Luck';
}

/**
 * Heroic Inspiration, as the rules have it: a character that fails a D20 Test
 * while it holds it is asked whether to expend it and roll the d20 again. True
 * when it is taken; the caller rolls again and takes it off the sheet.
 */
async function offerHeroicInspiration(io: Server, campaignId: string, token: Token, sheet: Record<string, unknown> | null, failed: string): Promise<boolean> {
  if (!token.characterId || !hasHeroicInspiration(sheet)) return false;
  const choice = await askReaction(io, campaignId, {
    token,
    text: `${failed} ${token.name} has Heroic Inspiration: the d20 is rolled again, and the new roll stands.`,
    options: [HEROIC_INSPIRATION],
  });
  return choice === HEROIC_INSPIRATION;
}

/** A character gains Heroic Inspiration or expends it, and the table is told. False when the sheet already said so. */
async function setHeroicInspiration(campaignId: string, characterId: string | null | undefined, held: boolean): Promise<boolean> {
  if (!characterId) return false;
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    const sheet = (fresh?.data ?? null) as Record<string, unknown> | null;
    if (!fresh || !sheet || hasHeroicInspiration(sheet) === held) return null;
    return tx.character.update({ where: { id: characterId }, data: { data: toJson(withHeroicInspiration(sheet, held)) } });
  });
  if (!updated) return false;
  await bestEffort('sheet after Heroic Inspiration', () =>
    emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
  );
  return true;
}

/** Who has used Punch and Grab (Grappler) on the current turn of each campaign's combat. */
const punchGrabs = new Map<string, TurnTokens>();

/** Who has turned a miss into a hit with Peerless Aim (Boon of Combat Prowess), until the start of its next turn. */
const peerlessAims = new Map<string, Set<string>>();

/** Whether a creature's Peerless Aim is spent. Outside a fight nothing counts turns, and the limit is the table's. */
function peerlessAimUsed(campaignId: string, tokenId: string): boolean {
  if (!getCombatState(campaignId).active) {
    peerlessAims.delete(campaignId);
    return false;
  }
  return peerlessAims.get(campaignId)?.has(tokenId) ?? false;
}

/** The creature a token is Grappled by, when an Unarmed Strike's Grapple gave it the condition it still has; null otherwise. */
function grappledBy(token: Token): string | null {
  const by = (token.metadata as Record<string, unknown> | undefined)?.grappledBy;
  return typeof by === 'string' && (token.conditions ?? []).includes('Grappled') ? by : null;
}

/** The names of a sheet's features in lower case, without the class and level each came from. */
function featureNamesOf(sheet: Record<string, unknown> | null): Set<string> {
  return new Set(readFeatures(sheet).map((feature) => featureName(feature.name).toLowerCase()));
}

/** The option that casts Divine Smite with Paladin's Smite, without a spell slot. */
const FREE_SMITE = 'Divine Smite (no slot)';

/** The weapon a token's Sacred Weapon imbues, by its attack's name, while the 10 minutes last; null otherwise. */
function sacredWeaponOf(token: Token): string | null {
  const held = (token.metadata as Record<string, unknown> | undefined)?.sacredWeapon as { weapon?: unknown; until?: unknown } | undefined;
  if (!held || typeof held.weapon !== 'string' || typeof held.until !== 'number' || held.until < Date.now()) return null;
  return held.weapon;
}

type BardMap = Parameters<typeof creatureSees>[2] & FoggedMap & { tileHeights: unknown; feetPerSquare: number; diagonalRule: string; lightingEnabled: boolean };

/**
 * The Bards that could answer a creature with a Reaction: on its layer, above
 * 0 Hit Points, able to act, with the reaction unspent and within `feet`.
 * With `seeing`, only those on another side that can see the creature
 * (Cutting Words); without, those on its own side or itself (Countercharm).
 */
async function bardsNear(campaignId: string, map: BardMap, tokens: readonly Token[], creature: Token, feet: number, seeing: boolean): Promise<Array<{ token: Token; sheet: Record<string, unknown> }>> {
  const board = {
    heights: readTileHeights(map.tileHeights),
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
  };
  const side = sideOf({ type: creature.type ?? 'npc', disposition: creature.disposition ?? null });
  const spent = getCombatState(campaignId).reactionsSpent;
  const found: Array<{ token: Token; sheet: Record<string, unknown> }> = [];
  if (seeing && (hiddenFromPlayers(creature) || readConditions(creature.conditions ?? []).has.has('invisible'))) return found;
  for (const token of tokens) {
    if (!token.characterId || token.layer !== creature.layer || (token.hp && token.hp.current <= 0) || spent.includes(token.id)) continue;
    const own = sideOf({ type: token.type ?? 'npc', disposition: token.disposition ?? null });
    if (seeing ? token.id === creature.id || own === null || own === side : token.id !== creature.id && (own === null || own !== side)) continue;
    const state = readConditions(token.conditions ?? []);
    if (!canAct(state) || (seeing && state.has.has('blinded'))) continue;
    if (distanceFeet(standing(token), standing(creature), board) > feet) continue;
    if (seeing && keptFromPlayerOf(token, creature, map)) continue;
    if (seeing && map.lightingEnabled && !creatureSees(token, creature, map)) continue;
    const sheet = await sheetOf(token, campaignId);
    if (sheet && (seeing ? canCutWords(sheet) : hasCountercharm(sheet))) found.push({ token, sheet });
  }
  return found;
}

/**
 * Cutting Words, as the rules have it: once a creature's roll is known, each
 * Lore Bard that could answer it is asked in turn until one does. The choice
 * and the Bardic Inspiration die rolled come back, null when nobody takes it;
 * the use and the Reaction are the caller's to spend.
 */
async function offerCuttingWords(io: Server, campaignId: string, map: BardMap, tokens: readonly Token[], creature: Token, text: string, options: readonly string[]): Promise<{ bard: Token; choice: string; rolled: number } | null> {
  if (options.length === 0) return null;
  for (const { token, sheet } of await bardsNear(campaignId, map, tokens, creature, CUTTING_WORDS_FEET, true)) {
    const sides = bardicSides(sheet);
    const choice = await askReaction(io, campaignId, { token, text: `${text} ${token.name} can subtract a d${sides} with Cutting Words (a Reaction and a use of Bardic Inspiration).`, options });
    if (choice) return { bard: token, choice, rolled: rollDie(sides) };
  }
  return null;
}

/** Set one key of a token's metadata (null to remove it), and tell the table. */
export async function setTokenMetadata(io: Server, campaignId: string, mapId: string, tokenId: string, key: string, value: unknown): Promise<void> {
  const map = { id: mapId };
  const updated = await withMapsLocked([map.id], async (tx) => {
    const fresh = await tx.map.findUnique({ where: { id: map.id } });
    if (!fresh) return null;
    const list = readTokens(fresh.tokens);
    const token = list.find((t) => t.id === tokenId);
    if (!token) return null;
    const metadata = { ...(token.metadata ?? {}) };
    if (value !== null && value !== undefined) metadata[key] = value;
    else delete metadata[key];
    token.metadata = metadata;
    return tx.map.update({ where: { id: map.id }, data: { tokens: toJson(list) } });
  });
  if (updated) await bestEffort(`map after ${key}`, () => broadcastMapData(io, campaignId, updated as unknown as Parameters<typeof broadcastMapData>[2]));
}

/** A character gains Temporary Hit Points: they do not add up, so it keeps the larger. What it has after comes back. */
async function giveTemporaryHitPoints(io: Server, campaignId: string, characterId: string, amount: number): Promise<number> {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return null;
    const sheet = (fresh.data ?? {}) as Record<string, unknown>;
    const hp = (sheet.hp ?? {}) as { current?: number; maximum?: number; temporary?: number };
    const temporary = Math.max(typeof hp.temporary === 'number' ? hp.temporary : 0, amount);
    return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, hp: { ...hp, temporary } }) } });
  });
  if (!updated) return 0;
  const hp = extractCharacterHp(DND, (updated.data ?? {}) as Record<string, unknown>);
  if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp });
  await bestEffort('sheet after Temporary Hit Points', () =>
    emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
  );
  return hp?.temp ?? amount;
}

/** A creature that takes damage stops being turned: the conditions Turn Undead or Abjure Foes gave it come off. */
async function endTurned(io: Server, campaignId: string, mapId: string, token: Token): Promise<string[]> {
  const combat = getCombatState(campaignId);
  // A Rogue's Knock Out and a Paladin's Abjure Foes end the same way.
  const turned = combat.marks.filter(
    (mark) => mark.kind === 'condition' && mark.targetId === token.id && (mark.action === 'Turn Undead' || mark.action === 'Knock Out' || mark.action === 'Abjure Foes')
  );
  if (turned.length === 0) return [];
  combat.marks = combat.marks.filter((mark) => !turned.includes(mark));
  setCombatState(campaignId, combat);
  for (const mark of turned) await takeCondition(io, campaignId, mapId, token.id, mark.condition!);
  return [
    ...(turned.some((mark) => mark.action === 'Turn Undead') ? [`${token.name} is no longer turned`] : []),
    ...(turned.some((mark) => mark.action === 'Knock Out') ? [`${token.name} is no longer Unconscious (Knock Out)`] : []),
    ...(turned.some((mark) => mark.action === 'Abjure Foes') ? [`${token.name} is no longer Frightened (Abjure Foes)`] : []),
  ];
}

/** Hunter's Mark, as a sheet names it. */
const HUNTERS_MARK = /^hunter[’']?s mark$/i;

/** The creature a Ranger's Hunter's Mark marks, while it concentrates on it; null otherwise. */
function huntersMarkOf(campaignId: string, tokenId: string): string | null {
  const mark = getCombatState(campaignId).marks.find(
    (entry) => entry.kind === 'concentration' && entry.attackerId === tokenId && HUNTERS_MARK.test(entry.action ?? '')
  );
  return mark && mark.targetId !== tokenId ? mark.targetId : null;
}

/** The condition marks of the concentration spell a caster held: they end with it. */
const heldBy = (tokenId: string) => (mark: WeaponMark) => mark.kind === 'condition' && mark.spell?.casterId === tokenId && mark.spell.concentration;

/**
 * `marked` is the creature a spell such as Hunter's Mark marks; the caster itself otherwise. The concentration it
 * ends takes its spell's conditions with it: their marks come back, for `releaseSpellConditions`.
 */
export function startConcentration(campaignId: string, tokenId: string, spell: string, marked: string = tokenId): WeaponMark[] {
  noteConcentrationEnd(campaignId, tokenId);
  const combat = getCombatState(campaignId);
  if (!combat.active) return [];
  const released = combat.marks.filter(heldBy(tokenId));
  combat.marks = [
    ...combat.marks.filter((mark) => !(mark.kind === 'concentration' && mark.attackerId === tokenId) && !released.includes(mark)),
    { kind: 'concentration', attackerId: tokenId, targetId: marked, action: spell, turnEndsLeft: 1 },
  ];
  dropConcentrationZones(combat, tokenId);
  lapseSpellMarks(campaignId, combat);
  setCombatState(campaignId, combat);
  return released;
}

/** The caster's concentration ends, and the conditions its spell gave with it: their marks come back. */
export function endConcentration(campaignId: string, tokenId: string): WeaponMark[] {
  noteConcentrationEnd(campaignId, tokenId);
  const combat = getCombatState(campaignId);
  const released = combat.marks.filter(heldBy(tokenId));
  combat.marks = combat.marks.filter((mark) => !(mark.kind === 'concentration' && mark.attackerId === tokenId) && !released.includes(mark));
  dropConcentrationZones(combat, tokenId);
  lapseSpellMarks(campaignId, combat);
  setCombatState(campaignId, combat);
  return released;
}

/** The spells whose marks ended with their caster's concentration, by campaign, until `settleSpellEnds` says so. */
const endedSpells = new Map<string, Array<{ spell: string; targetIds: string[] }>>();

/**
 * Take off the spell marks (Bless, Haste…) whose caster no longer concentrates on their spell. A creature that
 * Haste leaves is Incapacitated until the end of its next turn: a condition mark, put on its token when settled.
 * Changes `combat`; the caller stores it.
 */
function lapseSpellMarks(campaignId: string, combat: ReturnType<typeof getCombatState>): void {
  const { kept, lapsed } = lapsedSpellMarks(combat.marks, (spell) => findSpell(spell)?.concentration === true);
  if (lapsed.length === 0) return;
  const lethargic = lapsed.filter((mark) => mark.action === 'Haste').map((mark) => mark.targetId);
  combat.marks = [
    ...kept.filter((mark) => !(mark.kind === 'condition' && mark.action === 'Haste' && lethargic.includes(mark.targetId))),
    ...lethargic.map((tokenId): WeaponMark => ({
      kind: 'condition', attackerId: tokenId, targetId: tokenId, condition: 'Incapacitated', ends: 'end', action: 'Haste',
      // Until the end of its next turn: on its own turn, that is the one after this.
      turnEndsLeft: combat.currentTokenId === tokenId ? 2 : 1,
    })),
  ];
  const ended = endedSpells.get(campaignId) ?? [];
  for (const spell of new Set(lapsed.map((mark) => mark.action!))) {
    ended.push({ spell, targetIds: lapsed.filter((mark) => mark.action === spell).map((mark) => mark.targetId) });
  }
  endedSpells.set(campaignId, ended);
}

/** Say which spells ended with their caster's concentration, and put Haste's lethargy on its creatures' tokens. */
async function settleSpellEnds(io: Server, campaignId: string): Promise<string[]> {
  // A spell that left nothing on anyone needs no line of its own: the one that ended the concentration names it.
  const kept = (await settleConcentration(io, campaignId)).filter((line) => !/ ends$/.test(line));
  const ended = endedSpells.get(campaignId);
  if (!ended || ended.length === 0) return kept;
  endedSpells.delete(campaignId);
  // Each creature is looked up on the map the fight has it on.
  const combatants = getCombatState(campaignId).combatants;
  const found = new Map<string, { name: string; mapId: string }>();
  for (const mapId of new Set(combatants.map((entry) => entry.mapId))) {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    for (const t of map ? readTokens(map.tokens) : []) if (!found.has(t.id)) found.set(t.id, { name: t.name, mapId });
  }
  const nameOf = (tokenId: string) => found.get(tokenId)?.name ?? 'a creature';
  const lines: string[] = [...kept];
  for (const { spell, targetIds } of ended) {
    lines.push(`${spell} ends on ${targetIds.map(nameOf).join(', ')}`);
    if (spell !== 'Haste') continue;
    for (const tokenId of targetIds) {
      const where = found.get(tokenId);
      if (!where) continue;
      await giveCondition(io, campaignId, where.mapId, tokenId, 'Incapacitated');
      lines.push(`${nameOf(tokenId)} is Incapacitated until the end of its next turn as Haste's lethargy washes over it, with a Speed of 0`);
    }
  }
  return lines;
}

/**
 * Put a spell's marks on creatures in the fight: a casting on a creature replaces an earlier casting of the same
 * spell on it, by anyone. False when no fight is under way, or the caster does not concentrate on the spell.
 */
function addSpellMarks(campaignId: string, casterId: string, spell: string, targetIds: readonly string[], extra: Partial<WeaponMark> = {}): boolean {
  const combat = getCombatState(campaignId);
  if (!combat.active || concentrationOf(campaignId, casterId) !== spell) return false;
  combat.marks = [
    ...combat.marks.filter((mark) => !(mark.kind === 'spell' && mark.action === spell && targetIds.includes(mark.targetId))),
    ...targetIds.map((targetId): WeaponMark => ({ ...extra, kind: 'spell', attackerId: casterId, targetId, action: spell, turnEndsLeft: 1 })),
  ];
  setCombatState(campaignId, combat);
  return true;
}

/** Bane, Slow and Faerie Fire: their effect on each creature that failed the save, while the caster concentrates. */
function markFailedSaves(campaignId: string, casterId: string, action: CombatAction, failed: readonly Token[], dc: number): string[] {
  const spell = action.spell ? findSpell(action.spell.id) : null;
  if (!spell || !FAILED_SAVE_SPELLS[spell.id] || failed.length === 0) return [];
  const names = failed.map((token) => token.name).join(', ');
  // Slow is saved against again at the end of each of the creature's turns.
  const marked = addSpellMarks(campaignId, casterId, spell.name, failed.map((token) => token.id), spell.id === 'slow' ? { save: { ability: 'wis', dc } } : {});
  return [marked ? `${names}: under ${spell.name} while ${spell.name} lasts` : `${names}: under ${spell.name} (outside a fight its effect is the table's to keep)`];
}

/**
 * A concentrating creature that takes damage makes a Constitution save
 * against DC 10 or half the damage, up to 30, and loses its concentration on
 * a failure, or at once at 0 Hit Points. The lines say what happened.
 */
async function keepConcentration(
  io: Server,
  campaignId: string,
  damaged: ReadonlyArray<{ token: Token; sheet: Record<string, unknown> | null; dealt: number; current: number }>
): Promise<string[]> {
  const lines: string[] = [];
  for (const { token, sheet, dealt, current } of damaged) {
    const spell = concentrationOf(campaignId, token.id, token);
    if (!spell || dealt <= 0) continue;
    if (current <= 0) {
      const released = endConcentration(campaignId, token.id);
      lines.push(`${token.name} loses concentration on ${spell} (0 Hit Points)`, ...(await releaseSpellConditions(io, campaignId, released)));
      continue;
    }
    // Relentless Hunter: damage cannot break a Ranger's concentration on Hunter's Mark.
    if (HUNTERS_MARK.test(spell) && hasRangerFeature(sheet, 'Relentless Hunter')) {
      lines.push(`${token.name} keeps concentration on ${spell} (Relentless Hunter)`);
      continue;
    }
    const dc = concentrationDC(dealt);
    const modifiers = saveModifiers(readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), 'con');
    // Bless and Bane on the save, and a Warlock's Eldritch Mind.
    const cast = spellSave(campaignId, token, 'con');
    const steady = [...(warlockHas(sheet, 'Eldritch Mind') ? ['Eldritch Mind'] : []), ...(concentratesExtended(token) ? ['Extended Spell'] : [])];
    const spelled = steady.length > 0 ? { ...cast, advantage: true, note: [cast.note, ...steady].filter(Boolean).join(', ') } : cast;
    const outcome = savingThrow(
      { bonus: (saveBonusOf(token, sheet, 'con') ?? 0) + modifiers.penalty + spelled.bonus, dc, mode: withSpellMode(modifiers.mode, spelled), autoFail: modifiers.autoFail },
      hasLuck(sheet) ? lucky(rollDie) : rollDie
    );
    const rolled = outcome.roll ? `${outcome.roll.total} vs DC ${dc}${spelled.note ? `, ${spelled.note}` : ''}` : `DC ${dc}`;
    if (outcome.success) lines.push(`${token.name} keeps concentration on ${spell} (${rolled})`);
    else {
      const released = endConcentration(campaignId, token.id);
      lines.push(`${token.name} loses concentration on ${spell} (${rolled})`, ...(await releaseSpellConditions(io, campaignId, released)));
    }
  }
  return lines;
}

/** The Legendary Actions a creature has taken since its last turn. */
function legendarySpent(campaignId: string, tokenId: string): number {
  return getCombatState(campaignId).marks.filter((mark) => mark.kind === 'legendary' && mark.attackerId === tokenId).length;
}

/**
 * Why a creature cannot take a Legendary Action now, or null. In a fight it
 * takes one after another creature's turn, not on its own, while it has uses
 * left this round; outside one nothing counts them.
 */
function legendaryRefusal(campaignId: string, token: Token): string | null {
  const combat = getCombatState(campaignId);
  if (!combat.active) return null;
  if (combat.currentTokenId === token.id) return `${token.name} takes Legendary Actions after another creature's turn, not on its own`;
  const max = legendaryUses(token.statBlock as Parameters<typeof legendaryUses>[0]);
  if (legendarySpent(campaignId, token.id) >= max) return `${token.name} has no Legendary Action uses left this round`;
  return null;
}

/** One Legendary Action taken: a use gone until the creature's turn starts. */
function spendLegendary(campaignId: string, tokenId: string): void {
  const combat = getCombatState(campaignId);
  if (!combat.active) return;
  combat.marks = [...combat.marks, { kind: 'legendary', attackerId: tokenId, targetId: tokenId, turnEndsLeft: 1 }];
  setCombatState(campaignId, combat);
}

/** The "(Recharge …)" actions a creature has spent in the fight, by name. */
function spentRecharges(campaignId: string, tokenId: string): string[] {
  return getCombatState(campaignId)
    .marks.filter((mark) => mark.kind === 'recharge' && mark.attackerId === tokenId && mark.action)
    .map((mark) => mark.action!);
}

/** A "(Recharge …)" action is spent once used, in a fight. */
function spendRecharge(campaignId: string, tokenId: string, action: CombatAction): void {
  const combat = getCombatState(campaignId);
  if (!action.recharge || !combat.active) return;
  combat.marks = [
    ...combat.marks.filter((mark) => !(mark.kind === 'recharge' && mark.attackerId === tokenId && mark.action === action.name)),
    { kind: 'recharge', attackerId: tokenId, targetId: tokenId, action: action.name, turnEndsLeft: 1 },
  ];
  setCombatState(campaignId, combat);
}

/** At the start of a creature's turn, a d6 for each action it has spent: one high enough gives it back. */
async function rechargeAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  const spent = combat.marks.filter((mark) => mark.kind === 'recharge' && mark.attackerId === tokenId && mark.action);
  if (spent.length === 0) return;
  const mapId = combat.combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!token) return;
  const actions = actionsOf(token, await sheetOf(token, campaignId));
  for (const mark of spent) {
    const min = actions.find((action) => action.name === mark.action)?.recharge ?? 7;
    const rolled = rollDie(6);
    const back = rolled >= min;
    if (back) {
      const now = getCombatState(campaignId);
      now.marks = now.marks.filter((kept) => !(kept.kind === 'recharge' && kept.attackerId === tokenId && kept.action === mark.action));
      setCombatState(campaignId, now);
    }
    const summary = `${token.name}'s ${mark.action} ${back ? 'recharges' : 'does not recharge'} (${rolled})`;
    await logRoll(
      io,
      socket,
      campaignId,
      {
        expression: '1d6',
        total: rolled,
        breakdown: {
          expression: '1d6',
          rolls: [{ type: 'dice' as const, notation: '1d6', count: 1, sides: 6, results: [rolled], kept: [rolled], total: rolled }],
          total: rolled,
          formula: `[${rolled}] = ${rolled}`,
        },
      },
      token.name,
      summary,
      hiddenFromPlayers(token)
    );
  }
}
onTurnStart(rechargeAtTurnStart);

/** Heroic Rally (a Champion's Survivor): at the start of its turn, Bloodied with at least 1 Hit Point, it regains 5 + its Constitution modifier. */
async function heroicRallyAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const mapId = getCombatState(campaignId).combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!map || !token?.characterId) return;
  const sheet = await sheetOf(token, campaignId);
  if (!sheet || !hasSurvivor(readFeatures(sheet))) return;
  const hp = extractCharacterHp(DND, sheet);
  const amount = hp ? heroicRally(hp, abilityModifierOf(token, sheet, 'con') ?? 0) : 0;
  if (amount <= 0) return;
  await healToken(io, campaignId, map.id, token, amount);
  await logRoll(
    io,
    socket,
    campaignId,
    {
      expression: `${amount}`,
      total: amount,
      breakdown: { expression: `${amount}`, rolls: [{ type: 'modifier' as const, value: amount }], total: amount, formula: `${amount} = ${amount}` },
    },
    token.name,
    `${token.name} rallies (Survivor): Bloodied at the start of its turn, it regains ${amount} Hit Points`,
    hiddenFromPlayers(token),
    healPlay(map.id, null, [[token.id, amount]])
  );
}
onTurnStart(heroicRallyAtTurnStart);

/**
 * Heroic Warrior (Champion 10): at the start of each of its turns, a Fighter that has no Heroic Inspiration gains it.
 * Peerless Aim (Boon of Combat Prowess) is back as its holder's turn starts.
 */
async function heroicWarriorAtTurnStart(_io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  peerlessAims.get(campaignId)?.delete(tokenId);
  const mapId = getCombatState(campaignId).combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!token?.characterId) return;
  const sheet = await sheetOf(token, campaignId);
  if (!hasHeroicWarrior(sheet) || hasHeroicInspiration(sheet)) return;
  await setHeroicInspiration(campaignId, token.characterId, true);
}
onTurnStart(heroicWarriorAtTurnStart);

/**
 * At the end of a creature's turn, the saves it repeats against conditions
 * that say so: rolled by the server, logged, and on a success the condition
 * comes off its token.
 */
async function repeatSavesAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  const due = combat.marks.filter((mark) => mark.kind === 'condition' && mark.ends === 'save' && mark.targetId === tokenId && mark.save);
  if (due.length === 0) return;
  const mapId = combat.combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!map || !token) return;
  const sheet = await sheetOf(token, campaignId);
  // A spell's conditions are saved against once, as the spell: a success ends every one it gave (Hideous Laughter).
  const sameSpell = (mark: WeaponMark) => (kept: WeaponMark) =>
    kept.kind === 'condition' && kept.targetId === tokenId && (mark.spell ? kept.spell?.casterId === mark.spell.casterId && kept.action === mark.action : kept.condition === mark.condition);
  const seen = new Set<string>();
  for (const mark of due) {
    if (mark.spell) {
      const key = `${mark.spell.casterId}:${mark.action}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const against = mark.spell ? mark.action! : mark.condition!;
    const ability = mark.save!.ability as Ability;
    const dc = mark.save!.dc;
    const modifiers = saveModifiers(readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), ability, {
      dangerSense: hasFeature(readFeatures(sheet), 'Danger Sense'),
    });
    const aura = await auraFor(campaignId, map.id, token);
    // Bless, Bane, Haste and Slow on the save.
    const spelled = spellSave(campaignId, token, ability);
    const trait = speciesSaveAdvantage(sheet, ability, getCombatState(campaignId).marks.filter(sameSpell(mark)).map((kept) => kept.condition!));
    const outcome = savingThrow(
      { bonus: (saveBonusOf(token, sheet, ability) ?? 0) + aura.bonus + modifiers.penalty + spelled.bonus, dc, mode: withSpellMode(modifiers.mode, { ...spelled, advantage: spelled.advantage || trait !== null }), autoFail: modifiers.autoFail },
      hasLuck(sheet) ? lucky(rollDie) : rollDie
    );
    const label = `${ABILITY_FULL[ability][0].toUpperCase()}${ABILITY_FULL[ability].slice(1)}`;
    const ended = getCombatState(campaignId).marks.filter(sameSpell(mark));
    const lost = [...new Set(ended.map((kept) => kept.condition!))];
    // Sleep: a second failure turns the first condition into the next, for the rest of the spell.
    const then = !outcome.success && mark.spell?.then ? mark.spell.then : null;
    const result = outcome.success ? `, success: no longer ${lost.join(' and ') || mark.condition}` : then ? `, failure: ${mark.condition} becomes ${then}` : ', failure';
    const summary = `${token.name} repeats the ${label} save against ${against}: ${outcome.roll ? `${outcome.roll.total} vs DC ${dc}` : `fails (DC ${dc})`}${result}${outcome.success ? '' : await hurtOnFailedRepeat(io, campaignId, map.id, token, mark.action)}`;
    if (outcome.success) {
      for (const condition of lost) await takeCondition(io, campaignId, map.id, tokenId, condition);
      const now = getCombatState(campaignId);
      now.marks = now.marks.filter((kept) => !sameSpell(mark)(kept));
      setCombatState(campaignId, now);
    } else if (then) {
      await takeCondition(io, campaignId, map.id, tokenId, mark.condition!);
      await giveCondition(io, campaignId, map.id, tokenId, then);
      const now = getCombatState(campaignId);
      const { casterId, mapId: on, concentration, onDamage } = mark.spell!;
      now.marks = [
        ...now.marks.filter((kept) => !(kept.kind === 'condition' && kept.targetId === tokenId && (kept.condition === then || kept.condition === mark.condition))),
        {
          kind: 'condition',
          attackerId: tokenId,
          targetId: tokenId,
          condition: then,
          ends: 'spell',
          turnEndsLeft: 1,
          action: mark.action,
          spell: { casterId, mapId: on, concentration, ...(onDamage ? { onDamage } : {}) },
        },
      ];
      setCombatState(campaignId, now);
    }
    const roll = outcome.roll;
    if (roll) {
      const notation = roll.mode === 'normal' ? '1d20' : roll.mode === 'advantage' ? '2d20kh1' : '2d20kl1';
      const sign = roll.modifier < 0 ? '-' : '+';
      const expression = `${notation}${sign}${Math.abs(roll.modifier)}`;
      await logRoll(
        io,
        socket,
        campaignId,
        {
          expression,
          total: roll.total,
          breakdown: {
            expression,
            rolls: [
              { type: 'dice' as const, notation, count: roll.dice.length, sides: 20, results: roll.dice, kept: [roll.natural], total: roll.natural },
              { type: 'modifier' as const, value: roll.modifier },
            ],
            total: roll.total,
            formula: `[${roll.dice.join(', ')}] ${sign} ${Math.abs(roll.modifier)} = ${roll.total}`,
          },
        },
        token.name,
        summary,
        hiddenFromPlayers(token)
      );
    }
  }
}
onTurnEnd(repeatSavesAtTurnEnd);

/** Heroism: at the start of each of its turns, the creature gains Temporary Hit Points equal to its caster's spellcasting modifier. */
async function heroismAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  const mark = combat.marks.find((entry) => entry.kind === 'spell' && entry.action === 'Heroism' && entry.targetId === tokenId);
  if (!mark || !mark.amount) return;
  const mapId = combat.combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!map || !token) return;
  await giveTemporaryHitPointsTo(io, campaignId, map.id, token, mark.amount);
  await logRoll(
    io,
    socket,
    campaignId,
    { expression: `${mark.amount}`, total: mark.amount, breakdown: { expression: `${mark.amount}`, rolls: [{ type: 'modifier' as const, value: mark.amount }], total: mark.amount, formula: `${mark.amount} = ${mark.amount}` } },
    token.name,
    `${token.name} gains ${mark.amount} Temporary Hit Points (Heroism)`,
    hiddenFromPlayers(token)
  );
}
onTurnStart(heroismAtTurnStart);

/** Slow: at the end of each of its turns, an affected creature repeats the Wisdom save, and a success ends the spell on it. */
async function slowSaveAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  const due = combat.marks.filter((mark) => mark.kind === 'spell' && mark.targetId === tokenId && mark.save);
  if (due.length === 0) return;
  const mapId = combat.combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!map || !token) return;
  const sheet = await sheetOf(token, campaignId);
  for (const mark of due) {
    const ability = mark.save!.ability as Ability;
    const dc = mark.save!.dc;
    const modifiers = saveModifiers(readConditions(token.conditions ?? [], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), ability);
    const aura = await auraFor(campaignId, map.id, token);
    const spelled = spellSave(campaignId, token, ability);
    const outcome = savingThrow(
      { bonus: (saveBonusOf(token, sheet, ability) ?? 0) + aura.bonus + modifiers.penalty + spelled.bonus, dc, mode: withSpellMode(modifiers.mode, spelled), autoFail: modifiers.autoFail },
      hasLuck(sheet) ? lucky(rollDie) : rollDie
    );
    if (outcome.success) {
      const now = getCombatState(campaignId);
      now.marks = now.marks.filter((kept) => kept !== mark && !(kept.kind === 'spell' && kept.targetId === tokenId && kept.action === mark.action && kept.attackerId === mark.attackerId));
      setCombatState(campaignId, now);
    }
    const roll = outcome.roll;
    const summary = `${token.name} repeats the ${ABILITY_FULL[ability]} save against ${mark.action}: ${roll ? `${roll.total} vs DC ${dc}` : `fails (DC ${dc})`}${spelled.note ? ` (${spelled.note})` : ''}${outcome.success ? `, success: ${mark.action} ends on it` : ', failure'}`;
    const sign = (roll?.modifier ?? 0) < 0 ? '-' : '+';
    const notation = !roll || roll.mode === 'normal' ? '1d20' : roll.mode === 'advantage' ? '2d20kh1' : '2d20kl1';
    const expression = `${notation}${sign}${Math.abs(roll?.modifier ?? 0)}`;
    await logRoll(
      io,
      socket,
      campaignId,
      {
        expression,
        total: roll?.total ?? 0,
        breakdown: {
          expression,
          rolls: roll
            ? [
                { type: 'dice' as const, notation, count: roll.dice.length, sides: 20, results: roll.dice, kept: [roll.natural], total: roll.natural },
                { type: 'modifier' as const, value: roll.modifier },
              ]
            : [],
          total: roll?.total ?? 0,
          formula: roll ? `[${roll.dice.join(', ')}] ${sign} ${Math.abs(roll.modifier)} = ${roll.total}` : 'no roll',
        },
      },
      token.name,
      summary,
      hiddenFromPlayers(token)
    );
  }
}
onTurnEnd(slowSaveAtTurnEnd);

/**
 * A save a Monk's feature calls for (a redirected attack, Open Hand
 * Technique): rolled with the creature's conditions and the best Aura of
 * Protection it stands in. Answers whether it saved and "Dexterity 12 vs DC 14".
 */
async function monkFeatureSave(
  campaignId: string,
  mapId: string,
  token: Token,
  sheet: Record<string, unknown> | null,
  ability: Ability,
  dc: number,
  conditions: readonly string[] = token.conditions ?? []
): Promise<{ success: boolean; text: string }> {
  const modifiers = saveModifiers(readConditions([...conditions], typeof sheet?.exhaustionLevel === 'number' ? sheet.exhaustionLevel : undefined), ability, {
    dangerSense: sheet !== null && hasFeature(readFeatures(sheet), 'Danger Sense'),
  });
  const aura = await auraFor(campaignId, mapId, token);
  const save = savingThrow(
    { bonus: (saveBonusOf(token, sheet, ability) ?? 0) + aura.bonus + modifiers.penalty, dc, mode: withSpellMode(modifiers.mode, { advantage: speciesSaveAdvantage(sheet, ability) !== null }), autoFail: modifiers.autoFail },
    sheet && hasLuck(sheet) ? lucky(rollDie) : rollDie
  );
  const label = `${ABILITY_FULL[ability][0].toUpperCase()}${ABILITY_FULL[ability].slice(1)}`;
  return { success: save.success, text: `${label} ${save.roll ? save.roll.total : 'no roll'} vs DC ${dc}` };
}

/**
 * Self-Restoration (Monk 10): at the end of each of its turns, the Monk ends
 * one of Charmed, Frightened or Poisoned on itself. With one of them it comes
 * off; with several its player is asked which, and the first goes when nobody
 * answers. No roll is made, so the table sees the condition leave the token.
 */
async function selfRestorationAtTurnEnd(io: Server, _socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  const combat = getCombatState(campaignId);
  const mapId = combat.combatants.find((entry) => entry.tokenId === tokenId)?.mapId;
  const map = mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const token = map ? readTokens(map.tokens).find((t) => t.id === tokenId) : undefined;
  if (!map || !token?.characterId) return;
  const carried = selfRestorable(token.conditions ?? []);
  if (carried.length === 0) return;
  const sheet = await sheetOf(token, campaignId);
  if (!sheet || !hasFeature(readFeatures(sheet), 'Self-Restoration')) return;
  const asked =
    carried.length > 1
      ? await askReaction(io, campaignId, {
          token,
          text: `${token.name}'s turn ends. Self-Restoration ends one condition:`,
          options: carried,
        })
      : null;
  const condition = asked ?? carried[0];
  await takeCondition(io, campaignId, map.id, tokenId, condition);
  const now = getCombatState(campaignId);
  now.marks = now.marks.filter((kept) => !(kept.kind === 'condition' && kept.targetId === tokenId && kept.condition?.toLowerCase() === condition.toLowerCase()));
  setCombatState(campaignId, now);
}
onTurnEnd(selfRestorationAtTurnEnd);

/** What a save rolled by the server leaves to be asked once it is rolled, by `afterSaveChain`, and what was taken. */
interface AfterSaveChain {
  /** The save worked out again with what was taken. */
  result: SaveResult;
  /** Indomitable Might's lines, for the summary. */
  mightLines: string[];
  /** Superior Hunter's Defense's lines, for the summary. */
  defenseLines: string[];
  /** Targets (by index) that rolled again (Indomitable, Disciplined Survivor, Heroic Inspiration), and with what. */
  rerolled: Set<number>;
  disciplined: Set<number>;
  inspiredAgain: Set<number>;
  /** The Bard whose Countercharm each target took. */
  countercharmed: Map<number, Token>;
  /** Dark One's Own Luck's d10, and Stroke of Luck, by target. */
  ownLuckSaves: Map<number, number>;
  luckySaves: Set<number>;
  /** The damage type each Hunter resists with Superior Hunter's Defense. */
  resistedBy: Map<number, DamageType>;
}

/**
 * What the rules let a creature do once it has failed a save the server rolled, asked in turn
 * (`askReaction`, up to 30 s each) and the save worked out again after each with `fixed`:
 * Indomitable Might, then Indomitable, Disciplined Survivor and Heroic Inspiration in one prompt,
 * Countercharm, Bardic Inspiration (its die spent as it is rolled), Dark One's Own Luck, Stroke of
 * Luck and Superior Hunter's Defense. Nothing else is spent here: `spendAfterSave` spends what was
 * taken, once the caller knows the action stands. `combat.save` and a spell zone's save use it.
 */
async function afterSaveChain(
  io: Server,
  campaignId: string,
  input: {
    map: ReactionMap;
    tokens: readonly Token[];
    saveRequest: Parameters<typeof resolveSave>[0];
    result: SaveResult;
    targetTokens: readonly Token[];
    targetSheets: ReadonlyArray<Record<string, unknown> | null>;
    auras: ReadonlyArray<{ immune: Record<string, string> }>;
    action: CombatAction;
    ability: Ability;
  }
): Promise<AfterSaveChain | { error: string }> {
  const { map, tokens, saveRequest, targetTokens, targetSheets, auras, action, ability } = input;
  let result: ReturnType<typeof resolveSave> = input.result;
  // Indomitable Might: a Barbarian's failed Strength save uses its Strength score when that is higher than the total.
  const mightLines: string[] = [];
  if (ability === 'str') {
    const raised = new Map<number, number>();
    for (const [index, target] of result.targets.entries()) {
      if (target.outcome.success || target.outcome.roll === null) continue;
      const total = indomitableMight(targetSheets[index], target.outcome.roll.total);
      if (total !== null && total >= target.outcome.dc) raised.set(index, total);
    }
    if (raised.size > 0) {
      const first = result;
      result = resolveSave({
        ...saveRequest,
        fixed: {
          damage: first.damage,
          saves: first.targets.map((target, index) => {
            const total = raised.get(index);
            if (total === undefined || !target.outcome.roll) return { outcome: target.outcome };
            mightLines.push(`${targetTokens[index].name} uses its Strength score, ${total} (Indomitable Might, rolled ${target.outcome.roll.total})`);
            return { outcome: { ...target.outcome, roll: { ...target.outcome.roll, total }, success: true } };
          }),
        },
      });
      if (!result.ok) return { error: result.reason };
    }
  }
  // Indomitable: a Fighter that failed a save it rolled is asked, and may roll it again with its Fighter level added.
  // Disciplined Survivor: a Monk that failed is asked the same way; a Focus Point rolls the save again as it was.
  const rerolled = new Set<number>();
  const disciplined = new Set<number>();
  const inspiredAgain = new Set<number>();
  for (const [index, target] of result.targets.entries()) {
    const bonus = indomitableBonus(targetSheets[index]);
    const own = targetSheets[index];
    const focusLeft = own ? resourcesOf(own).find((entry) => entry.name === 'Focus Points') : undefined;
    const survivor = own !== null && hasFeature(readFeatures(own), 'Disciplined Survivor') && focusLeft !== undefined && focusLeft.used < focusLeft.max;
    const heroic = targetTokens[index].characterId !== undefined && targetTokens[index].characterId !== null && hasHeroicInspiration(own);
    if (target.outcome.success || target.outcome.roll === null || (bonus === null && !survivor && !heroic)) continue;
    const choice = await askReaction(io, campaignId, {
      token: targetTokens[index],
      text: `${targetTokens[index].name} fails the ${ABILITY_FULL[ability]} save against ${action.name} (${target.outcome.roll.total} vs DC ${result.dc}).`,
      options: [...(bonus !== null ? ['Indomitable'] : []), ...(survivor ? ['Disciplined Survivor'] : []), ...(heroic ? [HEROIC_INSPIRATION] : [])],
    });
    // Heroic Inspiration: one d20 of the save is rolled again, and the new roll stands.
    if (choice === HEROIC_INSPIRATION) {
      rerolled.add(index);
      inspiredAgain.add(index);
    }
    if (choice === 'Indomitable') rerolled.add(index);
    if (choice === 'Disciplined Survivor') {
      rerolled.add(index);
      disciplined.add(index);
    }
  }
  if (rerolled.size > 0) {
    const first = result;
    result = resolveSave({
      ...saveRequest,
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target, index) => {
          if (!rerolled.has(index)) return { outcome: target.outcome };
          if (inspiredAgain.has(index)) {
            return { outcome: rerolledSave(target.outcome, hasLuck(targetSheets[index]) ? lucky(rollDie) : rollDie), first: target.outcome, rerolledBy: HEROIC_INSPIRATION };
          }
          const input = disciplined.has(index)
            ? target.rolledWith
            : { ...target.rolledWith, bonus: target.rolledWith.bonus + indomitableBonus(targetSheets[index])! };
          return {
            outcome: savingThrow(input, hasLuck(targetSheets[index]) ? lucky(rollDie) : rollDie),
            first: target.outcome,
            ...(disciplined.has(index) ? { rerolledBy: 'Disciplined Survivor' } : {}),
          };
        }),
      },
    });
    if (!result.ok) return { error: result.reason };
  }
  // Countercharm: when a save against an effect that applies Charmed or Frightened fails, a Bard within 30 feet of
  // the creature (or the creature itself) is asked; its Reaction has the save rolled again, with Advantage.
  const countercharmed = new Map<number, Token>();
  if (charmsOrFrightens(action)) {
    for (const [index, target] of result.targets.entries()) {
      if (target.outcome.success || target.outcome.roll === null) continue;
      // An aura, or a raging Berserker's Mindless Rage, that keeps every condition of the effect off the creature
      // leaves Countercharm nothing to change.
      const raging = isRaging(campaignId, targetTokens[index].id);
      const immune = {
        ...Object.fromEntries(MINDLESS_RAGE_CONDITIONS.filter((condition) => mindlessRageBlocks(targetSheets[index], raging, condition)).map((condition) => [condition.toLowerCase(), 'Mindless Rage'])),
        ...auras[index].immune,
      };
      if (countercharmIdle(action, target.dealt > 0, immune)) continue;
      const bards = (await bardsNear(campaignId, map, tokens, targetTokens[index], COUNTERCHARM_FEET, false)).filter(
        (bard) => ![...countercharmed.values()].some((used) => used.id === bard.token.id)
      );
      for (const bard of bards) {
        const choice = await askReaction(io, campaignId, {
          token: bard.token,
          text: `${targetTokens[index].name} fails the ${ABILITY_FULL[ability]} save against ${action.name} (${target.outcome.roll.total} vs DC ${result.dc}).`,
          options: ['Countercharm'],
        });
        if (choice !== 'Countercharm') continue;
        countercharmed.set(index, bard.token);
        break;
      }
    }
  }
  if (countercharmed.size > 0) {
    const first = result;
    result = resolveSave({
      ...saveRequest,
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target, index) => {
          const earlier = target.rerolled ? { first: target.rerolled, rerolledBy: target.rerolledBy ?? 'Indomitable' } : null;
          const bard = countercharmed.get(index);
          if (!bard) return { outcome: target.outcome, ...(earlier ?? {}) };
          const label = bard.id === targetTokens[index].id ? 'Countercharm' : `${bard.name}'s Countercharm`;
          return {
            outcome: savingThrow({ ...target.rolledWith, mode: countercharmMode(target.rolledWith.mode) }, hasLuck(targetSheets[index]) ? lucky(rollDie) : rollDie),
            first: earlier ? earlier.first : target.outcome,
            rerolledBy: earlier ? `${earlier.rerolledBy}, then ${label}` : label,
          };
        }),
      },
    });
    if (!result.ok) return { error: result.reason };
  }
  // Bardic Inspiration: a target that failed a save it rolled, holding the die, is asked; the die is added to its total.
  const inspiredSaves = new Map<number, number>();
  for (const [index, target] of result.targets.entries()) {
    if (target.outcome.success || target.outcome.roll === null) continue;
    const added = await offerInspiration(
      io,
      campaignId,
      map.id,
      targetTokens[index],
      `${targetTokens[index].name} fails the ${ABILITY_FULL[ability]} save against ${action.name} (${target.outcome.roll.total} vs DC ${result.dc}).`
    );
    if (added !== null) inspiredSaves.set(index, added);
  }
  if (inspiredSaves.size > 0) {
    const first = result;
    result = resolveSave({
      ...saveRequest,
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target, index) => {
          const added = inspiredSaves.get(index);
          const kept = { outcome: target.outcome, ...(target.rerolled ? { first: target.rerolled, ...(target.rerolledBy ? { rerolledBy: target.rerolledBy } : {}) } : {}) };
          if (added === undefined || !target.outcome.roll) return kept;
          const total = target.outcome.roll.total + added;
          return { ...kept, outcome: { ...target.outcome, roll: { ...target.outcome.roll, total }, success: total >= target.outcome.dc }, inspired: added };
        }),
      },
    });
    if (!result.ok) return { error: result.reason };
  }
  // Dark One's Own Luck: a Fiend Patron Warlock that failed a save it rolled, with a use left, is asked; 1d10 is added to its total.
  const ownLuckSaves = new Map<number, number>();
  for (const [index, target] of result.targets.entries()) {
    if (target.outcome.success || target.outcome.roll === null || !hasOwnLuckLeft(targetSheets[index])) continue;
    const choice = await askReaction(io, campaignId, {
      token: targetTokens[index],
      text: `${targetTokens[index].name} fails the ${ABILITY_FULL[ability]} save against ${action.name} (${target.outcome.roll.total} vs DC ${result.dc}).`,
      options: [DARK_ONES_OWN_LUCK],
    });
    if (choice === DARK_ONES_OWN_LUCK) ownLuckSaves.set(index, rollDie(DARK_ONES_OWN_LUCK_SIDES));
  }
  if (ownLuckSaves.size > 0) {
    const first = result;
    result = resolveSave({
      ...saveRequest,
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target, index) => {
          const added = ownLuckSaves.get(index);
          const kept = {
            outcome: target.outcome,
            ...(target.rerolled ? { first: target.rerolled, ...(target.rerolledBy ? { rerolledBy: target.rerolledBy } : {}) } : {}),
            ...(target.inspired ? { inspired: target.inspired, ...(target.inspiredBy ? { inspiredBy: target.inspiredBy } : {}) } : {}),
          };
          if (added === undefined || !target.outcome.roll) return kept;
          const total = target.outcome.roll.total + added;
          return { ...kept, outcome: { ...target.outcome, roll: { ...target.outcome.roll, total }, success: total >= target.outcome.dc }, inspired: added, inspiredBy: DARK_ONES_OWN_LUCK };
        }),
      },
    });
    if (!result.ok) return { error: result.reason };
  }
  // Stroke of Luck: a Rogue that still fails a save it rolled, with its use left, is asked; the d20 becomes a 20.
  const luckySaves = new Set<number>();
  for (const [index, target] of result.targets.entries()) {
    if (target.outcome.success || target.outcome.roll === null) continue;
    const failed = `${targetTokens[index].name} fails the ${ABILITY_FULL[ability]} save against ${action.name} (${target.outcome.roll.total} vs DC ${result.dc}).`;
    if (await offerStrokeOfLuck(io, campaignId, targetTokens[index], targetSheets[index], failed)) luckySaves.add(index);
  }
  if (luckySaves.size > 0) {
    const first = result;
    result = resolveSave({
      ...saveRequest,
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target, index) => {
          const kept = {
            outcome: target.outcome,
            ...(target.rerolled ? { first: target.rerolled, ...(target.rerolledBy ? { rerolledBy: target.rerolledBy } : {}) } : {}),
            ...(target.inspired ? { inspired: target.inspired, ...(target.inspiredBy ? { inspiredBy: target.inspiredBy } : {}) } : {}),
          };
          if (!luckySaves.has(index) || !target.outcome.roll) return kept;
          // What was added after the roll stays added.
          const total = target.outcome.roll.total - target.outcome.roll.natural + 20;
          return { ...kept, outcome: { ...target.outcome, roll: { ...target.outcome.roll, natural: 20, total }, success: total >= target.outcome.dc }, turned: target.outcome };
        }),
      },
    });
    if (!result.ok) return { error: result.reason };
  }
  // Superior Hunter's Defense: a Hunter that takes damage is asked, and resists one of its types until the turn ends.
  const defenseLines: string[] = [];
  const resistedBy = new Map<number, DamageType>();
  for (const [index, target] of result.targets.entries()) {
    const hunter = targetTokens[index];
    if (target.dealt <= 0 || !hasHunterFeature(targetSheets[index], SUPERIOR_DEFENSE)) continue;
    // A Bard that took Countercharm for itself has used its reaction on this save.
    const countered = [...countercharmed.values()].some((bard) => bard.id === hunter.id);
    if (countered || getCombatState(campaignId).reactionsSpent.includes(hunter.id) || !canAct(readConditions(hunter.conditions ?? []))) continue;
    const choice = await askReaction(io, campaignId, {
      token: hunter,
      text: `${hunter.name} takes ${target.dealt} damage from ${action.name}.`,
      options: superiorDefenseOptions(result.damage.map((line) => line.type), saveRequest.targets[index].defences),
    });
    const resisted = superiorDefenseType(choice);
    if (resisted) resistedBy.set(index, resisted);
  }
  if (resistedBy.size > 0) {
    const first = result;
    const again = resolveSave({
      ...saveRequest,
      targets: saveRequest.targets.map((target, index) =>
        resistedBy.has(index) ? { ...target, defences: withResistance(target.defences, [resistedBy.get(index)!]) } : target
      ),
      fixed: {
        damage: first.damage,
        saves: first.targets.map((target) => ({
          outcome: target.outcome,
          ...(target.rerolled ? { first: target.rerolled, ...(target.rerolledBy ? { rerolledBy: target.rerolledBy } : {}) } : {}),
          ...(target.inspired !== undefined ? { inspired: target.inspired, ...(target.inspiredBy ? { inspiredBy: target.inspiredBy } : {}) } : {}),
          ...(target.turned ? { turned: target.turned } : {}),
        })),
      },
    });
    if (!again.ok) return { error: again.reason };
    result = again;
    for (const [index, type] of resistedBy) defenseLines.push(`${targetTokens[index].name} resists ${type} damage until the turn ends (${SUPERIOR_DEFENSE})`);
  }
  return { result, mightLines, defenseLines, rerolled, disciplined, inspiredAgain, countercharmed, ownLuckSaves, luckySaves, resistedBy };
}

/** Spend what the creatures took in `afterSaveChain`, once the action stands: reactions, uses, Focus Points, Heroic Inspiration. */
async function spendAfterSave(io: Server, campaignId: string, targetTokens: readonly Token[], chain: AfterSaveChain): Promise<void> {
  // Each Hunter that took Superior Hunter's Defense spends its reaction and resists until the turn ends.
  for (const [index, type] of chain.resistedBy) {
    const hunter = targetTokens[index];
    const hunt = hunterTurnOf(campaignId);
    hunt?.resisting.set(hunter.id, [...(hunt.resisting.get(hunter.id) ?? []), type]);
    await spendReaction(io, campaignId, hunter.id);
  }
  for (const index of chain.ownLuckSaves.keys()) await spendSheetUse(campaignId, targetTokens[index], DARK_ONES_OWN_LUCK);
  for (const index of chain.luckySaves) await spendSheetUse(campaignId, targetTokens[index], 'Stroke of Luck');
  // A target that rolled again with Indomitable spends the use.
  for (const [index, target] of chain.result.targets.entries()) {
    if (target.rerolled && chain.inspiredAgain.has(index)) await setHeroicInspiration(campaignId, targetTokens[index].characterId, false);
    else if (target.rerolled && chain.rerolled.has(index)) await spendSheetUse(campaignId, targetTokens[index], chain.disciplined.has(index) ? 'Focus Points' : 'Indomitable');
  }
  // A Bard that took Countercharm spends its Reaction.
  for (const bard of chain.countercharmed.values()) await spendReaction(io, campaignId, bard.id);
}

// ============================================
// Spell zones (rules/dnd/spellZones.ts): areas a spell leaves on the map, kept in the fight's state, whose save
// falls on a creature that enters one or starts or ends its turn there.
// ============================================

/** The creatures that have made a zone's save on the current turn, by zone: "a creature makes this save only once per turn". */
const zoneSaves = new Map<string, { turn: string; zones: Map<string, Set<string>> }>();

/** The creatures whose zone save is being resolved now, waiting on an answer perhaps, as "turn:zone:creature": not made twice. */
const zoneSavesOpen = new Set<string>();

function savedThisTurn(campaignId: string, zoneId: string): Set<string> {
  // Outside a fight there are no turns: once in each six seconds, the length of a round.
  const turn = getCombatState(campaignId).active ? `${turnSerial(campaignId)}` : `clock ${Math.floor(Date.now() / 6000)}`;
  let kept = zoneSaves.get(campaignId);
  if (kept?.turn !== turn) {
    kept = { turn, zones: new Map() };
    zoneSaves.set(campaignId, kept);
  }
  const saved = kept.zones.get(zoneId) ?? new Set<string>();
  kept.zones.set(zoneId, saved);
  return saved;
}

// What the turns have used goes with the fight across a restart of the server.
keepTurnMemory({
  tokens: { stunningStrikes, frenzies, primalStrikes, resurgences, spellResistances, brutalStrikes, savageAttacks, sneakAttacks, divineStrikes, punchGrabs },
  warlockTurnUses, turnAttacks, hunterTurns, zoneSaves, readiedAttacks, actionSurges, peerlessAims, endedSpells,
});

const zoneBoard = (map: { feetPerSquare: number; diagonalRule: string }): ZoneBoard => ({
  feetPerSquare: map.feetPerSquare,
  diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
});

/**
 * The creatures a zone takes in: on its caster's plane, not spared, not objects. `casterAt` puts its caster elsewhere
 * (an Emanation before a move). `test` is `nearWall` for Wall of Fire's end of a turn (its burning side counts).
 */
function caughtIn(zone: SpellZone, tokens: readonly Token[], board: ZoneBoard, casterAt?: { x: number; y: number }, test: typeof inZone = inZone): Token[] {
  const caster = tokens.find((t) => t.id === zone.casterId);
  const around = caster ? standing(casterAt ? { ...caster, position: casterAt } : caster) : null;
  return tokens.filter(
    (t) => t.type !== 'object' && !awayBySpell(t.metadata) && !zone.spared.includes(t.id) && (!caster || t.layer === caster.layer) && test(zone, { id: t.id, ...standing(t) }, around, board)
  );
}

/**
 * Put the zone a spell leaves as it is cast in the fight, in place of its caster's earlier zone of the same spell.
 * Null for a spell with no zone. Outside a fight the caller keeps it with the spell, on its caster's token (`holdZone`).
 */
function placeZone(
  campaignId: string,
  spell: Spell,
  caster: Token,
  mapId: string,
  center: { x: number; y: number } | null,
  save: { ability: Ability; dc: number } | null,
  slotLevel: number,
  options: { spared?: string[]; damageType?: string; wall?: { cells: Array<{ x: number; y: number }>; hot: Array<{ x: number; y: number }> } } = {}
): SpellZone | null {
  const row = zoneSpellOf(spell);
  const combat = getCombatState(campaignId);
  if (!row) return null;
  const endsRound = combat.active ? zoneEndsRound(row, combat.round) : undefined;
  const made: SpellZone = {
    id: randomUUID(),
    spell: spell.name,
    casterId: caster.id,
    mapId,
    shape: row.area.shape,
    sizeFeet: row.area.sizeFeet,
    center: row.follows ? null : center,
    save: row.visual || row.perFiveFeet ? null : save,
    slotLevel,
    spared: options.spared ?? [],
    concentration: spell.concentration,
    ...(endsRound !== undefined ? { endsRound } : {}),
    ...(options.damageType ?? row.laterDamageType ? { damageType: options.damageType ?? row.laterDamageType } : {}),
    ...(options.wall ? { cells: options.wall.cells, ...(options.wall.hot.length > 0 ? { hot: options.wall.hot } : {}) } : {}),
    ...(row.difficult ? { difficult: row.difficult } : {}),
    ...(row.halvesSpeed ? { halvesSpeed: true as const } : {}),
    ...(row.wall?.blocks ? { blocks: true as const } : {}),
  };
  if (!combat.active) return made;
  combat.zones = [...(combat.zones ?? []).filter((kept) => !(kept.casterId === caster.id && kept.spell === spell.name)), made];
  setCombatState(campaignId, combat);
  return made;
}

/** A concentration's end takes the zones of its spell with it. Changes `combat`; the caller stores it. */
function dropConcentrationZones(combat: ReturnType<typeof getCombatState>, casterId: string): void {
  combat.zones = (combat.zones ?? []).filter((zone) => !(zone.casterId === casterId && zone.concentration));
}

/**
 * A zone's save, for the creatures `targets` that it falls on now (`why` says how): rolled with resolveSave against
 * its DC, damage applied, the conditions of spellConditions.ts given on a failure, Stinking Cloud's Poisoned until
 * the end of the turn, Sleet Storm's lost Concentration, and logged. A creature makes it once a turn when the spell
 * says so.
 */
async function zoneStrike(io: Server, socket: AuthenticatedSocket, campaignId: string, zone: SpellZone, targets: readonly Token[], why: string): Promise<void> {
  const spell = findSpell(zone.spell);
  const row = zoneSpellOf(spell);
  if (!spell || !row || !zone.save || row.visual) return;
  const once = row.oncePerTurn ? savedThisTurn(campaignId, zone.id) : null;
  const serial = turnSerial(campaignId);
  const openSave = (tokenId: string) => `${serial}:${zone.id}:${tokenId}`;
  const map = await prisma.map.findUnique({ where: { id: zone.mapId } });
  if (!map) return;
  const tokens = readTokens(map.tokens);
  const caster = tokens.find((t) => t.id === zone.casterId);
  if (!caster) return;
  const ability = zone.save.ability as Ability;
  const due: Token[] = [];
  const sheets: Array<Record<string, unknown> | null> = [];
  for (const target of targets) {
    const token = tokens.find((t) => t.id === target.id);
    if (!token || once?.has(token.id) || (once && zoneSavesOpen.has(openSave(token.id)))) continue;
    const sheet = await sheetOf(token, campaignId);
    // A token with nothing to save with (no sheet, no stat block) is the table's.
    if (saveBonusOf(token, sheet, ability) === null) continue;
    // A monster at 0 Hit Points is dead: its body saves no more. A character's still counts, as a failed death save.
    if (!sheet && token.hp && token.hp.max > 0 && token.hp.current <= 0) continue;
    // The area does not reach what total cover hides from where it started.
    const from = zone.center ? { cell: zone.center, size: { width: 1, height: 1 } } : standing(caster);
    if (zone.shape !== 'wall' && areaReach(from, caster, [token], map).spared.size > 0) continue;
    due.push(token);
    sheets.push(sheet);
  }
  if (due.length === 0) return;
  // Kept as made once the save stands: a server stopped while a question about it waits has it made again.
  if (once) for (const token of due) zoneSavesOpen.add(openSave(token.id));
  const action: CombatAction = {
    name: spell.name,
    cost: 'action',
    source: 'spell',
    spell: { id: spell.id, level: spell.level },
    ...(zone.shape !== 'wall' ? { area: { shape: zone.shape, sizeFeet: zone.sizeFeet } } : {}),
    save: { ability, dc: zone.save.dc, damage: zoneDamage(spell.id, zone.slotLevel, zone.damageType), halfOnSuccess: spellMechanics(spell).halfOnSuccess },
  };
  const casterSheet = await sheetOf(caster, campaignId);
  const auras = await Promise.all(due.map((token) => auraFor(campaignId, map.id, token)));
  const spelled = due.map((token, index) => withSpeciesTrait(spellSave(campaignId, token, ability), sheets[index], ability, conditionsApplied(action) ?? []));
  // Cover is counted from the zone's centre, or its caster for an Emanation; the caster's own state does not matter.
  const origin = zone.center ? { cell: zone.center, size: { width: 1, height: 1 } } : standing(caster);
  const saveRequest: Parameters<typeof resolveSave>[0] = {
    source: { ...combatant(caster, casterSheet), standing: origin, conditions: [] },
    targets: due.map((token, index) => {
      const own = saveBonusOf(token, sheets[index], ability);
      return {
        ...resistingThisTurn(campaignId, token.id, combatant(token, sheets[index], getCombatState(campaignId).dodging, isRaging(campaignId, token.id))),
        saveBonus: own === null ? null : own + auras[index].bonus + spelled[index].bonus,
        ...(spelled[index].advantage ? { advantage: true } : {}),
        ...(spelled[index].disadvantage ? { disadvantage: true } : {}),
        ...(spelled[index].note ? { note: spelled[index].note! } : {}),
      };
    }),
    action,
    board: { heights: readTileHeights(map.tileHeights), feetPerSquare: map.feetPerSquare, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', others: [], scenery: sceneryBefore(caster, map) },
  };
  const rolled = resolveSave(saveRequest);
  if (!rolled.ok) return;
  // What a failed save lets a creature do (Indomitable, Heroic or Bardic Inspiration, Countercharm…), as for combat.save.
  const chain = await afterSaveChain(io, campaignId, { map, tokens, saveRequest, result: rolled, targetTokens: due, targetSheets: sheets, auras, action, ability });
  if ('error' in chain) return;
  for (const token of due) {
    once?.add(token.id);
    zoneSavesOpen.delete(openSave(token.id));
  }
  await spendAfterSave(io, campaignId, due, chain);
  const { result } = chain;
  const endured = await applyDealt(io, campaignId, map.id, result.targets.map((target, index) => ({ token: due[index], sheet: sheets[index], dealt: target.dealt, hp: target.hp })));
  const lines: string[] = [];
  const conditions = spellConditionsOf(spell);
  for (const [index, target] of result.targets.entries()) {
    if (target.outcome.success || target.dropped) continue;
    const token = due[index];
    if (conditions) lines.push(...(await applySpellConditions(io, campaignId, map.id, caster, token, spell, conditions, conditions.conditions, { ability, dc: zone.save.dc })));
    if (row.effect === 'poisonedThisTurn') {
      const immune = await immunityTo(campaignId, map.id, token, 'Poisoned');
      if (immune) lines.push(`${token.name} is immune to the Poisoned condition (${immune})`);
      else {
        await giveCondition(io, campaignId, map.id, token.id, 'Poisoned');
        const now = getCombatState(campaignId);
        now.marks = [
          ...now.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === token.id && mark.condition === 'Poisoned')),
          // Until the end of the current turn: the creature's own, when it starts its turn in the cloud.
          { kind: 'condition', attackerId: now.currentTokenId ?? token.id, targetId: token.id, condition: 'Poisoned', ends: 'end', turnEndsLeft: 1, action: spell.name },
        ];
        setCombatState(campaignId, now);
        lines.push(`${token.name} has the Poisoned condition until the end of the turn (no action or Bonus Action: the table's)`);
      }
    }
    if (row.effect === 'loseConcentration') {
      const was = concentrationOf(campaignId, token.id, token);
      if (was) lines.push(`${token.name} loses concentration on ${was}`, ...(await releaseSpellConditions(io, campaignId, endConcentration(campaignId, token.id))));
    }
  }
  const summary = [`${why}: ${result.summary}`, ...chain.defenseLines, ...chain.mightLines, ...lines, ...endured].join('; ');
  await logRoll(io, socket, campaignId, saveBreakdown(result, action), caster.name, summary, hiddenFromPlayers(caster) || due.some(hiddenFromPlayers), savePlay(map.id, null, due.map((token) => token.id), action, result));
  await resendInitiativeState(io, campaignId);
}

/** Spike Growth: a creature that moves into or within the area takes 2d4 Piercing damage for every 5 feet it travels. */
async function zoneSpikes(io: Server, socket: AuthenticatedSocket, campaignId: string, zone: SpellZone, mover: Token, squares: number, feetPerSquare: number): Promise<void> {
  const row = zoneSpellOf(findSpell(zone.spell));
  if (!row?.perFiveFeet || squares <= 0) return;
  const map = await prisma.map.findUnique({ where: { id: zone.mapId }, select: { id: true, tokens: true } });
  const token = map ? readTokens(map.tokens).find((t) => t.id === mover.id) : undefined;
  if (!map || !token) return;
  const sheet = await sheetOf(token, campaignId);
  const creature = resistingThisTurn(campaignId, token.id, combatant(token, sheet, [], isRaging(campaignId, token.id)));
  const feet = squares * feetPerSquare;
  const per = Math.max(1, Math.round(feet / 5));
  const { count, sides, type } = row.perFiveFeet;
  const rolled = rollDamage({ count: count * per, sides });
  const outcome = creature.hp ? applyDamage(creature.hp, [{ amount: rolled.total, type }], creature.defences ?? {}) : null;
  const dealt = outcome?.dealt ?? 0;
  const endured = outcome ? await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt, hp: outcome.hp }]) : [];
  const summary = [`${token.name} moves ${feet} ft in ${zone.spell}: ${rolled.total} Piercing damage (${count * per}d${sides})${dealt !== rolled.total ? `, ${dealt} after its defences` : ''}`, ...endured].join('; ');
  const expression = `${count * per}d${sides}`;
  await logRoll(
    io,
    socket,
    campaignId,
    {
      expression,
      total: rolled.total,
      breakdown: {
        expression,
        rolls: [{ type: 'dice' as const, notation: expression, count: rolled.dice.length, sides, results: rolled.dice, kept: rolled.dice, total: rolled.total }],
        total: rolled.total,
        formula: `[${rolled.dice.join(', ')}] = ${rolled.total}`,
      },
    },
    token.name,
    summary,
    hiddenFromPlayers(token),
    harmPlay(map.id, token.id, dealt, [type])
  );
  await resendInitiativeState(io, campaignId);
}

/**
 * Wall of Fire: a creature that enters the wall (the first time on a turn) or ends its turn in it or within 10 feet of
 * its burning side takes the spell's damage, with no save.
 */
async function zoneBurn(io: Server, socket: AuthenticatedSocket, campaignId: string, zone: SpellZone, target: Token, why: string): Promise<void> {
  const map = await prisma.map.findUnique({ where: { id: zone.mapId }, select: { id: true, tokens: true } });
  const token = map ? readTokens(map.tokens).find((t) => t.id === target.id) : undefined;
  const damage = zoneDamage(findSpell(zone.spell)?.id ?? '', zone.slotLevel, zone.damageType);
  if (!map || !token || damage.length === 0) return;
  const sheet = await sheetOf(token, campaignId);
  const creature = resistingThisTurn(campaignId, token.id, combatant(token, sheet, [], isRaging(campaignId, token.id)));
  const rolls = damage.map((component) => ({ component, rolled: rollDamage(component.roll) }));
  const total = rolls.reduce((sum, { rolled }) => sum + rolled.total, 0);
  const outcome = creature.hp ? applyDamage(creature.hp, rolls.map(({ component, rolled }) => ({ amount: rolled.total, type: component.type ?? 'fire' })), creature.defences ?? {}) : null;
  const dealt = outcome?.dealt ?? 0;
  const endured = outcome ? await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt, hp: outcome.hp }]) : [];
  const expression = rolls.map(({ component }) => `${component.roll.count}d${component.roll.sides}`).join(' + ');
  const kinds = rolls.map(({ component, rolled }) => `${rolled.total}${component.type ? ` ${component.type[0].toUpperCase()}${component.type.slice(1)}` : ''}`).join(' + ');
  const summary = [`${why}: ${kinds} damage (${expression})${dealt !== total ? `, ${dealt} after its defences` : ''}`, ...endured].join('; ');
  await logRoll(
    io,
    socket,
    campaignId,
    {
      expression,
      total,
      breakdown: {
        expression,
        rolls: rolls.map(({ component, rolled }) => ({
          type: 'dice' as const,
          notation: `${component.roll.count}d${component.roll.sides}`,
          count: rolled.dice.length,
          sides: component.roll.sides,
          results: rolled.dice,
          kept: rolled.dice,
          total: rolled.total,
        })),
        total,
        formula: rolls.map(({ rolled }) => `[${rolled.dice.join(', ')}]`).join(' + ') + ` = ${total}`,
      },
    },
    token.name,
    summary,
    hiddenFromPlayers(token),
    harmPlay(map.id, token.id, dealt, damage.map((component) => component.type ?? 'fire'))
  );
  await resendInitiativeState(io, campaignId);
}

/**
 * After a token moved on a map: a creature that entered a zone makes its save (once a turn where the spell says
 * so), a creature that moved through Spike Growth takes its damage for the squares it moved inside, and when the
 * caster of Spirit Guardians moves, the creatures its Emanation now takes in make the save. The path is the straight
 * line between where the token stood and where it was put.
 */
export async function zonesAfterMove(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: { id: string; feetPerSquare: number; diagonalRule: string },
  tokens: Token[],
  moverId: string,
  from: { x: number; y: number }
): Promise<void> {
  const combat = getCombatState(campaignId);
  // In a fight the areas are the fight's; outside one, each is kept with its spell on its caster's token.
  const standingZones = () => (combat.active ? (getCombatState(campaignId).zones ?? []) : tokens.flatMap((token) => runningOf(token.metadata).flatMap((entry) => (entry.zone ? [{ ...entry.zone, casterId: token.id, mapId: map.id }] : []))));
  const zones = standingZones().filter((zone) => zone.mapId === map.id);
  const mover = tokens.find((t) => t.id === moverId);
  if (zones.length === 0 || !mover || mover.type === 'object') return;
  const board = zoneBoard(map);
  const to = standing(mover).cell;
  const start = { x: Math.floor(from.x), y: Math.floor(from.y) };
  for (const zone of zones) {
    const row = zoneSpellOf(findSpell(zone.spell));
    if (!row || row.visual || !standingZones().some((kept) => kept.id === zone.id)) continue;
    const caster = tokens.find((t) => t.id === zone.casterId);
    if (zone.center === null && moverId === zone.casterId) {
      // The Emanation moves with its caster: it enters the space of each creature it now takes in.
      if (!row.movesInto) continue;
      const before = new Set(caughtIn(zone, tokens, board, start).map((t) => t.id));
      const entered = caughtIn(zone, tokens, board).filter((t) => !before.has(t.id));
      if (entered.length > 0) await zoneStrike(io, socket, campaignId, zone, entered, `${zone.spell} moves with ${mover.name} into ${entered.map((t) => t.name).join(', ')}`);
      continue;
    }
    if (zone.spared.includes(moverId) || (caster && caster.layer !== mover.layer)) continue;
    const moved = moveThrough(zone, { id: mover.id, size: standing(mover).size }, start, to, caster ? standing(caster) : null, board);
    if (row.perFiveFeet) await zoneSpikes(io, socket, campaignId, zone, mover, moved.squaresInside, map.feetPerSquare);
    else if (row.burns && moved.entered) {
      // The first time on a turn it enters the wall.
      const once = savedThisTurn(campaignId, zone.id);
      if (once.has(mover.id)) continue;
      once.add(mover.id);
      await zoneBurn(io, socket, campaignId, zone, mover, `${mover.name} enters ${zone.spell}`);
    } else if (row.enter && moved.entered) await zoneStrike(io, socket, campaignId, zone, [mover], `${mover.name} enters ${zone.spell}`);
  }
}

/** At the start or end of a creature's turn, the zones it stands in whose spell says so make it save; a timed zone of its caster's ends as its turn starts. */
async function zonesAtTurn(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string, when: 'start' | 'end'): Promise<void> {
  const combat = getCombatState(campaignId);
  if (!combat.active || (combat.zones ?? []).length === 0) return;
  if (when === 'start') {
    if (endTimedZones(combat, tokenId)) setCombatState(campaignId, combat);
  }
  for (const zone of [...getCombatState(campaignId).zones]) {
    const row = zoneSpellOf(findSpell(zone.spell));
    if (!row || !(when === 'start' ? row.start : row.end)) continue;
    if (!getCombatState(campaignId).zones.some((kept) => kept.id === zone.id)) continue;
    const map = await prisma.map.findUnique({ where: { id: zone.mapId }, select: { tokens: true, feetPerSquare: true, diagonalRule: true } });
    if (!map) continue;
    const tokens = readTokens(map.tokens);
    if (row.burns) {
      // Wall of Fire: in the wall, or within 10 feet of its burning side.
      const token = caughtIn(zone, tokens, zoneBoard(map), undefined, nearWall).find((t) => t.id === tokenId);
      if (token) await zoneBurn(io, socket, campaignId, zone, token, `${token.name} ends its turn ${inZone(zone, { id: token.id, ...standing(token) }, null, zoneBoard(map)) ? 'in' : 'beside'} ${zone.spell}`);
      continue;
    }
    const token = caughtIn(zone, tokens, zoneBoard(map)).find((t) => t.id === tokenId);
    if (token) await zoneStrike(io, socket, campaignId, zone, [token], `${token.name} ${when === 'start' ? 'starts' : 'ends'} its turn in ${zone.spell}`);
  }
}

async function zonesAtTurnStart(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  await zonesAtTurn(io, socket, campaignId, tokenId, 'start');
}
onTurnStart(zonesAtTurnStart);

async function zonesAtTurnEnd(io: Server, socket: AuthenticatedSocket, campaignId: string, tokenId: string): Promise<void> {
  await zonesAtTurn(io, socket, campaignId, tokenId, 'end');
}
onTurnEnd(zonesAtTurnEnd);

/**
 * A zone spell with nothing to roll as it is cast (Spirit Guardians, Web, Spike Growth, Stinking Cloud, Sleet Storm,
 * Silence, Darkness, Fog Cloud): the slot, the concentration, the action, and the zone left on the map.
 */
async function castZone(
  io: Server,
  socket: AuthenticatedSocket,
  campaignId: string,
  map: ReactionMap & { width: number; height: number },
  tokens: readonly Token[],
  caster: Token,
  sheet: Record<string, unknown> | null,
  spell: Spell,
  action: CombatAction,
  listed: CombatAction,
  slotLevel: number | null,
  center: { x: number; y: number } | null,
  options: Parameters<typeof placeZone>[7] & object,
  meta: Metamagic | null,
  ack: SocketAck | null
): Promise<void> {
  const spendCost = async () => {
    if (!meta?.quickened) return spendAction(io, campaignId, caster.id, 'Magic');
    spendBonusAction(campaignId, caster.id);
    await resendInitiativeState(io, campaignId);
  };
  const countered = await offerCounterspell(io, socket, campaignId, map, tokens, caster, sheet, action, meta?.subtle);
  if (countered) {
    await spendCost();
    return void ack?.({ ok: true, summary: countered, countered: true, targets: [] });
  }
  const undo = await prepareUndo(campaignId, map.id, [caster.characterId]);
  const unpaid = await payForCast(socket, campaignId, caster, action.name, slotLevel);
  if (unpaid) return refuseRequest(socket, ack, unpaid);
  if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, caster.id, listed.name, listed.perDay))) {
    return refuseRequest(socket, ack, `${caster.name} has no use of ${listed.name} left today`);
  }
  if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, caster, listed.freeCast.resource as ResourceName))) {
    return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
  }
  const released = spell.concentration ? await releaseSpellConditions(io, campaignId, startConcentration(campaignId, caster.id, spell.name)) : [];
  released.push(...(await endedByActing(io, campaignId, map.id, caster, 'cast')));
  if (meta) await spendMetamagic(campaignId, caster, meta);
  await keepCast(io, campaignId, map.id, caster.id, action, slotLevel);
  released.push(...(await extendCasting(io, campaignId, map.id, caster.id, action, meta)));
  const save = action.save ? { ability: action.save.ability, dc: action.save.dc } : null;
  const zone = placeZone(campaignId, spell, caster, map.id, center, save, slotLevel ?? spell.level, options);
  if (zone) await holdZone(io, campaignId, map.id, zone);
  const spared = (options.spared ?? []).map((id) => tokens.find((t) => t.id === id)?.name).filter(Boolean);
  const summary = [
    `${caster.name} casts ${spell.name}`,
    ...(spared.length > 0 ? [`sparing ${spared.join(', ')}`] : []),
    ...released,
  ].join('; ');
  await spendCost();
  const expression = save ? `DC ${save.dc}` : spell.name;
  await logRoll(
    io,
    socket,
    campaignId,
    { expression, total: 0, breakdown: { expression, rolls: [], total: 0, formula: expression } },
    caster.name,
    summary,
    hiddenFromPlayers(caster),
    savePlay(map.id, caster.id, [], action, { targets: [] })
  );
  commitUndo(campaignId, undo, summary);
  ack?.({ ok: true, summary, ...(save ? { dc: save.dc, ability: save.ability } : {}), targets: [], ...(zone ? { zone } : {}) });
}

/** The map on screen of a D&D campaign, with the spells whose time is up ended; null for another system's. */
export async function currentMapOf(io: Server, campaignId: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, gameSystem: true } });
  // A campaign with no system set is flexible, and the D&D rules are the ones the engine has.
  if (!campaign?.currentMapId || (campaign.gameSystem !== null && campaign.gameSystem !== DND)) return null;
  const map = await prisma.map.findUnique({ where: { id: campaign.currentMapId } });
  if (!map || map.campaignId !== campaignId) return null;
  // Outside a fight the clock counts: a spell whose time is up ends before anything else is asked of the map.
  const due = getCombatState(campaignId).active ? [] : overdue(readTokens(map.tokens));
  for (const { casterId, ids } of due) await endRunning(io, campaignId, casterId, (entry) => ids.includes(entry.id));
  return due.length > 0 ? prisma.map.findUnique({ where: { id: map.id } }) : map;
}

export function registerCombatHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** The campaign's current map with what an attack needs, or null. */
  const currentMap = (campaignId: string) => currentMapOf(io, campaignId);

  /**
   * COMBAT.ACTIONS — List the actions of a token on the current map: its character's attacks and spells or its stat block's actions, with what the server can roll for each (a Multiattack with the attacks it makes). Answered through the acknowledgement. The DM, or the player who controls the token. `heroicInspiration` says whether the token's character holds Heroic Inspiration (null for a token with no character sheet). A stat block's Spellcasting spells are listed as actions with `spell.noSlot: true`, and an action with uses a day carries `perDay: { max, left }`. A character's spell that Magic Initiate, its species or Mystic Arcanum lets it cast without a slot once a Long Rest is also listed on a line of its own, named `Misty Step (Elven Lineage)`, with `spell.noSlot: true` and `perLongRest: { max, left }`: cast through `combat.attack`, `combat.save` or `combat.heal` with no `slotLevel`, it spends that use (the sheet's `featureUses`) and no slot, and is refused once none is left. A spell such as Shield or Hellish Rebuke granted that way is offered first in its reaction prompt as `Shield (Magic Initiate, no slot)`. `slotCast: true` says that the token has cast a spell with a spell slot on the current turn and may cast no other with one before the next turn.
   */
  socket.on('combat.actions', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      if (!withinCeiling(socket, 'combat.actions', ack)) return;
      const parsed = CombatActionsSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');

      const map = await currentMap(socket.campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === parsed.data.tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const sheet = await sheetOf(token, socket.campaignId);
      const slots = slotsLeft(sheet as SheetSpellcasting | null);
      const features = readFeatures(sheet);
      // What this turn already allows: Flurry of Blows strikes left, and the weapons Horde Breaker can follow.
      const flurryLeft = (turnAttacksOf(socket.campaignId)?.flurry.get(token.id) ?? 0) > 0;
      const hunt = sheet && huntersPrey(sheet) === 'horde' ? hunterTurnOf(socket.campaignId) : null;
      const hordeAfter = new Set(
        hunt && !hunt.hordeBroken.has(token.id) ? hunt.attacked.filter((entry) => entry.attackerId === token.id).map((entry) => entry.weapon) : []
      );
      if (ack) {
        ack({
          ok: true,
          actions: actionsOf(token, sheet).map((action, index, all) => {
            const summary = summarizeAction(action, index, slots, spentRecharges(socket.campaignId!, token.id));
            const steps =
              action.source === 'statBlock' && (/^multiattack/i.test(action.name) || action.cost === 'legendary')
                ? multiattackSteps(action.text ?? '', all.map((entry) => entry.name))
                : null;
            const legendary =
              action.cost === 'legendary'
                ? { max: legendaryUses(token.statBlock as Parameters<typeof legendaryUses>[0]), used: legendarySpent(socket.campaignId!, token.id) }
                : null;
            // A Flurry of Blows strike, offered while the Monk has one left this turn; Horde Breaker, under a
            // weapon the Hunter has attacked with this turn, until it is used.
            const own = (summary.extras ?? []).filter((extra) => extra !== 'flurry' || flurryLeft);
            const extras: ExtraAttack[] = isWeaponAttack(action) && hordeAfter.has(action.name) ? [...own, 'horde'] : own;
            // An Evoker's Sculpt Spells and Overchannel, on the spells each can change.
            const evoker = { ...(canSculpt(sheet, action) ? { sculpt: true } : {}), ...(canOverchannel(sheet, action) ? { overchannel: true } : {}) };
            return { ...summary, extras: extras.length > 0 ? extras : undefined, ...(steps ? { multiattack: steps } : {}), ...(legendary ? { legendary } : {}), ...(action.perDay ? { perDay: { max: action.perDay, left: dailyUsesLeft(token.metadata, action.name, action.perDay) ?? action.perDay } } : {}), ...(summary.spell && !sheet ? { spell: { ...summary.spell, noSlot: true as const } } : {}), ...(action.freeCast && sheet ? { perLongRest: freeCastsLeft(sheet as SheetSpellcasting, action.freeCast.resource) ?? { max: 0, left: 0 } } : {}), ...evoker };
          }),
          // It has cast a spell with a slot this turn: the menu says why it has no other.
          ...(slotCastThisTurn(socket.campaignId, token.id) ? { slotCast: true as const } : {}),
          // A stat block's Multiattack says how many attacks it makes; a character's features do.
          attacksPerAction: sheet ? Math.max(attacksPerAction(features), pactWeaponAttacks(sheet)) : null,
          features: featureOptions(features),
          // A Warlock's pact weapon (by action index), which can deal Necrotic, Psychic or Radiant damage, and Fiendish Vigor.
          warlock: sheet
            ? {
                pactWeapons: actionsOf(token, sheet).flatMap((action, index) => (isPactWeapon(sheet, action) ? [index] : [])),
                fiendishVigor: warlockHas(sheet, 'Fiendish Vigor'),
              }
            : null,
          // A Barbarian's Reckless Attack, offered with the first attack roll of its turn.
          reckless: sheet ? hasFeature(features, 'Reckless Attack') : false,
          // A Barbarian's Brutal Strike, on a turn it attacks recklessly.
          brutalStrike: sheet ? hasFeature(features, 'Brutal Strike') : false,
          // The effects it can use, and how many on one hit; Tactical Master's masteries.
          ...(sheet && hasFeature(features, 'Brutal Strike') ? brutalChoices(sheet) : {}),
          ...(sheet && hasFeature(features, 'Tactical Master') ? { tacticalMaster: actionsOf(token, sheet).flatMap((action, index) => (action.mastery && isWeaponAttack(action) ? [index] : [])) } : {}),
          // A Paladin's Sacred Weapon: whether it has the feature, and the weapon imbued now.
          sacredWeapon: hasSacredWeapon(sheet) ? { imbued: sacredWeaponOf(token) } : null,
          // The conditions its Lay on Hands can end, 5 points each.
          cures: sheet && resourcesOf(sheet).some((entry) => entry.name === 'Lay on Hands') ? layOnHandsCures(sheet) : [],
          // A Sorcerer's Metamagic options chosen as a spell is cast.
          metamagic: sheet ? (Object.keys(METAMAGIC) as CastingMetamagic[]).filter((option) => knowsMetamagic(sheet, option)) : [],
          // Two on one spell with Sorcery Incarnate, while Innate Sorcery is active.
          ...(sheet && canCombineMetamagic(socket.campaignId, token, sheet) ? { metamagicLimit: 2 as const } : {}),
          // A Sorcerer's Font of Magic: the slot levels it can create from its points, and those it has a slot left to convert.
          fontOfMagic:
            sheet && classLevel(sheet, 'Sorcerer') >= 2
              ? {
                  create: Object.entries(CREATED_SLOTS)
                    .filter(([, priced]) => classLevel(sheet, 'Sorcerer') >= priced.minLevel)
                    .map(([level, priced]) => ({ level: Number(level), cost: priced.cost })),
                  convert: Object.keys(slots).map(Number),
                }
              : null,
          // A Druid's Wild Shape: the Beasts it can take the form of, and the form it is in.
          wildShapeForms: sheet ? wildShapeForms(sheet) : [],
          wildShape: wildShapeOf(token)?.name ?? null,
          // A Rogue's Cunning Strike effects it can use: Poison only with a Poisoner's Kit.
          cunningStrike: sheet
            ? cunningEffectsOf(featureNamesOf(sheet)).filter(
                (effect) => (effect !== 'poison' || hasPoisonersKit(sheet)) && (effect !== 'stealth' || (token.conditions ?? []).includes('Invisible'))
              )
            : [],
          // Improved Cunning Strike: two effects on one Sneak Attack.
          cunningStrikeLimit: sheet && hasFeature(features, 'Improved Cunning Strike') ? 2 : 1,
          // Font of Inspiration: the levels of the spell slots a Bard could expend now to regain a use of Bardic Inspiration.
          fontOfInspiration: sheet && withInspirationRegained(sheet).ok ? Object.keys(slots).map(Number) : [],
          // The class features it spends and gets back on a rest, with what is left.
          resources: sheet ? resourcesOf(sheet).map(({ name, max, used }) => ({ name, max, used })) : [],
          // Heroic Inspiration: whether its character holds it; null for a token with no character sheet.
          heroicInspiration: sheet && token.characterId ? hasHeroicInspiration(sheet) : null,
          // The spell it concentrates on, and those it could.
          concentration: concentrationOf(socket.campaignId, token.id, token),
          // The spells it keeps going, which `combat.cast` ends by their `id`.
          running: runningOf(token.metadata).filter((entry) => entry.left === undefined).map(({ id, spell, level, concentration, rounds, detail }) => ({ id, spell, level, concentration, rounds, ...(detail ? { detail } : {}) })),
          concentrationSpells: sheet ? concentrationSpellsOf(sheet as SheetSpellcasting) : [],
          // What a creature notices without looking: 10 plus its Wisdom (Perception) bonus.
          passivePerception: (() => {
            const bonus = skillBonusOf(token, sheet, 'perception');
            return bonus === null ? null : passiveScore(bonus);
          })(),
        });
      }
    } catch (error) {
      logger.error('combat.actions failed', { err: error });
      refuseRequest(socket, ack, 'Failed to list actions');
    }
  });

  /**
   * COMBAT.ATTACK — Make one attack from a token against another on the current map: the server checks reach, range (a Thrown weapon beyond its reach is a ranged attack) and cover, rolls against Armor Class with the conditions of both (a character at 0 Hit Points is Unconscious), with Disadvantage on a ranged attack while an enemy that can act is within 5 feet of the attacker, and, on a lit map, whether each can see the other (darkness it cannot see into gives the attacker Disadvantage, or the target's unseen attacker Advantage), with `extra` makes a weapon's Cleave or Light extra attack on the attacker's turn (no positive ability modifier to the damage, once a turn each), adds a Rogue's Sneak Attack dice once on each turn to a Finesse or Ranged weapon hit with Advantage or with an ally beside the target, applies the damage to the target's hit points and records the roll in the dice log. With `readied: true` it is the attack the attacker readied against this target with `combat.ready`, made with its reaction. After a Melee weapon or Unarmed Strike hit, a Paladin with Divine Smite prepared and its Bonus Action left is asked (`combat.prompt`) which slot to smite with: 2d8 Radiant, 1d8 more a slot level above 1 and against a Fiend or Undead, doubled on a Critical Hit, spending the slot and the Bonus Action; a Paladin of level 2 or higher is also offered `Divine Smite (no slot)` once until a Long Rest (Paladin's Smite), cast as with a level 1 slot. A Paladin with Radiant Strikes adds 1d8 Radiant to a Melee weapon or Unarmed Strike hit. With `sacredWeapon: true` a Paladin with Sacred Weapon, as it takes the Attack action with a Melee weapon, spends a use of Channel Divinity: for 10 minutes that weapon adds the Charisma modifier (at least +1) to its attack rolls, and with `radiant: true` a hit with it deals Radiant damage instead of the weapon's own type. An attacker standing in an Aura of Courage is not affected by its Frightened condition. After a hit with a Monk weapon or an Unarmed Strike, a Monk with Stunning Strike and a Focus Point left is asked, once a turn: the point is spent and the target makes a Constitution save (DC 8 + Wisdom modifier + Proficiency Bonus), Stunned until the start of the Monk's next turn on a failure, its Speed halved and the next attack roll against it with Advantage on a success. With `cunning: 'poison' | 'trip' | 'withdraw'` a Rogue with Cunning Strike forgoes a Sneak Attack die for the effect, applied when Sneak Attack is dealt: a Constitution save (DC 8 + Dexterity modifier + Proficiency Bonus) or Poisoned, repeating the save at the end of each of its turns (with a Poisoner's Kit); a Large or smaller target's Dexterity save or Prone; or a note that the Rogue may withdraw half its Speed. `cunning` may be two different effects in an array with Improved Cunning Strike, paying the dice of each, and Devious Strikes adds `daze` (2d6: a Constitution save or a note that on its next turn the target only moves, or takes an action, or a Bonus Action), `knockOut` (6d6: a Constitution save or Unconscious, repeating the save at the end of each of its turns and ending when it takes damage) and `obscure` (3d6: a Dexterity save or Blinded until the end of its next turn); a Thief's Supreme Sneak adds `stealth` (1d6, while it has the Invisible condition: a note that the attack does not end it). A Rogue that took Steady Aim this turn makes its next attack roll with Advantage. No attack roll against a creature with Elusive has Advantage unless it is Incapacitated. A level 20 Rogue that misses, with Stroke of Luck unspent, is asked (`combat.prompt`) whether to turn the d20 into a 20, a Critical Hit. With `brutal: 'forceful' | 'hamstring'` a Barbarian with Brutal Strike, on a turn it attacks recklessly, once a turn, gives up Advantage on a Strength attack without Disadvantage: a hit adds 1d10 (2d10 from level 17) of the weapon's type and pushes the target 15 ft or takes 15 ft off its Speed until the Barbarian's next turn. With `reckless: true` (a Barbarian's Reckless Attack, with the first attack roll of its own turn) its attacks using Strength, and attacks against it, have Advantage until its next turn starts. A hit on a creature with Uncanny Dodge or Deflect Attacks and its reaction unspent waits while its controller is asked (`combat.prompt`, answered with `combat.react`), and the ack comes once that is settled. A Monk whose Deflect Attacks brings the damage to 0, with a Focus Point left and the attacker in sight within 5 feet (60 for a ranged attack), is then asked whether to redirect it: the point is spent and the attacker makes a Dexterity save (DC 8 + the Monk's Wisdom modifier + Proficiency Bonus) or takes two Martial Arts dice + the Monk's Dexterity modifier of the attack's damage type. After a hit with a Flurry of Blows strike (`extra: 'flurry'`), a Monk with Open Hand Technique is asked for Addle (no Opportunity Attacks for the target until its next turn starts), Push (a Strength save or pushed 15 ft) or Topple (a Dexterity save or Prone). A Lore Bard (Peerless Skill) that misses with a use of Bardic Inspiration left is asked whether to add its die, the use spent only on a hit. After a hit, a Bard with Cutting Words on another side, able to see the attacker within 60 feet, with its reaction and a use of Bardic Inspiration, is asked before the damage is shown whether `Cutting Words (attack roll)` takes its die off the attack roll, which may turn the hit into a miss (not asked on a natural 20); when it is declined, the Bard is asked again once the damage is rolled whether `Cutting Words (damage)` takes the die off the damage roll. With `opportunity: true` it is the Opportunity Attack the target's movement offered the attacker: one melee attack, with the attacker's reaction, against the target where it stood before it left reach. A Berserker's Frenzy adds as many d6s as its Rage Damage bonus to its first Strength-based hit on a turn it attacks recklessly while raging. A raging Barbarian with Relentless Rage that the damage would drop to 0 Hit Points without killing it outright is asked (`combat.prompt`, option `Relentless Rage`): a Constitution save of DC 10, 5 more for each use since its last rest, and on a success its Hit Points become twice its Barbarian level. Once the attack is answered, a damaged creature with Retaliation, within 5 feet of the attacker and with its reaction left, is asked (option `Retaliation`): a yes adds an offer with `reason: 'Retaliation'` to the combat state's `opportunities`, taken with `opportunity: true` like an Opportunity Attack. For a Ranger: a hit on the creature its Hunter's Mark marks adds 1d6 Force (1d10 with Foe Slayer) and its attack rolls against it have Advantage with Precise Hunter. For a Hunter whose sheet names the option: Colossus Slayer adds 1d8 of the weapon's type once per turn to a weapon hit on a creature missing Hit Points; `extra: 'horde'` is Horde Breaker, once on each of its turns, another attack with a weapon it has attacked with against a different creature within 5 feet of that attack's target that it has not attacked this turn; Opportunity Attacks against it have Disadvantage with Escape the Horde; a creature that has hit it this turn has Disadvantage on its other attack rolls against it with Multiattack Defense. With Superior Hunter's Prey, once per turn after damaging the marked creature, the Hunter's controller is asked which other creature within 30 feet of it takes the mark's die too. A Hunter with Superior Hunter's Defense and its reaction unspent is asked after a hit which of the damage types taken it resists until the turn ends. For an Evoker, a cantrip that misses deals half its damage (Potent Cantrip), a Wizard Evocation spell adds the Intelligence modifier to its damage (Empowered Evocation), and `overchannel: true` makes a Wizard spell cast with a slot of level 1–5 deal its maximum damage. With `pactDamage: 'necrotic' | 'psychic' | 'radiant'` a Warlock's pact weapon deals that type instead of its own; Thirsting Blade and Devouring Blade give it two and three attacks in the Attack action, all of them made with the pact weapon. After a hit with the pact weapon its Warlock is asked, once a turn each, about Eldritch Smite (a Pact Magic slot: 1d8 Force plus 1d8 per slot level, and Prone for a Huge or smaller target) and Lifedrinker (1d6 Necrotic, Psychic or Radiant, then a Hit Point Die spent to heal). After any hit a Fiend Patron Warlock with Hurl Through Hell is asked, once a turn: its use (or a Pact Magic slot once it is spent), and the target makes a Charisma save against the spell save DC or takes 8d10 Psychic damage (not a Fiend) and is Incapacitated until the end of the Warlock's next turn. A target dropped to 0 Hit Points gives Dark One's Blessing's Temporary Hit Points to an enemy Fiend Patron Warlock that did it or stands within 10 feet. An attacker whose character holds Heroic Inspiration is asked after a miss (`combat.prompt`, option `Heroic Inspiration`): one d20 is rolled again (with two dice, the lower), the new roll stands and the inspiration is expended. With the Grappler feat, attack rolls against a creature the attacker grappled with an Unarmed Strike have Advantage, and once per turn a hit with an Unarmed Strike of the Attack action on its own turn asks `Punch and Grab`: the target then saves against the Grapple as well. With the Boon of Combat Prowess a roll that still misses asks `Boon of Combat Prowess`, which turns it into a hit, once until the start of the attacker's next turn. With the Boon of Irresistible Offense the attacker's Bludgeoning, Piercing and Slashing damage ignores Resistance, and a 20 on the d20 adds damage equal to its Strength or Dexterity score. A hit on a creature with the Shield spell prepared, a spell slot and its reaction left, that +5 to its Armor Class would turn into a miss, waits before its damage is shown while its controller is asked (`combat.prompt`, option `Shield (level N slot)`, the lowest slot left): a yes spends the slot and the reaction, decides the same roll again against the higher Armor Class, and leaves a `shield` mark that keeps the +5 until the caster's next turn starts. A spell cast from a sheet (one with a Verbal, Somatic or Material component) first asks each creature on another side that has Counterspell prepared, a slot of level 3 or higher and its reaction, within 60 feet and seeing the caster (option `Counterspell (level N slot)`): a yes spends that slot and reaction and the caster makes a Constitution save against the reactor's spell save DC, and on a failure the spell dissipates, the ack carrying `countered: true`, the caster's action spent and its slot kept. Once the attack is answered, a creature it damaged that has Hellish Rebuke prepared, a slot and its reaction, and sees the attacker within 60 feet, is asked which slot to cast it with (options `Hellish Rebuke (level N slot)`): the attacker makes a Dexterity save against its spell save DC, 2d10 Fire damage and 1d10 more a slot level above 1, half on a success, logged as its own line. A spell attack whose hit gives a condition (Ray of Sickness: Poisoned until the end of the caster's next turn) gives it as `combat.save` does. The DM, or the player who controls the attacker; a player may not target a hidden token.
   */
  socket.on('combat.attack', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.attack', ack)) return;
      const parsed = CombatAttackSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid attack');
      const { attackerId, targetId, mode, slotLevel, opportunity, extra, readied, legendary, reckless, brutal: brutalChosen, sacredWeapon, radiant, overchannel, pactDamage } = parsed.data;
      const cunning: CunningEffect[] = parsed.data.cunning === undefined ? [] : Array.isArray(parsed.data.cunning) ? parsed.data.cunning : [parsed.data.cunning];
      if (extra && opportunity) return refuseRequest(socket, ack, 'An Opportunity Attack is not an extra attack');
      if (readied && (opportunity || extra)) return refuseRequest(socket, ack, 'A readied attack is made on its own');
      // A readied attack is the one readied: its action, against its target, while the mark lasts.
      const ready = readied ? readiedAttacks.get(campaignId)?.get(attackerId) : undefined;
      if (readied) {
        const marked = getCombatState(campaignId).marks.some((m) => m.kind === 'ready' && m.attackerId === attackerId && m.targetId === targetId);
        if (!ready || ready.targetId !== targetId || !marked) return refuseRequest(socket, ack, 'There is no attack readied against that creature');
        if (getCombatState(campaignId).reactionsSpent.includes(attackerId)) return refuseRequest(socket, ack, 'The attacker has used its reaction');
      }
      const actionIndex = ready ? ready.action : parsed.data.action;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const attackerToken = tokens.find((t) => t.id === attackerId);
      const targetToken = tokens.find((t) => t.id === targetId);
      if (!attackerToken || !canControlToken(socket.role, attackerToken.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only attack with your own token');
      }
      // A creature that went under the fog as it left the attacker's reach may still be struck where it was.
      const offered = opportunity && !!targetToken && !hiddenFromPlayers(targetToken) && getCombatState(campaignId).opportunities.some((o) => o.attackerId === attackerId && o.targetId === targetId);
      if (!targetToken || targetToken.layer !== attackerToken.layer || (keptFrom(socket, targetToken, map) && !offered)) {
        return refuseRequest(socket, ack, 'That target is not on the map');
      }

      const [attackerSheet, targetSheet] = await Promise.all([sheetOf(attackerToken, campaignId), sheetOf(targetToken, campaignId)]);
      const found = actionsOf(attackerToken, attackerSheet)[actionIndex];
      const ray = parsed.data.ray && found ? nextRay(attackerToken, found) : null;
      if (parsed.data.ray && found && !ray) return refuseRequest(socket, ack, `${attackerToken.name} has no ray of ${found.name} left to hurl`);
      const listed = ray ?? found;
      if (!listed) return refuseRequest(socket, ack, 'That action is not one the attacker has');
      if (listed.recharge && spentRecharges(campaignId, attackerId).includes(listed.name)) {
        return refuseRequest(socket, ack, `${attackerToken.name}'s ${listed.name} has not recharged`);
      }
      const barred = spellRefusal(attackerToken, [targetToken]);
      if (barred) return refuseRequest(socket, ack, barred);
      const noUseLeft = dailyUseRefusal(attackerToken, listed);
      if (noUseLeft) return refuseRequest(socket, ack, noUseLeft);
      // A Legendary Action: the action itself, or the attack one of them makes ("makes one Tentacle attack").
      const legendaryTaken =
        listed.cost === 'legendary' ? listed : legendary !== undefined ? actionsOf(attackerToken, attackerSheet)[legendary] : undefined;
      if (legendary !== undefined && legendaryTaken?.cost !== 'legendary') return refuseRequest(socket, ack, 'That is not a Legendary Action the attacker has');
      if (legendaryTaken) {
        const refusal = legendaryRefusal(campaignId, attackerToken);
        if (refusal) return refuseRequest(socket, ack, refusal);
      }
      const cast = castWithSlot(attackerSheet as SheetSpellcasting | null, listed, slotLevel);
      if ('error' in cast) return refuseRequest(socket, ack, cast.error);
      const secondSlot = secondSlotRefusal(socket, campaignId, attackerToken, cast.slotLevel);
      if (secondSlot) return refuseRequest(socket, ack, secondSlot);
      let action = cast.action;
      const noLeap = orbRefusal(map, attackerToken, action, targetToken, tokens);
      if (noLeap) return refuseRequest(socket, ack, noLeap);
      const unchosen = choiceRefusal(action.name, action.choice, parsed.data.choice);
      if (unchosen) return refuseRequest(socket, ack, unchosen);
      if (action.attack && action.spell && action.source === 'spell') action = { ...action, attack: { ...action.attack, damage: withChosenType(action.attack.damage, action.spell.id, parsed.data.choice) } };
      if (action.attack && action.spell?.id === 'true-strike') action = { ...action, attack: { ...action.attack, damage: trueStrikeAs(action.attack.damage, parsed.data.choice) } };
      // Metamagic for a spell attack, chosen as it is cast: Distant or Quickened Spell.
      const meta = parsed.data.metamagic ? castingMetamagic(campaignId, attackerToken, attackerSheet, action, parsed.data.metamagic, [targetId], cast.slotLevel) : null;
      if (meta && 'error' in meta) return refuseRequest(socket, ack, meta.error);
      if (meta) action = meta.action;
      action = sorcerousSpell(campaignId, attackerToken, attackerSheet, action);
      const innate = action.source === 'spell' && attackerSheet !== null && innateSorceryActive(campaignId, attackerId);
      // An Evoker's features: Overchannel as chosen, Potent Cantrip and Empowered Evocation where they apply.
      const evoker = evokerCasting(attackerSheet, attackerToken, action, cast.slotLevel, { overchannel, targetIds: [targetId] });
      if ('error' in evoker) return refuseRequest(socket, ack, evoker.error);
      action = evoker.action;
      // Pact of the Blade: the pact weapon deals Necrotic, Psychic or Radiant damage when its Warlock chooses.
      const pactWeapon = isPactWeapon(attackerSheet, action);
      if (pactDamage) {
        if (!pactWeapon) return refuseRequest(socket, ack, `${action.name} is not ${attackerToken.name}'s pact weapon`);
        action = withPactDamage(action, pactDamage);
      }

      // On its own turn a character makes as many attacks with the Attack
      // action as its features give it. A spell is the Magic action, and a
      // stat block's Multiattack is the DM's to follow. The DM may go past
      // the count, as they may overrule anything.
      const turnNow = getCombatState(campaignId);
      const acting = someoneActing(turnNow) && turnNow.currentTokenId === attackerId ? turnNow.turn : null;
      // A True Strike is the Magic action, though a weapon makes it.
      const weapon = action.source !== 'spell' && action.spell === undefined;
      // Thirsting Blade and Devouring Blade give their extra attacks to the pact weapon only: every attack of the
      // Attack action this turn must have been made with it.
      const pactOnly = pactWeapon && !warlockUsed(campaignId, OFF_PACT, attackerId);
      const allowed = attackerSheet ? Math.max(attacksPerAction(readFeatures(attackerSheet)), pactOnly ? pactWeaponAttacks(attackerSheet) : 1) : null;
      // The one attack of Haste's additional action comes over the Attack action's own.
      const hastedAttack = weapon && !extra && !readied && !opportunity && acting?.hasted === 'attack';
      if (!hastedAttack && !extra && !readied && acting && weapon && allowed !== null && acting.action === 'Attack' && acting.attacks >= allowed && socket.role !== 'DM') {
        return refuseRequest(
          socket,
          ack,
          `${attackerToken.name} has made its ${allowed === 1 ? 'attack' : `${allowed} attacks`} with the Attack action this turn`
        );
      }

      // Reckless Attack is decided with the first attack roll of the Barbarian's own turn.
      const alreadyReckless = turnNow.marks.some((mark) => mark.kind === 'reckless' && mark.attackerId === attackerId);
      if (reckless && !alreadyReckless) {
        if (!attackerSheet || !hasFeature(readFeatures(attackerSheet), 'Reckless Attack')) {
          return refuseRequest(socket, ack, `${attackerToken.name} has no Reckless Attack`);
        }
        if (!acting || acting.attacks > 0 || opportunity || readied) {
          return refuseRequest(socket, ack, 'Reckless Attack is decided with the first attack roll of the turn');
        }
      }

      // An Opportunity Attack is the one the target's movement offered: one
      // melee attack, made with the reaction, that finds the target where it
      // stood right before it left the attacker's reach.
      const offer = opportunity ? turnNow.opportunities.find((o) => o.attackerId === attackerId && o.targetId === targetId) : undefined;
      if (opportunity) {
        if (!offer) return refuseRequest(socket, ack, `${attackerToken.name} has no Opportunity Attack to make against ${targetToken.name}`);
        if (!weapon || action.attack?.kind !== 'melee') {
          return refuseRequest(socket, ack, 'An Opportunity Attack is one melee attack with a weapon or an Unarmed Strike');
        }
        // A Thrown weapon is not thrown for it.
        action = { ...action, attack: { ...action.attack, rangeFeet: undefined } };
      }
      // An extra attack the weapon gives: Cleave after a hit with it, or the
      // Light weapon's after the Attack action (part of it with Nick). Neither
      // adds a positive ability modifier to the damage, save the Light one for
      // the Two-Weapon Fighting style; neither counts against the Attack action.
      const record = turnAttacksOf(campaignId);
      let nicked = false;
      // An Unarmed Strike of Flurry of Blows: one of the two the Bonus Action gave.
      if (extra === 'flurry') {
        if (action.unarmed !== 'damage') return refuseRequest(socket, ack, 'Flurry of Blows makes Unarmed Strikes');
        if (!acting || !record || (record.flurry.get(attackerId) ?? 0) <= 0) {
          return refuseRequest(socket, ack, `${attackerToken.name} has no Flurry of Blows strike left this turn`);
        }
      }
      // Horde Breaker: once on each of the Hunter's turns, another attack with a weapon it has attacked with,
      // against a different creature within 5 feet of that attack's target, not yet attacked this turn.
      if (extra === 'horde') {
        const hunt = hunterTurnOf(campaignId);
        if (huntersPrey(attackerSheet) !== 'horde') return refuseRequest(socket, ack, `${attackerToken.name} has no Horde Breaker`);
        if (!acting || !hunt) return refuseRequest(socket, ack, 'Horde Breaker is used on the attacker’s own turn');
        if (!isWeaponAttack(action)) return refuseRequest(socket, ack, 'Horde Breaker makes another attack with a weapon');
        if (hunt.hordeBroken.has(attackerId)) return refuseRequest(socket, ack, `${attackerToken.name} has used Horde Breaker this turn`);
        const made = hunt.attacked.filter((entry) => entry.attackerId === attackerId);
        if (made.some((entry) => entry.targetId === targetId)) {
          return refuseRequest(socket, ack, `${attackerToken.name} has attacked ${targetToken.name} this turn`);
        }
        const besideFirst = made.some((entry) => {
          const first = entry.weapon === action.name ? tokens.find((t) => t.id === entry.targetId) : undefined;
          return (
            first !== undefined &&
            distanceFeet(standing(first), standing(targetToken), {
              heights: readTileHeights(map.tileHeights),
              feetPerSquare: map.feetPerSquare,
              diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
            }) <= 5
          );
        });
        if (!besideFirst) {
          return refuseRequest(socket, ack, `Horde Breaker follows an attack with the same weapon on a creature within 5 feet of ${targetToken.name}`);
        }
      }
      if (extra === 'cleave' || extra === 'light') {
        if (!extrasOf(action).includes(extra)) {
          return refuseRequest(socket, ack, extra === 'cleave' ? `${action.name} has no Cleave` : `${action.name} is not a Light weapon`);
        }
        if (!acting || !record) return refuseRequest(socket, ack, 'An extra attack is made on the attacker’s own turn');
        if (extra === 'cleave') {
          if (record.cleaved.has(attackerId)) return refuseRequest(socket, ack, `${attackerToken.name} has cleaved this turn`);
          const besideFirst = record.cleaveHits.some((hit) => {
            if (hit.attackerId !== attackerId || hit.targetId === targetId) return false;
            const first = tokens.find((t) => t.id === hit.targetId);
            return (
              first !== undefined &&
              distanceFeet(standing(first), standing(targetToken), {
                heights: readTileHeights(map.tileHeights),
                feetPerSquare: map.feetPerSquare,
                diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
              }) <= 5
            );
          });
          if (!besideFirst) {
            return refuseRequest(socket, ack, `Cleave follows a hit with the weapon on a creature within 5 feet of ${targetToken.name}`);
          }
        } else {
          if (record.lightExtra.has(attackerId)) return refuseRequest(socket, ack, `${attackerToken.name} has made its Light extra attack this turn`);
          if (acting.action !== 'Attack') return refuseRequest(socket, ack, 'The Light extra attack follows the Attack action');
          const prior = (record.lightWeapons.get(attackerId) ?? []).filter((used) => used.name !== action.name);
          if (prior.length === 0) {
            return refuseRequest(socket, ack, 'The Light extra attack is made with a different Light weapon than the Attack action used');
          }
          nicked = (action.mastery === 'Nick' && !parsed.data.mastery) || prior.some((used) => used.nick);
          if (!nicked && acting.bonusAction) return refuseRequest(socket, ack, `${attackerToken.name} has used its Bonus Action this turn`);
        }
        const twoWeapons = extra === 'light' && attackerSheet !== null && hasTwoWeaponFighting(readFeatures(attackerSheet));
        if (!twoWeapons) action = withoutAbilityModifier(action, attackAbilityModifier(action, attackerToken, attackerSheet));
      }
      // A concentration spell's attack is made with its caster's old concentration already ended.
      const casting = concentrationCaster(action, attackerId);
      // A Shield spell the target cast lasts until its next turn starts: +5 to its Armor Class.
      // Mage Armor, Barkskin, Shield of Faith, Haste and Slow change it first.
      const targetAsItStands = shielded(
        campaignId,
        targetId,
        spellArmored(campaignId, targetToken, targetSheet, resistingThisTurn(campaignId, targetId, combatant(targetToken, targetSheet, turnNow.dodging, isRaging(campaignId, targetId))), casting)
      );
      // Boon of Irresistible Offense: the attacker's Bludgeoning, Piercing and Slashing damage ignores Resistance.
      const target = { ...targetAsItStands, defences: overcomeDefences(attackerSheet ? readFeatures(attackerSheet) : [], targetAsItStands.defences) };
      // A raging barbarian casts no spells, and its Strength attacks deal its Rage Damage.
      const attackerRaging = isRaging(campaignId, attackerId);
      if (attackerRaging && action.source === 'spell') return refuseRequest(socket, ack, `${attackerToken.name} cannot cast spells while raging`);
      const rageBonus = attackerRaging && attackerSheet && usesStrength(action, attackerToken, attackerSheet) ? rageDamage(attackerSheet) : 0;
      if (rageBonus > 0 && action.attack) {
        const type = action.attack.damage[0]?.type ?? 'bludgeoning';
        action = { ...action, attack: { ...action.attack, damage: [...action.attack.damage, { roll: { count: 0, sides: 1, bonus: rageBonus }, type }] } };
      }

      // The attacker's feats: Archery's +2 with a Ranged weapon; Great Weapon
      // Fighting's 3s; Savage Attacker's second damage roll, once a turn.
      const attackerFeatures = attackerSheet ? readFeatures(attackerSheet) : [];
      const archery = archeryBonus(attackerFeatures, action);
      if (archery > 0 && action.attack) action = { ...action, attack: { ...action.attack, bonus: action.attack.bonus + archery } };
      const savage = savageAttackerApplies(attackerFeatures, action) && !savageUsed(campaignId, attackerId);
      // Dueling: +2 damage with a one-handed Melee weapon and no other weapon equipped; not the Light extra attack, which is a second weapon's.
      if (extra !== 'light') action = withDamageBonus(action, duelingBonus(attackerFeatures, action, readInventory(attackerSheet)));
      // Studied Attacks: the Fighter's last attack roll against this target missed.
      const studied = turnNow.marks.find((mark) => mark.kind === 'studied' && mark.attackerId === attackerId && mark.targetId === targetId);
      // Sacred Weapon: imbued as the Attack action is taken, for a use of Channel Divinity. For 10 minutes the
      // weapon adds the Charisma modifier to its attack rolls and deals its own damage type or Radiant.
      if (sacredWeapon) {
        if (!hasSacredWeapon(attackerSheet)) return refuseRequest(socket, ack, `${attackerToken.name} has no Sacred Weapon`);
        if (!canBeSacred(action)) return refuseRequest(socket, ack, 'Sacred Weapon imbues a Melee weapon');
        if (opportunity || readied || extra || (turnNow.active && !acting)) {
          return refuseRequest(socket, ack, 'Sacred Weapon is used as you take the Attack action');
        }
        const divinity = resourcesOf(attackerSheet!).find((entry) => entry.name === 'Channel Divinity');
        if (!divinity || divinity.used >= divinity.max) return refuseRequest(socket, ack, 'No uses of Channel Divinity left until a rest');
      }
      const sacred = attackerSheet !== null && canBeSacred(action) && (sacredWeapon === true || sacredWeaponOf(attackerToken) === action.name);
      if (radiant && !sacred) return refuseRequest(socket, ack, `${action.name} is not a Sacred Weapon`);
      if (sacred && attackerSheet) action = withSacredWeapon(action, sacredWeaponBonus(attackerSheet), radiant === true);
      // Bless and Bane: a d4 added to the attack roll or taken off it, rolled as it is made.
      const blessed = rollSpellDice(spellEffectsOf(campaignId, attackerToken, casting).attackDice);
      const sunder = sundered(campaignId, attackerId, targetId);
      if (blessed.total + sunder !== 0 && action.attack) action = { ...action, attack: { ...action.attack, bonus: action.attack.bonus + blessed.total + sunder } };

      // A Vex the attacker holds on this target, and a Sap on the attacker, are used by this roll.
      const vexed = turnNow.marks.find((mark) => mark.kind === 'vex' && mark.attackerId === attackerId && mark.targetId === targetId);
      const sapped = turnNow.marks.find((mark) => mark.kind === 'sap' && mark.targetId === attackerId);
      // A Help an ally of the attacker gave against this target: the attacker's side, not the attacker itself.
      const helped = turnNow.marks.find((mark) => {
        if (mark.kind !== 'help' || mark.targetId !== targetId || mark.attackerId === attackerId) return false;
        const helper = tokens.find((t) => t.id === mark.attackerId);
        const helperSide = helper ? sideOf({ type: helper.type ?? 'npc', disposition: helper.disposition ?? null }) : null;
        const ownSide = sideOf({ type: attackerToken.type ?? 'npc', disposition: attackerToken.disposition ?? null });
        return helperSide !== null && helperSide === ownSide;
      });
      const helperName = helped ? (tokens.find((t) => t.id === helped.attackerId)?.name ?? 'an ally') : null;
      // Brutal Strike: once on a Reckless Attack turn, one Strength attack that forgoes its Advantage.
      // Tactical Master: Push, Sap or Slow in place of the mastery of a weapon the Fighter has mastered.
      const tactical = parsed.data.mastery;
      if (tactical && (!hasFeature(readFeatures(attackerSheet), 'Tactical Master') || !action.mastery)) return refuseRequest(socket, ack, `${attackerToken.name} cannot change the mastery of ${action.name}`);
      const brutal = brutalChosen === undefined ? null : [...new Set(typeof brutalChosen === 'string' ? [brutalChosen] : brutalChosen)];
      if (brutal) {
        if (!attackerSheet || !hasFeature(readFeatures(attackerSheet), 'Brutal Strike')) {
          return refuseRequest(socket, ack, `${attackerToken.name} has no Brutal Strike`);
        }
        if (!acting) return refuseRequest(socket, ack, 'Brutal Strike is used on your own turn in combat');
        if (!(reckless || alreadyReckless)) return refuseRequest(socket, ack, 'Brutal Strike is used on a turn you attack recklessly');
        if (!usesStrength(action, attackerToken, attackerSheet)) return refuseRequest(socket, ack, 'Brutal Strike is used with a Strength-based attack');
        const unlearned = brutalRefusal(attackerSheet, brutal);
        if (unlearned) return refuseRequest(socket, ack, unlearned);
        if (brutalUsed(campaignId, attackerId)) return refuseRequest(socket, ack, `${attackerToken.name} has used Brutal Strike this turn`);
      }
      // Reckless Attack: Advantage on the Barbarian's Strength attacks, and on attacks against it.
      const attackingRecklessly =
        (reckless || alreadyReckless) && attackerSheet !== null && usesStrength(action, attackerToken, attackerSheet);
      const targetReckless = turnNow.marks.some((mark) => mark.kind === 'reckless' && mark.attackerId === targetId);
      // Frenzy: on its own turn, raging and reckless, a Berserker's first Strength hit deals as many extra d6s as its Rage Damage.
      const frenzy =
        acting && attackerRaging && attackingRecklessly && !frenzyUsed(campaignId, attackerId)
          ? frenzyDamage(attackerSheet, action.attack?.damage[0]?.type ?? null)
          : null;
      // A target that saved against a Stunning Strike: the next attack roll against it has Advantage.
      const staggered = turnNow.marks.find((mark) => mark.kind === 'stunning' && mark.targetId === targetId && mark.action !== 'used');
      // Steady Aim: the Rogue's next attack roll this turn has Advantage.
      const steadied = acting?.steadyAim === 'ready';
      // A Ranger's Precise Hunter against the creature it marks; a Hunter's Defensive Tactics against this attacker.
      const marksTarget = huntersMarkOf(campaignId, attackerId) === targetId;
      const tactic = defensiveTactic(targetSheet);
      const hitBefore = hunterTurnOf(campaignId)?.hits.some((hit) => hit.attackerId === attackerId && hit.targetId === targetId) === true;
      const extraReasons = [
        ...(steadied ? ['Advantage: Steady Aim'] : []),
        // Grappler's Attack Advantage: against a creature the attacker has Grappled.
        ...(grappledBy(targetToken) === attackerId && hasFeat(attackerFeatures, GRAPPLER) ? ['Advantage: Grappler (the target is Grappled by the attacker)'] : []),
        ...(marksTarget && hasRangerFeature(attackerSheet, 'Precise Hunter') ? ['Advantage: Precise Hunter'] : []),
        ...(opportunity && tactic === 'escape' ? ['Disadvantage: Escape the Horde'] : []),
        ...(tactic === 'multiattack' && hitBefore ? ['Disadvantage: Multiattack Defense'] : []),
        ...(staggered ? ['Advantage: Stunning Strike'] : []),
        ...(innate ? ['Advantage: Innate Sorcery'] : []),
        ...(attackingRecklessly ? ['Advantage: Reckless Attack'] : []),
        ...(targetReckless ? [`Advantage: Reckless Attack (${targetToken.name})`] : []),
        ...(vexed ? [`Advantage: Vex (${attackerToken.name}'s last hit)`] : []),
        ...(studied ? ['Advantage: Studied Attacks'] : []),
        ...(helped ? [`Advantage: Help (${helperName})`] : []),
        ...(sapped ? ['Disadvantage: Sapped'] : []),
      ];

      // A Rogue's Sneak Attack, once on each turn: with Advantage, or with an
      // ally of the Rogue beside the target and no Disadvantage.
      const sneakDice = sneakAttackUsed(campaignId, attackerId) ? 0 : sneakAttackDice(attackerSheet);
      const attackerSide = sideOf({ type: attackerToken.type ?? 'npc', disposition: attackerToken.disposition ?? null });
      const boardOf = {
        heights: readTileHeights(map.tileHeights),
        feetPerSquare: map.feetPerSquare,
        diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
      };
      const targetStanding = standing(offer ? { ...targetToken, position: offer.from } : targetToken);
      const allyBesideTarget =
        sneakDice > 0 &&
        attackerSide !== null &&
        tokens.some(
          (t) =>
            t.id !== attackerId &&
            t.id !== targetId &&
            t.layer === attackerToken.layer &&
            !(t.hp && t.hp.current <= 0) &&
            sideOf({ type: t.type ?? 'npc', disposition: t.disposition ?? null }) === attackerSide &&
            canAct(readConditions(t.conditions ?? [])) &&
            distanceFeet(standing(t), targetStanding, boardOf) <= 5
        );
      // Cunning Strike: the dice its effect costs come off the Sneak Attack before the roll.
      // Improved Cunning Strike allows two effects; Devious Strikes and Supreme Sneak add their own.
      let cunningCost = 0;
      let cunningLabel = '';
      if (cunning.length > 0) {
        const chosen = chooseCunningStrike(cunning, featureNamesOf(attackerSheet), sneakDice);
        if (!chosen.ok) {
          return refuseRequest(socket, ack, chosen.reason === 'no Cunning Strike' ? `${attackerToken.name} has no Cunning Strike` : chosen.reason);
        }
        if (cunning.includes('poison') && !hasPoisonersKit(attackerSheet!)) {
          return refuseRequest(socket, ack, 'The Poison effect needs a Poisoner’s Kit in the inventory');
        }
        if (cunning.includes('stealth') && !(attackerToken.conditions ?? []).includes('Invisible')) {
          return refuseRequest(socket, ack, 'Stealth Attack is used while hidden: the Hide action’s Invisible condition');
        }
        cunningCost = chosen.cost;
        cunningLabel = chosen.label;
      }
      const sneakRolled = sneakDice - cunningCost;
      const sneakAttack = (rolled: 'normal' | 'advantage' | 'disadvantage') => {
        // With every die forgone, a Sneak Attack still counts as dealt: the effect needs it.
        const damage = sneakAttackDamage(Math.max(1, sneakRolled), action, rolled, allyBesideTarget);
        if (!damage) return null;
        return { label: `Sneak Attack (${sneakRolled}d6${cunningLabel ? `, Cunning Strike: ${cunningLabel}` : ''})`, damage: sneakRolled > 0 ? damage : { ...damage, roll: { ...damage.roll, count: 0 } } };
      };

      // On a lit map, darkness decides who sees whom, as the views draw it.
      const lit = map.lightingEnabled
        ? {
            attacker: !creatureSees(targetToken, attackerToken, map),
            target: !creatureSees(attackerToken, offer ? { ...targetToken, position: offer.from } : targetToken, map),
          }
        : undefined;
      // Blur gives attack rolls against its caster Disadvantage; Faerie Fire gives Advantage to an attacker that sees the creature.
      extraReasons.push(
        ...spellEffectsOf(campaignId, targetToken, casting)
          .attackedWith.filter((reason) => !(reason === 'Advantage: Faerie Fire' && lit?.target))
          .map((reason) => `${reason} (${targetToken.name})`),
        ...spellAttackReasons(attackerToken, targetToken, usesStrength(action, attackerToken, attackerSheet ?? {})),
        ...riderReasons(campaignId, attackerId, targetToken)
      );

      // Ranged Attacks in Close Combat: an enemy beside the attacker that sees it and can act.
      const crowding = tokens.find(
        (t) =>
          t.id !== attackerId &&
          t.layer === attackerToken.layer &&
          !(t.hp && t.hp.current <= 0) &&
          attackerSide !== null &&
          ![null, attackerSide].includes(sideOf({ type: t.type ?? 'npc', disposition: t.disposition ?? null })) &&
          distanceFeet(standing(t), standing(attackerToken), boardOf) <= 5 &&
          canAct(readConditions(t.conditions ?? [])) &&
          seesCreature(t, attackerToken, map)
      );

      let attackRequest: AttackRequest = {
        unseen: lit,
        ...(crowding ? { crowdedBy: hiddenFromPlayers(crowding) || !clearOfFog(crowding, map) ? 'an enemy' : crowding.name } : {}),
        extraReasons,
        notes: [...(blessed.note ? [blessed.note] : []), ...(sunder > 0 ? [`Sundering Blow +${sunder}`] : []), ...target.spellNotes],
        ...(brutal ? { forgoAdvantage: 'Brutal Strike' } : {}),
        // Elusive (Rogue 18): no attack roll against it has Advantage, unless it is Incapacitated.
        ...(targetSheet && hasFeature(readFeatures(targetSheet), 'Elusive') ? { noAdvantage: 'Elusive' } : {}),
        hitDamage: [
          // Hunter's Mark: a hit on the creature the attacker marks adds 1d6 Force (1d10 with Foe Slayer).
          ...(marksTarget ? [{ label: "Hunter's Mark", damage: huntersMarkDamage(attackerSheet) }] : []),
          // Colossus Slayer: once per turn, a weapon hit on a creature missing Hit Points adds 1d8.
          ...(huntersPrey(attackerSheet) === 'colossus' && !hunterTurnOf(campaignId)?.colossus.has(attackerId) && colossusSlayerApplies(action, target.hp)
            ? [{ label: 'Colossus Slayer', damage: colossusSlayerDamage(action) }]
            : []),
          ...(brutal && attackerSheet
            ? [{ label: `Brutal Strike (${brutal.map((effect) => BRUTAL_LABELS[effect]).join(', ')})`, damage: brutalStrikeDamage(attackerSheet, action.attack?.damage[0]?.type ?? null) }]
            : []),
          // Radiant Strikes: a Paladin's hit with a Melee weapon or an Unarmed Strike adds 1d8 Radiant.
          ...[radiantStrikes(attackerSheet, action)].flatMap((damage) => (damage ? [{ label: 'Radiant Strikes', damage }] : [])),
          ...(frenzy ? [{ label: `Frenzy (${frenzy.roll.count}d6)`, damage: frenzy }] : []),
          // Divine Favor, Enlarge, Hex.
          ...spellHitDamage(attackerToken, targetToken, action, feetApart(map, attackerToken, targetToken)),
        ],
        bonusDamage: sneakDice > 0 ? sneakAttack : undefined,
        savage,
        greatWeapon: greatWeaponFighting(attackerFeatures, action),
        // A Champion's Improved or Superior Critical, with weapons and Unarmed Strikes.
        criticalFrom: criticalFrom(attackerFeatures, action),
        ...(evoker.overchannel ? { maximum: true } : {}),
        // In an Aura of Courage, the Frightened condition does not affect the attacker.
        attacker: seenBy(targetToken, combatant(await calmedByAura(campaignId, map.id, attackerToken), attackerSheet, [], attackerRaging), targetSheet, feetApart(map, targetToken, attackerToken)),
        target: litByWisp(campaignId, targetToken, seenBy(attackerToken, offer ? { ...target, standing: standing({ ...targetToken, position: offer.from }) } : { ...target, shelter: await shelterOf(campaignId, map, tokens, targetToken) }, attackerSheet, feetApart(map, attackerToken, targetToken))),
        action,
        board: {
          heights: readTileHeights(map.tileHeights),
          feetPerSquare: map.feetPerSquare,
          diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
          others: tokens
            .filter((t) => t.id !== attackerId && t.id !== targetId && t.layer === attackerToken.layer && !(t.hp && t.hp.current <= 0))
            .map(bystanderOn(map)),
          scenery: sceneryBefore(attackerToken, map),
        },
        mode,
      };
      // Counterspell: a spell cast from the sheet can be answered before it takes effect. A cast the engine would
      // refuse (out of range, no line to the target) asks nobody.
      // Sanctuary: an attack that could be made is turned aside unless the attacker saves.
      if (resolveAttack(attackRequest, () => 1).ok) {
        const turned = await sanctuaryRefusal(io, socket, campaignId, map.id, attackerToken, targetToken);
        if (turned) return refuseRequest(socket, ack, turned);
      }
      const aimed = action.spell ? resolveAttack(attackRequest, () => 1) : null;
      if (aimed?.ok) {
        const countered = await offerCounterspell(io, socket, campaignId, map, tokens, attackerToken, attackerSheet, action, meta?.subtle);
        if (countered) {
          if (meta?.quickened) {
            spendBonusAction(campaignId, attackerId);
            await resendInitiativeState(io, campaignId);
          } else await spendAction(io, campaignId, attackerId, 'Magic');
          return void ack?.({ ok: true, summary: countered, countered: true, hit: false, critical: false, dealt: 0, distanceFeet: aimed.distanceFeet, cover: aimed.cover, coverBy: aimed.coverBy, reasons: aimed.reasons });
        }
      }
      let result = resolveAttack(attackRequest);
      // How far away a creature in the dark is, or what stands between, is not for its attacker's player to learn.
      if (!result.ok) return refuseRequest(socket, ack, lit?.attacker && socket.role !== 'DM' ? 'The attacker cannot see that target, and cannot hit it from here' : result.reason);
      // The once-a-turn features this roll uses, noted when the roll stands: every question before that may still end it.
      const usedByRoll: Array<() => void> = [];
      // Shield, as the rules have it: asked of the target's player once the attack hits and before its damage is
      // shown, and only when +5 to its Armor Class would make the hit a miss. The same roll is decided again.
      let shieldSlot = null as ReactionCast | null;
      // Cutting Words on the attack roll, once asked below; a target that took it has no reaction left for Shield.
      let cutting: { bard: Token; choice: string; rolled: number } | null = null;
      let shieldAsked = false;
      // What a re-decided roll keeps from the one before: what changed the roll, not what a cancelled hit added.
      const rollNote = /^(Seeking Spell$|Bardic Inspiration |Peerless Skill |Heroic Inspiration: |Shield \(|.+'s Cutting Words -\d)/;
      // A target that cast Shield has spent its reaction on this attack: it is asked for no other.
      const mayReact = (tokenId: string) => !(shieldSlot !== null && tokenId === targetId);
      const answeredByShield = async (hit: AttackResult): Promise<AttackResult> => {
        if (shieldAsked || !shieldTurnsHit(hit.outcome)) return hit;
        // A target that took Cutting Words against this attack has spent its reaction.
        if (cutting?.bard.id === targetId) return hit;
        shieldAsked = true;
        const slot = await offerShield(io, campaignId, attackerToken, targetToken, targetSheet, action.name, hit);
        if (slot === null) return hit;
        attackRequest = { ...attackRequest, target: { ...attackRequest.target, armorClass: (attackRequest.target.armorClass ?? 0) + SHIELD_BONUS } };
        const again = resolveAttack({ ...attackRequest, kept: { roll: hit.outcome.roll } });
        if (!again.ok) return hit;
        shieldSlot = slot;
        // What changed the roll stays in the line; what the cancelled hit would have added does not.
        const rollNotes = hit.bonuses.filter((bonus) => rollNote.test(bonus));
        return { ...again, bonuses: [...rollNotes, ...again.bonuses, `${slot.option}: +${SHIELD_BONUS} AC until the start of ${targetToken.name}'s next turn`] };
      };
      result = await answeredByShield(result);
      // Seeking and Empowered Spell, as the rules have them: asked of the Sorcerer's player once the roll is known.
      let afterRollPoints = 0;
      const pointsLeft = () => {
        const points = attackerSheet ? resourcesOf(attackerSheet).find((entry) => entry.name === 'Sorcery Points') : undefined;
        return points ? points.max - points.used - (meta && !('error' in meta) ? meta.cost : 0) - afterRollPoints : 0;
      };
      if (attackerSheet && action.source === 'spell' && !result.outcome.hit && knowsMetamagic(attackerSheet, 'seeking') && pointsLeft() >= 1) {
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name}'s ${action.name} misses ${targetToken.name} (${result.outcome.roll.total} against AC ${result.outcome.armorClass}).`,
          options: ['Seeking Spell'],
        });
        if (choice === 'Seeking Spell') {
          afterRollPoints += 1;
          const again = resolveAttack(attackRequest);
          if (again.ok) result = { ...again, bonuses: [...result.bonuses.filter((bonus) => rollNote.test(bonus)), ...again.bonuses, 'Seeking Spell'] };
        }
      }
      // Heroic Inspiration: an attacker that missed while it has it is asked; one d20 is rolled again and the new roll stands.
      let heroicSpent = false;
      if (
        !result.outcome.hit &&
        (await offerHeroicInspiration(io, campaignId, attackerToken, attackerSheet, `${attackerToken.name}'s ${action.name} misses ${targetToken.name} (${result.outcome.roll.total} against AC ${result.outcome.armorClass}).`))
      ) {
        const again = resolveAttack({ ...attackRequest, rerolled: { roll: result.outcome.roll, label: HEROIC_INSPIRATION } });
        if (again.ok) {
          result = { ...again, bonuses: [...result.bonuses.filter((bonus) => !again.bonuses.includes(bonus)), ...again.bonuses] };
          heroicSpent = true;
        }
      }
      // What answers a failed D20 Test, as the rules have it: Bardic Inspiration, Stroke of Luck and Peerless Skill. They are
      // asked again once Cutting Words turns the hit into a miss (that miss is a failed roll too), each at most once on the roll.
      // Not Heroic Inspiration nor Seeking Spell: a reroll is made as the roll is, before Cutting Words answered it.
      let inspirationTaken = false;
      let luckSpent = false;
      let peerlessTaken = false;
      const missed = (roll: AttackResult) => `${attackerToken.name}'s ${action.name} misses ${targetToken.name} (${roll.outcome.roll.total} against AC ${roll.outcome.armorClass}).`;
      const answerMiss = async (from: AttackResult): Promise<AttackResult> => {
        let result = from;
        // Bardic Inspiration: an attacker that missed while it holds the die is asked; the die is added to the same roll.
        if (!inspirationTaken && !result.outcome.hit && result.outcome.roll.natural !== 1) {
          const added = await offerInspiration(io, campaignId, map.id, attackerToken, missed(result));
          if (added !== null) {
            inspirationTaken = true;
            const again = resolveAttack({ ...attackRequest, inspired: { roll: result.outcome.roll, added, label: 'Bardic Inspiration' } });
            if (again.ok) result = { ...again, bonuses: [...result.bonuses.filter((bonus) => !again.bonuses.includes(bonus)), ...again.bonuses] };
          }
        }
        // Stroke of Luck: a Rogue that still misses, with its use left, is asked; the d20 becomes a 20.
        if (!luckSpent && !result.outcome.hit && (await offerStrokeOfLuck(io, campaignId, attackerToken, attackerSheet, missed(result)))) {
          const again = resolveAttack({ ...attackRequest, inspired: undefined, turned: { roll: result.outcome.roll, label: 'Stroke of Luck' } });
          if (again.ok) {
            result = { ...again, bonuses: [...result.bonuses.filter((bonus) => !again.bonuses.includes(bonus)), ...again.bonuses] };
            luckSpent = true;
          }
        }
        // Peerless Skill: a Lore Bard that missed is asked; its own Bardic Inspiration die is added, and the use is spent only on a hit.
        if (!peerlessTaken && !result.outcome.hit && result.outcome.roll.natural !== 1 && canUsePeerlessSkill(attackerSheet)) {
          const choice = await askReaction(io, campaignId, { token: attackerToken, text: missed(result), options: ['Peerless Skill'] });
          if (choice === 'Peerless Skill') {
            const again = resolveAttack({ ...attackRequest, inspired: { roll: result.outcome.roll, added: rollDie(bardicSides(attackerSheet)), label: 'Peerless Skill' } });
            if (again.ok) {
              result = { ...again, bonuses: [...result.bonuses.filter((bonus) => !again.bonuses.includes(bonus)), ...again.bonuses] };
              peerlessTaken = true;
            }
          }
        }
        return result;
      };
      result = await answerMiss(result);
      // A miss the attacker turned into a hit (Heroic or Bardic Inspiration, Peerless Skill, Seeking Spell) can still be
      // answered by Shield. The Boon of Combat Prowess below hits whatever the Armor Class, so Shield is not asked after it.
      result = await answeredByShield(result);
      // Cutting Words, as the rules have it: a Lore Bard that sees the attacker within 60 feet is asked once the hit is
      // known, before its damage is: the die comes off the attack roll. One that declines is asked again below, once
      // the damage is rolled, whether to take the die off that instead.
      if (result.outcome.hit && result.outcome.roll.natural !== 20) {
        cutting = await offerCuttingWords(
          io,
          campaignId,
          map,
          tokens.filter((t) => mayReact(t.id)),
          attackerToken,
          `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} (${result.outcome.roll.total} against AC ${result.outcome.armorClass}).`,
          [CUT_ATTACK]
        );
        if (cutting?.choice === CUT_ATTACK) {
          const label = `${cutting.bard.name}'s Cutting Words`;
          if (cutTurnsToMiss(result.outcome, cutting.rolled)) {
            const again = resolveAttack({ ...attackRequest, inspired: { roll: result.outcome.roll, added: -cutting.rolled, label } });
            // A miss keeps what was said of the roll, and none of what the hit added.
            if (again.ok) result = { ...again, bonuses: [...result.bonuses.filter((bonus) => rollNote.test(bonus)), ...again.bonuses] };
            if (!result.outcome.hit) {
              // The roll now fails: what answers a failed D20 Test is asked again. Cutting Words is not asked a second time on
              // this roll, even if that turns it back into a hit: the Bard has used it (or declined it) once already, and a Lore
              // Bard's Cutting Words answers one attack once.
              result = await answerMiss(result);
              // Shield's trigger is being hit: a miss turned back into a hit is a new hit, and a target that declined Shield
              // (with its slot and reaction still there) is asked again. One that cast it already has the +5.
              if (shieldSlot === null) shieldAsked = false;
              result = await answeredByShield(result);
              // A Shield that turns it back into a miss leaves what was not yet taken to be asked.
              if (!result.outcome.hit) result = await answerMiss(result);
            }
          } else {
            result = { ...result, outcome: cutAttackOutcome(result.outcome, cutting.rolled), bonuses: [...result.bonuses, `${label} -${cutting.rolled} (still a hit)`] };
          }
        }
      }
      // Peerless Skill's use is spent only on a hit: not when Shield or Cutting Words turned that hit back into a miss.
      const peerless = peerlessTaken && result.outcome.hit;
      // Boon of Combat Prowess (Peerless Aim): a roll that still misses (or that Cutting Words turned into a miss) can hit instead, once until the start of the attacker's next turn.
      let peerlessAim = false;
      if (!result.outcome.hit && hasFeat(attackerFeatures, COMBAT_PROWESS) && !peerlessAimUsed(campaignId, attackerId)) {
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name}'s ${action.name} misses ${targetToken.name} (${result.outcome.roll.total} against AC ${result.outcome.armorClass}). Peerless Aim turns the miss into a hit.`,
          options: [COMBAT_PROWESS],
        });
        const again = choice === COMBAT_PROWESS ? resolveAttack({ ...attackRequest, hitInstead: { roll: result.outcome.roll, label: COMBAT_PROWESS } }) : null;
        if (again?.ok) {
          result = { ...again, bonuses: [...result.bonuses.filter((bonus) => !again.bonuses.includes(bonus)), ...again.bonuses] };
          peerlessAim = true;
        }
      }
      // Boon of Fate: 2d4 off a hit or onto a miss, whatever a 20 or a 1 leaves open.
      if (![1, 20].includes(result.outcome.roll.natural)) {
        const fate = await offerFate(io, campaignId, map, tokens, attackerToken, `${attackerToken.name}'s ${action.name} ${result.outcome.hit ? 'hits' : 'misses'} ${targetToken.name} (${result.outcome.roll.total} against AC ${result.outcome.armorClass}).`, result.outcome.hit);
        if (fate) {
          const note = `${fateLabel(fate)} ${fate.added > 0 ? '+' : ''}${fate.added}`;
          const again = resolveAttack({ ...attackRequest, inspired: { roll: result.outcome.roll, added: fate.added, label: fateLabel(fate) } });
          const said = result.bonuses;
          if (again.ok && again.outcome.hit !== result.outcome.hit) result = { ...again, bonuses: [...said.filter((bonus) => rollNote.test(bonus)), ...again.bonuses.filter((bonus) => !said.includes(bonus))] };
          else result = { ...result, bonuses: [...result.bonuses, note] };
        }
      }
      // Mirror Image: a duplicate may be hit instead. The undo below is taken after it, so a duplicate stays destroyed.
      result = await mirrorImages(io, campaignId, map.id, attackerToken, targetToken, result, target.hp);
      const lessened = reducedDamage(attackerToken, action, result);
      if (lessened) result = withDamageRollReduced(result, target, action.name, lessened);
      // Potent Cantrip: a cantrip that still misses deals half its damage.
      if (evoker.potent || action.missHalf) result = potentMiss(result, target, action, rollDie, action.missHalf ? action.name : undefined);
      if (attackerSheet && action.source === 'spell' && result.outcome.hit && result.damage.length > 0 && !evoker.overchannel && knowsMetamagic(attackerSheet, 'empowered') && pointsLeft() >= 1) {
        const dice = result.damage.flatMap((line) => line.rolled.dice).join(', ');
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name}'s ${action.name} hits ${targetToken.name} for ${result.dealt} damage (dice ${dice}).`,
          options: ['Empowered Spell'],
        });
        if (choice === 'Empowered Spell') {
          afterRollPoints += 1;
          result = withRerolledDamage(result, target, action, empoweredCount(attackerSheet));
        }
      }
      // Boon of Irresistible Offense (Overwhelming Strike): a 20 on the d20 deals extra damage equal to the ability score the boon increased.
      const overwhelming = result.outcome.hit ? overwhelmingStrike(attackerFeatures, attackRequest.attacker.scores, action, result.outcome.roll.natural) : null;
      if (overwhelming) result = withExtraDamage(result, target, action.name, overwhelming);
      // Divine Smite, as the rules have it: once a Melee weapon or Unarmed Strike hits (knowing whether it is a
      // Critical Hit), the Paladin's player is asked which slot to cast it with, a Bonus Action on its own turn.
      let smiteSlot: number | null = null;
      // Paladin's Smite: once until a Long Rest, Divine Smite is cast without a slot (as with a level 1 slot).
      let smiteFree = false;
      // One spell slot a turn: a spell cast with one, this attack or an earlier one, leaves none for these.
      const slotGone = cast.slotLevel !== null || slotCastThisTurn(campaignId, attackerId);
      const maySmite =
        result.outcome.hit && attackerSheet !== null && hasDivineSmite(attackerSheet as SheetSpellcasting) && canSmiteWith(action) && !(turnNow.active && !acting) && !acting?.bonusAction;
      const smiteWithoutSlot =
        maySmite && attackerSheet !== null && resourcesOf(attackerSheet).some((entry) => entry.name === "Paladin's Smite" && entry.used < entry.max);
      const smiteSlots =
        maySmite && attackerSheet && !slotGone ? Object.keys(slotsLeft(attackerSheet as SheetSpellcasting)).map(Number) : [];
      // Searing Smite, Shining Smite and Ensnaring Strike are cast at the same moment, with the same Bonus Action.
      const mayCastOnHit = result.outcome.hit && attackerSheet !== null && !(turnNow.active && !acting) && !acting?.bonusAction;
      const slotsOnHit = mayCastOnHit && !slotGone ? Object.keys(slotsLeft(attackerSheet as SheetSpellcasting)).map(Number) : [];
      let onHit: ReturnType<typeof hitSpellChosen> = null;
      const smiteOptions = [
        ...(smiteWithoutSlot ? [FREE_SMITE] : []),
        ...smiteSlots.map((level) => `Divine Smite (level ${level})`),
        ...hitSpellOptions(attackerSheet as SheetSpellcasting | null, action, slotsOnHit),
      ];
      if (smiteOptions.length > 0) {
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
          options: smiteOptions,
        });
        smiteFree = choice === FREE_SMITE;
        onHit = hitSpellChosen(choice);
        const added = onHit ? hitSpellDamage(onHit.spell, onHit.slotLevel) : null;
        if (onHit && added) result = withExtraDamage(result, target, action.name, { label: choice!, damage: added });
        const picked = onHit ? NaN : smiteFree ? 1 : choice ? Number(/\(level (\d)\)/.exec(choice)?.[1]) : NaN;
        if (Number.isInteger(picked)) {
          if (!smiteFree) smiteSlot = picked;
          result = withExtraDamage(result, target, action.name, {
            label: smiteFree ? FREE_SMITE : `Divine Smite (level ${picked})`,
            damage: divineSmiteDamage(picked, (targetToken.statBlock as { creatureType?: string } | undefined)?.creatureType),
          });
        }
      }
      // Divine Strike (Blessed Strikes): once on each of the Cleric's turns, a weapon hit can add Radiant or Necrotic damage.
      let divineStrike = false;
      const strikeDice = result.outcome.hit && !(turnNow.active && !acting) && !divineStrikeUsed(campaignId, attackerId) ? divineStrikeDice(attackerSheet, action) : 0;
      if (strikeDice > 0) {
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
          options: Object.keys(DIVINE_STRIKE_OPTIONS),
        });
        const type = choice ? DIVINE_STRIKE_OPTIONS[choice] : undefined;
        if (choice && type) {
          divineStrike = true;
          result = withExtraDamage(result, target, action.name, { label: choice, damage: divineStrikeDamage(strikeDice, type) });
        }
      }
      // Primal Strike: once on each of the Druid's turns, a hit with a weapon or a Beast form's attack adds
      // 1d8 (2d8 from Druid 15) of the type its player chooses then.
      const primal =
        result.outcome.hit && attackerSheet && !(turnNow.active && !acting) && !usedThisTurn(primalStrikes, campaignId, attackerId)
          ? primalStrikeDice(attackerSheet, action, wildShapeOf(attackerToken) !== null)
          : null;
      if (primal) {
        const chosen = primalStrikeChoice(
          await askReaction(io, campaignId, {
            token: attackerToken,
            text: `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
            options: [...PRIMAL_STRIKE_OPTIONS],
          })
        );
        if (chosen) {
          usedByRoll.push(() => useThisTurn(primalStrikes, campaignId, attackerId));
          result = withExtraDamage(result, target, action.name, {
            label: `Primal Strike (${chosen.charAt(0).toUpperCase()}${chosen.slice(1)})`,
            damage: { roll: primal, type: chosen },
          });
        }
      }
      // Eldritch Smite and Lifedrinker: once a turn each, a hit with the pact weapon; the Warlock's player is asked.
      const pact = pactSlots(attackerSheet);
      let eldritchSmite: string | null = null;
      const pactSlotsLeft = () =>
        pact && attackerSheet
          ? (slotsLeft(attackerSheet as SheetSpellcasting)[pact.level] ?? 0) -
            (cast.slotLevel === pact.level ? 1 : 0) -
            (smiteSlot === pact.level ? 1 : 0) -
            (eldritchSmite ? 1 : 0)
          : 0;
      if (result.outcome.hit && pactWeapon && pact && warlockHas(attackerSheet, ELDRITCH_SMITE) && !warlockUsed(campaignId, ELDRITCH_SMITE, attackerId) && pactSlotsLeft() > 0) {
        // A Huge or smaller target can be knocked Prone.
        const canTopple = Math.max(targetToken.size?.width ?? 1, targetToken.size?.height ?? 1) <= 3;
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage. Eldritch Smite expends a level ${pact.level} Pact Magic slot.`,
          options: [ELDRITCH_SMITE, ...(canTopple ? [ELDRITCH_SMITE_PRONE] : [])],
        });
        if (choice === ELDRITCH_SMITE || (choice === ELDRITCH_SMITE_PRONE && canTopple)) {
          eldritchSmite = choice;
          result = withExtraDamage(result, target, action.name, { label: `Eldritch Smite (level ${pact.level})`, damage: eldritchSmiteDamage(pact.level) });
        }
      }
      let lifedrinker = false;
      let drinkDie = false;
      if (result.outcome.hit && pactWeapon && warlockHas(attackerSheet, 'Lifedrinker') && !warlockUsed(campaignId, 'Lifedrinker', attackerId)) {
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
          options: Object.keys(LIFEDRINKER_OPTIONS),
        });
        const type = choice ? LIFEDRINKER_OPTIONS[choice] : undefined;
        if (choice && type) {
          lifedrinker = true;
          result = withExtraDamage(result, target, action.name, { label: choice, damage: lifedrinkerDamage(type) });
          // With it, a Hit Point Die can be spent to regain Hit Points: asked while a die is left and Hit Points are missing.
          const spendDie = 'Spend a Hit Point Die';
          drinkDie =
            attackerSheet !== null &&
            spendHitDie(attackerSheet, () => 1).ok &&
            (await askReaction(io, campaignId, {
              token: attackerToken,
              text: `Lifedrinker: ${attackerToken.name} can spend a Hit Point Die to regain Hit Points.`,
              options: [spendDie],
            })) === spendDie;
        }
      }
      // Fire's Burn, Frost's Chill: a Goliath's hit that deals damage; its player is asked.
      const giant = await offerGiantDamage(io, campaignId, attackerToken, attackerSheet, { token: targetToken, seen: target }, action, result);
      result = giant.result;
      // Cutting Words on the damage roll: asked once the damage is all rolled, when nobody took it on the attack roll.
      if (!cutting && result.outcome.hit && result.damage.length > 0 && result.dealt > 0) {
        cutting = await offerCuttingWords(
          io,
          campaignId,
          map,
          tokens.filter((t) => mayReact(t.id)),
          attackerToken,
          `${attackerToken.name} ${result.outcome.critical ? 'lands a Critical Hit on' : 'hits'} ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
          [CUT_DAMAGE]
        );
        if (cutting) result = withDamageRollReduced(result, target, action.name, { label: `${cutting.bard.name}'s Cutting Words`, amount: cutting.rolled });
      }
      // Uncanny Dodge, Deflect Attacks: once the hit and its damage are known, the target's player is asked.
      let redirect: { dealt: number; hp: HitPoints | null; line: string } | null = null;
      // Not a target whose reaction this attack already took: Shield, or its own Cutting Words.
      if (result.outcome.hit && result.dealt > 0 && targetSheet && mayReact(targetId) && cutting?.bard.id !== targetId && !getCombatState(campaignId).reactionsSpent.includes(targetId)) {
        const targetState = readConditions(targetToken.conditions ?? []);
        const own = readFeatures(targetSheet);
        const options: string[] = [];
        if (canAct(targetState)) {
          // Uncanny Dodge answers an attacker the target can see.
          const sees = !targetState.has.has('blinded') && !readConditions(attackerToken.conditions ?? []).has.has('invisible') && !lit?.attacker;
          if (hasFeature(own, 'Uncanny Dodge') && sees) options.push('Uncanny Dodge');
          const deflectable = deflectReduction(targetSheet).types;
          if (hasFeature(own, 'Deflect Attacks') && result.damage.some((line) => line.type !== null && deflectable.includes(line.type))) {
            options.push('Deflect Attacks');
          }
          // Stone's Endurance: 1d12 plus the Goliath's Constitution modifier off the damage.
          if (boonLeft(targetSheet) === "Stone's Endurance") options.push("Stone's Endurance");
          // Superior Hunter's Defense: Resistance to one of the damage types just taken, until the turn ends.
          if (hasHunterFeature(targetSheet, SUPERIOR_DEFENSE)) options.push(...superiorDefenseOptions(result.damage.map((line) => line.type), target.defences));
        }
        const choice = await askReaction(io, campaignId, {
          token: targetToken,
          text: `${attackerToken.name} hits ${targetToken.name} with ${action.name} for ${result.dealt} damage.`,
          options,
        });
        if (choice === 'Uncanny Dodge') result = withReaction(result, target, action.name, { kind: 'halve', label: 'Uncanny Dodge' });
        if (choice === 'Deflect Attacks') result = withReaction(result, target, action.name, { kind: 'reduce', reduction: deflectReduction(targetSheet) });
        if (choice === "Stone's Endurance") {
          result = withReaction(result, target, action.name, { kind: 'reduce', reduction: stonesEndurance(targetSheet, DAMAGE_TYPES) });
          usedByRoll.push(() => spendSheetUse(campaignId, targetToken, 'Giant Ancestry'));
        }
        // Deflect Attacks, the redirect: with the damage brought to 0, the Monk may spend a Focus Point to send the
        // attack back at an attacker it can see, within 5 feet (a melee attack) or 60 feet (a ranged one).
        const redirectPoints = resourcesOf(targetSheet).find((entry) => entry.name === 'Focus Points');
        const redirectOption = 'Redirect (1 Focus Point)';
        if (
          choice === 'Deflect Attacks' &&
          result.reducedBy &&
          result.dealt === 0 &&
          redirectPoints !== undefined &&
          redirectPoints.used < redirectPoints.max &&
          result.distanceFeet <= (action.attack?.kind === 'ranged' ? REDIRECT_RANGED_FEET : REDIRECT_MELEE_FEET) &&
          !targetState.has.has('blinded') &&
          !readConditions(attackerToken.conditions ?? []).has.has('invisible') &&
          !lit?.attacker &&
          (await askReaction(io, campaignId, {
            token: targetToken,
            text: `${targetToken.name} deflects ${attackerToken.name}'s ${action.name}: no damage. Redirect it at ${attackerToken.name}?`,
            options: [redirectOption],
          })) === redirectOption
        ) {
          const dc = monkSaveDC(targetSheet);
          const save = await monkFeatureSave(campaignId, map.id, attackerToken, attackerSheet, 'dex', dc);
          if (save.success) redirect = { dealt: 0, hp: null, line: `Deflect Attacks redirect (1 Focus Point): ${attackerToken.name} saves (${save.text})` };
          else {
            // The damage is of the type the attack dealt.
            const type = result.damage.find((line) => line.type !== null)?.type ?? 'bludgeoning';
            const rolled = rollDamage(redirectDamage(targetSheet));
            const struck = combatant(attackerToken, attackerSheet, [], attackerRaging);
            const applied = applyDamage(struck.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: rolled.total, type }], struck.defences);
            redirect = {
              dealt: applied.dealt,
              hp: struck.hp ? applied.hp : null,
              line: `Deflect Attacks redirect (1 Focus Point): ${attackerToken.name} fails (${save.text}) and takes ${applied.dealt} ${type} damage`,
            };
          }
        }
        const resisted = superiorDefenseType(choice);
        if (resisted) {
          result = withReaction(result, target, action.name, { kind: 'resist', type: resisted, label: SUPERIOR_DEFENSE });
          usedByRoll.push(() => {
            const hunt = hunterTurnOf(campaignId);
            hunt?.resisting.set(targetId, [...(hunt.resisting.get(targetId) ?? []), resisted]);
          });
        }
      }
      // Resistance: once a turn, 1d4 off a hit's damage of the type chosen as it was cast.
      const resisting = spellEffectsOf(campaignId, targetToken, casting).resisting;
      if (resisting && result.outcome.hit && result.dealt > 0 && !usedThisTurn(spellResistances, campaignId, targetId)) {
        const before = result;
        result = withReaction(result, target, action.name, { kind: 'reduce', reduction: { label: 'Resistance', roll: { count: 1, sides: 4, bonus: 0 }, types: [resisting] } });
        if (result !== before) usedByRoll.push(() => useThisTurn(spellResistances, campaignId, targetId));
      }
      // Superior Hunter's Prey: once per turn, damage to the marked creature can spread the mark's extra damage.
      const spread =
        attackerSheet && marksTarget && result.outcome.hit && result.dealt > 0 && hasHunterFeature(attackerSheet, "Superior Hunter's Prey") && !hunterTurnOf(campaignId)?.superiorPrey.has(attackerId)
          ? await superiorHuntersPrey(io, campaignId, map, tokens, attackerToken, attackerSheet, targetToken, socket.role === 'DM')
          : null;
      const undo = await prepareUndo(campaignId, map.id, [attackerToken.characterId, targetToken.characterId, ...(spread ? [spread.token.characterId] : []), ...(cutting ? [cutting.bard.characterId] : [])]);
      for (const use of usedByRoll) await use();
      // Cutting Words taken: the Bard's use of Bardic Inspiration and its Reaction. Peerless Skill that hit: the use.
      if (cutting) {
        await spendSheetUse(campaignId, cutting.bard, 'Bardic Inspiration');
        await spendReaction(io, campaignId, cutting.bard.id);
      }
      if (peerless) await spendSheetUse(campaignId, attackerToken, 'Bardic Inspiration');
      // The slot goes before the damage: a cast that finds it gone changes nothing.
      const unpaid = await payForCast(socket, campaignId, attackerToken, action.name, cast.slotLevel);
      if (unpaid) return refuseRequest(socket, ack, unpaid);
      // A stat block's use a day ("2/Day Each"), spent as a slot would be.
      if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, attackerId, listed.name, listed.perDay))) {
        return refuseRequest(socket, ack, `${attackerToken.name} has no use of ${listed.name} left today`);
      }
      if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, attackerToken, listed.freeCast.resource as ResourceName))) {
        return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
      }
      // Shield cast: its slot, the reaction, and the +5 kept until the caster's next turn starts.
      if (shieldSlot !== null) {
        await spendReactionCast(io, campaignId, socket.userId, map.id, targetToken, shieldSlot);
        addMark(campaignId, { kind: 'shield', attackerId: targetId, targetId });
        await spendReaction(io, campaignId, targetId);
      }
      // Divine Smite cast: its slot and the Bonus Action.
      if (smiteSlot !== null) {
        const unsmitten = await payForCast(socket, campaignId, attackerToken, 'Divine Smite', smiteSlot);
        if (unsmitten) return refuseRequest(socket, ack, unsmitten);
        spendBonusAction(campaignId, attackerId);
      }
      if (onHit) {
        const uncast = await payForCast(socket, campaignId, attackerToken, onHit.spell.name, onHit.slotLevel);
        if (uncast) return refuseRequest(socket, ack, uncast);
        spendBonusAction(campaignId, attackerId);
      }
      if (smiteFree) {
        await spendSheetUse(campaignId, attackerToken, "Paladin's Smite");
        spendBonusAction(campaignId, attackerId);
      }
      if ((smiteSlot !== null || smiteFree) && hasFeature(attackerFeatures, 'Smite of Protection')) smiteOfProtection(campaignId, attackerToken);
      // Eldritch Smite: its Pact Magic slot.
      if (eldritchSmite && pact) {
        if (!(await spendSlot(campaignId, socket.userId, attackerToken.characterId!, pact.level, false))) {
          return refuseRequest(socket, ack, `No level ${pact.level} Pact Magic slot left for Eldritch Smite`);
        }
        useWarlock(campaignId, ELDRITCH_SMITE, attackerId);
      }
      if (lifedrinker) useWarlock(campaignId, 'Lifedrinker', attackerId);
      if (giant.boon) await spendSheetUse(campaignId, attackerToken, 'Giant Ancestry');

      const endured = await applyDealt(io, campaignId, map.id, [
        { token: targetToken, sheet: targetSheet, dealt: result.dealt, hp: result.hp, critical: result.outcome.critical },
        ...(spread ? [spread] : []),
      ]);
      endured.push(...(await settleEvoker(io, campaignId, map.id, attackerToken, attackerSheet, evoker, result.outcome.hit)));
      endured.push(...(await offerVitality(io, campaignId, map, tokens, attackerToken, attackerSheet, action, result.dealt)));
      // Remarkable Athlete: a move of half the Speed right after a Critical Hit.
      if (result.outcome.critical && hasRemarkableAthlete(attackerFeatures)) endured.push(...giveHalfMove(campaignId, attackerToken, attackerSheet, 'Remarkable Athlete', true));
      endured.push(...(await fireShieldFlames(io, campaignId, map.id, attackerToken, attackerSheet, targetToken, action, result)));
      // Invisibility and Sanctuary end on a creature that has made an attack roll.
      endured.push(...(await endedByActing(io, campaignId, map.id, attackerToken, 'attack')));
      // Whether the target fell to 0 Hit Points and stayed there (Relentless Endurance keeps an Orc up).
      let fell = result.dropped && !endured.some((note) => note.startsWith(`${targetToken.name} endures`));
      if (drinkDie && attackerToken.characterId) {
        const drunk = await spendHitDieOf(io, campaignId, attackerToken.characterId, attackerToken.name);
        if (drunk) endured.push(`Lifedrinker: ${drunk}`);
      }
      if (eldritchSmite === ELDRITCH_SMITE_PRONE && !result.dropped) {
        await giveCondition(io, campaignId, map.id, targetToken.id, 'Prone');
        endured.push(`Eldritch Smite: ${targetToken.name} is Prone`);
      }
      // A deflected attack sent back: the Monk's Focus Point, and what the attacker took.
      if (redirect) {
        await spendSheetUse(campaignId, targetToken, 'Focus Points');
        endured.push(redirect.line, ...(await applyDealt(io, campaignId, map.id, [{ token: attackerToken, sheet: attackerSheet, dealt: redirect.dealt, hp: redirect.hp }])));
      }
      // What the turn remembers for a Hunter: who was attacked and hit, and its once-per-turn features.
      const hunted = hunterTurnOf(campaignId);
      if (hunted) {
        hunted.attacked.push({ attackerId, targetId, weapon: isWeaponAttack(action) ? action.name : null });
        if (result.outcome.hit) hunted.hits.push({ attackerId, targetId });
        if (result.bonuses.includes('Colossus Slayer')) hunted.colossus.add(attackerId);
        if (extra === 'horde') hunted.hordeBroken.add(attackerId);
        if (spread) hunted.superiorPrey.add(attackerId);
      }
      spendRecharge(campaignId, attackerId, action);
      // Sacred Weapon imbued with this attack: the use of Channel Divinity, and the weapon kept on the token for 10 minutes.
      const sacredLines: string[] = [];
      if (sacredWeapon && attackerSheet) {
        await spendSheetUse(campaignId, attackerToken, 'Channel Divinity');
        await setTokenMetadata(io, campaignId, map.id, attackerId, 'sacredWeapon', { weapon: action.name, until: Date.now() + SACRED_WEAPON_MS });
        sacredLines.push(`Sacred Weapon, a use of Channel Divinity: +${sacredWeaponBonus(attackerSheet)} to attack rolls with ${action.name} for 10 minutes`);
      }
      if (meta || afterRollPoints > 0) {
        await spendMetamagic(campaignId, attackerToken, { cost: (meta && !('error' in meta) ? meta.cost : 0) + afterRollPoints, free: !!meta && !('error' in meta) && meta.free });
      }
      // A concentration spell cast starts its concentration, ending any other.
      const concentrating = action.spell ? findSpell(action.name) : null;
      const released = concentrating?.concentration ? await releaseSpellConditions(io, campaignId, startConcentration(campaignId, attackerId, concentrating.name)) : [];
      await keepCast(io, campaignId, map.id, attackerId, action, cast.slotLevel, castNumbers(action, attackerToken, attackerSheet, parsed.data.choice));
      released.push(...(await extendCasting(io, campaignId, map.id, attackerId, action, meta && !('error' in meta) ? meta : null)));
      await countRay(io, campaignId, map.id, attackerId, action, cast.slotLevel);
      useRiders(campaignId, attackerId, targetId);
      useSundering(campaignId, attackerId, targetId);
      if (vexed || sapped || helped || studied) useMarks(campaignId, [vexed, sapped, helped, studied]);
      // Studied Attacks: a miss gives the Fighter Advantage on its next attack roll against this creature.
      if (!result.outcome.hit && hasStudiedAttacks(attackerFeatures)) addMark(campaignId, { kind: 'studied', attackerId, targetId });
      // Steady Aim is spent by the roll it gave Advantage to.
      if (steadied) {
        const now = getCombatState(campaignId);
        if (now.turn && now.currentTokenId === attackerId) {
          now.turn = { ...now.turn, steadyAim: 'used' };
          setCombatState(campaignId, now);
        }
      }
      if (luckSpent) await spendSheetUse(campaignId, attackerToken, 'Stroke of Luck');
      if (heroicSpent) await setHeroicInspiration(campaignId, attackerToken.characterId, false);
      if (peerlessAim && getCombatState(campaignId).active) peerlessAims.set(campaignId, new Set(peerlessAims.get(campaignId)).add(attackerId));
      if (result.halvedBy || result.reducedBy) await spendReaction(io, campaignId, targetId);
      if (reckless && !alreadyReckless) {
        const now = getCombatState(campaignId);
        now.marks = [...now.marks, { kind: 'reckless', attackerId, targetId: attackerId, turnEndsLeft: 1 }];
        setCombatState(campaignId, now);
      }
      if (ready) {
        const now = getCombatState(campaignId);
        now.marks = now.marks.filter((m) => !(m.kind === 'ready' && m.attackerId === attackerId));
        setCombatState(campaignId, now);
        readiedAttacks.get(campaignId)?.delete(attackerId);
      }
      if (result.bonuses.some((bonus) => bonus.startsWith('Sneak Attack'))) useSneakAttack(campaignId, attackerId);
      if (result.bonuses.includes('Savage Attacker')) useSavage(campaignId, attackerId);
      if (divineStrike) useDivineStrike(campaignId, attackerId);
      if (frenzy && result.outcome.hit) useFrenzy(campaignId, attackerId);
      if (attackerRaging && turnNow.currentTokenId === attackerId) keepRaging(campaignId, attackerId);
      const mastered = await applyMastery(io, campaignId, map, tactical ? { ...action, mastery: tactical } : action, attackerToken, attackerSheet, targetToken, targetSheet, result, target.defences);
      // A stat block's hit can leave a condition: a grapple, a poison, a fall.
      const riders: string[] =
        action.source === 'statBlock' && result.outcome.hit && !result.dropped
          ? await applyRiders(io, campaignId, map.id, attackerToken, targetToken, conditionsOnHit(action.text ?? ''))
          : [];
      riders.unshift(...released);
      // A spell attack's hit can leave a condition too: Ray of Sickness poisons.
      const hitSpell = action.spell && action.source === 'spell' ? findSpell(action.spell.id) : null;
      const hitRow = hitSpell ? spellConditionsOf(hitSpell) : null;
      if (hitSpell && hitRow?.onHit && result.outcome.hit && !result.dropped) {
        riders.push(...(await applySpellConditions(io, campaignId, map.id, attackerToken, targetToken, hitSpell, hitRow, hitRow.conditions, undefined)));
      }
      riders.push(...(await nameMagicWeapon(io, campaignId, map.id, attackerToken, action)));
      if (onHit) {
        const dc = spellSaveDCFor(attackerSheet as SheetSpellcasting | null, onHit.spell.name) ?? 10;
        riders.push(...(await castOnHit(io, campaignId, map, attackerToken, targetToken, onHit, dc, result.dropped)));
      }
      riders.push(...(await afterSpellHit({ io, campaignId, map, tokens, caster: attackerToken, target: targetToken, action, result, level: cast.slotLevel ?? action.followUp?.level ?? action.spell?.level ?? 0 })));
      // The Advantage a saved Stunning Strike gave is used by this roll; the halved Speed stays.
      if (staggered) {
        const now = getCombatState(campaignId);
        now.marks = now.marks.map((mark) => (mark === staggered || (mark.kind === 'stunning' && mark.targetId === targetId) ? { ...mark, action: 'used' } : mark));
        setCombatState(campaignId, now);
      }
      // The attack is spent here, with its damage in and before the questions that follow it: a server stopped while one
      // of them waits keeps an attack that is whole.
      // An attack of the Attack action with another weapon: the pact weapon's extra attacks are not for this turn.
      if (!extra && !readied && !offer && acting && weapon && !pactWeapon && attackerSheet && pactWeaponAttacks(attackerSheet) > 1) useWarlock(campaignId, OFF_PACT, attackerId);
      // What the turn remembers for the extra attacks that follow.
      if (record && !offer && turnNow.currentTokenId === attackerId) {
        if (extra === 'flurry') record.flurry.set(attackerId, (record.flurry.get(attackerId) ?? 1) - 1);
        else if (extra === 'cleave') record.cleaved.add(attackerId);
        else if (extra === 'light') record.lightExtra.add(attackerId);
        else if (weapon) {
          if (result.outcome.hit && extrasOf(action).includes('cleave')) record.cleaveHits.push({ attackerId, targetId });
          if (action.attack?.light) {
            record.lightWeapons.set(attackerId, [...(record.lightWeapons.get(attackerId) ?? []), { name: action.name, nick: action.mastery === 'Nick' }]);
          }
        }
      }
      if (legendaryTaken) {
        spendLegendary(campaignId, attackerId);
        await resendInitiativeState(io, campaignId);
      } else if (offer || ready) await spendReaction(io, campaignId, attackerId);
      else if (extra === 'light' && !nicked) {
        spendBonusAction(campaignId, attackerId);
        await resendInitiativeState(io, campaignId);
      } else if (meta?.quickened) {
        spendBonusAction(campaignId, attackerId);
        await resendInitiativeState(io, campaignId);
      } else if (!weapon && action.cost === 'bonusAction') {
        spendBonusAction(campaignId, attackerId);
        await resendInitiativeState(io, campaignId);
      } else if (hastedAttack) {
        useHaste(campaignId);
        await resendInitiativeState(io, campaignId);
      } else if (!extra && !action.followUp?.free) await spendAction(io, campaignId, attackerId, weapon ? 'Attack' : 'Magic', weapon);
      // Stunning Strike: once a turn, when a Monk weapon or an Unarmed Strike hits, the Monk's player is asked;
      // it spends a Focus Point, and the target makes a Constitution save.
      const stunLines: string[] = [];
      const focus = attackerSheet ? resourcesOf(attackerSheet).find((entry) => entry.name === 'Focus Points') : undefined;
      const mayStun =
        result.outcome.hit &&
        attackerSheet !== null &&
        hasFeature(readFeatures(attackerSheet), 'Stunning Strike') &&
        isMonkAttack(action) &&
        !stunUsed(campaignId, attackerId) &&
        focus !== undefined &&
        focus.used < focus.max;
      const stun =
        mayStun &&
        (await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} hits ${targetToken.name} with ${action.name}.`,
          options: ['Stunning Strike'],
          standing: 'yes',
        })) === 'Stunning Strike';
      if (stun && attackerSheet) {
        useStun(campaignId, attackerId);
        await spendSheetUse(campaignId, attackerToken, 'Focus Points');
        if (!result.dropped) {
          const dc = monkSaveDC(attackerSheet);
          const modifiers = saveModifiers(readConditions(targetToken.conditions ?? []), 'con');
          const aura = await auraFor(campaignId, map.id, targetToken);
          const save = savingThrow({ bonus: (saveBonusOf(targetToken, targetSheet, 'con') ?? 0) + aura.bonus + modifiers.penalty, dc, mode: modifiers.mode, autoFail: modifiers.autoFail });
          const rolled = save.roll ? `${save.roll.total}` : 'no roll';
          if (save.success) {
            const now = getCombatState(campaignId);
            now.marks = [
              ...now.marks.filter((mark) => !(mark.kind === 'stunning' && mark.targetId === targetId)),
              { kind: 'stunning', attackerId, targetId, turnEndsLeft: 1 },
            ];
            setCombatState(campaignId, now);
            stunLines.push(
              `Stunning Strike: ${targetToken.name} saves (Constitution ${rolled} vs DC ${dc}); its Speed is halved and the next attack roll against it has Advantage until ${attackerToken.name}'s next turn`
            );
          } else {
            stunLines.push(`Stunning Strike: ${targetToken.name} fails (Constitution ${rolled} vs DC ${dc})`);
            stunLines.push(
              ...(await applyRiders(io, campaignId, map.id, attackerToken, targetToken, [{ condition: 'Stunned', until: `start of ${attackerToken.name}'s next turn` }]))
            );
          }
        }
      }
      // Frost's Chill on its Speed, Hill's Tumble and Quivering Palm.
      stunLines.push(...(await afterGiantHit(io, campaignId, map.id, attackerToken, attackerSheet, targetToken, action, result, giant.boon, fell)));
      // Grappler's Punch and Grab: once per turn, a hit with an Unarmed Strike of the Attack action on its own turn
      // can also Grapple; the attacker's player is asked, and the target saves as against any Grapple.
      const grapple = actionsOf(attackerToken, attackerSheet).find((entry) => entry.unarmed === 'grapple');
      if (
        result.outcome.hit &&
        !result.dropped &&
        acting &&
        (acting.action === null || acting.action === 'Attack') &&
        !extra &&
        !offer &&
        !ready &&
        !legendaryTaken &&
        grapple?.save &&
        punchAndGrabApplies(attackerFeatures, action) &&
        !usedThisTurn(punchGrabs, campaignId, attackerId) &&
        !(targetToken.conditions ?? []).includes('Grappled') &&
        canWrestle(attackerToken.size?.width ?? 1, targetToken.size?.width ?? 1) &&
        (await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} hits ${targetToken.name} with an Unarmed Strike. Punch and Grab also grapples it.`,
          options: ['Punch and Grab'],
          standing: 'yes',
        })) === 'Punch and Grab'
      ) {
        useThisTurn(punchGrabs, campaignId, attackerId);
        const dc = grapple.save.dc;
        // The target saves with the better of its Strength and Dexterity.
        const ability = (saveBonusOf(targetToken, targetSheet, 'dex') ?? -99) > (saveBonusOf(targetToken, targetSheet, 'str') ?? -99) ? 'dex' : 'str';
        const save = await monkFeatureSave(campaignId, map.id, targetToken, targetSheet, ability, dc);
        if (save.success) stunLines.push(`Punch and Grab: ${targetToken.name} saves (${save.text})`);
        else {
          await giveCondition(io, campaignId, map.id, targetId, 'Grappled');
          await setTokenMetadata(io, campaignId, map.id, targetId, 'grappledBy', attackerId);
          stunLines.push(`Punch and Grab: ${targetToken.name} fails (${save.text}) and is Grappled (escape DC ${dc})`);
        }
      }
      // Open Hand Technique: a hit with a Flurry of Blows strike imposes Addle, Push or Topple; the Monk's player is asked.
      if (extra === 'flurry' && result.outcome.hit && !result.dropped && attackerSheet && hasFeature(readFeatures(attackerSheet), 'Open Hand Technique')) {
        const technique = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} hits ${targetToken.name} with a Flurry of Blows strike. Open Hand Technique:`,
          options: OPEN_HAND_OPTIONS,
          standing: 'yes',
        });
        const dc = monkSaveDC(attackerSheet);
        // A Stunned creature fails Strength and Dexterity saves: the Stunning Strike just before counts.
        const carried = [...(targetToken.conditions ?? []), ...(stunLines.some((line) => line.includes('Stunned')) ? ['Stunned'] : [])];
        if (technique === 'Addle') {
          addMark(campaignId, { kind: 'addle', attackerId: targetId, targetId });
          const now = getCombatState(campaignId);
          now.opportunities = now.opportunities.filter((offered) => offered.attackerId !== targetId);
          setCombatState(campaignId, now);
          await resendInitiativeState(io, campaignId);
          stunLines.push(`Open Hand Technique (Addle): ${targetToken.name} can't make Opportunity Attacks until the start of its next turn`);
        } else if (technique === 'Push') {
          const save = await monkFeatureSave(campaignId, map.id, targetToken, targetSheet, 'str', dc, carried);
          if (save.success) stunLines.push(`Open Hand Technique (Push): ${targetToken.name} saves (${save.text})`);
          else {
            const squares = Math.max(1, Math.round(OPEN_HAND_PUSH_FEET / (map.feetPerSquare || 5)));
            const moved = await pushToken(io, campaignId, map, attackerToken, targetToken, squares);
            stunLines.push(`Open Hand Technique (Push): ${targetToken.name} fails (${save.text}) and ${moved ? `is pushed ${OPEN_HAND_PUSH_FEET} ft` : 'has nowhere to be pushed'}`);
          }
        } else if (technique === 'Topple') {
          const save = await monkFeatureSave(campaignId, map.id, targetToken, targetSheet, 'dex', dc, carried);
          if (save.success) stunLines.push(`Open Hand Technique (Topple): ${targetToken.name} saves (${save.text})`);
          else {
            await giveCondition(io, campaignId, map.id, targetToken.id, 'Prone');
            stunLines.push(`Open Hand Technique (Topple): ${targetToken.name} fails (${save.text}) and is Prone`);
          }
        }
      }
      // Cunning Strike: when Sneak Attack was dealt, its effect right after the damage.
      const cunningLines: string[] = [];
      if (cunning.length > 0 && attackerSheet && result.outcome.hit && result.bonuses.some((bonus) => bonus.startsWith('Sneak Attack'))) {
        const dc = cunningStrikeDC(attackerSheet);
        const aura = await auraFor(campaignId, map.id, targetToken);
        const saveAgainst = (ability: Ability) => {
          const modifiers = saveModifiers(readConditions(targetToken.conditions ?? []), ability);
          return savingThrow({ bonus: (saveBonusOf(targetToken, targetSheet, ability) ?? 0) + aura.bonus + modifiers.penalty, dc, mode: modifiers.mode, autoFail: modifiers.autoFail });
        };
        const rolledOf = (save: ReturnType<typeof savingThrow>) => (save.roll ? `${save.roll.total}` : 'no roll');
        // An effect that calls for a save: the save, its line, and what a failure does.
        const saveOr = async (effect: CunningEffect, ability: Ability, failed: () => Promise<string[]> | string[]) => {
          const save = saveAgainst(ability);
          const head = `Cunning Strike (${CUNNING_LABELS[effect]}): ${targetToken.name}`;
          const versus = `(${ABILITY_CHECK_NAMES[ability]} ${rolledOf(save)} vs DC ${dc})`;
          if (save.success) {
            cunningLines.push(`${head} saves ${versus}`);
            return;
          }
          const after = await failed();
          cunningLines.push(`${head} fails ${versus}${effect === 'trip' ? ' and is Prone' : ''}`, ...after);
        };
        for (const effect of cunning) {
          if (effect === 'withdraw') {
            cunningLines.push(...giveHalfMove(campaignId, attackerToken, attackerSheet, 'Cunning Strike (Withdraw)', true));
          } else if (effect === 'stealth') {
            cunningLines.push(
              `Cunning Strike (Stealth Attack): the attack does not end ${attackerToken.name}'s Invisible condition if it ends the turn behind Three-Quarters or Total Cover`
            );
          } else if (result.dropped) {
            continue;
          } else if (effect === 'poison') {
            await saveOr(effect, 'con', () => applyRiders(io, campaignId, map.id, attackerToken, targetToken, [{ condition: 'Poisoned', repeats: true }], { ability: 'con', dc }));
          } else if (effect === 'trip') {
            if (Math.max(targetToken.size?.width ?? 1, targetToken.size?.height ?? 1) > 2) {
              cunningLines.push(`Cunning Strike (Trip): ${targetToken.name} is too large to trip`);
            } else {
              await saveOr(effect, 'dex', async () => {
                await giveCondition(io, campaignId, map.id, targetToken.id, 'Prone');
                return [];
              });
            }
          } else if (effect === 'daze') {
            await saveOr(effect, 'con', () => [`${targetToken.name} is dazed: on its next turn it can only move, or take an action, or take a Bonus Action`]);
          } else if (effect === 'knockOut') {
            await saveOr(effect, 'con', async () => {
              const lines = await applyRiders(io, campaignId, map.id, attackerToken, targetToken, [{ condition: 'Unconscious', repeats: true }], { ability: 'con', dc });
              // Damage ends it: the mark is named so the next damage takes the condition off.
              const now = getCombatState(campaignId);
              now.marks = now.marks.map((mark) =>
                mark.kind === 'condition' && mark.targetId === targetId && mark.condition === 'Unconscious' && mark.ends === 'save' ? { ...mark, action: 'Knock Out' } : mark
              );
              setCombatState(campaignId, now);
              return [...lines, 'for 1 minute or until it takes damage'];
            });
          } else if (effect === 'obscure') {
            await saveOr(effect, 'dex', () => applyRiders(io, campaignId, map.id, attackerToken, targetToken, [{ condition: 'Blinded', until: 'end of its next turn' }]));
          }
        }
      }
      // Repelling Blast: a hit with the cantrip may push a Large or smaller creature 10 feet; the Warlock's player is asked.
      if (
        attackerSheet &&
        result.outcome.hit &&
        !result.dropped &&
        repels(attackerSheet, action) &&
        Math.max(targetToken.size?.width ?? 1, targetToken.size?.height ?? 1) <= 2 &&
        (await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name}'s ${action.name} hits ${targetToken.name}.`,
          options: ['Repelling Blast'],
          standing: 'yes',
        })) === 'Repelling Blast'
      ) {
        const squares = Math.max(1, Math.round(10 / (map.feetPerSquare || 5)));
        const moved = await pushToken(io, campaignId, map, attackerToken, targetToken, squares);
        cunningLines.push(moved ? `Repelling Blast: ${targetToken.name} is pushed 10 ft` : `Repelling Blast: ${targetToken.name} has nowhere to be pushed`);
      }
      // Hurl Through Hell: once a turn, a hit with an attack roll; the Fiend Patron Warlock's player is asked. Its one
      // use until a Long Rest, or a Pact Magic slot that restores the use.
      const hurl = attackerSheet ? resourcesOf(attackerSheet).find((entry) => entry.name === HURL_THROUGH_HELL) : undefined;
      if (attackerSheet && hurl && result.outcome.hit && !result.dropped && !warlockUsed(campaignId, HURL_THROUGH_HELL, attackerId)) {
        const options = hurl.used < hurl.max ? [HURL_THROUGH_HELL] : pact && pactSlotsLeft() > 0 ? [HURL_THROUGH_HELL_SLOT] : [];
        const choice = await askReaction(io, campaignId, {
          token: attackerToken,
          text: `${attackerToken.name} hits ${targetToken.name} with ${action.name}.`,
          options,
          standing: 'yes',
        });
        const paid =
          choice === HURL_THROUGH_HELL
            ? (await spendSheetUse(campaignId, attackerToken, HURL_THROUGH_HELL), true)
            : choice === HURL_THROUGH_HELL_SLOT && pact
              ? (await spendSlot(campaignId, socket.userId, attackerToken.characterId!, pact.level, false)) !== false
              : false;
        if (paid) {
          useWarlock(campaignId, HURL_THROUGH_HELL, attackerId);
          const dc = warlockSaveDC(attackerSheet);
          const save = await monkFeatureSave(campaignId, map.id, targetToken, targetSheet, 'cha', dc);
          if (save.success) cunningLines.push(`${choice}: ${targetToken.name} saves (${save.text})`);
          else {
            const fiend = isFiend((targetToken.statBlock as { creatureType?: string } | undefined)?.creatureType);
            const rolled = fiend ? null : rollDamage(HURL_THROUGH_HELL_DAMAGE.roll);
            const applied = rolled
              ? applyDamage(result.hp ?? { current: 1, max: 1, temp: 0 }, [{ amount: rolled.total, type: 'psychic' }], target.defences)
              : null;
            cunningLines.push(
              `${choice}: ${targetToken.name} fails (${save.text}), is hurled through the Lower Planes${applied ? ` and takes ${applied.dealt} psychic damage` : ' (a Fiend takes no damage)'}`
            );
            if (applied) {
              cunningLines.push(...(await applyDealt(io, campaignId, map.id, [{ token: targetToken, sheet: targetSheet, dealt: applied.dealt, hp: result.hp ? applied.hp : null }])));
              if (result.hp && applied.dropped && !cunningLines.some((note) => note.startsWith(`${targetToken.name} endures`))) {
                fell = true;
                cunningLines.push(`${targetToken.name} drops to 0 hit points`);
              }
            }
            if (!fell) {
              cunningLines.push(
                ...(await applyRiders(io, campaignId, map.id, attackerToken, targetToken, [{ condition: 'Incapacitated', until: `end of ${attackerToken.name}'s next turn` }]))
              );
              await hurlAway(io, campaignId, map.id, attackerToken, targetToken);
            }
          }
        }
      }
      // Dark One's Blessing: the enemy that fell gives Temporary Hit Points to the Fiend Patron Warlock that felled it, or stands within 10 feet.
      if (fell) cunningLines.push(...(await darkOnesBlessings(io, campaignId, map, tokens, attackerId, [targetToken])));
      // Brutal Strike: used with the roll; on a hit, its effect.
      const brutalLines: string[] = [];
      if (brutal) {
        useBrutal(campaignId, attackerId);
        if (result.outcome.hit && brutal.includes('forceful')) {
          const squares = Math.max(1, Math.round(FORCEFUL_FEET / (map.feetPerSquare || 5)));
          const moved = await pushToken(io, campaignId, map, attackerToken, targetToken, squares);
          brutalLines.push(moved ? `Forceful Blow: ${targetToken.name} is pushed ${FORCEFUL_FEET} ft` : `Forceful Blow: ${targetToken.name} has nowhere to be pushed`);
          brutalLines.push(...giveHalfMove(campaignId, attackerToken, attackerSheet, 'Forceful Blow', true));
        }
        for (const effect of ['staggering', 'sundering'] as const) if (result.outcome.hit && brutal.includes(effect)) brutalLines.push(brutalMark(campaignId, attackerToken, targetToken, effect));
        if (result.outcome.hit && brutal.includes('hamstring')) {
          // Only the most recent Hamstring Blow counts.
          const now = getCombatState(campaignId);
          now.marks = [
            ...now.marks.filter((mark) => !(mark.kind === 'hamstring' && mark.targetId === targetId)),
            { kind: 'hamstring', attackerId, targetId, turnEndsLeft: 1 },
          ];
          setCombatState(campaignId, now);
          brutalLines.push(`Hamstring Blow: ${targetToken.name}'s Speed is ${HAMSTRING_FEET} ft lower until ${attackerToken.name}'s next turn`);
        }
      }
      // An attack by or on a token the players are not shown goes to the DM alone.
      const secret = hiddenFromPlayers(attackerToken) || hiddenFromPlayers(targetToken);
      const extraLabel = offer?.reason
        ? offer.reason
        : legendaryTaken
        ? `Legendary Action: ${legendaryTaken.name}`
        : extra === 'flurry'
        ? 'Flurry of Blows'
        : extra === 'horde'
        ? 'Horde Breaker'
        : ready
        ? `readied: ${ready.trigger}`
        : extra === 'cleave'
          ? 'Cleave'
          : extra === 'light'
            ? nicked
              ? 'Light extra attack, with Nick'
              : 'Light extra attack, a Bonus Action'
            : null;
      const summary = [result.summary, ...(extraLabel ? [extraLabel] : []), ...result.bonuses, ...(mastered ? [mastered] : []), ...(spread ? [spread.line] : []), ...sacredLines, ...brutalLines, ...cunningLines, ...stunLines, ...riders, ...endured].join('; ');
      await logRoll(io, socket, campaignId, breakdownOf(result), attackerToken.name, summary, secret, attackPlay(map.id, attackerId, targetId, action, result));

      commitUndo(campaignId, undo, summary);
      answer(ack, { ...result, summary });
      // Hellish Rebuke: a damaged creature with the spell is asked, once the attack is settled.
      await offerHellishRebuke(io, socket, campaignId, map, attackerToken, targetToken, result.dealt);
      // Retaliation: a Berserker damaged from within 5 feet is asked, once the attack is settled.
      await offerRetaliation(io, campaignId, map, attackerToken, targetToken, result.dealt);
      await offerStormsThunder(io, campaignId, map, attackerToken, targetToken, result.dealt);
      logger.debug('combat.attack', { campaignId, attackerId, targetId, hit: result.outcome.hit, dealt: result.dealt });
    } catch (error) {
      logger.error('combat.attack failed', { err: error });
      refuseRequest(socket, ack, 'Failed to resolve the attack');
    }
  });

  /**
   * COMBAT.FALL — A token on the current map has fallen `feet` feet: the server rolls 1d6 Bludgeoning damage for every 10 feet, at most 20d6, takes it from the token's hit points through its defences, gives it the Prone condition unless it took no damage, and records the roll in the dice log. A Monk with Slow Fall that would take damage, able to act and with its reaction unspent, is asked first (`combat.prompt`): the reaction takes five times its Monk level off the damage. A faller that would take damage, and then each creature on its side that sees it within 60 feet, with Feather Fall prepared, a spell slot and its reaction, is asked before the damage is shown (`combat.prompt`, option `Feather Fall (level N slot)`): a yes spends the slot and the reaction, and the fall deals no damage and leaves the creature standing. The DM, or the player who controls the token.
   */
  socket.on('combat.fall', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.fall', ack)) return;
      const parsed = CombatFallSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId, feet } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const sheet = await sheetOf(token, campaignId);
      const faller = combatant(token, sheet);
      let result = resolveFall({ name: faller.name, hp: faller.hp, defences: faller.defences }, feet);
      // Feather Fall: the faller, then its allies that see it within 60 feet, are asked before the damage is shown.
      const feather = result.dealt > 0 ? await offerFeatherFall(io, campaignId, map, readTokens(map.tokens), token, feet) : null;
      if (feather) result = withFeatherFall(result, { name: faller.name, hp: faller.hp, defences: faller.defences }, feather.caster.name);
      // Slow Fall: a Monk that would take damage is asked, and its Reaction takes five times its Monk level off.
      let slowed = false;
      if (
        sheet &&
        result.dealt > 0 &&
        hasFeature(readFeatures(sheet), 'Slow Fall') &&
        slowFallReduction(sheet) > 0 &&
        canAct(readConditions(token.conditions ?? [])) &&
        !getCombatState(campaignId).reactionsSpent.includes(tokenId)
      ) {
        const choice = await askReaction(io, campaignId, {
          token,
          text: `${token.name} falls ${feet} ft for ${result.dealt} damage.`,
          options: ['Slow Fall'],
        });
        if (choice === 'Slow Fall') {
          result = withSlowFall(result, { name: faller.name, hp: faller.hp }, slowFallReduction(sheet));
          slowed = true;
        }
      }
      const undo = await prepareUndo(campaignId, map.id, [token.characterId, ...(feather ? [feather.caster.characterId] : [])]);
      if (slowed) await spendReaction(io, campaignId, tokenId);
      if (feather) {
        await spendReactionCast(io, campaignId, socket.userId, map.id, feather.caster, feather.cast);
        await spendReaction(io, campaignId, feather.caster.id);
      }

      const endured = await applyDealt(io, campaignId, map.id, [{ token, sheet, dealt: result.dealt, hp: result.hp }]);
      const summary = [result.summary, ...endured].join('; ');
      if (result.prone) await giveCondition(io, campaignId, map.id, tokenId, 'Prone');
      const dice = result.rolled.dice;
      const expression = `${dice.length}d6`;
      await logRoll(
        io,
        socket,
        campaignId,
        {
          expression,
          total: result.rolled.total,
          breakdown: {
            expression,
            rolls: [{ type: 'dice' as const, notation: expression, count: dice.length, sides: 6, results: dice, kept: dice, total: result.rolled.total }],
            total: result.rolled.total,
            formula: `[${dice.join(', ')}] = ${result.rolled.total}`,
          },
        },
        token.name,
        summary,
        hiddenFromPlayers(token),
        harmPlay(map.id, tokenId, result.dealt, ['bludgeoning'])
      );

      commitUndo(campaignId, undo, summary);
      ack?.({ ok: true, summary, feet, dealt: result.dealt, prone: result.prone });
      logger.debug('combat.fall', { campaignId, tokenId, feet, dealt: result.dealt });
    } catch (error) {
      logger.error('combat.fall failed', { err: error });
      refuseRequest(socket, ack, 'Failed to resolve the fall');
    }
  });

  /**
   * COMBAT.CHECK — A token on the current map makes an ability check: a skill, a bare ability, or the Hide action. A failed check with a DC by a Fighter with Tactical Mind waits while its controller is asked whether to add 1d10 (`combat.prompt`), and one by a level 20 Rogue with Stroke of Luck unspent while it is asked whether to turn the d20 into a 20. A Rogue with Reliable Talent treats a d20 of 9 or lower as a 10 on a check with a skill its sheet marks proficient. With `firstAid` (a token's id, in place of a skill) it is the Help action's first aid on a creature at 0 Hit Points within 5 feet that is neither Stable nor dead: a Wisdom (Medicine) check of DC 10 that spends the helper's action on its own turn (the DM may overrule both) and on a success makes it Stable; `combat.undo` puts it back. With `skill: 'sleightOfHand'` and `bonusAction: true` a Thief with Fast Hands makes the check as a Bonus Action on its own turn. A Lore Bard with Peerless Skill that fails is asked whether to add its Bardic Inspiration die, the use spent only on a success; and when a check with a DC succeeds, a Bard with Cutting Words on another side that sees the creature within 60 feet is asked whether to take its die off the total (a Reaction and a use of Bardic Inspiration). The server reads the bonus from the character's sheet or the stat block, rolls the d20 with the token's conditions (Disadvantage while Poisoned or Frightened, the Exhaustion penalty), compares the total with the DC when one is given, and records the roll in the dice log. The Hide action is a Dexterity (Stealth) check against DC 15 that gives the token the Invisible condition on a success and is its action on its own turn. A raging Barbarian with Primal Knowledge makes an Acrobatics, Intimidation, Perception, Stealth or Survival check with Strength when that is no worse than the skill's own ability, and one with Indomitable Might uses its Strength score for a Strength check that totals less. A Fiend Patron Warlock with a use of Dark One's Own Luck left is asked after a failed check, and after one with no DC, whether to add 1d10. The DM, or the player who controls the token. A character that fails a check against a DC while it holds Heroic Inspiration is asked (`combat.prompt`, option `Heroic Inspiration`): one d20 is rolled again, the new roll stands and the inspiration is expended. With `save` in place of a skill or ability it is a saving throw against `dc` that the DM calls for with no effect behind it (a slippery ledge): the bonus of the sheet or stat block, conditions, Aura of Protection, Bless and Bane count, and a character that fails may use Indomitable, Heroic Inspiration, Bardic Inspiration or Stroke of Luck. With `ask: true` (the DM only) the token's player is asked first (`combat.prompt`, option `Roll`), and nothing is rolled if they do not answer, or if the table goes to another map first.
   */
  socket.on('combat.check', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.check', ack)) return;
      const parsed = CombatCheckSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId, ability, hide, mode, bonusAction } = parsed.data;
      const fastHands = bonusAction === true && !hide && parsed.data.skill === 'sleightOfHand';
      const skill = hide ? 'stealth' : parsed.data.firstAid ? 'medicine' : parsed.data.skill;
      const dc = hide ? HIDE_DC : parsed.data.firstAid ? FIRST_AID_DC : parsed.data.dc;

      const { save, ask } = parsed.data;
      if (ask && socket.role !== 'DM') return refuseRequest(socket, ack, 'Only the DM calls for a roll');
      let map = await currentMap(campaignId);
      if (ask) {
        // The question comes first: the token, its sheet and its conditions are read as they are once it is answered.
        const asked = map && readTokens(map.tokens).find((t) => t.id === tokenId);
        if (!asked) return refuseRequest(socket, ack, 'Token not found on the current map');
        const what = save ? `${ABILITY_CHECK_NAMES[save]} saving throw` : `${skill ? `${ABILITY_CHECK_NAMES[SKILL_CHECKS[skill].ability]} (${SKILL_CHECKS[skill].name})` : ABILITY_CHECK_NAMES[ability!]} check`;
        const choice = await askReaction(io, campaignId, { token: asked, text: `The DM asks ${asked.name} for ${/^[AEIOU]/.test(what) ? 'an' : 'a'} ${what}.`, options: ['Roll'], askedOn: map!.id });
        const was = map!.id;
        map = await currentMap(campaignId);
        if (map?.id !== was) return refuseRequest(socket, ack, `The table went to another map before ${asked.name} rolled`);
        if (choice !== 'Roll') return refuseRequest(socket, ack, `${asked.name} did not roll`);
      }
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const patient = parsed.data.firstAid ? await firstAidPatient(socket, campaignId, map, readTokens(map.tokens), token, parsed.data.firstAid) : null;
      if (patient && 'error' in patient) return refuseRequest(socket, ack, patient.error);
      const undo = patient ? await prepareUndo(campaignId, map.id, [token.characterId, patient.characterId]) : null;
      const sheet = await sheetOf(token, campaignId);
      if (save) {
        const made = await calledSave(io, campaignId, map.id, token, sheet, save, dc!, mode);
        if (made === null) return refuseRequest(socket, ack, `${token.name} has no sheet or stat block to make the saving throw with`);
        const { outcome, summary } = made;
        if (outcome.roll) await logRoll(io, socket, campaignId, loggedD20(outcome.roll), token.name, summary, hiddenFromPlayers(token));
        ack?.({ ok: true, summary, total: outcome.roll?.total ?? 0, success: outcome.success, reasons: [], hidden: false });
        return;
      }
      // In an Aura of Courage, the Frightened condition does not affect the check.
      const creature = combatant(await calmedByAura(campaignId, map.id, token), sheet, [], isRaging(campaignId, tokenId));
      const state = readConditions(creature.conditions, creature.exhaustion);
      if (hide && !canAct(state)) return refuseRequest(socket, ack, `${token.name} is Incapacitated and cannot take the Hide action`);
      // Hide as a Bonus Action is a Rogue's Cunning Action, on its own turn with the Bonus Action left.
      if (bonusAction) {
        const turnNow = getCombatState(campaignId);
        // A Thief's Fast Hands: a Dexterity (Sleight of Hand) check as a Bonus Action.
        if (!hide && !fastHands) return refuseRequest(socket, ack, 'Only the Hide action, or a Sleight of Hand check with Fast Hands, is taken as a Bonus Action');
        if (fastHands && !(sheet && hasFeature(readFeatures(sheet), 'Fast Hands'))) return refuseRequest(socket, ack, `${token.name} has no Fast Hands`);
        if (hide && (!sheet || !hasTurnFeature(sheet, 'Cunning Action'))) return refuseRequest(socket, ack, `${token.name} has no Cunning Action`);
        if (!(someoneActing(turnNow) && turnNow.currentTokenId === tokenId && turnNow.turn)) {
          return refuseRequest(socket, ack, `${hide ? 'Cunning Action' : 'Fast Hands'} is a Bonus Action on the creature’s own turn`);
        }
        if (turnNow.turn.bonusAction) return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
      }

      const listedBonus = skill ? skillBonusOf(token, sheet, skill) : abilityModifierOf(token, sheet, ability!);
      if (listedBonus === null) return refuseRequest(socket, ack, `${token.name} has no sheet or stat block to make the check with`);
      // Primal Knowledge: a raging Barbarian makes the check with Strength when that is no worse than the skill's own ability.
      const strengthBonus =
        skill && SKILL_CHECKS[skill].ability !== 'str' && primalKnowledgeApplies(sheet, isRaging(campaignId, tokenId), skill)
          ? listedBonus - (abilityModifierOf(token, sheet, SKILL_CHECKS[skill].ability) ?? 0) + (abilityModifierOf(token, sheet, 'str') ?? 0)
          : null;
      const primal = strengthBonus !== null && strengthBonus >= listedBonus;
      const bonus = primal ? strengthBonus : listedBonus;
      const used = primal ? 'str' : skill ? SKILL_CHECKS[skill].ability : ability!;
      const label = skill ? `${ABILITY_CHECK_NAMES[used]} (${SKILL_CHECKS[skill].name})` : ABILITY_CHECK_NAMES[ability!];
      // A Champion's Remarkable Athlete: Advantage on Strength (Athletics) checks.
      const athlete = skill === 'athletics' && used === 'str' && sheet !== null && hasRemarkableAthlete(readFeatures(sheet));
      // Powerful Build (Goliath): Advantage on the check that ends the Grappled condition, which these two skills make.
      const built = (skill === 'athletics' || skill === 'acrobatics') && state.has.has('grappled') && hasPowerfulBuild(sheet);
      // Reliable Talent (Rogue 7): on a check with a skill the sheet marks proficient, a d20 of 9 or lower counts as 10.
      const trained = skill ? (sheet?.skills as Record<string, { proficient?: unknown; expertise?: unknown } | undefined> | undefined)?.[skill] : undefined;
      const reliable = sheet !== null && hasFeature(readFeatures(sheet), 'Reliable Talent') && (trained?.proficient === true || trained?.expertise === true);
      // Guidance: 1d4 on a check with the skill chosen as it was cast.
      const guided = checkWithSpells(spellEffectsOf(campaignId, token), skill);
      // Enhance Ability, Foresight, Enlarge and Hex: Advantage or Disadvantage on checks with an ability.
      const spelledCheck = checkModeWithSpells(spellEffectsOf(campaignId, token), used);
      const checkRequest = { name: token.name, label, bonus: bonus + guided.bonus, dc, mode, conditions: state, ability: used, lucky: hasLuck(sheet), reliable, ...(guided.note ? { note: guided.note } : {}), ...(athlete || built || spelledCheck.length > 0 ? { extraReasons: [...(athlete ? ['Advantage: Remarkable Athlete'] : []), ...(built ? ['Advantage: Powerful Build'] : []), ...spelledCheck] } : {}) };
      let result = resolveCheck(checkRequest);
      // Heroic Inspiration: a character that failed the check while it has it is asked; one d20 is rolled again and the new roll stands.
      if (
        result.success === false &&
        dc !== undefined &&
        (used !== 'str' || (indomitableMight(sheet, result.total) ?? 0) < dc) &&
        (await offerHeroicInspiration(io, campaignId, token, sheet, `${token.name} fails the ${label} check (${result.total} vs DC ${dc}).`))
      ) {
        result = resolveCheck({ ...checkRequest, rerolled: { roll: result.roll, label: HEROIC_INSPIRATION } });
        await setHeroicInspiration(campaignId, token.characterId, false);
      }
      if (primal) result = { ...result, reasons: [...result.reasons, 'Primal Knowledge: made with Strength'] };
      // Indomitable Might: a Strength check's total is never less than the Strength score.
      const mighty = used === 'str' ? indomitableMight(sheet, result.total) : null;
      if (mighty !== null) {
        const success = dc === undefined ? null : mighty >= dc;
        result = {
          ...result,
          total: mighty,
          success,
          summary: `${token.name} ${label} check: ${success === null ? `${mighty}` : `${mighty} vs DC ${dc}: ${success ? 'success' : 'failure'}`} (Indomitable Might, rolled ${result.total})`,
        };
      }
      // What answers a failed D20 Test: Tactical Mind, Bardic Inspiration, Stroke of Luck and Peerless Skill, each at most
      // once on the roll. They are asked again once Cutting Words turns the success into a failure; Heroic Inspiration,
      // a reroll made as the roll is, is not.
      const failed = (check: typeof result) => `${token.name} fails the ${label} check (${check.total} vs DC ${dc}).`;
      let tacticalTaken = false;
      let inspirationTaken = false;
      let luckTaken = false;
      let peerlessTaken = false;
      const answerFailure = async (from: typeof result): Promise<typeof result> => {
        let check = from;
        if (check.success !== false || dc === undefined) return check;
        // Tactical Mind: a Fighter that failed the check, with a use of Second Wind left, is asked; it adds 1d10,
        // and the use is spent only if that turns the check into a success.
        const secondWind = sheet ? resourcesOf(sheet).find((entry) => entry.name === 'Second Wind') : undefined;
        if (!tacticalTaken && sheet && hasFeature(readFeatures(sheet), 'Tactical Mind') && secondWind && secondWind.used < secondWind.max) {
          const choice = await askReaction(io, campaignId, { token, text: failed(check), options: ['Tactical Mind'] });
          if (choice === 'Tactical Mind') {
            tacticalTaken = true;
            check = withTacticalMind(check, dc, rollDie(10));
          }
        }
        // Bardic Inspiration: a creature that failed the check while it holds the die is asked; the die is added.
        if (!inspirationTaken && check.success === false) {
          const added = await offerInspiration(io, campaignId, map.id, token, failed(check));
          if (added !== null) {
            inspirationTaken = true;
            check = withInspiration(check, dc, added);
          }
        }
        // Stroke of Luck: a Rogue that still fails, with its use left, is asked; the d20 becomes a 20.
        if (!luckTaken && check.success === false && (await offerStrokeOfLuck(io, campaignId, token, sheet, failed(check)))) {
          luckTaken = true;
          check = withStrokeOfLuck(check, dc);
          await spendSheetUse(campaignId, token, 'Stroke of Luck');
        }
        // Peerless Skill: a Lore Bard that failed the check is asked; its own die is added, and the use is spent only on a success.
        if (!peerlessTaken && check.success === false && canUsePeerlessSkill(sheet)) {
          const choice = await askReaction(io, campaignId, { token, text: failed(check), options: ['Peerless Skill'] });
          if (choice === 'Peerless Skill') {
            peerlessTaken = true;
            check = withPeerlessSkill(check, dc, rollDie(bardicSides(sheet)));
          }
        }
        return check;
      };
      result = await answerFailure(result);
      // Cutting Words: a Lore Bard that sees the creature within 60 feet is asked once the check succeeds; the die comes off it.
      if (result.success === true && dc !== undefined) {
        const cut = await offerCuttingWords(io, campaignId, map, readTokens(map.tokens), token, `${token.name} succeeds on the ${label} check (${result.total} vs DC ${dc}).`, ['Cutting Words']);
        if (cut) {
          result = withCuttingWords(result, dc, cut.rolled, cut.bard.name);
          await spendSheetUse(campaignId, cut.bard, 'Bardic Inspiration');
          await spendReaction(io, campaignId, cut.bard.id);
          // The check now fails: what answers a failed D20 Test is asked again. Cutting Words is not asked a second time
          // on this roll, even if that turns it back into a success: the Bards were asked once, and one used it.
          result = await answerFailure(result);
        }
      }
      // Tactical Mind and Peerless Skill spend their use on a success only: not when Cutting Words turned it back into a failure.
      if (result.success === true && result.tacticalMind?.success === true) await spendSheetUse(campaignId, token, 'Second Wind');
      if (peerlessTaken && result.success === true) await spendSheetUse(campaignId, token, 'Bardic Inspiration');
      // Dark One's Own Luck: once the roll is seen, a Fiend Patron Warlock with a use left is asked whether to add 1d10.
      // With no DC the table reads the total, so it is asked each time.
      if (sheet && result.success !== true && hasOwnLuckLeft(sheet)) {
        const choice = await askReaction(io, campaignId, {
          token,
          text: dc !== undefined ? `${token.name} fails the ${label} check (${result.total} vs DC ${dc}).` : `${token.name} rolls ${result.total} on the ${label} check.`,
          options: [DARK_ONES_OWN_LUCK],
        });
        if (choice === DARK_ONES_OWN_LUCK) {
          const added = rollDie(DARK_ONES_OWN_LUCK_SIDES);
          result = dc !== undefined ? withInspiration(result, dc, added, DARK_ONES_OWN_LUCK) : withAddedDie(result, added, DARK_ONES_OWN_LUCK);
          await spendSheetUse(campaignId, token, DARK_ONES_OWN_LUCK);
        }
      }

      // Boon of Fate: 2d4 onto a failure, or off a success.
      if (dc !== undefined && result.success !== null) {
        const fate = await offerFate(io, campaignId, map, readTokens(map.tokens), token, `${token.name} ${result.success ? 'succeeds on' : 'fails'} the ${label} check (${result.total} vs DC ${dc}).`, result.success);
        if (fate) result = fate.added > 0 ? withInspiration(result, dc, fate.added, fateLabel(fate)) : withFatePenalty(result, dc, -fate.added, fateLabel(fate));
      }

      const hidden = hide === true && result.success === true;
      if (hidden) await giveCondition(io, campaignId, map.id, tokenId, 'Invisible');
      if ((hide || fastHands) && bonusAction) {
        spendBonusAction(campaignId, tokenId);
        await resendInitiativeState(io, campaignId);
      } else if (hide && getCombatState(campaignId).currentTokenId === tokenId && getCombatState(campaignId).turn?.hasted === 'hide') {
        useHaste(campaignId);
        await resendInitiativeState(io, campaignId);
      } else if (hide) await spendAction(io, campaignId, tokenId, 'Hide');
      if (patient) await spendAction(io, campaignId, tokenId, 'Help');
      const stable = patient !== null && result.success === true && (await stabilize(io, campaignId, patient.characterId!));
      // Hiding well enough to be Invisible sets what a search for the creature must beat.
      const summary = hidden
        ? `${result.summary}; hidden (Invisible) until found with a Wisdom (Perception) check of DC ${result.total}`
        : patient
          ? `First aid for ${patient.name}: ${result.summary}${stable ? `; ${patient.name} is Stable` : ''}`
          : result.summary;

      await logRoll(io, socket, campaignId, loggedD20(result.roll), token.name, summary, hiddenFromPlayers(token) || (patient !== null && hiddenFromPlayers(patient)));
      if (patient) commitUndo(campaignId, undo, summary);

      ack?.({ ok: true, summary, total: result.total, success: result.success, reasons: result.reasons, hidden });
      logger.debug('combat.check', { campaignId, tokenId, skill, ability, total: result.total });
    } catch (error) {
      logger.error('combat.check failed', { err: error });
      refuseRequest(socket, ack, 'Failed to resolve the check');
    }
  });

  /**
   * COMBAT.REST — A D&D 5e character of the campaign rests. While a fight is on, a player's `short` and `shortFinish` are refused; the DM's are not. `short` spends one Hit Point Die: the server rolls it, adds the Constitution modifier, restores that many Hit Points (at least 1) and records the roll in the dice log; the character's player or the DM. `long` gives back all Hit Points, Hit Point Dice and spell slots, ends Temporary Hit Points, takes off one level of Exhaustion and clears death saves; the DM only. A dead character (three failed death saves) is refused it with `dead: true` in the answer, unless `raiseDead: true` is sent. A character at 0 Hit Points starts no rest: `short`, `shortFinish` and `long` are refused, to the DM with `atZero: true` in the answer, and the DM's `evenAtZero: true` gives it all the same. A Ranger with Tireless loses one level of Exhaustion as a Short Rest ends (`shortFinish`). `shortFinish` ends a Short Rest and gives back what features it restores, with `recover` for a Wizard's Arcane Recovery and `restore` for a Sorcerer's Sorcerous Restoration. A Warlock's Pact Magic slots come back with `shortFinish`. `magicalCunning` is a Warlock's 1-minute rite: half its Pact Magic slots, rounded up (all at level 20), once until a Long Rest; the character's player outside combat, or the DM. A Human (Resourceful) gains Heroic Inspiration as a Long Rest ends. A `long` rest with `tokenId` instead of `characterId` is a stat-block creature's (a token with no character sheet on the current map), and with `allTokens: true` every such token's on that map but the dead: Hit Points back to the maximum, Temporary Hit Points ended, the uses a day in `metadata.dailyUses` given back and its Recharge and Legendary marks cleared; the DM only, undone with `combat.undo`.
   */
  socket.on('combat.rest', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.rest', ack)) return;
      const parsed = CombatRestSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { characterId: named, tokenId, allTokens, kind, recover, restore, raiseDead, evenAtZero } = parsed.data;
      const isDM = socket.role === 'DM';
      if (kind === 'long' && !isDM) return refuseRequest(socket, ack, 'A Long Rest is the DM’s to give');
      if (!isDM && (kind === 'short' || kind === 'shortFinish') && getCombatState(campaignId).active) {
        return refuseRequest(socket, ack, 'A Short Rest takes an hour, not one for the middle of a fight. The DM can give one');
      }
      // A stat-block creature's token, or all of them on the map on screen.
      if (tokenId || allTokens) {
        const map = await currentMap(campaignId);
        if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
        const done = await longRestTokens(io, campaignId, map.id, tokenId ?? null);
        if ('refusal' in done) return refuseRequest(socket, ack, done.refusal);
        ack?.({ ok: true, summary: done.summary });
        return;
      }
      const characterId = named!;

      // Rolled and written under the row lock, so two dice spent at once are two dice.
      const rested = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId } });
        if (!fresh || fresh.gameSystem !== DND || (!isDM && fresh.userId !== socket.userId)) {
          return { refusal: 'That is not a D&D 5e character you can rest' };
        }
        const sheet = (fresh.data ?? {}) as Record<string, unknown>;
        // "To start a Short Rest [a Long Rest], you must have at least 1 Hit Point." The DM may overrule; the dead have their own question.
        const down = extractCharacterHp(DND, sheet);
        if (kind !== 'magicalCunning' && down && down.current <= 0 && !(isDM && (evenAtZero || raiseDead)) && !(kind === 'long' && down.down === 'dead')) {
          return { refusal: `${fresh.name} is at 0 Hit Points, and a rest cannot be started with less than 1`, atZero: true };
        }
        // Magical Cunning: a 1-minute rite that gives a Warlock Pact Magic slots back, once until a Long Rest.
        if (kind === 'magicalCunning') {
          if (!isDM && getCombatState(campaignId).active) return { refusal: 'Magical Cunning is a 1-minute rite, not one for the middle of a fight' };
          const rite = magicalCunning(sheet);
          if (!rite.ok) return { refusal: `${fresh.name}: ${rite.reason}` };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(rite.sheet) } });
          return { updated, hp: null, die: null, summary: `${fresh.name} performs the rite of ${rite.summary}` };
        }
        if (kind === 'shortFinish') {
          // A Warlock's Pact Magic slots come back with the rest.
          const pactBack = restorePactSlots(sheet);
          const back = restoreResources(pactBack.sheet, 'short');
          back.regained.unshift(...pactBack.regained);
          // Arcane Recovery or Natural Recovery, chosen as the rest ends.
          const recovered = recover ? shortRestRecovery(back.sheet, recover) : null;
          if (recovered && !recovered.ok) return { refusal: `${fresh.name}: ${recovered.reason}` };
          // Sorcerous Restoration, chosen as the rest ends.
          const restored = restore ? sorcerousRestoration(recovered?.ok ? recovered.sheet : back.sheet) : null;
          if (restored && !restored.ok) return { refusal: `${fresh.name}: ${restored.reason}` };
          // Tireless: a Ranger's Short Rest takes one level off its Exhaustion.
          const tireless = tirelessShortRest(restored?.ok ? restored.sheet : recovered?.ok ? recovered.sheet : back.sheet);
          const after = tireless.sheet;
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(after) } });
          const gains = [...back.regained, ...(recovered?.ok ? [recovered.summary] : []), ...(restored?.ok ? [restored.summary] : []), ...tireless.regained];
          return { updated, hp: null, die: null, summary: `${fresh.name} finishes a Short Rest: ${gains.length > 0 ? gains.join(', ') : 'no feature to regain'}` };
        }
        if (kind === 'long') {
          const dead = extractCharacterHp(DND, sheet)?.down === 'dead';
          if (dead && !raiseDead) return { refusal: `${fresh.name} is dead, and a Long Rest does not raise the dead`, dead };
          const long = longRest(sheet);
          const restored = restoreResources(long.sheet, 'long');
          // Resourceful: a Human gains Heroic Inspiration as a Long Rest ends.
          const resourceful = resourcefulLongRest(restored.sheet);
          const features = { sheet: resourceful.sheet, regained: [...restored.regained, ...resourceful.regained] };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(features.sheet) } });
          long.regained.push(...features.regained);
          const gains = long.regained.length > 0 ? long.regained.join(', ') : 'nothing to regain';
          return { updated, hp: long.hp, die: null, summary: `${fresh.name} finishes a Long Rest: ${gains}` };
        }
        const spent = spendHitDie(sheet);
        if (!spent.ok) return { refusal: `${fresh.name}: ${spent.reason}` };
        const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(spent.sheet) } });
        const sign = spent.modifier < 0 ? '-' : '+';
        return {
          updated,
          hp: spent.hp,
          die: spent,
          summary: `${fresh.name} spends a Hit Point Die (d${spent.sides}${sign}${Math.abs(spent.modifier)}): regains ${spent.regained} Hit Points, ${spent.left} ${spent.left === 1 ? 'die' : 'dice'} left`,
        };
      });
      if ('refusal' in rested) {
        // `dead` and `atZero` let the page ask the DM whether to give the rest all the same.
        if (rested.dead && ack) return void ack({ ok: false, error: rested.refusal!, dead: true });
        if (rested.atZero && isDM && ack) return void ack({ ok: false, error: rested.refusal!, atZero: true });
        return refuseRequest(socket, ack, rested.refusal!);
      }

      const { updated, hp, die } = rested;
      let { summary } = rested;
      await bestEffort('sheet after a rest', () =>
        emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
      );
      if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp: { current: hp.current, max: hp.maximum, temp: hp.temporary } });
      // Mage Armor, Barkskin and Aid on the character's token on the map on screen end with a Long Rest; Aid's Hit Points go with it.
      if (kind === 'long') {
        const map = await currentMap(campaignId);
        const own = map ? readTokens(map.tokens).filter((t) => t.characterId === characterId && (lastingSpellsOf(t.metadata).length > 0 || runningOf(t.metadata).length > 0)) : [];
        for (const token of own) {
          const lasting = lastingSpellsOf(token.metadata);
          const kept = new Set<string>();
          const ended: string[] = [];
          await changeTokens(io, campaignId, map!.id, (list) => {
            const after = afterLongRest(list, new Set([token.id]));
            for (const entry of lastingSpellsOf(after.list.find((t) => t.id === token.id)?.metadata)) kept.add(entry.spell);
            ended.push(...after.ended);
            return after.list;
          });
          await raiseHitPoints(io, campaignId, map!.id, token, -(lasting.find((entry) => entry.spell === 'Aid' && !kept.has('Aid'))?.amount ?? 0));
          const over = [...new Set([...lasting.map((entry) => entry.spell).filter((spell) => !kept.has(spell)), ...ended])];
          if (over.length > 0) summary += `; ${over.join(', ')} ended`;
        }
      }
      if (die) {
        const sign = die.modifier < 0 ? '-' : '+';
        const expression = `1d${die.sides}${sign}${Math.abs(die.modifier)}`;
        const total = die.rolled + die.modifier;
        await logRoll(
          io,
          socket,
          campaignId,
          {
            expression,
            total,
            breakdown: {
              expression,
              rolls: [
                { type: 'dice' as const, notation: `1d${die.sides}`, count: 1, sides: die.sides, results: [die.rolled], kept: [die.rolled], total: die.rolled },
                { type: 'modifier' as const, value: die.modifier },
              ],
              total,
              formula: `[${die.rolled}] ${sign} ${Math.abs(die.modifier)} = ${total}`,
            },
          },
          updated.name,
          summary,
          false
        );
      }

      ack?.({ ok: true, summary });
      logger.debug('combat.rest', { campaignId, characterId, kind });
    } catch (error) {
      logger.error('combat.rest failed', { err: error });
      refuseRequest(socket, ack, 'Failed to resolve the rest');
    }
  });

  /**
   * COMBAT.FEATURE — A token's D&D 5e character uses a class feature with a number of uses, an Orc `Adrenaline Rush` (a Bonus Action: a Dash and Temporary Hit Points equal to the Proficiency Bonus), or any creature under it `Haste`'s additional action (`as`: `Attack`, for one attack only, `Dash`, `Disengage`, `Hide` or `Utilize`): `Second Wind` (a Bonus Action: the server rolls 1d10 + the character's level, restores those Hit Points and logs the roll), `Wholeness of Body` (a Bonus Action of a Monk whose sheet lists it: the Martial Arts die + Wisdom modifier Hit Points, at least 1, Wisdom-modifier uses until a Long Rest) or `Action Surge` (one more action this turn, once a turn: the turn's action is given back). `Bardic Inspiration` (a Bonus Action) takes the `targetId` of another creature within 60 feet: the die is kept on its token for an hour, and its controller is asked after a failed attack roll, save or check whether to add it. `Font of Inspiration` (a Bard of level 5 or more, no action) takes the `slotLevel` of a spell slot to expend and gives back one expended use of Bardic Inspiration. Also `Channel Divinity`, `Favored Enemy` (Hunter's Mark without a slot) and `Focus Points` or `Sorcery Points` (`amount` points at once): the server counts the use and the table applies what it does. `Wild Shape` (a Bonus Action) takes the `form` of a Beast the Druid's level allows: the form is kept on the token, the character gains Temporary Hit Points equal to its Druid level, and the Beast's actions, Armor Class and physical scores become its own until `End Wild Shape`. `Lay on Hands` (a Bonus Action) takes a `targetId` within 5 feet, the paladin itself when left out, and restores `amount` Hit Points from the pool, no more than the creature is missing, or with `cure: 'Poisoned'` spends 5 points to end that condition; with Restoring Touch `cure` may also be `Blinded`, `Charmed`, `Deafened`, `Frightened`, `Paralyzed` or `Stunned`, or a list of several at 5 points each, and an `amount` given with `cure` is restored as well. `Steady Aim` (a Rogue of level 3, a Bonus Action on its own turn, only if it has not moved this turn) gives Advantage on its next attack roll this turn and sets its Speed to 0 until the turn ends (`turn.steadyAim`). `Tireless` (a Ranger's Magic action) gives Temporary Hit Points of 1d8 + Wisdom modifier, at least 1, and `Nature's Veil` (a Bonus Action) the Invisible condition until the end of the Ranger's next turn; each has as many uses as the Wisdom modifier, at least one, until a Long Rest. `Font of Magic` takes `create` (a spell slot of level 1 to 5 made from Sorcery Points, a Bonus Action) or `convert` (a spell slot expended for Sorcery Points equal to its level, no action). `Innate Sorcery` (a Bonus Action, during a fight) lasts ten of the Sorcerer's turns: +1 to the save DC of its spells and Advantage on its spell attack rolls; with no use left a Sorcerer of level 7 spends 2 Sorcery Points. The use comes off the sheet's `featureUses`. On the character's own turn in combat, the Bonus Action must still be there for a feature that spends it. `Extend Rage` (a Bonus Action on the Barbarian's own turn) keeps a Rage going to the end of its next turn, and `Persistent Rage` gives back every use of Rage, once until a Long Rest. Entering a `Rage` with Persistent Rage keeps it for 10 minutes, and with Mindless Rage ends the Charmed and Frightened conditions on the token. The DM, or the player who controls the token. `Wild Resurgence` (Druid 5, no action) with a `slotLevel` expends that spell slot for a use of Wild Shape when none is left, once on each of the Druid's turns; without one it expends a use of Wild Shape for a level 1 spell slot, once until a Long Rest. `Wild Companion` (Druid 2, a Magic action) spends a use of Wild Shape, or the slot of `slotLevel`, to cast Find Familiar; the familiar is the table's. `Fiendish Vigor` (a Warlock whose sheet lists it) is False Life without a slot, a Magic action: 12 Temporary Hit Points. `Heroic Inspiration` (the DM only) gives the token's character Heroic Inspiration, kept as `inspiration` on its sheet; `Spend Heroic Inspiration` (the DM or its player) expends it for a reroll the server does not make. Neither is an action.
   */
  socket.on('combat.feature', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.feature', ack)) return;
      const parsed = CombatFeatureSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId, feature, amount, targetId, cure, as, focus, form, slotLevel, create, convert } = parsed.data;
      if ((targetId !== undefined && feature !== 'Lay on Hands' && feature !== 'Bardic Inspiration') || (cure !== undefined && feature !== 'Lay on Hands')) {
        return refuseRequest(socket, ack, 'Only Lay on Hands and Bardic Inspiration take a target');
      }
      if (slotLevel !== undefined && feature !== 'Wild Resurgence' && feature !== 'Wild Companion' && feature !== 'Font of Inspiration') {
        return refuseRequest(socket, ack, 'Only Wild Resurgence, Wild Companion and Font of Inspiration take a spell slot');
      }
      if (amount !== undefined && amount > 1 && !POINT_RESOURCES.includes(feature as ResourceName)) {
        return refuseRequest(socket, ack, `${feature} is spent one use at a time`);
      }

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      // Haste's additional action is any creature's, a monster's too.
      if (feature === 'Haste') {
        const hasted = await takeHasteAction(io, campaignId, map, token, as);
        return 'refusal' in hasted ? refuseRequest(socket, ack, hasted.refusal) : void ack?.({ ok: true, summary: hasted.summary, left: 0 });
      }
      const characterId = token.characterId;
      const ownSheet = characterId ? await sheetOf(token, campaignId) : null;
      if (!characterId || !ownSheet) return refuseRequest(socket, ack, `${token.name} has no D&D character sheet`);

      // Heroic Inspiration: the DM gives it; the DM or the character's player expends it for a reroll the server does not make.
      if (feature === HEROIC_INSPIRATION || feature === 'Spend Heroic Inspiration') {
        const give = feature === HEROIC_INSPIRATION;
        if (give && socket.role !== 'DM') return refuseRequest(socket, ack, 'Heroic Inspiration is the DM’s to give');
        if (give === hasHeroicInspiration(ownSheet)) {
          return refuseRequest(socket, ack, give ? `${token.name} already has Heroic Inspiration` : `${token.name} has no Heroic Inspiration`);
        }
        const undo = await prepareUndo(campaignId, map.id, [characterId]);
        await setHeroicInspiration(campaignId, characterId, give);
        const summary = give ? `${token.name} gains Heroic Inspiration` : `${token.name} expends its Heroic Inspiration`;
        commitUndo(campaignId, undo, summary);
        ack?.({ ok: true, summary, left: give ? 1 : 0 });
        return;
      }
      const combat = getCombatState(campaignId);
      const ownTurn = someoneActing(combat) && combat.currentTokenId === tokenId && combat.turn !== null;
      // Wild Shape: a Bonus Action that takes a Beast's form, with Temporary Hit Points; or leaves it.
      if (feature === 'Wild Shape' || feature === 'End Wild Shape') {
        if (ownTurn && combat.turn!.bonusAction) return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
        const shaped = wildShapeOf(token);
        if (feature === 'End Wild Shape') {
          if (!shaped) return refuseRequest(socket, ack, `${token.name} is in no Wild Shape form`);
          if ((token.metadata as Record<string, unknown> | undefined)?.polymorph) return refuseRequest(socket, ack, `${token.name} is in a form a spell gave it, which its caster ends`);
          await setWildShape(io, campaignId, map, tokenId, null);
          if (ownTurn) spendBonusAction(campaignId, tokenId);
          await resendInitiativeState(io, campaignId);
          const summary = `${token.name} leaves the form of the ${shaped.name}`;
          ack?.({ ok: true, summary, left: 0 });
          return;
        }
        const uses = resourcesOf(ownSheet).find((entry) => entry.name === 'Wild Shape');
        if (!uses) return refuseRequest(socket, ack, `${token.name}: The sheet has no Wild Shape`);
        if (!form) return refuseRequest(socket, ack, 'Name the Beast whose form to take');
        const chosen = wildShapeForms(ownSheet).find((name) => name.toLowerCase() === form.toLowerCase());
        if (!chosen) return refuseRequest(socket, ack, `${token.name} cannot take the form of ${form}`);
        if (uses.used >= uses.max) return refuseRequest(socket, ack, 'No uses of Wild Shape left until a rest');
        await spendSheetUse(campaignId, token, 'Wild Shape');
        await setWildShape(io, campaignId, map, tokenId, chosen);
        const temporary = await giveTemporaryHitPoints(io, campaignId, characterId, wildShapeTemporaryHitPoints(ownSheet));
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        await resendInitiativeState(io, campaignId);
        const left = uses.max - uses.used - 1;
        const summary = `${token.name} takes the form of the ${chosen}${temporary > 0 ? ` (${temporary} Temporary Hit Points)` : ''}, ${left} ${left === 1 ? 'use' : 'uses'} of Wild Shape left`;
        ack?.({ ok: true, summary, left });
        return;
      }
      // Wild Resurgence (no action): a spell slot for a use of Wild Shape, once on each of the Druid's turns with none
      // left; or a use for a level 1 slot, once until a Long Rest. Wild Companion: Find Familiar as a Magic action.
      if (feature === 'Wild Resurgence' || feature === 'Wild Companion') {
        const forUse = feature === 'Wild Resurgence' && slotLevel !== undefined;
        if (forUse && combat.active && !ownTurn) return refuseRequest(socket, ack, 'Wild Resurgence gives a use of Wild Shape on the Druid’s own turn');
        if (forUse && usedThisTurn(resurgences, campaignId, tokenId)) {
          return refuseRequest(socket, ack, `${token.name} has expended a spell slot with Wild Resurgence this turn`);
        }
        if (feature === 'Wild Companion' && ownTurn && combat.turn!.action && socket.role !== 'DM') {
          return refuseRequest(socket, ack, `${token.name} has taken its action this turn`);
        }
        // Wild Companion casts Find Familiar with its slot; Wild Resurgence's casts nothing.
        const secondSlot = feature === 'Wild Companion' ? secondSlotRefusal(socket, campaignId, token, slotLevel ?? null) : null;
        if (secondSlot) return refuseRequest(socket, ack, secondSlot);
        const undo = await prepareUndo(campaignId, map.id, [characterId]);
        const changed = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
          const fresh = await tx.character.findUnique({ where: { id: characterId } });
          if (!fresh) return { refusal: 'has no D&D character sheet' };
          const sheet = (fresh.data ?? {}) as Record<string, unknown>;
          const change = feature === 'Wild Resurgence' ? wildResurgence(sheet, slotLevel) : wildCompanion(sheet, slotLevel);
          if (!change.ok) return { refusal: change.reason };
          const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(change.sheet) } });
          return { updated, summary: change.summary };
        });
        if ('refusal' in changed) return refuseRequest(socket, ack, `${token.name}: ${changed.refusal}`);
        await bestEffort('sheet after a Druid feature', () =>
          emitCharacterUpdated(campaignId, changed.updated, { characterId, userId: changed.updated.userId, tokensChanged: false })
        );
        if (forUse) useThisTurn(resurgences, campaignId, tokenId);
        if (feature === 'Wild Companion' && slotLevel !== undefined) noteSlotCast(campaignId, tokenId);
        if (feature === 'Wild Companion') await spendAction(io, campaignId, tokenId, 'Magic');
        const shape = resourcesOf(changed.updated.data as Record<string, unknown>).find((entry) => entry.name === 'Wild Shape');
        const summary = `${token.name}: ${changed.summary}${feature === 'Wild Companion' ? '; the familiar is placed by casting Find Familiar, or by the DM' : ''}`;
        await resendInitiativeState(io, campaignId);
        commitUndo(campaignId, undo, summary);
        ack?.({ ok: true, summary, left: shape ? shape.max - shape.used : 0 });
        return;
      }
      if (feature === 'Font of Magic' || feature === 'Innate Sorcery') {
        const sorcery = await useSorcery(io, campaignId, map.id, token, characterId, { feature, create, convert }, ownTurn);
        if ('refusal' in sorcery) return refuseRequest(socket, ack, sorcery.refusal);
        ack?.({ ok: true, summary: sorcery.summary, left: sorcery.left });
        return;
      }
      // Fiendish Vigor: False Life on itself without a slot, its dice at their highest; a Magic action.
      if (feature === 'Fiendish Vigor') {
        if (!warlockHas(ownSheet, 'Fiendish Vigor')) return refuseRequest(socket, ack, `${token.name} has no Fiendish Vigor`);
        if (ownTurn && combat.turn!.action && socket.role !== 'DM') return refuseRequest(socket, ack, `${token.name} has taken its action this turn`);
        const undo = await prepareUndo(campaignId, map.id, [characterId]);
        const temporary = await giveTemporaryHitPoints(io, campaignId, characterId, FIENDISH_VIGOR_TEMPORARY_HIT_POINTS);
        await spendAction(io, campaignId, tokenId, 'Magic');
        const summary = `${token.name} casts False Life with Fiendish Vigor: ${temporary} Temporary Hit Points`;
        commitUndo(campaignId, undo, summary);
        ack?.({ ok: true, summary, left: 0 });
        return;
      }
      if (feature === 'End Rage') {
        if (!isRaging(campaignId, tokenId)) return refuseRequest(socket, ack, `${token.name} is not raging`);
        const now = getCombatState(campaignId);
        now.marks = now.marks.filter((mark) => !(mark.kind === 'rage' && mark.attackerId === tokenId));
        setCombatState(campaignId, now);
        await resendInitiativeState(io, campaignId);
        const summary = `${token.name}'s Rage ends`;
        ack?.({ ok: true, summary, left: 0 });
        return;
      }
      // A Bonus Action extends a Rage to the end of the Barbarian's next turn.
      if (feature === 'Extend Rage') {
        if (!isRaging(campaignId, tokenId)) return refuseRequest(socket, ack, `${token.name} is not raging`);
        if (!ownTurn) return refuseRequest(socket, ack, 'A Rage is extended with a Bonus Action on the Barbarian’s own turn');
        if (combat.turn!.bonusAction) return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
        keepRaging(campaignId, tokenId);
        spendBonusAction(campaignId, tokenId);
        await resendInitiativeState(io, campaignId);
        const summary = `${token.name} extends its Rage to the end of its next turn`;
        ack?.({ ok: true, summary, left: 0 });
        return;
      }
      if (feature === 'Persistent Rage') {
        const rages = resourcesOf(ownSheet).find((entry) => entry.name === 'Rage');
        if (!rages || rages.used === 0) return refuseRequest(socket, ack, `${token.name} has every use of Rage`);
      }
      // Font of Inspiration: a spell slot expended, no action, for one expended use of Bardic Inspiration.
      if (feature === 'Font of Inspiration') {
        const regained = withInspirationRegained(ownSheet);
        if (!regained.ok) return refuseRequest(socket, ack, `${token.name}: ${regained.reason}`);
        if (slotLevel === undefined) return refuseRequest(socket, ack, 'Font of Inspiration needs the level of the spell slot to expend');
        if (!slotsLeft(ownSheet as SheetSpellcasting)[slotLevel]) return refuseRequest(socket, ack, `No level ${slotLevel} spell slot left`);
        const undo = await prepareUndo(campaignId, map.id, [characterId]);
        // The slot and the use change together, on the sheet as it is under the lock.
        const updated = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
          const fresh = await tx.character.findUnique({ where: { id: characterId } });
          const spent = fresh ? withSlotSpent((fresh.data ?? {}) as SheetSpellcasting, slotLevel) : null;
          const back = spent ? withInspirationRegained(spent as Record<string, unknown>) : null;
          return back?.ok ? { row: await tx.character.update({ where: { id: characterId }, data: { data: toJson(back.sheet) } }), left: back.left } : null;
        });
        if (!updated) return refuseRequest(socket, ack, `${token.name} has no level ${slotLevel} spell slot or no expended use of Bardic Inspiration left`);
        await bestEffort('sheet after Font of Inspiration', () =>
          emitCharacterUpdated(campaignId, updated.row, { characterId, userId: updated.row.userId, tokensChanged: false })
        );
        const summary = `${token.name} expends a level ${slotLevel} spell slot with Font of Inspiration: one use of Bardic Inspiration regained (${updated.left} ${updated.left === 1 ? 'use' : 'uses'} left)`;
        await resendInitiativeState(io, campaignId);
        commitUndo(campaignId, undo, summary);
        ack?.({ ok: true, summary, left: updated.left });
        return;
      }
      if (feature === 'Rage') {
        if (!combat.active) return refuseRequest(socket, ack, 'A Rage is kept during combat');
        if (isRaging(campaignId, tokenId)) return refuseRequest(socket, ack, `${token.name} is already raging`);
      }
      // Steady Aim (Rogue 3): a Bonus Action on a turn it has not moved; Advantage on its next attack roll, Speed 0.
      if (feature === 'Steady Aim') {
        if (!hasSteadyAim(ownSheet)) return refuseRequest(socket, ack, `${token.name} has no Steady Aim`);
        if (!ownTurn || !combat.turn) return refuseRequest(socket, ack, 'Steady Aim is a Bonus Action on the creature’s own turn');
        if (combat.turn.bonusAction) return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
        const refusal = steadyAimRefusal(combat.turn);
        if (refusal) return refuseRequest(socket, ack, refusal);
        combat.turn = { ...combat.turn, bonusAction: true, steadyAim: 'ready' };
        setCombatState(campaignId, combat);
        await resendInitiativeState(io, campaignId);
        const summary = `${token.name} uses Steady Aim: Advantage on its next attack roll this turn, and its Speed is 0 until the turn ends`;
        ack?.({ ok: true, summary, left: 0 });
        return;
      }
      const bonusAction =
        feature === 'Second Wind' || feature === 'Rage' || feature === 'Bardic Inspiration' || feature === 'Lay on Hands' || feature === 'Wholeness of Body' || feature === "Nature's Veil" ||
        feature === 'Cunning Action' || feature === 'Flurry of Blows' || feature === 'Patient Defense' || feature === 'Step of the Wind' || feature === 'Adrenaline Rush';
      // Fleet Step: Step of the Wind right after another Bonus Action.
      const fleet = feature === 'Step of the Wind' && hasFeature(readFeatures(ownSheet), 'Fleet Step') && !featureUsed(campaignId, tokenId, feature);
      if (bonusAction && ownTurn && combat.turn!.bonusAction && !fleet) {
        return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
      }
      if (feature === 'Cunning Action' || feature === 'Flurry of Blows' || feature === 'Patient Defense' || feature === 'Step of the Wind' || feature === 'Adrenaline Rush') {
        const before = await prepareUndo(campaignId, map.id, [characterId]);
        const taken = await takeTurnFeature(io, campaignId, token, characterId, feature, { ...(as === 'Dash' || as === 'Disengage' ? { as } : {}), focus }, ownTurn);
        if ('refusal' in taken) return refuseRequest(socket, ack, taken.refusal);
        if (feature === 'Step of the Wind') useFeatureThisTurn(campaignId, tokenId, feature);
        commitUndo(campaignId, before, taken.summary);
        ack?.({ ok: true, summary: taken.summary, left: taken.left });
        return;
      }
      if (feature === 'Lay on Hands') {
        const touched = await layOnHands(io, socket, campaignId, map, token, targetId ?? tokenId, amount, cure === undefined ? [] : [...new Set(typeof cure === 'string' ? [cure] : cure)]);
        if ('refusal' in touched) return refuseRequest(socket, ack, touched.refusal);
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        await resendInitiativeState(io, campaignId);
        ack?.({ ok: true, summary: touched.summary, left: touched.left });
        return;
      }
      if (feature === 'Action Surge') {
        if (!ownTurn) return refuseRequest(socket, ack, 'Action Surge is used on the character’s own turn');
        const surged = actionSurges.get(campaignId);
        if (surged && surged.tokenId === tokenId && surged.round === combat.round) {
          return refuseRequest(socket, ack, `${token.name} has used Action Surge this turn`);
        }
      }

      // Bardic Inspiration: another creature within 60 feet, which holds one die at a time.
      let inspired: Token | null = null;
      if (feature === 'Bardic Inspiration') {
        const picked = readTokens(map.tokens).find((t) => t.id === targetId);
        if (!targetId) return refuseRequest(socket, ack, 'Bardic Inspiration needs a creature to inspire');
        if (!picked || picked.layer !== token.layer || keptFrom(socket, picked, map)) {
          return refuseRequest(socket, ack, 'That creature is not on the map');
        }
        if (picked.id === tokenId) return refuseRequest(socket, ack, 'Bardic Inspiration goes to another creature');
        const board = {
          heights: readTileHeights(map.tileHeights),
          feetPerSquare: map.feetPerSquare,
          diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
        };
        if (distanceFeet(standing(token), standing(picked), board) > 60) return refuseRequest(socket, ack, `${picked.name} is more than 60 feet away`);
        if (inspirationOf(picked)) return refuseRequest(socket, ack, `${picked.name} already holds a Bardic Inspiration die`);
        inspired = picked;
      }

      const undo = await prepareUndo(campaignId, map.id, [characterId]);
      const used = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId } });
        if (!fresh) return { refusal: `${token.name} has no D&D character sheet` };
        const sheet = (fresh.data ?? {}) as Record<string, unknown>;
        const spent = spendResource(sheet, feature, amount ?? 1);
        if (!spent.ok) return { refusal: `${token.name}: ${spent.reason}` };
        let next = spent.sheet;
        let healed: { rolled: number; bonus: number; sides: number; hp: { current: number; max: number; temp: number } } | null = null;
        if (feature === 'Second Wind') {
          const rolled = rollDie(10);
          const bonus = secondWindBonus(sheet);
          const change = applyHpDelta(DND, next, rolled + bonus);
          if ('error' in change) return { refusal: `${token.name} tracks no Hit Points` };
          next = change.data as Record<string, unknown>;
          healed = { rolled, bonus, sides: 10, hp: change.hp };
        }
        // Wholeness of Body: the Martial Arts die + Wisdom modifier, at least 1 Hit Point.
        if (feature === 'Wholeness of Body') {
          const sides = martialArtsDie(sheet);
          const rolled = rollDie(sides);
          const total = wholenessOfBodyHealing(sheet, rolled);
          const change = applyHpDelta(DND, next, total);
          if ('error' in change) return { refusal: `${token.name} tracks no Hit Points` };
          next = change.data as Record<string, unknown>;
          healed = { rolled, bonus: total - rolled, sides, hp: change.hp };
        }
        // Persistent Rage: every use of Rage comes back, once until a Long Rest.
        if (feature === 'Persistent Rage') next = withRagesRegained(next);
        // Tireless: Temporary Hit Points of 1d8 plus the Wisdom modifier, at least 1; they do not add up.
        let tireless: { rolled: number; modifier: number; total: number } | null = null;
        if (feature === 'Tireless') {
          tireless = tirelessTemporaryHitPoints(sheet);
          const hp = (next.hp ?? {}) as { temporary?: unknown };
          next = { ...next, hp: { ...hp, temporary: Math.max(typeof hp.temporary === 'number' ? hp.temporary : 0, tireless.total) } };
        }
        const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(next) } });
        return { updated, healed, tireless, left: spent.left };
      });
      if ('refusal' in used) return refuseRequest(socket, ack, used.refusal!);

      const { updated, healed, tireless, left } = used;
      await bestEffort('sheet after a feature', () =>
        emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
      );
      const usesLeft = `${left} ${left === 1 ? 'use' : 'uses'} left`;
      let summary: string;
      if (healed) {
        io.to(campaignId).emit('character.hp.updated', { characterId, hp: healed.hp });
        summary = `${token.name} uses ${feature}: regains ${healed.rolled + healed.bonus} Hit Points (${usesLeft})`;
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        // Tactical Shift: Second Wind with a Bonus Action gives a move of half the Speed.
        if (feature === 'Second Wind' && hasFeature(readFeatures(ownSheet), 'Tactical Shift')) summary += giveHalfMove(campaignId, token, ownSheet, 'Tactical Shift', true).map((line) => `; ${line}`).join('');
        const expression = `1d${healed.sides}${healed.bonus < 0 ? '-' : '+'}${Math.abs(healed.bonus)}`;
        await logRoll(
          io,
          socket,
          campaignId,
          {
            expression,
            total: healed.rolled + healed.bonus,
            breakdown: {
              expression,
              rolls: [
                { type: 'dice' as const, notation: `1d${healed.sides}`, count: 1, sides: healed.sides, results: [healed.rolled], kept: [healed.rolled], total: healed.rolled },
                { type: 'modifier' as const, value: healed.bonus },
              ],
              total: healed.rolled + healed.bonus,
              formula: `[${healed.rolled}] ${healed.bonus < 0 ? '-' : '+'} ${Math.abs(healed.bonus)} = ${healed.rolled + healed.bonus}`,
            },
          },
          token.name,
          summary,
          hiddenFromPlayers(token),
          healPlay(map.id, null, [[tokenId, healed.rolled + healed.bonus]])
        );
      } else if (tireless) {
        // A Magic action: it is the turn's action when none is taken yet.
        const hp = extractCharacterHp(DND, updated.data as Record<string, unknown>);
        if (hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp });
        if (ownTurn) await spendAction(io, campaignId, tokenId, 'Magic');
        const sign = tireless.modifier < 0 ? '-' : '+';
        summary = `${token.name} uses Tireless: ${tireless.total} Temporary Hit Points (1d8${sign}${Math.abs(tireless.modifier)}: ${tireless.rolled}${hp && hp.temp > tireless.total ? `; it keeps the ${hp.temp} it had` : ''}) (${usesLeft})`;
      } else if (feature === "Nature's Veil") {
        // Invisible until the end of the Ranger's next turn: the mark takes the condition off then.
        await giveCondition(io, campaignId, map.id, tokenId, 'Invisible');
        const now = getCombatState(campaignId);
        if (now.active) {
          now.marks = [
            ...now.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === tokenId && mark.condition === 'Invisible')),
            { kind: 'condition', attackerId: tokenId, targetId: tokenId, condition: 'Invisible', ends: 'end', turnEndsLeft: ownTurn ? 2 : 1 },
          ];
          setCombatState(campaignId, now);
        }
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        summary = `${token.name} uses Nature's Veil: Invisible until the end of its next turn (${usesLeft})`;
      } else if (feature === 'Rage') {
        addMark(campaignId, { kind: 'rage', attackerId: tokenId, targetId: tokenId });
        const entered = updated.data as Record<string, unknown>;
        // Persistent Rage: it lasts 10 minutes without being extended.
        if (hasPersistentRage(entered)) {
          const now = getCombatState(campaignId);
          now.marks = now.marks.map((mark) => (mark.kind === 'rage' && mark.attackerId === tokenId ? { ...mark, turnEndsLeft: PERSISTENT_RAGE_TURNS } : mark));
          setCombatState(campaignId, now);
        }
        // Mindless Rage: the Charmed and Frightened conditions end as the Rage begins.
        const ended: string[] = [];
        if (hasMindlessRage(entered)) {
          for (const condition of MINDLESS_RAGE_CONDITIONS) {
            if (!(token.conditions ?? []).some((name) => name.toLowerCase() === condition.toLowerCase())) continue;
            const now = getCombatState(campaignId);
            now.marks = now.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === tokenId && mark.condition?.toLowerCase() === condition.toLowerCase()));
            setCombatState(campaignId, now);
            await takeCondition(io, campaignId, map.id, tokenId, condition);
            ended.push(condition);
          }
        }
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        summary = `${token.name} enters a Rage: Resistance to Bludgeoning, Piercing and Slashing damage, +${rageDamage(entered)} damage on Strength attacks, Advantage on Strength checks and saves (${usesLeft})${ended.length > 0 ? `; no longer ${ended.join(' or ')} (Mindless Rage)` : ''}`;
        // Instinctive Pounce: a move of half the Speed as part of the Bonus Action.
        if (hasFeature(readFeatures(entered), 'Instinctive Pounce')) summary += giveHalfMove(campaignId, token, entered, 'Instinctive Pounce', false).map((line) => `; ${line}`).join('');
      } else if (feature === 'Persistent Rage') {
        const rages = resourcesOf(updated.data as Record<string, unknown>).find((entry) => entry.name === 'Rage');
        summary = `${token.name} regains every use of Rage (Persistent Rage): ${rages?.max ?? 0} uses, once until a Long Rest`;
      } else if (inspired) {
        if (ownTurn) spendBonusAction(campaignId, tokenId);
        const die = bardicDie(updated.data as Record<string, unknown>) ?? 'd6';
        await setTokenMetadata(io, campaignId, map.id, inspired.id, 'bardicInspiration', {
          sides: Number(die.slice(1)),
          from: token.name,
          until: Date.now() + INSPIRATION_MS,
        });
        summary = `${token.name} gives ${inspired.name} a ${die} Bardic Inspiration die, to add to a D20 Test it fails within the hour (${usesLeft})`;
      } else if (feature !== 'Action Surge') {
        // A use the table applies: the server counts it, and a Bonus Action feature spends the Bonus Action.
        if (bonusAction && ownTurn) spendBonusAction(campaignId, tokenId);
        summary = featureSummary(token.name, feature, amount ?? 1, left);
      } else {
        // One more action: the one taken is given back, and the turn remembers the surge.
        const now = getCombatState(campaignId);
        if (someoneActing(now) && now.currentTokenId === tokenId && now.turn) {
          now.turn = { ...now.turn, action: null, attacks: 0 };
          setCombatState(campaignId, now);
          actionSurges.set(campaignId, { tokenId, round: now.round });
        }
        summary = `${token.name} uses Action Surge: one more action this turn, not the Magic action (${usesLeft})`;
      }
      await resendInitiativeState(io, campaignId);

      commitUndo(campaignId, undo, summary);
      ack?.({ ok: true, summary, left });
      logger.debug('combat.feature', { campaignId, tokenId, feature });
    } catch (error) {
      logger.error('combat.feature failed', { err: error });
      refuseRequest(socket, ack, 'Failed to use the feature');
    }
  });

  /**
   * COMBAT.STAND — A Prone token on the current map stands up: the server takes the Prone condition off it and tells the table. Refused while its Speed is 0 (Grappled, Paralyzed, Petrified, Restrained or Unconscious, or under Haste's lethargy or Hypnotic Pattern). What standing costs of its movement, half its Speed, is the sender's to record with `turn.update`. The DM, or the player who controls the token.
   */
  socket.on('combat.stand', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.stand', ack)) return;
      const parsed = CombatStandSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const state = readConditions(token.conditions ?? []);
      if (!state.has.has('prone')) return refuseRequest(socket, ack, `${token.name} is not Prone`);
      // Its conditions, and a spell that sets its Speed to 0 (Haste's lethargy, Hypnotic Pattern).
      if (spellSpeed(effectiveSpeed(30, state), token.id, getCombatState(campaignId).marks, lastingSpellsOf(token.metadata)).speed === 0) {
        return refuseRequest(socket, ack, `${token.name} cannot stand up while its Speed is 0`);
      }

      await takeCondition(io, campaignId, map.id, tokenId, 'Prone');
      ack?.({ ok: true });
      logger.debug('combat.stand', { campaignId, tokenId });
    } catch (error) {
      logger.error('combat.stand failed', { err: error });
      refuseRequest(socket, ack, 'Failed to stand the token up');
    }
  });

  /**
   * COMBAT.HELP — The acting combatant takes the Help action to assist an attack: it distracts an enemy within 5 feet of it, and the next attack roll one of its allies makes against that enemy has Advantage, until the helper's next turn starts. The server spends the helper's action and keeps the help as a mark of kind `help`. On the helper's own turn, with its action not yet taken; the DM may overrule both. The DM, or the player who controls the helper.
   */
  socket.on('combat.help', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.help', ack)) return;
      const parsed = CombatHelpSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { helperId, targetId } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const helper = tokens.find((t) => t.id === helperId);
      if (!helper || !canControlToken(socket.role, helper.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const target = tokens.find((t) => t.id === targetId);
      if (!target || target.id === helperId || target.layer !== helper.layer || keptFrom(socket, target, map)) {
        return refuseRequest(socket, ack, 'That creature is not on the map');
      }
      const combat = getCombatState(campaignId);
      if (!combat.active) return refuseRequest(socket, ack, 'Help is given during combat');
      const ownTurn = someoneActing(combat) && combat.currentTokenId === helperId && combat.turn !== null;
      if (socket.role !== 'DM') {
        if (!ownTurn) return refuseRequest(socket, ack, 'Help is an action on the helper’s own turn');
        if (combat.turn!.action !== null) return refuseRequest(socket, ack, `${helper.name} has taken its action this turn`);
      }
      if (!canAct(readConditions(helper.conditions ?? []))) return refuseRequest(socket, ack, `${helper.name} is Incapacitated`);
      const board = {
        heights: readTileHeights(map.tileHeights),
        feetPerSquare: map.feetPerSquare,
        diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
      };
      if (distanceFeet(standing(helper), standing(target), board) > 5) {
        return refuseRequest(socket, ack, `${target.name} is more than 5 feet from ${helper.name}`);
      }

      addMark(campaignId, { kind: 'help', attackerId: helperId, targetId });
      if (ownTurn) {
        const now = getCombatState(campaignId);
        if (now.turn) {
          now.turn = { ...now.turn, action: 'Help' };
          setCombatState(campaignId, now);
        }
      }
      await resendInitiativeState(io, campaignId);
      const summary = `${helper.name} helps against ${target.name}: an ally's next attack roll against it has Advantage`;
      ack?.({ ok: true, summary });
      logger.debug('combat.help', { campaignId, helperId, targetId });
    } catch (error) {
      logger.error('combat.help failed', { err: error });
      refuseRequest(socket, ack, 'Failed to give the help');
    }
  });

  /**
   * COMBAT.READY — The acting combatant takes the Ready action: it readies one of its attacks (by its place in `combat.actions`; not a spell) against a creature, for a trigger it names. The server spends its action and keeps the readied attack as a mark of kind `ready`; `combat.attack` with `readied: true` makes it, with the reaction, while the mark lasts (until the readier's next turn starts). On the readier's own turn, with its action not yet taken; the DM may overrule both. The DM, or the player who controls the token.
   */
  socket.on('combat.ready', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.ready', ack)) return;
      const parsed = CombatReadySchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId, targetId, action: actionIndex, trigger } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const token = tokens.find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const target = tokens.find((t) => t.id === targetId);
      if (!target || target.id === tokenId || target.layer !== token.layer || keptFrom(socket, target, map)) {
        return refuseRequest(socket, ack, 'That creature is not on the map');
      }
      const combat = getCombatState(campaignId);
      if (!combat.active) return refuseRequest(socket, ack, 'An action is readied during combat');
      const ownTurn = someoneActing(combat) && combat.currentTokenId === tokenId && combat.turn !== null;
      if (socket.role !== 'DM') {
        if (!ownTurn) return refuseRequest(socket, ack, 'Ready is an action on the creature’s own turn');
        if (combat.turn!.action !== null) return refuseRequest(socket, ack, `${token.name} has taken its action this turn`);
      }
      const sheet = await sheetOf(token, campaignId);
      const action = actionsOf(token, sheet)[actionIndex];
      if (!action?.attack) return refuseRequest(socket, ack, 'That is not an attack the creature has');
      if (action.source === 'spell') return refuseRequest(socket, ack, 'A readied spell is the table’s to hold for now');

      const now = getCombatState(campaignId);
      now.marks = [
        ...now.marks.filter((m) => !(m.kind === 'ready' && m.attackerId === tokenId)),
        { kind: 'ready', attackerId: tokenId, targetId, turnEndsLeft: 1 },
      ];
      if (ownTurn && now.turn) now.turn = { ...now.turn, action: 'Ready' };
      setCombatState(campaignId, now);
      const kept = readiedAttacks.get(campaignId) ?? new Map();
      kept.set(tokenId, { targetId, action: actionIndex, name: action.name, trigger });
      readiedAttacks.set(campaignId, kept);
      await resendInitiativeState(io, campaignId);
      const summary = `${token.name} readies ${action.name} against ${target.name}: ${trigger}`;
      ack?.({ ok: true, summary });
      logger.debug('combat.ready', { campaignId, tokenId, targetId });
    } catch (error) {
      logger.error('combat.ready failed', { err: error });
      refuseRequest(socket, ack, 'Failed to ready the attack');
    }
  });

  /**
   * COMBAT.CONCENTRATE — A token's caster starts concentrating on a spell its sheet has ready that needs Concentration (one it cast by hand, a buff the VTT does not roll), ending its concentration on any other; or, with `end: true`, ends its concentration. During combat. A concentration spell cast through `combat.attack` or `combat.save` starts concentration by itself, and damage makes the caster save to keep it. When concentration ends (ended here, replaced by another spell, a failed save on damage, 0 Hit Points), the conditions its spell gave come off and the summary says so ("Bandit is no longer Paralyzed (Hold Person ends)"). Hunter's Mark takes a `targetId`, the creature it marks (a Bonus Action on the Ranger's own turn): the caster's attack hits on it add 1d6 Force while the concentration lasts. The die is a d10 with Foe Slayer, and damage does not break this concentration with Relentless Hunter. A Hunter (Hunter's Lore) is answered with `lore`, the marked creature's Immunities, Resistances and Vulnerabilities, also added to the ack's `summary`. The DM, or the player who controls the token.
   */
  socket.on('combat.concentrate', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.concentrate', ack)) return;
      const parsed = CombatConcentrateSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { tokenId, spell, end, targetId } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const token = tokens.find((t) => t.id === tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      // Outside a fight only a spell already kept on the token (combat.cast) can be let go.
      if (!getCombatState(campaignId).active && !(end && concentrationOf(campaignId, tokenId, token))) return refuseRequest(socket, ack, 'Concentration is kept during combat');
      let summary: string;
      let lore: string | null = null;
      if (end) {
        const was = concentrationOf(campaignId, tokenId, token);
        if (!was) return refuseRequest(socket, ack, `${token.name} is not concentrating`);
        const released = await releaseSpellConditions(io, campaignId, endConcentration(campaignId, tokenId));
        summary = [`${token.name} ends concentration on ${was}`, ...released].join('; ');
      } else {
        const sheet = await sheetOf(token, campaignId);
        const known = sheet ? concentrationSpellsOf(sheet as SheetSpellcasting) : [];
        // A sheet writes an apostrophe straight or curly ("Hunter's Mark", "Hunter’s Mark").
        const plain = (name: string) => name.toLowerCase().replace(/[’']/g, "'");
        const chosen = known.find((name) => plain(name) === plain(spell!));
        if (!chosen) return refuseRequest(socket, ack, `${token.name} has no concentration spell called ${spell}`);
        const was = concentrationOf(campaignId, tokenId, token);
        // Hunter's Mark marks a creature the Ranger can see within 90 feet: its hits on it add 1d6 Force.
        const marking = HUNTERS_MARK.test(chosen);
        if (marking !== (targetId !== undefined)) {
          return refuseRequest(socket, ack, marking ? `${chosen} marks a creature: name the target` : `${chosen} marks no creature`);
        }
        const marked = targetId ? tokens.find((t) => t.id === targetId) : undefined;
        if (targetId && (!marked || marked.layer !== token.layer || keptFrom(socket, marked, map))) {
          return refuseRequest(socket, ack, 'That target is not on the map');
        }
        // Casting it is a Bonus Action on the Ranger's own turn.
        const now = getCombatState(campaignId);
        const ownTurn = someoneActing(now) && now.currentTokenId === tokenId && now.turn !== null;
        if (marking && ownTurn && now.turn!.bonusAction) return refuseRequest(socket, ack, `${token.name} has used its Bonus Action this turn`);
        const released = await releaseSpellConditions(io, campaignId, startConcentration(campaignId, tokenId, chosen, marked?.id));
        if (marking && ownTurn) spendBonusAction(campaignId, tokenId);
        summary = [`${token.name} concentrates on ${chosen}${marked ? `, marking ${marked.name}` : ''}${was && was !== chosen ? `, ending ${was}` : ''}`, ...released].join('; ');
        // Hunter's Lore: the Hunter knows what the creature it marks is immune, resistant and vulnerable to. Its player alone is told.
        if (marked && hasHunterFeature(sheet, "Hunter's Lore")) {
          lore = huntersLore(marked.name, combatant(marked, await sheetOf(marked, campaignId), [], isRaging(campaignId, marked.id)).defences);
        }
      }
      await resendInitiativeState(io, campaignId);
      ack?.({ ok: true, summary: lore ? `${summary}. ${lore}` : summary, ...(lore ? { lore } : {}) });
      logger.debug('combat.concentrate', { campaignId, tokenId, end: end === true });
    } catch (error) {
      logger.error('combat.concentrate failed', { err: error });
      refuseRequest(socket, ack, 'Failed to change the concentration');
    }
  });

  /**
   * COMBAT.HEAL — A caster casts one of its healing spells (Cure Wounds, Healing Word, …, by its place in `combat.actions`) on a creature within the spell's range, at a slot level: the server rolls the spell's dice plus the caster's spellcasting modifier, restores that many Hit Points to the creature's sheet or token (a character healed from 0 starts its death saves afresh), spends the slot, spends the action or the Bonus Action on the caster's turn, and records the roll in the dice log. A Life Domain Cleric's features are applied: Disciple of Life adds 2 + the slot's level, Blessed Healer restores as much to the Cleric when the creature healed is another, and Supreme Healing takes each die at its highest number. With `shares` in place of `targetId` it resolves Preserve Life, dividing five times the Cleric level among Bloodied creatures within 30 feet. A healing spell cast from a sheet can be answered with Counterspell as in `combat.attack`: on the caster's failed Constitution save the ack carries `countered: true` and `healed: 0`, the action is spent and the slot kept. With `targetIds` in place of `targetId` it casts a spell that helps the creatures it chooses (Bless, Guidance with `skill`, Resistance with `damageType`, Shield of Faith, Haste, Heroism, Blur, Mage Armor, Barkskin, Aid, False Life): up to `buff.maxTargets` creatures within range (more with a higher slot), a concentration spell only during combat, marking each creature in the combat state (`kind: 'spell'`) until the caster's concentration ends, or keeping Mage Armor, Barkskin and Aid in the token's `metadata.spellEffects` until a Long Rest; the ack is `{ ok: true, summary }`. The DM, or the player who controls the caster; a player may not target a hidden token.
   */
  socket.on('combat.heal', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.heal', ack)) return;
      const parsed = CombatHealSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { casterId, targetId, action: actionIndex, slotLevel, shares, targetIds } = parsed.data;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const caster = tokens.find((t) => t.id === casterId);
      if (!caster || !canControlToken(socket.role, caster.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      // As an attack and a save do: an Incapacitated caster, one at 0 Hit Points included, casts nothing.
      if (!canAct(readConditions(combatant(caster, await sheetOf(caster, campaignId)).conditions))) {
        return refuseRequest(socket, ack, `${caster.name} is Incapacitated and cannot act`);
      }
      // Preserve Life: Hit Points divided among the creatures chosen.
      if (shares) return void (await dividePreserveLife(io, socket, campaignId, map, caster, actionIndex, shares, ack));
      // A spell that helps the creatures it chooses: Bless, Shield of Faith, Haste, Mage Armor, Aid…
      if (targetIds) return void (await castBuff(io, socket, campaignId, map, caster, actionIndex, slotLevel, targetIds, parsed.data, ack));
      const target = tokens.find((t) => t.id === targetId);
      if (!target || target.layer !== caster.layer || keptFrom(socket, target, map)) {
        return refuseRequest(socket, ack, 'That creature is not on the map');
      }
      const sheet = await sheetOf(caster, campaignId);
      const listed = actionsOf(caster, sheet)[actionIndex];
      if (listed?.divide) return refuseRequest(socket, ack, `${listed.name} divides its Hit Points among creatures: send shares`);
      if (!listed?.heal) return refuseRequest(socket, ack, 'That is not a healing spell the caster has');
      const noUseLeft = dailyUseRefusal(caster, listed);
      if (noUseLeft) return refuseRequest(socket, ack, noUseLeft);
      const cast = castWithSlot(sheet as SheetSpellcasting | null, listed, slotLevel, raisedBy(parsed.data.metamagic));
      if ('error' in cast) return refuseRequest(socket, ack, cast.error);
      const secondSlot = secondSlotRefusal(socket, campaignId, caster, cast.slotLevel);
      if (secondSlot) return refuseRequest(socket, ack, secondSlot);
      const meta = parsed.data.metamagic ? castingMetamagic(campaignId, caster, sheet, cast.action, parsed.data.metamagic, [target.id], cast.slotLevel) : null;
      if (meta && 'error' in meta) return refuseRequest(socket, ack, meta.error);
      const action = quickenedAction(cast.action, meta);
      const heal = action.heal ?? listed.heal;
      const board = {
        heights: readTileHeights(map.tileHeights),
        feetPerSquare: map.feetPerSquare,
        diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
      };
      const reach = action.rangeFeet ?? 5;
      // Divine Spark is aimed at another creature.
      if (action.channel === 'Channel Divinity' && target.id === caster.id) return refuseRequest(socket, ack, `${action.name} is aimed at another creature`);
      if (target.id !== caster.id && distanceFeet(standing(caster), standing(target), board) > reach) {
        return refuseRequest(socket, ack, `${target.name} is beyond the ${reach} ft range of ${action.name}`);
      }
      const behind = noClearPath(caster, target, map);
      if (behind) return refuseRequest(socket, ack, behind);
      const lost = await deadToHeal(socket, campaignId, [target]);
      if (lost) return refuseRequest(socket, ack, lost);
      const combat = getCombatState(campaignId);
      const ownTurn = someoneActing(combat) && combat.currentTokenId === casterId && combat.turn !== null;
      if (ownTurn && action.cost === 'bonusAction' && combat.turn!.bonusAction && socket.role !== 'DM') {
        return refuseRequest(socket, ack, `${caster.name} has used its Bonus Action this turn`);
      }

      // Counterspell: a healing spell cast from the sheet can be answered before it takes effect.
      if (action.spell) {
        const countered = await offerCounterspell(io, socket, campaignId, map, tokens, caster, sheet, action, meta?.subtle);
        if (countered) {
          if (action.cost === 'bonusAction') {
            if (ownTurn) spendBonusAction(campaignId, casterId);
            await resendInitiativeState(io, campaignId);
          } else await spendAction(io, campaignId, casterId, 'Magic');
          return void ack?.({ ok: true, summary: countered, countered: true, healed: 0 });
        }
      }
      const undo = await prepareUndo(campaignId, map.id, [caster.characterId, target.characterId]);
      const unpaid = await payForCast(socket, campaignId, caster, action.name, cast.slotLevel);
      if (unpaid) return refuseRequest(socket, ack, unpaid);
      if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, casterId, listed.name, listed.perDay))) {
        return refuseRequest(socket, ack, `${caster.name} has no use of ${listed.name} left today`);
      }
      if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, caster, listed.freeCast.resource as ResourceName))) {
        return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
      }
      if (meta) await spendMetamagic(campaignId, caster, meta);
      // The Life Domain: Supreme Healing takes each die at its highest, Disciple of Life adds to a spell cast with a
      // slot, and Blessed Healer heals the Cleric when that spell heals another.
      const supreme = hasSupremeHealing(sheet) || mostHealing(target);
      const dice = rollHealing(heal, supreme);
      const disciple = discipleOfLifeBonus(sheet, cast.slotLevel);
      const rolled = { ...dice, total: dice.total + disciple };
      await healToken(io, campaignId, map.id, target, rolled.total);
      // What the Cleric was missing of it: nothing is said at full Hit Points.
      const owed = blessedHealerHealing(sheet, cast.slotLevel, target.id !== caster.id);
      const blessed = owed > 0 ? await healToken(io, campaignId, map.id, caster, owed) : 0;
      const unseen = action.spell ? await endedByActing(io, campaignId, map.id, caster, 'cast') : [];
      if (action.channel) await spendSheetUse(campaignId, caster, action.channel);
      if (action.cost === 'bonusAction') {
        if (ownTurn) spendBonusAction(campaignId, casterId);
        await resendInitiativeState(io, campaignId);
      } else await spendAction(io, campaignId, casterId, 'Magic');

      const expression = `${heal.roll.count}d${heal.roll.sides}${heal.bonus < 0 ? '-' : '+'}${Math.abs(heal.bonus)}`;
      const lifeNotes = [...(supreme ? [hasSupremeHealing(sheet) ? 'Supreme Healing' : 'Beacon of Hope'] : []), ...(disciple > 0 ? [`Disciple of Life +${disciple}`] : [])];
      const summary =
        (action.channel
          ? `${action.name}, a use of ${action.channel}: ${target.name} regains ${rolled.total} Hit Points`
          : `${action.name} (level ${cast.slotLevel ?? action.spell?.level ?? 0}): ${target.name} regains ${rolled.total} Hit Points`) +
        (lifeNotes.length > 0 ? ` (${lifeNotes.join(', ')})` : '') +
        (blessed > 0 ? `; ${caster.name} regains ${blessed} Hit Points (Blessed Healer)` : '') +
        unseen.map((line) => `; ${line}`).join('');
      await logRoll(
        io,
        socket,
        campaignId,
        {
          expression,
          total: rolled.total,
          breakdown: {
            expression,
            rolls: [
              { type: 'dice' as const, notation: `${heal.roll.count}d${heal.roll.sides}`, count: rolled.dice.length, sides: heal.roll.sides, results: rolled.dice, kept: rolled.dice, total: rolled.dice.reduce((sum, die) => sum + die, 0) },
              { type: 'modifier' as const, value: heal.bonus },
              ...(disciple > 0 ? [{ type: 'modifier' as const, value: disciple }] : []),
            ],
            total: rolled.total,
            formula: `[${rolled.dice.join(', ')}] ${heal.bonus < 0 ? '-' : '+'} ${Math.abs(heal.bonus)}${disciple > 0 ? ` + ${disciple}` : ''} = ${rolled.total}`,
          },
        },
        caster.name,
        summary,
        hiddenFromPlayers(caster) || hiddenFromPlayers(target),
        healPlay(map.id, casterId, [[target.id, rolled.total], ...(blessed > 0 ? [[casterId, blessed] as const] : [])])
      );
      commitUndo(campaignId, undo, summary);
      ack?.({ ok: true, summary, healed: rolled.total });
      logger.debug('combat.heal', { campaignId, casterId, targetId, healed: rolled.total });
    } catch (error) {
      logger.error('combat.heal failed', { err: error });
      refuseRequest(socket, ack, 'Failed to cast the healing spell');
    }
  });

  /**
   * COMBAT.REACT — Answer a `combat.prompt` the server sent while it waits on a roll: `choice` is the feature the creature uses (Uncanny Dodge, Deflect Attacks), or null for none. The first answer closes the question, and every member hears `combat.promptClosed`; one that comes after the time ran out is refused. The player who controls the token asked about, or the DM.
   */
  socket.on('combat.react', (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      if (!withinCeiling(socket, 'combat.react', ack)) return;
      const parsed = CombatReactSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const answered = answerPrompt(socket, parsed.data.promptId, parsed.data.choice);
      if (!answered.ok) return refuseRequest(socket, ack, answered.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('combat.react failed', { err: error });
      refuseRequest(socket, ack, 'Failed to answer');
    }
  });

  /**
   * COMBAT.UNDO — The DM undoes the last combat action the server resolved (an attack, a save, a heal, a fall, a class feature or a Long Rest of creatures; five are kept): the Hit Points, conditions and uses a day (`metadata.dailyUses`) of the map's tokens, the sheets of the characters it touched and the combat state go back to what they were before it. Once the turn it was taken on has passed, the order, the round, whose turn it is and that turn's spending stay as they are, and only what the action did to the combat state is taken back: the marks it left (conditions, concentration, Bless and the other spells' marks) and the spell areas (`zones`) it placed go, those it ended come back, and a reaction or Dodge it spent is given back. Its roll stays in the dice log. The DM only.
   */
  socket.on('combat.undo', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.undo', ack)) return;
      if (socket.role !== 'DM') return refuseRequest(socket, ack, 'Only the DM can undo');
      const parsed = CombatUndoSchema.safeParse(data ?? {});
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const last = takeLastUndo(campaignId);
      if (!last) return refuseRequest(socket, ack, 'There is no combat action to undo');

      const { map, characters } = await restoreSnapshot(campaignId, last);
      if (map) await bestEffort('map after an undo', () => broadcastMapData(io, campaignId, map as unknown as Parameters<typeof broadcastMapData>[2], 'everyone', { undone: true }));
      for (const character of characters) {
        const hp = extractCharacterHp(DND, (character.data ?? {}) as Record<string, unknown>);
        if (hp) io.to(campaignId).emit('character.hp.updated', { characterId: character.id, hp });
        await bestEffort('sheet after an undo', () =>
          emitCharacterUpdated(campaignId, character, { characterId: character.id, userId: character.userId, tokensChanged: false })
        );
      }
      await resendInitiativeState(io, campaignId);
      const summary = `Undone: ${last.summary}`;
      ack?.({ ok: true, summary, left: undoCount(campaignId) });
      logger.debug('combat.undo', { campaignId });
    } catch (error) {
      logger.error('combat.undo failed', { err: error });
      refuseRequest(socket, ack, 'Failed to undo');
    }
  });

  /**
   * COMBAT.SAVE — Use an action or spell that calls for a saving throw against one or more tokens on the current map: the server rolls the damage once and a save for each target with its own conditions, cover and the best Aura of Protection it stands in, asks a Fighter that failed whether to roll again with Indomitable (and a Monk with Disciplined Survivor whether to roll again for a Focus Point) and a level 20 Rogue that failed whether to turn the d20 into a 20 with Stroke of Luck, asks a Bard of level 7 or more within 30 feet of a creature that failed a save against an effect applying Charmed or Frightened whether to take Countercharm (a Reaction: the save is rolled again with Advantage), refuses more targets than an action that chooses them allows (a Paladin's Abjure Foes: its Charisma modifier, at least one; a failed Wisdom save leaves the creature Frightened for 1 minute or until it takes damage, and spends a use of Channel Divinity), leaves a condition a stat block's effect gives off a creature that an Aura of Courage (Frightened) or Aura of Devotion (Charmed) keeps immune, applies full, half or no damage to each one's hit points and records the roll in the dice log. A Berserker's `Intimidating Presence` is one of its actions, a Bonus Action against creatures of its choice within 30 feet: a Wisdom save (DC 8 + Strength modifier + Proficiency Bonus) or the Frightened condition, saved against again at the end of each of the creature's turns; it spends its one use, and once that is gone it is listed as `Intimidating Presence (a use of Rage)` and spends a use of Rage. A raging creature with Mindless Rage takes neither the Charmed nor the Frightened condition from a failed save. A failed Strength save of a Barbarian with Indomitable Might uses its Strength score when that meets the DC. Relentless Rage and Retaliation are asked as for `combat.attack`. For an Evoker, `sculpt: { targetIds }` (Sculpt Spells) makes up to 1 + the slot's level of an Evocation spell's other targets succeed and take no damage, `overchannel: true` makes a Wizard spell cast with a slot of level 1–5 deal its maximum damage (later uses before a Long Rest deal the Wizard Necrotic damage), a cantrip saved against deals half damage (Potent Cantrip) and a Wizard Evocation spell adds the Intelligence modifier to its damage roll (Empowered Evocation). Magic Missile is cast here too, with no saving throw: `darts` says how many of its darts strike each of `targetIds`. The DM, or the player who controls the acting token; a player may not target a hidden token. A Land Druid's `Land's Aid` also takes `healId`, the creature in its area that regains Hit Points: the server rolls them after the damage, spends a use of Wild Shape, and answers with `healed`. A Hunter with Superior Hunter's Defense and its reaction unspent that takes damage from it is asked (`combat.prompt`) which of the damage types it resists until the turn ends. A Fiend Patron Warlock that failed, with a use of Dark One's Own Luck left, is asked whether to add 1d10; a target dropped to 0 Hit Points gives Dark One's Blessing's Temporary Hit Points to an enemy Fiend Patron Warlock that did it or stands within 10 feet. A target whose character holds Heroic Inspiration and fails a save it rolled is offered `Heroic Inspiration` in the same prompt as Indomitable: one d20 is rolled again, the new roll stands and the inspiration is expended. The damage of a source with the Boon of Irresistible Offense ignores Resistance to Bludgeoning, Piercing and Slashing. A spell cast from a sheet or from a stat block's Spellcasting can be answered with Counterspell as in `combat.attack` (by a character, or by a stat block that casts it, such as the Mage's Protective Magic): on the caster's failed Constitution save the ack carries `countered: true` and no targets, the action is spent and the slot, or the stat block's use a day, kept. A stat block's action or spell with uses a day is refused once they are gone, and spends one when resolved. Once the action is answered, each creature it damaged that has Hellish Rebuke prepared is asked as in `combat.attack`. A creature Magic Missile is cast at that could cast Shield is asked before the damage is shown (option `Shield (level N slot)`): a yes, or a Shield already up, means the darts deal it no damage. A spell that gives a condition (the table in `rules/dnd/spellConditions.ts`: Hold Person, Sleep, Hideous Laughter, Charm Person, Hypnotic Pattern, Entangle and others) gives it to each creature that fails, unless an aura, Mindless Rage, Nature's Ward or its stat block's Condition Immunities keep it off; it lasts as the spell says: saved against again at the end of each of the creature's turns (one save for all the spell's conditions; Sleep's second failure turns Incapacitated into Unconscious), until the start or end of the caster's next turn, ended by damage (or, for Hideous Laughter and the Dominate spells, a save on damage), and for a concentration spell until the caster's concentration ends. Blindness/Deafness takes `condition` ('Blinded' or 'Deafened'), refused when missing or given for another spell. A spell that adds a creature for each slot level above its own (Hold Person, Charm Person) is refused more targets than the slot allows, and Hold Person, Charm Person, Dominate Person, Animal Friendship and Dominate Beast refuse a stat block of another creature type. The action list's `save` carries `conditions` (or `chooseCondition`) and `targetsPerSlot` for these spells. A spell that leaves an area on the map (rules/dnd/spellZones.ts, listed with `zone`) keeps it in the fight's `zones`, centred on `point` (or round its caster); one with nothing to roll as it appears (Spirit Guardians, Web, Spike Growth…), or cast at an empty square, takes `targetIds: []` and answers with the `zone`; `zone: { spared, damageType }` are Spirit Guardians' spared creatures and Necrotic damage. A zone's own saves (a creature entering it, or starting or ending its turn there) offer what a failed save here offers, in the same prompts: Indomitable Might, Indomitable, Disciplined Survivor, Heroic Inspiration, Countercharm, Bardic Inspiration, Dark One's Own Luck, Stroke of Luck and Superior Hunter's Defense. A wall spell (Wall of Fire, Blade Barrier, Wall of Thorns, Wall of Force, Wall of Stone, Wall of Ice: `zone.wall` in the action list) takes `point` and `zone.wall: { to }` for a line of squares from `point` to `to`, or `zone.wall: { radiusFeet }` for a ring round `point`, with `side` for Wall of Fire's burning side; the server lays its squares, refuses one longer or wider than the spell allows, and rolls the save of the creatures standing in them (`targetIds` is ignored). Wall of Fire then burns, with no save, a creature that enters it the first time on a turn or ends its turn in it or within 10 feet of its burning side.
   */
  socket.on('combat.save', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.save', ack)) return;
      const parsed = CombatSaveSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { sourceId, targetIds: sentTargetIds, action: actionIndex, slotLevel, point, metamagic, healId, sculpt, overchannel, darts, condition: chosenCondition, zone: zoneOptions } = parsed.data;
      // A wall's creatures are those standing in its squares, found below.
      let targetIds = sentTargetIds;

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const tokens = readTokens(map.tokens);
      const sourceToken = tokens.find((t) => t.id === sourceId);
      if (!sourceToken || !canControlToken(socket.role, sourceToken.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const targetTokens: Token[] = [];
      for (const id of targetIds) {
        const token = tokens.find((t) => t.id === id);
        if (!token || token.layer !== sourceToken.layer || keptFrom(socket, token, map)) {
          return refuseRequest(socket, ack, 'That target is not on the map');
        }
        targetTokens.push(token);
      }

      const sourceSheet = await sheetOf(sourceToken, campaignId);
      const listed = actionsOf(sourceToken, sourceSheet)[actionIndex];
      if (!listed) return refuseRequest(socket, ack, 'That action is not one the creature has');
      if (listed.recharge && spentRecharges(campaignId, sourceId).includes(listed.name)) {
        return refuseRequest(socket, ack, `${sourceToken.name}'s ${listed.name} has not recharged`);
      }
      const barred = spellRefusal(sourceToken, targetTokens);
      if (barred) return refuseRequest(socket, ack, barred);
      const noUseLeft = dailyUseRefusal(sourceToken, listed) ?? vibrationsRefusal(sourceToken, listed, targetIds) ?? usesRefusal(socket, campaignId, sourceToken, sourceSheet, listed);
      if (noUseLeft) return refuseRequest(socket, ack, noUseLeft);
      if (listed.cost === 'legendary') {
        const refusal = legendaryRefusal(campaignId, sourceToken);
        if (refusal) return refuseRequest(socket, ack, refusal);
      }
      const cast = castWithSlot(sourceSheet as SheetSpellcasting | null, listed, slotLevel, raisedBy(metamagic));
      if ('error' in cast) return refuseRequest(socket, ack, cast.error);
      const secondSlot = secondSlotRefusal(socket, campaignId, sourceToken, cast.slotLevel);
      if (secondSlot) return refuseRequest(socket, ack, secondSlot);
      let action = cast.action;
      const unchosen = choiceRefusal(action.name, action.choice, parsed.data.choice);
      if (unchosen) return refuseRequest(socket, ack, unchosen);
      // A spell that leaves an area on the map (spellZones.ts): where it goes, whom it spares.
      const zoneSpell = action.spell && action.source === 'spell' ? findSpell(action.spell.id) : null;
      const zoneRow = zoneSpell ? zoneSpellOf(zoneSpell) : null;
      if (zoneOptions && !zoneRow) return refuseRequest(socket, ack, `${action.name} leaves no area on the map`);
      if (zoneOptions?.spared && !zoneRow?.spares) return refuseRequest(socket, ack, `${action.name} spares no creature`);
      if (zoneOptions?.damageType && zoneSpell?.id !== 'spirit-guardians') return refuseRequest(socket, ack, `${action.name} has no damage type to choose`);
      if (zoneOptions?.spared?.some((id) => !tokens.some((t) => t.id === id))) return refuseRequest(socket, ack, 'A spared creature is not on the map');
      if (zoneOptions?.wall && !zoneRow?.wall) return refuseRequest(socket, ack, `${action.name} makes no wall`);
      if (zoneRow?.wall && !zoneOptions?.wall) return refuseRequest(socket, ack, `Say where ${action.name} goes: a line to a square, or a ring`);
      const zoneCenter = zoneRow && zoneRow.area.shape !== 'emanation' ? (point ?? (targetTokens[0] ? middleSquare(standing(targetTokens[0])) : null)) : null;
      if (zoneRow && zoneRow.area.shape !== 'emanation') {
        if (!zoneCenter) return refuseRequest(socket, ack, `Aim ${action.name} at a square`);
        // A wall's both ends are within range.
        for (const square of [zoneCenter, ...(zoneOptions?.wall?.to ? [zoneOptions.wall.to] : [])]) {
          const away = distanceFeet(standing(sourceToken), { cell: square, size: { width: 1, height: 1 } }, { heights: null, ...zoneBoard(map) });
          if (action.rangeFeet !== undefined && action.rangeFeet > 0 && away > action.rangeFeet) {
            return refuseRequest(socket, ack, `That square is ${away} ft away, beyond the range of ${action.name} (${action.rangeFeet} ft)`);
          }
        }
      }
      // A wall: its squares, and the creatures in them as it appears, who save when the spell says so.
      let wallSquares: { cells: Array<{ x: number; y: number }>; hot: Array<{ x: number; y: number }> } | undefined;
      if (zoneRow?.wall && zoneOptions?.wall && zoneCenter) {
        const placement: WallPlacement = { from: zoneCenter, ...zoneOptions.wall };
        const laid = wallLayout(zoneRow, placement, { ...zoneBoard(map), cols: map.width, rows: map.height });
        if ('error' in laid) return refuseRequest(socket, ack, laid.error);
        wallSquares = laid;
        const inWall: SpellZone = { id: '', spell: action.name, casterId: sourceToken.id, mapId: map.id, shape: 'wall', sizeFeet: zoneRow.area.sizeFeet, center: zoneCenter, save: null, slotLevel: 0, spared: [], concentration: false, cells: laid.cells };
        const caught = zoneRow.castSave ? caughtIn(inWall, tokens, zoneBoard(map)).filter((t) => socket.role === 'DM' || !hiddenFromPlayers(t) || targetIds.includes(t.id)) : [];
        targetIds = caught.map((t) => t.id);
        targetTokens.splice(0, targetTokens.length, ...caught);
      }
      // Metamagic, chosen as the spell is cast.
      const meta = metamagic ? castingMetamagic(campaignId, sourceToken, sourceSheet, action, metamagic, targetIds, cast.slotLevel) : null;
      if (meta && 'error' in meta) return refuseRequest(socket, ack, meta.error);
      // What total cover hides from the point an area starts at is not in it, and that point needs a clear way from its caster.
      const origin = action.area && !wallSquares ? areaOrigin(action, sourceToken, targetTokens[0], point) : undefined;
      const outOfArea = origin ? areaReach(origin, sourceToken, targetTokens, map) : null;
      if (outOfArea?.refusal) return refuseRequest(socket, ack, outOfArea.refusal);
      if (outOfArea?.spared.size) {
        // Heightened Spell would be paid for nothing.
        if (meta?.heightenedId && outOfArea.spared.has(meta.heightenedId)) return refuseRequest(socket, ack, outOfArea.spared.get(meta.heightenedId)!);
        targetIds = targetIds.filter((id) => !outOfArea.spared.has(id));
        targetTokens.splice(0, targetTokens.length, ...targetTokens.filter((token) => !outOfArea.spared.has(token.id)));
        if (targetIds.length === 0 && !zoneRow) return refuseRequest(socket, ack, [...outOfArea.spared.values()].join('; '));
      }
      // Nothing to roll as it is cast, or nobody in the area when it appears (Moonbeam on an empty square).
      if (zoneRow && (!zoneRow.castSave || targetIds.length === 0)) {
        return void (await castZone(io, socket, campaignId, map, tokens, sourceToken, sourceSheet, zoneSpell!, action, listed, cast.slotLevel, zoneCenter, { ...(zoneOptions?.spared ? { spared: zoneOptions.spared } : {}), ...(zoneOptions?.damageType ? { damageType: zoneOptions.damageType } : {}), ...(wallSquares ? { wall: wallSquares } : {}) }, meta, ack));
      }
      if (targetIds.length === 0) return refuseRequest(socket, ack, `${action.name} needs at least one target`);
      if (!action.save && !action.darts) return refuseRequest(socket, ack, `${action.name} calls for no saving throw the VTT can make`);
      if (darts && !action.darts) return refuseRequest(socket, ack, `${action.name} has no darts to divide`);
      if (meta) action = meta.action;
      action = sorcerousSpell(campaignId, sourceToken, sourceSheet, action);
      // An Evoker's features: Sculpt Spells and Overchannel as chosen, Potent Cantrip and Empowered Evocation where they apply.
      const evoker = evokerCasting(sourceSheet, sourceToken, action, cast.slotLevel, { sculpt: sculpt?.targetIds, overchannel, targetIds });
      if ('error' in evoker) return refuseRequest(socket, ack, evoker.error);
      action = evoker.action;
      // Sculpt Spells protects creatures the Wizard sees, and a dart strikes one its caster sees. The DM may overrule.
      const unseen = socket.role === 'DM' ? undefined : targetTokens.find((token) => (evoker.protectedIds.has(token.id) || action.darts) && !seesCreature(sourceToken, token, map));
      if (unseen) return refuseRequest(socket, ack, `${sourceToken.name} cannot see ${unseen.name}`);
      // Magic Missile: no saving throw, the darts divided among the targets.
      if (action.darts) {
        return void (await castDarts(io, socket, campaignId, map, tokens, sourceToken, sourceSheet, targetTokens, action, listed, cast.slotLevel, darts, meta, evoker, ack));
      }
      if (action.channel === 'Channel Divinity' && targetIds.includes(sourceId)) return refuseRequest(socket, ack, `${action.name} is aimed at another creature`);
      if (action.maxTargets !== undefined && targetIds.length > action.maxTargets) {
        return refuseRequest(socket, ack, `${action.name} chooses ${action.maxTargets} ${action.maxTargets === 1 ? 'creature' : 'creatures'} at most`);
      }
      const tooFar = leapRefusal(map, action, targetTokens);
      if (tooFar) return refuseRequest(socket, ack, tooFar);
      // Intimidating Presence: a Bonus Action, against other creatures of the Berserker's choice.
      if (action.presence) {
        const now = getCombatState(campaignId);
        if (targetIds.includes(sourceId)) return refuseRequest(socket, ack, `${action.name} frightens other creatures`);
        if (someoneActing(now) && now.currentTokenId === sourceId && now.turn?.bonusAction) {
          return refuseRequest(socket, ack, `${sourceToken.name} has used its Bonus Action this turn`);
        }
      }
      // Land's Aid: the creature in the area that regains Hit Points, named with the saves.
      const healed = healId === undefined ? null : tokens.find((t) => t.id === healId);
      if (healId !== undefined) {
        if (!action.areaHeal) return refuseRequest(socket, ack, `${action.name} restores no Hit Points to a creature in its area`);
        if (!healed || healed.layer !== sourceToken.layer || keptFrom(socket, healed, map)) {
          return refuseRequest(socket, ack, 'That creature is not on the map');
        }
        const board = {
          heights: readTileHeights(map.tileHeights),
          feetPerSquare: map.feetPerSquare,
          diagonalRule: map.diagonalRule === 'alternating' ? ('alternating' as const) : ('flat' as const),
        };
        const radius = action.area?.sizeFeet ?? 0;
        // In the same Sphere as the creatures that save: within its radius of the square aimed at, or its width of each of them.
        const outside =
          distanceFeet(standing(sourceToken), standing(healed), board) > (action.rangeFeet ?? 0) + radius ||
          (point
            ? distanceFeet(standing(healed), { cell: point, size: { width: 1, height: 1 } }, board) > radius
            : targetTokens.some((token) => distanceFeet(standing(healed), standing(token), board) > 2 * radius));
        if (outside) return refuseRequest(socket, ack, `${healed.name} is not in the area of ${action.name}`);
      }
      // A spell that gives a condition: the caster's choice of one (Blindness/Deafness), and the creature type it targets.
      const castSpell = action.source === 'spell' ? findSpell(action.spell?.id ?? action.followUp?.spellId) : null;
      const spellRow = castSpell ? spellConditionsOf(castSpell) : null;
      const spellGives = spellRow?.chosen ? (spellRow.chosen[parsed.data.choice ?? ''] ?? []) : spellRow && !spellRow.onHit ? chosenConditions(spellRow, castSpell!.name, chosenCondition) : chosenCondition ? [] : null;
      if (chosenCondition && (!spellRow || spellRow.onHit)) return refuseRequest(socket, ack, `${action.name} gives no condition to choose`);
      if (spellGives && 'error' in spellGives) return refuseRequest(socket, ack, spellGives.error);
      if (spellRow?.creatureType) {
        const other = targetTokens.find((token) => !targetableType(spellRow, token.statBlock?.creatureType));
        if (other) return refuseRequest(socket, ack, `${other.name} is not a ${spellRow.creatureType}, which ${action.name} targets`);
      }
      // Turn Undead chooses Undead only.
      if (action.onlyCreatureType) {
        const wanted = new RegExp(`\\b${action.onlyCreatureType}\\b`, 'i');
        const other = targetTokens.find((token) => !wanted.test(((token.statBlock ?? {}) as { creatureType?: string }).creatureType ?? ''));
        if (other) return refuseRequest(socket, ack, `${other.name} is not an Undead, which ${action.name} turns`);
      }
      // An area aimed at an empty square: the square must be within the action's range (a wall's ends were checked).
      if (point && !wallSquares) {
        if (!action.area) return refuseRequest(socket, ack, `${action.name} has no area to aim at a square`);
        const away = distanceFeet(standing(sourceToken), { cell: point, size: { width: 1, height: 1 } }, {
          heights: readTileHeights(map.tileHeights),
          feetPerSquare: map.feetPerSquare,
          diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
        });
        if (action.rangeFeet !== undefined && action.rangeFeet > 0 && away > action.rangeFeet) {
          return refuseRequest(socket, ack, `That square is ${away} ft away, beyond the range of ${action.name} (${action.rangeFeet} ft)`);
        }
      }

      const targetSheets = await Promise.all(targetTokens.map((token) => sheetOf(token, campaignId)));
      // A grapple or a shove is against one creature no more than a size larger, which saves with the better of its Strength and Dexterity.
      if (action.unarmed) {
        if (targetTokens.length !== 1) return refuseRequest(socket, ack, `${action.name} is against one creature`);
        const [only] = targetTokens;
        if (!canWrestle(sourceToken.size?.width ?? 1, only.size?.width ?? 1)) {
          return refuseRequest(socket, ack, `${only.name} is too large for ${sourceToken.name} to ${action.unarmed === 'grapple' ? 'grapple' : 'shove'}`);
        }
        const strength = saveBonusOf(only, targetSheets[0], 'str');
        const dexterity = saveBonusOf(only, targetSheets[0], 'dex');
        action = { ...action, save: { ...action.save!, ability: (dexterity ?? -99) > (strength ?? -99) ? 'dex' : 'str' } };
      }
      const ability = action.save!.ability;
      const involved = new Set([sourceId, ...targetIds]);
      // Aura of Protection: each target adds the best aura it stands in.
      const auras = await Promise.all(targetTokens.map((token) => auraFor(campaignId, map.id, token)));
      const shelters = await Promise.all(targetTokens.map((token) => shelterOf(campaignId, map, tokens, token)));
      // Boon of Irresistible Offense: the source's Bludgeoning, Piercing and Slashing damage ignores Resistance.
      const overcoming = <T extends { defences?: Defences }>(creature: T): T =>
        creature.defences ? { ...creature, defences: overcomeDefences(sourceSheet ? readFeatures(sourceSheet) : [], creature.defences) } : creature;
      // Bless, Bane, Haste and Slow on each target's save, their d4s rolled now.
      // A concentration spell's saves are made with its caster's old concentration already ended.
      const casting = concentrationCaster(action, sourceId);
      // Gnomish Cunning, Dwarven Resilience, Fey Ancestry, Brave: Advantage by the ability, or by what a failure would give.
      const atStake = spellGives && !('error' in spellGives) && spellGives.length > 0 ? spellGives : (conditionsApplied(action) ?? castEffectOf(castSpell?.id)?.conditions ?? []);
      const spelled = targetTokens.map((token, index) => withSpeciesTrait(wardedFrom(token, sourceToken) ? { ...spellSave(campaignId, token, ability, casting), advantage: true } : spellSave(campaignId, token, ability, casting), targetSheets[index], ability, atStake));
      const saveRequest: Parameters<typeof resolveSave>[0] = {
        source: combatant(sourceToken, sourceSheet),
        ...(origin ? { origin } : {}),
        targets: targetTokens.map((token, index) => ({
          ...overcoming(resistingThisTurn(campaignId, token.id, combatant(token, targetSheets[index], getCombatState(campaignId).dodging, isRaging(campaignId, token.id)))),
          shelter: shelters[index],
          saveBonus: (() => {
            const own = saveBonusOf(token, targetSheets[index], ability);
            return own === null ? null : own + auras[index].bonus + spelled[index].bonus;
          })(),
          ...(spelled[index].advantage ? { advantage: true } : {}),
          ...(spelled[index].disadvantage ? { disadvantage: true } : {}),
          ...(spelled[index].note ? { note: spelled[index].note! } : {}),
          ...(meta?.protectedIds.has(token.id) || evoker.protectedIds.has(token.id) ? { protected: true } : {}),
          ...(meta?.heightenedId === token.id ? { disadvantage: true } : {}),
        })),
        action,
        ...(evoker.overchannel ? { maximum: true } : {}),
        ...(evoker.protectedIds.size > 0 ? { protectedBy: 'Sculpt Spells' } : {}),
        board: {
          heights: readTileHeights(map.tileHeights),
          feetPerSquare: map.feetPerSquare,
          diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
          others: tokens
            .filter((t) => !involved.has(t.id) && t.layer === sourceToken.layer && !(t.hp && t.hp.current <= 0))
            .map(bystanderOn(map)),
          scenery: sceneryBefore(sourceToken, map),
        },
      };
      // Sanctuary: a damaging spell aimed at its creature, not an area that catches it, asks its caster for a save.
      if (action.source === 'spell' && !action.area && action.save!.damage.length > 0 && resolveSave(saveRequest, () => 1).ok) {
        for (const token of targetTokens) {
          const turned = await sanctuaryRefusal(io, socket, campaignId, map.id, sourceToken, token);
          if (turned) return refuseRequest(socket, ack, turned);
        }
      }
      // Counterspell: a spell cast from the sheet can be answered before it takes effect.
      if (action.spell && resolveSave(saveRequest, () => 1).ok) {
        const countered = await offerCounterspell(io, socket, campaignId, map, tokens, sourceToken, sourceSheet, action, meta?.subtle);
        if (countered) {
          if (meta?.quickened) {
            spendBonusAction(campaignId, sourceId);
            await resendInitiativeState(io, campaignId);
          } else await spendAction(io, campaignId, sourceId, 'Magic');
          return void ack?.({ ok: true, summary: countered, countered: true, dc: action.save!.dc, ability, targets: [] });
        }
      }
      let result = resolveSave(saveRequest);
      if (!result.ok) return refuseRequest(socket, ack, result.reason);
      let rays: string[][] = [];
      // Empowered Spell: once the damage is rolled, the Sorcerer's player is asked; its lowest dice are rolled again.
      let empowered = false;
      const sorcery = sourceSheet ? resourcesOf(sourceSheet).find((entry) => entry.name === 'Sorcery Points') : undefined;
      if (
        sourceSheet &&
        action.source === 'spell' &&
        result.damage.length > 0 &&
        !evoker.overchannel &&
        knowsMetamagic(sourceSheet, 'empowered') &&
        sorcery &&
        sorcery.max - sorcery.used - (meta ? meta.cost : 0) >= 1
      ) {
        const choice = await askReaction(io, campaignId, {
          token: sourceToken,
          text: `${action.name} rolls ${result.damage.map((line) => line.rolled.total).reduce((a, b) => a + b, 0)} damage (dice ${result.damage.flatMap((line) => line.rolled.dice).join(', ')}).`,
          options: ['Empowered Spell'],
        });
        if (choice === 'Empowered Spell') {
          empowered = true;
          const sides = result.damage.map((_, index) => action.save!.damage[index]?.roll.sides);
          const rerolled = rerollLowest(result.damage.map((line) => line.rolled), sides, empoweredCount(sourceSheet));
          const first = result;
          const again = resolveSave({
            ...saveRequest,
            fixed: { damage: first.damage.map((line, index) => ({ ...line, rolled: rerolled[index] })), saves: first.targets.map((target) => ({ outcome: target.outcome })) },
          });
          if (!again.ok) return refuseRequest(socket, ack, again.reason);
          result = again;
        }
      }
      const chain = await afterSaveChain(io, campaignId, { map, tokens, saveRequest, result, targetTokens, targetSheets, auras, action, ability });
      if ('error' in chain) return refuseRequest(socket, ack, chain.error);
      result = chain.result;
      // Prismatic Spray: which ray strikes each creature, and what it does, once its save stands.
      if (castSpell?.id === 'prismatic-spray') ({ result, given: rays } = prismaticRays(result, saveRequest.targets));
      const { mightLines, defenseLines } = chain;
      const undo = await prepareUndo(campaignId, map.id, [sourceToken.characterId, ...targetTokens.map((t) => t.characterId), ...(healed ? [healed.characterId] : [])]);
      const unpaid = await payForCast(socket, campaignId, sourceToken, action.name, cast.slotLevel);
      if (unpaid) return refuseRequest(socket, ack, unpaid);
      if (listed.perDay && !(await spendDailyUse(io, campaignId, map.id, sourceId, listed.name, listed.perDay))) {
        return refuseRequest(socket, ack, `${sourceToken.name} has no use of ${listed.name} left today`);
      }
      if (listed.freeCast && !listed.freeCast.atWill && !(await spendSheetUse(campaignId, sourceToken, listed.freeCast.resource as ResourceName))) {
        return refuseRequest(socket, ack, `No use of ${listed.name} left until a Long Rest`);
      }
      // The cast stands: what the targets took after their saves is spent, once the undo is kept, so that undoing the save gives it back.
      await spendAfterSave(io, campaignId, targetTokens, chain);

      spendRecharge(campaignId, sourceId, action);
      if (action.channel) await spendSheetUse(campaignId, sourceToken, action.channel);
      if (action.presence) await spendSheetUse(campaignId, sourceToken, action.presence);
      if (action.uses) await spendSheetUse(campaignId, sourceToken, action.uses.resource, action.uses.amount);
      if (action.vibrations) await setTokenMetadata(io, campaignId, map.id, sourceId, VIBRATIONS, null);
      // Forcing a saving throw on its own turn keeps a Barbarian's Rage going.
      if (isRaging(campaignId, sourceId) && getCombatState(campaignId).currentTokenId === sourceId) keepRaging(campaignId, sourceId);
      if (meta || empowered) await spendMetamagic(campaignId, sourceToken, { cost: (meta?.cost ?? 0) + (empowered ? 1 : 0), free: meta?.free ?? false });
      const concentrating = action.spell ? findSpell(action.name) : null;
      // A new concentration ends the old, and the conditions its spell gave.
      const released = concentrating?.concentration ? await releaseSpellConditions(io, campaignId, startConcentration(campaignId, sourceId, concentrating.name)) : [];
      const keptSpell = await keepCast(io, campaignId, map.id, sourceId, action, cast.slotLevel, castNumbers(action, sourceToken, sourceSheet, parsed.data.choice));
      released.push(...(await extendCasting(io, campaignId, map.id, sourceId, action, meta)));
      // Moonbeam, Black Tentacles, Grease…: the area stays on the map, and the creatures that saved now have made this turn's save.
      const placed = zoneSpell && zoneRow ? placeZone(campaignId, zoneSpell, sourceToken, map.id, zoneCenter, { ability, dc: action.save!.dc }, cast.slotLevel ?? zoneSpell.level, wallSquares ? { wall: wallSquares } : {}) : null;
      if (placed && meta?.extended) extendZone(campaignId, placed);
      if (placed) await holdZone(io, campaignId, map.id, placed);
      if (placed && zoneRow?.oncePerTurn) for (const id of targetIds) savedThisTurn(campaignId, placed.id).add(id);
      const endured = await applyDealt(
        io,
        campaignId,
        map.id,
        result.targets.map((target, index) => ({ token: targetTokens[index], sheet: targetSheets[index], dealt: target.dealt, hp: target.hp }))
      );
      // Dark One's Blessing: each enemy that fell gives Temporary Hit Points to the Fiend Patron Warlock that felled it, or stands within 10 feet.
      endured.push(
        ...(await darkOnesBlessings(
          io,
          campaignId,
          map,
          tokens,
          sourceId,
          targetTokens.filter((token, index) => result.ok && result.targets[index].dropped && !endured.some((note) => note.startsWith(`${token.name} endures`)))
        ))
      );
      // A stat block's effect can leave a condition on each creature that fails.
      const riders: string[] = [...released];
      riders.push(...(await offerVitality(io, campaignId, map, tokens, sourceToken, sourceSheet, action, Math.max(0, ...result.targets.map((target) => target.dealt)))));
      // Invisibility and Sanctuary end on a creature that casts a spell or deals damage.
      const acted = action.source === 'spell' ? 'cast' : result.targets.some((target) => target.dealt > 0) ? 'damage' : null;
      if (acted) riders.push(...(await endedByActing(io, campaignId, map.id, sourceToken, acted)));
      // Land's Aid: the creature named regains its dice of Hit Points, after the damage.
      let restored: number | null = null;
      if (healed && action.areaHeal) {
        restored = rollDamage({ ...action.areaHeal, bonus: 0 }).total;
        await healToken(io, campaignId, map.id, healed, restored);
        riders.push(`${healed.name} regains ${restored} Hit Points (${action.areaHeal.count}d${action.areaHeal.sides})`);
      }
      if (action.source === 'statBlock') {
        const written = conditionsOnFailure(action.text ?? '');
        for (const [index, target] of result.targets.entries()) {
          if (!target.outcome.success && !target.dropped) riders.push(
            ...(await applyRiders(io, campaignId, map.id, sourceToken, targetTokens[index], written, action.save ? { ability: action.save.ability, dc: action.save.dc } : undefined))
          );
        }
      }
      // A spell of the table in spellConditions.ts: Hold Person paralyzes, Sleep incapacitates, Charm Person charms.
      if (castSpell && spellRow && spellGives && !('error' in spellGives)) {
        for (const [index, target] of result.targets.entries()) {
          if (target.outcome.success || target.dropped) continue;
          riders.push(
            ...(await applySpellConditions(io, campaignId, map.id, sourceToken, targetTokens[index], castSpell, spellRow, spellGives, { ability: action.save!.ability, dc: action.save!.dc }))
          );
        }
      }
      for (const [index, conditions] of rays.entries()) {
        if (!result.targets[index].dropped) for (const condition of conditions) riders.push(...(await applyRiders(io, campaignId, map.id, sourceToken, targetTokens[index], [{ condition }])));
      }
      riders.push(
        ...(await afterSpellSaves({
          io, campaignId, map, caster: sourceToken, targets: targetTokens, action, result, level: cast.slotLevel ?? action.followUp?.level ?? action.spell?.level ?? 0, choice: parsed.data.choice, running: keptSpell, ...(point ? { point } : {}),
        }))
      );
      // Turn Undead: an Undead that fails is Frightened and Incapacitated for 1 minute, or until it takes damage.
      // Sear Undead's damage was dealt above, before the effect began, so it does not end it.
      const turnedAgain: string[] = [];
      if (action.onlyCreatureType && action.channel) {
        for (const [index, target] of result.targets.entries()) {
          if (target.outcome.success || target.dropped) continue;
          const turned = targetTokens[index];
          for (const condition of ['Frightened', 'Incapacitated']) {
            await giveCondition(io, campaignId, map.id, turned.id, condition);
            const now = getCombatState(campaignId);
            if (now.active) {
              now.marks = [
                ...now.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === turned.id && mark.condition === condition)),
                { kind: 'condition', attackerId: sourceId, targetId: turned.id, condition, ends: 'end', turnEndsLeft: TURN_UNDEAD_TURNS, action: action.name },
              ];
              setCombatState(campaignId, now);
            }
          }
          riders.push(`${turned.name} is turned: Frightened and Incapacitated for 1 minute, or until it takes damage`);
          turnedAgain.push(`${turned.name} is no longer turned`);
        }
      }
      // Abjure Foes: a creature that fails is Frightened for 1 minute, or until it takes damage.
      if (action.untilDamaged) {
        for (const [index, target] of result.targets.entries()) {
          if (target.outcome.success || target.dropped) continue;
          const abjured = targetTokens[index];
          for (const condition of action.untilDamaged) {
            // Aura of Courage, or a raging Berserker's Mindless Rage: the condition does not take.
            const warded = auras[index].immune[condition.toLowerCase()] ?? ((await immuneWhileRaging(campaignId, abjured, condition)) ? 'Mindless Rage' : undefined);
            if (warded) {
              riders.push(`${abjured.name} is immune to the ${condition} condition (${warded})`);
              continue;
            }
            await giveCondition(io, campaignId, map.id, abjured.id, condition);
            const now = getCombatState(campaignId);
            if (now.active) {
              now.marks = [
                ...now.marks.filter((mark) => !(mark.kind === 'condition' && mark.targetId === abjured.id && mark.condition === condition)),
                { kind: 'condition', attackerId: sourceId, targetId: abjured.id, condition, ends: 'end', turnEndsLeft: ABJURE_FOES_TURNS, action: action.name },
              ];
              setCombatState(campaignId, now);
            }
            riders.push(`${abjured.name} is ${condition} for 1 minute, or until it takes damage`);
          }
        }
      }
      // Intimidating Presence: a creature that fails is Frightened, and saves again at the end of each of its turns.
      if (action.presence) {
        for (const [index, target] of result.targets.entries()) {
          if (target.outcome.success) continue;
          riders.push(
            ...(await applyRiders(io, campaignId, map.id, sourceToken, targetTokens[index], [{ condition: 'Frightened', repeats: true }], { ability: 'wis', dc: result.dc }))
          );
        }
      }
      riders.push(...mightLines);
      // Bane, Slow and Faerie Fire: what a failed save leaves on the creature while its caster concentrates.
      riders.push(...markFailedSaves(campaignId, sourceId, action, targetTokens.filter((_, index) => result.ok && !result.targets[index].outcome.success), result.dc));
      // What a failed save against an Unarmed Strike leaves the target with.
      const auraLines = auras.flatMap((aura, index) =>
        aura.bonus > 0 && aura.from ? [`${targetTokens[index].name} adds +${aura.bonus} (${aura.from}'s Aura of Protection)`] : []
      );
      // Potent Cantrip's half damage on a save is in the result; Empowered Evocation and Overchannel say what they did and cost.
      const evokerLines = [
        ...(evoker.potent && result.targets.some((target) => target.outcome.success && target.dealt > 0) ? ['Potent Cantrip'] : []),
        ...(await settleEvoker(io, campaignId, map.id, sourceToken, sourceSheet, evoker, result.targets.some((target) => target.dealt > 0))),
      ];
      // Empowered Spell is said once every later step has worked the summary out again.
      let summary = [result.summary, ...(outOfArea?.spared.values() ?? []), ...(empowered ? ['Empowered Spell'] : []), ...defenseLines, ...auraLines, ...riders, ...evokerLines, ...endured.filter((note) => !turnedAgain.includes(note))].join('; ');
      if (action.unarmed && !result.targets[0].outcome.success) {
        const [only] = targetTokens;
        if (action.unarmed === 'grapple') {
          await giveCondition(io, campaignId, map.id, only.id, 'Grappled');
          // Who grappled it, for a Grappler's Advantage against it.
          await setTokenMetadata(io, campaignId, map.id, only.id, 'grappledBy', sourceId);
        }
        if (action.unarmed === 'prone') await giveCondition(io, campaignId, map.id, only.id, 'Prone');
        const moved = action.unarmed === 'push' ? await pushToken(io, campaignId, map, sourceToken, only) : false;
        summary +=
          action.unarmed === 'grapple'
            ? `: ${only.name} is Grappled (escape DC ${result.dc})`
            : action.unarmed === 'prone'
              ? `: ${only.name} is knocked Prone`
              : moved
                ? `: ${only.name} is pushed 5 ft`
                : `: ${only.name} has nowhere to be pushed`;
      }
      if (listed.cost === 'legendary') {
        spendLegendary(campaignId, sourceId);
        await resendInitiativeState(io, campaignId);
      } else if (action.followUp?.free) {
        // The spell's own moment (its spirit strikes, its bead explodes) takes nothing of its caster's turn.
        const ended = action.followUp.ends ? runningOf(sourceToken.metadata).filter((entry) => entry.id === action.followUp!.running) : [];
        await endSpells(io, campaignId, sourceId, ended);
      } else if (action.unarmed || action.asAttack) await spendAction(io, campaignId, sourceId, 'Attack', true);
      else if (meta?.quickened) {
        spendBonusAction(campaignId, sourceId);
        await resendInitiativeState(io, campaignId);
      } else if (action.presence || (action.source === 'spell' && action.cost === 'bonusAction')) {
        spendBonusAction(campaignId, sourceId);
        await resendInitiativeState(io, campaignId);
      } else await spendAction(io, campaignId, sourceId, action.source === 'spell' || action.channel ? 'Magic' : action.name);
      const secret = hiddenFromPlayers(sourceToken) || targetTokens.some(hiddenFromPlayers);
      // An area that stays on the map shows as it appears there.
      const area = shownArea(action, sourceToken);
      const aimed = area && !placed ? { ...area, ...(point ? { at: point } : targetIds[0] ? { on: targetIds[0] } : {}) } : undefined;
      await logRoll(io, socket, campaignId, saveBreakdown(result, action), sourceToken.name, summary, secret, savePlay(map.id, sourceId, targetIds, action, result, aimed));
      commitUndo(campaignId, undo, summary);

      if (ack) {
        ack({
          ok: true,
          summary,
          dc: result.dc,
          ability: result.ability,
          targets: result.targets.map((target, index) => ({
            tokenId: targetIds[index],
            saved: target.outcome.success,
            total: target.outcome.roll?.total ?? null,
            dealt: target.dealt,
          })),
          ...(healed && restored !== null ? { healed: { tokenId: healed.id, amount: restored } } : {}),
        });
      }
      // Retaliation: a Berserker damaged from within 5 feet is asked, once the action is settled.
      for (const [index, target] of result.targets.entries()) {
        await offerHellishRebuke(io, socket, campaignId, map, sourceToken, targetTokens[index], target.dealt);
        await offerRetaliation(io, campaignId, map, sourceToken, targetTokens[index], target.dealt);
        await offerStormsThunder(io, campaignId, map, sourceToken, targetTokens[index], target.dealt);
      }
      logger.debug('combat.save', { campaignId, sourceId, targets: targetIds.length });
    } catch (error) {
      logger.error('combat.save failed', { err: error });
      refuseRequest(socket, ack, 'Failed to resolve the saving throw');
    }
  });

  /**
   * COMBAT.ZONE — Move or remove an area a spell left on the map (the fight's `zones`, rules/dnd/spellZones.ts). `op: 'move'` with `point`: Moonbeam's caster moves its Cylinder up to 60 feet as a Magic action (refused once the caster has taken its action this turn, or beyond 60 feet); the DM may move any zone that is not an Emanation round its caster, anywhere, without the action unless it is the caster's turn (Cloudkill drifting). Each creature the moved area now takes in makes its save, as the spell says ("when the spell's area moves into its space"), once a turn. `op: 'remove'`: the DM takes a zone off the map (its caster's concentration is not changed). A wall (Wall of Fire, Wall of Force…) is not moved. Answered with `{ ok: true, summary }`.
   */
  socket.on('combat.zone', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.zone', ack)) return;
      const parsed = CombatZoneSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');
      const { zoneId, op, point } = parsed.data;
      const combat = getCombatState(campaignId);
      const zone = (combat.zones ?? []).find((kept) => kept.id === zoneId);
      if (!zone) return refuseRequest(socket, ack, 'That spell area is not on the map');
      const dm = socket.role === 'DM';
      if (op === 'remove') {
        if (!dm) return refuseRequest(socket, ack, 'Only the DM can remove a spell area');
        combat.zones = combat.zones.filter((kept) => kept.id !== zoneId);
        setCombatState(campaignId, combat);
        await resendInitiativeState(io, campaignId);
        return void ack?.({ ok: true, summary: `${zone.spell} is removed from the map` });
      }
      const map = await currentMap(campaignId);
      if (!map || map.id !== zone.mapId) return refuseRequest(socket, ack, 'That spell area is not on the map on screen');
      const tokens = readTokens(map.tokens);
      const caster = tokens.find((t) => t.id === zone.casterId);
      if (!dm && !(caster && canControlToken(socket.role, caster.controlledBy, socket.userId))) {
        return refuseRequest(socket, ack, `Only the DM or ${caster?.name ?? 'its caster'}'s player can move ${zone.spell}`);
      }
      const row = zoneSpellOf(findSpell(zone.spell));
      if (!zone.center) return refuseRequest(socket, ack, `${zone.spell} moves with its caster`);
      if (zone.shape === 'wall') return refuseRequest(socket, ack, `${zone.spell} stays where it was made`);
      if (point!.x >= map.width || point!.y >= map.height) return refuseRequest(socket, ack, 'That square is off the map');
      const board = zoneBoard(map);
      const casterTurn = someoneActing(combat) && combat.currentTokenId === zone.casterId && combat.turn !== null;
      if (!dm || casterTurn) {
        if (!row?.movable) return refuseRequest(socket, ack, `${zone.spell} cannot be moved by its caster`);
        if (!withinMove(row, zone.center, point!, board)) return refuseRequest(socket, ack, `${zone.spell} moves up to ${row.movable} ft`);
        if (casterTurn && combat.turn!.action !== null && !dm) return refuseRequest(socket, ack, `${caster?.name ?? 'Its caster'} has taken its action this turn`);
      }
      const before = new Set(caughtIn(zone, tokens, board).map((t) => t.id));
      const moved: SpellZone = { ...zone, center: { x: point!.x, y: point!.y } };
      const now = getCombatState(campaignId);
      now.zones = now.zones.map((kept) => (kept.id === zoneId ? moved : kept));
      setCombatState(campaignId, now);
      if (casterTurn && row?.movable) await spendAction(io, campaignId, zone.casterId, 'Magic');
      const entered = caughtIn(moved, tokens, board).filter((t) => !before.has(t.id));
      if (row?.movesInto && entered.length > 0) await zoneStrike(io, socket, campaignId, moved, entered, `${zone.spell} moves into ${entered.map((t) => t.name).join(', ')}`);
      await resendInitiativeState(io, campaignId);
      const told = entered.filter((t) => !keptFrom(socket, t, map));
      ack?.({ ok: true, summary: `${zone.spell} moves${told.length > 0 ? ` onto ${told.map((t) => t.name).join(', ')}` : ''}` });
      logger.debug('combat.zone', { campaignId, zoneId, op });
    } catch (error) {
      logger.error('combat.zone failed', { err: error });
      refuseRequest(socket, ack, 'Failed to change the spell area');
    }
  });

  /**
   * COMBAT.DEATHSAVE — Roll a death saving throw for the character a token is bound to, at 0 Hit Points: the server rolls the d20, marks the success or failure on the sheet (two failures on a 1), revives the character with 1 Hit Point on a 20, and records the roll in the dice log. One each turn of its own while a fight runs; the DM may roll another. The DM, or the player who controls the token.
   */
  socket.on('combat.deathSave', async (data: unknown, callback?: unknown) => {
    const ack = ackFrom(callback);
    try {
      if (!socket.campaignId || !socket.userId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      const campaignId = socket.campaignId;
      if (!withinCeiling(socket, 'combat.deathSave', ack)) return;
      const parsed = CombatDeathSaveSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'Invalid request');

      const map = await currentMap(campaignId);
      if (!map) return refuseRequest(socket, ack, 'Combat is resolved for D&D campaigns, on the map on screen');
      const token = readTokens(map.tokens).find((t) => t.id === parsed.data.tokenId);
      if (!token || !canControlToken(socket.role, token.controlledBy, socket.userId)) {
        return refuseRequest(socket, ack, 'You can only act for your own token');
      }
      const characterId = token.characterId;
      if (!characterId || !(await sheetOf(token, campaignId))) {
        return refuseRequest(socket, ack, `${token.name} has no D&D character sheet to keep death saves on`);
      }
      // One each turn. The DM may roll another, to overrule.
      const ownTurn = () => {
        const combat = getCombatState(campaignId);
        return combat.active && combat.currentTokenId === token.id ? combat.turn : null;
      };
      if (ownTurn()?.deathSaved && socket.role !== 'DM') {
        return refuseRequest(socket, ack, `${token.name} has made its death save for this turn`);
      }

      // Rolled and written under the row lock, so two rolls sent at once count as two.
      const rolled = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId } });
        const sheet = (fresh?.data ?? null) as Record<string, unknown> | null;
        const hp = extractCharacterHp(DND, sheet);
        if (!fresh || !sheet || !hp) return { refusal: `${token.name} tracks no Hit Points` };
        const saves = readDeathSaves(sheet.deathSaves);
        if (!isDying(hp.current, saves)) {
          return { refusal: hp.current > 0 ? `${token.name} is not at 0 Hit Points` : `${token.name} has no more death saves to make` };
        }
        // A Champion's Survivor (Defy Death): Advantage, and an 18 or 19 counts as a 20.
        const outcome = deathSavingThrow(saves, hasLuck(sheet) ? lucky(rollDie) : rollDie, hasSurvivor(readFeatures(sheet)) ? DEFY_DEATH : mostHealing(token) ? { advantage: true } : {});
        const revived = outcome.result === 'revived';
        const next = { ...sheet, deathSaves: outcome.saves, ...(revived ? { hp: { ...(sheet.hp as object), current: 1 } } : {}) };
        const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(next) } });
        return { outcome, updated, hp: extractCharacterHp(DND, next) };
      });
      if ('refusal' in rolled) return refuseRequest(socket, ack, rolled.refusal!);

      const { outcome, updated } = rolled;
      const turnNow = ownTurn();
      if (turnNow) {
        getCombatState(campaignId).turn = { ...turnNow, deathSaved: true };
        await resendInitiativeState(io, campaignId);
      }
      await bestEffort('sheet after a death save', () =>
        emitCharacterUpdated(campaignId, updated, { characterId, userId: updated.userId, tokensChanged: false })
      );
      if (rolled.hp) io.to(campaignId).emit('character.hp.updated', { characterId, hp: rolled.hp });

      const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : what.endsWith('s') ? 'es' : 's'}`;
      const verdict =
        outcome.result === 'revived'
          ? `${outcome.natural === 20 ? 'a 20' : `${outcome.natural} (Survivor counts it as a 20)`}: back up with 1 Hit Point`
          : outcome.result === 'dead'
            ? `${outcome.natural === 1 ? 'a 1, two failures' : 'failure'}: dead`
            : outcome.result === 'stable'
              ? 'success: Stable'
              : `${outcome.natural >= 10 ? 'success' : outcome.natural === 1 ? 'a 1, two failures' : 'failure'} (${counted(outcome.saves.successes, 'success')}, ${counted(outcome.saves.failures, 'failure')})`;
      const summary = `${token.name} death save${outcome.dice ? ` (Advantage: Survivor, ${outcome.dice.join(' and ')})` : ''}: ${verdict}`;
      await logRoll(
        io,
        socket,
        campaignId,
        {
          expression: outcome.dice ? '2d20kh1' : '1d20',
          total: outcome.natural,
          breakdown: {
            expression: outcome.dice ? '2d20kh1' : '1d20',
            rolls: [{ type: 'dice' as const, notation: outcome.dice ? '2d20kh1' : '1d20', count: outcome.dice ? 2 : 1, sides: 20, results: outcome.dice ?? [outcome.natural], kept: [outcome.natural], total: outcome.natural }],
            total: outcome.natural,
            formula: `[${outcome.natural}] = ${outcome.natural}`,
          },
        },
        token.name,
        summary,
        hiddenFromPlayers(token)
      );
      if (ack) ack({ ok: true, summary, natural: outcome.natural, result: outcome.result, saves: outcome.saves });
    } catch (error) {
      logger.error('combat.deathSave failed', { err: error });
      refuseRequest(socket, ack, 'Failed to roll the death save');
    }
  });
}

function answer(ack: SocketAck | null, result: AttackResult): void {
  if (!ack) return;
  ack({
    ok: true,
    summary: result.summary,
    hit: result.outcome.hit,
    critical: result.outcome.critical,
    dealt: result.dealt,
    distanceFeet: result.distanceFeet,
    cover: result.cover,
    coverBy: result.coverBy,
    reasons: result.reasons,
  });
}
