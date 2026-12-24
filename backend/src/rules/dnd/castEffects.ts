// ============================================
// What a spell cast through `combat.cast` does to the creature it is on,
// while it lasts (SRD 5.2.1)
//
// One row for each spell whose effect is a change to numbers the engine
// already reads: Resistance and Immunity, Advantage and Disadvantage on
// attack rolls, saves and ability checks, dice added to weapon hits, Speed,
// conditions given or kept away. The effect is an entry on the creature's
// token (`metadata.spellEffects`, see spellEffects.ts), in a fight and
// outside one; what puts it there and takes it off is runningSpells.ts.
//
// Pure: a spell in, what it changes out.
// ============================================

import type { Ability } from './conditions';
import type { DamageType } from './damage';
import { FEATURE_EFFECTS } from './timedFeatures';

/** A choice made as the spell is cast, read from the entry's `detail`. */
type Chosen = 'detail';

export interface CastEffect {
  /** Damage types it gives Resistance to; `detail`: the type chosen as it was cast. */
  resist?: readonly DamageType[] | Chosen;
  immune?: readonly DamageType[];
  /** Conditions the creature cannot get while it lasts. `fromSpells`: only from a spell. */
  wards?: { conditions: readonly string[]; fromSpells?: true; fromTypes?: readonly string[] };
  /** Attack rolls against the creature; `fromTypes`: only those of creatures of these types. */
  attackedWith?: { mode: 'Advantage' | 'Disadvantage'; fromTypes?: readonly string[] };
  /** The creature's own attack rolls. */
  attacksWith?: 'Advantage' | 'Disadvantage';
  /** Its saving throws, all of them or those with these abilities. */
  saves?: { mode: 'advantage' | 'disadvantage'; abilities?: readonly Ability[] | Chosen };
  /** Its ability checks. */
  checks?: { mode: 'advantage' | 'disadvantage'; abilities?: readonly Ability[] | Chosen };
  /** Added to checks with one skill: Pass without Trace. */
  skillBonus?: { skill: string; amount: number };
  armor?: number;
  saveBonus?: number;
  /** Damage its weapon and Unarmed Strike hits add (or, negative, lose). */
  weaponDice?: { count: number; sides: number; type?: DamageType; less?: true };
  /** Conditions its token carries while the spell lasts. */
  conditions?: readonly string[];
  /** The spell ends on the creature once it does one of these. */
  endsOn?: ReadonlyArray<'attack' | 'cast' | 'damage' | 'act'>;
  /** `fly: 'own'`: a Fly Speed equal to its Speed. */
  speed?: { add?: number; fly?: number | 'own'; climb?: true; swim?: true; walk?: number };
  /** It is not here: on another plane or shut away. It can be neither aimed at nor caught, and acts on nobody. */
  away?: string;
  /** It is off the map with it: the players are not sent its token until it comes back where it was. */
  vanishes?: true;
  /** Its saves against effects of creatures of these types: Holy Nimbus. */
  savesFrom?: { types: readonly string[]; mode: 'advantage' };
  /** Its space becomes this many squares wide while it lasts: Large Form. */
  grows?: number;
  /** Sees Invisible creatures. */
  seesInvisible?: true;
  /** Hit Points at the start of each of its turns: Regenerate. */
  regains?: number;
  /** It cannot make attacks or cast spells: Gaseous Form. */
  harmless?: true;
  /** Healing it receives is the most the dice can give: Beacon of Hope. */
  mostHealing?: true;
  /** The spell's mark on a foe: extra damage of the caster's hits, Hex's and Bestow Curse's. */
  hexed?: DamageComponentLike;
  /** Its attack rolls against the spell's caster only: Bestow Curse. */
  attacksCasterWith?: 'Disadvantage';
  /** Its attack rolls made with Strength: Ray of Enfeeblement. */
  strengthAttacksWith?: 'Disadvantage';
  /** Saved against again, with this ability, at the end of each of its turns; a success ends the spell on it. */
  repeats?: Ability;
  /** Damage a failed repeated save deals, with what a slot level above the spell's adds. */
  hurts?: DamageComponentLike & { perSlot?: number };
  /** The third success of those saves ends the spell and the third failure settles it: Contagion, Flesh to Stone. `failed`: the condition it then has instead. */
  thrice?: { failed?: string };
  /** Damage at the start of each of its turns, and the save after it that ends the spell: Searing Smite, Ensnaring Strike. */
  burns?: DamageComponentLike & { perSlot?: number; save?: Ability };
  /** It gets nothing from being Invisible: Shining Smite. */
  lit?: true;
  /** Damage each of its hits adds against a creature this near: Conjure Minor Elementals, of the type chosen. */
  near?: { feet: number; count: number; sides: number; perSlot: number };
  /** Its behaviour is rolled at the start of each of its turns: Confusion. */
  confused?: true;
}

