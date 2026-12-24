// ============================================
// What a client may send to resolve combat
// ============================================

import { z } from 'zod';
import { BRUTAL_EFFECTS } from '../rules/dnd/brutalStrike';
import { CUNNING_EFFECTS } from '../rules/dnd/cunningStrike';

const tokenId = z.string().uuid('A creature is named by its token id');

/** The damage types Transmuted Spell changes a spell's damage to. */
const TRANSMUTED = z.enum(['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder']);

/** A Sorcerer's Metamagic, chosen as the spell is cast; `targetIds` are the creatures Careful or Heightened Spell picks, `damageType` what Transmuted Spell deals instead. */
const METAMAGIC_OPTION = {
  option: z.enum(['careful', 'distant', 'extended', 'heightened', 'quickened', 'subtle', 'transmuted', 'twinned']),
  targetIds: z.array(z.string().min(1).max(100)).min(1).max(30).optional(),
  damageType: TRANSMUTED.optional(),
};
/** `also`: the second option on the same spell, while Sorcery Incarnate allows two. */
const METAMAGIC = z.object({ ...METAMAGIC_OPTION, also: z.object(METAMAGIC_OPTION).strict().optional() }).strict();
export type MetamagicChoice = z.infer<typeof METAMAGIC>;

/** `combat.actions`: whose actions to list. */
export const CombatActionsSchema = z.object({ tokenId }).strict();

/** `combat.attack`: one attack from one token against another. */
export const CombatAttackSchema = z
  .object({
    attackerId: tokenId,
    targetId: tokenId,
    /** Which of the attacker's actions, by its place in the list `combat.actions` gave. */
    action: z.number().int().min(0).max(199),
    /** Advantage or Disadvantage the table grants beyond what the server can see. */
    mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
    /** The level of the spell slot a spell is cast with; the spell's own when left out. */
    slotLevel: z.number().int().min(1).max(9).optional(),
    /** The Opportunity Attack the target's movement offered this attacker: its reaction, not its action. */
    opportunity: z.literal(true).optional(),
    /** An extra attack the weapon gives on the attacker's turn: Cleave after a hit, or the Light weapon's extra attack. `horde` is a Hunter's Horde Breaker. */
    extra: z.enum(['cleave', 'light', 'flurry', 'horde']).optional(),
    /** The attack the attacker readied against this target, made now with its reaction: `action` is then the readied one. */
    readied: z.literal(true).optional(),
    /** The stat block Legendary Action (by index) this attack is made for: it spends one use. */
    legendary: z.number().int().min(0).max(199).optional(),
    /** A Barbarian's Reckless Attack, decided with the first attack roll of its turn. */
    reckless: z.literal(true).optional(),
    /** Brutal Strike on a Reckless Attack turn: give up Advantage on this Strength attack for an extra die and this effect on a hit. */
    brutal: z.union([z.enum(BRUTAL_EFFECTS), z.array(z.enum(BRUTAL_EFFECTS)).min(1).max(2)]).optional(),
    /** Tactical Master: the mastery this attack uses in place of the weapon's own. */
    mastery: z.enum(['Push', 'Sap', 'Slow']).optional(),
    /** Cunning Strike: forgo Sneak Attack dice for this effect, or these two with Improved Cunning Strike, if Sneak Attack is dealt. */
    cunning: z.union([z.enum(CUNNING_EFFECTS), z.array(z.enum(CUNNING_EFFECTS)).min(1).max(2)]).optional(),
    /** A Sorcerer's Metamagic for a spell attack, chosen as it is cast. */
    metamagic: METAMAGIC.optional(),
    /** A Paladin's Sacred Weapon, used as it takes the Attack action: a use of Channel Divinity imbues this Melee weapon for 10 minutes. */
    sacredWeapon: z.literal(true).optional(),
    /** With a Sacred Weapon: a hit deals Radiant damage instead of the weapon's own type. */
    radiant: z.literal(true).optional(),
    /** An Evoker's Overchannel: a Wizard spell cast with a slot of level 1–5 deals its maximum damage. */
    overchannel: z.literal(true).optional(),
    /** Pact of the Blade: the damage type the Warlock's pact weapon deals instead of its own. */
    pactDamage: z.enum(['necrotic', 'psychic', 'radiant']).optional(),
    /** Another ray of the Scorching Ray this creature just cast: no slot, no action. */
    ray: z.literal(true).optional(),
    /** What a spell lets its caster choose as it is cast: Chromatic Orb's damage type. */
    choice: z.string().min(1).max(60).optional(),
  })
  .strict()
  .refine((attack) => attack.attackerId !== attack.targetId, { message: 'A creature cannot attack itself' });

