/**
 * A character levelled a level at a time is the one built at that level.
 *
 * For each class of the reference document, and for gestalt pairs, a level 1
 * character gains every level to 20, each question answered from the options
 * it offers. After every level the sheet has to be, in every number, feature
 * and spell, the sheet the builder makes in one go from the same choices; and
 * since the builder checks the choices by its own rules, a level-up cannot
 * offer one the rules refuse.
 */
import { DEFAULT_CHARACTER_RULES, RULES_AS_WRITTEN, type CharacterRules } from '../../../utils/characterRules';
import { dnd5eCharacterDataSchema } from '../../../validators/game-systems/dnd5e.schema';
import { CLASS_NAMES, type ClassName } from '../advancement';
import { buildCharacter, type ImprovementChoice } from '../buildCharacter';
import { choicesFor, comparable, firstLevel, gainLevel, improvementsIn, type Sheet } from './helpers/levelling';

function levelThrough(classes: ClassName[], rules: CharacterRules, title: string, other = false) {
  describe(title, () => {
    let sheet: Sheet;
    let first: ReturnType<typeof firstLevel>;
    const improvements: ImprovementChoice[] = [];

    it('starts at level 1', () => {
      first = firstLevel(classes, rules);
      sheet = first.sheet;
    });

    it.each(Array.from({ length: 19 }, (_, index) => [index + 2]))('is at level %i the character built at it', (level) => {
      const gained = gainLevel(sheet, rules, other ? { turn: level * 3, swaps: true } : {});
      sheet = gained.sheet;
      expect(sheet.level).toBe(level);
      improvements.push(...improvementsIn(level, gained.answers));
      const direct = buildCharacter(choicesFor(first.choices, sheet, improvements), rules);
      if (!direct.ok) throw new Error(direct.errors.join('; '));
      expect(direct.open).toEqual([]);
      expect(comparable(sheet)).toEqual(comparable(direct.sheet));
      expect(dnd5eCharacterDataSchema.parse(sheet)).toEqual(sheet);
    });
  });
}

for (const name of CLASS_NAMES) levelThrough([name], RULES_AS_WRITTEN, `${name}, by the rules as written`);
for (const pair of [['Fighter', 'Wizard'], ['Cleric', 'Rogue'], ['Paladin', 'Warlock'], ['Bard', 'Sorcerer'], ['Druid', 'Ranger'], ['Barbarian', 'Monk']] as ClassName[][]) {
  levelThrough(pair, DEFAULT_CHARACTER_RULES, `${pair.join(' and ')}, gestalt`);
  levelThrough(pair, DEFAULT_CHARACTER_RULES, `${pair.join(' and ')}, gestalt, choosing otherwise and replacing what a level lets it replace`, true);
}
