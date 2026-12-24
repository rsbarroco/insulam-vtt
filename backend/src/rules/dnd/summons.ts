// ============================================
// The creatures spells put on the map (SRD 5.2.1)
//
// Animate Dead, Create Undead and Find Familiar use stat blocks of the
// document's monsters; Find Steed, Summon Dragon, Giant Insect and Animate
// Objects print one of their own, whose numbers come from the slot and from
// the caster. Both come out in the shape the creature library stores, worded
// as actions.ts reads them, so what is summoned attacks as any creature does.
//
// Pure: a spell, its slot, its caster's numbers and a choice in, creatures out.
// ============================================

import { allMonsters, challengeNumber, findMonster, type Monster, type MonsterEntry, type MonsterStatBlock } from './monsters';

/** What the caster's sheet brings to a summoned creature. */
export interface SummonerNumbers {
  attackBonus: number;
  saveDC: number;
  modifier: number;
}

export interface Summons {
  name: string;
  creatures: Array<{ name: string; size: number; statBlock: MonsterStatBlock }>;
  /** Gone, and not a corpse, at 0 Hit Points. */
  vanishes: boolean;
  /** Takes the place of the ones its caster has from the same spell. */
  replaces: boolean;
  /** Rounds it is under control when the spell itself is Instantaneous; null for as long as it lasts. */
  rounds?: number | null;
}

const DAY = 14400;
const signed = (n: number) => (n < 0 ? `-${Math.abs(n)}` : `+${n}`);

const isBeast = (monster: Monster) => /\bbeast\b/i.test(monster.creatureType);

/** The Beasts a familiar can look like: Challenge Rating 0. */
export const familiarForms = (): string[] =>
  allMonsters()
    .filter((monster) => isBeast(monster) && challengeNumber(monster.challengeRating) === 0)
    .map((monster) => monster.name)
    .sort((a, b) => a.localeCompare(b));

const STEEDS = ['Celestial', 'Fey', 'Fiend'] as const;
const INSECTS = ['Centipede', 'Spider', 'Wasp'] as const;
const DRAGON_BREATHS = ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'] as const;
const OBJECT_SIZES = ['Medium', 'Large', 'Huge'] as const;

/** What a summoning spell lets its caster choose, and the words it chooses from. */
export const SUMMON_CHOICES: Readonly<Record<string, { label: string; options: () => readonly string[] }>> = {
  'animate-dead': { label: 'Creature', options: () => ['Skeleton', 'Zombie'] },
  'create-undead': { label: 'Creatures', options: () => ['Ghoul', 'Ghast', 'Wight', 'Mummy'] },
  'find-familiar': { label: 'Form', options: familiarForms },
  'find-steed': { label: 'Creature type', options: () => STEEDS },
  'giant-insect': { label: 'Form', options: () => INSECTS },
  'summon-dragon': { label: 'Shared Resistance', options: () => DRAGON_BREATHS },
  'animate-objects': { label: 'Size of the objects', options: () => OBJECT_SIZES },
};

export const isSummoning = (id: string): boolean => SUMMON_CHOICES[id] !== undefined;

const block = (from: Partial<MonsterStatBlock> & Pick<MonsterStatBlock, 'creatureType' | 'ac' | 'hpMax' | 'speed' | 'abilities'>): MonsterStatBlock => ({
  alignment: 'Neutral',
  gameSystem: 'DND_5E',
  challengeRating: '0',
  xp: 0,
  ...from,
});

const multiattack = (what: string, attacks: number): MonsterEntry[] =>
  attacks > 1 ? [{ name: 'Multiattack', description: `The ${what} attacks.` }] : [];
/** Damage as a stat block writes it, which is how actions.ts reads it: "12 (1d6 + 9)". */
const dice = (count: number, sides: number, bonus = 0): string =>
  `${Math.floor((count * (sides + 1)) / 2) + bonus} (${count}d${sides}${bonus === 0 ? '' : ` ${bonus < 0 ? '-' : '+'} ${Math.abs(bonus)}`})`;
const NUMBERS = ['zero', 'one', 'two', 'three', 'four'];

