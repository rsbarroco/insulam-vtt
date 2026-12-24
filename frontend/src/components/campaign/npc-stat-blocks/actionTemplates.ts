/**
 * New actions written in the wording combat reads (backend
 * rules/dnd/actions.ts), for the DM to put its own numbers in. A test on the
 * server's side reads each of them.
 */
export const ACTION_TEMPLATES = [
  {
    label: 'Melee attack',
    entry: {
      name: 'Claw',
      description: 'Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6 + 3) Slashing damage.',
    },
  },
  {
    label: 'Ranged attack',
    entry: {
      name: 'Spine',
      description: 'Ranged Attack Roll: +5, range 30/120 ft. Hit: 8 (2d4 + 3) Piercing damage.',
    },
  },
  {
    label: 'Save with an area',
    entry: {
      name: 'Fire Breath (Recharge 5–6)',
      description:
        'Dexterity Saving Throw: DC 13, each creature in a 15-foot Cone. Failure: 21 (6d6) Fire damage. Success: Half damage.',
    },
  },
] as const;
