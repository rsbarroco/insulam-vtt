// ============================================
// What a class feature says, as the sheet writes it
//
// The class data keeps a feature's text as the document's columns were read,
// where a small table inside a feature is flattened into a run of words
// ("Life Domain Spells Cleric Level Prepared Spells Aid, Bless, …"). The
// rules modules read those runs; a player should not have to. Here each one
// is written out as lines, from what was read of it.
//
// Pure.
// ============================================

import type { ClassName } from './advancement';
import type { ClassFeature } from './classes';
import { classSpellcasting } from './spellChoices';

const byLevel = (rows: ReadonlyArray<{ level: number; spell: string }>, name: string) => {
  const levels = [...new Set(rows.map((row) => row.level))].sort((a, b) => a - b);
  return levels.map((level) => `${name} level ${level}: ${rows.filter((row) => row.level === level).map((row) => row.spell).join(', ')}.`);
};

const SPELL_TABLE = /(Life Domain|Oath of Devotion|Draconic|Fiend) Spells (Cleric|Paladin|Sorcerer|Warlock) Level (?:Prepared )?Spells [A-Z].*$/;

/** The rows of a subclass's spell table: what is always prepared at the levels its first text names no spell for. */
function subclassSpells(name: ClassName, table: string): string[] {
  const rows = (classSpellcasting(name)?.alwaysPrepared ?? []).filter((row) => table.replace(/[’']/g, "'").includes(row.spell.replace(/[’']/g, "'")));
  return byLevel(rows, name);
}

/** A feature's text a paragraph at a time, its flattened tables written out. */
export function featureParagraphs(name: ClassName, feature: Pick<ClassFeature, 'name' | 'text'>): string[] {
  return feature.text.flatMap((paragraph) => {
    const spells = SPELL_TABLE.exec(paragraph);
    if (spells) return [paragraph.slice(0, spells.index).trim(), ...subclassSpells(name, spells[0])].filter(Boolean);
    if (/^Arid Land Druid Level/.test(paragraph)) {
      return Object.entries(classSpellcasting('Druid')?.landSpells ?? {}).flatMap(([land, rows]) => [`${land} Land. ${byLevel(rows, 'Druid').join(' ')}`]);
    }
    if (/^Nature’s Ward Land Type/.test(paragraph)) return ['Arid: Fire. Polar: Cold. Temperate: Lightning. Tropical: Poison.'];
    if (/^Beast Shapes Druid Level/.test(paragraph)) {
      return [
        'Beast Shapes. Druid level 2: four known forms, Challenge Rating 1/4 at most, no Fly Speed. Level 4: six, Challenge Rating 1/2, no Fly Speed. Level 8: eight, Challenge Rating 1, Fly Speed allowed.',
        paragraph.slice(paragraph.indexOf('Rules While Shape-Shifted')),
      ];
    }
    const slots = paragraph.indexOf(' Creating Spell Slots Spell Slot Level');
    if (slots >= 0) {
      return [
        paragraph.slice(0, slots),
        'Creating Spell Slots, by the level of the slot. Level 1: 2 Sorcery Points, Sorcerer level 2. Level 2: 3, level 3. Level 3: 5, level 5. Level 4: 6, level 7. Level 5: 7, level 9.',
      ];
    }
    return [paragraph];
  });
}
