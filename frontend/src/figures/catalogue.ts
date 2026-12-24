// ============================================
// The parts a figure can be made of, group by group
//
// A recipe names one part in each group by its id. The ids are saved with
// characters: a part may be redrawn or relabelled, but its id stays.
// ============================================

import type { ColourRole, Frame } from './parts/frame';
import { ARMOUR } from './parts/armour';
import { cape, cloak, furCloak, pack, quiver } from './parts/cloaks';
import * as species from './parts/features';
import { FACES } from './parts/head';
import { HAIR } from './parts/hair';
import * as hats from './parts/headwear';
import { MAIN, OFF } from './parts/held';
import { OUTFITS } from './parts/outfits';
import { BUILDS } from './skeleton';
import type { FigureRecipe } from './types';

export type { ColourRole };

export interface PartInfo {
  label: string;
  /** Absent on a choice that draws nothing by itself. */
  draw?: (f: Frame) => void;
}

export interface PartGroup {
  label: string;
  /** What a recipe without a known part in this group is drawn with. */
  fallback: string;
  parts: Readonly<Record<string, PartInfo>>;
}

const none: PartInfo = { label: 'None' };

const labelled = (record: Readonly<Record<string, { label: string }>>): Record<string, PartInfo> =>
  Object.fromEntries(Object.entries(record).map(([id, { label }]) => [id, { label }]));

export type GroupId =
  | 'build'
  | 'head'
  | 'ears'
  | 'horns'
  | 'tusks'
  | 'tail'
  | 'marks'
  | 'face'
  | 'hair'
  | 'beard'
  | 'outfit'
  | 'armour'
  | 'cloak'
  | 'headwear'
  | 'main'
  | 'off';

export const GROUPS: Readonly<Record<GroupId, PartGroup>> = {
  build: { label: 'Build', fallback: 'average', parts: labelled(BUILDS) },
  head: {
    label: 'Head',
    fallback: 'human',
    parts: { human: { label: 'Humanoid' }, dragon: { label: 'Dragon' } },
  },
  ears: {
    label: 'Ears',
    fallback: 'round',
    parts: {
      round: { label: 'Round', draw: species.roundEars },
      pointed: { label: 'Pointed', draw: species.pointedEars },
      long: { label: 'Long and pointed', draw: species.longEars },
      large: { label: 'Large', draw: species.largeEars },
    },
  },
  horns: {
    label: 'Horns',
    fallback: 'none',
    parts: {
      none,
      small: { label: 'Small', draw: species.smallHorns },
      curved: { label: 'Curved', draw: species.curvedHorns },
      ram: { label: 'Ram', draw: species.ramHorns },
      swept: { label: 'Swept back', draw: species.sweptHorns },
    },
  },
  tusks: {
    label: 'Tusks',
    fallback: 'none',
    parts: { none, tusks: { label: 'Tusks', draw: species.tusks } },
  },
  tail: {
    label: 'Tail',
    fallback: 'none',
    parts: {
      none,
      thin: { label: 'Thin', draw: species.thinTail },
      dragon: { label: 'Dragon', draw: species.dragonTail },
    },
  },
  marks: {
    label: 'Marks',
    fallback: 'none',
    parts: {
      none,
      freckles: { label: 'Freckles', draw: species.freckles },
      scar: { label: 'Scar', draw: species.scar },
      paint: { label: 'War paint', draw: species.warPaint },
      stone: { label: 'Stone lines', draw: species.stoneLines },
      scales: { label: 'Cheek scales', draw: species.cheekScales },
    },
  },
  face: { label: 'Face', fallback: 'calm', parts: labelled(FACES) },
  hair: { label: 'Hair', fallback: 'bald', parts: HAIR },
  beard: {
    label: 'Beard',
    fallback: 'none',
    parts: {
      none,
      moustache: { label: 'Long moustache', draw: species.longMoustache },
      goatee: { label: 'Goatee', draw: species.goatee },
      short: { label: 'Short', draw: species.shortBeard },
      full: { label: 'Full', draw: species.fullBeard },
      braided: { label: 'Braided', draw: species.braidedBeard },
    },
  },
  outfit: { label: 'Outfit', fallback: 'tunic', parts: OUTFITS },
  armour: { label: 'Armour', fallback: 'none', parts: ARMOUR },
  cloak: {
    label: 'Back',
    fallback: 'none',
    parts: {
      none,
      cloak: { label: 'Long cloak', draw: cloak },
      cape: { label: 'Short cape', draw: cape },
      fur: { label: 'Fur-trimmed cloak', draw: furCloak },
      quiver: { label: 'Quiver', draw: quiver },
      pack: { label: 'Backpack', draw: pack },
    },
  },
  headwear: {
    label: 'Headwear',
    fallback: 'none',
    parts: {
      none,
      hood: { label: 'Hood', draw: hats.hood },
      wizardHat: { label: 'Pointed hat', draw: hats.wizardHat },
      wideHat: { label: 'Wide hat', draw: hats.wideHat },
      cap: { label: 'Feathered cap', draw: hats.cap },
      headband: { label: 'Headband', draw: hats.headband },
      circlet: { label: 'Circlet', draw: hats.circlet },
      leaves: { label: 'Leaf crown', draw: hats.leafCrown },
      openHelm: { label: 'Open helmet', draw: hats.openHelm },
      closedHelm: { label: 'Crested helmet', draw: hats.closedHelm },
    },
  },
  main: { label: 'Weapon hand', fallback: 'none', parts: labelled(MAIN) },
  off: { label: 'Other hand', fallback: 'none', parts: labelled(OFF) },
};