function steed(level: number, type: string, by: SummonerNumbers): MonsterStatBlock {
  const damage = type === 'Celestial' ? 'Radiant' : type === 'Fey' ? 'Psychic' : 'Necrotic';
  const gift: Record<string, MonsterEntry> = {
    Fiend: {
      name: 'Fell Glare (Recharges after a Long Rest)',
      description: `Wisdom Saving Throw: DC ${by.saveDC}, one creature within 60 feet the steed can see. Failure: The target has the Frightened condition until the end of your next turn.`,
    },
    Fey: { name: 'Fey Step (Recharges after a Long Rest)', description: 'The steed teleports, along with its rider, to an unoccupied space of your choice up to 60 feet away from itself.' },
    Celestial: { name: 'Healing Touch (Recharges after a Long Rest)', description: `One creature within 5 feet of the steed regains a number of Hit Points equal to 2d8 plus ${level}.` },
  };
  return block({
    creatureType: `Large ${type}`,
    ac: 10 + level,
    hpMax: 5 + 10 * level,
    hitDice: `${level}d10`,
    speed: level >= 4 ? '60 ft., Fly 60 ft.' : '60 ft.',
    abilities: { str: 18, dex: 12, con: 14, int: 6, wis: 12, cha: 8 },
    senses: 'Passive Perception 11',
    languages: 'Telepathy 1 mile (works only with you)',
    traits: [{ name: 'Life Bond', description: 'When you regain Hit Points from a level 1+ spell, the steed regains the same number of Hit Points if you’re within 5 feet of it.' }],
    actions: [{ name: 'Otherworldly Slam', description: `Melee Attack Roll: ${signed(by.attackBonus)}, reach 5 ft. Hit: ${dice(1, 8, level)} ${damage} damage.` }],
    bonusActions: [gift[type]],
  });
}

function insect(level: number, form: string, by: SummonerNumbers): MonsterStatBlock {
  const attacks = Math.floor(level / 2);
  return block({
    creatureType: 'Large Beast',
    alignment: 'Unaligned',
    ac: 11 + level,
    hpMax: 30 + 10 * Math.max(0, level - 4),
    speed: `40 ft., Climb 40 ft.${form === 'Wasp' ? ', Fly 40 ft.' : ''}`,
    abilities: { str: 17, dex: 13, con: 15, int: 4, wis: 14, cha: 3 },
    senses: 'Darkvision 60 ft.; Passive Perception 12',
    languages: 'Understands the languages you know',
    traits: [{ name: 'Spider Climb', description: 'The insect can climb difficult surfaces, including along ceilings, without needing to make an ability check.' }],
    actions: [
      ...multiattack(`insect makes ${NUMBERS[attacks]}`, attacks),
      { name: 'Poison Jab', description: `Melee Attack Roll: ${signed(by.attackBonus)}, reach 10 ft. Hit: ${dice(1, 6, 3 + level)} Piercing damage plus ${dice(1, 4)} Poison damage.` },
      ...(form === 'Spider'
        ? [{ name: 'Web Bolt', description: `Ranged Attack Roll: ${signed(by.attackBonus)}, range 60 ft. Hit: ${dice(1, 10, 3 + level)} Bludgeoning damage, and the target’s Speed is reduced to 0 until the start of the insect’s next turn.` }]
        : []),
    ],
    ...(form === 'Centipede'
      ? {
          bonusActions: [
            {
              name: 'Venomous Spew',
              description: `Constitution Saving Throw: DC ${by.saveDC}, one creature the insect can see within 10 feet. Failure: The target has the Poisoned condition until the start of the insect’s next turn.`,
            },
          ],
        }
      : {}),
  });
}

