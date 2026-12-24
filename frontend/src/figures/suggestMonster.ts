// ============================================
// A figure for a creature that was given none
//
// Every stat block of the reference document has its own line in
// monsterTable.ts. A creature of someone's own is dressed by what its name
// says it is (a "Goblin Cook" is a goblin), and failing that by its type.
//
// Pure, and the same answer for the same creature every time, so nothing is
// stored: every screen works it out from what it was sent of the token.
// ============================================

import { MONSTER_ROWS } from './monsterTable';
import type { FigureRecipe, MadeFigure } from './types';

const pairs = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split(' ')
      .filter(Boolean)
      .map((entry) => entry.split('='))
  );

function toFigure(parts: string, colours: string): MadeFigure {
  const [body, ...rest] = parts.split(' ');
  const recipe: FigureRecipe = {
    v: 1,
    parts: { body, ...pairs(rest.join(' ')) },
    colours: pairs(colours),
  };
  return { kind: 'made', recipe };
}

/** Lower case, plain apostrophes and single spaces, so a retyped name is still found. */
const plain = (name: string): string =>
  name.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();

const BY_NAME = new Map<string, MadeFigure>(
  MONSTER_ROWS.map(([name, parts, colours]) => [plain(name), toFigure(parts, colours)])
);
/** Every drawn creature with what it is called, in the order of the alphabet: the DM's to choose from. */
export const DRAWN_CREATURES: ReadonlyArray<{ name: string; figure: MadeFigure }> = MONSTER_ROWS.map(
  ([name]) => ({ name, figure: BY_NAME.get(plain(name))! })
).sort((a, b) => a.name.localeCompare(b.name));
// The dragon Summon Dragon calls is a spirit, and no ghost.
BY_NAME.set('draconic spirit', BY_NAME.get('young silver dragon')!);

/**
 * Words that say what a creature is, and the line that stands for them. The
 * last word of a name is the one that counts: a "Wolf Rider" is not a wolf.
 */
const FAMILIES: Readonly<Record<string, string>> = {
  goblin: 'Goblin Warrior',
  hobgoblin: 'Hobgoblin Warrior',
  bugbear: 'Bugbear Warrior',
  kobold: 'Kobold Warrior',
  gnoll: 'Gnoll Warrior',
  sahuagin: 'Sahuagin Warrior',
  merfolk: 'Merfolk Skirmisher',
  centaur: 'Centaur Trooper',
  minotaur: 'Minotaur of Baphomet',
  azer: 'Azer Sentinel',
  skeleton: 'Skeleton',
  zombie: 'Zombie',
  ghoul: 'Ghoul',
  vampire: 'Vampire',
  lich: 'Lich',
  mummy: 'Mummy',
  ghost: 'Ghost',
  spirit: 'Ghost',
  wraith: 'Wraith',
  shade: 'Shadow',
  giant: 'Hill Giant',
  ogre: 'Ogre',
  troll: 'Troll',
  hag: 'Green Hag',
  imp: 'Imp',
  mephit: 'Dust Mephit',
  demon: 'Vrock',
  devil: 'Horned Devil',
  angel: 'Deva',
  naga: 'Guardian Naga',
  dragon: 'Adult Red Dragon',
  wyrmling: 'Red Dragon Wyrmling',
  wyvern: 'Wyvern',
  hydra: 'Hydra',
  drake: 'Young Green Dragon',
  golem: 'Stone Golem',
  elemental: 'Earth Elemental',
  ooze: 'Gray Ooze',
  slime: 'Ochre Jelly',
  jelly: 'Ochre Jelly',
  pudding: 'Black Pudding',
  wolf: 'Wolf',
  dog: 'Mastiff',
  hound: 'Mastiff',
  cat: 'Cat',
  lion: 'Lion',
  tiger: 'Tiger',
  panther: 'Panther',
  bear: 'Brown Bear',
  boar: 'Boar',
  pig: 'Boar',
  horse: 'Riding Horse',
  steed: 'Warhorse',
  pony: 'Pony',
  mule: 'Mule',
  deer: 'Deer',
  stag: 'Elk',
  goat: 'Goat',
  camel: 'Camel',
  bull: 'Gorgon',
  rat: 'Rat',
  weasel: 'Weasel',
  badger: 'Badger',
  spider: 'Giant Spider',
  scorpion: 'Giant Scorpion',
  centipede: 'Giant Centipede',
  beetle: 'Giant Fire Beetle',
  wasp: 'Giant Wasp',
  crab: 'Giant Crab',
  snake: 'Constrictor Snake',
  serpent: 'Giant Venomous Snake',
  worm: 'Purple Worm',
  lizard: 'Giant Lizard',
  crocodile: 'Crocodile',
  frog: 'Giant Frog',
  toad: 'Giant Toad',
  shark: 'Hunter Shark',
  whale: 'Killer Whale',
  octopus: 'Giant Octopus',
  ape: 'Ape',
  gorilla: 'Ape',
  bat: 'Giant Bat',
  hawk: 'Hawk',
  eagle: 'Eagle',
  owl: 'Owl',
  raven: 'Raven',
  crow: 'Raven',
  vulture: 'Vulture',
  griffon: 'Griffon',
  griffin: 'Griffon',
  pegasus: 'Pegasus',
  unicorn: 'Unicorn',
  sphinx: 'Sphinx of Valor',
  treant: 'Treant',
  tree: 'Awakened Tree',
  shrub: 'Awakened Shrub',
  fungus: 'Violet Fungus',
  bandit: 'Bandit',
  thug: 'Tough',
  cultist: 'Cultist',
  guard: 'Guard',
  guardsman: 'Guard',
  soldier: 'Warrior Infantry',
  knight: 'Knight',
  noble: 'Noble',
  pirate: 'Pirate',
  priest: 'Priest',
  priestess: 'Priest',
  druid: 'Druid',
  mage: 'Mage',
  wizard: 'Mage',
  scout: 'Scout',
  spy: 'Spy',
  assassin: 'Assassin',
  commoner: 'Commoner',
  villager: 'Commoner',
  berserker: 'Berserker',
  gladiator: 'Gladiator',
  werewolf: 'Werewolf',
  dinosaur: 'Allosaurus',
  mimic: 'Mimic',
  swarm: 'Swarm of Insects',
};