/** A record's own entry: ids and colour names come from storage, and "constructor" is not a part. */
export const own = <T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string
): T | undefined =>
  record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

export const GROUP_IDS = Object.keys(GROUPS) as GroupId[];

/** The group's part with this id, or null: an id can come from an older or newer version. */
export function findPart(group: GroupId, id: unknown): PartInfo | null {
  return typeof id === 'string' ? (own(GROUPS[group].parts, id) ?? null) : null;
}

// ── Colours ─────────────────────────────────────────────────────────────────

export interface ColourInfo {
  label: string;
  fallback: string;
  swatches: ReadonlyArray<{ name: string; hex: string }>;
}

const list = (entries: string): ColourInfo['swatches'] =>
  entries.split(', ').map((entry) => {
    const cut = entry.lastIndexOf(' ');
    return { name: entry.slice(0, cut), hex: entry.slice(cut + 1) };
  });

const CLOTH = list(
  'Crimson #a8323a, Rust #b85c34, Ochre #d19a3a, Moss #6d8045, Forest #3d6b4a, Teal #2f7a7d, Sky #5b93bd, Royal blue #3a5a9c, Violet #6a4a94, Plum #8a3f6d, Rose #c97b86, Cream #eadfc6, Dove grey #a5a2a5, Slate #5b6470, Umber #6b4a34, Night #35304a'
);

export const COLOURS: Readonly<Record<ColourRole, ColourInfo>> = {
  skin: {
    label: 'Skin',
    fallback: '#d9a077',
    swatches: list(
      'Porcelain #f8dcc8, Fair #f0c6a2, Peach #e6b088, Golden #d9a077, Olive #bd8a5c, Tawny #a56e45, Brown #875334, Deep brown #663c28, Ebony #4a2b20, Stone grey #a3a8ad, Slate blue #7189a8, Moss green #869c5e, Deep green #5a7a4e, Brick red #b8483f, Wine #8a3a5e, Lavender #a48cc4, Dusk violet #65518f, Bronze #b07a3c, Gold #d4a83f, Silver #b9c2cc, Copper #b5653a, Charcoal #5a5866, Ice white #dce8ee, Sea green #4d9a8b'
    ),
  },
  hair: {
    label: 'Hair',
    fallback: '#6b4027',
    swatches: list(
      'Black #2b2430, Dark brown #45291e, Brown #6b4027, Chestnut #8f4f2b, Auburn #a8452a, Ginger #d06f2c, Dark blond #b08544, Blond #e0b963, Platinum #f0e2bd, Grey #9b999e, White #ece9e6, Teal #2f8085, Blue #4767ab, Violet #7d53a3, Pink #d57a9d, Green #5c8a4d'
    ),
  },
  eyes: {
    label: 'Eyes',
    fallback: '#6b4526',
    swatches: list(
      'Brown #6b4526, Hazel #94783a, Green #4a8a4d, Blue #3f7fc0, Grey #7b8b98, Amber #e09a2b, Red #cc3b36, Violet #8653b8, Gold #f0c63c, Silver #c5d4de'
    ),
  },
  outfit: { label: 'Outfit', fallback: '#3a5a9c', swatches: CLOTH },
  under: { label: 'Shirt and trousers', fallback: '#eadfc6', swatches: CLOTH },
  trim: { label: 'Trim', fallback: '#d19a3a', swatches: CLOTH },
  cloak: { label: 'Cloak', fallback: '#a8323a', swatches: CLOTH },
  leather: {
    label: 'Leather and wood',
    fallback: '#7a4e30',
    swatches: list(
      'Tan #b07a48, Saddle #94602f, Brown #7a4e30, Dark brown #56382a, Oxblood #74342e, Black #3c343c, Grey #77706e, Forest #4b5b3e'
    ),
  },
  metal: {
    label: 'Metal',
    fallback: '#aeb7c2',
    swatches: list(
      'Steel #aeb7c2, Dark iron #6f7682, Black iron #4a4c58, Gold #dcae4a, Bronze #b5834a, Copper #c07750, Pale silver #d3e0ea, Verdigris #6f9c90'
    ),
  },
  gem: {
    label: 'Accent and magic',
    fallback: '#3fb0c9',
    swatches: list(
      'Azure #3fb0c9, Sapphire #3c67c9, Amethyst #9a57cf, Ruby #d43f52, Ember #ee8436, Topaz #eec247, Emerald #3fa565, Leaf #7fa83e, Pearl #e9e6f0, Shadow #4e4166'
    ),
  },
};
export const COLOUR_ROLES = Object.keys(COLOURS) as ColourRole[];

/** What the maker opens with when there is neither a saved figure nor a suggestion. */
export const PLAIN_RECIPE: FigureRecipe = {
  v: 1,
  parts: {
    ...Object.fromEntries(GROUP_IDS.map((group) => [group, GROUPS[group].fallback])),
    hair: 'short',
  },
  colours: {
    ...Object.fromEntries(COLOUR_ROLES.map((role) => [role, COLOURS[role].fallback])),
    under: '#6b4a34',
  },
};
