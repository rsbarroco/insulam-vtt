// ============================================
// A starting figure from a D&D 5e sheet
//
// The species gives the body, the class the clothes and colours, and what is
// equipped the armour and what the hands hold. Everything the sheet does not
// decide (skin, hair, face) is picked by a number made from the character's
// name, species and class, so the same sheet always suggests the same figure.
// A gestalt character dresses as its first class and takes its headwear, what
// its free hand holds and its trim from the second.
// ============================================

import { findSrdArmor } from '@/utils/srdArmor';
import { findSrdWeapon, hasWeaponProperty } from '@/utils/srdWeapons';
import { COLOURS, GROUPS, type ColourRole, type GroupId } from './catalogue';
import type { FigureRecipe } from './types';

/** What is read from a sheet: every field may be missing, as on a new one. */
export interface SuggestionSheet {
  characterName?: string;
  race?: string;
  class?: string;
  inventory?: ReadonlyArray<{ name?: string; equipped?: boolean; quantity?: number }>;
  appearance?: { eyes?: string; skin?: string; hair?: string };
}

type Parts = Partial<Record<GroupId, string>>;
type Colours = Partial<Record<ColourRole, string>>;

// ── Chance that repeats ─────────────────────────────────────────────────────

/** A stream of numbers from 0 to 1 that depends only on the text. */
export function streamFrom(text: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(random: () => number, from: readonly T[]): T =>
  from[Math.min(from.length - 1, Math.floor(random() * from.length))];

/** Swatches by name: a palette is written as the names the maker shows. */
function hexOf(role: ColourRole, name: string): string {
  return (
    COLOURS[role].swatches.find((swatch) => swatch.name === name)?.hex ?? COLOURS[role].fallback
  );
}

// ── Species ─────────────────────────────────────────────────────────────────

const HUMAN_SKIN = [
  'Porcelain',
  'Fair',
  'Peach',
  'Golden',
  'Olive',
  'Tawny',
  'Brown',
  'Deep brown',
  'Ebony',
];
const HUMAN_HAIR = [
  'Black',
  'Dark brown',
  'Brown',
  'Chestnut',
  'Auburn',
  'Ginger',
  'Dark blond',
  'Blond',
  'Grey',
];
const ALL_HAIR = [
  'cropped',
  'short',
  'sidePart',
  'tousled',
  'bob',
  'long',
  'wavy',
  'curly',
  'locs',
  'ponytail',
  'braid',
  'twinBraids',
  'bun',
];

interface Species {
  match: RegExp;
  builds: readonly string[];
  skin: readonly string[];
  hair: readonly string[];
  eyes: readonly string[];
  styles: readonly string[];
  faces?: readonly string[];
  /** Fixed parts. */
  parts?: Parts;
  /** One of these beards; repeats make one more likely. */
  beards?: readonly string[];
  horns?: readonly string[];
  /** The choice written after the species, "Elf (Drow)", and what it changes. */
  choices?: ReadonlyArray<{
    match: RegExp;
    skin?: readonly string[];
    hair?: readonly string[];
    eyes?: readonly string[];
  }>;
}

const HUMAN: Species = {
  match: /human/,
  builds: ['slim', 'average', 'average', 'curvy', 'broad'],
  skin: HUMAN_SKIN,
  hair: HUMAN_HAIR,
  eyes: ['Brown', 'Hazel', 'Green', 'Blue', 'Grey'],
  styles: ALL_HAIR,
  beards: ['none', 'none', 'none', 'none', 'short', 'goatee'],
};

const SPECIES: readonly Species[] = [
  {
    match: /dragonborn/,
    builds: ['broad', 'average'],
    skin: ['Bronze', 'Gold', 'Copper', 'Brick red', 'Moss green', 'Slate blue', 'Silver'],
    hair: ['Dark brown', 'Black', 'Auburn'],
    eyes: ['Amber', 'Gold', 'Red'],
    styles: ['bald'],
    parts: { head: 'dragon', tail: 'dragon' },
    horns: ['swept', 'swept', 'curved'],
    choices: [
      { match: /\bblack/, skin: ['Charcoal'], hair: ['Violet'], eyes: ['Green'] },
      { match: /\bblue/, skin: ['Slate blue'], hair: ['Blue'] },
      { match: /\bbrass/, skin: ['Gold'], hair: ['Ginger'] },
      { match: /\bbronze/, skin: ['Bronze'], hair: ['Green'] },
      { match: /\bcopper/, skin: ['Copper'] },
      { match: /\bgold/, skin: ['Gold'], hair: ['Auburn'] },
      { match: /\bgreen/, skin: ['Deep green'], hair: ['Green'] },
      { match: /\bred/, skin: ['Brick red'], hair: ['Black'] },
      { match: /\bsilver/, skin: ['Silver'], hair: ['Blue'], eyes: ['Blue'] },
      { match: /\bwhite/, skin: ['Ice white'], hair: ['Blue'], eyes: ['Blue'] },
    ],
  },
  {
    match: /dwarf|dwarv|duergar/,
    builds: ['short'],
    skin: ['Fair', 'Peach', 'Golden', 'Tawny', 'Brown', 'Deep brown'],
    hair: ['Ginger', 'Auburn', 'Brown', 'Black', 'Grey', 'Dark blond'],
    eyes: ['Brown', 'Hazel', 'Blue', 'Grey'],
    styles: ['short', 'braid', 'twinBraids', 'sidePart', 'crest', 'bald', 'long'],
    faces: ['stern', 'weathered', 'calm', 'bold'],
    beards: ['full', 'braided', 'braided', 'full', 'none'],
  },
  {
    match: /\belf\b|elven|\bdrow\b|eladrin/,
    builds: ['slim'],
    skin: ['Porcelain', 'Fair', 'Golden', 'Tawny', 'Brown'],
    hair: ['Platinum', 'Blond', 'Chestnut', 'Black', 'Auburn'],
    eyes: ['Green', 'Blue', 'Violet', 'Hazel', 'Silver'],
    styles: ['long', 'braid', 'ponytail', 'long', 'wavy', 'bun'],
    faces: ['calm', 'gentle', 'confident', 'sly'],
    parts: { ears: 'long' },
    choices: [
      {
        match: /drow/,
        skin: ['Dusk violet', 'Charcoal'],
        hair: ['White', 'Platinum'],
        eyes: ['Red', 'Violet', 'Silver'],
      },
      {
        match: /wood/,
        skin: ['Tawny', 'Olive', 'Brown'],
        hair: ['Dark brown', 'Chestnut', 'Auburn'],
        eyes: ['Green', 'Hazel'],
      },
      {
        match: /high/,
        skin: ['Porcelain', 'Fair', 'Golden'],
        hair: ['Platinum', 'Blond', 'Black'],
        eyes: ['Gold', 'Blue', 'Silver'],
      },
    ],
  },
  {
    match: /gnome/,
    builds: ['small'],
    skin: ['Fair', 'Peach', 'Tawny', 'Brown'],
    hair: ['White', 'Pink', 'Ginger', 'Blond', 'Teal', 'Brown'],
    eyes: ['Blue', 'Green', 'Hazel', 'Violet'],
    styles: ['tousled', 'crest', 'twinBraids', 'curly', 'bun', 'tousled'],
    faces: ['cheerful', 'cheerful', 'sly', 'gentle'],
    parts: { ears: 'large' },
    beards: ['none', 'none', 'moustache', 'goatee'],
  },
  {
    match: /goliath/,
    builds: ['towering'],
    skin: ['Stone grey', 'Stone grey', 'Slate blue', 'Tawny', 'Deep brown'],
    hair: ['Black', 'Dark brown', 'Grey'],
    eyes: ['Grey', 'Blue', 'Brown', 'Silver'],
    styles: ['bald', 'crest', 'braid', 'cropped', 'ponytail'],
    faces: ['stern', 'calm', 'bold', 'confident'],
    parts: { marks: 'stone' },
  },
  {
    match: /halfling/,
    builds: ['small'],
    skin: ['Fair', 'Peach', 'Golden', 'Olive', 'Brown', 'Deep brown'],
    hair: ['Brown', 'Chestnut', 'Ginger', 'Dark blond', 'Black'],
    eyes: ['Brown', 'Hazel', 'Green'],
    styles: ['curly', 'tousled', 'curly', 'ponytail', 'short', 'wavy'],
    faces: ['cheerful', 'gentle', 'cheerful', 'sly'],
    parts: { ears: 'pointed' },
  },
  {
    match: /\borc\b|orcish|half-orc/,
    builds: ['broad', 'broad', 'curvy'],
    skin: ['Moss green', 'Deep green', 'Stone grey', 'Moss green'],
    hair: ['Black', 'Dark brown', 'Auburn'],
    eyes: ['Amber', 'Red', 'Brown', 'Gold'],
    styles: ['crest', 'ponytail', 'locs', 'braid', 'cropped', 'bun'],
    faces: ['stern', 'confident', 'calm', 'bold'],
    parts: { ears: 'pointed', tusks: 'tusks' },
    beards: ['none', 'none', 'none', 'goatee'],
  },
  {
    match: /tiefling/,
    builds: ['slim', 'average', 'curvy'],
    skin: ['Brick red', 'Wine', 'Lavender', 'Dusk violet', 'Slate blue'],
    hair: ['Black', 'Violet', 'White', 'Auburn', 'Blue'],
    eyes: ['Gold', 'Amber', 'Silver', 'Red'],
    styles: ['long', 'wavy', 'sidePart', 'bob', 'tousled', 'ponytail'],
    faces: ['sly', 'confident', 'calm', 'gentle'],
    parts: { ears: 'pointed', tail: 'thin' },
    horns: ['curved', 'ram', 'swept'],
    choices: [
      { match: /abyssal/, skin: ['Moss green', 'Wine'] },
      { match: /chthonic/, skin: ['Lavender', 'Dusk violet', 'Stone grey'] },
      { match: /infernal/, skin: ['Brick red', 'Wine'] },
    ],
  },
  HUMAN,
];

// ── Classes ─────────────────────────────────────────────────────────────────

interface ClassLook {
  outfit: string;
  /** What it wears when the sheet has nothing equipped. */
  armour: string;
  /** The look it keeps while no armour is equipped. */
  unarmoured?: string;
  cloak: string;
  headwear: readonly string[];
  main: string;
  off: string;
  faces: readonly string[];
  colours: ReadonlyArray<readonly [outfit: string, under: string, trim: string, cloak: string]>;
  gem: string;
}

const CLASSES: Readonly<Record<string, ClassLook>> = {
  barbarian: {
    outfit: 'wraps',
    armour: 'furs',
    unarmoured: 'furs',
    cloak: 'none',
    headwear: ['none', 'none', 'headband'],
    main: 'greataxe',
    off: 'none',
    faces: ['bold', 'stern'],
    colours: [
      ['Rust', 'Umber', 'Crimson', 'Umber'],
      ['Slate', 'Umber', 'Ochre', 'Crimson'],
    ],
    gem: 'Ruby',
  },
  bard: {
    outfit: 'vest',
    armour: 'none',
    cloak: 'cape',
    headwear: ['cap', 'cap', 'wideHat'],
    main: 'rapier',
    off: 'lute',
    faces: ['cheerful', 'confident', 'sly'],
    colours: [
      ['Plum', 'Cream', 'Ochre', 'Teal'],
      ['Teal', 'Cream', 'Ochre', 'Crimson'],
      ['Crimson', 'Cream', 'Ochre', 'Royal blue'],
    ],
    gem: 'Topaz',
  },
  cleric: {
    outfit: 'robe',
    armour: 'chain',
    cloak: 'none',
    headwear: ['none', 'circlet', 'none'],
    main: 'mace',
    off: 'round',
    faces: ['calm', 'gentle', 'stern'],
    colours: [
      ['Cream', 'Sky', 'Ochre', 'Royal blue'],
      ['Sky', 'Cream', 'Ochre', 'Cream'],
      ['Crimson', 'Cream', 'Ochre', 'Cream'],
    ],
    gem: 'Topaz',
  },
  druid: {
    outfit: 'robe',
    armour: 'none',
    cloak: 'fur',
    headwear: ['leaves'],
    main: 'crook',
    off: 'none',
    faces: ['calm', 'gentle', 'weathered'],
    colours: [
      ['Forest', 'Cream', 'Umber', 'Moss'],
      ['Moss', 'Umber', 'Ochre', 'Forest'],
    ],
    gem: 'Leaf',
  },
  fighter: {
    outfit: 'tunic',
    armour: 'plate',
    cloak: 'none',
    headwear: ['none', 'openHelm', 'closedHelm'],
    main: 'longsword',
    off: 'heater',
    faces: ['confident', 'stern', 'calm'],
    colours: [
      ['Crimson', 'Slate', 'Ochre', 'Crimson'],
      ['Royal blue', 'Slate', 'Ochre', 'Royal blue'],
      ['Forest', 'Umber', 'Ochre', 'Forest'],
    ],
    gem: 'Ruby',
  },
  monk: {
    outfit: 'wraps',
    armour: 'none',
    cloak: 'none',
    headwear: ['headband', 'none'],
    main: 'none',
    off: 'none',
    faces: ['calm', 'confident'],
    colours: [
      ['Ochre', 'Umber', 'Crimson', 'Crimson'],
      ['Sky', 'Cream', 'Night', 'Night'],
      ['Crimson', 'Night', 'Ochre', 'Night'],
    ],
    gem: 'Ember',
  },
  paladin: {
    outfit: 'tunic',
    armour: 'plate',
    cloak: 'cloak',
    headwear: ['none', 'circlet', 'openHelm'],
    main: 'warhammer',
    off: 'heater',
    faces: ['confident', 'calm', 'gentle'],
    colours: [
      ['Cream', 'Slate', 'Ochre', 'Royal blue'],
      ['Royal blue', 'Cream', 'Ochre', 'Cream'],
      ['Violet', 'Dove grey', 'Ochre', 'Violet'],
    ],
    gem: 'Topaz',
  },
  ranger: {
    outfit: 'tunic',
    armour: 'leather',
    cloak: 'quiver',
    headwear: ['hood', 'hood', 'none'],
    main: 'longbow',
    off: 'none',
    faces: ['calm', 'stern', 'sly'],
    colours: [
      ['Forest', 'Umber', 'Moss', 'Forest'],
      ['Moss', 'Umber', 'Cream', 'Umber'],
    ],
    gem: 'Emerald',
  },
  rogue: {
    outfit: 'tunic',
    armour: 'leather',
    cloak: 'cape',
    headwear: ['hood', 'none', 'hood'],
    main: 'dagger',
    off: 'dagger',
    faces: ['sly', 'confident'],
    colours: [
      ['Night', 'Slate', 'Crimson', 'Night'],
      ['Slate', 'Night', 'Violet', 'Plum'],
      ['Umber', 'Night', 'Teal', 'Slate'],
    ],
    gem: 'Emerald',
  },
  sorcerer: {
    outfit: 'coat',
    armour: 'none',
    cloak: 'none',
    headwear: ['circlet', 'none'],
    main: 'wand',
    off: 'orb',
    faces: ['confident', 'bold', 'sly'],
    colours: [
      ['Crimson', 'Night', 'Ochre', 'Night'],
      ['Royal blue', 'Cream', 'Sky', 'Night'],
      ['Plum', 'Cream', 'Ochre', 'Plum'],
    ],
    gem: 'Ember',
  },
  warlock: {
    outfit: 'coat',
    armour: 'none',
    cloak: 'none',
    headwear: ['hood', 'none', 'wideHat'],
    main: 'wand',
    off: 'book',
    faces: ['sly', 'stern', 'confident'],
    colours: [
      ['Night', 'Slate', 'Violet', 'Night'],
      ['Violet', 'Night', 'Moss', 'Night'],
      ['Umber', 'Night', 'Plum', 'Night'],
    ],
    gem: 'Amethyst',
  },
  wizard: {
    outfit: 'robe',
    armour: 'none',
    cloak: 'none',
    headwear: ['wizardHat', 'wizardHat', 'none'],
    main: 'staff',
    off: 'book',
    faces: ['calm', 'weathered', 'gentle'],
    colours: [
      ['Royal blue', 'Cream', 'Ochre', 'Night'],
      ['Violet', 'Cream', 'Ochre', 'Violet'],
      ['Teal', 'Cream', 'Ochre', 'Teal'],
    ],
    gem: 'Azure',
  },
};

/** For a class that is not in the reference document. */
const TRAVELLER: ClassLook = {
  outfit: 'tunic',
  armour: 'none',
  cloak: 'pack',
  headwear: ['none'],
  main: 'none',
  off: 'none',
  faces: ['calm', 'cheerful', 'confident'],
  colours: [
    ['Teal', 'Umber', 'Cream', 'Moss'],
    ['Ochre', 'Umber', 'Cream', 'Slate'],
  ],
  gem: 'Azure',
};

/** "Fighter 3 / Wizard 3" as the looks of a fighter and a wizard, in the order written. */
function looksOf(written: string): ClassLook[] {
  const text = written.toLowerCase();
  return Object.keys(CLASSES)
    .map((name) => ({ name, at: text.search(new RegExp(`\\b${name}\\b`)) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(({ name }) => CLASSES[name]);
}

// ── Equipment ───────────────────────────────────────────────────────────────

const WEAPONS: Readonly<Record<string, string>> = {
  Club: 'club',
  Dagger: 'dagger',
  Greatclub: 'greatclub',
  Handaxe: 'handaxe',
  Javelin: 'javelin',
  'Light Hammer': 'lightHammer',
  Mace: 'mace',
  Quarterstaff: 'quarterstaff',
  Sickle: 'sickle',
  Spear: 'spear',
  Dart: 'dart',
  'Light Crossbow': 'lightCrossbow',
  Shortbow: 'shortbow',
  Sling: 'sling',
  Battleaxe: 'battleaxe',
  Flail: 'flail',
  Glaive: 'glaive',
  Greataxe: 'greataxe',
  Greatsword: 'greatsword',
  Halberd: 'halberd',
  Lance: 'lance',
  Longsword: 'longsword',
  Maul: 'maul',
  Morningstar: 'morningstar',
  Pike: 'pike',
  Rapier: 'rapier',
  Scimitar: 'scimitar',
  Shortsword: 'shortsword',
  Trident: 'trident',
  Warhammer: 'warhammer',
  'War Pick': 'warPick',
  Whip: 'whip',
  Blowgun: 'blowgun',
  'Hand Crossbow': 'handCrossbow',
  'Heavy Crossbow': 'heavyCrossbow',
  Longbow: 'longbow',
  Musket: 'musket',
  Pistol: 'pistol',
};

/** The part that draws an SRD weapon. */
export const weaponPart = (name: string): string | null => {
  const weapon = findSrdWeapon(name);
  return weapon && Object.prototype.hasOwnProperty.call(WEAPONS, weapon.name)
    ? WEAPONS[weapon.name]
    : null;
};

/** Whether a main-hand part draws a weapon that leaves no hand for anything else. */
const isTwoHanded = (part: string): boolean => {
  const name = Object.keys(WEAPONS).find((weapon) => WEAPONS[weapon] === part);
  const weapon = name ? findSrdWeapon(name) : null;
  return !!weapon && hasWeaponProperty(weapon, 'two-handed');
};

const ARMOURS: Readonly<Record<string, string>> = {
  'Padded Armor': 'leather',
  'Leather Armor': 'leather',
  'Studded Leather Armor': 'leather',
  'Hide Armor': 'furs',
  'Chain Shirt': 'chain',
  'Scale Mail': 'scale',
  Breastplate: 'breastplate',
  'Half Plate Armor': 'breastplate',
  'Ring Mail': 'chain',
  'Chain Mail': 'chain',
  'Splint Armor': 'plate',
  'Plate Armor': 'plate',
};

const armourPart = (name: string): string | null => {
  const armour = findSrdArmor(name);
  return armour ? (ARMOURS[armour.name] ?? null) : null;
};

/** Off-hand twins of light weapons; another light weapon is shown as a dagger. */
const SECOND: Readonly<Record<string, string>> = {
  dagger: 'dagger',
  shortsword: 'shortsword',
  scimitar: 'scimitar',
};

// ── What the player wrote about their looks ─────────────────────────────────

const WORDS: ReadonlyArray<readonly [RegExp, Colours]> = [
  [/\bblack|raven|ebony/, { hair: 'Black', skin: 'Ebony', eyes: 'Brown' }],
  [/platinum/, { hair: 'Platinum' }],
  [/dark brown/, { hair: 'Dark brown', skin: 'Deep brown', eyes: 'Brown' }],
  [/\bbrown/, { hair: 'Brown', skin: 'Brown', eyes: 'Brown' }],
  [/chestnut/, { hair: 'Chestnut' }],
  [/auburn/, { hair: 'Auburn' }],
  [/ginger|\bred\b|copper/, { hair: 'Ginger', skin: 'Brick red', eyes: 'Red' }],
  [/blond|golden|\bgold\b/, { hair: 'Blond', skin: 'Golden', eyes: 'Gold' }],
  [/silver/, { hair: 'White', skin: 'Silver', eyes: 'Silver' }],
  [/gr[ae]y/, { hair: 'Grey', skin: 'Stone grey', eyes: 'Grey' }],
  [/white/, { hair: 'White', skin: 'Ice white' }],
  [/hazel/, { eyes: 'Hazel' }],
  [/amber|yellow/, { eyes: 'Amber' }],
  [/blue/, { hair: 'Blue', skin: 'Slate blue', eyes: 'Blue' }],
  [/green/, { hair: 'Green', skin: 'Moss green', eyes: 'Green' }],
  [/violet|purple/, { hair: 'Violet', skin: 'Lavender', eyes: 'Violet' }],
  [/pink/, { hair: 'Pink' }],
  [/\bpale|\bfair|\blight/, { skin: 'Fair' }],
  [/olive/, { skin: 'Olive' }],
  [/\btan|tawny/, { skin: 'Tawny' }],
  [/\bdark/, { hair: 'Dark brown', skin: 'Deep brown', eyes: 'Brown' }],
];

function written(role: 'skin' | 'hair' | 'eyes', text: string | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  const found = WORDS.find(([match, names]) => names[role] && match.test(lower));
  return found ? hexOf(role, found[1][role]!) : null;
}

// ── The suggestion ──────────────────────────────────────────────────────────

const recipe = (parts: Parts, colours: Colours): FigureRecipe => ({
  v: 1,
  parts: { ...parts },
  colours: { ...colours },
});

/** A starting recipe for the character on this sheet. The same sheet always gives the same recipe. */
export function suggestRecipe(sheet: SuggestionSheet): FigureRecipe {
  const race = (sheet.race ?? '').toLowerCase();
  const random = streamFrom(`${sheet.characterName ?? ''}|${race}|${sheet.class ?? ''}`);
  const species = SPECIES.find(({ match }) => match.test(race)) ?? HUMAN;
  const [look = TRAVELLER, second] = looksOf(sheet.class ?? '');

  // Drawn in a fixed order, so one choice does not shift the others.
  const build = pick(random, species.builds);
  const choice = species.choices?.find(({ match }) => match.test(race.replace(species.match, '')));
  const skin = pick(random, choice?.skin ?? species.skin);
  const hairColour = pick(random, choice?.hair ?? species.hair);
  const eyes = pick(random, choice?.eyes ?? species.eyes);
  const style = pick(random, species.styles);
  const faceRoll = random();
  const beard = pick(random, species.beards ?? ['none']);
  const horns = pick(random, species.horns ?? ['none']);
  const [outfit, under, trim, cloak] = pick(random, look.colours);
  const headwear = pick(random, (second ?? look).headwear);
  // The faces with drawn lashes are not offered with a beard.
  const faces = (species.faces ?? look.faces).filter(
    (id) => beard === 'none' || (id !== 'gentle' && id !== 'confident')
  );

  const equipped = (sheet.inventory ?? []).filter(
    (item) => item.equipped === true && item.quantity !== 0 && typeof item.name === 'string'
  );
  const names = equipped.map((item) => item.name!);
  const worn = names.map(armourPart).find((part) => part !== null) ?? null;
  const hasShield = names.some((name) => findSrdArmor(name)?.category === 'shield');
  const held = names.flatMap((name) => {
    const weapon = findSrdWeapon(name);
    const part = weaponPart(name);
    return weapon && part ? [{ weapon, part, name }] : [];
  });
  const nothing = worn === null && !hasShield && held.length === 0;

  const armour = nothing ? look.armour : (worn ?? look.unarmoured ?? 'none');

  const classFocus = [look, second]
    .map((entry) => entry?.off)
    .find((off) => off && ['lute', 'orb', 'book', 'symbol'].includes(off));
  const shieldPart = (): string =>
    look === CLASSES.druid || second === CLASSES.druid
      ? 'wooden'
      : look === CLASSES.cleric
        ? 'round'
        : 'heater';
  let main = look.main;
  let off = second && look.off === 'none' ? second.off : look.off;
  if (!nothing) {
    const first = held.find(({ weapon }) => weapon.kind === 'melee') ?? held[0];
    main = first?.part ?? 'none';
    // A caster's quarterstaff is its focus too.
    if (
      main === 'quarterstaff' &&
      (look === CLASSES.wizard || look === CLASSES.sorcerer || look === CLASSES.warlock)
    )
      main = 'staff';
    if (main === 'quarterstaff' && look === CLASSES.druid) main = 'crook';
    const twin = held.find(
      (entry) =>
        entry !== first && hasWeaponProperty(entry.weapon, 'light') && entry.weapon.kind === 'melee'
    );
    const pair =
      first &&
      equipped.some((item) => item.name === first.name && (item.quantity ?? 1) > 1) &&
      hasWeaponProperty(first.weapon, 'light');
    const twoHanded = first && hasWeaponProperty(first.weapon, 'two-handed');
    if (hasShield) off = shieldPart();
    else if (twin) off = SECOND[twin.part] ?? 'dagger';
    else if (pair) off = SECOND[first.part] ?? 'dagger';
    else off = twoHanded ? 'none' : (classFocus ?? (look === CLASSES.cleric ? 'symbol' : 'none'));
  } else {
    if (isTwoHanded(main)) off = 'none';
  }

  const parts: Parts = {
    build,
    head: 'human',
    ears: 'round',
    horns,
    tusks: 'none',
    tail: 'none',
    marks: 'none',
    face: faces.length > 0 ? pick(() => faceRoll, faces) : 'calm',
    hair: style,
    beard,
    outfit: look.outfit,
    armour,
    cloak: look.cloak === 'none' && second && second.cloak !== 'quiver' ? second.cloak : look.cloak,
    // A band round a bob looks like a helmet.
    headwear: headwear === 'headband' && style === 'bob' ? 'none' : headwear,
    main,
    off,
    ...species.parts,
  };
  // Arrows without a bow, or a bow without arrows, would look like a mistake.
  const bow = main === 'longbow' || main === 'shortbow';
  if (bow) parts.cloak = 'quiver';
  else if (parts.cloak === 'quiver') parts.cloak = 'cloak';
  // A robe under heavy armour hides its best parts.
  if (
    ['chain', 'plate', 'scale', 'breastplate', 'furs'].includes(armour) &&
    (parts.outfit === 'robe' || parts.outfit === 'coat')
  )
    parts.outfit = 'tunic';
  // Horns leave no room under a hat or helmet.
  if (
    horns !== 'none' &&
    ['wizardHat', 'wideHat', 'cap', 'closedHelm', 'openHelm', 'hood'].includes(headwear)
  )
    parts.headwear = 'none';

  return recipe(parts, {
    skin: written('skin', sheet.appearance?.skin) ?? hexOf('skin', skin),
    hair: written('hair', sheet.appearance?.hair) ?? hexOf('hair', hairColour),
    eyes: written('eyes', sheet.appearance?.eyes) ?? hexOf('eyes', eyes),
    outfit: hexOf('outfit', outfit),
    under: hexOf('under', under),
    trim: hexOf('trim', second ? second.colours[0][0] : trim),
    cloak: hexOf('cloak', cloak),
    leather: hexOf('leather', pick(random, ['Tan', 'Saddle', 'Brown', 'Dark brown'])),
    metal: hexOf('metal', 'Steel'),
    gem: hexOf('gem', (second ?? look).gem),
  });
}

/** Any figure at all, put together so that it still looks like someone. */
export function randomRecipe(random: () => number = Math.random): FigureRecipe {
  const race = pick(random, [
    'Human',
    'Human',
    'Dwarf',
    'Elf',
    'Elf (Drow)',
    'Gnome',
    'Goliath',
    'Halfling',
    'Orc',
    'Tiefling',
    'Dragonborn',
  ]);
  const start = suggestRecipe({
    characterName: String(Math.floor(random() * 1e9)),
    race,
    class: pick(random, Object.keys(CLASSES)),
  });
  const any = (group: GroupId): string => pick(random, Object.keys(GROUPS[group].parts));
  const parts: Record<string, string> = { ...start.parts, main: any('main') };
  if (isTwoHanded(parts.main)) parts.off = 'none';
  if (random() < 0.5) parts.outfit = any('outfit');
  if (random() < 0.35) parts.cloak = any('cloak');
  const colours = { ...start.colours };
  for (const role of ['outfit', 'under', 'trim', 'cloak', 'gem'] as const) {
    if (random() < 0.6) colours[role] = pick(random, COLOURS[role].swatches).hex;
  }
  return { v: 1, parts, colours };
}