interface DamageComponentLike {
  count: number;
  sides: number;
  type: DamageType;
}

/** The spells whose effect is on the creatures that fail their save as it is cast. */
export const FAILED_SAVE_EFFECTS: ReadonlySet<string> = new Set([
  'banishment', 'bestow-curse', 'confusion', 'contagion', 'flesh-to-stone', 'irresistible-dance', 'levitate', 'phantasmal-killer', 'ray-of-enfeeblement', 'resilient-sphere',
]);

/** The spells cast right after a hit, whose effect is on the creature hit (weaponSpells.ts). */
export const AFTER_HIT_EFFECTS: ReadonlySet<string> = new Set(['searing-smite', 'shining-smite', 'ensnaring-strike']);

const PHYSICAL_DAMAGE: readonly DamageType[] = ['bludgeoning', 'piercing', 'slashing'];
const EVERY_DAMAGE: readonly DamageType[] = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
];
/** The creature types Protection from Evil and Good keeps away. */
export const EVIL_AND_GOOD: readonly string[] = ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'];

export const CAST_EFFECTS: Readonly<Record<string, CastEffect>> = {
  'aura-of-life': { resist: ['necrotic'] },
  banishment: { away: 'in a harmless demiplane', vanishes: true, conditions: ['Incapacitated'] },
  blink: {},
  'beacon-of-hope': { saves: { mode: 'advantage', abilities: ['wis'] }, mostHealing: true },
  confusion: { confused: true, repeats: 'wis' },
  'conjure-minor-elementals': { near: { feet: 15, count: 2, sides: 8, perSlot: 1 } },
  contagion: { conditions: ['Poisoned'], saves: { mode: 'disadvantage', abilities: 'detail' }, repeats: 'con', thrice: {} },
  'death-ward': {},
  // Aberrations are not among the types this one keeps away.
  'dispel-evil-and-good': { attackedWith: { mode: 'Disadvantage', fromTypes: ['celestial', 'elemental', 'fey', 'fiend', 'undead'] } },
  'divine-favor': { weaponDice: { count: 1, sides: 4, type: 'radiant' } },
  'enhance-ability': { checks: { mode: 'advantage', abilities: 'detail' } },
  'ensnaring-strike': { conditions: ['Restrained'], burns: { count: 1, sides: 6, type: 'piercing', perSlot: 1 } },
  // It moves and sees the plane it left, so its token stays.
  etherealness: { away: 'on the Ethereal Plane' },
  'expeditious-retreat': {},
  'fire-shield': { resist: 'detail' },
  'flesh-to-stone': { conditions: ['Restrained'], repeats: 'con', thrice: { failed: 'Petrified' } },
  fly: { speed: { fly: 60 } },
  foresight: { attacksWith: 'Advantage', attackedWith: { mode: 'Disadvantage' }, saves: { mode: 'advantage' }, checks: { mode: 'advantage' } },
  'freedom-of-movement': { wards: { conditions: ['Paralyzed', 'Restrained'], fromSpells: true }, speed: { swim: true } },
  'gaseous-form': { resist: PHYSICAL_DAMAGE, wards: { conditions: ['Prone'] }, saves: { mode: 'advantage', abilities: ['str', 'dex', 'con'] }, harmless: true, speed: { walk: 0, fly: 10 } },
  'greater-invisibility': { conditions: ['Invisible'] },
  hex: { hexed: { count: 1, sides: 6, type: 'necrotic' }, checks: { mode: 'disadvantage', abilities: 'detail' } },
  'holy-aura': { saves: { mode: 'advantage' }, attackedWith: { mode: 'Disadvantage' } },
  'hunters-mark': {},
  invisibility: { conditions: ['Invisible'], endsOn: ['attack', 'cast', 'damage'] },
  'irresistible-dance': { conditions: ['Charmed'], attacksWith: 'Disadvantage', attackedWith: { mode: 'Advantage' }, saves: { mode: 'disadvantage', abilities: ['dex'] } },
  levitate: { speed: { walk: 0 } },
  longstrider: { speed: { add: 10 } },
  'magic-weapon': {},
  maze: { away: 'in a labyrinthine demiplane', vanishes: true },
  'mind-blank': { immune: ['psychic'], wards: { conditions: ['Charmed'] } },
  mislead: { conditions: ['Invisible'], endsOn: ['attack', 'cast', 'damage'] },
  'mirror-image': {},
  'pass-without-trace': { skillBonus: { skill: 'stealth', amount: 10 } },
  'phantasmal-killer': { attacksWith: 'Disadvantage', checks: { mode: 'disadvantage' }, repeats: 'wis', hurts: { count: 4, sides: 10, type: 'psychic', perSlot: 1 } },
  'protection-from-energy': { resist: 'detail' },
  'protection-from-evil-and-good': { attackedWith: { mode: 'Disadvantage', fromTypes: EVIL_AND_GOOD }, wards: { conditions: ['Charmed', 'Frightened'], fromTypes: EVIL_AND_GOOD } },
  'protection-from-poison': { resist: ['poison'] },
  'ray-of-enfeeblement': {
    strengthAttacksWith: 'Disadvantage', saves: { mode: 'disadvantage', abilities: ['str'] }, checks: { mode: 'disadvantage', abilities: ['str'] },
    weaponDice: { count: 1, sides: 8, less: true }, repeats: 'con',
  },
  regenerate: { regains: 1 },
  'resilient-sphere': { away: 'enclosed in a sphere of force' },
  sanctuary: { endsOn: ['attack', 'cast', 'damage'] },
  'searing-smite': { burns: { count: 1, sides: 6, type: 'fire', perSlot: 1, save: 'con' } },
  'see-invisibility': { seesInvisible: true },
  shillelagh: {},
  'shining-smite': { attackedWith: { mode: 'Advantage' }, lit: true },
  'spider-climb': { speed: { climb: true } },
  stoneskin: { resist: PHYSICAL_DAMAGE },
  'true-seeing': { seesInvisible: true },
  'warding-bond': { armor: 1, saveBonus: 1, resist: EVERY_DAMAGE },
};