/** What stands for a creature known only by its type. */
const BY_TYPE: Readonly<Record<string, string>> = {
  aberration: 'Gibbering Mouther',
  beast: 'Wolf',
  celestial: 'Deva',
  construct: 'Stone Golem',
  dragon: 'Adult Green Dragon',
  elemental: 'Earth Elemental',
  fey: 'Satyr',
  fiend: 'Barbed Devil',
  giant: 'Hill Giant',
  humanoid: 'Commoner',
  monstrosity: 'Owlbear',
  ooze: 'Ochre Jelly',
  plant: 'Shambling Mound',
  undead: 'Zombie',
};

/** What of a creature is looked at. A player's screen has only the name of one they do not control. */
export interface Creature {
  name: string;
  /** "Medium Fey (Goblinoid)": size, type and tags as a stat block writes them. */
  creatureType?: string | null;
}

export interface MonsterSuggestion {
  figure: MadeFigure;
  /** Whether it was found by its own name, by a word of it, or only by its type. */
  by: 'name' | 'family' | 'type';
}

const found = (name: string, by: MonsterSuggestion['by']): MonsterSuggestion | null => {
  const figure = BY_NAME.get(plain(name));
  return figure ? { figure, by } : null;
};

/** The words of a name that count, without a number or a note after it: "Goblin 3", "Wolf (hurt)". */
const wordsOf = (name: string): string[] =>
  plain(name.replace(/\([^)]*\)/g, ' '))
    .split(/[^\p{L}'-]+/u)
    .filter((word) => word.length > 1);

const singular = (word: string): string[] =>
  word.endsWith('ves')
    ? [word, `${word.slice(0, -3)}f`]
    : word.endsWith('s')
      ? [word, word.slice(0, -1)]
      : [word];

/** Folk whose name goes before their calling: a "Goblin Cook" is a goblin first. */
const PEOPLES =
  /^(goblin|hobgoblin|bugbear|kobold|gnoll|sahuagin|merfolk|centaur|minotaur|azer|skeleton|zombie|ghoul|vampire|ogre|troll|giant)$/;

/** The line a word of a name stands for, whether it is one or many of them. */
function familyOf(word: string): string | null {
  const form = singular(word).find((one) => Object.prototype.hasOwnProperty.call(FAMILIES, one));
  return form ? FAMILIES[form] : null;
}

export function suggestMonster({ name, creatureType }: Creature): MonsterSuggestion | null {
  const whole = found(name, 'name');
  if (whole) return whole;

  // "Goblin Warrior 2", "Adult Red Dragon of the Peak": a known name, and more.
  const words = wordsOf(name);
  for (let count = words.length; count > 0; count--) {
    if (count === 1 && words.length > 1) break;
    const known = found(words.slice(0, count).join(' '), 'name');
    if (known) return known;
  }

  // What comes after "of" says whose it is or where from, not what it is.
  const of = words.findIndex((word) => word === 'of' || word === 'from');
  const says = of > 0 ? words.slice(0, of) : words;
  const people = says.find((word) => singular(word).some((form) => PEOPLES.test(form)));
  for (const word of [people, says[says.length - 1]]) {
    const family = word && familyOf(word);
    if (family) return found(family, 'family');
  }

  const type = (creatureType ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .flatMap(singular)
    .find((word) => Object.prototype.hasOwnProperty.call(BY_TYPE, word));
  return type ? found(BY_TYPE[type], 'type') : null;
}