function dragon(level: number, shared: string, by: SummonerNumbers): MonsterStatBlock {
  const attacks = Math.floor(level / 2);
  return block({
    creatureType: 'Large Dragon',
    ac: 14 + level,
    hpMax: 50 + 10 * Math.max(0, level - 5),
    speed: '30 ft., Fly 60 ft., Swim 30 ft.',
    abilities: { str: 19, dex: 14, con: 17, int: 10, wis: 14, cha: 14 },
    damageResistances: 'Acid, Cold, Fire, Lightning, Poison',
    conditionImmunities: 'Charmed, Frightened, Poisoned',
    senses: 'Blindsight 30 ft., Darkvision 60 ft.; Passive Perception 12',
    languages: 'Draconic, understands the languages you know',
    traits: [{ name: 'Shared Resistances', description: `You have Resistance to ${shared} damage until the spell ends.` }],
    actions: [
      { name: 'Multiattack', description: `The spirit makes ${NUMBERS[attacks]} Rend attacks, and it uses Breath Weapon.` },
      { name: 'Rend', description: `Melee Attack Roll: ${signed(by.attackBonus)}, reach 10 ft. Hit: ${dice(1, 6, 4 + level)} Piercing damage.` },
      { name: 'Breath Weapon', description: `Dexterity Saving Throw: DC ${by.saveDC}, each creature in a 30-foot Cone. Failure: ${dice(2, 6)} ${shared} damage. Success: Half damage.` },
    ],
  });
}

function animatedObject(level: number, size: string, by: SummonerNumbers): MonsterStatBlock {
  const more = Math.max(0, level - 5);
  const damage =
    size === 'Medium' ? dice(1 + more, 4, 3) : size === 'Large' ? dice(2 + more, 6, 3 + by.modifier) : dice(2 + more, 12, 3 + by.modifier);
  return block({
    creatureType: `${size} Construct`,
    alignment: 'Unaligned',
    ac: 15,
    hpMax: size === 'Medium' ? 10 : size === 'Large' ? 20 : 40,
    speed: '30 ft.',
    abilities: { str: 16, dex: 10, con: 10, int: 3, wis: 3, cha: 1 },
    damageImmunities: 'Poison, Psychic',
    conditionImmunities: 'Charmed, Exhaustion, Frightened, Paralyzed, Poisoned',
    senses: 'Blindsight 30 ft.; Passive Perception 6',
    languages: 'Understands the languages you know',
    actions: [{ name: 'Slam', description: `Melee Attack Roll: ${signed(by.attackBonus)}, reach 5 ft. Hit: ${damage} Force damage.` }],
  });
}

/** How many undead Create Undead animates with a slot, or null when the slot animates none of that kind. */
export function undeadMade(kind: string, slotLevel: number): number | null {
  if (kind === 'Ghoul') return Math.max(3, slotLevel - 3);
  if (kind === 'Ghast' || kind === 'Wight') return slotLevel >= 9 ? 3 : slotLevel >= 8 ? 2 : null;
  return kind === 'Mummy' && slotLevel >= 9 ? 2 : null;
}

/** What a casting puts on the map, or why it cannot. */
export function summonsOf(id: string, slotLevel: number, choice: string | undefined, by: SummonerNumbers): Summons | { error: string } {
  const row = SUMMON_CHOICES[id];
  const chosen = row?.options().find((option) => option.toLowerCase() === choice?.toLowerCase());
  if (!row || !chosen) return { error: `Choose: ${row?.label ?? 'what to summon'}` };
  const many = (name: string, count: number, size: number, statBlock: MonsterStatBlock) =>
    Array.from({ length: count }, (_, index) => ({ name: count > 1 ? `${name} ${index + 1}` : name, size, statBlock }));
  const known = (name: string) => findMonster(name)!;
  switch (id) {
    case 'animate-dead':
      return { name: chosen, creatures: many(chosen, 1 + 2 * Math.max(0, slotLevel - 3), 1, known(chosen).statBlock), vanishes: false, replaces: false, rounds: DAY };
    case 'create-undead': {
      const count = undeadMade(chosen, slotLevel);
      if (count === null) return { error: `A level ${slotLevel} slot animates no ${chosen}` };
      return { name: chosen, creatures: many(chosen, count, 1, known(chosen).statBlock), vanishes: false, replaces: false, rounds: DAY };
    }
    case 'find-familiar': {
      // "A familiar can't attack": its other actions stay.
      const own = known(chosen).statBlock;
      const actions = (own.actions ?? []).filter((action) => !/Attack Roll/i.test(action.description));
      return {
        name: chosen,
        creatures: [{ name: `${chosen} (familiar)`, size: 1, statBlock: { ...own, creatureType: own.creatureType.replace(/Beast/, 'Fey'), actions } }],
        vanishes: true, replaces: true, rounds: null,
      };
    }
    case 'find-steed':
      return { name: 'Otherworldly Steed', creatures: many('Otherworldly Steed', 1, 2, steed(slotLevel, chosen, by)), vanishes: true, replaces: true, rounds: null };
    case 'giant-insect':
      return { name: 'Giant Insect', creatures: many(`Giant ${chosen}`, 1, 2, insect(slotLevel, chosen, by)), vanishes: true, replaces: false };
    case 'summon-dragon':
      return { name: 'Draconic Spirit', creatures: many('Draconic Spirit', 1, 2, dragon(slotLevel, chosen, by)), vanishes: true, replaces: false };
    default: {
      const counts = chosen === 'Medium' ? 1 : chosen === 'Large' ? 2 : 3;
      const count = Math.floor(by.modifier / counts);
      if (count < 1) return { error: `A ${chosen} object counts as ${counts}, more than the spellcasting ability modifier allows` };
      return { name: 'Animated Object', creatures: many('Animated Object', count, chosen === 'Medium' ? 1 : chosen === 'Large' ? 2 : 3, animatedObject(slotLevel, chosen, by)), vanishes: true, replaces: false };
    }
  }
}