/** `combat.save`: an action that calls for a saving throw, against one or more tokens. */
export const CombatSaveSchema = z
  .object({
    sourceId: tokenId,
    /** Empty only for a spell that leaves an area on the map with nothing to roll as it is cast (Spirit Guardians, Web). */
    targetIds: z.array(tokenId).max(30),
    /** Which of the creature's actions, by its place in the list `combat.actions` gave. */
    action: z.number().int().min(0).max(199),
    /** The level of the spell slot a spell is cast with; the spell's own when left out. */
    slotLevel: z.number().int().min(1).max(9).optional(),
    /** The empty square an area is aimed at: it must be within the action's range. */
    point: z.object({ x: z.number().int().min(0).max(1000), y: z.number().int().min(0).max(1000) }).strict().optional(),
    /** A Sorcerer's Metamagic, chosen as the spell is cast; `targetIds` are the creatures Careful or Heightened Spell picks. */
    metamagic: METAMAGIC.optional(),
    /** Land's Aid: the creature in the area that regains Hit Points. */
    healId: tokenId.optional(),
    /** An Evoker's Sculpt Spells: the other creatures of an Evocation spell that succeed on the save and take no damage. */
    sculpt: z.object({ targetIds: z.array(tokenId).min(1).max(10) }).strict().optional(),
    /** An Evoker's Overchannel: a Wizard spell cast with a slot of level 1–5 deals its maximum damage. */
    overchannel: z.literal(true).optional(),
    /** Magic Missile: how many darts strike each of `targetIds`, in the same order; all at the one target when left out. */
    darts: z.array(z.number().int().min(1).max(11)).min(1).max(11).optional(),
    /** The condition a spell that lets its caster choose one gives (Blindness/Deafness: Blinded or Deafened). */
    condition: z.enum(['Blinded', 'Deafened']).optional(),
    /** What a spell lets its caster choose as it is cast: Command's word, Bestow Curse's curse, Eyebite's effect. */
    choice: z.string().min(1).max(60).optional(),
    /** A spell that leaves an area (spellZones.ts): the creatures Spirit Guardians spares, and its Necrotic damage for an evil caster. */
    zone: z
      .object({
        spared: z.array(tokenId).min(1).max(30).optional(),
        damageType: z.literal('necrotic').optional(),
        /**
         * A wall spell (Wall of Fire, Blade Barrier, Wall of Force…): a line from `point` to `to`, or a ring round
         * `point` of `radiusFeet`; `side` is Wall of Fire's burning side.
         */
        wall: z
          .object({
            to: z.object({ x: z.number().int().min(0).max(1000), y: z.number().int().min(0).max(1000) }).strict().optional(),
            radiusFeet: z.number().int().min(1).max(100).optional(),
            side: z.enum(['north', 'south', 'east', 'west', 'inside', 'outside']).optional(),
          })
          .strict()
          .refine((wall) => (wall.to === undefined) !== (wall.radiusFeet === undefined), { message: 'A wall is a line to a square or a ring of a radius' })
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((save) => new Set(save.targetIds).size === save.targetIds.length, { message: 'A target is named twice' })
  .refine((save) => save.darts === undefined || save.darts.length === save.targetIds.length, { message: 'Give the darts of each target' });

/** `combat.zone`: move a spell's area to a square (Moonbeam), or remove it (the DM). */
export const CombatZoneSchema = z
  .object({
    zoneId: z.string().min(1).max(100),
    op: z.enum(['move', 'remove']),
    point: z.object({ x: z.number().int().min(0).max(1000), y: z.number().int().min(0).max(1000) }).strict().optional(),
  })
  .strict()
  .refine((zone) => zone.op !== 'move' || zone.point !== undefined, { message: 'Say where the area moves' });

/** `combat.fall`: a token that has fallen, and how far in feet. */
export const CombatFallSchema = z.object({ tokenId, feet: z.number().int().min(10).max(5000) }).strict();

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const SKILLS = [
  'acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation',
  'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival',
] as const;

/**
 * `combat.check`: an ability check a token makes. One of a skill, a bare
 * ability, or the Hide action (a Dexterity (Stealth) check against DC 15).
 * `save` makes it a saving throw the table calls for, with nothing behind it
 * but the DC: a slippery ledge, a cold room.
 */
export const CombatCheckSchema = z
  .object({
    tokenId,
    skill: z.enum(SKILLS).optional(),
    ability: z.enum(ABILITIES).optional(),
    /** The Hide action: Stealth against DC 15, and the Invisible condition on a success. */
    hide: z.literal(true).optional(),
    /** With `hide`: taken as a Bonus Action through Cunning Action. With `skill: 'sleightOfHand'`: a Thief's Fast Hands. */
    bonusAction: z.literal(true).optional(),
    /** First aid: the Help action on this creature at 0 Hit Points, a Medicine check of DC 10 that makes it Stable. */
    firstAid: tokenId.optional(),
    /** The Difficulty Class, when the table set one. */
    dc: z.number().int().min(1).max(40).optional(),
    mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
    /** In place of a check: a saving throw with this ability, against `dc`. */
    save: z.enum(ABILITIES).optional(),
    /** The DM calls for the roll: the token's player is asked to make it, and the roll waits for them. */
    ask: z.literal(true).optional(),
  })
  .strict()
  .refine((check) => [check.skill, check.ability, check.hide, check.save, check.firstAid].filter((given) => given !== undefined).length === 1, {
    message: 'A check names one skill, one ability, the Hide action, or a creature to give first aid to',
  })
  .refine((check) => !(check.firstAid && (check.dc !== undefined || check.bonusAction || check.ask)), { message: 'First aid is the Help action, with its own DC' })
  .refine((check) => check.save === undefined || check.dc !== undefined, { message: 'A saving throw needs a DC' })
  .refine((check) => !(check.hide && check.dc !== undefined), { message: 'The Hide action has its own DC' });

/** `combat.rest`: a character rests. `short` spends one Hit Point Die, `shortFinish` ends a Short Rest; `long` is the DM's to give. `magicalCunning` is a Warlock's rite that regains Pact Magic slots. A `long` rest may instead name a token with no character (`tokenId`), or every such token on the current map (`allTokens`). */
export const CombatRestSchema = z
  .object({
    characterId: z.string().uuid('A character is named by its id').optional(),
    /** With `long`: a token with no character sheet (a stat-block creature) on the current map. */
    tokenId: tokenId.optional(),
    /** With `long`: every token with no character sheet on the current map. */
    allTokens: z.literal(true).optional(),
    kind: z.enum(['short', 'shortFinish', 'long', 'magicalCunning']),
    /** With `shortFinish`: a Wizard's Arcane Recovery or a Land Druid's Natural Recovery, the levels of the slots it recovers (one entry per slot). */
    recover: z.array(z.number().int().min(1).max(9)).min(1).max(20).optional(),
    /** With `shortFinish`: a Sorcerer's Sorcerous Restoration, Sorcery Points regained. */
    restore: z.literal(true).optional(),
    /** The DM means the rest for a character at 0 Hit Points, who cannot start one otherwise. */
    evenAtZero: z.literal(true).optional(),
    /** With `long`: the DM means it for a character who is dead, who is left out otherwise. */
    raiseDead: z.literal(true).optional(),
  })
  .strict()
  .refine((rest) => rest.raiseDead === undefined || (rest.kind === 'long' && rest.characterId !== undefined), { message: 'Only a character’s Long Rest raises the dead' })
  .refine((rest) => rest.recover === undefined || rest.kind === 'shortFinish', { message: 'Arcane Recovery is used as a Short Rest ends' })
  .refine((rest) => rest.restore === undefined || rest.kind === 'shortFinish', { message: 'Sorcerous Restoration is used as a Short Rest ends' })
  .refine((rest) => [rest.characterId, rest.tokenId, rest.allTokens].filter((given) => given !== undefined).length === 1, {
    message: 'A rest names one character, one token, or all the creatures on the map',
  })
  .refine((rest) => rest.characterId !== undefined || rest.kind === 'long', { message: 'A token without a character takes only a Long Rest' });

const LAY_ON_HANDS_CURE = z.enum(['Poisoned', 'Blinded', 'Charmed', 'Deafened', 'Frightened', 'Paralyzed', 'Stunned']);

/** `combat.feature`: a token's character uses a class feature with a number of uses. */
export const CombatFeatureSchema = z
  .object({
    tokenId,
    feature: z.enum([
      'Second Wind',
      'Action Surge',
      'Rage',
      'End Rage',
      'Extend Rage',
      'Persistent Rage',
      'Bardic Inspiration',
      'Channel Divinity',
      'Wild Shape',
      'Focus Points',
      'Sorcery Points',
      'Favored Enemy',
      'Lay on Hands',
      'Cunning Action',
      'Flurry of Blows',
      'Patient Defense',
      'Step of the Wind',
      'Adrenaline Rush',
      'End Wild Shape',
      'Wholeness of Body',
      'Steady Aim',
      'Wild Resurgence',
      'Wild Companion',
      'Tireless',
      "Nature's Veil",
      'Font of Magic',
      'Innate Sorcery',
      'Font of Inspiration',
      'Fiendish Vigor',
      'Heroic Inspiration',
      'Spend Heroic Inspiration',
      'Haste',
    ]),
    /** Font of Magic: the level of the spell slot created from Sorcery Points (a Bonus Action). */
    create: z.number().int().min(1).max(5).optional(),
    /** Font of Magic: the level of the spell slot converted into Sorcery Points (no action). */
    convert: z.number().int().min(1).max(9).optional(),
    /** Cunning Action: the action it takes as a Bonus Action (Hide is `combat.check` with `bonusAction`). Haste: what its additional action is; the attack or the Hide itself comes next, with `combat.attack` or `combat.check`. */
    as: z.enum(['Dash', 'Disengage', 'Attack', 'Hide', 'Utilize']).optional(),
    /** Patient Defense, Step of the Wind: spend a Focus Point for the stronger use. */
    focus: z.literal(true).optional(),
    /** How many points of Focus Points, Sorcery Points or Lay on Hands; other features spend one use. */
    amount: z.number().int().min(1).max(100).optional(),
    /** Lay on Hands: the creature touched, the user itself when left out. Bardic Inspiration: the creature inspired. */
    targetId: tokenId.optional(),
    /** Wild Resurgence: the level of the spell slot expended for a use of Wild Shape (left out: a use for a level 1 slot). Wild Companion: the slot Find Familiar is cast with (left out: a use of Wild Shape). Font of Inspiration: the level of the spell slot expended to regain a use of Bardic Inspiration. */
    slotLevel: z.number().int().min(1).max(9).optional(),
    /** Wild Shape: the Beast whose form the Druid takes, by name. */
    form: z.string().trim().min(1).max(60).optional(),
    /** Lay on Hands: spend 5 points to end a condition, Poisoned or one of Restoring Touch's, or several at 5 points each; with `amount` it heals too. */
    cure: z.union([LAY_ON_HANDS_CURE, z.array(LAY_ON_HANDS_CURE).min(1).max(7)]).optional(),
  })
  .strict()
  .refine((use) => (use.feature === 'Font of Magic') === ((use.create === undefined) !== (use.convert === undefined)), {
    message: 'Font of Magic creates a spell slot or converts one',
  });

/** `combat.help`: the helper, and the enemy within 5 feet it distracts. */
export const CombatHelpSchema = z.object({ helperId: tokenId, targetId: tokenId }).strict();

/** `combat.ready`: the acting token readies one of its attacks against a creature, for a trigger it names. */
export const CombatReadySchema = z
  .object({
    tokenId,
    targetId: tokenId,
    action: z.number().int().min(0).max(199),
    trigger: z.string().trim().min(1).max(200),
  })
  .strict();

/** `combat.concentrate`: a token's caster starts concentrating on a spell it has, or ends its concentration. */
export const CombatConcentrateSchema = z
  .object({
    tokenId,
    spell: z.string().trim().min(1).max(100).optional(),
    end: z.literal(true).optional(),
    /** Hunter's Mark: the creature it marks. */
    targetId: tokenId.optional(),
  })
  .strict()
  .refine((value) => (value.spell === undefined) !== (value.end === undefined), { message: 'Give a spell to concentrate on, or end' });

/**
 * `combat.heal`: a caster casts one of its healing spells on a creature, at a slot level; or, with `shares`, divides
 * Preserve Life's Hit Points among creatures; or, with `targetIds`, casts a spell that helps the creatures it chooses
 * (Bless, Shield of Faith, Haste, Mage Armor, Aid…), with Guidance's `skill` or Resistance's `damageType`.
 */
export const CombatHealSchema = z
  .object({
    casterId: tokenId,
    targetId: tokenId.optional(),
    action: z.number().int().min(0).max(199),
    slotLevel: z.number().int().min(1).max(9).optional(),
    shares: z
      .array(z.object({ targetId: tokenId, amount: z.number().int().min(1).max(100) }).strict())
      .min(1)
      .max(20)
      .optional(),
    targetIds: z.array(tokenId).max(20).optional(),
    skill: z.string().min(1).max(40).optional(),
    damageType: z.string().min(1).max(20).optional(),
    metamagic: METAMAGIC.optional(),
  })
  .strict()
  .refine(
    (data) => [data.targetId, data.shares, data.targetIds].filter((value) => value !== undefined).length === 1,
    'Send the creature healed, the shares of Preserve Life, or the creatures the spell chooses'
  )
  .refine((data) => data.shares === undefined || data.slotLevel === undefined, 'Preserve Life takes no spell slot');

/**
 * `combat.cast`: a spell cast by its place in `combat.actions`, on creatures (`targetIds`) or a square (`point`), with
 * the `choice` made as it is cast; or, with `end`, one of the caster's running spells ended.
 */
export const CombatCastSchema = z
  .object({
    casterId: tokenId,
    action: z.number().int().min(0).max(299).optional(),
    slotLevel: z.number().int().min(1).max(9).optional(),
    targetIds: z.array(tokenId).max(20).optional(),
    point: z.object({ x: z.number().int().min(0).max(10000), y: z.number().int().min(0).max(10000) }).strict().optional(),
    choice: z.string().min(1).max(60).optional(),
    ritual: z.boolean().optional(),
    metamagic: METAMAGIC.optional(),
    end: z.string().min(1).max(64).optional(),
  })
  .strict()
  .refine((data) => (data.action === undefined) !== (data.end === undefined), 'Send the spell to cast, or the one to end');

/** `combat.undo`: no payload; the last resolved combat action is undone. */
export const CombatUndoSchema = z.object({}).strict();

/** `combat.react`: the answer to a `combat.prompt`, the feature used or null for none. */
export const CombatReactSchema = z
  .object({
    promptId: z.string().uuid('A question is named by its id'),
    choice: z.string().min(1).max(60).nullable(),
  })
  .strict();

/** `combat.stand`: the Prone token that gets up. */
export const CombatStandSchema = z.object({ tokenId }).strict();

/** `combat.deathSave`: the token whose character rolls a death saving throw. */
export const CombatDeathSaveSchema = z.object({ tokenId }).strict();
