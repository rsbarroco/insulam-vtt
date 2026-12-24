// ============================================
// Class features taken as a Bonus Action that change the turn
//
// SRD 5.2.1:
//
//   • Cunning Action (Rogue 2): a Bonus Action to take the Dash, Disengage
//     or Hide action.
//   • Steady Aim (Rogue 3): a Bonus Action, only if the Rogue has not moved
//     this turn: Advantage on its next attack roll this turn, and its Speed
//     is 0 until the end of the turn.
//   • Monk's Focus (Monk 2), each a Bonus Action:
//       - Flurry of Blows: 1 Focus Point, two Unarmed Strikes.
//       - Patient Defense: the Disengage action; for 1 Focus Point, the
//         Disengage and the Dodge actions.
//       - Step of the Wind: the Dash action; for 1 Focus Point, the Dash and
//         the Disengage actions (and a doubled jump, the table's).
//   • Adrenaline Rush (Orc): the Dash action, and Temporary Hit Points equal
//     to the Proficiency Bonus; its own uses until a Short or Long Rest.
//
// Pure: what a feature does to the turn, and whether a sheet has it.
// ============================================

import { classLevel } from './resources';
import { speciesUses } from './speciesActions';

export type TurnFeature =
  | 'Cunning Action'
  | 'Flurry of Blows'
  | 'Patient Defense'
  | 'Step of the Wind'
  | 'Adrenaline Rush';

type Sheet = Record<string, unknown>;

const hasLevel = (sheet: Sheet, name: string, level: number) => classLevel(sheet, name) >= level;

/** Whether a sheet's classes give the feature at its level. */
export function hasTurnFeature(sheet: Sheet, feature: TurnFeature): boolean {
  if (feature === 'Adrenaline Rush') return speciesUses(sheet).some((entry) => entry.name === feature);
  return feature === 'Cunning Action' ? hasLevel(sheet, 'Rogue', 2) : hasLevel(sheet, 'Monk', 2);
}

/** What the feature does to the turn: Dash, Disengage, Dodge, Unarmed Strikes, and the Focus Points it costs. */
export function turnFeatureEffect(
  feature: TurnFeature,
  options: { as?: 'Dash' | 'Disengage'; focus?: boolean }
):
  | { dash: boolean; disengage: boolean; dodge: boolean; strikes: number; focus: number }
  | { refusal: string } {
  switch (feature) {
    case 'Cunning Action':
      if (!options.as)
        return { refusal: 'Cunning Action takes the Dash, Disengage or Hide action' };
      return {
        dash: options.as === 'Dash',
        disengage: options.as === 'Disengage',
        dodge: false,
        strikes: 0,
        focus: 0,
      };
    case 'Flurry of Blows':
      return { dash: false, disengage: false, dodge: false, strikes: 2, focus: 1 };
    case 'Patient Defense':
      return {
        dash: false,
        disengage: true,
        dodge: options.focus === true,
        strikes: 0,
        focus: options.focus ? 1 : 0,
      };
    case 'Adrenaline Rush':
      return { dash: true, disengage: false, dodge: false, strikes: 0, focus: 0 };
    case 'Step of the Wind':
      return {
        dash: true,
        disengage: options.focus === true,
        dodge: false,
        strikes: 0,
        focus: options.focus ? 1 : 0,
      };
  }
}

/** Whether a sheet has Steady Aim: a Rogue of level 3. */
export function hasSteadyAim(sheet: Sheet): boolean {
  return hasLevel(sheet, 'Rogue', 3);
}

/** Why Steady Aim cannot be used on a turn, or null when it can: it needs the Rogue not to have moved. */
export function steadyAimRefusal(turn: { movementSpent: number; steadyAim?: 'ready' | 'used' }): string | null {
  if (turn.steadyAim) return 'Steady Aim has been used this turn';
  if (turn.movementSpent > 0) return 'Steady Aim is used only on a turn the Rogue has not moved';
  return null;
}