/** The forms Polymorph, Animal Shapes, True Polymorph and Shapechange take. */
export const TRANSFORMS: Readonly<Record<string, { save: boolean; self?: true; allows: (monster: Monster) => boolean; maxCr?: number }>> = {
  polymorph: { save: true, allows: isBeast },
  'animal-shapes': { save: false, allows: (monster) => isBeast(monster) && Math.max(monster.size.width, monster.size.height) <= 2, maxCr: 4 },
  'true-polymorph': { save: true, allows: () => true },
  shapechange: { save: false, self: true, allows: (monster) => !/\b(construct|undead)\b/i.test(monster.creatureType) },
};

/** The names a transforming spell's caster chooses from, lowest Challenge Rating first. */
export function transformForms(id: string): string[] {
  const row = TRANSFORMS[id];
  if (!row) return [];
  return allMonsters()
    .filter((monster) => row.allows(monster) && challengeNumber(monster.challengeRating) <= (row.maxCr ?? 30))
    .sort((a, b) => challengeNumber(a.challengeRating) - challengeNumber(b.challengeRating) || a.name.localeCompare(b.name))
    .map((monster) => monster.name);
}

/** The form a target of `rating` (its Challenge Rating, or its level) can take, or why it cannot. */
export function transformInto(id: string, form: string | undefined, rating: number): Monster | { error: string } {
  const monster = findMonster(form);
  const row = TRANSFORMS[id];
  if (!monster || !row?.allows(monster)) return { error: 'Choose the form it takes' };
  const cr = challengeNumber(monster.challengeRating);
  const most = row.maxCr ?? rating;
  return cr > most ? { error: `The ${monster.name} has Challenge Rating ${monster.challengeRating}, above the target’s ${most}` } : monster;
}

/** Free squares for a creature `size` squares wide, the nearest to `at` first; null when fewer than `count` are within `within` squares. */
export function freeSquares(
  at: { x: number; y: number },
  size: number,
  count: number,
  board: { width: number; height: number },
  taken: ReadonlyArray<{ x: number; y: number; width: number; height: number }>,
  within = 6
): Array<{ x: number; y: number }> | null {
  const busy = taken.map((entry) => ({ ...entry }));
  const found: Array<{ x: number; y: number }> = [];
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x + size <= board.width && y + size <= board.height &&
    !busy.some((other) => x < other.x + other.width && other.x < x + size && y < other.y + other.height && other.y < y + size);
  for (let ring = 0; ring <= within && found.length < count; ring++) {
    for (let y = at.y - ring; y <= at.y + ring && found.length < count; y++) {
      for (let x = at.x - ring; x <= at.x + ring && found.length < count; x++) {
        if (Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) !== ring || !free(x, y)) continue;
        found.push({ x, y });
        busy.push({ x, y, width: size, height: size });
      }
    }
  }
  return found.length === count ? found : null;
}