const curse = (ability: Ability): CastEffect => ({ checks: { mode: 'disadvantage', abilities: [ability] }, saves: { mode: 'disadvantage', abilities: [ability] } });

/** The effects whose row depends on the choice made: Enlarge/Reduce, Bestow Curse. */
const BY_CHOICE: Readonly<Record<string, Readonly<Record<string, CastEffect>>>> = {
  'bestow-curse': {
    'Disadvantage with Strength': curse('str'), 'Disadvantage with Dexterity': curse('dex'), 'Disadvantage with Constitution': curse('con'),
    'Disadvantage with Intelligence': curse('int'), 'Disadvantage with Wisdom': curse('wis'), 'Disadvantage with Charisma': curse('cha'),
    'Disadvantage on attacks against you': { attacksCasterWith: 'Disadvantage' },
    '1d8 more Necrotic damage from you': { hexed: { count: 1, sides: 8, type: 'necrotic' } },
  },
  'enlarge-reduce': {
    Enlarge: { weaponDice: { count: 1, sides: 4 }, saves: { mode: 'advantage', abilities: ['str'] }, checks: { mode: 'advantage', abilities: ['str'] } },
    Reduce: { weaponDice: { count: 1, sides: 4, less: true }, saves: { mode: 'disadvantage', abilities: ['str'] }, checks: { mode: 'disadvantage', abilities: ['str'] } },
  },
};

