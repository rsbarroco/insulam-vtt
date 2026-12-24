import { CHECK_ABILITIES, CHECK_SKILLS, checkChoice } from '@/utils/abilityChecks';
import type { CombatCheckEvent } from '@/types';
import type { SceneChallenge } from '@/types/adventure';

type Roll = Pick<SceneChallenge, 'kind' | 'skill' | 'ability'>;

/** The roll of a challenge as an option of the editor's list: `skill:stealth`, `ability:str` or `save:dex`. */
export const rollChoice = ({ kind, skill, ability }: Roll): string =>
  kind === 'save' ? `save:${ability}` : skill ? `skill:${skill}` : `ability:${ability}`;

/** The other way round; null for no option of the list. */
export function rollOf(choice: string): Roll | null {
  if (choice.startsWith('save:')) {
    const ability = CHECK_ABILITIES.find((entry) => entry.key === choice.slice(5));
    return ability ? { kind: 'save', ability: ability.key } : null;
  }
  const check = checkChoice(choice);
  return check && !('hide' in check) ? { kind: 'check', ...check } : null;
}

/** "Wisdom (Perception) check, DC 12" */
export function challengeText({ kind, skill, ability, dc }: Roll & { dc: number }): string {
  const named = CHECK_SKILLS.find((entry) => entry.key === skill);
  const score = CHECK_ABILITIES.find((entry) => entry.key === ability)?.name;
  if (kind === 'save') return `${score} saving throw, DC ${dc}`;
  return `${named ? `${named.ability} (${named.name})` : score} check, DC ${dc}`;
}

/** What `combat.check` is sent for it. */
export const challengeRoll = ({
  kind,
  skill,
  ability,
  dc,
}: Roll & { dc: number }): Omit<CombatCheckEvent, 'tokenId'> =>
  kind === 'save' ? { save: ability, dc } : skill ? { skill, dc } : { ability, dc };
