// ============================================
// The eighteen skills, tools and languages, by the D&D rules
//
// SRD 5.2.1: the skills with the ability each uses ("Playing the Game"), the
// tools of the "Equipment" chapter with the kinds of Artisan's Tools, Gaming
// Set and Musical Instrument, and the Standard and Rare Languages tables of
// "Character Creation". What a feature or a background lets a character
// choose is chosen from these (featureChoices.ts).
//
// Pure.
// ============================================

import type { ClassName } from './advancement';
import type { Ability } from './conditions';
import { findClass } from './classes';

/** The eighteen skills as the sheet keys them, with the ability each uses. */
export const SKILLS = {
  acrobatics: 'dex', animalHandling: 'wis', arcana: 'int', athletics: 'str', deception: 'cha', history: 'int',
  insight: 'wis', intimidation: 'cha', investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleightOfHand: 'dex', stealth: 'dex', survival: 'wis',
} as const satisfies Record<string, Ability>;
export type Skill = keyof typeof SKILLS;
export const SKILL_KEYS = Object.keys(SKILLS) as Skill[];

/** "Sleight of Hand" as the sheet's key, or null for a name that is not a skill. */
export function skillKey(name: string): Skill | null {
  const key = name.trim().toLowerCase().replace(/\s+(\w)/g, (_, letter: string) => letter.toUpperCase());
  return key in SKILLS ? (key as Skill) : null;
}

/** "sleightOfHand" as the document prints it: "Sleight of Hand". */
export function skillLabel(skill: Skill): string {
  const words = skill.replace(/([A-Z])/g, ' $1').split(' ');
  return words.map((word) => (word === 'Of' ? 'of' : word[0].toUpperCase() + word.slice(1))).join(' ');
}

/** How many skills each class lets its character choose: the "Choose 2:" of its Core Traits. */
export function classSkillChoices(name: ClassName): { count: number; among: Skill[] | 'any' } {
  const text = findClass(name)?.coreTraits['Skill Proficiencies'] ?? '';
  const count = Number(/Choose (?:any )?(\d)/.exec(text)?.[1] ?? 0);
  const list = /Choose \d: (.*)$/.exec(text);
  if (!list) return { count, among: 'any' };
  const among = list[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(skillKey).filter((skill): skill is Skill => skill !== null);
  return { count, among };
}

export const ARTISANS_TOOLS = [
  'Alchemist’s Supplies', 'Brewer’s Supplies', 'Calligrapher’s Supplies', 'Carpenter’s Tools', 'Cartographer’s Tools', 'Cobbler’s Tools',
  'Cook’s Utensils', 'Glassblower’s Tools', 'Jeweler’s Tools', 'Leatherworker’s Tools', 'Mason’s Tools', 'Painter’s Supplies',
  'Potter’s Tools', 'Smith’s Tools', 'Tinker’s Tools', 'Weaver’s Tools', 'Woodcarver’s Tools',
] as const;
export const GAMING_SETS = ['Dice', 'Dragonchess', 'Playing Cards', 'Three-Dragon Ante'] as const;
export const MUSICAL_INSTRUMENTS = ['Bagpipes', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol'] as const;
export const OTHER_TOOLS = ['Disguise Kit', 'Forgery Kit', 'Herbalism Kit', 'Navigator’s Tools', 'Poisoner’s Kit', 'Thieves’ Tools'] as const;
export const ALL_TOOLS: readonly string[] = [...ARTISANS_TOOLS, ...GAMING_SETS, ...MUSICAL_INSTRUMENTS, ...OTHER_TOOLS];

export const STANDARD_LANGUAGES = ['Common Sign Language', 'Draconic', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc'] as const;
export const RARE_LANGUAGES = ['Abyssal', 'Celestial', 'Deep Speech', 'Druidic', 'Infernal', 'Primordial', 'Sylvan', 'Thieves’ Cant', 'Undercommon'] as const;

/** The languages a class's features teach, besides any it lets the character choose. */
export const CLASS_LANGUAGES: Partial<Record<ClassName, string>> = { Druid: 'Druidic', Rogue: 'Thieves’ Cant' };