/** Divine Word: what befalls a creature that fails its save, by the Hit Points it has; null above 50. */
export function divineWordOn(hitPoints: number): { dies: true } | { conditions: string[]; rounds: number } | null {
  if (hitPoints <= 20) return { dies: true };
  if (hitPoints <= 30) return { conditions: ['Blinded', 'Deafened', 'Stunned'], rounds: 600 };
  if (hitPoints <= 40) return { conditions: ['Blinded', 'Deafened'], rounds: 100 };
  return hitPoints <= 50 ? { conditions: ['Deafened'], rounds: 10 } : null;
}

/** What a spell does to the creature it is on, with the choice made as it was cast; null when nothing the engine keeps. */
export function castEffectOf(id: string | null | undefined, detail?: string): CastEffect | null {
  if (!id) return null;
  return BY_CHOICE[id]?.[detail ?? ''] ?? CAST_EFFECTS[id] ?? FEATURE_EFFECTS[id] ?? null;
}

/** Every spell id with an effect kept on a creature. */
export function castEffectIds(): string[] {
  return [...Object.keys(CAST_EFFECTS), ...Object.keys(BY_CHOICE)];
}

/** Damage types Fire Shield's two shields resist, by the shield chosen. */
export const FIRE_SHIELDS: Readonly<Record<string, { resists: DamageType; deals: DamageType }>> = {
  'Warm shield': { resists: 'cold', deals: 'fire' },
  'Chill shield': { resists: 'fire', deals: 'cold' },
};

const ABILITY_CODES: Readonly<Record<string, Ability>> = {
  Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha',
};

/** The ability a choice names ("Strength"), as the engine writes it. */
export function abilityOfChoice(choice: string | undefined): Ability | null {
  return (choice && ABILITY_CODES[choice]) || null;
}

/** The damage types an effect gives Resistance to, with the choice made as it was cast. */
export function resistancesOf(id: string, detail?: string): readonly DamageType[] {
  const row = CAST_EFFECTS[id] ?? FEATURE_EFFECTS[id];
  if (!row?.resist) return [];
  if (row.resist !== 'detail') return row.resist;
  if (id === 'fire-shield') return detail && FIRE_SHIELDS[detail] ? [FIRE_SHIELDS[detail].resists] : [];
  return detail ? [detail.toLowerCase() as DamageType] : [];
}

/** Whether a list of abilities (or the one chosen) takes in `ability`. */
export function covers(abilities: readonly Ability[] | Chosen | undefined, ability: Ability, detail?: string): boolean {
  if (abilities === undefined) return true;
  if (abilities === 'detail') return abilityOfChoice(detail) === ability;
  return abilities.includes(ability);
}

/** What Magic Weapon adds to attack and damage rolls at a slot level: +1, +2 from level 3, +3 from level 6. */
export function magicWeaponBonus(slotLevel: number): number {
  return slotLevel >= 6 ? 3 : slotLevel >= 3 ? 2 : 1;
}

/** Shillelagh's damage dice at a character level. */
export function shillelaghDice(level: number): { count: number; sides: number } {
  if (level >= 17) return { count: 2, sides: 6 };
  return { count: 1, sides: level >= 11 ? 12 : level >= 5 ? 10 : 8 };
}

/** Mirror Image: whether one of the images left is hit instead, a d6 for each and any 3 or higher. */
export function imageHit(images: number, roll: (sides: number) => number): { hit: boolean; dice: number[] } {
  const dice = Array.from({ length: Math.max(0, images) }, () => roll(6));
  return { hit: dice.some((die) => die >= 3), dice };
}

/** What a confused creature does on its turn, by the d10 it rolls. */
export function confusedBehaviour(rolled: number, direction: number): string {
  if (rolled === 1) return `takes no action and uses all its movement to move ${['north', 'east', 'south', 'west'][direction - 1]}`;
  if (rolled <= 6) return "doesn't move or take actions";
  if (rolled <= 8) return "doesn't move, and takes the Attack action to make one melee attack against a random creature within reach";
  return 'chooses its behavior';
}
